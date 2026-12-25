package state

// Leitura do que o produtor respondeu no cadastro guiado do Brasil: município,
// nome do sítio, áreas e medidas. O fluxo está em onboarding_sitio_br.go.

import (
	"context"
	"fmt"
	"log"
	"math"
	"strings"
	"unicode"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/llm/schema"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
	"github.com/thebrunm97/pmo-bot-go/internal/zarc"
)

// baseMunicipios acha os municípios com um nome (a base do ZARC tem todos).
type baseMunicipios interface {
	MunicipiosPorNome(ctx context.Context, nome string) ([]zarc.Municipio, error)
}

// siglaUF: nome do estado, sem acento, para a sigla.
var siglaUF = map[string]string{
	"acre": "AC", "alagoas": "AL", "amapa": "AP", "amazonas": "AM", "bahia": "BA", "ceara": "CE",
	"distrito federal": "DF", "espirito santo": "ES", "goias": "GO", "maranhao": "MA",
	"mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG", "minas": "MG", "para": "PA",
	"paraiba": "PB", "parana": "PR", "pernambuco": "PE", "piaui": "PI", "rio de janeiro": "RJ",
	"rio grande do norte": "RN", "rio grande do sul": "RS", "rondonia": "RO", "roraima": "RR",
	"santa catarina": "SC", "sao paulo": "SP", "sergipe": "SE", "tocantins": "TO",
}

var siglasUF = func() map[string]bool {
	m := map[string]bool{}
	for _, s := range siglaUF {
		m[s] = true
	}
	return m
}()

// lerUF aceita "MG", "Minas Gerais", "em Minas Gerais".
func lerUF(texto string) string {
	t := respostaCurta(texto)
	for _, prefixo := range []string{"no estado de ", "no estado do ", "no estado da ", "estado de ", "em ", "no ", "na "} {
		if resto, ok := strings.CutPrefix(t, prefixo); ok {
			t = resto
			break
		}
	}
	if s := strings.ToUpper(t); siglasUF[s] {
		return s
	}
	return siglaUF[t]
}

// conferirMunicipio valida o município e descobre o estado quando só existe um
// com aquele nome. problema != "" é a pergunta a fazer; nome vazio junto dela
// diz que o município não existe. Sem a base (desenvolvimento), só exige a UF.
func conferirMunicipio(ctx context.Context, base baseMunicipios, municipio, uf string) (nome, ufOK, problema string) {
	pedirUF := fmt.Sprintf("Em qual *estado* fica *%s*? Ex.: *MG*", municipio)
	achados, err := base.MunicipiosPorNome(ctx, municipio)
	if err != nil {
		log.Printf("⚠️ [Onboarding BR] Município não conferido: %v", err)
		if uf == "" {
			return municipio, "", pedirUF
		}
		return municipio, uf, ""
	}
	if len(achados) == 0 {
		return "", "", fmt.Sprintf("Não encontrei o município *%s*. Me diga o nome da cidade e o estado. Ex.: *Uberlândia, MG*", municipio)
	}
	if uf == "" && len(achados) == 1 {
		return achados[0].Nome, achados[0].UF, ""
	}
	ufs := make([]string, 0, len(achados))
	for _, m := range achados {
		if m.UF == uf {
			return m.Nome, uf, ""
		}
		ufs = append(ufs, m.UF)
	}
	if uf == "" {
		return achados[0].Nome, "", fmt.Sprintf("Existe *%s* em mais de um estado (%s). Qual é o seu?", achados[0].Nome, strings.Join(ufs, ", "))
	}
	return achados[0].Nome, "", fmt.Sprintf("Não encontrei *%s* em %s, só em %s. Qual é o *estado*?", achados[0].Nome, uf, strings.Join(ufs, ", "))
}

type dadosSitio struct{ Municipio, UF, Sitio string }

