package state // State machine and intent routing logic.

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"runtime/debug"
	"strings"
	"sync"
	"time"

	"github.com/Flagsmith/flagsmith-go-client/v3"
	"github.com/thebrunm97/pmo-bot-go/internal/groq"
	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
	"golang.org/x/sync/errgroup"
)

// LLMClient é a interface estreita com os métodos de llm.LLMProvider
// efetivamente usados pelo pacote state (FSM, orquestrador e handlers
// especializados). Segue a convenção de "Segregated Interfaces" já
// adotada em internal/ports/database.go: em vez de receber a interface
// "gorda" llm.LLMProvider (9 métodos), o pacote declara aqui apenas o
// subconjunto de que precisa. Qualquer implementação de llm.LLMProvider
// satisfaz esta interface automaticamente (regra de superconjunto).
type LLMClient interface {
	GenerateContent(ctx context.Context, req llm.ContentRequest) (llm.RespostaAgnostica, error)
	ClassifyIntent(ctx context.Context, text string) (llm.UnifiedIntentResult, string, error)
	AskSimple(ctx context.Context, question string, systemInstruction string) (string, string, error)
	DescribeImage(ctx context.Context, imageBytes []byte, mimeType string) (string, string, error)
	ModelName() string
}

// ProcessResult gives insight into what happened (useful for tests/metrics)
type ProcessResult struct {
	Success       bool
	Reason        string
	TransactionID interface{}

	assunto string // da resposta da IA; ver avisoDoAudio
}

type RouterConfig struct {
	EnableFastRouter       bool
	EnableFastRouterShadow bool
	FastRouterTimeoutMS    int
}

// Uma trava por conversa, removida quando ninguém a usa (DT-112). Antes era um
// sync.Map que só crescia: uma entrada para cada conversa já vista, para sempre.
// Com contagem de referências, o mapa só guarda as conversas em processamento
// ou na fila da trava naquele instante.
type travaSessao struct {
	mu   sync.Mutex
	refs int
}

var (
	sessionMapMu sync.Mutex
	sessionLocks = map[string]*travaSessao{}
)

// lockSession trava a conversa e devolve a função que destrava e libera a
// entrada do mapa se for a última referência.
func lockSession(key string) (unlock func()) {
	sessionMapMu.Lock()
	t := sessionLocks[key]
	if t == nil {
		t = &travaSessao{}
		sessionLocks[key] = t
	}
	t.refs++
	sessionMapMu.Unlock()

	t.mu.Lock()
	return func() {
		t.mu.Unlock()
		sessionMapMu.Lock()
		t.refs--
		if t.refs == 0 {
			delete(sessionLocks, key)
		}
		sessionMapMu.Unlock()
	}
}

