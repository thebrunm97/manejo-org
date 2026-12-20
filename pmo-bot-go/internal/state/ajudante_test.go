package state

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
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// bancoAjuda: "ze" ajuda no sítio de "dona". Guarda o que foi gravado e de quem
// foi descontada a cota.
type bancoAjuda struct {
	mu            sync.Mutex
	semVinculo    bool
	falhaVinculo  bool
	gravou        []string
	cotaDe        []string
	autorRepetido string
}

func (b *bancoAjuda) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	defer b.mu.Unlock()
	tabela := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	corpo, _ := io.ReadAll(r.Body)
	id := strings.TrimPrefix(r.URL.Query().Get("id"), "eq.")
	if r.Method != http.MethodGet {
		if tabela == "profiles" && strings.Contains(string(corpo), "daily_request_count") {
			b.cotaDe = append(b.cotaDe, id)
		} else {
			b.gravou = append(b.gravou, tabela+" "+string(corpo))
		}
		io.WriteString(w, `[{"id":"x"}]`)
		return
	}
	switch tabela {
	case "profiles":
		if id == "dona" {
			io.WriteString(w, `[{"id":"dona","nome":"Maria Silva","pmo_ativo_id":21,"plan_tier":"free"}]`)
			return
		}
		io.WriteString(w, `[{"id":"ze","nome":"José Lima","telefone":"`+telBR+`"}]`)
	case "propriedade_membros":
		if b.falhaVinculo {
			w.WriteHeader(http.StatusBadRequest)
		} else if b.semVinculo {
			io.WriteString(w, `[]`)
		} else {
			io.WriteString(w, `[{"propriedade_id":10,"propriedades":{"user_id":"dona","talhoes":[{"id":5,"nome":"Horta"}],"pmos":[{"id":21,"user_id":"dona"}]}}]`)
		}
	case "caderno_campo":
		if b.autorRepetido != "" {
			io.WriteString(w, `[{"criado_em":"`+time.Now().UTC().Format(time.RFC3339)+`","registrado_por":"`+b.autorRepetido+`"}]`)
			return
		}
		io.WriteString(w, `[]`)
	default:
		io.WriteString(w, `[]`)
	}
}

// gravadas devolve as gravações nas tabelas pedidas.
func (b *bancoAjuda) gravadas(tabelas ...string) (out []string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, g := range b.gravou {
		for _, t := range tabelas {
			if strings.HasPrefix(g, t+" ") {
				out = append(out, g)
			}
		}
	}
	return out
}

// memoriaEspia falha o teste se a conversa do ajudante tocar a memória do plano.
type memoriaEspia struct{ t *testing.T }

func (m memoriaEspia) WriteFragmentAsync(context.Context, int64, string, string, string) {
	m.t.Error("a mensagem do ajudante foi para a memória do dono")
}
func (m memoriaEspia) GetActiveContext(context.Context, int64, string) ([]ports.MemoryFragment, error) {
	m.t.Error("o ajudante leu a memória do dono")
	return nil, nil
}

// iaAjuda guarda as ferramentas e o prompt que recebeu e pede a combinada.
type iaAjuda struct {
	iaContada
	pedir       *llm.ChamadaFerramentaAgnostica
	ferramentas []string
	prompt      string
}

func (l *iaAjuda) GenerateContent(_ context.Context, r llm.ContentRequest) (llm.RespostaAgnostica, error) {
	l.conta()
	l.ferramentas, l.prompt = nil, r.SystemInstruction
	for _, f := range r.Tools {
		l.ferramentas = append(l.ferramentas, f.Name)
	}
	if l.pedir != nil && r.History[len(r.History)-1].Role == llm.PapelUser {
		return llm.RespostaAgnostica{ToolCalls: []llm.ChamadaFerramentaAgnostica{*l.pedir}}, nil
	}
	return llm.RespostaAgnostica{Texto: "resposta da IA"}, nil
}

type zapAjuda struct {
	ports.ChannelSender
	mu     sync.Mutex
	textos []string
}

func (z *zapAjuda) Send(_ context.Context, e ports.OutboundEnvelope) error {
	z.mu.Lock()
	defer z.mu.Unlock()
	z.textos = append(z.textos, e.Text)
	return nil
}
func (z *zapAjuda) SendTyping(context.Context, ports.ChannelType, string) error { return nil }
func (z *zapAjuda) tudo() string {
	z.mu.Lock()
	defer z.mu.Unlock()
	return strings.Join(z.textos, "\n")
}

func conversaAjuda(t *testing.T, banco *bancoAjuda, ia *iaAjuda) (dizer func(string) (ProcessResult, string), hist *history.Manager) {
	t.Helper()
	t.Setenv("FRONTEND_URL", "https://painel.exemplo")
	srv := httptest.NewServer(banco)
	t.Cleanup(srv.Close)
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	m := mcp.NewServer(sb, nil, nil, nil)
	m.InitializeTools()
	hist = history.NewManager(time.Hour, 20)
	return func(texto string) (ProcessResult, string) {
		zap := &zapAjuda{}
		res := ProcessMessage(context.Background(), ports.IncomingEnvelope{From: telBR, Body: texto}, sb, nil, zap, ia, nil, m, hist, nil, RouterConfig{}, memoriaEspia{t})
		return res, zap.tudo()
	}, hist
}

