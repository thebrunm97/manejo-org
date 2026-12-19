package state

import (
	"context"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// A resposta real de 2026-12-19, sem nenhuma ferramenta chamada.
const sucessoInventado = "✅ **Lembrete Agendado:** \"Testar o lembrete\" para daqui a 1 hora.\n✅ **Colheita Registrada:** 30 pés de alface (Estufa)."

func rodarLoop(t *testing.T, prompt string, respostas ...llm.RespostaAgnostica) (string, []llm.MensagemAgnostica, int) {
	t.Helper()
	fake := &llmRoteirizado{respostas: respostas}
	srv := mcp.NewServer(nil, nil, nil, nil)
	srv.InitializeTools()
	o := NewOrchestrator(fake, nil, srv)
	o.HITL, o.BusinessEvaluator, o.OutputJudge = nil, nil, nil
	resp, hist, _, _, _, err := o.ExecuteAgenticLoop(context.Background(), &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: "5534999990000"}, prompt,
		"Colhi 30 pés de alface na estufa", []llm.FerramentaAgnostica{{Name: "registrar_colheita"}}, nil, mcp.NewLoopGuard(5), "", "", "", RouterResult{})
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range hist {
		if strings.Contains(m.Content, "Registrada:**") || strings.Contains(m.Content, "CORREÇÃO") {
			t.Errorf("a afirmação falsa ou a correção ficou na conversa: %q", m.Content)
		}
	}
	return resp, hist, fake.chamadas
}

func TestSucessoInventadoViraPedidoDeConfirmacao(t *testing.T) {
	resp, _, _ := rodarLoop(t, "",
		llm.RespostaAgnostica{Texto: sucessoInventado},
		llm.RespostaAgnostica{ToolCalls: []llm.ChamadaFerramentaAgnostica{{ID: "1", Nome: "registrar_colheita",
			Args: map[string]interface{}{"cultura": "alface", "quantidade": 30.0, "unidade": "pés", "talhao": "estufa"}}}},
		llm.RespostaAgnostica{Texto: "Confirma?"})
	if !strings.Contains(resp, "Confirma o registro de colheita?") || !strings.Contains(resp, "Ainda não salvei nada") {
		t.Errorf("esperava o pedido de confirmação, veio %q", resp)
	}
}

func TestSucessoInventadoDuasVezesDizQueNadaFoiSalvo(t *testing.T) {
	resp, _, chamadas := rodarLoop(t, "", llm.RespostaAgnostica{Texto: sucessoInventado}, llm.RespostaAgnostica{Texto: sucessoInventado})
	if resp != textoNadaSalvo || chamadas != 2 {
		t.Errorf("chamadas=%d resposta=%q", chamadas, resp)
	}
	// Na conversa sem ferramentas não há segunda tentativa.
	if resp, _, chamadas := rodarLoop(t, "CHAT", llm.RespostaAgnostica{Texto: sucessoInventado}); resp != textoNadaSalvo || chamadas != 1 {
		t.Errorf("CHAT: chamadas=%d resposta=%q", chamadas, resp)
	}
}

func TestAnunciaGravacao(t *testing.T) {
	for _, c := range []struct {
		texto     string
		consultou bool
		quer      bool
	}{
		{sucessoInventado, false, true},
		{"✅ Operação registrada no sistema com sucesso!", true, true},
		{"Pronto, registrei a sua colheita.", true, true},
		{"O registo da colheita de 50 pés de alface foi cancelado.", false, true},
		{"Colheita registrada com sucesso.", false, true},
		// falando do que já existe, do que falta ou do que não foi feito
		{"A última colheita foi registrada em 12/12.", true, false},
		{"Você tem 3 colheitas registradas este mês.", false, false},
		{"Ainda não registrei nada. Quantos pés foram?", false, false},
		{"A colheita não foi registrada.", false, false},
		{"✅ Entendi, mas nada foi salvo.", false, false},
		{"Para registrar a colheita, preciso da quantidade.", false, false},
		{"✅ Pode aplicar a calda.\nDepois eu deixo registrado.", false, false},
		{"Confirma a colheita? Só depois do SIM ela será registrada.", false, false},
	} {
		if got := anunciaGravacao(c.texto, c.consultou); got != c.quer {
			t.Errorf("%q (consultou=%v): veio %v", c.texto, c.consultou, got)
		}
	}
}

func TestFerramentaGravou(t *testing.T) {
	m := func(s string) map[string]interface{} { return map[string]interface{}{"status": s} }
	for _, c := range []struct {
		nome      string
		args, res map[string]interface{}
		quer      bool
	}{
		{"agendar_lembrete", nil, m("success"), true},
		{"registrar_avicultura", nil, map[string]interface{}{"result": "ok"}, true},
		{"agendar_lembrete", nil, m("requires_user_input"), false},
		{"agendar_lembrete", nil, m("error"), false},
		{"registrar_colheita", nil, map[string]interface{}{"error": "x"}, false},
		{"registrar_colheita", map[string]interface{}{"dry_run": true}, m("success"), false},
		{"registrar_avicultura", nil, map[string]interface{}{"result": "Erro ao registar o evento das aves: x"}, false},
		{"propose_batch_mutations", nil, m("pending_approval"), false},
		{"consultar_registros", nil, m("success"), false},
		{"ConsultarLeiOrganica_RAG", nil, m("success"), false},
	} {
		if got := ferramentaGravou(c.nome, c.args, c.res); got != c.quer {
			t.Errorf("%s %v: veio %v", c.nome, c.res, got)
		}
	}
}

