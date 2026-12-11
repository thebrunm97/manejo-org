package supabase

import (
	"encoding/json"
	"fmt"
	"net/http"
)

// RegistrarConsentimento grava o aceite (ou a recusa) dos Termos de Uso e da
// Política de Privacidade pela RPC registrar_consentimento (LGPD, auditoria
// B5). Com aceito=true a RPC também atualiza profiles.termos_versao_aceita,
// que é o que o bot consulta para decidir se ainda precisa pedir o aceite.
func (c *Client) RegistrarConsentimento(userID, versao string, aceito bool, evidencia map[string]interface{}) error {
	if evidencia == nil {
		evidencia = map[string]interface{}{}
	}
	corpo, err := json.Marshal(map[string]interface{}{
		"p_user_id":   userID,
		"p_versao":    versao,
		"p_canal":     "whatsapp",
		"p_aceito":    aceito,
		"p_evidencia": evidencia,
	})
	if err != nil {
		return fmt.Errorf("RegistrarConsentimento: marshal: %w", err)
	}

	reqURL := fmt.Sprintf("%s/rest/v1/rpc/registrar_consentimento", c.config.URL)
	if _, err := c.doRequest(http.MethodPost, reqURL, corpo); err != nil {
		return fmt.Errorf("RegistrarConsentimento: RPC falhou: %w", err)
	}
	return nil
}
