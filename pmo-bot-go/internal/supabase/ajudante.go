package supabase

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
)

// DonoDosDados é o id sob o qual os dados e a cota ficam: o da própria pessoa
// ou, para quem ajuda no sítio de outra, o do dono. Nunca use para gerar link
// de entrada: ele abriria a conta do dono (ADR-012).
func (p *Profile) DonoDosDados() string {
	if p.DonoID != "" {
		return p.DonoID
	}
	return p.ID
}

// resolverVinculo preenche, só em memória, o sítio de quem ajuda outra pessoa
// (ADR-012). Nada disso vai para o perfil no banco: pmo_ativo_id é permissão em
// quatro policies, e o acesso sobreviveria à remoção do ajudante.
//
// Quem tem plano próprio não é ajudante na primeira versão, e nem é consultado.
// Se a consulta falhar, a pessoa fica como ajudante sem sítio: tratá-la como
// produtor novo abriria o cadastro de uma propriedade que ela não tem.
//
// O pmos! da consulta é necessário: limites_seguranca também liga planos e
// propriedades, e sem dizer por onde ir o PostgREST recusa (PGRST201).
func (c *Client) resolverVinculo(p *Profile) {
	if p.PmoAtivoID != 0 || p.PropriedadeAtivaID != 0 || p.ID == "" {
		return
	}
	body, err := c.doRequest(http.MethodGet, fmt.Sprintf(
		"%s/rest/v1/propriedade_membros?user_id=eq.%s&removido_em=is.null&limit=1&select=propriedade_id,propriedades(user_id,modalidade_predominante,tem_producao_paralela,talhoes(id,nome,modalidade_producao),pmos!pmos_propriedade_id_fkey(id,user_id))",
		c.config.URL, pgVal(p.ID)), nil)
	var vinculos []struct {
		PropriedadeID int64 `json:"propriedade_id"`
		Propriedade   struct {
			Dono                   string   `json:"user_id"`
			ModalidadePredominante string   `json:"modalidade_predominante"`
			TemProducaoParalela    bool     `json:"tem_producao_paralela"`
			Talhoes                []Talhao `json:"talhoes"`
			Pmos                   []struct {
				ID   int64  `json:"id"`
				Dono string `json:"user_id"`
			} `json:"pmos"`
		} `json:"propriedades"`
	}
	if err == nil {
		err = json.Unmarshal(body, &vinculos)
	}
	if err != nil {
		log.Printf("❌ [Ajudante] vínculo de %s não consultado: %v", p.ID, err)
		p.Ajudante = true
		return
	}
	if len(vinculos) == 0 {
		return
	}
	v := vinculos[0]
	p.Ajudante = true
	p.DonoID = v.Propriedade.Dono
	p.PropriedadeAtivaID = v.PropriedadeID
	p.ModalidadePredominante = v.Propriedade.ModalidadePredominante
	p.TemProducaoParalela = v.Propriedade.TemProducaoParalela
	p.Talhoes = v.Propriedade.Talhoes

	// O plano ativo do dono, se for deste sítio; se não, o mais recente dele.
	ativo := c.pmoAtivo(p.DonoID)
	for _, pmo := range v.Propriedade.Pmos {
		if pmo.Dono != p.DonoID {
			continue
		}
		if pmo.ID == ativo {
			p.PmoAtivoID = ativo
			break
		}
		p.PmoAtivoID = max(p.PmoAtivoID, pmo.ID)
	}
}

func (c *Client) pmoAtivo(userID string) int64 {
	body, err := c.doRequest(http.MethodGet, fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s&select=pmo_ativo_id", c.config.URL, pgVal(userID)), nil)
	var r []struct {
		PmoAtivoID int64 `json:"pmo_ativo_id"`
	}
	if err != nil || json.Unmarshal(body, &r) != nil || len(r) == 0 {
		return 0
	}
	return r[0].PmoAtivoID
}
