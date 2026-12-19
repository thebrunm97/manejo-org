//go:build e2e

package e2e

import (
	"strings"
	"testing"
)

// Produtor novo conta o nome e a propriedade na mesma frase. A IA tem de
// separar o nome, que vira o cadastro oficial. O teste responde "Não" na
// conferência: nenhuma conta é criada.
func TestCadastroSeparaNomeDaPropriedadeE2E(t *testing.T) {
	for _, c := range []struct{ caso, telefone, frase string }{
		{"brasil", TestPhoneNovo, "Meu nome é Maria Teste da Silva, tenho o Sítio Boa Vista, de 3 hectares"},
		{"mocambique", TestPhoneNovoMZ, "Chamo-me Maria Teste da Silva, a minha machamba é a Boa Vista, com 3 hectares"},
	} {
		t.Run(c.caso, func(t *testing.T) {
			client := SetupSupabaseClient(t)
			TeardownE2E(t, client)
			defer TeardownE2E(t, client)
			semPerfil := func() {
				t.Helper()
				if n := len(restGet(t, "profiles?telefone=eq."+c.telefone+"&select=id")); n != 0 {
					t.Fatalf("o número de teste %s tem %d perfil(is) no staging; deveria não ter nenhum", c.telefone, n)
				}
			}
			semPerfil()

			bot := novoBotE2E(t, client)
			conversar := func(n int, texto string) string {
				t.Helper()
				bot.enviarDe(t, c.telefone, texto)
				msgs := bot.esperarResposta(t, n)
				if len(msgs) < n {
					t.Fatalf("o bot não respondeu a %q em %s", texto, esperaProcessamento)
				}
				return msgs[len(msgs)-1]
			}

			conversar(1, "Oi")
			conversar(2, "Não")
			conferencia := conversar(3, c.frase)
			if !strings.Contains(conferencia, "Maria Teste da Silva") || !strings.Contains(conferencia, "Nome:") {
				t.Errorf("a conferência deveria mostrar o nome extraído: %s", conferencia)
			}
			if strings.Contains(conferencia, "Boa Vista") {
				t.Errorf("a propriedade foi parar no nome: %s", conferencia)
			}
			conversar(4, "Não")
			semPerfil()
		})
	}
}
