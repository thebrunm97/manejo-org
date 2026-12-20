package webhook

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/state"
)

type filaQueGuarda struct {
	mu  sync.Mutex
	env []ports.IncomingEnvelope
}

func (f *filaQueGuarda) Enqueue(_ context.Context, m ports.IncomingEnvelope) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.env = append(f.env, m)
	return nil
}

// O pino só entra na conversa quando o cadastro do sítio o pediu. Fora disso, o
// produtor continua avisado de que o bot não abre localizações.
func TestPinoSoEntraQuandoFoiPedido(t *testing.T) {
	h, _, _ := novoHandlerTeste(t, false)
	fila := &filaQueGuarda{}
	h.cfg.HarnessQueue = fila
	h.cfg.HistoryManager = history.NewManager(time.Hour, 10)
	pino := func(id string) statusAdmissao {
		env := envelope(id, time.Now())
		env.Body, env.MidiaSemSuporte = "", "localizações"
		env.Localizacao = &ports.Ponto{Latitude: -18.9127, Longitude: -48.2755}
		return h.admitirMensagem(context.Background(), env, []byte(id), canalFila).status
	}

	if st := pino("pino-1"); st != admSemConteudo || len(fila.env) != 0 {
		t.Errorf("sem ter pedido: status %v, fila %v", st, fila.env)
	}
	h.cfg.HistoryManager.SetFSMState("5534999990000", state.StateAguardandoPontoBR, nil, nil)
	if st := pino("pino-2"); st != admProcessada || len(fila.env) != 1 {
		t.Fatalf("pedido: status %v, fila %v", st, fila.env)
	}
	if m := fila.env[0]; !strings.Contains(m.Body, "-18.912700, -48.275500") || m.MidiaSemSuporte != "" {
		t.Errorf("enfileirou %+v", m)
	}
}

// O cartão de contato só entra quando o convite de ajudante pediu o número.
func TestContatoSoEntraQuandoFoiPedido(t *testing.T) {
	h, _, _ := novoHandlerTeste(t, false)
	fila := &filaQueGuarda{}
	h.cfg.HarnessQueue = fila
	h.cfg.HistoryManager = history.NewManager(time.Hour, 10)
	cartao := func(id string) statusAdmissao {
		env := envelope(id, time.Now())
		env.Body, env.MidiaSemSuporte = "", "contatos"
		env.Contato = &ports.Contato{Nome: "José", Telefone: "5534999991234"}
		return h.admitirMensagem(context.Background(), env, []byte(id), canalFila).status
	}
	if st := cartao("cartao-1"); st != admSemConteudo || len(fila.env) != 0 {
		t.Errorf("sem ter pedido: status %v, fila %v", st, fila.env)
	}
	h.cfg.HistoryManager.SetFSMState("5534999990000", state.StateConviteNumero, nil, nil)
	if st := cartao("cartao-2"); st != admProcessada || len(fila.env) != 1 || fila.env[0].Body != "📇 José | +5534999991234" {
		t.Errorf("pedido: status %v, fila %+v", st, fila.env)
	}
}
