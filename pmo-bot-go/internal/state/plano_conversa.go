package state

// Plano de manejo preenchido pelo WhatsApp, uma pergunta por vez, para a pessoa
// dona do sítio no Brasil (o formulário é o brasileiro). As perguntas estão em
// plano_perguntas.go.
//
// Cada parte só entra no plano depois do SIM no resumo. As respostas da parte
// em andamento ficam num rascunho no banco, porque a memória da conversa expira
// em 45 minutos: dá para parar no meio e continuar outro dia.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

const (
	// StatePlanoMenu: a lista das partes foi enviada.
	StatePlanoMenu = "plano_menu"
	// StatePlanoPergunta: uma pergunta espera resposta.
	StatePlanoPergunta = "plano_pergunta"
	// StatePlanoConfirmando: o resumo da parte espera o SIM.
	StatePlanoConfirmando = "plano_confirmando"

	msgRetomarPlano = "Para continuar o plano de manejo, mande *continuar o plano*."

	// Acima disto é melhor resumir do que cortar o que a pessoa disse.
	maxRespostaPlano = 900
)

func ehEstadoPlano(estado string) bool {
	return estado == StatePlanoMenu || estado == StatePlanoPergunta || estado == StatePlanoConfirmando
}

// Só a mensagem inteira. "plano" sozinho não basta: pode ser o plano de assinatura.
var (
	rePedePlano     = regexp.MustCompile(`^(oi |ola )?(eu )?(quero |vou |vamos |bora |posso |pode |preciso |me ajuda a |me ajude a )?((preencher|fazer|comecar|continuar|retomar|completar|terminar|montar|mudar|ver|abrir) (o |no |com o )?(meu )?plano( de manejo)?|(o |meu )?plano de manejo)( organico)?( (pelo|por|no) (whatsapp|zap))?$`)
	reContinuaPlano = regexp.MustCompile(`\b(continuar|retomar|terminar)\b`)
)

func pedePlano(body string) bool { return rePedePlano.MatchString(respostaCurta(body)) }

// Quem não conhece o comando pede do seu jeito ("preciso de ajuda com os papéis
// do plano"). Aqui vale por trecho, então só fora de uma conversa em andamento.
var (
	reFalaDoPlano   = regexp.MustCompile(`\b(planos? de manejo|plano (organico|da certificacao|de certificacao)|(papel|papeis|papelada|formulario|documento|documentos) do (meu )?(plano|organico))\b`)
	reQuerPreencher = regexp.MustCompile(`\b(ajuda|ajudar|ajude|preench\w*|completar|completo|terminar|termino|comecar|comeco|continuar|continuo|retomar|atualizar|atualizo|atualiza|fazer|faco|montar|monto|escrever|elaborar|falta|faltam|faltando)\b`)
	// Já tem quem atenda: incluir cultura, arquivo, lembrete e registro.
	rePlanoDeOutroTipo = regexp.MustCompile(`\b(inclu\w*|adicion\w*|acrescent\w*|coloca|colocar|bota|botar|poe|tira|tirar|remov\w*|pdf|imprim\w*|baixar|lembr\w*|avis\w*)\b`)
)

const msgOfertaPlano = "📋 Se quiser preencher o seu plano comigo, mande *plano de manejo*. Eu mostro as partes e faço uma pergunta por vez."

func falaDoPlano(body string) bool {
	r := respostaCurta(body)
	return reFalaDoPlano.MatchString(r) && !rePlanoDeOutroTipo.MatchString(r) && !reOutroAssunto.MatchString(r)
}

// querPreencherPlano: a lista das partes é a resposta. "O que é o plano de
// manejo?" só fala do plano: a IA explica, e a oferta vem depois.
func querPreencherPlano(body string) bool {
	return pedePlano(body) || (falaDoPlano(body) && reQuerPreencher.MatchString(respostaCurta(body)))
}

// conversaPlano vai no contexto da FSM.
type conversaPlano struct {
	PmoID int64  `json:"pmo_id"`
	Nome  string `json:"nome"`
	Secao int    `json:"secao"` // posição em secoesPlano
	// Respostas de todas as partes; Gravadas é como estão no plano.
	Respostas respostasPlano             `json:"respostas"`
	Gravadas  respostasPlano             `json:"gravadas"`
	Visto     map[string]json.RawMessage `json:"visto"`
	Puladas   []string                   `json:"puladas,omitempty"`
	Pergunta  string                     `json:"pergunta,omitempty"`
	// Mudando: a pergunta voltou pelo número do resumo.
	Mudando    bool                    `json:"mudando,omitempty"`
	Caderno    supabase.CadernoDoPlano `json:"caderno"`
	Tentativas int                     `json:"tentativas,omitempty"`
}