// palavrasDeSitio começam nome de propriedade, não de cidade.
var palavrasDeSitio = map[string]bool{
	"sitio": true, "fazenda": true, "chacara": true, "rancho": true, "estancia": true, "granja": true,
	"quinta": true, "roca": true, "haras": true, "recanto": true, "assentamento": true, "lote": true, "quintal": true,
}

func temNomeDeSitio(parte string) bool {
	campos := strings.Fields(respostaCurta(parte))
	return len(campos) > 1 && palavrasDeSitio[campos[0]]
}

// interpretarSitio lê município e nome do sítio. As formas diretas
// ("Uberlândia, Sítio Boa Vista") não passam pela IA. outro=true: a mensagem
// não responde à pergunta. Tudo vazio: não deu para entender.
func (f *fluxoSitioBR) interpretarSitio(ctx context.Context, c cadastroSitio, estado, body string) (d dadosSitio, outro bool) {
	body = strings.ReplaceAll(body, guardrails.EnderecoOculto, "")
	texto := strings.Trim(strings.TrimSpace(body), ".,! ")
	if texto == "" {
		return d, false
	}

	if estado == StateAguardandoSitioBR && c.Municipio != "" {
		if c.UF == "" {
			if uf := lerUF(texto); uf != "" {
				return dadosSitio{UF: uf}, false
			}
		} else if c.Sitio == "" {
			switch r := respostaCurta(texto); {
			case r == "sem nome" || r == "nao tem nome" || r == "nao tem" || r == "nao":
				return dadosSitio{Sitio: "Sítio de " + primeiroNome(f.profile.Nome)}, false
			case pareceNomeDeLugar(texto, 3) || (temNomeDeSitio(texto) && pareceNomeDeLugar(texto, 6)):
				return dadosSitio{Sitio: texto}, false
			}
		}
	}

	if d, ok := f.lerSitioDireto(ctx, texto); ok {
		return d, false
	}
	if strings.Contains(texto, "?") {
		return dadosSitio{}, true
	}
	if f.llm == nil {
		return dadosSitio{}, false
	}
	e, err := extrairEstruturado[extracaoSitio](ctx, f.llm, "dados_sitio", promptSitio(c), body)
	if err != nil {
		log.Printf("⚠️ [Onboarding BR] Sítio de %s não extraído: %v", f.phone, err)
		return dadosSitio{}, false
	}
	if !e.Responde {
		return dadosSitio{}, true
	}
	return dadosSitio{Municipio: strings.TrimSpace(e.Municipio), UF: lerUF(e.UF), Sitio: strings.TrimSpace(e.NomeSitio)}, false
}

// pareceNomeDeLugar: até n palavras, sem número nem pergunta.
func pareceNomeDeLugar(s string, n int) bool {
	campos := strings.Fields(s)
	return len(campos) > 0 && len(campos) <= n && !strings.ContainsFunc(s, func(r rune) bool {
		return unicode.IsDigit(r) || strings.ContainsRune("?,;:", r)
	})
}

// lerSitioDireto entende a resposta em partes separadas por vírgula, em
// qualquer ordem. Só vale quando todas as partes foram reconhecidas.
func (f *fluxoSitioBR) lerSitioDireto(ctx context.Context, texto string) (d dadosSitio, ok bool) {
	var partes []string
	for _, p := range strings.FieldsFunc(texto, func(r rune) bool { return r == ',' || r == ';' || r == '\n' }) {
		p = strings.Trim(strings.TrimSpace(p), ".")
		if p == "" {
			continue
		}
		if cidade, uf := cidadeComUF(p); uf != "" {
			partes = append(partes, cidade, uf)
			continue
		}
		partes = append(partes, p)
	}
	if len(partes) == 0 || len(partes) > 3 {
		return dadosSitio{}, false
	}

	existe := func(nome string) bool {
		m, err := f.municipios.MunicipiosPorNome(ctx, nome)
		return err == nil && len(m) > 0
	}
	iMunicipio := -1
	// Primeiro as partes que não parecem nome de propriedade: "Fazenda Rio
	// Grande" e "Estância" também são municípios.
	for _, comPalavraDeSitio := range []bool{false, true} {
		for i, p := range partes {
			if iMunicipio < 0 && temNomeDeSitio(p) == comPalavraDeSitio && pareceNomeDeLugar(p, 6) && existe(p) {
				iMunicipio, d.Municipio = i, p
			}
		}
	}
	for i, p := range partes {
		switch uf := lerUF(p); {
		case i == iMunicipio:
		case uf != "" && d.UF == "" && d.Municipio != "":
			d.UF = uf
		case d.Sitio == "" && pareceNomeDeLugar(p, 6) && (temNomeDeSitio(p) || d.Municipio != ""):
			d.Sitio = p
		default:
			return dadosSitio{}, false
		}
	}
	return d, true
}

