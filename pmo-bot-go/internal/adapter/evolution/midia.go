package evolution

import (
	"encoding/json"
	"math"
	"sort"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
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

// localizacao devolve o ponto de uma mensagem de localização (fixa ou em tempo
// real), ou nil.
func localizacao(mensagem json.RawMessage) *ports.Ponto {
	type ponto struct {
		Latitude  *float64 `json:"degreesLatitude"`
		Longitude *float64 `json:"degreesLongitude"`
	}
	var m struct {
		Fixa   ponto `json:"locationMessage"`
		AoVivo ponto `json:"liveLocationMessage"`
	}
	if json.Unmarshal(mensagem, &m) != nil {
		return nil
	}
	for _, p := range []ponto{m.Fixa, m.AoVivo} {
		if p.Latitude != nil && p.Longitude != nil && math.Abs(*p.Latitude) <= 90 && math.Abs(*p.Longitude) <= 180 {
			return &ports.Ponto{Latitude: *p.Latitude, Longitude: *p.Longitude}
		}
	}
	return nil
}
