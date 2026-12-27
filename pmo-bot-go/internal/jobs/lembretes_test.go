package jobs

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

type bancoFalso struct {
	vencidos  []supabase.Lembrete
	enviados  []string
	adiados   []string
	adiadoAte time.Time
	painel    []supabase.MessageInsert
}

func (b *bancoFalso) ReservarLembretes(context.Context) ([]supabase.Lembrete, error) {
	return b.vencidos, nil
}
func (b *bancoFalso) LembreteEnviado(_ context.Context, id string) error {
	b.enviados = append(b.enviados, id)
	return nil
}
func (b *bancoFalso) AdiarLembrete(_ context.Context, id string, ate time.Time) error {
	b.adiados, b.adiadoAte = append(b.adiados, id), ate
	return nil
}

func (b *bancoFalso) InsertMessage(_ context.Context, m supabase.MessageInsert) error {
	b.painel = append(b.painel, m)
	return nil
}

type canalFalso struct {
	ports.ChannelSender
	falharPara string
	textos     []string
}

func (c *canalFalso) Send(_ context.Context, e ports.OutboundEnvelope) error {
	if e.To == c.falharPara {
		return errors.New("WhatsApp fora")
	}
	c.textos = append(c.textos, e.Text)
	return nil
}

type histFalso struct{ linhas []string }

func (h *histFalso) AddMessage(_, _, texto string) { h.linhas = append(h.linhas, texto) }

func TestEnviarVencidos(t *testing.T) {
	agora := time.Date(2026, 12, 18, 10, 0, 30, 0, time.UTC)
	b := &bancoFalso{vencidos: []supabase.Lembrete{
		{ID: "falha", Telefone: "5511", Texto: "x", Quando: agora},
		{ID: "ok", Telefone: "5534999990000", Texto: "Aplicar calda", Quando: agora.Add(-30 * time.Second)},
		{ID: "atrasado", Telefone: "258851234567", Texto: "Irrigar", Quando: agora.Add(-2 * time.Hour)},
	}}
	c, h := &canalFalso{falharPara: "5511"}, &histFalso{}
	enviarVencidos(context.Background(), b, c, h, agora)

	if strings.Join(b.enviados, ",") != "ok,atrasado" || len(h.linhas) != 2 {
		t.Errorf("enviados %v, histórico %v", b.enviados, h.linhas)
	}
	if len(b.painel) != 2 || b.painel[0].Phone != "5534999990000" || b.painel[0].Content != c.textos[0] {
		t.Errorf("painel: %+v", b.painel)
	}
	if strings.Join(b.adiados, ",") != "falha" || !b.adiadoAte.Equal(agora.Add(esperaAposFalha)) {
		t.Errorf("adiados %v até %v", b.adiados, b.adiadoAte)
	}
	if strings.Contains(c.textos[0], "era para") {
		t.Errorf("no horário não é atraso: %q", c.textos[0])
	}
	// 08:00 UTC são 10:00 em Maputo.
	if !strings.Contains(c.textos[1], "era para 18/12 às 10:00") {
		t.Errorf("atrasado: %q", c.textos[1])
	}
}

// O aviso da cooperativa e o resumo de sábado não são lembretes: vão como estão.
func TestAvisoVaiSemMoldura(t *testing.T) {
	agora := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	if got := TextoLembrete(supabase.Lembrete{Tipo: "aviso", Texto: "📢 *Nova demanda*", Quando: agora.Add(-time.Hour)}, agora); got != "📢 *Nova demanda*" {
		t.Errorf("veio %q", got)
	}
}
