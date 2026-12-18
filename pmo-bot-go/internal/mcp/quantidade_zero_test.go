package mcp

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// "Colhi alface hoje" chegava como quantidade 0, e o bot pedia confirmação de
// "0 unidades" em vez de perguntar quanto foi.
func TestQuantidadeZeroViraPergunta(t *testing.T) {
	s := NewServer(nil, nil, nil, nil)
	s.InitializeTools()
	base := map[string]map[string]interface{}{
		"registrar_colheita": {"cultura": "Alface", "unidade": "pés"},
		"registrar_venda":    {"produto": "Alface", "unidade": "pés", "destinacao": "venda"},
	}
	for nome, args := range base {
		for _, qtd := range []interface{}{float64(0), "0", float64(50), 0.5} {
			args["quantidade"] = qtd
			res, err := s.CallTool(context.Background(), nome, args, &supabase.Profile{ID: "u1", PmoAtivoID: 1})
			if err != nil {
				t.Fatal(err)
			}
			m, _ := res.(map[string]interface{})
			pediuDado := strings.Contains(fmt.Sprint(m["message"]), "Faltam campos obrigatórios: Quantidade")
			zero := fmt.Sprint(qtd) == "0"
			if pediuDado != zero || (m["motivo"] == MotivoConfirmacaoPendente) == zero {
				t.Errorf("%s com %v: %v", nome, qtd, m)
			}
		}
	}
}
