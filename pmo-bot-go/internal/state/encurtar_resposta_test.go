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

const respostaSimples = "Plante um pouco toda semana, não tudo de uma vez. O repolho leva de 90 a 120 dias. Quantos repolhos quer entregar por semana?"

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
		"numero_novo":      "Plante a cada 7 dias e espere 90 a 120 dias para colher.",
		"medida_perdida":   "Plante um pouco toda semana e espere o repolho crescer.",
		"fonte":            "O repolho leva 90 a 120 dias. Fonte: Manual de Hortaliças",
		"anuncia_registro": "✅ Plantio registrado com sucesso na sua horta.",
	} {
		if got, _ := recusaCurto(respostaLonga, curto); got != motivo {
			t.Errorf("%q: %q, queria %q", curto, got, motivo)
		}
		resp, _, _, _ := perguntar(t, "RAG", "como planejar repolho", llm.RespostaAgnostica{Texto: respostaLonga}, llm.RespostaAgnostica{Texto: curto}, llm.RespostaAgnostica{Texto: curto})
		if resp != strings.TrimSpace(respostaLonga) {
			t.Errorf("%s: deveria sair o original, veio %q", motivo, resp)
		}
	}
	for original, curto := range map[string]string{
		respostaLonga: "1. Plante um pouco por semana.\n2. Espere 90 a 120 dias para colher.",
		"Dilua 5 gramas para cada 1 litro de água e aplique nas horas frescas do dia, com cuidado.": "Use 5 gramas por litro e aplique nas horas frescas.",
		"Dilua 5 gramas por litro de água e aplique nas horas frescas do dia, com muito cuidado.":   "Use 5 gramas para cada 1 litro e aplique nas horas frescas.",
	} {
		if got, _ := recusaCurto(original, curto); got != "" {
			t.Errorf("recusou versão boa (%s): %q", got, curto)
		}
	}
	if got, _ := recusaCurto("Semeie de outubro a dezembro, quando a chuva já começou.", "Semeie a partir de outubro, com a chuva."); got != "mes_perdido" {
		t.Errorf("mês perdido: %q", got)
	}
}

// Perdeu o prazo: a IA fica sabendo e tenta mais uma vez.
func TestEncurtarTentaDeNovo(t *testing.T) {
	resp, _, chamadas, _ := perguntar(t, "RAG", "como planejar repolho", llm.RespostaAgnostica{Texto: respostaLonga},
		llm.RespostaAgnostica{Texto: "Plante um pouco toda semana, sem parar."}, llm.RespostaAgnostica{Texto: respostaSimples})
	if resp != respostaSimples || chamadas != 3 {
		t.Errorf("chamadas=%d resposta=%q", chamadas, resp)
	}
}