// rascunhoPlano é o que fica no banco: só o que difere do plano.
type rascunhoPlano struct {
	Secao     int            `json:"secao"`
	Respostas respostasPlano `json:"respostas"`
	Puladas   []string       `json:"puladas,omitempty"`
}

func (c conversaPlano) contexto() map[string]interface{} {
	b, _ := json.Marshal(c)
	return map[string]interface{}{"plano": string(b)}
}

func conversaPlanoDoContexto(ctxFSM map[string]interface{}) (c conversaPlano, ok bool) {
	s, _ := ctxFSM["plano"].(string)
	if json.Unmarshal([]byte(s), &c) != nil || c.PmoID == 0 || c.Secao < 0 || c.Secao >= len(secoesPlano) || c.Respostas == nil {
		return conversaPlano{}, false
	}
	return c, true
}

func (c *conversaPlano) secao() secaoPlano { return secoesPlano[c.Secao] }

// novas são as respostas dadas na conversa e ainda fora do plano. As que outra
// resposta decide não contam: não foram dadas.
func (c *conversaPlano) novas() respostasPlano {
	n := respostasPlano{}
	for _, s := range secoesPlano {
		for id, v := range c.novasDe(s) {
			n[id] = v
		}
	}
	return n
}

func (c *conversaPlano) novasDe(s secaoPlano) respostasPlano {
	n := respostasPlano{}
	for _, p := range s.Perguntas {
		if v := c.Respostas[p.ID]; v != c.Gravadas[p.ID] && (p.Implicita == nil || p.Implicita(c.Respostas) == "") {
			n[p.ID] = v
		}
	}
	return n
}

func (c *conversaPlano) comecada(s secaoPlano) bool { return len(c.novasDe(s)) > 0 }

type fluxoPlano struct {
	phone   string
	profile *supabase.Profile
	sb      *supabase.Client
	llm     LLMClient
	hist    *history.Manager
	enviar  func(string)
}

func (f *fluxoPlano) ir(estado string, c conversaPlano, texto string) {
	f.hist.SetFSMState(f.phone, estado, c.contexto(), nil)
	f.enviar(texto)
}

func planoOK(motivo string) (ProcessResult, bool) {
	return ProcessResult{Success: true, Reason: motivo}, true
}

// ler busca o plano. As respostas do rascunho ficam por cima das gravadas.
func (f *fluxoPlano) ler(ctx context.Context) (conversaPlano, error) {
	p, err := f.sb.PlanoParaConversa(ctx, f.profile.PmoAtivoID, f.profile.ID)
	if err != nil {
		return conversaPlano{}, err
	}
	c := conversaPlano{PmoID: f.profile.PmoAtivoID, Nome: p.Nome, Secao: -1, Visto: p.Secoes, Caderno: p.Caderno,
		Respostas: respostasPlano{}, Gravadas: respostasPlano{}}
	for _, s := range secoesPlano {
		for id, v := range s.lerSecao(p.Secoes[s.Chave]) {
			c.Respostas[id], c.Gravadas[id] = v, v
		}
	}
	c.Respostas.deduzir()
	c.Gravadas["nao_organico"] = c.Respostas["nao_organico"]

	var r rascunhoPlano
	if json.Unmarshal(p.Rascunho, &r) == nil && len(r.Respostas) > 0 && r.Secao >= 0 && r.Secao < len(secoesPlano) {
		for id, v := range r.Respostas {
			c.Respostas[id] = v
		}
		c.Secao, c.Puladas = r.Secao, r.Puladas
	}
	return c, nil
}

// guardar põe o andamento no banco. Se falhar, a conversa segue na memória.
func (f *fluxoPlano) guardar(ctx context.Context, c conversaPlano) bool {
	err := f.sb.GuardarRascunhoDoPlano(ctx, c.PmoID, f.profile.ID, rascunhoPlano{Secao: c.Secao, Respostas: c.novas(), Puladas: c.Puladas})
	if err != nil {
		log.Printf("⚠️ [Plano] Rascunho do plano %d não guardado: %v", c.PmoID, err)
	}
	return err == nil
}

