package state

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

const telZe = "5534999991234"

// bancoConvite guarda as chamadas às RPCs e responde o combinado.
type bancoConvite struct {
	mu        sync.Mutex
	perfis    map[string]string // telefone → linha de profiles
	vinculos  string
	convites  string // linhas de propriedade_convites
	status    map[string]string
	reservado string
	chamadas  []string
}

func (b *bancoConvite) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	defer b.mu.Unlock()
	tabela := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	corpo, _ := io.ReadAll(r.Body)
	q := r.URL.Query()
	ou := func(s string) string {
		if s == "" {
			return "[]"
		}
		return s
	}
	switch tabela {
	case "profiles":
		if r.Method != http.MethodGet {
			b.chamadas = append(b.chamadas, "profiles "+string(corpo))
			io.WriteString(w, `[{"id":"x"}]`)
			return
		}
		if q.Get("id") == "eq.dona" {
			io.WriteString(w, `[{"id":"dona","nome":"Maria Silva"}]`)
			return
		}
		if q.Get("id") != "" {
			io.WriteString(w, `[{"id":"ze","nome":"José Lima","telefone":"`+telZe+`"},{"id":"ana","nome":"Ana","telefone":"5534999995678"}]`)
			return
		}
		io.WriteString(w, ou(b.perfis[strings.TrimPrefix(q.Get("telefone"), "eq.")]))
	case "propriedades":
		io.WriteString(w, `[{"nome":"Sítio Sol"}]`)
	case "propriedade_membros":
		if strings.HasPrefix(q.Get("select"), "propriedade_id") { // resolverVinculo
			io.WriteString(w, "[]")
			return
		}
		io.WriteString(w, ou(b.vinculos))
	case "propriedade_convites":
		io.WriteString(w, ou(b.convites))
	case "reservar_convites":
		b.chamadas = append(b.chamadas, "reservar_convites")
		io.WriteString(w, ou(b.reservado))
	case "users":
		b.chamadas = append(b.chamadas, "criar conta "+string(corpo))
		io.WriteString(w, `{"id":"novo"}`)
	case "novo":
		b.chamadas = append(b.chamadas, r.Method+" conta")
	case "create_basic_profile":
		b.chamadas = append(b.chamadas, "perfil "+string(corpo))
		io.WriteString(w, `{"success":true}`)
	case "convidar_ajudante", "responder_convite", "remover_ajudante", "cancelar_convite":
		b.chamadas = append(b.chamadas, tabela+" "+string(corpo))
		st := b.status[tabela]
		if st == "erro" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		fmt.Fprintf(w, `{"status":%q,"enviar_em":%q}`, st, time.Now().UTC().Format(time.RFC3339))
	default:
		io.WriteString(w, `[]`)
	}
}

func (b *bancoConvite) chamou(trecho string) (n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, c := range b.chamadas {
		if strings.Contains(c, trecho) {
			n++
		}
	}
	return n
}

type vozContada struct{ textos []string }

func (v *vozContada) Synthesize(_ context.Context, r ports.SynthesisRequest) (ports.AudioArtifact, error) {
	v.textos = append(v.textos, r.Text)
	return ports.AudioArtifact{Data: []byte("x")}, nil
}

type conversaConvite struct {
	t     *testing.T
	fone  string
	banco *bancoConvite
	ia    *iaAjuda
	hist  *history.Manager
	voz   *vozContada
	sb    *supabase.Client
	mcp   *mcp.Server
}

func novaConversaConvite(t *testing.T, fone string, b *bancoConvite) *conversaConvite {
	t.Helper()
	srv := httptest.NewServer(b)
	t.Cleanup(srv.Close)
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	m := mcp.NewServer(sb, nil, nil, nil)
	m.InitializeTools()
	return &conversaConvite{t: t, fone: fone, banco: b, ia: &iaAjuda{}, hist: history.NewManager(time.Hour, 20), voz: &vozContada{}, sb: sb, mcp: m}
}

