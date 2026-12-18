package state

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// llmConversa classifica tudo como CHAT sem entidades, como o Gemini fez com
// "Sim, confirmo" no E2E de 2026-12-18.
type llmConversa struct {
	llm.LLMProvider // só o que o fluxo chama está implementado
	historico       []llm.MensagemAgnostica
}

func (l *llmConversa) GenerateContent(_ context.Context, req llm.ContentRequest) (llm.RespostaAgnostica, error) {
	l.historico = req.History
	return llm.RespostaAgnostica{Texto: "Compra registrada."}, nil
}
func (l *llmConversa) ClassifyIntent(context.Context, string) (llm.UnifiedIntentResult, string, error) {
	return llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentChat}, Confidence: 0.95}, "fake", nil
}
func (l *llmConversa) AskSimple(context.Context, string, string) (string, string, error) {
	return `{"agent_domain":"general"}`, "fake", nil
}
func (l *llmConversa) DescribeImage(context.Context, []byte, string) (string, string, error) {
	return "", "", nil
}
func (l *llmConversa) ModelName() string { return "fake" }

func TestRespostaCurtaNaoViraSaudacao(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/profiles"):
			io.WriteString(w, `[{"id":"u1","pmo_ativo_id":1,"propriedade_ativa_id":1,"telefone":"5534999990000"}]`)
		case strings.Contains(r.URL.Path, "quota"):
			io.WriteString(w, `{"allowed":true,"success":true}`)
		default:
			io.WriteString(w, `[]`)
		}
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	const tel = "5534999990000"
	enviar := func(h *history.Manager) *llmConversa {
		ia := &llmConversa{}
		res := ProcessMessage(context.Background(), ports.IncomingEnvelope{From: tel + "@s.whatsapp.net", Body: "Sim, confirmo"},
			sb, nil, &mockSender{}, ia, nil, mcp.NewServer(sb, nil, nil, nil), h, nil, RouterConfig{}, nil)
		if !res.Success {
			t.Fatalf("resultado: %+v", res)
		}
		return ia
	}

	h := history.NewManager(time.Hour, 10)
	h.AddMessage(tel, "assistant", "📝 Confirma o registro de compra insumo?")
	ia := enviar(h)
	if len(ia.historico) < 2 || !strings.Contains(ia.historico[0].Content, "Confirma o registro") {
		t.Errorf("a IA tinha de receber a pergunta anterior com a resposta: %+v", ia.historico)
	}

	if ia := enviar(history.NewManager(time.Hour, 10)); ia.historico != nil {
		t.Errorf("sem conversa anterior vale a saudação, sem gastar a IA")
	}
}
