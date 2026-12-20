package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Sem a data, ia "" no payload e o banco recusava o registro inteiro
// (22007, invalid input syntax for type date).
func TestPropagacaoSemDataVaiComHoje(t *testing.T) {
	var datas []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rpc/rpc_registrar_operacao_campo") {
			var b struct {
				Payload struct {
					Data string `json:"data"`
				} `json:"payload_arg"`
			}
			_ = json.NewDecoder(r.Body).Decode(&b)
			datas = append(datas, b.Payload.Data)
		}
		w.Write([]byte(`{"status":"success","id":"x"}`))
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	require.NoError(t, err)
	s := NewServer(sb, nil, nil, nil)
	ctx := context.Background()
	for _, data := range []interface{}{nil, "2026-12-01"} {
		_, err := s.handleRegistrarPropagacaoVegetal(ctx, map[string]interface{}{
			"tipo": "Plantio", "especies": "couve", "quantidade": "100 mudas", "data_compra": data,
		}, TenantCtx{PmoID: 1, UserID: "u", PropriedadeID: 1})
		require.NoError(t, err)
	}
	require.Equal(t, []string{utils.Hoje(ctx), "2026-12-01"}, datas)
}
