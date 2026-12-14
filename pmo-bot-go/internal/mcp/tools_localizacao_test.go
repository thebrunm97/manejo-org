package mcp

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// propriedadeFake simula a tabela propriedades no PostgREST: responde o GET
// com a localização atual e guarda o corpo de cada PATCH.
type propriedadeFake struct {
	mu      sync.Mutex
	nome    string
	cidade  string
	uf      string
	patches []map[string]string
}

func (p *propriedadeFake) cliente(t *testing.T) *supabase.Client {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// supabase.NewClient carrega a lista de insumos proibidos ao subir.
		if r.URL.Path == "/rest/v1/insumos_proibidos" {
			_, _ = w.Write([]byte("[]"))
			return
		}
		// t.Errorf, não require: o handler roda fora da goroutine do teste.
		if !strings.HasPrefix(r.URL.Path, "/rest/v1/propriedades") {
			t.Errorf("tabela inesperada: %s", r.URL.Path)
		}
		if id := r.URL.Query().Get("id"); id != "eq.42" {
			t.Errorf("id = %q, queria eq.42: a propriedade tem que vir da sessão", id)
		}
		p.mu.Lock()
		defer p.mu.Unlock()
		switch r.Method {
		case http.MethodGet:
			_ = json.NewEncoder(w).Encode([]map[string]string{{"nome": p.nome, "cidade": p.cidade, "uf": p.uf, "pais": "BR"}})
		case http.MethodPatch:
			corpo, _ := io.ReadAll(r.Body)
			var m map[string]string
			if err := json.Unmarshal(corpo, &m); err != nil {
				t.Errorf("PATCH com corpo inválido: %v", err)
			}
			p.patches = append(p.patches, m)
			w.WriteHeader(http.StatusNoContent)
		default:
			t.Errorf("método inesperado %s", r.Method)
		}
	}))
	t.Cleanup(srv.Close)
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	require.NoError(t, err)
	return sb
}

var tenantComPropriedade = TenantCtx{PropriedadeID: 42, Telefone: "5534999991234"}

func salvarLocal(t *testing.T, s *Server, cidade, uf string, tenant TenantCtx) map[string]interface{} {
	t.Helper()
	res, err := s.handleSalvarLocalizacaoPropriedade(context.Background(),
		map[string]interface{}{"cidade": cidade, "uf": uf}, tenant)
	require.NoError(t, err, "falta de dado não pode virar erro")
	return exigeMapa(t, res)
}

func TestSalvarLocalizacaoGravaQuandoVazia(t *testing.T) {
	fake := &propriedadeFake{}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	res := salvarLocal(t, s, "São Paulo", "sp", tenantComPropriedade)

	require.Equal(t, "success", res["status"])
	require.Len(t, fake.patches, 1)
	require.Equal(t, map[string]string{"cidade": "São Paulo", "uf": "SP", "pais": "BR"}, fake.patches[0])
}

func TestSalvarLocalizacaoNaoSobrescreve(t *testing.T) {
	fake := &propriedadeFake{cidade: "Uberlândia", uf: "MG"}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	res := salvarLocal(t, s, "São Paulo", "SP", tenantComPropriedade)

	require.Equal(t, "ja_cadastrada", res["status"])
	require.Contains(t, res["message"], "Uberlândia")
	require.Empty(t, fake.patches, "não pode sobrescrever a localização cadastrada")
}

func TestSalvarLocalizacaoMunicipioInexistente(t *testing.T) {
	fake := &propriedadeFake{}
	s := servidorComZarc(t)
	s.supabase = fake.cliente(t)

	res := salvarLocal(t, s, "Cidade Que Não Existe", "SP", tenantComPropriedade)

	require.Equal(t, "requires_user_input", res["status"])
	require.Empty(t, fake.patches)
}

func TestSalvarLocalizacaoUFInvalida(t *testing.T) {
	fake := &propriedadeFake{}
	s := NewServer(fake.cliente(t), nil, nil, nil)

	res := salvarLocal(t, s, "Uberlândia", "XX", tenantComPropriedade)

	require.Equal(t, "requires_user_input", res["status"])
	require.Empty(t, fake.patches)
}

func TestSalvarLocalizacaoFaltandoDado(t *testing.T) {
	fake := &propriedadeFake{}
	s := NewServer(fake.cliente(t), nil, nil, nil)

	require.Equal(t, "requires_user_input", salvarLocal(t, s, "Uberlândia", "", tenantComPropriedade)["status"])
	require.Equal(t, "requires_user_input", salvarLocal(t, s, "", "MG", tenantComPropriedade)["status"])
	require.Empty(t, fake.patches)
}

func TestSalvarLocalizacaoSemPropriedadeAtiva(t *testing.T) {
	s := NewServer(nil, nil, nil, nil)
	res := salvarLocal(t, s, "Uberlândia", "MG", TenantCtx{})
	require.Equal(t, "error", res["status"])
}

func TestSalvarLocalizacaoMocambique(t *testing.T) {
	fake := &propriedadeFake{}
	s := servidorComZae(t)
	s.supabase = fake.cliente(t)

	res := salvarLocal(t, s, "Boane", "Maputo", TenantCtx{PropriedadeID: 42, Telefone: "258841234567"})

	require.Equal(t, "success", res["status"])
	require.Len(t, fake.patches, 1)
	require.Equal(t, map[string]string{"cidade": "Boane", "uf": "L", "pais": "MZ"}, fake.patches[0])
}

func TestSalvarLocalizacaoDistritoEmOutraProvincia(t *testing.T) {
	fake := &propriedadeFake{}
	s := servidorComZae(t)
	s.supabase = fake.cliente(t)

	// Boane fica na província de Maputo, não em Gaza.
	res := salvarLocal(t, s, "Boane", "Gaza", TenantCtx{PropriedadeID: 42, Telefone: "258841234567"})

	require.Equal(t, "requires_user_input", res["status"])
	require.Contains(t, res["message"], "Maputo")
	require.Empty(t, fake.patches)
}

func TestSalvarLocalizacaoRegistradaComoEscrita(t *testing.T) {
	s := NewServer(nil, nil, nil, nil)
	s.InitializeTools()
	tool, ok := s.tools["salvar_localizacao_propriedade"]
	require.True(t, ok, "ferramenta não registrada")
	require.Equal(t, CategoryDBWrite, tool.Category)
}

func TestPedidosDeLocalizacaoMandamSalvar(t *testing.T) {
	s := NewServer(nil, nil, nil, nil)

	clima, err := s.handleConsultarPrevisaoTempo(context.Background(), map[string]interface{}{}, TenantCtx{})
	require.NoError(t, err)
	require.Contains(t, exigeMapa(t, clima)["message"], "salvar_localizacao_propriedade")

	_, _, _, janela := s.localizacaoParaZarc(map[string]interface{}{}, TenantCtx{})
	require.Contains(t, janela["message"], "salvar_localizacao_propriedade")
}
