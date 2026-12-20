package supabase

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// RegistroIgualRecente procura no caderno um registro do mesmo produto e
// quantidade criado desde `desde`. Devolve quando ele foi criado e por quem (id
// vazio nos registros sem autoria).
//
// Serve para o bot perguntar "já anotei isto, é outro?" quando o produtor
// manda a mesma mensagem duas vezes (reenvio por rede ruim, ou esquecimento).
func (c *Client) RegistroIgualRecente(ctx context.Context, pmoID int64, produto string, qtd float64, desde time.Time) (time.Time, string, bool, error) {
	q := url.Values{}
	q.Set("select", "criado_em,registrado_por")
	q.Set("pmo_id", fmt.Sprintf("eq.%d", pmoID))
	q.Set("produto", "ilike."+produto)
	q.Set("quantidade_valor", "eq."+strconv.FormatFloat(qtd, 'f', -1, 64))
	q.Set("criado_em", "gte."+desde.UTC().Format(time.RFC3339))
	q.Set("order", "criado_em.desc")
	q.Set("limit", "1")

	body, err := c.doRequestWithContext(ctx, http.MethodGet, c.config.URL+"/rest/v1/caderno_campo?"+q.Encode(), nil)
	if err != nil {
		return time.Time{}, "", false, fmt.Errorf("RegistroIgualRecente: %w", err)
	}
	var linhas []struct {
		CriadoEm time.Time `json:"criado_em"`
		Por      string    `json:"registrado_por"`
	}
	if err := json.Unmarshal(body, &linhas); err != nil {
		return time.Time{}, "", false, fmt.Errorf("RegistroIgualRecente: %w", err)
	}
	if len(linhas) == 0 {
		return time.Time{}, "", false, nil
	}
	return linhas[0].CriadoEm, linhas[0].Por, true, nil
}

// PrimeiroNome devolve o primeiro nome da pessoa, ou vazio.
func (c *Client) PrimeiroNome(ctx context.Context, userID string) string {
	body, err := c.doRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s&select=nome", c.config.URL, pgVal(userID)), nil)
	var r []struct {
		Nome string `json:"nome"`
	}
	if err != nil || json.Unmarshal(body, &r) != nil || len(r) == 0 {
		return ""
	}
	nome, _, _ := strings.Cut(strings.TrimSpace(r[0].Nome), " ")
	return nome
}
