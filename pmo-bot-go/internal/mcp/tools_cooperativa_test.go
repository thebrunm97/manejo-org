package mcp

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

const demandasTeste = `[
 {"id":"d1","titulo":"PNAE Maio","cultura":"ALFACE CRESPA","quantidade_total":20,"unidade":"caixas","data_entrega":"2027-05-20","preco_referencia":35.5,"organizacoes":{"nome":"Coop Central"},"cotas_produtores":[]},
 {"id":"d2","titulo":"Feira de Junho","cultura":"Alface Crespa","quantidade_total":100,"unidade":"maco","data_entrega":"2027-06-10","preco_referencia":null,"organizacoes":{"nome":"Coop Central"},"cotas_produtores":[{"quantidade_assumida":30,"status":"pendente"}]},
 {"id":"d3","titulo":"PAA Cenoura","cultura":"Cenoura","quantidade_total":500,"unidade":"kg","data_entrega":"2027-07-01","preco_referencia":4,"organizacoes":{"nome":"Coop Central"},"cotas_produtores":[{"quantidade_assumida":80,"status":"confirmada"}]}]`

func servidorCooperativa(t *testing.T, ofertado *map[string]interface{}, erroOferta string) (*Server, TenantCtx) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/organizacao_membros"):
			// bigint vem como número: lido como texto, a consulta falhava sempre.
			io.WriteString(w, `[{"organizacao_id":1}]`)
		case strings.HasSuffix(r.URL.Path, "/demandas_coletivas"):
			require.Equal(t, "in.(1)", r.URL.Query().Get("cooperativa_id"))
			require.Equal(t, "eq.7", r.URL.Query().Get("cotas_produtores.propriedade_id"))
			io.WriteString(w, demandasTeste)
		case strings.HasSuffix(r.URL.Path, "/rpc/ofertar_demanda"):
			if erroOferta != "" {
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]string{"message": erroOferta})
				return
			}
			_ = json.NewDecoder(r.Body).Decode(ofertado)
			io.WriteString(w, `{"status":"pendente"}`)
		default:
			io.WriteString(w, "[]")
		}
	}))
	t.Cleanup(srv.Close)
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	require.NoError(t, err)
	return &Server{supabase: sb}, TenantCtx{UserID: "u1", PropriedadeID: 7, Telefone: "5534999990000"}
}

func ofertar(t *testing.T, s *Server, tenant TenantCtx, args map[string]interface{}) map[string]interface{} {
	t.Helper()
	r, err := s.handleRegistrarCotaCooperativa(context.Background(), args, tenant)
	require.NoError(t, err)
	return r.(map[string]interface{})
}

func TestConsultarDemandas(t *testing.T) {
	s, tenant := servidorCooperativa(t, nil, "")
	r, err := s.handleConsultarDemandasCooperativa(context.Background(), nil, tenant)
	require.NoError(t, err)
	texto := r.(map[string]interface{})["resposta_direta"].(string)
	for _, quer := range []string{"*PNAE Maio* (Coop Central)", "20 caixas", "R$ 35,50 por caixa", "20/05/2027", "100 maços",
		"*Sua oferta:* 30 maços, aguardando resposta", "*Sua oferta:* 80 kg, aceita", "*oferto 10 caixas de alface crespa*"} {
		require.Contains(t, texto, quer)
	}
}

func TestOfertaConferidaAntesDoSIM(t *testing.T) {
	var gravado map[string]interface{}
	s, tenant := servidorCooperativa(t, &gravado, "")

	// O "cooperativa" da demanda vem do banco, não da IA.
	args := map[string]interface{}{"produto": "alface", "quantidade": 10.0, "unidade": "Caixa", "demanda": "pnae"}
	r := ofertar(t, s, tenant, args)
	require.Equal(t, MotivoConfirmacaoPendente, r["motivo"])
	require.Nil(t, gravado, "nada é gravado antes do SIM")
	require.Equal(t, "PNAE Maio (Coop Central)", args["demanda"])
	require.Equal(t, "2027-05-20", args["data_entrega"])

	// O SIM grava o que foi mostrado.
	args["confirmed"] = true
	r = ofertar(t, s, tenant, args)
	require.Equal(t, "success", r["status"])
	require.Contains(t, r["message"], "Oferta enviada: 10 caixas de alface crespa para *PNAE Maio*")
	require.Equal(t, "d1", gravado["p_demanda_id"])
	require.EqualValues(t, 10, gravado["p_quantidade"])
	require.Equal(t, "u1", gravado["p_user_id"])
}

func TestOfertaQueNaoVaiParaOSIM(t *testing.T) {
	var gravado map[string]interface{}
	s, tenant := servidorCooperativa(t, &gravado, "")
	for nome, c := range map[string]struct {
		args   map[string]interface{}
		status string
		contem string
	}{
		"duas demandas do produto": {map[string]interface{}{"produto": "alface", "quantidade": 10.0}, "requires_user_input", "Feira de Junho"},
		"produto sem demanda":      {map[string]interface{}{"produto": "rúcula", "quantidade": 10.0}, "requires_user_input", "PAA Cenoura"},
		"unidade diferente":        {map[string]interface{}{"produto": "alface", "demanda": "PNAE", "quantidade": 10.0, "unidade": "kg"}, "requires_user_input", "caixas"},
		"sem quantidade":           {map[string]interface{}{"produto": "alface", "demanda": "PNAE"}, "requires_user_input", "Falta a quantidade"},
		"já aceita":                {map[string]interface{}{"produto": "cenoura", "quantidade": 90.0}, StatusRecusado, "já aceitou a sua oferta de 80 kg"},
		"demanda encerrada":        {map[string]interface{}{"demanda_id": "d9", "quantidade": 1.0, "confirmed": true}, StatusRecusado, "já encerrou"},
	} {
		r := ofertar(t, s, tenant, c.args)
		require.Equal(t, c.status, r["status"], nome)
		require.Contains(t, r["message"], c.contem, nome)
		require.Nil(t, r["motivo"], nome)
	}
	require.Nil(t, gravado)
}

func TestRecusaDoBancoChegaAoProdutor(t *testing.T) {
	s, tenant := servidorCooperativa(t, nil, "ERRO_CAPACIDADE: Limite da propriedade é 30000 kg.")
	r := ofertar(t, s, tenant, map[string]interface{}{"demanda_id": "d1", "quantidade": 10.0, "confirmed": true})
	require.Equal(t, StatusRecusado, r["status"])
	require.Contains(t, r["message"], "área da sua propriedade")
}
