package mcp

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

func atualizarProp(t *testing.T, s *Server, args map[string]interface{}) map[string]interface{} {
	t.Helper()
	res, err := s.handleAtualizarPropriedade(context.Background(), args, tenantComPropriedade)
	require.NoError(t, err)
	return exigeMapa(t, res)
}

func TestAtualizarPropriedadePedeConfirmacaoComDePara(t *testing.T) {
	fake := &propriedadeFake{nome: "Sítio / Fazenda", cidade: "Uberlândia", uf: "MG"}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	res := atualizarProp(t, s, map[string]interface{}{"nome": "Sítio Boa Vista"})
	require.Equal(t, "requires_user_input", res["status"])
	require.Equal(t, MotivoConfirmacaoPendente, res["motivo"])
	require.Contains(t, res["message"], "Sítio / Fazenda → Sítio Boa Vista")
	require.Empty(t, fake.patches, "sem confirmação nada pode ser gravado")

	res = atualizarProp(t, s, map[string]interface{}{"nome": "Sítio Boa Vista", "confirmed": true})
	require.Equal(t, "success", res["status"])
	require.Len(t, fake.patches, 1)
	require.Equal(t, map[string]string{"nome": "Sítio Boa Vista"}, fake.patches[0], "só o nome muda")
}

func TestAtualizarPropriedadeSobrescreveLocalizacao(t *testing.T) {
	fake := &propriedadeFake{nome: "Sítio X", cidade: "Uberlândia", uf: "MG"}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	res := atualizarProp(t, s, map[string]interface{}{"cidade": "São Paulo", "uf": "sp"})
	require.Contains(t, res["message"], "Uberlândia, MG → São Paulo, SP")
	require.Empty(t, fake.patches)

	res = atualizarProp(t, s, map[string]interface{}{"cidade": "São Paulo", "uf": "sp", "confirmed": true})
	require.Equal(t, "success", res["status"])
	require.Equal(t, map[string]string{"cidade": "São Paulo", "uf": "SP", "pais": "BR"}, fake.patches[0])
}

func TestAtualizarPropriedadeValidaMunicipio(t *testing.T) {
	fake := &propriedadeFake{}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	res := atualizarProp(t, s, map[string]interface{}{"cidade": "Cidade Que Não Existe", "uf": "SP", "confirmed": true})
	require.Equal(t, "requires_user_input", res["status"])
	require.Empty(t, fake.patches)

	res = atualizarProp(t, s, map[string]interface{}{"cidade": "São Paulo", "uf": "XX", "confirmed": true})
	require.Equal(t, "requires_user_input", res["status"])
	require.Empty(t, fake.patches)
}

func TestAtualizarPropriedadeDadosIncompletos(t *testing.T) {
	fake := &propriedadeFake{}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	for _, args := range []map[string]interface{}{
		{},
		{"cidade": "São Paulo", "confirmed": true},
		{"uf": "SP", "confirmed": true},
		{"nome": string(make([]rune, 121)), "confirmed": true},
	} {
		res := atualizarProp(t, s, args)
		require.Equal(t, "requires_user_input", res["status"], "args %v", args)
	}
	require.Empty(t, fake.patches)
}

func TestAtualizarPropriedadeSemMudanca(t *testing.T) {
	fake := &propriedadeFake{nome: "Sítio X", cidade: "São Paulo", uf: "SP"}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	res := atualizarProp(t, s, map[string]interface{}{"nome": "Sítio X", "cidade": "são paulo", "uf": "sp", "confirmed": true})
	require.Equal(t, "success", res["status"])
	require.Empty(t, fake.patches)
}

func TestAtualizarPropriedadeSemPropriedadeAtiva(t *testing.T) {
	s := servidorComZarc(t)
	s.supabase = (&propriedadeFake{}).cliente(t)
	res, err := s.handleAtualizarPropriedade(context.Background(),
		map[string]interface{}{"nome": "X", "confirmed": true}, TenantCtx{Telefone: "5534999991234"})
	require.NoError(t, err)
	require.Equal(t, "error", exigeMapa(t, res)["status"])
}

func TestAtualizarPropriedadeRegistrada(t *testing.T) {
	s := NewServer(nil, nil, nil, nil)
	s.InitializeTools()
	tool, ok := s.tools["atualizar_propriedade"]
	require.True(t, ok)
	require.Equal(t, CategoryDBWrite, tool.Category)
}
