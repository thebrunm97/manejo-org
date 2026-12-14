package state

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

type fakeRegistrador struct {
	chamadas []struct {
		userID, versao string
		aceito         bool
		evidencia      map[string]interface{}
	}
	erro error
}

func (f *fakeRegistrador) RegistrarConsentimento(userID, versao string, aceito bool, ev map[string]interface{}) error {
	f.chamadas = append(f.chamadas, struct {
		userID, versao string
		aceito         bool
		evidencia      map[string]interface{}
	}{userID, versao, aceito, ev})
	return f.erro
}

var cfgLigado = termosConfig{Exigir: true, Versao: "2026-12-11", URLBase: "https://app.exemplo.org"}

func perfilPendente() *supabase.Profile {
	return &supabase.Profile{ID: "user-1", TermosVersaoAceita: ""}
}

func msgTexto(body string) ports.IncomingEnvelope {
	return ports.IncomingEnvelope{ID: "wamid-1", From: "5531999990000@s.whatsapp.net", Body: body, RawPayloadID: "raw-1"}
}

func TestClassificarRespostaAceite(t *testing.T) {
	casos := map[string]respostaAceite{
		"ACEITO":         respostaAceito,
		"aceito!":        respostaAceito,
		"  Aceito.  ":    respostaAceito,
		"Sim":            respostaAceito,
		"concordo 👍":     respostaAceito,
		"aceite":         respostaAceito, // Moçambique
		"não aceito":     respostaRecusa,
		"Nao":            respostaRecusa,
		"recuso":         respostaRecusa,
		"plantei alface": respostaOutra,
		"":               respostaOutra,
		// Dentro de frase não conta: viraria aceite/recusa sem a pessoa saber.
		"não aceito pagar esse preço no adubo": respostaOutra,
		"sim, plantei 200 mudas":               respostaOutra,
		"aceito sugestões de adubo":            respostaOutra,
	}
	for entrada, quer := range casos {
		if got := classificarRespostaAceite(entrada); got != quer {
			t.Errorf("classificarRespostaAceite(%q) = %v, queria %v", entrada, got, quer)
		}
	}
}

func TestPrecisaAceite(t *testing.T) {
	desligado := cfgLigado
	desligado.Exigir = false

	if desligado.precisaAceite(perfilPendente()) {
		t.Error("com a trava desligada ninguém deveria ser barrado")
	}
	if !cfgLigado.precisaAceite(perfilPendente()) {
		t.Error("quem nunca aceitou deveria ser barrado")
	}
	if !cfgLigado.precisaAceite(&supabase.Profile{ID: "x", TermosVersaoAceita: "2026-01-01"}) {
		t.Error("versão antiga deveria exigir novo aceite")
	}
	if cfgLigado.precisaAceite(&supabase.Profile{ID: "x", TermosVersaoAceita: "2026-12-11"}) {
		t.Error("quem aceitou a versão vigente não deveria ser barrado")
	}
	if cfgLigado.precisaAceite(nil) {
		t.Error("sem perfil quem cuida é o cadastro, não a trava")
	}
}

func TestHandleAceiteTermos_MensagemQualquerPedeAceiteSemRegistrar(t *testing.T) {
	reg, wp := &fakeRegistrador{}, &mockSender{}
	res, tratado := handleAceiteTermos(cfgLigado, msgTexto("plantei 200 mudas de alface"), "5531999990000", perfilPendente(), reg, wp)

	if !tratado || res.Reason != "termos_pendentes" {
		t.Fatalf("deveria segurar a mensagem e pedir aceite; tratado=%v reason=%q", tratado, res.Reason)
	}
	if len(reg.chamadas) != 0 {
		t.Errorf("não deveria registrar nada, registrou %d", len(reg.chamadas))
	}
	for _, trecho := range []string{"ACEITO", "https://app.exemplo.org/termos", "https://app.exemplo.org/privacidade"} {
		if !strings.Contains(wp.LastMessage, trecho) {
			t.Errorf("pedido de aceite sem %q: %s", trecho, wp.LastMessage)
		}
	}
}

// O áudio não pode ser aberto antes do aceite, nem que a pessoa diga "aceito"
// nele: o que importa é que a voz não sai para transcrição.
func TestHandleAceiteTermos_AudioNaoContaComoResposta(t *testing.T) {
	reg, wp := &fakeRegistrador{}, &mockSender{}
	msg := msgTexto("")
	msg.IsAudio = true
	res, tratado := handleAceiteTermos(cfgLigado, msg, "5531999990000", perfilPendente(), reg, wp)
	if !tratado || res.Reason != "termos_pendentes" || len(reg.chamadas) != 0 {
		t.Fatalf("áudio pendente deveria só receber o pedido; tratado=%v reason=%q registros=%d", tratado, res.Reason, len(reg.chamadas))
	}
}

