package schema_test

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/llm/schema"
)

// O Gemini escreve os campos na ordem de PropertyOrdering; sem ela, em ordem
// alfabética, e uma colheita sem valor travava em valor_total (DT-148).
func TestForGoogleMantemOrdemDosCampos(t *testing.T) {
	raw, err := schema.Reflect[llm.UnifiedIntentResult]()
	require.NoError(t, err)
	s, err := schema.ForGoogle(raw)
	require.NoError(t, err)

	assert.Equal(t, []string{"intents", "confidence", "reasoning", "entidades"}, s.PropertyOrdering)
	acao := s.Properties["entidades"].Items
	assert.Equal(t, []string{"talhao", "canteiros", "talhoes_aplicados"}, acao.Properties["localizacao"].PropertyOrdering)

	// O Gemini recusa a ordem se faltar ou sobrar campo.
	campos := make([]string, 0, len(acao.Properties))
	for nome := range acao.Properties {
		campos = append(campos, nome)
	}
	assert.ElementsMatch(t, campos, acao.PropertyOrdering)
	assert.Equal(t, "pergunta_ao_usuario", acao.PropertyOrdering[len(acao.PropertyOrdering)-1])
	assert.Less(t, slices.Index(acao.PropertyOrdering, "valor_total"), slices.Index(acao.PropertyOrdering, "data"))
}

// O OpenRouter recebe a ordem pelo próprio JSON, e o conteúdo não pode mudar.
func TestForOpenRouterMantemOrdemDosCampos(t *testing.T) {
	raw, err := schema.Reflect[llm.UnifiedIntentResult]()
	require.NoError(t, err)
	envelope, err := schema.ForOpenRouter(raw, "UnifiedIntentResult")
	require.NoError(t, err)
	enviado, err := json.Marshal(envelope)
	require.NoError(t, err)

	google, err := schema.ForGoogle(raw)
	require.NoError(t, err)
	pos := -1
	for _, campo := range google.Properties["entidades"].Items.PropertyOrdering {
		i := strings.Index(string(enviado), `"`+campo+`":{`)
		assert.Greater(t, i, pos, campo)
		pos = i
	}

	var original, depois map[string]any
	require.NoError(t, json.Unmarshal(raw, &original))
	require.NoError(t, json.Unmarshal(enviado, &depois))
	props := func(m map[string]any) map[string]any {
		return m["properties"].(map[string]any)["entidades"].(map[string]any)["items"].(map[string]any)["properties"].(map[string]any)
	}
	recebido := depois["json_schema"].(map[string]any)["schema"].(map[string]any)
	assert.Len(t, props(recebido), len(props(original)))
}
