package mcp

import (
	"context"
	"fmt"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/solo"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

func (s *Server) registrarFerramentaSolo() {
	numero := func(descricao string) map[string]interface{} {
		return map[string]interface{}{"type": "number", "description": descricao + " Só se o produtor informou; não invente."}
	}
	s.RegisterTool(Tool{
		Definition: llm.FerramentaAgnostica{
			Name:        "consultar_solo_ideal",
			Description: "Compara a análise de solo (pH, V%, fósforo, matéria orgânica) com a faixa ideal da cultura, com a fonte, e converte pH entre água e CaCl2. Use para 'meu pH deu 5,2, serve para feijão?', 'qual o V% ideal para alface?', 'quanto é 5,2 em CaCl2 na água?'. Sem números do laudo, devolve só as faixas ideais. NÃO calcula dose de calcário nem de adubo.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"cultura":          map[string]interface{}{"type": "string", "description": "Cultura, como o produtor falou (ex: alface). Omita se ele só quer converter o pH."},
					"ph":               numero("pH do laudo."),
					"metodo_ph":        map[string]interface{}{"type": "string", "enum": []string{"agua", "cacl2"}, "description": "Como o pH foi medido. Só preencha se o produtor disse; se não disse, omita: a ferramenta pede para perguntar."},
					"v_percent":        numero("Saturação por bases (V%)."),
					"fosforo":          numero("Fósforo em mg/dm³."),
					"metodo_fosforo":   map[string]interface{}{"type": "string", "enum": []string{"mehlich", "resina"}, "description": "Método do fósforo: mehlich = P(melh), resina = P(res). Só se o produtor disse; se não disse, omita: a ferramenta pede para perguntar."},
					"argila":           numero("Teor de argila em %. Se o laudo traz g/kg, divida por 10."),
					"materia_organica": numero("Matéria orgânica em %. Se o laudo traz g/kg ou g/dm³, divida por 10."),
				},
				"required": []string{},
			},
		},
		Category: CategoryRAG, // só leitura
		Handler:  s.handleConsultarSoloIdeal,
	})
}

func (s *Server) handleConsultarSoloIdeal(_ context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	texto := func(k string) string { v, _ := args[k].(string); return strings.TrimSpace(v) }
	numero := func(k string) float64 {
		v, err := parseArgToFloat(args[k])
		if err != nil || v < 0 {
			return 0
		}
		return v
	}
	resposta := respostaSolo(dadosSolo{
		cultura: texto("cultura"), ph: numero("ph"), metodoPH: metodoDe(texto("metodo_ph")), v: numero("v_percent"),
		fosforo: numero("fosforo"), metodoP: metodoFosforoDe(texto("metodo_fosforo")),
		argila: numero("argila"), mo: numero("materia_organica"),
	})
	if s.paisDoTenant(tenant) == "MZ" {
		resposta += "\nEstas faixas são do Brasil (Minas Gerais e São Paulo). DIGA isso e oriente confirmar com um técnico da região."
	}
	return resposta, nil
}

type dadosSolo struct {
	cultura                    string
	ph, v, fosforo, argila, mo float64
	metodoPH                   solo.Metodo
	metodoP                    string
}

func metodoFosforoDe(t string) string {
	t = utils.Normalize(t)
	switch {
	case strings.Contains(t, "res"):
		return "resina"
	case strings.Contains(t, "mel"), strings.Contains(t, "meh"):
		return "mehlich"
	}
	return ""
}

func metodoDe(t string) solo.Metodo {
	t = utils.Normalize(t)
	switch {
	case strings.Contains(t, "cacl"):
		return solo.CaCl2
	case strings.Contains(t, "agua"), strings.Contains(t, "h2o"):
		return solo.Agua
	}
	return ""
}

