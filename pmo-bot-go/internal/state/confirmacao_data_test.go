package state

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Todo registro que espera o SIM mostra a data. Uma ferramenta nova com campo
// de data que não entre em campoDaData cai aqui.
func TestTodoRegistroComDataEstaNoMapa(t *testing.T) {
	srv := mcp.NewServer(nil, nil, nil, nil)
	srv.InitializeTools()
	vistas := 0
	for _, f := range srv.ListTools() {
		props, _ := f.Parameters["properties"].(map[string]interface{})
		if _, confirma := props["confirmed"]; !confirma && f.Name != "registrar_avicultura" {
			continue
		}
		for _, campo := range []string{"data", "data_compra"} {
			if _, tem := props[campo]; tem {
				vistas++
				if campoDaData[f.Name] != campo {
					t.Errorf("%s tem o campo %q, e o mapa diz %q", f.Name, campo, campoDaData[f.Name])
				}
			}
		}
	}
	if vistas != len(campoDaData) {
		t.Errorf("%d ferramentas com data, %d no mapa", vistas, len(campoDaData))
	}
}

func TestComData(t *testing.T) {
	ctx := utils.ComFusoDoTelefone(context.Background(), "5534999990000")
	hoje := utils.Hoje(ctx)
	for veio, quer := range map[interface{}]string{
		nil: hoje, "": hoje, "não sei": hoje,
		"2026-12-05":           "2026-12-05",
		"2026-12-05T00:00:00Z": "2026-12-05",
		"05/12/2026":           "2026-12-05", // copiada do pedido anterior
	} {
		args := map[string]interface{}{"cultura": "alface"}
		if veio != nil {
			args["data"] = veio
		}
		tc := comData(ctx, llm.ChamadaFerramentaAgnostica{Nome: "registrar_colheita", Args: args})
		if tc.Args["data"] != quer || tc.Args["cultura"] != "alface" {
			t.Errorf("%v: veio %v, queria %s", veio, tc.Args, quer)
		}
		if args["data"] != veio {
			t.Errorf("%v: mexeu nos argumentos originais: %v", veio, args)
		}
	}
	if tc := comData(ctx, llm.ChamadaFerramentaAgnostica{Nome: "criar_talhao", Args: map[string]interface{}{}}); len(tc.Args) != 0 {
		t.Errorf("ferramenta sem data ganhou uma: %v", tc.Args)
	}
}

func TestPedidoMostraDataQueAIAOmitiu(t *testing.T) {
	antes := time.Now()
	resp, _, _ := rodarLoop(t, "", chamada("registrar_compra_insumo", map[string]interface{}{"produto": "adubo", "valor_total": 100.0, "quantidade_valor": 2.0, "quantidade_unidade": "sacos"}),
		llm.RespostaAgnostica{Texto: "Confirma?"})
	// O loop do teste roda no fuso padrão; perto da meia-noite vale um dos dois dias.
	dia := func(q time.Time) string {
		return utils.Agora(context.Background()).Add(q.Sub(time.Now())).Format("02/01/2006")
	}
	if !strings.Contains(resp, "• *Data:* "+dia(antes)+"\n") && !strings.Contains(resp, "• *Data:* "+dia(time.Now())+"\n") {
		t.Errorf("sem a data: %q", resp)
	}
}
