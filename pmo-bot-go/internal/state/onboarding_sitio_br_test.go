package state

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/zarc"
)

const telBR = "5534999990001"

// iaSitio devolve a extração combinada para a próxima chamada estruturada; as
// outras recebem uma resposta de conversa.
type iaSitio struct {
	iaContada
	extracao string
	pediram  []string
	prompts  []string
}

func (l *iaSitio) GenerateContent(ctx context.Context, r llm.ContentRequest) (llm.RespostaAgnostica, error) {
	if r.Schema == nil {
		return l.iaContada.GenerateContent(ctx, r)
	}
	l.pediram = append(l.pediram, r.History[len(r.History)-1].Content)
	l.prompts = append(l.prompts, r.SystemInstruction)
	return llm.RespostaAgnostica{Texto: l.extracao}, nil
}

// bancoSitio é um Supabase de mentira que guarda o que foi gravado.
type bancoSitio struct {
	mu        sync.Mutex
	perfil    map[string]interface{}
	gravou    []string // "tabela json", na ordem
	falhar    string   // trecho de uma gravação a recusar
	proximoID int
}

func (b *bancoSitio) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	defer b.mu.Unlock()
	tabela := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	corpo, _ := io.ReadAll(r.Body)
	switch tabela {
	case "propriedades", "pmos", "talhoes", "canteiros":
		if r.Method == http.MethodGet {
			if tabela == "propriedades" {
				io.WriteString(w, `[{"nome":"Sítio Sol","cidade":"Uberlândia","uf":"MG","pais":"BR"}]`)
				return
			}
			io.WriteString(w, `[]`)
			return
		}
		linha := tabela + " " + string(corpo)
		if b.falhar != "" && strings.Contains(linha, b.falhar) {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		b.gravou = append(b.gravou, linha)
		b.proximoID++
		fmt.Fprintf(w, `[{"id":%d}]`, b.proximoID)
	case "profiles":
		if r.Method == http.MethodGet {
			if b.perfil == nil {
				io.WriteString(w, `[]`)
				return
			}
			json.NewEncoder(w).Encode([]interface{}{b.perfil})
			return
		}
		var m map[string]interface{}
		if json.Unmarshal(corpo, &m) == nil && b.perfil != nil {
			for k, v := range m {
				b.perfil[k] = v
			}
		}
		io.WriteString(w, `[{"id":"u1"}]`)
	case "users":
		io.WriteString(w, `{"id":"u1"}`)
	case "create_basic_profile":
		io.WriteString(w, `{"success":true,"profile_id":"u1"}`)
	default:
		io.WriteString(w, `[]`)
	}
}

func (b *bancoSitio) gravacoes() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return append([]string{}, b.gravou...)
}

type conversaSitio struct {
	t     *testing.T
	banco *bancoSitio
	ia    *iaSitio
	zap   *zapContado
	hist  *history.Manager
	sb    *supabase.Client
	mcp   *mcp.Server
}

func novaConversaSitio(t *testing.T) *conversaSitio {
	t.Helper()
	banco := &bancoSitio{perfil: map[string]interface{}{"id": "u1", "nome": "Ana Souza", "telefone": telBR}, proximoID: 40}
	srv := httptest.NewServer(banco)
	t.Cleanup(srv.Close)
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	m := mcp.NewServer(sb, nil, nil, nil)
	m.InitializeTools()
	m.SetZarcStore(baseMunicipiosTeste(t))
	return &conversaSitio{t: t, banco: banco, ia: &iaSitio{}, zap: &zapContado{}, hist: history.NewManager(time.Hour, 20), sb: sb, mcp: m}
}