func TestHandleAceiteTermos_AceitoRegistraComEvidencia(t *testing.T) {
	reg, wp := &fakeRegistrador{}, &mockSender{}
	res, tratado := handleAceiteTermos(cfgLigado, msgTexto("Aceito"), "5531999990000", perfilPendente(), reg, wp)

	if !tratado || res.Reason != "termos_aceitos" {
		t.Fatalf("tratado=%v reason=%q", tratado, res.Reason)
	}
	if len(reg.chamadas) != 1 {
		t.Fatalf("deveria registrar 1 aceite, registrou %d", len(reg.chamadas))
	}
	c := reg.chamadas[0]
	if c.userID != "user-1" || c.versao != "2026-12-11" || !c.aceito {
		t.Errorf("registro errado: %+v", c)
	}
	if c.evidencia["message_id"] != "wamid-1" || c.evidencia["texto"] != "Aceito" || c.evidencia["raw_payload_id"] != "raw-1" {
		t.Errorf("evidência incompleta: %+v", c.evidencia)
	}
	if !strings.Contains(wp.LastMessage, "Aceite registrado") {
		t.Errorf("confirmação inesperada: %s", wp.LastMessage)
	}
}

func TestHandleAceiteTermos_FalhaAoGravarNaoConfirma(t *testing.T) {
	reg, wp := &fakeRegistrador{erro: errors.New("rede")}, &mockSender{}
	res, _ := handleAceiteTermos(cfgLigado, msgTexto("ACEITO"), "5531999990000", perfilPendente(), reg, wp)
	if res.Success || res.Reason != "termos_aceite_falhou" {
		t.Fatalf("falha ao gravar não pode virar sucesso: %+v", res)
	}
	if strings.Contains(wp.LastMessage, "registrado.") {
		t.Errorf("não pode dizer que registrou: %s", wp.LastMessage)
	}
}

func TestHandleAceiteTermos_RecusaRegistraEExplica(t *testing.T) {
	reg, wp := &fakeRegistrador{}, &mockSender{}
	res, _ := handleAceiteTermos(cfgLigado, msgTexto("não aceito"), "5531999990000", perfilPendente(), reg, wp)
	if res.Reason != "termos_recusados" || len(reg.chamadas) != 1 || reg.chamadas[0].aceito {
		t.Fatalf("recusa deveria ser registrada como aceito=false; reason=%q chamadas=%+v", res.Reason, reg.chamadas)
	}
	if !strings.Contains(wp.LastMessage, "ACEITO") {
		t.Errorf("deveria dizer como voltar atrás: %s", wp.LastMessage)
	}
}

func TestHandleAceiteTermos_JaAceitoOuDesligadoSegueOFluxo(t *testing.T) {
	reg, wp := &fakeRegistrador{}, &mockSender{}
	aceito := &supabase.Profile{ID: "user-1", TermosVersaoAceita: "2026-12-11"}
	if _, tratado := handleAceiteTermos(cfgLigado, msgTexto("plantei"), "5531999990000", aceito, reg, wp); tratado {
		t.Error("quem já aceitou deveria seguir o fluxo normal")
	}
	desligado := cfgLigado
	desligado.Exigir = false
	if _, tratado := handleAceiteTermos(desligado, msgTexto("plantei"), "5531999990000", perfilPendente(), reg, wp); tratado {
		t.Error("com a trava desligada ninguém deveria ser barrado")
	}
	if len(wp.Sent) != 0 || len(reg.chamadas) != 0 {
		t.Errorf("nada deveria ser enviado nem registrado: enviados=%d registros=%d", len(wp.Sent), len(reg.chamadas))
	}
}

func TestMensagensDeTermosPorPais(t *testing.T) {
	mz := cfgLigado.mensagemPedidoAceite("258841234567")
	if !strings.Contains(mz, "registar") || strings.Contains(mz, "registrar") {
		t.Errorf("texto de Moçambique deveria usar a grafia de lá: %s", mz)
	}
	br := cfgLigado.avisoAceiteNoCadastro("5531999990000")
	if !strings.Contains(br, "/termos") || !strings.Contains(br, "/privacidade") || !strings.Contains(br, "SIM") {
		t.Errorf("aviso do cadastro incompleto: %s", br)
	}
}

func TestCarregarTermosConfig(t *testing.T) {
	t.Setenv("TERMOS_EXIGIR_ACEITE", "")
	t.Setenv("TERMOS_VERSAO", "")
	t.Setenv("FRONTEND_URL", "https://app.exemplo.org/")
	cfg := carregarTermosConfig()
	if cfg.Exigir || cfg.Versao != TermosVersaoPadrao || cfg.linkTermos() != "https://app.exemplo.org/termos" {
		t.Errorf("padrões errados: %+v", cfg)
	}
	t.Setenv("TERMOS_EXIGIR_ACEITE", "TRUE")
	t.Setenv("TERMOS_VERSAO", "2027-01-01")
	cfg = carregarTermosConfig()
	if !cfg.Exigir || cfg.Versao != "2027-01-01" {
		t.Errorf("variáveis ignoradas: %+v", cfg)
	}
}

// O site mostra a versão dos textos e o bot registra a versão aceita: se as
// duas divergirem, o aceite gravado não corresponde ao texto publicado.
func TestTermosVersaoIgualAoSite(t *testing.T) {
	conteudo, err := os.ReadFile("../../../pmo-frontend/src/pages/legal/legalConfig.ts")
	if err != nil {
		t.Skipf("frontend fora do checkout: %v", err)
	}
	quer := fmt.Sprintf("TERMOS_VERSAO = '%s'", TermosVersaoPadrao)
	if !strings.Contains(string(conteudo), quer) {
		t.Errorf("legalConfig.ts não tem %q: atualize a versão nos dois lugares", quer)
	}
}
