package mcp

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// Lembretes: o produtor pede ("me lembra sexta de aplicar a calda no talhão 2")
// e o bot avisa no horário (jobs.EnviarLembretes). Só o que o produtor pediu: o
// bot não inventa lembretes a partir do caderno, para não virar spam.

const (
	horaPadraoLembrete   = "07:00"
	maxLembretesPendente = 30
	maxTextoLembrete     = 300
)

func (s *Server) registrarFerramentasLembrete() {
	texto := func(d string) map[string]interface{} {
		return map[string]interface{}{"type": "string", "description": d}
	}
	s.RegisterTool(Tool{
		Definition: llm.FerramentaAgnostica{
			Name:        "agendar_lembrete",
			Description: "Agenda um aviso que o bot manda ao produtor no WhatsApp na data pedida. Use quando ele pedir para ser lembrado ou avisado de algo no futuro (ex: 'me lembra sexta de aplicar a calda', 'me avisa daqui a 2 horas'). NAO serve para registrar o que ja foi feito. Mensagem sua que comeca com '⏰ Lembrete' e um aviso JA entregue, nao um pedido: nao agende de novo. Um aviso por chamada; nao repete sozinho.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"texto":         texto("O que lembrar, curto, com o local se ele disse (ex: Aplicar calda bordalesa no talhao 2)."),
					"data":          texto("Dia do aviso, AAAA-MM-DD, calculado a partir da data atual do sistema. Omita se usar daqui_minutos."),
					"hora":          texto("Hora do aviso, HH:MM em 24h. Omita se o produtor nao disse a hora (o aviso sai as 07:00)."),
					"daqui_minutos": map[string]interface{}{"type": "integer", "description": "Para pedidos relativos (ex: 'daqui a 2 horas' = 120). Nao use junto com data."},
				},
				"required": []string{"texto"},
			},
		},
		Category: CategoryDBWrite,
		Handler:  s.handleAgendarLembrete,
	})
	s.RegisterTool(Tool{
		Definition: llm.FerramentaAgnostica{
			Name:        "consultar_lembretes",
			Description: "Lista os lembretes que o produtor ja pediu e ainda nao chegaram (ex: 'quais meus lembretes?').",
			Parameters:  map[string]interface{}{"type": "object", "properties": map[string]interface{}{}},
		},
		Category: CategoryDBRead,
		Handler:  s.handleConsultarLembretes,
	})
	s.RegisterTool(Tool{
		Definition: llm.FerramentaAgnostica{
			Name:        "cancelar_lembrete",
			Description: "Cancela um lembrete pendente (ex: 'cancela o lembrete da calda'). Para mudar a data, cancele e agende outro.",
			Parameters: map[string]interface{}{
				"type": "object",
				"properties": map[string]interface{}{
					"busca": texto("Palavra do lembrete a cancelar (ex: calda). Se ele tem so um lembrete, pode omitir."),
					"data":  texto("Dia do lembrete, AAAA-MM-DD, so para desempatar lembretes parecidos."),
				},
			},
		},
		Category: CategoryDBWrite,
		Handler:  s.handleCancelarLembrete,
	})
}

func erroLembrete(msg string) map[string]interface{} {
	return map[string]interface{}{"status": "error", "message": msg}
}

