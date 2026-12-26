package state

// Texto ou áudio, perguntado logo que o cadastro é criado (DT-170). Antes só
// quem adivinhasse o comando "modo áudio" recebia resposta falada.

import (
	"fmt"
	"log"
	"regexp"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// StateEscolhendoFormato: cadastro criado, o bot perguntou texto ou áudio.
const StateEscolhendoFormato = "escolhendo_formato_resposta"

const (
	msgPedirFormatoBR = "Você prefere minhas respostas por *TEXTO* ou por *ÁUDIO*?\n\nO áudio vem junto com o texto e gasta um pouco mais de internet."
	msgPedirFormatoMZ = "Prefere as minhas respostas por *TEXTO* ou por *ÁUDIO*?\n\nO áudio vem junto com o texto e gasta um pouco mais de megas."
)

// etapaFormato reúne o que a pergunta usa. enviar recebe se a mensagem leva áudio.
type etapaFormato struct {
	phone   string
	profile *supabase.Profile
	sb      *supabase.Client
	hist    *history.Manager
	enviar  func(texto string, comAudio bool)
}

// perguntar vai também em áudio: quem não lê não saberia que pode escolher.
func (e *etapaFormato) perguntar(abertura, sitio string, tentativas int) {
	e.hist.SetFSMState(e.phone, StateEscolhendoFormato, map[string]interface{}{"sitio": sitio, "tentativas_formato": fmt.Sprint(tentativas)}, nil)
	e.enviar(abertura+porPais(e.phone, msgPedirFormatoBR, msgPedirFormatoMZ), true)
}

// seguir abre a próxima etapa do cadastro: a machamba ou o sítio.
func (e *etapaFormato) seguir(abertura, sitio string, comAudio bool) {
	if ehTelefoneMZ(e.phone) {
		e.hist.SetFSMState(e.phone, StateAguardandoMachambaMZ, nil, nil)
		e.enviar(abertura+msgPedirMachambaMZ, comAudio)
		return
	}
	fluxo := &fluxoSitioBR{phone: e.phone, profile: e.profile, sb: e.sb, hist: e.hist,
		enviar: func(texto string) { e.enviar(texto, comAudio) }}
	if !fluxo.iniciar(abertura, sitio) {
		fluxo.encerrar(cadastroSitio{}, strings.TrimSpace(abertura))
	}
}

// tratar lê a resposta. Devolve false quando a mensagem é de outro assunto: o
// estado já foi limpo, e o atendimento normal responde.
func (e *etapaFormato) tratar(ctxFSM map[string]interface{}, body string, comAudio bool) (ProcessResult, bool) {
	sitio, _ := ctxFSM["sitio"].(string)
	if pref, ok := formatoEscolhido(body); ok {
		abertura := porPais(e.phone, "Combinado, respondo por escrito. Para mudar, mande *modo áudio*.\n\n",
			"Combinado, respondo por escrito. Para mudar, envie *modo áudio*.\n\n")
		if pref == ports.PreferenceAudio {
			abertura = porPais(e.phone, "Combinado, vou mandar áudio também. Para parar, mande *modo texto*.\n\n",
				"Combinado, vou enviar áudio também. Para parar, envie *modo texto*.\n\n")
		}
		if err := e.sb.SetResponsePreference(e.phone, string(pref)); err != nil {
			log.Printf("⚠️ [Onboarding] Formato de resposta não gravado para %s: %v", e.phone, err)
			abertura = "Não consegui guardar essa escolha agora. Depois, é só mandar *modo áudio* ou *modo texto*.\n\n"
			pref = ports.PreferenceAuto
		}
		e.seguir(abertura, sitio, pref == ports.PreferenceAudio)
		return ProcessResult{Success: true, Reason: "formato_" + string(pref)}, true
	}

	if adiouBR(respostaCurta(body)) {
		e.seguir("", sitio, comAudio)
		return ProcessResult{Success: true, Reason: "formato_adiado"}, true
	}
	if strings.Contains(body, "?") || len(strings.Fields(body)) > 3 {
		e.hist.ClearFSMState(e.phone)
		return ProcessResult{}, false
	}
	if t, _ := ctxFSM["tentativas_formato"].(string); t == "0" {
		e.perguntar("Não entendi. ", sitio, 1)
		return ProcessResult{Success: true, Reason: "formato_nao_entendido"}, true
	}
	e.seguir("Sem problema, respondo por escrito. Para mudar, é só mandar *modo áudio*.\n\n", sitio, comAudio)
	return ProcessResult{Success: true, Reason: "formato_padrao"}, true
}

// lembrete vai depois da resposta a quem mudou de assunto no meio da pergunta.
func (e *etapaFormato) lembrete() string {
	return porPais(e.phone, msgRetomarBR+" Se quiser ouvir as respostas, mande *modo áudio*.",
		"Para continuar o registo, diga-me o *distrito e a província* da sua machamba. Se quiser ouvir as respostas, envie *modo áudio*.")
}

var (
	reFormatoAudio = regexp.MustCompile(`\b(audios?|voz|falad[oa]|falando|ouvir|os dois|ambos)\b`)
	reFormatoTexto = regexp.MustCompile(`\b(textos?|escrit[oa]|escrevendo|escrever|ler|tanto faz)\b`)
	reSemAudio     = regexp.MustCompile(`\b(nao|sem|nada de)( \w+){0,2} (audios?|voz)\b`)
	reSemTexto     = regexp.MustCompile(`\b(nao|sem|nada de)( \w+){0,2} (textos?|ler|escrit[oa]|escrever)\b`)
)

// formatoEscolhido lê a resposta à pergunta. Só vale nesta etapa: fora dela o
// comando é a mensagem inteira (parsePreferenceCommand).
func formatoEscolhido(body string) (ports.ResponsePreference, bool) {
	if pref, ok := parsePreferenceCommand(body); ok {
		return pref, true
	}
	t := respostaCurta(body)
	if strings.Contains(body, "?") || len(strings.Fields(t)) > 7 {
		return "", false
	}
	switch {
	case reSemTexto.MatchString(t):
		return ports.PreferenceAudio, true
	case reSemAudio.MatchString(t):
		return ports.PreferenceText, true
	case reFormatoAudio.MatchString(t): // "texto e áudio" também: o texto vai sempre
		return ports.PreferenceAudio, true
	case reFormatoTexto.MatchString(t):
		return ports.PreferenceText, true
	}
	return "", false
}
