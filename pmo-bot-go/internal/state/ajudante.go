package state

import (
	"slices"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// respostaAoAjudante barra o que é só do dono antes dos cadastros guiados e da
// escolha de propriedade, que gravariam no perfil de quem só ajuda (ADR-012).
// Texto vazio: a mensagem segue o caminho normal, com o sítio do dono.
func respostaAoAjudante(profile *supabase.Profile, phone, body string, hist *history.Manager) (texto, motivo string) {
	if profile.PmoAtivoID == 0 {
		if profile.DonoID == "" {
			return porPais(phone, "Não consegui abrir os dados do sítio agora. Pode mandar de novo daqui a alguns minutos?",
				"Não consegui abrir os dados da machamba agora. Pode mandar de novo daqui a alguns minutos?"), "ajudante_vinculo_indisponivel"
		}
		return porPais(phone, "O cadastro do sítio ainda não está completo. Peça à pessoa responsável para terminar, e depois é só me mandar de novo.",
			"O cadastro da machamba ainda não está completo. Peça à pessoa responsável para terminar, e depois é só mandar de novo."), "ajudante_sem_plano"
	}
	// Cadastro começado antes de virar ajudante não continua.
	if hist != nil {
		if st, _, _ := hist.GetFSMState(phone); ehEstadoSitioBR(st) || ehEstadoPlano(st) || st == StateEscolhendoFormato || st == StateAguardandoMachambaMZ || st == StateAguardandoFazenda {
			hist.ClearFSMState(phone)
		}
	}
	if pedeCadastroBR(body) || querPreencherPlano(body) || slices.Contains([]string{"/trocar", "/fazenda"}, strings.ToLower(strings.TrimSpace(body))) {
		return mcp.TextoSoDono(phone), "ajudante_barrado"
	}
	return "", ""
}
