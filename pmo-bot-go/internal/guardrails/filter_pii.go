package guardrails

import (
	"context"
	"regexp"
	"strings"
	"unicode"
)

// PIIScrubber is Layer-1 of the input pipeline.
// It detects and redacts Personally Identifiable Information (PII) from
// user input before it reaches the LLM. It never BLOCKS — it only redacts.
//
// Patterns covered (Brazilian context):
//   - CPF:      XXX.XXX.XXX-XX or XXXXXXXXXXX (11 digits)
//   - CNPJ:     XX.XXX.XXX/XXXX-XX or XXXXXXXXXXXXXX (14 digits)
//   - Phone:    +55 (XX) XXXXX-XXXX and variations
//   - E-mail:   standard RFC 5322 pattern
//   - Telefone de Moçambique (+258 84 123 4567), CEP e endereço com número
//
// Design rationale: redacting instead of blocking keeps the system available
// for legitimate queries that accidentally include PII (e.g. producer quotes a
// CPF while asking a question). The redacted text is what reaches the LLM.
type PIIScrubber struct{}

// piiRule pairs a compiled pattern with its policy rule name, replacement and an optional validator.
type piiRule struct {
	name        string
	re          *regexp.Regexp
	replacement string
	validator   func(string) bool
	// depois olha o que vem logo após o trecho; false deixa o trecho como está.
	depois func(resto string) bool
}

// aplicar troca os trechos válidos e devolve quais eram.
func (r piiRule) aplicar(s string) (string, []string) {
	var b strings.Builder
	var achados []string
	fim := 0
	for _, loc := range r.re.FindAllStringIndex(s, -1) {
		m := s[loc[0]:loc[1]]
		if (r.validator != nil && !r.validator(m)) || (r.depois != nil && !r.depois(s[loc[1]:])) {
			continue
		}
		achados = append(achados, m)
		b.WriteString(s[fim:loc[0]])
		b.WriteString(r.replacement)
		fim = loc[1]
	}
	b.WriteString(s[fim:])
	return b.String(), achados
}

var (
	rePalavraDepois = regexp.MustCompile(`^\s+([\p{L}\d]+)`)
	reNumeroSegue   = regexp.MustCompile(`^(?:[.,/x-]\d|\s*%)`)
	// O que costuma vir depois do número de um endereço, em minúscula.
	reSegueEndereco = regexp.MustCompile(`^(?:e|em|na|no|perto|bairro|centro|casa|apto|apartamento|bloco|fundos|lote|quadra|cep)$`)
	reUnidade       = regexp.MustCompile(`(?i)^(?:kg|kgs|g|l|t|ml|ha|m|m2|mudas?|pés?|pes|quilos?|litros?|caixas?|sacos?|maços?|plantas?|covas|canteiros?|bandejas?|dúzias?|unidades?)$`)
)

// numeroDeEndereco separa "Rua das Flores, 123, Centro" de "plantei na Rua A,
// 20 mudas": as ruas do canteiro têm nome, e esconder o número apagaria a
// quantidade do registro. Na dúvida (palavra minúscula fora da lista), fica.
func numeroDeEndereco(resto string) bool {
	if reNumeroSegue.MatchString(resto) {
		return false
	}
	m := rePalavraDepois.FindStringSubmatch(resto)
	if m == nil {
		return true
	}
	if reUnidade.MatchString(m[1]) {
		return false
	}
	return unicode.IsUpper([]rune(m[1])[0]) || reSegueEndereco.MatchString(m[1])
}

