package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"slices"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/plantioref"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
	"github.com/thebrunm97/pmo-bot-go/internal/weather"
	"github.com/thebrunm97/pmo-bot-go/internal/zae"
	"github.com/thebrunm97/pmo-bot-go/internal/zarc"
)

// Embedder defines the contract for generating text embeddings,
// allowing the MCP server to remain agnostic of the specific LLM provider.
type Embedder interface {
	// GenerateEmbedding encodes a document chunk for indexing (title|text format).
	GenerateEmbedding(text string) ([]float32, error)
	// GenerateQueryEmbedding encodes a search query with the asymmetric task prefix.
	GenerateQueryEmbedding(query string) ([]float32, error)
}

// EvidenceEvaluator define o contrato mínimo que o servidor MCP precisa de um
// provedor de LLM: avaliar evidências recuperadas (chunks) contra a pergunta
// do usuário no fluxo META-RAG. Estreita llm.LLMProvider (9 métodos) para o
// único método efetivamente usado por este pacote.
type EvidenceEvaluator interface {
	// EvaluateEvidenceListwise avalia uma lista de chunks recuperados contra a pergunta.
	EvaluateEvidenceListwise(ctx context.Context, query string, chunks []string) (llm.MetaRAGResult, error)
}

// LoopGuard prevents infinite tool-calling loops by tracking repeated calls with same args.
type LoopGuard struct {
	MaxRepeats int
	History    map[string]int // hash(name+args) -> count
}

func NewLoopGuard(max int) *LoopGuard {
	return &LoopGuard{
		MaxRepeats: max,
		History:    make(map[string]int),
	}
}

// CheckAndRecord returns true if the call is allowed, false if it's a loop.
func (lg *LoopGuard) CheckAndRecord(name string, args map[string]interface{}) bool {
	argJSON, _ := json.Marshal(args)
	key := fmt.Sprintf("%s:%s", name, string(argJSON))

	lg.History[key]++
	if lg.History[key] > lg.MaxRepeats {
		return false
	}
	return true
}

// Server represents an MCP server that manages tools and interacts with Supabase.
// It is now provider-agnostic.
type Server struct {
	supabase    *supabase.Client
	agriRepo    ports.AgriculturalRepository[OperacaoLoteItem]
	embedder    Embedder
	llmProvider EvidenceEvaluator
	tools       map[string]Tool

	// zarc é a base local do Zoneamento Agrícola de Risco Climático. Fica fora
	// de NewServer de propósito: são 11 call sites, vários deles testes que
	// passam nil,nil,nil,nil, e nenhum deles precisa do ZARC. Quem tem o
	// arquivo chama SetZarcStore — ver cmd/server/main.go.
	zarc *zarc.Store

	// plantioRef é a tabela CURADA de janelas de referência (literatura
	// agronômica), usada quando o ZARC não zoneia a cultura. Mesmo motivo do
	// zarc para ficar fora de NewServer: os 11 call sites não precisam dela.
	// Nil deixa a ferramenta voltar ao "nao_zoneada" puro, que é o
	// comportamento de hoje.
	plantioRef *plantioref.Tabela

	// zae é a tabela de janelas de sementeira de REFERÊNCIA de Moçambique,
	// por zona agroecológica (internal/zae). Embarcada no binário como
	// plantioRef; usada só quando a propriedade é de Moçambique.
	zae *zae.Tabela

	// inicioChuvas avalia se as chuvas já se estabeleceram no local (Fase 3 da
	// janela de Moçambique). Injetável para os testes não dependerem de rede;
	// nil simplesmente omite o indicador.
	inicioChuvas func(ctx context.Context, local, pais string) (*weather.SituacaoChuvas, error)

	// enviarDocumento manda um arquivo ao produtor pelo WhatsApp (caderno em
	// PDF). Nil desliga a ferramenta, como nos testes sem canal.
	enviarDocumento func(ctx context.Context, para, nome, legenda string, dados []byte) error
}

// SetEnviarDocumento liga o envio de arquivos ao canal de saída.
func (s *Server) SetEnviarDocumento(f func(ctx context.Context, para, nome, legenda string, dados []byte) error) {
	s.enviarDocumento = f
}

// SetZarcStore liga a base do ZARC ao servidor. Chamar com nil (ou não chamar)
// deixa a ferramenta consultar_janela_plantio respondendo "unavailable", que é
// o comportamento correto em staging e na máquina do desenvolvedor, onde o
// arquivo de ~400 MB normalmente não existe.
func (s *Server) SetZarcStore(st *zarc.Store) { s.zarc = st }

