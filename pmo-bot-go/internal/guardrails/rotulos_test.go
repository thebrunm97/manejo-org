package guardrails_test

import (
	"slices"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
)

// Campo novo em ferramenta que pede confirmação precisa de rótulo em português,
// ou o produtor lê o nome interno.
func TestTodoCampoConfirmadoTemRotulo(t *testing.T) {
	srv := mcp.NewServer(nil, nil, nil, nil)
	srv.InitializeTools()
	naoAparecem := map[string]bool{"confirmed": true, "dry_run": true, "talhao_id": true, "demanda_id": true, "quantidade_comprometida": true,
		// vão juntas com a quantidade
		"quantidade": true, "unidade": true, "quantidade_valor": true, "quantidade_unidade": true, "dosagem_valor": true, "dosagem_unidade": true}
	for _, f := range srv.ListTools() {
		props, _ := f.Parameters["properties"].(map[string]interface{})
		// As da segunda parte só pedem o SIM em alguns casos (RequiresHITL).
		if _, confirma := props["confirmed"]; !confirma && !slices.Contains([]string{"registrar_avicultura", "cadastrar_propriedade", "registrar_cota_cooperativa"}, f.Name) {
			continue
		}
		for campo := range props {
			if _, ok := guardrails.NomesCampo[campo]; !ok && !naoAparecem[campo] {
				t.Errorf("%s: o campo %q não tem rótulo", f.Name, campo)
			}
		}
	}
}
