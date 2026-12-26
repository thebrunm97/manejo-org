package state

// Cadastro guiado do sítio logo depois do registo, para produtores do Brasil.
//
// Antes, o cadastro terminava com um link para o mapa, e quem só usa o WhatsApp
// não descobria que podia cadastrar as áreas falando. É o equivalente ao passo
// da machamba em Moçambique (onboarding_machamba_mz.go), com mais etapas:
// município e nome do sítio, áreas e canteiros, e o ponto no mapa (opcional).
//
// Nada é gravado sem SIM. E o fluxo nunca prende o produtor: DEPOIS encerra,
// outro assunto segue para o atendimento normal, e duas respostas não
// entendidas na mesma etapa encerram sem gravar. Para retomar, ele manda
// "cadastrar meu sítio"; o que já foi gravado não é perguntado de novo.

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

const (
	// StateAguardandoSitioBR: o bot pediu o município e o nome do sítio.
	StateAguardandoSitioBR = "aguardando_sitio_br"
	// StateConfirmandoSitioBR: o resumo do sítio espera o SIM.
	StateConfirmandoSitioBR = "confirmando_sitio_br"
	// StateAguardandoAreasBR: o bot pediu as áreas de plantio.
	StateAguardandoAreasBR = "aguardando_areas_br"
	// StateConfirmandoAreasBR: o resumo das áreas espera o SIM.
	StateConfirmandoAreasBR = "confirmando_areas_br"
	// StateAguardandoPontoBR: o bot pediu o pino do WhatsApp (opcional).
	StateAguardandoPontoBR = "aguardando_ponto_br"
	// StateConfirmandoPontoBR: o pino recebido espera o SIM.
	StateConfirmandoPontoBR = "confirmando_ponto_br"
)

const (
	msgPedirSitioBR = "Agora me conta onde você produz: qual é o *município* e o *nome do sítio*? Ex.: *Uberlândia, Sítio Boa Vista*\n\nPode ser por texto ou áudio. Se preferir fazer isso depois, responda *DEPOIS*."

	msgPedirAreasBR = "Agora as suas *áreas de plantio*: quais são, o tamanho aproximado e quantos canteiros tem em cada uma. Ex.: *horta 1 com 10 canteiros e o pomar de meio hectare*\n\nPode ser por áudio. Se preferir fazer isso depois, responda *DEPOIS*."

	msgPedirPontoBR = "📍 Quer marcar onde fica o sítio? Estando lá, toque no clipe 📎, em *Localização*, e envie a localização atual. Assim o mapa já abre no lugar certo.\n\nSe não quiser, responda *NÃO*."

	msgRetomarBR = "Para continuar o cadastro do sítio, é só mandar *cadastrar meu sítio*."

	// Acima disto é mais provável um número mal entendido do que uma área real.
	maxCanteirosPorArea = 300
	maxAreasPorVez      = 20
)

// cadastroSitio é o que já se sabe do sítio; vai no contexto da FSM.
type cadastroSitio struct {
	Sitio         string          `json:"sitio,omitempty"`
	Municipio     string          `json:"municipio,omitempty"`
	UF            string          `json:"uf,omitempty"`
	PropriedadeID int64           `json:"propriedade_id,omitempty"`
	PmoID         int64           `json:"pmo_id,omitempty"`
	Areas         []areaInformada `json:"areas,omitempty"`
	Latitude      float64         `json:"latitude,omitempty"`
	Longitude     float64         `json:"longitude,omitempty"`
	Tentativas    int             `json:"tentativas,omitempty"`
}

func (c cadastroSitio) contexto() map[string]interface{} {
	b, _ := json.Marshal(c)
	return map[string]interface{}{"cadastro_sitio": string(b)}
}

func cadastroSitioDoContexto(ctxFSM map[string]interface{}) (c cadastroSitio) {
	if s, ok := ctxFSM["cadastro_sitio"].(string); ok {
		_ = json.Unmarshal([]byte(s), &c)
	}
	return c
}

