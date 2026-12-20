package jobs

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

type convitesFalsos struct{ devolvidos []string }

func (b *convitesFalsos) ReservarConvites(context.Context, string) ([]supabase.Convite, error) {
	return []supabase.Convite{{ID: "a"}, {ID: "sem-whatsapp"}, {ID: "c"}}, nil
}
func (b *convitesFalsos) ConviteNaoEnviado(ctx context.Context, id string) error {
	b.devolvidos = append(b.devolvidos, id)
	return ctx.Err()
}

// O que falha volta para a fila, mesmo com o bot parando, e não trava os outros.
func TestEnviarConvites(t *testing.T) {
	ctx, parar := context.WithCancel(context.Background())
	parar()
	b, enviados := &convitesFalsos{}, []string{}
	enviarConvites(ctx, b, func(c supabase.Convite) error {
		if c.ID == "sem-whatsapp" {
			return errors.New("número não existe")
		}
		enviados = append(enviados, c.ID)
		return nil
	})
	if strings.Join(enviados, ",") != "a,c" || strings.Join(b.devolvidos, ",") != "sem-whatsapp" {
		t.Errorf("enviados %v, devolvidos %v", enviados, b.devolvidos)
	}
}
