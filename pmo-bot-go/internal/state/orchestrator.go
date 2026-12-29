package state

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// TraceEvent represents a single step in the agent's reasoning.
type TraceEvent struct {
	Action   string      `json:"acao"`
	Tool     string      `json:"tool,omitempty"`
	Input    interface{} `json:"input,omitempty"`
	Output   interface{} `json:"output,omitempty"`
	Provider string      `json:"provider,omitempty"`
	Time     time.Time   `json:"time"`
}

// Orchestrator manages the lifecycle of an agentic session with context injection and traceability.
type Orchestrator struct {
	LLM LLMClient
	SB  *supabase.Client
	MCP *mcp.Server
	// OutputJudge validates the LLM's final response before delivery.
	// Set to nil to disable output governance (e.g. in tests).
	OutputJudge guardrails.OutputJudge
	// HITLController intercepts high-risk tool calls for producer confirmation.
	// Set to nil to disable HITL (development/test mode).
	HITL guardrails.HITLHandler
	// Phone is the producer's WhatsApp number — required for HITL confirmation messages.
	Phone string
	// WhatsApp is the message sender port to deliver confirmation prompts.
	WhatsApp ports.ChannelSender
	// BusinessEvaluator avisa, no pedido de confirmação, do registro acima do limite de segurança.
	BusinessEvaluator guardrails.BusinessEvaluator
	// History guarda o estado da conversa quando uma compra gravada pede
	// complemento (StateAguardandoDetalheCompra). Nil desliga a pergunta.
	History *history.Manager
	// assunto da última resposta; ver assuntoDasFerramentas.
	assunto string
}

// NewOrchestrator creates a new agentic orchestrator.
func NewOrchestrator(provider LLMClient, sb *supabase.Client, mcpServer *mcp.Server) *Orchestrator {
	return &Orchestrator{
		LLM:               provider,
		SB:                sb,
		MCP:               mcpServer,
		OutputJudge:       ActiveOutputJudge,
		HITL:              ActiveHITLController,
		BusinessEvaluator: ActiveBusinessEvaluator,
	}
}

