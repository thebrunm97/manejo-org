package state

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// bancoPlano imita as três RPCs do plano.
type bancoPlano struct {
	mu       sync.Mutex
	perfil   map[string]interface{}
	secoes   map[string]map[string]interface{}
	rascunho json.RawMessage
	caderno  map[string]interface{}
	salvou   []string // "secao campos"
	falhar   bool
	mudar    func(b *bancoPlano) // o aplicativo mexe antes do próximo salvar
}

func (b *bancoPlano) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	defer b.mu.Unlock()
	corpo, _ := io.ReadAll(r.Body)
	var a struct {
		Pessoa   string                 `json:"p_pessoa"`
		Secao    string                 `json:"p_secao"`
		Campos   map[string]interface{} `json:"p_campos"`
		Visto    map[string]interface{} `json:"p_visto"`
		Conteudo json.RawMessage        `json:"p_conteudo"`
	}
	json.Unmarshal(corpo, &a)
	switch nome := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]; nome {
	case "profiles":
		if r.Method == http.MethodGet {
			json.NewEncoder(w).Encode([]interface{}{b.perfil})
			return
		}
		io.WriteString(w, `[{"id":"u1"}]`)
	case "plano_para_conversa":
		json.NewEncoder(w).Encode(map[string]interface{}{"nome": "Sítio Sol 2026", "secoes": b.secoes, "rascunho": b.rascunho, "caderno": b.caderno})
	case "guardar_rascunho_do_plano":
		b.rascunho = a.Conteudo
		io.WriteString(w, `null`)
	case "salvar_secao_do_plano":
		if b.falhar || a.Pessoa != "u1" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		if b.mudar != nil {
			b.mudar(b)
			b.mudar = nil
		}
		igual := func(x, y interface{}) bool {
			jx, _ := json.Marshal(x)
			jy, _ := json.Marshal(y)
			return string(jx) == string(jy)
		}
		for k := range a.Campos {
			if !igual(b.secoes[a.Secao][k], a.Visto[k]) {
				io.WriteString(w, `{"status":"mudou"}`)
				return
			}
		}
		if b.secoes[a.Secao] == nil {
			b.secoes[a.Secao] = map[string]interface{}{}
		}
		for k, v := range a.Campos {
			b.secoes[a.Secao][k] = v
		}
		j, _ := json.Marshal(a.Campos)
		b.salvou = append(b.salvou, a.Secao+" "+string(j))
		b.rascunho = nil
		io.WriteString(w, `{"status":"salvo"}`)
	default:
		io.WriteString(w, `[]`)
	}
}

func novaConversaPlano(t *testing.T) (*conversaSitio, *bancoPlano) {
	t.Helper()
	b := &bancoPlano{
		perfil:  map[string]interface{}{"id": "u1", "nome": "Ana Souza", "telefone": telBR, "pmo_ativo_id": 9, "propriedade_ativa_id": 3},
		secoes:  map[string]map[string]interface{}{},
		caderno: map[string]interface{}{},
	}
	srv := httptest.NewServer(b)
	t.Cleanup(srv.Close)
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	m := mcp.NewServer(sb, nil, nil, nil)
	m.InitializeTools()
	return &conversaSitio{t: t, ia: &iaSitio{}, zap: &zapContado{}, hist: history.NewManager(time.Hour, 20), sb: sb, mcp: m}, b
}

// ouviu programa o que a IA devolve para a próxima resposta de texto.
func (c *conversaSitio) ouviu(texto string) {
	b, _ := json.Marshal(map[string]interface{}{"responde": texto != "", "texto": texto})
	c.ia.extracao = string(b)
}

