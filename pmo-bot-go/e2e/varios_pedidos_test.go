//go:build e2e

package e2e

import (
	"fmt"
	"strings"
	"testing"
)

// Uma compra de valor alto na mesma mensagem não pode fazer a colheita sumir:
// um SIM só grava as duas, cada uma uma vez. O valor passa do limite de segurança
// padrão, que avisa no pedido e não recusa.
func TestDoisRegistrosNaMesmaMensagemE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	TeardownE2E(t, client)
	defer TeardownE2E(t, client)

	bot := novoBotE2E(t, client)
	bot.enviar(t, "Hoje colhi 25 caixas de tomate no talhao principal e comprei 10 sacos de adubo por 60000 reais")

	contar := func(consulta, campo string, valor float64) (n int) {
		for _, rec := range restGet(t, consulta) {
			if v, ok := rec[campo].(float64); ok && v == valor {
				n++
			}
		}
		return n
	}
	colheitas := func() int {
		return contar(fmt.Sprintf("caderno_campo?pmo_id=eq.%d&tipo_atividade=eq.Colheita&select=id,quantidade_valor", TestPMOID), "quantidade_valor", 25)
	}
	compras := func() int {
		return contar(fmt.Sprintf("transacoes_financeiras?pmo_id=eq.%d&select=id,valor_total", TestPMOID), "valor_total", 60000)
	}

	confirmarSePedido(t, bot, func() bool { return colheitas() > 0 && compras() > 0 })

	if msgs := strings.Join(bot.whatsapp.Mensagens(), "\n"); !strings.Contains(msgs, "passa do limite de segurança de R$ 50.000,00") {
		t.Errorf("o pedido não avisa do limite: %s", msgs)
	}
	if c, d := colheitas(), compras(); c != 1 || d != 1 {
		t.Fatalf("colheitas=%d compras=%d, esperado uma de cada; respostas: %v", c, d, bot.whatsapp.Mensagens())
	}
}
