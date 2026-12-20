package mcp

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/thebrunm97/pmo-bot-go/internal/domain"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func perfilAjudante() *supabase.Profile {
	return &supabase.Profile{ID: "ze", Telefone: "5534999990000", PmoAtivoID: 21, PropriedadeAtivaID: 10, Ajudante: true, DonoID: "dona"}
}

// A lista é conferida na execução, ferramenta por ferramenta. Uma nova só passa
// se alguém decidir aqui e em ferramentasDoAjudante.
func TestAjudanteSoExecutaOPermitido(t *testing.T) {
	soDoDono := []string{
		"SalvarMemoriaProdutor", "adicionar_insumo_pmo", "atualizar_propriedade", "cadastrar_propriedade",
		"consultar_balanco_financeiro", "consultar_demandas_cooperativa", "criar_canteiros", "criar_infraestrutura_fazenda",
		"criar_talhao", "enviar_caderno_pdf", "enviar_link_app", "registrar_cota_cooperativa", "salvar_localizacao_propriedade",
		"selecionar_fazenda", "selecionar_pmo", "sugerir_cultura_plano",
	}
	chamadas := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		chamadas++
		io.WriteString(w, "[]")
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	require.NoError(t, err)
	s := NewServer(sb, nil, nil, nil)
	s.InitializeTools()

	var barradas []string
	chamadas = 0
	for _, tool := range s.GetAllMCPTools() {
		nome := tool.Definition.Name
		if !Barrada(perfilAjudante(), nome) {
			continue
		}
		barradas = append(barradas, nome)
		r, err := s.CallTool(context.Background(), nome, map[string]interface{}{"confirmed": true}, perfilAjudante())
		require.NoError(t, err)
		require.Equal(t, StatusRecusado, r.(map[string]interface{})["status"], nome)
		require.False(t, Barrada(&supabase.Profile{ID: "dona"}, nome), "o dono pode tudo")
	}
	require.ElementsMatch(t, soDoDono, barradas)
	require.Zero(t, chamadas, "recusa não toca o banco")
	for nome := range ferramentasDoAjudante {
		require.Contains(t, s.tools, nome, "nome que não existe na lista do ajudante")
	}
}

// A soma das compras e das vendas é quase o balanço, que o ajudante não vê.
func TestAjudanteConsultaSemDinheiroNemLink(t *testing.T) {
	t.Setenv("FRONTEND_URL", "https://painel.exemplo")
	linha := `{"id":"c","data_registro":"2026-12-19","tipo_atividade":"Venda","produto":"tomate","quantidade_valor":20,"quantidade_unidade":"kg","valor_total":150}`
	pediuLink := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/caderno_campo") {
			pediuLink = true
			io.WriteString(w, "[{}]")
			return
		}
		io.WriteString(w, "["+linha+strings.Repeat(","+linha, 11)+"]")
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	require.NoError(t, err)
	s := NewServer(sb, nil, nil, nil)
	s.InitializeTools()
	pediuLink = false

	for _, modo := range []string{"lista", "total", "resumo"} {
		args := map[string]interface{}{"tipo": "venda", "modo": modo}
		r, err := s.CallTool(context.Background(), "consultar_registros", args, perfilAjudante())
		require.NoError(t, err)
		texto := r.(map[string]interface{})["resposta_direta"].(string)
		require.Contains(t, strings.ToLower(texto), "venda", modo)
		require.NotContains(t, texto, "R$", modo)
		require.NotContains(t, texto, "150", modo)
		require.NotContains(t, texto, "Vendas −", modo)
		require.NotContains(t, texto, "http", modo)
	}
	require.False(t, pediuLink)

	dona := &supabase.Profile{ID: "dona", Telefone: "5534999990000", PmoAtivoID: 21, PropriedadeAtivaID: 10}
	r, err := s.CallTool(context.Background(), "consultar_registros", map[string]interface{}{"tipo": "venda", "modo": "total"}, dona)
	require.NoError(t, err)
	require.Contains(t, r.(map[string]interface{})["resposta_direta"], "R$")
}

func TestLoteDoAjudante(t *testing.T) {
	caderno := domain.BatchMutationItem{Type: string(domain.MutationTypeCadernoCampo)}
	cota := domain.BatchMutationItem{Type: string(domain.MutationTypeCotaProdutor)}
	require.False(t, LoteBarrado(perfilAjudante(), []domain.BatchMutationItem{caderno}))
	require.True(t, LoteBarrado(perfilAjudante(), []domain.BatchMutationItem{caderno, cota}))
	require.True(t, LoteBarrado(perfilAjudante(), []domain.BatchMutationItem{{Type: "tipo_novo"}}))
	require.False(t, LoteBarrado(&supabase.Profile{ID: "dona"}, []domain.BatchMutationItem{cota}))
}
