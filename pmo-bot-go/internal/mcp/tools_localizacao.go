package mcp

import (
	"context"
	"fmt"
	"log"
	"strings"

	"github.com/thebrunm97/pmo-bot-go/internal/zae"
	"github.com/thebrunm97/pmo-bot-go/internal/zarc"
)

// DT-130: 14 das 16 propriedades de produção estavam sem cidade ou UF, e o
// bot pedia a localização em toda conversa sobre clima ou janela de plantio —
// não havia como gravar a resposta. Esta ferramenta fecha o ciclo: o produtor
// responde UMA vez onde fica a propriedade e o cadastro passa a ter o dado.
//
// Duas travas contra gravar o lugar errado:
//   - só grava quando a propriedade ainda não tem localização (nunca
//     sobrescreve; ver supabase.SalvarLocalizacaoSeVazia);
//   - valida o município na base do ZARC (Brasil) ou o distrito na tabela de
//     zonas agroecológicas (Moçambique) antes de gravar.
//
// A propriedade vem da sessão (tenant), nunca dos argumentos — mesma regra do
// DT-67 que as outras ferramentas seguem.

// instrucaoSalvarLocal vai junto de toda mensagem que pede a localização ao
// produtor, para o LLM gravar a resposta em vez de só usá-la uma vez.
const instrucaoSalvarLocal = " Quando ele disser onde fica a propriedade, chame salvar_localizacao_propriedade com a cidade e o estado (em Moçambique, distrito e província), para não precisar perguntar de novo, e depois refaça esta consulta."

// ufsBrasil são as 27 unidades da federação.
var ufsBrasil = map[string]bool{
	"AC": true, "AL": true, "AP": true, "AM": true, "BA": true, "CE": true, "DF": true,
	"ES": true, "GO": true, "MA": true, "MT": true, "MS": true, "MG": true, "PA": true,
	"PB": true, "PR": true, "PE": true, "PI": true, "RJ": true, "RN": true, "RS": true,
	"RO": true, "RR": true, "SC": true, "SP": true, "SE": true, "TO": true,
}

func (s *Server) handleSalvarLocalizacaoPropriedade(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	cidade, _ := args["cidade"].(string)
	uf, _ := args["uf"].(string)
	cidade, uf = strings.TrimSpace(cidade), strings.TrimSpace(uf)

	pedir := func(msg string) map[string]interface{} {
		return map[string]interface{}{"status": "requires_user_input", "message": msg}
	}
	if cidade == "" || uf == "" {
		return pedir("Faltou a cidade ou o estado (em Moçambique, o distrito ou a província). Pergunte ao produtor o que faltou."), nil
	}
	if s.supabase == nil || tenant.PropriedadeID == 0 {
		return map[string]interface{}{
			"status":  "error",
			"message": "Não há propriedade ativa nesta conversa para gravar a localização. Use a cidade informada só nesta consulta.",
		}, nil
	}

	uf, pais, pedido, falhou := s.validarLocal(ctx, cidade, uf)
	if falhou {
		return map[string]interface{}{
			"status":  "error",
			"message": "Não consegui conferir o município agora. Use a cidade informada só nesta consulta (no campo cidade_informada) e não diga ao produtor que ela foi salva.",
		}, nil
	}
	if pedido != "" {
		return pedir(pedido), nil
	}

	salvo, atual, err := s.supabase.SalvarLocalizacaoSeVazia(ctx, tenant.PropriedadeID, cidade, uf, pais)
	if err != nil {
		log.Printf("⚠️ [MCP] DT-130: falha ao gravar localização da propriedade %d: %v", tenant.PropriedadeID, err)
		return map[string]interface{}{
			"status":  "error",
			"message": "Não consegui gravar a localização agora. Use a cidade informada só nesta consulta (no campo cidade_informada) e não diga ao produtor que ela foi salva.",
		}, nil
	}
	if !salvo {
		return map[string]interface{}{
			"status": "ja_cadastrada",
			"message": fmt.Sprintf(
				"A propriedade já tem localização cadastrada (%s, %s) . Se o produtor disse que ela está errada ou que mudou, use atualizar_propriedade (que confirma a mudança com ele antes de gravar); se ele só perguntou sobre outro lugar, use cidade_informada na consulta.",
				atual.Cidade, atual.UF),
		}, nil
	}

	log.Printf("📍 [MCP] DT-130: localização gravada na propriedade %d: %s, %s (%s)", tenant.PropriedadeID, cidade, uf, pais)
	return map[string]interface{}{
		"status":  "success",
		"message": fmt.Sprintf("Localização da propriedade salva: %s, %s. Avise o produtor em poucas palavras que não vai precisar informar de novo e refaça agora a consulta que ele pediu, sem cidade_informada.", cidade, uf),
	}, nil
}

