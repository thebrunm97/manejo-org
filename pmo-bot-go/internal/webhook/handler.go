package webhook

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"os"
	"path/filepath"
	"strconv"

	"github.com/Flagsmith/flagsmith-go-client/v3"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/thebrunm97/pmo-bot-go/internal/adapter/evolution"
	"github.com/thebrunm97/pmo-bot-go/internal/groq"
	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/state"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/telemetry"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
	"golang.org/x/time/rate"
)

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

type Config struct {
	Token         string
	MaxMessageAge float64
	// MaxDelayedAge (segundos) é o limite estendido para mensagens do mesmo dia
	// que chegaram atrasadas — ver antigaDemais. Zero desliga a extensão.
	MaxDelayedAge   float64
	GroqClient      *groq.Client
	SupabaseClient  *supabase.Client
	WhatsAppClient  ports.ChannelSender
	LLMClient       llm.LLMProvider
	TtsClient       ports.Synthesizer
	MCPServer       *mcp.Server
	HistoryManager  *history.Manager
	FlagsmithClient *flagsmith.Client
	MemoryCache     ports.MemoryCacheService

	// HITLController handles SIM/NÃO producer responses for high-risk tool approvals.
	// If nil, HITL interception is disabled.
	HITLController guardrails.HITLHandler

	// HarnessQueue é a fila PostgreSQL durável (Harness de Produção).
	// Se nil, o handler opera em modo legado (goroutine direta).
	HarnessQueue interface {
		Enqueue(ctx context.Context, msg ports.IncomingEnvelope) error
	}

	EnableFastRouter       bool
	EnableFastRouterShadow bool
	FastRouterTimeoutMS    int

	WorkerCount int
	QueueSize   int

	// ConnectionEvents recebe eventos de CONNECTION (Disconnected,
	// ConnectFailure, LoggedOut, Connected, QRCode) — o self-heal do DT-53,
	// quando ligado. Se nil, esses eventos continuam sendo só ignorados, como
	// sempre foram.
	ConnectionEvents ports.ConnectionEventNotifier

	// InboundLimiter limita mensagens por telefone na entrada. Diferente do
	// 429 de fila cheia mais abaixo, que é uma proteção global do processo,
	// este limite é por produtor: sem ele, um único telefone em loop consome a
	// capacidade de todos os tenants.
	//
	// Se nil, NewHandler substitui por ports.NoopRateLimiter.
	InboundLimiter ports.RateLimiter

	// WarningLimiter é usado como debouncer para evitar spam de mensagens
	// de aviso via WhatsApp quando o usuário excede a cota ou a fila enche.
	// Se nil, avisos silenciosamente falham o limite (ou seja, não envia nada).
	WarningLimiter ports.RateLimiter

	// FotosPorDia é quantas fotos o bot lê por telefone em um dia; 0 desliga a
	// leitura. FotoLimiter conta (chave com o dia); nil não limita.
	FotosPorDia int
	FotoLimiter ports.RateLimiter
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

// Handler is the webhook HTTP handler.
type Handler struct {
	cfg        Config
	limiter    *rate.Limiter
	legacyPool *MemoryWorkerPool
}

// NewHandler creates a new webhook handler with the given config and Groq client.
func NewHandler(cfg Config) *Handler {
	if cfg.MaxMessageAge == 0 {
		cfg.MaxMessageAge = 600
	}
	if cfg.InboundLimiter == nil {
		cfg.InboundLimiter = ports.NoopRateLimiter{}
	}
	if cfg.WarningLimiter == nil {
		cfg.WarningLimiter = ports.NoopRateLimiter{}
	}
	if cfg.FotoLimiter == nil {
		cfg.FotoLimiter = ports.NoopRateLimiter{}
	}
	h := &Handler{
		cfg:     cfg,
		limiter: rate.NewLimiter(rate.Every(4*time.Second), 1), // 1 req a cada 4s = 15 RPM
	}

	if cfg.HITLController != nil {
		state.SetResponderPendente(h.responderPorAudio)
	}

	// Initialize the legacy memory worker pool
	h.legacyPool = NewMemoryWorkerPool(cfg.WorkerCount, cfg.QueueSize, h)
	h.legacyPool.Start()

	// Ticker único para limpeza do dedup in-memory (previne memory leaks)
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		for range ticker.C {
			now := time.Now()
			processedMu.Range(func(key, val interface{}) bool {
				if ts, ok := val.(time.Time); ok && now.Sub(ts) > 5*time.Minute {
					processedMu.Delete(key)
				}
				return true
			})
		}
	}()

	return h
}

// ---------------------------------------------------------------------------
// Session-Level Mutex & Message Deduplication (Security Fix)
// ---------------------------------------------------------------------------

var (
	processedMu sync.Map // map[msgID]time.Time — dedup by message ID
)

