package gemini

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync/atomic"
	"time"

	openai "github.com/sashabaranov/go-openai"
	"google.golang.org/genai"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/llm/schema"
	"github.com/thebrunm97/pmo-bot-go/internal/pricing"
	"github.com/thebrunm97/pmo-bot-go/internal/prompt"
	"github.com/thebrunm97/pmo-bot-go/internal/telemetry"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Compile-time check: *Client must satisfy llm.LLMProvider.
var _ llm.LLMProvider = (*Client)(nil)

const (
	// attemptTimeout limita cada tentativa do modelo PRIMÁRIO. Deriva do
	// contexto do chamador, portanto continua respeitando o prazo do turno —
	// nunca o estende.
	attemptTimeout = 25 * time.Second

	// fallbackTimeout é o orçamento próprio da ESCALADA.
	//
	// Só a escalada usa WithoutCancel, e por um motivo específico: quando o
	// primário falha por timeout, o contexto do turno já está vencido e a
	// escalada nasceria morta (era o bug: retornava em ~0,5ms). O teto curto
	// aqui é o que impede a exceção de virar execução sem limite — sem ele, 3
	// tentativas do primário mais a escalada poderiam ultrapassar 100s, muito
	// além dos 30s de orçamento do turno.
	fallbackTimeout = 15 * time.Second

	// ttftStallTimeout — DT-41-STREAM. O DT-41 já eliminou os retries no mesmo
	// endpoint (custavam ~79s), mas ainda esperava o attemptTimeout inteiro
	// (25s) para reconhecer um stall, porque a chamada não-streaming só sabe
	// "terminou" ou "não terminou". Com GenerateContentStream dá pra medir o
	// TIME-TO-FIRST-TOKEN e escalar assim que fica claro que a conexão não vai
	// responder — sem esperar terminar de "pensar".
	//
	// Valor provisório: ainda não existe dado real de TTFT em produção (só de
	// latência TOTAL, medida no DT-41 — 121 chamadas, respostas legítimas em
	// 17-23s). Escolhido bem abaixo do attemptTimeout de 25s para dar folga real
	// de detecção precoce, mas não tão agressivo a ponto de arriscar tratar
	// "modelo ainda processando o prompt" como stall antes de ter dado real.
	// Revisar com telemetria de ttft_ms (emitida em todo event=llm_provider_call)
	// antes de apertar mais — mesmo método já usado no DT-33/DT-41.
	ttftStallTimeout = 12 * time.Second

	// primaryCooldown — circuit breaker do modelo primário.
	//
	// Incidente de 2026-12-04 a 2026-12-07: o gemini-3.1-flash-lite passou dias
	// devolvendo 503 "high demand". Como uma única mensagem faz várias chamadas
	// ao LLM (router, triador, orquestrador em até 3 turnos) e CADA uma repetia
	// o ciclo 3 tentativas + backoff antes de escalar, a resposta chegava em
	// ~41s (medido). Depois que o primário esgota as tentativas por sobrecarga
	// ou stall, as chamadas seguintes vão direto ao fallback durante esta
	// janela; passada a janela, o primário volta a ser tentado normalmente.
	primaryCooldown = 2 * time.Minute

	// maxPausaCota limita a pausa pedida pelo Google quando a cota acaba. A
	// diária chega a pedir 14 h; tentar uma vez por hora custa 0,3 s e percebe
	// logo se o faturamento foi ativado.
	maxPausaCota = time.Hour
)

// FallbackReason classifica POR QUE houve escalada.
//
// A distinção é operacional, não cosmética: falha de infraestrutura (timeout,
// 429, 5xx) se resolve trocando de PROVEDOR com a mesma tarefa; falha de
// capacidade (resposta inválida ou fraca) exige um modelo MAIS FORTE. Tratar
// todo timeout como "precisa de mais raciocínio" mistura os dois e impede
// descobrir onde o problema realmente está.
type FallbackReason string

const (
	ReasonTimeout    FallbackReason = "timeout"
	ReasonRateLimit  FallbackReason = "rate_limit"
	ReasonServer5xx  FallbackReason = "erro_5xx"
	ReasonBadRequest FallbackReason = "requisicao_invalida"
	ReasonOutro      FallbackReason = "outro"
)

// classifyFallbackReason mapeia o erro para o vocabulário controlado acima, de
// modo que os logs possam ser agregados por motivo em vez de lidos um a um.
func classifyFallbackReason(err error) FallbackReason {
	if err == nil {
		return ReasonOutro
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return ReasonTimeout
	}
	msg := strings.ToLower(err.Error())
	switch {
	case strings.Contains(msg, "deadline exceeded"), strings.Contains(msg, "timeout"):
		return ReasonTimeout
	case strings.Contains(msg, "429"), strings.Contains(msg, "resource_exhausted"), strings.Contains(msg, "quota"):
		return ReasonRateLimit
	case strings.Contains(msg, "500"), strings.Contains(msg, "503"), strings.Contains(msg, "unavailable"), strings.Contains(msg, "overloaded"):
		return ReasonServer5xx
	case strings.Contains(msg, "400"), strings.Contains(msg, "invalid"), strings.Contains(msg, "404"), strings.Contains(msg, "not found"):
		return ReasonBadRequest
	default:
		return ReasonOutro
	}
}

// Config holds Gemini API configuration
type Config struct {
	APIKey           string
	OpenRouterAPIKey string
	Model            string
	OpenRouterModel  string
	FallbackModel    string
	APIVersion       string
}

// Client wraps communication with Gemini using the official SDK
type Client struct {
	Config Config
	Client *genai.Client
	OpenAI *openai.Client

	// primaryCooldownUntil guarda (UnixNano) até quando o primário fica
	// pulado após sobrecarga/stall. Zero = primário liberado. Ver primaryCooldown.
	primaryCooldownUntil atomic.Int64
}

// hasFallback indica se existe algum provedor de escalada configurado.
func (c *Client) hasFallback() bool {
	return c.Config.FallbackModel != "" || c.OpenAI != nil
}

// primaryInCooldown informa se o primário deve ser pulado agora.
func (c *Client) primaryInCooldown(now time.Time) bool {
	return now.UnixNano() < c.primaryCooldownUntil.Load()
}

// tripPrimaryCooldown abre o circuit breaker do primário por primaryCooldown,
// ou por mais tempo se o Google disse quanto falta para a cota voltar.
func (c *Client) tripPrimaryCooldown(now time.Time, err error) {
	pausa := min(max(primaryCooldown, esperaDaCota(err)), maxPausaCota)
	c.primaryCooldownUntil.Store(now.Add(pausa).UnixNano())
}

// reEsperaCota: o 429 por cota traz "Please retry in 14h22m8.06s".
var reEsperaCota = regexp.MustCompile(`(?i)retry in ((?:\d+h)?(?:\d+m)?(?:\d+(?:\.\d+)?s)?)`)

