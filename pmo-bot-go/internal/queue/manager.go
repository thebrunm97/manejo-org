package queue

// Package queue implementa o Harness de Produção de 6 camadas para o bot WhatsApp.
// Usa PostgreSQL como fila durável via SELECT FOR UPDATE SKIP LOCKED, garantindo
// que nenhuma mensagem seja silenciosamente descartada em picos de CPU ou deploys.
//
// Fluxo:
//
//	Webhook → Enqueue → [Media Worker] → [AI Worker] → Delivery → Done
//
// Status de job:
//
//	pending       → aguardando Media Worker
//	processing    → Media Worker em execução (SKIP LOCKED)
//	ai_pending    → texto extraído, aguardando AI Worker
//	ai_processing → AI Worker em execução
//	done          → processado com sucesso
//	failed        → excedeu max_attempts (dead letter)

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/state"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Job representa um item na fila de processamento.
type Job struct {
	ID                      string
	MsgID                   string
	FromPhone               string
	RawPayload              ports.IncomingEnvelope
	BodyText                string // Vazio até a Camada 3 (Media Worker) preencher
	RespondAudio            bool   // Legacy field kept for compatibility with older jobs
	RespondWithAudio        bool   // Explicit response mode; source of truth for output
	HasExplicitResponseMode bool   // True when the job contains an explicit response mode override
	Status                  string
	AttemptCount            int
	MaxAttempts             int
	CreatedAt               time.Time // DT-68: usado por MarkAIPending para calcular o teto MESSAGE_BUFFER_MAX
	PartsCount              int       // DT-68: fragmentos combinados pelo dreno de claim_next_message_job. 1 = turno de mensagem única.
}

// JobMeta contém metadados de conclusão para audit trail.
type JobMeta struct {
	Reason         string
	TokensUsed     int
	LatencyMs      int64
	ModelEffective string
}

// jobRow espelha a struct da tabela message_queue para parse de JSON.
type jobRow struct {
	ID           string          `json:"id"`
	MsgID        string          `json:"msg_id"`
	FromPhone    string          `json:"from_phone"`
	RawPayload   json.RawMessage `json:"raw_payload"`
	BodyText     *string         `json:"body_text"`
	RespondAudio bool            `json:"respond_audio"`
	Status       string          `json:"status"`
	AttemptCount int             `json:"attempt_count"`
	MaxAttempts  int             `json:"max_attempts"`
	CreatedAt    time.Time       `json:"created_at"`
	PartsCount   int             `json:"parts_count"`
}

// supabaseConfig armazena as credenciais para chamadas diretas via HTTP.
// Usa a mesma conexão do supabase.Client existente via REST API.
type supabaseConfig struct {
	url string
	key string
}

// Manager gerencia o ciclo de vida dos jobs na fila PostgreSQL.
// Usa SELECT FOR UPDATE SKIP LOCKED para garantir que múltiplos workers
// não processem o mesmo job simultaneamente.
type Manager struct {
	cfg          supabaseConfig
	httpClient   *http.Client
	bufferWindow time.Duration // DT-68: MESSAGE_BUFFER_WINDOW
	bufferMax    time.Duration // DT-68: MESSAGE_BUFFER_MAX

	// Acordam os workers parados, que sem isto dormem até 5 s entre consultas.
	temMidia chan struct{}
	temIA    chan struct{}
}

// Defaults de coalescência de mensagens (DT-68), usados quando SetBufferConfig
// não é chamado (ex: testes) ou recebe zero. bufferWindow=0 é o kill-switch
// explícito (MESSAGE_BUFFER_WINDOW=0): ver comentário em MarkAIPending.
const (
	DefaultMessageBufferWindow = 4 * time.Second
	DefaultMessageBufferMax    = 12 * time.Second
)

// NewManager cria um novo Manager de fila.
func NewManager(supabaseURL, supabaseKey string) *Manager {
	return &Manager{
		cfg: supabaseConfig{
			url: supabaseURL,
			key: supabaseKey,
		},
		httpClient:   &http.Client{Timeout: 10 * time.Second},
		bufferWindow: DefaultMessageBufferWindow,
		bufferMax:    DefaultMessageBufferMax,
		temMidia:     make(chan struct{}, 8),
		temIA:        make(chan struct{}, 8),
	}
}

// SetBufferConfig ajusta a janela de coalescência de mensagens picotadas
// (DT-68). Chamado no startup a partir de MESSAGE_BUFFER_WINDOW/
// MESSAGE_BUFFER_MAX; sem a chamada, valem os defaults de NewManager.
// window=0 desativa a coalescência por completo (todo job elegível de
// imediato, comportamento idêntico ao anterior ao DT-68).
func (m *Manager) SetBufferConfig(window, max time.Duration) {
	m.bufferWindow = window
	m.bufferMax = max
}

