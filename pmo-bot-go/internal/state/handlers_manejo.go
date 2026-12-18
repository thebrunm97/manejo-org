package state

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/domain"
	"github.com/thebrunm97/pmo-bot-go/internal/groq"
	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

func handleAguardandoQuantidade(ctx context.Context, body string, from string, phone string, profile *supabase.Profile, respondWithAudio bool, sbClient ports.DatabaseRepository, wpClient ports.ChannelSender, ttsClient ports.Synthesizer, historyManager *history.Manager, extraction map[string]interface{}, startTime time.Time, modelConfigured string) (string, ProcessResult) {
	log.Printf("📥 [FSM-TURN2] Recebida quantidade: %s", body)

	var ext groq.ExtractionResult
	ext.Intencao = "registro"
	ext.Atividade, _ = extraction["atividade"].(string)
	ext.InsumoCultura, _ = extraction["insumo_cultura"].(string)
	ext.Unidade, _ = extraction["unidade"].(string)
	ext.Localizacao.Talhao, _ = extraction["localizacao"].(map[string]interface{})["talhao"].(string)

	ext.Quantidade = body // Turn 2 input

	return finalizeRegistration(ctx, &ext, profile, sbClient, wpClient, ttsClient, from, body, respondWithAudio, startTime, historyManager, phone, modelConfigured)
}

func handleAguardandoCompra(ctx context.Context, body string, from string, phone string, profile *supabase.Profile, respondWithAudio bool, sbClient ports.DatabaseRepository, wpClient ports.ChannelSender, ttsClient ports.Synthesizer, historyManager *history.Manager, extraction map[string]interface{}, startTime time.Time, modelConfigured string) (string, ProcessResult) {
	log.Printf("📥 [FSM-TURN2] Recebido fornecedor: %s", body)

	var ext groq.ExtractionResult
	ext.Intencao = "registro"
	ext.Atividade = "Compra/Aquisição"
	ext.InsumoCultura, _ = extraction["insumo_cultura"].(string)
	ext.Quantidade = extraction["quantidade"]
	ext.Unidade, _ = extraction["unidade"].(string)

	ext.Fornecedor = body // Turn 2 input

	return finalizeRegistration(ctx, &ext, profile, sbClient, wpClient, ttsClient, from, body, respondWithAudio, startTime, historyManager, phone, modelConfigured)
}