// esperaDaCota devolve quanto o Google mandou esperar, ou zero se o erro não é
// de cota ou não diz.
func esperaDaCota(err error) time.Duration {
	if err == nil || !strings.Contains(strings.ToLower(err.Error()), "quota") {
		return 0
	}
	m := reEsperaCota.FindStringSubmatch(err.Error())
	if m == nil {
		return 0
	}
	d, errD := time.ParseDuration(m[1])
	if errD != nil {
		return 0
	}
	return d
}

// NewClient initializes the Gemini and/or OpenRouter clients.
func NewClient(cfg Config) (*Client, error) {
	// Fallback para variáveis de ambiente se não fornecidas na config
	if cfg.APIKey == "" {
		cfg.APIKey = strings.TrimSpace(os.Getenv("GEMINI_API_KEY"))
	}
	if cfg.OpenRouterAPIKey == "" {
		cfg.OpenRouterAPIKey = strings.TrimSpace(os.Getenv("OPENROUTER_API_KEY"))
	}
	// Garantir que chaves passadas via config também sejam limpas
	cfg.APIKey = strings.TrimSpace(cfg.APIKey)
	cfg.OpenRouterAPIKey = strings.TrimSpace(cfg.OpenRouterAPIKey)

	if cfg.APIKey == "" && cfg.OpenRouterAPIKey == "" {
		return nil, fmt.Errorf("either GEMINI_API_KEY or OPENROUTER_API_KEY must be provided")
	}

	if cfg.Model == "" {
		cfg.Model = os.Getenv("GEMINI_MODEL")
	}
	if cfg.OpenRouterModel == "" {
		cfg.OpenRouterModel = os.Getenv("OPENROUTER_MODEL")
	}

	ctx := context.Background()
	c := &Client{Config: cfg}

	// Initialize Google Gemini if Key is present
	if cfg.APIKey != "" {
		httpClient := &http.Client{
			Timeout: 60 * time.Second,
		}
		genClient, err := genai.NewClient(ctx, &genai.ClientConfig{
			APIKey:     cfg.APIKey,
			Backend:    genai.BackendGeminiAPI,
			HTTPClient: httpClient,
		})
		if err != nil {
			return nil, fmt.Errorf("failed to create genai client: %w", err)
		}
		c.Client = genClient
		log.Printf("📡 [Gemini] Cliente Google inicializado com timeout de 60s.")
	}

	// Initialize OpenAI for OpenRouter if Key is present
	if cfg.OpenRouterAPIKey != "" {
		oaCfg := openai.DefaultConfig(cfg.OpenRouterAPIKey)
		oaCfg.BaseURL = "https://openrouter.ai/api/v1"

		// Custom Transport para garantir headers corretos na OpenRouter
		transport := &openRouterTransport{
			apiKey: cfg.OpenRouterAPIKey,
		}
		oaCfg.HTTPClient = &http.Client{
			Transport: transport,
			Timeout:   60 * time.Second,
		}

		c.OpenAI = openai.NewClientWithConfig(oaCfg)
		log.Printf("📡 [OpenRouter] Cliente OpenRouter inicializado (%s).", cfg.OpenRouterModel)
	}

	return c, nil
}

// chamadaOpenRouter é o que uma chamada troca com o transport: o formato pedido
// (o SDK não leva "reasoning" nem o schema como mapa) e o cache_write_tokens da
// resposta, que o SDK não lê (DT-37). Vai no contexto, e não no transport, que é
// um só para o processo todo: duas mensagens ao mesmo tempo trocavam o formato.
type chamadaOpenRouter struct {
	formato          map[string]interface{}
	cacheWriteTokens int
}

type chaveChamadaOpenRouter struct{}

// openRouterTransport injeta headers obrigatórios, o campo "reasoning" e, se a
// chamada pedir, o "response_format" no body de cada pedido à OpenRouter.
type openRouterTransport struct {
	apiKey string
}

func (t *openRouterTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	chamada, _ := req.Context().Value(chaveChamadaOpenRouter{}).(*chamadaOpenRouter)
	if chamada == nil {
		chamada = &chamadaOpenRouter{}
	}

	// Injetar headers de autenticação e identificação
	req.Header.Set("Authorization", "Bearer "+t.apiKey)
	req.Header.Set("HTTP-Referer", "https://manejo.org")
	req.Header.Set("X-Title", "ManejoOrg PMO Bot")
	req.Header.Set("Content-Type", "application/json")

	// Injetar Reasoning Tokens e Response Format: lê o body original, adiciona os campos e reenvia
	if req.Body != nil {
		originalBody, err := io.ReadAll(req.Body)
		if err == nil {
			// Desserializar o body para um mapa
			var bodyMap map[string]interface{}
			if json.Unmarshal(originalBody, &bodyMap) == nil {
				// 1. Adicionar o campo de raciocínio com esforço reduzido
				bodyMap["reasoning"] = map[string]interface{}{"effort": "low"}

				// A mensagem do produtor só vai a provedor que não guarda nem treina com ela.
				llm.RecusarColetaDeDados(bodyMap)

				// 2. Injetar Response Format, se esta chamada pediu um
				if chamada.formato != nil {
					bodyMap["response_format"] = chamada.formato
				}

				if enrichedBody, err := json.Marshal(bodyMap); err == nil {
					req.Body = io.NopCloser(bytes.NewReader(enrichedBody))
					req.ContentLength = int64(len(enrichedBody))
				}
			}
		}
	}

	resp, err := http.DefaultTransport.RoundTrip(req)
	if err != nil || resp == nil || resp.Body == nil {
		return resp, err
	}

	// Tee do corpo da resposta: extrai cache_write_tokens sem consumir o body
	// que o SDK ainda vai decodificar. Falha ao ler ou parsear não é fatal —
	// apenas deixa cacheWriteTokens em 0.
	bodyBytes, readErr := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if readErr == nil {
		var probe struct {
			Usage struct {
				PromptTokensDetails struct {
					CacheWriteTokens int `json:"cache_write_tokens"`
				} `json:"prompt_tokens_details"`
			} `json:"usage"`
		}
		if json.Unmarshal(bodyBytes, &probe) == nil {
			chamada.cacheWriteTokens = probe.Usage.PromptTokensDetails.CacheWriteTokens
		}
		resp.Body = io.NopCloser(bytes.NewReader(bodyBytes))
	} else {
		// Não foi possível ler o body para o tee — restaura vazio para não
		// quebrar o decode do SDK de forma inesperada (melhor um erro de
		// decode visível do que um body parcialmente consumido).
		resp.Body = io.NopCloser(bytes.NewReader(bodyBytes))
	}

	return resp, nil
}

