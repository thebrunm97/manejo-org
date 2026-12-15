// Package rabbitmq recebe pela fila as mesmas mensagens que a Evolution entrega
// pelo webhook. A fila guarda as mensagens enquanto o bot está fora do ar; a
// duplicata do caso normal é descartada pelo dedup do webhook.Handler.
package rabbitmq

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/url"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"github.com/thebrunm97/pmo-bot-go/internal/adapter/evolution"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

// FilaMensagens é a fila em que a Evolution publica cada mensagem recebida
// quando AMQP_GLOBAL_ENABLED=true e AMQP_SPECIFIC_EVENTS=Message (o nome é o do
// evento, em minúsculas).
const FilaMensagens = "message"

const (
	// timeoutHandler limita quanto tempo o handler pode levar por mensagem —
	// sem isso, um handler pendurado trava o consumer inteiro, já que as
	// entregas são processadas uma de cada vez.
	timeoutHandler = 60 * time.Second
	prefetch       = 5
)

// Variáveis, e não constantes, só para os testes não esperarem de verdade.
var (
	esperaInicial = time.Second
	esperaMaxima  = 30 * time.Second
)

// argsFila tem de ser igual ao que a Evolution declara
// (evolution-go-source/pkg/events/rabbitmq/rabbitmq_producer.go): o broker
// recusa uma segunda declaração da mesma fila com argumentos diferentes.
var argsFila = amqp.Table{
	"x-queue-type": "quorum",
	"x-ha-policy":  "all",
}

// Handler recebe a mensagem já interpretada e o corpo original.
type Handler func(context.Context, *ports.IncomingEnvelope, []byte) error

type Consumer struct {
	url      string
	fila     string
	handler  Handler
	cancelar context.CancelFunc
	fim      chan struct{}
}

func NewConsumer(url, fila string) *Consumer {
	return &Consumer{url: url, fila: fila, fim: make(chan struct{})}
}

// Start consome em segundo plano até Close, reconectando para sempre. Não
// bloqueia nem falha: sem broker o bot continua recebendo pelo webhook.
func (c *Consumer) Start(handler Handler) {
	c.handler = handler
	ctx, cancelar := context.WithCancel(context.Background())
	c.cancelar = cancelar
	go func() {
		defer close(c.fim)
		c.manterConectado(ctx)
	}()
}

// Close para de receber, espera a mensagem em andamento e fecha a conexão. As
// entregas não confirmadas voltam para a fila.
func (c *Consumer) Close() {
	if c.cancelar == nil {
		return
	}
	c.cancelar()
	<-c.fim
}

func (c *Consumer) manterConectado(ctx context.Context) {
	espera := esperaInicial
	for ctx.Err() == nil {
		conectou, err := c.sessao(ctx)
		if ctx.Err() != nil {
			return
		}
		if conectou {
			espera = esperaInicial
		}
		log.Printf("⚠️ [RabbitMQ] Sem conexão com a fila: %v. Nova tentativa em %s (o webhook HTTP continua ativo)", semSenha(err), espera)
		select {
		case <-ctx.Done():
			return
		case <-time.After(espera):
		}
		espera = min(espera*2, esperaMaxima)
	}
}

// sessao abre uma conexão e consome até ela cair ou ctx ser cancelado.
func (c *Consumer) sessao(ctx context.Context) (conectou bool, err error) {
	conn, err := amqp.DialConfig(c.url, amqp.Config{
		Heartbeat:  30 * time.Second,
		Locale:     "en_US",
		Properties: amqp.Table{"connection_name": "pmo-bot-go"},
	})
	if err != nil {
		return false, err
	}
	defer conn.Close()

	ch, err := conn.Channel()
	if err != nil {
		return false, fmt.Errorf("abrir canal: %w", err)
	}
	if err := ch.Qos(prefetch, 0, false); err != nil {
		return false, fmt.Errorf("definir prefetch: %w", err)
	}
	// Declara também daqui: no primeiro boot a fila pode ainda não existir.
	if _, err := ch.QueueDeclare(c.fila, true, false, false, false, argsFila); err != nil {
		return false, fmt.Errorf("declarar fila %s: %w", c.fila, err)
	}
	entregas, err := ch.Consume(c.fila, "pmo-bot-go", false, false, false, false, nil)
	if err != nil {
		return false, fmt.Errorf("consumir fila %s: %w", c.fila, err)
	}
	log.Printf("✅ [RabbitMQ] Consumindo a fila %q", c.fila)

	for {
		// Com o cancelamento e uma entrega prontos ao mesmo tempo, o select
		// sorteia; esta checagem garante que a parada vence.
		if ctx.Err() != nil {
			return true, ctx.Err()
		}
		select {
		case <-ctx.Done():
			return true, ctx.Err()
		case d, aberto := <-entregas:
			if !aberto {
				return true, errors.New("conexão encerrada pelo broker")
			}
			c.processar(d)
		}
	}
}

// processar trata uma entrega. O recover é por mensagem (DT-121): um pânico
// descarta só aquela mensagem, e o consumer segue para a próxima.
func (c *Consumer) processar(d amqp.Delivery) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("⚠️ [RabbitMQ] Pânico recuperado ao processar entrega: %v", r)
			_ = d.Reject(false)
		}
	}()

	payload, err := evolution.ParseWebhook(d.Body)
	if err != nil {
		log.Printf("⚠️ [RabbitMQ] Falha no ParseWebhook: %v", err)
		_ = d.Reject(false)
		return
	}
	if payload != nil { // nil: eco do próprio bot, grupo ou Status
		// Não deriva do contexto de parada: a mensagem em andamento termina.
		ctx, cancel := context.WithTimeout(context.Background(), timeoutHandler)
		defer cancel()
		if err := c.handler(ctx, payload, d.Body); err != nil {
			log.Printf("⚠️ [RabbitMQ] Erro no processamento, mensagem descartada: %v", err)
			_ = d.Reject(false)
			return
		}
	}
	if err := d.Ack(false); err != nil {
		log.Printf("⚠️ [RabbitMQ] Falha ao confirmar entrega (será reentregue e descartada pelo dedup): %v", err)
	}
}

// semSenha evita que o erro leve a URL de conexão, com a senha, para o log:
// url.Error (devolvido quando a URL é inválida) a inclui por inteiro.
func semSenha(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		return fmt.Errorf("RABBITMQ_URL inválida: %w", ue.Err)
	}
	return err
}