// Enqueue insere uma nova mensagem na fila.
// Usa upsert por msg_id para garantir idempotência (dedup automático).
// Retorna nil se a mensagem já estava na fila (duplicata ignorada com segurança).
func (m *Manager) Enqueue(ctx context.Context, msg ports.IncomingEnvelope) error {
	rawPayload, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("queue.Enqueue: falha ao serializar payload: %w", err)
	}

	responseMode := ports.ResolveResponseMode(msg)
	fallbackUsed := !msg.HasExplicitResponseMode && !msg.RespondWithAudio && msg.IsAudio
	LogResponseModeDecision(msg.ID, msg, responseMode, fallbackUsed)
	record := map[string]interface{}{
		"msg_id":        msg.ID,
		"from_phone":    msg.From,
		"raw_payload":   json.RawMessage(rawPayload),
		"respond_audio": responseMode,
		"status":        "pending",
	}

	payload, err := json.Marshal(record)
	if err != nil {
		return fmt.Errorf("queue.Enqueue: falha ao serializar record: %w", err)
	}

	reqURL := fmt.Sprintf("%s/rest/v1/message_queue?on_conflict=msg_id", m.cfg.url)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, reqURL, bytes.NewReader(payload))
	if err != nil {
		return fmt.Errorf("queue.Enqueue: falha ao criar request: %w", err)
	}
	m.setHeaders(req)
	// on_conflict=msg_id: sem esse parâmetro o PostgREST usa a PK (id, sempre um UUID novo)
	// como alvo do ON CONFLICT e a deduplicação nunca dispara (DT-67).
	req.Header.Set("Prefer", "resolution=ignore-duplicates,return=minimal")

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("queue.Enqueue: HTTP error: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		body, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("queue.Enqueue: supabase error (%d): %s", resp.StatusCode, string(body))
	}

	log.Printf("📬 [Queue] Job enfileirado: msgID=%s from=%s", msg.ID, msg.From)
	acordar(m.temMidia)
	return nil
}

// acordar avisa um worker parado. Canal cheio significa que já há avisos de
// sobra; perder um só devolve a espera à consulta periódica.
func acordar(c chan struct{}) {
	select {
	case c <- struct{}{}:
	default:
	}
}

// Claim busca e trava atomicamente o próximo job pendente.
// Usa a RPC 'claim_next_message_job' que executa o SELECT FOR UPDATE SKIP LOCKED.
// Retorna nil, nil se não há jobs disponíveis.
func (m *Manager) Claim(ctx context.Context, workerID string) (*Job, error) {
	return m.claimByStatus(ctx, workerID, "pending")
}

// ClaimAIPending busca e trava o próximo job pronto para processamento de IA.
func (m *Manager) ClaimAIPending(ctx context.Context, workerID string) (*Job, error) {
	return m.claimByStatus(ctx, workerID, "ai_pending")
}

