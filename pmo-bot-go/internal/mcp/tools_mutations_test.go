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
