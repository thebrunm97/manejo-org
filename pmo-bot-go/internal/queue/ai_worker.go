package queue

// ai_worker.go — Camada 4 do Harness de Produção.
//
// O AI Worker consome jobs com status "ai_pending" (texto já processado pela Camada 3).
// É responsável pelo loop de raciocínio completo:
//   1. Autenticação e resolução de perfil
//   2. Verificação de quota
//   3. Classificação de intent (Router LLM)
//   4. Execução do Orchestrator (Tool Loop)
//   5. Entrega da resposta ao usuário (Camada 5)
//   6. Audit (Camada 6) — marca job como done/failed
//
// REGRA CRÍTICA: Este worker só recebe job.BodyText (texto puro).
// Nunca processa mídia diretamente.

import (
	"context"
	"fmt"
	"log"
	"sync/atomic"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/notify"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/state"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/telemetry"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// AIWorkerConfig contém as dependências do AI Worker.
type AIWorkerConfig struct {
	Queue        *Manager
	Supabase     *supabase.Client
	WhatsApp     ports.ChannelSender
	LLM          llm.LLMProvider
	TTS          ports.Synthesizer
	MCP          *mcp.Server
	History      *history.Manager
	MemoryCache  ports.MemoryCacheService
	PollInterval time.Duration // Default: 200ms (polling mais rápido pois é downstream do media worker)
	RouterConfig state.RouterConfig

	// GuardrailPipeline executes input validation before every LLM call.
	// If nil, guardrails are disabled (legacy/test mode).
	// Create via guardrails.NewDefaultPipeline() for production defaults.
	GuardrailPipeline *guardrails.Pipeline

	// Notifier é o canal de alerta fora de banda (Telegram/e-mail, DT-53) — o
	// mesmo que avisa quando o WhatsApp cai. Usado quando um job esgota as
	// tentativas sem que o produtor tenha recebido resposta alguma: sem isto a
	// mensagem morria em silêncio, invisível tanto para o produtor quanto para
	// a operação. Nil desliga o alerta (testes/ambiente local).
	Notifier ports.Notifier
}

// AIWorker processa a camada de raciocínio e entrega de resposta.
type AIWorker struct {
	cfg AIWorkerConfig
}

// NewAIWorker cria um novo worker de IA.
func NewAIWorker(cfg AIWorkerConfig) *AIWorker {
	if cfg.PollInterval == 0 {
		cfg.PollInterval = 200 * time.Millisecond
	}
	return &AIWorker{cfg: cfg}
}

// Run é o loop principal do AI Worker. Roda até que o contexto seja cancelado.
func (w *AIWorker) Run(ctx context.Context, workerID string) {
	log.Printf("▶️  [AIWorker-%s] Iniciado", workerID)
	defer log.Printf("⏹️  [AIWorker-%s] Encerrado graciosamente", workerID)

	idleCount := 0
	for {
		select {
		case <-ctx.Done():
			return
		default:
			jobFound, err := w.tick(ctx, workerID)
			if err != nil {
				log.Printf("⚠️  [AIWorker-%s] Erro de tick: %v", workerID, err)
			}

			var waitTime time.Duration
			if jobFound {
				idleCount = 0
				waitTime = w.cfg.PollInterval
			} else {
				idleCount++
				// Backoff: 1s, 2s, 3s, 4s, até 5s
				waitSec := idleCount
				if waitSec > 5 {
					waitSec = 5
				}
				waitTime = time.Duration(waitSec) * time.Second
			}

			select {
			case <-ctx.Done():
				return
			case <-time.After(waitTime):
			case <-w.cfg.Queue.temIA:
				idleCount = 0
			}
		}
	}
}

// tick reivindica e processa um único job "ai_pending".
func (w *AIWorker) tick(ctx context.Context, workerID string) (bool, error) {
	job, err := w.cfg.Queue.ClaimAIPending(ctx, workerID)
	if err != nil {
		return false, fmt.Errorf("claim error: %w", err)
	}
	if job == nil {
		return false, nil
	}

	log.Printf("🤖 [AIWorker-%s] Processando job %s (parts=%d, %d caracteres)", workerID, job.ID, job.PartsCount, len([]rune(job.BodyText)))

	// DT-68: observabilidade da coalescência. PartsCount==1 (turno de mensagem
	// única) entra no histograma de distribuição, mas não na de latência
	// adicionada — sem fusão não há espera extra atribuível ao buffer.
	telemetry.MessageBufferPartsPerTurn.Observe(float64(job.PartsCount))
	if job.PartsCount > 1 {
		telemetry.MessageBufferMergedTotal.Add(float64(job.PartsCount - 1))
		telemetry.MessageBufferAddedLatencySeconds.Observe(time.Since(job.CreatedAt).Seconds())
	}

	start := time.Now()
	w.processAIJob(ctx, job, start)
	return true, nil
}

// processAIJob executa o fluxo completo de IA para um job.
// Reutiliza o state.ProcessMessage existente, passando o bodyText já extraído.
func (w *AIWorker) processAIJob(ctx context.Context, job *Job, start time.Time) {
	defer utils.TraceLatency("Queue: processAIJob", start)
	// Reconstrói o IncomingEnvelope com o texto já processado
	// O BodyText substitui o Body original (que pode ser vazio para áudios)
	msg := job.RawPayload
	msg.Body = job.BodyText
	msg.FalouPorAudio = msg.IsAudio
	msg.IsAudio = false // Já foi processado — IA enxerga apenas texto
	msg.IsImage = false // Já foi processado — IA enxerga apenas texto
	// DT-29: a preferência declarada pelo produtor ganha do espelhamento da
	// entrada. Lida aqui, e não dentro do ProcessMessage, porque a decisão
	// precisa ser resolvida UMA vez: logo abaixo o modo é marcado como
	// explícito, e a partir daí todo o pipeline respeita o que foi decidido.
	//
	// Falha de leitura não interrompe nada: cai no comportamento anterior
	// (espelhar a entrada), que é exatamente o default de quem nunca escolheu.
	pref := ports.PreferenceAuto
	if w.cfg.Supabase != nil && job.FromPhone != "" {
		if raw, errPref := w.cfg.Supabase.GetResponsePreference(job.FromPhone); errPref != nil {
			log.Printf("⚠️ [AIWorker] Não consegui ler a preferência de resposta (usando espelhamento): %v", errPref)
		} else {
			pref = ports.ParseResponsePreference(raw)
		}
	}

	resolvedResponseMode := job.ShouldRespondWithAudioFor(pref)

	// O log vem ANTES das duas atribuições abaixo, de propósito. Elas marcam
	// o modo como explícito, e a função de log deriva a ORIGEM da decisão dos
	// campos de msg — logar depois faria toda decisão ser atribuída a
	// "explicit", que é o que o pipeline acabou de escrever, e nunca à causa
	// real. Sem isto não dá para medir a adoção da preferência do DT-29.
	LogResponseModeDecisionFor(job.ID, msg, pref, resolvedResponseMode, false)

	msg.RespondWithAudio = resolvedResponseMode
	msg.HasExplicitResponseMode = true

	// ── Guardrail Layer 1: Input Validation Pipeline ──────────────────────────
	// Runs PIIScrubber (redact) → InjectionDetector (block-or-pass).
	// Adds < 2ms overhead on typical messages.  Attacks are blocked here,
	// BEFORE any quota is consumed or the LLM is contacted.
	//
	// Exceção: nos estados em que o onboarding pediu explicitamente um e-mail
	// ou um código OTP, o PIIScrubber troca o e-mail digitado por "[Email
	// ocultado]" — sem o "@" — e a checagem de e-mail válido em
	// HandleOnboarding falha sempre, quebrando o vínculo de conta por e-mail
	// para todo mundo (visto em produção: usuária com cadastro respondia
	// "Sim" e nunca conseguia linkar a conta). Nesses dois estados o texto é
	// justamente o dado sensível que o próprio fluxo pediu, então a redação
	// não faz sentido — pula o guardrail e usa o corpo original. O mesmo vale
	// para o telefone de quem vai ajudar no sítio (ADR-012).
	var pulaGuardrailPII bool
	if w.cfg.History != nil && w.cfg.Supabase != nil {
		// GetFSMState é indexado pelo telefone já resolvido (sem "@s.whatsapp.net",
		// e com LID traduzido) — o mesmo formato usado por HandleOnboarding. Usar
		// job.FromPhone (o JID cru) direto aqui nunca bateria com a chave salva.
		phoneResolvido, _ := w.cfg.Supabase.ResolvePhone(job.FromPhone)
		estadoAtual, _, _ := w.cfg.History.GetFSMState(phoneResolvido)
		pulaGuardrailPII = estadoAtual == state.StateAguardandoEmail || estadoAtual == state.StateAguardandoOTPEmail ||
			estadoAtual == state.StateAguardandoTelefoneVinculo ||
			state.TrazNumeroDeAjudante(w.cfg.History, phoneResolvido, msg.Body)
	}
	if w.cfg.GuardrailPipeline != nil && !pulaGuardrailPII {
		startInputGuardrail := time.Now()
		cleanInput, gr := w.cfg.GuardrailPipeline.Execute(ctx, msg.Body, job.FromPhone, job.ID)
		log.Printf("⏱️ [TRACING] Sub-passo: Input Guardrail: %v", time.Since(startInputGuardrail))
		if gr.Blocked {
			log.Printf("🛡️ [AIWorker] Input BLOQUEADO pelo Guardrail [%s] job=%s reason=%s",
				job.FromPhone, job.ID, gr.BlockReason)

			// Notify the user with a clear, non-alarming message
			_ = w.cfg.WhatsApp.Send(context.Background(), ports.OutboundEnvelope{To: msg.From, Type: ports.OutboundTypeText, Text: "⚠️ Sua mensagem não pôde ser processada por violar políticas de segurança.\n" +
				"Por favor, reformule sua pergunta e tente novamente."})

			// Mark Done (not Failed) — blocked attacks should NOT be retried
			_ = w.cfg.Queue.MarkDone(ctx, job.ID, JobMeta{Reason: "guardrail_input_blocked"})
			return
		}
		// Use sanitized input (PII redacted) for all downstream processing
		msg.Body = cleanInput
		if len(gr.Violations) > 0 {
			log.Printf("🛡️ [AIWorker] PII redactado no job=%s violations=%d risk=%.2f",
				job.ID, len(gr.Violations), gr.RiskScore)
		}
	}
	// ─────────────────────────────────────────────────────────────────────────

	// Contexto com timeout generoso para o loop de IA (máx 90s)
	aiCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()

	if msg.RawPayloadID != "" {
		aiCtx = context.WithValue(aiCtx, "raw_payload_id", msg.RawPayloadID)
	}

	// Mantém "digitando..." vivo durante todo o processamento — um único tiro
	// aqui expirava aos 15s (delay do Evolution) e deixava o produtor sem
	// feedback pelo resto de uma chamada de LLM/RAG que costuma levar bem mais.
	stopTyping := ports.KeepTyping(aiCtx, w.cfg.WhatsApp, "", msg.From)

	// Conta o que chega ao produtor durante o job: se ele já recebeu
	// resposta (inclusive uma mensagem de erro), retentar o job só repete a
	// conversa — foi o que duplicou "Tive um problema para salvar seu
	// cadastro" no onboarding de 2026-10-09.
	enviados := &contadorEnvios{ChannelSender: w.cfg.WhatsApp}
	var canal ports.ChannelSender = enviados
	if w.cfg.WhatsApp == nil {
		canal = nil // preserva as checagens "wpClient != nil" do FSM
	}

	startProcessMessage := time.Now()
	// Delega para o ProcessMessage existente (reuso total do fluxo atual)
	// O FSM existente já trata: autenticação, quota, router, orchestrator, TTS
	result := state.ProcessMessage(
		aiCtx,
		msg,
		w.cfg.Supabase,
		nil, // groqClient: não necessário — áudio já foi transcrito pela Camada 3
		canal,
		w.cfg.LLM,
		w.cfg.TTS,
		w.cfg.MCP,
		w.cfg.History,
		nil, // flagsmithClient: não necessário no worker (usado apenas pela sessão HTTP)
		w.cfg.RouterConfig,
		w.cfg.MemoryCache,
	)
	stopTyping()
	log.Printf("⏱️ [TRACING] Sub-passo: ProcessMessage: %v", time.Since(startProcessMessage))
	w.responderPerguntaGuardada(ctx, job, msg)

	latencyMs := time.Since(start).Milliseconds()

	if !result.Success && enviados.houveEnvio() {
		// Falha já comunicada ao produtor: encerra sem retentativa. O motivo
		// fica no log e no raw_payload como antes.
		log.Printf("⚠️ [AIWorker] Job %s falhou (razão: %s) mas o produtor já foi respondido — sem retentativa", job.ID, result.Reason)
		w.finalizeJob(job, msg, true, "respondido_"+result.Reason, latencyMs)
		return
	}
	w.finalizeJob(job, msg, result.Success, result.Reason, latencyMs)
}

// responderPerguntaGuardada põe de volta na fila a primeira mensagem de quem
// acabou de se cadastrar (ver state.PerguntaParaResponder). Vai pela fila, e
// não direto ao ProcessMessage, para seguir a ordem e as retentativas de
// qualquer outra mensagem.
func (w *AIWorker) responderPerguntaGuardada(ctx context.Context, job *Job, msg ports.IncomingEnvelope) {
	if w.cfg.Supabase == nil || w.cfg.Queue == nil || w.cfg.History == nil {
		return
	}
	phone, _ := w.cfg.Supabase.ResolvePhone(job.FromPhone)
	texto, _, ok := state.PerguntaParaResponder(phone, w.cfg.History, func() bool {
		p, err := w.cfg.Supabase.GetProfileByPhone(phone)
		return err == nil && p != nil
	})
	if !ok {
		return
	}
	// Sem modo de resposta explícito: vale o que a pessoa escolheu no cadastro.
	pergunta := ports.IncomingEnvelope{
		ID:                      "pergunta-" + job.MsgID,
		Channel:                 msg.Channel,
		From:                    msg.From,
		Body:                    texto,
		Type:                    "conversation",
		Timestamp:               time.Now(),
	}
	if err := w.cfg.Queue.Enqueue(ctx, pergunta); err != nil {
		log.Printf("⚠️ [AIWorker] Primeira mensagem de %s não voltou à fila: %v", job.FromPhone, err)
		return
	}
	log.Printf("📝 [AIWorker] Primeira mensagem de %s de volta à fila após o cadastro", job.FromPhone)
}

// contadorEnvios registra se alguma mensagem saiu com sucesso para o produtor.
// Indicador de "digitando" não conta.
type contadorEnvios struct {
	ports.ChannelSender
	n atomic.Int32
}

func (c *contadorEnvios) Send(ctx context.Context, env ports.OutboundEnvelope) error {
	err := c.ChannelSender.Send(ctx, env)
	if err == nil {
		c.n.Add(1)
	}
	return err
}

func (c *contadorEnvios) houveEnvio() bool { return c.n.Load() > 0 }

func (w *AIWorker) finalizeJob(
	job *Job,
	msg ports.IncomingEnvelope,
	success bool,
	reason string,
	latencyMs int64,
) {
	dbCtx, dbCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer dbCancel()

	if success {
		if err := w.cfg.Queue.MarkDone(dbCtx, job.ID, JobMeta{
			Reason:    reason,
			LatencyMs: latencyMs,
		}); err != nil {
			log.Printf("⚠️  [AIWorker] Falha ao marcar job %s como done: %v", job.ID, err)
		}
		log.Printf("✅ [AIWorker] Job %s concluído (ou em HITL) em %dms (razão: %s)", job.ID, latencyMs, reason)

		if msg.RawPayloadID != "" {
			if err := w.cfg.Supabase.UpdateRawPayloadStatus(dbCtx, msg.RawPayloadID, "PROCESSED", ""); err != nil {
				log.Printf("⚠️  [AIWorker] Falha ao atualizar status do raw_payload %s para PROCESSED: %v", msg.RawPayloadID, err)
			}
		}
	} else {
		if err := w.cfg.Queue.MarkFailed(dbCtx, job.ID, reason, job.AttemptCount); err != nil {
			log.Printf("⚠️  [AIWorker] Falha ao marcar job %s como failed: %v", job.ID, err)
		}
		log.Printf("❌ [AIWorker] Job %s falhou em %dms (razão: %s)", job.ID, latencyMs, reason)

		// Mesma regra de dead letter do MarkFailed: esta era a última tentativa.
		// Só chega aqui quem NÃO recebeu nenhuma mensagem (o caminho "já
		// respondido" encerra antes, sem retentativa), então o produtor ficou
		// sem resposta — avisar a operação é a única forma de alguém agir.
		if IsDeadLetter(job.AttemptCount + 1) {
			avisado := w.avisarProdutorSemResposta(job, msg)
			notify.Disparar(context.Background(), w.cfg.Notifier, alertaIASemResposta(job, reason, latencyMs, avisado))
		}

		if msg.RawPayloadID != "" {
			if err := w.cfg.Supabase.UpdateRawPayloadStatus(dbCtx, msg.RawPayloadID, "FAILED", reason); err != nil {
				log.Printf("⚠️  [AIWorker] Falha ao atualizar status do raw_payload %s para FAILED: %v", msg.RawPayloadID, err)
			}
		}
	}
}

// AvisoIASemResposta é o que o produtor recebe quando a camada de IA desiste
// da mensagem dele sem ter mandado nada. Sem isto ele ficava em silêncio, sem
// saber se o bot estava lento, fora do ar ou se o registro tinha sido feito.
// Não promete que a mensagem será processada depois: o reprocessamento pelo
// painel é manual e pode não acontecer.
const AvisoIASemResposta = "Desculpe, tive um problema e não consegui responder sua última mensagem. " +
	"A equipe já foi avisada. Pode mandar de novo daqui a alguns minutos?"

// avisarProdutorSemResposta manda o AvisoIASemResposta e informa se ele saiu.
// Falha no envio só vai para o log: o alerta à operação sai de qualquer jeito.
func (w *AIWorker) avisarProdutorSemResposta(job *Job, msg ports.IncomingEnvelope) bool {
	if w.cfg.WhatsApp == nil {
		return false
	}
	destino := job.FromPhone
	if destino == "" {
		destino = msg.From
	}
	if destino == "" {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := w.cfg.WhatsApp.Send(ctx, ports.OutboundEnvelope{To: destino, Type: ports.OutboundTypeText, Text: AvisoIASemResposta}); err != nil {
		log.Printf("⚠️ [AIWorker] Job %s morreu sem resposta e o aviso ao produtor também falhou: %v", job.ID, err)
		return false
	}
	log.Printf("📨 [AIWorker] Job %s em dead letter, produtor avisado", job.ID)
	return true
}

// alertaIASemResposta monta o alerta de um job que morreu na camada de IA sem
// resposta ao produtor. Função pura para ser testável sem Supabase nem rede.
//
// Uma única chave de deduplicação para todos os jobs: se o LLM cair, todas as
// mensagens morrem juntas e o cooldown do notificador (30 min por chave)
// impede uma enxurrada de alertas iguais — o primeiro já diz o que fazer.
//
// O telefone vai mascarado (LGPD): o alerta sai para um canal externo, e os
// últimos dígitos bastam para a operação achar a conversa; o job_id localiza o
// resto no banco.
func alertaIASemResposta(job *Job, reason string, latencyMs int64, produtorAvisado bool) ports.Alerta {
	if reason == "" {
		reason = "desconhecida"
	}
	situacao := "o produtor não recebeu nada (o aviso de falha também não saiu)"
	if produtorAvisado {
		situacao = "o produtor recebeu só o aviso de falha, pedindo para mandar de novo"
	}
	return ports.Alerta{
		Chave:      ports.ChaveIASemResposta,
		Severidade: ports.SeveridadeCritico,
		Titulo:     "Mensagem de produtor ficou sem resposta (IA)",
		Corpo: fmt.Sprintf(
			"A camada de IA falhou %d vezes e desistiu; %s.\n"+
				"Motivo: %s\n"+
				"Produtor: %s\n"+
				"Job: %s (última tentativa em %dms)\n"+
				"Reprocessar: painel admin, aba da fila (botão de reiniciar o job).\n"+
				"Se vierem vários em seguida, verifique o LLM (chaves, cota e status do provedor).",
			MaxRetryAttempts, situacao, reason, mascararTelefone(job.FromPhone), job.ID, latencyMs,
		),
		Em: time.Now(),
	}
}

// mascararTelefone mantém só os 4 últimos dígitos: "5534999991234" → "•••1234".
func mascararTelefone(telefone string) string {
	digitos := make([]rune, 0, len(telefone))
	for _, r := range telefone {
		if r >= '0' && r <= '9' {
			digitos = append(digitos, r)
		}
	}
	if len(digitos) <= 4 {
		return "•••"
	}
	return "•••" + string(digitos[len(digitos)-4:])
}
