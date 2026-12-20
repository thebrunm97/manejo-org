package state

// O lado de quem recebe o convite para ajudar num sítio (ADR-012, etapa 3). Pode
// ser alguém que não lê: tudo sai também em áudio, e "sim" falado basta.

import (
	"context"
	"fmt"
	"log"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// Nome da conta enquanto a pessoa não diz o dela.
const nomeProvisorio = "Ajudante"

// TextoConvite é a primeira mensagem que a pessoa recebe. Diz só o primeiro nome
// de quem convidou, e nada sobre o sítio: o número pode estar errado.
func TextoConvite(telefone, nomeDeQuemPede string) string {
	texto := fmt.Sprintf(porPais(telefone,
		"Olá! 🌱 Aqui é o *ManejoORG*, o caderno de campo pelo WhatsApp.\n\n*%s* convidou você para anotar junto o trabalho do sítio. Você manda um áudio dizendo o que fez, e eu anoto no caderno.\n\nO que você mandar aqui fica guardado, e serviços de inteligência artificial de outras empresas me ajudam a entender os áudios e as mensagens.\n\nQuer participar? Responda *SIM* ou *NÃO*. Pode ser por áudio.",
		"Olá! 🌱 Aqui é o *ManejoORG*, o caderno de campo pelo WhatsApp.\n\n*%s* convidou-lhe para anotar junto o trabalho da machamba. Manda um áudio a dizer o que fez, e eu anoto no caderno.\n\nO que mandar aqui fica guardado, e serviços de inteligência artificial de outras empresas ajudam-me a entender os áudios e as mensagens.\n\nQuer participar? Responda *SIM* ou *NÃO*. Pode ser por áudio."), nomeDeQuemPede)
	if cfg := carregarTermosConfig(); cfg.Exigir {
		texto += "\n\n" + cfg.avisoAceiteNoCadastro(telefone)
	}
	return texto
}

// EnviarConvite manda o convite em texto e áudio. Um cadastro que a pessoa tenha
// começado é encerrado: o próximo "sim" dela responde ao convite.
func EnviarConvite(sbClient *supabase.Client, wpClient ports.ChannelSender, ttsClient ports.Synthesizer, hist *history.Manager, c supabase.Convite) error {
	if hist != nil {
		hist.ClearFSMState(c.Telefone)
	}
	return sendFeedback(sbClient, wpClient, ttsClient, "", c.Telefone, TextoConvite(c.Telefone, c.NomeDeQuemPede), true)
}

// conviteParaResponder devolve o convite que esta mensagem pode estar
// respondendo, ou nil. Só consulta o banco para quem não tem sítio nem ajuda em um.
func conviteParaResponder(ctx context.Context, sbClient *supabase.Client, hist *history.Manager, phone string, profile *supabase.Profile) *supabase.Convite {
	if sbClient == nil || hist == nil || phone == "" ||
		profile != nil && (profile.Ajudante || profile.PmoAtivoID != 0 || profile.PropriedadeAtivaID != 0) {
		return nil
	}
	c, err := sbClient.ConvitePorTelefone(ctx, phone)
	if err != nil {
		log.Printf("⚠️ [Ajudantes] convite de quem escreveu não consultado: %v", err)
		return nil
	}
	if c == nil {
		return nil
	}
	estado, _, _ := hist.GetFSMState(phone)
	if c.Pendente() {
		// Cadastro em andamento e convite ainda não enviado: termina o cadastro.
		if estado != StateInitial && c.EnviadoEm == nil {
			return nil
		}
		return c
	}
	if estado == StateInitial && c.EnviadoEm != nil && (c.Status == "cancelado" || c.Status == "expirado" || c.Status == "pendente") {
		return c
	}
	return nil
}

// responderAoConvite trata a mensagem de quem tem um convite. Enquanto ele está
// pendente, toda mensagem recebe a pergunta: um "sim" aqui só pode ser a ele.
func responderAoConvite(ctx context.Context, msg ports.IncomingEnvelope, c *supabase.Convite, phone, body string, profile *supabase.Profile,
	sbClient *supabase.Client, hist *history.Manager, enviar func(string)) (ProcessResult, bool) {
	diz := func(motivo, texto string) (ProcessResult, bool) {
		enviar(texto)
		return ProcessResult{Success: true, Reason: motivo}, true
	}
	r := respostaCurta(body)
	if !c.Pendente() {
		if !aceitouConvite(r) {
			return ProcessResult{}, false
		}
		return diz("convite_invalido", "Esse convite não vale mais. Peça para quem convidou você mandar outro.")
	}

	if c.EnviadoEm == nil {
		// Escreveu antes de o convite sair: a resposta já é o convite.
		reservado, err := sbClient.ReservarConvites(ctx, c.ID)
		if err != nil {
			log.Printf("⚠️ [Ajudantes] convite %s não reservado: %v", c.ID, err)
			return ProcessResult{}, false
		}
		if len(reservado) == 1 {
			return diz("convite_entregue", TextoConvite(phone, reservado[0].NomeDeQuemPede))
		}
	}

	falhou := func(onde string, err error) (ProcessResult, bool) {
		log.Printf("❌ [Ajudantes] convite %s, %s: %v", c.ID, onde, err)
		return diz("convite_falhou", "Tive um problema agora. Pode responder *SIM* de novo daqui a alguns minutos?")
	}

	switch {
	case recusouConvite(r):
		if _, err := sbClient.ResponderConvite(ctx, c.ID, phone, "", false); err != nil {
			return falhou("recusa", err)
		}
		return diz("convite_recusado", porPais(phone,
			"Tudo bem! Avisei que você não quer participar agora. Se um dia quiser usar o ManejoORG no seu próprio sítio, é só me chamar aqui.",
			"Está bem! Avisei que não quer participar agora. Se um dia quiser usar o ManejoORG na sua própria machamba, é só chamar-me aqui."))
	case !aceitouConvite(r):
		nome, err := sbClient.NomeDaPessoa(ctx, c.ConvidadoPor)
		if err != nil || nome == "" {
			nome = "Uma pessoa"
		}
		return diz("convite_perguntado", fmt.Sprintf(porPais(phone,
			"*%s* convidou você para anotar junto o trabalho do sítio. Quer participar? Responda *SIM* ou *NÃO*.",
			"*%s* convidou-lhe para anotar junto o trabalho da machamba. Quer participar? Responda *SIM* ou *NÃO*."), primeiroNome(nome)))
	}

	pessoa, criada := "", false
	if profile != nil {
		pessoa = profile.ID
	} else {
		nome := c.NomeInformado
		if nome == "" {
			nome = nomeProvisorio
		}
		u, err := sbClient.CreateAuthUserByPhone(phone, map[string]interface{}{"nome": nome, "telefone": phone, "origem": "whatsapp_convite"})
		if err != nil {
			return falhou("criar conta", err)
		}
		pessoa, criada = u.ID, true
	}
	desfazer := func() {
		if !criada {
			return
		}
		if err := sbClient.DeleteAuthUser(pessoa); err != nil {
			log.Printf("🔥 [Ajudantes] Usuário %s ficou sem vínculo, limpeza manual necessária: %v", pessoa, err)
		}
	}
	if criada {
		nome := c.NomeInformado
		if nome == "" {
			nome = nomeProvisorio
		}
		if _, err := sbClient.CreateBasicProfile(pessoa, nome); err != nil {
			desfazer()
			return falhou("criar perfil", err)
		}
	}
	status, err := sbClient.ResponderConvite(ctx, c.ID, phone, pessoa, true)
	if err != nil {
		desfazer()
		return falhou("aceite", err)
	}
	log.Printf("🤝 [Ajudantes] convite %s: %s (conta nova=%t)", c.ID, status, criada)
	switch status {
	case "aceito":
	case "indisponivel":
		desfazer()
		return diz("convite_indisponivel", porPais(phone,
			"Não deu para aceitar: este número já está ligado a um sítio aqui. Fale com quem convidou você.",
			"Não deu para aceitar: este número já está ligado a uma machamba aqui. Fale com quem fez o convite."))
	default:
		desfazer()
		return diz("convite_invalido", "Esse convite não vale mais. Peça para quem convidou você mandar outro.")
	}

	if criada {
		if err := sbClient.SetResponsePreference(phone, string(ports.PreferenceAudio)); err != nil {
			log.Printf("⚠️ [Ajudantes] resposta em áudio não guardada para %s: %v", pessoa, err)
		}
		if cfg := carregarTermosConfig(); cfg.Exigir {
			if err := sbClient.RegistrarConsentimento(pessoa, cfg.Versao, true, evidenciaAceite(msg, body, "convite_ajudante_whatsapp")); err != nil {
				log.Printf("⚠️ [Ajudantes] Aceite dos termos não registrado para %s: %v", pessoa, err)
			}
		}
	}
	texto := porPais(phone,
		"✅ Pronto! Agora é só me contar o que você fez no sítio, por áudio ou texto. Por exemplo: \"Colhi 20 quilos de couve na horta\".",
		"✅ Pronto! Agora é só contar-me o que fez na machamba, por áudio ou texto. Por exemplo: \"Colhi 20 quilos de couve na horta\".")
	if criada && c.NomeInformado == "" {
		hist.SetFSMState(phone, StateNomeAjudante, nil, nil)
		return diz("convite_aceito", strings.TrimSpace(texto)+"\n\nAntes, me diga: qual é o seu nome?")
	}
	return diz("convite_aceito", texto)
}
