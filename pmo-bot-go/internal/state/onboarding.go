package state

// Cadastro do produtor pelo próprio WhatsApp (DT-58).
//
// POR QUE ESTE ARQUIVO EXISTE
//
// Até aqui, um número desconhecido recebia "❌ WhatsApp não vinculado. Vincule
// via portal web." e o fluxo morria. Quem só usa WhatsApp — que é boa parte do
// público — precisava abrir um navegador, criar conta, achar um código de
// vínculo e voltar. Esse era o atrito que o DT-58 existe para remover.
//
// PROGRESSIVE PROFILING (Fatia 2)
//
// A primeira versão deste fluxo exigia nome, propriedade, área e talhão antes
// de liberar qualquer uso — quatro perguntas antes do produtor ver qualquer
// valor. Agora o único dado obrigatório é o nome: ele já cria o profile
// (`create_basic_profile`) e libera o uso do bot. Propriedade e áreas vêm logo
// depois, em perguntas que o produtor pode adiar: onboarding_sitio_br.go no
// Brasil e onboarding_machamba_mz.go em Moçambique.
//
// ESTRATÉGIA: EXTRAÇÃO ONE-SHOT, NÃO SLOT-FILLING
//
// O estado da FSM vive em memória (history.Manager, TTL 45min, perdido em
// restart). Por isso o desenho aqui tenta extrair o nome de QUALQUER
// mensagem, a cada mensagem: se a pessoa já mandar o nome de cara, cadastra
// na hora; perder o estado no meio, no pior caso, custa uma pergunta
// repetida — nunca um cadastro pela metade.
//
// O único momento que realmente depende de estado é a confirmação (o "SIM"
// precisa saber o que está sendo confirmado). Esse estado é curto, e se sumir
// o bot simplesmente reextrai e pergunta de novo.

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
	"os"
)

const (
	// StatePerguntaContaExistente: o bot pergunta se o usuário já tem conta.
	StatePerguntaContaExistente = "pergunta_conta_existente"
	// StateEscolhendoCanalVinculo: com SMS_OTP_ENABLED, o bot pergunta se o
	// vínculo será confirmado por e-mail ou por SMS.
	StateEscolhendoCanalVinculo = "escolhendo_canal_vinculo"
	// StateAguardandoEmail: o usuário disse que tem conta e o bot pediu o e-mail.
	StateAguardandoEmail = "aguardando_email"
	// StateAguardandoOTPEmail: o OTP foi enviado e o bot aguarda os 6 dígitos.
	StateAguardandoOTPEmail = "aguardando_otp_email"
	// StateAguardandoTelefoneVinculo: o usuário escolheu SMS e o bot pediu o
	// número de telefone cadastrado na conta (pode diferir do WhatsApp atual).
	StateAguardandoTelefoneVinculo = "aguardando_telefone_vinculo"
	// StateAguardandoOTPSMS: o OTP por SMS foi enviado e o bot aguarda os 6 dígitos.
	StateAguardandoOTPSMS = "aguardando_otp_sms"
	// StateAguardandoCadastro: o bot confirmou que é novo e espera os dados.
	StateAguardandoCadastro = "aguardando_cadastro"
	// StateConfirmandoCadastro: os dados foram extraídos e aguardam o SIM.
	StateConfirmandoCadastro = "confirmando_cadastro"
)

// DadosCadastro é o dado mínimo que create_basic_profile pede do produtor (o
// segundo parâmetro, p_user_id, o backend resolve sozinho). Propriedade,
// área e talhão ficam para a etapa de complementação futura — os campos
// continuam aqui, opcionais, para essa etapa reaproveitar a mesma extração
// sem precisar de um segundo schema.
type DadosCadastro struct {
	Nome            string  `json:"nome" jsonschema:"required,description=Nome completo do produtor rural"`
	PropriedadeNome string  `json:"propriedade_nome,omitempty" jsonschema:"description=Nome da propriedade ou sítio/fazenda, se mencionado (opcional nesta etapa)"`
	AreaHa          float64 `json:"area_ha,omitempty" jsonschema:"description=Área total da propriedade em hectares, se mencionada (opcional nesta etapa)"`
	TalhaoNome      string  `json:"talhao_nome,omitempty" jsonschema:"description=Nome do primeiro talhão/área de plantio, se mencionado (opcional nesta etapa)"`
}

// faltantes lista, em português, os campos ainda não preenchidos. Nesta
// etapa só o nome é exigido — o resto é preenchido depois, na complementação.
func (d DadosCadastro) faltantes() []string {
	var f []string
	if strings.TrimSpace(d.Nome) == "" {
		f = append(f, "o seu nome completo")
	}
	return f
}

func (d DadosCadastro) completo() bool { return len(d.faltantes()) == 0 }

const msgBoasVindas = `👋 Olá! Sou o assistente do *ManejoORG*.

Vi que este número ainda não está vinculado. Você já tem um cadastro feito por e-mail no nosso site? *(Responda Sim ou Não)*`

// smsOTPEnabled reporta se o vínculo por SMS pode ser oferecido.
//
// O envio de SMS depende de SMSSender estar configurado com um provedor real
// (ver sms_otp.go) — sem isso, SMSSender retorna erro explícito. Este flag
// existe para que o caminho por SMS só apareça pro produtor depois que um
// provedor de verdade estiver configurado em produção; até lá, o
// comportamento é idêntico ao de antes (só e-mail).
//
// O código em si é gerado/verificado por nós, não pelo /auth/v1/otp do
// GoTrue — aquele endpoint só integra com Twilio/Vonage/MessageBird/
// TextLocal, e a Africa's Talking (candidata mais forte pra Moçambique, com
// caminho pra USSD) não está nessa lista.
//
// Pensado para mercados com baixo acesso a e-mail/internet (ex.: Moçambique,
// onde SMS/USSD tipo *155# já é o canal do dia a dia) — ver nota em SMSSender
// (sms_otp.go).
func smsOTPEnabled() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("SMS_OTP_ENABLED")), "true")
}

