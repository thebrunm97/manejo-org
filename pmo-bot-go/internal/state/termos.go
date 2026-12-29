package state

// Aceite dos Termos de Uso e da Política de Privacidade (LGPD, auditoria do
// piloto pago, item B5).
//
// POR QUE AQUI, ANTES DE TUDO
//
// O aceite é pedido logo depois de o bot reconhecer o produtor e ANTES de
// qualquer processamento: o áudio nem é baixado nem mandado para transcrição,
// e o texto não chega ao LLM, enquanto a pessoa não aceitar. Uma trava no
// meio do fluxo deixaria a voz (dado biométrico) sair para um fornecedor
// externo sem consentimento.
//
// SEM ESTADO EM MEMÓRIA
//
// A pendência vem do banco (profiles.termos_versao_aceita), não da FSM: um
// restart do bot não esquece quem ainda não aceitou, e quem aceitou não é
// perguntado de novo. Enquanto está pendente, toda mensagem recebe o pedido
// de aceite; por isso um "sim" nesse estado só pode ser resposta a ele.
//
// LIGA/DESLIGA
//
// TERMOS_EXIGIR_ACEITE=true liga a trava. Desligada (padrão), nada muda para
// ninguém: os textos precisam estar publicados no site antes de o bot começar
// a mandar o link deles. TERMOS_VERSAO troca a versão; subir a versão faz
// todos aceitarem de novo.

import (
	"context"
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// TermosVersaoPadrao é a versão dos textos publicados em /termos e /privacidade.
const TermosVersaoPadrao = "2026-12-11"

type termosConfig struct {
	Exigir  bool
	Versao  string
	URLBase string
}

func carregarTermosConfig() termosConfig {
	versao := strings.TrimSpace(os.Getenv("TERMOS_VERSAO"))
	if versao == "" {
		versao = TermosVersaoPadrao
	}
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("FRONTEND_URL")), "/")
	if base == "" {
		base = "http://localhost:5173"
	}
	exigir := strings.EqualFold(strings.TrimSpace(os.Getenv("TERMOS_EXIGIR_ACEITE")), "true")
	return termosConfig{Exigir: exigir, Versao: versao, URLBase: base}
}

// precisaAceite diz se o produtor ainda não aceitou a versão vigente.
func (cfg termosConfig) precisaAceite(profile *supabase.Profile) bool {
	return cfg.Exigir && profile != nil && profile.TermosVersaoAceita != cfg.Versao
}

type respostaAceite int

const (
	respostaOutra respostaAceite = iota
	respostaAceito
	respostaRecusa
)

// classificarRespostaAceite só reconhece a mensagem inteira como resposta.
// "Aceito" dentro de uma frase ("não aceito pagar esse preço no adubo") não
// conta: reconhecer no meio do texto faria uma mensagem qualquer virar
// aceite ou recusa sem a pessoa saber.
func classificarRespostaAceite(body string) respostaAceite {
	t := strings.ToLower(strings.TrimSpace(body))
	t = strings.Trim(t, "!.,;👍✅ ")
	t = strings.Join(strings.Fields(t), " ")
	switch t {
	case "aceito", "aceite", "eu aceito", "concordo", "eu concordo", "sim", "sim aceito", "sim, aceito", "aceitar":
		return respostaAceito
	case "não aceito", "nao aceito", "não concordo", "nao concordo", "recuso", "não", "nao":
		return respostaRecusa
	}
	return respostaOutra
}

func (cfg termosConfig) linkTermos() string      { return cfg.URLBase + "/termos" }
func (cfg termosConfig) linkPrivacidade() string { return cfg.URLBase + "/privacidade" }

// mensagemPedidoAceite explica, em poucas linhas, o que é feito com os dados
// e pede o aceite. O texto completo fica nos links.
func (cfg termosConfig) mensagemPedidoAceite(phone string) string {
	return porPais(phone,
		fmt.Sprintf(`📄 *Antes de continuar, preciso do seu aceite.*

Para registrar seu manejo, o ManejoORG guarda o que você manda por aqui (texto, áudio, foto e localização). Os áudios são transcritos, e as fotos e mensagens são interpretadas por serviços de inteligência artificial de outras empresas. Seus dados não são vendidos, e você pode pedir para ver, corrigir ou apagar o que é seu.

Termos de Uso: %s
Política de Privacidade: %s

Responda *ACEITO* para continuar.`, cfg.linkTermos(), cfg.linkPrivacidade()),
		fmt.Sprintf(`📄 *Antes de continuar, preciso da sua aceitação.*

Para registar o seu maneio, o ManejoORG guarda o que envia por aqui (texto, áudio, foto e localização). Os áudios são transcritos, e as fotos e mensagens são interpretadas por serviços de inteligência artificial de outras empresas. Os seus dados não são vendidos, e pode pedir para ver, corrigir ou apagar o que é seu.

Termos de Uso: %s
Política de Privacidade: %s

Responda *ACEITO* para continuar.`, cfg.linkTermos(), cfg.linkPrivacidade()))
}

