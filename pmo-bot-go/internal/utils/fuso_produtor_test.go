package utils

import (
	"context"
	"testing"
	"time"
)

func TestFusoDoTelefone(t *testing.T) {
	// 23h em Brasília já é o dia seguinte em Maputo.
	instante := time.Date(2026, 12, 16, 2, 0, 0, 0, time.UTC)
	casos := map[string]string{
		"5534999990000":               "2026-12-15",
		"258851234567":                "2026-12-16",
		"+258851234567":               "2026-12-16",
		"258851234567@s.whatsapp.net": "2026-12-16",
		"258851234567890@lid":         "2026-12-15", // LID não é telefone
		"":                            "2026-12-15",
	}
	for tel, dia := range casos {
		if got := instante.In(FusoDoTelefone(tel)).Format(time.DateOnly); got != dia {
			t.Errorf("%q: %s, esperava %s", tel, got, dia)
		}
	}
}

func TestAgoraUsaOFusoDoContexto(t *testing.T) {
	ctx := ComFusoDoTelefone(context.Background(), "258851234567")
	if _, desvio := Agora(ctx).Zone(); desvio != 2*3600 {
		t.Errorf("desvio %d, esperava UTC+2", desvio)
	}
	if _, desvio := Agora(ComFusoDoTelefone(ctx, "")).Zone(); desvio != 2*3600 {
		t.Error("telefone vazio apagou o fuso já resolvido")
	}
	if _, desvio := Agora(context.Background()).Zone(); desvio != -3*3600 {
		t.Errorf("sem produtor: desvio %d, esperava o do sistema", desvio)
	}
}
