package supabase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
)

// ErrPlanoMudou: alguém mudou no aplicativo um campo que a conversa ia gravar.
var ErrPlanoMudou = errors.New("o plano mudou durante a conversa")

// CadernoDoPlano resume o último ano do caderno, para sugerir respostas.
type CadernoDoPlano struct {
	Plantios         int      `json:"plantios,omitempty"`
	Manejos          int      `json:"manejos,omitempty"`
	Compras          int      `json:"compras,omitempty"`
	Colheitas        int      `json:"colheitas,omitempty"`
	ColheitasComLote int      `json:"colheitas_com_lote,omitempty"`
	Vendas           int      `json:"vendas,omitempty"`
	Compradores      []string `json:"compradores,omitempty"`
}

// PlanoParaConversa traz as seções preenchidas pelo WhatsApp. Só para a pessoa
// dona do plano: a RPC recusa as outras.
type PlanoParaConversa struct {
	Nome     string                     `json:"nome"`
	Secoes   map[string]json.RawMessage `json:"secoes"`
	Rascunho json.RawMessage            `json:"rascunho"`
	Caderno  CadernoDoPlano             `json:"caderno"`
}

func (c *Client) rpcDoPlano(ctx context.Context, nome string, args map[string]interface{}) ([]byte, error) {
	payload, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	return c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/rpc/"+nome, payload)
}

func (c *Client) PlanoParaConversa(ctx context.Context, pmoID int64, pessoa string) (p PlanoParaConversa, err error) {
	body, err := c.rpcDoPlano(ctx, "plano_para_conversa", map[string]interface{}{"p_pmo_id": pmoID, "p_pessoa": pessoa})
	if err != nil {
		return p, err
	}
	if err = json.Unmarshal(body, &p); err != nil {
		return p, fmt.Errorf("plano: %w", err)
	}
	if p.Secoes == nil {
		return p, errors.New("plano: resposta sem seções")
	}
	return p, nil
}

func (c *Client) GuardarRascunhoDoPlano(ctx context.Context, pmoID int64, pessoa string, conteudo interface{}) error {
	_, err := c.rpcDoPlano(ctx, "guardar_rascunho_do_plano", map[string]interface{}{"p_pmo_id": pmoID, "p_pessoa": pessoa, "p_conteudo": conteudo})
	return err
}

// SalvarSecaoDoPlano grava só os campos informados. visto é a seção como estava
// quando foi lida; ErrPlanoMudou se um desses campos já não é o mesmo.
func (c *Client) SalvarSecaoDoPlano(ctx context.Context, pmoID int64, pessoa, secao string, campos map[string]interface{}, visto json.RawMessage) error {
	args := map[string]interface{}{"p_pmo_id": pmoID, "p_pessoa": pessoa, "p_secao": secao, "p_campos": campos, "p_visto": nil}
	if len(visto) > 0 {
		args["p_visto"] = visto
	}
	body, err := c.rpcDoPlano(ctx, "salvar_secao_do_plano", args)
	if err != nil {
		return err
	}
	var res struct {
		Status string `json:"status"`
	}
	if err := json.Unmarshal(body, &res); err != nil {
		return fmt.Errorf("salvar seção: %w", err)
	}
	switch res.Status {
	case "salvo":
		return nil
	case "mudou":
		return ErrPlanoMudou
	}
	return fmt.Errorf("salvar seção: resposta inesperada %q", res.Status)
}
