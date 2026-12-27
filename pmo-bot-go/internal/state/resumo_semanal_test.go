package state

import (
	"strings"
	"testing"
	"time"
)

func TestReconhecerPedidoResumo(t *testing.T) {
	for frase, quer := range map[string]pedidoResumo{
		"quero resumo semanal": ligarResumo, "Quero receber o resumo semanal!": ligarResumo, "me manda o resumo toda semana": ligarResumo,
		"Bom dia, quero o resumo todo sábado por favor": ligarResumo,
		"parar resumo": desligarResumo, "Não quero mais o resumo semanal": desligarResumo, "cancela o resumo de sábado": desligarResumo,
		"resumo semanal": explicarResumo,
		// Já respondido por consulta_direta.go, ou outra conversa
		"resumo da semana": semPedidoResumo, "quero o resumo da semana": semPedidoResumo, "não quero o resumo da nota": semPedidoResumo,
		"parar de regar": semPedidoResumo, "colhi 20 kg de tomate": semPedidoResumo, "": semPedidoResumo,
	} {
		if got := reconhecerPedidoResumo(frase); got != quer {
			t.Errorf("%q: %d, esperava %d", frase, got, quer)
		}
	}
}

func TestSemanaDoResumoNoFusoDeQuemRecebe(t *testing.T) {
	for tel, quando := range map[string]string{"5534999990000": "2026-12-26T11:00:00Z", "258851234567": "2026-12-26T06:00:00Z"} {
		q, _ := time.Parse(time.RFC3339, quando)
		if desde, ate := semanaDoResumo(q, tel); desde != "2026-12-19" || ate != "2026-12-25" {
			t.Errorf("%s: %s a %s", tel, desde, ate)
		}
	}
}

func TestTextoResumoSemanal(t *testing.T) {
	cheio := textoResumoSemanal("5534999990000", "📊 *Resumo*", 3)
	vazio := textoResumoSemanal("5534999990000", "Não encontrei registros", 0)
	if !strings.Contains(cheio, "📊 *Resumo*") || strings.Contains(vazio, "encontrei") {
		t.Errorf("cheio %q, vazio %q", cheio, vazio)
	}
	for _, txt := range []string{cheio, vazio} {
		if !strings.Contains(txt, "*parar resumo*") {
			t.Errorf("sem o jeito de parar: %q", txt)
		}
	}
}
