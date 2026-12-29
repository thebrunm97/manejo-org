package mcp

import (
	"github.com/thebrunm97/pmo-bot-go/internal/domain"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// ferramentasDoAjudante é o que quem ajuda no sítio de outra pessoa pode usar
// (ADR-012). É lista de permissão: ferramenta nova nasce proibida. As que gravam
// passam por uma das cinco RPCs que conferem o vínculo no banco; não inclua uma
// que escreva direto na tabela.
var ferramentasDoAjudante = map[string]bool{
	"registrar_plantio":            true,
	"RegistrarPlantio":             true,
	"registrar_manejo_campo":       true,
	"registrar_colheita":           true,
	"registrar_avicultura":         true,
	"registrar_compostagem":        true,
	"registrar_limpeza":            true,
	"registrar_propagacao_vegetal": true,
	"registrar_compra_insumo":      true,
	"registrar_venda":              true,
	"registrar_despesa":            true,
	"registrar_receita":            true,

	"consultar_registros":            true,
	"consultar_avicultura":           true,
	"consultar_dados_fazenda":        true,
	"consultar_previsao_tempo":       true,
	"consultar_janela_plantio":       true,
	"consultar_base_conhecimento":    true,
	"ConsultarLeiOrganica_RAG":       true,
	"calcular_recomendacao_adubacao": true,
	"consultar_solo_ideal":           true,

	"agendar_lembrete":    true,
	"consultar_lembretes": true,
	"cancelar_lembrete":   true,
}

// Barrada diz se a pessoa é ajudante e a ferramenta é só do dono.
func Barrada(profile *supabase.Profile, ferramenta string) bool {
	return profile != nil && profile.Ajudante && !ferramentasDoAjudante[ferramenta]
}

// LoteBarrado é a mesma regra para os itens de um rascunho de vários registros,
// que o banco grava sem passar por CallTool.
func LoteBarrado(profile *supabase.Profile, itens []domain.BatchMutationItem) bool {
	if profile == nil || !profile.Ajudante {
		return false
	}
	for _, it := range itens {
		switch domain.MutationType(it.Type) {
		case domain.MutationTypeCadernoCampo, domain.MutationTypeCompraInsumo, domain.MutationTypeTransacaoRateio:
		default:
			return true
		}
	}
	return false
}

// TextoSoDono é a resposta a um pedido que o ajudante não pode fazer.
func TextoSoDono(phone string) string {
	if ehMZ(phone) {
		return "Isso só a pessoa responsável pela machamba pode ver ou mudar. Você pode registar o trabalho (sementeira, manejo, colheita, compra, venda) e consultar os registos."
	}
	return "Isso só a pessoa responsável pelo sítio pode ver ou mudar. Você pode registrar o trabalho (plantio, manejo, colheita, compra, venda) e consultar os registros."
}