// iniciar atende "plano de manejo" (mostra as partes) e "continuar o plano"
// (vai direto à próxima pergunta).
func (f *fluxoPlano) iniciar(ctx context.Context, body string) ProcessResult {
	c, err := f.ler(ctx)
	if err != nil {
		log.Printf("❌ [Plano] Plano %d não lido: %v", f.profile.PmoAtivoID, err)
		f.enviar("Não consegui abrir o seu plano agora. Pode tentar de novo daqui a alguns minutos?")
		return ProcessResult{Success: false, Reason: "plano_indisponivel"}
	}
	proxima := c.Secao // a do rascunho
	if proxima < 0 {
		proxima = c.incompletaDesde(0)
	}
	if proxima >= 0 && reContinuaPlano.MatchString(respostaCurta(body)) {
		c.Secao = proxima
		r, _ := f.proxima(c, "")
		return r
	}

	var b strings.Builder
	fmt.Fprintf(&b, "📋 *Plano de manejo* · %s\n\nEstas partes a gente preenche por aqui, uma pergunta por vez:\n", c.Nome)
	for i, s := range secoesPlano {
		marca := "⬜"
		if c.comecada(s) {
			marca = "✏️"
		} else if s.completa(c.Respostas) {
			marca = "✅"
		}
		fmt.Fprintf(&b, "\n%s *%d.* %s", marca, i+1, s.Nome)
	}
	if proxima >= 0 {
		c.Secao = proxima
		verbo := "começar"
		if c.comecada(c.secao()) {
			verbo = "continuar"
		}
		fmt.Fprintf(&b, "\n\nResponda *SIM* para %s por *%s*, ou mande o *número* ou o *nome* de outra parte.", verbo, c.secao().Nome)
	} else {
		c.Secao = 0
		b.WriteString("\n\nEstá tudo preenchido! Para ver ou mudar uma parte, mande o *número* ou o *nome*.")
	}
	f.ir(StatePlanoMenu, c, b.String())
	return ProcessResult{Success: true, Reason: "plano_menu"}
}

// incompletaDesde devolve a primeira parte com pergunta sem resposta, ou -1.
func (c *conversaPlano) incompletaDesde(i int) int {
	for ; i < len(secoesPlano); i++ {
		if !secoesPlano[i].completa(c.Respostas) || c.comecada(secoesPlano[i]) {
			return i
		}
	}
	return -1
}

// ── Conduzir ────────────────────────────────────────────────────────────────

// tratar conduz uma mensagem. Devolve false quando ela é de outro assunto: o
// estado já foi limpo (o rascunho fica), e o atendimento normal responde.
func (f *fluxoPlano) tratar(ctx context.Context, estado string, ctxFSM map[string]interface{}, body string) (ProcessResult, bool) {
	c, ok := conversaPlanoDoContexto(ctxFSM)
	if !ok || c.PmoID != f.profile.PmoAtivoID {
		return f.outroAssunto()
	}
	if pedePlano(body) {
		return f.iniciar(ctx, body), true
	}
	resp := respostaCurta(body)
	pulou := pulaPergunta(resp)
	if adiouBR(resp) && !(pulou && estado == StatePlanoPergunta) {
		return f.pausar(ctx, c)
	}

	switch estado {
	case StatePlanoMenu:
		if i := escolheSecao(resp); i >= 0 {
			c.Secao, c.Puladas = i, nil
			return f.proxima(c, "")
		}
		switch {
		case confirmouBR(resp) && c.incompletaDesde(0) >= 0:
			return f.proxima(c, "")
		case negouBR(resp):
			return f.pausar(ctx, c)
		}
		return f.outroAssunto()

	case StatePlanoConfirmando:
		return f.tratarResumo(ctx, c, resp, body)

	case StatePlanoPergunta:
		p := c.secao().pergunta(c.Pergunta)
		if p == nil {
			return f.outroAssunto()
		}
		if pulou {
			if !c.Mudando { // mudando: fica como estava
				c.Puladas = append(c.Puladas, p.ID)
			}
			return f.avancar(ctx, c)
		}
		return f.responder(ctx, c, *p, resp, body)
	}
	return f.outroAssunto()
}

