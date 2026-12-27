package jobs

import (
	"context"
	"errors"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

type bancoResumos struct {
	pendentes []supabase.ResumoAPreparar
	fila      map[string]string
}

func (b *bancoResumos) ResumosAPreparar(context.Context) ([]supabase.ResumoAPreparar, error) {
	return b.pendentes, nil
}
func (b *bancoResumos) AgendarResumo(_ context.Context, r supabase.ResumoAPreparar, texto string) error {
	b.fila[r.UserID] = texto
	return nil
}

func TestFalhaDeUmNaoImpedeOsOutros(t *testing.T) {
	b := &bancoResumos{pendentes: []supabase.ResumoAPreparar{{UserID: "a"}, {UserID: "b"}}, fila: map[string]string{}}
	prepararResumos(context.Background(), b, func(_ context.Context, p supabase.ResumoAPreparar) (string, error) {
		if p.UserID == "a" {
			return "", errors.New("fora do ar")
		}
		return "resumo", nil
	})
	if len(b.fila) != 1 || b.fila["b"] != "resumo" {
		t.Errorf("fila: %v", b.fila)
	}
}
