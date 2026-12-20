//go:build e2e

package e2e

import (
	"strings"
	"testing"
)

// "Arranquei" não está nas palavras de colheita, e "chuva" leva ao assunto
// errado: a IA só recebe as ferramentas de clima e tem de pedir as outras.
func TestAssuntoErradoPedeOutrasFerramentasE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)

	bot := novoBotE2E(t, client)
	bot.enviar(t, "Depois da chuva arranquei 40 kg de mandioca no talhao principal, anota aí")
	if msgs := strings.Join(bot.esperarResposta(t, 1), "\n"); !strings.Contains(msgs, "Confirma o registro de colheita?") || !strings.Contains(msgs, "40 kg") {
		t.Errorf("a colheita não foi pedida: %s", msgs)
	}
}