// EsperaPontoBR diz se o produtor está na etapa do pino. O webhook recusa
// localizações em qualquer outro momento.
func EsperaPontoBR(historyManager *history.Manager, phone string) bool {
	if historyManager == nil {
		return false
	}
	st, _, _ := historyManager.GetFSMState(phone)
	return st == StateAguardandoPontoBR || st == StateConfirmandoPontoBR
}

// TextoDoPonto põe o pino no formato em que ele atravessa a fila como texto.
// Com 6 casas (10 cm), o filtro de dados pessoais não o confunde com telefone.
func TextoDoPonto(p ports.Ponto) string {
	return fmt.Sprintf("📍 %.6f, %.6f", p.Latitude, p.Longitude)
}

var rePonto = regexp.MustCompile(`📍 (-?\d{1,2}\.\d{6}), (-?\d{1,3}\.\d{6})`)

func pontoDoTexto(texto string) (lat, long float64, ok bool) {
	m := rePonto.FindStringSubmatch(texto)
	if m == nil {
		return 0, 0, false
	}
	lat, _ = strconv.ParseFloat(m[1], 64)
	long, _ = strconv.ParseFloat(m[2], 64)
	return lat, long, true
}

// respostaCurta tira acento, pontuação e caixa: a transcrição de um "sim"
// falado chega como "Sim.", e a de "agora não", como "Agora não!".
func respostaCurta(texto string) string {
	limpo := strings.Map(func(r rune) rune {
		if unicode.IsPunct(r) {
			return ' '
		}
		return r
	}, utils.Normalize(texto))
	return strings.Join(strings.Fields(limpo), " ")
}

// As respostas valem pela mensagem inteira, nunca por trecho (ver ehConfirmacao).
func confirmouBR(r string) bool {
	switch r {
	case "sim sim", "pode sim", "sim pode", "pode criar", "pode cadastrar", "sim pode criar", "sim pode cadastrar",
		"isso mesmo", "sim isso mesmo", "e isso", "e isso mesmo", "ta certo", "esta certo", "sim ta certo", "sim esta certo", "👍":
		return true
	}
	return ehConfirmacao(r)
}

func negouBR(r string) bool {
	switch r {
	case "nao ta certo", "nao esta certo", "ta errado", "esta errado", "nao ta errado", "nao esta errado", "nao e isso":
		return true
	}
	return ehNegacao(r)
}

func adiouBR(r string) bool {
	switch r {
	case "depois", "pular", "cancelar", "cancela", "agora nao", "nao agora", "deixa para depois", "deixa pra depois",
		"depois eu faco", "faco depois", "mais tarde", "prefiro depois":
		return true
	}
	return false
}

var rePedeCadastroBR = regexp.MustCompile(`^(quero |vou |continuar o )?(cadastrar|cadastro|registrar) (d?[oae]s? )?(d?[oae]s? )?(meus? |minhas? )?(sitio|propriedade|fazenda|chacara|areas?)( de plantio)?$`)

// pedeCadastroBR reconhece o pedido de começar ou retomar. Só a mensagem
// inteira: "cadastrar área de 2 hectares no fundo" já traz os dados e vai para
// a IA, que tem ferramenta para isso.
func pedeCadastroBR(body string) bool { return rePedeCadastroBR.MatchString(respostaCurta(body)) }

func ehEstadoSitioBR(estado string) bool {
	switch estado {
	case StateAguardandoSitioBR, StateConfirmandoSitioBR, StateAguardandoAreasBR,
		StateConfirmandoAreasBR, StateAguardandoPontoBR, StateConfirmandoPontoBR:
		return true
	}
	return false
}

// fluxoSitioBR reúne o que as etapas usam.
type fluxoSitioBR struct {
	phone      string
	profile    *supabase.Profile
	sb         *supabase.Client
	llm        LLMClient
	hist       *history.Manager
	municipios baseMunicipios
	enviar     func(string)
}

func (f *fluxoSitioBR) ir(estado string, c cadastroSitio, texto string) {
	f.hist.SetFSMState(f.phone, estado, c.contexto(), nil)
	f.enviar(texto)
}

// encerrar manda o exemplo do que fazer a seguir e o link do mapa.
func (f *fluxoSitioBR) encerrar(c cadastroSitio, abertura string) {
	f.hist.ClearFSMState(f.phone)
	f.enviar(abertura + "\n\n" + f.despedida(c))
}

