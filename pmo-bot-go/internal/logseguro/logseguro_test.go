package logseguro

import (
	"bytes"
	"log"
	"log/slog"
	"testing"
)

func TestMascarar(t *testing.T) {
	for entrada, quer := range map[string]string{
		"phone=5511912345678 user=u1":            "phone=***5678 user=u1",
		"De: 5511912345678@s.whatsapp.net":       "De: ***5678@s.whatsapp.net",
		"to=5511912345678:12@s.whatsapp.net":     "to=***5678:12@s.whatsapp.net",
		"fixo +551131234567,":                    "fixo +***4567,",
		"(MZ): 258841234567":                     "(MZ): ***4567",
		"from=123456789012345@lid":               "from=***2345@lid",
		"OTP inválido para maria.s@exemplo.org:": "OTP inválido para [e-mail]:",
		// O que não é telefone continua inteiro, senão o log não serve.
		"job 3EB05511912345678AB em 1766231000123 ms": "job 3EB05511912345678AB em 1766231000123 ms",
		"2026-12-20T11:54:34.123456789Z":              "2026-12-20T11:54:34.123456789Z",
		"id=da01689f-7a89-4477-8fd6-aa289335b99a":     "id=da01689f-7a89-4477-8fd6-aa289335b99a",
	} {
		if tem := string(mascarar([]byte(entrada))); tem != quer {
			t.Errorf("%q virou %q, queria %q", entrada, tem, quer)
		}
	}
}

// Como no servidor: o log.Printf comum passa pelo slog e sai mascarado.
func TestLogPrintfSaiMascarado(t *testing.T) {
	var buf bytes.Buffer
	antes := slog.Default()
	saidaAntes, flagsAntes := log.Writer(), log.Flags()
	defer func() {
		slog.SetDefault(antes)
		log.SetOutput(saidaAntes)
		log.SetFlags(flagsAntes)
	}()
	slog.SetDefault(slog.New(slog.NewJSONHandler(Nova(&buf), nil)))

	log.Printf("Recebida De: %s", "5511912345678@s.whatsapp.net")
	slog.Info("fila", slog.String("from", "258841234567"))

	if s := buf.String(); bytes.Contains(buf.Bytes(), []byte("91234")) || bytes.Contains(buf.Bytes(), []byte("84123")) || !bytes.Contains(buf.Bytes(), []byte("***5678")) {
		t.Errorf("log: %s", s)
	}
}
