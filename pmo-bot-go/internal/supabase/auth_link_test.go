package supabase

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Usuário com e-mail entra pelo magiclink e a senha dele não é tocada.
func TestSessaoSemTrocarSenha_EmailNaoTrocaSenha(t *testing.T) {
	trocouSenha := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/auth/v1/admin/users/u1":
			w.Write([]byte(`{"id":"u1","email":"p@x.org","phone":"258841234567"}`))
		case r.Method == http.MethodPut:
			trocouSenha = true
		case r.URL.Path == "/auth/v1/admin/generate_link":
			var b map[string]string
			json.NewDecoder(r.Body).Decode(&b)
			if b["type"] != "magiclink" || b["email"] != "p@x.org" {
				t.Errorf("generate_link payload: %v", b)
			}
			w.Write([]byte(`{"id":"u1","hashed_token":"h123"}`))
		case r.URL.Path == "/auth/v1/verify":
			var b map[string]string
			json.NewDecoder(r.Body).Decode(&b)
			if b["token_hash"] != "h123" {
				t.Errorf("verify payload: %v", b)
			}
			w.Write([]byte(`{"access_token":"a","refresh_token":"r","expires_in":3600}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()
	c, _ := NewClient(Config{URL: srv.URL, Key: "k"})

	s, err := c.SessaoSemTrocarSenha("u1")
	if err != nil {
		t.Fatal(err)
	}
	if s.AccessToken != "a" || s.RefreshToken != "r" {
		t.Errorf("sessão: %+v", s)
	}
	if trocouSenha {
		t.Error("não podia trocar a senha de quem tem e-mail")
	}
}

// Conta criada pelo WhatsApp só tem telefone: no primeiro acesso ganha um e-mail
// técnico e entra pelo mesmo magiclink, sem senha nem login por telefone (que é
// desligado no projeto e devolvia 422).
func TestSessaoSemTrocarSenha_SoTelefoneGanhaEmailTecnico(t *testing.T) {
	email := ""
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		corpo, _ := io.ReadAll(r.Body)
		var b map[string]interface{}
		json.Unmarshal(corpo, &b)
		usuario := func() {
			json.NewEncoder(w).Encode(map[string]string{"id": "u1", "phone": "5511999999999", "email": email})
		}
		switch r.Method + " " + r.URL.Path {
		case "GET /auth/v1/admin/users/u1":
			usuario()
		case "PUT /auth/v1/admin/users/u1":
			if _, trocou := b["password"]; trocou || b["email_confirm"] != true {
				t.Errorf("atualização da conta: %v", b)
			}
			email, _ = b["email"].(string)
			usuario()
		case "POST /auth/v1/admin/generate_link":
			if email == "" || b["email"] != email {
				t.Errorf("link pedido para %v, conta com %q", b["email"], email)
			}
			w.Write([]byte(`{"hashed_token":"h1"}`))
		case "POST /auth/v1/verify":
			w.Write([]byte(`{"access_token":"a","refresh_token":"r"}`))
		default:
			if strings.HasPrefix(r.URL.Path, "/auth/") {
				t.Errorf("chamada inesperada: %s %s", r.Method, r.URL.Path)
			}
			w.WriteHeader(http.StatusUnprocessableEntity)
		}
	}))
	defer srv.Close()
	c, _ := NewClient(Config{URL: srv.URL, Key: "k"})

	s, err := c.SessaoSemTrocarSenha("u1")
	if err != nil || s.AccessToken != "a" {
		t.Fatalf("sessão %+v, erro %v", s, err)
	}
	if !strings.HasSuffix(email, ".invalid") || strings.Contains(email, "999999999") {
		t.Errorf("e-mail técnico: %q", email)
	}
	primeiro := email
	if _, err := c.SessaoSemTrocarSenha("u1"); err != nil || email != primeiro {
		t.Errorf("segundo acesso: e-mail %q, erro %v", email, err)
	}
}