// cleanDigits removes all non-numeric characters from a string
func cleanDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func isValidCPF(cpf string) bool {
	cpf = cleanDigits(cpf)
	if len(cpf) != 11 {
		return false
	}
	// Check for all identical digits (e.g. 111.111.111-11)
	allSame := true
	for i := 1; i < len(cpf); i++ {
		if cpf[i] != cpf[0] {
			allSame = false
			break
		}
	}
	if allSame {
		return false
	}

	calculateDigit := func(cpf string, factor int) int {
		sum := 0
		for _, r := range cpf {
			sum += int(r-'0') * factor
			factor--
		}
		remainder := sum % 11
		if remainder < 2 {
			return 0
		}
		return 11 - remainder
	}

	d1 := calculateDigit(cpf[:9], 10)
	d2 := calculateDigit(cpf[:9]+string(rune(d1+'0')), 11)

	return cpf[9]-'0' == byte(d1) && cpf[10]-'0' == byte(d2)
}

// naoEhSafra: "safra 2025-2026" tem o formato de um telefone fixo sem DDD.
func naoEhSafra(s string) bool {
	d := cleanDigits(s)
	ano := func(a string) bool { return a[:2] == "19" || a[:2] == "20" }
	return len(d) != 8 || !ano(d[:4]) || !ano(d[4:])
}

func isValidCNPJ(cnpj string) bool {
	cnpj = cleanDigits(cnpj)
	if len(cnpj) != 14 {
		return false
	}

	allSame := true
	for i := 1; i < len(cnpj); i++ {
		if cnpj[i] != cnpj[0] {
			allSame = false
			break
		}
	}
	if allSame {
		return false
	}

	calculateDigit := func(cnpj string, weights []int) int {
		sum := 0
		for i, w := range weights {
			sum += int(cnpj[i]-'0') * w
		}
		remainder := sum % 11
		if remainder < 2 {
			return 0
		}
		return 11 - remainder
	}

	w1 := []int{5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2}
	d1 := calculateDigit(cnpj[:12], w1)

	w2 := []int{6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2}
	d2 := calculateDigit(cnpj[:12]+string(rune(d1+'0')), w2)

	return cnpj[12]-'0' == byte(d1) && cnpj[13]-'0' == byte(d2)
}

// EnderecoOculto fica no lugar do endereço. O cadastro do sítio o descarta, para
// não virar o nome da propriedade.
const EnderecoOculto = "[Endereço ocultado]"

// piiRules is compiled once at package init for zero allocation per call.
// CPF/CNPJ patterns use submatch groups to handle both plain-digit and
// formatted variants next to letters (e.g. "CPF123.456.789-00").
var piiRules = []piiRule{
	{
		// CPF: 11 digits, optionally formatted as NNN.NNN.NNN-NN
		// Accepts: adjacent to letters OR surrounded by digits boundary.
		name:        "pii_cpf",
		re:          regexp.MustCompile(`\d{3}\.?\d{3}\.?\d{3}-?\d{2}`),
		replacement: "[CPF ocultado]",
		validator:   isValidCPF,
	},
	{
		// CNPJ: 14 digits, optionally formatted
		name:        "pii_cnpj",
		re:          regexp.MustCompile(`\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}`),
		replacement: "[CNPJ ocultado]",
		validator:   isValidCNPJ,
	},
	{
		// Exige nome próprio em maiúscula e, antes do número, vírgula ou "nº";
		// sem eles, só com 3 dígitos ou mais. "a rua do café, 3 horas" e
		// "plantei na Rua Nova 2" são do canteiro (ver numeroDeEndereco).
		name:        "pii_endereco",
		re:          regexp.MustCompile(`\b(?:[Rr]ua|[Aa]venida|[Aa]v\.|[Tt]ravessa|[Aa]lameda|[Rr]odovia)\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}.]*(?:\s+[\p{L}.]+){0,5}(?:\s*(?:,\s*(?:[Nn](?:º|°|o\.?|\.|úmero)\s*)?|\s[Nn](?:º|°|o\.|\.|úmero)\s*)(?:\d{1,2}\.\d{3}|\d{1,5})\b|\s+\d{3,5}\b)`),
		replacement: EnderecoOculto,
		depois:      numeroDeEndereco,
	},
	{
		// Só com "CEP" escrito: 12345-678 também pode ser número de lote.
		name:        "pii_cep",
		re:          regexp.MustCompile(`(?i)\bcep:?\s*(?:é\s*)?\d{2}\.?\d{3}-?\d{3}\b`),
		replacement: EnderecoOculto,
	},
	{
		// Celular de Moçambique: 84 123 4567, +258841234567.
		name:        "pii_phone_mz",
		re:          regexp.MustCompile(`(?:\+258[\s.-]?|\b258[\s.-]?|\b)8[2-7][\s.-]?\d{3}[\s.-]?\d{4}\b`),
		replacement: "[Telefone ocultado]",
	},
	{
		// Celular do Brasil com espaço no meio: 34 99999 8888, 34 9 9999 8888.
		// O espaço só vale com DDD e o 9, para "1000 2000" continuar quantidade.
		name:        "pii_phone_espaco",
		re:          regexp.MustCompile(`(?:\+?55\s?|\b|\()\(?\d{2}\)?\s?9\s?\d{4}[\s.-]?\d{4}\b`),
		replacement: "[Telefone ocultado]",
	},
	{
		// Phone: +55 11 99999-9999, (11) 9999-9999, 11999999999, etc.
		// DDD digitado junto com o número (11999998888) exige consumir o DDD
		// como parte do match, por isso a âncora fica ANTES do DDD opcional
		// (nunca no meio) e aceita o "(" quando o DDD vem entre parênteses.
		// Cobre também lotes/CNPJ longos: o padrão só casa um trecho se o final
		// bater em limite de palavra, então sequências longas inválidas como
		// CPF/CNPJ não são tocadas aqui.
		name:        "pii_phone",
		re:          regexp.MustCompile(`(?:\+?55\s?|\b|\()(?:\(?\d{2}\)?\s?)?\d{4,5}-?\d{4}\b`),
		replacement: "[Telefone ocultado]",
		validator:   naoEhSafra,
	},
	{
		name:        "pii_email",
		re:          regexp.MustCompile(`\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b`),
		replacement: "[Email ocultado]",
	},
}