func baseMunicipiosTeste(t *testing.T) *zarc.Store {
	t.Helper()
	esquema, err := os.ReadFile(filepath.Join("..", "..", "..", "deploy", "zarc", "schema.sql"))
	if err != nil {
		t.Fatal(err)
	}
	caminho := filepath.Join(t.TempDir(), "zarc.sqlite")
	db, err := sql.Open("sqlite", caminho)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(string(esquema) + `
		INSERT INTO municipios VALUES
			('3170206','MG','Uberlândia','uberlandia','05','018'),
			('1400100','RR','Boa Vista','boa vista','01','001'),
			('2502151','PB','Boa Vista','boa vista','03','017'),
			('4107652','PR','Fazenda Rio Grande','fazenda rio grande','10','037');`); err != nil {
		t.Fatal(err)
	}
	s, err := zarc.Open(caminho)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

// em põe a conversa numa etapa.
func (c *conversaSitio) em(estado string, cad cadastroSitio) {
	c.hist.SetFSMState(telBR, estado, cad.contexto(), nil)
}

func (c *conversaSitio) dizer(texto string) (ProcessResult, string) {
	c.t.Helper()
	res := ProcessMessage(context.Background(), ports.IncomingEnvelope{From: telBR, Body: texto}, c.sb, nil, c.zap, c.ia, nil, c.mcp, c.hist, nil, RouterConfig{}, nil)
	return res, c.zap.textos[len(c.zap.textos)-1]
}

func (c *conversaSitio) estado() string { s, _, _ := c.hist.GetFSMState(telBR); return s }

func (c *conversaSitio) espera(texto, motivo string, trechos ...string) string {
	c.t.Helper()
	res, resposta := c.dizer(texto)
	if res.Reason != motivo {
		c.t.Fatalf("%q: motivo %q, queria %q\n%s", texto, res.Reason, motivo, resposta)
	}
	for _, tr := range trechos {
		if !strings.Contains(resposta, tr) {
			c.t.Errorf("%q: faltou %q em:\n%s", texto, tr, resposta)
		}
	}
	return resposta
}

// A conversa inteira, com as respostas como a transcrição de áudio as entrega
// (maiúscula e ponto final). Nada é gravado antes de cada SIM.
func TestSitioBRConversaInteira(t *testing.T) {
	t.Setenv("FRONTEND_URL", "https://painel.exemplo")
	c := novaConversaSitio(t)
	c.em(StateAguardandoSitioBR, cadastroSitio{})

	c.espera("Uberlândia, sítio Boa Vista.", "sitio_br_aguardando_sim", "Sítio Boa Vista", "Uberlândia, MG", "orgânica", "*SIM*")
	if len(c.ia.pediram) != 0 {
		t.Error("a resposta direta não deveria gastar uma chamada de IA")
	}
	if g := c.banco.gravacoes(); len(g) != 0 {
		t.Fatalf("gravou antes do SIM: %v", g)
	}
	c.espera("Sim.", "sitio_br_criado", "Sítio Boa Vista", "horta 1 com 10 canteiros e o pomar de meio hectare")
	g := c.banco.gravacoes()
	if len(g) != 2 || !strings.Contains(g[0], `"cidade":"Uberlândia"`) || !strings.Contains(g[0], `"modalidade_predominante":"ORGANICO"`) || !strings.Contains(g[0], `"uf":"MG"`) || !strings.HasPrefix(g[1], "pmos ") {
		t.Fatalf("propriedade e plano: %v", g)
	}

	c.ia.extracao = `{"responde":true,"areas":[{"nome":"horta 1","canteiros":10},{"nome":"pomar","tamanho":0.5,"unidade":"hectare"}]}`
	const audio = "Então, tem a horta 1 com 10 canteiros e o pomar de meio hectare."
	resumo := c.espera(audio, "areas_br_aguardando_sim", "*Horta 1:* 10 canteiros, tamanho não informado", "*Pomar:* 0,5 hectare", "*SIM*")
	if strings.Contains(strings.ToLower(resumo+msgPedirAreasBR), "talh") {
		t.Error("a conversa fala em área e canteiro, não em talhão")
	}
	if c.ia.pediram[0] != audio {
		t.Errorf("a IA recebeu %q", c.ia.pediram[0])
	}
	if n := len(c.banco.gravacoes()); n != 2 {
		t.Fatalf("gravou áreas antes do SIM: %v", c.banco.gravacoes())
	}
	c.espera("Pode criar.", "areas_br_criadas", "Horta 1, Pomar", "Localização", "*NÃO*")
	g = c.banco.gravacoes()[2:]
	if len(g) != 3 || !strings.Contains(g[0], `"nome":"Horta 1"`) || strings.Count(g[1], `"nome":"Canteiro`) != 10 || !strings.Contains(g[2], `"area_ha":0.5`) || !strings.Contains(g[2], `"area_total_m2":5000`) {
		t.Fatalf("áreas: %v", g)
	}

	if !EsperaPontoBR(c.hist, telBR) {
		t.Fatal("o webhook precisa aceitar o pino agora")
	}
	c.espera(TextoDoPonto(ports.Ponto{Latitude: -18.9127749, Longitude: -48.2755227}), "ponto_br_aguardando_sim", "-18.912775,-48.275523", "Sítio Boa Vista")
	if n := len(c.banco.gravacoes()); n != 5 {
		t.Fatal("gravou o ponto antes do SIM")
	}
	c.espera("Isso mesmo!", "ponto_br_salvo", "Agora é só mandar um áudio contando o que plantou, colheu, aplicou ou vendeu", "na Horta 1", "https://painel.exemplo/auth/callback?code=")
	if g := c.banco.gravacoes(); !strings.Contains(g[len(g)-1], `"latitude":-18.912775`) {
		t.Errorf("ponto: %v", g[len(g)-1])
	}
	if c.estado() != "" {
		t.Errorf("estado no fim: %q", c.estado())
	}
}

func TestSitioBRDepoisEncerraEmQualquerEtapa(t *testing.T) {
	for _, estado := range []string{StateAguardandoSitioBR, StateConfirmandoSitioBR, StateAguardandoAreasBR, StateConfirmandoAreasBR, StateAguardandoPontoBR, StateConfirmandoPontoBR} {
		for _, texto := range []string{"DEPOIS", "Depois.", "Agora não!"} {
			c := novaConversaSitio(t)
			c.em(estado, cadastroSitio{Sitio: "Sítio Sol", Municipio: "Uberlândia", UF: "MG", PropriedadeID: 7, Areas: []areaInformada{{Nome: "Horta"}}})
			c.espera(texto, "sitio_br_adiado", "Combinado", "mandar um áudio", "/auth/callback?code=")
			if c.estado() != "" || len(c.banco.gravacoes()) != 0 {
				t.Errorf("%s + %q: estado %q, gravações %v", estado, texto, c.estado(), c.banco.gravacoes())
			}
		}
	}
}

// Outro assunto segue para o atendimento normal, que responde primeiro; depois
// vem o lembrete de como retomar.
func TestSitioBROutroAssunto(t *testing.T) {
	for _, caso := range []struct{ estado, texto string }{
		{StateAguardandoSitioBR, "qual o melhor adubo para repolho?"},
		{StateConfirmandoSitioBR, "colhi 20 kg de alface hoje cedo na beira do rio"},
		{StateAguardandoAreasBR, "colhi 20 kg de alface hoje cedo na beira do rio"},
		{StateConfirmandoAreasBR, "quando planta cenoura?"},
	} {
		c := novaConversaSitio(t)
		c.ia.extracao = `{"responde":false}`
		c.em(caso.estado, cadastroSitio{Sitio: "Sítio Sol", Municipio: "Uberlândia", UF: "MG"})
		res, ultima := c.dizer(caso.texto)
		if strings.Contains(res.Reason, "_br_") || c.estado() != "" || len(c.banco.gravacoes()) != 0 {
			t.Errorf("%s: motivo %q, estado %q", caso.estado, res.Reason, c.estado())
		}
		if n := len(c.zap.textos); n < 2 || !strings.Contains(c.zap.textos[n-2], "resposta da IA") || ultima != msgRetomarBR {
			t.Errorf("%s: queria a resposta e depois o lembrete, veio %q", caso.estado, c.zap.textos)
		}
	}
}

func TestSitioBRNaoEntendidoDuasVezesEncerra(t *testing.T) {
	c := novaConversaSitio(t)
	c.ia.extracao = `{"responde":true}`
	c.em(StateAguardandoSitioBR, cadastroSitio{})
	c.espera("hmm bla", "sitio_br_nao_entendido", "Não entendi")
	c.espera("hmm bla", "sitio_br_nao_entendido_desistiu", "cadastrar meu sítio")
	if c.estado() != "" || len(c.banco.gravacoes()) != 0 {
		t.Error("deveria sair sem gravar")
	}
}

func TestSitioBRRespostasParciais(t *testing.T) {
	t.Run("só o município", func(t *testing.T) {
		c := novaConversaSitio(t)
		c.em(StateAguardandoSitioBR, cadastroSitio{})
		c.espera("uberlandia", "sitio_br_falta_nome", "Uberlândia, MG")
		// "Boa Vista" também é município, mas aqui a pergunta era o nome.
		c.espera("Boa Vista", "sitio_br_aguardando_sim", "*Sítio:* Boa Vista", "Uberlândia, MG")
	})
	t.Run("sem nome", func(t *testing.T) {
		c := novaConversaSitio(t)
		c.em(StateAguardandoSitioBR, cadastroSitio{Municipio: "Uberlândia", UF: "MG"})
		c.espera("Sem nome.", "sitio_br_aguardando_sim", "Sítio de Ana")
	})
	t.Run("município em dois estados", func(t *testing.T) {
		c := novaConversaSitio(t)
		c.em(StateAguardandoSitioBR, cadastroSitio{})
		c.espera("Boa Vista, Sítio Sol", "sitio_br_falta_estado", "PB, RR")
		c.espera("Na Paraíba.", "sitio_br_aguardando_sim", "Boa Vista, PB", "Sítio Sol")
	})
	t.Run("município que não existe", func(t *testing.T) {
		c := novaConversaSitio(t)
		c.ia.extracao = `{"responde":true,"municipio":"Uberlana","nome_sitio":"Sítio Sol"}`
		c.em(StateAguardandoSitioBR, cadastroSitio{})
		c.espera("Uberlana, Sítio Sol", "sitio_br_municipio", "Não encontrei", "Uberlana")
		c.espera("Uberlândia", "sitio_br_aguardando_sim", "Sítio Sol", "Uberlândia, MG")
	})
	t.Run("corrige no resumo", func(t *testing.T) {
		c := novaConversaSitio(t)
		c.ia.extracao = `{"responde":true,"nome_sitio":"Sítio Bela Vista"}`
		c.em(StateConfirmandoSitioBR, cadastroSitio{Sitio: "Sítio Boa Vista", Municipio: "Uberlândia", UF: "MG"})
		c.espera("não, o nome é Sítio Bela Vista", "sitio_br_aguardando_sim", "Sítio Bela Vista", "Uberlândia, MG")
		c.espera("Não", "sitio_br_corrigir", "de novo")
		if len(c.banco.gravacoes()) != 0 {
			t.Error("NÃO não grava")
		}
	})
}

func TestLerSitioDireto(t *testing.T) {
	c := novaConversaSitio(t)
	f := &fluxoSitioBR{municipios: c.mcp}
	for texto, quer := range map[string]dadosSitio{
		"Uberlândia, Sítio Boa Vista":      {"Uberlândia", "", "Sítio Boa Vista"},
		"Sítio Boa Vista, Uberlândia":      {"Uberlândia", "", "Sítio Boa Vista"},
		"Uberlândia MG, Sítio Boa Vista":   {"Uberlândia", "MG", "Sítio Boa Vista"},
		"uberlandia/MG\nFazenda Esperança": {"uberlandia", "MG", "Fazenda Esperança"},
		"Uberlândia, Minas Gerais, Sol":    {"Uberlândia", "MG", "Sol"},
		"Fazenda Rio Grande, Sítio Sol":    {"Fazenda Rio Grande", "", "Sítio Sol"},
		"Sítio Boa Vista":                  {"", "", "Sítio Boa Vista"},
	} {
		if d, ok := f.lerSitioDireto(context.Background(), texto); !ok || d != quer {
			t.Errorf("%q: %+v %v, queria %+v", texto, d, ok, quer)
		}
	}
	for _, texto := range []string{"colhi 20 kg de alface", "moro perto do rio", "oi, tudo bem, e você, como vai"} {
		if d, ok := f.lerSitioDireto(context.Background(), texto); ok {
			t.Errorf("%q não é uma resposta direta: %+v", texto, d)
		}
	}
}

func TestTamanhoDasAreasEmCadaMedida(t *testing.T) {
	for _, c := range []struct {
		tamanho     float64
		unidade, uf string
		m2          float64
		ok          bool
		descricao   string
	}{
		{500, "m2", "MG", 500, true, "500 m²"},
		{500, "m²", "MG", 500, true, "500 m²"},
		{1500, "metros quadrados", "MG", 1500, true, "0,15 hectare"},
		{0.5, "hectare", "MG", 5000, true, "0,5 hectare"},
		{2, "ha", "MG", 20000, true, "2 hectares"},
		{2, "tarefas", "BA", 8712, true, "2 tarefas (cerca de 0,87 hectare)"},
		{1, "tarefa", "SE", 3025, true, "1 tarefa (cerca de 0,3 hectare)"},
		{1, "alqueire", "SP", 24200, true, "1 alqueire (cerca de 2,42 hectares)"},
		{1, "alqueire", "MG", 48400, true, "1 alqueire (cerca de 4,84 hectares)"},
		{1, "alqueire", "BA", 0, false, ""},
		{3, "quadras", "MG", 0, false, ""},
		{20, "", "MG", 0, false, ""},
		{0, "", "MG", 0, true, "tamanho não informado"},
	} {
		a := areaInformada{Nome: "Horta", Tamanho: c.tamanho, Unidade: c.unidade}
		m2, ok := a.metrosQuadrados(c.uf)
		if m2 != c.m2 || ok != c.ok {
			t.Errorf("%g %q em %s: %g %v, queria %g %v", c.tamanho, c.unidade, c.uf, m2, ok, c.m2, c.ok)
		}
		if ok && a.descricao(c.uf) != c.descricao {
			t.Errorf("%g %q em %s: %q, queria %q", c.tamanho, c.unidade, c.uf, a.descricao(c.uf), c.descricao)
		}
	}
}

func TestAreasBRMedidaDesconhecidaCorrecaoEExcesso(t *testing.T) {
	c := novaConversaSitio(t)
	c.em(StateAguardandoAreasBR, cadastroSitio{Sitio: "Sítio Sol", Municipio: "Uberlândia", UF: "MG", PropriedadeID: 7})
	c.ia.extracao = `{"responde":true,"areas":[{"nome":"pomar","tamanho":3,"unidade":"quadras"}]}`
	c.espera("o pomar tem 3 quadras", "areas_br_invalidas", "3 quadras", "hectares")
	c.ia.extracao = `{"responde":true,"areas":[{"nome":"Pomar","tamanho":2,"unidade":"hectares"}]}`
	c.espera("uns 2 hectares", "areas_br_aguardando_sim", "*Pomar:* 2 hectares")
	if p := c.ia.prompts[1]; !strings.Contains(p, "Pomar") || !strings.Contains(p, "quadras") {
		t.Error("para completar, a IA precisa da lista já anotada")
	}
	c.ia.extracao = `{"responde":true,"areas":[{"nome":"Pomar","canteiros":5000}]}`
	c.espera("tem 5000 canteiros", "areas_br_invalidas", "5000 canteiros")
	if len(c.banco.gravacoes()) != 0 {
		t.Error("nada deveria ter sido gravado")
	}
}

// Uma área falha no meio: a que entrou não é criada de novo no segundo SIM.
func TestAreasBRFalhaParcialNaoDuplica(t *testing.T) {
	c := novaConversaSitio(t)
	c.em(StateConfirmandoAreasBR, cadastroSitio{Sitio: "Sítio Sol", UF: "MG", PropriedadeID: 7, PmoID: 8,
		Areas: []areaInformada{{Nome: "Horta", Canteiros: 2}, {Nome: "Pomar"}}})
	c.banco.falhar = `"nome":"Pomar"`
	c.espera("sim", "areas_br_falharam", "Criei: *Horta*", "Não consegui criar: *Pomar*")
	c.banco.mu.Lock()
	c.banco.falhar = ""
	c.banco.mu.Unlock()
	c.espera("sim", "areas_br_criadas", "Criei: *Pomar*")
	if g := strings.Join(c.banco.gravacoes(), "\n"); strings.Count(g, `"nome":"Horta"`) != 1 || strings.Count(g, `"nome":"Pomar"`) != 1 {
		t.Errorf("gravações: %s", g)
	}
}

func TestSitioBRQuemJaTemPropriedadeVaiParaAsAreas(t *testing.T) {
	c := novaConversaSitio(t)
	c.banco.perfil["propriedade_ativa_id"], c.banco.perfil["pmo_ativo_id"] = 7, 8
	c.banco.perfil["propriedades"] = map[string]interface{}{"talhoes": []map[string]interface{}{{"id": 1, "nome": "Horta 1"}}}
	c.espera("Quero cadastrar minhas áreas.", "sitio_br_iniciado", "áreas de plantio")

	c.ia.extracao = `{"responde":true,"areas":[{"nome":"horta 1"},{"nome":"Estufa"}]}`
	resumo := c.espera("horta 1 e a estufa", "areas_br_aguardando_sim", "Sítio Sol", "*Estufa:*", "já está cadastrado: Horta 1")
	if strings.Contains(resumo, "• *Horta 1") {
		t.Error("área repetida não entra na lista")
	}
	c.espera("sim", "areas_br_criadas")
	if g := c.banco.gravacoes(); len(g) != 1 || !strings.Contains(g[0], `"propriedade_id":7`) || !strings.Contains(g[0], `"pmo_id":8`) {
		t.Errorf("gravações: %v", g)
	}
}

func TestPedeCadastroBR(t *testing.T) {
	for _, s := range []string{"cadastrar meu sítio", "Cadastrar meu sítio.", "quero cadastrar as minhas áreas", "cadastrar áreas", "cadastro do sítio", "cadastrar a propriedade"} {
		if !pedeCadastroBR(s) {
			t.Errorf("%q deveria começar o cadastro", s)
		}
	}
	for _, s := range []string{"cadastrar área de 2 hectares no fundo", "como cadastrar meu sítio?", "meu sítio", "cadastrar venda"} {
		if pedeCadastroBR(s) {
			t.Errorf("%q não deveria começar o cadastro", s)
		}
	}
}

// Produtor de Moçambique não entra no fluxo do Brasil.
func TestSitioBRNaoPegaMocambique(t *testing.T) {
	c := novaConversaSitio(t)
	res := ProcessMessage(context.Background(), ports.IncomingEnvelope{From: "258841234567", Body: "cadastrar áreas"}, c.sb, nil, c.zap, c.ia, nil, c.mcp, c.hist, nil, RouterConfig{}, nil)
	if strings.Contains(res.Reason, "_br_") {
		t.Errorf("motivo %q", res.Reason)
	}
}

func TestFinalizarCadastroBRPerguntaOSitio(t *testing.T) {
	c := novaConversaSitio(t)
	for _, caso := range []struct{ propriedade, trecho string }{
		{"", "*município* e o *nome do sítio*"},
		{"Chácara Recanto", "fica *Chácara Recanto*"},
	} {
		c.banco.perfil = nil
		c.hist.ClearFSMState(telBR)
		c.hist.SetFSMState(telBR, StateConfirmandoCadastro, contextoDosDados(DadosCadastro{Nome: "Ana Souza", PropriedadeNome: caso.propriedade}), nil)
		texto := c.espera("sim", "onboarding_concluido", "Cadastro criado, Ana!", caso.trecho, "DEPOIS")
		if c.estado() != StateAguardandoSitioBR || strings.Contains(texto, "http") {
			t.Errorf("estado %q; o link fica para o fim: %s", c.estado(), texto)
		}
	}
}

// O pino atravessa o filtro de dados pessoais, que troca telefones por tarja.
func TestPontoPassaPeloFiltroDeDados(t *testing.T) {
	for _, p := range []ports.Ponto{{Latitude: -18.9127749, Longitude: -48.2755227}, {Latitude: 2.8, Longitude: -60.6753301}, {Latitude: -3, Longitude: -38.5}} {
		texto := TextoDoPonto(p)
		limpo := guardrails.RedactPII(texto)
		if _, _, ok := pontoDoTexto(texto); !ok || limpo != texto {
			t.Errorf("%q virou %q", texto, limpo)
		}
	}
}
