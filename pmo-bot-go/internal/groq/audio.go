package groq

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	audioApiURL = "https://api.groq.com/openai/v1/audio/transcriptions"
	audioModel  = "whisper-large-v3-turbo"

	// esperaMaxima limita quanto um 429 pode segurar o worker.
	esperaMaxima = 20 * time.Second
	// folgaTranscricao é o que precisa sobrar do prazo, depois da espera, para
	// a nova tentativa terminar (no teste B7 a mediana foi 0,4 s).
	folgaTranscricao = 5 * time.Second
)

// esperaDoRetryAfter lê o Retry-After em segundos (aceita fração). Ausente ou
// inválido devolve 0, e o chamador usa o backoff padrão.
func esperaDoRetryAfter(h http.Header) time.Duration {
	seg, err := strconv.ParseFloat(strings.TrimSpace(h.Get("Retry-After")), 64)
	if err != nil || math.IsNaN(seg) || seg <= 0 {
		return 0
	}
	// Acima de um dia é tratado como um dia: evita estourar o time.Duration.
	return time.Duration(math.Min(seg, 86400) * float64(time.Second))
}

// cabeNoPrazo diz se dá para esperar e ainda transcrever antes do fim do ctx.
func cabeNoPrazo(ctx context.Context, espera time.Duration) bool {
	if espera > esperaMaxima {
		return false
	}
	prazo, ok := ctx.Deadline()
	return !ok || time.Until(prazo) >= espera+folgaTranscricao
}

// AudioTranscriptionRequest struct para STT via HTTP multipart form
type AudioTranscriptionRequest struct {
	FileData []byte
	FileName string
	Model    string
	Language string
}

// AudioTranscriptionResponse resposta simples de texto
type AudioTranscriptionResponse struct {
	Text string `json:"text"`
}

// Transcribe envia o áudio (em bytes) para o modelo Whisper da Groq
func (c *Client) Transcribe(ctx context.Context, req AudioTranscriptionRequest) (*AudioTranscriptionResponse, error) {
	if req.Model == "" {
		req.Model = audioModel
	}
	if req.Language == "" {
		req.Language = "pt"
	}

	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)

	// Add file
	part, err := writer.CreateFormFile("file", req.FileName)
	if err != nil {
		return nil, fmt.Errorf("failed to create form file: %w", err)
	}
	if _, err := io.Copy(part, bytes.NewReader(req.FileData)); err != nil {
		return nil, fmt.Errorf("failed to copy file data: %w", err)
	}

	// Add metadata fields
	if err := writer.WriteField("model", req.Model); err != nil {
		return nil, fmt.Errorf("failed to write model field: %w", err)
	}
	if err := writer.WriteField("language", req.Language); err != nil {
		return nil, fmt.Errorf("failed to write language field: %w", err)
	}
	if err := writer.WriteField("response_format", "json"); err != nil {
		return nil, fmt.Errorf("failed to write format field: %w", err)
	}

	if err := writer.Close(); err != nil {
		return nil, fmt.Errorf("failed to close multipart writer: %w", err)
	}

	bodyBytes := body.Bytes()
	contentType := writer.FormDataContentType()

	// Retry loop for transient failures
	var lastErr error
	var espera time.Duration // pedida pela Groq no último 429; 0 = backoff padrão
	for attempt := 0; attempt <= maxRetries; attempt++ {
		if attempt > 0 {
			backoff := time.Duration(attempt) * 200 * time.Millisecond
			if espera > 0 {
				backoff, espera = espera, 0
			}
			select {
			case <-ctx.Done():
				return nil, fmt.Errorf("context cancelled during backoff: %w", ctx.Err())
			case <-time.After(backoff):
			}
		}

		// Build the request fresh on every attempt: http.Request consumes the
		// body reader, so reusing a single request here would send an empty body
		// on retries (ContentLength mismatch / truncated multipart).
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, audioApiURL, bytes.NewReader(bodyBytes))
		if err != nil {
			return nil, fmt.Errorf("failed to create groq audio request: %w", err)
		}
		httpReq.Header.Set("Content-Type", contentType)
		httpReq.Header.Set("Authorization", "Bearer "+c.apiKey)

		resp, err := c.httpClient.Do(httpReq)
		if err != nil {
			lastErr = fmt.Errorf("http request failed: %w", err)
			continue
		}

		respBody, err := io.ReadAll(resp.Body)
		resp.Body.Close()
		if err != nil {
			lastErr = fmt.Errorf("failed to read groq audio response body: %w", err)
			continue
		}

		if resp.StatusCode != http.StatusOK {
			lastErr = fmt.Errorf("groq audio API returned error %d: %s", resp.StatusCode, string(respBody))
			if resp.StatusCode == http.StatusTooManyRequests && attempt < maxRetries {
				espera = esperaDoRetryAfter(resp.Header)
				if espera > 0 && !cabeNoPrazo(ctx, espera) {
					// Não adianta segurar o worker: a fila repete o job depois.
					return nil, fmt.Errorf("groq STT rate limited, retry-after %s não cabe no prazo: %w", espera, lastErr)
				}
				if espera > 0 {
					log.Printf("⏳ [GROQ] Limite de transcrições atingido, aguardando %s (tentativa %d/%d)", espera, attempt+1, maxRetries+1)
				}
			}
			continue
		}

		var result AudioTranscriptionResponse
		if err := json.Unmarshal(respBody, &result); err != nil {
			return nil, fmt.Errorf("failed to parse groq audio response JSON: %w", err)
		}

		return &result, nil
	}

	return nil, fmt.Errorf("groq STT failed after %d attempts: %w", maxRetries+1, lastErr)
}
