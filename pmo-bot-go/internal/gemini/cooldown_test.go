package gemini

import (
	"errors"
	"testing"
	"time"
)

// Incidente 2026-12-04/07: com o primário devolvendo 503, cada chamada da mesma
// mensagem repetia 3 tentativas + backoff antes de escalar (~41s por resposta).
// O circuit breaker faz as chamadas seguintes irem direto ao fallback.
func TestPrimaryCooldownSkipsPrimaryAfterOverload(t *testing.T) {
	c := &Client{Config: Config{Model: "primario", FallbackModel: "reserva"}}

	calls := map[string]int{}
	fn := func(model string) (any, error) {
		calls[model]++
		if model == "primario" {
			return nil, errors.New("Error 503, Message: This model is currently experiencing high demand")
		}
		return "ok", nil
	}

	// 1ª chamada: esgota o primário e escala.
	if _, used, err := c.withFallback(fn); err != nil || used != "reserva" {
		t.Fatalf("1ª chamada: used=%q err=%v, want reserva/nil", used, err)
	}
	if calls["primario"] != 3 {
		t.Fatalf("1ª chamada: primário tentado %d vezes, want 3", calls["primario"])
	}

	// 2ª chamada, dentro da janela: nem toca no primário.
	if _, used, err := c.withFallback(fn); err != nil || used != "reserva" {
		t.Fatalf("2ª chamada: used=%q err=%v, want reserva/nil", used, err)
	}
	if calls["primario"] != 3 {
		t.Fatalf("2ª chamada: primário tentado de novo (%d), deveria estar em cooldown", calls["primario"])
	}

	// Janela vencida: o primário volta a ser tentado.
	c.primaryCooldownUntil.Store(time.Now().Add(-time.Second).UnixNano())
	calls["primario"] = 0
	c.withFallback(fn)
	if calls["primario"] == 0 {
		t.Fatal("após o cooldown o primário deveria voltar a ser tentado")
	}
}

func TestNonOverloadErrorDoesNotTripCooldown(t *testing.T) {
	c := &Client{Config: Config{Model: "primario", FallbackModel: "reserva"}}
	fn := func(model string) (any, error) {
		if model == "primario" {
			return nil, errors.New("Error 400, Message: invalid argument")
		}
		return "ok", nil
	}
	c.withFallback(fn)
	if c.primaryInCooldown(time.Now()) {
		t.Fatal("erro 400 não é sobrecarga: não deveria abrir o circuit breaker")
	}
}

func TestCooldownNotUsedWithoutFallback(t *testing.T) {
	c := &Client{Config: Config{Model: "primario"}}
	calls := 0
	fn := func(model string) (any, error) {
		calls++
		return nil, errors.New("503 UNAVAILABLE")
	}
	c.tripPrimaryCooldown(time.Now())
	if _, _, err := c.withFallback(fn); err == nil {
		t.Fatal("sem fallback e com primário falhando, esperava erro")
	}
	if calls == 0 {
		t.Fatal("sem fallback configurado, o primário deve ser tentado mesmo em cooldown")
	}
}
