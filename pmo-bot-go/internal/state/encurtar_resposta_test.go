package state

import (
	"context"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

var respostaLonga = "O repolho leva de 90 a 120 dias. " + strings.Repeat("Faça o escalonamento dos talhões conforme o ciclo da cultivar. ", 12)

const respostaSimples = "Plante um pouco toda semana, não tudo de uma vez. Quantos repolhos quer entregar por semana?"

type avaliadorQueAnota struct{ viu string }

func (a *avaliadorQueAnota) Judge(_ context.Context, r guardrails.JudgeRequest) guardrails.JudgeVerdict {
	a.viu = r.LLMOutput
	return guardrails.JudgeVerdict{Approved: true}
}

func perguntar(t *testing.T, prompt, pergunta string, respostas ...llm.RespostaAgnostica) (string, string, int, string) {
	t.Helper()
	fake := &llmRoteirizado{respostas: respostas}
	srv := mcp.NewServer(nil, nil, nil, nil)
	srv.InitializeTools()
	juiz := &avaliadorQueAnota{}
	o := NewOrchestrator(fake, nil, srv)
	o.HITL, o.BusinessEvaluator, o.OutputJudge = nil, nil, juiz
	resp, hist, _, _, _, err := o.ExecuteAgenticLoop(context.Background(), &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: "5534999990000"}, prompt,
		pergunta, []llm.FerramentaAgnostica{{Name: "consultar_base_conhecimento"}}, nil, mcp.NewLoopGuard(5), "", "", "", RouterResult{})
	if err != nil {
		t.Fatal(err)
	}
	return resp, hist[len(hist)-1].Content, fake.chamadas, juiz.viu
}

func TestRespostaLongaEhEncurtada(t *testing.T) {
	const pergunta = "Como fazer um plano de plantio de repolho em longo prazo com entrega semanal"
	for _, prompt := range []string{"RAG", "CHAT"} {
		resp, hist, chamadas, juiz := perguntar(t, prompt, pergunta, llm.RespostaAgnostica{Texto: respostaLonga}, llm.RespostaAgnostica{Texto: respostaSimples})
		if resp != respostaSimples || hist != respostaSimples || chamadas != 2 {
			t.Errorf("%s: chamadas=%d resposta=%q histórico=%q", prompt, chamadas, resp, hist)
		}
		if prompt == "RAG" && juiz != respostaSimples {
			t.Errorf("o avaliador precisa ver o texto que sai: %q", juiz)
		}
	}
	// Pediu detalhe, ou já era curta: nenhuma chamada a mais.
	if resp, _, chamadas, _ := perguntar(t, "RAG", "me explica melhor o plano do repolho", llm.RespostaAgnostica{Texto: respostaLonga}); chamadas != 1 || !strings.Contains(resp, "90 a 120") {
		t.Errorf("detalhe pedido: chamadas=%d", chamadas)
	}
	if _, _, chamadas, _ := perguntar(t, "RAG", pergunta, llm.RespostaAgnostica{Texto: respostaSimples}); chamadas != 1 {
		t.Errorf("resposta curta: chamadas=%d", chamadas)
	}
}

func TestVersaoCurtaRuimNaoSai(t *testing.T) {
	for motivo, curto := range map[string]string{
		"vazia":            "",
		"ainda_longa":      respostaLonga,
		"numero_novo":      "Plante a cada 7 dias e espere 90 dias para colher.",
		"anuncia_registro": "✅ Plantio registrado com sucesso na sua horta.",
	} {
		if got := recusaCurto(respostaLonga, curto); got != motivo {
			t.Errorf("%q: %q, queria %q", curto, got, motivo)
		}
		if resp, _, _, _ := perguntar(t, "RAG", "como planejar repolho", llm.RespostaAgnostica{Texto: respostaLonga}, llm.RespostaAgnostica{Texto: curto}); !strings.Contains(resp, "90 a 120") {
			t.Errorf("%s: deveria sair o original, veio %q", motivo, resp)
		}
	}
	if got := recusaCurto(respostaLonga, "O repolho leva de 90 a 120 dias para colher."); got != "" {
		t.Errorf("recusou versão boa: %s", got)
	}
}

func TestPodeEncurtarSoOrientacao(t *testing.T) {
	for _, f := range []string{"consultar_registros", "calcular_recomendacao_adubacao", "consultar_previsao_tempo"} {
		if podeEncurtar(respostaLonga, "e aí", []string{"consultar_base_conhecimento", f}) {
			t.Errorf("%s traz dados que não podem ser resumidos", f)
		}
	}
}
