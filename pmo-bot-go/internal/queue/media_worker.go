package queue

// media_worker.go — Camada 3 do Harness de Produção.
//
// O Media Worker é responsável EXCLUSIVAMENTE por:
//   1. Reivindicar jobs "pending" da fila PostgreSQL (SKIP LOCKED)
//   2. Download de mídia (áudio/imagem) do WhatsApp via Evolution API
//   3. Transcrição de áudio via Groq Whisper
//   4. Descrição de imagem via Gemini
//   5. Escrever o texto limpo de volta no job (body_text) → avançar para "ai_pending"
//
// REGRA CRÍTICA: A IA nunca recebe mídia raw. Apenas texto já processado aqui.
// Isso isola completamente a latência de I/O de mídia do loop de raciocínio da IA.

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/groq"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

// MediaWorkerConfig contém as dependências do Media Worker.
// AudioArchiver arquiva a gravação bruta no Cofre de Auditoria Efêmero.
//
// Recebe o TELEFONE, e não o profile_id, de propósito: resolver um no outro
// exigiria dar ao worker de mídia um cliente de banco e conhecimento sobre
// perfis, coisas que ele não tem e não precisa ter. A implementação faz a
// resolução e chama domain.SaveAudioToEphemeralVault.
//
// Um valor nil é contrato válido e significa "cofre desativado" — o áudio segue
// sendo transcrito e descartado normalmente.
type AudioArchiver interface {
	ArchiveAudio(ctx context.Context, phone string, audio []byte, intent string) error
}

type MediaWorkerConfig struct {
	Queue        *Manager
	WhatsApp     ports.ChannelSender
	Groq         *groq.Client
	LLM          llm.LLMProvider
	PollInterval time.Duration // Default: 500ms

	// AudioVault guarda a gravação por 90 dias para não-repúdio (DT-42).
	// Opcional: nil desativa o arquivamento sem afetar o resto do fluxo.
	AudioVault AudioArchiver

	// RegistrarFoto anota o custo de cada foto lida. Opcional.
	RegistrarFoto func(from, modelo string, uso llm.UsoMetadados, duracao time.Duration)
}

// MediaWorker processa a camada de mídia (download + transcrição).
// Cada instância roda em sua própria goroutine via Harness.Run().
type MediaWorker struct {
	cfg MediaWorkerConfig
}

// NewMediaWorker cria um novo worker de mídia.
func NewMediaWorker(cfg MediaWorkerConfig) *MediaWorker {
	if cfg.PollInterval == 0 {
		cfg.PollInterval = 500 * time.Millisecond
	}
	return &MediaWorker{cfg: cfg}
}

// Run é o loop principal do worker. Roda até que o contexto seja cancelado (graceful shutdown).
func (w *MediaWorker) Run(ctx context.Context, workerID string) {
	log.Printf("▶️  [MediaWorker-%s] Iniciado", workerID)
	defer log.Printf("⏹️  [MediaWorker-%s] Encerrado graciosamente", workerID)

	idleCount := 0
	for {
		select {
		case <-ctx.Done():
			return
		default:
			jobFound, err := w.tick(ctx, workerID)
			if err != nil {
				// Erros de claim são transitórios (ex: rede). Não deve parar o worker.
				log.Printf("⚠️  [MediaWorker-%s] Erro de tick: %v", workerID, err)
			}

			var waitTime time.Duration
			if jobFound {
				idleCount = 0
				waitTime = w.cfg.PollInterval
			} else {
				idleCount++
				// Backoff: 1s, 2s, 3s, 4s, até 5s
				waitSec := idleCount
				if waitSec > 5 {
					waitSec = 5
				}
				waitTime = time.Duration(waitSec) * time.Second
			}

			// Aguarda antes do próximo poll para não sobrecarregar o banco.
			select {
			case <-ctx.Done():
				return
			case <-time.After(waitTime):
			case <-w.cfg.Queue.temMidia:
				idleCount = 0
			}
		}
	}
}

