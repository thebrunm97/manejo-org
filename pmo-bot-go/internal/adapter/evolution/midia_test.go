package evolution

import (
	"encoding/json"
	"testing"
)

func TestLocalizacao(t *testing.T) {
	for _, corpo := range []string{
		`{"locationMessage":{"degreesLatitude":-18.91,"degreesLongitude":-48.27,"name":"Sítio"}}`,
		`{"liveLocationMessage":{"degreesLatitude":-18.91,"degreesLongitude":-48.27}}`,
	} {
		if p := localizacao(json.RawMessage(corpo)); p == nil || p.Latitude != -18.91 || p.Longitude != -48.27 {
			t.Errorf("%s: %+v", corpo, p)
		}
	}
	for _, corpo := range []string{
		`{"conversation":"oi"}`,
		`{"locationMessage":{"name":"sem coordenada"}}`,
		`{"locationMessage":{"degreesLatitude":200,"degreesLongitude":-48.27}}`,
	} {
		if p := localizacao(json.RawMessage(corpo)); p != nil {
			t.Errorf("%s não é um ponto válido: %+v", corpo, p)
		}
	}
}