func TestPlanoConversaInteira(t *testing.T) {
	t.Setenv("FRONTEND_URL", "https://painel.exemplo")
	c, b := novaConversaPlano(t)
	b.caderno = map[string]interface{}{"plantios": 3, "colheitas": 4, "colheitas_com_lote": 4, "vendas": 2, "compradores": []string{"Feira do Centro"}}

	c.espera("Quero preencher o plano de manejo.", "plano_menu", "Sítio Sol 2026", "⬜ *1.* Colheita", "⬜ *5.* Reclamações", "*SIM* para começar por *Colheita*")
	c.espera("Sim.", "plano_pergunta", "*controla a colheita*", "Pelo seu caderno", "número de lote", "*SIM* para usar", "DEPOIS")
	c.espera("Sim", "plano_pergunta", "*não é orgânica*", "*SIM* ou *NÃO*")
	resumo := c.espera("Não.", "plano_aguardando_sim", "*1. Controle da colheita:* As colheitas são anotadas", "*2. Tem produção não orgânica:* Não", "Posso salvar")
	if strings.Contains(resumo, "*3.") {
		t.Errorf("a resposta decidida por outra não leva número:\n%s", resumo)
	}
	if len(b.salvou) != 0 {
		t.Fatalf("salvou antes do SIM: %v", b.salvou)
	}
	if !strings.Contains(string(b.rascunho), "anotadas no caderno") {
		t.Errorf("rascunho: %s", b.rascunho)
	}
	c.espera("Sim", "plano_pergunta", "✅ *Colheita* salva no plano", "📋 *Depois da colheita*", "*limpa os produtos*")
	if len(b.salvou) != 1 || !strings.Contains(b.salvou[0], `"controle_colheita_nao_organicos":{"controle_colheita_nao_organicos":"Não se aplica`) || !strings.Contains(b.salvou[0], "recebem número de lote.") {
		t.Fatalf("salvou: %v", b.salvou)
	}

	c.ouviu("Lavo em água corrente e deixo escorrer.")
	c.espera("É... então, lavo em água corrente né, e deixo escorrer", "plano_pergunta", "*transforma*")
	c.ouviu("Sim, faço geleia de morango na cozinha.")
	// Responde o sim e o detalhe de uma vez, e pula a produção não orgânica.
	c.espera("Sim, faço geleia de morango na cozinha", "plano_pergunta", "*caixas, as ferramentas e o local*")
	c.espera("não", "plano_pergunta", "vende *embalados*")
	c.espera("Nenhum", "plano_pergunta", "vende *soltos*")
	c.ouviu("Mandioca e abóbora")
	c.espera("mandioca e abóbora", "plano_pergunta", "*são os orgânicos*")
	c.ouviu("Caixa verde com placa")
	c.espera("caixa verde com placa", "plano_pergunta", "*rótulo ou etiqueta*")
	c.espera("não, vendo tudo solto", "plano_pergunta", "*guarda os produtos*", "*5.* Outro jeito", "*1 e 3*")
	c.espera("2 e 5", "plano_pergunta", "*outro jeito*")
	c.ouviu("Câmara fria da associação")
	c.espera("câmara fria da associação", "plano_pergunta", "*ratos, baratas")
	c.espera("PULAR", "plano_pergunta", "*transportados*")
	c.ouviu("No meu carro")
	c.espera("no meu carro", "plano_aguardando_sim", "Como transforma:* Faço geleia de morango na cozinha.", "Pragas no local de guardar:* _sem resposta_", "Lugar só para isso; Outro jeito")
	c.espera("ok", "plano_pergunta", "📋 *Venda*", "No caderno há vendas para: Feira do Centro")
	for _, campo := range []string{`"ha_processamento_producao_organica":true`, `"ha_processamento_producao_paralela":false`, `"produtos_sao_rotulados":false`,
		`"procedimentos_armazenamento":"Local específico para armazenamento; Outros - citar:"`, `"embalados_envasados_produtos":"Nenhum"`, `"granel_descricao":"Caixa verde com placa"`} {
		if !strings.Contains(b.salvou[1], campo) {
			t.Errorf("faltou %s em %s", campo, b.salvou[1])
		}
	}
	if strings.Contains(b.salvou[1], "controle_pragas") || strings.Contains(b.salvou[1], "embalados_envasados_descricao") {
		t.Errorf("gravou o que não foi respondido: %s", b.salvou[1])
	}

	c.ouviu("")
	c.espera("na feira", "plano_pergunta", "*quais feiras*")
	c.ouviu("Feira do Centro, aos sábados")
	c.espera("feira do centro aos sábados", "plano_aguardando_sim", "*1. Onde vende:* Feira")
	c.espera("sim", "plano_pergunta", "Registros e rastreabilidade", "registro de plantios, colheitas e vendas.")
	c.espera("sim", "plano_pergunta", "*De quanto em quanto tempo*")
	c.espera("toda semana", "plano_aguardando_sim", "Toda semana")
	c.espera("sim", "plano_pergunta", "Reclamações de clientes")
	c.ouviu("Pelo WhatsApp")
	c.espera("pelo WhatsApp [Telefone ocultado]", "plano_pergunta", "*faz* quando recebe")
	c.ouviu("Troco o produto")
	c.espera("troco o produto", "plano_aguardando_sim", "Pelo WhatsApp\n")
	c.espera("sim", "plano_fim", "pergunta sem resposta em: *Depois da colheita*", "https://painel.exemplo/auth/callback?code=", "&next=/dashboard")
	if c.estado() != "" || len(b.salvou) != 5 {
		t.Errorf("fim: estado %q, %d seções", c.estado(), len(b.salvou))
	}

	// De volta: só a pergunta que faltou.
	c.espera("continuar o plano", "plano_pergunta", "*ratos, baratas")
}

