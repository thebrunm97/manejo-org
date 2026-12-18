package utils

import (
	"context"
	"log"
	"os"
	"strings"
	"time"
)

// TimezoneSistema devolve o fuso horário usado para "data atual" injetada no
// prompt do LLM. Configurável via SYSTEM_TIMEZONE (nome IANA, ex.
// "Africa/Maputo"), com "America/Sao_Paulo" como padrão — zero mudança de
// comportamento até a env ser setada.
//
// Existe para internacionalização: hoje é uma única env global pro
// deployment inteiro, não por propriedade/usuário (isso exigiria saber o
// fuso de cada propriedade a partir de lat/lng ou país, o que fica pra
// quando o produto decidir como modelar isso). Moçambique é UTC+2, 5h à
// frente de São Paulo — sem isto, o bot podia achar que "hoje" ainda era
// ontem pra um produtor moçambicano.
func TimezoneSistema() *time.Location {
	nome := strings.TrimSpace(os.Getenv("SYSTEM_TIMEZONE"))
	if nome == "" {
		nome = "America/Sao_Paulo"
	}
	loc, err := time.LoadLocation(nome)
	if err != nil {
		log.Printf("⚠️ [Timezone] SYSTEM_TIMEZONE=%q inválido (%v), caindo para America/Sao_Paulo", nome, err)
		loc, _ = time.LoadLocation("America/Sao_Paulo")
	}
	return loc
}

// EhMocambique diz se o telefone (ou JID do WhatsApp) tem o DDI 258. Um LID é
// um identificador opaco, não um telefone: pode começar por 258 por acaso.
func EhMocambique(telefone string) bool {
	return strings.HasPrefix(strings.TrimPrefix(telefone, "+"), "258") && !strings.HasSuffix(telefone, "@lid")
}

// FusoDoTelefone devolve o fuso do produtor pelo DDI: Maputo para Moçambique,
// o do sistema para os demais. Entre meia-noite e 5h em Moçambique ainda é
// ontem em Brasília, e um "colhi hoje" seria gravado com a data errada.
func FusoDoTelefone(telefone string) *time.Location {
	if EhMocambique(telefone) {
		if loc, err := time.LoadLocation("Africa/Maputo"); err == nil {
			return loc
		}
		return time.FixedZone("CAT", 2*60*60) // sem horário de verão
	}
	return TimezoneSistema()
}

type chaveFuso struct{}

// ComFusoDoTelefone guarda no contexto o fuso do produtor, para Agora.
func ComFusoDoTelefone(ctx context.Context, telefone string) context.Context {
	if telefone == "" {
		return ctx // não apaga um fuso já resolvido
	}
	return context.WithValue(ctx, chaveFuso{}, FusoDoTelefone(telefone))
}

// Agora é a hora atual no fuso do produtor em atendimento. Use sempre que for
// decidir que dia é "hoje"; sem produtor no contexto, vale o fuso do sistema.
func Agora(ctx context.Context) time.Time {
	if loc, ok := ctx.Value(chaveFuso{}).(*time.Location); ok {
		return time.Now().In(loc)
	}
	return time.Now().In(TimezoneSistema())
}

// Hoje é a data de Agora em AAAA-MM-DD.
func Hoje(ctx context.Context) string { return Agora(ctx).Format(time.DateOnly) }

var diasDaSemana = [...]string{"domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"}

func DiaDaSemana(t time.Time) string { return diasDaSemana[t.Weekday()] }
