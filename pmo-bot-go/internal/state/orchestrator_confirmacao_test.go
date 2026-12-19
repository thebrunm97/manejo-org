package state

import (
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
)

func TestTextoPedidoConfirmacao(t *testing.T) {
	txt := textoPedidoConfirmacao(nil, llm.ChamadaFerramentaAgnostica{
		Nome: "registrar_colheita",
		Args: map[string]interface{}{
			"cultura":         "tomate",
			"quantidade":      30,
			"unidade":         "caixas",
			"idempotency_key": "abc",
			"raw_payload_id":  "xyz",
			"lote":            "",
		},
	})

	for _, esperado := range []string{"Confirma o registro de colheita?", "• cultura: tomate", "• quantidade: 30", "• unidade: caixas", "SIM", "Ainda não salvei nada"} {
		if !strings.Contains(txt, esperado) {
			t.Errorf("faltou %q em:\n%s", esperado, txt)
		}
	}
	for _, proibido := range []string{"idempotency", "raw payload", "lote", "✅"} {
		if strings.Contains(txt, proibido) {
			t.Errorf("não deveria conter %q:\n%s", proibido, txt)
		}
	}
}

// O local aparece com o mesmo nome e no mesmo lugar em todo registro: colheita
// usa o campo "talhao" e os outros "talhao_nome", mas pode ser estufa ou canteiro.
func TestPedidoConfirmacaoUsaLocalEmTodoRegistro(t *testing.T) {
	for ferramenta, campo := range campoDoLocal {
		texto := textoPedidoConfirmacao(nil, llm.ChamadaFerramentaAgnostica{Nome: ferramenta,
			Args: map[string]interface{}{campo: "Estufa 2", "unidade": "kg"}})
		if !strings.Contains(texto, "• unidade: kg\n• local: Estufa 2\n\nResponda") || strings.Contains(strings.ToLower(texto), "talh") {
			t.Errorf("%s: %s", ferramenta, texto)
		}
	}
}

// Em 2026-12-19 o pedido dizia "Ainda não salvei nada" com o lembrete da mesma
// mensagem já criado.
func TestPedidoConfirmacaoDizOQueJaFoiSalvo(t *testing.T) {
	colheita := llm.ChamadaFerramentaAgnostica{Nome: "registrar_colheita", Args: map[string]interface{}{"data": "2026-12-19", "talhao": "estufa"}}
	lembrete := "Lembrete agendado: Regar a horta, amanhã, 20/12 às 07:00."
	um := textoPedidoConfirmacao(linhasFeitas([]string{"agendar_lembrete"}, []string{lembrete}, parteJaSalva), colheita)
	if quer := "✅ " + lembrete + "\n\n📝 *Confirma o registro de colheita?*\n\n• data: 19/12/2026\n• local: estufa\n\nResponda *SIM* para salvar, ou me diga o que corrigir. Ainda não salvei este registro."; um != quer {
		t.Errorf("veio:\n%s\nquer:\n%s", um, quer)
	}
	dois := textoPedidoConfirmacao(linhasFeitas([]string{"registrar_avicultura"}, nil, parteJaSalva), colheita, colheita)
	if !strings.HasPrefix(dois, parteJaSalva+"\n\n📝") || !strings.HasSuffix(dois, "Ainda não salvei estes registros.") {
		t.Errorf("veio:\n%s", dois)
	}
}
