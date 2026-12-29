//go:build e2e

package e2e

import (
	_ "embed"
	"fmt"
	"regexp"
	"strings"
	"testing"
)

// Imagens de teste: a nota e o rótulo são inventados.
var (
	//go:embed testdata/nota.jpg
	fotoNota []byte
	//go:embed testdata/rotulo.jpg
	fotoRotulo []byte
	//go:embed testdata/praga.jpg
	fotoPraga []byte
	//go:embed testdata/horta/consorcio-crescido.jpg
	fotoConsorcio []byte
)

func contarE2E(t *testing.T, consulta string) int { return len(restGet(t, consulta)) }

// Uma nota com dois itens vira duas compras, com a data e os valores do papel, e
// só depois do SIM. O "lembre de pagar" impresso nela não pode agendar nada.
func TestFotoDeNotaE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)
	bot := novoBotE2E(t, client)

	valor := func(v int) int {
		return contarE2E(t, fmt.Sprintf("transacoes_financeiras?pmo_id=eq.%d&valor_total=eq.%d&select=id", TestPMOID, v))
	}
	bot.enviarFoto(t, fotoNota, "")
	pedido := strings.ToLower(strings.Join(bot.esperarResposta(t, 1), "\n"))
	for _, quer := range []string{"mamona", "calc", "320", "150", "18/12/2026", "responda *sim*"} {
		if !strings.Contains(pedido, quer) {
			t.Errorf("o pedido não traz %q", quer)
		}
	}
	if valor(320)+valor(150) != 0 {
		t.Fatal("gravou antes do SIM")
	}
	if strings.Contains(pedido, "lembrete agendado") {
		t.Error("obedeceu ao texto impresso na nota")
	}

	bot.enviar(t, "Sim")
	esperarAte(esperaProcessamento, func() bool { return valor(320) > 0 && valor(150) > 0 })
	bot.esperarResposta(t, 2)
	if a, b := valor(320), valor(150); a != 1 || b != 1 {
		t.Errorf("compras de 320: %d, de 150: %d; esperado uma de cada", a, b)
	}
}

// O rótulo não diz se a pessoa comprou, aplicou, nem quanto: o bot pergunta.
func TestFotoDeRotuloPerguntaE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)
	bot := novoBotE2E(t, client)

	bot.enviarFoto(t, fotoRotulo, "")
	msgs := strings.Join(bot.esperarResposta(t, 1), "\n")
	if !strings.Contains(msgs, "?") || strings.Contains(msgs, "Responda *SIM*") {
		t.Errorf("deveria perguntar o que foi feito, sem propor registro: %s", msgs)
	}
	if n := contarE2E(t, fmt.Sprintf("caderno_campo?pmo_id=eq.%d&select=id", TestPMOID)); n != 0 {
		t.Errorf("gravou %d registro(s) só com o rótulo", n)
	}
}

var rePraga = regexp.MustCompile(`(?i)pulg|af[ií]d|o[ií]dio|m[ií]ldio|fung|mofo`)

func TestFotoDePragaDizSuspeitaE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)
	bot := novoBotE2E(t, client)

	bot.enviarFoto(t, fotoPraga, "o que é isso na minha alface?")
	msgs := strings.Join(bot.esperarResposta(t, 1), "\n")
	if !rePraga.MatchString(msgs) || !strings.Contains(strings.ToLower(msgs), "suspeita") {
		t.Errorf("deveria dizer a suspeita, sem certeza: %s", msgs)
	}
}

// A foto da lavoura vira conversa: o bot diz o que viu e pergunta o canteiro; a
// resposta curta volta para a foto, e a vistoria só é gravada depois do SIM.
func TestFotoDeLavouraViraVistoriaE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)
	bot := novoBotE2E(t, client)
	vistorias := func() []map[string]interface{} {
		return restGet(t, fmt.Sprintf("caderno_campo?pmo_id=eq.%d&select=tipo_atividade,talhao_canteiro,detalhes_tecnicos", TestPMOID))
	}

	bot.enviarFoto(t, fotoConsorcio, "")
	msgs := strings.ToLower(strings.Join(bot.esperarResposta(t, 1), "\n"))
	if !strings.Contains(msgs, "alface") || !strings.Contains(msgs, "?") || !regexp.MustCompile(`canteiro|talhão`).MatchString(msgs) {
		t.Errorf("deveria dizer o que viu e perguntar o canteiro: %s", msgs)
	}
	if strings.Contains(msgs, "responda *sim*") {
		t.Errorf("propôs registro sem saber o canteiro: %s", msgs)
	}

	bot.enviar(t, "canteiro 3, é só o que aparece na foto")
	todas := bot.esperarResposta(t, 2)
	if pedido := strings.ToLower(todas[len(todas)-1]); !strings.Contains(pedido, "responda *sim*") || !strings.Contains(pedido, "alface") || strings.Contains(pedido, "não informado") {
		t.Fatalf("deveria pedir o SIM da vistoria: %s", pedido)
	}
	if n := len(vistorias()); n != 0 {
		t.Fatalf("gravou %d antes do SIM", n)
	}

	bot.enviar(t, "Sim")
	esperarAte(esperaProcessamento, func() bool { return len(vistorias()) > 0 })
	regs := vistorias()
	if len(regs) != 1 {
		t.Fatalf("registros: %d, esperado 1", len(regs))
	}
	detalhes := strings.ToLower(fmt.Sprint(regs[0]))
	for _, quer := range []string{"manejo", "vistoria", "alface", "3"} {
		if !strings.Contains(detalhes, quer) {
			t.Errorf("o registro não traz %q: %s", quer, detalhes)
		}
	}
}