// cidadeComUF separa "Uberlândia MG", "Uberlândia-MG" e "Uberlândia/MG".
func cidadeComUF(s string) (cidade, uf string) {
	campos := strings.FieldsFunc(s, func(r rune) bool { return unicode.IsSpace(r) || r == '/' || r == '-' })
	if len(campos) < 2 {
		return "", ""
	}
	ultimo := campos[len(campos)-1]
	if ultimo != strings.ToUpper(ultimo) || !siglasUF[ultimo] {
		return "", "" // "Sítio do pa" não é o Pará
	}
	return strings.TrimRight(strings.TrimSuffix(s, ultimo), " /-"), ultimo
}

type extracaoSitio struct {
	Responde  bool   `json:"responde" jsonschema:"required,description=true se a mensagem informa onde fica ou como se chama o sítio; false se for pergunta, registro de atividade ou outro assunto"`
	Municipio string `json:"municipio,omitempty" jsonschema:"description=Nome do município, sem o estado. Vazio se não foi dito."`
	UF        string `json:"uf,omitempty" jsonschema:"description=Sigla do estado com duas letras. Vazio se não foi dito."`
	NomeSitio string `json:"nome_sitio,omitempty" jsonschema:"description=Nome da propriedade, com a palavra sítio, fazenda ou chácara se foi dita. Vazio se não foi dito."`
}

func promptSitio(c cadastroSitio) string {
	p := `Você lê a resposta de um produtor rural brasileiro no WhatsApp, digitada ou transcrita de áudio. O assistente perguntou em que município fica e como se chama o sítio.

Extraia só o que a mensagem diz. Nunca invente nem complete: campo não dito fica vazio. Não confunda o nome da pessoa com o do sítio.
Se a mensagem for pergunta, pedido, registro de plantio, colheita, compra ou venda, ou outro assunto, responde=false.`
	if c.Sitio != "" || c.Municipio != "" {
		p += fmt.Sprintf("\n\nJá anotado: município=%q, estado=%q, sítio=%q. A mensagem pode completar ou corrigir isso: devolva só o que ela traz de novo ou corrige.", c.Municipio, c.UF, c.Sitio)
	}
	return p
}

// ── Áreas ───────────────────────────────────────────────────────────────────

type areaInformada struct {
	Nome      string  `json:"nome" jsonschema:"required,description=Nome da área como o produtor a chama, sem o artigo. Ex.: Horta 1, Pomar, Estufa"`
	Tamanho   float64 `json:"tamanho,omitempty" jsonschema:"description=Só o número do tamanho, na medida que ele usou. Meio hectare é 0.5. Não converta. Zero se não foi dito."`
	Unidade   string  `json:"unidade,omitempty" jsonschema:"description=Medida do tamanho: m2, hectare, tarefa ou alqueire. Outra medida: escreva como ele disse. Vazio se não foi dita."`
	Canteiros int     `json:"canteiros,omitempty" jsonschema:"description=Quantidade de canteiros nessa área. Zero se não foi dita."`
}

