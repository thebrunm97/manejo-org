package state

import (
	"log"
	"regexp"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// A IA citava "Fonte: Manual de Olericultura Orgânica" sem ter recebido
// documento nenhum (DT-170). A linha da fonte só fica se combinar com o que uma
// ferramenta devolveu nesta mensagem.

var (
	// Na ordem: _Fonte: X_, (Fonte: X) e Fonte: X até o fim da linha.
	reFonte = regexp.MustCompile(`(?i)_\(?\*?fontes?:\*?[^_\n]*_|\(\*?fontes?:\*?[^)\n]*\)|\*?\bfontes?:\*?[^\n]*`)
	// Como tools_rag.go apresenta cada documento à IA.
	reTituloDocumento = regexp.MustCompile(`(?:material tecnico|documento interno) '([^'\n]+)'`)
	rePalavraTitulo   = regexp.MustCompile(`[a-z0-9]{3,}`)
	reLinhaVazia      = regexp.MustCompile(`(?m)^[ \t]*[*•-]?[ \t]*\.?[ \t]*$`)
	reQuebras         = regexp.MustCompile(`\n{3,}`)
)

const semFonteParaCitar = "Não tenho um documento para citar sobre isso."

// separarFonte tira a citação do texto e devolve só a que é verdadeira.
func separarFonte(texto string, resultados []string) (corpo, fonte string) {
	citacoes := reFonte.FindAllString(texto, -1)
	if len(citacoes) == 0 {
		return texto, ""
	}
	conhecidas := palavrasDasFontes(resultados)
	inventadas := 0
	for _, c := range citacoes {
		nome := strings.Trim(c[strings.Index(c, ":")+1:], " _*().")
		if !combinaComFonte(nome, conhecidas) {
			inventadas++
		} else if fonte == "" {
			fonte = nome
		}
	}
	if inventadas > 0 {
		log.Printf("telemetry event=fonte_inventada quantas=%d", inventadas)
	}
	corpo = reLinhaVazia.ReplaceAllString(reFonte.ReplaceAllString(texto, ""), "")
	corpo = strings.TrimSpace(reQuebras.ReplaceAllString(corpo, "\n\n"))
	if corpo == "" && fonte == "" {
		corpo = semFonteParaCitar
	}
	return corpo, fonte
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
