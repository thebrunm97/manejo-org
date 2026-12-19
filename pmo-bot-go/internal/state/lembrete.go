package state

import (
	"context"
	"log"
	"regexp"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/jobs"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// "não me lembro quanto colhi" fica de fora de propósito: é pergunta, não pedido.
var rePedeLembrete = regexp.MustCompile(`\b(me|nos) (lembr|avis|record)(a|e|ar|em|am)\b|\b(lembr|avis|record)(a|e|ar|em|am)-(me|nos)\b|\blembretes?\b`)

// pedeLembrete diz se a mensagem trata de um aviso futuro (criar, ver ou cancelar).
func pedeLembrete(texto string) bool {
	return rePedeLembrete.MatchString(utils.Normalize(texto))
}

// janelaLembreteRecente: até quando um "já fiz" ainda pode ser resposta ao aviso.
const janelaLembreteRecente = 24 * time.Hour

// reRespostaAoAviso: o começo de quem responde a um aviso ("já fiz", "ainda não",
// "depois eu vejo"). Com qualquer outra mensagem, a IA lia o aviso velho como
// pedido e tentava agendar de novo enquanto o produtor registrava uma colheita.
var reRespostaAoAviso = regexp.MustCompile(`^\W*(sim|nao|ok|okay|certo|beleza|blz|ja|fiz|feito|feita|pronto|prontinho|terminei|acabei|conclui|consegui|esqueci|ainda nao|depois|mais tarde|amanha (eu )?(faco|vejo|termino)|obrigad[oa])\b`)

// relembrarAviso põe de volta na conversa o último lembrete enviado. A memória
// dura 45 min e some quando o bot reinicia, mas o produtor avisado às 7h costuma
// responder "já fiz" horas depois. Só age com a conversa vazia e com uma mensagem que pareça resposta.
func relembrarAviso(ctx context.Context, sb *supabase.Client, hist *history.Manager, phone, userID, texto string) {
	if sb == nil || !reRespostaAoAviso.MatchString(utils.Normalize(texto)) || hist == nil || len(hist.GetHistory(phone)) > 0 {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	l, err := sb.UltimoLembreteEnviado(ctx, userID, time.Now().Add(-janelaLembreteRecente))
	if err != nil {
		log.Printf("⚠️ [FSM] Falha ao buscar o último lembrete enviado: %v", err)
		return
	}
	if l != nil {
		hist.AddMessage(phone, "assistant", jobs.TextoLembrete(*l, l.EnviadoEm))
	}
}
