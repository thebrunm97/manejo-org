package state

import (
	"log"
	"regexp"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// No registro de mudas e sementes, a IA marcava "Certificado orgânico: Sim" e
// mandava a quantidade "não informado" sem o produtor ter dito nada (DT-174).
// Como no local (local_informado.go), só vale o que foi dito na conversa.

const ferramentaPropagacao = "registrar_propagacao_vegetal"

var (
	// "alface orgânica" e "adubo orgânico" não dizem nada da semente; e "semente
	// certificada" é de qualidade garantida, não de produção orgânica.
	reCertificacaoDita = regexp.MustCompile(`\bcertific\w+ (de )?organic|\b(sementes?|mudas?|plantulas?|estacas?|ramas?|material)( \w+){0,4} (organic|convenciona)`)
	reOutroInsumo      = regexp.MustCompile(`\b(e|com|adubo|composto|esterco|estrume|substrato)\b`) // "mudas e adubo orgânico"
	reSemValor         = regexp.MustCompile(`^(nao (foi )?(informad|especificad|mencionad|dit|sei)\w*|sem informacao|desconhecid\w*|indefinid\w*|n/?[ad]|[-?0]*)$`)
	// Quem não sabe registra mesmo assim: perguntar de novo não adianta.
	reNaoSabeQuanto = regexp.MustCompile(`\b(nao|nem) (\w+ )?(sei|contei|pesei|medi|lembro|anotei|tenho)\b|\bsem contar\b`)
	reFrase         = regexp.MustCompile(`[^.!?\n]+[.!?]?`)
)

// removerCertificacaoInventada tira o campo se o produtor não falou da
// certificação do material, nem respondeu a uma pergunta do bot sobre ela.
func removerCertificacaoInventada(tc llm.ChamadaFerramentaAgnostica, conversa []llm.MensagemAgnostica) {
	if _, tem := tc.Args["sistema_organico"]; !tem || tc.Nome != ferramentaPropagacao {
		return
	}
	perguntou := false
	for _, m := range conversa {
		switch {
		case m.Role == llm.PapelUser:
			if perguntou || falaDeCertificacao(m.Content, false) {
				return
			}
		case m.Role == llm.PapelAssistant && len(m.ToolCalls) == 0:
			perguntou = falaDeCertificacao(m.Content, true)
		}
	}
	log.Printf("telemetry event=certificacao_inventada_removida valor=%v", tc.Args["sistema_organico"])
	delete(tc.Args, "sistema_organico")
}

// falaDeCertificacao: em pergunta do bot ou em afirmação do produtor. "Preciso
// de semente orgânica?" é dúvida, não informação.
func falaDeCertificacao(texto string, emPergunta bool) bool {
	for _, frase := range reFrase.FindAllString(utils.Normalize(texto), -1) {
		if strings.HasSuffix(frase, "?") != emPergunta {
			continue
		}
		if emPergunta && strings.Contains(frase, "organic") {
			return true
		}
		if dito := reCertificacaoDita.FindString(frase); dito != "" && !reOutroInsumo.MatchString(dito) {
			return true
		}
	}
	return false
}

// lembreteDaQuantidade vai junto do pedido de confirmação dos outros registros da
// mensagem. Não pede a resposta já: "200 g" ali corrigiria o que espera o SIM.
func lembreteDaQuantidade(phone string, tc llm.ChamadaFerramentaAgnostica) string {
	cultura, _ := tc.Args["especies"].(string)
	if cultura = strings.ToLower(strings.TrimSpace(cultura)); cultura == "" {
		cultura = porPais(phone, "mudas ou sementes", "plantas ou sementes")
	}
	return porPais(phone, "Falta anotar: *"+cultura+"*. Depois de responder acima, mande de novo dizendo quanto foi.",
		"Falta registar: *"+cultura+"*. Depois de responder acima, envie de novo a dizer quanto foi.")
}

func comLembretes(l []string) string {
	if len(l) == 0 {
		return ""
	}
	return "\n\n" + strings.Join(l, "\n")
}

// perguntaDaQuantidade devolve o que perguntar quando o registro de mudas ou
// sementes veio sem quantidade, ou "". O texto é fixo: devolver o erro à IA
// daria a ela a chance de tentar de novo com um número inventado.
func perguntaDaQuantidade(phone string, tc llm.ChamadaFerramentaAgnostica, mensagem string) string {
	if tc.Nome != ferramentaPropagacao {
		return ""
	}
	quantidade, _ := tc.Args["quantidade"].(string)
	if !reSemValor.MatchString(utils.Normalize(quantidade)) {
		return ""
	}
	if reNaoSabeQuanto.MatchString(utils.Normalize(mensagem)) {
		tc.Args["quantidade"] = "não informada"
		return ""
	}
	log.Printf("telemetry event=quantidade_perguntada tool=%s", tc.Nome)
	cultura, _ := tc.Args["especies"].(string)
	if cultura = strings.ToLower(strings.TrimSpace(cultura)); cultura != "" {
		cultura = " de " + cultura
	}
	return porPais(phone, "Quanto foi"+cultura+"? Pode dizer em gramas, bandejas ou número de mudas. Se não souber, responda *não sei*.",
		"Quanto foi"+cultura+"? Pode dizer em gramas, tabuleiros ou número de plantas. Se não souber, responda *não sei*.")
}