// tick tenta reivindicar e processar um único job. É thread-safe por design
// (SKIP LOCKED garante que workers concorrentes não pegam o mesmo job).
func (w *MediaWorker) tick(ctx context.Context, workerID string) (bool, error) {
	job, err := w.cfg.Queue.Claim(ctx, workerID)
	if err != nil {
		return false, fmt.Errorf("claim error: %w", err)
	}
	if job == nil {
		return false, nil // Fila vazia — aguarda próximo poll
	}

	log.Printf("🎬 [MediaWorker-%s] Processando job %s (msg=%s, from=%s, attempt=%d/%d)",
		workerID, job.ID, job.MsgID, job.FromPhone, job.AttemptCount+1, job.MaxAttempts)

	start := time.Now()
	bodyText, respondAudio, processErr := w.processMedia(ctx, job)

	if processErr != nil {
		log.Printf("❌ [MediaWorker-%s] Falha no job %s: %v", workerID, job.ID, processErr)
		_ = w.cfg.Queue.MarkFailed(ctx, job.ID, processErr.Error(), job.AttemptCount)

		// Na ULTIMA tentativa o job vira dead letter e ninguem mais o processa.
		// Sem este aviso o produtor manda um audio e recebe SILENCIO — nao sabe
		// se o bot esta lento, se caiu, ou se o registro foi feito. Medido em
		// producao: 6 jobs de audio morreram assim, todos por 500 do Evolution
		// ao baixar a midia (que ja retentou 3 vezes; o problema nao e
		// transitorio, e a midia deixou de estar disponivel).
		//
		// Avisar transforma silencio em algo que o produtor pode resolver:
		// reenviar ou escrever. O texto e deliberadamente sem jargao — "erro
		// 500" nao significa nada para quem esta no campo.
		if IsDeadLetter(job.AttemptCount+1) && w.cfg.WhatsApp != nil {
			aviso := avisoFalhaMidia(processErr)
			if errAviso := w.cfg.WhatsApp.Send(context.Background(), ports.OutboundEnvelope{To: job.FromPhone, Type: ports.OutboundTypeText, Text: aviso}); errAviso != nil {
				log.Printf("⚠️ [MediaWorker-%s] Job %s morreu e o aviso ao produtor tambem falhou: %v",
					workerID, job.ID, errAviso)
			} else {
				log.Printf("📨 [MediaWorker-%s] Job %s em dead letter, produtor avisado", workerID, job.ID)
			}
		}

		return true, nil
	}

	if err := w.cfg.Queue.MarkAIPending(ctx, job, bodyText, respondAudio); err != nil {
		log.Printf("❌ [MediaWorker-%s] Falha ao avançar job %s para ai_pending: %v", workerID, job.ID, err)
		_ = w.cfg.Queue.MarkFailed(ctx, job.ID, "mark_ai_pending_failed: "+err.Error(), job.AttemptCount)
		return true, nil
	}

	// DT-68: sinaliza "digitando..." já na entrada em ai_pending, não só quando
	// o AI Worker reivindicar o job — sem isto o produtor vê silêncio durante
	// toda a janela de coalescência (MESSAGE_BUFFER_WINDOW). Best-effort: falha
	// de presence nunca deve derrubar o avanço do job.
	if w.cfg.WhatsApp != nil {
		go w.cfg.WhatsApp.SendTyping(context.Background(), "", job.FromPhone)
	}

	log.Printf("✅ [MediaWorker-%s] Job %s → ai_pending em %dms (texto: %d chars)",
		workerID, job.ID, time.Since(start).Milliseconds(), len(bodyText))
	return true, nil
}

var ErrUnsupportedMediaType = fmt.Errorf("unsupported media type")