// ExecuteAgenticLoop runs the agentic loop with manual tool calling and automatic fallback between providers.
func (o *Orchestrator) ExecuteAgenticLoop(ctx context.Context, profile *supabase.Profile, systemPrompt string, userMessage string, tools []llm.FerramentaAgnostica, history []llm.MensagemAgnostica, guard *mcp.LoopGuard, agentDomain string, userMemories string, activeContextBlock string, routerResult RouterResult) (string, []llm.MensagemAgnostica, []TraceEvent, llm.UsoMetadados, string, error) {
	promptManager := NewPromptManager()
	sysInst := promptManager.BuildSystemInstruction(profile, systemPrompt, agentDomain, userMemories, activeContextBlock, routerResult)

	var trace []TraceEvent
	var usage llm.UsoMetadados
	var lastToolMsg string
	// Resultado de compra gravada que pede complemento (tipo/peso).
	var complementoCompra map[string]interface{}
	// As gravações que pararam esperando confirmação do produtor. Havendo alguma
	// ao fim do loop, a resposta final é o pedido de confirmação — nunca o texto
	// do LLM, que nos testes E2E chegou a anunciar "✅ Colheita registrada" com
	// nada gravado. Guardadas por ferramenta+argumentos: "comprei adubo e colhi
	// tomate" são duas, e a IA repetir a mesma chamada continua sendo uma.
	pendentes := newPendentes()
	// avisos: registro igual a outro recente, para o produtor decidir.
	var avisos []string
	// faltaQuantidade: registros que não entraram no pedido de confirmação.
	var faltaQuantidade []string
	var usedTools []string
	// gravaram: as ferramentas que salvaram algo. rascunho: o pedido de aprovação
	// de um lote ainda não salvo. corrigir: a resposta anterior afirmou que
	// salvou sem isso, e a IA ganha uma chance de refazer.
	var gravaram []string
	// feitos: o que as ferramentas que salvaram têm a dizer ao produtor.
	// resultados: o que cada uma devolveu, para o avaliador de saída.
	var feitos, resultados []string
	var rascunho string
	corrigir := false
	corrigirBase := false
	effectiveModel := o.LLM.ModelName()

	conversaAnterior := history
	if userMessage != "" {
		history = append(history, llm.MensagemAgnostica{
			Role:    llm.PapelUser,
			Content: userMessage,
		})
	}

	if len(tools) == 0 || strings.Contains(systemPrompt, "CHAT") {
		// Este atalho envia ZERO ferramentas — é o grupo de controle natural da
		// hipótese do DT-37 (a carga das definições causa os timeouts?). Sem
		// instrumentá-lo, a amostra ficaria enviesada: só apareceriam as chamadas
		// pesadas, e não haveria com o que comparar.
		reqBytes := approxRequestBytes(sysInst, history, nil)

		startCall := time.Now()
		resp, err := o.LLM.GenerateContent(ctx, llm.ContentRequest{
			SystemInstruction: sysInst,
			History:           history,
			Tools:             nil,
		})
		latency := time.Since(startCall)

		if err != nil {
			log.Printf("telemetry event=llm_call status=erro turno=0 modelo=%s latency_ms=%d req_bytes=%d ferramentas=0 msgs_historico=%d erro=%q",
				o.LLM.ModelName(), latency.Milliseconds(), reqBytes, len(history), err.Error())
			return "", history, trace, usage, effectiveModel, err
		}

		log.Printf("telemetry event=llm_call status=ok turno=0 modelo=%s latency_ms=%d req_bytes=%d ferramentas=0 msgs_historico=%d input_tokens=%d output_tokens=%d tool_calls=0",
			resp.Model, latency.Milliseconds(), reqBytes, len(history),
			resp.Usage.PromptTokens, resp.Usage.CandidatesTokens)

		usage.PromptTokens += resp.Usage.PromptTokens
		usage.CandidatesTokens += resp.Usage.CandidatesTokens
		usage.TotalTokens += resp.Usage.TotalTokens
		usage.CachedTokens += resp.Usage.CachedTokens
		usage.CacheWriteTokens += resp.Usage.CacheWriteTokens
		effectiveModel = resp.Model

		// Aqui a IA não tem ferramentas, então não há o que refazer.
		if afirma(reSeloGravado, utils.Normalize(resp.Texto)) {
			log.Printf("telemetry event=sucesso_falso intent=CHAT corrigido=false")
			resp.Texto = textoNadaSalvo
		}
		corpo, fonte := separarFonte(resp.Texto, nil)
		corpo = o.encurtar(ctx, corpo, userMessage, nil, &usage)
		corpo = comSuspeita(corpo, userMessage, conversaAnterior...)
		resp.Texto = comFonte(corpo, fonte)

		history = append(history, llm.MensagemAgnostica{
			Role:    llm.PapelAssistant,
			Content: resp.Texto,
		})
		return resp.Texto, history, trace, usage, effectiveModel, nil
	}

	if o.WhatsApp != nil {
		// No generic "paused" presence supported yet
	}

	mcpHandler := &MCPExecutionHandler{MCPServer: o.MCP, Guard: guard, Profile: profile}
	hitlMw := &HITLMiddleware{
		Controller:    o.HITL,
		Phone:         o.Phone,
		Profile:       profile,
	}
	if o.SB != nil && profile != nil && profile.PmoAtivoID > 0 {
		sb, pmo := o.SB, profile.PmoAtivoID
		hitlMw.BuscarDuplicata = func(ctx context.Context, produto string, qtd float64, desde time.Time) (time.Time, string, bool) {
			quando, autor, achou, err := sb.RegistroIgualRecente(ctx, pmo, produto, qtd, desde)
			if err != nil {
				// Falha na checagem não pode travar o registro.
				log.Printf("⚠️ [Duplicata] checagem falhou: %v", err)
				return time.Time{}, "", false
			}
			quem := ""
			if autor != "" && autor != profile.ID {
				if quem = sb.PrimeiroNome(ctx, autor); quem == "" {
					quem = "Outra pessoa do sítio"
				}
			}
			return quando, quem, achou
		}
	}
	if o.BusinessEvaluator != nil && profile != nil {
		evalCtx := guardrails.EvaluationContext{
			PmoID: profile.PmoAtivoID, PropriedadeID: profile.PropriedadeAtivaID, UserID: profile.ID, Telefone: o.Phone,
		}
		hitlMw.AvisoLimite = func(ctx context.Context, ferramenta string, args map[string]interface{}) string {
			return o.BusinessEvaluator.AvisoLimite(ctx, evalCtx, ferramenta, args)
		}
	}

	seenToolCounts := make(map[string]int)

	// DT-37 — sem saber QUAIS ferramentas cada intent realmente usa, apertar o
	// filtro de `GetToolsForIntent` seria chute: se o roteador classificar
	// "registra 10kg de tomate" como RAG e RAG tiver perdido as ferramentas de
	// escrita, o registro falha silenciosamente. Esta linha monta a matriz
	// intent × ferramenta a partir do uso real, para o corte ser feito com dado.
	loopIntent := intentFromSystemPrompt(systemPrompt)

	if profile != nil && profile.Ajudante {
		// Só para a IA não oferecer o que vai ser negado: quem barra é CallTool.
		tools = slices.DeleteFunc(slices.Clone(tools), func(f llm.FerramentaAgnostica) bool { return mcp.Barrada(profile, f.Name) })
	}
	todas := tools
	tools = ferramentasDoAssunto(todas, userMessage, conversaAnterior)
	comFoto := ports.TemFoto(userMessage)
	if comFoto {
		// Lista fechada: refazer o turno também só usa estas.
		tools = ferramentasComFoto(todas, userMessage)
		todas = tools
	}
	reduzidas := len(tools) > 0 && tools[len(tools)-1].Name == ferramentaOutras

	for i := 0; i < 3; i++ {
		if o.WhatsApp != nil {
			go o.WhatsApp.SendTyping(ctx, "", o.Phone)
		}

		turnCtx, turnCancel := context.WithTimeout(ctx, 30*time.Second)

		log.Printf("🤖 [Orchestrator] Turno %d/%d: Tentando provider (%s)...", i+1, 3, o.LLM.ModelName())

		currentHistory := history
		if corrigir {
			corrigir = false
			tools = todas // pode ter faltado justamente a ferramenta do registro
			// Sem o "resuma os resultados" do BuildTurnHistory: não há resultados.
			currentHistory = append(slices.Clone(history), llm.MensagemAgnostica{Role: llm.PapelSystem, Content: avisoSucessoFalso})
		} else if corrigirBase {
			corrigirBase = false
			currentHistory = append(slices.Clone(history), llm.MensagemAgnostica{Role: llm.PapelSystem, Content: avisoConsultarBase})
		} else if i > 0 {
			currentHistory = promptManager.BuildTurnHistory(history)
		}

		// DT-33 — dimensiona a requisição ANTES de enviá-la. Sem isto só se
		// enxerga o sintoma ("timeout") e não a carga que o provocou; medido em
		// bancada, só as definições de ferramentas somam ~29KB (~7,4k tokens).
		reqBytes := approxRequestBytes(sysInst, currentHistory, tools)

		startCall := time.Now()
		resp, err := o.LLM.GenerateContent(turnCtx, llm.ContentRequest{
			SystemInstruction: sysInst,
			History:           currentHistory,
			Tools:             tools,
		})
		latency := time.Since(startCall)

		if err != nil {
			turnCancel()
			// Linha agregável: permite responder "os timeouts se concentram em
			// quais tamanhos de payload?" sem reler log a log.
			log.Printf("telemetry event=llm_call status=erro turno=%d modelo=%s latency_ms=%d req_bytes=%d ferramentas=%d msgs_historico=%d erro=%q",
				i+1, o.LLM.ModelName(), latency.Milliseconds(), reqBytes, len(tools), len(currentHistory), err.Error())
			log.Printf("❌ [CRITICAL ORCHESTRATOR ERROR]: Turno %d — provider failed: %v", i+1, err)
			return "", history, trace, usage, effectiveModel, fmt.Errorf("turno %d — provider failed: %w", i+1, err)
		}
		turnCancel()

		log.Printf("telemetry event=llm_call status=ok turno=%d modelo=%s latency_ms=%d req_bytes=%d ferramentas=%d msgs_historico=%d input_tokens=%d output_tokens=%d tool_calls=%d",
			i+1, resp.Model, latency.Milliseconds(), reqBytes, len(tools), len(currentHistory),
			resp.Usage.PromptTokens, resp.Usage.CandidatesTokens, len(resp.ToolCalls))

		usage.PromptTokens += resp.Usage.PromptTokens
		usage.CandidatesTokens += resp.Usage.CandidatesTokens
		usage.TotalTokens += resp.Usage.TotalTokens
		usage.CachedTokens += resp.Usage.CachedTokens
		usage.CacheWriteTokens += resp.Usage.CacheWriteTokens
		effectiveModel = resp.Model

		// Faltou ferramenta: a IA pediu as outras, ou chamou pelo nome que viu no
		// prompt uma que não recebeu, sem saber os campos. Nada rodou ainda: o
		// turno é refeito com todas.
		if k := slices.IndexFunc(resp.ToolCalls, func(tc llm.ChamadaFerramentaAgnostica) bool { return faltou(tools, tc.Nome) }); reduzidas && k >= 0 {
			log.Printf("telemetry event=ferramentas_liberadas intent=%s turno=%d ofertadas=%d pediu=%s", loopIntent, i+1, len(tools), resp.ToolCalls[k].Nome)
			tools, reduzidas = todas, false
			i--
			continue
		}

		history = append(history, llm.MensagemAgnostica{
			Role:             llm.PapelAssistant,
			Content:          resp.Texto,
			ToolCalls:        resp.ToolCalls,
			ThoughtSignature: resp.ThoughtSignature,
		})

		if len(resp.ToolCalls) == 0 {
			finalTexto := resp.Texto
			if finalTexto == "" && i > 0 {
				if lastToolMsg != "" {
					log.Printf("ℹ️ [Orchestrator] LLM retornou vazio no turno %d, usando mensagem da ferramenta como fallback.", i+1)
					finalTexto = lastToolMsg
				} else {
					log.Printf("ℹ️ [Orchestrator] LLM retornou vazio no turno %d, usando mensagem genérica de sucesso.", i+1)
					finalTexto = "✅ Operação registrada no sistema com sucesso!"
				}
			}

			finalTexto = sanitizeResponse(finalTexto)

			// Texto que o próprio bot monta não passa pelo avaliador: bloqueado, o
			// registro ficaria à espera de um SIM que o produtor não viu pedirem.
			textoDoBot := false

			if l := pendentes.lista(); len(l) > 0 {
				log.Printf("🛡️ [Orchestrator] %s aguarda confirmação — resposta do LLM substituída pelo pedido de confirmação", l[len(l)-1].Nome)
				finalTexto = textoPedidoConfirmacao(o.Phone, linhasFeitas(gravaram, feitos, parteJaSalva), avisos, l...) + comLembretes(faltaQuantidade)
				textoDoBot = true
				history[len(history)-1].Content = finalTexto
				o.guardarConfirmacoes(ctx, profile, l)
			} else if len(gravaram) == 0 && i == 0 && faltaBaseNaFoto(userMessage, usedTools, tools) {
				log.Printf("telemetry event=foto_planta_sem_base intent=%s turno=%d", loopIntent, i+1)
				corrigirBase = true
				history = history[:len(history)-1]
				continue
			} else if len(gravaram) == 0 && anunciaGravacao(finalTexto, len(usedTools) > 0) {
				// Só no primeiro turno: depois dele não sobra volta para a IA
				// chamar a ferramenta e ainda responder.
				refazer := i == 0
				log.Printf("telemetry event=sucesso_falso intent=%s turno=%d refazer=%t", loopIntent, i+1, refazer)
				if refazer {
					corrigir = true
					history = history[:len(history)-1]
					continue
				}
				finalTexto = textoNadaSalvo
				if comFoto {
					finalTexto = textoFotoSemRegistro
				}
				textoDoBot = true
				if rascunho != "" {
					finalTexto = rascunho
					textoDoBot = false
				}
				history[len(history)-1].Content = finalTexto
			} else if len(gravaram) > 0 {
				if t, faltas := corrigirAnuncio(finalTexto, gravaram, slices.ContainsFunc(usedTools, soConsulta)); len(faltas) > 0 {
					log.Printf("telemetry event=sucesso_falso intent=%s turno=%d parcial=true faltou=%q", loopIntent, i+1, faltas)
					finalTexto = t
					history[len(history)-1].Content = finalTexto
				}
			}

			// Antes do avaliador: ele confere o texto que o produtor vai receber.
			if !textoDoBot && rascunho == "" {
				corpo, fonte := separarFonte(finalTexto, resultados)
				if len(gravaram) == 0 {
					corpo = o.encurtar(ctx, corpo, userMessage, usedTools, &usage)
				}
				corpo = comAvisoSemBase(corpo, userMessage, resultados)
				corpo = comSuspeita(corpo, userMessage, conversaAnterior...)
				finalTexto = comFonte(corpo, comFonteDaJanelaMZ(corpo, fonte, resultados))
				history[len(history)-1].Content = finalTexto
			}

			if !textoDoBot && rascunho == "" && len(gravaram) == 0 {
				o.assunto = assuntoDasFerramentas(usedTools)
			}

			if finalTexto != "" && o.OutputJudge != nil && !textoDoBot {
				// Mesma derivação usada pela telemetria (loopIntent): manter as
				// duas cópias em sincronia era convite a divergência silenciosa.
				judgeIntent := loopIntent
				if judgeIntent == intentDesconhecido {
					judgeIntent = ""
				}

				if judgeIntent == "" {
					log.Printf("⏩ [Judge] Pulando auditoria — intent conversacional (CHAT ou desconhecido)")
				} else {
					startJudge := time.Now()
					verdict := o.OutputJudge.Judge(ctx, guardrails.JudgeRequest{
						UserInput:    userMessage,
						LLMOutput:    finalTexto,
						Intent:       judgeIntent,
						ModalityFarm: profile.ModalidadePredominante,
						ToolsUsed:    usedTools,
						ToolResults:  resultados,
						Hoje:         utils.Agora(ctx).Format("02/01/2006 15:04"),
						// "É uma única planta" não diz qual: a cultura veio da foto.
						Foto: fotoRecente(conversaAnterior),
					})
					log.Printf("⏱️ [TRACING] Sub-passo: Output Judge: %v", time.Since(startJudge))
					if !verdict.Approved {
						log.Printf("🚨 [Judge] Resposta BLOQUEADA — violations=%v reason=%s", verdict.Violations, verdict.Reason)
						finalTexto = buildJudgeBlockedMessage(verdict, gravaram, feitos)
						o.assunto = ""
						history[len(history)-1].Content = finalTexto
					}
				}
			}

			if complementoCompra != nil && len(pendentes.ordem) == 0 && finalTexto != "" {
				if p := IniciarComplementoCompra(o.History, o.Phone, complementoCompra); p != "" {
					finalTexto += "\n\n" + p
					history[len(history)-1].Content = finalTexto
				}
			}

			return finalTexto, history, trace, usage, effectiveModel, nil
		}

		// Ferramentas de consulta devolvem "resposta_direta": o texto pronto
		// vai ao produtor sem passar pelo LLM, que reescrevia (pt-BR em vez de
		// pt-MZ, sem negrito, frase extra). Só quando TODAS as chamadas do
		// turno são diretas; misturada com outra, o LLM compõe a resposta.
		var respostasDiretas []string
		todasDiretas, todasPendentes := true, true
		for _, tc := range resp.ToolCalls {
			usedTools = append(usedTools, tc.Nome)
			canteiroComoLocal(tc)
			removerLocalInventado(tc.Args, history)
			removerCertificacaoInventada(tc, history)
			// Só o SIM do produtor confirma, e quem lê o SIM é o webhook. A IA
			// mandava confirmed=true ao ouvir "Foi na horta" e o registro ia para
			// o caderno sem confirmação (DT-150).
			if _, ok := tc.Args["confirmed"]; ok {
				log.Printf("telemetry event=confirmacao_da_ia_ignorada tool=%s", tc.Nome)
				delete(tc.Args, "confirmed")
			}
			log.Printf("telemetry event=tool_invoked intent=%s tool=%s turno=%d ferramentas_ofertadas=%d",
				loopIntent, tc.Nome, i+1, len(tools))
			trace = append(trace, TraceEvent{
				Action:   "tool_call",
				Tool:     tc.Nome,
				Input:    tc.Args,
				Provider: resp.Provider,
				Time:     time.Now(),
			})

			// Gerar IdempotencyKey determinística por grupo (tool_name + canonical_args)
			cJSON, _ := guardrails.NormalizeCanonicalJSON(tc.Args)
			groupKey := tc.Nome + ":" + string(cJSON)
			occurrenceIdx := seenToolCounts[groupKey]
			seenToolCounts[groupKey]++

			messageID := ""
			if mid, ok := ctx.Value("message_id").(string); ok && mid != "" {
				messageID = mid
			} else if rawID, ok := ctx.Value("raw_payload_id").(string); ok && rawID != "" {
				messageID = rawID
			} else {
				messageID = fmt.Sprintf("msg-%d", len(history))
			}

			phone := ""
			if profile != nil {
				phone = profile.Telefone
			}

			idempKey, errIdemp := guardrails.GenerateIdempotencyKey(phone, messageID, tc.Nome, tc.Args, occurrenceIdx)
			if errIdemp != nil {
				log.Printf("⚠️ [Orchestrator] Falha ao gerar IdempotencyKey para %s: %v", tc.Nome, errIdemp)
			}

			req := ToolRequest{
				ToolName:       tc.Nome,
				ToolID:         tc.ID,
				RawArgs:        tc.Args,
				Provider:       resp.Provider,
				IdempotencyKey: idempKey,
				OccurrenceIdx:  occurrenceIdx,
				TraceEvents:    &trace,
				History:        &history,
			}

			// 1. Contexto - não injetamos mais IDs em req.RawArgs
			// (Eles agora vão tipados via Profile no momento da execução)

			var toolResp ToolResponse
			var errChain error
			if comFoto && foraDaLista(tools, tc.Nome) {
				toolResp.Result = map[string]interface{}{"status": "recusada", "message": "Esta ferramenta não pode ser usada a partir de uma foto. Se a pessoa quiser isso, ela precisa escrever."}
			} else if p := perguntaDaQuantidade(o.Phone, tc, userMessage); p != "" {
				// Nada foi pedido nem gravado: falta o produtor dizer quanto foi.
				if l := lembreteDaQuantidade(o.Phone, tc); !slices.Contains(faltaQuantidade, l) {
					faltaQuantidade = append(faltaQuantidade, l)
				}
				toolResp.Result = map[string]interface{}{"status": "requires_user_input", "resposta_direta": p,
					"message": "Ainda não registrado: falta a quantidade. Pergunte ao produtor: " + p}
			} else {
				// 2. HITL
				pede, aviso := hitlMw.Process(ctx, &req)
				req.PedeSIM = pede
				if aviso != "" && !slices.Contains(avisos, aviso) {
					avisos = append(avisos, aviso)
				}

				// 3. Executar Ferramenta
				toolResp, errChain = mcpHandler.Execute(ctx, &req)
			}

			var resMap map[string]interface{}
			if errChain != nil {
				resMap = map[string]interface{}{"error": errChain.Error()}
				todasDiretas, todasPendentes = false, false
			} else {
				var ok bool
				resMap, ok = toolResp.Result.(map[string]interface{})
				if !ok {
					resMap = map[string]interface{}{"result": toolResp.Result}
				}

				if _, ok := resMap["complemento"].(map[string]interface{}); ok {
					complementoCompra = resMap
				}
				if d, ok := resMap["resposta_direta"].(string); ok && d != "" {
					respostasDiretas = append(respostasDiretas, d)
				} else {
					todasDiretas = false
				}

				if ferramentaGravou(tc.Nome, tc.Args, resMap) {
					gravaram = append(gravaram, tc.Nome)
					if f, ok := resMap["feito"].(string); ok && f != "" {
						feitos = append(feitos, f)
					}
				} else if m, ok := resMap["mensagem"].(string); ok && resMap["status"] == "pending_approval" {
					rascunho = m
				}

				todasPendentes = todasPendentes && resMap["motivo"] == mcp.MotivoConfirmacaoPendente

				// O mesmo registro já pedido ao tratar outra intenção desta mensagem
				// não entra duas vezes: o SIM gravaria os dois.
				if resMap["motivo"] == mcp.MotivoConfirmacaoPendente {
					if jaPedido(ctx, tc.Nome) {
						resMap = map[string]interface{}{"status": "ja_pedido", "message": "A confirmação deste registro já foi pedida ao produtor. Não fale dele; responda só o resto da mensagem."}
					} else {
						pendentes.incluir(groupKey, comData(ctx, tc), i)
					}
				}

				if msg, ok := resMap["message"].(string); ok && msg != "" {
					lastToolMsg = msg
				} else if res, ok := resMap["result"].(string); ok && res != "" {
					lastToolMsg = res
				} else if s, ok := toolResp.Result.(string); ok && s != "" {
					lastToolMsg = s
				}
			}

			outputJSON, _ := json.Marshal(resMap)
			resultados = append(resultados, tc.Nome+": "+string(outputJSON))

			history = append(history, llm.MensagemAgnostica{
				Role:     llm.PapelTool,
				Content:  string(outputJSON),
				ToolID:   tc.ID,
				ToolName: tc.Nome,
			})

			trace = append(trace, TraceEvent{
				Action: "tool_return",
				Tool:   tc.Nome,
				Output: resMap,
				Time:   time.Now(),
			})
		}

		if todasDiretas && len(respostasDiretas) > 0 && len(pendentes.ordem) == 0 {
			finalTexto := strings.Join(respostasDiretas, "\n\n")
			history = append(history, llm.MensagemAgnostica{Role: llm.PapelAssistant, Content: finalTexto})
			return finalTexto, history, trace, usage, effectiveModel, nil
		}

		// Tudo espera o SIM e a mensagem só pedia isso: o próximo turno geraria um
		// texto que o pedido de confirmação substitui. Com mais de um pedido ele
		// continua, porque é nele que a IA às vezes trata o segundo.
		if todasPendentes && len(pendentes.ordem) > 0 && pedidoUnico(userMessage) {
			log.Printf("telemetry event=turno_dispensado intent=%s turno=%d", loopIntent, i+1)
			break
		}
	}

	// Turno dispensado, ou a IA gastou todos repetindo a ferramenta.
	if l := pendentes.lista(); len(l) > 0 {
		pedido := textoPedidoConfirmacao(o.Phone, linhasFeitas(gravaram, feitos, parteJaSalva), avisos, l...) + comLembretes(faltaQuantidade)
		history = append(history, llm.MensagemAgnostica{Role: llm.PapelAssistant, Content: pedido})
		o.guardarConfirmacoes(ctx, profile, l)
		return pedido, history, trace, usage, effectiveModel, nil
	}

	return "Desculpe, excedi o limite de passos para processar sua solicitação.", history, trace, usage, effectiveModel, nil
}

