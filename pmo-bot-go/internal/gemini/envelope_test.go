package gemini

import (
	"reflect"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm/schema"
)

// O cadastro por WhatsApp manda o envelope do OpenRouter; o caminho direto do
// Gemini tem de receber os mesmos campos, na mesma ordem.
func TestEnvelopeChegaInteiroAoGemini(t *testing.T) {
	type cadastro struct {
		EhCadastro bool   `json:"eh_cadastro" jsonschema:"required"`
		Nome       string `json:"nome" jsonschema:"required"`
		AreaHa     string `json:"area_ha,omitempty"`
	}
	raw, err := schema.Reflect[cadastro]()
	if err != nil {
		t.Fatal(err)
	}
	env, err := schema.ForOpenRouter(raw, "dados_cadastro")
	if err != nil {
		t.Fatal(err)
	}
	s, err := googleSchemaDe(env)
	if err != nil {
		t.Fatal(err)
	}
	if quer := []string{"eh_cadastro", "nome", "area_ha"}; !reflect.DeepEqual(s.PropertyOrdering, quer) || len(s.Properties) != 3 || s.Properties["nome"] == nil {
		t.Errorf("campos=%v ordem=%v", s.Properties, s.PropertyOrdering)
	}
}