// A memória da conversa expira: o rascunho do banco continua de onde parou.
func TestPlanoContinuaOutroDia(t *testing.T) {
	c, b := novaConversaPlano(t)
	c.espera("plano de manejo", "plano_menu")
	c.espera("4", "plano_pergunta", "*anotações e documentos*")
	c.ouviu("Caderno e notas de compra")
	c.espera("caderno e notas de compra", "plano_pergunta", "*De quanto em quanto tempo*")
	c.espera("Depois", "plano_pausado", "Guardei as suas respostas", "*continuar o plano*")
	if len(b.salvou) != 0 {
		t.Fatal("pausar não salva no plano")
	}
	c.hist = history.NewManager(time.Hour, 20)
	c.espera("plano de manejo", "plano_menu", "✏️ *4.*", "*SIM* para continuar por *Registros")
	c.hist = history.NewManager(time.Hour, 20)
	c.espera("Quero continuar o plano", "plano_pergunta", "*De quanto em quanto tempo*")
	c.espera("4", "plano_aguardando_sim", "Caderno e notas de compra", "Todo mês")

	// Sem conseguir guardar nem salvar, avisa e deixa tentar de novo.
	b.falhar = true
	c.espera("sim", "plano_falhou", "*SIM* daqui a pouco")
	b.falhar = false
	c.espera("sim", "plano_pergunta", "✅ *Registros")
}

// O que já está no plano aparece antes de ser trocado, e só muda o que foi dito.
func TestPlanoMudarResposta(t *testing.T) {
	c, b := novaConversaPlano(t)
	b.secoes["secao_16_sac"] = map[string]interface{}{
		"formas_reclamacoes_criticas":     map[string]interface{}{"formas_reclamacoes_criticas": "Na feira"},
		"tratamento_reclamacoes_criticas": map[string]interface{}{"tratamento_reclamacoes_criticas": "Troco"},
	}
	c.espera("ver o plano de manejo", "plano_menu", "✅ *5.*")
	c.espera("5", "plano_aguardando_sim", "*1. Como o cliente reclama:* Na feira", "Para mudar uma resposta")
	c.espera("1", "plano_mudar_resposta", "Hoje está: _Na feira_", "*PULAR*")
	c.espera("pular", "plano_aguardando_sim", "Na feira")
	c.espera("1", "plano_mudar_resposta")
	c.ouviu("Por telefone")
	c.espera("por telefone", "plano_aguardando_sim", "Por telefone", "Posso salvar")

	// O aplicativo troca a mesma resposta no meio: não grava por cima.
	b.mudar = func(b *bancoPlano) {
		b.secoes["secao_16_sac"] = map[string]interface{}{
			"formas_reclamacoes_criticas":     map[string]interface{}{"formas_reclamacoes_criticas": "Por carta"},
			"tratamento_reclamacoes_criticas": map[string]interface{}{"tratamento_reclamacoes_criticas": "Devolvo o dinheiro"},
		}
	}
	c.espera("sim", "plano_mudou_no_app", "ainda não salvei", "Por telefone", "Devolvo o dinheiro")
	if len(b.salvou) != 0 {
		t.Fatalf("salvou por cima: %v", b.salvou)
	}
	c.espera("sim", "plano_fim")
	if len(b.salvou) != 1 || strings.Contains(b.salvou[0], "tratamento") {
		t.Errorf("salvou: %v", b.salvou)
	}
}

