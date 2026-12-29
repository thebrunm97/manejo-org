package state

import (
	"encoding/json"
	"log"
	"regexp"
	"slices"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// A IA citava "Fonte: Manual de Olericultura Orgânica" sem ter recebido
// documento nenhum (DT-170). A linha da fonte só fica se combinar com o que uma
// ferramenta devolveu nesta mensagem.

var (
	// Na ordem: _Fonte: X_, (Fonte: X) e Fonte: X até o fim da frase. Nem todas
	// são citação: ver citacoesDeFonte.
	reFonte = regexp.MustCompile(`(?im)_\(?\*?fontes?:\*?[^_\n]*_|\(\*?fontes?:\*?(?:[^()\n]|\([^()\n]*\))*\)|\*?\bfontes?:\*?[^\n]*?(?:\.(?:[ \t]|$)|$)`)
	// O formato que o prompt pede, sempre citação.
	reFonteItalico = regexp.MustCompile(`(?i)^_\(?\*?fonte:`)
	// Nome de quem publica ou de tipo de documento (texto já normalizado).
	reNomeDocumento = regexp.MustCompile(`\b(?:manual|manuais|cartilhas?|guia|livro|apostila|boletim|circular|comunicado|documento|artigo|calendario|lei|instrucao normativa|in \d+|portaria|normas?|embrapa|emater|epagri|fao|iiam|zarc|zae|mapa|ministerio|universidade|conhecimento)\b`)
	// Como tools_rag.go apresenta cada documento à IA.
	reTituloDocumento = regexp.MustCompile(`(?:material tecnico|documento interno) '([^'\n]+)'`)
	rePalavraTitulo   = regexp.MustCompile(`[a-z0-9]{3,}`)
	reLinhaVazia      = regexp.MustCompile(`(?m)^[ \t]*[*•-]?[ \t]*\.?[ \t]*$`)
	// O ponto que vinha depois da citação: "da chuva. (Fonte: X)." e "da chuva (Fonte: X).".
	rePontoRepetido = regexp.MustCompile(`([.!?])[ \t]+\.([ \t\n]|$)`)
	rePontoSolto    = regexp.MustCompile(`[ \t]+\.([ \t\n]|$)`)
	reQuebras         = regexp.MustCompile(`\n{3,}`)
)

const semFonteParaCitar = "Não tenho um documento para citar sobre isso."

// citacoesDeFonte devolve onde o texto cita um documento. "Use boas fontes:
// esterco curtido e torta de mamona" é orientação, e não pode ser cortada. Na
// dúvida o trecho fica: perder a orientação é pior que deixar uma citação.
func citacoesDeFonte(texto string) [][]int {
	var citacoes [][]int
	for _, p := range reFonte.FindAllStringIndex(texto, -1) {
		trecho := texto[p[0]:p[1]]
		if !reFonteItalico.MatchString(trecho) {
			if !reNomeDocumento.MatchString(utils.Normalize(trecho)) {
				continue
			}
			// Sem marcação, só no começo da linha ou da frase.
			antes := strings.TrimRight(texto[:p[0]], " \t*•-")
			if trecho[0] != '_' && trecho[0] != '(' && antes != "" && !strings.ContainsAny(antes[len(antes)-1:], "\n.!?") {
				continue
			}
		}
		citacoes = append(citacoes, p)
	}
	return citacoes
}

// separarFonte tira a citação do texto e devolve só a que é verdadeira.
func separarFonte(texto string, resultados []string) (corpo, fonte string) {
	citacoes := citacoesDeFonte(texto)
	if len(citacoes) == 0 {
		return texto, ""
	}
	conhecidas := palavrasDasFontes(resultados)
	inventadas, fim := 0, 0
	for _, p := range citacoes {
		c := texto[p[0]:p[1]]
		corpo += texto[fim:p[0]]
		fim = p[1]
		nome := strings.Trim(c[strings.Index(c, ":")+1:], " _*().")
		if strings.Count(nome, "(") > strings.Count(nome, ")") {
			nome += ")"
		}
		if !combinaComFonte(nome, conhecidas) {
			inventadas++
		} else if fonte == "" {
			fonte = nome
		}
	}
	if inventadas > 0 {
		log.Printf("telemetry event=fonte_inventada quantas=%d", inventadas)
	}
	corpo = rePontoRepetido.ReplaceAllString(corpo+texto[fim:], "$1$2")
	corpo = reLinhaVazia.ReplaceAllString(rePontoSolto.ReplaceAllString(corpo, ".$1"), "")
	corpo = strings.TrimSpace(reQuebras.ReplaceAllString(corpo, "\n\n"))
	if corpo == "" && fonte == "" {
		corpo = semFonteParaCitar
	}
	return corpo, fonte
}

var reDataDiaMes = regexp.MustCompile(`\b\d{1,2}/\d{1,2}\b`)

const (
	fonteFAO        = "calendário agrícola da FAO"
	avisoReferencia = "; é uma referência, não uma recomendação oficial"
)

// comFonteDaJanelaMZ: Moçambique não tem zoneamento oficial, e o produtor precisa
// saber de quem são as datas de sementeira. O prompt manda dizer, mas a IA às
// vezes esquece; aí a fonte que veio com as datas se junta à que a IA citou.
func comFonteDaJanelaMZ(corpo, fonte string, resultados []string) string {
	texto := utils.Normalize(corpo + " " + fonte)
	if !reDataDiaMes.MatchString(texto) && !reMes.MatchString(texto) {
		return fonte
	}
	var faltam []string
	for _, f := range fontesDasJanelasMZ(resultados) {
		nome := utils.Normalize(f)
		if f == fonteFAO {
			nome = "fao"
		}
		if !strings.Contains(texto, nome) {
			faltam = append(faltam, f)
		}
	}
	if len(faltam) == 0 {
		return fonte
	}
	if fonte != "" {
		faltam = append([]string{fonte}, faltam...)
	}
	return strings.Join(faltam, "; ") + avisoReferencia
}

// fontesDasJanelasMZ lê a fonte de cada janela: quase todas são da FAO, mas
// morango e mandioquinha-salsa vêm da Embrapa/IIAM.
func fontesDasJanelasMZ(resultados []string) []string {
	var fontes []string
	for _, r := range resultados {
		dados, ok := strings.CutPrefix(r, "consultar_janela_plantio:")
		if !ok {
			continue
		}
		var res struct {
			Pais    string `json:"pais"`
			Janelas []struct {
				Fonte string `json:"fonte"`
			} `json:"janelas_referencia"`
		}
		if json.Unmarshal([]byte(dados), &res) != nil || res.Pais != "Moçambique" {
			continue
		}
		for _, j := range res.Janelas {
			f := j.Fonte
			if strings.HasPrefix(f, "FAO") {
				f = fonteFAO
			}
			if f != "" && !slices.Contains(fontes, f) {
				fontes = append(fontes, f)
			}
		}
	}
	return fontes
}

func comFonte(corpo, fonte string) string {
	if fonte == "" {
		return corpo
	}
	return strings.TrimSpace(corpo + "\n\n_Fonte: " + fonte + "_")
}

// palavrasDasFontes: da base, só o título dos documentos, porque o conteúdo
// tem as mesmas palavras de um título inventado. Das outras ferramentas
// (clima, zoneamento), o resultado inteiro.
func palavrasDasFontes(resultados []string) map[string]bool {
	p := map[string]bool{}
	junta := func(s string) {
		for _, w := range rePalavraTitulo.FindAllString(utils.Normalize(s), -1) {
			p[w] = true
		}
	}
	for _, r := range resultados {
		if strings.HasPrefix(r, "consultar_base_conhecimento:") || strings.HasPrefix(r, "ConsultarLeiOrganica_RAG:") {
			for _, m := range reTituloDocumento.FindAllStringSubmatch(r, -1) {
				junta(m[1])
			}
			continue
		}
		junta(r)
	}
	return p
}

// combinaComFonte aceita o título arrumado pela IA: 60% das palavras bastam.
func combinaComFonte(nome string, conhecidas map[string]bool) bool {
	palavras := rePalavraTitulo.FindAllString(utils.Normalize(nome), -1)
	tem := 0
	for _, w := range palavras {
		if conhecidas[w] {
			tem++
		}
	}
	return len(palavras) > 0 && tem*10 >= len(palavras)*6
}