func (s *Server) handleAgendarLembrete(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	texto := strings.TrimSpace(sanitize(args["texto"]))
	if texto == "" {
		return pedirAoProdutor("Pergunte ao produtor do que ele quer ser lembrado."), nil
	}
	if len([]rune(texto)) > maxTextoLembrete {
		return pedirAoProdutor("O texto do lembrete ficou longo demais. Resuma em uma frase e chame de novo."), nil
	}
	if s.supabase == nil || tenant.Telefone == "" {
		return erroLembrete("Não consigo agendar lembretes agora. Diga ao produtor que o lembrete NÃO foi criado."), nil
	}

	agora := utils.Agora(ctx)
	minutos, _ := parseArgToFloat(args["daqui_minutos"])
	quando, pedido := quandoLembrar(agora, sanitize(args["data"]), sanitize(args["hora"]), int(minutos))
	if pedido != "" {
		return pedirAoProdutor(pedido), nil
	}

	pendentes, err := s.supabase.ListarLembretes(ctx, tenant.UserID)
	if err != nil {
		log.Printf("⚠️ [MCP] agendar_lembrete: falha ao listar: %v", err)
		return erroLembrete("Não consegui agendar agora. Diga ao produtor que o lembrete NÃO foi criado e peça para tentar mais tarde."), nil
	}
	if len(pendentes) >= maxLembretesPendente {
		return erroLembrete(fmt.Sprintf("O produtor já tem %d lembretes pendentes, o máximo. Diga que precisa cancelar algum antes.", len(pendentes))), nil
	}

	novo, err := s.supabase.CriarLembrete(ctx, tenant.UserID, supabase.Lembrete{Telefone: tenant.Telefone, Texto: texto, Quando: quando})
	if err != nil {
		log.Printf("⚠️ [MCP] agendar_lembrete: falha ao gravar: %v", err)
		return erroLembrete("Não consegui agendar agora. Diga ao produtor que o lembrete NÃO foi criado e peça para tentar mais tarde."), nil
	}
	dia := DiaPorExtenso(quando, agora)
	if !novo {
		return map[string]interface{}{"status": "success", "feito": fmt.Sprintf("Lembrete já agendado: %s, %s.", texto, dia),
			"message": fmt.Sprintf("Esse lembrete já estava agendado para %s. Avise o produtor.", dia)}, nil
	}
	return map[string]interface{}{
		"status": "success",
		"quando": quando.Format("2006-01-02 15:04"),
		"feito":  fmt.Sprintf("Lembrete agendado: %s, %s.", texto, dia),
		// A data vai por extenso para o produtor notar se a IA errou o dia.
		"message": fmt.Sprintf("Lembrete criado: %q, %s. Confirme em uma frase, citando exatamente esse dia e essa hora.", texto, dia),
	}, nil
}

func (s *Server) handleConsultarLembretes(ctx context.Context, _ map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	if s.supabase == nil {
		return erroLembrete("Não consigo ver os lembretes agora."), nil
	}
	pendentes, err := s.supabase.ListarLembretes(ctx, tenant.UserID)
	if err != nil {
		return nil, fmt.Errorf("erro ao listar lembretes: %w", err)
	}
	if len(pendentes) == 0 {
		return map[string]interface{}{"status": "success", "resposta_direta": "Você não tem lembretes agendados.\n\nPara criar um, diga por exemplo: *me lembra sexta de irrigar a horta*.",
			"message": "Nenhum lembrete pendente."}, nil
	}
	return map[string]interface{}{"status": "success", "resposta_direta": "⏰ *Seus lembretes*\n\n" + linhasLembretes(ctx, pendentes),
		"message": fmt.Sprintf("%d lembrete(s) pendente(s).", len(pendentes))}, nil
}

