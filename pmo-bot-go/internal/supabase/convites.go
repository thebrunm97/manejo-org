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

// Convite é o pedido do dono de um sítio para outra pessoa ajudar nele (ADR-012).
type Convite struct {
	ID             string     `json:"id"`
	PropriedadeID  int64      `json:"propriedade_id"`
	ConvidadoPor   string     `json:"convidado_por"`
	Telefone       string     `json:"telefone"`
	NomeInformado  string     `json:"nome_informado"`
	Status         string     `json:"status"`
	ExpiraEm       time.Time  `json:"expira_em"`
	EnviadoEm      *time.Time `json:"enviado_em"`
	NomeDeQuemPede string     `json:"convidado_por_nome"` // só o primeiro nome; vem de ReservarConvites
}

// Pendente diz se o convite ainda pode ser respondido.
func (c *Convite) Pendente() bool {
	return c != nil && c.Status == "pendente" && time.Now().Before(c.ExpiraEm)
}

// PessoaDoSitio é quem já ajuda (Convite=false) ou foi convidado e ainda não respondeu.
type PessoaDoSitio struct {
	ID      string `json:"id"` // do vínculo ou do convite
	Nome    string `json:"nome"`
	Final   string `json:"final"` // últimos 4 dígitos do telefone
	Convite bool   `json:"convite"`
}

// rpcConvite chama uma RPC que responde {"status": "..."}.
func (c *Client) rpcConvite(ctx context.Context, nome string, args map[string]interface{}) (status string, enviarEm time.Time, err error) {
	payload, _ := json.Marshal(args)
	body, err := c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/rpc/"+nome, payload)
	if err != nil {
		return "", time.Time{}, err
	}
	var r struct {
		Status   string    `json:"status"`
		EnviarEm time.Time `json:"enviar_em"`
	}
	if err := json.Unmarshal(body, &r); err != nil {
		return "", time.Time{}, err
	}
	if r.Status == "" {
		return "", time.Time{}, fmt.Errorf("%s respondeu sem status", nome)
	}
	return r.Status, r.EnviarEm, nil
}

// ConvidarAjudante cria o convite; os status estão na migration 20261221090000.
func (c *Client) ConvidarAjudante(ctx context.Context, dono string, propriedadeID int64, telefone, nome string) (status string, enviarEm time.Time, err error) {
	return c.rpcConvite(ctx, "convidar_ajudante", map[string]interface{}{
		"p_dono": dono, "p_propriedade_id": propriedadeID, "p_telefone": telefone, "p_nome": nome})
}

// ResponderConvite registra o sim ou o não de quem foi convidado.
func (c *Client) ResponderConvite(ctx context.Context, conviteID, telefone, pessoa string, aceita bool) (string, error) {
	args := map[string]interface{}{"p_convite": conviteID, "p_telefone": telefone, "p_pessoa": nil, "p_aceita": aceita}
	if pessoa != "" {
		args["p_pessoa"] = pessoa
	}
	status, _, err := c.rpcConvite(ctx, "responder_convite", args)
	return status, err
}

// RemoverAjudante encerra o vínculo; por é o dono ou o próprio ajudante.
func (c *Client) RemoverAjudante(ctx context.Context, vinculoID, por string) (string, error) {
	status, _, err := c.rpcConvite(ctx, "remover_ajudante", map[string]interface{}{"p_membro": vinculoID, "p_por": por})
	return status, err
}

func (c *Client) CancelarConvite(ctx context.Context, conviteID, dono string) (string, error) {
	status, _, err := c.rpcConvite(ctx, "cancelar_convite", map[string]interface{}{"p_convite": conviteID, "p_dono": dono})
	return status, err
}

// ReservarConvites marca e devolve os convites a enviar agora. Com id, só
// aquele, e vazio se ele já tiver sido enviado.
func (c *Client) ReservarConvites(ctx context.Context, id string) ([]Convite, error) {
	args := map[string]interface{}{}
	if id != "" {
		args["p_convite"] = id
	}
	payload, _ := json.Marshal(args)
	body, err := c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/rpc/reservar_convites", payload)
	if err != nil {
		return nil, err
	}
	var out []Convite
	return out, json.Unmarshal(body, &out)
}

