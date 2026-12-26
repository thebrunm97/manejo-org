package webhook

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// supabaseFalso responde só ao que a admissão usa e conta as gravações.
type supabaseFalso struct {
	mu        sync.Mutex
	pausado   bool
	vistas    map[string]bool
	mensagens int
	perfil    string // resposta de /profiles; vazio é sem cadastro
}

func (s *supabaseFalso) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	body, _ := io.ReadAll(r.Body)
	switch {
	case strings.HasSuffix(r.URL.Path, "/raw_payloads") && r.Method == http.MethodPost:
		chave := string(body)
		if s.vistas[chave] {
			w.WriteHeader(http.StatusConflict)
			return
		}
		s.vistas[chave] = true
		fmt.Fprint(w, `[{"id":"raw-1"}]`)
	case strings.HasSuffix(r.URL.Path, "/get_bot_pause_status"):
		fmt.Fprint(w, s.pausado)
	case strings.HasSuffix(r.URL.Path, "/profiles") && s.perfil != "":
		fmt.Fprint(w, s.perfil)
	case strings.HasSuffix(r.URL.Path, "/messages"):
		s.mensagens++
		fmt.Fprint(w, `[]`)
	default:
		fmt.Fprint(w, `[]`)
	}
}

type filaFalsa struct {
	mu   sync.Mutex
	ids  []string
	msgs []ports.IncomingEnvelope
}

func (f *filaFalsa) Enqueue(_ context.Context, m ports.IncomingEnvelope) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ids = append(f.ids, m.ID)
	f.msgs = append(f.msgs, m)
	return nil
}

func novoHandlerTeste(t *testing.T, pausado bool) (*Handler, *supabaseFalso, *filaFalsa) {
	t.Helper()
	sb := &supabaseFalso{pausado: pausado, vistas: map[string]bool{}}
	srv := httptest.NewServer(sb)
	t.Cleanup(srv.Close)
	client, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "teste"})
	if err != nil {
		t.Fatal(err)
	}
	fila := &filaFalsa{}
	h := NewHandler(Config{
		Token: "segredo", SupabaseClient: client, HarnessQueue: fila,
		MaxMessageAge: 600, MaxDelayedAge: 6 * 3600, WorkerCount: 1, QueueSize: 1,
	})
	t.Cleanup(func() { _ = h.Shutdown(context.Background()) })
	return h, sb, fila
}

func corpoMensagem(id string) string {
	return fmt.Sprintf(`{"event":"Message","data":{"Info":{"ID":%q,"Chat":"5534999990000@s.whatsapp.net","Sender":"5534999990000@s.whatsapp.net","IsFromMe":false,"Timestamp":%q},"Message":{"conversation":"oi"}}}`,
		id, time.Now().Format(time.RFC3339))
}

func postar(t *testing.T, h *Handler, corpo string) string {
	t.Helper()
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h.RegisterRoutes(r)
	req := httptest.NewRequest(http.MethodPost, "/webhook/evolution", strings.NewReader(corpo))
	req.Header.Set("Authorization", "Bearer segredo")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("HTTP %d: %s", w.Code, w.Body)
	}
	return w.Body.String()
}

func envelope(id string, enviada time.Time) *ports.IncomingEnvelope {
	return &ports.IncomingEnvelope{ID: id, From: "5534999990000@s.whatsapp.net", Body: "oi", Timestamp: enviada}
}

