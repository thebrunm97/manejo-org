package mcp

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// Os casos "Missing Profile" que existiam aqui antes do DT-67 testavam uma
// checagem que vivia dentro de cada handler (if profile == nil {...}) — essa
// checagem não existe mais: TenantCtx é sempre resolvido e validado por
// buildTenantCtx ANTES de qualquer handler rodar, então não há como um
// handler ser chamado com um "tenant ausente" para testar aqui. Esse portão
// já está coberto em multitenancy_test.go e cross_tenancy_test.go. O que
// resta testar neste arquivo é só a validação de negócio de cada handler.

func TestHandleCadastrarPropriedade_Validation(t *testing.T) {
	server := &Server{}
	ctx := context.Background()
	tenant := TenantCtx{UserID: "user-123"}

	res, err := server.handleCadastrarPropriedade(ctx, map[string]interface{}{"area_total_ha": 15.0}, tenant)
	assert.Error(t, err)
	assert.Nil(t, res)
	assert.Contains(t, err.Error(), "nome da propriedade é obrigatório")
}

// Sem local o manejo é gravado assim mesmo: exigir o campo fazia a IA inventar.
func TestHandleRegistrarManejoCampo_SemLocal(t *testing.T) {
	var corpo string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		corpo = string(b)
		io.WriteString(w, `{"id":"1"}`)
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	assert.NoError(t, err)

	tenant := TenantCtx{UserID: "user-123", PmoID: 10, PropriedadeID: 5}
	_, err = (&Server{supabase: sb}).handleRegistrarManejoCampo(context.Background(), map[string]interface{}{"tipo_manejo": "Adubação"}, tenant)
	assert.NoError(t, err)
	assert.Contains(t, corpo, `"talhao_nome":""`)
}

// Plantio e manejo pedem o SIM como a colheita, e o produto e a quantidade vão
// nos campos que o caderno mostra.
func TestPlantioEManejoPedemConfirmacao(t *testing.T) {
	var corpos []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		corpos = append(corpos, string(b))
		io.WriteString(w, `{"status":"success","id":"1","message":"Aplicação de  registrada com sucesso."}`)
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	assert.NoError(t, err)
	s := NewServer(sb, nil, nil, nil)
	s.InitializeTools()
	chamar := func(nome string, args map[string]interface{}) map[string]interface{} {
		t.Helper()
		res, err := s.CallTool(context.Background(), nome, args, &supabase.Profile{ID: "u1", PmoAtivoID: 1, PropriedadeAtivaID: 1})
		assert.NoError(t, err)
		m, _ := res.(map[string]interface{})
		return m
	}
	plantio := func() map[string]interface{} {
		return map[string]interface{}{"especies": "Couve", "quantidade_valor": 200.0, "quantidade_unidade": "mudas"}
	}
	manejo := func() map[string]interface{} {
		return map[string]interface{}{"tipo_manejo": "Adubação", "produto_utilizado": "Composto", "dosagem_valor": "20", "dosagem_unidade": "kg"}
	}
	casos := []struct {
		nome  string
		args  func() map[string]interface{}
		grava []string
	}{
		{"registrar_plantio", plantio, []string{`"produto":"Couve"`, `"quantidade_valor":200`}},
		{"RegistrarPlantio", plantio, []string{`"produto":"Couve"`}},
		{"registrar_manejo_campo", manejo, []string{`"produto":"Composto"`, `"insumo":"Composto"`, `"quantidade_valor":20`, `"quantidade_unidade":"kg"`}},
	}
	for _, c := range casos {
		corpos = nil
		assert.Equal(t, MotivoConfirmacaoPendente, chamar(c.nome, c.args())["motivo"], c.nome)
		assert.Empty(t, corpos, "%s gravou sem o SIM", c.nome)

		args := c.args()
		args["confirmed"] = true // o que o webhook faz depois do SIM
		chamar(c.nome, args)
		if assert.Len(t, corpos, 1, c.nome) {
			for _, trecho := range c.grava {
				assert.Contains(t, corpos[0], trecho, c.nome)
			}
		}
	}

	semQtd := plantio()
	semQtd["quantidade_valor"] = 0.0
	assert.Contains(t, chamar("registrar_plantio", semQtd)["message"], "Faltam campos obrigatórios")

	capina := chamar("registrar_manejo_campo", map[string]interface{}{"tipo_manejo": "Capina", "confirmed": true})
	assert.Equal(t, "Manejo gravado no caderno: Capina.", capina["message"])
}

func TestHandleRegistrarCotaCooperativa_Validation(t *testing.T) {
	server := &Server{}
	ctx := context.Background()
	tenant := TenantCtx{UserID: "user-123", PropriedadeID: 5}

	res, err := server.handleRegistrarCotaCooperativa(ctx, map[string]interface{}{"quantidade_comprometida": 100.0}, tenant)
	assert.Error(t, err)
	assert.Nil(t, res)
	assert.Contains(t, err.Error(), "demanda_id é obrigatório")

	// Invalid Quantidade (<= 0)
	res, err = server.handleRegistrarCotaCooperativa(ctx, map[string]interface{}{"demanda_id": "1", "quantidade_comprometida": -5.0}, tenant)
	assert.Error(t, err)
	assert.Nil(t, res)
	assert.Contains(t, err.Error(), "maior que zero")
}