func TestCorrigirAnuncio(t *testing.T) {
	lembrete, aves := []string{"agendar_lembrete"}, []string{"registrar_avicultura"}
	for _, c := range []struct {
		caso, texto string
		gravaram    []string
		consultou   bool
		quer        string // vazio: não muda
	}{
		{"linha falsa sai", "✅ **Lembrete Agendado:** \"Regar\" amanhã às 07:00.\n✅ **Colheita Registrada:** 30 pés de alface.", lembrete, false,
			"✅ **Lembrete Agendado:** \"Regar\" amanhã às 07:00.\n\n⚠️ Correção: ainda não salvei a colheita. Pode mandar de novo só essa parte?"},
		{"linha mista fica, com a correção", "✅ Colheita registrada e lembrete agendado para amanhã.", lembrete, false,
			"✅ Colheita registrada e lembrete agendado para amanhã.\n\n⚠️ Correção: ainda não salvei a colheita. Pode mandar de novo só essa parte?"},
		{"lembrete inventado", "✅ 30 ovos registrados no Lote 1.\n✅ Lembrete agendado para amanhã.", aves, false,
			"✅ 30 ovos registrados no Lote 1.\n\n⚠️ Correção: ainda não salvei o lembrete. Pode mandar de novo só essa parte?"},
		{"duas faltas", "✅ Lembrete agendado.\n✅ Venda registrada.\nRegistrei também a colheita.", lembrete, false,
			"✅ Lembrete agendado.\n\n⚠️ Correção: ainda não salvei a venda nem a colheita. Pode mandar de novo só essa parte?"},

		{"assunto do lembrete", "✅ Lembrete agendado: colheita da alface, sexta às 07:00.", lembrete, false, ""},
		{"assunto entre aspas", "✅ Lembrete \"aplicação da calda\" agendado para sexta.", lembrete, false, ""},
		{"só o que gravou", "✅ Lembrete cancelado.", []string{"cancelar_lembrete"}, false, ""},
		{"evento das aves", "✅ Venda de 20 ovos registrada no Lote 1.", aves, false, ""},
		{"lote de operações", "✅ Colheita e venda registradas.", []string{"registrar_lote_operacoes"}, false, ""},
		{"sugestão no plano", "✅ Plantio de couve salvo como sugestão no seu plano.", []string{"sugerir_cultura_plano"}, false, ""},
		{"já diz que falta", "✅ Lembrete agendado.\nA colheita ainda não foi registrada: quantos pés?", lembrete, false, ""},
		{"registro antigo consultado", "✅ Lembrete agendado.\nSua última colheita foi registrada em 12/12.", lembrete, true, ""},
	} {
		quer := c.quer
		if quer == "" {
			quer = c.texto
		}
		if got, _ := corrigirAnuncio(c.texto, c.gravaram, c.consultou); got != quer {
			t.Errorf("%s:\nveio %q\nquer %q", c.caso, got, quer)
		}
	}
}

// O laço inteiro: o lembrete é gravado, e a IA anuncia também uma colheita.
func TestAnuncioAMaisSaiDaRespostaEDaConversa(t *testing.T) {
	srv := mcp.NewServer(nil, nil, nil, nil)
	srv.InitializeTools()
	chamadas := 0
	srv.RegisterTool(mcp.Tool{Definition: llm.FerramentaAgnostica{Name: "agendar_lembrete"},
		Handler: func(context.Context, map[string]interface{}, mcp.TenantCtx) (interface{}, error) {
			chamadas++
			return map[string]interface{}{"status": "success", "message": "Lembrete criado."}, nil
		}})
	o := NewOrchestrator(&llmRoteirizado{respostas: []llm.RespostaAgnostica{
		{ToolCalls: []llm.ChamadaFerramentaAgnostica{{ID: "1", Nome: "agendar_lembrete", Args: map[string]interface{}{"texto": "Regar"}}}},
		{Texto: "✅ **Lembrete Agendado:** Regar, amanhã às 07:00.\n✅ **Colheita Registrada:** 30 pés de alface."},
	}}, nil, srv)
	o.HITL, o.BusinessEvaluator, o.OutputJudge = nil, nil, nil
	resp, hist, _, _, _, err := o.ExecuteAgenticLoop(context.Background(), &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: "5534999990000"}, "",
		"Colhi 30 pés de alface e me lembra amanhã de regar", []llm.FerramentaAgnostica{{Name: "agendar_lembrete"}}, nil, mcp.NewLoopGuard(5), "", "", "", RouterResult{})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(resp, "Colheita Registrada") || !strings.Contains(resp, "Lembrete Agendado") || !strings.Contains(resp, "ainda não salvei a colheita") {
		t.Errorf("resposta: %q", resp)
	}
	if hist[len(hist)-1].Content != resp || chamadas != 1 {
		t.Errorf("a conversa tem de guardar a resposta corrigida, e o lembrete ser criado uma vez (%d): %q", chamadas, hist[len(hist)-1].Content)
	}
}
