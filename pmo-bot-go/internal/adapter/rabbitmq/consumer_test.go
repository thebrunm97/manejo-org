package rabbitmq

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

type confirmador struct{ acks, rejects int }

func (c *confirmador) Ack(uint64, bool) error        { c.acks++; return nil }
func (c *confirmador) Nack(uint64, bool, bool) error { return nil }
func (c *confirmador) Reject(uint64, bool) error     { c.rejects++; return nil }

func corpo(id string, deMim bool) []byte {
	return []byte(fmt.Sprintf(`{"event":"Message","data":{"Info":{"ID":%q,"Chat":"5534999990000@s.whatsapp.net","IsFromMe":%v,"Timestamp":%q},"Message":{"conversation":"oi"}}}`,
		id, deMim, time.Now().Format(time.RFC3339)))
}

func TestProcessarConfirmaOuDescarta(t *testing.T) {
	ok := func(context.Context, *ports.IncomingEnvelope, []byte) error { return nil }
	casos := []struct {
		nome          string
		corpo         []byte
		handler       Handler
		acks, rejects int
	}{
		{"mensagem", corpo("a", false), ok, 1, 0},
		{"eco do bot não chega ao handler", corpo("b", true), func(context.Context, *ports.IncomingEnvelope, []byte) error { panic("não devia chamar") }, 1, 0},
		{"json inválido", []byte("{"), ok, 0, 1},
		{"erro", corpo("c", false), func(context.Context, *ports.IncomingEnvelope, []byte) error { return errors.New("x") }, 0, 1},
		{"pânico", corpo("d", false), func(context.Context, *ports.IncomingEnvelope, []byte) error { panic("x") }, 0, 1},
	}
	for _, c := range casos {
		conf := &confirmador{}
		(&Consumer{handler: c.handler}).processar(amqp.Delivery{Acknowledger: conf, Body: c.corpo})
		if conf.acks != c.acks || conf.rejects != c.rejects {
			t.Errorf("%s: acks=%d rejects=%d", c.nome, conf.acks, conf.rejects)
		}
	}
}

func TestErroDeURLNaoVazaSenha(t *testing.T) {
	_, err := url.Parse("amqp://pmo:segredo@host:porta/")
	if err == nil {
		t.Fatal("esperava URL inválida")
	}
	if msg := semSenha(fmt.Errorf("conectar: %w", err)).Error(); strings.Contains(msg, "segredo") {
		t.Errorf("senha no erro: %s", msg)
	}
}

// Sem broker, o bot tem de subir e desligar normalmente.
func TestSemBrokerNaoBloqueia(t *testing.T) {
	c := NewConsumer("amqp://127.0.0.1:1/", FilaMensagens)
	c.Start(nil)
	fim := make(chan struct{})
	go func() { c.Close(); close(fim) }()
	select {
	case <-fim:
	case <-time.After(5 * time.Second):
		t.Fatal("Close não voltou")
	}
}

// Integração com broker de verdade: RABBITMQ_TEST_URL=amqp://guest:guest@127.0.0.1:PORTA/
func TestReconectaERecebeOQueEsperouNaFila(t *testing.T) {
	endereco := os.Getenv("RABBITMQ_TEST_URL")
	if endereco == "" {
		t.Skip("RABBITMQ_TEST_URL não definida")
	}
	esperaInicial = 100 * time.Millisecond
	t.Cleanup(func() { esperaInicial = time.Second })

	fila := fmt.Sprintf("teste-%d", time.Now().UnixNano())
	conn, err := amqp.Dial(endereco)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ch.QueueDeclare(fila, true, false, false, false, argsFila); err != nil {
		t.Fatal(err)
	}
	defer ch.QueueDelete(fila, false, false, false)
	publicar := func(id string) {
		t.Helper()
		if err := ch.Publish("", fila, false, false, amqp.Publishing{Body: corpo(id, false), DeliveryMode: amqp.Persistent}); err != nil {
			t.Fatal(err)
		}
	}

	recebidas := make(chan string, 10)
	handler := func(_ context.Context, m *ports.IncomingEnvelope, _ []byte) error { recebidas <- m.ID; return nil }
	esperar := func(id string) {
		t.Helper()
		select {
		case got := <-recebidas:
			if got != id {
				t.Fatalf("recebeu %s, esperava %s", got, id)
			}
		case <-time.After(10 * time.Second):
			t.Fatalf("%s não chegou", id)
		}
	}

	publicar("antes-de-subir")
	c := NewConsumer(endereco, fila)
	c.Start(handler)
	esperar("antes-de-subir")
	c.Close()

	publicar("com-o-bot-parado")
	c = NewConsumer(endereco, fila)
	c.Start(handler)
	defer c.Close()
	esperar("com-o-bot-parado")
}
