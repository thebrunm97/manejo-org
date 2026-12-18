package mcp

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
	"github.com/thebrunm97/pmo-bot-go/internal/weather"
)

func climaDeTeste(hoje time.Time) *weather.WeatherData {
	d := &weather.WeatherData{Current: weather.Current{TempC: 27.4, Humidity: 61, WindKph: 9.6, Condition: weather.Condition{Text: "Parcialmente nublado"}}}
	for i, chance := range []int{10, 55, 85} {
		d.Forecast.ForecastDay = append(d.Forecast.ForecastDay, weather.ForecastDay{
			Date: hoje.AddDate(0, 0, i).Format(time.DateOnly),
			Day:  weather.Day{MinTempC: 18.6, MaxTempC: 29.2, DailyChanceOfRain: chance, Condition: weather.Condition{Text: "Pancadas de chuva"}},
		})
	}
	return d
}

func TestTextoPrevisao(t *testing.T) {
	sexta := time.Date(2026, 12, 18, 10, 0, 0, 0, time.UTC)
	clima := climaDeTeste(sexta)

	if tem, quer := TextoPrevisao(clima, "Uberlândia,MG", "amanha", false, sexta), `🌦️ *Previsão do tempo — Uberlândia/MG*

*Amanhã, sábado, 19/12*
🌦️ Pode chover (chance de chuva: 55%)
🌡️ 19 a 29 °C · pancadas de chuva`; tem != quer {
		t.Errorf("amanhã:\n%s\nquer:\n%s", tem, quer)
	}

	if tem, quer := TextoPrevisao(clima, "Boane,L", "", true, sexta), `🌦️ *Previsão do tempo — Boane, Maputo*

Agora: 27 °C, parcialmente nublado, humidade 61%, vento 10 km/h

*Hoje, 18/12*
☀️ Não deve chover (probabilidade de chuva: 10%)
🌡️ 19 a 29 °C · aguaceiros

*Amanhã, sábado, 19/12*
🌦️ Pode chover (probabilidade de chuva: 55%)
🌡️ 19 a 29 °C · aguaceiros

*Domingo, 20/12*
🌧️ Deve chover (probabilidade de chuva: 85%)
🌡️ 19 a 29 °C · aguaceiros`; tem != quer {
		t.Errorf("Moçambique:\n%s\nquer:\n%s", tem, quer)
	}

	// A previsão não cobre o dia pedido: vazio, e a pergunta vai para a IA.
	if tem := TextoPrevisao(clima, "Uberlândia,MG", "depois", false, sexta.AddDate(0, 0, 1)); tem != "" {
		t.Errorf("dia fora da previsão devia dar vazio: %q", tem)
	}
	if TextoPrevisao(nil, "x", "", false, sexta) != "" || TextoPrevisao(&weather.WeatherData{}, "x", "", false, sexta) != "" {
		t.Error("sem dados devia dar vazio")
	}
}

func TestPrevisaoPronta(t *testing.T) {
	local := `[{"cidade":"Uberlândia","uf":"MG","pais":"BR"}]`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(local)) }))
	defer srv.Close()
	sb, err := supabase.NewClient(supabase.Config{URL: srv.URL, Key: "k"})
	if err != nil {
		t.Fatal(err)
	}
	original := buscarClima
	defer func() { buscarClima = original }()
	var pediu string
	buscarClima = func(_, localidade, pais string) (*weather.WeatherData, error) {
		pediu = localidade + "|" + pais
		return climaDeTeste(utils.Agora(context.Background())), nil
	}

	s := NewServer(sb, nil, nil, nil)
	perfil := &supabase.Profile{ID: "u1", PmoAtivoID: 1, PropriedadeAtivaID: 1, Telefone: "5534999990000"}
	txt, err := s.PrevisaoPronta(context.Background(), perfil, "hoje")
	if err != nil || pediu != "Uberlândia,MG|BR" || !strings.Contains(txt, "*Hoje, ") || strings.Contains(txt, "Amanhã") {
		t.Errorf("pediu=%q err=%v\n%s", pediu, err, txt)
	}

	local = `[{"cidade":"","uf":""}]`
	if txt, err := s.PrevisaoPronta(context.Background(), perfil, ""); txt != "" || !errors.Is(err, errSemLocalizacao) {
		t.Errorf("sem localização: %q %v", txt, err)
	}
}

// Pergunta com cidade vai pela IA: ela recebe os dias já nomeados.
func TestPrevisaoParaIATrazONomeDosDias(t *testing.T) {
	sexta := time.Date(2026, 12, 18, 17, 44, 0, 0, time.UTC)
	quer := " Dias da previsão: 2026-12-18 = hoje, sexta-feira; 2026-12-19 = amanhã, sábado; 2026-12-20 = domingo. Use estes nomes e não calcule o dia da semana."
	if tem := nomesDosDias(climaDeTeste(sexta), sexta); tem != quer {
		t.Errorf("tem  %q\nquer %q", tem, quer)
	}

	original := buscarClima
	defer func() { buscarClima = original }()
	ctx := utils.ComFusoDoTelefone(context.Background(), "258841234567")
	buscarClima = func(_, _, _ string) (*weather.WeatherData, error) { return climaDeTeste(utils.Agora(ctx)), nil }
	r, err := (&Server{}).handleConsultarPrevisaoTempo(ctx, map[string]interface{}{"cidade_informada": "Boane, Maputo"}, TenantCtx{Telefone: "258841234567"})
	if err != nil {
		t.Fatal(err)
	}
	if msg, _ := r.(map[string]interface{})["mensagem"].(string); !strings.Contains(msg, "= hoje, ") || !strings.Contains(msg, "= amanhã, ") {
		t.Errorf("a IA não recebeu os dias: %q", msg)
	}
}
