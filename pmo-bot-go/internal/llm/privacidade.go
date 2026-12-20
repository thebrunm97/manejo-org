package llm

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
)

// RecusarColetaDeDados põe no corpo de uma chamada à OpenRouter a exigência de
// provedor que não guarde nem treine com os dados. Sem isso vale o padrão de
// lá, "allow". Mantém as outras preferências de provedor que já existirem.
func RecusarColetaDeDados(corpo map[string]interface{}) {
	provedor, _ := corpo["provider"].(map[string]interface{})
	if provedor == nil {
		provedor = map[string]interface{}{}
		corpo["provider"] = provedor
	}
	provedor["data_collection"] = "deny"
}

// recusarColetaNoPedido aplica RecusarColetaDeDados ao corpo JSON do pedido. O
// SDK não tem campo para as preferências de provedor.
func recusarColetaNoPedido(req *http.Request) error {
	if req.Body == nil {
		return nil
	}
	original, err := io.ReadAll(req.Body)
	_ = req.Body.Close()
	if err != nil {
		return err
	}
	corpo := map[string]interface{}{}
	if json.Unmarshal(original, &corpo) == nil {
		RecusarColetaDeDados(corpo)
		if novo, err := json.Marshal(corpo); err == nil {
			original = novo
		}
	}
	req.Body = io.NopCloser(bytes.NewReader(original))
	req.ContentLength = int64(len(original))
	return nil
}