// Na lista das partes, o número (também por extenso, que é como chega o áudio)
// ou o nome. Só a mensagem inteira: "vendi 10 kg" e "ver vendas" são outro assunto.
var (
	reAntesDaParte = regexp.MustCompile(`^(sim )?(eu )?(quero |vamos |vou |pode ser |prefiro |bora )?(comecar |continuar |preencher |mudar |ir |(fazer|ver|abrir) a (parte|secao) )?((para|pra|com|por|pela|pelo|de|da|do|a|o|as|os) )*((parte|secao|numero) )?((de|da|do|das|dos) )?`)
	numerosDaParte = map[string]int{
		"1": 0, "um": 0, "uma": 0, "primeira": 0, "2": 1, "dois": 1, "duas": 1, "segunda": 1, "3": 2, "tres": 2, "terceira": 2,
		"4": 3, "quatro": 3, "quarta": 3, "5": 4, "cinco": 4, "quinta": 4, "ultima": 4,
	}
	reNumeroENome = regexp.MustCompile(`^[1-5] (\D+)$`)
)

// escolheSecao devolve a posição em secoesPlano, ou -1.
func escolheSecao(resp string) int {
	escolha := strings.TrimSuffix(resp[len(reAntesDaParte.FindString(resp)):], " por favor")
	if i, ok := numerosDaParte[strings.TrimSuffix(escolha, " parte")]; ok {
		return i
	}
	if n := reNumeroENome.FindStringSubmatch(escolha); n != nil { // "3 venda"
		escolha = n[1]
	}
	return slices.IndexFunc(secoesPlano, func(s secaoPlano) bool {
		return escolha == respostaCurta(s.Nome) || slices.Contains(s.Apelidos, escolha)
	})
}

func pulaPergunta(resp string) bool {
	switch resp {
	case "pular", "pula", "pule", "nao sei", "passa", "passar", "proxima", "deixa em branco", "pular essa", "pula essa":
		return true
	}
	return false
}

func (f *fluxoPlano) outroAssunto() (ProcessResult, bool) {
	f.hist.ClearFSMState(f.phone)
	return ProcessResult{}, false
}

func (f *fluxoPlano) pausar(ctx context.Context, c conversaPlano) (ProcessResult, bool) {
	texto := "Combinado, paramos por aqui. "
	if len(c.novas()) > 0 {
		if f.guardar(ctx, c) {
			texto = "Combinado! Guardei as suas respostas. "
		} else {
			texto = "Combinado, mas não consegui guardar as últimas respostas. "
		}
	}
	f.hist.ClearFSMState(f.phone)
	f.enviar(texto + msgRetomarPlano)
	return planoOK("plano_pausado")
}

func (f *fluxoPlano) avancar(ctx context.Context, c conversaPlano) (ProcessResult, bool) {
	c.Mudando, c.Tentativas = false, 0
	f.guardar(ctx, c)
	return f.proxima(c, "")
}

// proxima faz a próxima pergunta da parte ou, se não há mais, mostra o resumo.
func (f *fluxoPlano) proxima(c conversaPlano, abertura string) (ProcessResult, bool) {
	s := c.secao()
	primeira := c.Pergunta == "" || s.pergunta(c.Pergunta) == nil
	for _, p := range s.Perguntas {
		if p.aplica(c.Respostas) && p.efetiva(c.Respostas) == "" && !slices.Contains(c.Puladas, p.ID) {
			if primeira {
				abertura += fmt.Sprintf("📋 *%s*\n_PULAR deixa sem resposta. DEPOIS para, e continuamos outro dia._\n\n", s.Nome)
			}
			c.Pergunta = p.ID
			f.ir(StatePlanoPergunta, c, abertura+p.perguntar(c.Caderno, ""))
			return planoOK("plano_pergunta")
		}
	}
	f.ir(StatePlanoConfirmando, c, abertura+c.resumo())
	return planoOK("plano_aguardando_sim")
}

// perguntar monta a pergunta. atual é a resposta de hoje, quando a pessoa pediu
// para mudar.
func (p perguntaPlano) perguntar(caderno supabase.CadernoDoPlano, atual string) string {
	var b strings.Builder
	b.WriteString(p.Texto)
	for i, o := range p.Opcoes {
		fmt.Fprintf(&b, "\n*%d.* %s", i+1, o.Curta)
	}
	if p.Dica != nil {
		if d := p.Dica(caderno); d != "" {
			b.WriteString("\n\n" + d)
		}
	}
	switch p.Tipo {
	case respostaSimNao:
		b.WriteString("\n\nResponda *SIM* ou *NÃO*.")
	case respostaVarias:
		b.WriteString("\n\nMande os números. Ex.: *1 e 3*")
	case respostaUma:
		b.WriteString("\n\nMande o número.")
	}
	if atual != "" {
		b.WriteString("\n\nHoje está: _" + p.mostrar(atual) + "_\nPara deixar assim, responda *PULAR*.")
	} else if p.Sugestao != nil {
		if s := p.Sugestao(caderno); s != "" {
			b.WriteString("\n\n📒 Pelo seu caderno, posso escrever:\n_" + s + "_\n\nResponda *SIM* para usar, ou conte do seu jeito.")
		}
	}
	return b.String()
}