// cachedTokensFromDetails lê cached_tokens de forma nil-safe: PromptTokensDetails
// é um ponteiro no SDK go-openai e vem nil sempre que o provedor não retorna o
// bloco (ex: nenhum hit de cache, ou provedor sem suporte a prompt caching).
func cachedTokensFromDetails(d *openai.PromptTokensDetails) int32 {
	if d == nil {
		return 0
	}
	return int32(d.CachedTokens)
}

// Close releases resources held by the provider.
func (c *Client) Close() error {
	return nil
}

// ─── llm.LLMProvider Implementation ──────────────────────────────────────────

// ModelName returns the primary model name configured for logging/audit.
func (c *Client) ModelName() string {
	return c.Config.Model
}

// Embedder returns the embedding sub-interface.
func (c *Client) Embedder() llm.Embedder {
	return &embeddingAdapter{client: c}
}

// embeddingAdapter adapts *Client to the llm.Embedder interface.
type embeddingAdapter struct {
	client *Client
}

// GenerateEmbedding transforms a text chunk into a vector.
func (e *embeddingAdapter) GenerateEmbedding(text string) ([]float32, error) {
	ctx := context.Background()
	log.Printf("📡 [GEMINI SDK] Gerando embedding para texto (%d chars)...", len(text))
	res, err := e.client.Client.Models.EmbedContent(ctx, "gemini-embedding-001", genai.Text(text), nil)
	if err != nil {
		return nil, fmt.Errorf("embedding error: %w", err)
	}
	return res.Embeddings[0].Values, nil
}

// GenerateQueryEmbedding encodes a search query.
func (e *embeddingAdapter) GenerateQueryEmbedding(query string) ([]float32, error) {
	return e.GenerateEmbedding(query)
}

// googleSchemaDe aceita o esquema puro ou o envelope de schema.ForOpenRouter. O
// envelope não tem "properties" na raiz: lido como esquema puro, o Gemini
// recebia um objeto sem nenhum dos campos pedidos (cadastro por WhatsApp).
func googleSchemaDe(m map[string]interface{}) (*genai.Schema, error) {
	env, ok := m["json_schema"].(map[string]interface{})
	if !ok {
		return llm.MapToGenaiSchema(m, true), nil
	}
	raw, err := json.Marshal(env["schema"])
	if err != nil {
		return nil, fmt.Errorf("esquema do envelope: %w", err)
	}
	return schema.ForGoogle(raw)
}

// GenerateContent executes a full completion with history, tools and optional schema.
// Encapsulates the Google → OpenRouter fallback internally.
func (c *Client) GenerateContent(ctx context.Context, req llm.ContentRequest) (llm.RespostaAgnostica, error) {
	// Convert agnostic schema to provider-specific formats
	var googleSchema *genai.Schema
	var openrouterSchema map[string]interface{}

	if req.Schema != nil {
		var err error
		if googleSchema, err = googleSchemaDe(req.Schema); err != nil {
			return llm.RespostaAgnostica{}, err
		}
		openrouterSchema = req.Schema
	}

	op := func(modelName string) (any, error) {
		// O primário deriva do contexto do chamador e continua sujeito ao prazo
		// do turno. Só a ESCALADA descarta o deadline (WithoutCancel), porque
		// nesse ponto o prazo já foi consumido pelo primário e ela nasceria
		// morta — era exatamente o bug observado (retorno em ~0,5ms, sem abrir
		// conexão). O orçamento curto e próprio evita que a exceção vire
		// execução sem limite.
		attemptCtx, cancel := newAttemptContext(ctx, modelName == c.Config.Model)
		defer cancel()

		if modelName == c.Config.Model || modelName == c.Config.FallbackModel {
			return c.CallGoogle(attemptCtx, modelName, req.SystemInstruction, req.History, req.Tools, googleSchema)
		}
		return c.CallOpenRouter(attemptCtx, req.SystemInstruction, req.History, req.Tools, openrouterSchema)
	}

	res, _, err := c.withFallback(op)
	if err != nil {
		return llm.RespostaAgnostica{}, fmt.Errorf("all providers failed: %w", err)
	}

	return res.(llm.RespostaAgnostica), nil
}

// ClassifyIntent performs unified intent classification + NER extraction.
func (c *Client) ClassifyIntent(ctx context.Context, text string) (llm.UnifiedIntentResult, string, error) {
	// Generate provider-specific schemas from the Go struct
	jsonSchemaBytes, _ := schema.Reflect[llm.UnifiedIntentResult]()
	googleSchema, _ := schema.ForGoogle(jsonSchemaBytes)
	openRouterSchema, _ := schema.ForOpenRouter(jsonSchemaBytes, "UnifiedIntentResult")

	log.Printf("🧭 [UNIFIED-ROUTER] Analisando %d caracteres", len([]rune(text)))

	sysInst := prompt.RouterSystemPrompt(ctx)

	op := func(modelName string) (any, error) {
		if strings.Contains(modelName, "/") || c.OpenAI != nil {
			if modelName == c.Config.Model || modelName == c.Config.FallbackModel {
				return c.CallGoogle(ctx, modelName, sysInst, []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: text}}, nil, googleSchema)
			}
			return c.CallOpenRouter(ctx, sysInst, []llm.MensagemAgnostica{
				{Role: llm.PapelUser, Content: text},
			}, nil, openRouterSchema)
		}
		return c.CallGoogle(ctx, modelName, sysInst, []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: text}}, nil, googleSchema)
	}

	res, modelUsed, err := c.withFallback(op)
	if err != nil {
		return llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentRAG}}, modelUsed, err
	}

	agnosticResp := res.(llm.RespostaAgnostica)

	result, err := schema.DecodeAndValidate[llm.UnifiedIntentResult](agnosticResp.Texto)
	if err != nil {
		log.Printf("⚠️ [ROUTER] Erro de Validação/Schema: %v", err)
		return llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentRAG}, Confidence: 0.5, Reasoning: "schema_validation_error"}, modelUsed, nil
	}

	if len(result.Intents) == 0 {
		result.Intents = []llm.Intent{llm.IntentRAG}
	}

	firstIntencao := "duvida"
	if len(result.Entities) > 0 && result.Entities[0].Intencao != "" {
		firstIntencao = result.Entities[0].Intencao
	}

	log.Printf("🧭 [ROUTER] Intents: %v (Primeira Entidade: %s) | Conf: %.2f | Total: %d", result.Intents, firstIntencao, result.Confidence, len(result.Entities))

	return result, modelUsed, nil
}

