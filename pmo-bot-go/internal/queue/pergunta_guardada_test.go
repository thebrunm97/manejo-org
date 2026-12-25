package queue

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/state"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// A primeira mensagem de quem se cadastrou volta à fila uma vez, quando o
// cadastro termina, e não antes.
func TestPrimeiraMensagemVoltaAFilaDepoisDoCadastro(t *testing.T) {
	const phone = "5500911118888"
	var mu sync.Mutex
	var enfileirados []string
	temConta := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		switch {
		case strings.Contains(r.URL.Path, "/profiles"):
			if temConta {
				io.WriteString(w, `[{"id":"u1","telefone":"`+phone+`"}]`)
			} else {
				io.WriteString(w, `[]`)
			}
		case strings.Contains(r.URL.Path, "/message_queue") && r.Method == http.MethodPost:
			b, _ := io.ReadAll(r.Body)
			enfileirados = append(enfileirados, string(b))
			w.WriteHeader(http.StatusCreated)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	hist := history.NewManager(time.Hour, 20)
	w := NewAIWorker(AIWorkerConfig{Queue: NewManager(srv.URL, "k"), Supabase: sb, History: hist})
	job := &Job{ID: "j1", MsgID: "m1", FromPhone: phone + "@s.whatsapp.net"}
	msg := ports.IncomingEnvelope{From: phone + "@s.whatsapp.net", Channel: "whatsapp"}

	if !state.GuardarPergunta(phone, "Vai chover amanhã?", true) {
		t.Fatal("não guardou")
	}
	hist.SetFSMState(phone, state.StateAguardandoSitioBR, nil, nil)
	temConta = true
	w.responderPerguntaGuardada(context.Background(), job, msg) // etapa guiada em andamento
	hist.ClearFSMState(phone)
	w.responderPerguntaGuardada(context.Background(), job, msg) // cadastro terminou
	w.responderPerguntaGuardada(context.Background(), job, msg) // não repete

	mu.Lock()
	defer mu.Unlock()
	if len(enfileirados) != 1 {
		t.Fatalf("enfileirou %d vezes: %v", len(enfileirados), enfileirados)
	}
	for _, trecho := range []string{`"msg_id":"pergunta-m1"`, `Vai chover amanhã?`, `"respond_audio":false`} {
		if !strings.Contains(enfileirados[0], trecho) {
			t.Errorf("faltou %s em %s", trecho, enfileirados[0])
		}
	}
}
