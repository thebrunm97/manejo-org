package webhook

import (
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

// Um lote com erro respondia "✅ Registro confirmado e gravado".
func TestResultadoDoLote(t *testing.T) {
	sucesso := []string{"Item 1 (Venda) registrado com sucesso"}
	erro := []string{"Erro no item 2 (Colheita): rpc: timeout"}
	if msg, ok := mensagemDoResultadoAprovado(&ports.BatchResult{Sucessos: sucesso}); !ok || !strings.HasPrefix(msg, "✅") {
		t.Errorf("tudo certo: %v %q", ok, msg)
	}
	if msg, ok := mensagemDoResultadoAprovado(&ports.BatchResult{Erros: erro}); ok || !strings.HasPrefix(msg, "❌") {
		t.Errorf("tudo errado: %v %q", ok, msg)
	}
	msg, _ := mensagemDoResultadoAprovado(&ports.BatchResult{Sucessos: sucesso, Erros: erro})
	if !strings.Contains(msg, "Gravei 1 de 2. Não consegui gravar: item 2 (Colheita).") || strings.Contains(msg, "timeout") {
		t.Errorf("parcial: %q", msg)
	}
}