// AskSimple sends a single question without tools.
func (c *Client) AskSimple(ctx context.Context, question string, systemInstruction string) (string, string, error) {
	if systemInstruction == "" {
		systemInstruction = prompt.ForIntent(llm.IntentChat, "", false)
	}

	op := func(modelName string) (any, error) {
		// Mesmo padrão de GenerateContent: o primário respeita o prazo do
		// chamador; a escalada ganha orçamento próprio (o prazo do triador, de
		// 10s, normalmente já venceu quando o primário termina de falhar).
		attemptCtx, cancel := newAttemptContext(ctx, modelName == c.Config.Model)
		defer cancel()

		// Bug de 2026-12-07: o fallback do OpenRouter caía aqui com o nome do
		// modelo do OpenRouter ("google/gemini-3.1-flash-lite") e era enviado
		// ao endpoint do Google → 404. Modelos que não são do Google vão para
		// o cliente do OpenRouter.
		if modelName != c.Config.Model && modelName != c.Config.FallbackModel {
			resp, err := c.CallOpenRouter(attemptCtx, systemInstruction, []llm.MensagemAgnostica{
				{Role: llm.PapelUser, Content: question},
			}, nil, nil)
			if err != nil {
				return nil, err
			}
			if strings.TrimSpace(resp.Texto) == "" {
				return nil, fmt.Errorf("empty response from openrouter")
			}
			return resp.Texto, nil
		}

		config := &genai.GenerateContentConfig{
			SystemInstruction: &genai.Content{
				Parts: []*genai.Part{{Text: systemInstruction}},
			},
			Temperature: genai.Ptr[float32](0.2),
		}

		log.Printf("📡 [GEMINI SDK] Chamada simples (%s) para o oráculo.", modelName)
		resp, err := c.Client.Models.GenerateContent(attemptCtx, modelName, genai.Text(question), config)
		if err != nil {
			return nil, err
		}
		if len(resp.Candidates) == 0 || len(resp.Candidates[0].Content.Parts) == 0 {
			return nil, fmt.Errorf("empty response from gemini")
		}
		var text string
		for _, part := range resp.Candidates[0].Content.Parts {
			if part.Text != "" {
				text += part.Text
			}
		}
		return text, nil
	}

	res, modelUsed, err := c.withFallback(op)
	if err != nil {
		return "", "", err
	}

	result, ok := res.(string)
	if !ok {
		return "", modelUsed, fmt.Errorf("AskSimple: tipo de resposta inesperado %T", res)
	}
	return result, modelUsed, nil
}

// DescribeImage analyzes an image and returns a technical description.
func (c *Client) DescribeImage(ctx context.Context, imageBytes []byte, mimeType string) (string, string, error) {
	// Antes fixava "gemini-1.5-flash", modelo já descontinuado pela API — ou
	// seja, a descrição de imagem estava quebrada de forma silenciosa. Usa o
	// modelo configurado, que é multimodal.
	modelName := c.Config.Model

	config := &genai.GenerateContentConfig{
		SystemInstruction: &genai.Content{
			Parts: []*genai.Part{{Text: prompt.VisionPrompt()}},
		},
		// Baixa: é leitura, não redação. O teto cobre uma nota de umas 20 linhas.
		Temperature:     genai.Ptr[float32](0.1),
		MaxOutputTokens: 1024,
	}

	log.Printf("📡 [GEMINI SDK] Descrevendo imagem (%s, %d bytes) com %s", mimeType, len(imageBytes), modelName)

	parts := []*genai.Part{
		{InlineData: &genai.Blob{Data: imageBytes, MIMEType: mimeType}},
	}
	contents := []*genai.Content{
		{Parts: parts},
	}

	resp, err := c.Client.Models.GenerateContent(ctx, modelName, contents, config)
	if err != nil {
		return "", "", fmt.Errorf("vision description error: %w", err)
	}

	if u := resp.UsageMetadata; u != nil {
		llm.AnotarUso(ctx, u.PromptTokenCount, u.CandidatesTokenCount+u.ThoughtsTokenCount)
	}
	if len(resp.Candidates) == 0 || resp.Candidates[0].Content == nil || len(resp.Candidates[0].Content.Parts) == 0 {
		return "", "", fmt.Errorf("empty vision response from %s", modelName)
	}

	var result string
	for _, part := range resp.Candidates[0].Content.Parts {
		if part.Text != "" {
			result += part.Text
		}
	}

	return result, modelName, nil
}

// truncateStr is a helper to safely shorten strings for logging.
func truncateStr(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return string(runes[:max]) + "..."
}

// withFallback wraps a Gemini call with retry+backoff on the primary model before
// escalating to the paid fallback. This protects against temporary 429/503 overload
// errors on the free tier without incurring unnecessary OpenRouter costs.
//
// Strategy:
//   - Up to maxRetries attempts on the primary model, with retryDelay sleep between them.
//   - Retry is only attempted when isOverloadedError(err) is true.
//   - Quota errors that say how long to wait skip retries (see esperaDaCota).
//   - Non-overload errors (e.g. bad request) skip retries and go straight to fallback.
//   - Fallback model is tried once after primary retries are exhausted.
//
// NOTA DE LIMITAÇÃO (DT-33): withFallback opera sobre fn func(model string) (any, error)
// e não recebe context.Context nem o número da tentativa como argumento.
// Reestruturar withFallback para injetar "retry_attempt" no context exigiria alterar a interface
// llmExecutor (usada em audio_provider.go e testes associados) e todas as closures que a invocam.
// Por isso, RetryCount na telemetria permanece 0 a menos que previamente injetado no context pai.
func (c *Client) withFallback(fn func(model string) (any, error)) (any, string, error) {
	const (
		maxAttempts = 3 // 1 initial attempt + 2 retries (total 3 attempts)
		retryDelay  = 2 * time.Second
	)

	// 0. Circuit breaker: primário sobrecarregado há pouco → nem tenta.
	skipPrimary := c.hasFallback() && c.primaryInCooldown(time.Now())
	if skipPrimary {
		log.Printf("⏭️ [GEMINI] Primário (%s) em pausa após sobrecarga recente — indo direto ao fallback.", c.Config.Model)
	}

	// 1. Try Primary Model with retry on overload errors
	var primaryErr error
	attempts := 0
	for attempt := 1; !skipPrimary && attempt <= maxAttempts; attempt++ {
		attempts = attempt
		resp, err := fn(c.Config.Model)
		if err == nil {
			return resp, c.Config.Model, nil
		}

		primaryErr = err

		// Conexão travada: escala IMEDIATAMENTE, sem repetir no mesmo endpoint.
		// Insistir custava ~79s (3 × 25s + backoffs) antes de sequer tentar
		// outro provedor — e o dado mostra que o stall não depende da carga,
		// então repetir a mesma chamada tende a travar de novo.
		if isStallError(err) {
			log.Printf("⏱️ [GEMINI] Conexão travada no modelo primário (%s) após %v. Escalando de imediato — repetir o mesmo endpoint não resolve stall.", c.Config.Model, attemptTimeout)
			break
		}

		if !isOverloadedError(err) {
			// Non-transient error (e.g. bad request): skip retries, go straight to fallback.
			log.Printf("⚠️ [GEMINI] Primary model (%s) failed with non-retryable error: %v. Escalating to fallback.", c.Config.Model, err)
			break
		}

		// Cota esgotada não é pico de uso: repetir em 2 s falha de novo e custava
		// quase 5 s por mensagem antes do fallback (medido em 2026-12-20).
		if espera := esperaDaCota(err); c.hasFallback() && espera > retryDelay {
			log.Printf("⛔ [GEMINI] Cota do primário (%s) esgotada, volta em %v. Indo direto ao fallback: %v", c.Config.Model, espera.Round(time.Second), err)
			break
		}

		if attempt < maxAttempts {
			log.Printf("♻️ [GEMINI] Primary model (%s) overloaded (attempt %d/%d), retrying in %v...", c.Config.Model, attempt, maxAttempts, retryDelay)
			time.Sleep(retryDelay)
		} else {
			log.Printf("⚠️ [GEMINI] Primary model (%s) exhausted after %d attempts: %v", c.Config.Model, maxAttempts, err)
		}
	}

	// Sobrecarga esgotada ou stall: abre o circuit breaker para que as próximas
	// chamadas (inclusive as da mesma mensagem) não paguem o ciclo de novo.
	if !skipPrimary && c.hasFallback() && (isOverloadedError(primaryErr) || isStallError(primaryErr)) {
		c.tripPrimaryCooldown(time.Now(), primaryErr)
	}

	// Linha agregável: permite responder "os timeouts são do modelo, da rede ou
	// do nosso prompt?" contando por motivo, em vez de ler log a log.
	primaryReason := FallbackReason("cooldown")
	if !skipPrimary {
		primaryReason = classifyFallbackReason(primaryErr)
	}
	log.Printf("telemetry event=llm_fallback motivo_do_fallback=%s modelo_primario=%s tentativas=%d",
		primaryReason, c.Config.Model, attempts)

	// 2. Escalate to Fallback Model (paid tier) only after primary is exhausted or non-retryable error
	if c.Config.FallbackModel != "" {
		log.Printf("🔄 [GEMINI] Escalating to fallback model: %s", c.Config.FallbackModel)
		resp, err := fn(c.Config.FallbackModel)
		if err == nil {
			return resp, c.Config.FallbackModel, nil
		}
		log.Printf("⚠️ [GEMINI] Fallback model (%s) also failed: %v", c.Config.FallbackModel, err)
		return nil, "", err
	} else if c.OpenAI != nil {
		fallbackModel := c.Config.OpenRouterModel
		if fallbackModel == "" {
			fallbackModel = "openrouter"
		}
		log.Printf("🔄 [GEMINI] Escalating to OpenRouter fallback model: %s", fallbackModel)
		resp, err := fn(fallbackModel)
		if err == nil {
			return resp, fallbackModel, nil
		}
		log.Printf("⚠️ [GEMINI] OpenRouter fallback model (%s) also failed: %v", fallbackModel, err)
		return nil, "", err
	}

	return nil, "", primaryErr
}

