package state

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func TestRedeDeChegada(t *testing.T) {
	for texto, quer := range map[string]string{
		"Oi, vim pelo Instagram":                "Instagram",
		"oi vim pelo insta":                     "Instagram",
		"Olá! Vi vocês no TikTok":               "TikTok",
		"conheci o ManejoORG pelo tik tok":      "TikTok",
		"Boa noite, encontrei no Facebook":      "Facebook",
		"Oi":                                    "",
		"Vendi 20 caixas pelo Instagram":        "",
		"vim pela estrada e a chuva pegou tudo": "",
		"vi no campo uma lagarta":               "",
		"Quero anunciar no Facebook":            "",
	} {
		if rede, _ := redeDeChegada(texto); rede != quer {
			t.Errorf("%q: %q, queria %q", texto, rede, quer)
		}
	}
}

func TestJaTemConta(t *testing.T) {
	for texto, quer := range map[string]bool{
		"já tenho conta": true, "*Já tenho conta*.": true, "Já tenho.": true, "Sim, já tenho cadastro": true,
		"tenho conta no site": true, "já sou cadastrada": true,
		"ainda não tenho conta": false, "não tenho cadastro": false, "Ana Tenho Silva": false,
		"já tenho 20 pés de couve": false, "tenho conta para pagar, como faço o cadastro do sítio?": false,
	} {
		if got := ehJaTemConta(texto); got != quer {
			t.Errorf("%q: %v, queria %v", texto, got, quer)
		}
	}
}

// numeroNovo é a conversa de um telefone sem cadastro. Devolve também o corpo
// da criação do usuário, onde vai a rede de chegada.
func numeroNovo(t *testing.T) (*conversaSitio, *string) {
	t.Helper()
	c := novaConversaSitio(t)
	c.banco.perfil = nil
	usuario := ""
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/admin/users") {
			b, _ := io.ReadAll(r.Body)
			usuario = string(b)
			io.WriteString(w, `{"id":"u1"}`)
			return
		}
		c.banco.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	t.Cleanup(func() {
		perguntas.Lock()
		delete(perguntas.m, telBR)
		perguntas.Unlock()
		chegadas.Lock()
		delete(chegadas.m, telBR)
		chegadas.Unlock()
	})
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	c.sb = sb
	return c, &usuario
}

func TestChegadaPeloInstagramAteOCadastro(t *testing.T) {
	c, usuario := numeroNovo(t)
	boas := c.espera("Oi, vim pelo Instagram", "onboarding_rede_social", "veio pelo Instagram", "caderno de campo", "*nome completo*", "*já tenho conta*")
	if strings.Contains(boas, "Guardei") || strings.Contains(boas, "vinculado") {
		t.Errorf("boas-vindas: %s", boas)
	}
	// tocar no link de novo repete a pergunta, sem contar como erro
	c.espera("Oi, vim pelo Instagram", "onboarding_rede_social", "*nome completo*")
	c.espera("Ana Souza", "onboarding_nome_direto", "Ana Souza", "*SIM*")
	c.dizer("Sim")
	if !strings.Contains(*usuario, `"canal":"instagram"`) || !strings.Contains(*usuario, `"nome":"Ana Souza"`) {
		t.Errorf("cadastro sem a origem: %s", *usuario)
	}
	if len(c.ia.pediram) != 0 {
		t.Errorf("gastou IA à toa: %q", c.ia.pediram)
	}
	if _, _, ok := PerguntaParaResponder(telBR, c.hist, func() bool { return true }); ok {
		t.Error("a frase do link virou pergunta para responder")
	}
}

func TestChegadaComPerguntaGuarda(t *testing.T) {
	c, _ := numeroNovo(t)
	c.espera("Oi, vim pelo TikTok. Como faço calda bordalesa?", "onboarding_rede_social", "veio pelo TikTok", "Guardei a sua mensagem", "*nome completo*")
}

func TestChegadaDeQuemJaTemConta(t *testing.T) {
	c, _ := numeroNovo(t)
	c.dizer("Oi, vim pelo Instagram")
	c.espera("Já tenho conta", "iniciou_vinculo", "e-mail")
	if c.estado() != StateAguardandoEmail {
		t.Errorf("estado %q", c.estado())
	}
}

// Quem não vem de rede social continua no caminho de sempre.
func TestOiContinuaPerguntandoDaConta(t *testing.T) {
	c, usuario := numeroNovo(t)
	c.espera("Oi", "onboarding_iniciado", "cadastro feito por e-mail")
	c.espera("Não", "iniciou_novo_cadastro", "*nome completo*")
	c.espera("Ana Souza", "onboarding_nome_direto", "Ana Souza")
	c.dizer("Sim")
	if !strings.Contains(*usuario, "whatsapp_onboarding") || strings.Contains(*usuario, "canal") {
		t.Errorf("cadastro: %s", *usuario)
	}
}

func TestBoasVindasRedeEmMocambique(t *testing.T) {
	txt := boasVindasRede("258840000001", "Facebook", "Olá, vim pelo Facebook", "ola,", false)
	for _, quer := range []string{"machamba", "maneio", "já tenho conta"} {
		if !strings.Contains(txt, quer) {
			t.Errorf("faltou %q em:\n%s", quer, txt)
		}
	}
	if strings.Contains(txt, "você") {
		t.Errorf("texto do Brasil em Moçambique:\n%s", txt)
	}
}
