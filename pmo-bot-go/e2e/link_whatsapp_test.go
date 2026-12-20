//go:build e2e

package e2e

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"
)

// Conta criada pelo WhatsApp (só telefone) entra no app pelo link. Usa o GoTrue
// real do staging, porque o defeito estava na configuração dele: o login por
// telefone é desligado, e nenhum mock mostrava isso. A conta de teste é apagada.
func TestLinkDeContaSoComTelefoneE2E(t *testing.T) {
	client := SetupSupabaseClient(t)
	telefone := fmt.Sprintf("5500%09d", time.Now().UnixNano()%1_000_000_000)
	conta, err := client.CreateAuthUserByPhone(telefone, map[string]interface{}{"nome": "Teste do link"})
	if err != nil {
		t.Fatalf("criar conta de teste: %v", err)
	}
	defer func() {
		if err := client.DeleteAuthUser(conta.ID); err != nil {
			t.Errorf("apagar a conta de teste %s: %v", conta.ID, err)
		}
	}()

	// Duas vezes: no primeiro acesso a conta ganha o e-mail técnico; no
	// segundo, já tem.
	for _, acesso := range []string{"primeiro", "segundo"} {
		codigo, err := client.GenerateOpaqueToken(conta.ID)
		if err != nil {
			t.Fatalf("%s acesso, gerar o link: %v", acesso, err)
		}
		userID, err := client.ExchangeOpaqueToken(codigo)
		if err != nil {
			t.Fatalf("%s acesso, trocar o código: %v", acesso, err)
		}
		sessao, err := client.SessaoSemTrocarSenha(userID)
		if err != nil {
			t.Fatalf("%s acesso, emitir a sessão: %v", acesso, err)
		}
		if sessao.RefreshToken == "" {
			t.Errorf("%s acesso: sessão sem refresh_token", acesso)
		}
		if dono := donoDaSessao(t, sessao.AccessToken); dono != conta.ID {
			t.Errorf("%s acesso: a sessão é de %q, não de %q", acesso, dono, conta.ID)
		}
	}
}

// donoDaSessao pergunta ao GoTrue de quem é o token, como o app faz ao abrir.
func donoDaSessao(t *testing.T, accessToken string) string {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, os.Getenv("SUPABASE_URL")+"/auth/v1/user", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("apikey", os.Getenv("SUPABASE_KEY"))
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := (&http.Client{Timeout: 15 * time.Second}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var u struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("token recusado (status %d): %v", resp.StatusCode, err)
	}
	return u.ID
}
