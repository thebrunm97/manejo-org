package memory

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// Sem nada guardado, a resposta não espera o embedding (1 a 2 s por mensagem).
func TestSemMemoriaNaoBuscaPorSemelhanca(t *testing.T) {
	mr, rdb := setupTestRedis(t)
	defer mr.Close()
	defer rdb.Close()
	var chamadas []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		chamadas = append(chamadas, r.URL.Path)
		_, _ = w.Write([]byte("[]"))
	}))
	defer srv.Close()

	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	chamadas = nil // as da abertura do cliente

	frags, err := NewService(rdb, sb).GetActiveContext(context.Background(), 1, "vai chover?")
	if err != nil || len(frags) != 0 {
		t.Fatalf("frags=%v err=%v", frags, err)
	}
	if len(chamadas) != 1 || !strings.HasSuffix(chamadas[0], "/pmo_memory_cache") {
		t.Errorf("chamadas: %v", chamadas)
	}
}