const msgEscolhaCanalVinculo = `Posso confirmar de duas formas: *e-mail* (código de 6 dígitos no seu e-mail) ou *SMS* (código de 6 dígitos por mensagem de texto). Qual prefere? *(Responda EMAIL ou SMS)*`

const msgPedirTelefoneVinculo = `Beleza! Me diga o número de telefone que está cadastrado na sua conta (pode ser diferente deste WhatsApp), com DDD/código do país. Ex.: +258 84 123 4567`

const promptExtracaoCadastro = `Você extrai dados de cadastro de produtores rurais a partir de mensagens de WhatsApp.

Nomes de pessoas podem ser de qualquer origem — brasileira, árabe, japonesa, europeia, indígena. Não descarte um nome por ele não "soar brasileiro".

Primeiro decida "eh_cadastro": a mensagem está de fato fornecendo dados pessoais para criar um cadastro (nome do produtor, propriedade, área, talhão)? Perguntas técnicas, dúvidas sobre produção/manejo, saudações, pedidos de ajuda ou qualquer assunto que não seja "aqui estão meus dados" NÃO são cadastro — marque eh_cadastro=false e deixe nome vazio, mesmo que a frase contenha palavras parecidas com nomes próprios.

Só quando eh_cadastro=true extraia os campos abaixo. Extraia APENAS o que estiver explicitamente na mensagem. Nunca invente, nunca complete com suposição:
- nome: nome completo da PESSOA. Não confunda com o nome da propriedade.
- propriedade_nome: nome do sítio/fazenda/chácara, SE a mensagem mencionar. Não confunda com o nome da pessoa nem com o do talhão.
- area_ha: área em HECTARES, como número, SE a mensagem mencionar. Converta se vier em alqueire (1 alqueire paulista = 2.42 ha) ou em m² (10000 m² = 1 ha).
- talhao_nome: nome do talhão, lote, gleba ou área de plantio, SE a mensagem mencionar.

Campo ausente na mensagem = deixe de fora. É melhor omitir do que preencher errado: o nome vai virar o cadastro oficial do produtor.`

// promptExtracaoNomeDirecionado vale para o momento em que o bot ACABOU de
// pedir o nome completo — e só para ele.
//
// O prompt genérico acima é enviesado contra o falso positivo de propósito:
// no primeiro contato, uma dúvida técnica jamais pode virar cadastro. Aqui o
// contexto é o oposto. A pergunta foi feita, a resposta esperada é um nome, e
// nada é gravado sem o SIM da tela de conferência. Manter o viés genérico
// nesta etapa foi o que prendeu um produtor em loop (ver comentário do
// fast-path em HandleOnboarding), então aqui a dúvida se resolve a favor de
// aceitar.
const promptExtracaoNomeDirecionado = `Você extrai o nome de um produtor rural a partir da resposta dele no WhatsApp.

CONTEXTO IMPORTANTE: o assistente acabou de perguntar "me diz só o seu nome completo". A mensagem que você recebe é a resposta direta a essa pergunta.

Portanto, marque eh_cadastro=true e extraia o nome sempre que a mensagem contiver algo que possa ser um nome de pessoa. Nomes podem ser de qualquer origem — brasileira, árabe, japonesa, europeia, indígena — e podem vir sem sobrenome, com sobrenome repetido, tudo minúsculo ou tudo junto. Nada disso desqualifica um nome.

Marque eh_cadastro=false APENAS se a mensagem for claramente uma dessas coisas:
- uma pergunta (sobre preço, funcionamento, manejo, qualquer assunto);
- uma recusa explícita em informar o nome;
- uma mudança de assunto sem nenhum nome junto.

Além do nome, extraia também, SE a mensagem mencionar explicitamente:
- propriedade_nome: nome do sítio/fazenda/chácara. Não confunda com o nome da pessoa.
- area_ha: área em HECTARES, como número. Converta se vier em alqueire (1 alqueire paulista = 2.42 ha) ou em m² (10000 m² = 1 ha).
- talhao_nome: nome do talhão, lote, gleba ou área de plantio.

Nunca invente esses campos extras: campo ausente na mensagem = deixe de fora.`

// extracaoOnboarding é o formato pedido ao LLM: além dos dados em si, carrega
// a decisão de intenção (eh_cadastro) que impede uma pergunta de domínio
// qualquer de ser tratada como se fosse dado de cadastro.
type extracaoOnboarding struct {
	EhCadastro bool `json:"eh_cadastro" jsonschema:"required,description=true somente se a mensagem está fornecendo dados pessoais para criar um cadastro; false se for pergunta, dúvida, saudação ou qualquer outro assunto"`
	DadosCadastro
}

// extrairDadosCadastro roda a extração estruturada sobre a mensagem. O
// segundo retorno indica se o LLM entendeu a mensagem como dado de cadastro
// (ao contrário de uma pergunta de domínio, saudação etc.) — só nesse caso
// os dados devem ser usados para avançar o cadastro.
//
// nomeJaSolicitado diz se o bot já pediu o nome explicitamente. A extração é
// stateless — recebe só o texto da mensagem —, então sem esse sinal o modelo
// vê "Ahmed Mesalam" como duas palavras soltas, sem saber que são a resposta
// a uma pergunta. É essa cegueira que o parâmetro corrige, trocando o prompt
// por um que espera um nome.
func extrairDadosCadastro(ctx context.Context, llmClient LLMClient, texto string, nomeJaSolicitado bool) (DadosCadastro, bool, error) {
	var vazio DadosCadastro

	prompt := promptExtracaoCadastro
	if nomeJaSolicitado {
		prompt = promptExtracaoNomeDirecionado
	}

	dados, err := extrairEstruturado[extracaoOnboarding](ctx, llmClient, "dados_cadastro", prompt, texto)
	if err != nil {
		return vazio, false, fmt.Errorf("onboarding: %w", err)
	}
	return dados.DadosCadastro, dados.EhCadastro, nil
}