// ProcessMessage orchestrates the flow:
// LID -> Phone -> Profile -> Media Handling -> State Logic -> Extraction -> Intent Routing
func ProcessMessage(ctx context.Context, msg ports.IncomingEnvelope, sbClient *supabase.Client, groqClient *groq.Client, wpClient ports.ChannelSender, llmClient LLMClient, ttsClient ports.Synthesizer, mcpServer *mcp.Server, historyManager *history.Manager, flgClient *flagsmith.Client, routerCfg RouterConfig, memoryCache ports.MemoryCacheService) (res ProcessResult) {
	defer func() {
		if r := recover(); r != nil {
			// Com o stack: sem ele o log dizia só "nil pointer dereference",
			// sem nenhuma pista de onde (achado ao rodar os testes E2E).
			log.Printf("🔥 [FSM-PANIC] Erro interno catastrófico: %v\n%s", r, debug.Stack())
			res = ProcessResult{Success: false, Reason: "internal_panic"}
		}
	}()

	startTime := time.Now()
	if msg.RawPayloadID != "" {
		ctx = context.WithValue(ctx, "raw_payload_id", msg.RawPayloadID)
	}
	if msg.RawPayloadID != "" {
		ctx = context.WithValue(ctx, "raw_payload_id", msg.RawPayloadID)
	}
	var respondWithAudio = ports.ResolveResponseMode(msg)

	// Resolve phone early to log greetings correctly
	var phone string
	if sbClient != nil {
		phone, _ = sbClient.ResolvePhone(msg.From)
	}
	ctx = utils.ComFusoDoTelefone(ctx, phone)

	// 0. Mutex Locking for Concurrency Safety (State-Level Lock)
	// We lock based on the ConversationID.
	lockKey := msg.ConversationID
	if lockKey == "" {
		lockKey = msg.From
	}
	defer lockSession(lockKey)()

	// 0. Ultra-Low Latency Greeting Guard (Immediate response for text greetings)
	//
	// Só dispara para quem já tem cadastro: para um número desconhecido, uma
	// saudação pura ("oi", "boa tarde") é o primeiro contato e precisa cair no
	// onboarding (HandleOnboarding manda a pergunta "você já tem cadastro?"),
	// não numa resposta genérica que trava o produtor num loop sem nunca
	// perguntar sobre o cadastro (incidente em produção, DT — onboarding
	// nunca começava se a primeira mensagem fosse uma saudação).
	var profileParaGuard *supabase.Profile
	if sbClient != nil && phone != "" {
		profileParaGuard, _ = sbClient.GetProfileByPhone(phone)
	}

	// Popula ConversationID assim que há perfil para vincular a conversa.
	// tenantID vazio de propósito: tenant por conversa depende do ADR-010
	// (multitenancy), ainda "Proposto" — ver comentário em
	// GetOrCreateConversation. Best-effort: uma falha aqui não pode travar o
	// atendimento, e o restante do fluxo já sabe cair para msg.From quando
	// ConversationID vem vazio (era o comportamento de sempre).
	if profileParaGuard != nil && sbClient != nil {
		if convID, errConv := sbClient.GetOrCreateConversation(ctx, "", profileParaGuard.ID, "whatsapp", phone); errConv == nil {
			msg.ConversationID = convID
		} else {
			log.Printf("⚠️ [FSM] Falha ao resolver conversationID para %s: %v", phone, errConv)
		}
	}

	// 0.0 Aceite dos Termos e da Política de Privacidade (LGPD, auditoria B5).
	// Antes de qualquer processamento: enquanto o produtor não aceita, o áudio
	// não vai para transcrição e o texto não chega ao LLM. Ver termos.go.
	if profileParaGuard != nil && sbClient != nil {
		if res, tratado := handleAceiteTermos(carregarTermosConfig(), msg, phone, profileParaGuard, sbClient, wpClient); tratado {
			return res
		}
	}

	// Quem foi convidado para ajudar num sítio (ADR-012): um "oi" aqui recebe o
	// convite, não a saudação.
	convite := conviteParaResponder(ctx, sbClient, historyManager, phone, profileParaGuard)

	if profileParaGuard != nil && !msg.IsAudio && !msg.IsImage && msg.Body != "" && !convite.Pendente() {
		cleanBody := strings.ToUpper(strings.TrimSpace(msg.Body))
		greetings := map[string]bool{
			"OI": true, "OLA": true, "OLÁ": true, "BOM DIA": true,
			"BOA TARDE": true, "BOA NOITE": true, "EAI": true, "EAÍ": true,
			"HELLO": true, "HI": true,
		}
		// Match pure greeting or greeting with exclamation/dot
		base := strings.TrimRight(cleanBody, "!.")
		if greetings[base] {
			log.Printf("⚡ [FSM] Ultra-Fast Greeting Guard: intercepted '%s'", cleanBody)

			env := ports.OutboundEnvelope{
				ConversationID: msg.ConversationID,
				To:             msg.From,
				Type:           ports.OutboundTypeText,
				Text:           msgSaudacao(phone),
			}
			wpClient.Send(context.Background(), env)

			if sbClient != nil && phone != "" {
				utils.SafeGo("fsm-greeting-guard-log", func() {
					dbCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
					defer cancel()
					_ = sbClient.InsertMessage(dbCtx, supabase.MessageInsert{
						Phone:   phone,
						Content: msg.Body,
						Role:    "user",
					})
					_ = sbClient.InsertMessage(dbCtx, supabase.MessageInsert{
						Phone:   phone,
						Content: msgSaudacao(phone),
						Role:    "assistant",
					})
				})
			}
			return ProcessResult{Success: true, Reason: "greeting_guard_ultra"}
		}
	}

	// Ajuda (DT-173): texto fixo, sem IA. Não mexe no que estiver em andamento.
	temFoto := msg.IsImage || ports.TemFoto(msg.Body)
	if profileParaGuard != nil && !temFoto && !convite.Pendente() && PedeAjuda(msg.Body) {
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, msgAjuda(phone, respondWithAudio, profileParaGuard.Ajudante), respondWithAudio)
		return ProcessResult{Success: true, Reason: "ajuda"}
	}

	// 0.1 Comando de preferência de formato (DT-29).
	//
	// Vem logo depois do greeting guard e antes de qualquer chamada de LLM,
	// pelo mesmo motivo: interpretar "modo texto" com um modelo gastaria uma
	// chamada, uma cota e alguns segundos para reconhecer duas palavras fixas.
	//
	// Fica fora do bloco do greeting guard porque a condição é diferente: um
	// produtor pode perfeitamente MANDAR um áudio dizendo "modo texto", e
	// nesse caso o comando chega aqui já transcrito, com IsAudio falso.
	//
	// No cadastro, a mesma frase responde à pergunta do formato, e a conversa
	// segue dali (ver onboarding_formato.go).
	escolhendoFormato := false
	if historyManager != nil && profileParaGuard != nil {
		st, _, _ := historyManager.GetFSMState(phone)
		escolhendoFormato = st == StateEscolhendoFormato
	}
	if msg.Body != "" && !temFoto && !escolhendoFormato {
		if res, tratado := handlePreferenceCommand(msg.Body, msg.From, phone, sbClient, wpClient, ttsClient); tratado {
			return res
		}
	}

	// 1. Context Resolution & Authentication
	profile := profileParaGuard

	body := msg.Body

	// 2. Multimodal Parts Collection
	var routerText string

	// 2a. Media Processing (Audio/Image)
	if msg.IsAudio {
		log.Printf("[AUDIO-DEBUG] Iniciando processamento de áudio (ID: %s)", msg.ID)
		audioBytes, audioMimeType, err := wpClient.DownloadMedia(ctx, msg.ID, msg.RawPayload)
		if err != nil {
			log.Printf("[AUDIO-DEBUG] Falha ao baixar áudio: %v", err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Desculpe, não consegui ouvir o seu áudio. Pode repetir ou digitar?", false)
			return ProcessResult{Success: false, Reason: "audio_download_failed"}
		}

		log.Printf("[AUDIO-DEBUG] Áudio baixado com %d bytes, mime: %s", len(audioBytes), audioMimeType)
		transcription, err := groqClient.Transcribe(ctx, groq.AudioTranscriptionRequest{FileData: audioBytes, FileName: groq.DeriveFileName(audioMimeType), Language: "pt"})
		if err != nil {
			log.Printf("[AUDIO-DEBUG] Falha na transcrição Groq/Whisper: %v", err)
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Desculpe, não consegui ouvir o seu áudio. Pode repetir ou digitar?", false)
			return ProcessResult{Success: false, Reason: "audio_transcription_failed"}
		}

		cleanText := strings.TrimSpace(transcription.Text)
		if cleanText == "" {
			log.Printf("[AUDIO-DEBUG] Transcrição vazia recebida do Whisper")
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Desculpe, não consegui ouvir o seu áudio. Pode repetir ou digitar?", false)
			return ProcessResult{Success: false, Reason: "empty_audio_content"}
		}

		log.Printf("[AUDIO-DEBUG] Transcrição concluída: %d caracteres", len([]rune(cleanText)))
		routerText = cleanText
		body = cleanText
		// Áudio de entrada não implica mais áudio de resposta: só para quem
		// pediu "modo áudio" (ver ports.PreferenceAuto — custo de dados).
		if profile != nil && ports.ParseResponsePreference(profile.PreferenciaResposta) == ports.PreferenceAudio {
			respondWithAudio = true
		}
	} else if msg.IsImage {
		// Só no modo sem fila; com ela, a foto já chega lida (queue/media_worker.go).
		leitura := ports.FotoNaoLida
		if imageBytes, mimeType, err := wpClient.DownloadMedia(ctx, msg.ID, msg.RawPayload); err == nil {
			if d, _, err := llmClient.DescribeImage(ctx, imageBytes, mimeType); err == nil {
				leitura = d
			}
		}
		body = ports.TextoDaFoto(leitura, msg.Body)
		routerText = body
	} else if body != "" {
		routerText = body
	}

	// [NOVO] Cache assíncrono — não bloqueia o fluxo de resposta
	// Ajudante fica de fora: a memória é por plano, e o dono leria as mensagens dele.
	// Foto também: a nota de hoje não é contexto para a conversa de amanhã.
	if memoryCache != nil && profile != nil && profile.PmoAtivoID > 0 && !profile.Ajudante && routerText != "" && !temFoto {
		source := "text_message"
		if msg.IsAudio {
			source = "audio_transcription"
		}
		memoryCache.WriteFragmentAsync(ctx, int64(profile.PmoAtivoID), profile.ID, routerText, source)
	}

	// Persist incoming user message to database
	if sbClient != nil && phone != "" && body != "" {
		dbCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_ = sbClient.InsertMessage(dbCtx, supabase.MessageInsert{
			Phone:   phone,
			Content: body,
			Role:    "user",
		})
		cancel()
	}

	// 2b. Resposta a um convite. Sempre também em áudio: a pessoa pode não ler.
	if convite != nil && !temFoto {
		if r, tratado := responderAoConvite(ctx, msg, convite, phone, body, profile, sbClient, historyManager, func(texto string) {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, texto, true)
		}); tratado {
			return r
		}
	}

	// 3. Unauthenticated Flow
	if profile == nil {
		if TrazNumeroDeAjudante(historyManager, phone, body) {
			body = guardrails.RedactPII(body) // passou pelo filtro por engano: quem não tem conta não convida
		}
		// O vínculo por código continua sendo o caminho de quem JÁ tem conta
		// no portal web — é verificado primeiro justamente para que o
		// onboarding não sequestre esse fluxo.
		if strings.HasPrefix(strings.ToUpper(body), "CONECTAR ") {
			// DT-109: cooldown por telefone antes de sequer consultar o banco.
			if !AllowLinkAttempt(phone) {
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "❌ Muitas tentativas. Aguarde alguns minutos e tente de novo.", respondWithAudio)
				return ProcessResult{Success: false, Reason: "link_attempt_rate_limited"}
			}
			code := strings.TrimSpace(body[9:])
			if err := sbClient.LinkDeviceToWeb(phone, code); err == nil {
				ResetLinkAttempts(phone)
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "✅ Aparelho vinculado com sucesso!", respondWithAudio)
				return ProcessResult{Success: true, Reason: "device_linked"}
			}
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "❌ Código inválido ou expirado. Confira no portal e tente de novo.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "invalid_link_code"}
		}

		// DT-58 — cadastro pelo próprio WhatsApp. Antes daqui saía
		// "Vincule via portal web" e o fluxo morria, obrigando quem só usa
		// WhatsApp a abrir um navegador para existir no sistema.
		if res, tratado := HandleOnboarding(ctx, msg, phone, body, respondWithAudio,
			sbClient, wpClient, ttsClient, llmClient, historyManager); tratado {
			return res
		}

		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "❌ WhatsApp não vinculado. Vincule via portal web.", respondWithAudio)
		return ProcessResult{Success: false, Reason: "profile_not_found"}
	}

	// "Sim" falado: o webhook só reconhece texto, a transcrição chega aqui.
	if msg.IsAudio && responderPendente != nil && responderPendente(phone, body) {
		return ProcessResult{Success: true, Reason: "confirmacao_sem_ia"}
	}
	// Qualquer outra mensagem muda de assunto ou corrige o pedido: o "sim"
	// seguinte já não responde a ele. A IA ainda pode gravar pelo histórico.
	cancelarConfirmacoes(ctx, phone)

	bodyLower := strings.ToLower(strings.TrimSpace(body))

	if historyManager != nil {
		fluxo := &fluxoAjudantes{phone: phone, profile: profile, sb: sbClient, hist: historyManager, enviar: func(texto string) {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, texto, respondWithAudio)
		}}
		var (
			r       ProcessResult
			aviso   string
			tratado bool
		)
		if !temFoto {
			r, aviso, tratado = fluxo.tratar(ctx, body)
		}
		if tratado {
			return r
		}
		if aviso != "" {
			defer func() {
				if res.Success {
					fluxo.enviar(aviso)
				}
			}()
		}
	}

	if profile.Ajudante {
		if texto, motivo := respostaAoAjudante(profile, phone, body, historyManager); texto != "" {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, texto, respondWithAudio)
			return ProcessResult{Success: true, Reason: motivo}
		}
	}

	// 3.0 Resposta à pergunta "texto ou áudio?", logo após o cadastro.
	if historyManager != nil {
		if st, ctxSt, _ := historyManager.GetFSMState(phone); st == StateEscolhendoFormato {
			etapa := &etapaFormato{phone: phone, profile: profile, sb: sbClient, hist: historyManager,
				enviar: func(texto string, comAudio bool) {
					sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, texto, comAudio)
				}}
			if r, tratado := etapa.tratar(ctxSt, body, respondWithAudio); tratado {
				return r
			}
			// Outro assunto: responde primeiro e depois lembra de onde parou.
			defer func() {
				if res.Success {
					etapa.enviar(etapa.lembrete(), respondWithAudio)
				}
			}()
		}
	}

	// 3.0 Moçambique: resposta à pergunta da localização feita logo após o
	// registo. Vem antes da auto-seleção porque a machamba ainda não existe.
	// Também vale depois (quem respondeu DEPOIS ou teve falha): produtor MZ
	// sem nenhuma propriedade que manda "distrito, província".
	if historyManager != nil {
		st, ctxSt, _ := historyManager.GetFSMState(phone)
		if st == StateAguardandoMachambaMZ || (st == StateInitial && !temFoto && pareceLocalMZSemMachamba(phone, profile, body) && semPropriedades(sbClient, profile.ID)) {
			if res, tratado := HandleMachambaMZ(ctx, msg, phone, body, profile, ctxSt, respondWithAudio,
				sbClient, wpClient, ttsClient, historyManager); tratado {
				return res
			}
		}
	}

	// 3.0a Brasil: cadastro guiado do sítio e das áreas, logo após o cadastro ou
	// quando o produtor pede para retomar. Ver onboarding_sitio_br.go.
	if historyManager != nil && !ehTelefoneMZ(phone) {
		st, ctxSt, _ := historyManager.GetFSMState(phone)
		if ehEstadoSitioBR(st) || (st == StateInitial && !temFoto && pedeCadastroBR(body)) {
			fluxo := &fluxoSitioBR{phone: phone, profile: profile, sb: sbClient, llm: llmClient, hist: historyManager, municipios: mcpServer,
				enviar: func(texto string) {
					sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, texto, respondWithAudio)
				}}
			if st == StateInitial {
				if fluxo.iniciar("", "") {
					return ProcessResult{Success: true, Reason: "sitio_br_iniciado"}
				}
			} else {
				c := cadastroSitioDoContexto(ctxSt)
				if r, tratado := fluxo.tratar(ctx, st, c, body); tratado {
					return r
				}
				// Outro assunto: responde primeiro e depois lembra de onde parou.
				lembrete := msgRetomarBR
				if st == StateAguardandoPontoBR || st == StateConfirmandoPontoBR {
					lembrete = fluxo.despedida(c)
				}
				defer func() {
					if res.Success {
						fluxo.enviar(lembrete)
					}
				}()
			}
		}
	}

	// 3.0b Resposta à pergunta de complemento de uma compra já gravada
	// (tipo do insumo / peso da embalagem). Outro assunto segue o fluxo.
	if historyManager != nil {
		if st, ctxSt, _ := historyManager.GetFSMState(phone); st == StateAguardandoDetalheCompra {
			if temFoto {
				historyManager.ClearFSMState(phone) // foto é outro assunto
			} else if res, tratado := HandleDetalheCompra(ctx, msg, phone, body, profile, ctxSt, respondWithAudio,
				sbClient, wpClient, ttsClient, historyManager); tratado {
				return res
			}
		}
	}

	// 3.1 Auto-Seleção Silenciosa & Forçada
	if profile.PmoAtivoID == 0 && bodyLower != "/trocar" && bodyLower != "/fazenda" {
		state, _, _ := historyManager.GetFSMState(phone)
		if state != StateAguardandoFazenda {
			propriedades, err := sbClient.GetPropriedadesDoUsuario(profile.ID)
			if err == nil {
				if len(propriedades) == 1 {
					_ = sbClient.UpdateActivePMO(profile.ID, propriedades[0].ID)
					if propriedades[0].PropriedadeID > 0 {
						_ = sbClient.UpdateActivePropriedade(profile.ID, propriedades[0].PropriedadeID, &propriedades[0].ID)
					}
					profile.PmoAtivoID = propriedades[0].ID
					log.Printf("[UX] Auto-select aplicado para usuário de propriedade única (PMO: %d)", propriedades[0].ID)
				} else if len(propriedades) > 1 {
					// Force menu selection
					bodyLower = "/trocar"
				}
			}
		}
	}

	// 3.2 Plano de manejo pela conversa, uma pergunta por vez. Depois da
	// auto-seleção, porque precisa do plano ativo. Ver plano_conversa.go.
	if historyManager != nil && !ehTelefoneMZ(phone) && !profile.Ajudante {
		st, ctxSt, _ := historyManager.GetFSMState(phone)
		if ehEstadoPlano(st) || (st == StateInitial && profile.PmoAtivoID != 0 && querPreencherPlano(body)) {
			fluxo := &fluxoPlano{phone: phone, profile: profile, sb: sbClient, llm: llmClient, hist: historyManager,
				enviar: func(texto string) {
					sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, texto, respondWithAudio)
				}}
			if st == StateInitial {
				return fluxo.iniciar(ctx, body)
			}
			if r, tratado := fluxo.tratar(ctx, st, ctxSt, body); tratado {
				return r
			}
			// Outro assunto: responde primeiro e depois lembra de onde parou.
			defer func() {
				if res.Success {
					fluxo.enviar(msgRetomarPlano)
				}
			}()
		} else if st == StateInitial && profile.PmoAtivoID != 0 && falaDoPlano(body) {
			// Falou do plano sem pedir para preencher: a IA responde e a oferta
			// vem depois, para ninguém precisar saber o comando ou as partes.
			defer func() {
				if res.Success {
					sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, msgOfertaPlano, respondWithAudio)
				}
			}()
		}
	}

	// 4. State Management (Active Interviews)
	if historyManager != nil {
		state, ctxState, _ := historyManager.GetFSMState(phone)
		if state != StateInitial {
			return handleActiveState(state, ctxState, body, msg.From, phone, profile, respondWithAudio, sbClient, wpClient, ttsClient, historyManager, startTime, llmClient.ModelName(), llmClient, mcpServer, memoryCache)
		}
	}

	// 5. Direct Commands (Quota, Status)
	if !temFoto && isSaldoQuery(body) {
		u, l, _ := sbClient.CheckSaldo(profile.DonoDosDados())
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, fmt.Sprintf("🪙 Créditos: %d/%d", u, l), respondWithAudio)
		return ProcessResult{Success: true, Reason: "status_checked"}
	}

	// 5.1 Seleção de Fazenda (/trocar)
	if bodyLower == "/trocar" || bodyLower == "/fazenda" {
		propriedades, err := sbClient.GetPropriedadesDoUsuario(profile.ID)
		if err != nil || len(propriedades) == 0 {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "❌ Não encontrei nenhuma propriedade associada ao seu número. Por favor, contate o suporte.", respondWithAudio)
			return ProcessResult{Success: false, Reason: "no_properties_found"}
		}

		if len(propriedades) == 1 {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, fmt.Sprintf("🌱 Você possui apenas uma propriedade cadastrada: *%s*. Ela já está selecionada automaticamente para você!", propriedades[0].Nome), respondWithAudio)
			return ProcessResult{Success: true, Reason: "single_property_auto_selected"}
		}

		var menuBuilder strings.Builder
		menuBuilder.WriteString("📍 *Suas Propriedades:*\n")
		var pmoOptions []map[string]interface{}
		for i, p := range propriedades {
			menuBuilder.WriteString(fmt.Sprintf("%d️⃣ %s\n", i+1, p.Nome))
			pmoOptions = append(pmoOptions, map[string]interface{}{
				"index":          i + 1,
				"id":             p.ID,
				"nome":           p.Nome,
				"propriedade_id": p.PropriedadeID,
			})
		}
		menuBuilder.WriteString("\n👉 Responda com o número da fazenda que deseja acessar.")

		if historyManager != nil {
			historyManager.SetFSMState(phone, StateAguardandoFazenda, map[string]interface{}{"options": pmoOptions}, nil)
		}
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, menuBuilder.String(), respondWithAudio)
		return ProcessResult{Success: true, Reason: "fazenda_menu_sent"}
	}
	relembrarAviso(ctx, sbClient, historyManager, phone, profile.ID, body)

	// 5.1 Ligar ou desligar o resumo de sábado, também sem IA.
	if !msg.IsImage {
		if resposta := responderPedidoResumo(ctx, sbClient, profile, phone, body); resposta != "" {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, resposta, respondWithAudio)
			return ProcessResult{Success: true, Reason: "resumo_semanal"}
		}
	}

	// 5.2 Consultas sem IA (sem desconto de créditos): ver consulta_direta.go
	if !temFoto {
		if resposta, ferramenta := responderConsulta(ctx, mcpServer, profile, historyManager, phone, body); resposta != "" {
			sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, resposta, respondWithAudio)
			recordLog(sbClient, profile, body, resposta, "", "", 0, 0, 0, 0, "consulta_sem_ia", map[string]interface{}{"ferramenta": ferramenta}, startTime, true, nil)
			return ProcessResult{Success: true, Reason: "consulta_sem_ia"}
		}
	}

	// 6. Intent Extraction (NER) & Intent Classification (Router) - Parallelized via errgroup
	var authQuota bool
	var unifiedRes llm.UnifiedIntentResult
	var routerModel string
	var agentDomain string = "general"
	respondeFoto := historyManager != nil && fotoRespondida(body, historyManager.GetHistory(phone)) != ""
	var fastRouterRes RouterResult
	var fastRouterErr error

	g, gCtx := errgroup.WithContext(ctx)

	g.Go(func() error {
		var quotaErr error
		authQuota, _, quotaErr = sbClient.CheckAndDeductQuota(profile.DonoDosDados(), profile.PmoAtivoID, respondWithAudio)
		if quotaErr != nil {
			log.Printf("⚠️ [FSM] Falha ao descontar/verificar quota: %v", quotaErr)
		}
		return nil // Não aborta classificação em caso de falha de conexão na quota
	})

	g.Go(func() error {
		if temFoto {
			unifiedRes = intencaoDaFoto(body)
			return nil
		}
		if respondeFoto {
			unifiedRes = llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentDatabase}, Confidence: 1}
			return nil
		}
		var routerErr error
		fastRouterTimeoutMS := 5000
		if routerCfg.FastRouterTimeoutMS > 0 {
			fastRouterTimeoutMS = routerCfg.FastRouterTimeoutMS
		}

		if routerCfg.EnableFastRouter {
			routerCtx, routerCancel := context.WithTimeout(gCtx, time.Duration(fastRouterTimeoutMS)*time.Millisecond)
			defer routerCancel()
			routerCtx = context.WithValue(routerCtx, "timeout_stage", "classificacao_fast")
			log.Printf("🚀 [FSM] Usando Fast Router para classificação (Timeout: %dms)", fastRouterTimeoutMS)
			startFast := time.Now()
			fastRouterRes, fastRouterErr = EvaluateWithLLM(routerCtx, llmClient, routerText)
			fastLatency := time.Since(startFast).Milliseconds()

			if routerCfg.EnableFastRouterShadow {
				log.Printf("👻 [FSM] Shadow Mode: FastRouter err = %v", fastRouterErr)
				// RUN LEGACY
				startLegacy := time.Now()
				legacyCtx, legacyCancel := context.WithTimeout(gCtx, 30*time.Second)
				defer legacyCancel()
				legacyCtx = context.WithValue(legacyCtx, "timeout_stage", "classificacao_legacy")
				unifiedRes, routerModel, routerErr = llmClient.ClassifyIntent(legacyCtx, routerText)
				legacyLatency := time.Since(startLegacy).Milliseconds()

				log.Printf("telemetry event=shadow_router_evaluated conversation_id=%s fast_latency_ms=%d legacy_latency_ms=%d", phone, fastLatency, legacyLatency)

				fastIntent := "unknown"
				if fastRouterErr == nil {
					fastIntent = string(fastRouterRes.PrimaryIntent)
				}

				legacyIntent := "unknown"
				if routerErr == nil && len(unifiedRes.Intents) > 0 {
					legacyIntent = string(unifiedRes.Intents[0])
				}

				diverged := (fastIntent != legacyIntent)
				if diverged {
					log.Printf("telemetry event=shadow_router_diverged conversation_id=%s fast_intent=%s legacy_intent=%s", phone, fastIntent, legacyIntent)
				}

				log.Printf("telemetry event=router_decision_made router=legacy decision=%s shadow_enabled=true diverged=%t conversation_id=%s", legacyIntent, diverged, phone)

				if routerErr != nil {
					log.Printf("⚠️ [FSM] Router Unificado falhou (timeout ou erro): %v. Usando fallback.", routerErr)
					unifiedRes = llm.UnifiedIntentResult{
						Intents:  []llm.Intent{llm.IntentRAG},
						Entities: []llm.AcaoEstruturada{{Intencao: "duvida"}},
					}
				}
			} else {
				if fastRouterErr != nil {
					log.Printf("⚠️ [FSM] Fast Router falhou: %v. Usando fallback seguro (Sem escrita).", fastRouterErr)
					log.Printf("telemetry event=router_decision_made router=fast decision=RAG_FALLBACK shadow_enabled=false diverged=false conversation_id=%s", phone)
					unifiedRes = llm.UnifiedIntentResult{
						Intents:  []llm.Intent{llm.IntentRAG},
						Entities: []llm.AcaoEstruturada{{Intencao: "duvida"}},
					}
				} else {
					routerModel = llmClient.ModelName()
					unifiedRes = llm.UnifiedIntentResult{
						Intents: []llm.Intent{llm.Intent(fastRouterRes.PrimaryIntent)},
					}
					log.Printf("telemetry event=router_decision_made router=fast decision=%s shadow_enabled=false diverged=false conversation_id=%s", string(fastRouterRes.PrimaryIntent), phone)
					if fastRouterRes.SecondaryIntent != nil && *fastRouterRes.SecondaryIntent != "" {
						unifiedRes.Intents = append(unifiedRes.Intents, llm.Intent(*fastRouterRes.SecondaryIntent))
					}
				}
			}
		} else {
			// Legacy Mode
			startLegacy := time.Now()
			legacyCtx, legacyCancel := context.WithTimeout(gCtx, 30*time.Second)
			defer legacyCancel()
			legacyCtx = context.WithValue(legacyCtx, "timeout_stage", "classificacao_legacy")
			unifiedRes, routerModel, routerErr = llmClient.ClassifyIntent(legacyCtx, routerText)

			legacyIntent := "unknown"
			if routerErr == nil && len(unifiedRes.Intents) > 0 {
				legacyIntent = string(unifiedRes.Intents[0])
			} else if routerErr != nil {
				legacyIntent = "RAG_FALLBACK"
			}
			log.Printf("telemetry event=router_decision_made router=legacy decision=%s shadow_enabled=false diverged=false conversation_id=%s latency_ms=%d", legacyIntent, phone, time.Since(startLegacy).Milliseconds())

			if routerErr != nil {
				log.Printf("⚠️ [FSM] Router Unificado falhou (timeout ou erro): %v. Usando fallback.", routerErr)
				unifiedRes = llm.UnifiedIntentResult{
					Intents:  []llm.Intent{llm.IntentRAG},
					Entities: []llm.AcaoEstruturada{{Intencao: "duvida"}},
				}
			}
		}
		return nil
	})

	g.Go(func() error {
		if temFoto || respondeFoto {
			agentDomain = "agronomy"
			return nil
		}
		triageCtx, triageCancel := context.WithTimeout(gCtx, 10*time.Second)
		defer triageCancel()

		sysPrompt := `Você é um Triador Especialista de intenções ultrarrápido para um sistema agrícola (ManejoORG).
O seu único objetivo é ler a mensagem do produtor e classificar a qual DOMÍNIO ela pertence.

DOMÍNIOS PERMITIDOS:
- "agronomy": Dúvidas sobre plantio, pragas, adubação, colheita, clima, ou RAG agronômico.
- "finance": Registros de compras, vendas, lucros, despesas, ou relatórios financeiros.
- "support": Dúvidas sobre como usar a plataforma, problemas técnicos ou reset de senha.
- "general": Saudações casuais, conversas fora de contexto ou intenções indefinidas.

REGRA ABSOLUTA DE SAÍDA:
Você DEVE retornar EXCLUSIVAMENTE um objeto JSON válido, sem markdown, sem justificações e sem formatação adicional. O objeto deve conter exatamente a chave "agent_domain".`

		resp, _, err := llmClient.AskSimple(triageCtx, routerText, sysPrompt)
		if err != nil {
			log.Printf("⚠️ [FSM] Triador falhou: %v", err)
			return nil
		}

		var parsed struct {
			AgentDomain string `json:"agent_domain"`
		}

		// Clean possible markdown
		cleanResp := strings.TrimSpace(resp)
		if strings.HasPrefix(cleanResp, "```json") {
			cleanResp = strings.TrimPrefix(cleanResp, "```json")
			cleanResp = strings.TrimSuffix(cleanResp, "```")
		} else if strings.HasPrefix(cleanResp, "```") {
			cleanResp = strings.TrimPrefix(cleanResp, "```")
			cleanResp = strings.TrimSuffix(cleanResp, "```")
		}
		cleanResp = strings.TrimSpace(cleanResp)

		if err := json.Unmarshal([]byte(cleanResp), &parsed); err != nil {
			log.Printf("⚠️ [FSM] Falha no parse do JSON do Triador: %v", err)
		} else {
			domain := strings.ToLower(parsed.AgentDomain)
			if domain == "agronomy" || domain == "finance" || domain == "support" {
				agentDomain = domain
			}
		}
		return nil
	})

	_ = g.Wait()

	log.Printf("⏱️ [TRACING] Sub-passo: Setup Inicial: %v", time.Since(startTime))
	ctx = comRoteadorPronto(ctx, time.Now())

	if !authQuota {
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "🪙 Limite esgotado.", false)
		return ProcessResult{Success: false, Reason: "quota_exceeded"}
	}

	// NEW: Architecture Hardening (Phase 4)
	// 1. LoopGuard Initialization (per-request)
	guard := mcp.NewLoopGuard(2)

	// 3. Defensive Override for farm selection patterns (ensures tools are injected even if router stalls)
	escrito, _ := ports.SepararFotos(body) // o que está impresso na foto não é pedido
	msgLower := strings.ToLower(escrito)
	isSelection := strings.Contains(msgLower, "selecionar") || strings.Contains(msgLower, "fazenda") || strings.Contains(msgLower, "trabalhar na")
	if isSelection {
		hasDb := false
		for _, it := range unifiedRes.Intents {
			if it == llm.IntentDatabase {
				hasDb = true
				break
			}
		}
		if !hasDb || unifiedRes.Confidence < 0.8 {
			log.Printf("🛡️ [FSM] Defensive Override: Intents forçados para [DATABASE] (Padrão de seleção detectado)")
			unifiedRes.Intents = []llm.Intent{llm.IntentDatabase}
		}
	}

	// O roteador não tem uma intenção para lembretes: "me lembra sexta de
	// aplicar a calda" saía como CHAT (resposta genérica). Como DATABASE, ela vai
	// para a IA com as ferramentas de registro e lembrete.
	if pedeLembrete(escrito) {
		log.Printf("⏰ [FSM] Pedido de lembrete — Intents forçados para [DATABASE]")
		unifiedRes.Intents = []llm.Intent{llm.IntentDatabase}
	}

	if perguntaTomadaPorSaudacao(unifiedRes, body) {
		log.Printf("🧭 [FSM] CHAT com assunto conhecido — Intents forçados para [DATABASE]")
		unifiedRes.Intents = []llm.Intent{llm.IntentDatabase}
	}

	log.Printf("🧭 [FSM] Intents: %v | Entities: %d | Guard: ON", unifiedRes.Intents, len(unifiedRes.Entities))

	// 3. Fast-Track: Simple Chat Logic
	if len(unifiedRes.Intents) == 1 && unifiedRes.Intents[0] == llm.IntentChat && len(unifiedRes.Entities) == 0 {
		log.Printf("⚡ [FSM] Fast-Track: Mensagem de CHAT simples.")

		// A saudação genérica só serve para abrir conversa. Com uma em andamento,
		// "sim, confirmo" ou "já fiz" respondem ao que o bot disse antes: caíam
		// aqui quando a IA não extraía nada, o produtor lia "Olá! Como posso
		// ajudar?" e o registro que ele confirmou não era gravado.
		bodyNorm := strings.ToUpper(strings.TrimSpace(body))
		isApprovalWord := bodyNorm == "SIM" || bodyNorm == "NÃO" || bodyNorm == "NAO"
		emConversa := historyManager != nil && len(historyManager.GetHistory(phone)) > 0
		if isApprovalWord || emConversa {
			log.Printf("⚡ [FSM] Fast-Track: resposta a uma conversa em andamento — redirecionando ao Orchestrator.")
			filteredTools := mcpServer.GetToolsForIntent("CHAT")
			resMsg, res := handleDuvidaFallback(ctx, wpClient, ttsClient, phone, llmClient, body, respondWithAudio, sbClient, profile, startTime, 0, 0, "CHAT", filteredTools, guard, historyManager, mcpServer, agentDomain, fastRouterRes, memoryCache)
			if resMsg != "" {
				sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, resMsg, respondWithAudio)
			}
			return res
		}

		botResponse := msgSaudacao(phone)
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, botResponse, respondWithAudio)
		recordLog(sbClient, profile, body, botResponse, string(routerModel), string(routerModel), 0, 0, 0, 0, "chat_fast", nil, startTime, true, nil)
		return ProcessResult{Success: true, Reason: "chat_fast"}
	}

	// 4. Perceived Latency: Immediate ACK for complex requests (RAG, DATABASE, REGISTRO_FINANCEIRO)
	isComplex := false
	for _, it := range unifiedRes.Intents {
		if it != llm.IntentChat {
			isComplex = true
			break
		}
	}

	if isComplex {
		go func() {
			env := ports.OutboundEnvelope{
				ConversationID: msg.ConversationID,
				To:             msg.From,
				Type:           ports.OutboundTypeText,
				Text:           MsgProcessando(phone),
			}
			wpClient.Send(context.Background(), env)
		}()
	}

	// 5. Sequential Processing of Intents
	var finalResponses []string
	var lastRes ProcessResult = ProcessResult{Success: true}
	intentsAnswered := 0

	ctx = comJaPedidos(ctx)
	for idxIntent, intent := range unifiedRes.Intents {
		log.Printf("📑 [FSM-LOOP] Processando Intenção %d/%d: %s", idxIntent+1, len(unifiedRes.Intents), intent)

		// Bug 3 Fix: Skip IntentChat when this is a mixed-intent message.
		// The Fast-Track above (line 193) already handles pure-chat messages.
		// In a multi-intent batch, a "saudação" entity would produce a generic greeting
		// that pollutes the consolidated response with "Olá! Sou o assistente...".
		if intent == llm.IntentChat && len(unifiedRes.Intents) > 1 {
			log.Printf("⏩ [FSM] Pulando IntentChat em mensagem mista (%d intents totais)", len(unifiedRes.Intents))
			continue
		}
		if registrosJaPedidos(ctx, intent, len(unifiedRes.Entities)) {
			log.Printf("⏩ [FSM] Pulando %s: a confirmação de tudo já foi pedida", intent)
			continue
		}
		// Se faltar algum dado, quem pergunta é a IA com as ferramentas de
		// registro, e a resposta do produtor volta para ela. A entrevista que
		// ficava aqui lia qualquer resposta ("Foi na horta", "não") como
		// quantidade e gravava no caderno sem pedir confirmação (DT-148).

		// 1. Descobrir as ferramentas MCP apenas para esta intenção
		var filteredTools []llm.FerramentaAgnostica
		if routerCfg.EnableFastRouter && fastRouterErr == nil && fastRouterRes.Confidence > 0 && !routerCfg.EnableFastRouterShadow {
			log.Printf("🛡️ [FSM] Aplicando FilterToolsByRouterResult (FastRouter) para intenção: %s", intent)
			allTools := mcpServer.GetAllMCPTools()
			allowed := FilterToolsByRouterResult(fastRouterRes, allTools)
			for _, t := range allowed {
				filteredTools = append(filteredTools, t.Definition)
			}
		} else {
			filteredTools = mcpServer.GetToolsForIntent(string(intent))
		}

		// 2. Executar o loop de agente isolado para esta intenção
		resMsg, res := handleDuvidaFallback(ctx, wpClient, ttsClient, phone, llmClient, body, respondWithAudio, sbClient, profile, startTime, 0, 0, string(intent), filteredTools, guard, historyManager, mcpServer, agentDomain, fastRouterRes, memoryCache)

		if resMsg != "" {
			finalResponses = append(finalResponses, resMsg)
		}
		lastRes = res

		// Se a intenção falhou, interrompe
		if !res.Success {
			log.Printf("⚠️ [FSM] Intenção %s falhou. Motivo: %s", intent, res.Reason)
			break
		}
		intentsAnswered++
	}

	// Nenhuma intenção foi atendida porque o LLM falhou: o produtor só recebe o
	// aviso de erro, então devolve os créditos descontados no passo 6.
	if sbClient != nil && profile != nil && authQuota && intentsAnswered == 0 && (lastRes.Reason == "orchestrator_failed" || len(finalResponses) == 0) {
		if err := sbClient.RefundQuota(profile.DonoDosDados(), profile.PmoAtivoID, respondWithAudio); err != nil {
			log.Printf("⚠️ [FSM] Falha ao estornar quota (user=%s): %v", profile.ID, err)
		}
	}

	// 6. Consolidated Success Feedback
	if len(finalResponses) > 0 {
		aggregatedResponse := strings.Join(finalResponses, "\n\n---\n\n")
		if lastRes.Success && len(finalResponses) == 1 {
			aggregatedResponse += avisoDoAudio(sbClient, profile, phone, lastRes.assunto, msg.FalouPorAudio || msg.IsAudio, respondWithAudio)
		}
		sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, aggregatedResponse, respondWithAudio)
		return lastRes
	}

	// 7. Hard fallback: aggregatedResponse is empty after all processing.
	log.Printf("⚠️ [FSM] Nenhuma resposta gerada após processamento completo. Enviando fallback.")
	sendFeedback(sbClient, wpClient, ttsClient, msg.ConversationID, msg.From, "Desculpe, não consegui processar sua mensagem. Pode tentar novamente?", respondWithAudio)
	return ProcessResult{Success: false, Reason: "empty_aggregated_response"}
}

