package webhook

import (
	"strings"
	"unicode"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// HITLVerdict represents the normalized decision for an incoming producer message.
type HITLVerdict string

const (
	HITLVerdictApprove   HITLVerdict = "APPROVE"
	HITLVerdictReject    HITLVerdict = "REJECT"
	HITLVerdictAmbiguous HITLVerdict = "AMBIGUOUS"
)

// Vale só quando TODAS as palavras são conhecidas e ao menos uma decide (true).
// "sim, mas foram 12" tem palavras de fora e vai para a IA.
var (
	palavrasSim = palavras("1 sim s ok confirma confirmo confirmar confirmado correto certo certinho isso exato positivo salva salvar grava gravar guarda guardar registra registrar registre regista registar registe 👍",
		"pode mesmo ta esta tudo por favor obrigado obrigada com certeza claro perfeito beleza ai")
	palavrasNao = palavras("2 nao n cancela cancelar cancelo cancele errado anular anula descartar descarta descarte negativo",
		"deixa quieto salva salvar salve grava gravar registra registrar registre por favor obrigado obrigada ta esta")
)

func palavras(decidem, acompanham string) map[string]bool {
	m := map[string]bool{}
	for _, p := range strings.Fields(acompanham) {
		m[p] = false
	}
	for _, p := range strings.Fields(decidem) {
		m[p] = true
	}
	return m
}

// ClassifyHITLResponse decide sem IA se a mensagem é um SIM ou um NÃO
// inconfundível. Na dúvida devolve AMBIGUOUS.
func ClassifyHITLResponse(text string) HITLVerdict {
	ps := strings.FieldsFunc(utils.Normalize(text), func(r rune) bool {
		return unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.Is(unicode.Sk, r) // Sk: tom de pele do 👍
	})
	if len(ps) == 0 || len(ps) > 6 || strings.Contains(text, "?") {
		return HITLVerdictAmbiguous
	}
	if strings.Join(ps, " ") == "deixa quieto" {
		return HITLVerdictReject
	}
	if so(ps, palavrasSim) {
		return HITLVerdictApprove
	}
	// "não cancela" é o contrário de "cancela"; "não, cancela" também existe.
	if so(ps, palavrasNao) && !(len(ps) > 1 && negaENomeia(ps)) {
		return HITLVerdictReject
	}
	return HITLVerdictAmbiguous
}

func so(ps []string, conhecidas map[string]bool) bool {
	decide := false
	for _, p := range ps {
		d, ok := conhecidas[p]
		if !ok {
			return false
		}
		decide = decide || d
	}
	return decide
}

func negaENomeia(ps []string) bool {
	nega, nomeia := false, false
	for _, p := range ps {
		switch {
		case p == "nao" || p == "n":
			nega = true
		case strings.HasPrefix(p, "cancel"), strings.HasPrefix(p, "anul"), strings.HasPrefix(p, "descart"), p == "errado":
			nomeia = true
		}
	}
	return nega && nomeia
}