// resumoCadastro monta o texto de conferência mostrado antes de gravar.
func resumoCadastro(phone string, d DadosCadastro) string {
	return fmt.Sprintf(porPais(phone,
		"Confere pra mim se está certo:\n\n👤 *Nome:* %s\n\nPosso cadastrar assim? Em seguida pergunto sobre o sítio.",
		"Confirme se está certo:\n\n👤 *Nome:* %s\n\nPosso fazer o registo assim? A seguir pergunto onde fica a sua machamba."),
		d.Nome)
}

// ehConfirmacao reconhece um "sim" — tanto pelo botão quanto digitado.
//
// Aceita só a mensagem inteira, nunca por substring: a mesma lição do DT-29,
// onde aceitar trecho faria uma frase qualquer disparar uma ação silenciosa.
func ehConfirmacao(texto string) bool {
	switch strings.ToLower(strings.TrimSpace(texto)) {
	case "sim", "s", "ok", "confirmo", "pode", "isso", "correto", "certo":
		return true
	}
	return false
}

func ehNegacao(texto string) bool {
	switch strings.ToLower(strings.TrimSpace(texto)) {
	case "não", "nao", "n", "errado", "corrigir":
		return true
	}
	return false
}

// HandleOnboarding conduz o cadastro de um número ainda sem profile.
//
// Devolve tratado=false quando a mensagem não é do fluxo de cadastro (por
// exemplo o comando CONECTAR), deixando o chamador seguir com o que fazia.
func HandleOnboarding(
	ctx context.Context,
	msg ports.IncomingEnvelope,
	phone string,
	body string,
	respondWithAudio bool,
	sbClient *supabase.Client,
	wpClient ports.ChannelSender,
	ttsClient ports.Synthesizer,
	llmClient LLMClient,
	historyManager *history.Manager,
) (ProcessResult, bool) {
	if sbClient == nil || llmClient == nil || historyManager == nil {
		return ProcessResult{}, false
	}

	estado, ctxFSM, _ := historyManager.GetFSMState(phone)

	// ── Confirmação pendente ────────────────────────────────────────────────
	if estado == StateConfirmandoCadastro {
		if ehNegacao(body) {
			historyManager.SetFSMState(phone, StateAguardandoCadastro, nil, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, porPais(phone,
				"Sem problema! Me manda os dados de novo, do jeito certo desta vez. 🙂",
				"Sem problema! Envie-me o seu nome outra vez, como deve ficar. 🙂"), respondWithAudio)
			return ProcessResult{Success: true, Reason: "onboarding_corrigir"}, true
		}

		if ehConfirmacao(body) {
			dados, ok := dadosDoContexto(ctxFSM)
			if !ok {
				// Estado perdido (restart) ou corrompido: reextrai em vez de
				// gravar algo que não foi conferido.
				historyManager.SetFSMState(phone, StateAguardandoCadastro, nil, nil)
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, porPais(phone,
					"Desculpa, perdi os dados que você tinha mandado. Pode reenviar?",
					"Desculpe, perdi os dados que tinha enviado. Pode mandar o seu nome outra vez?"), respondWithAudio)
				return ProcessResult{Success: false, Reason: "onboarding_estado_perdido"}, true
			}
			return finalizarCadastro(phone, msg, dados, respondWithAudio, sbClient, wpClient, ttsClient, historyManager), true
		}

		// Nem sim nem não: pode ser uma correção já com os dados novos. Cai
		// para a extração abaixo em vez de insistir no botão.
	}

	// ── Cancelamento Genérico ───────────────────────────────────────────────
	if strings.ToUpper(strings.TrimSpace(body)) == "CANCELAR" {
		historyManager.SetFSMState(phone, "", nil, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, porPais(phone,
			"Operação cancelada. Mande um 'Oi' quando quiser recomeçar.",
			"Cancelado. Envie um 'Olá' quando quiser recomeçar."), respondWithAudio)
		return ProcessResult{Success: true, Reason: "cancelado"}, true
	}

	// ── OTP E-mail (Aguardando Código) ──────────────────────────────────────
	if estado == StateAguardandoOTPEmail {
		token := strings.TrimSpace(body)
		email, _ := ctxFSM["email"].(string)

		user, err := sbClient.VerifyEmailOTP(email, token)
		if err != nil {
			log.Printf("⚠️ [Onboarding] OTP inválido para %s: %v", email, err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "O código parece incorreto ou expirou. Tente novamente ou digite CANCELAR.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "otp_invalido"}, true
		}

		err = sbClient.LinkPhoneToUser(user.ID, phone)
		if err != nil {
			log.Printf("⚠️ [Onboarding] Erro ao vincular telefone %s: %v", phone, err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Erro interno ao vincular conta. Tente de novo mais tarde.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "erro_vincular"}, true
		}

		// Garante que a tabela 'profiles' também reflita a mudança, pois o roteador a utiliza
		err = sbClient.UpdateProfilePhone(user.ID, phone)
		if err != nil {
			if strings.Contains(err.Error(), "telefone_em_uso") {
				log.Printf("⚠️ [Onboarding] Colisão de perfil no OTP para %s: %v", phone, err)
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Este número de WhatsApp já está vinculado a outro perfil. Desvincule a conta anterior ou contate o suporte.", respondWithAudio)
				return ProcessResult{Success: false, Reason: "telefone_em_uso"}, true
			}
			log.Printf("⚠️ [Onboarding] Erro ao atualizar perfil para %s: %v", phone, err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Erro interno ao completar o vínculo. Tente de novo mais tarde.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "erro_vincular_perfil"}, true
		}

		historyManager.SetFSMState(phone, "", nil, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "✅ Pronto! Seu WhatsApp foi vinculado à sua conta com sucesso. Pode começar a usar!", respondWithAudio)
		return ProcessResult{Success: true, Reason: "conta_vinculada"}, true
	}

	// ── E-mail (Aguardando E-mail) ──────────────────────────────────────────
	if estado == StateAguardandoEmail {
		email := strings.ToLower(strings.TrimSpace(body))
		if !strings.Contains(email, "@") {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Isso não parece um e-mail válido. Por favor, digite seu e-mail do site:", respondWithAudio)
			return ProcessResult{Success: false, Reason: "email_invalido"}, true
		}

		err := sbClient.SendEmailOTP(email)
		if err != nil {
			log.Printf("⚠️ [Onboarding] Falha ao enviar OTP para %s: %v", email, err)
		}
		historyManager.SetFSMState(phone, StateAguardandoOTPEmail, map[string]interface{}{"email": email}, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Enviei um código de 6 dígitos para o seu e-mail (se ele existir no nosso sistema). Por favor, digite os 6 números aqui:", respondWithAudio)
		return ProcessResult{Success: true, Reason: "otp_enviado"}, true
	}

	// ── Escolha de Canal (E-mail vs SMS) ─────────────────────────────────────
	if estado == StateEscolhendoCanalVinculo {
		escolha := strings.ToLower(strings.TrimSpace(body))
		switch {
		case strings.Contains(escolha, "email") || strings.Contains(escolha, "e-mail"):
			historyManager.SetFSMState(phone, StateAguardandoEmail, nil, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Me diga qual é o e-mail que você usou no site para eu te enviar um código de segurança.", respondWithAudio)
			return ProcessResult{Success: true, Reason: "escolheu_email"}, true
		case strings.Contains(escolha, "sms"):
			historyManager.SetFSMState(phone, StateAguardandoTelefoneVinculo, nil, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, msgPedirTelefoneVinculo, respondWithAudio)
			return ProcessResult{Success: true, Reason: "escolheu_sms"}, true
		default:
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, msgEscolhaCanalVinculo, respondWithAudio)
			return ProcessResult{Success: true, Reason: "escolha_canal_nao_reconhecida"}, true
		}
	}

	// ── SMS: Telefone Cadastrado (Aguardando Telefone) ───────────────────────
	//
	// O telefone que o produtor informa aqui é o que está em profiles.telefone
	// na conta dele — pode ser diferente do WhatsApp de onde ele está falando
	// agora (aparelho emprestado, chip trocado etc.). O código é gerado e
	// verificado por nós (não pelo /auth/v1/otp do GoTrue): esse endpoint só
	// integra com Twilio/Vonage/MessageBird/TextLocal, e a Africa's Talking
	// (candidata mais forte pra Moçambique, com caminho pra USSD) não está
	// nessa lista — gerar/validar o código nós mesmos deixa o SMSSender livre
	// pra plugar qualquer provedor, sem depender do que o Supabase suporta.
	if estado == StateAguardandoTelefoneVinculo {
		telefoneCadastro := utils.SanitizePhone(body)
		if telefoneCadastro == "" {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Não consegui reconhecer esse número. Pode reenviar com DDD/código do país?", respondWithAudio)
			return ProcessResult{Success: false, Reason: "telefone_vinculo_invalido"}, true
		}

		perfilExistente, err := sbClient.GetProfileByPhone(telefoneCadastro)
		if err != nil || perfilExistente == nil {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From,
				"Não encontrei nenhuma conta com esse telefone. Confere o número ou digite CANCELAR pra tentar por e-mail.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "telefone_vinculo_nao_encontrado"}, true
		}

		codigo, err := gerarCodigoOTP()
		if err != nil {
			log.Printf("⚠️ [Onboarding] Falha ao gerar OTP SMS: %v", err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Erro interno ao preparar a confirmação por SMS. Tente de novo mais tarde.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "sms_gerar_otp_falhou"}, true
		}

		if err := SMSSender(ctx, telefoneCadastro, fmt.Sprintf("Seu código Manejo.ORG: %s (válido por 10 minutos)", codigo)); err != nil {
			// Falha aqui é permanente (nenhum provedor configurado), não
			// transitória — não adianta seguir como se tivesse enviado.
			log.Printf("⚠️ [Onboarding] Falha ao enviar OTP SMS para %s: %v", telefoneCadastro, err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From,
				"Não consegui enviar o SMS agora. Tente por e-mail ou mais tarde.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "sms_envio_falhou"}, true
		}

		historyManager.SetFSMState(phone, StateAguardandoOTPSMS, map[string]interface{}{
			"telefone_vinculo": telefoneCadastro,
			"user_id_vinculo":  perfilExistente.ID,
			"otp_hash":         hashCodigoOTP(codigo),
			"otp_expira_em":    time.Now().Add(otpSMSTTL).Format(time.RFC3339),
			"otp_tentativas":   0,
		}, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Enviei um código de 6 dígitos por SMS pra esse número. Digite os 6 números aqui:", respondWithAudio)
		return ProcessResult{Success: true, Reason: "otp_sms_enviado"}, true
	}

	// ── SMS: OTP (Aguardando Código) ──────────────────────────────────────────
	if estado == StateAguardandoOTPSMS {
		candidato := strings.TrimSpace(body)
		otpHash, _ := ctxFSM["otp_hash"].(string)
		userIDVinculo, _ := ctxFSM["user_id_vinculo"].(string)
		expiraStr, _ := ctxFSM["otp_expira_em"].(string)
		tentativas := tentativasOTPDoContexto(ctxFSM)

		expira, errParse := time.Parse(time.RFC3339, expiraStr)
		if otpHash == "" || userIDVinculo == "" || errParse != nil || time.Now().After(expira) {
			historyManager.SetFSMState(phone, StateEscolhendoCanalVinculo, nil, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "O código expirou. Vamos tentar de novo — "+msgEscolhaCanalVinculo, respondWithAudio)
			return ProcessResult{Success: false, Reason: "otp_sms_expirado"}, true
		}

		if tentativas >= otpSMSMaxTentativas {
			historyManager.SetFSMState(phone, StateEscolhendoCanalVinculo, nil, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Muitas tentativas erradas. Vamos recomeçar — "+msgEscolhaCanalVinculo, respondWithAudio)
			return ProcessResult{Success: false, Reason: "otp_sms_max_tentativas"}, true
		}

		if !codigoOTPConfere(otpHash, candidato) {
			ctxAtualizado := map[string]interface{}{
				"telefone_vinculo": ctxFSM["telefone_vinculo"],
				"user_id_vinculo":  userIDVinculo,
				"otp_hash":         otpHash,
				"otp_expira_em":    expiraStr,
				"otp_tentativas":   tentativas + 1,
			}
			historyManager.SetFSMState(phone, StateAguardandoOTPSMS, ctxAtualizado, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "O código parece incorreto. Tente novamente ou digite CANCELAR.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "otp_sms_invalido"}, true
		}

		user := &supabase.AuthUser{ID: userIDVinculo}

		// A partir daqui, mesmo desfecho do vínculo por e-mail: liga ESTE
		// WhatsApp (phone) à conta encontrada, não o telefone cadastrado.
		if err := sbClient.LinkPhoneToUser(user.ID, phone); err != nil {
			log.Printf("⚠️ [Onboarding] Erro ao vincular telefone %s: %v", phone, err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Erro interno ao vincular conta. Tente de novo mais tarde.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "erro_vincular"}, true
		}

		if err := sbClient.UpdateProfilePhone(user.ID, phone); err != nil {
			if strings.Contains(err.Error(), "telefone_em_uso") {
				log.Printf("⚠️ [Onboarding] Colisão de perfil no OTP SMS para %s: %v", phone, err)
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Este número de WhatsApp já está vinculado a outro perfil. Desvincule a conta anterior ou contate o suporte.", respondWithAudio)
				return ProcessResult{Success: false, Reason: "telefone_em_uso"}, true
			}
			log.Printf("⚠️ [Onboarding] Erro ao atualizar perfil para %s: %v", phone, err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Erro interno ao completar o vínculo. Tente de novo mais tarde.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "erro_vincular_perfil"}, true
		}

		historyManager.SetFSMState(phone, "", nil, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "✅ Pronto! Seu WhatsApp foi vinculado à sua conta com sucesso. Pode começar a usar!", respondWithAudio)
		return ProcessResult{Success: true, Reason: "conta_vinculada_sms"}, true
	}

	// ── Chegou por link de rede social ──────────────────────────────────────
	// Vale também para quem toca no link de novo no meio do cadastro.
	rede, resto := redeDeChegada(body)
	if rede != "" {
		log.Printf("📣 [Onboarding] Chegada por rede social: %s", rede)
		guardarChegada(phone, rede)
	}
	if rede != "" && !reApresentacao.MatchString(resto) {
		historyManager.SetFSMState(phone, StateAguardandoCadastro, nil, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, boasVindasRede(phone, rede, body, resto, respondWithAudio), respondWithAudio)
		return ProcessResult{Success: true, Reason: "onboarding_rede_social"}, true
	}

	// ── Pergunta Conta Existente ────────────────────────────────────────────
	if estado == StatePerguntaContaExistente || (estado == StateAguardandoCadastro && ehJaTemConta(body)) {
		if ehConfirmacao(body) || ehJaTemConta(body) {
			if smsOTPEnabled() {
				historyManager.SetFSMState(phone, StateEscolhendoCanalVinculo, nil, nil)
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, msgEscolhaCanalVinculo, respondWithAudio)
				return ProcessResult{Success: true, Reason: "escolha_canal_vinculo"}, true
			}
			historyManager.SetFSMState(phone, StateAguardandoEmail, nil, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Legal! Me diga qual é o e-mail que você usou no site para eu te enviar um código de segurança.", respondWithAudio)
			return ProcessResult{Success: true, Reason: "iniciou_vinculo"}, true
		} else if ehNegacao(body) {
			historyManager.SetFSMState(phone, StateAguardandoCadastro, nil, nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, porPais(phone,
				"Perfeito, vou criar o seu agora mesmo. Me diz só o seu *nome completo* pra gente começar:",
				"Muito bem, vamos fazer o seu registo agora. Para começar, diga-me o seu *nome completo*:"), respondWithAudio)
			return ProcessResult{Success: true, Reason: "iniciou_novo_cadastro"}, true
		} else {
			if pareceConterDados(body) {
				historyManager.SetFSMState(phone, StateAguardandoCadastro, nil, nil)
			} else {
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, porPais(phone,
					"Você já tem um cadastro feito por e-mail no nosso site? (Responda SIM ou NÃO)",
					"Já tem uma conta criada por e-mail no nosso site? (Responda SIM ou NÃO)"), respondWithAudio)
				return ProcessResult{Success: true, Reason: "pergunta_nao_respondida"}, true
			}
		}
	}

	// ── Primeiro contato ────────────────────────────────────────────────────
	// Uma saudação curta não carrega dados de cadastro; gastar uma chamada de
	// LLM nela seria desperdício. Só tenta extrair se a mensagem tiver
	// substância ou se já estivermos no meio do cadastro.
	if estado == "" && !pareceConterDados(body) {
		historyManager.SetFSMState(phone, StatePerguntaContaExistente, nil, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, boasVindas(phone, body, respondWithAudio), respondWithAudio)
		return ProcessResult{Success: true, Reason: "onboarding_iniciado"}, true
	}

	// ── Fast-path: resposta direta à pergunta do nome ───────────────────────
	//
	// Incidente em produção (6/9): o bot perguntou "me diz só o seu nome
	// completo", o produtor respondeu "Ahmed Mesalam" e o classificador
	// eh_cadastro devolveu false. Ele tentou mais duas vezes, variando a
	// grafia, e recebeu a mesma recusa — um loop sem saída, porque toda
	// tentativa correta produzia a mesma classificação errada.
	//
	// Uma mensagem com cara de nome puro, nesta etapa, nem chega ao LLM:
	// responde na hora, não gasta cota e não depende de o modelo achar que o
	// nome "parece" de produtor rural brasileiro. O risco de aceitar demais é
	// baixo porque a gravação ainda depende do SIM de conferência.
	// "Meu nome é Ana Silva" também não precisa da IA (nem de mandar o nome a ela).
	nome := nomeDaApresentacao(body)
	if nome == "" && estado == StateAguardandoCadastro && pareceNomeProprio(body) && !reApresentacao.MatchString(strings.TrimSpace(body)) {
		nome = strings.TrimSpace(body)
	}
	if nome != "" {
		dados := DadosCadastro{Nome: nome}
		return pedirConfirmacao(phone, msg, dados, resumoCadastro(phone, dados), "onboarding_nome_direto",
			respondWithAudio, sbClient, wpClient, ttsClient, historyManager), true
	}

	// ── Extração ────────────────────────────────────────────────────────────
	dados, ehCadastro, err := extrairDadosCadastro(ctx, llmClient, body, estado == StateAguardandoCadastro)
	if err != nil {
		log.Printf("⚠️ [Onboarding] Falha ao extrair dados de %s: %v", phone, err)
		historyManager.SetFSMState(phone, StateAguardandoCadastro, nil, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From,
			porPais(phone,
				"Não consegui entender os dados. Pode mandar de novo, com nome, propriedade, hectares e talhão?",
				"Não consegui perceber os dados. Pode enviar outra vez o seu nome completo?"), respondWithAudio)
		return ProcessResult{Success: false, Reason: "onboarding_extracao_falhou"}, true
	}

	if !ehCadastro {
		if estado == StateAguardandoCadastro {
			// Já pedimos o nome explicitamente; a mensagem não é dado de
			// cadastro (pode ser uma dúvida, um desvio de assunto etc.).
			tentativas := tentativasDoContexto(ctxFSM) + 1

			// Escape hatch. Repetir a mesma frase indefinidamente foi
			// exatamente o que travou um produtor em produção: ele não tinha
			// como saber o que mudar, porque não havia nada de errado com a
			// resposta dele. Na segunda recusa seguida, paramos de insistir e
			// oferecemos o texto cru como proposta de nome — quem decide é o
			// produtor, no SIM/NÃO, e nada é gravado sem esse aceite.
			if tentativas >= 2 && strings.TrimSpace(body) != "" {
				log.Printf("⚠️ [Onboarding] Extração recusou %d vezes seguidas para %s; oferecendo o texto cru como nome", tentativas, phone)
				dados := DadosCadastro{Nome: strings.TrimSpace(body)}
				resumo := fmt.Sprintf(
					porPais(phone,
						"Só pra eu não errar: quer que eu cadastre o seu nome exatamente como *%s*?",
						"Só para eu não errar: quer que registe o seu nome exatamente como *%s*?"),
					dados.Nome)
				return pedirConfirmacao(phone, msg, dados, resumo, "onboarding_nome_ultima_tentativa",
					respondWithAudio, sbClient, wpClient, ttsClient, historyManager), true
			}

			historyManager.SetFSMState(phone, StateAguardandoCadastro, contextoDeTentativas(tentativas), nil)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From,
				porPais(phone,
					"Não consegui identificar seu nome nessa mensagem. Pode me mandar só o seu nome completo?",
					"Não consegui identificar o seu nome nesta mensagem. Pode enviar-me só o seu nome completo?"), respondWithAudio)
			return ProcessResult{Success: true, Reason: "onboarding_nao_e_cadastro"}, true
		}
		// Primeiro contato: a heurística achou que parecia cadastro, mas não
		// era (ex.: uma pergunta técnica transcrita de áudio). Segue o fluxo
		// normal perguntando se já existe conta por e-mail, em vez de tentar
		// registrar dados que não foram de fato fornecidos.
		historyManager.SetFSMState(phone, StatePerguntaContaExistente, nil, nil)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, boasVindas(phone, body, respondWithAudio), respondWithAudio)
		return ProcessResult{Success: true, Reason: "onboarding_pergunta_conta"}, true
	}

	if !dados.completo() {
		historyManager.SetFSMState(phone, StateAguardandoCadastro, contextoDosDados(dados), nil)
		faltam := dados.faltantes()
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From,
			fmt.Sprintf(porPais(phone, "Quase lá! Ainda preciso de: %s.", "Quase pronto! Ainda preciso de: %s."), strings.Join(faltam, ", ")), respondWithAudio)
		return ProcessResult{Success: true, Reason: "onboarding_incompleto"}, true
	}

	// ── Conferência ─────────────────────────────────────────────────────────
	return pedirConfirmacao(phone, msg, dados, resumoCadastro(phone, dados), "onboarding_aguardando_confirmacao",
		respondWithAudio, sbClient, wpClient, ttsClient, historyManager), true
}

// pedirConfirmacao guarda os dados extraídos e manda a tela de conferência.
//
// O texto do resumo vem de fora porque nem todo caminho até aqui tem a mesma
// confiança no que extraiu: o fluxo normal afirma ("confere pra mim"), e o
// escape hatch pergunta ("quer que eu cadastre exatamente assim?"). O que os
// dois compartilham — e o que torna seguro ser permissivo antes deste ponto —
// é que nada é gravado sem o SIM.
func pedirConfirmacao(
	phone string,
	msg ports.IncomingEnvelope,
	dados DadosCadastro,
	resumo string,
	reason string,
	respondWithAudio bool,
	sbClient *supabase.Client,
	wpClient ports.ChannelSender,
	ttsClient ports.Synthesizer,
	historyManager *history.Manager,
) ProcessResult {
	historyManager.SetFSMState(phone, StateConfirmandoCadastro, contextoDosDados(dados), nil)

	// Só texto: os botões interativos (OutboundTypeButtons) não aparecem no
	// WhatsApp do produtor pela Evolution — o envio "dá certo", mas chega uma
	// mensagem com "É só tocar em SIM ou NÃO" e nada para tocar (visto em
	// produção em 2026-10-09).
	// Com a trava de termos ligada, o SIM do cadastro vale como aceite (e é
	// registrado em finalizarCadastro) — por isso o aviso vem junto.
	pergunta := resumo + "\n\nResponda *SIM* ou *NÃO*."
	if cfg := carregarTermosConfig(); cfg.Exigir {
		pergunta += "\n\n" + cfg.avisoAceiteNoCadastro(phone)
	}
	sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, pergunta, respondWithAudio)

	return ProcessResult{Success: true, Reason: reason}
}

