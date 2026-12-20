package state

import (
	"fmt"
	"regexp"
	"strings"
	"unicode"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Leitura, sem IA, do que se diz ao convidar ou remover um ajudante (ADR-012).

const quemAjuda = `ajudantes?|marido|esposa|esposo|mulher|companheir[oa]|filh[oa]s?|pai|mae|irma|irmao|irmaos|sogr[oa]|genro|nora|net[oa]|sobrinh[oa]|prim[oa]|ti[oa]|cunhad[oa]|namorad[oa]|funcionari[oa]s?|empregad[oa]s?|trabalhador|trabalhadora|soci[oa]|vizinh[oa]|alguem|pessoa|outra pessoa|outro numero`

var (
	reAdicionarAjudante = regexp.MustCompile(`^(?:(?:oi|ola|bom dia|boa tarde|boa noite|por favor|eu|quero|queria|gostaria de|preciso|vou|pode|posso|como|faco|para|pra) )*(?:adicionar|adiciona|convidar|convida|incluir|inclui|colocar|cadastrar) (?:(?:o|a|um|uma|mais|novo|nova|meu|minha|meus|minhas) )*(` + quemAjuda + `)\b(.*)$`)
	reListarAjudantes   = regexp.MustCompile(`^(?:(?:quero|ver|mostrar|mostra|listar|lista|de|os|quais|sao) )*(?:meus|minhas)? ?ajudantes$|^quem (?:me )?ajuda(?: comigo)?(?: no sitio| na machamba| aqui)?$|^quem sao (?:os )?(?:meus )?ajudantes$`)
	reRemoverAjudante   = regexp.MustCompile(`^(?:(?:eu|quero|queria|preciso|pode|por favor) )*(?:remover|remove|tirar|tira|excluir|exclui|retirar|desligar) (?:(?:o|a|os|as|meu|minha|meus|minhas) )*(.+)$`)
	reCancelarConvite   = regexp.MustCompile(`^(?:(?:eu|quero|queria|preciso|pode|por favor) )*(?:cancelar|cancela|desfazer|remover) (?:o |os |um )?(?:meu |meus )?convites?(?: d[eoa])?(?: (.+))?$`)
	reSairDoSitio       = regexp.MustCompile(`^(?:(?:eu|quero|queria|preciso|nao|mais) )*(?:sair d[oae] (?:sitio|machamba|fazenda|propriedade)|parar de ajudar|deixar de ajudar|ajudar mais)$|^(?:eu )?nao (?:quero|vou) (?:mais )?ajudar(?: mais)?$`)
	reSoRelacao         = regexp.MustCompile(`^(?:` + quemAjuda + `)$`)
	reMeuNome           = regexp.MustCompile(`(?i)^\s*(?:oi[,.!]?\s+|ol[áa][,.!]?\s+)?(?:(?:o\s+)?meu nome (?:é|e)|me chamo|chamo-me|pode me chamar de|(?:eu\s+)?sou|aqui (?:é|e)|(?:é|e))\s+(?:(?:o|a)\s+)?`)
	reTelefoneValido    = regexp.MustCompile(`^(?:55[1-9][1-9]9\d{8}|2588\d{8})$`)
)

// palavras que cercam o nome e o número em "adicionar meu marido José, o número dele é…".
var enchimentoConvite = conjunto("para pra me te mim nos ajudar ajuda ajudando anotar registrar registar usar mexer o a os as no na nos nas sitio machamba fazenda propriedade app aplicativo bot caderno comigo com tambem aqui ai por favor whatsapp zap numero telefone celular telemovel contacto contato dele dela do da de e eh que chama se chamado nome novo nova isso agora poder possa quero 📇 |")

var digitoFalado = map[string]string{"zero": "0", "um": "1", "uma": "1", "dois": "2", "duas": "2", "tres": "3",
	"quatro": "4", "cinco": "5", "seis": "6", "meia": "6", "sete": "7", "oito": "8", "nove": "9"}

func conjunto(palavras string) map[string]bool {
	m := map[string]bool{}
	for _, p := range strings.Fields(palavras) {
		m[p] = true
	}
	return m
}

// digitosDe junta os algarismos do texto. Os falados ("nove nove meia") só
// entram em sequência de três ou mais: "um ajudante" não é um número.
func digitosDe(texto string) string {
	var out, falados strings.Builder
	n := 0
	fecha := func() {
		if n >= 3 {
			out.WriteString(falados.String())
		}
		falados.Reset()
		n = 0
	}
	for _, palavra := range strings.Fields(respostaCurta(texto)) {
		if d := digitoFalado[palavra]; d != "" {
			falados.WriteString(d)
			n++
			continue
		}
		so := strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, palavra)
		if so != "" && n > 0 { // "três quatro 99999 1234"
			n = 3
		}
		fecha()
		out.WriteString(so)
	}
	fecha()
	return out.String()
}

