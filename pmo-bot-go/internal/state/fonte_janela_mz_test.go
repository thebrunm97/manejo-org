package state

import (
	"encoding/json"
	"testing"
)

func TestFonteDaJanelaMZ(t *testing.T) {
	const (
		fao   = "calendário agrícola da FAO; é uma referência, não uma recomendação oficial"
		iiam  = "Embrapa / IIAM — Horticultura em Moçambique (2015), cap. 15"
		ficha = "Catálogo de variedades do IIAM"
	)
	janela := func(fontes ...string) []string {
		js := []map[string]string{}
		for _, f := range fontes {
			js = append(js, map[string]string{"fonte": f})
		}
		b, _ := json.Marshal(map[string]any{"pais": "Moçambique", "janelas_referencia": js})
		return []string{"consultar_janela_plantio: " + string(b)}
	}
	daFAO := janela("FAO Crop Calendar (Moçambique)", "FAO Crop Calendar (Moçambique)")
	casos := []struct {
		nome, corpo, fonte string
		resultados         []string
		quer               string
	}{
		{"datas em número", "Semeie de 01/10 a 30/11.", "", daFAO, fao},
		{"meses por extenso", "Semeie de outubro a novembro.", "", daFAO, fao},
		{"mês com acento e maiúscula", "Semeie até Março.", "", daFAO, fao},
		{"diz que é referência, mas não de quem", "Como referência, semeie de 01/10 a 30/11.", "", daFAO, fao},
		{"já cita a FAO", "Pela FAO, de 01/10 a 30/11.", "", daFAO, ""},
		{"a IA citou a FAO na linha da fonte", "Semeie em outubro.", "FAO Crop Calendar", daFAO, "FAO Crop Calendar"},
		{"a IA citou só a fonte das variedades", "Semeie em outubro.", ficha, daFAO, ficha + "; " + fao},
		{"cultura que não vem da FAO", "Plante de 21/03 a 15/04.", "", janela(iiam), iiam + avisoReferencia},
		{"sem datas", "Em que distrito fica a sua machamba?", "", daFAO, ""},
		{"Brasil", "O plantio vai de 01/10 a 30/11.", "", []string{`consultar_janela_plantio: {"fonte":"ZARC/MAPA"}`}, ""},
		{"sem janela publicada", "Choveu em 12/12.", "", janela(), ""},
		{"outra ferramenta", "Choveu em 12/12.", "", []string{"consultar_clima: {}"}, ""},
	}
	for _, c := range casos {
		if got := comFonteDaJanelaMZ(c.corpo, c.fonte, c.resultados); got != c.quer {
			t.Errorf("%s: %q, esperava %q", c.nome, got, c.quer)
		}
	}
}
