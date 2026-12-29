package state

import (
	"context"
	"log"
	"maps"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Confirmações sem IA: o registro que espera um "sim" fica guardado em
// hitl_pending, e o webhook o grava quando o produtor responde. Antes o "sim"
// voltava para a IA, que às vezes não chamava a ferramenta de novo e o registro
// se perdia.

// responderPendente executa ou cancela o que espera resposta, se o texto for um
// SIM/NÃO claro. É do pacote webhook (SetResponderPendente), que importa este.
var responderPendente func(phone, texto string) bool

// SetResponderPendente liga a resposta por áudio às confirmações pendentes.
func SetResponderPendente(f func(phone, texto string) bool) { responderPendente = f }

func cancelarConfirmacoes(ctx context.Context, phone string) {
	if ActiveHITLController == nil || phone == "" {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if err := ActiveHITLController.CancelarPendentes(ctx, phone); err != nil {
		log.Printf("⚠️ [HITL] Falha ao encerrar confirmações antigas: %v", err)
	}
}

// guardarConfirmacoes deixa os registros prontos para o SIM. Ou todos, ou
// nenhum: com metade guardada, o SIM gravaria só uma parte sem avisar. Sem
// guardar, o SIM vai para a IA, que só consegue pedir a confirmação de novo.
func (o *Orchestrator) guardarConfirmacoes(ctx context.Context, profile *supabase.Profile, tcs []llm.ChamadaFerramentaAgnostica) {
	if o.HITL == nil || profile == nil || o.Phone == "" {
		return
	}
	rec := guardrails.HITLRecord{FromPhone: o.Phone, UserID: profile.ID}
	if profile.PmoAtivoID > 0 {
		pmo := profile.PmoAtivoID
		rec.PmoID = &pmo
	}
	for _, tc := range tcs {
		marcarPedido(ctx, tc.Nome)
		rec.ToolName, rec.ToolArgs, rec.ActionLabel = tc.Nome, tc.Args, "Registro de "+nomeDaAcao(tc.Nome)
		if _, err := o.HITL.RequestApproval(ctx, rec); err != nil {
			log.Printf("⚠️ [HITL] Confirmação de %s não guardada, o bot vai pedir de novo: %v", tc.Nome, err)
			cancelarConfirmacoes(ctx, o.Phone)
			return
		}
	}
}

// acoesConfirmacao completa "Confirma …?". Sem entrada, vai "o registro de …".
var acoesConfirmacao = map[string]string{
	"criar_talhao":                 "a criação do talhão",
	"criar_canteiros":              "a criação dos canteiros",
	"criar_infraestrutura_fazenda": "a criação do talhão",
	"adicionar_insumo_pmo":         "a inclusão do insumo no plano de manejo",
	"atualizar_propriedade":        "a mudança nos dados da propriedade",
	"cadastrar_propriedade":        "o cadastro da propriedade",
	"registrar_cota_cooperativa":   "a oferta para a cooperativa",
	"registrar_avicultura":         "o registro das aves",
}

func acaoConfirmacao(ferramenta string) string {
	if a, ok := acoesConfirmacao[ferramenta]; ok {
		return a
	}
	return "o registro de " + nomeDaAcao(ferramenta)
}

type chaveJaPedidos struct{}

// comJaPedidos guarda, pela mensagem inteira, quantas confirmações já foram
// pedidas por ação. Cada intenção roda o seu próprio loop com a mensagem completa.
func comJaPedidos(ctx context.Context) context.Context {
	return context.WithValue(ctx, chaveJaPedidos{}, map[string]int{})
}

// registrosJaPedidos diz se a mensagem, com tantas ações, já teve a confirmação
// de todas pedida. A primeira intenção de registro lê o texto inteiro com todas
// as ferramentas; rodar a segunda só pediria as mesmas de novo.
func registrosJaPedidos(ctx context.Context, intent llm.Intent, acoes int) bool {
	if intent != llm.IntentDatabase && intent != llm.IntentFinance {
		return false
	}
	m, _ := ctx.Value(chaveJaPedidos{}).(map[string]int)
	total := 0
	for _, n := range m {
		total += n
	}
	return total > 0 && total >= acoes
}

func jaPedido(ctx context.Context, ferramenta string) bool {
	m, _ := ctx.Value(chaveJaPedidos{}).(map[string]int)
	return m[nomeDaAcao(ferramenta)] > 0
}

func marcarPedido(ctx context.Context, ferramenta string) {
	if m, ok := ctx.Value(chaveJaPedidos{}).(map[string]int); ok {
		m[nomeDaAcao(ferramenta)]++
	}
}

func nomeDaAcao(ferramenta string) string {
	switch ferramenta {
	case "RegistrarPlantio":
		return "plantio"
	case "registrar_manejo_campo":
		return "manejo"
	case "registrar_compra_insumo":
		return "compra"
	case "registrar_propagacao_vegetal":
		return "mudas ou sementes"
	}
	return strings.ReplaceAll(strings.TrimPrefix(ferramenta, "registrar_"), "_", " ")
}

// campoDaData: o campo da data em cada registro que espera o SIM.
var campoDaData = map[string]string{
	"registrar_colheita":           "data",
	"registrar_venda":              "data",
	"registrar_despesa":            "data",
	"registrar_receita":            "data",
	"registrar_plantio":            "data",
	"RegistrarPlantio":             "data",
	"registrar_manejo_campo":       "data",
	"registrar_limpeza":            "data",
	"registrar_compostagem":        "data",
	"registrar_compra_insumo":      "data_compra",
	"registrar_propagacao_vegetal": "data_compra",
	"registrar_avicultura":         "data", // só a entrada de aves e as vendas altas pedem SIM
}

// comData fixa a data do registro antes do SIM. Sem ela, a ferramenta usava o
// dia do SIM, que pode já ser o seguinte, e o produtor não a via no pedido. A IA
// também pode copiar a data do pedido anterior (19/12/2026), que o banco recusa
// ou lê com o dia e o mês trocados.
func comData(ctx context.Context, tc llm.ChamadaFerramentaAgnostica) llm.ChamadaFerramentaAgnostica {
	campo, ok := campoDaData[tc.Nome]
	if !ok {
		return tc
	}
	dia := utils.Hoje(ctx)
	if s, ok := tc.Args[campo].(string); ok {
		s = strings.TrimSpace(s)
		if len(s) > len(time.DateOnly) {
			s = s[:len(time.DateOnly)] // "2026-12-19T00:00:00Z"
		}
		for _, formato := range []string{time.DateOnly, "02/01/2006"} {
			if d, err := time.Parse(formato, s); err == nil {
				dia = d.Format(time.DateOnly)
			}
		}
	}
	// Cópia: os argumentos originais ficam na conversa e no trace.
	args := map[string]interface{}{}
	maps.Copy(args, tc.Args)
	args[campo] = dia
	tc.Args = args
	return tc
}

// linhasFeitas diz ao produtor o que a mensagem dele já salvou. Nem toda
// ferramenta devolve "feito"; pelas outras vai a linha generica.
func linhasFeitas(gravaram, feitos []string, generica string) []string {
	var linhas []string
	for _, f := range feitos {
		linhas = append(linhas, "✅ "+f)
	}
	if len(gravaram) > len(feitos) {
		linhas = append(linhas, generica)
	}
	return linhas
}

// parteJaSalva vai no pedido de confirmação quando outra parte já foi salva.
const parteJaSalva = "✅ Já salvei a outra parte do que você mandou."

// campoDoLocal: nas ferramentas em que o local é opcional, o campo dele. Vazio,
// a confirmação avisa que o registro vai sem local.
var campoDoLocal = map[string]string{
	"registrar_colheita":     "talhao",
	"registrar_venda":        "talhao",
	"registrar_plantio":      "talhao_nome",
	"RegistrarPlantio":       "talhao_nome",
	"registrar_manejo_campo": "talhao_nome",
}

// pendentes guarda, na ordem, as chamadas que pararam esperando confirmação.
type pendentes struct {
	ordem []string
	porID map[string]llm.ChamadaFerramentaAgnostica
	turno map[string]int
}

func newPendentes() *pendentes {
	return &pendentes{porID: map[string]llm.ChamadaFerramentaAgnostica{}, turno: map[string]int{}}
}

// incluir soma à lista. Duas chamadas no mesmo turno são dois registros; a mesma
// ferramenta em um turno seguinte é a IA tentando de novo, e substitui.
func (p *pendentes) incluir(id string, tc llm.ChamadaFerramentaAgnostica, turno int) {
	p.filtrar(func(outro string) bool { return p.porID[outro].Nome != tc.Nome || p.turno[outro] == turno })
	p.turno[id] = turno
	if _, ok := p.porID[id]; !ok {
		p.ordem = append(p.ordem, id)
	}
	p.porID[id] = tc
}

func (p *pendentes) filtrar(fica func(id string) bool) {
	var resto []string
	for _, id := range p.ordem {
		if fica(id) {
			resto = append(resto, id)
		} else {
			delete(p.porID, id)
		}
	}
	p.ordem = resto
}

func (p *pendentes) lista() []llm.ChamadaFerramentaAgnostica {
	out := make([]llm.ChamadaFerramentaAgnostica, 0, len(p.ordem))
	for _, id := range p.ordem {
		out = append(out, p.porID[id])
	}
	return out
}
