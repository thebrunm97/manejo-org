package state

import (
	"context"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func TestNomeDaApresentacao(t *testing.T) {
	for texto, quer := range map[string]string{
		"Meu nome é João da Silva Neto":        "João da Silva Neto",
		"Olá! O meu nome é Ana Macuácua.":      "Ana Macuácua",
		"me chamo Beatriz":                     "Beatriz",
		"Boa tarde, eu me chamo Ahmed Mesalam": "Ahmed Mesalam",
		"me chamo Ana e quero ajuda":           "",
		"me chamo Ana do sítio Sol":            "",
		"meu nome é Ana, tenho 3 hectares":     "",
		"me chamo Ana produtora":               "",
		"Ana Silva":                            "",
		"como me chamo no cadastro?":           "",
	} {
		if got := nomeDaApresentacao(texto); got != quer {
			t.Errorf("nomeDaApresentacao(%q) = %q, queria %q", texto, got, quer)
		}
	}
}

// O texto que vai à IA não leva o que identifica a conta.
func TestPromptSemDadosDaConta(t *testing.T) {
	p := &supabase.Profile{ID: "0f3c-conta", Nome: "Ana Silva", Telefone: "5534999998888", PropriedadeAtivaID: 7, PmoAtivoID: 9}
	s := NewPromptManager().BuildSystemInstruction(p, "", "", "", "", RouterResult{})
	for _, dado := range []string{p.ID, p.Nome, p.Telefone} {
		if strings.Contains(s, dado) {
			t.Errorf("o prompt leva %q", dado)
		}
	}
	if !strings.Contains(s, "propriedade_id: 7") || !strings.Contains(s, "pmo_id: 9") {
		t.Error("o contexto da propriedade sumiu do prompt")
	}
}

// O endereço escondido não vira nome do sítio.
func TestEnderecoNoCadastroDoSitio(t *testing.T) {
	f := &fluxoSitioBR{municipios: novaConversaSitio(t).mcp}
	body := guardrails.RedactPII("Rua das Flores, 123, Uberlândia MG, Sítio Sol")
	d, _ := f.interpretarSitio(context.Background(), cadastroSitio{}, StateAguardandoSitioBR, body)
	if d != (dadosSitio{"Uberlândia", "MG", "Sítio Sol"}) {
		t.Errorf("%q virou %+v", body, d)
	}
}
