package state

import (
	"context"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func TestPedidoUnico(t *testing.T) {
	for texto, quer := range map[string]bool{
		"Comprei um trator por 60 mil reais":                true,
		"Plantei 100 mudas de couve no canteiro 2.":         true,
		"Colhi 1,5 kg de rúcula":                            true,
		"Paguei 1.200 reais de frete":                       true,
		"Plantei alface e colhi tomate":                     false,
		"Comprei adubo, colhi tomate":                       false,
		"Colhi 30 pés de alface. Vai chover amanhã":         false,
		"Colhi 30 pés de alface\nplantei couve":             false,
		"Colhi 30 pés de alface, vai chover?":               false,
		"Comprei adubo também":                              false,
		"Colhi alface me lembra de regar amanhã às 8 horas": false,
		"": false,
	} {
		if got := pedidoUnico(texto); got != quer {
			t.Errorf("%q: %v, quer %v", texto, got, quer)
		}
	}
}

// Com tudo à espera do SIM, o segundo turno só gerava um texto que o pedido de
// confirmação substitui.
func TestPedidoUnicoDispensaSegundoTurno(t *testing.T) {
	colheita := llm.RespostaAgnostica{ToolCalls: []llm.ChamadaFerramentaAgnostica{{ID: "1", Nome: "registrar_colheita",
		Args: map[string]interface{}{"cultura": "alface", "quantidade": 30.0, "unidade": "pés", "talhao": "estufa"}}}}
	for msg, chamadas := range map[string]int{
		"Colhi 30 pés de alface na estufa":                 1,
		"Colhi 30 pés de alface na estufa e comprei adubo": 2,
	} {
		fake := &llmRoteirizado{respostas: []llm.RespostaAgnostica{colheita, {Texto: "Confirma?"}}}
		srv := mcp.NewServer(nil, nil, nil, nil)
		srv.InitializeTools()
		o := NewOrchestrator(fake, nil, srv)
		o.HITL, o.BusinessEvaluator, o.OutputJudge = nil, nil, nil
		resp, hist, _, _, _, err := o.ExecuteAgenticLoop(context.Background(), &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: "5534999990000"}, "",
			msg, []llm.FerramentaAgnostica{{Name: "registrar_colheita"}}, nil, mcp.NewLoopGuard(5), "", "", "", RouterResult{})
		if err != nil {
			t.Fatal(err)
		}
		if fake.chamadas != chamadas || !strings.Contains(resp, "Confirma o registro de colheita?") || hist[len(hist)-1].Content != resp {
			t.Errorf("%q: %d chamadas (quer %d), resposta %q", msg, fake.chamadas, chamadas, resp)
		}
	}
}