// finalizarCadastro cria o usuário e grava o cadastro.
func finalizarCadastro(
	phone string,
	msg ports.IncomingEnvelope,
	dados DadosCadastro,
	respondWithAudio bool,
	sbClient *supabase.Client,
	wpClient ports.ChannelSender,
	ttsClient ports.Synthesizer,
	historyManager *history.Manager,
) ProcessResult {
	usuario, err := sbClient.CreateAuthUserByPhone(phone, origemDoCadastro(phone, dados.Nome))
	if err != nil {
		log.Printf("❌ [Onboarding] Falha ao criar usuário para %s: %v", phone, err)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From,
			porPais(phone,
				"Tive um problema para criar seu cadastro. Pode tentar de novo daqui a pouco?",
				"Tive um problema ao fazer o seu registo. Pode tentar outra vez daqui a pouco?"), respondWithAudio)
		return ProcessResult{Success: false, Reason: "onboarding_auth_falhou"}
	}

	// É aqui que o número da conta entra em profiles.telefone, por onde o bot
	// reconhece o produtor nas mensagens seguintes.
	_, err = sbClient.CreateBasicProfile(usuario.ID, dados.Nome)
	if err != nil {
		// Compensação: sem isto, o usuário fica órfão em auth.users e a
		// próxima mensagem tentaria criar OUTRO, acumulando lixo a cada
		// tentativa — e `profiles.telefone` é UNIQUE, então o cadastro
		// seguinte falharia de um jeito difícil de diagnosticar.
		log.Printf("❌ [Onboarding] RPC falhou para %s, desfazendo usuário %s: %v", phone, usuario.ID, err)
		if errDel := sbClient.DeleteAuthUser(usuario.ID); errDel != nil {
			log.Printf("🔥 [Onboarding] Usuário %s ficou órfão em auth.users — limpeza manual necessária: %v", usuario.ID, errDel)
		}
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From,
			porPais(phone,
				"Tive um problema para salvar seu cadastro. Pode tentar de novo daqui a pouco?",
				"Tive um problema ao guardar o seu registo. Pode tentar outra vez daqui a pouco?"), respondWithAudio)
		return ProcessResult{Success: false, Reason: "onboarding_rpc_falhou"}
	}

	historyManager.ClearFSMState(phone)

	// O SIM da confirmação veio junto do aviso dos termos (pedirConfirmacao).
	// Se a gravação falhar, a trava de handleAceiteTermos pede o aceite de
	// novo na próxima mensagem: nada fica sem consentimento registrado.
	if cfg := carregarTermosConfig(); cfg.Exigir {
		if errAceite := sbClient.RegistrarConsentimento(usuario.ID, cfg.Versao, true,
			evidenciaAceite(msg, msg.Body, "confirmacao_cadastro_whatsapp")); errAceite != nil {
			log.Printf("⚠️ [Onboarding] Aceite dos termos não registrado para %s: %v", usuario.ID, errAceite)
		}
	}

	// As perguntas seguintes vêm aqui mesmo: em Moçambique o distrito e a
	// província (onboarding_machamba_mz.go), no Brasil o sítio e as áreas
	// (onboarding_sitio_br.go). Antes delas, texto ou áudio; sem TTS não há
	// o que escolher.
	etapa := &etapaFormato{
		phone:   phone,
		profile: &supabase.Profile{ID: usuario.ID, Nome: dados.Nome},
		sb:      sbClient,
		hist:    historyManager,
		enviar: func(texto string, comAudio bool) {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, texto, comAudio)
		},
	}
	abertura := fmt.Sprintf(porPais(phone, "✅ *Cadastro criado, %s!*\n\n", "✅ *Registo feito, %s!*\n\n"), primeiroNome(dados.Nome))
	sitio := strings.TrimSpace(dados.PropriedadeNome)
	if ttsClient != nil {
		etapa.perguntar(abertura, sitio, 0)
	} else {
		etapa.seguir(abertura, sitio, respondWithAudio)
	}

	log.Printf("🎉 [Onboarding] Produtor cadastrado pelo WhatsApp: phone=%s user=%s", phone, usuario.ID)
	return ProcessResult{Success: true, Reason: "onboarding_concluido"}
}