// Avisos ao produtor quando um job de mídia vira dead letter. Antes era sempre
// "o áudio pode ter expirado", inclusive quando a falha era da Groq, de uma
// imagem ou de um tipo de mensagem que o bot não lê — o que mandava o produtor
// regravar um áudio que estava bom.
const (
	AvisoAudioNaoBaixou = "Não consegui baixar esse áudio, ele pode ter expirado no WhatsApp. " +
		"Pode gravar de novo ou me escrever o que precisa registrar?"
	AvisoAudioNaoEntendido = "Recebi seu áudio, mas não consegui entender o que foi dito. " +
		"Pode gravar de novo, mais perto do celular, ou me escrever o que precisa registrar?"
	AvisoAudioFalhaTecnica = "Recebi seu áudio, mas tive um problema técnico para ouvir agora. " +
		"Pode mandar de novo daqui a alguns minutos, ou me escrever o que precisa registrar?"
	AvisoImagemFalhou = "Não consegui abrir essa imagem. " +
		"Pode mandar de novo ou me escrever o que ela mostra?"
	AvisoTipoNaoSuportado = "Ainda não consigo ler esse tipo de mensagem. " +
		"Pode me mandar em texto ou em áudio?"
)

// avisoFalhaMidia escolhe o aviso pela causa da falha. Os prefixos são os que
// processAudio e processImage usam nos erros; qualquer outro caso cai no aviso
// de falha técnica, que não culpa o produtor nem o arquivo.
func avisoFalhaMidia(err error) string {
	if errors.Is(err, ErrUnsupportedMediaType) {
		return AvisoTipoNaoSuportado
	}
	msg := ""
	if err != nil {
		msg = err.Error()
	}
	switch {
	case strings.HasPrefix(msg, "audio download failed"):
		return AvisoAudioNaoBaixou
	case strings.HasPrefix(msg, "audio_transcription_empty"):
		return AvisoAudioNaoEntendido
	case strings.HasPrefix(msg, "image_download_failed"), strings.HasPrefix(msg, "image_description_failed"):
		return AvisoImagemFalhou
	default:
		return AvisoAudioFalhaTecnica
	}
}

// processMedia extrai texto da mensagem. Retorna (bodyText, respondWithAudio, error).
// Para mensagens de texto puro, retorna o body diretamente sem I/O extra.
func (w *MediaWorker) processMedia(ctx context.Context, job *Job) (string, bool, error) {
	msg := job.RawPayload

	// --- Mensagem de texto puro (caminho feliz, sem I/O de mídia) ---
	if !msg.IsAudio && !msg.IsImage {
		if strings.TrimSpace(msg.Body) == "" {
			return "", false, ErrUnsupportedMediaType
		}
		return msg.Body, ports.ResolveResponseMode(msg), nil
	}

	// --- Processamento de Áudio ---
	if msg.IsAudio {
		return w.processAudio(ctx, msg)
	}

	// --- Processamento de Imagem ---
	if msg.IsImage {
		return w.processImage(ctx, msg, IsDeadLetter(job.AttemptCount+1))
	}

	return "", false, ErrUnsupportedMediaType
}

