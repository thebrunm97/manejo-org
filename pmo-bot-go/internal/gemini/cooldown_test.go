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
	c.tripPrimaryCooldown(time.Now(), nil)
	if _, _, err := c.withFallback(fn); err == nil {
		t.Fatal("sem fallback e com primário falhando, esperava erro")
	}
	if calls == 0 {
		t.Fatal("sem fallback configurado, o primário deve ser tentado mesmo em cooldown")
	}
}

// Texto real de 2026-12-20: a cota do dia acabou e o bot tentava 3 vezes a cada
// 2 minutos, quase 5 s por vez.
const erroCotaDoDia = "Error 429, Message: You exceeded your current quota, please check your plan and billing details. \n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-3.1-flash-lite\nPlease retry in 14h22m8.069667851s., Status: RESOURCE_EXHAUSTED"

func TestCotaEsgotadaVaiDiretoAoFallback(t *testing.T) {
	c := &Client{Config: Config{Model: "primario", FallbackModel: "reserva"}}
	tentativas := 0
	fn := func(model string) (any, error) {
		if model == "primario" {
			tentativas++
			return nil, errors.New(erroCotaDoDia)
		}
		return "ok", nil
	}
	inicio := time.Now()
	if _, usado, err := c.withFallback(fn); err != nil || usado != "reserva" || tentativas != 1 || time.Since(inicio) > time.Second {
		t.Fatalf("usado=%q err=%v tentativas=%d em %v", usado, err, tentativas, time.Since(inicio))
	}
	if !c.primaryInCooldown(time.Now().Add(59*time.Minute)) || c.primaryInCooldown(time.Now().Add(61*time.Minute)) {
		t.Fatal("a pausa deveria ser de 1 h")
	}
}

func TestEsperaDaCota(t *testing.T) {
	for texto, quer := range map[string]time.Duration{
		erroCotaDoDia: 14*time.Hour + 22*time.Minute + 8069667851*time.Nanosecond,
		"Error 429, Quota exceeded. Please retry in 31.5s.": 31500 * time.Millisecond,
		"Error 429, Quota exceeded":                         0,
		"Error 503, high demand, retry in 40s":              0,
	} {
		if got := esperaDaCota(errors.New(texto)); got != quer {
			t.Errorf("%.40q: %v, quer %v", texto, got, quer)
		}
	}
	// Cota por minuto: a pausa não fica menor que a de sempre.
	c := &Client{}
	agora := time.Now()
	c.tripPrimaryCooldown(agora, errors.New("429 quota, retry in 31.5s"))
	if !c.primaryInCooldown(agora.Add(primaryCooldown - time.Second)) {
		t.Error("pausa curta demais")
	}
}