// boasVindas abre o cadastro. Se a primeira mensagem pedia outra coisa, ela
// fica guardada para depois, e o produtor fica sabendo.
func boasVindas(phone, body string, audio bool) string {
	texto := porPais(phone, msgBoasVindas, msgBoasVindasMZ)
	if GuardarPergunta(phone, body, audio) {
		texto += avisoPerguntaGuardada(phone)
	}
	return texto
}

func primeiroNome(nome string) string {
	if p := strings.Fields(strings.TrimSpace(nome)); len(p) > 0 {
		return p[0]
	}
	return nome
}

// pareceConterDados evita gastar uma chamada de LLM com "oi" ou "bom dia".
// Erra deliberadamente para o lado de tentar: um falso positivo custa uma
// extração barata, um falso negativo faz o produtor repetir a mensagem inteira.
func pareceConterDados(texto string) bool {
	t := strings.TrimSpace(texto)
	if len([]rune(t)) < 15 {
		return false
	}
	return strings.ContainsAny(t, "0123456789") || strings.Contains(t, ",") || len(strings.Fields(t)) >= 5
}

// saudacoesOnboarding espelha a lista do greeting guard em fsm.go. Duplicar
// oito palavras é mais barato do que acoplar os dois arquivos: o guard existe
// para não gastar LLM com "oi", e esta lista para não cadastrar ninguém
// chamado "Bom dia".
var saudacoesOnboarding = map[string]bool{
	"oi": true, "ola": true, "bom dia": true, "boa tarde": true,
	"boa noite": true, "eai": true, "hello": true, "hi": true,
	"tudo bem": true, "obrigado": true, "obrigada": true, "valeu": true,
}

