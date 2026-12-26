package webhook

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/llm"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
	"github.com/thebrunm97/pmo-bot-go/internal/state"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

const telConf = "5534999990000"

// bancoConf imita o PostgREST: perfil e a tabela hitl_pending.
type bancoConf struct {
	mu      sync.Mutex
	pedidos []map[string]interface{}
	// lembretes é a resposta às buscas de lembretes; desde, o filtro recebido.
	lembretes, desde string
}

func (b *bancoConf) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch {
	case strings.HasSuffix(r.URL.Path, "/profiles"):
		io.WriteString(w, `[{"id":"u1","pmo_ativo_id":1,"propriedade_ativa_id":1,"telefone":"`+telConf+`"}]`)
	case strings.HasSuffix(r.URL.Path, "/hitl_pending"):
		q := r.URL.Query()
		casa := func(p map[string]interface{}) bool {
			for _, c := range []string{"id", "status", "from_phone"} {
				if v := q.Get(c); v != "" && v != "eq."+p[c].(string) {
					return false
				}
			}
			return true
		}
		switch r.Method {
		case http.MethodPost:
			var p map[string]interface{}
			_ = json.NewDecoder(r.Body).Decode(&p)
			b.pedidos = append(b.pedidos, p)
		case http.MethodPatch:
			var m map[string]interface{}
			_ = json.NewDecoder(r.Body).Decode(&m)
			for _, p := range b.pedidos {
				if casa(p) {
					p["status"] = m["status"]
				}
			}
		default:
			out := []map[string]interface{}{}
			for _, p := range b.pedidos {
				if casa(p) && len(out) == 0 {
					out = append(out, p)
				}
			}
			_ = json.NewEncoder(w).Encode(out)
		}
	case strings.HasSuffix(r.URL.Path, "/lembretes") && b.lembretes != "":
		b.desde = r.URL.Query().Get("criado_em")
		io.WriteString(w, b.lembretes)
	default:
		io.WriteString(w, `[]`)
	}
}

// iaConf pede as ferramentas na primeira chamada de cada mensagem e depois só
// responde texto. confirmar nunca vem dela: se gravou, foi sem IA.
type iaConf struct {
	llm.LLMProvider
	pedir    []llm.ChamadaFerramentaAgnostica
	insiste  bool // repete a ferramenta em todos os turnos
	chamadas int
}

func (l *iaConf) GenerateContent(_ context.Context, req llm.ContentRequest) (llm.RespostaAgnostica, error) {
	l.chamadas++
	if u := req.History[len(req.History)-1]; u.Role == llm.PapelUser || l.insiste {
		return llm.RespostaAgnostica{ToolCalls: l.pedir}, nil
	}
	return llm.RespostaAgnostica{Texto: "Confirma?"}, nil
}
func (l *iaConf) ClassifyIntent(context.Context, string) (llm.UnifiedIntentResult, string, error) {
	return llm.UnifiedIntentResult{Intents: []llm.Intent{llm.IntentDatabase}, Confidence: 1}, "fake", nil
}
func (l *iaConf) AskSimple(context.Context, string, string) (string, string, error) {
	return `{}`, "", nil
}
func (l *iaConf) ModelName() string { return "fake" }

type zapConf struct {
	ports.ChannelSender
	mu     sync.Mutex
	textos []string
}

func (z *zapConf) Send(_ context.Context, e ports.OutboundEnvelope) error {
	z.mu.Lock()
	defer z.mu.Unlock()
	z.textos = append(z.textos, e.Text)
	return nil
}
func (z *zapConf) SendTyping(context.Context, ports.ChannelType, string) error { return nil }

