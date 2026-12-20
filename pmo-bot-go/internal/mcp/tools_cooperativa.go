package mcp

import (
	"context"
	"fmt"
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

// handleConsultarDemandasCooperativa lista o que as cooperativas do produtor
// estão comprando.
func (s *Server) handleConsultarDemandasCooperativa(ctx context.Context, _ map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	demandas, falha := s.demandasAbertas(ctx, tenant)
	if falha != nil {
		return falha, nil
	}
	if len(demandas) == 0 {
		return map[string]interface{}{"status": "success", "message": "Nenhuma demanda aberta.",
			"resposta_direta": "Nenhuma cooperativa ou associação sua tem demanda aberta agora. Quando publicarem uma, eu aviso aqui."}, nil
	}
	ex := demandas[0]
	return map[string]interface{}{
		"status":  "success",
		"message": fmt.Sprintf("%d demanda(s) aberta(s).", len(demandas)),
		"resposta_direta": fmt.Sprintf("🤝 *Demandas abertas*\n\n%s\n\nPara ofertar, diga quanto, por exemplo: *oferto 10 %s de %s*.",
			linhasDemandas(tenant.Telefone, demandas), nomeUnidade(ex.Unidade), strings.ToLower(ex.Cultura)),
	}, nil
}

// handleRegistrarCotaCooperativa oferta a produção para uma demanda. A demanda é
// achada pelo que o produtor disse, e a confirmação é pedida aqui dentro, depois
// de conferida: assim o SIM mostra a demanda, a unidade e o prazo certos.
func (s *Server) handleRegistrarCotaCooperativa(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	demandas, falha := s.demandasAbertas(ctx, tenant)
	if falha != nil {
		return falha, nil
	}
	if len(demandas) == 0 {
		return erroCooperativa("Nada foi ofertado: nenhuma cooperativa ou associação do produtor tem demanda aberta agora. Avise-o, e pergunte se ele quer registrar uma venda."), nil
	}
	confirmado, _ := args["confirmed"].(bool)

	var achadas []supabase.DemandaColetiva
	if confirmado {
		id := sanitize(args["demanda_id"]) // posto por esta função no pedido do SIM
		for _, d := range demandas {
			if d.ID == id {
				achadas = append(achadas, d)
			}
		}
		if len(achadas) != 1 {
			return recusado("Essa demanda já encerrou e não recebe mais ofertas."), nil
		}
	} else if achadas = acharDemanda(demandas, sanitize(args["produto"]), sanitize(args["demanda"])); len(achadas) != 1 {
		if len(achadas) == 0 {
			achadas = demandas
		}
		return pedirAoProdutor("Nada foi ofertado. Pergunte ao produtor para qual destas demandas é a oferta:\n" + linhasDemandas(tenant.Telefone, achadas)), nil
	}
	d := achadas[0]
	unidade := nomeUnidade(d.Unidade)

	if len(d.Ofertas) > 0 && d.Ofertas[0].Status != "pendente" && d.Ofertas[0].Status != "recusada" && d.Ofertas[0].Status != "cancelada" {
		return recusado(fmt.Sprintf("%s já aceitou a sua oferta de %s para *%s*. Para mudar a quantidade, fale com a cooperativa.",
			d.Organizacao.Nome, quantidadeCom(d.Ofertas[0].Quantidade, unidade), d.Titulo)), nil
	}
	if u := sanitize(args["unidade"]); u != "" && raizUnidade(u) != raizUnidade(d.Unidade) {
		return pedirAoProdutor(fmt.Sprintf("Nada foi ofertado: a demanda %q é em %s, e o produtor falou em %s. Pergunte quantas/quantos %s ele oferece.", d.Titulo, unidade, u, unidade)), nil
	}
	qtd, err := parseArgToFloat(args["quantidade"])
	if err != nil || qtd <= 0 {
		return pedirAoProdutor(fmt.Sprintf("Falta a quantidade. Pergunte quantas/quantos %s de %s o produtor oferece para %q.", unidade, strings.ToLower(d.Cultura), d.Titulo)), nil
	}

	if !confirmado {
		// O pedido do SIM e a gravação usam estes argumentos.
		args["demanda_id"], args["demanda"], args["produto"] = d.ID, fmt.Sprintf("%s (%s)", d.Titulo, d.Organizacao.Nome), d.Cultura
		args["quantidade"], args["unidade"], args["data_entrega"] = qtd, unidade, d.DataEntrega
		return map[string]interface{}{
			"status":  "requires_user_input",
			"motivo":  MotivoConfirmacaoPendente,
			"message": "O sistema vai pedir a confirmação desta oferta ao produtor. Não chame de novo; siga com o que mais ele pediu na mensagem.",
		}, nil
	}

	if err := s.supabase.OfertarDemanda(ctx, tenant.UserID, d.ID, tenant.PropriedadeID, qtd, sanitize(args["observacoes"])); err != nil {
		log.Printf("⚠️ [MCP] registrar_cota_cooperativa: falha ao ofertar: %v", err)
		switch e := err.Error(); {
		case strings.Contains(e, "ERRO_CAPACIDADE"):
			return recusado("Essa quantidade passa do que a área da sua propriedade costuma produzir. Se estiver certa, confira a área no cadastro; se não, me diga outra quantidade."), nil
		case strings.Contains(e, "OFERTA_ACEITA"):
			return recusado("A cooperativa já aceitou a sua oferta. Para mudar a quantidade, fale com ela."), nil
		case strings.Contains(e, "DEMANDA_ENCERRADA"):
			return recusado("Essa demanda já encerrou e não recebe mais ofertas."), nil
		}
		return nil, fmt.Errorf("falha ao registrar a oferta: %w", err)
	}
	return map[string]interface{}{
		"status":  "success",
		"message": fmt.Sprintf("Oferta enviada: %s de %s para *%s*. Aviso aqui quando %s responder.", quantidadeCom(qtd, unidade), strings.ToLower(d.Cultura), d.Titulo, d.Organizacao.Nome),
	}, nil
}

// demandasAbertas devolve as demandas do produtor, ou o resultado a devolver se
// não der para consultar.
func (s *Server) demandasAbertas(ctx context.Context, tenant TenantCtx) ([]supabase.DemandaColetiva, interface{}) {
	if s.supabase == nil {
		return nil, erroCooperativa("Não consigo ver as demandas agora. Peça ao produtor para tentar mais tarde.")
	}
	if tenant.PropriedadeID == 0 {
		return nil, erroCooperativa("O produtor não tem propriedade ativa. Peça para ele escolher ou cadastrar a propriedade primeiro.")
	}
	demandas, err := s.supabase.FetchDemandasPorPropriedade(ctx, tenant.PropriedadeID, utils.Hoje(ctx))
	if err != nil {
		log.Printf("⚠️ [MCP] demandas da cooperativa: %v", err)
		return nil, erroCooperativa("Não consegui ver as demandas agora. Diga ao produtor que nada foi ofertado e peça para tentar mais tarde.")
	}
	return demandas, nil
}

func erroCooperativa(msg string) map[string]interface{} {
	return map[string]interface{}{"status": "error", "message": msg}
}

// recusado é um "não" que o produtor pode ler como está, mesmo depois do SIM.
func recusado(msg string) map[string]interface{} {
	return map[string]interface{}{"status": StatusRecusado, "message": msg}
}

// acharDemanda procura pelo produto e, se houver mais de uma, pelo nome da demanda.
func acharDemanda(demandas []supabase.DemandaColetiva, produto, demanda string) []supabase.DemandaColetiva {
	filtrar := func(lista []supabase.DemandaColetiva, busca string, campo func(supabase.DemandaColetiva) string) []supabase.DemandaColetiva {
		busca = utils.Normalize(busca)
		if busca == "" {
			return lista
		}
		var out []supabase.DemandaColetiva
		for _, d := range lista {
			if c := utils.Normalize(campo(d)); strings.Contains(c, busca) || strings.Contains(busca, c) {
				out = append(out, d)
			}
		}
		return out
	}
	porProduto := filtrar(demandas, produto, func(d supabase.DemandaColetiva) string { return d.Cultura })
	if len(porProduto) < 2 || demanda == "" {
		return porProduto
	}
	if porNome := filtrar(porProduto, demanda, func(d supabase.DemandaColetiva) string { return d.Titulo }); len(porNome) > 0 {
		return porNome
	}
	return porProduto
}

func linhasDemandas(telefone string, demandas []supabase.DemandaColetiva) string {
	var blocos []string
	for _, d := range demandas {
		unidade := nomeUnidade(d.Unidade)
		linhas := []string{fmt.Sprintf("*%s* (%s)", d.Titulo, d.Organizacao.Nome),
			fmt.Sprintf("• *Produto:* %s", d.Cultura),
			fmt.Sprintf("• *Quantidade:* %s", quantidadeCom(d.QuantidadeTotal, unidade))}
		if d.PrecoReferencia > 0 {
			linhas = append(linhas, fmt.Sprintf("• *Preço de referência:* %s %s por %s", utils.MoedaSimboloPara(telefone),
				strings.Replace(strconv.FormatFloat(d.PrecoReferencia, 'f', 2, 64), ".", ",", 1), singular(unidade)))
		}
		if t, err := time.Parse(time.DateOnly, d.DataEntrega); err == nil {
			linhas = append(linhas, "• *Entrega até:* "+t.Format("02/01/2006"))
		}
		if len(d.Ofertas) > 0 {
			if situacao := situacaoOferta[d.Ofertas[0].Status]; situacao != "" {
				linhas = append(linhas, fmt.Sprintf("• *Sua oferta:* %s, %s", quantidadeCom(d.Ofertas[0].Quantidade, unidade), situacao))
			}
		}
		blocos = append(blocos, strings.Join(linhas, "\n"))
	}
	return strings.Join(blocos, "\n\n")
}

var situacaoOferta = map[string]string{
	"pendente": "aguardando resposta", "confirmada": "aceita", "recusada": "não aceita",
	"entregue_parcial": "entregue em parte", "entregue_total": "entregue",
}

// nomeUnidade escreve por extenso os códigos que o painel grava.
func nomeUnidade(u string) string {
	switch u {
	case "maco":
		return "maços"
	case "unid":
		return "unidades"
	case "ton":
		return "toneladas"
	}
	return u
}

func singular(u string) string { return strings.TrimSuffix(u, "s") }

// raizUnidade iguala as formas de dizer a mesma unidade: "Quilos" e "kg".
func raizUnidade(u string) string {
	u = singular(strings.TrimSuffix(utils.Normalize(u), "."))
	switch u {
	case "quilo", "kilo", "quilograma", "kilograma":
		return "kg"
	case "unidade", "un", "pe", "cabeca":
		return "unid"
	case "t", "tonelada":
		return "ton"
	case "cx", "caixote":
		return "caixa"
	case "sc", "saco":
		return "saca"
	case "molho":
		return "maco"
	}
	return u
}

func quantidadeCom(q float64, unidade string) string {
	return strings.Replace(strconv.FormatFloat(q, 'f', -1, 64), ".", ",", 1) + " " + unidade
}
