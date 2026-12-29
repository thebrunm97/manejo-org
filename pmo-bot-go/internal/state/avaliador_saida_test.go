package state

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// juizQueBarra barra tudo e guarda o que recebeu.
type juizQueBarra struct{ pedidos []guardrails.JudgeRequest }

func (j *juizQueBarra) Judge(_ context.Context, req guardrails.JudgeRequest) guardrails.JudgeVerdict {
	j.pedidos = append(j.pedidos, req)
	return guardrails.JudgeVerdict{Violations: []string{"ALUCINACAO_DADOS"}}
}

func rodarComJuiz(t *testing.T, frase string, respostas ...llm.RespostaAgnostica) (string, *juizQueBarra) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/lembretes") && r.Method == http.MethodGet {
			io.WriteString(w, `[{"id":"a","texto":"Regar a horta","quando":"2099-01-02T10:00:00Z"}]`)
			return
		}
		io.WriteString(w, `[]`)
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	srvMCP := mcp.NewServer(sb, nil, nil, nil)
	srvMCP.InitializeTools()
	juiz := &juizQueBarra{}
	o := NewOrchestrator(&llmRoteirizado{respostas: respostas}, sb, srvMCP)
	o.HITL, o.BusinessEvaluator, o.OutputJudge = nil, nil, juiz
	resp, _, _, _, _, err := o.ExecuteAgenticLoop(context.Background(), &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: "5534999990000"}, "DATABASE",
		frase, []llm.FerramentaAgnostica{{Name: "cancelar_lembrete"}}, nil, mcp.NewLoopGuard(5), "", "", "", RouterResult{})
	if err != nil {
		t.Fatal(err)
	}
	return resp, juiz
}

func chamada(nome string, args map[string]interface{}) llm.RespostaAgnostica {
	return llm.RespostaAgnostica{ToolCalls: []llm.ChamadaFerramentaAgnostica{{ID: "1", Nome: nome, Args: args}}}
}

// O lembrete já foi cancelado quando o avaliador barra o texto: o produtor tem de saber.
func TestRespostaBarradaDizOQueJaFoiFeito(t *testing.T) {
	resp, juiz := rodarComJuiz(t, "Cancela o lembrete de regar",
		chamada("cancelar_lembrete", map[string]interface{}{"busca": "regar"}),
		llm.RespostaAgnostica{Texto: "✅ O lembrete \"Regar a horta\" foi cancelado."})
	if !strings.Contains(resp, "✅ Lembrete cancelado: Regar a horta") || strings.Contains(resp, "especialista") {
		t.Errorf("resposta: %q", resp)
	}
	if len(juiz.pedidos) != 1 || len(juiz.pedidos[0].ToolResults) != 1 || !strings.Contains(juiz.pedidos[0].ToolResults[0], "Regar a horta") || juiz.pedidos[0].Hoje == "" {
		t.Errorf("o avaliador não recebeu o resultado da ferramenta: %+v", juiz.pedidos)
	}
}

func TestRespostaBarradaSemGravacaoNaoDizQueSalvou(t *testing.T) {
	resp, _ := rodarComJuiz(t, "Quanto colhi em março?", llm.RespostaAgnostica{Texto: "Você colheu 420 kg."})
	if strings.Contains(resp, "✅") || strings.Contains(resp, "420") || strings.Contains(resp, "especialista") {
		t.Errorf("resposta: %q", resp)
	}
}

func TestPedidoDeConfirmacaoNaoPassaPeloAvaliador(t *testing.T) {
	resp, juiz := rodarComJuiz(t, "Colhi 30 pés de alface na estufa",
		chamada("registrar_colheita", map[string]interface{}{"cultura": "alface", "quantidade": 30.0, "unidade": "pés", "talhao": "estufa"}),
		llm.RespostaAgnostica{Texto: "Confirma?"})
	if !strings.Contains(resp, "Confirma o registro de colheita?") || len(juiz.pedidos) != 0 {
		t.Errorf("avaliações=%d resposta=%q", len(juiz.pedidos), resp)
	}
}

// "É uma única planta" foi barrado porque o avaliador não sabia que "alfafa" veio da foto.
func TestAvaliadorRecebeAFotoDaConversa(t *testing.T) {
	foto := "[Foto enviada. O bot leu:\nTIPO: PRODUCAO\ncultura: alfafa | cerca de 5 plantas\nfim da foto]"
	juiz := &juizQueBarra{}
	o := NewOrchestrator(&llmRoteirizado{respostas: []llm.RespostaAgnostica{{Texto: "Certo, uma planta de alfafa. Em que canteiro ela está?"}}}, nil, mcp.NewServer(nil, nil, nil, nil))
	o.HITL, o.BusinessEvaluator, o.OutputJudge = nil, nil, juiz
	conversa := []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: foto}, {Role: llm.PapelAssistant, Content: "Onde elas estão?"}}
	if _, _, _, _, _, err := o.ExecuteAgenticLoop(context.Background(), &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: "5534999990000"}, "DATABASE",
		"É uma única planta", []llm.FerramentaAgnostica{{Name: "consultar_base_conhecimento"}}, conversa, mcp.NewLoopGuard(5), "", "", "", RouterResult{}); err != nil {
		t.Fatal(err)
	}
	if len(juiz.pedidos) != 1 || juiz.pedidos[0].Foto != foto {
		t.Fatalf("o avaliador precisa da leitura da foto: %+v", juiz.pedidos)
	}
}
