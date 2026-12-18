package gemini

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"google.golang.org/genai"
)

// O caso real: a classificação não parava de escrever zeros. Com o limite, o
// provedor corta a resposta, e a mensagem tem de seguir em vez de dar erro.
func TestClassificacaoTemLimiteESobreviveAoCorte(t *testing.T) {
	var limite float64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var pedido struct {
			GenerationConfig struct{ MaxOutputTokens float64 }
		}
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &pedido)
		limite = pedido.GenerationConfig.MaxOutputTokens
		texto, _ := json.Marshal(`{"intents":["DATABASE"],"confidence":0.95,"entidades":[{"valor_total":"0.` + strings.Repeat("0", 2000))
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":%s}]},\"finishReason\":\"MAX_TOKENS\"}]}\n\n", texto)
	}))
	defer srv.Close()
	g, err := genai.NewClient(context.Background(), &genai.ClientConfig{APIKey: "k", Backend: genai.BackendGeminiAPI, HTTPOptions: genai.HTTPOptions{BaseURL: srv.URL}})
	if err != nil {
		t.Fatal(err)
	}
	c := &Client{Config: Config{Model: "gemini-teste"}, Client: g}

	res, _, err := c.ClassifyIntent(context.Background(), "Colhi 50 pés de alface")
	if err != nil {
		t.Fatal(err)
	}
	if limite != maxTokensEstruturado {
		t.Errorf("limite enviado = %v, quer %d", limite, maxTokensEstruturado)
	}
	if len(res.Intents) != 1 || res.Intents[0] != llm.IntentRAG {
		t.Errorf("resposta cortada devia seguir pela IA geral: %+v", res)
	}
}

// A conversa com ferramentas fica sem limite: cortar um registro em lote
// perderia operações.
func TestConversaNaoTemLimite(t *testing.T) {
	if c := configGoogle("", nil, nil); c.MaxOutputTokens != 0 || c.ResponseSchema != nil {
		t.Errorf("config da conversa mudou: %+v", c)
	}
}
