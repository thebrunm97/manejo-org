package mcp

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

func TestQuandoLembrar(t *testing.T) {
	maputo := utils.FusoDoTelefone("258851234567")
	agora := time.Date(2026, 12, 18, 10, 30, 15, 0, maputo) // sexta
	casos := []struct {
		nome, data, hora string
		minutos          int
		quer             string // "" = pergunta ao produtor
	}{
		{"dia sem hora sai às 7h", "2026-12-21", "", 0, "2026-12-21T07:00:00+02:00"},
		{"dia com hora, no fuso do produtor", "2026-12-19", "06:00", 0, "2026-12-19T06:00:00+02:00"},
		{"relativo", "", "", 120, "2026-12-18T12:30:00+02:00"},
		{"hoje mais tarde", "2026-12-18", "17:00", 0, "2026-12-18T17:00:00+02:00"},
		{"hoje sem hora", "2026-12-18", "", 0, ""},
		{"virada de ano: janeiro é o próximo", "2026-01-05", "", 0, "2027-01-05T07:00:00+02:00"},
		{"ano errado de verdade", "2024-01-05", "", 0, ""},
		{"passado", "2026-12-17", "08:00", 0, ""},
		{"longe demais", "2028-01-01", "", 0, ""},
		{"data inválida", "sexta", "", 0, ""},
		{"sem data", "", "", 0, ""},
	}
	for _, c := range casos {
		quando, pedido := quandoLembrar(agora, c.data, c.hora, c.minutos)
		if c.quer == "" {
			require.NotEmpty(t, pedido, c.nome)
			continue
		}
		require.Empty(t, pedido, c.nome)
		require.Equal(t, c.quer, quando.Format(time.RFC3339), c.nome)
	}
}

func TestLembretesPelaConversa(t *testing.T) {
	var gravado map[string]string
	var canceladoURL string
	lista := `[]`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/lembretes") {
			switch r.Method {
			case http.MethodGet:
				io.WriteString(w, lista)
				return
			case http.MethodPost:
				_ = json.NewDecoder(r.Body).Decode(&gravado)
			case http.MethodPatch:
				canceladoURL = r.URL.RawQuery
			}
		}
		io.WriteString(w, `[]`)
	}))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	require.NoError(t, err)
	s := &Server{supabase: sb, tools: map[string]Tool{}}
	s.InitializeTools()
	perfil := &supabase.Profile{ID: "u1", PmoAtivoID: 1, Telefone: "258851234567"}
	chamar := func(nome string, args map[string]interface{}) map[string]interface{} {
		t.Helper()
		res, err := s.CallTool(context.Background(), nome, args, perfil)
		require.NoError(t, err)
		return exigeMapa(t, res)
	}

	amanha := time.Now().In(utils.FusoDoTelefone(perfil.Telefone)).AddDate(0, 0, 1).Format(time.DateOnly)
	r := chamar("agendar_lembrete", map[string]interface{}{"texto": "Vacinar os pintos", "data": amanha, "hora": "06:00"})
	require.Equal(t, "success", r["status"])
	require.Contains(t, r["message"], "amanhã")
	require.Equal(t, "u1", gravado["user_id"])
	require.Equal(t, amanha+"T04:00:00Z", gravado["quando"], "6h em Maputo são 4h UTC")

	lista = `[{"id":"a","texto":"Aplicar calda no talhão 2","quando":"2099-01-02T04:00:00Z"},{"id":"b","texto":"Irrigação da horta","quando":"2099-01-03T04:00:00Z"}]`
	require.Contains(t, chamar("consultar_lembretes", nil)["resposta_direta"], "Irrigação da horta")

	r = chamar("cancelar_lembrete", map[string]interface{}{})
	require.Equal(t, "requires_user_input", r["status"], "dois lembretes: tem de perguntar qual")
	require.Empty(t, canceladoURL)

	r = chamar("cancelar_lembrete", map[string]interface{}{"busca": "irrigacao"})
	require.Equal(t, "success", r["status"])
	require.Contains(t, canceladoURL, "id=eq.b")
	require.Contains(t, canceladoURL, "user_id=eq.u1")
	require.Contains(t, r["feito"], "Lembrete cancelado: Irrigação da horta")

	lista = `[]`
	require.Equal(t, "not_found", chamar("cancelar_lembrete", map[string]interface{}{"busca": "calda"})["status"], "nada foi cancelado")
}