// O que é só do dono é recusado sem IA, sem link e sem gravar nada.
func TestAjudanteRecusadoSemIA(t *testing.T) {
	banco, ia := &bancoAjuda{}, &iaAjuda{}
	dizer, hist := conversaAjuda(t, banco, ia)
	for _, texto := range []string{"Quero o link do app", "Quanto gastei este mês?", "Meu balanço", "Quero o caderno em PDF", "Cadastrar meu sítio", "/trocar"} {
		_, resposta := dizer(texto)
		if !strings.Contains(resposta, "só a pessoa responsável pelo sítio") || strings.Contains(resposta, "http") {
			t.Errorf("%q: %s", texto, resposta)
		}
	}
	if ia.chamadas != 0 {
		t.Errorf("gastou %d chamadas de IA", ia.chamadas)
	}
	if st, _, _ := hist.GetFSMState(telBR); st != StateInitial {
		t.Errorf("ficou no estado %q", st)
	}
	if g := banco.gravadas("profiles", "propriedades", "pmos", "talhoes", "opaque_tokens", "auth_tokens"); len(g) != 0 {
		t.Errorf("gravou: %v", g)
	}
}

// Pela IA: só as ferramentas dele, cota da dona, sem memória do plano; a que for
// chamada mesmo assim é recusada, e nem chega a pedir um SIM.
func TestAjudantePelaIA(t *testing.T) {
	banco := &bancoAjuda{}
	ia := &iaAjuda{pedir: &llm.ChamadaFerramentaAgnostica{Nome: "criar_talhao", Args: map[string]interface{}{"nome_talhao": "Novo", "area_hectares": 1.0}}}
	dizer, _ := conversaAjuda(t, banco, ia)
	hitl := &hitlFalso{}
	SetHITL(hitl)
	t.Cleanup(func() { SetHITL(nil) })

	_, resposta := dizer("Cria um talhão novo chamado Novo com 1 hectare")
	if !strings.Contains(resposta, "só a pessoa responsável pelo sítio") || strings.Contains(resposta, "Confirma") {
		t.Errorf("resposta: %s", resposta)
	}
	for _, f := range ia.ferramentas {
		if f != ferramentaOutras && mcp.Barrada(&supabase.Profile{Ajudante: true}, f) {
			t.Errorf("a IA recebeu %s", f)
		}
	}
	if len(ia.ferramentas) == 0 || !strings.Contains(ia.prompt, "AJUDA no sítio de outra") || !strings.Contains(ia.prompt, "Horta") {
		t.Errorf("ferramentas=%v", ia.ferramentas)
	}
	if strings.Join(banco.cotaDe, ",") != "dona" {
		t.Errorf("cota descontada de %v", banco.cotaDe)
	}
	if g := banco.gravadas("profiles", "talhoes"); len(g) != 0 {
		t.Errorf("gravou: %v", g)
	}
}

func TestRegistroRepetidoDizQuemAnotou(t *testing.T) {
	for autor, quer := range map[string]string{"dona": "Maria já anotou colheita", "ze": "Já anotei colheita"} {
		banco := &bancoAjuda{autorRepetido: autor}
		ia := &iaAjuda{pedir: &llm.ChamadaFerramentaAgnostica{Nome: "registrar_colheita", Args: map[string]interface{}{"cultura": "couve", "quantidade": 10.0, "unidade": "maços"}}}
		dizer, _ := conversaAjuda(t, banco, ia)
		SetHITL(&hitlFalso{})
		_, resposta := dizer("Colhi 10 maços de couve")
		SetHITL(nil)
		if !strings.Contains(resposta, quer) {
			t.Errorf("autor %s: %s", autor, resposta)
		}
	}
}

// Sem conseguir ler o vínculo, o ajudante não pode cair no cadastro de produtor
// novo; e um cadastro começado antes do vínculo não continua.
func TestAjudanteNaoViraProdutor(t *testing.T) {
	banco, ia := &bancoAjuda{falhaVinculo: true}, &iaAjuda{}
	dizer, hist := conversaAjuda(t, banco, ia)
	if res, resposta := dizer("Plantei couve"); res.Reason != "ajudante_vinculo_indisponivel" || ia.chamadas != 0 {
		t.Errorf("%s: %s", res.Reason, resposta)
	}
	banco.mu.Lock()
	banco.falhaVinculo = false
	banco.mu.Unlock()
	hist.SetFSMState(telBR, StateConfirmandoSitioBR, cadastroSitio{Municipio: "Uberlândia", UF: "MG", Sitio: "Meu"}.contexto(), nil)
	dizer("Sim, pode cadastrar")
	if st, _, _ := hist.GetFSMState(telBR); st != StateInitial {
		t.Errorf("estado %q", st)
	}
	if g := banco.gravadas("profiles", "propriedades", "pmos"); len(g) != 0 {
		t.Errorf("gravou: %v", g)
	}
}