func TestFonteSoQuandoVeioDaBase(t *testing.T) {
	base := []string{`consultar_base_conhecimento: {"result":"--- Documento: x ---\nDe acordo com o material tecnico 'Manual de Hortalicas Organicas [academico]':\nolericultura e adubação"}`}
	clima := []string{`consultar_janela_plantio: {"fonte":"ZARC/MAPA","janela":"outubro"}`}
	for _, c := range []struct {
		texto      string
		resultados []string
		corpo      string
		fonte      string
	}{
		{"Regue cedo.\n\n_Fonte: Manual de Olericultura Orgânica_", nil, "Regue cedo.", ""},
		{"Regue cedo.\n* _Fonte: Cartilha de Olericultura e Adubação_\n\nQuer ajuda?", base, "Regue cedo.\n\nQuer ajuda?", ""},
		{"Regue cedo. _Fonte: Manual de Hortaliças Orgânicas_", base, "Regue cedo.", "Manual de Hortaliças Orgânicas"},
		{"Regue cedo.\n\nFonte: Manual de Produção Orgânica (base geral)", nil, "Regue cedo.", ""},
		{"Plante em outubro. (Fonte: ZARC/MAPA)", clima, "Plante em outubro.", "ZARC/MAPA"},
		{"Semeie em outubro. (Fonte: ZARC/MAPA (outubro)).\n\nEspere a chuva (Fonte: ZARC/MAPA).", clima, "Semeie em outubro.\n\nEspere a chuva.", "ZARC/MAPA (outubro)"},
		{"Semeie em outubro. _Fonte: ZARC/MAPA (outubro)_.", clima, "Semeie em outubro.", "ZARC/MAPA (outubro)"},
		{"A água é fonte de vida.", nil, "A água é fonte de vida.", ""},
		{"_Fonte: Manual Inventado_", nil, semFonteParaCitar, ""},
		{"Regue cedo. Fonte: Lei 10.831 e IN 46. Quer ajuda?", nil, "Regue cedo. Quer ajuda?", ""},
		{"Regue cedo.\n- *Fontes:* Embrapa e FAO", nil, "Regue cedo.", ""},
	} {
		if corpo, fonte := separarFonte(c.texto, c.resultados); corpo != c.corpo || fonte != c.fonte {
			t.Errorf("%q: corpo=%q fonte=%q", c.texto, corpo, fonte)
		}
	}
	// "Fonte" de nutriente é orientação, não citação: nada pode sumir.
	for _, texto := range []string{
		"O feijão precisa de nitrogênio. Use boas fontes: esterco curtido, torta de mamona e adubo verde.",
		"Falta potássio.\n\nFontes: cinza de madeira e casca de banana.\n\nAplique na cova.",
		"*Fósforo*\n- Fonte: Farinha de osso",
		"Reforce o nitrogênio (fonte: esterco curtido) antes da floração.",
		"Procure outras fontes: a Embrapa e a Emater da sua cidade ajudam.",
	} {
		if corpo, fonte := separarFonte(texto, nil); corpo != texto || fonte != "" {
			t.Errorf("perdeu orientação: %q virou %q (fonte %q)", texto, corpo, fonte)
		}
	}
	if resp, _, _, _ := perguntar(t, "RAG", "como regar", llm.RespostaAgnostica{Texto: "Regue cedo.\n\n_Fonte: Manual Inventado_"}); resp != "Regue cedo." {
		t.Errorf("a fonte inventada saiu: %q", resp)
	}
}

func TestPodeEncurtarSoOrientacao(t *testing.T) {
	for _, f := range []string{"consultar_registros", "calcular_recomendacao_adubacao", "consultar_previsao_tempo", "registrar_plantio"} {
		if podeEncurtar(respostaLonga, "e aí", []string{"consultar_base_conhecimento", f}) {
			t.Errorf("%s traz dados que não podem ser resumidos", f)
		}
	}
}

// No cacto amarelado, "pode ser falta de adubo" saiu como "está amarelo por falta de adubo".
func TestEncurtarNaoViraCerteza(t *testing.T) {
	longa := "As folhas amarelas podem ser falta de adubo. " + strings.Repeat("Observe o vaso e a terra com calma todos os dias pela manhã. ", 10)
	const certeza = "Suas folhas estão amarelas por falta de adubo. Pela foto é só uma suspeita."
	const duvida = "Pode ser falta de adubo ou rega demais. Como você tem regado?"
	if got, _ := recusaCurto(longa, certeza); got != "certeza" {
		t.Errorf("certeza passou: %q", got)
	}
	if got, _ := recusaCurto(longa, duvida); got != "" {
		t.Errorf("recusou versão boa: %q", got)
	}
	// Na foto de planta doente a dúvida é exigida mesmo que o texto longo afirme.
	foto := "[Foto enviada. O bot leu:\nTIPO: PLANTA\ncultura: cacto\nfim da foto]\nO que acha?"
	afirmada := "As folhas estão amarelas por falta de adubo. " + strings.Repeat("Observe o vaso e a terra com calma todos os dias pela manhã. ", 10)
	resp, _, chamadas, _ := perguntar(t, "CHAT", foto, llm.RespostaAgnostica{Texto: afirmada},
		llm.RespostaAgnostica{Texto: certeza}, llm.RespostaAgnostica{Texto: duvida})
	if !strings.HasPrefix(resp, duvida) || chamadas != 3 {
		t.Errorf("chamadas=%d resposta=%q", chamadas, resp)
	}
}