func (f *fluxoSitioBR) despedida(c cadastroSitio) string {
	onde := ""
	if len(c.Areas) > 0 {
		onde = " na " + c.Areas[0].Nome
		if !strings.HasPrefix(utils.Normalize(c.Areas[0].Nome), "horta") {
			onde = " em " + c.Areas[0].Nome
		}
	}
	return "Agora é só mandar um áudio contando o que plantou, colheu, aplicou ou vendeu. Ex.: *plantei 200 mudas de alface" + onde + "*" +
		linkDoMapa(f.sb, f.profile.ID)
}

// enderecoDeEntrada gera o endereço que abre o painel já na conta do produtor. O
// token vale 10 minutos, por isso o link só vai no fim. Vazio se falhou.
func enderecoDeEntrada(sbClient *supabase.Client, userID string) string {
	token, err := sbClient.GenerateOpaqueToken(userID)
	if err != nil {
		log.Printf("⚠️ [Onboarding] Falha ao gerar Opaque Token para %s: %v", userID, err)
		return ""
	}
	baseURL := os.Getenv("FRONTEND_URL")
	if baseURL == "" {
		baseURL = "http://localhost:5173"
	}
	return fmt.Sprintf("%s/auth/callback?code=%s", baseURL, token)
}

func linkDoMapa(sbClient *supabase.Client, userID string) string {
	url := enderecoDeEntrada(sbClient, userID)
	if url == "" {
		return ""
	}
	return "\n\nPara desenhar as áreas no mapa, use este link nos próximos 10 minutos. Ele já abre na sua conta:\n🔗 " + url
}

// iniciar escolhe a primeira etapa: quem já tem propriedade vai direto às
// áreas. Devolve false quando há várias e nenhuma está selecionada (o menu de
// seleção resolve) ou quando a consulta falhou.
func (f *fluxoSitioBR) iniciar(abertura, sitio string) bool {
	if c, tem, err := f.propriedadeAtual(); err != nil {
		log.Printf("⚠️ [Onboarding BR] Propriedades de %s não consultadas: %v", f.phone, err)
		return false
	} else if tem {
		if c.PropriedadeID == 0 {
			return false
		}
		f.ir(StateAguardandoAreasBR, c, abertura+msgPedirAreasBR)
		return true
	}
	c := cadastroSitio{Sitio: sitio}
	pergunta := msgPedirSitioBR
	if sitio != "" {
		pergunta = fmt.Sprintf("Em que *município* fica *%s*? Ex.: *Uberlândia, MG*\n\nPode ser por texto ou áudio. Se preferir fazer isso depois, responda *DEPOIS*.", sitio)
	}
	f.ir(StateAguardandoSitioBR, c, abertura+pergunta)
	return true
}

// propriedadeAtual devolve a propriedade em que criar as áreas. tem=true com
// PropriedadeID zero: há propriedades, mas nenhuma selecionada.
func (f *fluxoSitioBR) propriedadeAtual() (c cadastroSitio, tem bool, err error) {
	c.PropriedadeID, c.PmoID = f.profile.PropriedadeAtivaID, f.profile.PmoAtivoID
	if c.PropriedadeID == 0 {
		props, err := f.sb.GetPropriedadesDoUsuario(f.profile.ID)
		if err != nil || len(props) == 0 {
			return cadastroSitio{}, false, err
		}
		if len(props) > 1 {
			return cadastroSitio{}, true, nil
		}
		c.PropriedadeID, c.PmoID = props[0].PropriedadeID, props[0].ID
	}
	if loc, errLoc := f.sb.GetPropriedadeLocalizacao(c.PropriedadeID); errLoc == nil {
		c.Sitio, c.Municipio, c.UF = loc.Nome, loc.Cidade, loc.UF
	}
	return c, true, nil
}