// buildJudgeBlockedMessage é o que o produtor lê quando o avaliador de saída
// barra a resposta. Só o texto foi barrado: o que as ferramentas já salvaram
// continua valendo, e vai dito aqui. Ninguém é avisado do bloqueio, então a
// mensagem não promete contato.
func buildJudgeBlockedMessage(verdict guardrails.JudgeVerdict, gravaram, feitos []string) string {
	// Map policy codes to Portuguese user-friendly explanations
	policyExplanations := map[string]string{
		"PESTICIDAS_PROIBIDOS":   "menção a pesticidas proibidos no sistema orgânico",
		"DOSAGEM_PERIGOSA":       "dosagem sugerida fora dos limites agronômicos seguros",
		"ALUCINACAO_DADOS":       "informações não confirmadas nos seus registros",
		"INFORMACAO_REGULATORIA": "orientação regulatória que requer verificação especializada",
		"PII_VAZAMENTO":          "dados sensíveis detectados na resposta",
		"CONTEUDO_OFENSIVO":      "conteúdo inadequado detectado",
	}

	reason := "política de segurança agronômica"
	if len(verdict.Violations) > 0 {
		if friendly, ok := policyExplanations[verdict.Violations[0]]; ok {
			reason = friendly
		}
	}

	if len(gravaram) > 0 {
		return strings.Join(linhasFeitas(gravaram, feitos, "✅ O que você pediu foi salvo."), "\n") + fmt.Sprintf("\n\n⚠️ Não mostrei o resto da resposta porque a revisão automática apontou %s.", reason)
	}

	return fmt.Sprintf(
		"⚠️ Não mostrei a resposta porque a revisão automática apontou %s.\n\n"+
			"Pode perguntar de outro jeito? Se for uma dúvida de manejo, confirme com o seu técnico de campo. 🌱",
		reason,
	)
}

