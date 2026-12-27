package supabase

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Lembrete é um aviso que o produtor pediu para receber no WhatsApp.
type Lembrete struct {
	ID       string    `json:"id"`
	Telefone string    `json:"telefone"`
	Texto    string    `json:"texto"`
	Quando   time.Time `json:"quando"`
	Tipo     string    `json:"tipo"` // "aviso" e "resumo" vão como estão, sem a moldura de lembrete
	// EnviadoEm só vem preenchido em UltimoLembreteEnviado.
	EnviadoEm time.Time `json:"enviado_em"`
}

// CriarLembrete agenda um lembrete. Repetir o mesmo texto para o mesmo horário
// não cria outro: novo=false, sem erro.
func (c *Client) CriarLembrete(ctx context.Context, userID string, l Lembrete) (novo bool, err error) {
	quando := l.Quando.UTC().Format(time.RFC3339)
	payload, _ := json.Marshal(map[string]string{
		"user_id": userID, "telefone": l.Telefone, "texto": l.Texto,
		"quando": quando, "tentar_em": quando,
	})
	_, err = c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/lembretes", payload)
	if err != nil && strings.Contains(err.Error(), "(409)") && strings.Contains(err.Error(), "23505") {
		return false, nil
	}
	return err == nil, err
}

// ListarLembretes devolve os pendentes do produtor, do mais próximo ao mais distante.
func (c *Client) ListarLembretes(ctx context.Context, userID string) ([]Lembrete, error) {
	body, err := c.doRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(
		"%s/rest/v1/lembretes?user_id=eq.%s&status=eq.pendente&tipo=eq.lembrete&select=id,telefone,texto,quando&order=quando.asc",
		c.config.URL, url.QueryEscape(userID)), nil)
	if err != nil {
		return nil, err
	}
	var out []Lembrete
	return out, json.Unmarshal(body, &out)
}

// LembretesCriadosDesde devolve os pendentes que o produtor pediu a partir de desde.
func (c *Client) LembretesCriadosDesde(ctx context.Context, userID string, desde time.Time) ([]Lembrete, error) {
	body, err := c.doRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(
		"%s/rest/v1/lembretes?user_id=eq.%s&status=eq.pendente&tipo=eq.lembrete&criado_em=gte.%s&select=id,telefone,texto,quando&order=quando.asc",
		c.config.URL, url.QueryEscape(userID), url.QueryEscape(desde.UTC().Format(time.RFC3339))), nil)
	if err != nil {
		return nil, err
	}
	var out []Lembrete
	return out, json.Unmarshal(body, &out)
}

// CancelarLembrete cancela um pendente. O filtro por user_id impede que um id
// de outro produtor seja aceito.
func (c *Client) CancelarLembrete(ctx context.Context, userID, id string) error {
	return c.atualizarLembrete(ctx, fmt.Sprintf("id=eq.%s&user_id=eq.%s&status=eq.pendente", url.QueryEscape(id), url.QueryEscape(userID)),
		map[string]interface{}{"status": "cancelado"})
}

// ReservarLembretes marca e devolve os que já venceram (ver a RPC na migration
// 20261218140000). Cada um deve terminar em LembreteEnviado ou AdiarLembrete.
func (c *Client) ReservarLembretes(ctx context.Context) ([]Lembrete, error) {
	body, err := c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/rpc/reservar_lembretes", []byte(`{}`))
	if err != nil {
		return nil, err
	}
	var out []Lembrete
	return out, json.Unmarshal(body, &out)
}

func (c *Client) LembreteEnviado(ctx context.Context, id string) error {
	return c.atualizarLembrete(ctx, "id=eq."+url.QueryEscape(id),
		map[string]interface{}{"status": "enviado", "enviado_em": time.Now().UTC().Format(time.RFC3339)})
}

// UltimoLembreteEnviado devolve o aviso mais recente que o produtor recebeu
// depois de desde, ou nil.
func (c *Client) UltimoLembreteEnviado(ctx context.Context, userID string, desde time.Time) (*Lembrete, error) {
	body, err := c.doRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(
		"%s/rest/v1/lembretes?user_id=eq.%s&status=eq.enviado&tipo=eq.lembrete&enviado_em=gt.%s&select=id,telefone,texto,quando,enviado_em&order=enviado_em.desc&limit=1",
		c.config.URL, url.QueryEscape(userID), url.QueryEscape(desde.UTC().Format(time.RFC3339))), nil)
	if err != nil {
		return nil, err
	}
	var out []Lembrete
	if err := json.Unmarshal(body, &out); err != nil || len(out) == 0 {
		return nil, err
	}
	return &out[0], nil
}

// AdiarLembrete devolve à fila um lembrete cujo envio falhou.
func (c *Client) AdiarLembrete(ctx context.Context, id string, ate time.Time) error {
	return c.atualizarLembrete(ctx, "id=eq."+url.QueryEscape(id),
		map[string]interface{}{"status": "pendente", "tentar_em": ate.UTC().Format(time.RFC3339)})
}

func (c *Client) atualizarLembrete(ctx context.Context, filtro string, campos map[string]interface{}) error {
	payload, _ := json.Marshal(campos)
	_, err := c.doRequestWithContext(ctx, http.MethodPatch, c.config.URL+"/rest/v1/lembretes?"+filtro, payload)
	return err
}
