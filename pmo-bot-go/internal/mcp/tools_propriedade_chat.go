package mcp

import (
	"context"
	"fmt"
	"log"
	"strings"
)

// atualizar_propriedade: o produtor muda o nome e/ou a localização da
// propriedade pela conversa, não só pelo painel (DT-76 / DT-130).
//
// Diferente de salvar_localizacao_propriedade (que só preenche o que está
// vazio), esta ferramenta SOBRESCREVE. Por isso a confirmação acontece aqui
// dentro e mostra o "de → para": a primeira chamada não grava nada e devolve
// o resumo para o bot perguntar; só com confirmed=true, depois do "sim" do
// produtor, a mudança é gravada.
//
// A propriedade vem da sessão (tenant), nunca dos argumentos (DT-67).

const tamanhoMaxNomePropriedade = 120

func (s *Server) handleAtualizarPropriedade(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	nome, _ := args["nome"].(string)
	cidade, _ := args["cidade"].(string)
	uf, _ := args["uf"].(string)
	nome, cidade, uf = strings.TrimSpace(nome), strings.TrimSpace(cidade), strings.TrimSpace(uf)
	confirmado, _ := args["confirmed"].(bool)

	pedir := func(msg string) map[string]interface{} {
		return map[string]interface{}{"status": "requires_user_input", "message": msg}
	}
	erro := func(msg string) map[string]interface{} {
		return map[string]interface{}{"status": "error", "message": msg}
	}

	if nome == "" && cidade == "" && uf == "" {
		return pedir("Nada para mudar. Pergunte ao produtor se ele quer mudar o nome da propriedade ou onde ela fica."), nil
	}
	if (cidade == "") != (uf == "") {
		return pedir("Para mudar a localização preciso da cidade E do estado (em Moçambique, distrito e província). Pergunte ao produtor o que faltou."), nil
	}
	if len([]rune(nome)) > tamanhoMaxNomePropriedade {
		return pedir(fmt.Sprintf("O nome tem mais de %d caracteres. Peça ao produtor um nome mais curto.", tamanhoMaxNomePropriedade)), nil
	}
	if s.supabase == nil || tenant.PropriedadeID == 0 {
		return erro("Não há propriedade ativa nesta conversa. Peça ao produtor para escolher ou cadastrar a propriedade primeiro."), nil
	}

	campos := map[string]string{}
	pais := ""
	if cidade != "" {
		var pedido string
		var falhou bool
		uf, pais, pedido, falhou = s.validarLocal(ctx, cidade, uf)
		if falhou {
			return erro("Não consegui conferir o município agora. Diga ao produtor que não foi possível mudar a localização neste momento e peça para tentar mais tarde."), nil
		}
		if pedido != "" {
			return pedir(pedido), nil
		}
	}

	atual, err := s.supabase.GetPropriedadeLocalizacao(tenant.PropriedadeID)
	if err != nil {
		log.Printf("⚠️ [MCP] atualizar_propriedade: falha ao ler propriedade %d: %v", tenant.PropriedadeID, err)
		return erro("Não consegui ler o cadastro da propriedade agora. Diga ao produtor que não foi possível fazer a mudança e peça para tentar mais tarde."), nil
	}

	var mudancas []string
	if nome != "" && nome != atual.Nome {
		campos["nome"] = nome
		mudancas = append(mudancas, fmt.Sprintf("nome: %s → %s", vazioOu(atual.Nome), nome))
	}
	if cidade != "" && (!strings.EqualFold(cidade, atual.Cidade) || !strings.EqualFold(uf, atual.UF)) {
		campos["cidade"], campos["uf"], campos["pais"] = cidade, uf, pais
		de := "não cadastrada"
		if atual.Cidade != "" || atual.UF != "" {
			de = fmt.Sprintf("%s, %s", atual.Cidade, atual.UF)
		}
		mudancas = append(mudancas, fmt.Sprintf("localização: %s → %s, %s", de, cidade, uf))
	}
	if len(mudancas) == 0 {
		return map[string]interface{}{
			"status":  "success",
			"message": "O cadastro já está assim; nada foi alterado. Avise o produtor em poucas palavras.",
		}, nil
	}
	resumo := strings.Join(mudancas, "; ")

	if !confirmado {
		return map[string]interface{}{
			"status":  "requires_user_input",
			"motivo":  MotivoConfirmacaoPendente,
			"message": fmt.Sprintf("Nada foi gravado ainda. Mostre ao produtor exatamente esta mudança e pergunte se confirma: %s. Só depois que ele disser que sim, chame atualizar_propriedade de novo com os mesmos dados e confirmed=true.", resumo),
		}, nil
	}

	if err := s.supabase.AtualizarPropriedade(ctx, tenant.PropriedadeID, campos); err != nil {
		log.Printf("⚠️ [MCP] atualizar_propriedade: falha ao gravar propriedade %d: %v", tenant.PropriedadeID, err)
		return erro("Não consegui gravar a mudança agora. Diga ao produtor que nada foi alterado e peça para tentar mais tarde."), nil
	}
	log.Printf("🏡 [MCP] atualizar_propriedade: propriedade %d atualizada (%s)", tenant.PropriedadeID, resumo)
	return map[string]interface{}{
		"status":  "success",
		"message": fmt.Sprintf("Cadastro da propriedade atualizado: %s. Confirme ao produtor em poucas palavras.", resumo),
	}, nil
}

func vazioOu(s string) string {
	if strings.TrimSpace(s) == "" {
		return "(sem nome)"
	}
	return s
}
