package state

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

type iaContada struct {
	llm.LLMProvider
	mu       sync.Mutex
	chamadas int
}

func (l *iaContada) conta() { l.mu.Lock(); l.chamadas++; l.mu.Unlock() }
func (l *iaContada) GenerateContent(context.Context, llm.ContentRequest) (llm.RespostaAgnostica, error) {
	l.conta()
	return llm.RespostaAgnostica{Texto: "resposta da IA"}, nil
}
func (l *iaContada) ClassifyIntent(context.Context, string) (llm.UnifiedIntentResult, string, error) {
	l.conta()
	return llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentRAG}, Confidence: 1}, "fake", nil
}
func (l *iaContada) AskSimple(context.Context, string, string) (string, string, error) {
	l.conta()
	return `{}`, "", nil
}
func (l *iaContada) DescribeImage(context.Context, []byte, string) (string, string, error) {
	l.conta()
	return "", "", nil
}
func (l *iaContada) ModelName() string { return "fake" }

type zapContado struct {
	ports.ChannelSender
	textos []string
}

// O aviso "Processando..." sai numa goroutine à parte: chega em qualquer ordem e,
// gravado junto com a resposta, fazia uma das duas sumir de `textos`. Fica de fora.
func (z *zapContado) Send(_ context.Context, e ports.OutboundEnvelope) error {
	if e.Text == MsgProcessando(e.To) {
		return nil
	}
	z.textos = append(z.textos, e.Text)
	return nil
}
func (z *zapContado) SendTyping(context.Context, ports.ChannelType, string) error { return nil }

// A conversa inteira: a consulta conhecida sai do banco, sem IA e sem gastar
// crédito; a que não deu para responder segue pela IA, como antes.
func TestConversaConsultaSemIA(t *testing.T) {
	const tel = "258841234567"
	var mu sync.Mutex
	cobrancas := 0
	caderno := http.StatusOK
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if r.Method == http.MethodPatch && strings.HasSuffix(r.URL.Path, "/profiles") {
			cobrancas++ // CheckAndDeductQuota atualiza o contador do perfil
		}
		switch {
		case strings.HasSuffix(r.URL.Path, "/profiles"):
			io.WriteString(w, `[{"id":"u1","pmo_ativo_id":1,"propriedade_ativa_id":1,"telefone":"`+tel+`"}]`)
		case strings.HasSuffix(r.URL.Path, "/caderno_campo"):
			w.WriteHeader(caderno)
			io.WriteString(w, `[{"id":"c1","data_registro":"2026-10-19","tipo_atividade":"Colheita","produto":"tomate","quantidade_valor":20,"quantidade_unidade":"kg"}]`)
		default:
			io.WriteString(w, `[]`)
		}
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	srvMCP := mcp.NewServer(sb, nil, nil, nil)
	srvMCP.InitializeTools()
	ia, zap, hist := &iaContada{}, &zapContado{}, history.NewManager(time.Hour, 20)
	dizer := func(texto string) ProcessResult {
		t.Helper()
		return ProcessMessage(context.Background(), ports.IncomingEnvelope{From: tel, Body: texto}, sb, nil, zap, ia, nil, srvMCP, hist, nil, RouterConfig{}, nil)
	}
	cobrado := func() int { mu.Lock(); defer mu.Unlock(); return cobrancas }

	if res := dizer("Minhas últimas colheitas"); res.Reason != "consulta_sem_ia" || ia.chamadas != 0 || cobrado() != 0 {
		t.Fatalf("motivo=%s chamadas=%d cobranças=%d", res.Reason, ia.chamadas, cobrado())
	}
	if r := zap.textos[len(zap.textos)-1]; !strings.HasPrefix(r, "📒 *Colheitas* — 1 registo") || !strings.Contains(r, "tomate · 20 kg") {
		t.Errorf("resposta: %q", r)
	}
	if h := hist.GetHistory(tel); len(h) != 2 || h[0].Content != "Minhas últimas colheitas" || !strings.Contains(h[1].Content, "tomate") {
		t.Errorf("a conversa precisa guardar a pergunta e a lista: %+v", h)
	}

	// Banco com erro e propriedade sem localização: a IA assume.
	mu.Lock()
	caderno = http.StatusInternalServerError
	mu.Unlock()
	for _, texto := range []string{"Minhas últimas colheitas", "Vai chover amanhã?"} {
		antes := ia.chamadas
		if res := dizer(texto); res.Reason == "consulta_sem_ia" || ia.chamadas == antes {
			t.Errorf("%q devia ter ido para a IA: motivo=%s", texto, res.Reason)
		}
	}
	if cobrado() != 2 {
		t.Errorf("as duas mensagens da IA deviam ser cobradas: %d", cobrado())
	}
}
