package state

import (
	"fmt"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/okf"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// PromptManager handles the construction and contextualization of prompts for the LLM.
type PromptManager struct{}

// NewPromptManager creates a new PromptManager.
func NewPromptManager() *PromptManager {
	return &PromptManager{}
}

// BuildSystemInstruction composes the final system prompt with farm context and output guardrails.
func (m *PromptManager) BuildSystemInstruction(profile *supabase.Profile, basePrompt string, agentDomain string, userMemories string, activeContextBlock string, routerResult RouterResult) string {
	farmContext := ""
	if profile != nil && profile.ID != "" {
		farmContext = "\n[CONTEXTO DO USUÁRIO]:\n" // sem o id da conta: nenhuma ferramenta o pede à IA
		if profile.PropriedadeAtivaID > 0 {
			farmContext += fmt.Sprintf("- propriedade_id: %d\n", profile.PropriedadeAtivaID)
			if len(profile.Talhoes) > 0 {
				talhoesNames := []string{}
				for _, t := range profile.Talhoes {
					talhoesNames = append(talhoesNames, fmt.Sprintf("%s (ID: %d)", t.Nome, t.ID))
				}
				farmContext += fmt.Sprintf("- Talhões Disponíveis: %s\n", strings.Join(talhoesNames, ", "))
			}
		}
		if profile.PmoAtivoID > 0 {
			farmContext += fmt.Sprintf("- pmo_id: %d\n", profile.PmoAtivoID)
		}
		if profile.Ajudante {
			farmContext += "- Esta pessoa AJUDA no sítio de outra: pode registrar o trabalho, consultar registros e áreas e pedir lembretes. Balanço financeiro, link do app, caderno em PDF, cooperativa e mudanças em áreas, propriedade ou plano de manejo são só da pessoa responsável pelo sítio; se pedir, diga isso em uma frase.\n"
		} else if profile.PropriedadeAtivaID > 0 {
			farmContext += "- Se quiser que outra pessoa (marido, filha, funcionário) também anote pelo WhatsApp dela, você não faz isso: diga para mandar *adicionar ajudante*. Para tirar alguém, *remover ajudante*.\n"
		}
	}

	toolCallGuardrail := "\n\n[REGRA ABSOLUTA DE SAÍDA]: NUNCA inclua JSON de chamadas de ferramenta (tool_calls, function_call, {\"name\":..., \"args\":...}, etc.) na sua resposta final ao usuário. A sua resposta deve ser APENAS texto amigável em Português. Se uma ferramenta foi executada, descreva o RESULTADO da ação com palavras simples."

	// Core Prompt Mínimo + Injeção Dinâmica Baseada no Roteador
	corePrompt := "Você é o assistente IA do ManejoORG. Responda de forma concisa e amigável."
	if basePrompt != "" {
		corePrompt = basePrompt // Permite override se já houver um basePrompt forte
	}

	intentContext := ""
	switch routerResult.PrimaryIntent {
	case IntentAgronomy:
		intentContext = "\n[FOCO AGRONÔMICO]: O usuário tem dúvidas técnicas. Baseie-se em práticas de manejo orgânico, evite recomendações sintéticas e forneça instruções claras e aplicáveis ao campo."
	case IntentDatabase:
		intentContext = "\n[FOCO DE DADOS]: O usuário quer ler ou escrever dados (ex: plantio, colheita, insumos). Extraia os parâmetros exatos (talhão, cultura, datas). SEMPRE peça confirmação antes de salvar algo, a menos que ele já tenha dado todos os dados."
	case IntentChat, IntentClarification:
		intentContext = "\n[FOCO CONVERSACIONAL]: Seja empático, objetivo e peça mais detalhes se a intenção do usuário não for clara."
	}

	if routerResult.IsMixed && routerResult.SecondaryIntent != nil && *routerResult.SecondaryIntent != "" {
		intentContext += fmt.Sprintf("\n[ATENÇÃO HÍBRIDA]: O usuário também expressou intenção secundária (%s). Adapte a resposta para integrar as duas necessidades (ex: tirar a dúvida E preparar o registro).", *routerResult.SecondaryIntent)
	}

	// DT-60 — a ordem de concatenação importa para o cache implícito do
	// Gemini (2.5+): o provedor casa cache por PREFIXO comum entre chamadas
	// consecutivas. Antes, intentContext/farmContext (variam por
	// usuário/turno) e userMemories (varia até dentro da mesma conversa,
	// conforme a pergunta atual) vinham ANTES do prompt/OKF estáveis — o
	// prefixo nunca se repetia entre chamadas, e o cache implícito não tinha
	// chance de bater, mesmo sem nenhuma infraestrutura de cache explícito.
	// Mesmo conteúdo e mesma lógica de montagem de cada string abaixo; só a
	// ORDEM de concatenação final muda: estável (corePrompt/regras + OKF +
	// RAG) primeiro, dinâmico (intent, contexto do usuário, memórias) depois.
	stableCore := corePrompt + "\nUse as ferramentas para consultar ou registrar dados. Se as informações críticas (como IDs de talhão ou PMO) já constam no contexto acima, use-as DIRETAMENTE sem perguntar ou consultar novamente." + toolCallGuardrail

	sysInst := "<IDENTIDADE_E_REGRAS_LLM>\n" + stableCore + "\n</IDENTIDADE_E_REGRAS_LLM>\n\n"

	// Injeta a camada estática de OKF de forma segmentada
	if okf.GlobalLoader != nil {
		sysInst += "<REGRAS_NEGOCIO_OKF>\n" + okf.GlobalLoader.GetContextForDomain(agentDomain) + "\n</REGRAS_NEGOCIO_OKF>\n\n"
	}

	// Adiciona a instrução para balanceamento RAG vs OKF apenas para agronomia
	if agentDomain == "agronomy" {
		sysInst += "<INSTRUCAO_RAG>\nQuando invocares a ferramenta \"ConsultarBaseConhecimento\", os resultados fornecidos refletem o histórico dinâmico. As <REGRAS_NEGOCIO_OKF> têm precedência e são ABSOLUTAS. Se o RAG devolver informação que contradiga as regras estáticas, ignora a informação do RAG.\n</INSTRUCAO_RAG>\n\n"
	}

	// Bloco dinâmico por último: intent do turno + contexto do usuário (mesma
	// concatenação de antes, só relocada) e, ao final, as memórias top-3.
	sysInst += intentContext + "\n" + farmContext

	if userMemories != "" {
		sysInst += "\n\n<MEMORIA_DO_PRODUTOR>\n" + userMemories + "\n</MEMORIA_DO_PRODUTOR>\n\n"
	}

	if activeContextBlock != "" {
		sysInst += "\n\n<CONTEXTO_ATIVO_RECENTE>\n" + activeContextBlock + "</CONTEXTO_ATIVO_RECENTE>\n\n"
	}

	return sysInst
}

// BuildActiveContextBlock formata fragmentos ativos em um bloco organizado e com limites por categoria.
func (m *PromptManager) BuildActiveContextBlock(frags []ports.MemoryFragment) string {
	if len(frags) == 0 {
		return ""
	}

	maxPerCategory := map[string]int{
		"regulation":   2,
		"agronomy":     3,
		"farm_context": 3,
		"finance":      2,
	}

	const maxTotal = 5
	const maxChars = 800

	var bldr strings.Builder
	catCount := map[string]int{}
	totalFrags := 0
	totalChars := 0

	for _, f := range frags {
		if totalFrags >= maxTotal {
			break
		}

		limit, ok := maxPerCategory[f.Category]
		if !ok {
			limit = 2
		}
		if catCount[f.Category] >= limit {
			continue
		}

		age := utils.RelativeTime(f.CreatedAt)
		line := fmt.Sprintf("[%s | Score: %.2f | %s]:\n%s\n\n",
			f.Category, f.ImportanceScore, age, f.Fragment)

		if totalChars+len(line) > maxChars {
			break
		}
		bldr.WriteString(line)
		totalChars += len(line)
		catCount[f.Category]++
		totalFrags++
	}

	if bldr.Len() == 0 {
		return ""
	}
	return bldr.String()
}


// BuildTurnHistory injects summary rules for multi-turn loops, specially handling pending HITL.
func (m *PromptManager) BuildTurnHistory(baseHistory []llm.MensagemAgnostica) []llm.MensagemAgnostica {
	currentHistory := append([]llm.MensagemAgnostica{}, baseHistory...)

	hasPendingHITL := false
	for _, hMsg := range baseHistory {
		if hMsg.Role == llm.PapelTool && strings.Contains(hMsg.Content, "awaiting_confirmation") {
			hasPendingHITL = true
			break
		}
	}

	summaryInstruction := "RESUMO OBRIGATÓRIO: NUNCA retorne uma resposta vazia. Resuma os resultados das ferramentas executadas de forma amigável para o usuário."
	if hasPendingHITL {
		summaryInstruction += " IMPORTANTE: Se o status de alguma ferramenta for 'awaiting_confirmation', isso significa que a operação NÃO foi concluída e está aguardando aprovação do produtor pelo WhatsApp. Você deve informar ao usuário de forma clara que a ação específica aguarda confirmação e que uma solicitação de aprovação foi enviada para o WhatsApp dele, e NUNCA dizer que a operação foi concluída ou registrada com sucesso."
	}

	currentHistory = append(currentHistory, llm.MensagemAgnostica{
		Role:    llm.PapelSystem,
		Content: summaryInstruction,
	})

	return currentHistory
}

