// Package prompt manages system prompts for the bot.
// Prompts belong to the DOMAIN (agronomy, finance), not to any specific LLM
// provider. This package owns the //go:embed directives and the intent-based
// prompt selection logic that was previously coupled to the gemini package.
package prompt

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

//go:embed prompts/system_prompt.md
var systemPrompt string

//go:embed prompts/agronomist.md
var systemPromptAgronomist string

//go:embed prompts/db_operator.md
var systemPromptDBOperator string

//go:embed prompts/agronomist_vision.md
var systemPromptAgronomistVision string

//go:embed prompts/meta_rag_judge.txt
var systemPromptMetaRAGJudge string

// geminiPromptsJSON holds the contents of prompts/gemini.json, embedded
// at compile time so the binary is fully self-contained (no runtime file reads).
//
// SOURCE OF TRUTH for editing: configs/prompts/gemini.json (project root).
// The file at prompts/gemini.json is a compile-time copy kept in sync.
//
//go:embed prompts/gemini.json
var geminiPromptsJSON []byte

// geminiPromptsConfig is the Go representation of gemini.json.
// It is populated once at package init and is safe for concurrent reads.
type geminiPromptsConfig struct {
	RouterPrompt string `json:"router_prompt"`
}

// geminiCfg holds the parsed prompt configuration. A zero-value is safe:
// RouterSystemPrompt() falls back to a minimal inline template on parse error.
var geminiCfg geminiPromptsConfig

func init() {
	if err := json.Unmarshal(geminiPromptsJSON, &geminiCfg); err != nil {
		log.Printf("[prompt] WARNING: failed to parse gemini.json — using inline fallback: %v", err)
	}
}

// VisionPrompt returns the system instruction for agronomic image analysis.
func VisionPrompt() string {
	return systemPromptAgronomistVision
}

// MetaRAGJudgePrompt returns the system instruction for the Meta-RAG CMM Judge.
func MetaRAGJudgePrompt() string {
	return systemPromptMetaRAGJudge
}

// ForIntent selects the correct specialist system prompt based on the
// classified Intent from the Router. Falls back to the default monolithic
// prompt for CHAT or any unrecognized intent. Sem telefone, assume Brasil.
func ForIntent(intent llm.Intent, modality string, temProducaoParalela bool) string {
	return forIntent(intent, modality, temProducaoParalela, "BR", utils.TimezoneSistema())
}

// ForIntentPais é como ForIntent, mas usa o país do telefone do produtor
// para preencher {{PAIS}} no prompt (ex.: regras e vocabulário de Moçambique).
func ForIntentPais(intent llm.Intent, modality string, temProducaoParalela bool, phone string) string {
	return forIntent(intent, modality, temProducaoParalela, PaisDoTelefone(phone), utils.FusoDoTelefone(phone))
}

// PaisDoTelefone devolve "MZ" para números com DDI 258 (Moçambique) e "BR"
// para os demais.
func PaisDoTelefone(phone string) string {
	if utils.EhMocambique(phone) {
		return "MZ"
	}
	return "BR"
}

func forIntent(intent llm.Intent, modality string, temProducaoParalela bool, pais string, fuso *time.Location) string {
	var p string
	switch intent {
	case llm.IntentRAG, "AGRONOMY", "WORKFLOW", "SCHEDULING":
		p = systemPromptAgronomist
	case llm.IntentDatabase:
		p = systemPromptDBOperator
	default:
		p = systemPrompt
	}

	// O system_prompt.md já traz a regra de Moçambique; os especialistas não.
	if pais == "MZ" && p != systemPrompt {
		p += regraMocambique
	}

	// Inject dynamic context
	p = strings.ReplaceAll(p, "{{MODALIDADE_PREDOMINANTE}}", modality)
	p = strings.ReplaceAll(p, "{{PAIS}}", pais)

	parallelMsg := "NÃO"
	if temProducaoParalela {
		parallelMsg = "SIM"
	}
	p = strings.ReplaceAll(p, "{{TEM_PRODUCAO_PARALELA}}", parallelMsg)

	// Inject current date (avoids hardcoded dates in prompts)
	now := time.Now().In(fuso)
	currentDateBR := now.Format("02 de Janeiro de 2006")
	p = strings.ReplaceAll(p, "{{CURRENT_DATE_BR}}", currentDateBR)

	// Injetar rigidamente no cabeçalho
	// Com o dia da semana: sem ele a IA erra a conta de "sexta que vem". A hora
	// fica de fora para o começo do prompt não mudar a cada minuto e perder o cache.
	header := fmt.Sprintf("Data atual do sistema: %s (%s)\n\n", now.Format("2006-01-02"), utils.DiaDaSemana(now))
	return header + p
}

// regraMocambique vale para os prompts especialistas (agronomist, db_operator).
const regraMocambique = `

## PRODUTOR DE MOÇAMBIQUE (CRÍTICO, vale acima das regras anteriores)
- Escreva em português de Moçambique: "registar", "registo", "machamba". Nunca "registrar", "registro", "fazenda" ou "sítio".
- Para semear, diga "sementeira", nunca "semeadura". A planta nova que vai para a machamba é "muda" ou "plântula": repita a palavra que o produtor usou e, se ele não usou nenhuma, diga "plantas". Passar para a machamba é "transplante"; onde ela cresce é "alfobre" ou "viveiro".
- Para localizar a machamba, pergunte *distrito e província*, nunca cidade, município ou estado.
- Valores em meticais (MT), nunca em R$.
- Não cite leis nem normas brasileiras (Lei 10.831, IN 46, Portaria 52).
`

// RouterSystemPrompt returns the system instruction for intent classification.
// The template body is loaded from configs/prompts/gemini.json (key: "router_prompt")
// so it can be audited and tuned without recompiling the binary — only the
// {{CURRENT_DATE}} placeholder is injected at call time.
func RouterSystemPrompt(ctx context.Context) string {
	template := geminiCfg.RouterPrompt
	if template == "" {
		// Inline fallback — only reached if gemini.json failed to parse at init.
		template = "Você é um classificador de intenções agrícolas. Data atual do sistema: {{CURRENT_DATE}}"
		log.Printf("[prompt] WARNING: RouterSystemPrompt using inline fallback — check gemini.json")
	}
	// A mesma data que ForIntentPais põe no outro prompt: duas fontes de "hoje"
	// diferentes fariam o bot se contradizer na mesma conversa.
	return strings.ReplaceAll(template, "{{CURRENT_DATE}}", utils.Hoje(ctx))
}