// lerTelefone completa o número com o DDI e o DDD de quem convida. Devolve ""
// quando não é um celular do Brasil ou de Moçambique.
func lerTelefone(texto, donoFone string) string {
	d := strings.TrimPrefix(digitosDe(texto), "00")
	dddDoDono := ""
	if strings.HasPrefix(donoFone, "55") && len(donoFone) >= 4 {
		dddDoDono = donoFone[2:4]
	}
	celular := func(n string) bool { return strings.ContainsRune("6789", rune(n[0])) }
	switch {
	case strings.HasPrefix(d, "258") && len(d) == 12:
	case strings.HasPrefix(d, "55") && len(d) == 13:
	case strings.HasPrefix(d, "55") && len(d) == 12 && celular(d[4:]):
		d = d[:4] + "9" + d[4:]
	case len(d) == 9 && d[0] == '8' && ehTelefoneMZ(donoFone):
		d = "258" + d
	default:
		d = strings.TrimPrefix(d, "0")
		switch {
		case len(d) == 11:
			d = "55" + d
		case len(d) == 10 && celular(d[2:]):
			d = "55" + d[:2] + "9" + d[2:]
		case len(d) == 9 && dddDoDono != "":
			d = "55" + dddDoDono + d
		case len(d) == 8 && dddDoDono != "" && celular(d):
			d = "55" + dddDoDono + "9" + d
		}
	}
	if !reTelefoneValido.MatchString(d) {
		return ""
	}
	return d
}

// telefoneLegivel mostra o número como a pessoa o conhece: (34) 99999-1234.
func telefoneLegivel(fone string) string {
	if ehTelefoneMZ(fone) && len(fone) == 12 {
		return fmt.Sprintf("+258 %s %s %s", fone[3:5], fone[5:8], fone[8:])
	}
	if len(fone) == 13 {
		return fmt.Sprintf("(%s) %s-%s", fone[2:4], fone[4:9], fone[9:])
	}
	return fone
}