// Dois registros da mesma mensagem chegam ao banco com chaves diferentes: é o que
// o banco usa para não tomar o segundo por repetição do primeiro (DT-176).
func TestConfirmacaoLevaAChaveDeCadaRegistro(t *testing.T) {
	srv := httptest.NewServer(&bancoConf{})
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	var chaves []string
	srvMCP := mcp.NewServer(sb, nil, nil, nil)
	srvMCP.RegisterTool(mcp.Tool{
		Definition: llm.FerramentaAgnostica{Name: "registrar_teste"},
		Category:   mcp.CategoryDBWrite,
		Options:    &mcp.ToolOptions{RequiresConfirmation: true},
		Handler: func(ctx context.Context, _ map[string]interface{}, _ mcp.TenantCtx) (interface{}, error) {
			chave, _ := ctx.Value("idempotency_key").(string)
			chaves = append(chaves, chave)
			return map[string]interface{}{"status": "success", "message": "Gravado"}, nil
		},
	})
	hitl := guardrails.NewHITLController(srv.URL, "k")
	state.SetHITL(hitl)
	defer func() { state.SetHITL(nil); state.SetResponderPendente(nil) }()
	hist, zap := history.NewManager(time.Hour, 20), &zapConf{}
	ia := &iaConf{pedir: []llm.ChamadaFerramentaAgnostica{
		{Nome: "registrar_teste", Args: map[string]interface{}{"cultura": "tomate"}},
		{Nome: "registrar_teste", Args: map[string]interface{}{"cultura": "alface"}},
	}}
	h := NewHandler(Config{SupabaseClient: sb, HITLController: hitl, MCPServer: srvMCP, WhatsAppClient: zap, HistoryManager: hist, LLMClient: ia})
	state.ProcessMessage(context.Background(), ports.IncomingEnvelope{From: telConf, Body: "colhi tomate e alface"}, sb, nil, zap, ia, nil, srvMCP, hist, nil, state.RouterConfig{}, nil)
	h.handleHITLResponse(telConf, "sim", HITLVerdictApprove, false)

	if len(chaves) != 2 || chaves[0] == "" || chaves[1] == "" || chaves[0] == chaves[1] {
		t.Fatalf("chaves = %q; esperava duas, preenchidas e diferentes", chaves)
	}
}