func TestEscolheParteDoPlano(t *testing.T) {
	for msg, quer := range map[string]int{
		"1": 0, "a 3": 2, "Três.": 2, "número 5": 4, "a segunda parte": 1, "parte 4": 3, "a última": 4,
		"colheita?": 0, "Quero a colheita": 0, "sim, colheita": 0, "Depois da colheita": 1, "pós-colheita": 1,
		"venda": 2, "3. Venda": 2, "vamos para a parte de vendas": 2, "fazer a parte de venda por favor": 2,
		"registros": 3, "rastreabilidade": 3, "Registros e rastreabilidade": 3, "Reclamações": 4, "reclamação de clientes": 4,
		"6": -1, "0": -1, "sim": -1, "não": -1, "depois": -1, "ver vendas": -1, "minhas vendas": -1, "fazer venda": -1,
		"vendi 10 kg de alface": -1, "colheita de 3 caixas de tomate": -1, "colhi 3": -1, "3 caixas": -1, "o que é rastreabilidade?": -1,
	} {
		if n := escolheSecao(respostaCurta(msg)); n != quer {
			t.Errorf("%q: %d, queria %d", msg, n, quer)
		}
	}

	c, _ := novaConversaPlano(t)
	c.espera("plano de manejo", "plano_menu", "*número* ou o *nome* de outra parte")
	c.espera("depois da colheita", "plano_pergunta", "📋 *Depois da colheita*")
	c, _ = novaConversaPlano(t)
	c.espera("plano de manejo", "plano_menu")
	c.espera("colheita?", "plano_pergunta", "📋 *Colheita*")
}

// Um registro no meio do plano não vira resposta, e a conversa lembra de onde
// parou.
func TestPlanoOutroAssunto(t *testing.T) {
	for _, msg := range []string{"vendi 10 kg de alface na feira por 50 reais", "como faço bokashi?"} {
		c, b := novaConversaPlano(t)
		c.espera("plano de manejo", "plano_menu")
		c.espera("3", "plano_pergunta", "*Onde você vende*")
		c.ouviu("")
		res, ultima := c.dizer(msg)
		if strings.HasPrefix(res.Reason, "plano_") || c.estado() != "" || len(b.salvou) != 0 {
			t.Errorf("%q: %q, estado %q", msg, res.Reason, c.estado())
		}
		if res.Success && ultima != msgRetomarPlano {
			t.Errorf("%q: faltou o lembrete: %s", msg, ultima)
		}
	}
}

func TestPlanoSoDoDonoNoBrasil(t *testing.T) {
	c, _ := novaConversaPlano(t)
	texto, motivo := respostaAoAjudante(&supabase.Profile{ID: "u2", PmoAtivoID: 9, Ajudante: true, DonoID: "u1"}, telBR, "plano de manejo", c.hist)
	if motivo != "ajudante_barrado" || texto == "" {
		t.Errorf("ajudante: %q %q", motivo, texto)
	}
	if strings.Contains(msgAjuda(telBR, false, true), "plano de manejo*") || strings.Contains(msgAjuda(telMZ, false, false), "plano de manejo*") || !strings.Contains(msgAjuda(telBR, false, false), "*plano de manejo*") {
		t.Error("a ajuda só cita o plano para quem pode preencher")
	}
}

func TestPedePlano(t *testing.T) {
	for _, s := range []string{"plano de manejo", "Meu plano de manejo.", "quero preencher o plano de manejo", "continuar o plano", "Vamos fazer o meu plano de manejo pelo WhatsApp", "preencher plano"} {
		if !pedePlano(s) {
			t.Errorf("não reconheceu %q", s)
		}
	}
	for _, s := range []string{"plano", "qual o meu plano?", "o que é plano de manejo", "inclui tomate no plano de manejo", "quero mudar de plano", "me manda o plano de manejo em pdf"} {
		if pedePlano(s) {
			t.Errorf("reconheceu %q", s)
		}
	}
}

// Quem não sabe o comando nem as partes recebe a lista do mesmo jeito.
func TestQuerPreencherPlano(t *testing.T) {
	for _, s := range []string{"preciso de ajuda com os papéis do plano", "como eu preencho o plano de manejo?", "não sei fazer o plano de manejo", "o que falta no meu plano de manejo?",
		"Oi, eu queria atualizar o meu plano de manejo que tá atrasado", "me ajuda com a papelada do orgânico", "plano de manejo"} {
		if !querPreencherPlano(s) {
			t.Errorf("não reconheceu %q", s)
		}
	}
	for _, s := range []string{"o que é plano de manejo?", "o plano de manejo é obrigatório?"} {
		if querPreencherPlano(s) || !falaDoPlano(s) {
			t.Errorf("%q devia ir para a IA, com a oferta depois", s)
		}
	}
	for _, s := range []string{"inclui tomate no plano de manejo", "me manda o plano de manejo em pdf", "me lembra de fazer o plano de manejo amanhã", "quero mudar de plano", "qual o plano para hoje?",
		"faço o manejo da alface", "plantei 20 alfaces conforme o plano de manejo", "me ajuda com a lagarta"} {
		if querPreencherPlano(s) || falaDoPlano(s) {
			t.Errorf("reconheceu %q", s)
		}
	}
}

