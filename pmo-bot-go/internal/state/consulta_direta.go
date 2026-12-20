package state

import (
	"context"
	"log"
	"regexp"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Consultas sem IA: perguntas de todo dia ("vai chover amanhã?", "o que comprei
// este mês?") cuja resposta já sai pronta das ferramentas. Pagar a IA só para
// escolher a ferramenta custa dinheiro e segundos.
//
// A frase INTEIRA tem de casar com um molde. Qualquer palavra a mais (cidade,
// produto, talhão, um segundo pedido) deixa a mensagem seguir para a IA: aqui
// errar para menos é de graça, e errar para mais responde o que não foi pedido.

// ferramentaPrevisao não passa por CallTool: o texto pronto é só deste caminho.
const ferramentaPrevisao = "consultar_previsao_tempo"

type consultaDireta struct {
	ferramenta string
	args       map[string]interface{}
}

const (
	reDia     = `(hoje|hj|agora|amanha|depois de amanha)`
	rePeriodo = `(hoje|ontem|(?:d?est|d?ess|n?est|n?ess)[ae] semana|[dn]a semana|(?:d?est|d?ess|n?est|n?ess)e mes|[dn]o mes|(?:[dn]?o )?mes passado|(?:d?est|d?ess|n?est|n?ess)e ano|[dn]o ano|(?:de|em) (?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro))`
	reLocal   = `(?: (?:aqui|(?:aqui )?[nd]a (?:minha |nossa )?(?:fazenda|propriedade|machamba|roca|horta|chacara)|(?:aqui )?[nd]o (?:meu |nosso )?sitio))?`
	rePedir   = `(?:(?:eu )?(?:quero|queria|gostaria de|preciso|posso|pode|podes)(?: de)? )?(?:(?:me |nos )?(?:ver|saber|mostrar?|mostre|mandar?|mande|enviar?|envie|listar?|liste|dizer|diz|diga|falar?|fale)(?:-me|-nos)?(?: ai)? )`
	// "quero a previsão", sem outro verbo
	reQuero = `(?:(?:eu )?(?:quero|queria|preciso d[ea]|preciso|sabe me (?:falar|dizer)|qual e|qual|como e|como esta|como vai estar|como vai ser|como fica) )`
)

var (
	reSaudacao = regexp.MustCompile(`^(?:(?:oi|ola|bom dia|boa tarde|boa noite)[ ,.!]+)+`)
	reCortesia = regexp.MustCompile(`^(?:por favor|pfv?|pf)[ ,]+|[ ,]+(?:por favor|pfv?|pf|obrigad[oa])$`)
	reEspacos  = regexp.MustCompile(`[\s,]+`)

	rePrevisao = regexp.MustCompile(`^(?:` + reQuero + `|` + rePedir + `)?(?:a |o )?(?:previsao (?:do tempo|de tempo|do clima|de chuva)|(clima|tempo))(?: (?:para|pra|pro|de|do dia de|para o dia de) ` + reDia + `| ` + reDia + `)?` + reLocal + `$`)
	reChuva    = regexp.MustCompile(`^(?:sera que )?(?:vai chover|deve chover|vai ter chuva|tem previsao de chuva|ha previsao de chuva|(chove))(?: (?:para |pra )?` + reDia + `)?` + reLocal + `$`)
	reDiaChuva = regexp.MustCompile(`^` + reDia + ` (?:vai chover|chove|vai ter chuva|tem chuva)` + reLocal + `$`)

	reOQue      = regexp.MustCompile(`^(?:` + rePedir + `)?(?:o )?que (?:eu )?(?:ja )?(registrei|registei|anotei|comprei|vendi|colhi|plantei|semeei|apliquei) ` + rePeriodo + `$`)
	reMinhas    = regexp.MustCompile(`^(?:` + rePedir + `|quais (?:foram |sao )|(?:eu )?(?:quero|queria) )?(?:as |os )?(?:minhas |meus )(?:ultim[ao]s )?(compras|vendas|colheitas|plantios|sementeiras|manejos|aplicacoes|registros|registos)(?: ` + rePeriodo + `)?$`)
	reQuanto    = regexp.MustCompile(`^(?:` + rePedir + `)?quanto (?:eu )?(?:ja )?(comprei|vendi|colhi) ` + rePeriodo + `$`)
	reGastei    = regexp.MustCompile(`^(?:` + rePedir + `)?quanto (?:eu )?(?:ja )?gastei ` + rePeriodo + `$`)
	reInsumos   = regexp.MustCompile(`^(?:` + rePedir + `)?quanto (?:eu )?(?:ja )?gastei (?:(?:com|em) insumos ` + rePeriodo + `|` + rePeriodo + ` (?:com|em) insumos)$`)
	reComoFoi   = regexp.MustCompile(`^como (?:foi|esta|vai) (?:(?:o )?(?:meu )?mes( passado)?|(?:a )?(?:minha )?(semana))$`)
	reResumo    = regexp.MustCompile(`^(?:` + rePedir + `|(?:quero|queria) )?(?:o |um )?resumo ` + rePeriodo + `$`)
	reBalanco   = regexp.MustCompile(`^(?:` + rePedir + `|(?:quero|queria|qual e|qual) )?(?:o )?(?:meu )?balanco(?: financeiro)?(?: ` + rePeriodo + `)?$`)
	reLink      = regexp.MustCompile(`^(?:` + rePedir + `|(?:quero|queria) )(?:o )?link d[oe] (caderno(?: de campo)?|app|aplicativo|financeiro|mapa)$`)
	rePDF       = regexp.MustCompile(`^(?:` + rePedir + `|(?:quero|queria) )?(?:(?:o )?(?:meu )?caderno(?: de campo)?(?: ` + rePeriodo + `)? em pdf(?: ` + rePeriodo + `)?|(?:o )?pdf do (?:meu )?caderno(?: de campo)?(?: ` + rePeriodo + `)?)$`)
	reLembretes = regexp.MustCompile(`^(?:(?:` + rePedir + `|(?:quais|quero|queria)(?: sao)? )?(?:os )?meus lembretes|(?:eu )?tenho (?:algum )?lembretes?|(?:que|quais) lembretes (?:eu )?tenho)(?: (?:agendad|pendente|marcad)\w*)?$`)
)

var grupoDaPalavra = map[string]string{
	"registrei": "todos", "registei": "todos", "anotei": "todos", "registros": "todos", "registos": "todos",
	"comprei": "compra", "compras": "compra", "vendi": "venda", "vendas": "venda",
	"colhi": "colheita", "colheitas": "colheita",
	"plantei": "plantio", "semeei": "plantio", "plantios": "plantio", "sementeiras": "plantio",
	"apliquei": "manejo", "manejos": "manejo", "aplicacoes": "manejo",
}

// reconhecerConsulta devolve a consulta que responde à mensagem, ou nil se ela
// deve seguir para a IA.
func reconhecerConsulta(texto string, agora time.Time) *consultaDireta {
	if len(texto) > 120 {
		return nil
	}
	t := utils.Normalize(texto)
	pergunta := strings.HasSuffix(t, "?")
	t = strings.TrimRight(t, " ?!.")
	t = reSaudacao.ReplaceAllString(t, "")
	t = reCortesia.ReplaceAllString(t, "")
	t = reEspacos.ReplaceAllString(strings.TrimRight(t, " ?!."), " ")

	previsao := func(dia string) *consultaDireta {
		return &consultaDireta{ferramentaPrevisao, map[string]interface{}{"dia": map[string]string{
			"hoje": "hoje", "hj": "hoje", "agora": "hoje", "amanha": "amanha", "depois de amanha": "depois"}[dia]}}
	}
	registros := func(grupo, modo, periodo string) *consultaDireta {
		args := map[string]interface{}{"tipo": grupo, "modo": modo}
		if !porPeriodo(args, periodo, agora) {
			return nil
		}
		return &consultaDireta{"consultar_registros", args}
	}

	if m := rePrevisao.FindStringSubmatch(t); m != nil {
		dia := m[2] + m[3]
		// "tempo" e "clima" soltos podem ser outra coisa; com dia ou em pergunta, não.
		if m[1] == "" || dia != "" || pergunta {
			return previsao(dia)
		}
		return nil
	}
	if m := reChuva.FindStringSubmatch(t); m != nil && (m[1] == "" || (m[2] != "" && pergunta)) {
		return previsao(m[2])
	}
	// "amanhã vai chover", sem interrogação, é o produtor contando.
	if m := reDiaChuva.FindStringSubmatch(t); m != nil && pergunta {
		return previsao(m[1])
	}
	if m := reOQue.FindStringSubmatch(t); m != nil {
		return registros(grupoDaPalavra[m[1]], "lista", m[2])
	}
	if m := reMinhas.FindStringSubmatch(t); m != nil {
		return registros(grupoDaPalavra[m[1]], "lista", m[2])
	}
	if m := reQuanto.FindStringSubmatch(t); m != nil {
		return registros(grupoDaPalavra[m[1]], "total", m[2])
	}
	if m := reInsumos.FindStringSubmatch(t); m != nil {
		return registros("compra", "total", m[1]+m[2])
	}
	if m := reGastei.FindStringSubmatch(t); m != nil {
		return balanco(m[1], agora)
	}
	if m := reComoFoi.FindStringSubmatch(t); m != nil {
		periodo := "este mes"
		if m[1] != "" {
			periodo = "mes passado"
		} else if m[2] != "" {
			periodo = "esta semana"
		}
		return registros("todos", "resumo", periodo)
	}
	if m := reResumo.FindStringSubmatch(t); m != nil {
		return registros("todos", "resumo", m[1])
	}
	if m := reBalanco.FindStringSubmatch(t); m != nil {
		if m[1] == "" {
			m[1] = "este ano"
		}
		return balanco(m[1], agora)
	}
	if m := reLink.FindStringSubmatch(t); m != nil {
		destino := "caderno"
		if m[1] == "financeiro" || m[1] == "mapa" {
			destino = m[1]
		}
		return &consultaDireta{"enviar_link_app", map[string]interface{}{"destino": destino}}
	}
	if m := rePDF.FindStringSubmatch(t); m != nil {
		args := map[string]interface{}{}
		if m[1] != "" && m[2] != "" || !porPeriodo(args, m[1]+m[2]+m[3], agora) {
			return nil
		}
		return &consultaDireta{"enviar_caderno_pdf", args}
	}
	if reLembretes.MatchString(t) {
		return &consultaDireta{"consultar_lembretes", map[string]interface{}{}}
	}
	return nil
}

// balanco só existe por mês ou por ano; outros períodos vão para a IA.
func balanco(periodo string, agora time.Time) *consultaDireta {
	desde, _, ok := intervalo(periodo, agora)
	if !ok || periodo == "hoje" || periodo == "ontem" || strings.HasSuffix(periodo, "semana") {
		return nil
	}
	args := map[string]interface{}{"ano": desde.Year()}
	if !strings.HasSuffix(periodo, "ano") {
		args["mes"] = int(desde.Month())
	}
	return &consultaDireta{"consultar_balanco_financeiro", args}
}

// porPeriodo preenche data_inicio e data_fim; sem período, não mexe em nada.
func porPeriodo(args map[string]interface{}, periodo string, agora time.Time) bool {
	if periodo == "" {
		return true
	}
	desde, ate, ok := intervalo(periodo, agora)
	if !ok {
		return false
	}
	args["data_inicio"] = desde.Format(time.DateOnly)
	if !ate.IsZero() {
		args["data_fim"] = ate.Format(time.DateOnly)
	}
	return true
}

var mesesDoAno = []string{"janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"}

// intervalo traduz o período dito em datas. ate zerado quer dizer "até hoje".
func intervalo(periodo string, agora time.Time) (desde, ate time.Time, ok bool) {
	dia := func(a int, m time.Month, d int) time.Time { return time.Date(a, m, d, 0, 0, 0, 0, agora.Location()) }
	hoje := dia(agora.Year(), agora.Month(), agora.Day())
	switch {
	case periodo == "hoje":
		return hoje, hoje, true
	case periodo == "ontem":
		o := hoje.AddDate(0, 0, -1)
		return o, o, true
	case strings.HasSuffix(periodo, "semana"): // começa na segunda-feira
		return hoje.AddDate(0, 0, -(int(hoje.Weekday())+6)%7), time.Time{}, true
	case strings.HasSuffix(periodo, "mes passado"):
		return dia(agora.Year(), agora.Month()-1, 1), dia(agora.Year(), agora.Month(), 0), true
	case strings.HasSuffix(periodo, "mes"):
		return dia(agora.Year(), agora.Month(), 1), time.Time{}, true
	case strings.HasSuffix(periodo, "ano"):
		return dia(agora.Year(), 1, 1), time.Time{}, true
	}
	for i, nome := range mesesDoAno {
		if strings.HasSuffix(periodo, " "+nome) {
			m, ano := time.Month(i+1), agora.Year()
			if m > agora.Month() { // "compras de dezembro", em março: as do ano passado
				ano--
			}
			return dia(ano, m, 1), dia(ano, m+1, 0), true
		}
	}
	return desde, ate, false
}

// responderConsulta tenta responder sem IA. Devolve "" quando a mensagem não é
// uma consulta conhecida ou a ferramenta precisa de conversa (sem localização,
// erro): nesses casos ela segue o caminho normal, como antes.
func responderConsulta(ctx context.Context, srv *mcp.Server, profile *supabase.Profile, hist *history.Manager, phone, texto string) (resposta, ferramenta string) {
	if srv == nil || profile == nil {
		return "", ""
	}
	c := reconhecerConsulta(texto, utils.Agora(ctx))
	if c == nil {
		return "", ""
	}
	var err error
	if c.ferramenta == ferramentaPrevisao {
		dia, _ := c.args["dia"].(string)
		resposta, err = srv.PrevisaoPronta(ctx, profile, dia)
	} else if c.ferramenta == "enviar_link_app" && profile.PmoAtivoID == 0 && !ehTelefoneMZ(phone) {
		// Sem plano ativo a ferramenta recusa, e é justamente quem acabou de se
		// cadastrar que pede outro link.
		destino, _ := c.args["destino"].(string)
		resposta, err = srv.LinkPronto(profile.ID, phone, destino)
	} else {
		var r interface{}
		if r, err = srv.CallTool(ctx, c.ferramenta, c.args, profile); err == nil {
			if m, ok := r.(map[string]interface{}); ok {
				resposta, _ = m["resposta_direta"].(string)
			}
		}
	}
	if err != nil || resposta == "" {
		log.Printf("telemetry event=consulta_sem_ia ferramenta=%s respondida=false erro=%v", c.ferramenta, err)
		return "", ""
	}
	log.Printf("telemetry event=consulta_sem_ia ferramenta=%s respondida=true", c.ferramenta)

	if hist != nil {
		hist.AddMessage(phone, "user", texto)
		hist.AddMessage(phone, "assistant", resposta)
	}
	return resposta, c.ferramenta
}
