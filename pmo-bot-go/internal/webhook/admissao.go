package webhook

import (
	"context"
	"errors"
	"fmt"
	"log"
	"log/slog"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/state"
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
	log.Printf("📨 [%s] Recebida De: %s | Tipo: %s | %d caracteres",
		canal, payload.From, payload.Type, len([]rune(payload.Body)))

	if payload.Body == "" && !payload.IsAudio && !payload.IsImage && payload.MidiaSemSuporte == "" {
		log.Println("⏭️  Mensagem sem conteúdo para o bot (figurinha, reação, edição…) — ignorando")
		return admissao{status: admSemConteudo}
	}

	if payload.IsImage {
		rawBody = ports.SemMiniatura(rawBody)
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
	if agora := time.Now(); h.antigaDemais(payload.Timestamp, agora, utils.FusoDoTelefone(payload.From)) {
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
			conteudo := payload.Body
			if payload.MidiaSemSuporte != "" {
				conteudo = "[enviou " + payload.MidiaSemSuporte + "]"
			} else if payload.IsImage {
				conteudo = strings.TrimSpace("[enviou uma foto] " + conteudo)
			}
			_ = h.cfg.SupabaseClient.InsertMessage(ctx, supabase.MessageInsert{
				Phone:   payload.From,
				Content: conteudo,
				Role:    "user",
			})
			return admissao{status: admPausada}
		}
	}

	// O pino só serve quando o cadastro do sítio o pediu; segue como texto.
	if payload.Localizacao != nil && h.esperaPonto(payload.From) {
		payload.Body, payload.MidiaSemSuporte = state.TextoDoPonto(*payload.Localizacao), ""
	}

	if payload.Contato != nil && state.EsperaContato(h.cfg.HistoryManager, h.telefoneDe(payload.From)) {
		payload.Body, payload.MidiaSemSuporte = state.TextoDoContato(*payload.Contato), ""
	}

	if payload.MidiaSemSuporte != "" {
		h.avisarMidiaSemSuporte(ctx, payload.From, payload.MidiaSemSuporte)
		return admissao{status: admSemConteudo}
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

	if payload.IsImage && !h.admitirFoto(ctx, payload) {
		return admissao{status: admSemConteudo}
	}

	// --- HITL: SIM/NÃO a uma aprovação ou rascunho pendente ---
	if h.cfg.HITLController != nil && !payload.IsAudio && !payload.IsImage {
		verdict := ClassifyHITLResponse(payload.Body)
		if verdict != HITLVerdictAmbiguous && h.handleHITLResponse(payload.From, payload.Body, verdict, false) {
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

// admitirFoto decide, antes de gastar com a leitura, se a foto vai para a IA.
// Quando não vai, a legenda segue como texto; sem legenda, a pessoa recebe o
// motivo e a mensagem termina aqui (false).
func (h *Handler) admitirFoto(ctx context.Context, payload *ports.IncomingEnvelope) bool {
	from, motivo := payload.From, ""
	if h.cfg.FotosPorDia <= 0 {
		motivo = "desligada"
	} else {
		phone := h.telefoneDe(from)
		var perfil *supabase.Profile
		if h.cfg.SupabaseClient != nil {
			perfil, _ = h.cfg.SupabaseClient.GetProfileByPhone(phone)
		}
		switch state.DestinoDaFoto(perfil, phone, h.cfg.HistoryManager) {
		case state.FotoSemCadastro:
			motivo = "sem_cadastro"
		case state.FotoFaltaAceite:
			// Segue como texto só para receber o pedido de aceite.
			payload.IsImage = false
			if payload.Body == "" {
				payload.Body = "[foto]"
			}
			return true
		case state.FotoNoMeioDeOutraConversa:
			motivo = "outra_conversa"
		default:
			d, err := h.cfg.FotoLimiter.Allow(ctx, phone+":"+time.Now().In(utils.FusoDoTelefone(phone)).Format(time.DateOnly))
			if err != nil {
				// Ao contrário do limite de mensagens, este existe pelo custo.
				slog.Warn("Limite de fotos indisponível — foto não lida", slog.String("error", err.Error()))
				motivo = "limite_indisponivel"
			} else if !d.Allowed {
				motivo = "limite"
			}
		}
	}
	if motivo == "" {
		return true
	}

	log.Printf("📷 [FOTO] Não lida: motivo=%s legenda=%t", motivo, payload.Body != "")
	if payload.Body != "" {
		payload.IsImage = false
		if motivo == "limite" {
			h.avisarFoto(ctx, from, motivo)
		}
		return true
	}
	h.avisarFoto(ctx, from, motivo)
	return false
}

func (h *Handler) avisarFoto(ctx context.Context, from, motivo string) {
	switch motivo {
	case "limite":
		h.avisarUmaVez(ctx, "foto:"+from, from, porPais(from,
			fmt.Sprintf("Já li %d fotos suas hoje, que é o limite por dia. Amanhã leio mais.\n\nSe quiser registrar agora, me conte por texto ou áudio.", h.cfg.FotosPorDia),
			fmt.Sprintf("Já li %d fotos suas hoje, que é o limite por dia. Amanhã leio mais.\n\nSe quiser registar agora, conte-me por texto ou áudio.", h.cfg.FotosPorDia)))
	case "outra_conversa":
		h.avisarUmaVez(ctx, "foto:"+from, from, porPais(from,
			"Vamos terminar primeiro o que estamos fazendo: me responda por texto ou áudio. Depois mande a foto de novo que eu leio.",
			"Vamos terminar primeiro o que estamos a fazer: responda-me por texto ou áudio. Depois envie a foto outra vez que eu leio."))
	default:
		h.avisarMidiaSemSuporte(ctx, from, "fotos")
	}
}

func (h *Handler) esperaPonto(from string) bool {
	return state.EsperaPontoBR(h.cfg.HistoryManager, h.telefoneDe(from))
}

func (h *Handler) telefoneDe(from string) string {
	if h.cfg.SupabaseClient != nil {
		phone, _ := h.cfg.SupabaseClient.ResolvePhone(from)
		return phone
	}
	return utils.SanitizePhone(from)
}

// avisarMidiaSemSuporte diz ao produtor que o bot não abre aquele tipo de
// mensagem, em vez de deixá-lo sem resposta. Um aviso por período: um álbum
// chega como uma mensagem por foto. A chave é separada da dos avisos de
// instabilidade, para um não calar o outro.
func (h *Handler) avisarMidiaSemSuporte(ctx context.Context, from, midia string) {
	h.avisarUmaVez(ctx, "midia:"+from, from, porPais(from,
		fmt.Sprintf("Ainda não consigo abrir %s por aqui. 🙏\n\nMe conte por texto ou áudio o que você quer registrar ou perguntar.", midia),
		fmt.Sprintf("Ainda não consigo abrir %s por aqui. 🙏\n\nConte-me por texto ou áudio o que quer registar ou perguntar.", midia)))
}

func (h *Handler) avisarUmaVez(ctx context.Context, chave, from, texto string) {
	if h.cfg.WhatsAppClient == nil {
		return
	}
	if d, err := h.cfg.WarningLimiter.Allow(ctx, chave); err != nil || !d.Allowed {
		return
	}
	if err := h.cfg.WhatsAppClient.Send(context.Background(), ports.OutboundEnvelope{To: from, Type: ports.OutboundTypeText, Text: texto}); err != nil {
		log.Printf("⚠️ Falha ao avisar %s sobre mídia: %v", from, err)
	}
}

// antigaDemais decide se a mensagem chegou tarde demais para ser processada.
//
// Até MaxMessageAge passa sempre. Até MaxDelayedAge (mensagem que esperou na
// fila enquanto o bot estava fora, ou que o WhatsApp segurou durante uma queda)
// passa só se for do mesmo dia: a IA recebe a data de HOJE no prompt, então um
// "colhi 20 kg hoje" enviado ontem à noite seria gravado com a data errada. O
// dia é o do produtor (fuso).
func (h *Handler) antigaDemais(enviada, agora time.Time, fuso *time.Location) bool {
	idade := agora.Sub(enviada).Seconds()
	if idade <= h.cfg.MaxMessageAge {
		return false
	}
	if idade > h.cfg.MaxDelayedAge {
		return true
	}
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
