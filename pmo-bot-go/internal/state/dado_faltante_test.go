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

// iaFaltaDado classifica a mensagem como o Gemini faz quando acha que falta algo.
type iaFaltaDado struct{ iaContada }

func (l *iaFaltaDado) ClassifyIntent(context.Context, string) (llm.UnifiedIntentResult, string, error) {
	l.conta()
	return llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentDatabase}, Confidence: 1, Entities: []llm.AcaoEstruturada{{
		Intencao: "registro", Atividade: "colheita", InsumoCultura: "alface", Quantidade: "50", Unidade: "pés",
		NecessitaMaisInfo: true, PerguntaAoUsuario: "Em qual talhão foi?",
	}}}, "fake", nil
}

// Quando falta dado, a conversa segue com a IA. A entrevista antiga tomava
// "Foi na horta" e "não" como a quantidade e gravava sem confirmação (DT-148).
func TestDadoFaltanteNaoGravaSemConfirmacao(t *testing.T) {
	const tel = "258841234567"
	var mu sync.Mutex
	var gravacoes []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "/rpc/rpc_registrar"):
			mu.Lock()
			gravacoes = append(gravacoes, r.URL.Path)
			mu.Unlock()
			io.WriteString(w, `{"id":"c1","lote":"L1"}`)
		case strings.HasSuffix(r.URL.Path, "/profiles"):
			io.WriteString(w, `[{"id":"u1","pmo_ativo_id":1,"propriedade_ativa_id":1,"telefone":"`+tel+`"}]`)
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
	ia, zap, hist := &iaFaltaDado{}, &zapContado{}, history.NewManager(time.Hour, 20)

	for _, texto := range []string{"Colhi 50 pés de alface", "Foi na horta", "não"} {
		res := ProcessMessage(context.Background(), ports.IncomingEnvelope{From: tel, Body: texto}, sb, nil, zap, ia, nil, srvMCP, hist, nil, RouterConfig{}, nil)
		if res.Reason != "agent_responded" {
			t.Errorf("%q: motivo=%s, devia ter ido para a IA", texto, res.Reason)
		}
		if estado, _, _ := hist.GetFSMState(tel); estado != StateInitial {
			t.Errorf("%q deixou a conversa em %q", texto, estado)
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if len(gravacoes) > 0 {
		t.Errorf("gravou sem confirmação: %v", gravacoes)
	}
}
