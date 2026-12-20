//go:build e2e

package e2e

import (
	"strings"
	"testing"
)

// Trator não é insumo: vai só para o financeiro, e não para a lista de insumos
// do Plano de Manejo. Comprar também não é "Manutenção".
func TestCompraDeMaquinaEhDespesaE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)

	bot := novoBotE2E(t, client)
	bot.enviar(t, "Comprei um trator por 60 mil reais")
	msgs := strings.Join(bot.esperarResposta(t, 1), "\n")
	for _, quer := range []string{"confirma o registro de despesa?", "trator", "máquinas e equipamentos", "passa do limite de segurança"} {
		if !strings.Contains(strings.ToLower(msgs), quer) {
			t.Errorf("faltou %q: %s", quer, msgs)
		}
	}
}
