package supabase

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const vinculoTeste = `[{"propriedade_id":10,"propriedades":{"user_id":"dona","modalidade_predominante":"ORGANICO","tem_producao_paralela":false,
 "talhoes":[{"id":5,"nome":"Horta","modalidade_producao":"ORGANICO"}],
 "pmos":[{"id":21,"user_id":"dona"},{"id":23,"user_id":"dona"},{"id":99,"user_id":"outra"}]}}]`

// Quem ajuda recebe, só em memória, o sítio do dono; o ID continua sendo o dele.
func TestPerfilDeQuemAjuda(t *testing.T) {
	casos := map[string]struct {
		perfil, vinculo, ativoDaDona string
		falha                        bool
		quer                         Profile
		semConsulta                  bool
	}{
		"plano ativo da dona é deste sítio":    {perfil: `{"id":"ze"}`, vinculo: vinculoTeste, ativoDaDona: "21", quer: Profile{Ajudante: true, DonoID: "dona", PmoAtivoID: 21, PropriedadeAtivaID: 10}},
		"ativo em outro sítio: o mais novo":    {perfil: `{"id":"ze"}`, vinculo: vinculoTeste, ativoDaDona: "50", quer: Profile{Ajudante: true, DonoID: "dona", PmoAtivoID: 23, PropriedadeAtivaID: 10}},
		"sem vínculo (nunca teve, ou saiu)":    {perfil: `{"id":"ze"}`, vinculo: `[]`, quer: Profile{}},
		"consulta falhou: não é produtor novo": {perfil: `{"id":"ze"}`, falha: true, quer: Profile{Ajudante: true}},
		"tem plano próprio: não é ajudante":    {perfil: `{"id":"ze","pmo_ativo_id":7,"propriedade_ativa_id":3}`, vinculo: vinculoTeste, quer: Profile{PmoAtivoID: 7, PropriedadeAtivaID: 3}, semConsulta: true},
	}
	for nome, c := range casos {
		t.Run(nome, func(t *testing.T) {
			consultou := false
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodGet {
					t.Errorf("o vínculo não pode ser gravado no perfil: %s %s", r.Method, r.URL)
				}
				switch {
				case strings.HasSuffix(r.URL.Path, "/propriedade_membros"):
					consultou = true
					if q := r.URL.Query(); q.Get("removido_em") != "is.null" || q.Get("user_id") != "eq.ze" {
						t.Errorf("filtro: %v", q)
					} else if !strings.Contains(q.Get("select"), "pmos!pmos_propriedade_id_fkey(") {
						w.WriteHeader(http.StatusMultipleChoices) // como o PostgREST faz, por causa de limites_seguranca
						io.WriteString(w, `{"code":"PGRST201"}`)
						return
					}
					if c.falha {
						w.WriteHeader(http.StatusBadRequest)
						return
					}
					io.WriteString(w, c.vinculo)
				case r.URL.Query().Get("id") == "eq.dona":
					io.WriteString(w, `[{"pmo_ativo_id":`+c.ativoDaDona+`}]`)
				default:
					io.WriteString(w, `[`+c.perfil+`]`)
				}
			}))
			defer srv.Close()
			sb, err := NewClient(Config{URL: srv.URL, Key: "k"})
			if err != nil {
				t.Fatal(err)
			}
			p, err := sb.GetProfileByPhone("5534999990000")
			if err != nil {
				t.Fatal(err)
			}
			if p.ID != "ze" || p.Ajudante != c.quer.Ajudante || p.DonoID != c.quer.DonoID || p.PmoAtivoID != c.quer.PmoAtivoID || p.PropriedadeAtivaID != c.quer.PropriedadeAtivaID {
				t.Errorf("perfil %+v", p)
			}
			if c.quer.DonoID != "" && (p.DonoDosDados() != "dona" || len(p.Talhoes) != 1) {
				t.Errorf("dono=%s talhões=%v", p.DonoDosDados(), p.Talhoes)
			}
			if c.quer.DonoID == "" && p.DonoDosDados() != "ze" {
				t.Errorf("dono=%s", p.DonoDosDados())
			}
			if consultou == c.semConsulta {
				t.Errorf("consultou=%v", consultou)
			}
		})
	}
}

// Consulta ambígua volta com 300 e um objeto no corpo: é erro, não uma lista vazia.
func TestRespostaAmbiguaEErro(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusMultipleChoices)
		io.WriteString(w, `{"code":"PGRST201"}`)
	}))
	defer srv.Close()
	sb, err := NewClient(Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sb.doRequest(http.MethodGet, srv.URL, nil); err == nil || !strings.Contains(err.Error(), "PGRST201") {
		t.Errorf("doRequest: %v", err)
	}
	if _, err := sb.doRequestWithContext(t.Context(), http.MethodGet, srv.URL, nil); err == nil || !strings.Contains(err.Error(), "PGRST201") {
		t.Errorf("doRequestWithContext: %v", err)
	}
}
