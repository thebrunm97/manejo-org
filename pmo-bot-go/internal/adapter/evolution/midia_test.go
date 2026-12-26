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

func TestContato(t *testing.T) {
	const um = `"displayName":"José  Lima","vcard":"BEGIN:VCARD\nVERSION:3.0\nN:Lima;José;;;\nFN:José Lima\nitem1.TEL;waid=553499991234:+55 34 9999-1234\nitem1.X-ABLabel:Celular\nEND:VCARD"`
	const semWaid = `"displayName":"Ana","vcard":"BEGIN:VCARD\nFN:Ana\nTEL;type=CELL:+258 84 123 4567\nEND:VCARD"`
	for corpo, quer := range map[string]string{
		`{"contactMessage":{` + um + `}}`:                                        "José Lima 553499991234",
		`{"contactsArrayMessage":{"contacts":[{` + semWaid + `}]}}`:              "Ana 258841234567",
		`{"contactsArrayMessage":{"contacts":[{` + um + `},{` + semWaid + `}]}}`: "",
		`{"contactMessage":{"displayName":"X","vcard":"BEGIN:VCARD\nTEL:99\n"}}`: "",
		`{"conversation":"oi"}`:                                                  "",
	} {
		got := ""
		if c := contato(json.RawMessage(corpo)); c != nil {
			got = c.Nome + " " + c.Telefone
		}
		if got != quer {
			t.Errorf("%s: %q, queria %q", corpo, got, quer)
		}
	}
}

// Quem chega identificado por código (@lid) é reconhecido pelo telefone, quando ele vem.
func TestParseWebhookLIDUsaOTelefone(t *testing.T) {
	for alt, quer := range map[string]string{"553499991234@s.whatsapp.net": "553499991234@s.whatsapp.net", "": "111222333@lid", "444@lid": "111222333@lid"} {
		env, err := ParseWebhook([]byte(`{"event":"Message","data":{"Info":{"ID":"1","Chat":"111222333@lid","Sender":"111222333@lid","SenderAlt":"` + alt + `"},"Message":{"conversation":"oi"}}}`))
		if err != nil || env == nil || env.From != quer {
			t.Errorf("SenderAlt %q: %+v %v", alt, env, err)
		}
	}
}

func TestParseWebhookFoto(t *testing.T) {
	for corpo, legenda := range map[string]string{
		`{"imageMessage":{"mimetype":"image/jpeg","mediaKey":"k","jpegThumbnail":"mini"}}`:    "",
		`{"imageMessage":{"mimetype":"image/jpeg","mediaKey":"k","caption":" nota de hoje "}}`: "nota de hoje",
	} {
		env, err := ParseWebhook([]byte(`{"event":"Message","data":{"Info":{"ID":"1","Chat":"5534999990000@s.whatsapp.net","Type":"media"},"Message":` + corpo + `}}`))
		if err != nil || env == nil {
			t.Fatalf("env=%v err=%v", env, err)
		}
		if !env.IsImage || env.IsAudio || env.MidiaSemSuporte != "" || env.Body != legenda {
			t.Errorf("%s: %+v", corpo, env)
		}
		var m struct{ ImageMessage map[string]string }
		if json.Unmarshal(env.RawPayload, &m) != nil || m.ImageMessage["mediaKey"] != "k" || m.ImageMessage["jpegThumbnail"] != "" {
			t.Errorf("payload guardado: %s", env.RawPayload)
		}
	}
	env, _ := ParseWebhook([]byte(`{"event":"Message","data":{"Info":{"ID":"2","Chat":"5534999990000@s.whatsapp.net"},"Message":{"videoMessage":{"mimetype":"video/mp4"}}}}`))
	if env == nil || env.IsImage || env.MidiaSemSuporte != "vídeos" {
		t.Errorf("vídeo: %+v", env)
	}
}
