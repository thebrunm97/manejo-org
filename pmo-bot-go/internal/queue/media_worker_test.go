package queue

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

func TestMediaWorker_ProcessAudio_WrongMediaType(t *testing.T) {
	worker := NewMediaWorker(MediaWorkerConfig{})

	// Simulate a job that is NOT audio, NOT image, but has empty body (e.g. video, document)
	job := &Job{
		ID: "job-1",
		RawPayload: ports.IncomingEnvelope{
			IsAudio: false,
			IsImage: false,
			Body:    "", // Empty body for a media message
		},
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	// If we call processMedia directly
	_, _, err := worker.processMedia(ctx, job)

	if err == nil {
		t.Fatal("expected error for unsupported media type, got nil")
	}

	// It should return ErrUnsupportedMediaType or something similar.
	// We'll map "text message with empty body" or create a specific error.
	if err.Error() != "unsupported media type" {
		// In the current implementation it returns "text message with empty body".
		// We'll need to modify the implementation to return ErrUnsupportedMediaType
		// Let's assert against the new expected error.
		t.Errorf("expected 'unsupported media type', got %v", err)
	}
}

func TestAvisoFalhaMidia(t *testing.T) {
	casos := []struct {
		nome string
		err  error
		quer string
	}{
		{"download do áudio", fmt.Errorf("audio download failed: %w", errors.New("status 500")), AvisoAudioNaoBaixou},
		{"transcrição vazia", errors.New("audio_transcription_empty"), AvisoAudioNaoEntendido},
		{"groq fora do ar", fmt.Errorf("audio_transcription_failed: %w", errors.New("429")), AvisoAudioFalhaTecnica},
		{"imagem não baixou", fmt.Errorf("image_download_failed: %w", errors.New("x")), AvisoImagemFalhou},
		{"imagem não descrita", fmt.Errorf("image_description_failed: %w", errors.New("x")), AvisoImagemFalhou},
		{"tipo não suportado", ErrUnsupportedMediaType, AvisoTipoNaoSuportado},
		{"erro desconhecido", errors.New("qualquer coisa"), AvisoAudioFalhaTecnica},
	}
	for _, c := range casos {
		if obtido := avisoFalhaMidia(c.err); obtido != c.quer {
			t.Errorf("%s: aviso = %q, queria %q", c.nome, obtido, c.quer)
		}
	}
}
