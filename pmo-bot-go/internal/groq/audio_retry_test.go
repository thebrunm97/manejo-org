package groq

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// groqFake responde 429 nas primeiras `recusas` chamadas e 200 depois.
type groqFake struct {
	recusas    int
	retryAfter string
	chamadas   []time.Time
}

func (g *groqFake) RoundTrip(r *http.Request) (*http.Response, error) {
	_, _ = io.Copy(io.Discard, r.Body)
	g.chamadas = append(g.chamadas, time.Now())
	resp := &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Request: r,
		Body: io.NopCloser(strings.NewReader(`{"text":"plantei alface"}`))}
	if len(g.chamadas) <= g.recusas {
		resp.StatusCode = http.StatusTooManyRequests
		resp.Body = io.NopCloser(strings.NewReader(`{"error":"rate_limit"}`))
		if g.retryAfter != "" {
			resp.Header.Set("Retry-After", g.retryAfter)
		}
	}
	return resp, nil
}

func transcreverCom(t *testing.T, g *groqFake, prazo time.Duration) (*AudioTranscriptionResponse, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), prazo)
	defer cancel()
	c := &Client{apiKey: "k", httpClient: &http.Client{Transport: g}}
	return c.Transcribe(ctx, AudioTranscriptionRequest{FileData: []byte("x"), FileName: "a.ogg"})
}

func TestTranscribeEsperaORetryAfter(t *testing.T) {
	t.Parallel()
	g := &groqFake{recusas: 1, retryAfter: "1"}
	res, err := transcreverCom(t, g, 30*time.Second)
	require.NoError(t, err)
	require.Equal(t, "plantei alface", res.Text)
	require.Len(t, g.chamadas, 2)
	require.GreaterOrEqual(t, g.chamadas[1].Sub(g.chamadas[0]), time.Second)
}

func TestTranscribeNaoEsperaAlemDoPrazo(t *testing.T) {
	t.Parallel()
	for nome, c := range map[string]struct {
		retryAfter string
		prazo      time.Duration
	}{
		"não cabe no prazo do worker": {"8", 10 * time.Second},
		"acima da espera máxima":      {"60", 10 * time.Minute},
	} {
		g := &groqFake{recusas: 1, retryAfter: c.retryAfter}
		inicio := time.Now()
		_, err := transcreverCom(t, g, c.prazo)
		require.ErrorContains(t, err, "429", nome)
		require.Len(t, g.chamadas, 1, nome)
		require.Less(t, time.Since(inicio), time.Second, nome)
	}
}

func TestTranscribeSemRetryAfterUsaBackoffPadrao(t *testing.T) {
	t.Parallel()
	g := &groqFake{recusas: 1}
	_, err := transcreverCom(t, g, 30*time.Second)
	require.NoError(t, err)
	require.Len(t, g.chamadas, 2)
	require.Less(t, g.chamadas[1].Sub(g.chamadas[0]), time.Second)
}

func TestEsperaDoRetryAfter(t *testing.T) {
	t.Parallel()
	for valor, quer := range map[string]time.Duration{
		"3": 3 * time.Second, "2.5": 2500 * time.Millisecond, " 4 ": 4 * time.Second,
		"": 0, "0": 0, "-1": 0, "NaN": 0, "Wed, 21 Oct 2026 07:28:00 GMT": 0, "1e30": 24 * time.Hour,
	} {
		h := http.Header{}
		h.Set("Retry-After", valor)
		require.Equal(t, quer, esperaDoRetryAfter(h), "valor %q", valor)
	}
}