// RegisterRoutes registers the webhook routes on the Gin engine.
func (h *Handler) RegisterRoutes(r *gin.Engine) {
	r.POST("/webhook", h.handleWebhook)
	r.POST("/webhook/evolution", h.handleWebhook)    // Primary route for Evolution API
	r.POST("/api/:session/webhook", h.handleWebhook) // Fallback for session-prefixed webhooks
	r.POST("/knowledge/upload", h.handleKnowledgeUpload)
	r.GET("/health", h.handleHealth)
}

// SetWhatsAppClient updates the WhatsApp client (used for lazy reconnection).
func (h *Handler) SetWhatsAppClient(c ports.ChannelSender) {
	h.cfg.WhatsAppClient = c
}

// SetConnectionEventNotifier liga o self-heal (DT-53) depois do handler já
// construído — mesmo padrão do SetWhatsAppClient, necessário porque em
// cmd/server/main.go o healer só existe depois que o webhook.Handler já foi
// criado e registrado nas rotas.
func (h *Handler) SetConnectionEventNotifier(n ports.ConnectionEventNotifier) {
	h.cfg.ConnectionEvents = n
}

// handleWebhook processes incoming Evolution API messages.
// REGRA DE OURO: Always returns HTTP 200 to avoid sender retry loops.
func (h *Handler) handleWebhook(c *gin.Context) {
	log.Println("🔍 [DEBUG] handleWebhook ENTERED")

	// 1. Token validation — só via header Authorization: Bearer <token>.
	//
	// Antes também aceitava ?token=... na query string. Isso expunha o
	// segredo em logs de proxy/acesso, histórico e na própria URL registrada
	// em texto plano no banco da Evolution — e o token nunca era mais que
	// isso, uma comparação de string, sem nenhuma amarra criptográfica ao
	// corpo da requisição. Mover para header não resolve essa segunda parte
	// (para isso seria preciso uma assinatura real sobre o corpo, que a
	// Evolution ainda não calcula na entrega de webhook — só nas próprias
	// chamadas de licença), mas fecha o vazamento por URL, que é o vetor de
	// exposição mais barato de explorar sem querer.
	token := ""
	if auth := c.GetHeader("Authorization"); len(auth) > 7 && auth[:7] == "Bearer " {
		token = auth[7:]
	}

	if !h.verifyToken(token) {
		telemetry.WebhookRequestsTotal.WithLabelValues("unauthorized", "evolution").Inc()
		// Nunca logar o valor do token recebido, nem em falha — evita que uma
		// tentativa quase-certa (ex.: erro de digitação de quem configura)
		// vaze o segredo real em texto plano nos logs estruturados.
		slog.Warn("Token inválido — acesso negado")
		c.JSON(http.StatusOK, gin.H{"status": "token_invalid", "error": "Access Denied"})
		return
	}

	// 2. Parse the Evolution payload via Adapter
	rawBody, _ := c.GetRawData()

	// DT-53: eventos de CONNECTION (Disconnected, LoggedOut, QRCode...) não são
	// mensagens — ParseWebhook abaixo vai descartá-los de propósito. Espiamos o
	// tipo ANTES disso pra alimentar o self-heal, sem interferir no caminho de
	// mensagens: a checagem devolve "" pra qualquer coisa que não interesse, e
	// o restante do handler segue idêntico.
	if h.cfg.ConnectionEvents != nil {
		if evento := evolution.ExtractEventType(rawBody); evento != "" {
			h.cfg.ConnectionEvents.NotificarEvento(evento)
		}
	}

	payload, err := evolution.ParseWebhook(rawBody)
	if err != nil {
		telemetry.WebhookRequestsTotal.WithLabelValues("parse_error", "evolution").Inc()
		slog.Error("Falha no Parse do Webhook", "error", err)
		c.JSON(http.StatusOK, gin.H{"status": "parse_error", "error": err.Error()})
		return
	}

	if payload == nil {
		log.Println("⏭️ Evento ignorado (não é Message ou messages.upsert)")
		c.JSON(http.StatusOK, gin.H{"status": "ignored_event"})
		return
	}

	adm := h.admitirMensagem(c.Request.Context(), payload, rawBody, canalHTTP)
	switch adm.status {
	case admSemConteudo:
		c.JSON(http.StatusOK, gin.H{"status": "received", "note": "media not supported yet"})
	case admDuplicada:
		c.JSON(http.StatusOK, gin.H{"status": "duplicate"})
	case admAntiga:
		c.JSON(http.StatusOK, gin.H{"status": "ignored_old", "age": adm.idade})
	case admPausada:
		c.JSON(http.StatusOK, gin.H{"status": "ignored_bot_paused"})
	case admLimitada:
		c.Header("Retry-After", strconv.Itoa(int(adm.retryAfter.Seconds())+1))
		c.JSON(http.StatusTooManyRequests, gin.H{
			"status":      "rate_limited",
			"retry_after": adm.retryAfter.Seconds(),
		})
	case admHITL:
		c.JSON(http.StatusOK, gin.H{"status": "hitl_processed"})
	case admFilaCheia:
		c.JSON(http.StatusTooManyRequests, gin.H{"status": "queue_full"})
	default:
		slog.Info("Webhook 200 OK",
			slog.String("msg_id", payload.ID),
			slog.String("from", payload.From),
		)
		c.JSON(http.StatusOK, gin.H{
			"status": "processed",
			"from":   payload.From,
		})
	}
}