// ConviteNaoEnviado devolve o convite à fila (três tentativas no total).
func (c *Client) ConviteNaoEnviado(ctx context.Context, id string) error {
	payload, _ := json.Marshal(map[string]string{"p_convite": id})
	_, err := c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/rpc/convite_nao_enviado", payload)
	return err
}

// ConvitePorTelefone devolve o convite mais recente daquele número, em qualquer
// situação, ou nil.
func (c *Client) ConvitePorTelefone(ctx context.Context, telefone string) (*Convite, error) {
	var out []Convite
	err := c.lerLista(ctx, fmt.Sprintf(
		"propriedade_convites?telefone=eq.%s&order=criado_em.desc&limit=1&select=id,propriedade_id,convidado_por,telefone,nome_informado,status,expira_em,enviado_em", url.QueryEscape(telefone)), &out)
	if err != nil || len(out) == 0 {
		return nil, err
	}
	return &out[0], nil
}

// PessoasDoSitio lista quem ajuda e quem foi convidado, nessa ordem.
func (c *Client) PessoasDoSitio(ctx context.Context, propriedadeID int64) ([]PessoaDoSitio, error) {
	var vinculos []struct {
		ID     string `json:"id"`
		UserID string `json:"user_id"`
	}
	if err := c.lerLista(ctx, fmt.Sprintf("propriedade_membros?propriedade_id=eq.%d&removido_em=is.null&order=criado_em.asc&select=id,user_id", propriedadeID), &vinculos); err != nil {
		return nil, err
	}
	var pessoas []PessoaDoSitio
	if len(vinculos) > 0 {
		ids := make([]string, len(vinculos))
		for i, v := range vinculos {
			ids[i] = v.UserID
		}
		var perfis []struct {
			ID       string `json:"id"`
			Nome     string `json:"nome"`
			Telefone string `json:"telefone"`
		}
		if err := c.lerLista(ctx, "profiles?id=in.("+url.QueryEscape(strings.Join(ids, ","))+")&select=id,nome,telefone", &perfis); err != nil {
			return nil, err
		}
		for _, v := range vinculos {
			p := PessoaDoSitio{ID: v.ID}
			for _, perfil := range perfis {
				if perfil.ID == v.UserID {
					p.Nome, p.Final = strings.TrimSpace(perfil.Nome), finalDoTelefone(perfil.Telefone)
				}
			}
			pessoas = append(pessoas, p)
		}
	}
	var convites []Convite
	if err := c.lerLista(ctx, fmt.Sprintf(
		"propriedade_convites?propriedade_id=eq.%d&status=eq.pendente&expira_em=gt.%s&order=criado_em.asc&select=id,telefone,nome_informado",
		propriedadeID, url.QueryEscape(time.Now().UTC().Format(time.RFC3339))), &convites); err != nil {
		return nil, err
	}
	for _, conv := range convites {
		pessoas = append(pessoas, PessoaDoSitio{ID: conv.ID, Nome: conv.NomeInformado, Final: finalDoTelefone(conv.Telefone), Convite: true})
	}
	return pessoas, nil
}

// VinculoDoAjudante devolve o id do vínculo ativo da pessoa, ou "".
func (c *Client) VinculoDoAjudante(ctx context.Context, userID string) (string, error) {
	var out []struct {
		ID string `json:"id"`
	}
	err := c.lerLista(ctx, "propriedade_membros?user_id=eq."+url.QueryEscape(userID)+"&removido_em=is.null&limit=1&select=id", &out)
	if err != nil || len(out) == 0 {
		return "", err
	}
	return out[0].ID, nil
}

// NomeDaPessoa devolve o nome do perfil, ou "".
func (c *Client) NomeDaPessoa(ctx context.Context, userID string) (string, error) {
	var out []struct {
		Nome string `json:"nome"`
	}
	err := c.lerLista(ctx, "profiles?id=eq."+url.QueryEscape(userID)+"&select=nome", &out)
	if err != nil || len(out) == 0 {
		return "", err
	}
	return strings.TrimSpace(out[0].Nome), nil
}

func (c *Client) lerLista(ctx context.Context, caminho string, destino interface{}) error {
	body, err := c.doRequestWithContext(ctx, http.MethodGet, c.config.URL+"/rest/v1/"+caminho, nil)
	if err != nil {
		return err
	}
	return json.Unmarshal(body, destino)
}

func finalDoTelefone(telefone string) string {
	if len(telefone) < 4 {
		return ""
	}
	return telefone[len(telefone)-4:]
}
