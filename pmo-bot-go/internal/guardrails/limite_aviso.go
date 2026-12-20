package guardrails

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Fator para kg ou litro, a unidade do limite de manejo. Mudas, caixas e sacos
// ficam de fora: 6.000 mudas de alface é plantio comum.
var fatorKgL = map[string]float64{
	"kg": 1, "kgs": 1, "quilo": 1, "quilos": 1, "quilograma": 1, "quilogramas": 1,
	"l": 1, "lt": 1, "lts": 1, "litro": 1, "litros": 1,
	"t": 1000, "ton": 1000, "tons": 1000, "tonelada": 1000, "toneladas": 1000,
}

// AvisoLimite devolve o aviso de um registro acima do limite de segurança, ou ""
// se está dentro. Não recusa: quem decide é o produtor, no pedido de confirmação.
// O limite definido no painel (limites_seguranca) vale no lugar do padrão.
func (e *DeterministicEvaluator) AvisoLimite(ctx context.Context, evalCtx EvaluationContext, ferramenta string, args map[string]interface{}) string {
	if !strings.HasPrefix(strings.ToLower(ferramenta), "registrar") {
		return ""
	}
	valor := parseArgFloat(args, "valor_total", "valor")
	if valor <= 0 {
		valor = parseArgFloat(args, "quantidade", "quantidade_valor") * parseArgFloat(args, "valor_unitario")
	}
	unidade := strings.TrimSpace(parseArgString(args, "quantidade_unidade", "unidade", "dosagem_unidade"))
	quantidade := parseArgFloat(args, "quantidade_valor", "quantidade", "dosagem_valor")
	emKgL := quantidade * fatorKgL[strings.ToLower(strings.TrimSuffix(unidade, "."))]
	if valor <= 0 && emKgL <= 0 {
		return ""
	}

	limValor, limKgL := limitesPara(evalCtx.Telefone).Bloquear, DefaultLimiteManejo
	if e.Provider != nil && evalCtx.PropriedadeID > 0 {
		ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		if v, q, err := e.Provider.GetLimitesSeguranca(ctx, evalCtx.PropriedadeID, evalCtx.PmoID); err == nil {
			if v > 0 {
				limValor = v
			}
			if q > 0 {
				limKgL = q
			}
		}
	}

	moeda := utils.MoedaSimboloPara(evalCtx.Telefone)
	if valor > limValor {
		return fmt.Sprintf("⚠️ O valor de %s passa do limite de segurança de %s. Confira antes de confirmar.",
			formatarDinheiro(valor, moeda), formatarDinheiro(limValor, moeda))
	}
	if emKgL > limKgL {
		return fmt.Sprintf("⚠️ A quantidade de %s %s passa do limite de segurança de %s kg ou litros. Confira antes de confirmar.",
			formatarNumero(quantidade), unidade, formatarNumero(limKgL))
	}
	return ""
}