// palavrasQueNaoIniciamNome corta as recusas óbvias que passariam pelo filtro
// de formato por serem só letras — "quanto custa", "nao sei", "quero ajuda".
var palavrasQueNaoIniciamNome = map[string]bool{
	"quanto": true, "quando": true, "onde": true, "como": true, "qual": true,
	"quem": true, "porque": true, "por": true, "quero": true, "preciso": true,
	"tenho": true, "sou": true, "voce": true, "vc": true, "ajuda": true,
	"nao": true, "sim": true, "ainda": true, "esqueci": true, "cadastro": true,
}

// pareceNomeProprio diz se a mensagem tem forma de nome de pessoa, para o bot
// aceitá-la sem consultar o LLM quando acabou de pedir o nome.
//
// Erra deliberadamente para o lado de aceitar, e pode: o passo seguinte é a
// tela de conferência, então um falso positivo custa um "NÃO" do produtor,
// enquanto um falso negativo o devolve ao loop que este código existe para
// eliminar. O teste é de FORMATO, nunca de plausibilidade cultural — foi
// justamente julgar plausibilidade que rejeitou "Ahmed Mesalam" três vezes.
func pareceNomeProprio(texto string) bool {
	t := strings.TrimSpace(texto)
	if t == "" {
		return false
	}

	runas := []rune(t)
	if len(runas) < 2 || len(runas) > 60 {
		return false
	}

	campos := strings.Fields(t)
	if len(campos) > 5 {
		return false
	}

	// Só letras e os separadores que aparecem em nomes reais. Qualquer dígito,
	// vírgula ou pontuação de pergunta indica outra coisa — dados de
	// propriedade, uma dúvida, um endereço.
	for _, r := range runas {
		if unicode.IsLetter(r) || unicode.IsSpace(r) || r == '-' || r == '\'' || r == '’' {
			continue
		}
		return false
	}

	if ehConfirmacao(t) || ehNegacao(t) {
		return false
	}

	normalizado := utils.Normalize(t)
	if saudacoesOnboarding[normalizado] {
		return false
	}
	if palavrasQueNaoIniciamNome[utils.Normalize(campos[0])] {
		return false
	}

	return true
}