// isOverloadedError checks if the error is related to quota or high demand (429/503).
// Used by withFallback to decide whether a retry on the same provider is worthwhile.
func isOverloadedError(err error) bool {
	if err == nil {
		return false
	}
	errStr := strings.ToLower(err.Error())
	return strings.Contains(errStr, "429") ||
		strings.Contains(errStr, "503") ||
		strings.Contains(errStr, "resource_exhausted") ||
		strings.Contains(errStr, "overloaded") ||
		strings.Contains(errStr, "high demand") ||
		strings.Contains(errStr, "rate limit exceeded") ||
		strings.Contains(errStr, "currently experiencing high demand")
}

// isStallError identifica uma conexão que travou (deadline estourado), o que é
// diferente de sobrecarga declarada pelo servidor.
//
// A distinção vale tempo real. Medição de 2026-08-22 (121 chamadas): 7% das
// requisições travam e só morrem no timeout, e a latência dos casos travados
// não guarda relação com o tamanho do payload — chamadas do roteador, com
// payload mínimo, travam MAIS que as de 44KB. Ou seja, não é o servidor
// processando devagar: é a conexão que não responde.
//
// Repetir a mesma requisição no mesmo endpoint que acabou de ficar mudo por 25s
// é improvável de ajudar, e custava 25+2+25+2+25 = ~79s antes de escalar. Um
// 429/503, ao contrário, é o servidor dizendo "estou cheio agora" — aí repetir
// com backoff faz sentido.
func isStallError(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	errStr := strings.ToLower(err.Error())
	return strings.Contains(errStr, "context deadline exceeded") ||
		strings.Contains(errStr, "client.timeout")
}

// GenerateContentWithTools handles the interactive tool calling flow with history support.
// Deprecated: Use GenerateContent (LLMProvider interface) for new code.
func (c *Client) GenerateContentWithTools(ctx context.Context, question string, history []*genai.Content, tools []*genai.Tool, systemInstruction ...string) (*genai.GenerateContentResponse, *genai.Chat, string, error) {
	sysPrompt := prompt.ForIntent(llm.IntentChat, "", false)
	if len(systemInstruction) > 0 && systemInstruction[0] != "" {
		sysPrompt = systemInstruction[0]
	}

	op := func(modelName string) (any, error) {
		config := &genai.GenerateContentConfig{
			Tools: tools,
			SystemInstruction: &genai.Content{
				Parts: []*genai.Part{{Text: sysPrompt}},
			},
			Temperature: genai.Ptr[float32](0.2),
		}

		session, err := c.Client.Chats.Create(ctx, modelName, config, history)
		if err != nil {
			return nil, err
		}

		log.Printf("📡 [GEMINI SDK] Chamada (%s) com Tools e Memória (%d msgs) para: %s", modelName, len(history), question)
		resp, err := session.Send(ctx, &genai.Part{Text: question})
		if err != nil {
			return nil, err
		}
		return []any{resp, session}, nil
	}

	res, modelUsed, err := c.withFallback(op)
	if err != nil {
		return nil, nil, "", fmt.Errorf("send message error with fallback: %w", err)
	}

	result := res.([]any)
	return result[0].(*genai.GenerateContentResponse), result[1].(*genai.Chat), modelUsed, nil
}

// DescribeAgronomicImage is kept as a backward-compatible alias for DescribeImage.
// Deprecated: Use DescribeImage (LLMProvider interface) for new code.
func (c *Client) DescribeAgronomicImage(ctx context.Context, imageBytes []byte, mimeType string) (string, string, error) {
	return c.DescribeImage(ctx, imageBytes, mimeType)
}