// Shutdown initiates a graceful shutdown of the handler components.
func (h *Handler) Shutdown(ctx context.Context) error {
	log.Println("⚠️ [Handler] Iniciando shutdown do Handler...")
	if h.legacyPool != nil {
		return h.legacyPool.Shutdown(ctx)
	}
	return nil
}

// handleHealth is a simple liveness probe.
func (h *Handler) handleHealth(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

// handleHITLResponse processes a normalized APPROVE/REJECT reply from a producer.
// It checks first for pending Two-Phase Commit mutation drafts (Fase 2.2),
// then falls back to legacy single-tool HITL records.
// If an affirmative/rejection response was explicit but no draft exists or is expired,
// it informs the user and returns true to short-circuit.
// textoNoPainel: a mensagem do produtor já foi gravada em messages.
func (h *Handler) handleHITLResponse(phone, texto string, verdict HITLVerdict, textoNoPainel bool) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	phone = utils.SanitizePhone(phone)

	// 1. Resolve active profile to obtain PMO ID
	var pmoID int64
	var userID string
	var profile *supabase.Profile
	if h.cfg.SupabaseClient != nil {
		var err error
		profile, err = h.cfg.SupabaseClient.GetProfileByPhone(phone)
		if err == nil && profile != nil {
			pmoID = int64(profile.PmoAtivoID)
			userID = profile.ID
		}
	}

	// Sem cadastro, não existe rascunho ou aprovação HITL possível — um
	// "SIM"/"NÃO" nesse caso é resposta a uma pergunta de outro fluxo (ex.:
	// onboarding perguntando "você já tem cadastro?"), não uma confirmação
	// de rascunho. Sem este corte, esse handler sequestrava a resposta e
	// respondia com "não encontrei rascunho pendente", impedindo o
	// onboarding de avançar (visto em produção com número sem cadastro).
	if userID == "" {
		return false
	}

	// 2. Check for pending Two-Phase Commit mutation draft (Fase 2.2)
	if pmoID > 0 {
		draft, err := h.cfg.HITLController.FindPendingDraft(ctx, phone, pmoID)
		if err != nil {
			log.Printf("⚠️ [HITL] Erro ao buscar rascunho pendente para %s (PMO %d): %v", phone, pmoID, err)
		} else if draft != nil {
			log.Printf("🔔 [HITL] Rascunho encontrado: draft_id=%s phone=%s verdict=%s", draft.ID, phone, verdict)

			if verdict == HITLVerdictReject {
				if err := h.cfg.HITLController.RejectDraft(ctx, draft.ID); err != nil {
					log.Printf("⚠️ [HITL] Erro ao rejeitar rascunho: %v", err)
				}
				if h.cfg.WhatsAppClient != nil {
					_ = h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: phone, Type: ports.OutboundTypeText, Text: porPais(phone, "✅ Rascunho de operações cancelado. Nenhuma alteração foi salva no sistema.", "✅ Cancelado. Nada foi guardado no seu caderno.")})
				}
				return true
			}

			if verdict == HITLVerdictApprove {
				if mcp.LoteBarrado(profile, draft.Operations) {
					if err := h.cfg.HITLController.RejectDraft(ctx, draft.ID); err != nil {
						log.Printf("⚠️ [HITL] Erro ao rejeitar rascunho: %v", err)
					}
					if h.cfg.WhatsAppClient != nil {
						_ = h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: phone, Type: ports.OutboundTypeText, Text: "Não salvei nada. " + mcp.TextoSoDono(phone)})
					}
					return true
				}
				commitRes, err := h.cfg.HITLController.CommitDraft(ctx, draft.ID, userID, pmoID)
				if err != nil {
					log.Printf("❌ [HITL] Erro técnico no commit do rascunho %s: %v", draft.ID, err)
					if h.cfg.WhatsAppClient != nil {
						_ = h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: phone, Type: ports.OutboundTypeText, Text: "⚠️ Ocorreu um erro técnico ao registrar as operações. Por favor, tente novamente."})
					}
					return true
				}

				if commitRes.Status == "failed" {
					log.Printf("⚠️ [HITL] Commit falhou para rascunho %s: %s", draft.ID, commitRes.ErrorDetail)
					if h.cfg.WhatsAppClient != nil {
						errMsg := fmt.Sprintf("⚠️ Não foi possível salvar o lote de operações: %s\n\nPor favor, envie novamente com os dados ajustados.", commitRes.ErrorDetail)
						_ = h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: phone, Type: ports.OutboundTypeText, Text: errMsg})
					}
					return true
				}

				if commitRes.Status == "expired" {
					log.Printf("⚠️ [HITL] Rascunho %s expirou antes da confirmação", draft.ID)
					if h.cfg.WhatsAppClient != nil {
						_ = h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: phone, Type: ports.OutboundTypeText, Text: "⚠️ O tempo limite para confirmação deste rascunho (45 minutos) expirou. Por favor, envie novamente as informações da operação."})
					}
					return true
				}

				// Sucesso
				log.Printf("✅ [HITL] Rascunho %s aprovado e comitado com sucesso", draft.ID)
				if h.cfg.WhatsAppClient != nil {
					texto := porPais(phone, "✅ *Operações confirmadas e registradas com sucesso!*\n\n🌱 Seu caderno de campo e registros foram atualizados.", "✅ *Registos confirmados e guardados.*\n\n🌱 O seu caderno de campo foi atualizado.")
					_ = h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: phone, Type: ports.OutboundTypeText, Text: texto})
				}
				return true
			}
		}
	}

	// 3. Registros avulsos à espera (hitl_pending). Mais de um só quando a mesma
	// pergunta pediu confirmação de todos ("comprei adubo e colhi tomate"):
	// cada mensagem nova cancela os anteriores.
	var respostas []string
	for len(respostas) < maxConfirmacoes {
		rec, err := h.cfg.HITLController.FindPendingByPhone(ctx, phone)
		if err != nil {
			log.Printf("⚠️ [HITL] Erro ao buscar aprovação para %s: %v", phone, err)
			break
		}
		if rec == nil {
			break
		}
		if verdict == HITLVerdictReject {
			if err := h.cfg.HITLController.CancelarPendentes(ctx, phone); err != nil {
				log.Printf("⚠️ [HITL] Erro ao rejeitar: %v", err)
			}
			respostas = append(respostas, porPais(phone, "✅ Cancelado. Não salvei o que esperava o seu SIM.", "✅ Cancelado. Não guardei o que esperava o seu SIM.")+
				h.lembretesQueFicam(ctx, phone, rec))
			break
		}
		msg, encerrado := h.executarConfirmado(ctx, phone, rec)
		respostas = append(respostas, msg)
		if !encerrado {
			break // continua "waiting": tentar de novo aqui daria laço
		}
	}
	if len(respostas) == 0 {
		return false
	}
	log.Printf("telemetry event=confirmacao_sem_ia verdict=%s registros=%d", verdict, len(respostas))
	h.responderConfirmacao(phone, texto, strings.Join(respostas, "\n\n"), textoNoPainel)
	return true
}