// dispatchEntity routes a single action to its respective handler and returns the response string
func dispatchEntity(ctx context.Context, entity llm.AcaoEstruturada, profile *supabase.Profile, sbClient *supabase.Client, wpClient ports.ChannelSender, llmClient LLMClient, ttsClient ports.Synthesizer, mcpServer *mcp.Server, historyManager *history.Manager, phone string, body string, respondWithAudio bool, startTime time.Time, routedIntent llm.Intent, filteredTools []llm.FerramentaAgnostica, guard *mcp.LoopGuard, routerModel string, agentDomain string, fastRouterRes RouterResult, memoryCache ports.MemoryCacheService) (string, ProcessResult) {
	// Map AcaoEstruturada to groq.ExtractionResult for handler compatibility
	extracted := &groq.ExtractionResult{
		Intencao:          entity.Intencao,
		Atividade:         entity.Atividade,
		InsumoCultura:     entity.InsumoCultura,
		InsumoAplicado:    entity.InsumoAplicado,
		InsumoGenerico:    entity.InsumoGenerico,
		Quantidade:        entity.Quantidade,
		Unidade:           entity.Unidade,
		Localizacao:       entity.Localizacao,
		Data:              entity.Data,
		AlertaOrganico:    entity.AlertaOrganico,
		HouveDescartes:    entity.HouveDescartes,
		QtdDescartes:      entity.QtdDescartes,
		NecessitaMaisInfo: entity.NecessitaMaisInfo,
		PerguntaAoUsuario: entity.PerguntaAoUsuario,
		Fornecedor:        entity.Fornecedor,
		NotaFiscal:        entity.NotaFiscal,
		Marca:             entity.Marca,
		Composicao:        entity.Composicao,
		Procedencia:       entity.Procedencia,
		ItemArea:          entity.ItemArea,
		TipoLimpeza:       entity.TipoLimpeza,
		ProdutoUtilizado:  entity.ProdutoUtilizado,
		Dosagem:           entity.Dosagem,
		Responsavel:       entity.Responsavel,
		Lote:              entity.Lote,
		Cliente:           entity.Cliente,
		ValorTotal:        entity.ValorTotal,
	}

	switch extracted.Intencao {
	case "registro":
		if parseToFloat(extracted.Quantidade) <= 0 && extracted.Atividade != "Compra/Aquisição" {
			item := extracted.InsumoCultura
			if item == "" {
				item = extracted.InsumoAplicado
			}
			var botResponse string
			if item != "" {
				botResponse = fmt.Sprintf("Qual a quantidade exata de *%s* utilizada?", item)
			} else {
				botResponse = "Qual a quantidade exata utilizada?"
			}
			if historyManager != nil {
				historyManager.SetFSMState(phone, StateAguardandoQuantidade, toMap(extracted), nil)
			}
			return botResponse, ProcessResult{Success: false, Reason: "missing_quantity"}
		}
		return finalizeRegistration(ctx, extracted, profile, sbClient, wpClient, ttsClient, phone, body, respondWithAudio, startTime, historyManager, phone, routerModel)

	case "limpeza":
		return handleLimpeza(ctx, extracted, profile, sbClient, wpClient, ttsClient, phone, body, respondWithAudio, startTime, routerModel, routerModel, 0, 0)

	case "registro_financeiro":
		return handleRegistroFinanceiro(ctx, extracted, profile, sbClient, wpClient, ttsClient, phone, respondWithAudio, historyManager)

	case "duvida":
		return handleDuvidaFallback(ctx, wpClient, ttsClient, phone, llmClient, body, respondWithAudio, sbClient, profile, startTime, 0, 0, string(routedIntent), filteredTools, guard, historyManager, mcpServer, agentDomain, fastRouterRes, memoryCache)

	case "saudacao":
		return msgSaudacao(phone), ProcessResult{Success: true, Reason: "greeting"}

	default:
		// Resilience: If the router detected CHAT intent but extraction failed or produced unknown actions,
		// we should still provide a friendly greeting instead of failing.
		if routedIntent == llm.IntentChat {
			return msgSaudacao(phone), ProcessResult{Success: true, Reason: "greeting_fallback"}
		}

		if routedIntent == llm.IntentRAG || routedIntent == llm.IntentDatabase {
			return handleDuvidaFallback(ctx, wpClient, ttsClient, phone, llmClient, body, respondWithAudio, sbClient, profile, startTime, 0, 0, string(routedIntent), filteredTools, guard, historyManager, mcpServer, agentDomain, fastRouterRes, memoryCache)
		}
		return "", ProcessResult{Success: true, Reason: "ignored"}
	}
}