// Name implements InputFilter.
func (PIIScrubber) Name() string { return "pii_scrubber" }

// Run implements InputFilter.
// Always returns Blocked=false. PII detections are only redacted, never blocked.
func (PIIScrubber) Run(_ context.Context, input string) FilterVerdict {
	redacted := input
	var violations []ViolationDetail
	totalRisk := 0.0

	for _, rule := range piiRules {
		novo, achados := rule.aplicar(redacted)
		redacted = novo
		for _, m := range achados {
			// Safely truncate the match for audit logs (never log full PII)
			display := m
			if len([]rune(display)) > 6 {
				display = string([]rune(display)[:3]) + "***"
			}
			violations = append(violations, ViolationDetail{
				Rule:       rule.name,
				Severity:   "medium",
				Match:      display,
				Confidence: 1.0,
			})
		}
		totalRisk += 0.1 * float64(len(achados))
	}

	return FilterVerdict{
		Blocked:    false, // PII scrubber never blocks
		Redacted:   redacted,
		RiskScore:  minFloat(totalRisk, 0.5), // Cap at 0.5 — not a blocking threat
		Violations: violations,
	}
}

// HasPII reports whether the input contains any recognized PII pattern.
// Exported for use in tests and pre-flight checks.
func HasPII(input string) bool {
	for _, rule := range piiRules {
		if _, achados := rule.aplicar(input); len(achados) > 0 {
			return true
		}
	}
	return false
}

// RedactPII returns input with all PII replaced by placeholders.
// Stateless helper for use outside the pipeline context.
func RedactPII(input string) string {
	out := input
	for _, rule := range piiRules {
		out, _ = rule.aplicar(out)
	}
	return out
}

// ─── Ensure interface compliance at compile time ──────────────────────────────

var _ InputFilter = PIIScrubber{}

// ─── Package-level helpers ────────────────────────────────────────────────────

// containsFold reports whether s contains substr (case-insensitive).
func containsFold(s, substr string) bool {
	return strings.Contains(strings.ToUpper(s), strings.ToUpper(substr))
}
