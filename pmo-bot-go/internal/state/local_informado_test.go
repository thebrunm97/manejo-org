package state

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
)

func TestLocalFoiDito(t *testing.T) {
	for _, c := range []struct {
		fala, local string
		quer        bool
	}{
		// O caso real: a IA escreveu "Horta" sozinha.
		{"Colhi 50 pés de alface", "Horta", false},
		{"colhi 1 caixa de alface", "Talhão 01", false},
		{"colhi 30 kg de tomate no talhão", "Talhão 1", false},
		{"plantei milho", "Machamba", false},
		{"plantei milho na gleba 3", "Gleba 1", false},
		{"não sei, colhi 20 kg", "Não informado", false},

		{"colhi 50 pés de alface na horta", "Horta", true},
		{"colhi 50 pés no talhão 1", "Talhão 01", true},
		{"colhi no talhão um", "Talhão 1", true},
		{"foi no 3", "Talhão 3", true},
		{"3", "Canteiro 3", true},
		{"apliquei calda nos talhões 1 e 2", "Talhão 2", true},
		{"colhi na gleba do córrego, área toda", "Gleba Córrego - Área Total", true},
		{"colhi nas estufas", "Estufa", true},
		{"colhi no T3", "Talhão T3", true},
		{"semeei milho na machamba do rio", "Machamba do Rio", true},
	} {
		args := map[string]interface{}{"cultura": "x", "talhao": c.local}
		removerLocalInventado(args, []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: c.fala}})
		if _, ficou := args["talhao"]; ficou != c.quer {
			t.Errorf("%q com %q: ficou=%v, quer %v", c.fala, c.local, ficou, c.quer)
		}
	}
}

func TestLocalInventadoEmLoteERateio(t *testing.T) {
	var args map[string]interface{}
	_ = json.Unmarshal([]byte(`{"operacoes":[
		{"type":"caderno_campo","payload":{"produto":"alface","talhao_nome":"Horta"}},
		{"type":"caderno_campo","payload":{"produto":"milho","talhao_nome":"Talhão 2"}}],
		"alocacoes_talhoes":[{"talhao_nome":"Horta","valor_alocado":10}]}`), &args)
	removerLocalInventado(args, []llm.MensagemAgnostica{
		{Role: llm.PapelUser, Content: "colhi alface, e milho no talhão 2"},
		// A lista de talhões da fazenda não diz onde foi.
		{Role: llm.PapelAssistant, ToolCalls: []llm.ChamadaFerramentaAgnostica{{Nome: "consultar_dados_fazenda"}}},
		{Role: llm.PapelTool, Content: `[{"nome":"Horta"}]`},
	})
	b, _ := json.Marshal(args)
	if quer := `{"operacoes":[{"payload":{"produto":"alface"},"type":"caderno_campo"},{"payload":{"produto":"milho","talhao_nome":"Talhão 2"},"type":"caderno_campo"}]}`; string(b) != quer {
		t.Errorf("tem  %s\nquer %s", b, quer)
	}
}

// Quando a IA pergunta e o produtor responde só "sim", o local foi dito.
func TestLocalPerguntadoPelaIA(t *testing.T) {
	args := map[string]interface{}{"talhao": "Talhão 2"}
	removerLocalInventado(args, []llm.MensagemAgnostica{
		{Role: llm.PapelUser, Content: "colhi alface"},
		{Role: llm.PapelAssistant, Content: "Foi no Talhão 2?"},
		{Role: llm.PapelUser, Content: "isso"},
	})
	if args["talhao"] != "Talhão 2" {
		t.Error("o local confirmado pelo produtor foi descartado")
	}
}

func TestConfirmacaoAvisaLocalNaoInformado(t *testing.T) {
	c := llm.ChamadaFerramentaAgnostica{Nome: "registrar_colheita", Args: map[string]interface{}{"cultura": "alface"}}
	if !strings.Contains(textoPedidoConfirmacao("", nil, nil, c), "• *Local:* não informado") {
		t.Error(textoPedidoConfirmacao("", nil, nil, c))
	}
	c.Args["talhao"] = "Horta"
	if strings.Contains(textoPedidoConfirmacao("", nil, nil, c), "não informado") {
		t.Error(textoPedidoConfirmacao("", nil, nil, c))
	}
}

func TestPedidoDeConfirmacaoDePlantioEManejo(t *testing.T) {
	txt := textoPedidoConfirmacao("", nil, nil,
		llm.ChamadaFerramentaAgnostica{Nome: "registrar_plantio", Args: map[string]interface{}{"especies": "Couve", "quantidade_valor": 200.0, "quantidade_unidade": "mudas"}},
		llm.ChamadaFerramentaAgnostica{Nome: "registrar_manejo_campo", Args: map[string]interface{}{"tipo_manejo": "Capina", "talhao_nome": "Horta"}},
	)
	for _, trecho := range []string{"registro de plantio?", "• *Cultura:* Couve", "• *Quantidade:* 200 mudas", "• *Local:* não informado", "registro de manejo?", "• *Manejo:* Capina", "• *Local:* Horta"} {
		if !strings.Contains(txt, trecho) {
			t.Errorf("falta %q em:\n%s", trecho, txt)
		}
	}
	if strings.Count(txt, "não informado") != 1 {
		t.Errorf("o manejo tem local:\n%s", txt)
	}
}

func TestCanteiroComoLocal(t *testing.T) {
	for nome, c := range map[string]struct {
		ferramenta string
		args       map[string]interface{}
		quer       interface{}
	}{
		"só o número":      {"registrar_manejo_campo", map[string]interface{}{"canteiro_numero": 3.0}, "Canteiro 3"},
		"local vazio":      {"registrar_manejo_campo", map[string]interface{}{"canteiro_numero": 3.0, "talhao_nome": " "}, "Canteiro 3"},
		"talhão e número":  {"registrar_manejo_campo", map[string]interface{}{"canteiro_numero": 3.0, "talhao_nome": "Horta"}, "Horta"},
		"sem número":       {"registrar_manejo_campo", map[string]interface{}{"tipo_manejo": "Capina"}, nil},
		"outra ferramenta": {"criar_canteiros", map[string]interface{}{"canteiro_numero": 3.0}, nil},
	} {
		canteiroComoLocal(llm.ChamadaFerramentaAgnostica{Nome: c.ferramenta, Args: c.args})
		if got := c.args["talhao_nome"]; got != c.quer {
			t.Errorf("%s: %v, esperado %v", nome, got, c.quer)
		}
	}
}