// validarLocal normaliza e valida cidade/UF (Brasil) ou distrito/província
// (Moçambique). Devolve a UF normalizada e o país; pedido != "" é a mensagem a
// repassar ao produtor; falhou indica erro ao consultar o ZARC.
func (s *Server) validarLocal(ctx context.Context, cidade, uf string) (ufNorm, pais, pedido string, falhou bool) {
	if prov, ok := zae.ProvinciaISO(uf); ok {
		return prov, "MZ", s.validarDistrito(cidade, prov), false
	}
	uf = strings.ToUpper(uf)
	if !ufsBrasil[uf] {
		return uf, "BR", fmt.Sprintf("%q não é uma UF do Brasil nem uma província de Moçambique. Peça ao produtor o estado com a sigla (ex.: MG) ou a província.", uf), false
	}
	if s.zarc != nil {
		// ResolverMunicipio devolve "" sem erro quando não acha o município.
		geo, err := s.zarc.ResolverMunicipio(ctx, cidade, uf)
		if err != nil {
			log.Printf("⚠️ [MCP] falha ao validar município %q/%s no ZARC: %v", cidade, uf, err)
			return uf, "BR", "", true
		}
		if geo == "" {
			return uf, "BR", fmt.Sprintf("Não encontrei o município %q em %s. Peça ao produtor para confirmar o nome da cidade e o estado.", cidade, uf), false
		}
	}
	return uf, "BR", "", false
}

// validarDistrito confere o distrito na tabela de zonas de Moçambique e devolve
// a mensagem de pedido ao produtor, ou "" quando pode gravar.
//
// Só recusa quando o distrito está listado em OUTRA província. A tabela lista
// parte dos distritos um a um e cobre o resto com uma linha genérica da
// província ("*"), então um distrito ausente da lista pode ser válido: aceitar
// é o erro menor, porque a província já foi validada.
func (s *Server) validarDistrito(distrito, prov string) string {
	if s.zae == nil {
		return ""
	}
	provs := s.zae.ProvinciasDoDistrito(distrito)
	if len(provs) == 0 {
		return ""
	}
	for _, p := range provs {
		if p == prov {
			return ""
		}
	}
	nomes := make([]string, 0, len(provs))
	for _, p := range provs {
		nomes = append(nomes, zae.Provincias[p])
	}
	return fmt.Sprintf("O distrito %q fica em %s, não em %s. Confirme com o produtor a província.", distrito, strings.Join(nomes, " ou "), zae.Provincias[prov])
}

// MunicipiosPorNome consulta a base do ZARC para o cadastro guiado. Sem a base,
// devolve erro, e quem chama pede o estado ao produtor.
func (s *Server) MunicipiosPorNome(ctx context.Context, nome string) ([]zarc.Municipio, error) {
	if s == nil || s.zarc == nil {
		return nil, fmt.Errorf("base de municípios indisponível")
	}
	return s.zarc.MunicipiosPorNome(ctx, nome)
}