func (c *conversaPlano) resumo() string {
	s := c.secao()
	var b strings.Builder
	fmt.Fprintf(&b, "📋 *%s* — confira:\n", s.Nome)
	for i, p := range s.numeradas(c.Respostas) {
		fmt.Fprintf(&b, "\n*%d. %s:* %s", i+1, p.Titulo, p.mostrar(p.efetiva(c.Respostas)))
	}
	if len(s.campos(c.Respostas, c.Gravadas)) > 0 {
		b.WriteString("\n\nPosso salvar no plano? Responda *SIM*, ou mande o *número* do que quer mudar.")
	} else {
		b.WriteString("\n\nPara mudar uma resposta, mande o *número*. Se está tudo certo, responda *SIM*.")
	}
	return b.String()
}

// numeradas são as perguntas do resumo, na ordem dos números. A que outra
// resposta decidiu fica de fora: muda-se a outra.
func (s secaoPlano) numeradas(r respostasPlano) (ps []perguntaPlano) {
	for _, p := range s.Perguntas {
		if p.aplica(r) && (p.Implicita == nil || p.Implicita(r) == "") {
			ps = append(ps, p)
		}
	}
	return ps
}

func (f *fluxoPlano) tratarResumo(ctx context.Context, c conversaPlano, resp, body string) (ProcessResult, bool) {
	ps := c.secao().numeradas(c.Respostas)
	if n, err := strconv.Atoi(strings.TrimPrefix(resp, "numero ")); err == nil && n >= 1 && n <= len(ps) {
		p := ps[n-1]
		c.Pergunta, c.Mudando, c.Tentativas = p.ID, true, 0
		c.Puladas = slices.DeleteFunc(c.Puladas, func(id string) bool { return id == p.ID })
		if c.Respostas[p.ID] == "" {
			c.Mudando = false
		}
		f.ir(StatePlanoPergunta, c, p.perguntar(c.Caderno, c.Respostas[p.ID]))
		return planoOK("plano_mudar_resposta")
	}
	switch {
	case confirmouBR(resp) || resp == "salvar" || resp == "pode salvar" || resp == "sim pode salvar":
		return f.salvar(ctx, c)
	case negouBR(resp):
		f.ir(StatePlanoConfirmando, c, "Sem problema, nada foi salvo. Mande o *número* da resposta que quer mudar, ou *DEPOIS* para parar.")
		return planoOK("plano_corrigir")
	}
	if pareceOutroAssunto(body) || c.Tentativas > 0 {
		return f.outroAssunto()
	}
	c.Tentativas++
	f.ir(StatePlanoConfirmando, c, "Responda *SIM* para salvar, o *número* da resposta que quer mudar, ou *DEPOIS* para parar.")
	return ProcessResult{Success: false, Reason: "plano_resumo_nao_entendido"}, true
}

func (f *fluxoPlano) salvar(ctx context.Context, c conversaPlano) (ProcessResult, bool) {
	s := c.secao()
	abertura := ""
	if campos := s.campos(c.Respostas, c.Gravadas); len(campos) > 0 {
		err := f.sb.SalvarSecaoDoPlano(ctx, c.PmoID, f.profile.ID, s.Chave, campos, c.Visto[s.Chave])
		if errors.Is(err, supabase.ErrPlanoMudou) {
			return f.planoMudou(ctx, c)
		}
		if err != nil {
			log.Printf("❌ [Plano] Seção %d do plano %d não salva: %v", s.Numero, c.PmoID, err)
			f.enviar("Tive um problema para salvar. Responda *SIM* daqui a pouco para tentar de novo, ou *DEPOIS*.")
			return ProcessResult{Success: false, Reason: "plano_falhou"}, true
		}
		log.Printf("📋 [Plano] Seção %d do plano %d salva pela conversa (%d campos)", s.Numero, c.PmoID, len(campos))
		for _, p := range s.Perguntas {
			c.Respostas[p.ID] = p.efetiva(c.Respostas)
			c.Gravadas[p.ID] = c.Respostas[p.ID]
		}
		// O texto "não se aplica" volta a ser a resposta "não" (ver deduzir).
		if c.Respostas["colheita_nao_organico"] == semProducaoNaoOrganica {
			c.Respostas["colheita_nao_organico"] = ""
		}
		abertura = fmt.Sprintf("✅ *%s* salva no plano.\n\n", s.Nome)
	}

	c.Puladas = nil
	c.Secao = c.incompletaDesde(c.Secao + 1)
	if len(c.novas()) > 0 { // salvar apagou o rascunho, e há outra parte começada
		r := c
		r.Secao = max(c.incompletaDesde(0), 0)
		f.guardar(ctx, r)
	}
	if c.Secao < 0 {
		return f.encerrar(c, abertura)
	}
	c.Pergunta, c.Tentativas = "", 0
	return f.proxima(c, abertura)
}

