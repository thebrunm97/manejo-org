package schema

import (
	"bytes"
	"encoding/json"
	"fmt"

	"github.com/go-playground/validator/v10"
	"github.com/invopop/jsonschema"
	"google.golang.org/genai"
)

var validate = validator.New()

// Reflect generates a JSON Schema (Draft 2020-12) from a Go struct.
// It is configured to produce a flat, inline schema without $defs or $refs,
// which is more compatible with LLM providers.
func Reflect[T any]() ([]byte, error) {
	var target T
	reflector := &jsonschema.Reflector{
		RequiredFromJSONSchemaTags: true,
		DoNotReference:             true,
		ExpandedStruct:             true,
	}
	schema := reflector.Reflect(&target)
	return json.Marshal(schema)
}

// ForOpenRouter wraps the JSON schema into the OpenAI-compatible response_format envelope.
// It forces strict: true and additionalProperties: false for reliable structured output.
func ForOpenRouter(jsonBytes []byte, name string) (map[string]any, error) {
	var schemaMap map[string]any
	if err := json.Unmarshal(jsonBytes, &schemaMap); err != nil {
		return nil, fmt.Errorf("failed to unmarshal schema for openrouter: %w", err)
	}

	// OpenAI 'strict' mode requires additionalProperties: false in all objects.
	applyStrict(schemaMap)

	if err := ordenarPropriedades(jsonBytes, schemaMap); err != nil {
		return nil, fmt.Errorf("failed to keep property order for openrouter: %w", err)
	}

	return map[string]any{
		"type": "json_schema",
		"json_schema": map[string]any{
			"name":   name,
			"strict": true,
			"schema": schemaMap,
		},
	}, nil
}

// ForGoogle converts the JSON schema bytes into a *genai.Schema.
func ForGoogle(jsonBytes []byte) (*genai.Schema, error) {
	// Strategy: Try direct unmarshal first as suggested.
	// The genai.Schema struct fields match standard JSON Schema keys.
	var s genai.Schema
	if err := json.Unmarshal(jsonBytes, &s); err != nil {
		return nil, fmt.Errorf("failed to unmarshal schema for google: %w", err)
	}

	// Gemini often requires TypeObject at the root.
	if s.Type == "" {
		s.Type = genai.TypeObject
	}

	if err := manterOrdem(jsonBytes, &s); err != nil {
		return nil, fmt.Errorf("failed to keep property order for google: %w", err)
	}
	return &s, nil
}

// manterOrdem copia para PropertyOrdering a ordem dos campos da struct Go, que
// se perde em genai.Schema (Properties é um map). Sem ela o Gemini escreve os
// campos em ordem alfabética e, se o último for um texto que não se aplica à
// mensagem, fica preso nele até o limite de tokens (DT-148).
func manterOrdem(jsonBytes []byte, s *genai.Schema) error {
	var no struct {
		Properties json.RawMessage `json:"properties"`
		Items      json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal(jsonBytes, &no); err != nil {
		return err
	}
	if len(no.Items) > 0 && s.Items != nil {
		if err := manterOrdem(no.Items, s.Items); err != nil {
			return err
		}
	}
	if len(no.Properties) == 0 {
		return nil
	}
	nomes, valores, err := lerEmOrdem(no.Properties)
	if err != nil {
		return err
	}
	s.PropertyOrdering = nomes
	for _, nome := range nomes {
		if filho := s.Properties[nome]; filho != nil {
			if err := manterOrdem(valores[nome], filho); err != nil {
				return err
			}
		}
	}
	return nil
}

// lerEmOrdem lê um objeto JSON e devolve também as chaves na ordem do texto.
func lerEmOrdem(objeto []byte) ([]string, map[string]json.RawMessage, error) {
	var nomes []string
	valores := map[string]json.RawMessage{}
	dec := json.NewDecoder(bytes.NewReader(objeto))
	if _, err := dec.Token(); err != nil { // abre o objeto
		return nil, nil, err
	}
	for dec.More() {
		chave, err := dec.Token()
		if err != nil {
			return nil, nil, err
		}
		var valor json.RawMessage
		if err := dec.Decode(&valor); err != nil {
			return nil, nil, err
		}
		nome := chave.(string) // chave de objeto JSON é sempre texto
		nomes = append(nomes, nome)
		valores[nome] = valor
	}
	return nomes, valores, nil
}

// propriedades é um "properties" que vira JSON na ordem da struct Go. Um map
// sairia em ordem alfabética, e o modelo do OpenRouter escreve nessa ordem: o
// mesmo travamento do DT-148.
type propriedades struct {
	nomes []string
	nos   map[string]any
}

func (p propriedades) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, nome := range p.nomes {
		if i > 0 {
			b.WriteByte(',')
		}
		chave, err := json.Marshal(nome)
		if err != nil {
			return nil, err
		}
		valor, err := json.Marshal(p.nos[nome])
		if err != nil {
			return nil, err
		}
		b.Write(chave)
		b.WriteByte(':')
		b.Write(valor)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// ordenarPropriedades troca cada "properties" de no pela versão em ordem.
func ordenarPropriedades(jsonBytes []byte, no map[string]any) error {
	var bruto struct {
		Properties json.RawMessage `json:"properties"`
		Items      json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal(jsonBytes, &bruto); err != nil {
		return err
	}
	if itens, ok := no["items"].(map[string]any); ok {
		if err := ordenarPropriedades(bruto.Items, itens); err != nil {
			return err
		}
	}
	nos, ok := no["properties"].(map[string]any)
	if !ok {
		return nil
	}
	nomes, valores, err := lerEmOrdem(bruto.Properties)
	if err != nil {
		return err
	}
	for nome, filho := range nos {
		if f, ok := filho.(map[string]any); ok {
			if err := ordenarPropriedades(valores[nome], f); err != nil {
				return err
			}
		}
	}
	no["properties"] = propriedades{nomes: nomes, nos: nos}
	return nil
}

// DecodeAndValidate unmarshals a raw JSON string from an LLM and validates
// it against the struct's business rules (validator/v10 tags).
func DecodeAndValidate[T any](rawJSON string) (T, error) {
	var result T
	if err := json.Unmarshal([]byte(rawJSON), &result); err != nil {
		return result, fmt.Errorf("unmarshal error: %w", err)
	}

	if err := validate.Struct(result); err != nil {
		return result, fmt.Errorf("validation error: %w", err)
	}

	return result, nil
}

// applyStrict recursively adds additionalProperties: false to all object-type nodes.
// required for OpenAI/OpenRouter strict mode.
func applyStrict(m map[string]any) {
	t, ok := m["type"].(string)
	if !ok {
		// If no type is specified but it has properties, it's likely an object
		if _, hasProps := m["properties"]; hasProps {
			t = "object"
		}
	}

	if t == "object" {
		m["additionalProperties"] = false
		if props, ok := m["properties"].(map[string]any); ok {
			for _, v := range props {
				if propMap, ok := v.(map[string]any); ok {
					applyStrict(propMap)
				}
			}
		}
	} else if t == "array" {
		if items, ok := m["items"].(map[string]any); ok {
			applyStrict(items)
		}
	}
}