// pedidoDeConvite lê "adicionar meu marido José, 34 99999-1234". ok=false quando
// sobra texto que não é nome nem número: a frase é sobre outra coisa.
func pedidoDeConvite(body string) (d dadosConvite, numero string, ok bool) {
	curta := respostaCurta(body)
	m := reAdicionarAjudante.FindStringSubmatch(curta)
	if m == nil {
		return d, "", false
	}
	if !strings.Contains("ajudantes alguem outra pessoa outro numero", m[1]) {
		d.Relacao = m[1]
	}
	// O resto é relido do texto original, para o nome manter acento e maiúscula.
	palavras := strings.Fields(body)
	faltam := len(strings.Fields(m[2]))
	var resto []string
	for i := len(palavras) - 1; i >= 0 && faltam > 0; i-- {
		faltam -= len(strings.Fields(respostaCurta(palavras[i])))
		resto = append([]string{palavras[i]}, resto...)
	}
	numero = strings.Join(resto, " ")
	var nome []string
	anterior := ""
	for _, p := range resto {
		limpa := strings.TrimFunc(p, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
		n := respostaCurta(limpa)
		if n == "" || enchimentoConvite[n] || digitoFalado[n] != "" && len(digitosDe(numero)) >= 3 || strings.ContainsAny(n, "0123456789") {
			anterior = n
			continue
		}
		switch anterior { // "incluir a filha na venda de ontem"
		case "no", "na", "nos", "nas":
			return dadosConvite{}, "", false
		}
		anterior = n
		nome = append(nome, limpa)
	}
	d.Nome = strings.Join(nome, " ")
	if n := len(digitosDe(numero)); n > 0 && n < 6 || len(nome) > 3 || d.Nome != "" && !nomeDePessoa(d.Nome) {
		return dadosConvite{}, "", false
	}
	if digitosDe(numero) == "" {
		numero = ""
	}
	return d, numero, true
}

// nomeDePessoa é pareceNomeProprio para uma resposta que pode ser um registro:
// "plantei alface" tem a forma de um nome, e não pode virar um.
func nomeDePessoa(texto string) bool {
	if !pareceNomeProprio(texto) {
		return false
	}
	p := strings.Fields(texto)
	if len(p) > 4 {
		return false
	}
	if len(p) == 1 {
		return true
	}
	for _, x := range p[1:] {
		if n := respostaCurta(x); n != "de" && n != "da" && n != "do" && n != "dos" && n != "das" && n != "e" && len(n) <= 3 && enchimentoConvite[n] {
			return false
		}
	}
	primeira := respostaCurta(p[0])
	for _, fim := range []string{"ei", "i", "ou", "amos", "emos", "imos", "ar", "er", "ir", "ando", "endo", "indo"} {
		if strings.HasSuffix(primeira, fim) && unicode.IsLower([]rune(p[1])[0]) {
			return false
		}
	}
	return true
}

// nomeInformado lê a resposta a "como você se chama?", ou "" se não for um nome.
func nomeInformado(body string) string {
	t := strings.TrimSpace(body)
	if i := strings.IndexAny(t, ".!\n"); i > 0 && strings.TrimSpace(strings.Trim(t[i:], ".!\n")) == "" {
		t = strings.TrimSpace(t[:i])
	}
	disse := reMeuNome.MatchString(t)
	t = strings.TrimSpace(reMeuNome.ReplaceAllString(t, ""))
	if !nomeDePessoa(t) || (!disse && len(strings.Fields(t)) == 1 && len([]rune(t)) < 3) {
		return ""
	}
	return t
}

func aceitouConvite(r string) bool {
	switch r {
	case "quero", "quero sim", "sim quero", "aceito", "eu aceito", "aceito sim", "sim aceito", "aceitar", "quero aceitar", "claro", "claro que sim",
		"sim claro", "quero ajudar", "sim quero ajudar", "vou ajudar", "pode ser", "bora", "beleza", "ta bom", "ta bem", "esta bem", "sim obrigado", "sim obrigada", "concordo", "sim concordo":
		return true
	}
	return confirmouBR(r)
}

func recusouConvite(r string) bool {
	switch r {
	case "nao quero", "nao obrigado", "nao obrigada", "nao aceito", "nao quero nao", "nao nao", "recuso", "nao quero ajudar", "nao posso", "agora nao", "nao agora", "nao concordo":
		return true
	}
	return negouBR(r)
}

func mandouConvidar(r string) bool {
	switch r {
	case "manda", "mandar", "pode mandar", "sim pode mandar", "sim manda", "envia", "enviar", "pode enviar", "sim pode enviar", "pode convidar", "sim pode convidar", "pode remover", "sim pode remover", "pode cancelar", "sim pode cancelar", "quero", "quero sim", "sim quero":
		return true
	}
	return confirmouBR(r)
}

// TextoDoContato põe o cartão de contato no formato em que ele atravessa a fila.
func TextoDoContato(c ports.Contato) string {
	return fmt.Sprintf("📇 %s | +%s", strings.ReplaceAll(c.Nome, "|", " "), strings.TrimPrefix(c.Telefone, "+"))
}

// EsperaContato diz se a conversa pediu o número de quem vai ajudar.
func EsperaContato(hist *history.Manager, phone string) bool {
	if hist == nil {
		return false
	}
	st, _, _ := hist.GetFSMState(phone)
	return st == StateConviteNumero || st == StateConviteConfirma
}

// TrazNumeroDeAjudante diz se a mensagem traz o telefone que o convite precisa.
// O filtro de dados pessoais o apagaria antes de a conversa ler; essas mensagens
// são sempre tratadas em fluxoAjudantes, e não chegam à IA.
func TrazNumeroDeAjudante(hist *history.Manager, phone, body string) bool {
	if len(digitosDe(body)) < 6 {
		return false
	}
	if EsperaContato(hist, phone) {
		return true
	}
	if hist != nil {
		if st, _, _ := hist.GetFSMState(phone); st != StateInitial {
			return false
		}
	}
	_, _, ok := pedidoDeConvite(body)
	return ok
}

// nomeDoContato tira o nome do cartão; "" se o texto não for um cartão.
func nomeDoContato(body string) string {
	i, j := strings.Index(body, "📇 "), strings.Index(body, " | +")
	if i < 0 || j < i {
		return ""
	}
	nome := strings.TrimSpace(body[i+len("📇 ") : j])
	if len(strings.Fields(nome)) > 4 || utils.Normalize(nome) == "" || strings.ContainsAny(nome, "0123456789+") {
		return ""
	}
	return nome
}
