package supabase

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

// DemandaColetiva é o que uma cooperativa quer comprar dos seus produtores.
type DemandaColetiva struct {
	ID                string  `json:"id"`
	Titulo            string  `json:"titulo"`
	Cultura           string  `json:"cultura"`
	QuantidadeTotal   float64 `json:"quantidade_total"`
	Unidade           string  `json:"unidade"`
	DataEntrega       string  `json:"data_entrega"`
	PrecoReferencia   float64 `json:"preco_referencia"`
	ModalidadeExigida string  `json:"modalidade_exigida"`
	Organizacao       struct {
		Nome string `json:"nome"`
	} `json:"organizacoes"`
	// Ofertas traz só a da propriedade consultada: uma ou nenhuma.
	Ofertas []struct {
		Quantidade float64 `json:"quantidade_assumida"`
		Status     string  `json:"status"`
	} `json:"cotas_produtores"`
}

// FetchDemandasPorPropriedade devolve as demandas que ainda aceitam oferta, das
// organizações da propriedade, com a oferta que ela já fez em cada uma.
func (c *Client) FetchDemandasPorPropriedade(ctx context.Context, propID int64, hoje string) ([]DemandaColetiva, error) {
	body, err := c.doRequestWithContext(ctx, http.MethodGet,
		fmt.Sprintf("%s/rest/v1/organizacao_membros?propriedade_id=eq.%d&select=organizacao_id", c.config.URL, propID), nil)
	if err != nil {
		return nil, fmt.Errorf("falha ao buscar vínculos de organização: %w", err)
	}
	var vinculos []struct {
		OrganizacaoID int64 `json:"organizacao_id"`
	}
	if err := json.Unmarshal(body, &vinculos); err != nil {
		return nil, fmt.Errorf("falha ao parsear vínculos: %w", err)
	}
	if len(vinculos) == 0 {
		return nil, nil
	}
	ids := make([]string, len(vinculos))
	for i, v := range vinculos {
		ids[i] = strconv.FormatInt(v.OrganizacaoID, 10)
	}

	// Há duas chaves para organizacoes; a que vale é a de cooperativa_id.
	body, err = c.doRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(
		"%s/rest/v1/demandas_coletivas?cooperativa_id=in.(%s)&status=in.(aberta,em_captacao)&data_entrega=gte.%s&order=data_entrega.asc"+
			"&cotas_produtores.propriedade_id=eq.%d&select=id,titulo,cultura,quantidade_total,unidade,data_entrega,preco_referencia,modalidade_exigida,"+
			"organizacoes!fk_demandas_organizacao(nome),cotas_produtores(quantidade_assumida,status)",
		c.config.URL, strings.Join(ids, ","), url.QueryEscape(hoje), propID), nil)
	if err != nil {
		return nil, fmt.Errorf("falha ao buscar demandas: %w", err)
	}
	var demandas []DemandaColetiva
	if err := json.Unmarshal(body, &demandas); err != nil {
		return nil, fmt.Errorf("falha ao parsear demandas: %w", err)
	}
	return demandas, nil
}

// OfertarDemanda grava a oferta do produtor, ou corrige a que a cooperativa
// ainda não aceitou. Repetir a mesma oferta não cria outra.
func (c *Client) OfertarDemanda(ctx context.Context, userID, demandaID string, propID int64, quantidade float64, observacao string) error {
	payload, _ := json.Marshal(map[string]interface{}{
		"p_demanda_id": demandaID, "p_propriedade_id": propID, "p_quantidade": quantidade,
		"p_observacao": observacao, "p_user_id": userID,
	})
	_, err := c.doRequestWithContext(ctx, http.MethodPost, c.config.URL+"/rest/v1/rpc/ofertar_demanda", payload)
	return err
}