// claimByStatus implementa o SKIP LOCKED via RPC para evitar duplo processamento.
func (m *Manager) claimByStatus(ctx context.Context, workerID, fromStatus string) (*Job, error) {
	targetStatus := "processing"
	if fromStatus == "ai_pending" {
		targetStatus = "ai_processing"
	}

	// Usa RPC PostgreSQL para atomicidade do SKIP LOCKED.
	// A RPC faz o UPDATE + RETURNING em uma única transação.
	args := map[string]interface{}{
		"p_from_status":   fromStatus,
		"p_target_status": targetStatus,
		"p_worker_id":     workerID,
	}

	payload, err := json.Marshal(args)
	if err != nil {
		return nil, fmt.Errorf("queue.Claim: marshal error: %w", err)
	}

	reqURL := fmt.Sprintf("%s/rest/v1/rpc/claim_next_message_job", m.cfg.url)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, reqURL, bytes.NewReader(payload))
	if err != nil {
		return nil, fmt.Errorf("queue.Claim: request error: %w", err)
	}
	m.setHeaders(req)

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("queue.Claim: HTTP error: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("queue.Claim: supabase error (%d): %s", resp.StatusCode, string(body))
	}

	// Resposta vazia significa fila vazia — não é erro
	if len(body) == 0 || string(body) == "null" || string(body) == "[]" {
		return nil, nil
	}

	// A RPC retorna um objeto único (não array)
	var row jobRow
	if body[0] == '[' {
		var rows []jobRow
		if err := json.Unmarshal(body, &rows); err != nil {
			return nil, fmt.Errorf("queue.Claim: parse error: %w", err)
		}
		if len(rows) == 0 {
			return nil, nil
		}
		row = rows[0]
	} else {
		if err := json.Unmarshal(body, &row); err != nil {
			return nil, fmt.Errorf("queue.Claim: parse error: %w", err)
		}
	}

	// Desserializa o raw_payload de volta para IncomingEnvelope
	var msg ports.IncomingEnvelope
	if err := json.Unmarshal(row.RawPayload, &msg); err != nil {
		// Não bloqueia — marca o job como falho e continua
		_ = m.MarkFailed(ctx, row.ID, fmt.Sprintf("payload_parse_error: %v", err), 0)
		return nil, nil
	}

	var bodyText string
	if row.BodyText != nil {
		bodyText = *row.BodyText
	}

	respondWithAudio := row.RespondAudio
	if msg.HasExplicitResponseMode {
		respondWithAudio = msg.RespondWithAudio
	}

	return &Job{
		ID:                      row.ID,
		MsgID:                   row.MsgID,
		FromPhone:               row.FromPhone,
		RawPayload:              msg,
		BodyText:                bodyText,
		RespondAudio:            row.RespondAudio,
		RespondWithAudio:        respondWithAudio,
		HasExplicitResponseMode: msg.HasExplicitResponseMode,
		Status:                  row.Status,
		AttemptCount:            row.AttemptCount,
		MaxAttempts:             row.MaxAttempts,
		CreatedAt:               row.CreatedAt,
		PartsCount:              row.PartsCount,
	}, nil
}

// janelaCompleta é a espera por uma continuação quando a mensagem já parece
// inteira. A janela normal (bufferWindow) fica para o que parece fragmento.
const janelaCompleta = 1500 * time.Millisecond

// esperaAlbum é o teto para juntar fotos mandadas de uma vez, que são lidas em
// paralelo e terminam em horas diferentes. Uma que ficasse para trás abriria
// outro turno, e ele cancela a confirmação pedida pelas primeiras.
const esperaAlbum = 25 * time.Second

// respostasInteiras são mensagens que, sozinhas, respondem ao que o bot
// perguntou. Número pequeno é opção de menu; "umas 200" continua fragmento.
var (
	respostasInteiras = map[string]bool{
		"sim": true, "s": true, "nao": true, "n": true, "ok": true, "confirmo": true, "pode": true, "pode sim": true,
		"isso": true, "correto": true, "certo": true, "errado": true, "corrigir": true, "depois": true, "cancelar": true, "cancela": true,
		"texto": true, "audio": true, "por texto": true, "por audio": true,
	}
	reOpcaoOuTelefone = regexp.MustCompile(`^(\d{1,2}|\+?\d[\d\s().-]{8,18})$`)
)

// parecePedidoCompleto diz se a mensagem dispensa a espera longa: áudio, pergunta,
// resposta curta ao bot, ou uma frase com quantidade e tamanho de frase inteira. "plantei alface hoje"
// e "no talhão 3" continuam esperando o resto.
func parecePedidoCompleto(texto string, audio bool) bool {
	texto = strings.TrimSpace(texto)
	return audio || strings.HasSuffix(texto, "?") || state.PedeAjuda(texto) ||
		respostasInteiras[strings.TrimRight(utils.Normalize(texto), " .!")] || reOpcaoOuTelefone.MatchString(texto) ||
		(strings.ContainsAny(texto, "0123456789") && len(strings.Fields(texto)) >= 6)
}

// prazoAgrupamento é quando o job pode ir para a IA: a janela contada de agora,
// sem passar de bufferMax desde a primeira mensagem do grupo.
func (m *Manager) prazoAgrupamento(texto string, audio bool, primeira time.Time) time.Time {
	janela := m.bufferWindow
	if !ports.TemFoto(texto) && parecePedidoCompleto(texto, audio) {
		janela = min(janela, janelaCompleta)
	}
	espera := m.bufferMax
	if ports.TemFoto(texto) {
		espera = max(espera, esperaAlbum)
	}
	prazo := time.Now().Add(janela)
	if teto := primeira.Add(espera); teto.Before(prazo) {
		prazo = teto
	}
	return prazo
}

