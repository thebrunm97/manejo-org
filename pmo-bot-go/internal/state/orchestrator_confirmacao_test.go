package state

import (
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
)

func TestTextoPedidoConfirmacao(t *testing.T) {
	txt := textoPedidoConfirmacao("", nil, nil, llm.ChamadaFerramentaAgnostica{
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

	for _, esperado := range []string{"Confirma o registro de colheita?", "• *Cultura:* tomate", "• *Quantidade:* 30 caixas", "SIM", "Ainda não salvei nada"} {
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
		texto := textoPedidoConfirmacao("", nil, nil, llm.ChamadaFerramentaAgnostica{Nome: ferramenta,
			Args: map[string]interface{}{campo: "Estufa 2", "quantidade": 3, "unidade": "kg", "observacoes": "x"}})
		if !strings.Contains(texto, "\n• *Local:* Estufa 2\n\nResponda") || strings.Contains(strings.ToLower(texto), "talh") {
			t.Errorf("%s: %s", ferramenta, texto)
		}
	}
}

// Em 2026-12-19 o pedido dizia "Ainda não salvei nada" com o lembrete da mesma
// mensagem já criado.
func TestPedidoConfirmacaoDizOQueJaFoiSalvo(t *testing.T) {
	colheita := llm.ChamadaFerramentaAgnostica{Nome: "registrar_colheita", Args: map[string]interface{}{"data": "2026-12-19", "talhao": "estufa"}}
	lembrete := "Lembrete agendado: Regar a horta, amanhã, 20/12 às 07:00."
	um := textoPedidoConfirmacao("", linhasFeitas([]string{"agendar_lembrete"}, []string{lembrete}, parteJaSalva), nil, colheita)
	if quer := "✅ " + lembrete + "\n\n📝 *Confirma o registro de colheita?*\n\n• *Data:* 19/12/2026\n• *Local:* estufa\n\nResponda *SIM* para salvar, ou me diga o que corrigir. Ainda não salvei este registro."; um != quer {
		t.Errorf("veio:\n%s\nquer:\n%s", um, quer)
	}
	dois := textoPedidoConfirmacao("", linhasFeitas([]string{"registrar_avicultura"}, nil, parteJaSalva), nil, colheita, colheita)
	if !strings.HasPrefix(dois, parteJaSalva+"\n\n📝") || !strings.HasSuffix(dois, "Ainda não salvei estes registros.") {
		t.Errorf("veio:\n%s", dois)
	}
}

// O pedido mostrava o nome interno dos campos: "item area", "tipo limpeza".
func TestLayoutDoPedidoDeConfirmacao(t *testing.T) {
	for _, c := range []struct {
		phone, ferramenta string
		args              map[string]interface{}
		quer              string
	}{
		{"5534999990000", "registrar_limpeza",
			map[string]interface{}{"item_area": "Trator", "tipo_limpeza": "Lavagem", "produto_utilizado": "sabonete neutro", "data": "2026-12-18"},
			"📝 *Confirma o registro de limpeza?*\n\n• *Item/área:* Trator\n• *Tipo de limpeza:* Lavagem\n• *Produto:* sabonete neutro\n• *Data:* 18/12/2026"},
		{"5534999990000", "registrar_venda",
			map[string]interface{}{"produto": "Alface", "quantidade": 30.0, "unidade": "pés", "valor_total": 1200.5, "cliente": "Feira", "destinacao": "doacao", "data": "2026-12-19", "talhao": "canteiro 3"},
			"📝 *Confirma o registro de venda?*\n\n• *Produto:* Alface\n• *Quantidade:* 30 pés\n• *Valor:* R$ 1.200,50\n• *Cliente:* Feira\n• *Data:* 19/12/2026\n• *Destinação:* Doação\n• *Local:* canteiro 3"},
		{"258841234567", "registrar_compra_insumo",
			map[string]interface{}{"produto": "adubo", "quantidade_valor": 2.5, "quantidade_unidade": "kg", "valor_total": 300.0, "nota_fiscal": "12", "confirmed": false},
			"📝 *Confirma o registo de compra?*\n\n• *Produto:* adubo\n• *Quantidade:* 2,5 kg\n• *Valor:* 300,00 MT\n• *Factura:* 12"},
		{"", "criar_talhao", map[string]interface{}{"nome_talhao": "Gleba 1", "area_hectares": 0.5},
			"📝 *Confirma a criação do talhão?*\n\n• *Talhão:* Gleba 1\n• *Área (ha):* 0,5"},
	} {
		txt := textoPedidoConfirmacao(c.phone, nil, nil, llm.ChamadaFerramentaAgnostica{Nome: c.ferramenta, Args: c.args})
		if !strings.HasPrefix(txt, c.quer+"\n\nResponda") {
			t.Errorf("%s veio:\n%s\n\nqueria:\n%s", c.ferramenta, txt, c.quer)
		}
	}
}