// lembretesQueFicam avisa que o "Não" ao registro não cancelou o lembrete pedido
// na mesma mensagem. Ele é criado segundos antes do pedido de confirmação, e
// cada mensagem nova encerra o pedido: depois dele não há outro.
func (h *Handler) lembretesQueFicam(ctx context.Context, phone string, rec *guardrails.HITLRecord) string {
	expira, err := time.Parse(time.RFC3339, rec.ExpiresAt)
	if err != nil || h.cfg.SupabaseClient == nil {
		return ""
	}
	pedido := expira.Add(-guardrails.ValidadeConfirmacao)
	ls, err := h.cfg.SupabaseClient.LembretesCriadosDesde(ctx, rec.UserID, pedido.Add(-time.Minute))
	if err != nil {
		log.Printf("⚠️ [HITL] Lembretes não consultados no cancelamento: %v", err)
		return ""
	}
	agora := time.Now().In(utils.FusoDoTelefone(phone))
	var b strings.Builder
	for _, l := range ls {
		fmt.Fprintf(&b, "\n\n🔔 O lembrete continua agendado: %s, %s.", l.Texto, mcp.DiaPorExtenso(l.Quando.In(agora.Location()), agora))
	}
	return b.String()
}

// responderPorAudio trata o "sim" falado, depois da transcrição.
func (h *Handler) responderPorAudio(phone, texto string) bool {
	verdict := ClassifyHITLResponse(texto)
	return verdict != HITLVerdictAmbiguous && h.handleHITLResponse(phone, texto, verdict, true)
}

// maxConfirmacoes limita quantos registros um único SIM grava.
const maxConfirmacoes = 10

