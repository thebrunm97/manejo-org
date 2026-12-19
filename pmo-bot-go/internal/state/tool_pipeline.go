package state

import (
	"context"
	"log"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/domain"
	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// ToolRequest encapsulates the context and payload of a tool execution.
type ToolRequest struct {
	ToolName       string
	ToolID         string
	RawArgs        map[string]interface{}
	ParsedArgs     any
	Provider       string
	IdempotencyKey string
	OccurrenceIdx  int
	PedeSIM        bool // não executa: o registro fica à espera do produtor
	TraceEvents    *[]TraceEvent
	History        *[]llm.MensagemAgnostica
}

// ToolResponse encapsulates the execution outcome.
type ToolResponse struct {
	Result       interface{}
	IsSynthetic  bool
	ErrorMessage string
}

// ToolHandler processes a tool request.
type ToolHandler interface {
	Execute(ctx context.Context, req *ToolRequest) (ToolResponse, error)
}

// ---------------------------------------------------------------------------
// 2. HITLMiddleware
// ---------------------------------------------------------------------------

type HITLMiddleware struct {
	Controller guardrails.HITLHandler
	Phone      string
	Profile    *supabase.Profile

	// BuscarDuplicata procura no caderno um registro igual (mesmo produto e
	// quantidade) desde o instante dado. Nil desliga a checagem.
	BuscarDuplicata func(ctx context.Context, produto string, qtd float64, desde time.Time) (time.Time, bool)
}

// duplicata transforma um registro igual recente em pedido de confirmação.
func (m *HITLMiddleware) duplicata(ctx context.Context, req *ToolRequest) (bool, string) {
	if m.BuscarDuplicata == nil {
		return false, ""
	}
	produto, qtd, tipo, ok := chaveDuplicata(req.ToolName, req.RawArgs)
	if !ok {
		return false, ""
	}
	agora := utils.Agora(ctx)
	quando, achou := m.BuscarDuplicata(ctx, produto, qtd, agora.Add(-guardrails.JanelaDuplicata))
	if !achou {
		return false, ""
	}
	log.Printf("🔁 [Duplicata] %s de %s (%v) igual a registro de %s — pedindo confirmação", req.ToolName, produto, qtd, quando.Format(time.RFC3339))
	return true, guardrails.TextoDuplicata(m.Phone, produto, qtd, tipo, quando, agora)
}

// Process diz se o registro precisa do SIM mesmo que a ferramenta não o exija:
// valor alto, quantidade grande, criação de áreas ou registro repetido (aviso).
// Só classifica; quem pede é o orquestrador, junto com o resto da mensagem.
// Antes ele mandava a própria pergunta e parava tudo ali: em "comprei adubo por
// 800 e me lembra de regar", o lembrete se perdia sem aviso.
func (m *HITLMiddleware) Process(ctx context.Context, req *ToolRequest) (pede bool, aviso string) {
	if m.Controller == nil {
		return false, ""
	}
	pede, rotulo := guardrails.RequiresHITL(m.Phone, req.ToolName, req.RawArgs)
	if dup, texto := m.duplicata(ctx, req); dup {
		pede, aviso = true, texto
	}
	if pede {
		log.Printf("⏸️ [HITL] %s precisa do SIM: %s%s", req.ToolName, rotulo, aviso)
	}
	return pede, aviso
}

// ---------------------------------------------------------------------------
// 3. BusinessGuardrailMiddleware
// ---------------------------------------------------------------------------

type BusinessGuardrailMiddleware struct {
	Evaluator guardrails.BusinessEvaluator
	Profile   *supabase.Profile
	SB        *supabase.Client
}

func (m *BusinessGuardrailMiddleware) Process(ctx context.Context, req *ToolRequest) (ToolResponse, error) {
	if m.Evaluator == nil || req.ParsedArgs == nil {
		return ToolResponse{}, nil
	}

	startEvaluator := time.Now()
	evalCtx := guardrails.EvaluationContext{
		PmoID:         m.Profile.PmoAtivoID,
		PropriedadeID: m.Profile.PropriedadeAtivaID,
		UserID:        m.Profile.ID,
		Telefone:      m.Profile.Telefone,
	}

	var evalErr error

	// Polymorphic Type Assertion
	if finOp, ok := req.ParsedArgs.(domain.FinancialOperation); ok {
		evalErr = m.Evaluator.EvaluateTransaction(ctx, evalCtx, guardrails.TransactionPayload{
			ValorTotal: finOp.GetValorTotal(),
			Produto:    finOp.GetProduto(),
		})
	} else if agriOp, ok := req.ParsedArgs.(domain.AgriculturalOperation); ok {
		evalErr = m.Evaluator.EvaluateManejo(ctx, evalCtx, guardrails.ManejoPayload{
			Quantidade:    agriOp.GetQuantidade(),
			Unidade:       agriOp.GetUnidade(),
			Produto:       agriOp.GetProduto(),
			TalhaoNome:    agriOp.GetTalhao(),
			TipoAtividade: agriOp.GetTipoAtividade(),
		})
	}

	log.Printf("⏱️ [TRACING] Sub-passo: Business Evaluator: %v", time.Since(startEvaluator))

	if evalErr != nil {
		log.Printf("🚨 [Guardrail-Business] Payload REPROVADO para a ferramenta %s: %v", req.ToolName, evalErr)
		if rawPayloadID, ok := ctx.Value("raw_payload_id").(string); ok && rawPayloadID != "" {
			_ = m.SB.UpdateRawPayloadStatus(ctx, rawPayloadID, "FAILED", evalErr.Error())
		}
		*req.History = append(*req.History, llm.MensagemAgnostica{
			Role:    llm.PapelAssistant,
			Content: "Bloqueio do Guardrail: " + evalErr.Error(),
		})
		return ToolResponse{ErrorMessage: evalErr.Error(), IsSynthetic: true}, evalErr
	}

	return ToolResponse{}, nil
}

// ---------------------------------------------------------------------------
// 4. MCPExecutionHandler
// ---------------------------------------------------------------------------

type MCPExecutionHandler struct {
	MCPServer *mcp.Server
	Guard     *mcp.LoopGuard
	Profile   *supabase.Profile
}

func (h *MCPExecutionHandler) Execute(ctx context.Context, req *ToolRequest) (ToolResponse, error) {
	if req.RawArgs == nil {
		req.RawArgs = make(map[string]interface{})
	}

	// Injetar IdempotencyKey nos RawArgs e no Context para propagação transparente
	if req.IdempotencyKey != "" {
		req.RawArgs["idempotency_key"] = req.IdempotencyKey
		ctx = context.WithValue(ctx, "idempotency_key", req.IdempotencyKey)
	}

	// Trata tool-specific raw payload info se necessário
	if rawPayloadID, ok := ctx.Value("raw_payload_id").(string); ok && rawPayloadID != "" {
		req.RawArgs["raw_payload_id"] = rawPayloadID
	}

	if req.PedeSIM {
		return ToolResponse{Result: map[string]interface{}{
			"status":  "requires_user_input",
			"motivo":  mcp.MotivoConfirmacaoPendente,
			"message": "O sistema vai pedir a confirmação deste registro ao produtor. Não chame de novo; siga com o que mais ele pediu na mensagem.",
		}}, nil
	}

	// Fallback específico de query (RAG Lei Orgânica)
	if req.ToolName == "ConsultarLeiOrganica_RAG" {
		if q, ok := req.RawArgs["query"].(string); !ok || strings.TrimSpace(q) == "" {
			log.Printf("⚠️ [ToolPipeline] Argumento 'query' faltando/malformado no ToolCall. Injetando fallback.")
			req.RawArgs["query"] = "regras gerais lei organica agricultura"
		}
	}

	result, err := h.MCPServer.CallToolWithGuard(ctx, h.Guard, req.ToolName, req.RawArgs, h.Profile)
	if err != nil {
		log.Printf("⚠️ [ToolPipeline] Erro na ferramenta %s: %v", req.ToolName, err)
		return ToolResponse{Result: map[string]interface{}{"error": err.Error()}}, nil
	}
	return ToolResponse{Result: result}, nil
}