type extracaoAreas struct {
	Responde bool            `json:"responde" jsonschema:"required,description=true se a mensagem descreve ou corrige áreas de plantio da propriedade; false se for pergunta, registro de atividade ou outro assunto"`
	Areas    []areaInformada `json:"areas,omitempty" jsonschema:"description=Uma entrada por área"`
}

func promptAreas(c cadastroSitio) string {
	p := `Você lê a resposta de um produtor rural brasileiro no WhatsApp, digitada ou transcrita de áudio. O assistente pediu as áreas de plantio da propriedade, o tamanho aproximado e quantos canteiros há em cada uma.

Regras:
- Uma entrada por área. "Duas hortas com 10 canteiros cada" são Horta 1 e Horta 2, com 10 canteiros cada.
- Se ele só disser quantas áreas tem, use os nomes Área 1, Área 2 e assim por diante.
- O tamanho de uma área não vale para as outras. Nunca invente tamanho nem canteiros.
- Não converta medidas. Só multiplique quando ele disser largura e comprimento: 20 por 50 metros são 1000 m2.
- Canteiro não é área: "horta com 10 canteiros" é uma área só.
- Se a mensagem for pergunta, registro de plantio, colheita, compra ou venda, ou outro assunto, responde=false.`
	if len(c.Areas) > 0 {
		p += "\n\nLista já anotada:\n"
		for _, a := range c.Areas {
			p += fmt.Sprintf("- nome=%q tamanho=%g unidade=%q canteiros=%d\n", a.Nome, a.Tamanho, a.Unidade, a.Canteiros)
		}
		p += "A mensagem pode corrigir ou completar essa lista. Devolva a lista inteira, já corrigida, mantendo o que ela não muda."
	}
	return p
}

func (f *fluxoSitioBR) interpretarAreas(ctx context.Context, c cadastroSitio, body string) (areas []areaInformada, outro bool, err error) {
	if strings.TrimSpace(body) == "" {
		return nil, false, nil
	}
	if strings.Contains(body, "?") {
		return nil, true, nil
	}
	if f.llm == nil {
		return nil, false, fmt.Errorf("sem IA para ler as áreas")
	}
	e, err := extrairEstruturado[extracaoAreas](ctx, f.llm, "areas_sitio", promptAreas(c), body)
	if err != nil {
		return nil, false, err
	}
	if !e.Responde {
		return nil, true, nil
	}
	vistos := map[string]int{}
	for i, a := range e.Areas {
		a.Nome = primeiraMaiuscula(a.Nome)
		if a.Nome == "" {
			a.Nome = fmt.Sprintf("Área %d", i+1)
		}
		chave := utils.Normalize(a.Nome)
		if vistos[chave]++; vistos[chave] > 1 {
			a.Nome = fmt.Sprintf("%s %d", a.Nome, vistos[chave])
		}
		a.Tamanho, a.Canteiros = math.Max(a.Tamanho, 0), max(a.Canteiros, 0)
		areas = append(areas, a)
	}
	return areas, false, nil
}

// problemaNasAreas devolve a pergunta a fazer quando a lista não dá para
// gravar, ou "".
func problemaNasAreas(areas []areaInformada, uf string) string {
	if len(areas) > maxAreasPorVez {
		return fmt.Sprintf("Consigo cadastrar até %d áreas de cada vez. Me diga as principais primeiro.", maxAreasPorVez)
	}
	for _, a := range areas {
		if a.Canteiros > maxCanteirosPorArea {
			return fmt.Sprintf("Entendi *%d canteiros* em *%s*, e consigo criar até %d por área. Quantos são?", a.Canteiros, a.Nome, maxCanteirosPorArea)
		}
		if _, ok := a.metrosQuadrados(uf); !ok {
			return fmt.Sprintf("Não sei converter o tamanho de *%s* (%s). Qual é o tamanho em *metros quadrados* ou *hectares*, mais ou menos?",
				a.Nome, strings.TrimSpace(formatarNumeroBR(a.Tamanho)+" "+a.Unidade))
		}
	}
	return ""
}