func TestConfirmacaoSemIA(t *testing.T) {
	colheita := func(cultura string) llm.ChamadaFerramentaAgnostica {
		return llm.ChamadaFerramentaAgnostica{Nome: "registrar_teste", Args: map[string]interface{}{"cultura": cultura}}
	}
	novo := func(t *testing.T, pedir ...llm.ChamadaFerramentaAgnostica) (conversar func(texto string, audio bool), gravados *[]string, ia *iaConf, zap *zapConf, h *Handler) {
		srv := httptest.NewServer(&bancoConf{})
		t.Cleanup(srv.Close)
		sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
		if err != nil {
			t.Fatal(err)
		}
		gravados, ia, zap = &[]string{}, &iaConf{pedir: pedir}, &zapConf{}
		srvMCP := mcp.NewServer(sb, nil, nil, nil)
		srvMCP.RegisterTool(mcp.Tool{
			Definition: llm.FerramentaAgnostica{Name: "registrar_teste"},
			Category:   mcp.CategoryDBWrite,
			Options:    &mcp.ToolOptions{RequiresConfirmation: true},
			Handler: func(_ context.Context, a map[string]interface{}, _ mcp.TenantCtx) (interface{}, error) {
				if local, ok := a["talhao"]; ok {
					*gravados = append(*gravados, fmt.Sprint("local: ", local))
				}
				*gravados = append(*gravados, a["cultura"].(string))
				return map[string]interface{}{"status": "success", "message": "Gravado: " + a["cultura"].(string)}, nil
			},
		})
		hitl := guardrails.NewHITLController(srv.URL, "k")
		state.SetHITL(hitl)
		t.Cleanup(func() { state.SetHITL(nil); state.SetResponderPendente(nil) })
		hist := history.NewManager(time.Hour, 20)
		h = NewHandler(Config{SupabaseClient: sb, HITLController: hitl, MCPServer: srvMCP, WhatsAppClient: zap, HistoryManager: hist, LLMClient: ia})
		conversar = func(texto string, audio bool) {
			t.Helper()
			if v := ClassifyHITLResponse(texto); !audio && v != HITLVerdictAmbiguous && h.handleHITLResponse(telConf, texto, v, false) {
				return
			}
			if audio { // a transcrição já aconteceu; aqui só interessa o que vem depois
				if !h.responderPorAudio(telConf, texto) {
					t.Fatalf("áudio %q não confirmou", texto)
				}
				return
			}
			state.ProcessMessage(context.Background(), ports.IncomingEnvelope{From: telConf, Body: texto}, sb, nil, zap, ia, nil, srvMCP, hist, nil, state.RouterConfig{}, nil)
		}
		return
	}
	ultimo := func(z *zapConf) string { z.mu.Lock(); defer z.mu.Unlock(); return z.textos[len(z.textos)-1] }

	t.Run("sim grava uma vez, sem IA", func(t *testing.T) {
		conversar, gravados, ia, zap, h := novo(t, colheita("tomate"))
		conversar("colhi tomate", false)
		if len(*gravados) != 0 {
			t.Fatal("gravou antes da confirmação")
		}
		antes := ia.chamadas
		conversar("Sim, confirmo", false)
		if len(*gravados) != 1 || ia.chamadas != antes || ultimo(zap) != "✅ Gravado: tomate" {
			t.Fatalf("gravados=%v chamadas=%d→%d resposta=%q", *gravados, antes, ia.chamadas, ultimo(zap))
		}
		conv := h.cfg.HistoryManager.GetHistory(telConf)
		if conv[len(conv)-1].Content != "✅ Gravado: tomate" {
			t.Error("a conversa precisa saber que já gravou, ou a IA grava de novo")
		}
		if h.handleHITLResponse(telConf, "sim", HITLVerdictApprove, false) || len(*gravados) != 1 {
			t.Errorf("segundo sim gravou de novo: %v", *gravados)
		}
	})

	t.Run("local que o produtor não disse não é gravado", func(t *testing.T) {
		pedido := colheita("alface")
		pedido.Args["talhao"] = "Horta"
		conversar, gravados, _, zap, _ := novo(t, pedido)
		conversar("Colhi 50 pés de alface", false)
		if strings.Contains(ultimo(zap), "Horta") {
			t.Errorf("a confirmação mostra local inventado: %q", ultimo(zap))
		}
		conversar("sim", false)
		if strings.Join(*gravados, ",") != "alface" {
			t.Errorf("gravados=%v", *gravados)
		}
	})

	t.Run("a IA não confirma pelo produtor", func(t *testing.T) {
		for _, insiste := range []bool{false, true} {
			conversar, gravados, ia, zap, _ := novo(t)
			ia.insiste = insiste
			pedir := func(args map[string]interface{}) {
				ia.pedir = []llm.ChamadaFerramentaAgnostica{{Nome: "registrar_teste", Args: args}}
			}
			pedir(map[string]interface{}{"cultura": "alface"})
			conversar("Colhi 50 pés de alface", false)
			pedir(map[string]interface{}{"cultura": "alface", "talhao": "Horta", "confirmed": true})
			conversar("Foi na horta", false)
			if len(*gravados) != 0 {
				t.Fatalf("insiste=%v: gravou sem o sim: %v", insiste, *gravados)
			}
			if r := ultimo(zap); !strings.Contains(r, "Horta") || !strings.Contains(r, "SIM") {
				t.Errorf("insiste=%v: devia pedir confirmação com o local: %q", insiste, r)
			}
			conversar("sim", false)
			if strings.Join(*gravados, ",") != "local: Horta,alface" {
				t.Errorf("insiste=%v: gravados=%v", insiste, *gravados)
			}
		}
	})

	t.Run("não cancela", func(t *testing.T) {
		conversar, gravados, _, zap, h := novo(t, colheita("tomate"))
		conversar("colhi tomate", false)
		conversar("não", false)
		if h.handleHITLResponse(telConf, "sim", HITLVerdictApprove, false) || len(*gravados) != 0 || !strings.Contains(ultimo(zap), "Cancelado") {
			t.Errorf("gravados=%v resposta=%q", *gravados, ultimo(zap))
		}
	})

	t.Run("dois registros, um sim", func(t *testing.T) {
		conversar, gravados, _, zap, _ := novo(t, colheita("tomate"), colheita("alface"))
		conversar("colhi tomate e alface", false)
		if p := ultimo(zap); !strings.Contains(p, "tomate") || !strings.Contains(p, "alface") {
			t.Errorf("a pergunta tem de mostrar os dois: %q", p)
		}
		conversar("pode salvar", false)
		if len(*gravados) != 2 {
			t.Errorf("gravados=%v", *gravados)
		}
	})

	t.Run("correção descarta o pedido antigo", func(t *testing.T) {
		conversar, gravados, ia, _, _ := novo(t, colheita("tomate"))
		conversar("colhi tomate", false)
		ia.pedir = []llm.ChamadaFerramentaAgnostica{colheita("pepino")}
		conversar("não, foi pepino", false)
		conversar("sim", false)
		if strings.Join(*gravados, ",") != "pepino" {
			t.Errorf("gravados=%v", *gravados)
		}
	})

	t.Run("outro assunto: o sim seguinte não grava", func(t *testing.T) {
		conversar, gravados, ia, _, h := novo(t, colheita("tomate"))
		conversar("colhi tomate", false)
		ia.pedir = nil
		conversar("vai chover amanhã?", false)
		if h.handleHITLResponse(telConf, "sim", HITLVerdictApprove, false) || len(*gravados) != 0 {
			t.Errorf("gravados=%v", *gravados)
		}
	})

	t.Run("consulta sem IA no meio: o sim seguinte não grava", func(t *testing.T) {
		conversar, gravados, ia, zap, h := novo(t, colheita("tomate"))
		h.cfg.MCPServer.RegisterTool(mcp.Tool{
			Definition: llm.FerramentaAgnostica{Name: "consultar_lembretes"},
			Handler: func(context.Context, map[string]interface{}, mcp.TenantCtx) (interface{}, error) {
				return map[string]interface{}{"resposta_direta": "⏰ Seus lembretes"}, nil
			},
		})
		conversar("colhi tomate", false)
		antes := ia.chamadas
		conversar("quais são os meus lembretes?", false)
		if ia.chamadas != antes || ultimo(zap) != "⏰ Seus lembretes" {
			t.Fatalf("chamadas=%d→%d resposta=%q", antes, ia.chamadas, ultimo(zap))
		}
		if h.handleHITLResponse(telConf, "sim", HITLVerdictApprove, false) || len(*gravados) != 0 {
			t.Errorf("gravados=%v", *gravados)
		}
	})

	t.Run("sim por áudio", func(t *testing.T) {
		conversar, gravados, _, _, _ := novo(t, colheita("tomate"))
		conversar("colhi tomate", false)
		conversar("Sim.", true)
		if len(*gravados) != 1 {
			t.Errorf("gravados=%v", *gravados)
		}
	})
}

