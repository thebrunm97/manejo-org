package state

import (
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
)

func TestValeGuardar(t *testing.T) {
	casos := map[string]bool{
		"Vai chover amanhã?":                   true,
		"Bom dia! Vai chover amanhã em Boane?": true,
		"Oi, como faço calda bordalesa":        true,
		"Colhi 20 kg de tomate hoje":           true,
		"Preço?":                               true,
		"oi":                                   false,
		"Bom dia, tudo bem?":                   false,
		"Olá, boa tarde!":                      false,
		"Quero fazer meu cadastro":             false,
		"Oi, quero me registar":                false,
		"ok":                                   false,
		"👍":                                    false,
		"":                                     false,
	}
	for texto, quer := range casos {
		if got := valeGuardar(texto); got != quer {
			t.Errorf("valeGuardar(%q) = %v, queria %v", texto, got, quer)
		}
	}
}

func TestPerguntaGuardadaVoltaUmaVezDepoisDoCadastro(t *testing.T) {
	const phone = "5500911119999"
	t.Cleanup(func() { perguntas.Lock(); delete(perguntas.m, phone); perguntas.Unlock() })
	hist := history.NewManager(time.Hour, 20)
	temConta := false
	conta := func() bool { return temConta }

	boas := boasVindas(phone, "Vai chover amanhã?", true)
	if !strings.Contains(boas, "Guardei a sua mensagem") || !strings.Contains(boas, "cadastro feito por e-mail") {
		t.Fatalf("boas-vindas sem o aviso: %q", boas)
	}
	if strings.Contains(boasVindas(phone, "Quanto custa o adubo?", false), "Guardei") {
		t.Fatal("a segunda pergunta substituiu a primeira")
	}

	hist.SetFSMState(phone, StatePerguntaContaExistente, nil, nil)
	if _, _, ok := PerguntaParaResponder(phone, hist, func() bool { return true }); ok {
		t.Fatal("respondeu no meio do cadastro")
	}
	hist.ClearFSMState(phone)
	if _, _, ok := PerguntaParaResponder(phone, hist, conta); ok {
		t.Fatal("respondeu sem conta (ex.: CANCELAR)")
	}
	temConta = true
	texto, audio, ok := PerguntaParaResponder(phone, hist, conta)
	if !ok || texto != "Vai chover amanhã?" || !audio {
		t.Fatalf("= (%q, %v, %v)", texto, audio, ok)
	}
	if _, _, ok := PerguntaParaResponder(phone, hist, conta); ok {
		t.Fatal("voltou duas vezes")
	}
}

func TestPerguntaGuardadaVence(t *testing.T) {
	const phone = "258840000099"
	t.Cleanup(func() { perguntas.Lock(); delete(perguntas.m, phone); perguntas.Unlock() })
	if !strings.Contains(boasVindas(phone, "Vai chover amanhã em Boane?", false), "terminarmos o registo") {
		t.Fatal("aviso em português de Moçambique")
	}
	perguntas.Lock()
	p := perguntas.m[phone]
	p.ate = time.Now().Add(-time.Minute)
	perguntas.m[phone] = p
	perguntas.Unlock()
	if _, _, ok := PerguntaParaResponder(phone, history.NewManager(time.Hour, 20), func() bool { return true }); ok {
		t.Fatal("respondeu pergunta vencida")
	}
	if !strings.Contains(boasVindas(phone, "Como plantar mandioca?", false), "Guardei") {
		t.Fatal("a vencida impediu guardar outra")
	}
}