// executarConfirmado grava o registro que o produtor acabou de confirmar.
// encerrado=false quando o pedido continua à espera no banco.
func (h *Handler) executarConfirmado(ctx context.Context, phone string, rec *guardrails.HITLRecord) (msg string, encerrado bool) {
	log.Printf("🔔 [HITL] Confirmado: token=%s tool=%s phone=%s", rec.ID, rec.ToolName, phone)
	toolName, toolArgs, err := h.cfg.HITLController.Approve(ctx, rec.ID)
	if err != nil {
		log.Printf("❌ [HITL] Erro ao aprovar: %v", err)
		return "⚠️ Ocorreu um erro ao processar sua confirmação. Por favor, tente registrar novamente.", false
	}

	toolCtx, toolCancel := context.WithTimeout(ctx, 20*time.Second)
	defer toolCancel()

	// Perfil completo: a ferramenta precisa da propriedade ativa e do
	// telefone (moeda, limites). Antes ia só ID+PMO, e a compra caía
	// sem propriedade.
	profile := &supabase.Profile{ID: rec.UserID, Telefone: phone}
	if h.cfg.SupabaseClient != nil {
		if p, err := h.cfg.SupabaseClient.GetProfileByPhone(phone); err == nil && p != nil && p.ID == rec.UserID {
			profile = p
		}
	}
	if rec.PmoID != nil {
		profile.PmoAtivoID = *rec.PmoID // o PMO que o produtor confirmou
	}

	// O produtor acabou de responder SIM: é a confirmação que a trava
	// RequiresConfirmation da ferramenta exige. Sem isto a ferramenta
	// devolvia a instrução interna "Você DEVE pedir permissão...".
	if toolArgs == nil {
		toolArgs = map[string]interface{}{}
	}
	toolArgs["confirmed"] = true

	// O banco lê a chave do contexto, não dos argumentos. Sem ela, dois registros
	// da mesma mensagem parecem o mesmo e só o primeiro é gravado (DT-176).
	if chave, _ := toolArgs["idempotency_key"].(string); chave != "" {
		toolCtx = context.WithValue(toolCtx, "idempotency_key", chave)
	}

	result, toolErr := h.cfg.MCPServer.CallToolWithGuard(toolCtx, mcp.NewLoopGuard(3), toolName, toolArgs, profile)
	if toolErr != nil {
		log.Printf("❌ [HITL] Execução da ferramenta %s falhou: %v", toolName, toolErr)
		return "❌ Não consegui fazer o registro. Por favor, envie de novo.", true
	}

	msg, ok := mensagemDoResultadoAprovado(result)
	if utils.EhMocambique(phone) {
		msg = resultadoMZ.Replace(msg)
	}
	if !ok {
		log.Printf("❌ [HITL] Ferramenta %s não gravou após SIM: %v", toolName, result)
	} else if p := state.IniciarComplementoCompra(h.cfg.HistoryManager, phone, result); p != "" {
		msg += "\n\n" + p
	}
	return msg, true
}

// responderConfirmacao envia o resultado e o guarda na conversa e no painel.
// Sem a conversa, a IA veria o pedido ainda em aberto e poderia gravar de novo.
func (h *Handler) responderConfirmacao(phone, texto, resposta string, textoNoPainel bool) {
	if h.cfg.HistoryManager != nil {
		h.cfg.HistoryManager.AddMessage(phone, "user", texto)
		h.cfg.HistoryManager.AddMessage(phone, "assistant", resposta)
	}
	if h.cfg.WhatsAppClient != nil {
		if err := h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: phone, Type: ports.OutboundTypeText, Text: resposta}); err != nil {
			log.Printf("⚠️ [HITL] Resultado da confirmação não enviado: %v", err)
		}
	}
	if h.cfg.SupabaseClient != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		msgs := []supabase.MessageInsert{{Phone: phone, Content: resposta, Role: "assistant"}}
		if !textoNoPainel {
			msgs = append([]supabase.MessageInsert{{Phone: phone, Content: texto, Role: "user"}}, msgs...)
		}
		for _, m := range msgs {
			if err := h.cfg.SupabaseClient.InsertMessage(ctx, m); err != nil {
				log.Printf("⚠️ [HITL] Confirmação fora do histórico do painel: %v", err)
			}
		}
	}
}

// resultadoMZ passa o texto fixo do resultado para o português de Moçambique,
// como o pedido de confirmação já faz (ptMZ, em state).
var resultadoMZ = strings.NewReplacer(
	"registrad", "registad", "o registro", "o registo", "Registro confirmado", "Registo confirmado",
	"salva com sucesso", "guardada com sucesso", "Gravei ", "Guardei ", "gravado", "guardado", "gravar", "guardar",
)

// mensagemDoResultadoAprovado traduz o retorno da ferramenta executada após o
// SIM em texto para o produtor. ok=false quando não gravou: nesse caso nunca
// repassa "message" de status interno (instruções escritas para o LLM).
func mensagemDoResultadoAprovado(result interface{}) (string, bool) {
	falha := "❌ Não consegui fazer o registro. Por favor, envie de novo."
	switch r := result.(type) {
	case string:
		t := strings.TrimSpace(r)
		if t == "" {
			break
		}
		if low := strings.ToLower(t); strings.HasPrefix(low, "erro") {
			return falha, false
		}
		return "✅ " + t, true
	case map[string]interface{}:
		status, _ := r["status"].(string)
		switch status {
		case "", "success", "already_processed":
			if m, _ := r["message"].(string); m != "" {
				return "✅ " + m, true
			}
		case mcp.StatusRecusado:
			if m, _ := r["message"].(string); m != "" {
				return "ℹ️ " + m, false
			}
		default:
			return falha, false
		}
	case *ports.BatchResult:
		if r == nil || len(r.Sucessos) == 0 {
			return falha, false
		}
		if len(r.Erros) > 0 {
			var itens []string
			for _, e := range r.Erros { // "Erro no item 2 (Colheita): detalhe técnico"
				item, _, _ := strings.Cut(e, "):")
				itens = append(itens, strings.TrimPrefix(item, "Erro no ")+")")
			}
			return fmt.Sprintf("⚠️ Gravei %d de %d. Não consegui gravar: %s. Por favor, envie de novo só o que faltou.",
				len(r.Sucessos), len(r.Sucessos)+len(r.Erros), strings.Join(itens, ", ")), true
		}
	}
	return "✅ *Registro confirmado e gravado.*", true
}