// MarkAIPending atualiza o job com o texto processado e avança para ai_pending.
// Chamado pelo Media Worker após transcrição/extração bem-sucedida.
//
// A RPC claim_next_message_job só junta os jobs do telefone cujo next_retry_at já
// passou. Com um prazo por mensagem, a primeira saía sozinha antes de a segunda
// ficar pronta, e nenhuma das 180 mensagens de produção foi agrupada. Por isso a
// mensagem nova iguala o prazo das que ainda esperam.
//
// CreatedAt vazio faz o teto cair no passado e desativa a espera só deste job.
func (m *Manager) MarkAIPending(ctx context.Context, job *Job, bodyText string, respondAudio bool) error {
	prazo := m.prazoAgrupamento(bodyText, job.RawPayload.IsAudio, job.CreatedAt)
	if m.bufferWindow > 0 && ports.TemFoto(bodyText) && m.temOutraSendoLida(ctx, job) {
		prazo = job.CreatedAt.Add(esperaAlbum)
	}
	err := m.updateJob(ctx, job.ID, map[string]interface{}{
		"status":        "ai_pending",
		"body_text":     bodyText,
		"respond_audio": respondAudio,
		"claimed_at":    nil,
		"next_retry_at": prazo.UTC().Format(time.RFC3339Nano),
	})
	if err != nil {
		return err
	}
	if m.bufferWindow > 0 && job.FromPhone != "" {
		if p, err := m.igualarPrazos(ctx, job, bodyText); err != nil {
			log.Printf("⚠️ [Queue] Não consegui agrupar o job %s com os anteriores: %v", job.ID, err)
		} else if !p.IsZero() {
			prazo = p
		}
	}
	// A folga cobre a diferença entre o relógio daqui e o do banco.
	time.AfterFunc(time.Until(prazo)+100*time.Millisecond, func() { acordar(m.temIA) })
	return nil
}

// temOutraSendoLida diz se outra mensagem recente do telefone ainda não virou
// texto. Quando ela ficar pronta, igualarPrazos encurta a espera.
func (m *Manager) temOutraSendoLida(ctx context.Context, job *Job) bool {
	desde := job.CreatedAt.Add(-esperaAlbum).UTC().Format(time.RFC3339)
	corpo, err := m.rest(ctx, http.MethodGet, "message_queue?select=id&limit=1&status=in.(pending,processing)&attempt_count=eq.0&id=neq."+
		url.QueryEscape(job.ID)+"&from_phone=eq."+url.QueryEscape(job.FromPhone)+"&created_at=gte."+url.QueryEscape(desde), nil)
	if err != nil {
		return false
	}
	var outras []json.RawMessage
	return json.Unmarshal(corpo, &outras) == nil && len(outras) > 0
}

// igualarPrazos dá um prazo só às mensagens do telefone que ainda esperam a IA.
// Devolve zero se o job está sozinho. Retentativas (attempt_count > 0) têm o
// próprio backoff e ficam de fora.
func (m *Manager) igualarPrazos(ctx context.Context, job *Job, bodyText string) (time.Time, error) {
	filtro := "from_phone=eq." + url.QueryEscape(job.FromPhone) + "&status=eq.ai_pending&attempt_count=eq.0"
	var esperando []struct {
		ID        string    `json:"id"`
		CreatedAt time.Time `json:"created_at"`
	}
	corpo, err := m.rest(ctx, http.MethodGet, "message_queue?select=id,created_at&order=created_at.asc&"+filtro, nil)
	if err != nil {
		return time.Time{}, err
	}
	if err := json.Unmarshal(corpo, &esperando); err != nil {
		return time.Time{}, fmt.Errorf("queue.igualarPrazos: parse error: %w", err)
	}
	if len(esperando) < 2 {
		return time.Time{}, nil
	}
	prazo := m.prazoAgrupamento(bodyText, job.RawPayload.IsAudio, esperando[0].CreatedAt)
	corpo, err = json.Marshal(map[string]string{"next_retry_at": prazo.UTC().Format(time.RFC3339Nano)})
	if err != nil {
		return time.Time{}, err
	}
	_, err = m.rest(ctx, http.MethodPatch, "message_queue?"+filtro, corpo)
	return prazo, err
}

// MarkDone finaliza o job com sucesso e registra metadados de audit.
func (m *Manager) MarkDone(ctx context.Context, jobID string, meta JobMeta) error {
	log.Printf("✅ [Queue] Job concluído: id=%s reason=%s tokens=%d latency=%dms",
		jobID, meta.Reason, meta.TokensUsed, meta.LatencyMs)

	update := map[string]interface{}{
		"status":       "done",
		"processed_at": time.Now().UTC().Format(time.RFC3339),
		"error_msg":    nil,
	}
	return m.updateJob(ctx, jobID, update)
}