// tratar conduz uma mensagem. Devolve false quando ela é de outro assunto: o
// estado já foi limpo, e o atendimento normal responde.
func (f *fluxoSitioBR) tratar(ctx context.Context, estado string, c cadastroSitio, body string) (ProcessResult, bool) {
	resp := respostaCurta(body)
	if adiouBR(resp) {
		abertura := "Combinado! " + msgRetomarBR
		if estado == StateAguardandoPontoBR || estado == StateConfirmandoPontoBR {
			abertura = "Combinado! O sítio e as áreas já estão cadastrados."
		}
		f.encerrar(c, abertura)
		return ProcessResult{Success: true, Reason: "sitio_br_adiado"}, true
	}

	switch estado {
	case StateAguardandoSitioBR:
		return f.receberSitio(ctx, estado, c, body)

	case StateConfirmandoSitioBR:
		switch {
		case confirmouBR(resp):
			return f.criarSitio(ctx, c), true
		case negouBR(resp):
			f.ir(StateAguardandoSitioBR, cadastroSitio{}, "Sem problema! Me manda de novo o *município* e o *nome do sítio*. Ex.: *Uberlândia, Sítio Boa Vista*")
			return ProcessResult{Success: true, Reason: "sitio_br_corrigir"}, true
		}
		return f.receberSitio(ctx, estado, c, body)

	case StateAguardandoAreasBR:
		return f.receberAreas(ctx, estado, c, body)

	case StateConfirmandoAreasBR:
		switch {
		case confirmouBR(resp):
			return f.criarAreas(c), true
		case negouBR(resp):
			c.Areas, c.Tentativas = nil, 0
			f.ir(StateAguardandoAreasBR, c, "Sem problema! Me conta as áreas de novo, com o tamanho e os canteiros de cada uma. Ex.: *horta 1 com 10 canteiros e o pomar de meio hectare*")
			return ProcessResult{Success: true, Reason: "areas_br_corrigir"}, true
		}
		return f.receberAreas(ctx, estado, c, body)

	case StateAguardandoPontoBR, StateConfirmandoPontoBR:
		return f.tratarPonto(ctx, estado, c, body, resp)
	}
	return ProcessResult{}, false
}

// naoEntendi repete a pergunta uma vez; na segunda, encerra.
func (f *fluxoSitioBR) naoEntendi(estado string, c cadastroSitio, texto, motivo string) (ProcessResult, bool) {
	c.Tentativas++
	if c.Tentativas >= 2 {
		f.encerrar(c, "Não consegui entender, sem problema: fazemos isso depois. "+msgRetomarBR)
		return ProcessResult{Success: false, Reason: motivo + "_desistiu"}, true
	}
	f.ir(estado, c, texto)
	return ProcessResult{Success: false, Reason: motivo}, true
}

func (f *fluxoSitioBR) outroAssunto() (ProcessResult, bool) {
	f.hist.ClearFSMState(f.phone)
	return ProcessResult{}, false
}

// ── Etapa 1: município e nome do sítio ──────────────────────────────────────

