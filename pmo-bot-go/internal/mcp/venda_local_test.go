package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// A venda não levava o local nem a nota: ficava fora do lucro por talhão.
func TestVendaLevaLocalENota(t *testing.T) {
	var corpo struct {
		Tipo    string                 `json:"tipo_arg"`
		Payload map[string]interface{} `json:"payload_arg"`
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&corpo)
		_, _ = w.Write([]byte(`{"status":"success","id":"1"}`))
	}))
	defer srv.Close()
	c, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{supabase: c}
	args := map[string]interface{}{"produto": "Alface", "quantidade": 10.0, "unidade": "kg", "valor_unitario": 5.0,
		"cliente": "Feira", "destinacao": "venda", "talhao": "Talhão 1, canteiro 3", "nota_fiscal": "12"}
	if _, err := s.handleRegistrarVenda(context.Background(), args, TenantCtx{PmoID: 1, UserID: "u", PropriedadeID: 1}); err != nil {
		t.Fatal(err)
	}
	for campo, quer := range map[string]interface{}{"talhao_nome": "Talhão 1, canteiro 3", "nota_fiscal": "12", "valor_total": 50.0} {
		if corpo.Payload[campo] != quer {
			t.Errorf("%s: veio %v, queria %v", campo, corpo.Payload[campo], quer)
		}
	}
}
