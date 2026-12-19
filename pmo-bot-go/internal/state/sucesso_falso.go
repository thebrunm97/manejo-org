package state

import (
	"regexp"
	"strings"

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
	switch resultado["status"] {
	case "error", "requires_user_input", "unavailable":
		return false
	}
	return true
}
