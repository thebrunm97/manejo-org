package webhook

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/thebrunm97/pmo-bot-go/internal/guardrails"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
)

// O lote aprovado é gravado pelo banco sem passar por CallTool: a trava do
// ajudante tem de valer também aqui (ADR-012).
func TestAjudanteNaoAprovaLoteComCota(t *testing.T) {
	for _, c := range []struct {
		nome, tipo string
		commits    int
		contem     string
	}{
		{"cota é só do dono", "cotas_produtores", 0, "Não salvei nada"},
		{"registro do caderno passa", "caderno_campo", 1, "registradas com sucesso"},
	} {
		t.Run(c.nome, func(t *testing.T) {
			commits := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch {
				case strings.HasSuffix(r.URL.Path, "/propriedade_membros"):
					io.WriteString(w, `[{"propriedade_id":10,"propriedades":{"user_id":"dona","talhoes":[],"pmos":[{"id":21,"user_id":"dona"}]}}]`)
				case strings.HasSuffix(r.URL.Path, "/profiles"):
					io.WriteString(w, `[{"id":"ze","telefone":"`+telConf+`"}]`)
				case strings.HasSuffix(r.URL.Path, "/mutation_drafts") && r.Method == http.MethodGet:
					if r.URL.Query().Get("pmo_id") != "eq.21" {
						t.Errorf("rascunho procurado no plano errado: %s", r.URL.RawQuery)
					}
					io.WriteString(w, `[{"id":"d1","pmo_id":21,"user_id":"ze","operations":[{"type":"`+c.tipo+`","payload":{}}]}]`)
				case strings.HasSuffix(r.URL.Path, "/commit_mutation_draft"):
					commits++
					io.WriteString(w, `{"status":"committed"}`)
				default:
					io.WriteString(w, `[]`)
				}
			}))
			defer srv.Close()
			sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
			if err != nil {
				t.Fatal(err)
			}
			zap := &zapConf{}
			h := NewHandler(Config{SupabaseClient: sb, HITLController: guardrails.NewHITLController(srv.URL, "k"), WhatsAppClient: zap})
			if !h.handleHITLResponse(telConf, "sim", HITLVerdictApprove, false) {
				t.Fatal("o SIM não foi tratado")
			}
			if commits != c.commits || len(zap.textos) != 1 || !strings.Contains(zap.textos[0], c.contem) {
				t.Errorf("commits=%d textos=%q", commits, zap.textos)
			}
		})
	}
}