// planoMudou: o aplicativo gravou por baixo da conversa. Relê e pergunta de
// novo, com as respostas daqui por cima do que há de novo lá.
func (f *fluxoPlano) planoMudou(ctx context.Context, c conversaPlano) (ProcessResult, bool) {
	novo, err := f.ler(ctx)
	if err != nil {
		log.Printf("❌ [Plano] Plano %d não relido: %v", c.PmoID, err)
		f.enviar("Tive um problema para salvar. Responda *SIM* daqui a pouco para tentar de novo, ou *DEPOIS*.")
		return ProcessResult{Success: false, Reason: "plano_falhou"}, true
	}
	for id, v := range c.novas() {
		novo.Respostas[id] = v
	}
	novo.Secao, novo.Puladas = c.Secao, c.Puladas
	f.ir(StatePlanoConfirmando, novo, "O plano foi mudado no aplicativo enquanto a gente conversava, então ainda não salvei.\n\n"+novo.resumo())
	return planoOK("plano_mudou_no_app")
}

func (f *fluxoPlano) encerrar(c conversaPlano, abertura string) (ProcessResult, bool) {
	f.hist.ClearFSMState(f.phone)
	var faltam []string
	for _, s := range secoesPlano {
		if !s.completa(c.Respostas) || c.comecada(s) {
			faltam = append(faltam, s.Nome)
		}
	}
	texto := abertura + "🎉 As partes que dá para fazer por aqui estão prontas!"
	if len(faltam) > 0 {
		texto = abertura + "Chegamos ao fim. Ainda há pergunta sem resposta em: *" + strings.Join(faltam, "*, *") + "*. " + msgRetomarPlano
	}
	texto += "\n\nO resto do plano (dados da propriedade, mapa e documentos) você preenche no aplicativo, e lá também dá para imprimir. Se o plano já estiver aberto lá, feche e abra de novo para ver estas respostas."
	if url := enderecoDeEntrada(f.sb, f.profile.ID); url != "" {
		texto += "\n\nEste link vale 10 minutos e já abre na sua conta:\n🔗 " + url + "&next=/dashboard"
	}
	f.enviar(texto)
	return planoOK("plano_fim")
}

// ── Entender a resposta ─────────────────────────────────────────────────────

func (f *fluxoPlano) naoEntendi(ctx context.Context, c conversaPlano, p perguntaPlano, motivo string) (ProcessResult, bool) {
	c.Tentativas++
	if c.Tentativas >= 3 {
		return f.pausar(ctx, c)
	}
	f.ir(StatePlanoPergunta, c, motivo+"\n\n"+p.perguntar(c.Caderno, "")+"\n\nSe preferir, responda *PULAR*.")
	return ProcessResult{Success: false, Reason: "plano_nao_entendido"}, true
}