// avisoAceiteNoCadastro vai junto do "Responda SIM ou NÃO" do cadastro pelo
// WhatsApp: o SIM do cadastro vale como aceite e é registrado como tal.
func (cfg termosConfig) avisoAceiteNoCadastro(phone string) string {
	return porPais(phone,
		fmt.Sprintf("Ao responder *SIM*, você concorda com os Termos de Uso (%s) e a Política de Privacidade (%s).", cfg.linkTermos(), cfg.linkPrivacidade()),
		fmt.Sprintf("Ao responder *SIM*, concorda com os Termos de Uso (%s) e a Política de Privacidade (%s).", cfg.linkTermos(), cfg.linkPrivacidade()))
}

func msgAceiteRegistrado(phone string) string {
	return porPais(phone,
		"✅ Obrigado! Aceite registrado. Agora é só mandar de novo a sua mensagem.",
		"✅ Obrigado! Aceitação registada. Agora é só enviar outra vez a sua mensagem.")
}

func msgAceiteRecusado(phone string) string {
	return porPais(phone,
		"Tudo bem. Sem o aceite eu não consigo registrar nada por aqui. Se mudar de ideia, é só responder *ACEITO*. Para pedir que seus dados sejam apagados, use o contato que está na Política de Privacidade.",
		"Está bem. Sem a aceitação não consigo registar nada por aqui. Se mudar de ideia, basta responder *ACEITO*. Para pedir que os seus dados sejam apagados, use o contacto que está na Política de Privacidade.")
}

// registradorConsentimento é o pedaço do cliente Supabase que a trava usa;
// interface para os testes não precisarem de banco.
type registradorConsentimento interface {
	RegistrarConsentimento(userID, versao string, aceito bool, evidencia map[string]interface{}) error
}

// evidenciaAceite junta o que prova que foi aquela pessoa, naquela mensagem.
func evidenciaAceite(msg ports.IncomingEnvelope, texto, origem string) map[string]interface{} {
	ev := map[string]interface{}{
		"origem":        origem,
		"texto":         texto,
		"message_id":    msg.ID,
		"remetente_jid": msg.From,
	}
	if msg.RawPayloadID != "" {
		ev["raw_payload_id"] = msg.RawPayloadID
	}
	return ev
}

// handleAceiteTermos é a trava. Devolve tratado=false quando o produtor já
// aceitou a versão vigente (ou a trava está desligada) e o fluxo segue.
func handleAceiteTermos(
	cfg termosConfig,
	msg ports.IncomingEnvelope,
	phone string,
	profile *supabase.Profile,
	reg registradorConsentimento,
	wpClient ports.ChannelSender,
) (ProcessResult, bool) {
	if !cfg.precisaAceite(profile) {
		return ProcessResult{}, false
	}

	enviar := func(texto string) {
		_ = wpClient.Send(context.Background(), ports.OutboundEnvelope{
			ConversationID: msg.ConversationID,
			To:             msg.From,
			Type:           ports.OutboundTypeText,
			Text:           texto,
		})
	}

	// Áudio e imagem não são abertos aqui de propósito: só texto pode ser
	// resposta ao pedido, e a mídia só é processada depois do aceite.
	resposta := respostaOutra
	if !msg.IsAudio && !msg.IsImage {
		resposta = classificarRespostaAceite(msg.Body)
	}

	switch resposta {
	case respostaAceito:
		if err := reg.RegistrarConsentimento(profile.ID, cfg.Versao, true, evidenciaAceite(msg, msg.Body, "pedido_aceite_whatsapp")); err != nil {
			log.Printf("❌ [Termos] Falha ao registrar aceite de %s: %v", profile.ID, err)
			enviar(porPais(phone,
				"Não consegui registrar seu aceite agora. Pode responder *ACEITO* de novo daqui a pouco?",
				"Não consegui registar a sua aceitação agora. Pode responder *ACEITO* outra vez daqui a pouco?"))
			return ProcessResult{Success: false, Reason: "termos_aceite_falhou"}, true
		}
		log.Printf("📄 [Termos] Aceite registrado: user=%s versao=%s", profile.ID, cfg.Versao)
		enviar(msgAceiteRegistrado(phone))
		return ProcessResult{Success: true, Reason: "termos_aceitos"}, true

	case respostaRecusa:
		if err := reg.RegistrarConsentimento(profile.ID, cfg.Versao, false, evidenciaAceite(msg, msg.Body, "pedido_aceite_whatsapp")); err != nil {
			log.Printf("⚠️ [Termos] Falha ao registrar recusa de %s: %v", profile.ID, err)
		}
		enviar(msgAceiteRecusado(phone))
		return ProcessResult{Success: true, Reason: "termos_recusados"}, true
	}

	enviar(cfg.mensagemPedidoAceite(phone))
	return ProcessResult{Success: true, Reason: "termos_pendentes"}, true
}
