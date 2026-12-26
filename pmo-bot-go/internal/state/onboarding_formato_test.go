package state

import (
	"context"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

func TestFormatoEscolhido(t *testing.T) {
	for texto, quer := range map[string]ports.ResponsePreference{
		"Áudio.": ports.PreferenceAudio, "por áudio, por favor": ports.PreferenceAudio, "texto e áudio": ports.PreferenceAudio,
		"os dois": ports.PreferenceAudio, "não sei ler": ports.PreferenceAudio, "quero áudio": ports.PreferenceAudio,
		"Texto": ports.PreferenceText, "por escrito": ports.PreferenceText, "não quero áudio": ports.PreferenceText,
		"texto, sem áudio": ports.PreferenceText, "tanto faz": ports.PreferenceText,
		"sim": "", "vai chover amanhã?": "", "mandei um áudio ontem para vocês e ninguém respondeu": "",
	} {
		if got, ok := formatoEscolhido(texto); got != quer || ok != (quer != "") {
			t.Errorf("%q: %q %v, queria %q", texto, got, ok, quer)
		}
	}
}

// falar manda uma mensagem com o TTS ligado e devolve o motivo, o texto e
// quantos áudios saíram.
func (c *conversaSitio) falar(voz *vozContada, de, texto string, comAudio bool) (string, string, int) {
	antes := len(voz.textos)
	res := ProcessMessage(context.Background(), ports.IncomingEnvelope{From: de, Body: texto, RespondWithAudio: comAudio, HasExplicitResponseMode: true},
		c.sb, nil, c.zap, c.ia, voz, c.mcp, c.hist, nil, RouterConfig{}, nil)
	texto = ""
	for i := len(c.zap.textos) - 1; i >= 0 && texto == ""; i-- {
		texto = c.zap.textos[i] // o envelope do áudio vem sem texto
	}
	return res.Reason, texto, len(voz.textos) - antes
}

func TestCadastroPerguntaTextoOuAudio(t *testing.T) {
	for _, caso := range []struct {
		tel, resposta, motivo, gravado, segue, estado string
		audios                                        int
	}{
		{telBR, "Áudio.", "formato_audio", "audio", "fica *Chácara Recanto*", StateAguardandoSitioBR, 1},
		{telBR, "quero áudio", "formato_audio", "audio", "fica *Chácara Recanto*", StateAguardandoSitioBR, 1},
		{telBR, "texto", "formato_texto", "texto", "fica *Chácara Recanto*", StateAguardandoSitioBR, 0},
		{telBR, "depois", "formato_adiado", "", "fica *Chácara Recanto*", StateAguardandoSitioBR, 0},
		{"258841234567", "audio", "formato_audio", "audio", "distrito e província", StateAguardandoMachambaMZ, 1},
	} {
		c, voz := novaConversaSitio(t), &vozContada{}
		perfil := map[string]interface{}{"id": "u1", "nome": "Ana Souza", "telefone": caso.tel}
		c.banco.perfil = nil
		c.hist.SetFSMState(caso.tel, StateConfirmandoCadastro, contextoDosDados(DadosCadastro{Nome: "Ana Souza", PropriedadeNome: "Chácara Recanto"}), nil)

		motivo, texto, n := c.falar(voz, caso.tel, "sim", false)
		if st, _, _ := c.hist.GetFSMState(caso.tel); motivo != "onboarding_concluido" || n != 1 || st != StateEscolhendoFormato || !strings.Contains(texto, "Ana!") || !strings.Contains(texto, "*ÁUDIO*") {
			t.Fatalf("pergunta: motivo=%s áudios=%d estado=%s\n%s", motivo, n, st, texto)
		}
		c.banco.perfil = perfil
		motivo, texto, n = c.falar(voz, caso.tel, caso.resposta, false)
		st, _, _ := c.hist.GetFSMState(caso.tel)
		gravado, _ := perfil["preferencia_resposta"].(string)
		if motivo != caso.motivo || gravado != caso.gravado || st != caso.estado || n != caso.audios || !strings.Contains(texto, caso.segue) {
			t.Errorf("%q: motivo=%s gravado=%q estado=%s áudios=%d\n%s", caso.resposta, motivo, gravado, st, n, texto)
		}
	}
}

func TestFormatoNaoPrendeOProdutor(t *testing.T) {
	c, voz := novaConversaSitio(t), &vozContada{}
	c.hist.SetFSMState(telBR, StateEscolhendoFormato, map[string]interface{}{"sitio": "", "tentativas_formato": "0"}, nil)
	if m, _, _ := c.falar(voz, telBR, "sim", false); m != "formato_nao_entendido" || c.estado() != StateEscolhendoFormato {
		t.Fatalf("motivo %s estado %s", m, c.estado())
	}
	if m, texto, _ := c.falar(voz, telBR, "sim", false); m != "formato_padrao" || c.estado() != StateAguardandoSitioBR || !strings.Contains(texto, "município") {
		t.Fatalf("motivo %s estado %s\n%s", m, c.estado(), texto)
	}

	c.hist.SetFSMState(telBR, StateEscolhendoFormato, map[string]interface{}{"tentativas_formato": "0"}, nil)
	m, texto, _ := c.falar(voz, telBR, "qual o espaçamento do repolho?", false)
	if strings.HasPrefix(m, "formato_") || c.estado() == StateEscolhendoFormato {
		t.Errorf("outro assunto ficou preso: motivo %s estado %s\n%s", m, c.estado(), texto)
	}
}
