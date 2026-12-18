package state

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func TestRelembrarAviso(t *testing.T) {
	consultas, resposta := 0, `[{"id":"a","telefone":"5534999990000","texto":"Aplicar calda no talhão 2","quando":"2026-12-18T10:00:00+00:00","enviado_em":"2026-12-18T10:00:11+00:00"}]`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/lembretes") {
			consultas++
			if q := r.URL.Query(); q.Get("user_id") != "eq.u1" || q.Get("status") != "eq.enviado" {
				t.Errorf("filtro errado: %s", r.URL.RawQuery)
			}
			io.WriteString(w, resposta)
			return
		}
		io.WriteString(w, `[]`)
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	h := history.NewManager(time.Hour, 10)

	relembrarAviso(context.Background(), sb, h, "5534999990000", "u1")
	conv := h.GetHistory("5534999990000")
	if len(conv) != 1 || !strings.Contains(conv[0].Content, "Aplicar calda no talhão 2") || strings.Contains(conv[0].Content, "era para") {
		t.Fatalf("conversa vazia: esperava só o aviso, no horário: %+v", conv)
	}

	relembrarAviso(context.Background(), sb, h, "5534999990000", "u1")
	if consultas != 1 || len(h.GetHistory("5534999990000")) != 1 {
		t.Errorf("com conversa em andamento não pode consultar nem repetir (consultas=%d)", consultas)
	}

	resposta = `[]`
	relembrarAviso(context.Background(), sb, h, "5511888880000", "u1")
	if n := len(h.GetHistory("5511888880000")); n != 0 {
		t.Errorf("sem lembrete enviado a conversa fica vazia, veio %d", n)
	}
}
