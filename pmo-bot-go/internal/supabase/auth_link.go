package supabase

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// dominioEmailTecnico é o domínio dos e-mails internos dados a quem se cadastrou
// pelo WhatsApp. ".invalid" é reservado (RFC 2606) e nunca existe na internet:
// ninguém pode registrá-lo para receber um link de acesso dessas contas. O
// frontend esconde esses endereços (src/utils/emailTecnico.ts).
const dominioEmailTecnico = "whatsapp.manejoorg.invalid"

// SessaoSemTrocarSenha emite uma sessão para o usuário do link do WhatsApp sem
// mexer na senha dele: admin generate_link (magiclink, sem enviar e-mail) +
// verify, que devolve a sessão direto.
//
// O GoTrue não gera magiclink sem e-mail, e o login por telefone fica desligado
// no projeto. Por isso, quem só tem telefone ganha um e-mail técnico no primeiro
// acesso. Nenhum código é pedido nem enviado: ter recebido o link no próprio
// WhatsApp já prova a posse do número.
func (c *Client) SessaoSemTrocarSenha(userID string) (*AuthSession, error) {
	user, err := c.buscarAuthUser(userID)
	if err != nil {
		return nil, err
	}
	email := strings.TrimSpace(user.Email)
	if email == "" {
		if email, err = c.darEmailTecnico(userID); err != nil {
			return nil, fmt.Errorf("SessaoSemTrocarSenha: %w", err)
		}
	}

	var link struct {
		HashedToken string `json:"hashed_token"`
		Properties  struct {
			HashedToken string `json:"hashed_token"`
		} `json:"properties"`
	}
	if err := c.postAuth("/auth/v1/admin/generate_link", map[string]string{"type": "magiclink", "email": email}, true, &link); err != nil {
		return nil, fmt.Errorf("SessaoSemTrocarSenha: generate_link: %w", err)
	}
	hash := link.HashedToken
	if hash == "" {
		hash = link.Properties.HashedToken
	}
	if hash == "" {
		return nil, fmt.Errorf("SessaoSemTrocarSenha: generate_link sem hashed_token")
	}

	var sessao AuthSession
	if err := c.postAuth("/auth/v1/verify", map[string]string{"type": "magiclink", "token_hash": hash}, false, &sessao); err != nil {
		return nil, fmt.Errorf("SessaoSemTrocarSenha: verify: %w", err)
	}
	return &sessao, nil
}

// darEmailTecnico grava o e-mail interno de uma conta que só tem telefone. Usa o
// id da conta, e não o número, para o telefone não aparecer em mais um lugar.
func (c *Client) darEmailTecnico(userID string) (string, error) {
	email := userID + "@" + dominioEmailTecnico
	var u AuthUser
	err := c.chamarAuth(http.MethodPut, "/auth/v1/admin/users/"+userID,
		map[string]interface{}{"email": email, "email_confirm": true}, true, &u)
	if err != nil {
		return "", fmt.Errorf("e-mail técnico: %w", err)
	}
	if !strings.EqualFold(u.Email, email) {
		return "", fmt.Errorf("e-mail técnico não foi gravado")
	}
	return u.Email, nil
}

func (c *Client) buscarAuthUser(userID string) (*AuthUser, error) {
	req, err := http.NewRequest(http.MethodGet, fmt.Sprintf("%s/auth/v1/admin/users/%s", c.config.URL, userID), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", c.config.Key)
	req.Header.Set("Authorization", "Bearer "+c.config.Key)
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("buscarAuthUser: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		corpo, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("buscarAuthUser: supabase (%d): %s", resp.StatusCode, corpo)
	}
	var u AuthUser
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil {
		return nil, fmt.Errorf("buscarAuthUser: %w", err)
	}
	return &u, nil
}

func (c *Client) postAuth(caminho string, payload interface{}, admin bool, destino interface{}) error {
	return c.chamarAuth(http.MethodPost, caminho, payload, admin, destino)
}

// chamarAuth manda JSON ao GoTrue. admin=true manda a service key como Bearer.
func (c *Client) chamarAuth(metodo, caminho string, payload interface{}, admin bool, destino interface{}) error {
	corpo, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequest(metodo, c.config.URL+caminho, bytes.NewReader(corpo))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", c.config.Key)
	req.Header.Set("Content-Type", "application/json")
	if admin {
		req.Header.Set("Authorization", "Bearer "+c.config.Key)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	resposta, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("supabase (%d): %s", resp.StatusCode, resposta)
	}
	return json.Unmarshal(resposta, destino)
}
