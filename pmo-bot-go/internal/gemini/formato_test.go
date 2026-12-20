package gemini

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/sashabaranov/go-openai"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
)

// Duas mensagens ao mesmo tempo usam o mesmo cliente. Cada uma tem de pedir o
// seu formato e ler os seus tokens; antes ficavam no transport, um só para todas.
func TestChamadasSimultaneasNaoTrocamFormato(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var pedido struct {
			Messages       []struct{ Content string }
			ResponseFormat struct{ Type string } `json:"response_format"`
			Provider       struct {
				DataCollection string `json:"data_collection"`
			}
		}
		_ = json.NewDecoder(r.Body).Decode(&pedido)
		if pedido.Provider.DataCollection != "deny" {
			t.Errorf("o pedido não recusou a coleta de dados")
		}
		time.Sleep(5 * time.Millisecond)
		n := 0
		_, _ = fmt.Sscanf(pedido.Messages[len(pedido.Messages)-1].Content, "m%d", &n)
		_, _ = fmt.Fprintf(w, `{"choices":[{"message":{"role":"assistant","content":%q}}],"usage":{"prompt_tokens_details":{"cache_write_tokens":%d}}}`, pedido.ResponseFormat.Type, n)
	}))
	defer srv.Close()

	cfg := openai.DefaultConfig("k")
	cfg.BaseURL = srv.URL
	cfg.HTTPClient = &http.Client{Transport: &openRouterTransport{apiKey: "k"}}
	c := &Client{OpenAI: openai.NewClientWithConfig(cfg)}

	var wg sync.WaitGroup
	for i := 1; i <= 30; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			var formato map[string]interface{}
			quer := ""
			if i%3 != 0 { // uma em cada três não pede formato
				quer = fmt.Sprintf("f%d", i)
				formato = map[string]interface{}{"type": quer}
			}
			r, err := c.CallOpenRouter(context.Background(), "", []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: fmt.Sprintf("m%d", i)}}, nil, formato)
			if err != nil {
				t.Errorf("chamada %d: %v", i, err)
				return
			}
			if r.Texto != quer || int(r.Usage.CacheWriteTokens) != i {
				t.Errorf("chamada %d pediu %q e foi com %q (cache=%d)", i, quer, r.Texto, r.Usage.CacheWriteTokens)
			}
		}()
	}
	wg.Wait()
}