func (s *Server) handleCancelarLembrete(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	if s.supabase == nil {
		return erroLembrete("Não consigo cancelar lembretes agora."), nil
	}
	pendentes, err := s.supabase.ListarLembretes(ctx, tenant.UserID)
	if err != nil {
		return nil, fmt.Errorf("erro ao listar lembretes: %w", err)
	}
	if len(pendentes) == 0 {
		return map[string]interface{}{"status": "not_found", "message": "O produtor não tem lembretes pendentes: nada foi cancelado. Avise-o."}, nil
	}

	busca, data := utils.Normalize(sanitize(args["busca"])), sanitize(args["data"])
	fuso := utils.Agora(ctx).Location()
	var achados []supabase.Lembrete
	for _, l := range pendentes {
		if strings.Contains(utils.Normalize(l.Texto), busca) && (data == "" || l.Quando.In(fuso).Format(time.DateOnly) == data) {
			achados = append(achados, l)
		}
	}
	if len(achados) != 1 {
		if len(achados) == 0 {
			achados = pendentes
		}
		return pedirAoProdutor("Nada foi cancelado. Pergunte ao produtor qual destes lembretes ele quer cancelar:\n" + linhasLembretes(ctx, achados)), nil
	}
	if err := s.supabase.CancelarLembrete(ctx, tenant.UserID, achados[0].ID); err != nil {
		return nil, fmt.Errorf("erro ao cancelar lembrete: %w", err)
	}
	dia := DiaPorExtenso(achados[0].Quando.In(fuso), utils.Agora(ctx))
	return map[string]interface{}{"status": "success", "feito": fmt.Sprintf("Lembrete cancelado: %s, %s.", achados[0].Texto, dia),
		"message": fmt.Sprintf("Lembrete cancelado: %q, de %s. Confirme em uma frase.", achados[0].Texto, dia)}, nil
}

// quandoLembrar resolve o horário no fuso de agora. pedido != "" é o que
// perguntar ao produtor.
func quandoLembrar(agora time.Time, data, hora string, daquiMinutos int) (quando time.Time, pedido string) {
	if daquiMinutos > 0 && data == "" {
		return agora.Add(time.Duration(daquiMinutos) * time.Minute).Truncate(time.Minute), ""
	}
	if data == "" {
		return time.Time{}, "Pergunte ao produtor em que dia ele quer ser lembrado."
	}
	semHora := hora == ""
	if semHora {
		hora = horaPadraoLembrete
	}
	quando, err := time.ParseInLocation("2006-01-02 15:04", data+" "+hora, agora.Location())
	if err != nil {
		return time.Time{}, "Data ou hora inválida. Use data AAAA-MM-DD e hora HH:MM, e chame de novo."
	}
	// Em dezembro, "dia 5 de janeiro" vem da IA com o ano atual. Passado há mais
	// de dois meses só pode ser o ano que vem; mais recente que isso, pergunta.
	if quando.Before(agora.AddDate(0, -2, 0)) && quando.AddDate(1, 0, 0).After(agora) {
		quando = quando.AddDate(1, 0, 0)
	}
	if !quando.After(agora) {
		if semHora && data == agora.Format(time.DateOnly) {
			return time.Time{}, "É para hoje: pergunte ao produtor a que horas ele quer o aviso."
		}
		return time.Time{}, fmt.Sprintf("%s já passou (agora são %s). Confira a data com o produtor.", quando.Format("02/01/2006 às 15:04"), agora.Format("02/01/2006 15:04"))
	}
	if quando.After(agora.AddDate(1, 0, 0)) {
		return time.Time{}, "Só dá para agendar com até 1 ano de antecedência. Confira a data com o produtor."
	}
	return quando, ""
}

// DiaPorExtenso: "hoje às 15:00", "amanhã, 20/12 às 07:00", "sexta-feira, 25/12 às 07:00".
func DiaPorExtenso(quando, agora time.Time) string {
	dia := fmt.Sprintf("%s, %s", utils.DiaDaSemana(quando), quando.Format("02/01"))
	switch quando.Format(time.DateOnly) {
	case agora.Format(time.DateOnly):
		dia = "hoje"
	case agora.AddDate(0, 0, 1).Format(time.DateOnly):
		dia = "amanhã, " + quando.Format("02/01")
	}
	return dia + " às " + quando.Format("15:04")
}

func linhasLembretes(ctx context.Context, ls []supabase.Lembrete) string {
	agora := utils.Agora(ctx)
	var b strings.Builder
	for _, l := range ls {
		fmt.Fprintf(&b, "- *%s*: %s\n", DiaPorExtenso(l.Quando.In(agora.Location()), agora), l.Texto)
	}
	return strings.TrimRight(b.String(), "\n")
}