func TestPlanoOfertaDepoisDaIA(t *testing.T) {
	c, _ := novaConversaPlano(t)
	c.espera("como preencho o plano de manejo?", "plano_menu", "⬜ *1.* Colheita")

	c, _ = novaConversaPlano(t)
	res, ultima := c.dizer("o que é plano de manejo?")
	if !res.Success || ultima != msgOfertaPlano || c.ia.chamadas == 0 || len(c.zap.textos) < 2 {
		t.Errorf("%+v, %d envios, última: %s", res, len(c.zap.textos), ultima)
	}
}

func TestLerOpcoesDoPlano(t *testing.T) {
	canais, frequencia := secoesPlano[2].pergunta("canais"), secoesPlano[3].pergunta("frequencia")
	for _, k := range []struct {
		p        *perguntaPlano
		dito     string
		esperado string
	}{
		{canais, "1, 5", "Na unidade de produção.; Em feiras – Quais:"},
		{canais, "Um e três.", "Na unidade de produção.; Programa Nacional de Alimentação Escolar (PNAE)."},
		{canais, "Vendo na feira e pra cooperativa", "Em feiras – Quais:; Em cooperativas e associações – Quais:"},
		{canais, "9", ""}, {canais, "não vendo na feira", ""}, {canais, "sei lá", ""},
		{frequencia, "todo dia", "Diário"}, {frequencia, "1 e 2", ""}, {frequencia, "uma vez por semana", "Semanal"},
	} {
		if v := k.p.lerOpcoes(respostaCurta(k.dito)); v != k.esperado {
			t.Errorf("%q: %q, queria %q", k.dito, v, k.esperado)
		}
	}
}

func TestFielAoQueDisse(t *testing.T) {
	for _, k := range []struct {
		dito, limpo string
		ok          bool
	}{
		{"é, eu lavo né, com água corrente", "Lavo com água corrente.", true},
		{"lavo com água", "Lavo com água clorada.", false},
		{"não uso veneno", "Uso veneno.", false},
		{"guardo 2 dias", "Guardo 3 dias.", false},
	} {
		if fielAoQueDisse(k.dito, k.limpo) != k.ok {
			t.Errorf("%q → %q: queria %v", k.dito, k.limpo, k.ok)
		}
	}
	// A IA inventou: vale o que a pessoa disse.
	f := &fluxoPlano{llm: &iaSitio{extracao: `{"responde":true,"texto":"Lavo com água clorada e sanitizante."}`}}
	if v, ok := f.interpretar(context.Background(), secoesPlano[1].Perguntas[0], "lavo com água"); !ok || v != "Lavo com água" {
		t.Errorf("interpretar: %q %v", v, ok)
	}
}

// Os textos precisam ser os do aplicativo: a caixinha marca pelo texto inteiro.
func TestPlanoIgualAoFormulario(t *testing.T) {
	base := filepath.Join("..", "..", "..", "pmo-frontend", "src")
	campos, err := os.ReadFile(filepath.Join(base, "utils", "formData.ts"))
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]bool{}
	for _, s := range secoesPlano {
		tela, err := os.ReadFile(filepath.Join(base, "components", "PmoForm", "Secao"+map[int]string{11: "11", 12: "12", 14: "14", 15: "15", 16: "16"}[s.Numero]+".tsx"))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(campos), s.Chave) {
			t.Errorf("seção %s não existe no formulário", s.Chave)
		}
		for _, p := range s.Perguntas {
			if ids[p.ID] {
				t.Errorf("id repetido: %s", p.ID)
			}
			ids[p.ID] = true
			for _, parte := range strings.Split(p.Campo, ".") {
				if !strings.Contains(string(campos), parte) {
					t.Errorf("%s: campo %q não existe", p.ID, parte)
				}
			}
			for _, o := range p.Opcoes {
				if !strings.Contains(string(tela), "'"+o.Valor+"'") {
					t.Errorf("%s: opção %q não está na tela", p.ID, o.Valor)
				}
			}
		}
	}
}