func (c *conversaConvite) diz(texto, motivo string, trechos ...string) string {
	c.t.Helper()
	zap := &zapAjuda{}
	res := ProcessMessage(context.Background(), ports.IncomingEnvelope{From: c.fone, Body: texto}, c.sb, nil, zap, c.ia, c.voz, c.mcp, c.hist, nil, RouterConfig{}, nil)
	resposta := zap.tudo()
	if motivo != "" && res.Reason != motivo {
		c.t.Fatalf("%q: motivo %q, queria %q\n%s", texto, res.Reason, motivo, resposta)
	}
	for _, tr := range trechos {
		if !strings.Contains(resposta, tr) {
			c.t.Errorf("%q: faltou %q em:\n%s", texto, tr, resposta)
		}
	}
	return resposta
}

func (c *conversaConvite) estado() string { s, _, _ := c.hist.GetFSMState(c.fone); return s }

func dona(t *testing.T) *conversaConvite {
	return novaConversaConvite(t, telBR, &bancoConvite{
		perfis: map[string]string{telBR: `[{"id":"dona","nome":"Maria Silva","telefone":"` + telBR + `","pmo_ativo_id":21,"propriedade_ativa_id":10,"plan_tier":"free"}]`},
		status: map[string]string{"convidar_ajudante": "criado", "remover_ajudante": "removido", "cancelar_convite": "cancelado"},
	})
}

func TestDonaConvida(t *testing.T) {
	c := dona(t)
	c.diz("Quero adicionar meu marido", motivoConviteConversa, "número de WhatsApp do seu marido", "contato")
	c.diz("José", motivoConviteConversa, "de *José*")
	c.diz("34 3210", motivoConviteConversa, "Não entendi esse número")
	c.diz("34 99999-1234", motivoConviteConversa, "*José*", "(34) 99999-1234", "*Sítio Sol*", "limite do seu plano", "*SIM*")
	if c.banco.chamou("convidar_ajudante") != 0 {
		t.Fatal("convidou antes do sim")
	}
	c.diz("Pode mandar.", "convite_criado", "*José* agora")
	if c.banco.chamou(`"p_dono":"dona","p_nome":"José","p_propriedade_id":10,"p_telefone":"`+telZe+`"`) != 1 || c.estado() != StateInitial || c.ia.chamadas != 0 {
		t.Errorf("chamadas %v, estado %q, IA %d", c.banco.chamadas, c.estado(), c.ia.chamadas)
	}

	// O cartão da agenda, e o número errado corrigido na conferência.
	c.diz("Adicionar ajudante", motivoConviteConversa)
	c.diz(TextoDoContato(ports.Contato{Nome: "Ana 2 Roça", Telefone: "258841234567"}), motivoConviteConversa, "+258 84 123 4567")
	c.diz("Não, é 34 99999-1234", motivoConviteConversa, "(34) 99999-1234")
	c.diz("não", motivoConviteConversa, "não mandei")
	if c.banco.chamou("convidar_ajudante") != 1 {
		t.Error("convidou depois do não")
	}
}

// Mudou de assunto antes do sim: a IA responde, nada é mandado, e a dona sabe disso.
func TestDonaMudaDeAssunto(t *testing.T) {
	c := dona(t)
	c.diz("Adicionar meu marido 34 99999-1234", motivoConviteConversa, "Marido")
	c.diz("Qual adubo uso na couve?", "", "resposta da IA", "Ainda não mandei o convite")
	c.diz("Adicionar ajudante", motivoConviteConversa)
	if r := c.diz("Qual adubo uso na couve?", "", "resposta da IA"); strings.Contains(r, "convite") {
		t.Error(r)
	}
	if c.estado() != StateInitial || c.banco.chamou("convidar_ajudante") != 0 {
		t.Errorf("estado %q, %v", c.estado(), c.banco.chamadas)
	}
}

func TestDonaConviteRecusadoPeloBanco(t *testing.T) {
	for status, trecho := range map[string]string{
		"proprio_numero": "seu próprio número", "ja_ajuda": "já anota", "ja_convidado": "esperando resposta", "indisponivel": "Não dá para convidar",
		"limite_pessoas": "até 3 pessoas", "limite_diario": "amanhã", "limite_numero": "dois convites", "sem_propriedade": "cadastrar meu sítio", "telefone_invalido": "celular",
	} {
		c := dona(t)
		c.banco.status["convidar_ajudante"] = status
		c.diz("Adicionar ajudante 34 99999-1234", motivoConviteConversa)
		c.diz("sim", "convite_"+status, trecho)
	}
	c := dona(t)
	c.banco.status["convidar_ajudante"] = "erro"
	c.diz("Adicionar ajudante 34 99999-1234", motivoConviteConversa)
	c.diz("sim", "ajudantes_falhou", "Não consegui")
	c.banco.perfis[telBR] = `[{"id":"dona","telefone":"` + telBR + `","pmo_ativo_id":21}]`
	c.diz("Adicionar ajudante", "convite_sem_sitio", "cadastrar meu sítio")
}

