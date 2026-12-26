package mcp

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"
)

// false é "convencional"; sem a informação, o campo precisa ir vazio (DT-175).
func TestPropagacaoSemCertificacaoVaiVazia(t *testing.T) {
	for entrada, espera := range map[string]string{
		`{}`: "null", `{"sistema_organico":null}`: "null",
		`{"sistema_organico":true}`: "true", `{"sistema_organico":false}`: "false",
	} {
		var s RegistrarPropagacaoSchema
		require.NoError(t, json.Unmarshal([]byte(entrada), &s))
		b, err := json.Marshal(map[string]interface{}{"v": s.SistemaOrganico})
		require.NoError(t, err)
		require.JSONEq(t, `{"v":`+espera+`}`, string(b))
	}
}
