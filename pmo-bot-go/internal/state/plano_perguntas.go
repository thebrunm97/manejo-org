package state

// As perguntas do plano de manejo feitas pelo WhatsApp, e onde cada resposta
// fica no form_data. O fluxo está em plano_conversa.go.
//
// Os caminhos e os textos das opções são os do formulário do aplicativo
// (pmo-frontend/src/components/PmoForm/Secao11..16.tsx): o aplicativo marca a
// caixinha comparando o texto inteiro.

import (
	"encoding/json"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

type tipoPergunta int

const (
	respostaTexto  tipoPergunta = iota
	respostaSimNao              // guardada como "sim"/"nao"; no plano, true/false
	respostaVarias              // opções marcadas, juntas por "; "
	respostaUma
)

// respostasPlano: id da pergunta → resposta. Vazio ou ausente é sem resposta.
type respostasPlano map[string]string

type opcaoPlano struct {
	Valor  string // texto gravado
	Curta  string // como aparece na conversa
	Chaves []string
}

type perguntaPlano struct {
	ID     string
	Titulo string // no resumo
	Texto  string
	Tipo   tipoPergunta
	Campo  string // caminho na seção; vazio: só decide outras perguntas
	Opcoes []opcaoPlano
	// SeNao é o que se escreve quando a resposta é só "não". Vazio: repergunta.
	SeNao string
	// Quando diz se a pergunta se aplica. nil: sempre.
	Quando func(respostasPlano) bool
	// Implicita é a resposta que outra já deu. Aparece no resumo sem perguntar.
	Implicita func(respostasPlano) string
	// Sugestao é um texto pronto, tirado do caderno, que vale com SIM.
	Sugestao func(supabase.CadernoDoPlano) string
	Dica     func(supabase.CadernoDoPlano) string
}

type secaoPlano struct {
	Numero    int // no plano
	Chave     string
	Nome      string
	Apelidos  []string // outros nomes na escolha da parte, como saem de respostaCurta
	Perguntas []perguntaPlano
}

const (
	semProducaoNaoOrganica = "Não se aplica: não há produção não orgânica na propriedade."
	nenhumProduto          = "Nenhum"
	armazenaOutros         = "Outros - citar:"
	frequenciaOutros       = "Outro(s) - Qual(is)?"

	canalAtacado      = "Em estabelecimentos atacadistas e varejistas – Quais:"
	canalFeiras       = "Em feiras – Quais:"
	canalCooperativas = "Em cooperativas e associações – Quais:"
	canalOutros       = "Em outros canais – Quais:"
)

func foi(id, valor string) func(respostasPlano) bool {
	return func(r respostasPlano) bool { return r[id] == valor }
}

func marcou(id, opcao string) func(respostasPlano) bool {
	return func(r respostasPlano) bool { return contemOpcao(r[id], opcao) }
}

func temProduto(id string) func(respostasPlano) bool {
	return func(r respostasPlano) bool { return r[id] != "" && r[id] != nenhumProduto }
}

func contemOpcao(marcadas, opcao string) bool {
	for _, m := range strings.Split(marcadas, "; ") {
		if m == opcao {
			return true
		}
	}
	return false
}

// duploPlano: o formulário guarda os textos longos como { nome: { nome: texto } }.
func duploPlano(nome string) string { return nome + "." + nome }

var secoesPlano = []secaoPlano{
	{Numero: 11, Chave: "secao_11_colheita", Nome: "Colheita", Apelidos: []string{"colheitas"}, Perguntas: []perguntaPlano{
		{
			ID: "colheita", Titulo: "Controle da colheita", Campo: duploPlano("controle_colheita_organicos"),
			Texto:    "Como você *controla a colheita*? O que anota, e quando?\nEx.: _anoto no caderno a data, o produto, a quantidade e de qual área saiu_",
			SeNao:    "Não é feito controle da colheita.",
			Sugestao: sugestaoColheita,
		},
		{
			ID: "nao_organico", Titulo: "Tem produção não orgânica", Tipo: respostaSimNao,
			Texto: "Na mesma propriedade você também produz alguma coisa que *não é orgânica*?",
		},
		{
			ID: "colheita_nao_organico", Titulo: "Colheita do que não é orgânico", Campo: duploPlano("controle_colheita_nao_organicos"),
			Texto:  "Como você colhe o que *não é orgânico* e como separa do orgânico?\nEx.: _colho em dias diferentes e uso caixas de outra cor_",
			SeNao:  "Não é feita separação na colheita.",
			Quando: func(r respostasPlano) bool { return r["nao_organico"] != "" },
			Implicita: func(r respostasPlano) string {
				if r["nao_organico"] == "nao" {
					return semProducaoNaoOrganica
				}
				return ""
			},
		},
	}},
	{Numero: 12, Chave: "secao_12_pos_colheita", Nome: "Depois da colheita", Apelidos: []string{"pos colheita", "poscolheita", "depois de colher"}, Perguntas: []perguntaPlano{
		{
			ID: "higiene_produtos", Titulo: "Limpeza dos produtos", Campo: duploPlano("higienizacao_produtos_organicos"),
			Texto: "Depois de colher, como você *limpa os produtos*?\nEx.: _lavo as folhas em água corrente e deixo escorrer na caixa limpa_",
			SeNao: "Não é feita higienização dos produtos.",
		},
		{
			ID: "processa", Titulo: "Transforma produtos orgânicos", Tipo: respostaSimNao, Campo: "ha_processamento_producao_organica",
			Texto: "Você *transforma* algum produto orgânico antes de vender? Ex.: _geleia, farinha, polpa, queijo, conserva_",
		},
		{
			ID: "processa_como", Titulo: "Como transforma", Campo: duploPlano("descricao_processamento_producao_organica"), Quando: foi("processa", "sim"),
			Texto: "O que você faz e *como faz*?\nEx.: _polpa de maracujá, batida e congelada na cozinha do sítio_",
		},
		{
			ID: "processa_nao_organico", Titulo: "Transforma produtos não orgânicos", Tipo: respostaSimNao, Campo: "ha_processamento_producao_paralela",
			Texto: "E produto *não orgânico*, você também transforma antes de vender?",
			Implicita: func(r respostasPlano) string {
				if r["nao_organico"] == "nao" {
					return "nao"
				}
				return ""
			},
		},
		{
			ID: "processa_nao_organico_como", Titulo: "Como separa ao transformar", Campo: duploPlano("descricao_processamento_producao_paralela"),
			Quando: func(r respostasPlano) bool { return r["nao_organico"] != "nao" && r["processa_nao_organico"] == "sim" },
			Texto:  "O que você faz com o não orgânico, e como *separa* do orgânico nessa hora?",
		},
		{
			ID: "higiene_equipamentos", Titulo: "Limpeza de equipamentos e do local", Campo: duploPlano("higienizacao_equipamentos_instalacoes"),
			Texto: "Como você limpa as *caixas, as ferramentas e o local* onde mexe com os produtos?\nEx.: _lavo as caixas com sabão neutro toda semana_",
			SeNao: "Não é feita higienização de equipamentos e instalações.",
		},
		{
			ID: "embalados", Titulo: "Produtos embalados", Campo: "acondicionamento_produtos.embalados_envasados_produtos",
			Texto: "Quais produtos você vende *embalados*? Se nenhum, responda *NÃO*.\nEx.: _alface e rúcula_", SeNao: nenhumProduto,
		},
		{
			ID: "embalados_como", Titulo: "Como embala", Campo: "acondicionamento_produtos.embalados_envasados_descricao", Quando: temProduto("embalados"),
			Texto: "E *como você embala*?\nEx.: _saquinho plástico novo, um maço em cada_",
		},
		{
			ID: "granel", Titulo: "Produtos a granel", Campo: "acondicionamento_produtos.granel_produtos",
			Texto: "Quais produtos você vende *soltos*, sem embalagem? Se nenhum, responda *NÃO*.\nEx.: _mandioca e abóbora, em caixa_", SeNao: nenhumProduto,
		},
		{
			ID: "granel_como", Titulo: "Como identifica os soltos", Campo: "acondicionamento_produtos.granel_descricao", Quando: temProduto("granel"),
			Texto: "Como quem compra sabe que esses produtos soltos *são os orgânicos*?\nEx.: _caixa verde com uma placa escrito orgânico_",
			SeNao: "Os produtos a granel não têm identificação.",
		},
		{
			ID: "rotula", Titulo: "Usa rótulo", Tipo: respostaSimNao, Campo: "produtos_sao_rotulados",
			Texto: "Seus produtos levam *rótulo ou etiqueta*?",
		},
		{
			ID: "rotulo_como", Titulo: "O que vai no rótulo", Campo: duploPlano("descricao_rotulagem"), Quando: foi("rotula", "sim"),
			Texto: "O que vem *escrito no rótulo*?\nEx.: _nome do sítio, produto, data da colheita e lote_",
		},
		{
			ID: "armazena", Titulo: "Armazenamento", Tipo: respostaVarias, Campo: "procedimentos_armazenamento",
			Texto: "Como você *guarda os produtos* até a venda? Pode escolher mais de um:",
			Opcoes: []opcaoPlano{
				{"Identificação clara de produtos orgânicos e não orgânicos", "Orgânico e não orgânico bem identificados", []string{"identific"}},
				{"Local específico para armazenamento", "Lugar só para isso", []string{"especifico", "so para isso", "lugar proprio", "local proprio"}},
				{"Local limpo e higienizado", "Lugar limpo", []string{"limpo", "higien"}},
				{"Equipamentos/embalagens adequados", "Caixas e embalagens adequadas", []string{"caixa", "embalage", "equipament"}},
				{armazenaOutros, "Outro jeito", []string{"outro"}},
			},
		},
		{
			ID: "armazena_outros", Titulo: "Outro jeito de guardar", Campo: "procedimentos_armazenamento_outros", Quando: marcou("armazena", armazenaOutros),
			Texto: "Qual é o *outro jeito* de guardar?\nEx.: _câmara fria da associação_",
		},
		{
			ID: "pragas", Titulo: "Pragas no local de guardar", Campo: duploPlano("controle_pragas_instalacoes"),
			Texto: "Como você evita *ratos, baratas e outros bichos* onde guarda os produtos?\nEx.: _tela na janela, tudo fora do chão e ratoeira sem veneno_",
			SeNao: "Não é feito controle de pragas nas instalações.",
		},
		{
			ID: "transporte", Titulo: "Transporte", Campo: duploPlano("transporte_produtos_organicos"),
			Texto: "Como os produtos são *transportados* até quem compra?\nEx.: _no meu carro, em caixas limpas, sem misturar com outra carga_",
			SeNao: "A propriedade não faz o transporte dos produtos.",
		},
	}},
	{Numero: 14, Chave: "secao_14_comercializacao", Nome: "Venda", Apelidos: []string{"vendas", "comercializacao"}, Perguntas: []perguntaPlano{
		{
			ID: "canais", Titulo: "Onde vende", Tipo: respostaVarias, Campo: "canais_comercializacao",
			Texto: "*Onde você vende* a sua produção? Pode escolher mais de um:", Dica: dicaCompradores,
			Opcoes: []opcaoPlano{
				{"Na unidade de produção.", "No próprio sítio", []string{"sitio", "em casa", "na propriedade", "na porta", "na fazenda", "na chacara"}},
				{"Programa de Aquisição de Alimentos (PAA).", "PAA", []string{"paa", "aquisicao de alimentos"}},
				{"Programa Nacional de Alimentação Escolar (PNAE).", "Merenda escolar (PNAE)", []string{"pnae", "merenda", "escola"}},
				{canalAtacado, "Mercado, sacolão ou atacado", []string{"mercado", "sacolao", "atacad", "varej", "loja", "restaurante", "ceasa"}},
				{canalFeiras, "Feira", []string{"feira"}},
				{canalCooperativas, "Cooperativa ou associação", []string{"cooperativa", "associac"}},
				{canalOutros, "Outro lugar", []string{"outro", "cesta", "whatsapp", "internet", "entrega"}},
			},
		},
		{ID: "canal_atacado", Titulo: "Mercados e atacado", Campo: "canais_atacadistas_quais", Quando: marcou("canais", canalAtacado), Texto: "Para *quais mercados, sacolões ou atacadistas* você vende?"},
		{ID: "canal_feiras", Titulo: "Feiras", Campo: "canais_feiras_quais", Quando: marcou("canais", canalFeiras), Texto: "Em *quais feiras* você vende?\nEx.: _feira do bairro Santa Mônica, aos sábados_"},
		{ID: "canal_cooperativas", Titulo: "Cooperativas e associações", Campo: "canais_cooperativas_quais", Quando: marcou("canais", canalCooperativas), Texto: "Para *quais cooperativas ou associações* você vende?"},
		{ID: "canal_outros", Titulo: "Outros lugares", Campo: "canais_outros_quais", Quando: marcou("canais", canalOutros), Texto: "Em *quais outros lugares* você vende?\nEx.: _cestas entregues em casa_"},
	}},
	{Numero: 15, Chave: "secao_15_rastreabilidade", Nome: "Registros e rastreabilidade", Apelidos: []string{"registro", "registros", "rastreabilidade", "rastreabilidade e registros"}, Perguntas: []perguntaPlano{
		{
			ID: "registros", Titulo: "Registros que guarda", Campo: duploPlano("registros_rastreabilidade"),
			Texto:    "Que *anotações e documentos* você guarda para mostrar de onde vem cada produto?\nEx.: _caderno de campo e notas de compra e de venda_",
			SeNao:    "Não são mantidos registros.",
			Sugestao: sugestaoRegistros,
		},
		{
			ID: "frequencia", Titulo: "Frequência das anotações", Tipo: respostaUma, Campo: "frequencia_registros_anotacoes",
			Texto: "*De quanto em quanto tempo* você anota?",
			Opcoes: []opcaoPlano{
				{"Diário", "Todo dia", []string{"diari", "todo dia", "todos os dias", "todo santo dia"}},
				{"Semanal", "Toda semana", []string{"seman"}},
				{"Quinzenal", "A cada 15 dias", []string{"quinzen", "quinze dias"}},
				{"Mensal", "Todo mês", []string{"mensal", "mes"}},
				{frequenciaOutros, "Outro", []string{"outro"}},
			},
		},
		{ID: "frequencia_outros", Titulo: "Outra frequência", Campo: "frequencia_registros_anotacoes_outros", Quando: marcou("frequencia", frequenciaOutros), Texto: "Quando você costuma anotar?\nEx.: _sempre que colho ou planto_"},
	}},
	{Numero: 16, Chave: "secao_16_sac", Nome: "Reclamações de clientes", Apelidos: []string{"reclamacao", "reclamacoes", "reclamacao de cliente", "reclamacao de clientes", "reclamacoes de cliente", "reclamacoes dos clientes"}, Perguntas: []perguntaPlano{
		{
			ID: "reclamacoes", Titulo: "Como o cliente reclama", Campo: duploPlano("formas_reclamacoes_criticas"),
			Texto: "Se um cliente tem uma *reclamação*, como ele fala com você?\nEx.: _pessoalmente na feira ou pelo WhatsApp_\n(Não precisa mandar o número.)",
			SeNao: "Não há um canal definido para reclamações.",
		},
		{
			ID: "reclamacoes_trata", Titulo: "O que faz com a reclamação", Campo: duploPlano("tratamento_reclamacoes_criticas"),
			Texto: "E o que você *faz* quando recebe uma reclamação?\nEx.: _troco o produto e anoto para não repetir_",
			SeNao: "Não há um procedimento definido para reclamações.",
		},
	}},
}

// ── O que o caderno já conta ────────────────────────────────────────────────

func sugestaoColheita(c supabase.CadernoDoPlano) string {
	if c.Colheitas == 0 {
		return ""
	}
	s := "As colheitas são anotadas no caderno de campo digital (ManejoORG), com data, produto, quantidade e local"
	if c.ColheitasComLote == c.Colheitas {
		s += ", e recebem número de lote"
	}
	return s + "."
}

func sugestaoRegistros(c supabase.CadernoDoPlano) string {
	var tem []string
	for _, t := range []struct {
		n    int
		nome string
	}{{c.Plantios, "plantios"}, {c.Manejos, "manejos"}, {c.Compras, "compras de insumos"}, {c.Colheitas, "colheitas"}, {c.Vendas, "vendas"}} {
		if t.n > 0 {
			tem = append(tem, t.nome)
		}
	}
	if len(tem) == 0 {
		return ""
	}
	return "Caderno de campo digital (ManejoORG), com o registro de " + juntarComE(tem) + "."
}

func dicaCompradores(c supabase.CadernoDoPlano) string {
	if len(c.Compradores) == 0 {
		return ""
	}
	return "📒 No caderno há vendas para: " + strings.Join(c.Compradores, ", ") + "."
}

func juntarComE(itens []string) string {
	if len(itens) < 2 {
		return strings.Join(itens, "")
	}
	return strings.Join(itens[:len(itens)-1], ", ") + " e " + itens[len(itens)-1]
}

// ── Ler e montar os campos ──────────────────────────────────────────────────

// efetiva é a resposta que vale: vazia se a pergunta não se aplica, ou a que
// outra resposta já deu.
func (p perguntaPlano) efetiva(r respostasPlano) string {
	if p.Quando != nil && !p.Quando(r) {
		return ""
	}
	if p.Implicita != nil {
		if v := p.Implicita(r); v != "" {
			return v
		}
	}
	return r[p.ID]
}

func (p perguntaPlano) aplica(r respostasPlano) bool { return p.Quando == nil || p.Quando(r) }

func (s secaoPlano) pergunta(id string) *perguntaPlano {
	for i := range s.Perguntas {
		if s.Perguntas[i].ID == id {
			return &s.Perguntas[i]
		}
	}
	return nil
}

func (s secaoPlano) completa(r respostasPlano) bool {
	for _, p := range s.Perguntas {
		if p.aplica(r) && p.efetiva(r) == "" {
			return false
		}
	}
	return true
}

// lerSecao devolve as respostas gravadas no plano, campo a campo.
func (s secaoPlano) lerSecao(bruto json.RawMessage) respostasPlano {
	r := respostasPlano{}
	var secao map[string]interface{}
	if json.Unmarshal(bruto, &secao) != nil {
		return r
	}
	for _, p := range s.Perguntas {
		if p.Campo == "" {
			continue
		}
		var v interface{} = secao
		for _, chave := range strings.Split(p.Campo, ".") {
			m, _ := v.(map[string]interface{})
			v = m[chave]
		}
		switch x := v.(type) {
		case string:
			r[p.ID] = strings.TrimSpace(x)
		case bool:
			r[p.ID] = map[bool]string{true: "sim", false: "nao"}[x]
		}
	}
	return r
}

// deduzir preenche as perguntas que não têm campo no plano.
func (r respostasPlano) deduzir() {
	if r["nao_organico"] != "" {
		return
	}
	switch r["colheita_nao_organico"] {
	case "":
	case semProducaoNaoOrganica:
		r["nao_organico"], r["colheita_nao_organico"] = "nao", ""
	default:
		r["nao_organico"] = "sim"
	}
}

// campos monta só o que mudou em relação ao que está gravado.
func (s secaoPlano) campos(r, gravadas respostasPlano) map[string]interface{} {
	campos := map[string]interface{}{}
	for _, p := range s.Perguntas {
		nova := p.efetiva(r)
		if p.Campo == "" || nova == gravadas[p.ID] {
			continue
		}
		var valor interface{} = nova
		if p.Tipo == respostaSimNao {
			valor = nil
			if nova != "" {
				valor = nova == "sim"
			}
		}
		pai, filho, aninhado := strings.Cut(p.Campo, ".")
		if !aninhado {
			campos[pai] = valor
			continue
		}
		m, ok := campos[pai].(map[string]interface{})
		if !ok {
			m = map[string]interface{}{}
			campos[pai] = m
		}
		m[filho] = valor
	}
	return campos
}

// mostrar é a resposta como aparece no resumo.
func (p perguntaPlano) mostrar(v string) string {
	switch {
	case v == "":
		return "_sem resposta_"
	case p.Tipo == respostaSimNao:
		return map[string]string{"sim": "Sim", "nao": "Não"}[v]
	case len(p.Opcoes) > 0:
		var nomes []string
		for _, m := range strings.Split(v, "; ") {
			nome := m
			for _, o := range p.Opcoes {
				if o.Valor == m {
					nome = o.Curta
				}
			}
			nomes = append(nomes, nome)
		}
		return strings.Join(nomes, "; ")
	}
	return v
}