// processLegacy executa o fluxo de processamento legado (goroutine direta, sem persistência).
// Usado quando HARNESS_ENABLED=false ou como fallback automático se o Enqueue falhar.
// O comportamento é idêntico ao que existia antes do Harness.
func (h *Handler) processLegacy(msg ports.IncomingEnvelope) {
	log.Printf("[ASYNC] Iniciando Agentic Loop em background...")

	defer func() {
		if r := recover(); r != nil {
			log.Printf("🔥 [CRITICAL] Panic no processamento legado: %v", r)
			h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: msg.From, Type: ports.OutboundTypeText, Text: "⚠️ Ocorreu um erro crítico inesperado. Minha equipe foi avisada."})
			if msg.RawPayloadID != "" {
				ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				defer cancel()
				_ = h.cfg.SupabaseClient.UpdateRawPayloadStatus(ctx, msg.RawPayloadID, "FAILED", fmt.Sprintf("panic: %v", r))
			}
		}
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	if msg.RawPayloadID != "" {
		ctx = context.WithValue(ctx, "raw_payload_id", msg.RawPayloadID)
	}

	routerCfg := state.RouterConfig{
		EnableFastRouter:       h.cfg.EnableFastRouter,
		EnableFastRouterShadow: h.cfg.EnableFastRouterShadow,
		FastRouterTimeoutMS:    h.cfg.FastRouterTimeoutMS,
	}

	// Mantém "digitando..." vivo durante todo o processamento — um único tiro
	// aqui expirava aos 15s (delay do Evolution) e deixava o produtor sem
	// feedback pelo resto de uma chamada de LLM/RAG que costuma levar bem mais.
	stopTyping := ports.KeepTyping(ctx, h.cfg.WhatsAppClient, "", msg.From)
	result := state.ProcessMessage(ctx, msg, h.cfg.SupabaseClient, h.cfg.GroqClient, h.cfg.WhatsAppClient, h.cfg.LLMClient, h.cfg.TtsClient, h.cfg.MCPServer, h.cfg.HistoryManager, h.cfg.FlagsmithClient, routerCfg, h.cfg.MemoryCache)
	stopTyping()
	if msg.RawPayloadID != "" {
		if !result.Success {
			log.Printf("⚠️ [LEGACY] Processing completed with issues: %s", result.Reason)
			_ = h.cfg.SupabaseClient.UpdateRawPayloadStatus(ctx, msg.RawPayloadID, "FAILED", result.Reason)
		} else {
			_ = h.cfg.SupabaseClient.UpdateRawPayloadStatus(ctx, msg.RawPayloadID, "PROCESSED", "")
		}
	} else if !result.Success {
		log.Printf("⚠️ [LEGACY] Processing completed with issues: %s", result.Reason)
	}
}

// maxKnowledgeUploadBytes limita o tamanho de upload de PDFs para a base de
// conhecimento (DT-85). 20MB cobre PMOs longos com fotos sem abrir a porta
// para um upload sem limite travar disco/memória do processo.
const maxKnowledgeUploadBytes = 20 << 20 // 20MB