// processAudio baixa o áudio e transcreve via Groq Whisper.
func (w *MediaWorker) processAudio(ctx context.Context, msg ports.IncomingEnvelope) (string, bool, error) {
	audioCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	audioData, audioMimeType, err := w.cfg.WhatsApp.DownloadMedia(audioCtx, msg.ChannelMsgID, msg.RawPayload)
	if err != nil {
		log.Printf("❌ [MediaWorker] Erro ao baixar áudio %s: %v", msg.ID, err)
		return "", false, fmt.Errorf("audio download failed: %w", err)
	}

	log.Printf("🎙️ [MediaWorker] Áudio baixado, enviando para Whisper (ID: %s) mime: %s", msg.ID, audioMimeType)
	transcription, err := w.cfg.Groq.Transcribe(audioCtx, groq.AudioTranscriptionRequest{
		FileData: audioData,
		FileName: groq.DeriveFileName(audioMimeType),
		Language: "pt",
	})
	if err != nil {
		return "", true, fmt.Errorf("audio_transcription_failed: %w", err)
	}

	cleanText := strings.TrimSpace(transcription.Text)
	if cleanText == "" {
		return "", true, fmt.Errorf("audio_transcription_empty")
	}

	// Cofre de Auditoria Efêmero (DT-42).
	//
	// Arquiva AQUI, logo após a transcrição, para que os bytes brutos vivam o
	// mínimo possível em memória: é o único ponto do fluxo onde eles existem, e
	// quanto antes saírem daqui, menor a superfície da biometria vocal.
	//
	// O arquivamento é best-effort DE PROPÓSITO. Se o cofre falhar, o registro
	// do produtor ainda precisa ser criado — perder o caderno de campo por
	// causa da cópia de auditoria seria inverter as prioridades. Mas a falha é
	// registrada em nível alto, porque significa que aquele registro específico
	// ficou SEM prova de não-repúdio, e isso não pode passar silencioso.
	//
	// final_intent vai vazio: a intenção só é decidida adiante, pelo roteador.
	// A coluna é anulável justamente para permitir esse preenchimento posterior.
	if w.cfg.AudioVault != nil {
		if err := w.cfg.AudioVault.ArchiveAudio(audioCtx, msg.From, audioData, ""); err != nil {
			log.Printf("🚨 [MediaWorker] Áudio NÃO arquivado no cofre (msg=%s): %v — este registro ficará sem prova de não-repúdio", msg.ID, err)
		}
	}

	// Descarte explícito da gravação bruta.
	//
	// Redundante para o coletor de lixo, que liberaria audioData ao fim da
	// função de qualquer forma. Está aqui como declaração de intenção: nenhum
	// caminho abaixo deste ponto deve voltar a tocar no áudio original, e
	// qualquer código futuro que tente fazê-lo encontra nil em vez de bytes.
	audioData = nil
	_ = audioData

	return cleanText, ports.ResolveResponseMode(msg), nil
}

// maxFoto fica abaixo dos 20 MB que a API aceita por pedido, já em base64.
const maxFoto = 12 << 20

// processImage baixa a foto e troca por texto. ultima: não haverá outra
// tentativa, e a legenda sozinha vale mais que o silêncio.
func (w *MediaWorker) processImage(ctx context.Context, msg ports.IncomingEnvelope, ultima bool) (string, bool, error) {
	// A leitura de uma nota cheia passa dos 20 s que bastavam para uma frase.
	imageCtx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()

	leitura, err := w.lerFoto(imageCtx, msg)
	if err != nil {
		if !ultima || strings.TrimSpace(msg.Body) == "" {
			return "", false, err
		}
		log.Printf("⚠️ [MediaWorker] Foto %s não foi lida, segue só a legenda: %v", msg.ID, err)
		leitura = ports.FotoNaoLida
	}
	return ports.TextoDaFoto(leitura, msg.Body), ports.ResolveResponseMode(msg), nil
}

func (w *MediaWorker) lerFoto(ctx context.Context, msg ports.IncomingEnvelope) (string, error) {
	foto, mimeType, err := w.cfg.WhatsApp.DownloadMedia(ctx, msg.ChannelMsgID, msg.RawPayload)
	if err != nil {
		return "", fmt.Errorf("image_download_failed: %w", err)
	}
	if len(foto) > maxFoto {
		return "", fmt.Errorf("image_download_failed: foto de %d bytes", len(foto))
	}
	if !strings.HasPrefix(mimeType, "image/") {
		mimeType = "image/jpeg" // é o que o WhatsApp manda
	}

	inicio := time.Now()
	var uso llm.UsoMetadados
	leitura, modelo, err := w.cfg.LLM.DescribeImage(llm.ComMedidor(ctx, &uso), foto, mimeType)
	if err != nil {
		return "", fmt.Errorf("image_description_failed: %w", err)
	}
	if strings.TrimSpace(leitura) == "" {
		return "", errors.New("image_description_failed: leitura vazia")
	}
	log.Printf("📷 [MediaWorker] Foto %s lida em %dms (%d tokens)", msg.ID, time.Since(inicio).Milliseconds(), uso.TotalTokens)
	if w.cfg.RegistrarFoto != nil {
		w.cfg.RegistrarFoto(msg.From, modelo, uso, time.Since(inicio))
	}
	return leitura, nil
}
