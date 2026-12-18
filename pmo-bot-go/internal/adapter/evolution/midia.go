package evolution

import (
	"encoding/json"
	"sort"
	"strings"
)

// midiasSemSuporte mapeia o campo da mensagem do WhatsApp para como o bot chama
// aquilo ao avisar o produtor que não consegue abrir. Só entra o que alguém
// manda esperando resposta: figurinha, reação, edição e apagamento ficam de
// fora, porque responder a eles só incomodaria.
var midiasSemSuporte = map[string]string{
	"imageMessage":               "fotos",
	"videoMessage":               "vídeos",
	"documentMessage":            "documentos",
	"documentWithCaptionMessage": "documentos",
	"locationMessage":            "localizações",
	"liveLocationMessage":        "localizações",
	"contactMessage":             "contatos",
	"contactsArrayMessage":       "contatos",
}

// midiaSemSuporte devolve o nome da mídia que o bot não trata ("" se não for
// uma) e os campos presentes na mensagem, para o log. Só os nomes dos campos:
// o conteúdo é do produtor.
func midiaSemSuporte(mensagem json.RawMessage) (midia, campos string) {
	var m map[string]json.RawMessage
	if json.Unmarshal(mensagem, &m) != nil {
		return "", "?"
	}
	nomes := make([]string, 0, len(m))
	for campo := range m {
		nomes = append(nomes, campo)
		if nome := midiasSemSuporte[campo]; nome != "" {
			midia = nome
		}
	}
	sort.Strings(nomes)
	return midia, strings.Join(nomes, ",")
}
