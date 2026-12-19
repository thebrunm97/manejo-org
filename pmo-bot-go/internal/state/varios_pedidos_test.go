package state

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func tc(id, nome string, args map[string]interface{}) llm.ChamadaFerramentaAgnostica {
	return llm.ChamadaFerramentaAgnostica{ID: id, Nome: nome, Args: args}
}

// rodarMensagem roda uma mensagem em que a IA faz estas chamadas, um grupo por turno.
func rodarMensagem(t *testing.T, ctx context.Context, phone string, turnos ...[]llm.ChamadaFerramentaAgnostica) (texto string, guardados []string, lembretes int) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/lembretes") && r.Method == http.MethodPost {
			lembretes++
		}
		io.WriteString(w, `[]`)
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	srvMCP := mcp.NewServer(sb, nil, nil, nil)
	srvMCP.InitializeTools()
	var respostas []llm.RespostaAgnostica
	for _, chamadas := range turnos {
		respostas = append(respostas, llm.RespostaAgnostica{ToolCalls: chamadas})
	}
	respostas = append(respostas, llm.RespostaAgnostica{Texto: "Pronto."})
	ctrl := &hitlFalso{}
	o := NewOrchestrator(&llmRoteirizado{respostas: respostas}, sb, srvMCP)
	o.HITL, o.BusinessEvaluator, o.OutputJudge, o.Phone = ctrl, nil, nil, phone
	texto, _, _, _, _, err = o.ExecuteAgenticLoop(ctx, &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: phone}, "DATABASE",
		"mensagem", []llm.FerramentaAgnostica{{Name: "x"}}, nil, mcp.NewLoopGuard(5), "", "", "", RouterResult{})
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range ctrl.pedidos {
		guardados = append(guardados, p.ToolName)
	}
	return texto, guardados, lembretes
}

const foneBR = "5534999990000"

func compraAlta(id string) llm.ChamadaFerramentaAgnostica {
	return tc(id, "registrar_compra_insumo", map[string]interface{}{"produto": "adubo", "quantidade_valor": 10.0, "quantidade_unidade": "sacos", "valor_total": 800.0})
}

// "Comprei adubo por 800 e me lembra de regar": a compra alta parava o
// processamento, e o resto da mensagem se perdia sem aviso.
func TestCompraAltaNaoPerdeOLembrete(t *testing.T) {
	txt, guardados, lembretes := rodarMensagem(t, context.Background(), foneBR,
		[]llm.ChamadaFerramentaAgnostica{compraAlta("1"), tc("2", "agendar_lembrete", map[string]interface{}{"texto": "Regar a horta", "daqui_minutos": 60.0})})
	if lembretes != 1 || strings.Join(guardados, ",") != "registrar_compra_insumo" {
		t.Errorf("lembretes=%d guardados=%v", lembretes, guardados)
	}
	for _, quer := range []string{"✅ Lembrete agendado: Regar a horta", "Confirma o registro de compra?", "R$ 800,00", "• *Data:* ", "Ainda não salvei este registro."} {
		if !strings.Contains(txt, quer) {
			t.Errorf("falta %q em:\n%s", quer, txt)
		}
	}
}

func TestColheitaECompraAltaPedemAsDuas(t *testing.T) {
	colheita := tc("1", "registrar_colheita", map[string]interface{}{"cultura": "alface", "quantidade": 30.0, "unidade": "pés"})
	txt, guardados, _ := rodarMensagem(t, context.Background(), foneBR, []llm.ChamadaFerramentaAgnostica{colheita, compraAlta("2")})
	if strings.Join(guardados, ",") != "registrar_colheita,registrar_compra_insumo" || !strings.Contains(txt, "salvar os 2") {
		t.Errorf("guardados=%v texto:\n%s", guardados, txt)
	}
}

// A entrada de aves espera o SIM e os ovos são anotados direto, com a mesma
// ferramenta: anotar os ovos não pode descartar a entrada.
func TestEntradaDeAvesSobreviveAosOvos(t *testing.T) {
	entrada := tc("1", "registrar_avicultura", map[string]interface{}{"evento": "entrada", "quantidade": 50.0, "finalidade": "postura"})
	ovos := tc("2", "registrar_avicultura", map[string]interface{}{"evento": "postura", "quantidade": 20.0})
	txt, guardados, _ := rodarMensagem(t, context.Background(), foneBR, []llm.ChamadaFerramentaAgnostica{entrada, ovos})
	if strings.Join(guardados, ",") != "registrar_avicultura" || !strings.Contains(txt, "Confirma o registro das aves?") {
		t.Errorf("guardados=%v texto:\n%s", guardados, txt)
	}
}

func TestRegistroRepetidoAvisaNoPedido(t *testing.T) {
	m := textoPedidoConfirmacao(foneBR, nil, []string{"⚠️ Já anotei compra de adubo (10) hoje às 12:00."}, compraAlta("1"))
	if !strings.HasPrefix(m, "⚠️ Já anotei compra de adubo (10) hoje às 12:00.\n\n📝 *Confirma o registro de compra?*") || !strings.HasSuffix(m, "Ainda não salvei nada.") {
		t.Errorf("veio:\n%s", m)
	}
}

// Cada intenção da mensagem roda o loop com o texto inteiro: a mesma compra
// pedida de novo na segunda daria dois registros com um SIM.
func TestSegundaIntencaoNaoRepeteOPedido(t *testing.T) {
	ctx := comJaPedidos(context.Background())
	_, primeira, _ := rodarMensagem(t, ctx, foneBR, []llm.ChamadaFerramentaAgnostica{compraAlta("1")})
	_, segunda, _ := rodarMensagem(t, ctx, foneBR, []llm.ChamadaFerramentaAgnostica{compraAlta("1")})
	if len(primeira) != 1 || len(segunda) != 0 {
		t.Errorf("primeira=%v segunda=%v", primeira, segunda)
	}
}

func TestPedidoEmMocambique(t *testing.T) {
	txt, _, _ := rodarMensagem(t, context.Background(), "258841234567", []llm.ChamadaFerramentaAgnostica{compraAlta("1")})
	if !strings.Contains(txt, "Confirma o registo de compra?") || !strings.Contains(txt, "800,00 MT") || !strings.HasSuffix(txt, "para guardar, ou me diga o que corrigir. Ainda não guardei nada.") {
		t.Errorf("veio:\n%s", txt)
	}
}
