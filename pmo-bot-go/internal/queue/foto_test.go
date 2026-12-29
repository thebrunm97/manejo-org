package queue

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

type canalFoto struct {
	ports.ChannelSender
	foto []byte
	err  error
}

func (c canalFoto) DownloadMedia(context.Context, string, []byte) ([]byte, string, error) {
	return c.foto, "", c.err
}

type visaoFalsa struct {
	llm.LLMProvider
	texto, mime string
	err         error
}

func (v *visaoFalsa) DescribeImage(ctx context.Context, _ []byte, mime string) (string, string, error) {
	v.mime = mime
	llm.AnotarUso(ctx, 1120, 80)
	return v.texto, "modelo-x", v.err
}

func TestFotoViraTextoEAnotaOCusto(t *testing.T) {
	visao := &visaoFalsa{texto: "TIPO: NOTA\ntotal: R$ 470,00"}
	var modelo string
	var tokens int32
	w := NewMediaWorker(MediaWorkerConfig{WhatsApp: canalFoto{foto: []byte("x")}, LLM: visao,
		RegistrarFoto: func(_, m string, uso llm.UsoMetadados, _ time.Duration) { modelo, tokens = m, uso.TotalTokens }})
	texto, _, err := w.processMedia(context.Background(), &Job{RawPayload: ports.IncomingEnvelope{IsImage: true, Body: "comprei hoje"}})
	escrito, leituras := ports.SepararFotos(texto)
	if err != nil || escrito != "comprei hoje" || len(leituras) != 1 || leituras[0] != visao.texto {
		t.Errorf("texto=%q err=%v", texto, err)
	}
	if visao.mime != "image/jpeg" || modelo != "modelo-x" || tokens != 1200 {
		t.Errorf("mime=%q modelo=%q tokens=%d", visao.mime, modelo, tokens)
	}
}

// A legenda só segue sozinha na última tentativa: antes disso a foto ainda pode abrir.
func TestFotoQueNaoAbre(t *testing.T) {
	casos := map[string]MediaWorkerConfig{
		"image_download_failed":    {WhatsApp: canalFoto{err: errors.New("403")}, LLM: &visaoFalsa{}},
		"image_description_failed": {WhatsApp: canalFoto{foto: []byte("x")}, LLM: &visaoFalsa{err: errors.New("503")}},
	}
	for prefixo, cfg := range casos {
		w := NewMediaWorker(cfg)
		for _, c := range []struct {
			tentativa int
			legenda   string
			passa     bool
		}{{0, "nota", false}, {MaxRetryAttempts - 1, "nota", true}, {MaxRetryAttempts - 1, "", false}} {
			texto, _, err := w.processMedia(context.Background(), &Job{AttemptCount: c.tentativa, RawPayload: ports.IncomingEnvelope{IsImage: true, Body: c.legenda}})
			if c.passa && (err != nil || !strings.Contains(texto, "TIPO: ILEGIVEL") || !strings.HasSuffix(texto, "nota")) {
				t.Errorf("%s: texto=%q err=%v", prefixo, texto, err)
			}
			if !c.passa && (err == nil || !strings.HasPrefix(err.Error(), prefixo)) {
				t.Errorf("%s tentativa %d legenda %q: err=%v", prefixo, c.tentativa, c.legenda, err)
			}
		}
	}
}

// Duas fotos mandadas juntas, a segunda lida depois da janela: um turno só. Em
// dois, o segundo cancelaria a confirmação pedida pelo primeiro.
func TestAlbumViraUmTurno(t *testing.T) {
	m := novaFilaFake(t)
	m.SetBufferConfig(200*time.Millisecond, 400*time.Millisecond)
	var jobs []*Job
	for _, id := range []string{"1", "2"} {
		if err := m.Enqueue(context.Background(), ports.IncomingEnvelope{ID: id, From: "5534900000000@s.whatsapp.net", IsImage: true}); err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		job, err := m.Claim(context.Background(), "mw")
		if err != nil || job == nil {
			t.Fatalf("job=%v err=%v", job, err)
		}
		jobs = append(jobs, job)
	}
	ler := func(j *Job, tipo string) {
		if err := m.MarkAIPending(context.Background(), j, ports.TextoDaFoto("TIPO: "+tipo+" 1 2 3 4 5 6", ""), false); err != nil {
			t.Fatal(err)
		}
	}
	ler(jobs[0], "NOTA")
	time.Sleep(600 * time.Millisecond)
	ler(jobs[1], "INSUMO")
	texto, _ := esperarIA(t, m, 2*time.Second)
	if _, leituras := ports.SepararFotos(texto); len(leituras) != 2 {
		t.Errorf("fotos no turno: %d (%q)", len(leituras), texto)
	}
}