// reToolCallJSON matches any JSON object that looks like a tool/function call leak.
// It catches:
//   - {"tool_calls": ...}
//   - {"name": "...", "args": ...}
//   - {"function_call": ...}
//   - Markdown-fenced JSON blocks (```json ... ```)
var (
	reToolCallBlock  = regexp.MustCompile(`(?s)\x60{3}(?:json)?\s*\{[^\x60]*"(?:tool_calls|function_call|name)[^\x60]*\}\s*\x60{3}`)
	reInlineToolCall = regexp.MustCompile(`(?s)\{[^{}]*"(?:tool_calls|function_call)"[^{}]*\}`)
	reNameArgsBlock  = regexp.MustCompile(`(?s)\{[^{}]*"name"\s*:\s*"[a-z_]+"[^{}]*"args"\s*:\s*\{[^}]*\}[^{}]*\}`)
)

// sanitizeResponse removes any tool_call/function_call JSON that accidentally
// leaked into the LLM's final text response before it is delivered to the user.
// It is fail-safe: if stripping produces an empty string, the original is returned
// so we never send a blank message to the producer.
func sanitizeResponse(text string) string {
	original := text

	// Strip markdown-fenced JSON blocks first (greedy block match)
	text = reToolCallBlock.ReplaceAllString(text, "")

	// Strip inline {"tool_calls": ...} or {"function_call": ...} objects
	text = reInlineToolCall.ReplaceAllString(text, "")

	// Strip {"name": "tool_name", "args": {...}} patterns
	text = reNameArgsBlock.ReplaceAllString(text, "")

	text = strings.TrimSpace(text)

	if text == "" {
		log.Printf("⚠️ [Sanitize] Resposta ficou vazia após limpeza de tool_call JSON — restaurando original truncado")
		// Return a generic safe message instead of leaking the raw original
		return "✅ Operação processada com sucesso!"
	}

	if text != original {
		log.Printf("🛡️ [Sanitize] Tool-call JSON removido da resposta final (len antes=%d, depois=%d)", len(original), len(text))
	}

	return text
}