// tentativasDoContexto lê o contador de recusas seguidas na etapa do nome.
// Estado ausente ou corrompido conta como zero: perder o contador só custa
// uma repetição a mais, nunca um cadastro errado.
func tentativasDoContexto(ctxFSM map[string]interface{}) int {
	if ctxFSM == nil {
		return 0
	}
	// O contexto da FSM passa por JSON, então o número volta como float64.
	switch v := ctxFSM["tentativas_nome"].(type) {
	case float64:
		return int(v)
	case int:
		return v
	}
	return 0
}

// tentativasOTPDoContexto lê o contador de tentativas erradas de OTP por SMS
// — mesmo raciocínio do tentativasDoContexto acima, chave diferente.
func tentativasOTPDoContexto(ctxFSM map[string]interface{}) int {
	if ctxFSM == nil {
		return 0
	}
	switch v := ctxFSM["otp_tentativas"].(type) {
	case float64:
		return int(v)
	case int:
		return v
	}
	return 0
}

// contextoDeTentativas monta o contexto que preserva o contador entre
// mensagens. Qualquer avanço do fluxo grava outro contexto e, com isso, zera
// a contagem — que é o comportamento desejado: o contador mede recusas
// *consecutivas*.
func contextoDeTentativas(n int) map[string]interface{} {
	return map[string]interface{}{"tentativas_nome": n}
}

