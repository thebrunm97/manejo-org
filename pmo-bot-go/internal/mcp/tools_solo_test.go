package mcp

import (
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/solo"
)

func TestRespostaSolo(t *testing.T) {
	casos := []struct {
		nome   string
		d      dadosSolo
		tem    []string
		naoTem []string
	}{
		{"feijão em CaCl2", dadosSolo{cultura: "feijão", ph: 5.2, metodoPH: solo.CaCl2},
			[]string{"cerca de 5,8 em água", "pH 5,2 em CaCl2: IDEAL", "4,9 a 5,4", "50% a 60%"}, []string{"FALTA"}},
		{"mesmo número em água é baixo", dadosSolo{cultura: "feijão", ph: 5.2, metodoPH: solo.Agua},
			[]string{"pH 5,2 em água: BAIXO", "5,5 a 6,0"}, nil},
		{"sem método, pergunta e não julga", dadosSolo{cultura: "alface", ph: 5.6},
			[]string{"em água ou em CaCl2?"}, []string{"IDEAL.", "BAIXO", "Conversão"}},
		{"só converter", dadosSolo{ph: 5.8, metodoPH: solo.Agua}, []string{"cerca de 5,2 em CaCl2"}, []string{"FALTA"}},
		{"só as faixas", dadosSolo{cultura: "alface"}, []string{"6,0 a 6,5 em água", "5,4 a 5,9 em CaCl2", "70% ou mais"}, []string{"FALTA"}},
		{"fósforo sem método", dadosSolo{cultura: "tomate", fosforo: 50, argila: 40}, []string{"por Mehlich ou por resina?"}, []string{"Ideal: acima"}},
		{"mehlich sem argila", dadosSolo{cultura: "tomate", fosforo: 50, metodoP: "mehlich"}, []string{"FALTA SABER a argila"}, []string{"Ideal: acima"}},
		{"mehlich de hortaliça", dadosSolo{cultura: "tomate", fosforo: 48, argila: 40, metodoP: "mehlich"}, []string{"BAIXO. Ideal: acima de 48"}, nil},
		{"resina dispensa a argila", dadosSolo{cultura: "milho", fosforo: 50.9, metodoP: "resina"}, []string{"IDEAL. Ideal: acima de 40", "IAC"}, []string{"FALTA"}},
		{"São Paulo usa a tabela do IAC", dadosSolo{cultura: "alface", v: 75, uf: "SP"}, []string{"V% de 75: BAIXO", "80% ou mais", "Boletim 200"}, []string{"Minas"}},
		{"RS não tem teto de pH", dadosSolo{cultura: "milho", ph: 6.8, metodoPH: solo.Agua, uf: "RS"}, []string{"IDEAL", "6,0 ou mais", "RS e de SC"}, []string{"técnico da região"}},
		{"estado sem tabela avisa", dadosSolo{cultura: "alface", uf: "BA"}, []string{"fica em BA", "70% ou mais"}, nil},
		{"cultura sem referência", dadosSolo{cultura: "pupunha", v: 60}, []string{"não invente"}, []string{"IDEAL"}},
		{"número que não é pH", dadosSolo{cultura: "alface", ph: 52, metodoPH: solo.Agua}, []string{"não é um pH"}, []string{"Conversão"}},
	}
	for _, c := range casos {
		t.Run(c.nome, func(t *testing.T) {
			r := respostaSolo(c.d)
			for _, s := range c.tem {
				if !strings.Contains(r, s) {
					t.Errorf("faltou %q em:\n%s", s, r)
				}
			}
			for _, s := range c.naoTem {
				if strings.Contains(r, s) {
					t.Errorf("não devia ter %q em:\n%s", s, r)
				}
			}
		})
	}
}
