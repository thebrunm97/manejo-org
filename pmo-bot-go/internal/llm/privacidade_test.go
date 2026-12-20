package llm

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestOpenRouterRecusaColetaDeDados(t *testing.T) {
	var provedor map[string]interface{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var corpo struct {
			Model    string
			Provider map[string]interface{}
		}
		if json.NewDecoder(r.Body).Decode(&corpo); corpo.Model != "m" {
			t.Errorf("o resto do pedido se perdeu: %+v", corpo)
		}
		provedor = corpo.Provider
		w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"ok"}}]}`))
	}))
	defer srv.Close()
	a, err := NewOpenAIAdapter(OpenAIAdapterConfig{APIKey: "k", Model: "m", BaseURL: srv.URL, HTTPReferer: "https://manejo.org"})
	if err != nil {
		t.Fatal(err)
	}
	r, err := a.GenerateContent(context.Background(), ContentRequest{History: []MensagemAgnostica{{Role: PapelUser, Content: "oi"}}})
	if err != nil || r.Texto != "ok" {
		t.Fatalf("%+v, %v", r, err)
	}
	if provedor["data_collection"] != "deny" {
		t.Errorf("provider: %v", provedor)
	}
}

func TestRecusarColetaDeDadosMantemPreferencias(t *testing.T) {
	corpo := map[string]interface{}{"provider": map[string]interface{}{"order": "x"}}
	RecusarColetaDeDados(corpo)
	if p := corpo["provider"].(map[string]interface{}); p["order"] != "x" || p["data_collection"] != "deny" {
		t.Errorf("provider: %v", p)
	}
}
