package jobs

import (
	"context"
	"log"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// BancoResumos é o que o resumo semanal precisa do Supabase.
type BancoResumos interface {
	ResumosAPreparar(ctx context.Context) ([]supabase.ResumoAPreparar, error)
	AgendarResumo(ctx context.Context, r supabase.ResumoAPreparar, texto string) error
}

// PrepararResumos põe na fila dos lembretes o resumo de quem pediu, aos sábados
// de manhã. Quem envia, tenta de novo e guarda no histórico é EnviarLembretes.
func PrepararResumos(ctx context.Context, banco BancoResumos, montar func(context.Context, supabase.ResumoAPreparar) (string, error)) {
	log.Println("📋 [Resumo] Preparação iniciada (verificação a cada 10 minutos)")
	ticker := time.NewTicker(10 * time.Minute)
	defer ticker.Stop()
	for {
		prepararResumos(ctx, banco, montar)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func prepararResumos(ctx context.Context, banco BancoResumos, montar func(context.Context, supabase.ResumoAPreparar) (string, error)) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("🔥 [Resumo] Pânico recuperado: %v", r)
		}
	}()
	pendentes, err := banco.ResumosAPreparar(ctx)
	if err != nil {
		if ctx.Err() == nil {
			log.Printf("⚠️ [Resumo] Falha ao buscar quem recebe: %v", err)
		}
		return
	}
	for _, p := range pendentes {
		texto, err := montar(ctx, p)
		if err == nil {
			err = banco.AgendarResumo(ctx, p, texto)
		}
		if err != nil { // tenta de novo na próxima verificação
			log.Printf("⚠️ [Resumo] %s não preparado: %v", p.UserID, err)
		}
	}
}
