package queue

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

// notificadorFake captura os alertas que o AI Worker dispara. notify.Disparar
// entrega em goroutine, então o teste espera pelo canal com prazo.
type notificadorFake struct{ recebidos chan ports.Alerta }

func novoNotificadorFake() *notificadorFake {
	return &notificadorFake{recebidos: make(chan ports.Alerta, 4)}
}

func (n *notificadorFake) Notify(_ context.Context, a ports.Alerta) error {
	n.recebidos <- a
	return nil
}

func (n *notificadorFake) Name() string { return "fake" }

// workerComFilaFake monta um AIWorker cujo Manager fala com um Supabase falso
// que aceita qualquer PATCH — finalizeJob só precisa que MarkFailed/MarkDone
// não falhem.
func workerComFilaFake(t *testing.T, n ports.Notifier) *AIWorker {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	t.Cleanup(srv.Close)
	return NewAIWorker(AIWorkerConfig{Queue: NewManager(srv.URL, "chave-de-teste"), Notifier: n})
}

func TestAIWorker_DeadLetterSemRespostaAlertaOperacao(t *testing.T) {
	n := novoNotificadorFake()
	w := workerComFilaFake(t, n)
	job := &Job{ID: "job-123", FromPhone: "5534999991234", AttemptCount: MaxRetryAttempts - 1}

	w.finalizeJob(job, ports.IncomingEnvelope{}, false, "orchestrator_failed", 1500)

	select {
	case a := <-n.recebidos:
		if a.Chave != ports.ChaveIASemResposta {
			t.Errorf("chave = %q, queria %q", a.Chave, ports.ChaveIASemResposta)
		}
		if a.Severidade != ports.SeveridadeCritico {
			t.Errorf("severidade = %q, queria %q", a.Severidade, ports.SeveridadeCritico)
		}
		for _, esperado := range []string{"orchestrator_failed", "job-123", "•••1234"} {
			if !strings.Contains(a.Corpo, esperado) {
				t.Errorf("corpo não contém %q:\n%s", esperado, a.Corpo)
			}
		}
		if strings.Contains(a.Corpo, "5534999991234") {
			t.Errorf("corpo expõe o telefone completo:\n%s", a.Corpo)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("nenhum alerta disparado na última tentativa")
	}
}

func TestAIWorker_FalhaComRetentativaPendenteNaoAlerta(t *testing.T) {
	n := novoNotificadorFake()
	w := workerComFilaFake(t, n)

	w.finalizeJob(&Job{ID: "job-1", AttemptCount: 0}, ports.IncomingEnvelope{}, false, "orchestrator_failed", 10)
	w.finalizeJob(&Job{ID: "job-2", AttemptCount: 0}, ports.IncomingEnvelope{}, true, "", 10)

	select {
	case a := <-n.recebidos:
		t.Fatalf("alerta inesperado (ainda há retentativa ou houve sucesso): %+v", a)
	case <-time.After(200 * time.Millisecond):
	}
}

func TestAIWorker_SemNotificadorNaoQuebra(t *testing.T) {
	w := workerComFilaFake(t, nil)
	w.finalizeJob(&Job{ID: "job-1", AttemptCount: MaxRetryAttempts - 1}, ports.IncomingEnvelope{}, false, "x", 10)
}

func TestMascararTelefone(t *testing.T) {
	casos := map[string]string{
		"5534999991234":      "•••1234",
		"+55 (34) 9720-2727": "•••2727",
		"123":                "•••",
		"":                   "•••",
	}
	for entrada, esperado := range casos {
		if obtido := mascararTelefone(entrada); obtido != esperado {
			t.Errorf("mascararTelefone(%q) = %q, queria %q", entrada, obtido, esperado)
		}
	}
}
