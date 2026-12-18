package state

import (
	"regexp"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// "não me lembro quanto colhi" fica de fora de propósito: é pergunta, não pedido.
var rePedeLembrete = regexp.MustCompile(`\b(me|nos) (lembr|avis|record)(a|e|ar|em|am)\b|\b(lembr|avis|record)(a|e|ar|em|am)-(me|nos)\b|\blembretes?\b`)

// pedeLembrete diz se a mensagem trata de um aviso futuro (criar, ver ou cancelar).
func pedeLembrete(texto string) bool {
	return rePedeLembrete.MatchString(utils.Normalize(texto))
}
