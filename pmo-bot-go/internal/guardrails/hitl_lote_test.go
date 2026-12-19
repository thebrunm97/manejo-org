package guardrails

import "testing"

// A ferramenta de lote tem dois nomes; um deles gravava sem o SIM.
func TestLotePedeConfirmacaoComOsDoisNomes(t *testing.T) {
	args := map[string]interface{}{"operacoes": []interface{}{map[string]interface{}{"tipo": "Colheita"}}}
	for _, nome := range []string{"RegistrarLoteOperacoes", "registrar_lote_operacoes"} {
		if pede, _ := RequiresHITL("5534999990000", nome, args); !pede {
			t.Errorf("%s grava sem confirmação", nome)
		}
	}
}