func TestDonaListaERemove(t *testing.T) {
	c := dona(t)
	c.diz("Meus ajudantes", "ajudantes_lista", "Ninguém ajuda você")
	c.diz("Remover ajudante", "ajudantes_lista", "não há quem remover")
	c.banco.vinculos = `[{"id":"v1","user_id":"ze"},{"id":"v2","user_id":"ana"}]`
	c.banco.convites = `[{"id":"c1","telefone":"5534999990000"}]`
	c.diz("Quem me ajuda?", "ajudantes_lista", "*José Lima*", "*Ana*", "final *0000* (convite sem resposta)")
	c.diz("Remover meu marido", motivoConviteConversa, "1. *José Lima*", "2. *Ana*", "3. o número com final *0000*")
	c.diz("dois", motivoConviteConversa, "Tirar *Ana*")
	c.diz("sim", "ajudante_removido", "*Ana* não anota mais")
	c.diz("Quero tirar o José", motivoConviteConversa, "Tirar *José Lima*")
	c.diz("não", motivoConviteConversa, "não mudei nada")
	c.diz("Cancelar convite", motivoConviteConversa, "Cancelar o convite")
	c.diz("sim", "convite_cancelado")
	if c.banco.chamou(`remover_ajudante {"p_membro":"v2","p_por":"dona"}`) != 1 || c.banco.chamou("remover_ajudante") != 1 || c.banco.chamou(`cancelar_convite {"p_convite":"c1","p_dono":"dona"}`) != 1 {
		t.Errorf("%v", c.banco.chamadas)
	}
	// Serviço do campo não é remoção de pessoa.
	c.diz("Remover o mato da horta", "", "resposta da IA")
	c.diz("Tirar leite", "", "resposta da IA")
}

func conviteJSON(status string, enviado bool, expira time.Duration, nome string) string {
	m := map[string]interface{}{"id": "c1", "propriedade_id": 10, "convidado_por": "dona", "telefone": telZe, "status": status, "nome_informado": nome,
		"expira_em": time.Now().Add(expira).UTC().Format(time.RFC3339)}
	if enviado {
		m["enviado_em"] = time.Now().UTC().Format(time.RFC3339)
	}
	b, _ := json.Marshal([]interface{}{m})
	return string(b)
}

func convidado(t *testing.T, convite string) *conversaConvite {
	return novaConversaConvite(t, telZe, &bancoConvite{perfis: map[string]string{}, convites: convite, status: map[string]string{"responder_convite": "aceito"}})
}

func TestConvidadoAceita(t *testing.T) {
	c := convidado(t, conviteJSON("pendente", true, time.Hour, ""))
	c.diz("Oi", "convite_perguntado", "*Maria* convidou", "*SIM*")
	c.diz("Quem é?", "convite_perguntado")
	c.diz("Sim, quero!", "convite_aceito", "Colhi 20 quilos", "qual é o seu nome?")
	for _, quer := range []string{`criar conta {"phone":"` + telZe, `"p_pessoa":"novo"`, `{"preferencia_resposta":"audio"}`} {
		if c.banco.chamou(quer) != 1 {
			t.Errorf("faltou %q em %v", quer, c.banco.chamadas)
		}
	}
	if len(c.voz.textos) != 3 || c.banco.chamou("DELETE") != 0 || c.ia.chamadas != 0 {
		t.Errorf("áudios %d, IA %d, %v", len(c.voz.textos), c.ia.chamadas, c.banco.chamadas)
	}
	if c.estado() != StateNomeAjudante {
		t.Errorf("estado %q", c.estado())
	}

	// Com o nome já dito pela dona, não pergunta; e quem já tem conta não ganha outra.
	c = convidado(t, conviteJSON("pendente", true, time.Hour, "José"))
	c.banco.perfis[telZe] = `[{"id":"ze","telefone":"` + telZe + `"}]`
	if r := c.diz("aceito", "convite_aceito"); strings.Contains(r, "seu nome") || c.banco.chamou("criar conta") != 0 || c.banco.chamou(`"p_pessoa":"ze"`) != 1 {
		t.Errorf("%s\n%v", r, c.banco.chamadas)
	}
}

