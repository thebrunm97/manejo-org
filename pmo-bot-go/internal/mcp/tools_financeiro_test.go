package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func TestTextoBalanco_MZ(t *testing.T) {
	cat := "Insumos"
	b := balancoIA{Receitas: 0, Despesas: 5350, Saldo: -5350}
	b.Top = append(b.Top, struct {
		Categoria *string `json:"c"`
		Valor     float64 `json:"v"`
	}{&cat, 5350})
	mes := 10
	got := TextoBalanco("258841234567", 2026, &mes, b)
	for _, want := range []string{
		"💰 *Balanço — outubro/2026*",
		"• Receitas: 0,00 MT",
		"• Despesas: 5.350,00 MT",
		"*Saldo:* −5.350,00 MT",
		"• Insumos: 5.350,00 MT",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("faltou %q em:\n%s", want, got)
		}
	}
	if strings.Contains(got, "R$") {
		t.Errorf("produtor MZ não pode ver R$: %s", got)
	}
}

func TestRegistrarDespesaEReceitaCampos(t *testing.T) {
	var payloads []map[string]interface{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.Contains(r.URL.Path, "/rest/v1/insumos_proibidos"):
			_, _ = w.Write([]byte(`[]`))
		case strings.Contains(r.URL.Path, "/rest/v1/categorias_financeiras"):
			_, _ = w.Write([]byte(`[{"id":"cat-uuid-1"}]`))
		case strings.Contains(r.URL.Path, "/rest/v1/rpc/rpc_registrar_transacao_com_rateio"):
			var body struct {
				Payload map[string]interface{} `json:"p_payload"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Errorf("decode payload: %v", err)
			}
			payloads = append(payloads, body.Payload)
			_, _ = w.Write([]byte(`{"status":"success","transacao_id":"tx-1"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "test-key"})
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}
	mcpSrv := NewServer(sb, nil, nil, nil)
	tenant := TenantCtx{PropriedadeID: 7, PmoID: 11, UserID: "user-1"}

	// 1. Despesa sem fornecedor: descricao vai em observacao, fornecedor_cliente não recebe descricao.
	if _, err := mcpSrv.handleRegistrarDespesa(context.Background(), map[string]interface{}{
		"descricao":      "Combustível para horta",
		"valor_total":    150.0,
		"categoria_nome": "Logística/Frete",
		"data":           "2025-11-18",
	}, tenant); err != nil {
		t.Fatalf("despesa sem fornecedor falhou: %v", err)
	}
	if len(payloads) != 1 {
		t.Fatalf("esperava 1 payload, obteve %d", len(payloads))
	}
	if got := payloads[0]["observacao"]; got != "Combustível para horta" {
		t.Errorf("observacao da despesa = %v, queria Combustível para horta", got)
	}
	if got, exists := payloads[0]["fornecedor_cliente"]; exists && got != "" {
		t.Errorf("fornecedor_cliente não deveria receber a descrição, recebeu %v", got)
	}

	// 2. Despesa com fornecedor: cada um vai no seu campo.
	if _, err := mcpSrv.handleRegistrarDespesa(context.Background(), map[string]interface{}{
		"descricao":      "Combustível para horta",
		"fornecedor":     "Posto Central",
		"valor_total":    150.0,
		"categoria_nome": "Logística/Frete",
	}, tenant); err != nil {
		t.Fatalf("despesa com fornecedor falhou: %v", err)
	}
	if got := payloads[1]["observacao"]; got != "Combustível para horta" {
		t.Errorf("observacao = %v", got)
	}
	if got := payloads[1]["fornecedor_cliente"]; got != "Posto Central" {
		t.Errorf("fornecedor_cliente = %v, queria Posto Central", got)
	}

	// 3. Receita avulsa (doação/apoio): tipo RECEITA, descricao em observacao, origem em fornecedor_cliente.
	if _, err := mcpSrv.handleRegistrarReceita(context.Background(), map[string]interface{}{
		"descricao":   "Doação para combustível da horta",
		"origem":      "ADUFU",
		"valor_total": 150.0,
		"data":        "2025-11-18",
	}, tenant); err != nil {
		t.Fatalf("receita falhou: %v", err)
	}
	if got := payloads[2]["tipo"]; got != "RECEITA" {
		t.Errorf("tipo = %v, queria RECEITA", got)
	}
	if got := payloads[2]["observacao"]; got != "Doação para combustível da horta" {
		t.Errorf("observacao da receita = %v", got)
	}
	if got := payloads[2]["fornecedor_cliente"]; got != "ADUFU" {
		t.Errorf("fornecedor_cliente da receita = %v, queria ADUFU", got)
	}
	if got := payloads[2]["data_competencia"]; got != "2025-11-18" {
		t.Errorf("data_competencia = %v, queria 2025-11-18", got)
	}
}
