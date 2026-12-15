package webhook

import (
	"context"
	"errors"
	"log"
	"log/slog"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/telemetry"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Canais de entrada: a Evolution entrega a MESMA mensagem pelos dois, em
// paralelo (webhook HTTP e fila do RabbitMQ). O primeiro a chegar processa; o
// outro é reconhecido como duplicata. Os valores são também os rótulos de
// provider na métrica WebhookRequestsTotal.
const (
	canalHTTP = "evolution"
	canalFila = "rabbitmq"
)

type statusAdmissao int

const (
	admProcessada statusAdmissao = iota
	admSemConteudo
	admDuplicada
	admAntiga
	admPausada
	admLimitada
	admHITL
	admFilaCheia
)

type admissao struct {
	status     statusAdmissao
	idade      float64       // segundos; preenchido em admAntiga
	retryAfter time.Duration // preenchido em admLimitada
}

// admitirMensagem é o caminho único de entrada de mensagens, usado pelo webhook
// e pela fila. Era duplicado, e as cópias divergiram: a da fila não checava a
// pausa do bot.
//
// O dedup vem antes de tudo que grava ou responde. Como cada mensagem chega
// duas vezes, qualquer efeito anterior a ele (gravar a mensagem de uma conversa
// pausada, avisar o produtor para reenviar) aconteceria em dobro. Vale também
// para o limite por produtor: a segunda entrega é nossa, não dele.
func (h *Handler) admitirMensagem(ctx context.Context, payload *ports.IncomingEnvelope, rawBody []byte, canal string) admissao {
	log.Printf("📨 [%s] Recebida De: %s | Tipo: %s | Body: %.100s",
		canal, payload.From, payload.Type, payload.Body)

	if payload.Body == "" && !payload.IsAudio && !payload.IsImage {
		log.Println("⏭️  Mensagem sem texto (mídia não-suportada) — ignorando")
		return admissao{status: admSemConteudo}
	}

	// --- Dedup: em memória e depois no banco (raw_payloads, o Cartório) ---
	if msgID := payload.ID; msgID != "" {
		if _, loaded := processedMu.LoadOrStore(msgID, time.Now()); loaded {
			log.Printf("🔁 [DEDUP] [%s] Mensagem %s já recebida (memória) — ignorando duplicata", canal, msgID)
			return admissao{status: admDuplicada}
		}
		if h.cfg.SupabaseClient != nil {
			rawPayloadID, err := h.cfg.SupabaseClient.InsertRawPayload(ctx, msgID, rawBody, "whatsapp_evolution")
			switch {
			case errors.Is(err, supabase.ErrDuplicateMessage):
				log.Printf("🔁 [DEDUP] [%s] Mensagem %s já processada (raw_payloads) — ignorando duplicata", canal, msgID)
				return admissao{status: admDuplicada}
			case err != nil:
				log.Printf("⚠️ [DEDUP] [%s] Falha ao persistir payload bruto: %v. Prosseguindo como tolerância a falhas.", canal, err)
			default:
				payload.RawPayloadID = rawPayloadID
			}
		}
	}

	// --- Idade ---
	if agora := time.Now(); h.antigaDemais(payload.Timestamp, agora) {
		idade := agora.Sub(payload.Timestamp).Seconds()
		log.Printf("⏳ TTL DROP: [%s] Mensagem de %.1fs atrás ignorada", canal, idade)
		h.sendDebouncedWarning(ctx, payload.From)
		return admissao{status: admAntiga, idade: idade}
	}

	// --- Pausa pelo administrador ---
	if h.cfg.SupabaseClient != nil {
		isPaused, err := h.cfg.SupabaseClient.IsBotPaused(ctx, payload.From)
		if err != nil {
			log.Printf("⚠️ Erro ao checar status de pausa do bot para %s: %v", payload.From, err)
		} else if isPaused {
			log.Printf("⏸️ Bot pausado para %s. Inserindo mensagem e ignorando processamento.", payload.From)
			// Insere à mão: a mensagem não vai passar pelo worker.
			_ = h.cfg.SupabaseClient.InsertMessage(ctx, supabase.MessageInsert{
				Phone:   payload.From,
				Content: payload.Body,
				Role:    "user",
			})
			return admissao{status: admPausada}
		}
	}

	// --- Limite por produtor ---
	//
	// A chave é payload.From (a identidade do canal, LID ou telefone) e não o
	// telefone resolvido: resolver exigiria ida ao banco, e o ponto deste
	// limite é justamente cortar antes de gastar recurso.
	if decision, err := h.cfg.InboundLimiter.Allow(ctx, payload.From); err != nil {
		// Degrada ABERTO — contrato de ports.RateLimiter. Redis fora do ar não
		// pode parar o recebimento de mensagens; a métrica com outcome="error"
		// é o que torna essa janela sem proteção visível.
		telemetry.RateLimitDecisionsTotal.WithLabelValues("phone", "error").Inc()
		slog.Warn("Rate limiter indisponível — deixando passar",
			slog.String("from", payload.From),
			slog.String("error", err.Error()))
	} else if !decision.Allowed {
		telemetry.RateLimitDecisionsTotal.WithLabelValues("phone", "throttled").Inc()
		telemetry.WebhookRequestsTotal.WithLabelValues("rate_limited", canal).Inc()
		log.Printf("🚦 [RATELIMIT] %s excedeu a cota — liberando em %s", payload.From, decision.RetryAfter.Round(time.Second))
		h.sendDebouncedWarning(ctx, payload.From)
		return admissao{status: admLimitada, retryAfter: decision.RetryAfter}
	} else {
		telemetry.RateLimitDecisionsTotal.WithLabelValues("phone", "allowed").Inc()
	}

	// --- HITL: SIM/NÃO a uma aprovação ou rascunho pendente ---
	if h.cfg.HITLController != nil && !payload.IsAudio && !payload.IsImage {
		verdict := ClassifyHITLResponse(payload.Body)
		if verdict != HITLVerdictAmbiguous && h.handleHITLResponse(payload.From, verdict) {
			return admissao{status: admHITL}
		}
	}

	// --- Despacho: Harness (fila durável no Postgres) ou pool em memória ---
	//
	// Sem HarnessQueue (HARNESS_ENABLED=false), ou se o Enqueue falhar, cai no
	// pool legado. O contexto não deriva de ctx de propósito: a Evolution
	// fechar a conexão HTTP não pode cancelar o enfileiramento.
	if h.cfg.HarnessQueue != nil {
		enqueueCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		err := h.cfg.HarnessQueue.Enqueue(enqueueCtx, *payload)
		if err == nil {
			log.Printf("📬 [%s] Mensagem %s enfileirada no Harness (from=%s)", canal, payload.ID, payload.From)
			telemetry.WebhookRequestsTotal.WithLabelValues("success", canal).Inc()
			return admissao{status: admProcessada}
		}
		log.Printf("❌ [%s] Falha ao enfileirar mensagem %s: %v — falling back to legacy", canal, payload.ID, err)
	}

	if err := h.legacyPool.Enqueue(*payload); errors.Is(err, ErrQueueFull) {
		log.Printf("⚠️ [%s] Fila do Worker Pool cheia! Mensagem %s recusada", canal, payload.ID)
		h.sendDebouncedWarning(ctx, payload.From)
		return admissao{status: admFilaCheia}
	}
	telemetry.WebhookRequestsTotal.WithLabelValues("success", canal).Inc()
	return admissao{status: admProcessada}
}

// antigaDemais decide se a mensagem chegou tarde demais para ser processada.
//
// Até MaxMessageAge passa sempre. Até MaxDelayedAge (mensagem que esperou na
// fila enquanto o bot estava fora, ou que o WhatsApp segurou durante uma queda)
// passa só se for do mesmo dia: a IA recebe a data de HOJE no prompt, então um
// "colhi 20 kg hoje" enviado ontem à noite seria gravado com a data errada.
func (h *Handler) antigaDemais(enviada, agora time.Time) bool {
	idade := agora.Sub(enviada).Seconds()
	if idade <= h.cfg.MaxMessageAge {
		return false
	}
	if idade > h.cfg.MaxDelayedAge {
		return true
	}
	fuso := utils.TimezoneSistema()
	return enviada.In(fuso).Format(time.DateOnly) != agora.In(fuso).Format(time.DateOnly)
}

// ProcessMessageFromQueue recebe as mensagens vindas do RabbitMQ.
//
// Sempre devolve nil: todo desfecho (inclusive limite excedido e fila cheia, em
// que o produtor já foi avisado para reenviar) é definitivo, e devolver a
// entrega ao broker só produziria uma duplicata recusada pelo dedup.
func (h *Handler) ProcessMessageFromQueue(ctx context.Context, payload *ports.IncomingEnvelope, rawBody []byte) error {
	h.admitirMensagem(ctx, payload, rawBody, canalFila)
	return nil
}
