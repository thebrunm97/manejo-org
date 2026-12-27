package state

import (
	"context"
	"fmt"
	"log"
	"regexp"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Resumo do caderno todo sábado às 8h, só para quem pedir. A frase inteira tem de
// casar, como em consulta_direta.go: "não quero o resumo da nota" não desliga nada.
var (
	reLigaResumo    = regexp.MustCompile(`^(?:(?:eu )?(?:quero|queria|ativar?|ative|ligar?|ligue|receber|(?:me )?(?:manda|mande|envia|envie))(?: receber)? )(?:o |um )?resumo (?:semanal|da semana todo sabado|toda semana|todo sabado|por semana)$`)
	reDesligaResumo = regexp.MustCompile(`^(?:parar?|pare|cancelar?|cancela|cancele|desativar?|desativa|desative|desligar?|desliga|desligue|(?:eu )?nao quero(?: mais)?)(?: (?:de )?(?:receber|mandar|enviar))?(?: o)? resumo(?: semanal| da semana| toda semana| todo sabado| de sabado)?$`)
	reSoResumo      = regexp.MustCompile(`^(?:o )?resumo semanal$`)
)

type pedidoResumo int

const (
	semPedidoResumo pedidoResumo = iota
	ligarResumo
	desligarResumo
	explicarResumo
)

func reconhecerPedidoResumo(texto string) pedidoResumo {
	if len(texto) > 80 {
		return semPedidoResumo
	}
	t := strings.TrimRight(utils.Normalize(texto), " ?!.")
	t = reCortesia.ReplaceAllString(reSaudacao.ReplaceAllString(t, ""), "")
	t = reEspacos.ReplaceAllString(strings.TrimRight(t, " ?!."), " ")
	switch {
	case reLigaResumo.MatchString(t):
		return ligarResumo
	case reDesligaResumo.MatchString(t):
		return desligarResumo
	case reSoResumo.MatchString(t):
		return explicarResumo
	}
	return semPedidoResumo
}

// responderPedidoResumo liga ou desliga o resumo. Devolve "" quando a mensagem é outra coisa.
func responderPedidoResumo(ctx context.Context, sb *supabase.Client, profile *supabase.Profile, phone, texto string) string {
	pedido := reconhecerPedidoResumo(texto)
	if pedido == semPedidoResumo || sb == nil || profile == nil {
		return ""
	}
	if profile.Ajudante {
		return mcp.TextoSoDono(phone)
	}
	switch pedido {
	case explicarResumo:
		return porPais(phone, "Posso mandar todo sábado, às 8h, o resumo do que você anotou na semana. Para receber, mande *quero resumo semanal*. Para ver agora, mande *resumo da semana*.",
			"Posso enviar todos os sábados, às 8h, o resumo do que registou na semana. Para receber, envie *quero resumo semanal*. Para ver agora, envie *resumo da semana*.")
	case ligarResumo:
		if profile.PmoAtivoID == 0 {
			return porPais(phone, "Para receber o resumo, termine primeiro o cadastro do seu sítio.", "Para receber o resumo, termine primeiro o cadastro da sua machamba.")
		}
	}
	if err := sb.DefinirResumoSemanal(ctx, profile.ID, pedido == ligarResumo); err != nil {
		log.Printf("⚠️ [Resumo] preferência de %s não gravada: %v", profile.ID, err)
		return "Não consegui salvar isso agora. Pode tentar de novo daqui a pouco?"
	}
	if pedido == desligarResumo {
		return porPais(phone, "Pronto, não mando mais o resumo de sábado. Para voltar a receber, mande *quero resumo semanal*.",
			"Pronto, já não envio o resumo de sábado. Para voltar a receber, envie *quero resumo semanal*.")
	}
	return porPais(phone, "Combinado! Todo sábado, às 8h, mando o resumo do que você anotou na semana. Para ver agora, mande *resumo da semana*. Para parar, mande *parar resumo*.",
		"Combinado! Todos os sábados, às 8h, envio o resumo do que registou na semana. Para ver agora, envie *resumo da semana*. Para parar, envie *parar resumo*.")
}

// MontarResumoSemanal escreve o resumo dos sete dias antes do sábado de r.Quando.
func MontarResumoSemanal(ctx context.Context, sb *supabase.Client, srv *mcp.Server, r supabase.ResumoAPreparar) (string, error) {
	profile, err := sb.GetProfileByPhone(r.Telefone)
	if err != nil {
		return "", err
	}
	if profile == nil || profile.ID != r.UserID {
		return "", fmt.Errorf("o telefone é de outro perfil")
	}
	desde, ate := semanaDoResumo(r.Quando, r.Telefone)
	resp, err := srv.CallTool(ctx, "consultar_registros", map[string]interface{}{
		"tipo": "todos", "modo": "resumo", "data_inicio": desde, "data_fim": ate,
	}, profile)
	if err != nil {
		return "", err
	}
	m, _ := resp.(map[string]interface{})
	resumo, _ := m["resposta_direta"].(string)
	n, ok := m["quantidade"].(int)
	if resumo == "" || !ok {
		return "", fmt.Errorf("resumo vazio")
	}
	return textoResumoSemanal(r.Telefone, resumo, n), nil
}

// semanaDoResumo: do sábado passado até ontem. O próprio sábado entra na semana seguinte.
func semanaDoResumo(sabado time.Time, phone string) (desde, ate string) {
	dia := sabado.In(utils.FusoDoTelefone(phone))
	return dia.AddDate(0, 0, -7).Format(time.DateOnly), dia.AddDate(0, 0, -1).Format(time.DateOnly)
}

func textoResumoSemanal(phone, resumo string, registros int) string {
	fim := porPais(phone, "\n\n_Para parar, mande *parar resumo*._", "\n\n_Para parar, envie *parar resumo*._")
	if registros == 0 {
		return porPais(phone, "📋 Bom dia! Nesta semana não tem nada anotado no seu caderno. Se fez alguma coisa, me conte por texto ou áudio que eu anoto.",
			"📋 Bom dia! Nesta semana não há nada registado no seu caderno. Se fez alguma coisa, conte-me por texto ou áudio que eu registo.") + fim
	}
	return "Bom dia! Veja como foi a sua semana." + "\n\n" + resumo +
		porPais(phone, "\n\nFaltou alguma coisa? Me conte que eu anoto.", "\n\nFaltou alguma coisa? Conte-me que eu registo.") + fim
}