// sanitizeUploadFilename reduz um nome de arquivo vindo do multipart a algo
// seguro para usar em filepath.Join (DT-84). filepath.Base descarta qualquer
// componente de diretório (bloqueia "../../etc/passwd" e afins); o restante
// mantém só letras, dígitos, ponto, hífen e underscore, e cai num nome padrão
// se sobrar vazio.
func sanitizeUploadFilename(name string) string {
	base := filepath.Base(name)
	var b strings.Builder
	for _, r := range base {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	safe := b.String()
	if safe == "" || safe == "." || safe == ".." {
		return "upload.pdf"
	}
	return safe
}

// handleKnowledgeUpload handles the knowledge base update via PDF upload
func (h *Handler) handleKnowledgeUpload(c *gin.Context) {
	// 1. Basic Token Check — só via header Authorization: Bearer <token>.
	// DT-83: query string ?token=... vazava o segredo em logs de proxy/acesso
	// e histórico de URL, mesmo problema já corrigido no handleWebhook irmão.
	token := ""
	if auth := c.GetHeader("Authorization"); len(auth) > 7 && auth[:7] == "Bearer " {
		token = auth[7:]
	}
	if !h.verifyToken(token) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Access Denied"})
		return
	}

	// 2. Parse PMO ID (required — DT-82)
	pmoIDStr := c.PostForm("pmo_id")
	if pmoIDStr == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "pmo_id é obrigatório"})
		return
	}
	pmoID, err := strconv.ParseInt(pmoIDStr, 10, 64)
	if err != nil || pmoID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "pmo_id inválido"})
		return
	}

	// --- QUOTA CHECK ---
	tier, count, err := h.cfg.SupabaseClient.GetIngestionStats(pmoID)
	if err == nil {
		if tier != "pro" && count >= 3 {
			c.JSON(http.StatusForbidden, gin.H{
				"error":  "Limite de cota atingido",
				"detail": "Usuários gratuitos podem ingerir até 3 documentos. Faça upgrade para Pro para ilimitado.",
				"count":  count,
				"tier":   tier,
			})
			return
		}
	} else {
		log.Printf("⚠️ [UPLOAD] Erro ao verificar quota: %v", err)
	}
	// -------------------

	// 3. Get file from form
	// DT-85: limita o tamanho do corpo antes do parse do multipart — sem isso,
	// um upload gigante trava a leitura do form inteiro sem limite algum.
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxKnowledgeUploadBytes)
	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "Arquivo excede o limite de 20MB ou upload inválido"})
		return
	}

	// 4. Save to temp location (in-memory would be risky for large PDFs)
	// DT-84: file.Filename vem do multipart sem qualquer sanitização — usá-lo
	// direto em filepath.Join permite path traversal (ex. "../../etc/passwd")
	// e caracteres que quebram o filesystem. filepath.Base descarta qualquer
	// componente de diretório, e o prefixo com UUID evita colisão/overwrite
	// entre uploads concorrentes com o mesmo nome de arquivo.
	tempDir := os.TempDir()
	safeName := sanitizeUploadFilename(file.Filename)
	tempPath := filepath.Join(tempDir, fmt.Sprintf("upload-%s-%s", uuid.NewString(), safeName))
	if err := c.SaveUploadedFile(file, tempPath); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save file"})
		return
	}

	// 5. Create Ingestion Job in DB
	jobID, err := h.cfg.SupabaseClient.CreateIngestionJob(supabase.IngestionJob{
		PmoID:    pmoID,
		FileName: file.Filename,
		Status:   "pending",
	})
	if err != nil {
		log.Printf("⚠️ [UPLOAD] Falha ao criar job no Supabase: %v", err)
		// We still process the file even if job tracking fails, or we could return error
	}

	// 6. Fire and Forget (Async)
	go h.processKnowledgePDF(tempPath, file.Filename, pmoID, jobID)

	// 7. Return 202 Accepted
	c.JSON(http.StatusAccepted, gin.H{
		"status":  "processing",
		"message": "O documento está sendo processado em background.",
		"file":    file.Filename,
		"job_id":  jobID,
	})
}