// SetPlantioRef liga a tabela de janelas de referência ao servidor. Ao
// contrário do ZARC, ela vem embarcada no binário (ver internal/plantioref) —
// não há arquivo externo, então normalmente estará sempre presente; nil só
// acontece se o CSV embutido falhar a validação no boot.
func (s *Server) SetPlantioRef(t *plantioref.Tabela) { s.plantioRef = t }

// SetZaeTabela liga a tabela de Moçambique (internal/zae). Nil faz produtores
// de Moçambique receberem "unavailable" na consulta de janela de plantio.
func (s *Server) SetZaeTabela(t *zae.Tabela) { s.zae = t }

// SetInicioChuvas liga o indicador de início das chuvas (weather.InicioDasChuvas
// em produção).
func (s *Server) SetInicioChuvas(f func(ctx context.Context, local, pais string) (*weather.SituacaoChuvas, error)) {
	s.inicioChuvas = f
}

// ToolCategory defines if a tool is for knowledge (RAG) or farm records (DATABASE)
type ToolCategory string

const (
	CategoryRAG     ToolCategory = "RAG"      // Knowledge retrieval
	CategoryDBRead  ToolCategory = "DB_READ"  // Read data from DB
	CategoryDBWrite ToolCategory = "DB_WRITE" // Write data to DB
	CategoryChat    ToolCategory = "CHAT"     // Simple chat or calculation
)

// TenantCtx carrega os identificadores de tenant já resolvidos e validados a
// partir da sessão do produtor — nunca dos argumentos do LLM. Substitui
// *supabase.Profile na assinatura de ToolHandler (DT-67): um handler que só
// enxerga TenantCtx não tem mais COMO ler um id de tenant de outro lugar que
// não seja este — antes bastava esquecer, ou preferir, ler
// args["propriedade_id"] (exatamente o que handleConsultarBalancoFinanceiro
// fazia). buildTenantCtx é o único ponto do pacote que ainda toca
// *supabase.Profile para fins de tenant.
type TenantCtx struct {
	PmoID         int64
	UserID        string
	PropriedadeID int64
	Telefone      string

	// DonoID é o dono dos dados: igual a UserID, menos para quem ajuda no sítio
	// de outra pessoa (Ajudante). Só para consultas; nas gravações vai UserID, e
	// o banco descobre o dono (dono_para_registro).
	DonoID   string
	Ajudante bool
}

// ToolHandler é a nova assinatura para todos os handlers de ferramenta MCP.
// ctx: contexto da operação (para timeouts, cancelamento)
// args: argumentos extraídos do LLM (APENAS dados de negócio, sem IDs de tenant)
// tenant: identificadores de tenant já validados e resolvidos da sessão
type ToolHandler func(
	ctx context.Context,
	args map[string]interface{},
	tenant TenantCtx,
) (interface{}, error)

// Tool represents a registered MCP tool, wrapping its agnostic definition and handler.
type Tool struct {
	Definition llm.FerramentaAgnostica
	Category   ToolCategory
	Options    *ToolOptions // Opcional: Define regras de validação e confirmação
	Handler    ToolHandler  `json:"-"`
}

// NewServer initializes a new agnostic MCP server.
func NewServer(sb *supabase.Client, agriRepo ports.AgriculturalRepository[OperacaoLoteItem], emb Embedder, llmProvider EvidenceEvaluator) *Server {
	return &Server{
		supabase:    sb,
		agriRepo:    agriRepo,
		embedder:    emb,
		llmProvider: llmProvider,
		tools:       make(map[string]Tool),
	}
}

// RegisterTool adds a tool to the server.
//
// O middleware é aplicado incondicionalmente (DT-67 item 4) — antes só
// envolvia o handler quando tool.Options != nil, deixando 16 das 27
// ferramentas sem sequer o suporte a dry_run, que não depende de haver
// Schema. Options nulo agora vira um ToolOptions{} zero-value: a checagem de
// Schema dentro de wrapWithMiddleware já é condicional (opts.Schema != nil),
// então isto não muda nada para quem já tinha Options — só estende dry_run a
// quem não tinha.
func (s *Server) RegisterTool(tool Tool) {
	opts := ToolOptions{}
	if tool.Options != nil {
		opts = *tool.Options
	}
	tool.Handler = wrapWithMiddleware(opts, tool.Handler)

	// Injeta propriedades no schema JSON da ferramenta dinamicamente
	if tool.Definition.Parameters != nil {
		if props, ok := tool.Definition.Parameters["properties"].(map[string]interface{}); ok {
			props["dry_run"] = map[string]interface{}{
				"type":        "boolean",
				"description": "Se verdadeiro, valida os dados sem executar a ação real. Use isto sempre que não tiver a certeza ou quiser testar a validade dos dados antes de pedir confirmação.",
			}
			if opts.RequiresConfirmation {
				props["confirmed"] = map[string]interface{}{
					"type":        "boolean",
					"description": "Deve ser true APENAS SE o usuário confirmou explicitamente a execução desta ação. Caso contrário, omita este campo e a ferramenta pedirá a confirmação.",
				}
			}
		}
	}

	s.tools[tool.Definition.Name] = tool
	log.Printf("🛠️ [MCP] Ferramenta registrada: %s", tool.Definition.Name)
}

