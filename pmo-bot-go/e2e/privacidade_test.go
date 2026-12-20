//go:build e2e

package e2e

import (
	"context"
	"os"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/gemini"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
)

// A OpenRouter é a reserva de quando o Gemini falha. O pedido só aceita provedor
// que não guarda nem treina com os dados, e, se nenhum servir ao modelo, ela
// responde 404: a reserva sumiria sem ninguém notar. Uma chamada mínima confere
// que o modelo de produção ainda tem quem o atenda. O embedding também é
// conferido aqui porque, sem ele, a busca só fica pior, sem dar erro.
func TestReservaOpenRouterSemColetaDeDadosE2E(t *testing.T) {
	chave := os.Getenv("OPENROUTER_API_KEY")
	if chave == "" {
		t.Skip("sem OPENROUTER_API_KEY")
	}
	c, err := gemini.NewClient(gemini.Config{
		APIKey:           os.Getenv("GEMINI_API_KEY"),
		OpenRouterAPIKey: chave,
		Model:            "gemini-3.1-flash-lite",
		OpenRouterModel:  os.Getenv("OPENROUTER_MODEL"),
		APIVersion:       "v1beta",
	})
	if err != nil {
		t.Fatal(err)
	}
	r, err := c.CallOpenRouter(context.Background(), "Responda só: ok",
		[]llm.MensagemAgnostica{{Role: llm.PapelUser, Content: "teste"}}, nil, nil)
	if err != nil {
		t.Fatalf("a reserva não respondeu: %v", err)
	}
	if r.Texto == "" {
		t.Error("a reserva respondeu vazio")
	}

	if v, err := SetupSupabaseClient(t).GetEmbedding("teste", "query"); err != nil || len(v) == 0 {
		t.Errorf("embedding com %d dimensões, erro %v", len(v), err)
	}
}