// CallOpenRouter executes a completion request via OpenRouter (OpenAI-compatible).
// It converts agnostic history and tools to the OpenAI format before calling and returns an agnostic response.
// Se agnosticSchema for fornecido, ele será injetado como response_format no payload.
func (c *Client) CallOpenRouter(ctx context.Context, sysInst string, history []llm.MensagemAgnostica, agnosticTools []llm.FerramentaAgnostica, agnosticSchema map[string]interface{}) (llm.RespostaAgnostica, error) {
	start := time.Now()
	defer utils.TraceLatency("OpenRouter API", start)
	if c.OpenAI == nil {
		return llm.RespostaAgnostica{}, fmt.Errorf("OpenRouter client not initialized (check API Key)")
	}

	chamada := &chamadaOpenRouter{formato: agnosticSchema}
	ctx = context.WithValue(ctx, chaveChamadaOpenRouter{}, chamada)

	model := c.Config.OpenRouterModel
	if model == "" {
		model = "google/gemini-2.0-flash-001" // Default resiliente
	}

	// 1. Converter Histórico
	messages := llm.ParaOpenRouterHistory(sysInst, history)

	// 2. Converter Ferramentas
	var tools []openai.Tool
	for _, f := range agnosticTools {
		tools = append(tools, f.ParaOpenRouter())
	}

	log.Printf("📡 [OpenRouter] Chamada (%s) com %d ferramentas e %d msgs.", model, len(tools), len(messages))

	req := openai.ChatCompletionRequest{
		Model:    model,
		Messages: messages,
		Tools:    tools,
	}
	if agnosticSchema != nil {
		req.MaxTokens = maxTokensEstruturado
	}

	resp, err := c.OpenAI.CreateChatCompletion(ctx, req)

	if err != nil {
		return llm.RespostaAgnostica{}, fmt.Errorf("openrouter error: %w", err)
	}

	if len(resp.Choices) == 0 {
		return llm.RespostaAgnostica{}, fmt.Errorf("empty response from openrouter")
	}

	choice := resp.Choices[0].Message
	agnosticResp := llm.RespostaAgnostica{
		Texto:    choice.Content,
		Model:    resp.Model,
		Provider: "openrouter",
		Usage: llm.UsoMetadados{
			PromptTokens:     int32(resp.Usage.PromptTokens),
			CandidatesTokens: int32(resp.Usage.CompletionTokens),
			TotalTokens:      int32(resp.Usage.TotalTokens),
			CachedTokens:     cachedTokensFromDetails(resp.Usage.PromptTokensDetails),
			CacheWriteTokens: int32(chamada.cacheWriteTokens),
		},
	}

	for _, tc := range choice.ToolCalls {
		var args map[string]interface{}
		json.Unmarshal([]byte(tc.Function.Arguments), &args)

		agnosticResp.ToolCalls = append(agnosticResp.ToolCalls, llm.ChamadaFerramentaAgnostica{
			ID:   tc.ID,
			Nome: tc.Function.Name,
			Args: args,
		})
	}

	statusCode := 200 // default OK se não houver erro
	requestID := ctx.Value("raw_payload_id")
	reqIDStr := ""
	if requestID != nil {
		reqIDStr = fmt.Sprintf("%v", requestID)
	}

	retryCount := 0
	if n, ok := ctx.Value("retry_attempt").(int); ok {
		retryCount = n
	}

	retrievedChunks := 0
	if n, ok := ctx.Value("retrieved_chunks").(int); ok {
		retrievedChunks = n
	}

	// PromptVersion: atualmente vazio (""), pois ainda não há convenção ou fonte de verdade de versionamento de prompts no repositório.
	promptVersion := ""
	if v, ok := ctx.Value("prompt_version").(string); ok {
		promptVersion = v
	}

	inputTokens := int(agnosticResp.Usage.PromptTokens)
	outputTokens := int(agnosticResp.Usage.CandidatesTokens)
	costEst := pricing.Cost(agnosticResp.Model, inputTokens, outputTokens).CostUSD

	telemetry.LogLLMCall(telemetry.LLMCallTelemetry{
		RequestID:        reqIDStr,
		Model:            agnosticResp.Model,
		InputTokens:      inputTokens,
		OutputTokens:     outputTokens,
		LatencyMS:        time.Since(start).Milliseconds(),
		TimeToFirstToken: -1,
		StatusCode:       statusCode,
		TimeoutStage:     "", // O timeout_stage será preenchido no withFallback/caller se err != nil
		RetryCount:       retryCount,
		RetrievedChunks:  retrievedChunks,
		PromptVersion:    promptVersion,
		CostEstimate:     costEst,
	})

	return agnosticResp, nil
}

// maxTokensEstruturado limita as respostas em JSON (classificação, extração).
// Sem limite, o modelo já ficou 30 s escrevendo "0.0000…" num campo, até o prazo
// acabar: 11 mil tokens cobrados e jogados fora. Uma resposta normal tem perto
// de 130. Cortada, ela não passa na validação e a mensagem segue pela IA geral.
const maxTokensEstruturado = 2048

func configGoogle(sysInst string, tools []*genai.Tool, schema *genai.Schema) *genai.GenerateContentConfig {
	config := &genai.GenerateContentConfig{
		Tools: tools,
		SystemInstruction: &genai.Content{
			Parts: []*genai.Part{{Text: sysInst}},
		},
		Temperature: genai.Ptr[float32](0.2),
	}
	if schema != nil {
		config.ResponseMIMEType = "application/json"
		config.ResponseSchema = schema
		config.MaxOutputTokens = maxTokensEstruturado
	}
	return config
}

