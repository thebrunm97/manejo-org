package state

import (
	"regexp"
	"slices"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Cada assunto, as palavras que o indicam (texto sem acento, minúsculo) e as
// ferramentas que ele pode precisar. Na dúvida, a palavra entra em mais de um.
var assuntos = []struct {
	nome        string
	palavras    *regexp.Regexp
	ferramentas []string
}{
	{"aves", regexp.MustCompile(`\b(galinhas?|galos?|frangos?|frangas?|pintos?|pintinhos?|pintainhos?|aves?|poedeiras?|ovos?|codornas?|patos?|perus?|aviario|capoeira|gumboro|newcastle)\b|\babat`),
		[]string{"registrar_avicultura", "consultar_avicultura", "registrar_venda", "registrar_compra_insumo"}},
	{"colheita", regexp.MustCompile(`\b(colh|apanh|safra)|\b(bat|tir)(i|ei|er|ar|emos|amos|eu|ou)\b`),
		[]string{"registrar_colheita", "consultar_registros"}},
	{"plantio", regexp.MustCompile(`\b(plant|seme|transplant|mudas?\b|plantulas?\b|cultiv|viveiro|alfobre|enxert|estacas?\b)`),
		[]string{"registrar_plantio", "registrar_propagacao_vegetal", "consultar_janela_plantio", "sugerir_cultura_plano", "salvar_localizacao_propriedade"}},
	{"compra", regexp.MustCompile(`\b(compr|pagu|paguei|pago|gast|despesa|custo|custou|nota fiscal|nf|fatura|factura|boleto|reais|meticais|mt|lancei|fornecedor)|r\$`),
		[]string{"registrar_compra_insumo", "registrar_despesa", "registrar_receita", "registrar_propagacao_vegetal", "consultar_balanco_financeiro", "consultar_registros"}},
	{"venda", regexp.MustCompile(`\b(vend|client|feira|fregues|receb|fatur|doac|apoio|subvenc|reembols|patrocin|entrada)`),
		[]string{"registrar_venda", "registrar_receita", "consultar_balanco_financeiro", "consultar_registros"}},
	{"manejo", regexp.MustCompile(`\b(apli(c|qu)|adub|pulveri|borrif|calda|capin|carpi|sach|mond|rocad|roce|poda|podei|desbast|irrig|reguei|regamos|rega\b|esterco|torta de|estrume|bioferti|fertiliz|npk|ureia|calcario|calagem|cobertura|insumo|manejo|trat(ei|amos|amento))`),
		[]string{"registrar_manejo_campo", "calcular_recomendacao_adubacao", "adicionar_insumo_pmo"}},
	{"solo", regexp.MustCompile(`\b(solo|ph|cacl2?|laudo|calagem|calcario|argila|fosforo|mehlich|resina|v%|saturacao|acidez|acid[oa]s?|materia organica)`),
		[]string{"consultar_solo_ideal", "consultar_dados_fazenda", "registrar_manejo_campo"}},
	{"duvida", regexp.MustCompile(`\b(pragas?|lagartas?|pulgao|pulgoes|piolhos?|formigas?|doencas?|fungos?|ferrugem|manchas?|recomenda|agrotoxicos?|como (cuid|faz|faco|control|trat)|(sabe|fale|duvida)s? (sobre|em relacao)|o que (voce )?sabe)`),
		[]string{"consultar_base_conhecimento", "registrar_manejo_campo", "ConsultarLeiOrganica_RAG"}},
	{"compostagem", regexp.MustCompile(`\b(compost|pilha|leira|palhada|bokashi|humus)`),
		[]string{"registrar_compostagem", "registrar_manejo_campo"}},
	{"limpeza", regexp.MustCompile(`\b(lav(ei|amos|ar|ou|agem)|limp|higien|desinf|sanitiz)`),
		[]string{"registrar_limpeza"}},
	{"clima", regexp.MustCompile(`\b(previs|tempo\b|chuv|chov|clima|temperatura|vento|geada|evapotransp|calor|frio|seca\b|umidade|humidade)`),
		[]string{"consultar_previsao_tempo", "consultar_janela_plantio", "salvar_localizacao_propriedade"}},
	{"norma", regexp.MustCompile(`\b(norma|lei|leis|legisl|instruc|organic|certific|permitid|proibid|conversao|mapa|inspec|auditor|convencional|fontes? de)`),
		[]string{"ConsultarLeiOrganica_RAG"}},
	{"consulta", regexp.MustCompile(`\b(quantos?|quantas?|mostr|ver|lista|listar|resumo|relatorio|historico|registros|ultim|balanco|saldo|lucr|receita|financeir|como (foi|esta|estao)|esse mes|este mes|essa semana|esta semana)\b`),
		[]string{"consultar_registros", "consultar_balanco_financeiro", "consultar_dados_fazenda"}},
	{"documento", regexp.MustCompile(`\b(caderno|pdf|extrato|link|app|aplicativo|site|painel|senha|login|entrar|acess)`),
		[]string{"enviar_link_app", "enviar_caderno_pdf"}},
	{"fazenda", regexp.MustCompile(`\b(fazendas?|propriedades?|sitio|chacara|machambas?|talhoes|pmo)\b|\bplano de manejo\b|\bsecao \d`),
		[]string{"sugerir_cultura_plano", "selecionar_fazenda", "selecionar_pmo", "consultar_dados_fazenda", "cadastrar_propriedade", "atualizar_propriedade", "salvar_localizacao_propriedade"}},
	{"areas", regexp.MustCompile(`\b(cri(a|ar|e|ei|amos)|cadastr|nov[oa]s?|mont(a|ar|ei)|adicion|inclu)\b.*\b(talh|canteir|estufa|horta|area|lote|talhoes)`),
		[]string{"criar_talhao", "criar_canteiros", "criar_infraestrutura_fazenda", "consultar_dados_fazenda"}},
	{"cooperativa", regexp.MustCompile(`\b(cooperativ|associac|demanda|cotas?\b|compromiss|entreg|ofert|oferec|fornec|pnae|paa)`),
		[]string{"consultar_demandas_cooperativa", "registrar_cota_cooperativa"}},
	{"lembrete", rePedeLembrete,
		[]string{"agendar_lembrete", "consultar_lembretes", "cancelar_lembrete"}},
}

// ferramentasSempre vão em toda chamada: dúvida e memória cabem em qualquer assunto.
var ferramentasSempre = []string{"consultar_base_conhecimento", "SalvarMemoriaProdutor"}

// ferramentasDoTexto devolve os nomes das ferramentas dos assuntos do texto, ou
// nil se nenhum foi reconhecido.
func ferramentasDoTexto(texto string) map[string]bool {
	t := utils.Normalize(texto)
	var nomes map[string]bool
	for _, a := range assuntos {
		if !a.palavras.MatchString(t) {
			continue
		}
		if nomes == nil {
			nomes = map[string]bool{}
			for _, f := range ferramentasSempre {
				nomes[f] = true
			}
		}
		for _, f := range a.ferramentas {
			nomes[f] = true
		}
	}
	return nomes
}

// perguntaTomadaPorSaudacao diz se o roteador chamou de conversa fiada uma
// mensagem que fala de um assunto nosso: "o que a cooperativa está precisando?"
// recebia "Olá! Sou o assistente..." no lugar da resposta.
func perguntaTomadaPorSaudacao(r llm.UnifiedIntentResult, texto string) bool {
	return len(r.Intents) == 1 && r.Intents[0] == llm.IntentChat && len(r.Entities) == 0 &&
		ferramentasDoTexto(texto) != nil
}

// ferramentaOutras é a saída para quando o assunto foi mal reconhecido: a IA
// pede o resto, e o mesmo turno é refeito com todas as ferramentas.
const ferramentaOutras = "ver_outras_ferramentas"

var defFerramentaOutras = llm.FerramentaAgnostica{
	Name:        ferramentaOutras,
	Description: "Há mais ferramentas além destas. Chame esta se nenhuma das outras serve para o que o produtor pediu, antes de dizer que não consegue e nunca no lugar de uma que serve.",
	Parameters:  map[string]interface{}{"type": "object", "properties": map[string]interface{}{}},
}

// palavrasRespostaCurta: até aqui, um texto sem assunto ("na horta", "40 kg")
// responde à conversa, e vale o assunto dela.
const palavrasRespostaCurta = 6

// ferramentasDoAssunto reduz as ferramentas às do assunto da mensagem e das duas
// últimas da conversa, mais a saída para as outras. Enviar as 38 custava cerca de
// 11 mil tokens por chamada. Sem assunto reconhecido, vão todas.
func ferramentasDoAssunto(todas []llm.FerramentaAgnostica, texto string, conversa []llm.MensagemAgnostica) []llm.FerramentaAgnostica {
	nomes := ferramentasDoTexto(texto)
	if nomes == nil && len(strings.Fields(texto)) > palavrasRespostaCurta {
		return todas
	}
	for _, m := range conversa[max(0, len(conversa)-2):] {
		doAssunto := ferramentasDoTexto(m.Content)
		if ports.TemFoto(m.Content) {
			doAssunto = nomesComFoto(m.Content)
		}
		for f := range doAssunto {
			if nomes == nil {
				nomes = map[string]bool{}
			}
			nomes[f] = true
		}
	}
	var escolhidas []llm.FerramentaAgnostica
	for _, f := range todas {
		if nomes[f.Name] {
			escolhidas = append(escolhidas, f)
		}
	}
	if len(escolhidas) == 0 {
		return todas
	}
	return append(escolhidas, defFerramentaOutras)
}

// faltou diz se a chamada mostra que a IA precisava de mais ferramentas.
func faltou(oferecidas []llm.FerramentaAgnostica, chamada string) bool {
	return chamada == ferramentaOutras ||
		!slices.ContainsFunc(oferecidas, func(f llm.FerramentaAgnostica) bool { return f.Name == chamada })
}

// reVariosPedidos casa o que pode separar dois pedidos numa mensagem (texto já
// sem acento). Vírgula ou ponto entre algarismos é número, não separação.
var reVariosPedidos = regexp.MustCompile(`\b(e|mas|tambem|depois|ai|entao|alem|mais)\b|[?;\n]|[,.!](\D|$)`)

// pedidoUnico diz se a mensagem traz um pedido só. Na dúvida, diz que não.
func pedidoUnico(texto string) bool {
	texto = strings.TrimRight(strings.TrimSpace(texto), ".!")
	return texto != "" && !pedeLembrete(texto) && !reVariosPedidos.MatchString(utils.Normalize(texto))
}