// handleActiveState dispatches turn-2 messages to their respective handlers
// handleActiveState dispatches turn-2 messages to their respective handlers
func handleActiveState(state string, ctxState map[string]interface{}, body string, from string, phone string, profile *supabase.Profile, respondWithAudio bool, sbClient *supabase.Client, wpClient ports.ChannelSender, ttsClient ports.Synthesizer, historyManager *history.Manager, startTime time.Time, modelConfigured string, llmClient LLMClient, mcpServer *mcp.Server, memoryCache ports.MemoryCacheService) ProcessResult {
	ctx := utils.ComFusoDoTelefone(context.Background(), phone)
	var botResponse string
	var res ProcessResult

	// 1. Fetch pending entities before executing the handler (because the handler might clear the FSM state)
	var pending []llm.AcaoEstruturada
	if historyManager != nil {
		_, _, pending = historyManager.GetFSMState(phone)
	}

	switch state {
	case StateAguardandoQuantidade:
		botResponse, res = handleAguardandoQuantidade(ctx, body, from, phone, profile, respondWithAudio, sbClient, wpClient, ttsClient, historyManager, ctxState, startTime, modelConfigured)
	case StateAguardandoCompra:
		botResponse, res = handleAguardandoCompra(ctx, body, from, phone, profile, respondWithAudio, sbClient, wpClient, ttsClient, historyManager, ctxState, startTime, modelConfigured)
	case StateAguardandoFazenda:
		botResponse, res = handleAguardandoFazenda(ctx, body, from, phone, profile, respondWithAudio, sbClient, wpClient, ttsClient, historyManager, ctxState, startTime, modelConfigured)
	default:
		return ProcessResult{Success: false, Reason: "unknown_state"}
	}

	// 2. If the current action succeeded, consume pending entities
	if res.Success && len(pending) > 0 {
		responses := []string{botResponse}

		for len(pending) > 0 {
			next := pending[0]
			pending = pending[1:]

			log.Printf("🔄 [FSM-PENDING] Consumindo ação pendente do batch: %s", next.Intencao)
			resMsg, nextRes := dispatchEntity(ctx, next, profile, sbClient, wpClient, llmClient, ttsClient, mcpServer, historyManager, phone, "", respondWithAudio, startTime, llm.IntentDatabase, nil, nil, modelConfigured, "general", RouterResult{}, memoryCache)

			if nextRes.Success {
				if resMsg != "" {
					responses = append(responses, resMsg)
				}
				res = nextRes
			} else {
				// The next entity needs more info and has set the FSM state.
				// Save the remaining entities back to history.
				if historyManager != nil {
					currState, currCtx, _ := historyManager.GetFSMState(phone)
					historyManager.SetFSMState(phone, currState, currCtx, pending)
				}

				activity := next.Atividade
				if activity == "" {
					activity = next.Intencao
				}
				activityDisplay := activity
				if len(activity) > 0 {
					activityDisplay = strings.ToUpper(activity[:1]) + strings.ToLower(activity[1:])
				}

				item := next.InsumoCultura
				if item == "" {
					item = next.InsumoAplicado
				}

				var transition string
				if item != "" {
					transition = fmt.Sprintf("📅 *Agora, em relação ao registro de %s (%s):*", item, activityDisplay)
				} else {
					transition = fmt.Sprintf("📅 *Agora, em relação ao registro de %s:*", activityDisplay)
				}

				if resMsg != "" {
					resMsg = transition + "\n" + resMsg
				}
				responses = append(responses, resMsg)
				res = nextRes
				botResponse = strings.Join(responses, "\n\n---\n\n")
				if botResponse != "" {
					sendFeedback(sbClient, wpClient, ttsClient, "", from, botResponse, respondWithAudio)
				}
				return res
			}
		}

		botResponse = strings.Join(responses, "\n\n---\n\n")
	}

	if botResponse != "" {
		sendFeedback(sbClient, wpClient, ttsClient, "", from, botResponse, respondWithAudio)
	}
	return res
}

