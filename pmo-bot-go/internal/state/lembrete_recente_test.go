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
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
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

	relembrarAviso(context.Background(), sb, h, "5534999990000", "u1", "Já fiz")
	conv := h.GetHistory("5534999990000")
	if len(conv) != 1 || !strings.Contains(conv[0].Content, "Aplicar calda no talhão 2") || strings.Contains(conv[0].Content, "era para") {
		t.Fatalf("conversa vazia: esperava só o aviso, no horário: %+v", conv)
	}

	relembrarAviso(context.Background(), sb, h, "5534999990000", "u1", "Já fiz")
	if consultas != 1 || len(h.GetHistory("5534999990000")) != 1 {
		t.Errorf("com conversa em andamento não pode consultar nem repetir (consultas=%d)", consultas)
	}

	resposta = `[]`
	relembrarAviso(context.Background(), sb, h, "5511888880000", "u1", "Já fiz")
	if n := len(h.GetHistory("5511888880000")); n != 0 {
		t.Errorf("sem lembrete enviado a conversa fica vazia, veio %d", n)
	}

	// Registro novo com a conversa vazia: o aviso velho não volta.
	antes := consultas
	for _, m := range []string{"Colhi 30 pés de alface na estufa", "Vai chover amanhã?", "Quanto gastei este mês?"} {
		relembrarAviso(context.Background(), sb, h, "5522777770000", "u1", m)
	}
	if consultas != antes {
		t.Errorf("mensagem que não responde ao aviso não pode buscar o lembrete")
	}
}

func TestRespostaAoAviso(t *testing.T) {
	for texto, quer := range map[string]bool{
		"Já fiz": true, "já apliquei a calda no talhão 2": true, "Feito!": true, "ainda não": true, "Não deu tempo": true,
		"amanhã eu faço": true, "ok": true, "👍 pronto": true,
		"Colhi 50 pés de alface": false, "Plantei 200 mudas hoje": false, "amanhã vai chover?": false, "me lembra amanhã": false,
	} {
		if got := reRespostaAoAviso.MatchString(utils.Normalize(texto)); got != quer {
			t.Errorf("%q: veio %v", texto, got)
		}
	}
}
