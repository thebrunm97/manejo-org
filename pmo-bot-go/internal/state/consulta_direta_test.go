package state

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// Sexta-feira, 18/12/2026.
var agoraConsulta = time.Date(2026, 12, 18, 10, 0, 0, 0, time.UTC)

func descrever(c *consultaDireta) string {
	if c == nil {
		return "IA"
	}
	b, _ := json.Marshal(c.args)
	return fmt.Sprintf("%s %s", c.ferramenta, b)
}

func TestReconhecerConsulta(t *testing.T) {
	previsao := func(dia string) string { return `consultar_previsao_tempo {"dia":"` + dia + `"}` }
	registros := func(resto string) string { return `consultar_registros {` + resto + `}` }
	const ia = "IA"
	mes := `"data_inicio":"2026-12-01",`
	for texto, quer := range map[string]string{
		"Vai chover amanhã?":                             previsao("amanha"),
		"vai chover hj":                                  previsao("hoje"),
		"Amanhã chove?":                                  previsao("amanha"),
		"Será que vai chover depois de amanhã?":          previsao("depois"),
		"Vai chover?":                                    previsao(""),
		"Bom dia! Vai chover hoje na minha machamba?":    previsao("hoje"),
		"Qual a previsão do tempo?":                      previsao(""),
		"Como está o tempo hoje?":                        previsao("hoje"),
		"me mostra a previsão do tempo para amanhã":      previsao("amanha"),
		"Previsão do tempo, por favor":                   previsao(""),
		"O que comprei este mês?":                        registros(mes + `"modo":"lista","tipo":"compra"`),
		"o que eu colhi ontem?":                          registros(`"data_fim":"2026-12-17","data_inicio":"2026-12-17","modo":"lista","tipo":"colheita"`),
		"O que semeei esta semana?":                      registros(`"data_inicio":"2026-12-14","modo":"lista","tipo":"plantio"`),
		"minhas últimas colheitas":                       registros(`"modo":"lista","tipo":"colheita"`),
		"quais foram as minhas vendas do mês passado?":   registros(`"data_fim":"2026-11-30","data_inicio":"2026-11-01","modo":"lista","tipo":"venda"`),
		"Quanto colhi este ano?":                         registros(`"data_inicio":"2026-01-01","modo":"total","tipo":"colheita"`),
		"Como foi o mês passado?":                        registros(`"data_fim":"2026-11-30","data_inicio":"2026-11-01","modo":"resumo","tipo":"todos"`),
		"Me manda o resumo da semana":                    registros(`"data_inicio":"2026-12-14","modo":"resumo","tipo":"todos"`),
		"quanto gastei em setembro?":                     `consultar_balanco_financeiro {"ano":2026,"mes":9}`,
		"Balanço do mês":                                 `consultar_balanco_financeiro {"ano":2026,"mes":12}`,
		"Quanto gastei esta semana?":                     ia,
		"me manda o caderno de campo de novembro em PDF": `enviar_caderno_pdf {"data_fim":"2026-11-30","data_inicio":"2026-11-01"}`,
		"quero o link do financeiro":                     `enviar_link_app {"destino":"financeiro"}`,
		"Quero o link do mapa.":                          `enviar_link_app {"destino":"mapa"}`,
		"tenho algum lembrete?":                          `consultar_lembretes {}`,
		"mostra meus lembretes":                          `consultar_lembretes {}`,

		// Uma palavra a mais muda o pedido.
		"Vai chover amanhã em Boane?":               ia,
		"Vai chover amanhã? Posso pulverizar?":      ia,
		"vai chover amanhã e colhi 20 kg de tomate": ia,
		"Amanhã vai chover":                         ia,
		"não vai chover hoje":                       ia,
		"Vai chover esta semana?":                   ia,
		"Choveu ontem?":                             ia,
		"tempo":                                     ia,
		"qual o tempo de colheita do milho?":        ia,
		"qual a previsão de colheita para amanhã?":  ia,
		"O que comprei?":                            ia,
		"o que plantei este mês no talhão 2?":       ia,
		"quanto colhi de tomate este mês?":          ia,
		"o que posso plantar este mês?":             ia,
		"comprei este mês adubo":                    ia,
		"apaga minhas compras deste mês":            ia,
		"cancela meus lembretes":                    ia,
		"quanto gastei com mão de obra este mês?":   ia,
		"não quero o caderno em pdf":                ia,
		"meus registros do ano passado":             ia,
		"":                                          ia,
		"?":                                         ia,
	} {
		if tem := descrever(reconhecerConsulta(texto, agoraConsulta)); tem != quer {
			t.Errorf("%q\n  tem  %s\n  quer %s", texto, tem, quer)
		}
	}
}

