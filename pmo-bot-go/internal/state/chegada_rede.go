package state

import (
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Quem chega por um link de rede social.
//
// O link da bio abre o WhatsApp com "Oi, vim pelo Instagram" já escrito. Essa
// pessoa acabou de conhecer o ManejoORG: perguntar se ela tem cadastro por
// e-mail não faz sentido, e guardar a frase "para responder depois" também não.
// Ela recebe uma apresentação curta e já a pergunta do nome.
//
// Quem escreve por conta própria segue perguntado sobre a conta do site, para
// não acabar com duas. Aqui a saída é responder "já tenho conta".

var (
	reChegada    = regexp.MustCompile(`\b(?:vim|vi|venho|cheguei|conheci|encontrei|achei)\s+(?:(?:voces?|vcs?|o manejo ?org|aqui)\s+)?(?:pel[oa]|n[oa]|do|da|atraves d[oa])\s+(insta(?:gram)?|tik ?tok|face(?:book)?)\b[\s,.!]*`)
	reJaTemConta = regexp.MustCompile(`^(?:(?:sim|oi|ola)[\s,.!]+)?(?:eu )?(?:(?:ja )?tenho (?:uma )?(?:conta|cadastro|registo)|ja sou cadastrad[oa])\b[^?]{0,20}$|^ja tenho$`)
)

// redeDeChegada devolve a rede citada ("Instagram") e o que sobra da mensagem.
func redeDeChegada(texto string) (rede, resto string) {
	t := utils.Normalize(texto)
	m := reChegada.FindStringSubmatchIndex(t)
	if m == nil {
		return "", texto
	}
	switch t[m[2]] {
	case 'i':
		rede = "Instagram"
	case 't':
		rede = "TikTok"
	default:
		rede = "Facebook"
	}
	return rede, strings.TrimSpace(t[:m[0]] + t[m[1]:])
}

// ehJaTemConta reconhece a saída oferecida nas boas-vindas da rede social.
func ehJaTemConta(texto string) bool {
	return reJaTemConta.MatchString(strings.Trim(utils.Normalize(texto), "*_.! "))
}

// boasVindasRede apresenta o bot e pede o nome. Se a mensagem trazia também uma
// pergunta, ela fica guardada como nas outras boas-vindas.
func boasVindasRede(phone, rede, body, resto string, audio bool) string {
	texto := porPais(phone,
		"👋 Olá! Que bom que você veio pelo "+rede+". 🌱\n\nEu sou o assistente do *ManejoORG*, o seu caderno de campo no WhatsApp. Você me conta, por áudio ou texto, o que plantou, colheu, aplicou ou vendeu, e eu anoto para você. Também respondo dúvidas de manejo.",
		"👋 Olá! Que bom que veio pelo "+rede+". 🌱\n\nSou o assistente do *ManejoORG*, o caderno de campo da sua machamba no WhatsApp. Conte-me, por áudio ou texto, o que plantou, colheu, aplicou ou vendeu, e eu registo. Também respondo a dúvidas de maneio.")
	if valeGuardar(resto) && GuardarPergunta(phone, body, audio) {
		texto += avisoPerguntaGuardada(phone)
	}
	return texto + porPais(phone,
		"\n\nPara começar, qual é o seu *nome completo*?\n\nSe você já se cadastrou no nosso site, responda *já tenho conta*.",
		"\n\nPara começar, qual é o seu *nome completo*?\n\nSe já se registou no nosso site, responda *já tenho conta*.")
}

// A rede de chegada vai junto do cadastro, para saber de onde vêm os produtores.
// Fica em memória, como o estado do cadastro: um restart só perde a origem.
const validadeChegada = 24 * time.Hour

type chegada struct {
	rede string
	ate  time.Time
}

var chegadas = struct {
	sync.Mutex
	m map[string]chegada
}{m: map[string]chegada{}}

func guardarChegada(phone, rede string) {
	chegadas.Lock()
	defer chegadas.Unlock()
	agora := time.Now()
	for tel, c := range chegadas.m {
		if agora.After(c.ate) {
			delete(chegadas.m, tel)
		}
	}
	chegadas.m[phone] = chegada{rede: strings.ToLower(rede), ate: agora.Add(validadeChegada)}
}

// origemDoCadastro monta os metadados da conta criada pelo WhatsApp.
func origemDoCadastro(phone, nome string) map[string]interface{} {
	dados := map[string]interface{}{"nome": nome, "origem": "whatsapp_onboarding"}
	chegadas.Lock()
	defer chegadas.Unlock()
	if c, ok := chegadas.m[phone]; ok && time.Now().Before(c.ate) {
		dados["canal"] = c.rede
	}
	return dados
}