func respostaSolo(d dadosSolo) string {
	var l []string
	ad := func(f string, a ...interface{}) { l = append(l, fmt.Sprintf(f, a...)) }

	if d.ph != 0 && (d.ph < 3 || d.ph > 10) {
		return fmt.Sprintf("O valor %s não é um pH de solo possível. PERGUNTE ao produtor qual é o pH do laudo.", solo.Num(d.ph))
	}
	if d.ph > 0 && d.metodoPH != "" {
		outro, m := solo.ConverterPH(d.ph, d.metodoPH)
		ad("Conversão: pH %s %s equivale a cerca de %s %s. É ESTIMATIVA (média de vários solos): diga isso, e que vale o número do laudo.", solo.Num1(d.ph), d.metodoPH.Nome(), solo.Num1(outro), m.Nome())
	}
	falta := "FALTA SABER como o pH foi medido. PERGUNTE: \"O pH foi medido em água ou em CaCl2? Está escrito no laudo, ao lado do pH.\" Não diga se o pH está bom antes da resposta."

	ref := solo.DaCultura(d.cultura)
	if ref == nil {
		if d.ph > 0 && d.metodoPH == "" {
			ad("%s", falta)
		}
		if d.cultura != "" {
			ad("Não há referência cadastrada para \"%s\". Diga isso; não invente faixa.", d.cultura)
		} else if len(l) == 0 || d.v > 0 || d.fosforo > 0 {
			ad("FALTA SABER a cultura. PERGUNTE para qual cultura é.")
		}
		return strings.Join(l, "\n")
	}

	ad("Referência usada: %s.", ref.Nome)
	aMin, aMax := ref.FaixaPH(solo.Agua)
	cMin, cMax := ref.FaixaPH(solo.CaCl2)
	switch {
	case d.ph > 0 && d.metodoPH == "":
		ad("%s", falta)
	case d.ph > 0:
		min, max := ref.FaixaPH(d.metodoPH)
		ad("pH %s %s: %s. Ideal %s: %s a %s (fonte: %s).", solo.Num1(d.ph), d.metodoPH.Nome(), solo.Comparar(d.ph, min, max), d.metodoPH.Nome(), solo.Num1(min), solo.Num1(max), ref.FontePH)
	default:
		ad("pH ideal: %s a %s em água, ou cerca de %s a %s em CaCl2 (fonte: %s).", solo.Num1(aMin), solo.Num1(aMax), solo.Num1(cMin), solo.Num1(cMax), ref.FontePH)
	}

	faixaV := solo.Num(ref.V) + "% ou mais"
	if ref.VMax > 0 {
		faixaV = fmt.Sprintf("%s%% a %s%%", solo.Num(ref.V), solo.Num(ref.VMax))
	}
	if d.v > 0 {
		ad("V%% de %s: %s. Ideal: %s (fonte: manual de Minas Gerais, 5ª Aproximação).", solo.Num(d.v), solo.Comparar(d.v, ref.V, ref.VMax), faixaV)
	} else {
		ad("V%% ideal: %s (fonte: manual de Minas Gerais, 5ª Aproximação).", faixaV)
	}

	fosforo := func(critico float64, base string) {
		if d.fosforo == 0 {
			ad("Fósforo ideal %s: acima de %s mg/dm³.", base, solo.Num(critico))
			return
		}
		situacao := "BAIXO"
		if d.fosforo > critico {
			situacao = "IDEAL"
		}
		ad("Fósforo %s mg/dm³ %s: %s. Ideal: acima de %s.", solo.Num(d.fosforo), base, situacao, solo.Num(critico))
	}
	switch {
	case d.metodoP == "resina":
		fosforo(ref.FosforoResina(), "por resina (fonte: Boletim 100, IAC)")
	case d.metodoP == "mehlich" && d.argila > 0:
		fosforo(ref.FosforoCritico(d.argila), fmt.Sprintf("por Mehlich com %s%% de argila (fonte: manual de Minas Gerais)", solo.Num(d.argila)))
	case d.metodoP == "mehlich" && d.fosforo > 0:
		ad("Fósforo: FALTA SABER a argila. PERGUNTE o teor de argila do laudo; sem ele não diga se está bom.")
	case d.fosforo > 0:
		ad("Fósforo: FALTA SABER o método. PERGUNTE: \"O fósforo foi medido por Mehlich ou por resina? No laudo aparece como P(melh) ou P(res).\" Não diga se está bom antes da resposta.")
	}
	if d.mo > 0 {
		ad("Matéria orgânica %s%%: %s. Ideal: acima de 4%% (classe geral de Minas, igual para todas as culturas).", solo.Num(d.mo), solo.ClasseMateriaOrganica(d.mo))
	}
	ad("São referências de análise, não dose. Para calcário e adubo, oriente procurar um técnico.")
	return strings.Join(l, "\n")
}
