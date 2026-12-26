package state

import (
	"regexp"
	"slices"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// A IA às vezes responde "✅ Colheita registrada" sem ter chamado ferramenta
// nenhuma, e o produtor dá por salvo um registro que não existe (DT-153).

const participioGravado = `(registrad|registad|agendad|cadastrad|salv|gravad|guardad|lancad|cancelad|excluid|apagad|atualizad)(o|a|os|as)\b`

var (
	// "✅ *Colheita Registrada*": o anúncio de algo que acabou de ser feito.
	reSeloGravado = regexp.MustCompile(`✅[^\n]*?\b` + participioGravado)
	reEuGravei    = regexp.MustCompile(`(\S+\s+)?\b(registrei|registei|agendei|cadastrei|salvei|gravei|guardei|lancei|cancelei)\b`)
	// "foi registrada", "registrada com sucesso". Pode falar de um registro
	// antigo, então só conta quando a IA não consultou nada.
	reFoiGravado = regexp.MustCompile(`(\S+\s+)?\b((foi|foram) ` + participioGravado + `|` + participioGravado + ` com sucesso)`)
	reNegacao    = regexp.MustCompile(`\b(nao|nada|nem|nunca|nenhum|nenhuma|sem)\b`)
)

// textoNadaSalvo é verdade mesmo se a IA falava de um registro antigo.
const textoNadaSalvo = "⚠️ Não salvei nada com esta mensagem. Pode mandar de novo, dizendo o que fez, a quantidade e o local?"

const avisoSucessoFalso = "CORREÇÃO: sua resposta anterior foi descartada porque dizia que algo foi registrado, agendado ou cancelado, mas NENHUMA ferramenta foi executada: nada foi salvo. " +
	"Se a última mensagem do produtor relata ou pede algo a salvar, chame AGORA a ferramenta certa, só para o que está nessa mensagem. " +
	"Se faltar um dado obrigatório, pergunte. Se era sobre um registro antigo, consulte-o. Não diga que salvou."

func afirma(re *regexp.Regexp, texto string) bool {
	for _, m := range re.FindAllString(texto, -1) {
		if !reNegacao.MatchString(m) {
			return true
		}
	}
	return false
}

// anunciaGravacao diz se o texto afirma que algo acabou de ser gravado.
func anunciaGravacao(texto string, consultou bool) bool {
	t := utils.Normalize(texto)
	return afirma(reSeloGravado, t) || afirma(reEuGravei, t) || (!consultou && afirma(reFoiGravado, t))
}

// soConsulta: ferramentas que não gravam nada no caderno nem nos lembretes.
func soConsulta(ferramenta string) bool {
	f := strings.ToLower(ferramenta)
	for _, p := range []string{"consultar", "calcular", "enviar_", "selecionar_", "salvarmemoria"} {
		if strings.HasPrefix(f, p) {
			return true
		}
	}
	return false
}

// ferramentaGravou olha o resultado: erro, pergunta ao produtor e simulação não gravam.
func ferramentaGravou(ferramenta string, args, resultado map[string]interface{}) bool {
	if soConsulta(ferramenta) || args["dry_run"] == true {
		return false
	}
	if _, erro := resultado["error"]; erro {
		return false
	}
	// Algumas ferramentas devolvem a falha como texto, sem erro.
	if r, ok := resultado["result"].(string); ok && strings.HasPrefix(r, "Erro") {
		return false
	}
	switch resultado["status"] {
	case "error", "requires_user_input", "unavailable", "pending_approval", "not_found", mcp.StatusRecusado:
		return false
	}
	return true
}

// tema é um tipo de registro que a IA pode anunciar. raiz é como ele aparece no
// texto e, sem acento, no nome da ferramenta que o grava.
type tema struct {
	nome, ferramenta     string
	antes, depois, euFiz *regexp.Regexp
}

func novoTema(nome, ferramenta, raiz string) tema {
	raiz = `\b(` + raiz + `)\w*`
	return tema{nome: nome, ferramenta: ferramenta,
		antes:  regexp.MustCompile(raiz + `[^\n]{0,60}?\b` + participioGravado),
		depois: regexp.MustCompile(`\b` + participioGravado + `[^\n]{0,60}?` + raiz),
		euFiz:  regexp.MustCompile(`(\S+\s+)?\b(registrei|registei|agendei|cadastrei|salvei|gravei|guardei|lancei|cancelei)\s+(\w+\s+){0,3}?` + raiz),
	}
}

var (
	temaLembrete = novoTema("o lembrete", "lembrete", `lembrete`)
	temasCaderno = []tema{
		novoTema("a colheita", "colheita", `colheita`),
		novoTema("o plantio", "plantio", `planti|sementeira|transplant`),
		novoTema("a venda", "venda", `venda`),
		novoTema("a compra", "compra", `compra`),
		novoTema("a despesa", "despesa", `despesa`),
		novoTema("o manejo", "manejo", `manejo|adubacao|aplicacao`),
		novoTema("a limpeza", "limpeza", `limpeza`),
		novoTema("a compostagem", "compostagem", `compostagem`),
	}
	reEntreAspas = regexp.MustCompile(`"[^"\n]*"|“[^”\n]*”`)
	reAves       = regexp.MustCompile(`\b(ave|ovo|galinha|frango|pint(o|inho)|poedeira|postura|lote)s?\b|\bvacin`)
	rePlano      = regexp.MustCompile(`\b(plano|suges|suger)`)
)

func (tm tema) anunciado(linha string, consultou, comLembrete bool) bool {
	if afirma(tm.euFiz, linha) {
		return true
	}
	if consultou && !strings.Contains(linha, "✅") {
		return false // pode ser um registro antigo
	}
	// "Lembrete agendado: colheita da alface": depois do verbo é o assunto do aviso.
	return afirma(tm.antes, linha) || (!comLembrete && afirma(tm.depois, linha))
}

// feito diz se alguma ferramenta que gravou explica o anúncio do tema.
func (tm tema) feito(linha string, gravaram []string) bool {
	return slices.ContainsFunc(gravaram, func(f string) bool {
		f = strings.ToLower(f)
		return strings.Contains(f, tm.ferramenta) ||
			(tm.ferramenta != "lembrete" && (strings.Contains(f, "lote") ||
				(strings.Contains(f, "avicultura") && reAves.MatchString(linha)) ||
				(strings.Contains(f, "sugerir") && rePlano.MatchString(linha))))
	})
}

// corrigirAnuncio trata o caso em que algo foi gravado, mas a IA anunciou mais do
// que isso. Não há segunda tentativa: ela repetiria o que já gravou. Sai a linha
// falsa e o produtor lê o que faltou; linha que mistura as duas coisas fica.
func corrigirAnuncio(texto string, gravaram []string, consultou bool) (string, []string) {
	var ficam, faltas []string
	for _, original := range strings.Split(texto, "\n") {
		linha := reEntreAspas.ReplaceAllString(utils.Normalize(original), "")
		comLembrete := strings.Contains(linha, "lembrete")
		verdade, mentira := false, false
		for _, tm := range append([]tema{temaLembrete}, temasCaderno...) {
			if !tm.anunciado(linha, consultou, comLembrete && tm.ferramenta != "lembrete") {
				continue
			}
			if tm.feito(linha, gravaram) {
				verdade = true
				continue
			}
			mentira = true
			if !slices.Contains(faltas, tm.nome) {
				faltas = append(faltas, tm.nome)
			}
		}
		if !mentira || verdade {
			ficam = append(ficam, original)
		}
	}
	if len(faltas) == 0 {
		return texto, nil
	}
	aviso := "⚠️ Correção: ainda não salvei " + strings.Join(faltas, " nem ") + ". Pode mandar de novo só essa parte?"
	return strings.TrimSpace(strings.TrimSpace(strings.Join(ficam, "\n")) + "\n\n" + aviso), faltas
}