// metrosQuadrados converte o tamanho. Zero sem tamanho informado; ok=false
// quando a medida não é conhecida.
//
// Tarefa e alqueire mudam de região para região, e por isso o resumo mostra o
// valor convertido antes do SIM. Tarefa: 30 x 30 braças na Bahia e 25 x 25 nos
// outros estados. Alqueire: só onde há uma medida dominante; nos demais, o bot
// pede em hectares.
func (a areaInformada) metrosQuadrados(uf string) (m2 float64, ok bool) {
	if a.Tamanho == 0 {
		return 0, true
	}
	u := strings.ReplaceAll(utils.Normalize(a.Unidade), "²", "2")
	switch {
	case u == "m2" || strings.HasPrefix(u, "metro"):
		return a.Tamanho, true
	case u == "ha" || strings.HasPrefix(u, "hectar"):
		return a.Tamanho * 10000, true
	case strings.HasPrefix(u, "tarefa"):
		if uf == "BA" {
			return a.Tamanho * 4356, true
		}
		return a.Tamanho * 3025, true
	case strings.HasPrefix(u, "alqueire"):
		switch uf {
		case "SP", "PR", "SC", "RS", "MS":
			return a.Tamanho * 24200, true
		case "MG", "GO", "RJ", "DF":
			return a.Tamanho * 48400, true
		}
	}
	return 0, false
}

func (a areaInformada) descricao(uf string) string {
	var partes []string
	switch a.Canteiros {
	case 0:
	case 1:
		partes = append(partes, "1 canteiro")
	default:
		partes = append(partes, fmt.Sprintf("%d canteiros", a.Canteiros))
	}
	if a.Tamanho == 0 {
		partes = append(partes, "tamanho não informado")
	} else {
		m2, _ := a.metrosQuadrados(uf)
		tamanho := tamanhoBR(m2)
		if u := utils.Normalize(a.Unidade); strings.HasPrefix(u, "tarefa") || strings.HasPrefix(u, "alqueire") {
			nome := strings.TrimSuffix(u, "s")
			if a.Tamanho > 1 {
				nome += "s"
			}
			tamanho = fmt.Sprintf("%s %s (cerca de %s)", formatarNumeroBR(a.Tamanho), nome, tamanho)
		}
		partes = append(partes, tamanho)
	}
	return strings.Join(partes, ", ")
}

// tamanhoBR: até um décimo de hectare em m²; daí para cima, em hectares.
func tamanhoBR(m2 float64) string {
	if m2 < 1000 {
		return formatarNumeroBR(math.Round(m2)) + " m²"
	}
	ha := math.Round(m2/100) / 100
	nome := "hectares"
	if ha < 2 {
		nome = "hectare"
	}
	return formatarNumeroBR(ha) + " " + nome
}

// extrairEstruturado pede à IA os dados de uma mensagem no formato de T.
func extrairEstruturado[T any](ctx context.Context, llmClient LLMClient, nome, prompt, texto string) (T, error) {
	var vazio T
	raw, err := schema.Reflect[T]()
	if err != nil {
		return vazio, fmt.Errorf("schema: %w", err)
	}
	esquema, err := schema.ForOpenRouter(raw, nome)
	if err != nil {
		return vazio, fmt.Errorf("schema openrouter: %w", err)
	}
	resp, err := llmClient.GenerateContent(ctx, llm.ContentRequest{
		SystemInstruction: prompt,
		History:           []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: texto}},
		Schema:            esquema,
	})
	if err != nil {
		return vazio, fmt.Errorf("extração: %w", err)
	}
	dados, err := schema.DecodeAndValidate[T](resp.Texto)
	if err != nil {
		return vazio, fmt.Errorf("decode: %w", err)
	}
	return dados, nil
}
