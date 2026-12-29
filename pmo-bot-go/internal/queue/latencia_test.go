package queue

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

// filaFake imita message_queue: PATCH por id ou por telefone, GET dos que
// esperam a IA, e a regra de claim_next_message_job (junta os do telefone cujo
// prazo já passou).
type filaFake struct {
	mu   sync.Mutex
	jobs []map[string]interface{}
}

func (f *filaFake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if strings.HasSuffix(r.URL.Path, "/rpc/claim_next_message_job") {
		var args map[string]string
		_ = json.NewDecoder(r.Body).Decode(&args)
		if j := f.reivindicar(args["p_from_status"], args["p_target_status"]); j != nil {
			_ = json.NewEncoder(w).Encode([]interface{}{j})
			return
		}
		_, _ = w.Write([]byte("[]"))
		return
	}
	q := r.URL.Query()
	var achados []map[string]interface{}
	for _, j := range f.jobs {
		ok := true
		for _, c := range []string{"id", "from_phone", "status"} {
			v, tem := q.Get(c), j[c].(string)
			switch {
			case v == "", v == "eq."+tem:
			case strings.HasPrefix(v, "neq.") && v != "neq."+tem:
			case strings.HasPrefix(v, "in.(") && strings.Contains(v, tem):
			default:
				ok = false
			}
		}
		if ok {
			achados = append(achados, j)
		}
	}
	switch r.Method {
	case http.MethodGet:
		_ = json.NewEncoder(w).Encode(achados)
	case http.MethodPatch:
		var campos map[string]interface{}
		_ = json.NewDecoder(r.Body).Decode(&campos)
		for _, j := range achados {
			for k, v := range campos {
				j[k] = v
			}
		}
	case http.MethodPost:
		var j map[string]interface{}
		_ = json.NewDecoder(r.Body).Decode(&j)
		agora := time.Now().UTC().Format(time.RFC3339Nano)
		j["id"], j["created_at"], j["next_retry_at"] = j["msg_id"], agora, agora
		f.jobs = append(f.jobs, j)
	}
}

func (f *filaFake) reivindicar(de, para string) map[string]interface{} {
	var pai map[string]interface{}
	for _, j := range f.jobs {
		prazo, _ := time.Parse(time.RFC3339Nano, j["next_retry_at"].(string))
		if j["status"] != de || prazo.After(time.Now()) {
			continue
		}
		switch {
		case pai == nil:
			pai = j
			j["status"] = para
			if de != "ai_pending" {
				return pai
			}
		case j["from_phone"] == pai["from_phone"]:
			j["status"] = "merged"
			pai["body_text"] = pai["body_text"].(string) + "\n" + j["body_text"].(string)
		}
	}
	return pai
}

func novaFilaFake(t *testing.T) *Manager {
	t.Helper()
	srv := httptest.NewServer(&filaFake{})
	t.Cleanup(srv.Close)
	return NewManager(srv.URL, "chave")
}

// receber faz o que o webhook e o worker de mídia fazem com uma mensagem de texto.
func receber(t *testing.T, m *Manager, id, texto string) {
	t.Helper()
	if err := m.Enqueue(context.Background(), ports.IncomingEnvelope{ID: id, From: "5534900000000@s.whatsapp.net", Body: texto}); err != nil {
		t.Fatal(err)
	}
	job, err := m.Claim(context.Background(), "mw")
	if err != nil || job == nil {
		t.Fatalf("job=%v err=%v", job, err)
	}
	if err := m.MarkAIPending(context.Background(), job, texto, false); err != nil {
		t.Fatal(err)
	}
}

func esperarIA(t *testing.T, m *Manager, limite time.Duration) (string, time.Duration) {
	t.Helper()
	inicio := time.Now()
	for time.Since(inicio) < limite {
		job, err := m.ClaimAIPending(context.Background(), "aw")
		if err != nil {
			t.Fatal(err)
		}
		if job != nil {
			return job.BodyText, time.Since(inicio)
		}
		time.Sleep(5 * time.Millisecond)
	}
	return "", limite
}

// Antes, o prazo contava por mensagem: a primeira saía sozinha e a segunda virava
// outro turno da IA.
func TestFragmentosDentroDaJanelaViramUmTurno(t *testing.T) {
	m := novaFilaFake(t)
	m.SetBufferConfig(300*time.Millisecond, 2*time.Second)
	receber(t, m, "1", "plantei alface hoje")
	time.Sleep(200 * time.Millisecond)
	receber(t, m, "2", "no talhão 3")
	time.Sleep(200 * time.Millisecond)
	receber(t, m, "3", "umas 200 mudas")
	if texto, _ := esperarIA(t, m, time.Second); texto != "plantei alface hoje\nno talhão 3\numas 200 mudas" {
		t.Errorf("veio %q", texto)
	}
}

// O teto conta da primeira mensagem do grupo.
func TestAgrupamentoRespeitaOTeto(t *testing.T) {
	m := novaFilaFake(t)
	m.SetBufferConfig(300*time.Millisecond, 400*time.Millisecond)
	receber(t, m, "1", "plantei alface")
	time.Sleep(200 * time.Millisecond)
	receber(t, m, "2", "no talhão 3")
	if texto, levou := esperarIA(t, m, time.Second); !strings.Contains(texto, "\n") || levou > 270*time.Millisecond {
		t.Errorf("texto %q em %v", texto, levou)
	}
}

func TestParecePedidoCompleto(t *testing.T) {
	for texto, quer := range map[string]bool{
		"Comprei um trator por 60 mil reais":       true,
		"Plantei 100 mudas de couve no canteiro 2": true,
		"Vai chover amanhã?":                       true,
		"plantei alface hoje":                      false,
		"no talhão 3":                              false,
		"umas 200 mudas":                           false,
		"Oi":                                       false,
		"Sim":                                      true,
		"Não.":                                     true,
		"CANCELAR":                                 true,
		"2":                                        true,
		"+258 84 000 0000":                         true,
		"200":                                      false,
		"sim, 20 kg":                               false,
	} {
		if got := parecePedidoCompleto(texto, false); got != quer {
			t.Errorf("%q: %v, quer %v", texto, got, quer)
		}
	}
	if !parecePedidoCompleto("colhi alface", true) {
		t.Error("áudio já vem inteiro")
	}
	m := &Manager{bufferMax: DefaultMessageBufferMax}
	if p := m.prazoAgrupamento("Vai chover?", false, time.Now()); time.Until(p) > 0 {
		t.Error("MESSAGE_BUFFER_WINDOW=0 tem de desligar a espera")
	}
}

// Um worker ocioso dorme até 5 s entre consultas: quem o acorda é a mensagem.
func TestMensagemAcordaWorkerOcioso(t *testing.T) {
	m := novaFilaFake(t)
	m.SetBufferConfig(0, time.Second)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go NewMediaWorker(MediaWorkerConfig{Queue: m}).Run(ctx, "mw")
	time.Sleep(1500 * time.Millisecond) // dormindo: a próxima consulta é aos 3 s

	if err := m.Enqueue(ctx, ports.IncomingEnvelope{ID: "1", From: "55", Body: "Vai chover?"}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-m.temIA:
	case <-time.After(500 * time.Millisecond):
		t.Error("o worker de mídia não acordou, ou não avisou o de IA")
	}
}