// A Evolution entrega cada mensagem pelos dois canais: só uma pode ser
// processada, seja qual for a ordem, mesmo depois de o bot reiniciar (memória
// vazia, só o banco lembra).
func TestMesmaMensagemPelosDoisCanais(t *testing.T) {
	h, _, fila := novoHandlerTeste(t, false)

	if got := postar(t, h, corpoMensagem("dois-canais-1")); !strings.Contains(got, `"processed"`) {
		t.Fatalf("HTTP primeiro: %s", got)
	}
	if a := h.admitirMensagem(context.Background(), envelope("dois-canais-1", time.Now()), []byte(`{}`), canalFila); a.status != admDuplicada {
		t.Errorf("fila depois do HTTP: status %v", a.status)
	}

	env := envelope("dois-canais-2", time.Now())
	corpo := corpoMensagem("dois-canais-2")
	if a := h.admitirMensagem(context.Background(), env, []byte(corpo), canalFila); a.status != admProcessada {
		t.Errorf("fila primeiro: status %v", a.status)
	}
	if got := postar(t, h, corpo); !strings.Contains(got, `"duplicate"`) {
		t.Errorf("HTTP depois da fila: %s", got)
	}

	processedMu.Delete("dois-canais-2") // bot reiniciado
	if a := h.admitirMensagem(context.Background(), env, []byte(corpo), canalFila); a.status != admDuplicada {
		t.Errorf("reentrega após reinício: status %v", a.status)
	}

	if len(fila.ids) != 2 {
		t.Errorf("enfileiradas %v, esperava uma de cada", fila.ids)
	}
}

func TestBotPausadoGravaUmaVezEmQualquerCanal(t *testing.T) {
	h, sb, fila := novoHandlerTeste(t, true)
	corpo := corpoMensagem("pausado-1")
	if a := h.admitirMensagem(context.Background(), envelope("pausado-1", time.Now()), []byte(corpo), canalFila); a.status != admPausada {
		t.Errorf("fila com bot pausado: status %v", a.status)
	}
	if got := postar(t, h, corpo); !strings.Contains(got, `"duplicate"`) {
		t.Errorf("HTTP em seguida: %s", got)
	}
	if sb.mensagens != 1 || len(fila.ids) != 0 {
		t.Errorf("gravadas %d (esperava 1), enfileiradas %v (esperava nenhuma)", sb.mensagens, fila.ids)
	}
}

func TestAntigaDemais(t *testing.T) {
	h := &Handler{cfg: Config{MaxMessageAge: 600, MaxDelayedAge: 6 * 3600}}
	sp, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal(err)
	}
	em := func(dia, hora, min int) time.Time { return time.Date(2026, 12, dia, hora, min, 0, 0, sp) }
	casos := []struct {
		nome           string
		enviada, agora time.Time
		antiga         bool
	}{
		{"recente", em(15, 10, 0), em(15, 10, 9), false},
		{"recente, virando o dia", em(15, 23, 55), em(16, 0, 2), false},
		{"atrasada no mesmo dia", em(15, 10, 0), em(15, 15, 0), false},
		{"atrasada, do dia anterior", em(15, 23, 0), em(16, 1, 0), true},
		{"mesmo dia em UTC, outro em Brasília", em(15, 22, 0), em(16, 1, 0), true},
		{"atrasada demais no mesmo dia", em(15, 8, 0), em(15, 15, 0), true},
	}
	for _, c := range casos {
		if got := h.antigaDemais(c.enviada, c.agora, sp); got != c.antiga {
			t.Errorf("%s: antigaDemais = %v", c.nome, got)
		}
	}

	// 21h30 e 0h30 em Maputo são o mesmo dia 15 em Brasília.
	maputo := utils.FusoDoTelefone("258851234567@s.whatsapp.net")
	if !h.antigaDemais(em(15, 16, 30), em(15, 19, 30), maputo) {
		t.Error("virada do dia em Moçambique não respeitada")
	}

	semExtensao := &Handler{cfg: Config{MaxMessageAge: 600}}
	if !semExtensao.antigaDemais(em(15, 10, 0), em(15, 10, 11), sp) {
		t.Error("MaxDelayedAge zero deveria manter só o limite de MaxMessageAge")
	}
}

type canalFalso struct {
	ports.ChannelSender
	enviados []ports.OutboundEnvelope
}

func (c *canalFalso) Send(_ context.Context, e ports.OutboundEnvelope) error {
	c.enviados = append(c.enviados, e)
	return nil
}