func TestConvidadoEscreveAntesDoEnvio(t *testing.T) {
	c := convidado(t, conviteJSON("pendente", false, time.Hour, ""))
	c.banco.reservado = `[{"id":"c1","telefone":"` + telZe + `","convidado_por_nome":"Maria"}]`
	// Um "sim" sem ter visto o convite não é resposta a ele.
	c.diz("sim", "convite_entregue", "*Maria* convidou", "inteligência artificial")
	if c.banco.chamou("responder_convite") != 0 {
		t.Error("aceitou sem ler")
	}
}

func TestConvidadoNaoAceitaOuNaoPode(t *testing.T) {
	c := convidado(t, conviteJSON("pendente", true, time.Hour, ""))
	c.banco.status["responder_convite"] = "recusado"
	c.diz("Não, obrigado", "convite_recusado", "Avisei")
	if c.banco.chamou(`"p_aceita":false`) != 1 || c.banco.chamou("criar conta") != 0 {
		t.Errorf("%v", c.banco.chamadas)
	}
	// A conta criada para o aceite não fica sem vínculo.
	for status, motivo := range map[string]string{"indisponivel": "convite_indisponivel", "invalido": "convite_invalido", "erro": "convite_falhou"} {
		c := convidado(t, conviteJSON("pendente", true, time.Hour, ""))
		c.banco.status["responder_convite"] = status
		c.diz("sim", motivo)
		if c.banco.chamou("criar conta") != 1 || c.banco.chamou("DELETE conta") != 1 {
			t.Errorf("%s: %v", status, c.banco.chamadas)
		}
	}
	for _, convite := range []string{conviteJSON("cancelado", true, time.Hour, ""), conviteJSON("expirado", true, -time.Hour, ""), conviteJSON("pendente", true, -time.Hour, "")} {
		c := convidado(t, convite)
		c.diz("sim", "convite_invalido", "não vale mais")
		if len(c.banco.chamadas) != 0 {
			t.Errorf("%v", c.banco.chamadas)
		}
		c.diz("oi", "")
	}
}

func TestEnviarConviteEncerraCadastroComecado(t *testing.T) {
	c := convidado(t, "")
	c.hist.SetFSMState(telZe, StateConfirmandoCadastro, nil, nil)
	zap := &zapAjuda{}
	if err := EnviarConvite(nil, zap, c.voz, c.hist, supabase.Convite{Telefone: telZe, NomeDeQuemPede: "Maria"}); err != nil {
		t.Fatal(err)
	}
	if c.estado() != StateInitial || len(c.voz.textos) != 1 || !strings.Contains(zap.tudo(), "*Maria* convidou") {
		t.Errorf("estado %q, áudios %d: %s", c.estado(), len(c.voz.textos), zap.tudo())
	}
	if mz := TextoConvite(telMZ, "Maria"); !strings.Contains(mz, "machamba") || strings.Contains(mz, "sítio") {
		t.Error(mz)
	}
}

func TestAjudanteSaiEDizONome(t *testing.T) {
	banco, ia := &bancoAjuda{}, &iaAjuda{}
	dizer, hist := conversaAjuda(t, banco, ia)
	espera := func(texto, motivo, trecho string) {
		t.Helper()
		if res, r := dizer(texto); res.Reason != motivo || !strings.Contains(r, trecho) {
			t.Errorf("%q: %s\n%s", texto, res.Reason, r)
		}
	}
	espera("Adicionar meu irmão", "ajudante_barrado", "só a pessoa responsável")
	espera("Não quero mais ajudar", motivoConviteConversa, "Quer mesmo sair")
	espera("não", motivoConviteConversa, "nada mudou")
	if ia.chamadas != 0 || len(banco.gravadas("remover_ajudante")) != 0 {
		t.Errorf("IA %d, gravou %v", ia.chamadas, banco.gravou)
	}
	hist.SetFSMState(telBR, StateNomeAjudante, nil, nil)
	espera("Plantei alface hoje cedo", "agent_responded", "resposta da IA")
	if st, _, _ := hist.GetFSMState(telBR); st != StateInitial {
		t.Errorf("estado %q", st)
	}
}
