//go:build e2e

package e2e

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

// Do "o que a cooperativa precisa?" ao pedido do SIM. Para ali: a gravação é
// testada em supabase/tests/integration/ofertas_cooperativa_test.sql.
func TestOfertaParaCooperativaE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)

	criar := func(caminho, corpo string) map[string]interface{} {
		t.Helper()
		resp := restRequest(t, http.MethodPost, caminho, []byte(corpo))
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		var linhas []map[string]interface{}
		if err := json.Unmarshal(b, &linhas); err != nil || len(linhas) != 1 {
			t.Fatalf("criar %s: status %d: %s", caminho, resp.StatusCode, b)
		}
		return linhas[0]
	}
	apagar := func(caminho string) { restRequest(t, http.MethodDelete, caminho, nil).Body.Close() }

	prop := restGet(t, "pmos?select=propriedade_id&id=eq."+fmt.Sprint(TestPMOID))[0]["propriedade_id"]
	slug := fmt.Sprintf("coop-e2e-%d", time.Now().UnixNano())
	org := criar("organizacoes", fmt.Sprintf(`{"nome":"Coop E2E","tipo":"cooperativa","slug":%q}`, slug))["id"]
	defer apagar(fmt.Sprintf("organizacoes?id=eq.%.0f", org)) // leva junto os membros
	criar("organizacao_membros", fmt.Sprintf(`{"organizacao_id":%.0f,"propriedade_id":%.0f}`, org, prop))
	criar("demandas_coletivas", fmt.Sprintf(`{"titulo":"PNAE E2E","cultura":"Alface Crespa","unidade":"caixas","quantidade_total":20,"data_entrega":%q,"cooperativa_id":%.0f}`,
		time.Now().AddDate(0, 2, 0).Format(time.DateOnly), org))
	defer apagar(fmt.Sprintf("demandas_coletivas?cooperativa_id=eq.%.0f", org))

	bot := novoBotE2E(t, client)
	bot.enviar(t, "O que a cooperativa está precisando?")
	if msgs := strings.Join(bot.esperarResposta(t, 1), "\n"); !strings.Contains(msgs, "PNAE E2E") {
		t.Errorf("a demanda não foi mostrada: %s", msgs)
	}

	bot = novoBotE2E(t, client)
	bot.enviar(t, "oferto 10 caixas de alface crespa")
	msgs := strings.Join(bot.esperarResposta(t, 1), "\n")
	for _, quer := range []string{"Confirma a oferta para a cooperativa?", "PNAE E2E (Coop E2E)", "10 caixas"} {
		if !strings.Contains(msgs, quer) {
			t.Errorf("faltou %q: %s", quer, msgs)
		}
	}
}