// ListTools returns the list of registered tools for the MCP protocol.
func (s *Server) ListTools() []llm.FerramentaAgnostica {
	var list []llm.FerramentaAgnostica
	for _, t := range s.tools {
		list = append(list, t.Definition)
	}
	return list
}

func (s *Server) GetAllMCPTools() []Tool {
	var list []Tool
	for _, t := range s.tools {
		list = append(list, t)
	}
	slices.SortFunc(list, func(a, b Tool) int { return strings.Compare(a.Definition.Name, b.Definition.Name) })
	return list
}

// GetToolsForIntent filters registered tools based on the user's classified intent.
// It returns agnostic definitions, leaving the provider-specific conversion to the caller.
func (s *Server) GetToolsForIntent(intent string) []llm.FerramentaAgnostica {
	log.Printf("🛠️ [MCP] GetToolsForIntent: intent='%s' total_registered=%d", intent, len(s.tools))
	var filtered []llm.FerramentaAgnostica

	for _, t := range s.tools {
		// Outro nome de registrar_plantio, igual em tudo: a IA só precisa de um.
		if t.Definition.Name == "RegistrarPlantio" {
			continue
		}
		include := false

		switch intent {
		case "RAG", "AGRONOMY":
			if t.Category == CategoryRAG || t.Category == CategoryDBWrite || t.Category == CategoryDBRead {
				include = true
			}

		case "DATABASE", "REGISTRO_FINANCEIRO", "FINANCE":
			if t.Category == CategoryDBWrite || t.Category == CategoryDBRead || t.Category == CategoryRAG {
				include = true
			}

		case "CHAT", "CLARIFICATION", "SCHEDULING", "WORKFLOW":
			// Allow Database tools in CHAT so that simple confirmations like "Sim"
			// (which route to CHAT) can still trigger the pending tool call.
			if t.Category == CategoryDBWrite || t.Category == CategoryDBRead {
				include = true
			}
		default:
			// Fallback de segurança: expor ferramentas RAG se o intent for desconhecido
			// para evitar que o agente fique completamente cego (ex: erro de clima).
			if t.Category == CategoryRAG || t.Category == CategoryDBRead {
				include = true
			}
		}

		if include {
			filtered = append(filtered, t.Definition)
		}
	}

	ordenar(filtered)
	return filtered
}

// ordenar deixa as ferramentas sempre na mesma ordem. s.tools é um map: a ordem
// mudava a cada mensagem, e o começo do prompt diferente perdia o cache da IA.
func ordenar(fs []llm.FerramentaAgnostica) {
	slices.SortFunc(fs, func(a, b llm.FerramentaAgnostica) int { return strings.Compare(a.Name, b.Name) })
}

// JSON-RPC models for MCP
type RPCRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      interface{}     `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type RPCResponse struct {
	JSONRPC string      `json:"jsonrpc"`
	ID      interface{} `json:"id"`
	Result  interface{} `json:"result,omitempty"`
	Error   *RPCError   `json:"error,omitempty"`
}

type RPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// HandleProcess handles an incoming JSON-RPC 2.0 request
func (s *Server) HandleProcess(ctx context.Context, payload []byte, profile *supabase.Profile) ([]byte, error) {
	var req RPCRequest
	if err := json.Unmarshal(payload, &req); err != nil {
		return nil, err
	}

	var result interface{}
	var err error

	switch req.Method {
	case "tools/list":
		result = map[string]interface{}{
			"tools": s.ListTools(),
		}
	case "tools/call":
		var params struct {
			Name      string                 `json:"name"`
			Arguments map[string]interface{} `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &params); err != nil {
			return nil, err
		}
		result, err = s.CallTool(ctx, params.Name, params.Arguments, profile)
	default:
		return nil, fmt.Errorf("method not supported: %s", req.Method)
	}

	if err != nil {
		resp := RPCResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error: &RPCError{
				Code:    -32000,
				Message: err.Error(),
			},
		}
		return json.Marshal(resp)
	}

	resp := RPCResponse{
		JSONRPC: "2.0",
		ID:      req.ID,
		Result:  result,
	}
	return json.Marshal(resp)
}