// MaxRetryAttempts e o numero de tentativas antes do dead letter.
//
// Existe como constante, e nao como numero solto no switch abaixo, porque a
// decisao "este job morreu" e tomada em mais de um lugar: aqui, e no
// MediaWorker, que precisa saber se deve avisar o produtor. Duplicar o numero
// faria as duas divergirem em silencio, e o sintoma seria o produtor ser
// avisado cedo demais ou nunca.
//
// ATENCAO: a coluna message_queue.max_attempts NAO e usada nesta decisao. Isso
// e divergencia pre-existente entre schema e codigo — a coluna existe, o
// codigo a ignora. Nao alterado aqui para nao mudar comportamento junto com
// uma correcao de outra natureza.
const MaxRetryAttempts = 3

// IsDeadLetter informa se a proxima tentativa esgota o limite de retentativas.
func IsDeadLetter(nextAttempt int) bool { return nextAttempt >= MaxRetryAttempts }

// MarkFailed registra falha, incrementa attempt_count e agenda o próximo retry.
// Backoff: 1ª falha=30s, 2ª=5min, 3ª+=dead letter (status=failed).
func (m *Manager) MarkFailed(ctx context.Context, jobID, reason string, currentAttempt int) error {
	nextAttempt := currentAttempt + 1

	// Calcula backoff exponencial
	var retryDelay time.Duration
	var newStatus string

	switch nextAttempt {
	case 1:
		retryDelay = 30 * time.Second
		newStatus = "pending"
	case 2:
		retryDelay = 5 * time.Minute
		newStatus = "pending"
	default:
		// Dead letter: sem mais tentativas
		newStatus = "failed"
		retryDelay = 0
		log.Printf("💀 [Queue] Dead letter: id=%s attempts=%d/%d reason=%s", jobID, nextAttempt, MaxRetryAttempts, reason)
	}

	update := map[string]interface{}{
		"status":        newStatus,
		"attempt_count": nextAttempt,
		"error_msg":     reason,
		"processed_at":  time.Now().UTC().Format(time.RFC3339),
	}

	if retryDelay > 0 {
		update["next_retry_at"] = time.Now().Add(retryDelay).UTC().Format(time.RFC3339)
		update["processed_at"] = nil
		log.Printf("🔄 [Queue] Retry agendado: id=%s attempt=%d/%d next_in=%s reason=%s",
			jobID, nextAttempt, 3, retryDelay, reason)
	}

	return m.updateJob(ctx, jobID, update)
}

// RunCleanup remove jobs done com mais de 7 dias.
// Deve ser chamado periodicamente pelo Harness (ex: a cada 6 horas).
func (m *Manager) RunCleanup(ctx context.Context) error {
	reqURL := fmt.Sprintf("%s/rest/v1/rpc/cleanup_message_queue", m.cfg.url)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, reqURL, bytes.NewReader([]byte("{}")))
	if err != nil {
		return fmt.Errorf("queue.RunCleanup: request error: %w", err)
	}
	m.setHeaders(req)

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("queue.RunCleanup: HTTP error: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	log.Printf("🧹 [Queue] Limpeza automática executada: %s", string(body))
	return nil
}

// updateJob é o helper interno para atualizar campos de um job via REST.
func (m *Manager) updateJob(ctx context.Context, jobID string, fields map[string]interface{}) error {
	payload, err := json.Marshal(fields)
	if err != nil {
		return fmt.Errorf("queue.updateJob: marshal error: %w", err)
	}
	_, err = m.rest(ctx, http.MethodPatch, "message_queue?id=eq."+jobID, payload)
	return err
}

// rest chama o PostgREST e devolve o corpo da resposta.
func (m *Manager) rest(ctx context.Context, metodo, caminho string, payload []byte) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, metodo, m.cfg.url+"/rest/v1/"+caminho, bytes.NewReader(payload))
	if err != nil {
		return nil, fmt.Errorf("queue.rest: request error: %w", err)
	}
	m.setHeaders(req)
	if metodo == http.MethodPatch {
		req.Header.Set("Prefer", "return=minimal")
	}

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("queue.rest: HTTP error: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("queue.rest: supabase error (%d): %s", resp.StatusCode, string(body))
	}
	return body, err
}

// setHeaders aplica os headers padrão do Supabase REST API.
func (m *Manager) setHeaders(req *http.Request) {
	req.Header.Set("apikey", m.cfg.key)
	req.Header.Set("Authorization", "Bearer "+m.cfg.key)
	req.Header.Set("Content-Type", "application/json")
}
