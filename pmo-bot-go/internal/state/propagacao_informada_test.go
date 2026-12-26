package state

import (
	"context"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

func TestCertificacaoSoSeFoiDita(t *testing.T) {
	user := func(s string) llm.MensagemAgnostica { return llm.MensagemAgnostica{Role: llm.PapelUser, Content: s} }
	bot := func(s string) llm.MensagemAgnostica {
		return llm.MensagemAgnostica{Role: llm.PapelAssistant, Content: s}
	}
	for _, c := range []struct {
		conversa []llm.MensagemAgnostica
		fica     bool
	}{
		{[]llm.MensagemAgnostica{user("semeei 200 g de tomate no alfobre")}, false},
		{[]llm.MensagemAgnostica{user("comprei 50 mudas e adubo orgânico")}, false},
		{[]llm.MensagemAgnostica{user("posso usar calda na alface orgânica?"), bot("Pode."), user("semeei 200 g de alface")}, false},
		{[]llm.MensagemAgnostica{user("preciso de semente orgânica?"), bot("Sim."), user("semeei 200 g")}, false},
		{[]llm.MensagemAgnostica{user("semeei 200 g de semente certificada de tomate")}, false}, // certificada não é orgânica
		// O pedido de confirmação do próprio bot não serve de prova.
		{[]llm.MensagemAgnostica{bot("Confirma o registro?\n• *Certificado orgânico:* Sim\nResponda *SIM*."), user("foram 300 g")}, false},

		{[]llm.MensagemAgnostica{user("comprei 100 mudas orgânicas de tomate")}, true},
		{[]llm.MensagemAgnostica{user("comprei sementes de couve orgânicas"), bot("Quanto foi?"), user("200 g")}, true},
		{[]llm.MensagemAgnostica{user("semente de milho convencional, 5 kg")}, true},
		{[]llm.MensagemAgnostica{user("comprei 5 kg de semente"), bot("A semente é orgânica?"), user("sim")}, true},
	} {
		tc := llm.ChamadaFerramentaAgnostica{Nome: ferramentaPropagacao, Args: map[string]interface{}{"sistema_organico": true}}
		removerCertificacaoInventada(tc, c.conversa)
		if _, ficou := tc.Args["sistema_organico"]; ficou != c.fica {
			t.Errorf("%+v: ficou=%v", c.conversa, ficou)
		}
	}
}

// iaSemeou chama o registro com a quantidade dada, uma vez por mensagem.
type iaSemeou struct {
	iaDuvida
	quantidade string
	chamadas   int
}

func (i *iaSemeou) GenerateContent(context.Context, llm.ContentRequest) (llm.RespostaAgnostica, error) {
	i.chamadas++
	return llm.RespostaAgnostica{ToolCalls: []llm.ChamadaFerramentaAgnostica{{ID: "1", Nome: ferramentaPropagacao,
		Args: map[string]interface{}{"tipo": "Semeadura", "especies": "Tomate", "quantidade": i.quantidade, "sistema_organico": true}}}}, nil
}

func TestPropagacaoSemQuantidadePergunta(t *testing.T) {
	h := &hitlFalso{}
	SetHITL(h)
	defer SetHITL(nil)
	c := novaConversaSitio(t)
	c.banco.perfil["pmo_ativo_id"], c.banco.perfil["propriedade_ativa_id"] = 1, 1
	dizer := func(texto, quantidade string) (string, int) {
		h.pedidos = nil
		ia := &iaSemeou{quantidade: quantidade}
		ProcessMessage(context.Background(), ports.IncomingEnvelope{From: telBR, Body: texto}, c.sb, nil, c.zap, ia, nil, c.mcp, c.hist, nil, RouterConfig{}, nil)
		return c.zap.textos[len(c.zap.textos)-1], ia.chamadas
	}
	for _, vazia := range []string{"não informado", "", "N/A"} {
		if r, n := dizer("semeei tomate na sementeira", vazia); !strings.HasPrefix(r, "Quanto foi de tomate?") || len(h.pedidos) != 0 || n != 1 {
			t.Fatalf("%q: chamadas=%d pedidos=%d\n%s", vazia, n, len(h.pedidos), r)
		}
	}
	if ferramentaGravou(ferramentaPropagacao, nil, map[string]interface{}{"status": "requires_user_input"}) {
		t.Error("perguntar a quantidade não é gravar")
	}
	if r, _ := dizer("foram 200 g", "200 g"); !strings.Contains(r, "200 g") || strings.Contains(r, "Certificado") || len(h.pedidos) != 1 {
		t.Errorf("com a quantidade: pedidos=%d\n%s", len(h.pedidos), r)
	} else if _, tem := h.pedidos[0].ToolArgs["sistema_organico"]; tem {
		t.Error("a certificação inventada foi para o registro")
	}
	if r, _ := dizer("não sei", "não informado"); !strings.Contains(r, "não informada") || len(h.pedidos) != 1 {
		t.Errorf("quem não sabe precisa conseguir registrar: pedidos=%d\n%s", len(h.pedidos), r)
	}
}

// iaDois manda, na mesma resposta, um registro completo e um sem quantidade.
type iaDois struct{ iaDuvida }

func (i *iaDois) GenerateContent(_ context.Context, r llm.ContentRequest) (llm.RespostaAgnostica, error) {
	if r.History[len(r.History)-1].Role == llm.PapelTool {
		return llm.RespostaAgnostica{Texto: "Falta confirmar."}, nil
	}
	return llm.RespostaAgnostica{ToolCalls: []llm.ChamadaFerramentaAgnostica{
		{ID: "1", Nome: "registrar_colheita", Args: map[string]interface{}{"cultura": "couve", "quantidade": 10.0, "unidade": "kg"}},
		{ID: "2", Nome: ferramentaPropagacao, Args: map[string]interface{}{"tipo": "Semeadura", "especies": "Tomate", "quantidade": "não informado"}},
	}}, nil
}

func TestQuantidadeQueFaltaNaoSomeNoPedidoDosOutros(t *testing.T) {
	h := &hitlFalso{}
	SetHITL(h)
	defer SetHITL(nil)
	c := novaConversaSitio(t)
	c.banco.perfil["pmo_ativo_id"], c.banco.perfil["propriedade_ativa_id"] = 1, 1
	ProcessMessage(context.Background(), ports.IncomingEnvelope{From: telBR, Body: "semeei tomate e colhi 10 kg de couve"}, c.sb, nil, c.zap, &iaDois{}, nil, c.mcp, c.hist, nil, RouterConfig{}, nil)
	r := c.zap.textos[len(c.zap.textos)-1]
	if !strings.Contains(r, "Confirma o registro de colheita?") || strings.Count(r, "Falta anotar: *tomate*") != 1 || len(h.pedidos) != 1 {
		t.Errorf("pedidos=%d\n%s", len(h.pedidos), r)
	}
}