func (f *fluxoPlano) responder(ctx context.Context, c conversaPlano, p perguntaPlano, resp, body string) (ProcessResult, bool) {
	outro := pareceOutroAssunto(body)

	switch p.Tipo {
	case respostaSimNao:
		if v, resto := simOuNao(resp); v != "" && !outro {
			c.Respostas[p.ID] = v
			// "Sim, faço geleia de morango" já responde a pergunta seguinte.
			if prox := c.detalheDe(p); v == "sim" && prox != nil && len(strings.Fields(resto)) >= 2 {
				if texto, responde := f.interpretar(ctx, *prox, body); responde && texto != "" {
					c.Respostas[prox.ID] = primeiraMaiuscula(reSimNoInicio.ReplaceAllString(texto, ""))
				}
			}
			return f.avancar(ctx, c)
		}
	case respostaVarias, respostaUma:
		if v := p.lerOpcoes(resp); v != "" && !outro {
			c.Respostas[p.ID] = v
			return f.avancar(ctx, c)
		}
	default:
		if confirmouBR(resp) {
			if s := p.sugestao(c); s != "" {
				c.Respostas[p.ID] = s
				return f.avancar(ctx, c)
			}
			return f.naoEntendi(ctx, c, p, "Me conta um pouco mais:")
		}
		if soNao(resp) {
			switch {
			case p.sugestao(c) != "":
				f.ir(StatePlanoPergunta, c, "Sem problema. Então me conta do seu jeito, ou responda *PULAR*:\n\n"+p.Texto)
				return planoOK("plano_sugestao_recusada")
			case p.SeNao != "":
				c.Respostas[p.ID] = p.SeNao
				return f.avancar(ctx, c)
			}
			return f.naoEntendi(ctx, c, p, "Me conta um pouco mais:")
		}
		if len([]rune(body)) > maxRespostaPlano {
			return f.naoEntendi(ctx, c, p, "Ficou comprido para o plano. Pode me contar mais curto?")
		}
	}

	texto, responde := f.interpretar(ctx, p, body)
	if !responde {
		return f.outroAssunto()
	}
	if p.Tipo != respostaTexto || texto == "" {
		return f.naoEntendi(ctx, c, p, "Não entendi.")
	}
	c.Respostas[p.ID] = texto
	return f.avancar(ctx, c)
}

var reSimNoInicio = regexp.MustCompile(`(?i)^sim[,.! ]+`)

// sugestao só vale para a pergunta feita pela primeira vez: ao mudar uma
// resposta, a sugestão não apareceu na tela.
func (p perguntaPlano) sugestao(c conversaPlano) string {
	if p.Sugestao == nil || c.Mudando {
		return ""
	}
	return p.Sugestao(c.Caderno)
}

// detalheDe é a pergunta de texto que o SIM desta abre.
func (c *conversaPlano) detalheDe(p perguntaPlano) *perguntaPlano {
	s := c.secao()
	for i := range s.Perguntas {
		if s.Perguntas[i].ID == p.ID && i+1 < len(s.Perguntas) {
			if prox := &s.Perguntas[i+1]; prox.Tipo == respostaTexto && prox.Quando != nil && prox.aplica(c.Respostas) && prox.efetiva(c.Respostas) == "" {
				return prox
			}
		}
	}
	return nil
}

func soNao(resp string) bool {
	switch resp {
	case "nao", "n", "nenhum", "nenhuma", "nada", "nao faco", "nao tenho", "nao tem", "nao uso", "nao vendo", "nao ha", "nao nenhum":
		return true
	}
	return false
}

// simOuNao lê também "sim, faço queijo" e "não, vendo tudo fresco".
func simOuNao(resp string) (valor, resto string) {
	if confirmouBR(resp) {
		return "sim", ""
	}
	if negouBR(resp) || soNao(resp) {
		return "nao", ""
	}
	primeira, resto, _ := strings.Cut(resp, " ")
	switch primeira {
	case "sim", "tenho", "faco", "tem", "uso", "levam", "leva", "produzo", "transformo":
		return "sim", resto
	case "nao":
		if strings.HasPrefix(resto, "entend") || strings.HasPrefix(resto, "sei") {
			return "", ""
		}
		return "nao", resto
	}
	return "", ""
}

var numeroFalado = map[string]int{"um": 1, "uma": 1, "dois": 2, "duas": 2, "tres": 3, "quatro": 4, "cinco": 5, "seis": 6, "sete": 7}

// lerOpcoes aceita os números ("1 e 3", "um e três") ou as palavras ("na feira
// e na cooperativa"). Vazio: não entendeu.
func (p perguntaPlano) lerOpcoes(resp string) string {
	escolhidas := map[int]bool{}
	soNumeros := true
	for _, t := range strings.Fields(resp) {
		switch t {
		case "e", "a", "o", "as", "os", "numero", "numeros", "opcao", "opcoes":
			continue
		}
		n, err := strconv.Atoi(t)
		if err != nil {
			n = numeroFalado[t]
		}
		if n < 1 || n > len(p.Opcoes) {
			soNumeros = false
			break
		}
		escolhidas[n-1] = true
	}
	if !soNumeros {
		escolhidas = map[int]bool{}
		for i, o := range p.Opcoes {
			for _, chave := range o.Chaves {
				if regexp.MustCompile(`\b` + regexp.QuoteMeta(chave)).MatchString(resp) {
					escolhidas[i] = true
				}
			}
		}
		if strings.Contains(" "+resp+" ", " nao ") {
			return "" // "não vendo na feira" não marca a feira
		}
	}
	if len(escolhidas) == 0 || (p.Tipo == respostaUma && len(escolhidas) != 1) {
		return ""
	}
	var valores []string
	for i, o := range p.Opcoes {
		if escolhidas[i] {
			valores = append(valores, o.Valor)
		}
	}
	return strings.Join(valores, "; ")
}

