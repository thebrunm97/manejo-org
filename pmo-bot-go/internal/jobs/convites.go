package jobs

import (
	"context"
	"log"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// BancoConvites é o que o envio de convites precisa do Supabase.
type BancoConvites interface {
	ReservarConvites(ctx context.Context, id string) ([]supabase.Convite, error)
	ConviteNaoEnviado(ctx context.Context, id string) error
}

// EnviarConvites manda a cada minuto os convites de ajudantes (ADR-012) que
// chegaram à hora. Roda separado dos lembretes: cada convite leva áudio, e a
// síntese atrasaria quem espera um lembrete.
func EnviarConvites(ctx context.Context, banco BancoConvites, enviar func(supabase.Convite) error) {
	log.Println("🤝 [Convites] Envio iniciado (verificação a cada minuto)")
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		enviarConvites(ctx, banco, enviar)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func enviarConvites(ctx context.Context, banco BancoConvites, enviar func(supabase.Convite) error) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("🔥 [Convites] Pânico recuperado: %v", r)
		}
	}()
	convites, err := banco.ReservarConvites(ctx, "")
	if err != nil {
		if ctx.Err() == nil {
			log.Printf("⚠️ [Convites] Falha ao buscar: %v", err)
		}
		return
	}
	for _, c := range convites {
		if err := enviar(c); err != nil {
			log.Printf("⚠️ [Convites] %s não enviado: %v", c.ID, err)
			// Sem o ctx de parada: perder esta marcação deixaria o convite
			// como enviado sem ter saído.
			cx, cancelar := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
			if err := banco.ConviteNaoEnviado(cx, c.ID); err != nil {
				log.Printf("⚠️ [Convites] %s ficou marcado como enviado: %v", c.ID, err)
			}
			cancelar()
			continue
		}
		log.Printf("🤝 [Convites] %s enviado", c.ID)
	}
}
