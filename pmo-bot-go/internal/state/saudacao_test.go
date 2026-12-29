package state

import (
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
)

func TestPerguntaTomadaPorSaudacao(t *testing.T) {
	chat := llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentChat}}
	for texto, quer := range map[string]bool{
		"O que a cooperativa está precisando?": true,
		"tem demanda aberta?":                  true,
		"vai chover amanhã?":                   true,
		"quanto colhi esse mês?":               true,
		"Oi":                                   false,
		"Bom dia, tudo bem?":                   false,
		"Boa tarde!":                           false,
		"obrigado":                             false,
		"sim":                                  false,
		"kkkk":                                 false,
		"Olá, quem é você?":                    false,
	} {
		if got := perguntaTomadaPorSaudacao(chat, texto); got != quer {
			t.Errorf("%q = %v, esperava %v", texto, got, quer)
		}
	}
	rag := llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentRAG}}
	if perguntaTomadaPorSaudacao(rag, "tem demanda aberta?") {
		t.Error("só vale para o que o roteador chamou de CHAT")
	}
}