// "Vendi 10 kg na feira" é um registro; "vendo na feira" é resposta. Na dúvida,
// quem decide é a IA: perder um registro é pior do que perguntar de novo.
var reOutroAssunto = regexp.MustCompile(`\b(plantei|semeei|transplantei|colhi|colhemos|vendi|vendemos|comprei|compramos|apliquei|aplicamos|adubei|pulverizei|capinei|reguei|gastei|paguei|recebi|anota ai|registra|cancela o|me lembra|lembrar de|bom dia|boa tarde|boa noite)\b`)

func pareceOutroAssunto(body string) bool {
	return strings.Contains(body, "?") || reOutroAssunto.MatchString(respostaCurta(body))
}

type extracaoPlano struct {
	Responde bool   `json:"responde" jsonschema:"required,description=true se a mensagem responde à pergunta do plano; false se for pergunta, cumprimento, registro de atividade feita ou outro assunto"`
	Texto    string `json:"texto,omitempty" jsonschema:"description=A resposta com as palavras da pessoa, sem vícios de fala. Nada que ela não disse."`
}

const promptPlano = `Você lê a resposta de um produtor rural brasileiro no WhatsApp, digitada ou transcrita de áudio. O assistente está preenchendo o plano de manejo orgânico e perguntou:

%s

Se a mensagem responde à pergunta, responde=true e texto é a resposta pronta para o documento: as palavras da pessoa, sem repetições nem vícios de fala ("então", "né", "é..."), com pontuação. Não acrescente, não melhore e não interprete: é um documento de certificação. Se a pessoa disse que não faz algo, mantenha o "não".
Se a mensagem for pergunta, cumprimento, pedido, registro de algo que ela acabou de fazer (plantei, colhi, comprei, vendi) ou outro assunto, responde=false e texto vazio.`

var reOcultado = regexp.MustCompile(`\s*\[[^\]]* ocultado\]`)

// interpretar limpa a resposta falada. responde=false: é outro assunto. Sem IA,
// ou se ela puser algo que a pessoa não disse, vale o texto como chegou.
func (f *fluxoPlano) interpretar(ctx context.Context, p perguntaPlano, body string) (texto string, responde bool) {
	bruto := strings.TrimSpace(reOcultado.ReplaceAllString(body, ""))
	if bruto == "" {
		return "", true
	}
	if f.llm != nil {
		e, err := extrairEstruturado[extracaoPlano](ctx, f.llm, "resposta_plano", fmt.Sprintf(promptPlano, p.Texto), bruto)
		if err == nil {
			if !e.Responde {
				return "", false
			}
			if limpo := strings.TrimSpace(e.Texto); limpo != "" && fielAoQueDisse(bruto, limpo) {
				return primeiraMaiuscula(limpo), true
			}
			return primeiraMaiuscula(bruto), true
		}
		log.Printf("⚠️ [Plano] Resposta de %s não interpretada: %v", f.phone, err)
	}
	if pareceOutroAssunto(body) {
		return "", false
	}
	return primeiraMaiuscula(bruto), true
}

// fielAoQueDisse recusa a limpeza que trouxe palavra ou número novo, ou que
// perdeu (ou criou) um "não".
func fielAoQueDisse(dito, limpo string) bool {
	raiz := func(s string) string {
		if r := []rune(s); len(r) > 4 {
			return string(r[:4])
		}
		return s
	}
	disse := map[string]bool{}
	for _, t := range strings.Fields(respostaCurta(dito)) {
		disse[raiz(t)] = true
	}
	limpoCurto := strings.Fields(respostaCurta(limpo))
	for _, t := range limpoCurto {
		temNumero := strings.ContainsAny(t, "0123456789")
		if (len(t) >= 4 || temNumero) && !disse[raiz(t)] && !palavraDeLigacao[t] {
			return false
		}
	}
	for _, negacao := range []string{"nao", "nunca", "sem", "nem"} {
		if disse[negacao] != slices.Contains(limpoCurto, negacao) {
			return false
		}
	}
	return true
}

var palavraDeLigacao = map[string]bool{"para": true, "pelo": true, "pela": true, "como": true, "tambem": true, "numa": true, "esta": true}
