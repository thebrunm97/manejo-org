package state

import "testing"

func TestFonteDaJanelaMZ(t *testing.T) {
	mz := []string{`consultar_janela_plantio: {"cultura":"milho","janelas_referencia":[{}],"pais":"Moçambique","status":"referencia_nao_oficial"}`}
	casos := []struct {
		nome, corpo string
		resultados  []string
		quer        bool
	}{
		{"datas sem dizer de onde", "A época de sementeira vai de 01/10 a 30/11.", mz, true},
		{"já diz que é referência", "Como referência, semeie de 01/10 a 30/11.", mz, false},
		{"já cita a FAO", "Pela FAO, de 01/10 a 30/11.", mz, false},
		{"sem datas", "Em que distrito fica a sua machamba?", mz, false},
		{"Brasil", "O plantio vai de 01/10 a 30/11.", []string{`consultar_janela_plantio: {"fonte":"ZARC/MAPA"}`}, false},
		{"sem janela publicada", "Choveu em 12/12.", []string{`consultar_janela_plantio: {"pais":"Moçambique","status":"sem_dado"}`}, false},
	}
	for _, c := range casos {
		if got := fonteDaJanelaMZ(c.corpo, c.resultados) != ""; got != c.quer {
			t.Errorf("%s: %v, esperava %v", c.nome, got, c.quer)
		}
	}
}