func finalizeRegistration(ctx context.Context, ext *groq.ExtractionResult, profile *supabase.Profile, sbClient ports.DatabaseRepository, _ ports.ChannelSender, _ ports.Synthesizer, _ string, originalBody string, _ bool, startTime time.Time, historyManager *history.Manager, phone string, modelConfigured string) (string, ProcessResult) {
	pmoID := profile.PmoAtivoID

	// 1. Compliance Check (Spatial-Aware) - Reused from fsm.go
	if ext.AlertaOrganico || isProibidoEscancarado(ext.InsumoAplicado) || isProibidoEscancarado(ext.InsumoCultura) {
		// Strict Compliance Logic
		produtoAlvo := ext.InsumoAplicado
		if produtoAlvo == "" {
			produtoAlvo = ext.InsumoCultura
		}

		talhoesExtraidos := ext.Localizacao.TalhoesAplicados
		if len(talhoesExtraidos) == 0 && ext.Localizacao.Talhao != "" {
			talhoesExtraidos = []string{ext.Localizacao.Talhao}
		}

		if len(talhoesExtraidos) == 0 && profile.TemProducaoParalela {
			botResponse := "⚠️ Identifiquei um produto químico, mas como você possui produção paralela, preciso que especifique **em qual talhão** ele foi aplicado."
			return botResponse, ProcessResult{Success: false, Reason: "parallel_prod_missing_context"}
		}

		temOrganicoNoMeio := false
		if len(talhoesExtraidos) > 0 {
			for _, nomeExtraido := range talhoesExtraidos {
				for _, t := range profile.Talhoes {
					if strings.EqualFold(t.Nome, nomeExtraido) && t.ModalidadeProducao != "CONVENCIONAL" {
						temOrganicoNoMeio = true
						break
					}
				}
			}
		} else if profile.ModalidadePredominante != "CONVENCIONAL" {
			temOrganicoNoMeio = true
		}

		if temOrganicoNoMeio {
			botResponse := fmt.Sprintf("🚨 *ALERTA DE NÃO-CONFORMIDADE!*\n\n⚠️ O uso de *%s* é proibido em áreas orgânicas. Registro **BLOQUEADO**.", produtoAlvo)
			recordLog(sbClient, profile, originalBody, botResponse, modelConfigured, "fsm-v4", 0, 0, 0, 0, "alerta_conformidade", nil, startTime, false, nil)
			return botResponse, ProcessResult{Success: false, Reason: "organic_compliance_block"}
		}
	}

	// 2. Database Recording (RPC)
	if ext.Data == "" {
		ext.Data = utils.Hoje(ctx)
	}

	if ext.Atividade == "Compra/Aquisição" {
		// --- Guardrail Determinístico (BusinessEvaluator) ---
		if ActiveBusinessEvaluator != nil {
			evalCtx := guardrails.EvaluationContext{
				PmoID:         pmoID,
				PropriedadeID: profile.PropriedadeAtivaID,
				UserID:        profile.ID,
				Telefone:      phone,
			}

			evalErr := ActiveBusinessEvaluator.EvaluateTransaction(ctx, evalCtx, guardrails.TransactionPayload{
				ValorTotal: parseToFloat(ext.ValorTotal),
				Produto:    ext.InsumoCultura,
			})

			if evalErr != nil {
				log.Printf("🚨 [Guardrail-FSM] Compra REPROVADA: %v", evalErr)
				if rawPayloadID, ok := ctx.Value("raw_payload_id").(string); ok && rawPayloadID != "" {
					_ = sbClient.UpdateRawPayloadStatus(ctx, rawPayloadID, "FAILED", evalErr.Error())
				}
				if historyManager != nil {
					historyManager.ClearFSMState(phone)
				}
				recordLog(sbClient, profile, originalBody, evalErr.Error(), modelConfigured, "fsm-v4", 0, 0, 0, 0, "guardrail_failed", toMap(ext), startTime, false, nil)
				return evalErr.Error(), ProcessResult{Success: false, Reason: "guardrail_blocked"}
			}
		}

		rpcArgs := map[string]interface{}{
			"pmo_id_arg":             pmoID,
			"propriedade_id_arg":     profile.PropriedadeAtivaID,
			"user_id_arg":            profile.ID,
			"produto_arg":            ext.InsumoCultura,
			"quantidade_valor_arg":   parseToFloat(ext.Quantidade),
			"quantidade_unidade_arg": ext.Unidade,
			"fornecedor_arg":         ext.Fornecedor,
			"nota_fiscal_arg":        ext.NotaFiscal,
			"data_compra_arg":        ext.Data,
			"valor_total_arg":        parseToFloat(ext.ValorTotal),
		}
		resp, err := sbClient.RegistrarCompraInsumoRPC(ctx, rpcArgs)
		if err != nil {
			return "❌ Falha técnica ao registrar compra no banco.", ProcessResult{Success: false, Reason: "rpc_http_error"}
		}

		if status, _ := resp["status"].(string); status == "error" {
			log.Printf("❌ [FSM] rpc_registrar_compra_insumo: %v", resp["message"])
			return "❌ Não consegui registrar a compra no banco.", ProcessResult{Success: false, Reason: "rpc_db_error"}
		}

		id := resp["compra_id"]
		if id == nil {
			return "❌ Falha de Persistência: A compra foi processada, mas não retornou um ID. Verifique suas permissões.", ProcessResult{Success: false, Reason: "silent_failure_id_null"}
		}

		// Cleanup State and Feedback
		if historyManager != nil {
			historyManager.ClearFSMState(phone)
		}

		botResponse := fmt.Sprintf("✅ *Compra Registrada com Sucesso!*\n*Item:* %s\n*Qtd:* %v %s\n*Fornecedor:* %s\n*ID:* %v", ext.InsumoCultura, ext.Quantidade, ext.Unidade, ext.Fornecedor, id)
		recordLog(sbClient, profile, originalBody, botResponse, modelConfigured, "fsm-v4", 0, 0, 0, 0, "registro", toMap(ext), startTime, true, nil)

		return botResponse, ProcessResult{Success: true, Reason: "record_saved"}
	}

	// --- Guardrail Determinístico (BusinessEvaluator) ---
	if ActiveBusinessEvaluator != nil {
		evalCtx := guardrails.EvaluationContext{
			PmoID:         pmoID,
			PropriedadeID: profile.PropriedadeAtivaID,
			UserID:        profile.ID,
			Telefone:      phone,
		}

		evalErr := ActiveBusinessEvaluator.EvaluateManejo(ctx, evalCtx, guardrails.ManejoPayload{
			Quantidade:    parseToFloat(ext.Quantidade),
			Unidade:       ext.Unidade,
			Produto:       ext.InsumoCultura,
			TalhaoNome:    ext.Localizacao.Talhao,
			TipoAtividade: ext.Atividade,
		})

		if evalErr != nil {
			log.Printf("🚨 [Guardrail-FSM] Manejo REPROVADO: %v", evalErr)
			if rawPayloadID, ok := ctx.Value("raw_payload_id").(string); ok && rawPayloadID != "" {
				_ = sbClient.UpdateRawPayloadStatus(ctx, rawPayloadID, "FAILED", evalErr.Error())
			}
			if historyManager != nil {
				historyManager.ClearFSMState(phone)
			}
			recordLog(sbClient, profile, originalBody, evalErr.Error(), modelConfigured, "fsm-v4", 0, 0, 0, 0, "guardrail_failed", toMap(ext), startTime, false, nil)
			return evalErr.Error(), ProcessResult{Success: false, Reason: "guardrail_blocked"}
		}
	}

	payload := map[string]interface{}{
		"data":                ext.Data,
		"produto":             ext.InsumoCultura,
		"quantidade_valor":    parseToFloat(ext.Quantidade),
		"quantidade_unidade":  ext.Unidade,
		"talhao_nome":         ext.Localizacao.Talhao,
		"canteiro_ids":        ext.Localizacao.Canteiros,
		"fornecedor":          ext.Fornecedor,
		"insumo_aplicado":     ext.InsumoAplicado,
		"metodo_aplicacao":    ext.Atividade,
		"observacao_original": originalBody,
		"valor_total":         parseToFloat(ext.ValorTotal),
	}
	// A RPC valida `tipo_arg` contra um vocabulario fechado de sete valores e
	// recusa qualquer outro. Passar `ext.Atividade` cru — texto livre do LLM —
	// custou 26 registros perdidos em producao, todos com "aplicacao de composto
	// organico". O texto original nao se perde: continua no payload em
	// `metodo_aplicacao`, que e campo livre.
	tipoOperacao, reconhecido := domain.NormalizeTipoOperacao(ext.Atividade)
	if !reconhecido {
		// Deliberadamente NAO chuta um tipo. Caderno de campo e prova perante
		// certificadora; arquivar uma venda como manejo e pior que perguntar.
		log.Printf("❓ [FSM] Tipo de operacao nao reconhecido: %q", ext.Atividade)
		msg := fmt.Sprintf(
			"Nao consegui identificar que tipo de registro e \"%s\". "+
				"Voce pode me dizer se foi plantio, manejo, colheita, venda, limpeza, propagacao ou compostagem?",
			ext.Atividade)
		return msg, ProcessResult{Success: false, Reason: "tipo_operacao_nao_reconhecido"}
	}

	resp, err := sbClient.RegistrarOperacaoCampoRPC(ctx, map[string]interface{}{
		"pmo_id_arg":         pmoID,
		"propriedade_id_arg": profile.PropriedadeAtivaID,
		"user_id_arg":        profile.ID,
		"tipo_arg":           string(tipoOperacao),
		"payload_arg":        payload,
	}, ext.Data)

	if err != nil {
		return "❌ Falha técnica ao acessar o banco de dados.", ProcessResult{Success: false, Reason: "rpc_http_error"}
	}

	if status, ok := resp["status"].(string); ok && status == "error" {
		return fmt.Sprintf("❌ Erro no Registro: %v", resp["message"]), ProcessResult{Success: false, Reason: "rpc_database_error"}
	}

	id := resp["id"]
	lote := resp["lote"]

	if id == nil {
		return "❌ Falha de Persistência: O registro foi confirmado pela API, mas não retornou um ID (Bloqueio de RLS?). Verifique se você tem permissão nesta fazenda.", ProcessResult{Success: false, Reason: "silent_failure_id_null"}
	}

	// Cleanup State and Feedback
	if historyManager != nil {
		historyManager.ClearFSMState(phone)
	}

	botResponse := fmt.Sprintf("✅ *Registro com Sucesso!*\n*Atividade:* %s\n*Item:* %s\n*Qtd:* %v %s\n*Lote:* %v\n*ID:* %v", ext.Atividade, ext.InsumoCultura, ext.Quantidade, ext.Unidade, lote, id)
	recordLog(sbClient, profile, originalBody, botResponse, modelConfigured, "fsm-v4", 0, 0, 0, 0, "registro", toMap(ext), startTime, true, nil)

	return botResponse, ProcessResult{Success: true, Reason: "record_saved"}
}
