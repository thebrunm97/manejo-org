package state

import (
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Primeira mensagem de quem ainda não tem cadastro.
//
// Antes, quem chegava perguntando "vai chover amanhã?" recebia só a pergunta
// do cadastro, e a dúvida dele se perdia. Agora ela fica guardada e volta à
// fila quando o cadastro termina (ver queue.AIWorker): a conta existe e
// nenhuma etapa guiada está em andamento.
//
// Fica em memória, como o estado do cadastro: se o bot reiniciar no meio, os
// dois se perdem juntos.

const validadePergunta = 24 * time.Hour

type perguntaGuardada struct {
	texto string
	audio bool
	ate   time.Time
}

var perguntas = struct {
	sync.Mutex
	m map[string]perguntaGuardada
}{m: map[string]perguntaGuardada{}}

var (
	reSaudacaoInicial = regexp.MustCompile(`^(oi+|ola|bom dia|boa tarde|boa noite|eai|e ai|hello|hi|tudo bem|tudo bom|obrigad[oa]|valeu|ok|blz|beleza)\b[\s,.!?]*`)
	rePedeCadastro    = regexp.MustCompile(`cadastr|registar|registo|registr|inscrev|criar (uma |a |minha )?conta`)
	reTemPalavraReal  = regexp.MustCompile(`[a-z]{2,}`)
)

// valeGuardar diz se a mensagem pede alguma coisa além do cadastro. Saudação
// e "quero me cadastrar" não: o próprio cadastro já os responde.
func valeGuardar(texto string) bool {
	if pareceSoUmNome(texto) {
		return false
	}
	t := utils.Normalize(texto)
	for {
		sem := reSaudacaoInicial.ReplaceAllString(t, "")
		if sem == t {
			break
		}
		t = strings.TrimSpace(sem)
	}
	if t == "" || rePedeCadastro.MatchString(t) {
		return false
	}
	palavras := len(reTemPalavraReal.FindAllString(t, -1))
	return palavras >= 3 || (palavras >= 1 && strings.Contains(t, "?"))
}

// pareceSoUmNome: "Maria José dos Santos" como primeira mensagem é o nome, não
// uma pergunta. Pede as palavras com maiúscula para não confundir com "vai
// chover amanhã".
func pareceSoUmNome(texto string) bool {
	if !pareceNomeProprio(texto) {
		return false
	}
	for _, p := range strings.Fields(texto) {
		r := []rune(p)
		if len(r) > 3 && !unicode.IsUpper(r[0]) {
			return false
		}
	}
	return true
}

// GuardarPergunta fica com a primeira; as seguintes não a substituem. Devolve
// false quando não guardou (já havia uma, ou a mensagem não pede nada).
func GuardarPergunta(phone, texto string, audio bool) bool {
	if phone == "" || !valeGuardar(texto) {
		return false
	}
	perguntas.Lock()
	defer perguntas.Unlock()
	if p, ok := perguntas.m[phone]; ok && time.Now().Before(p.ate) {
		return false
	}
	perguntas.m[phone] = perguntaGuardada{texto: strings.TrimSpace(texto), audio: audio, ate: time.Now().Add(validadePergunta)}
	return true
}

// PerguntaParaResponder devolve, uma única vez, a pergunta guardada quando o
// cadastro terminou. temConta só é chamada se houver pergunta guardada.
func PerguntaParaResponder(phone string, hist *history.Manager, temConta func() bool) (texto string, audio bool, ok bool) {
	perguntas.Lock()
	p, existe := perguntas.m[phone]
	if existe && time.Now().After(p.ate) {
		delete(perguntas.m, phone)
		existe = false
	}
	perguntas.Unlock()
	if !existe || hist == nil {
		return "", false, false
	}
	if st, _, _ := hist.GetFSMState(phone); st != StateInitial {
		return "", false, false
	}
	if temConta == nil || !temConta() {
		return "", false, false
	}

	perguntas.Lock()
	defer perguntas.Unlock()
	if atual, ainda := perguntas.m[phone]; !ainda || atual != p {
		return "", false, false // outro worker levou
	}
	delete(perguntas.m, phone)
	return p.texto, p.audio, true
}

// avisoPerguntaGuardada vai junto das boas-vindas.
func avisoPerguntaGuardada(phone string) string {
	return porPais(phone,
		"\n\n📝 Guardei a sua mensagem. Respondo assim que terminarmos o cadastro.",
		"\n\n📝 Guardei a sua mensagem. Respondo logo que terminarmos o registo.")
}