// processKnowledgePDF reads, extracts, chunks, embeds and inserts document data using a worker pool.
func (h *Handler) processKnowledgePDF(path string, originalName string, pmoID int64, jobID string) {
	defer os.Remove(path) // Cleanup temp file

	// Recover from panics to mark job as failed
	defer func() {
		if r := recover(); r != nil {
			errStr := fmt.Sprintf("Panic recovered: %v", r)
			log.Printf("🚨 [ASYNC-RAG] CRITICAL ERROR: %s", errStr)
			if jobID != "" {
				h.cfg.SupabaseClient.FinishJob(jobID, "failed", errStr)
			}
		}
	}()

	log.Printf("📥 [ASYNC-RAG] Iniciando processamento de %s (PMO: %d, Job: %s)", originalName, pmoID, jobID)

	content, err := utils.ExtractTextFromPDF(path)
	if err != nil {
		errStr := fmt.Sprintf("Erro na extração de texto: %v", err)
		log.Printf("❌ [ASYNC-RAG] %s", errStr)
		if jobID != "" {
			h.cfg.SupabaseClient.FinishJob(jobID, "failed", errStr)
		}
		return
	}

	// Simple Chunking Strategy: ~1200 characters with 200 overlap
	chunks := utils.SimpleChunking(content, 1200, 200)
	totalChunks := len(chunks)
	log.Printf("🧩 [ASYNC-RAG] Texto extraído. Gerando %d chunks em Worker Pool...", totalChunks)

	if jobID != "" {
		h.cfg.SupabaseClient.UpdateJobProgress(jobID, 0, totalChunks)
	}

	// Worker Pool Setup
	const numWorkers = 3
	type job struct {
		index int
		chunk string
	}

	jobs := make(chan job, totalChunks)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var wg sync.WaitGroup
	var processedCount int64
	var failedCount int64

	// Start Workers
	for w := 1; w <= numWorkers; w++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			for {
				select {
				case <-ctx.Done():
					return
				case j, ok := <-jobs:
					if !ok {
						return
					}

					chunk := strings.TrimSpace(j.chunk)
					if chunk == "" {
						atomic.AddInt64(&processedCount, 1)
						continue
					}

					// Wrap in a function to easily defer the progress update
					func() {
						defer func() {
							newCount := atomic.AddInt64(&processedCount, 1)
							// Update progress periodically or on completion
							if jobID != "" && (newCount%5 == 0 || int(newCount) == totalChunks) {
								h.cfg.SupabaseClient.UpdateJobProgress(jobID, int(newCount), totalChunks)
							}
						}()

						// Rate Limiting
						if err := h.limiter.Wait(ctx); err != nil {
							log.Printf("⚠️ [Worker-%d] Rate limiter error: %v", workerID, err)
							cancel() // Fail-fast
							return
						}

						// Generate Embedding
						embedding, err := h.cfg.SupabaseClient.GetEmbedding(chunk, "BASE_CONHECIMENTO")
						if err != nil {
							log.Printf("⚠️ [Worker-%d] Erro ao gerar embedding para chunk %d: %v", workerID, j.index, err)
							if strings.Contains(err.Error(), "429") {
								log.Printf("🚫 [Worker-%d] Rate limit hit (429). Retrying after brief pause...", workerID)
								time.Sleep(2 * time.Second)
								embedding, err = h.cfg.SupabaseClient.GetEmbedding(chunk, "BASE_CONHECIMENTO")
								if err != nil {
									log.Printf("❌ [Worker-%d] Retry failed for chunk %d: %v", workerID, j.index, err)
									atomic.AddInt64(&failedCount, 1)
									return
								}
							} else {
								atomic.AddInt64(&failedCount, 1)
								return
							}
						}

						// Create chunk hash (same logic as ingestor)
						hasher := sha256.New()
						hasher.Write([]byte(chunk))
						chunkHash := hex.EncodeToString(hasher.Sum(nil))

						var pmoPtr *int64
						if pmoID > 0 {
							pmoPtr = &pmoID
						}

						doc := supabase.FarmDocument{
							PmoID:         pmoPtr,
							DocumentName:  originalName,
							Content:       chunk,
							Embedding1024: embedding,
							ChunkHash:     chunkHash,
							ChunkIndex:    j.index,
						}

						// Insert directly into DB via upsert (dedup by chunk_hash)
						if err := h.cfg.SupabaseClient.UpsertFarmDocumentChunks([]supabase.FarmDocument{doc}); err != nil {
							log.Printf("⚠️ [Worker-%d] Erro ao inserir chunk %d no Supabase: %v", workerID, j.index, err)
							atomic.AddInt64(&failedCount, 1)
						} else {
							log.Printf("✅ [Worker-%d] Chunk %d inserido com sucesso", workerID, j.index)
						}
					}()
				}
			}
		}(w)
	}

	// Feed Jobs
	for i, chunk := range chunks {
		jobs <- job{index: i, chunk: chunk}
	}
	close(jobs)

	// Wait for completion
	wg.Wait()

	if jobID != "" {
		failed := atomic.LoadInt64(&failedCount)
		succeeded := int64(totalChunks) - failed

		status := "completed"
		errMsg := ""
		if failed > 0 {
			log.Printf("⚠️ [ASYNC-RAG] Processamento concluído com lacunas: %d/%d chunks falharam", failed, totalChunks)
			errMsg = fmt.Sprintf("%d/%d chunks falharam ao gerar embedding ou salvar", failed, totalChunks)
			if succeeded <= 0 {
				status = "failed"
			}
		}
		h.cfg.SupabaseClient.FinishJob(jobID, status, errMsg)
	}

	log.Printf("✅ [ASYNC-RAG] Documento %s processado (Total Chunks: %d)", originalName, totalChunks)
}

// verifyToken does constant-time token comparison.
func (h *Handler) verifyToken(received string) bool {
	if received == "" || h.cfg.Token == "" {
		return false
	}
	return hmac.Equal([]byte(received), []byte(h.cfg.Token))
}

// sendDebouncedWarning envia uma mensagem de erro proativa via WhatsApp quando o
// produtor sofre um rate limit ou a fila enche. O debounce usa o WarningLimiter
// para garantir que o usuário receba no máximo 1 aviso a cada X minutos.
func (h *Handler) sendDebouncedWarning(ctx context.Context, from string) {
	if h.cfg.WhatsAppClient == nil {
		return
	}
	decision, err := h.cfg.WarningLimiter.Allow(ctx, from)
	if err != nil {
		log.Printf("⚠️ [WarningLimiter] Falha ao checar debounce (error: %v), omitindo aviso para %s", err, from)
		return
	}
	if decision.Allowed {
		msg := "⚠️ Detectamos um alto volume de requisições ou uma pequena instabilidade momentânea. Por favor, aguarde alguns instantes e reenvie sua última mensagem. Agradecemos a compreensão."
		if err := h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: from, Type: ports.OutboundTypeText, Text: msg}); err != nil {
			log.Printf("⚠️ [WarningLimiter] Falha ao enviar aviso para %s: %v", from, err)
		} else {
			log.Printf("📣 [WarningLimiter] Aviso de instabilidade/cota enviado para %s", from)
		}
	}
}

// porPais escolhe o texto pt-MZ para números de Moçambique (+258).
func porPais(phone, br, mz string) string {
	if utils.EhMocambique(phone) {
		return mz
	}
	return br
}