// Com a leitura desligada (FotosPorDia 0), a foto recebe um aviso, e só um.
func TestFotoRecebeUmAvisoSo(t *testing.T) {
	h, sb, fila := novoHandlerTeste(t, false)
	canal := &canalFalso{}
	h.SetWhatsAppClient(canal)

	corpo := strings.Replace(corpoMensagem("foto-1"), `{"conversation":"oi"}`, `{"imageMessage":{"mimetype":"image/jpeg"}}`, 1)
	postar(t, h, corpo)
	postar(t, h, corpo)
	if len(canal.enviados) != 1 || !strings.Contains(canal.enviados[0].Text, "abrir fotos") {
		t.Fatalf("avisos: %+v", canal.enviados)
	}

	reacao := strings.Replace(corpoMensagem("reacao-1"), `{"conversation":"oi"}`, `{"reactionMessage":{"text":"👍"}}`, 1)
	postar(t, h, reacao)
	if len(canal.enviados) != 1 {
		t.Errorf("respondeu a uma reação: %+v", canal.enviados)
	}
	if len(fila.ids) != 0 || sb.mensagens != 0 {
		t.Errorf("foto não deveria ir para a IA nem ser gravada: %v, %d", fila.ids, sb.mensagens)
	}
}

type limiteFixo struct{ resta int }

func (l *limiteFixo) Allow(context.Context, string) (ports.RateLimitDecision, error) {
	l.resta--
	return ports.RateLimitDecision{Allowed: l.resta >= 0}, nil
}

func TestFotoSoVaiParaLeituraQuandoPode(t *testing.T) {
	const comConta = `[{"id":"u1","telefone":"5534999990000"}]`
	foto := func(id, legenda string) string {
		return strings.Replace(corpoMensagem(id), `{"conversation":"oi"}`, `{"imageMessage":{"mimetype":"image/jpeg","caption":"`+legenda+`"}}`, 1)
	}
	casos := []struct {
		nome, perfil, legenda string
		cota                  int
		naFila, comoFoto      bool
		aviso                 string
	}{
		{"com conta", comConta, "", 1, true, true, ""},
		{"sem conta", "", "", 1, false, false, "abrir fotos"},
		{"sem conta, com legenda", "", "quero me cadastrar", 1, true, false, ""},
		{"acima do limite", comConta, "", 0, false, false, "limite por dia"},
		{"acima do limite, com legenda", comConta, "colhi 20 kg", 0, true, false, "limite por dia"},
	}
	for i, c := range casos {
		h, sb, fila := novoHandlerTeste(t, false)
		sb.perfil = c.perfil
		h.cfg.FotosPorDia, h.cfg.FotoLimiter = 10, &limiteFixo{c.cota}
		canal := &canalFalso{}
		h.SetWhatsAppClient(canal)
		postar(t, h, foto(fmt.Sprintf("leitura-%d", i), c.legenda))

		if (len(fila.msgs) == 1) != c.naFila {
			t.Errorf("%s: na fila %d", c.nome, len(fila.msgs))
			continue
		}
		if c.naFila && (fila.msgs[0].IsImage != c.comoFoto || fila.msgs[0].Body != c.legenda) {
			t.Errorf("%s: %+v", c.nome, fila.msgs[0])
		}
		if (c.aviso == "") != (len(canal.enviados) == 0) || (c.aviso != "" && !strings.Contains(canal.enviados[0].Text, c.aviso)) {
			t.Errorf("%s: avisos %+v", c.nome, canal.enviados)
		}
	}
}

func TestFotoSemAceiteNaoVaiParaAIA(t *testing.T) {
	t.Setenv("TERMOS_EXIGIR_ACEITE", "true")
	h, sb, fila := novoHandlerTeste(t, false)
	sb.perfil = `[{"id":"u1","telefone":"5534999990000"}]`
	h.cfg.FotosPorDia = 10
	h.SetWhatsAppClient(&canalFalso{})
	postar(t, h, strings.Replace(corpoMensagem("aceite-1"), `{"conversation":"oi"}`, `{"imageMessage":{}}`, 1))
	if len(fila.msgs) != 1 || fila.msgs[0].IsImage || fila.msgs[0].Body != "[foto]" {
		t.Errorf("fila: %+v", fila.msgs)
	}
}