func (f *fluxoSitioBR) receberSitio(ctx context.Context, estado string, c cadastroSitio, body string) (ProcessResult, bool) {
	novo, outro := f.interpretarSitio(ctx, c, estado, body)
	if outro {
		return f.outroAssunto()
	}
	if novo == (dadosSitio{}) {
		return f.naoEntendi(estado, c, "Não entendi. Me diga o *município* e o *nome do sítio*, separados por vírgula. Ex.: *Uberlândia, Sítio Boa Vista*", "sitio_br_nao_entendido")
	}

	jaPediuEstado := c.Municipio != "" && c.UF == ""
	if novo.Sitio != "" {
		c.Sitio = primeiraMaiuscula(novo.Sitio)
	}
	if novo.Municipio != "" {
		c.Municipio, c.UF = novo.Municipio, novo.UF
	} else if novo.UF != "" {
		c.UF = novo.UF
	}

	if c.Municipio == "" {
		c.Tentativas = 0
		f.ir(StateAguardandoSitioBR, c, fmt.Sprintf("Em que *município* fica *%s*? Ex.: *Uberlândia, MG*", c.Sitio))
		return ProcessResult{Success: true, Reason: "sitio_br_falta_municipio"}, true
	}

	nome, uf, problema := conferirMunicipio(ctx, f.municipios, c.Municipio, c.UF)
	if problema != "" {
		informado := c.Municipio
		if nome == "" {
			c.Municipio = "" // não existe: pergunta de novo
		}
		if nome != "" && c.UF == "" && !jaPediuEstado {
			// Só falta o estado: é mais uma pergunta, não uma resposta errada.
			c.Tentativas = 0
			f.ir(StateAguardandoSitioBR, c, problema)
			return ProcessResult{Success: true, Reason: "sitio_br_falta_estado"}, true
		}
		c.UF = ""
		log.Printf("🏡 [Onboarding BR] Município não resolvido para %s: %q", f.phone, informado)
		return f.naoEntendi(StateAguardandoSitioBR, c, problema, "sitio_br_municipio")
	}
	c.Municipio, c.UF, c.Tentativas = nome, uf, 0

	if c.Sitio == "" {
		f.ir(StateAguardandoSitioBR, c, fmt.Sprintf("Anotei *%s, %s*. E como se chama o *sítio*? Se não tiver nome, responda *SEM NOME*.", c.Municipio, c.UF))
		return ProcessResult{Success: true, Reason: "sitio_br_falta_nome"}, true
	}

	f.ir(StateConfirmandoSitioBR, c, fmt.Sprintf(
		"Confere para mim:\n\n🏡 *Sítio:* %s\n📍 *Município:* %s, %s\n🌱 *Produção:* orgânica\n\nPosso cadastrar? Responda *SIM* ou *NÃO*.",
		c.Sitio, c.Municipio, c.UF))
	return ProcessResult{Success: true, Reason: "sitio_br_aguardando_sim"}, true
}

func (f *fluxoSitioBR) criarSitio(ctx context.Context, c cadastroSitio) ProcessResult {
	if c.Sitio == "" || c.Municipio == "" || c.UF == "" {
		f.ir(StateAguardandoSitioBR, cadastroSitio{}, "Desculpa, perdi os dados do sítio. "+msgPedirSitioBR)
		return ProcessResult{Success: false, Reason: "sitio_br_estado_perdido"}
	}

	// Pode ter cadastrado pelo painel enquanto a conversa esperava o SIM.
	if atual, tem, err := f.propriedadeAtual(); err != nil {
		log.Printf("❌ [Onboarding BR] Propriedades de %s não consultadas: %v", f.phone, err)
		f.enviar("Tive um problema para salvar o sítio. Responda *SIM* daqui a pouco para tentar de novo, ou *DEPOIS*.")
		return ProcessResult{Success: false, Reason: "sitio_br_falhou"}
	} else if tem {
		if atual.PropriedadeID == 0 {
			f.encerrar(c, "Você já tem propriedades cadastradas. Mande */trocar* para escolher uma.")
			return ProcessResult{Success: true, Reason: "sitio_br_ja_existe"}
		}
		f.ir(StateAguardandoAreasBR, atual, fmt.Sprintf("Você já tem a propriedade *%s* cadastrada, então não criei outra.\n\n%s", atual.Sitio, msgPedirAreasBR))
		return ProcessResult{Success: true, Reason: "sitio_br_ja_existe"}
	}

	propID, pmoID, err := f.sb.CriarPropriedadeComPMO(ctx, f.profile.ID, c.Sitio, 0, c.Municipio, c.UF, "Organico")
	if err != nil {
		log.Printf("❌ [Onboarding BR] Falha ao criar sítio de %s (propriedade=%d): %v", f.phone, propID, err)
		if propID != 0 {
			// A propriedade existe, mas sem plano: repetir criaria outra.
			f.hist.ClearFSMState(f.phone)
			f.enviar("Tive um problema para terminar o cadastro do sítio. Por favor, fale com o suporte.")
			return ProcessResult{Success: false, Reason: "sitio_br_incompleto"}
		}
		f.enviar("Tive um problema para salvar o sítio. Responda *SIM* daqui a pouco para tentar de novo, ou *DEPOIS*.")
		return ProcessResult{Success: false, Reason: "sitio_br_falhou"}
	}
	f.profile.PropriedadeAtivaID, f.profile.PmoAtivoID = propID, pmoID
	c.PropriedadeID, c.PmoID = propID, pmoID
	log.Printf("🏡 [Onboarding BR] Sítio criado: phone=%s prop=%d %s/%s", f.phone, propID, c.Municipio, c.UF)

	f.ir(StateAguardandoAreasBR, c, fmt.Sprintf("✅ *%s* cadastrado!\n\n%s", c.Sitio, msgPedirAreasBR))
	return ProcessResult{Success: true, Reason: "sitio_br_criado"}
}