// buildTenantCtx valida o profile e monta o TenantCtx que os handlers de
// fato recebem. É o único ponto do pacote (fora dos testes) que ainda lê
// *supabase.Profile para fins de tenant — substitui o antigo validateProfile,
// que só validava e não produzia nada para os handlers usarem.
func buildTenantCtx(profile *supabase.Profile) (TenantCtx, error) {
	if profile == nil {
		return TenantCtx{}, fmt.Errorf("unauthorized: sessão expirada ou inválida")
	}
	if profile.PmoAtivoID == 0 {
		return TenantCtx{}, fmt.Errorf("validation: usuário não tem PMO ativa selecionada")
	}
	return TenantCtx{
		PmoID:         profile.PmoAtivoID,
		UserID:        profile.ID,
		PropriedadeID: profile.PropriedadeAtivaID,
		Telefone:      profile.Telefone,
		DonoID:        profile.DonoDosDados(),
		Ajudante:      profile.Ajudante,
	}, nil
}

// CallToolWithGuard executes a tool while checking for infinite loops.
func (s *Server) CallToolWithGuard(
	ctx context.Context,
	lg *LoopGuard,
	name string,
	args map[string]interface{},
	profile *supabase.Profile,
) (interface{}, error) {
	if _, err := buildTenantCtx(profile); err != nil {
		return nil, err
	}

	if lg != nil {
		if !lg.CheckAndRecord(name, args) {
			return nil, fmt.Errorf("loop detectado: a ferramenta '%s' foi chamada repetidamente com os mesmos parâmetros", name)
		}
	}
	return s.CallTool(ctx, name, args, profile)
}

// CallTool executes a tool by name
func (s *Server) CallTool(
	ctx context.Context,
	name string,
	args map[string]interface{},
	profile *supabase.Profile,
) (interface{}, error) {
	tenant, err := buildTenantCtx(profile)
	if err != nil {
		return nil, err
	}

	tool, ok := s.tools[name]
	if !ok {
		return nil, fmt.Errorf("tool not found: %s", name)
	}
	if Barrada(profile, name) {
		log.Printf("telemetry event=ajudante_barrado tool=%s", name)
		texto := TextoSoDono(tenant.Telefone)
		return map[string]interface{}{"status": StatusRecusado, "message": texto, "resposta_direta": texto}, nil
	}

	ctx = withTenantUpdater(ctx, profile)
	// Aqui, e não só no FSM: a aprovação por SIM/NÃO executa a ferramenta direto
	// do webhook, com um contexto sem o fuso do produtor.
	return tool.Handler(utils.ComFusoDoTelefone(ctx, tenant.Telefone), args, tenant)
}

// tenantUpdaterCtxKey é o tipo da chave de contexto usada por
// withTenantUpdater/tenantUpdaterFromContext — não exportado de propósito,
// para que só este arquivo consiga ler ou escrever nesse valor.
type tenantUpdaterCtxKey struct{}

// withTenantUpdater injeta, na chamada de UM handler, uma função capaz de
// atualizar o PMO/propriedade ativos no *supabase.Profile original desta
// requisição. Existe só para handleCadastrarPropriedade (tools_mutations.go):
// depois de criar uma propriedade, o resto do turno precisa enxergar o novo
// tenant sem esperar um refetch do profile no banco — antes disso era feito
// mutando profile diretamente, porque o handler recebia o ponteiro inteiro.
// Com TenantCtx substituindo *supabase.Profile na assinatura de ToolHandler
// (DT-67), nenhum handler tem mais acesso a Profile — este é o único canal,
// explícito e estreito, que devolve essa única capacidade a quem
// genuinamente precisa dela, sem reabrir o acesso amplo para os outros 26
// handlers.
func withTenantUpdater(ctx context.Context, profile *supabase.Profile) context.Context {
	update := func(propriedadeID, pmoID int64) {
		profile.PropriedadeAtivaID = propriedadeID
		profile.PmoAtivoID = pmoID
	}
	return context.WithValue(ctx, tenantUpdaterCtxKey{}, update)
}

// tenantUpdaterFromContext recupera a função injetada por withTenantUpdater.
// Retorna nil se o contexto não veio de CallTool (ex: chamado direto em
// teste) — chamadores devem checar antes de invocar.
func tenantUpdaterFromContext(ctx context.Context) func(propriedadeID, pmoID int64) {
	update, _ := ctx.Value(tenantUpdaterCtxKey{}).(func(int64, int64))
	return update
}
