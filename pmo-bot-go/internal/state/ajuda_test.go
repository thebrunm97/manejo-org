package state

import (
	"context"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

func TestPedeAjuda(t *testing.T) {
	for texto, quer := range map[string]bool{
		"ajuda": true, "/ajuda": true, "/HELP": true, "Menu.": true, "Oi, o que você faz?": true, "me ajuda!": true,
		"preciso de ajuda com a lagarta": false, "o que você faz contra pulgão?": false, "oi": false, "": false,
	} {
		if PedeAjuda(texto) != quer {
			t.Errorf("%q: queria %v", texto, quer)
		}
	}
}

func TestAjudaESaudacao(t *testing.T) {
	c, voz := novaConversaSitio(t), &vozContada{}
	c.hist.SetFSMState(telBR, StateAguardandoSitioBR, nil, nil)
	motivo, texto, n := c.falar(voz, telBR, "/ajuda", false)
	if motivo != "ajuda" || n != 0 || !strings.Contains(texto, "mudas de alface") || !strings.Contains(texto, "*modo áudio*") || c.estado() != StateAguardandoSitioBR {
		t.Errorf("motivo=%s áudios=%d estado=%s\n%s", motivo, n, c.estado(), texto)
	}
	if _, texto, n = c.falar(voz, telBR, "menu", true); n != 1 || !strings.Contains(texto, "*modo texto*") {
		t.Errorf("quem recebe áudio ouve a ajuda: áudios=%d\n%s", n, texto)
	}
	if motivo, texto, _ = c.falar(voz, telBR, "oi", false); motivo != "greeting_guard_ultra" || !strings.Contains(texto, "Mande *ajuda*") {
		t.Errorf("saudação: %s\n%s", motivo, texto)
	}

	c.banco.perfil["telefone"] = telMZ
	_, texto, _ = c.falar(voz, telMZ, "ajuda", false)
	if !strings.Contains(texto, "sementeira de milho") || strings.Contains(texto, "mudas") || strings.Contains(texto, "Anotar") {
		t.Errorf("Moçambique:\n%s", texto)
	}
	if _, texto, _ = c.falar(voz, telMZ, "bom dia", false); !strings.Contains(texto, "registar") {
		t.Errorf("saudação de Moçambique:\n%s", texto)
	}
	if !strings.Contains(msgAjuda(telBR, false, true), "sítio em que você ajuda") || !strings.Contains(msgAjuda(telMZ, false, true), "machamba onde ajuda") {
		t.Error("faltou dizer ao ajudante para onde vai o registro")
	}
}

func TestConfirmacaoDeSementeiraEmMocambique(t *testing.T) {
	tc := llm.ChamadaFerramentaAgnostica{Nome: "registrar_propagacao_vegetal", Args: map[string]interface{}{"tipo": "Semeadura", "especies": "Tomate"}}
	if mz := textoPedidoConfirmacao(telMZ, nil, nil, tc); !strings.Contains(mz, "*Tipo:* Sementeira") {
		t.Error(mz)
	}
	if br := textoPedidoConfirmacao(telBR, nil, nil, tc); !strings.Contains(br, "*Tipo:* Semeadura") {
		t.Error(br)
	}
}

func TestAssuntoDasFerramentas(t *testing.T) {
	for _, c := range []struct {
		usadas []string
		quer   string
	}{
		{nil, ""},
		{[]string{"consultar_registros"}, assuntoConsulta},
		{[]string{"consultar_janela_plantio"}, assuntoOrientacao},
		{[]string{"consultar_base_conhecimento", "registrar_plantio"}, ""},
	} {
		if got := assuntoDasFerramentas(c.usadas); got != c.quer {
			t.Errorf("%v: %q, queria %q", c.usadas, got, c.quer)
		}
	}
}

// iaDuvida consulta uma ferramenta (se houver) e responde.
type iaDuvida struct {
	llmConversa
	consultar string
}

func (i *iaDuvida) GenerateContent(context.Context, llm.ContentRequest) (llm.RespostaAgnostica, error) {
	if f := i.consultar; f != "" {
		i.consultar = ""
		return llm.RespostaAgnostica{ToolCalls: []llm.ChamadaFerramentaAgnostica{{ID: "1", Nome: f, Args: map[string]interface{}{"query": "tomate"}}}}, nil
	}
	return llm.RespostaAgnostica{Texto: "Regue cedo, antes do sol forte."}, nil
}
func (i *iaDuvida) ClassifyIntent(context.Context, string) (llm.UnifiedIntentResult, string, error) {
	return llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentRAG}, Confidence: 0.95}, "fake", nil
}

// O aviso sai uma vez, no fim da resposta, e nunca para quem já escolheu.
func TestAvisoDoAudioUmaVez(t *testing.T) {
	const base, clima = "consultar_base_conhecimento", "consultar_previsao_tempo"
	for _, caso := range []struct {
		pref, consultar string
		falou, avisa    bool
	}{
		{"", base, false, true},
		{"", "", false, false},
		{"", clima, false, false},
		{"", clima, true, true},
		{"texto", base, true, false},
		{"automatico", base, true, false},
	} {
		c := novaConversaSitio(t)
		c.banco.perfil["pmo_ativo_id"], c.banco.perfil["propriedade_ativa_id"] = 1, 1
		if caso.pref != "" {
			c.banco.perfil["preferencia_resposta"] = caso.pref
		}
		for vez, avisa := range []bool{caso.avisa, false} {
			ProcessMessage(context.Background(), ports.IncomingEnvelope{From: telBR, Body: "por que a folha do tomate fica amarela?", FalouPorAudio: caso.falou},
				c.sb, nil, c.zap, &iaDuvida{consultar: caso.consultar}, nil, c.mcp, c.hist, nil, RouterConfig{}, nil)
			r := c.zap.textos[len(c.zap.textos)-1]
			if !strings.Contains(r, "Regue cedo") || strings.Contains(r, "🔊 Também posso responder em áudio.") != avisa {
				t.Errorf("%+v, vez %d: %q", caso, vez+1, r)
			}
			if avisa && c.banco.perfil["preferencia_resposta"] != "automatico" {
				t.Errorf("%+v: não gravou que avisou", caso)
			}
		}
	}
}
