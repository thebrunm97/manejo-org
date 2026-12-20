package mcp

import (
	"context"
	"fmt"
	"log"

	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

func (s *Server) handleRegistrarColheita(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	pmoID := tenant.PmoID
	userID := tenant.UserID
	propID := tenant.PropriedadeID
	_ = pmoID
	_ = userID
	_ = propID

	log.Printf("🧺 [MCP-TOOL] handleRegistrarColheita Args: %+v", args)
	data := sanitize(args["data"])
	if data == "" {
		data = utils.Hoje(ctx)
	}

	qtd, errQtd := parseArgToFloat(args["quantidade"])
	log.Printf("🛠️ [DEBUG] parseArgToFloat(quantidade) -> qtd: %f, err: %v, original: %v, type: %T", qtd, errQtd, args["quantidade"], args["quantidade"])
	unidade := sanitize(args["unidade"])
	talhao := sanitize(args["talhao"])
	cultura := sanitize(args["cultura"])
	if cultura == "" {
		return nil, fmt.Errorf("o campo 'cultura' é obrigatório")
	}
	valorTotal, _ := parseArgToFloat(args["valor_total"])

	payloadArg := map[string]interface{}{
		"data":                data,
		"produto":             cultura,
		"quantidade_valor":    qtd,
		"quantidade_unidade":  unidade,
		"talhao_nome":         talhao,
		"destino_inicial":     sanitize(args["destino_inicial"]),
		"observacao_original": fmt.Sprintf("Colheita de %s registrada via MCP Tool.", cultura),
		"valor_total":         valorTotal,
	}
	if rawPayloadID, ok := args["raw_payload_id"].(string); ok && rawPayloadID != "" {
		payloadArg["raw_payload_id"] = rawPayloadID
	}
	resp, err := s.supabase.RegistrarOperacaoCampoRPC(ctx, map[string]interface{}{
		"pmo_id_arg":         pmoID,
		"propriedade_id_arg": propID,
		"user_id_arg":        userID,
		"tipo_arg":           "Colheita",
		"payload_arg":        payloadArg,
	}, data)
	if err != nil {
		return fmt.Sprintf("Erro ao registrar colheita via RPC: %v", err), nil
	}

	id := resp["id"]
	lote := resp["lote"]

	if id == nil {
		return "Erro: O banco de dados confirmou a operação, mas não retornou um ID de registro (Silent Failure). O registro pode não ter sido salvo devido a permissões de segurança (RLS).", nil
	}

	return fmt.Sprintf("Colheita de %v %s de %s registrada com sucesso (Lote: %v).", qtd, unidade, cultura, lote), nil
}

func (s *Server) handleRegistrarVenda(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	pmoID := tenant.PmoID
	userID := tenant.UserID
	propID := tenant.PropriedadeID
	_ = pmoID
	_ = userID
	_ = propID

	log.Printf("💰 [MCP-TOOL] handleRegistrarVenda Args: %+v", args)
	data := sanitize(args["data"])
	if data == "" {
		data = utils.Hoje(ctx)
	}

	qtd, _ := parseArgToFloat(args["quantidade"])
	unidade := sanitize(args["unidade"])
	valorUnit, _ := parseArgToFloat(args["valor_unitario"])
	produto := sanitize(args["produto"])
	cliente := sanitize(args["cliente"])
	valorTotal, _ := parseArgToFloat(args["valor_total"])
	if valorTotal <= 0 && valorUnit > 0 && qtd > 0 {
		valorTotal = valorUnit * qtd
	}

	payloadArg := map[string]interface{}{
		"data":                data,
		"produto":             produto,
		"quantidade_valor":    qtd,
		"quantidade_unidade":  unidade,
		"fornecedor":          cliente,
		"destinacao":          sanitize(args["destinacao"]),
		"valor_unitario":      valorUnit,
		"observacao_original": fmt.Sprintf("Venda de %s para %s registrada via MCP Tool.", produto, cliente),
		"valor_total":         valorTotal,
	}
	if rawPayloadID, ok := args["raw_payload_id"].(string); ok && rawPayloadID != "" {
		payloadArg["raw_payload_id"] = rawPayloadID
	}
	resp, err := s.supabase.RegistrarOperacaoCampoRPC(ctx, map[string]interface{}{
		"pmo_id_arg":         pmoID,
		"propriedade_id_arg": propID,
		"user_id_arg":        userID,
		"tipo_arg":           "Venda",
		"payload_arg":        payloadArg,
	}, data)
	if err != nil {
		return fmt.Sprintf("Erro ao registrar venda via RPC: %v", err), nil
	}

	id := resp["id"]

	if id == nil {
		return "Erro: O banco de dados confirmou a venda, mas não retornou um ID de registro (Silent Failure). Verifique as permissões de acesso.", nil
	}

	return fmt.Sprintf("Venda de %s (%v %s) para '%s' salva com sucesso.", produto, qtd, unidade, cliente), nil
}
