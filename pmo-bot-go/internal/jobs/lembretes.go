package jobs

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// BancoLembretes é o que o envio precisa do Supabase.
type BancoLembretes interface {
	ReservarLembretes(ctx context.Context) ([]supabase.Lembrete, error)
	LembreteEnviado(ctx context.Context, id string) error
	AdiarLembrete(ctx context.Context, id string, ate time.Time) error
	InsertMessage(ctx context.Context, msg supabase.MessageInsert) error
}

// Historico guarda o lembrete na conversa, para a IA entender um "já fiz".
type Historico interface {
	AddMessage(conversationID, role, content string)
}

const esperaAposFalha = 10 * time.Minute

// EnviarLembretes verifica a cada minuto os lembretes vencidos até ctx acabar.
func EnviarLembretes(ctx context.Context, banco BancoLembretes, canal ports.ChannelSender, hist Historico) {
	log.Println("⏰ [Lembretes] Envio iniciado (verificação a cada minuto)")
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		enviarVencidos(ctx, banco, canal, hist, time.Now())
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func enviarVencidos(ctx context.Context, banco BancoLembretes, canal ports.ChannelSender, hist Historico, agora time.Time) {
	// Um pânico aqui derrubaria o bot inteiro, não só os lembretes.
	defer func() {
		if r := recover(); r != nil {
			log.Printf("🔥 [Lembretes] Pânico recuperado: %v", r)
		}
	}()

	vencidos, err := banco.ReservarLembretes(ctx)
	if err != nil {
		if ctx.Err() == nil {
			log.Printf("⚠️ [Lembretes] Falha ao buscar os vencidos: %v", err)
		}
		return
	}
	for _, l := range vencidos {
		texto := TextoLembrete(l, agora)
		// Sem o ctx de parada: um deploy no meio do envio deixaria o lembrete
		// enviado sem a marcação, e ele sairia de novo.
		c, cancelar := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		if err := canal.Send(c, ports.OutboundEnvelope{To: l.Telefone, Type: ports.OutboundTypeText, Text: texto}); err != nil {
			log.Printf("⚠️ [Lembretes] %s não enviado, nova tentativa em %s: %v", l.ID, esperaAposFalha, err)
			if err := banco.AdiarLembrete(c, l.ID, agora.Add(esperaAposFalha)); err != nil {
				log.Printf("⚠️ [Lembretes] Falha ao adiar %s: %v", l.ID, err)
			}
		} else {
			log.Printf("⏰ [Lembretes] %s enviado", l.ID)
			if err := banco.LembreteEnviado(c, l.ID); err != nil {
				log.Printf("⚠️ [Lembretes] %s enviado, mas não marcado (pode repetir em 10 min): %v", l.ID, err)
			}
			if hist != nil {
				hist.AddMessage(l.Telefone, "assistant", texto)
			}
			// O painel de conversas lê a tabela messages, não a memória do bot.
			if err := banco.InsertMessage(c, supabase.MessageInsert{Phone: l.Telefone, Content: texto, Role: "assistant"}); err != nil {
				log.Printf("⚠️ [Lembretes] %s enviado, mas fora do histórico do painel: %v", l.ID, err)
			}
		}
		cancelar()
	}
}

// TextoLembrete monta o aviso como o produtor o recebe em agora.
func TextoLembrete(l supabase.Lembrete, agora time.Time) string {
	if l.Tipo == "aviso" || l.Tipo == "resumo" {
		return l.Texto
	}
	atraso := ""
	if agora.Sub(l.Quando) > 30*time.Minute {
		atraso = fmt.Sprintf(" (era para %s)", l.Quando.In(utils.FusoDoTelefone(l.Telefone)).Format("02/01 às 15:04"))
	}
	fim := "Quando fizer, me conte que eu registro no caderno."
	if utils.EhMocambique(l.Telefone) {
		fim = "Quando fizer, conte-me que eu registo no caderno."
	}
	return fmt.Sprintf("⏰ *Lembrete*%s: %s\n\n%s", atraso, l.Texto, fim)
}