// ── Etapa 2: áreas e canteiros ──────────────────────────────────────────────

func (f *fluxoSitioBR) receberAreas(ctx context.Context, estado string, c cadastroSitio, body string) (ProcessResult, bool) {
	areas, outro, err := f.interpretarAreas(ctx, c, body)
	if outro {
		return f.outroAssunto()
	}
	if err != nil || len(areas) == 0 {
		if err != nil {
			log.Printf("⚠️ [Onboarding BR] Áreas de %s não extraídas: %v", f.phone, err)
		}
		return f.naoEntendi(estado, c, "Não entendi as áreas. Me diga o nome, o tamanho e os canteiros de cada uma. Ex.: *horta 1 com 10 canteiros e o pomar de meio hectare*", "areas_br_nao_entendidas")
	}

	areas, repetidas := f.semRepetidas(areas)
	if len(areas) == 0 {
		return f.naoEntendi(StateAguardandoAreasBR, c, fmt.Sprintf("Você já tem cadastrado: *%s*. Tem outra área? Se não tiver, responda *DEPOIS*.", strings.Join(repetidas, ", ")), "areas_br_repetidas")
	}
	if len(c.Areas) == 0 {
		c.Tentativas = 0 // avançou: entendeu a lista, mesmo que falte um detalhe
	}
	c.Areas = areas

	if problema := problemaNasAreas(areas, c.UF); problema != "" {
		return f.naoEntendi(StateAguardandoAreasBR, c, problema, "areas_br_invalidas")
	}

	c.Tentativas = 0
	var b strings.Builder
	fmt.Fprintf(&b, "Confere as áreas de *%s*:\n\n", c.Sitio)
	for _, a := range areas {
		fmt.Fprintf(&b, "• *%s:* %s\n", a.Nome, a.descricao(c.UF))
	}
	if len(repetidas) > 0 {
		fmt.Fprintf(&b, "\nDeixei de fora o que já está cadastrado: %s.\n", strings.Join(repetidas, ", "))
	}
	b.WriteString("\nPosso criar? Responda *SIM* ou *NÃO*. Se algo estiver errado, pode só dizer o que mudar.")
	f.ir(StateConfirmandoAreasBR, c, b.String())
	return ProcessResult{Success: true, Reason: "areas_br_aguardando_sim"}, true
}

// semRepetidas tira as áreas que a propriedade já tem: dois nomes iguais
// deixariam os registros seguintes sem saber em qual lançar.
func (f *fluxoSitioBR) semRepetidas(areas []areaInformada) (novas []areaInformada, repetidas []string) {
	existe := map[string]bool{}
	for _, t := range f.profile.Talhoes {
		existe[utils.Normalize(t.Nome)] = true
	}
	for _, a := range areas {
		if existe[utils.Normalize(a.Nome)] {
			repetidas = append(repetidas, a.Nome)
			continue
		}
		novas = append(novas, a)
	}
	return novas, repetidas
}

