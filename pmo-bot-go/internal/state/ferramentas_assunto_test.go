package state

import (
	"bufio"
	"context"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

func todasAsFerramentas() []llm.FerramentaAgnostica {
	s := mcp.NewServer(nil, nil, nil, nil)
	s.InitializeTools()
	return s.GetToolsForIntent("DATABASE")
}

func nomesDe(fs []llm.FerramentaAgnostica) (n []string) {
	for _, f := range fs {
		n = append(n, f.Name)
	}
	return n
}

// Ferramenta nova sem assunto nunca seria oferecida quando outro assunto aparece.
func TestTodaFerramentaTemAssunto(t *testing.T) {
	com := map[string]bool{}
	for _, f := range ferramentasSempre {
		com[f] = true
	}
	for _, a := range assuntos {
		for _, f := range a.ferramentas {
			com[f] = true
		}
	}
	existem := nomesDe(todasAsFerramentas())
	for _, f := range existem {
		if !com[f] {
			t.Errorf("%s não está em nenhum assunto de ferramentas_assunto.go", f)
		}
	}
	for f := range com {
		if !slices.Contains(existem, f) {
			t.Errorf("%s está num assunto, mas não existe", f)
		}
	}
}

// Nas mensagens reais rotuladas, a ferramenta certa tem de estar entre as
// oferecidas, e o texto enviado tem de cair pelo menos à metade.
func TestAssuntoCobreAsMensagensReais(t *testing.T) {
	f, err := os.Open("../../eval/roteamento/mensagens.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	todas := todasAsFerramentas()
	tamanho := func(fs []llm.FerramentaAgnostica) int { b, _ := json.Marshal(fs); return len(b) }
	n, bytes, qtd, semAssunto := 0, 0, 0, 0
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		var m struct {
			Texto       string
			Ferramentas []string
			Contexto    bool `json:"precisa_contexto"`
		}
		if err := json.Unmarshal(sc.Bytes(), &m); err != nil {
			t.Fatal(err)
		}
		if m.Contexto {
			continue
		}
		vao := ferramentasDoAssunto(todas, m.Texto, nil)
		n, bytes, qtd = n+1, bytes+tamanho(vao), qtd+len(vao)
		if len(vao) == len(todas) {
			semAssunto++
		}
		if len(m.Ferramentas) > 0 && !slices.Contains(nomesDe(vao), m.Ferramentas[0]) {
			t.Errorf("falta %s para %q", m.Ferramentas[0], m.Texto)
		}
	}
	t.Logf("%d mensagens, %d sem assunto, média de %d ferramentas e %d bytes (todas: %d e %d)", n, semAssunto, qtd/n, bytes/n, len(todas), tamanho(todas))
	if bytes/n > tamanho(todas)/2 {
		t.Errorf("média de %d bytes por chamada, esperado menos da metade de %d", bytes/n, tamanho(todas))
	}
}

func TestRespostaCurtaUsaOAssuntoDaConversa(t *testing.T) {
	todas := todasAsFerramentas()
	conversa := []llm.MensagemAgnostica{{Role: llm.PapelUser, Content: "Comprei adubo"}, {Role: llm.PapelAssistant, Content: "Quanto você comprou?"}}
	if n := nomesDe(ferramentasDoAssunto(todas, "3 sacos", conversa)); !slices.Contains(n, "registrar_compra_insumo") || len(n) >= len(todas) {
		t.Errorf("resposta curta: %v", n)
	}
	if n := ferramentasDoAssunto(todas, "3 sacos", nil); len(n) != len(todas) {
		t.Errorf("sem conversa nem assunto vão todas, foram %d", len(n))
	}
	if n := ferramentasDoAssunto(todas, "olha só o que aconteceu hoje aqui com a gente", conversa); len(n) != len(todas) {
		t.Errorf("texto longo sem assunto: vão todas, foram %d", len(n))
	}
}

// llmQueAnota guarda quantas ferramentas foram em cada chamada.
type llmQueAnota struct {
	llmRoteirizado
	ofertadas [][]string
}

func (l *llmQueAnota) GenerateContent(ctx context.Context, r llm.ContentRequest) (llm.RespostaAgnostica, error) {
	l.ofertadas = append(l.ofertadas, nomesDe(r.Tools))
	return l.llmRoteirizado.GenerateContent(ctx, r)
}

// Assunto mal reconhecido: a IA pede as outras ou chama uma que não recebeu, e a
// chamada é refeita com todas.
func TestFaltouFerramentaRefazComTodas(t *testing.T) {
	for _, chamou := range []string{ferramentaOutras, "registrar_colheita"} {
		t.Run(chamou, func(t *testing.T) { refazComTodas(t, chamou) })
	}
}

func refazComTodas(t *testing.T, chamou string) {
	outras := []llm.ChamadaFerramentaAgnostica{{ID: "1", Nome: chamou}}
	ia := &llmQueAnota{llmRoteirizado: llmRoteirizado{respostas: []llm.RespostaAgnostica{{ToolCalls: outras}, {Texto: "Pronto."}}}}
	o := NewOrchestrator(ia, nil, mcp.NewServer(nil, nil, nil, nil))
	o.HITL, o.BusinessEvaluator, o.OutputJudge = nil, nil, nil
	todas := todasAsFerramentas()
	txt, hist, _, _, _, err := o.ExecuteAgenticLoop(context.Background(), &supabase.Profile{ID: "u1"}, "DATABASE", "vai chover?", todas, nil, mcp.NewLoopGuard(2), "", "", "", RouterResult{})
	if err != nil || txt != "Pronto." || len(ia.ofertadas) != 2 {
		t.Fatalf("texto=%q chamadas=%d err=%v", txt, len(ia.ofertadas), err)
	}
	if len(ia.ofertadas[0]) >= len(todas) || ia.ofertadas[0][len(ia.ofertadas[0])-1] != ferramentaOutras {
		t.Errorf("primeira chamada: %v", ia.ofertadas[0])
	}
	if len(ia.ofertadas[1]) != len(todas) {
		t.Errorf("a segunda tem de levar todas, levou %d", len(ia.ofertadas[1]))
	}
	for _, m := range hist {
		if len(m.ToolCalls) > 0 || strings.Contains(m.Content, chamou) {
			t.Errorf("o pedido não pode ficar na conversa: %+v", m)
		}
	}
}

// A ordem fixa deixa o começo do prompt igual entre mensagens, e a IA cobra menos por ele.
func TestFerramentasSempreNaMesmaOrdem(t *testing.T) {
	if a, b := nomesDe(todasAsFerramentas()), nomesDe(todasAsFerramentas()); !slices.Equal(a, b) || !slices.IsSorted(a) {
		t.Errorf("ordem diferente: %v\n%v", a, b)
	}
}
