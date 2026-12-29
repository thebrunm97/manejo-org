// Package solo compara a análise de solo com a faixa de referência da cultura.
//
// Espelha pmo-frontend/src/utils/referenciaSolo.ts: o assistente e a tela
// "Saúde Solo" precisam dar a mesma resposta para o mesmo laudo. Os números
// ficam em referencia_solo.json, igual nos dois lados (um teste do app cobra).
package solo

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

//go:embed referencia_solo.json
var tabelaJSON []byte

// Referencia é a faixa de uma cultura. O pH é sempre em água; PH[1] 0 = sem teto.
type Referencia struct {
	Nome      string     `json:"nome"`
	Termo     string     `json:"termo"`
	V         float64    `json:"v"`
	VMax      float64    `json:"vMax"`
	PH        [2]float64 `json:"ph"`
	FontePH   string     `json:"fontePh"`
	Hortalica bool       `json:"hortalica"`
	FonteV    string     `json:"-"`
	// DoEstado: o V% veio do manual do estado da propriedade.
	DoEstado bool `json:"-"`
	re       *regexp.Regexp
}

// regiao troca o V% e o pH das culturas que o manual do estado cita.
type regiao struct {
	UFs      []string `json:"ufs"`
	FonteV   string   `json:"fonteV"`
	FontePH  string   `json:"fontePh"`
	Culturas map[string]struct {
		V      float64     `json:"v"`
		VMax   float64     `json:"vMax"`
		PH     *[2]float64 `json:"ph"`
		FonteV string      `json:"fonteV"`
	} `json:"culturas"`
}

var tabela = func() (t struct {
	DiferencaCaCl2 float64 `json:"diferencaCacl2"`
	FosforoResina  struct {
		Hortalica float64 `json:"hortalica"`
		Lavoura   float64 `json:"lavoura"`
	} `json:"fosforoResina"`
	Culturas []Referencia `json:"culturas"`
	Regioes  []regiao     `json:"regioes"`
}) {
	if err := json.Unmarshal(tabelaJSON, &t); err != nil {
		panic(fmt.Sprintf("solo: referencia_solo.json inválido: %v", err))
	}
	for i := range t.Culturas {
		t.Culturas[i].re = regexp.MustCompile(t.Culturas[i].Termo)
		t.Culturas[i].FonteV = "manual de Minas Gerais, 5ª Aproximação"
	}
	return t
}()

// Metodo é como o pH foi medido.
type Metodo string

const (
	Agua  Metodo = "agua"
	CaCl2 Metodo = "cacl2"
)

// DaCultura acha a referência; em consórcio vale a cultura escrita primeiro.
func DaCultura(cultura string) *Referencia {
	texto := utils.Normalize(cultura)
	var melhor *Referencia
	posicao := -1
	for i := range tabela.Culturas {
		if loc := tabela.Culturas[i].re.FindStringIndex(texto); loc != nil && (melhor == nil || loc[0] < posicao) {
			melhor, posicao = &tabela.Culturas[i], loc[0]
		}
	}
	return melhor
}

// DaCulturaEm usa a tabela do estado (sigla da UF). Quando o manual do estado
// não cita a cultura, devolve a de Minas com DoEstado=false.
func DaCulturaEm(cultura, uf string) *Referencia {
	base := DaCultura(cultura)
	if base == nil {
		return nil
	}
	ref := *base
	uf = strings.ToUpper(strings.TrimSpace(uf))
	ref.DoEstado = uf == "MG"
	for _, r := range tabela.Regioes {
		local, ok := r.Culturas[ref.Nome]
		if !ok || !slices.Contains(r.UFs, uf) {
			continue
		}
		ref.V, ref.VMax, ref.FonteV, ref.DoEstado = local.V, local.VMax, r.FonteV, true
		if local.FonteV != "" {
			ref.FonteV = local.FonteV
		}
		if local.PH != nil {
			ref.PH, ref.FontePH = *local.PH, r.FontePH
		}
	}
	return &ref
}

func umaCasa(n float64) float64 { return math.Round(n*10) / 10 }

// ConverterPH estima o pH no outro método. É média de vários solos: serve para
// comparar, nunca para trocar o número do laudo.
func ConverterPH(valor float64, de Metodo) (float64, Metodo) {
	if de == Agua {
		return umaCasa(valor - tabela.DiferencaCaCl2), CaCl2
	}
	return umaCasa(valor + tabela.DiferencaCaCl2), Agua
}

// FaixaPH devolve a faixa ideal na escala do método.
func (r *Referencia) FaixaPH(m Metodo) (float64, float64) {
	min, max := r.PH[0], r.PH[1]
	if m == CaCl2 {
		min = umaCasa(min - tabela.DiferencaCaCl2)
		if max > 0 {
			max = umaCasa(max - tabela.DiferencaCaCl2)
		}
	}
	return min, max
}

// Faixa escreve "6,0 a 6,5", ou "6,0 ou mais" quando não há teto.
func Faixa(min, max float64) string {
	if max == 0 {
		return Num1(min) + " ou mais"
	}
	return Num1(min) + " a " + Num1(max)
}

// FosforoCritico é o teto da classe "médio" (Mehlich-1), conforme a argila em %.
func (r *Referencia) FosforoCritico(argila float64) float64 {
	geral := 30.0
	switch {
	case argila > 60:
		geral = 8
	case argila >= 35:
		geral = 12
	case argila >= 15:
		geral = 20
	}
	if r.Hortalica {
		return geral * 4
	}
	return geral
}

// FosforoResina é o teto da classe "médio" pelo método resina (Boletim 100, IAC).
// Não depende da argila.
func (r *Referencia) FosforoResina() float64 {
	if r.Hortalica {
		return tabela.FosforoResina.Hortalica
	}
	return tabela.FosforoResina.Lavoura
}

// Comparar diz se o valor está baixo, ideal ou alto; max 0 = sem teto.
func Comparar(valor, min, max float64) string {
	switch {
	case valor < min:
		return "BAIXO"
	case max > 0 && valor > max:
		return "ALTO"
	}
	return "IDEAL"
}

// ClasseMateriaOrganica usa as classes gerais de Minas: não há valor por cultura.
func ClasseMateriaOrganica(valor float64) string {
	switch {
	case valor <= 2:
		return "BAIXO"
	case valor <= 4:
		return "MÉDIO"
	}
	return "IDEAL"
}

// Num escreve o número com vírgula, sem zeros à toa.
func Num(n float64) string {
	return strings.Replace(strings.TrimSuffix(fmt.Sprintf("%.1f", n), ".0"), ".", ",", 1)
}

// Num1 escreve sempre com uma casa, como se lê pH.
func Num1(n float64) string { return strings.Replace(fmt.Sprintf("%.1f", n), ".", ",", 1) }

// Nome por extenso do método.
func (m Metodo) Nome() string {
	if m == Agua {
		return "em água"
	}
	return "em CaCl2"
}
