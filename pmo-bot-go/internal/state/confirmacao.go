package state

import (
	"context"
	"log"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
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
		rec.ToolName, rec.ToolArgs, rec.ActionLabel = tc.Nome, tc.Args, "Registro de "+nomeDaAcao(tc.Nome)
		if _, err := o.HITL.RequestApproval(ctx, rec); err != nil {
			log.Printf("⚠️ [HITL] Confirmação de %s não guardada, o bot vai pedir de novo: %v", tc.Nome, err)
			cancelarConfirmacoes(ctx, o.Phone)
			return
		}
	}
}

func nomeDaAcao(ferramenta string) string {
	switch ferramenta {
	case "RegistrarPlantio":
		return "plantio"
	case "registrar_manejo_campo":
		return "manejo"
	}
	return strings.ReplaceAll(strings.TrimPrefix(ferramenta, "registrar_"), "_", " ")
}

// rotulosConfirmacao troca o nome interno do campo pelo que o produtor entende.
var rotulosConfirmacao = map[string]string{
	"especies":           "cultura",
	"tipo_manejo":        "manejo",
	"produto_utilizado":  "produto",
	"quantidade_valor":   "quantidade",
	"quantidade_unidade": "unidade",
	"dosagem_valor":      "quantidade",
	"dosagem_unidade":    "unidade",
	"talhao_nome":        "local",
	"talhao":             "local",
	"canteiro_numero":    "canteiro",
}

func rotuloConfirmacao(campo string) string {
	if r, ok := rotulosConfirmacao[campo]; ok {
		return r
	}
	return strings.ReplaceAll(campo, "_", " ")
}

// valorConfirmacao mostra a data como o produtor escreve (19/12/2026).
func valorConfirmacao(v interface{}) interface{} {
	if s, ok := v.(string); ok {
		if d, err := time.Parse(time.DateOnly, s); err == nil {
			return d.Format("02/01/2006")
		}
	}
	return v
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

// remover tira as chamadas da ferramenta; devolve se havia alguma.
func (p *pendentes) remover(nome string) bool {
	return p.filtrar(func(id string) bool { return p.porID[id].Nome != nome })
}

func (p *pendentes) filtrar(fica func(id string) bool) (mudou bool) {
	var resto []string
	for _, id := range p.ordem {
		if fica(id) {
			resto = append(resto, id)
		} else {
			delete(p.porID, id)
			mudou = true
		}
	}
	p.ordem = resto
	return mudou
}

func (p *pendentes) lista() []llm.ChamadaFerramentaAgnostica {
	out := make([]llm.ChamadaFerramentaAgnostica, 0, len(p.ordem))
	for _, id := range p.ordem {
		out = append(out, p.porID[id])
	}
	return out
}