// Mês dito pelo nome: o mais recente, nunca um que ainda não chegou.
func TestPeriodoNaViradaDoAno(t *testing.T) {
	segunda := time.Date(2027, 1, 4, 8, 0, 0, 0, time.UTC)
	for texto, quer := range map[string]string{
		"minhas compras de dezembro": `consultar_registros {"data_fim":"2026-12-31","data_inicio":"2026-12-01","modo":"lista","tipo":"compra"}`,
		"o que colhi mês passado?":   `consultar_registros {"data_fim":"2026-12-31","data_inicio":"2026-12-01","modo":"lista","tipo":"colheita"}`,
		"o que colhi esta semana?":   `consultar_registros {"data_inicio":"2027-01-04","modo":"lista","tipo":"colheita"}`,
		"quanto gastei mês passado?": `consultar_balanco_financeiro {"ano":2026,"mes":12}`,
	} {
		if tem := descrever(reconhecerConsulta(texto, segunda)); tem != quer {
			t.Errorf("%q\n  tem  %s\n  quer %s", texto, tem, quer)
		}
	}
}

// O conjunto de mensagens reais rotuladas é a prova de que o atalho não rouba
// mensagem da IA: ou ele não reconhece, ou escolhe a ferramenta certa.
func TestConsultaDiretaContraMensagensReais(t *testing.T) {
	f, err := os.Open("../../eval/roteamento/mensagens.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	total, direto := 0, 0
	for sc := bufio.NewScanner(f); sc.Scan(); {
		var m struct {
			ID, Texto   string
			Ferramentas []string
		}
		if err := json.Unmarshal(sc.Bytes(), &m); err != nil {
			t.Fatal(err)
		}
		total++
		c := reconhecerConsulta(m.Texto, agoraConsulta)
		if c == nil {
			continue
		}
		direto++
		t.Logf("%s %q → %s", m.ID, m.Texto, descrever(c))
		if !slices.Contains(m.Ferramentas, c.ferramenta) {
			t.Errorf("%s %q: respondeu com %s, esperado %v", m.ID, m.Texto, c.ferramenta, m.Ferramentas)
		}
	}
	t.Logf("%d de %d sem IA", direto, total)
	if direto < 18 {
		t.Errorf("só %d mensagens reconhecidas", direto)
	}
}

// Quem acabou de se cadastrar ainda não tem plano ativo, e a ferramenta recusa
// sem ele. O link tem de sair mesmo assim: é o caminho para entrar no app.
func TestResponderConsulta_LinkSemPlanoAtivo(t *testing.T) {
	banco := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusCreated)
		w.Write([]byte(`[]`))
	}))
	defer banco.Close()
	t.Setenv("FRONTEND_URL", "https://app.exemplo")
	sb, _ := supabase.NewClient(supabase.Config{URL: banco.URL, Key: "k"})
	srv := mcp.NewServer(sb, nil, nil, nil)
	telefone := "5511999999999"

	resposta, _ := responderConsulta(context.Background(), srv, &supabase.Profile{ID: "u1", Telefone: telefone}, nil, telefone, "Quero o link do mapa.")
	if !strings.Contains(resposta, "https://app.exemplo/auth/callback?code=") || !strings.Contains(resposta, "next=%2Fmapa") {
		t.Errorf("resposta: %q", resposta)
	}
}
