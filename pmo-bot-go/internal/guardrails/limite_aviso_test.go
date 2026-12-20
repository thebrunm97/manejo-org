package guardrails

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestAvisoLimite(t *testing.T) {
	br := EvaluationContext{PropriedadeID: 1, PmoID: 1, Telefone: "5534999990000"}
	mz := EvaluationContext{PropriedadeID: 1, PmoID: 1, Telefone: "258841234567"}
	m := func(kv ...interface{}) map[string]interface{} {
		r := map[string]interface{}{}
		for i := 0; i < len(kv); i += 2 {
			r[kv[i].(string)] = kv[i+1]
		}
		return r
	}
	painel := &MockLimitesProvider{LimiteTransacao: 1000, LimiteManejo: 100}
	for _, c := range []struct {
		caso, ferramenta string
		ctx              EvaluationContext
		limites          LimitesProvider
		args             map[string]interface{}
		quer             string // vazio: sem aviso
	}{
		{"valor normal", "registrar_compra_insumo", br, nil, m("valor_total", 800.0), ""},
		{"valor alto", "registrar_despesa", br, nil, m("valor_total", 60000.0), "R$ 60.000,00 passa do limite de segurança de R$ 50.000,00"},
		{"venda por unidade", "registrar_venda", br, nil, m("quantidade", 1000.0, "valor_unitario", 60.0), "R$ 60.000,00"},
		{"Moçambique tem outro padrão", "registrar_despesa", mz, nil, m("valor_total", 60000.0), ""},
		{"limite do painel", "registrar_compra_insumo", br, painel, m("valor_total", 1500.0), "limite de segurança de R$ 1.000,00"},
		{"quantidade do painel", "registrar_manejo_campo", br, painel, m("dosagem_valor", 150.0, "dosagem_unidade", "litros"), "150 litros passa do limite de segurança de 100 kg ou litros"},
		{"toneladas", "registrar_colheita", br, nil, m("quantidade", 6.0, "unidade", "toneladas"), "6 toneladas passa do limite de segurança de 5000 kg"},
		{"mudas não são quilos", "RegistrarPlantio", br, nil, m("quantidade_valor", 6000.0, "quantidade_unidade", "mudas"), ""},
		{"painel fora do ar usa o padrão", "registrar_despesa", br, &MockLimitesProvider{Err: errors.New("x")}, m("valor_total", 60000.0), "R$ 50.000,00"},
		{"consulta não avisa", "consultar_registros", br, nil, m("valor_total", 60000.0), ""},
	} {
		got := NewDeterministicEvaluator(c.limites).AvisoLimite(context.Background(), c.ctx, c.ferramenta, c.args)
		if (c.quer == "") != (got == "") || !strings.Contains(got, c.quer) {
			t.Errorf("%s: %q, esperava %q", c.caso, got, c.quer)
		}
	}
}