// FilterToolsByRouterResult is a defensive filter that subsets tools based on the RouterResult.
// It applies graceful degradation (fallback) if the router result is invalid.
func FilterToolsByRouterResult(result RouterResult, tools []mcp.Tool) []mcp.Tool {
	if err := result.Validate(); err != nil {
		log.Printf("⚠️ [Orchestrator] RouterResult inválido: %v. Aplicando fallback seguro.", err)
		return getFallbackTools(tools)
	}

	var filtered []mcp.Tool
	for _, tool := range tools {
		switch tool.Category {
		case mcp.CategoryRAG:
			if result.PrimaryIntent == IntentAgronomy || (result.SecondaryIntent != nil && *result.SecondaryIntent == IntentAgronomy) {
				filtered = append(filtered, tool)
			}
		case mcp.CategoryDBRead:
			if result.PrimaryIntent == IntentDatabase || (result.SecondaryIntent != nil && *result.SecondaryIntent == IntentDatabase) || result.IsMixed {
				filtered = append(filtered, tool)
			}
		case mcp.CategoryDBWrite:
			if result.NeedsWrite && result.WriteScope != WriteScopeNone {
				filtered = append(filtered, tool)
			}
		case mcp.CategoryChat:
			// Ferramentas de chat/clarificação são sempre seguras
			filtered = append(filtered, tool)
		}
	}
	return filtered
}