// CallGoogle executes a completion request via Google GenAI SDK.
// It converts agnostic history and tools to the Google format and returns an agnostic response.
// O parâmetro modelName é OBRIGATÓRIO e define qual modelo será efetivamente
// chamado. Antes esta função fixava c.Config.Model internamente, o que anulava
// silenciosamente todo o withFallback: ao "escalar" para o modelo de fallback,
// a chamada seguia batendo no primário que acabara de falhar.
func (c *Client) CallGoogle(ctx context.Context, modelName string, sysInst string, history []llm.MensagemAgnostica, agnosticTools []llm.FerramentaAgnostica, agnosticSchema *genai.Schema) (llm.RespostaAgnostica, error) {
	defer utils.TraceLatency("Google Gemini API", time.Now())
	if modelName == "" {
		modelName = c.Config.Model
	}
	var tools []*genai.Tool
	for _, f := range agnosticTools {
		tools = append(tools, f.ParaGoogle())
	}

	config := configGoogle(sysInst, tools, agnosticSchema)

	// Converter Histórico
	googleHistory := llm.ParaGoogleHistory(history)

	log.Printf("📡 [GEMINI SDK] Chamada (%s) com %d ferramentas e %d msgs de histórico (streaming).", modelName, len(tools), len(googleHistory))

	// streamCtx é derivado do ctx do chamador (que já carrega o attemptTimeout
	// de 25s/15s aplicado por newAttemptContext) — cancelStream() só é chamado
	// cedo no caso de stall por TTFT, nunca estende o prazo original.
	streamCtx, cancelStream := context.WithCancel(ctx)
	defer cancelStream()

	chunks := make(chan streamChunk, 4)
	go func() {
		defer close(chunks)
		for resp, err := range c.Client.Models.GenerateContentStream(streamCtx, modelName, googleHistory, config) {
			select {
			case chunks <- streamChunk{resp: resp, err: err}:
			case <-streamCtx.Done():
				return
			}
			if err != nil {
				return
			}
		}
	}()

	// DT-33 — instrumentação no nível do PROVIDER, e não de cada chamador.
	//
	// Existem 6 pontos que chamam o LLM (orquestrador, atalho de CHAT, roteador
	// de intenção, resumo de histórico…). Instrumentar um a um deixaria buracos:
	// o roteador, por exemplo, já foi observado levando 19s para classificar
	// "Olá, bom dia" com ZERO ferramentas — um dado que contraria a hipótese de
	// que só a carga explica os timeouts. Medindo aqui, nenhuma chamada escapa.
	startProvider := time.Now()
	agnosticResp, ttft, err := assembleFromStream(chunks, cancelStream, ttftStallTimeout, modelName)
	providerLatency := time.Since(startProvider)

	ttftMs := "stall"
	ttftMsMetric := int64(-1)
	if ttft >= 0 {
		ttftMs = fmt.Sprintf("%d", ttft.Milliseconds())
		ttftMsMetric = ttft.Milliseconds()
	}

	requestID := ctx.Value("raw_payload_id")
	reqIDStr := ""
	if requestID != nil {
		reqIDStr = fmt.Sprintf("%v", requestID)
	}

	retryCount := 0
	if n, ok := ctx.Value("retry_attempt").(int); ok {
		retryCount = n
	}

	retrievedChunks := 0
	if n, ok := ctx.Value("retrieved_chunks").(int); ok {
		retrievedChunks = n
	}

	// PromptVersion: atualmente vazio (""), pois ainda não há convenção ou fonte de verdade de versionamento de prompts no repositório.
	promptVersion := ""
	if v, ok := ctx.Value("prompt_version").(string); ok {
		promptVersion = v
	}

	if err != nil {
		log.Printf("telemetry event=llm_provider_call provider=google status=erro modelo=%s latency_ms=%d ttft_ms=%s ferramentas=%d msgs_historico=%d motivo=%s",
			modelName, providerLatency.Milliseconds(), ttftMs, len(tools), len(googleHistory), classifyFallbackReason(err))

		timeoutStage := ""
		if errors.Is(err, context.DeadlineExceeded) || strings.Contains(strings.ToLower(err.Error()), "deadline exceeded") {
			// Não temos como saber se foi retrieval/router/geração aqui apenas pelo context,
			// mas o caller logará o timeoutStage se souber. Deixamos vazio para err=timeout genérico e
			// injetaremos a inteligência da etapa onde o timeout foi criado.
			timeoutStage = "timeout_provider"
			if stage, ok := ctx.Value("timeout_stage").(string); ok {
				timeoutStage = stage
			}
		}

		costEst := pricing.Cost(modelName, 0, 0).CostUSD

		telemetry.LogLLMCall(telemetry.LLMCallTelemetry{
			RequestID:        reqIDStr,
			Model:            modelName,
			InputTokens:      0,
			OutputTokens:     0,
			LatencyMS:        providerLatency.Milliseconds(),
			TimeToFirstToken: ttftMsMetric,
			StatusCode:       500, // representação genérica de erro
			TimeoutStage:     timeoutStage,
			RetryCount:       retryCount,
			RetrievedChunks:  retrievedChunks,
			PromptVersion:    promptVersion,
			CostEstimate:     costEst,
		})

		return llm.RespostaAgnostica{}, err
	}

	log.Printf("telemetry event=llm_provider_call provider=google status=ok modelo=%s latency_ms=%d ttft_ms=%s ferramentas=%d msgs_historico=%d",
		modelName, providerLatency.Milliseconds(), ttftMs, len(tools), len(googleHistory))

	if agnosticResp.Texto == "" && len(agnosticResp.ToolCalls) == 0 {
		costEst := pricing.Cost(modelName, 0, 0).CostUSD
		telemetry.LogLLMCall(telemetry.LLMCallTelemetry{
			RequestID:        reqIDStr,
			Model:            modelName,
			InputTokens:      0,
			OutputTokens:     0,
			LatencyMS:        providerLatency.Milliseconds(),
			TimeToFirstToken: ttftMsMetric,
			StatusCode:       500,
			TimeoutStage:     "empty_candidates",
			RetryCount:       retryCount,
			RetrievedChunks:  retrievedChunks,
			PromptVersion:    promptVersion,
			CostEstimate:     costEst,
		})
		return llm.RespostaAgnostica{}, fmt.Errorf("no candidates in google response")
	}

	inputTokens := int(agnosticResp.Usage.PromptTokens)
	outputTokens := int(agnosticResp.Usage.CandidatesTokens)
	costEst := pricing.Cost(agnosticResp.Model, inputTokens, outputTokens).CostUSD

	telemetry.LogLLMCall(telemetry.LLMCallTelemetry{
		RequestID:        reqIDStr,
		Model:            agnosticResp.Model,
		InputTokens:      inputTokens,
		OutputTokens:     outputTokens,
		LatencyMS:        providerLatency.Milliseconds(),
		TimeToFirstToken: ttftMsMetric,
		StatusCode:       200,
		TimeoutStage:     "",
		RetryCount:       retryCount,
		RetrievedChunks:  retrievedChunks,
		PromptVersion:    promptVersion,
		CostEstimate:     costEst,
	})

	return agnosticResp, nil
}

// streamChunk carrega um item bruto do iterador de GenerateContentStream —
// existe só para poder passar pelo channel entre a goroutine que consome o
// SDK e o loop que monta a resposta.
type streamChunk struct {
	resp *genai.GenerateContentResponse
	err  error
}