// "Colhi alface e me lembra de regar" + "Não": o lembrete fica, e o produtor
// tem de saber, ou recebe um aviso que julgava cancelado.
func TestNaoDizQueOLembreteContinua(t *testing.T) {
	banco := &bancoConf{lembretes: `[{"id":"l1","texto":"Regar a horta","quando":"2099-01-02T10:00:00Z"}]`}
	srv := httptest.NewServer(banco)
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	hitl, zap := guardrails.NewHITLController(srv.URL, "k"), &zapConf{}
	if _, err := hitl.RequestApproval(context.Background(), guardrails.HITLRecord{FromPhone: telConf, UserID: "u1", ToolName: "registrar_colheita"}); err != nil {
		t.Fatal(err)
	}
	h := NewHandler(Config{SupabaseClient: sb, HITLController: hitl, WhatsAppClient: zap})
	if !h.handleHITLResponse(telConf, "não", HITLVerdictReject, false) {
		t.Fatal("o não ficou sem resposta")
	}
	if r := zap.textos[len(zap.textos)-1]; !strings.Contains(r, "Cancelado") || !strings.Contains(r, "O lembrete continua agendado: Regar a horta") || !strings.Contains(r, "02/01 às 07:00") {
		t.Errorf("resposta: %q", r)
	}
	// Só os lembretes desta mensagem: do minuto anterior ao pedido em diante.
	desde, err := time.Parse(time.RFC3339, strings.TrimPrefix(banco.desde, "gte."))
	if idade := time.Since(desde); err != nil || idade < 50*time.Second || idade > 2*time.Minute {
		t.Errorf("filtro de data errado: %q", banco.desde)
	}
}