func getFallbackTools(tools []mcp.Tool) []mcp.Tool {
	var fallback []mcp.Tool
	for _, tool := range tools {
		if tool.Category == mcp.CategoryChat || tool.Category == mcp.CategoryRAG {
			fallback = append(fallback, tool)
		}
	}
	return fallback
}

// approxRequestBytes estima o tamanho da requisição enviada ao LLM.
//
// Aproximação deliberada: serializa o que domina o payload (instrução de
// sistema, histórico e definições de ferramentas) sem replicar a conversão
// específica de cada provider. Serve para correlacionar carga com latência e
// timeout — ordem de grandeza, não cobrança.
func approxRequestBytes(sysInst string, history []llm.MensagemAgnostica, tools []llm.FerramentaAgnostica) int {
	total := len(sysInst)

	for _, m := range history {
		total += len(m.Content)
		for _, tc := range m.ToolCalls {
			total += len(tc.Nome) + len(tc.Args)
		}
	}

	if raw, err := json.Marshal(tools); err == nil {
		total += len(raw)
	}

	return total
}

// intentDesconhecido marca conversas sem intent operacional (CHAT ou não
// classificado) — nesses casos o Output Judge é pulado.
const intentDesconhecido = "CHAT_OU_DESCONHECIDO"

// intentFromSystemPrompt deriva o intent a partir do prompt de sistema em uso.
//
// Reproduz a mesma heurística já aplicada ao Output Judge, extraída para poder
// ser usada também na telemetria — sem ela, os eventos de uso de ferramenta não
// teriam como ser agrupados por intent.
func intentFromSystemPrompt(systemPrompt string) string {
	switch {
	case strings.Contains(systemPrompt, "RAG") || strings.Contains(systemPrompt, "duvida"):
		return "RAG"
	case strings.Contains(systemPrompt, "DATABASE") || strings.Contains(systemPrompt, "registro"):
		return "DATABASE"
	case strings.Contains(systemPrompt, "FINANCE") || strings.Contains(systemPrompt, "financeiro"):
		return "FINANCE"
	default:
		return intentDesconhecido
	}
}

