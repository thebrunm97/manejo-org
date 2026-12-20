//go:build e2e

package e2e

import (
	"strings"
	"testing"
)

// O cadastro guiado do Brasil com a IA de verdade lendo as áreas. O produtor do
// fixture já tem propriedade, então começa nas áreas; o teste para antes do SIM
// e não grava nada.
func TestCadastroGuiadoDasAreasE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)

	bot := novoBotE2E(t, client)
	n := 0
	dizer := func(texto string, quer ...string) {
		t.Helper()
		n++
		bot.enviar(t, texto)
		msgs := bot.esperarResposta(t, n)
		if len(msgs) < n {
			t.Fatalf("o bot não respondeu a %q", texto)
		}
		ultima := msgs[len(msgs)-1]
		for _, q := range quer {
			if !strings.Contains(strings.ToLower(ultima), strings.ToLower(q)) {
				t.Errorf("%q: faltou %q em:\n%s", texto, q, ultima)
			}
		}
	}

	dizer("Quero cadastrar minhas áreas", "áreas de plantio")
	dizer("Tem a horta da mina com 10 canteiros e o pomar velho de meio hectare.",
		"Horta da mina:* 10 canteiros, tamanho não informado", "Pomar velho:* 0,5 hectare", "Responda *SIM*")
	dizer("o pomar velho na verdade tem 2 tarefas", "Horta da mina:* 10 canteiros", "Pomar velho:* 2 tarefas (cerca de")
	dizer("Não", "de novo")

	if l := restGet(t, "talhoes?nome=in.(%22Horta%20da%20mina%22,%22Pomar%20velho%22)&select=id"); len(l) != 0 {
		t.Errorf("gravou sem SIM: %v", l)
	}
}