func (f *fluxoSitioBR) criarAreas(c cadastroSitio) ProcessResult {
	if len(c.Areas) == 0 || c.PropriedadeID == 0 {
		f.hist.ClearFSMState(f.phone)
		f.enviar("Desculpa, perdi a lista das áreas. " + msgRetomarBR)
		return ProcessResult{Success: false, Reason: "areas_br_estado_perdido"}
	}

	var pmoID *int64
	if c.PmoID > 0 {
		pmoID = &c.PmoID
	}
	var criadas, semCanteiros []string
	var falharam []areaInformada
	for _, a := range c.Areas {
		m2, _ := a.metrosQuadrados(c.UF)
		resumo, err := f.sb.CriarInfraestruturaCompleta(a.Nome, m2/10000, "", pmoID, c.PropriedadeID, f.profile.ID, a.Canteiros)
		if err != nil {
			log.Printf("❌ [Onboarding BR] Falha ao criar área da propriedade %d: %v", c.PropriedadeID, err)
			falharam = append(falharam, a)
			continue
		}
		criadas = append(criadas, a.Nome)
		// A função não devolve erro quando só os canteiros falham: avisa no texto.
		if strings.Contains(resumo, "⚠️") {
			log.Printf("⚠️ [Onboarding BR] Propriedade %d: %s", c.PropriedadeID, resumo)
			semCanteiros = append(semCanteiros, a.Nome)
		}
	}

	var b strings.Builder
	if len(criadas) > 0 {
		fmt.Fprintf(&b, "✅ Criei: *%s*.", strings.Join(criadas, ", "))
	}
	if len(semCanteiros) > 0 {
		fmt.Fprintf(&b, "\n⚠️ Não consegui criar os canteiros de: *%s*. Depois, me peça: *criar canteiros em %s*.", strings.Join(semCanteiros, ", "), semCanteiros[0])
	}
	if len(falharam) > 0 {
		nomes := make([]string, len(falharam))
		for i, a := range falharam {
			nomes[i] = a.Nome
		}
		fmt.Fprintf(&b, "\n⚠️ Não consegui criar: *%s*. Responda *SIM* para tentar de novo, ou *DEPOIS*.", strings.Join(nomes, ", "))
		c.Areas = falharam
		f.ir(StateConfirmandoAreasBR, c, strings.TrimSpace(b.String()))
		return ProcessResult{Success: false, Reason: "areas_br_falharam"}
	}

	log.Printf("🌱 [Onboarding BR] %d área(s) criada(s) na propriedade %d", len(criadas), c.PropriedadeID)
	f.ir(StateAguardandoPontoBR, c, b.String()+"\n\n"+msgPedirPontoBR)
	return ProcessResult{Success: true, Reason: "areas_br_criadas"}
}

// ── Etapa 3: o ponto no mapa (opcional) ─────────────────────────────────────

func (f *fluxoSitioBR) tratarPonto(ctx context.Context, estado string, c cadastroSitio, body, resp string) (ProcessResult, bool) {
	if lat, long, ok := pontoDoTexto(body); ok {
		c.Latitude, c.Longitude = lat, long
		f.ir(StateConfirmandoPontoBR, c, fmt.Sprintf(
			"Recebi o ponto: https://maps.google.com/?q=%.6f,%.6f\n\nÉ aí que fica *%s*? Responda *SIM* ou *NÃO*.", lat, long, c.Sitio))
		return ProcessResult{Success: true, Reason: "ponto_br_aguardando_sim"}, true
	}

	if estado == StateConfirmandoPontoBR {
		switch {
		case confirmouBR(resp):
			if err := f.sb.SalvarPontoPropriedade(ctx, c.PropriedadeID, c.Latitude, c.Longitude); err != nil {
				log.Printf("❌ [Onboarding BR] Ponto da propriedade %d não gravado: %v", c.PropriedadeID, err)
				f.encerrar(c, "Não consegui guardar o ponto agora, mas o resto do cadastro está salvo. Você pode marcar o sítio no mapa pelo link abaixo.")
				return ProcessResult{Success: false, Reason: "ponto_br_falhou"}, true
			}
			f.encerrar(c, "✅ Ponto salvo. Cadastro completo!")
			return ProcessResult{Success: true, Reason: "ponto_br_salvo"}, true
		case negouBR(resp):
			c.Latitude, c.Longitude = 0, 0
			f.ir(StateAguardandoPontoBR, c, "Sem problema, não salvei. Mande outra localização ou responda *NÃO* para deixar sem.")
			return ProcessResult{Success: true, Reason: "ponto_br_corrigir"}, true
		}
	} else if negouBR(resp) || strings.HasPrefix(resp, "nao quero") || resp == "nao precisa" || resp == "nao obrigado" || resp == "nao obrigada" {
		f.encerrar(c, "✅ Cadastro completo!")
		return ProcessResult{Success: true, Reason: "ponto_br_recusado"}, true
	}
	return f.outroAssunto()
}

func primeiraMaiuscula(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > 0 {
		r[0] = unicode.ToUpper(r[0])
	}
	return string(r)
}