// isSaldoQuery checks if the message is a conversational inquiry about AI credits/limit.
func isSaldoQuery(body string) bool {
	upper := strings.ToUpper(strings.TrimSpace(body))
	clean := strings.TrimRight(upper, "?!.")

	// Exact commands or common variations
	if clean == "/SALDO" || clean == "SALDO" || clean == "SALDOS" ||
		clean == "CREDITO" || clean == "CREDITOS" || clean == "CRÉDITO" || clean == "CRÉDITOS" ||
		clean == "LIMITE" || clean == "LIMITES" {
		return true
	}

	// Conversational matching (short sentences only to avoid false positives)
	if len(clean) < 40 {
		hasQueryWord := strings.Contains(clean, "QUANTOS") ||
			strings.Contains(clean, "QUAL") ||
			strings.Contains(clean, "QUANTO") ||
			strings.Contains(clean, "MEU") ||
			strings.Contains(clean, "MEUS") ||
			strings.Contains(clean, "TENHO") ||
			strings.Contains(clean, "VER") ||
			strings.Contains(clean, "CONSULTAR")

		hasSaldoWord := strings.Contains(clean, "SALDO") ||
			strings.Contains(clean, "CREDITO") ||
			strings.Contains(clean, "CRÉDITO") ||
			strings.Contains(clean, "LIMITE")

		if hasQueryWord && hasSaldoWord {
			// Avoid false positives from recording payment terms like "comprei no credito"
			isPayment := strings.Contains(clean, "COMPREI") ||
				strings.Contains(clean, "PAGUEI") ||
				strings.Contains(clean, "VENDI") ||
				strings.Contains(clean, "PAGAMENTO") ||
				strings.Contains(clean, "COMPRA") ||
				strings.Contains(clean, "VENDA") ||
				strings.Contains(clean, "PRAZO")

			if !isPayment {
				return true
			}
		}
	}

	return false
}