// assembleFromStream consome os chunks de um GenerateContentStream e monta a
// RespostaAgnostica incrementalmente (texto, tool calls, thought signature,
// usage — sempre do último chunk que os traz). Extraída da CallGoogle para
// ser testável sem precisar de um *genai.Client real: o teste alimenta o
// channel `chunks` diretamente, com os atrasos que quiser simular.
//
// Detecta stall por TIME-TO-FIRST-TOKEN (DT-41-STREAM): se nenhum chunk
// chegar dentro de ttftTimeout, chama cancelStream (aborta a chamada real ao
// provider) e devolve um erro que envolve context.DeadlineExceeded — o mesmo
// contrato que isStallError/classifyFallbackReason já reconhecem, então
// withFallback escala de imediato, sem precisar de nenhuma mudança lá.
//
// ttft negativo (-1) sinaliza que nenhum chunk chegou a tempo (stall); caso
// contrário é o tempo até o primeiro chunk, útil mesmo em erros parciais
// (ex.: primeiro chunk chegou, stream caiu no meio).
func assembleFromStream(chunks <-chan streamChunk, cancelStream context.CancelFunc, ttftTimeout time.Duration, modelName string) (llm.RespostaAgnostica, time.Duration, error) {
	start := time.Now()
	ttftTimer := time.NewTimer(ttftTimeout)
	defer ttftTimer.Stop()

	agnosticResp := llm.RespostaAgnostica{
		Model:    modelName,
		Provider: "google",
	}
	gotFirst := false
	ttft := time.Duration(-1)

	for {
		select {
		case <-ttftTimer.C:
			if !gotFirst {
				cancelStream()
				return llm.RespostaAgnostica{}, -1, fmt.Errorf("gemini stream: nenhum token em %v (stall): %w", ttftTimeout, context.DeadlineExceeded)
			}
			// Já recebemos o primeiro chunk antes do timer disparar (corrida
			// entre o case do timer e o case do channel) — trata como chunk
			// normal na próxima iteração; o timer já foi consumido e não
			// dispara de novo.

		case cr, ok := <-chunks:
			if !ok {
				// Canal fechado sem erro explícito = stream terminou normalmente.
				return agnosticResp, ttft, nil
			}
			if !gotFirst {
				gotFirst = true
				ttft = time.Since(start)
				if !ttftTimer.Stop() {
					<-ttftTimer.C
				}
			}
			if cr.err != nil {
				return llm.RespostaAgnostica{}, ttft, cr.err
			}
			mergeStreamResponse(&agnosticResp, cr.resp)
		}
	}
}

// mergeStreamResponse acumula um chunk de GenerateContentResponse na resposta
// agnóstica em construção. Texto é concatenado (cada chunk traz um pedaço
// incremental); ModelVersion e Usage são sobrescritos pelo valor mais recente
// não-vazio, porque só o último chunk normalmente os traz completos.
func mergeStreamResponse(agnosticResp *llm.RespostaAgnostica, resp *genai.GenerateContentResponse) {
	if resp == nil || len(resp.Candidates) == 0 {
		return
	}
	candidate := resp.Candidates[0]
	if candidate.Content != nil {
		for _, part := range candidate.Content.Parts {
			if part.Text != "" {
				agnosticResp.Texto += part.Text
			}
			if part.ThoughtSignature != nil {
				agnosticResp.ThoughtSignature = base64.StdEncoding.EncodeToString(part.ThoughtSignature)
			}
			if part.FunctionCall != nil {
				agnosticResp.ToolCalls = append(agnosticResp.ToolCalls, llm.ChamadaFerramentaAgnostica{
					Nome: part.FunctionCall.Name,
					Args: part.FunctionCall.Args,
				})
			}
		}
	}
	if resp.ModelVersion != "" {
		agnosticResp.Model = resp.ModelVersion
	}
	if resp.UsageMetadata != nil {
		agnosticResp.Usage = llm.UsoMetadados{
			PromptTokens:     resp.UsageMetadata.PromptTokenCount,
			CandidatesTokens: resp.UsageMetadata.CandidatesTokenCount,
			TotalTokens:      resp.UsageMetadata.TotalTokenCount,
			// CachedContentTokenCount só é != 0 quando a chamada usa Context
			// Caching explícito (Task 2 do relatório) — sem cache configurado,
			// o SDK devolve 0, que é o valor correto (não há o que descontar).
			CachedTokens: resp.UsageMetadata.CachedContentTokenCount,
		}
	}
}

// EvaluateEvidenceListwise evaluates a list of retrieved chunks against a query.
func (c *Client) EvaluateEvidenceListwise(ctx context.Context, query string, chunks []string) (llm.MetaRAGResult, error) {
	var emptyResult llm.MetaRAGResult
	if len(chunks) == 0 {
		return emptyResult, nil
	}

	// 1. Format input for the evaluator
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("Pergunta do Usuário: %s\n\n", query))
	sb.WriteString("Lista de Evidências:\n")
	for i, chunk := range chunks {
		sb.WriteString(fmt.Sprintf("--- Evidência %d ---\n%s\n\n", i, chunk))
	}
	input := sb.String()

	sysInst := prompt.MetaRAGJudgePrompt()

	// 2. Reflect schema
	jsonSchemaBytes, err := schema.Reflect[llm.MetaRAGResult]()
	if err != nil {
		return emptyResult, fmt.Errorf("failed to reflect MetaRAGResult schema: %w", err)
	}

	googleSchema, err := schema.ForGoogle(jsonSchemaBytes)
	if err != nil {
		return emptyResult, fmt.Errorf("failed to generate Google schema: %w", err)
	}

	openRouterSchema, err := schema.ForOpenRouter(jsonSchemaBytes, "MetaRAGResult")
	if err != nil {
		return emptyResult, fmt.Errorf("failed to generate OpenRouter schema: %w", err)
	}

	// 3. Operation closure
	op := func(modelName string) (any, error) {
		if strings.Contains(modelName, "/") || c.OpenAI != nil {
			if modelName == c.Config.Model || modelName == c.Config.FallbackModel {
				return c.CallGoogle(ctx, modelName, sysInst, []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: input}}, nil, googleSchema)
			}
			return c.CallOpenRouter(ctx, sysInst, []llm.MensagemAgnostica{
				{Role: llm.PapelUser, Content: input},
			}, nil, openRouterSchema)
		}
		return c.CallGoogle(ctx, modelName, sysInst, []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: input}}, nil, googleSchema)
	}

	// 4. Run with fallback
	res, _, err := c.withFallback(op)
	if err != nil {
		return emptyResult, fmt.Errorf("evaluation model call failed: %w", err)
	}

	agnosticResp := res.(llm.RespostaAgnostica)
	result, err := schema.DecodeAndValidate[llm.MetaRAGResult](agnosticResp.Texto)
	if err != nil {
		log.Printf("⚠️ [META-RAG] Validation error: %v", err)
		return emptyResult, fmt.Errorf("schema decode/validation error: %w", err)
	}

	return result, nil
}

// ChatRaw sends a raw chat completion request to the provider.
func (c *Client) ChatRaw(ctx context.Context, req llm.ChatRequest) (llm.ChatResponse, error) {
	// For Gemini, we might route to OpenRouter or implement directly.
	// We'll stub this out for now since the Judge explicitly uses OpenAIAdapter.
	return llm.ChatResponse{}, fmt.Errorf("ChatRaw not implemented for Gemini adapter yet")
}

// newAttemptContext monta o contexto de uma tentativa.
//
// isPrimary=true  → deriva do pai: respeita o prazo do turno, nunca o estende.
// isPrimary=false → escalada: prazo próprio e curto, imune ao pai já vencido.
func newAttemptContext(parent context.Context, isPrimary bool) (context.Context, context.CancelFunc) {
	if isPrimary {
		return context.WithTimeout(parent, attemptTimeout)
	}
	return context.WithTimeout(context.WithoutCancel(parent), fallbackTimeout)
}
