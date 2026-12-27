package supabase

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

// ResumoAPreparar é uma pessoa que pediu o resumo e ainda não recebeu o deste sábado.
type ResumoAPreparar struct {
	UserID   string    `json:"user_id"`
	Telefone string    `json:"telefone"`
	Quando   time.Time `json:"quando"`
}

// DefinirResumoSemanal liga ou desliga o resumo de sábado.
func (c *Client) DefinirResumoSemanal(ctx context.Context, userID string, ligado bool) error {
	payload, _ := json.Marshal(map[string]bool{"resumo_semanal": ligado})
	_, err := c.doRequestWithContext(ctx, http.MethodPatch, c.config.URL+"/rest/v1/profiles?id=eq."+pgVal(userID), payload)
	return err
}

// ResumosAPreparar: ver a função na migration 20261227150000.
func (c *Client) ResumosAPreparar(ctx context.Context) ([]ResumoAPreparar, error) {
	body, err := c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/rpc/resumos_a_preparar", []byte(`{}`))
	if err != nil {
		return nil, err
	}
	var out []ResumoAPreparar
	return out, json.Unmarshal(body, &out)
}

// AgendarResumo põe o resumo na fila dos lembretes. Repetir não cria outro.
func (c *Client) AgendarResumo(ctx context.Context, r ResumoAPreparar, texto string) error {
	quando := r.Quando.UTC().Format(time.RFC3339)
	payload, _ := json.Marshal(map[string]string{
		"user_id": r.UserID, "telefone": r.Telefone, "texto": texto,
		"quando": quando, "tentar_em": quando, "tipo": "resumo",
	})
	_, err := c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/lembretes", payload)
	if err != nil && strings.Contains(err.Error(), "(409)") && strings.Contains(err.Error(), "23505") {
		return nil
	}
	return err
}