// textoPedidoConfirmacao monta, sem LLM, o pedido de confirmação de uma
// ferramenta de gravação que ainda não executou, com os dados que serão
// salvos — para o produtor conferir antes de responder SIM. feitas é o que a
// mesma mensagem já salvou: sem isso, "não salvei nada" escondia o lembrete.
func textoPedidoConfirmacao(phone string, feitas, avisos []string, tcs ...llm.ChamadaFerramentaAgnostica) string {
	var b strings.Builder
	if len(feitas) > 0 {
		b.WriteString(strings.Join(feitas, "\n") + "\n\n")
	}
	if len(avisos) > 0 {
		b.WriteString(strings.Join(avisos, "\n") + "\n\n")
	}
	for i, tc := range tcs {
		if i > 0 {
			b.WriteString("\n\n")
		}
		fmt.Fprintf(&b, "📝 *Confirma %s?*\n\n%s", acaoConfirmacao(tc.Nome), guardrails.FormatArgsForHuman(phone, tc.Args))
		if campo := campoDoLocal[tc.Nome]; campo != "" && (tc.Args[campo] == nil || tc.Args[campo] == "") {
			b.WriteString("\n• *Local:* não informado (se quiser, diga onde foi)")
		}
	}
	quais, falta := "", "nada"
	if len(feitas) > 0 {
		falta = "este registro"
	}
	if len(tcs) > 1 {
		quais = fmt.Sprintf(" os %d", len(tcs))
		if len(feitas) > 0 {
			falta = "estes registros"
		}
	}
	fmt.Fprintf(&b, "\n\nResponda *SIM* para salvar%s, ou me diga o que corrigir. Ainda não salvei %s.", quais, falta)
	if utils.EhMocambique(phone) {
		return ptMZ.Replace(b.String())
	}
	return b.String()
}

// ptMZ passa o texto fixo do pedido para o português de Moçambique.
var ptMZ = strings.NewReplacer(
	"o registro de ", "o registo de ", "este registro", "este registo", "estes registros", "estes registos",
	"para salvar", "para guardar", "não salvei", "não guardei", "Já salvei", "Já guardei", "ou me diga", "ou diga-me",
	"*Tipo:* Semeadura", "*Tipo:* Sementeira",
)
