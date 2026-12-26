package state

import (
	"fmt"
	"log"
	"regexp"
	"strconv"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// A IA às vezes preenche o talhão que o produtor não disse. No caderno isso
// vira um local falso, e é pelo local que a certificação rastreia o produto.
// Aqui o local só passa se aparecer na conversa; senão sai dos argumentos, e o
// registro fica sem local.

var camposDeLocal = []string{"talhao", "talhao_nome", "talhao_canteiro"}

// removerLocalInventado altera args, inclusive dentro de lotes de operações.
func removerLocalInventado(args map[string]interface{}, conversa []llm.MensagemAgnostica) {
	var falas [][]string
	for _, m := range conversa {
		// Resultado de ferramenta não conta: a lista de talhões da fazenda não
		// diz em qual deles foi.
		if m.Role == llm.PapelUser || (m.Role == llm.PapelAssistant && len(m.ToolCalls) == 0) {
			falas = append(falas, palavrasDoLocal(m.Content))
		}
	}
	limparLocal(args, falas)
}

// canteiroComoLocal põe "canteiro 3" no campo do local. No número solto, a
// confirmação dizia "Local: não informado" e o caderno ficava sem o canteiro.
func canteiroComoLocal(tc llm.ChamadaFerramentaAgnostica) {
	n, ok := tc.Args["canteiro_numero"].(float64)
	if tc.Nome != "registrar_manejo_campo" || !ok || n <= 0 {
		return
	}
	if local, _ := tc.Args["talhao_nome"].(string); strings.TrimSpace(local) != "" {
		return
	}
	tc.Args["talhao_nome"] = fmt.Sprintf("Canteiro %d", int(n))
	delete(tc.Args, "canteiro_numero")
}

func limparLocal(v interface{}, falas [][]string) {
	switch x := v.(type) {
	case map[string]interface{}:
		for _, campo := range camposDeLocal {
			if local, ok := x[campo].(string); ok && local != "" && !localFoiDito(local, falas) {
				log.Printf("telemetry event=local_inventado_removido campo=%s valor=%q", campo, local)
				delete(x, campo)
			}
		}
		for campo, filho := range x {
			// Rateio de compra: sem o talhão a parte perde o sentido; sai inteira
			// e a compra conta como custo geral.
			if partes, ok := filho.([]interface{}); ok && campo == "alocacoes_talhoes" {
				var ditas []interface{}
				for _, p := range partes {
					m, _ := p.(map[string]interface{})
					if local, _ := m["talhao_nome"].(string); local == "" || localFoiDito(local, falas) {
						ditas = append(ditas, p)
					}
				}
				if len(ditas) == 0 {
					delete(x, campo)
				} else if len(ditas) < len(partes) {
					x[campo] = ditas
				}
				continue
			}
			limparLocal(filho, falas)
		}
	case []interface{}:
		for _, filho := range x {
			limparLocal(filho, falas)
		}
	}
}

var (
	reNaoPalavra = regexp.MustCompile(`[^a-z0-9]+`)

	// Não identificam um local sozinhas.
	palavrasGenericas = map[string]bool{"talhao": true, "talhoes": true, "canteiro": true, "canteiros": true, "area": true,
		"total": true, "numero": true, "n": true, "de": true, "da": true, "do": true, "das": true, "dos": true, "e": true, "o": true, "a": true}

	// O que vem antes de um número quando ele é um local, e não uma quantidade:
	// "talhão 1", "no 3", mas não "colhi 1 caixa".
	antesDoNumero = map[string]bool{"talhao": true, "talhoes": true, "canteiro": true, "canteiros": true, "area": true, "gleba": true,
		"lote": true, "quadra": true, "parcela": true, "setor": true, "estufa": true, "horta": true, "machamba": true, "campo": true,
		"bloco": true, "numero": true, "n": true, "no": true, "na": true, "do": true, "da": true, "em": true, "o": true, "e": true}

	numeroPorExtenso = map[string]string{"um": "1", "dois": "2", "tres": "3", "quatro": "4", "cinco": "5", "seis": "6",
		"sete": "7", "oito": "8", "nove": "9", "dez": "10", "primeiro": "1", "segundo": "2", "terceiro": "3", "quarto": "4", "quinto": "5"}
)

func palavrasDoLocal(s string) []string {
	ps := strings.Fields(reNaoPalavra.ReplaceAllString(utils.Normalize(s), " "))
	for i, p := range ps {
		if n, ok := numeroPorExtenso[p]; ok {
			ps[i] = n
		} else if n, err := strconv.Atoi(p); err == nil { // "01" = "1"
			ps[i] = strconv.Itoa(n)
		}
	}
	return ps
}

func ehNumero(p string) bool {
	return p != "" && p[0] >= '0' && p[0] <= '9' && !strings.ContainsFunc(p, func(r rune) bool { return r < '0' || r > '9' })
}

// localFoiDito: todos os números do local e pelo menos uma das palavras próprias
// dele têm de aparecer na conversa. Na dúvida aceita: um local verdadeiro
// recusado obriga o produtor a repetir.
func localFoiDito(local string, falas [][]string) bool {
	var numeros, proprias, genericas []string
	for _, p := range palavrasDoLocal(local) {
		switch {
		case strings.HasPrefix(p, "informad"), strings.HasPrefix(p, "especificad"): // "Não informado"
			return false
		case ehNumero(p):
			numeros = append(numeros, p)
		case palavrasGenericas[p]:
			genericas = append(genericas, p)
		default:
			proprias = append(proprias, p)
		}
	}
	for _, n := range numeros {
		if !numeroDito(n, falas) {
			return false
		}
	}
	if len(proprias) == 0 {
		return len(numeros) > 0 || algumaDita(genericas, falas)
	}
	return algumaDita(proprias, falas)
}

func numeroDito(n string, falas [][]string) bool {
	for _, f := range falas {
		for i, p := range f {
			if p != n {
				continue
			}
			if len(f) == 1 || (i > 0 && (antesDoNumero[f[i-1]] || ehNumero(f[i-1]) || len(f[i-1]) == 1)) {
				return true
			}
		}
	}
	return false
}

func algumaDita(palavras []string, falas [][]string) bool {
	for _, f := range falas {
		for _, dita := range f {
			for _, p := range palavras {
				// Prefixo de 4 letras cobre plural e erro no fim da transcrição.
				if dita == p || (len(p) >= 4 && len(dita) >= 4 && p[:4] == dita[:4]) {
					return true
				}
			}
		}
	}
	return false
}