// contextoDosDados serializa os dados para o contexto da FSM.
func contextoDosDados(d DadosCadastro) map[string]interface{} {
	b, err := json.Marshal(d)
	if err != nil {
		return nil
	}
	var m map[string]interface{}
	if err := json.Unmarshal(b, &m); err != nil {
		return nil
	}
	return map[string]interface{}{"cadastro": m}
}

// dadosDoContexto faz o caminho inverso, tolerando estado ausente/corrompido.
func dadosDoContexto(ctxFSM map[string]interface{}) (DadosCadastro, bool) {
	var d DadosCadastro
	if ctxFSM == nil {
		return d, false
	}
	bruto, ok := ctxFSM["cadastro"]
	if !ok {
		return d, false
	}
	b, err := json.Marshal(bruto)
	if err != nil {
		return d, false
	}
	if err := json.Unmarshal(b, &d); err != nil {
		return d, false
	}
	return d, d.completo()
}

var reApresentacao = regexp.MustCompile(`(?i)^(?:(?:oi|ol[aá]|bom dia|boa tarde|boa noite)[,.!]*\s+)?(?:(?:o )?meu nome(?: completo)? (?:é|e)|(?:eu )?me chamo|chamo-me)\s+(.+)$`)

// palavrasForaDeNome mostram que a frase continua depois do nome ("me chamo Ana
// e quero ajuda", "me chamo Ana do sítio Boa Vista"): aí quem lê é a IA.
var palavrasForaDeNome = map[string]bool{
	"e": true, "moro": true, "aqui": true, "produtor": true, "produtora": true, "agricultor": true, "agricultora": true,
	"machamba": true, "com": true, "em": true, "para": true, "gostaria": true, "trabalho": true,
}

// nomeDaApresentacao lê o nome em "meu nome é Ana Silva"; "" se a mensagem não
// for só isso.
func nomeDaApresentacao(texto string) string {
	m := reApresentacao.FindStringSubmatch(strings.Trim(strings.TrimSpace(texto), ".! "))
	if m == nil || !pareceNomeProprio(m[1]) {
		return ""
	}
	for _, p := range strings.Fields(m[1]) {
		p = utils.Normalize(p)
		if palavrasForaDeNome[p] || palavrasQueNaoIniciamNome[p] || palavrasDeSitio[p] {
			return ""
		}
	}
	return strings.TrimSpace(m[1])
}
