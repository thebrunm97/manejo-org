package state

import (
	"log"
	"slices"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// Como quem já tem cadastro descobre o que o bot faz (DT-173): a saudação cita
// a *ajuda*, a ajuda cita o *modo áudio*, e o aviso do áudio sai uma vez só.
// Textos fixos: não gastam IA nem prometem o que o bot não faz.

// pedidosDeAjuda só valem quando são a mensagem inteira: "preciso de ajuda com
// a lagarta" é dúvida, e quem responde é a IA. Sem acento nem pontuação.
var pedidosDeAjuda = map[string]bool{
	"ajuda": true, "help": true, "menu": true, "comandos": true,
	"me ajuda": true, "me ajude": true, "ajuda me": true, "ajude me": true, "preciso de ajuda": true, "quero ajuda": true,
	"pode me ajudar": true, "voce pode me ajudar": true, "pode ajudar me": true,
	"o que voce faz": true, "o que vc faz": true, "o que faz": true, "que voce faz": true,
	"o que voce sabe fazer": true, "o que sabe fazer": true,
	"o que voce pode fazer": true, "o que pode fazer": true, "o que voce consegue fazer": true, "o que consegue fazer": true,
	"como funciona": true, "como voce funciona": true, "como usar": true, "como uso": true,
}

// PedeAjuda reconhece "ajuda", "/ajuda", "/help" e "oi, o que você faz?".
func PedeAjuda(body string) bool {
	t := respostaCurta(body)
	for _, s := range []string{"oi ", "ola ", "bom dia ", "boa tarde ", "boa noite "} {
		if resto, ok := strings.CutPrefix(t, s); ok {
			t = resto
			break
		}
	}
	return pedidosDeAjuda[t]
}

func msgSaudacao(phone string) string {
	return porPais(phone, "Olá! Sou o assistente do ManejoORG. O que você quer anotar ou perguntar hoje?\n\nMande *ajuda* para ver o que eu faço.",
		"Olá! Sou o assistente do ManejoORG. O que quer registar ou perguntar hoje?\n\nEnvie *ajuda* para ver o que eu faço.")
}

func msgAjuda(phone string, comAudio, ajudante bool) string {
	formato := porPais(phone, "🔊 Quer ouvir as respostas? Mande *modo áudio*.", "🔊 Quer ouvir as respostas? Envie *modo áudio*.")
	if comAudio {
		formato = porPais(phone, "🔊 Para receber só texto, mande *modo texto*.", "🔊 Para receber só texto, envie *modo texto*.")
	}
	texto := porPais(phone, `*Posso ajudar você a:*

📝 *Anotar:* "plantei 20 mudas de alface"
📋 *Consultar:* "o que plantei este mês?"
🌱 *Tirar dúvidas:* "como faço bokashi?"
🌦️ *Ver o tempo:* "vai chover amanhã?"
⏰ *Lembrar:* "me lembra de regar amanhã às 7h"

`+formato+`

Pode escrever, mandar áudio ou foto (nota, rótulo, colheita, praga).`, `*Posso ajudar a:*

📝 *Registar:* "fiz a sementeira de milho, 5 kg"
📋 *Consultar:* "o que semeei este mês?"
🌱 *Tirar dúvidas:* "quando faço a sementeira do milho?"
🌦️ *Ver o tempo:* "vai chover amanhã?"
⏰ *Lembrar:* "lembra-me de regar amanhã às 7h"

`+formato+`

Pode escrever, enviar áudio ou foto (factura, rótulo, colheita, praga).`)
	if !ajudante && !ehTelefoneMZ(phone) {
		texto += "\n\n📋 Para preencher o plano de manejo comigo, mande *plano de manejo*."
	}
	if ajudante {
		texto += porPais(phone, "\n\nO que você anotar vai para o caderno do sítio em que você ajuda.",
			"\n\nO que registar vai para o caderno da machamba onde ajuda.")
	}
	return texto
}

// Assunto da resposta da IA, para saber se cabe o aviso do áudio. Vazio quando
// a mensagem registrou, pediu confirmação ou não consultou nada: sem ferramenta,
// pode ser a IA perguntando a quantidade que faltou num registro.
const (
	assuntoConsulta   = "consulta"
	assuntoOrientacao = "orientacao"
)

func assuntoDasFerramentas(usadas []string) string {
	if len(usadas) == 0 || slices.ContainsFunc(usadas, func(f string) bool { return !soConsulta(f) }) {
		return ""
	}
	if slices.ContainsFunc(usadas, func(f string) bool {
		return f == "consultar_base_conhecimento" || f == "consultar_janela_plantio"
	}) {
		return assuntoOrientacao
	}
	return assuntoConsulta
}

// avisoDoAudio devolve o aviso para pôr no fim da resposta, ou "". Quem falou
// recebe em qualquer consulta; quem escreveu, só numa orientação.
//
// Uma vez só: antes de avisar, a preferência vazia vira "automatico", que
// responde igual (só texto). Se não der para gravar, fica para a próxima.
func avisoDoAudio(sb *supabase.Client, profile *supabase.Profile, phone, assunto string, falou, comAudio bool) string {
	if sb == nil || profile == nil || phone == "" || comAudio || profile.PreferenciaResposta != "" ||
		assunto == "" || (assunto == assuntoConsulta && !falou) {
		return ""
	}
	if err := sb.SetResponsePreference(phone, string(ports.PreferenceAuto)); err != nil {
		log.Printf("⚠️ [Ajuda] aviso do áudio adiado, não gravei que ele foi dado: %v", err)
		return ""
	}
	log.Printf("telemetry event=aviso_audio falou=%t assunto=%s", falou, assunto)
	return porPais(phone, "\n\n🔊 Também posso responder em áudio. Gasta um pouco mais de internet. Se quiser, mande *modo áudio*.",
		"\n\n🔊 Também posso responder em áudio. Gasta um pouco mais de megas. Se quiser, envie *modo áudio*.")
}
