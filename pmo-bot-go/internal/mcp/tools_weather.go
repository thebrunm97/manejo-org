package mcp

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
	"github.com/thebrunm97/pmo-bot-go/internal/weather"
	"github.com/thebrunm97/pmo-bot-go/internal/zae"
)

// vocabularioClimaMZ vai junto da previsão para produtores de Moçambique: sem
// ele o LLM escrevia "umidade" e "chance de chuva", que soam brasileiros lá.
const vocabularioClimaMZ = "Escreva em português de Moçambique: \"humidade\" (nunca \"umidade\"), \"probabilidade de chuva\" (nunca \"chance de chuva\"), \"machamba\" (nunca \"roça\" ou \"lavoura\"), \"sementeira\" (nunca \"semeadura\"), e temperaturas em °C."

// handleConsultarPrevisaoTempo processa a requisição de previsão do tempo.
// Recebe a localidade (ex: "São Paulo" ou "lat,lng") e consulta a API.
func (s *Server) handleConsultarPrevisaoTempo(ctx context.Context, args map[string]interface{}, tenant TenantCtx) (interface{}, error) {
	log.Printf("🌦️ [MCP] handleConsultarPrevisaoTempo executado com args: %v", camposDe(args))

	cidade, _ := args["cidade_informada"].(string)
	data, localidade, mz, err := s.buscarPrevisao(cidade, tenant)
	if errors.Is(err, errSemLocalizacao) {
		// Não é erro fatal: o LLM pergunta ao produtor.
		msg := "Localização da propriedade não encontrada no cadastro. Pergunte ao produtor, com educação, em que cidade e estado fica a propriedade."
		if mz {
			msg = "Localização da machamba não encontrada. Peça ao produtor, com educação, o distrito e a província (ex.: Boane, Maputo) para a previsão do tempo."
		}
		return map[string]interface{}{"status": "requires_user_input", "message": msg + instrucaoSalvarLocal}, nil
	}
	if err != nil {
		return nil, err
	}

	// Como formataremos focando 100% no WhatsApp, o LLM vai traduzir isso para o produtor.
	// Passamos os dados agrícolas (Evapotranspiração, UV) "cruamente" como o usuário solicitou (no objeto data).
	mensagem := fmt.Sprintf("Previsão do tempo obtida com sucesso para a localidade (%s). Formate a resposta de forma amigável com emojis (☀️, 🌧️, 🌡️) e seja conciso. Se houver índices como Evapotranspiração ou UV relevantes para o manejo agronômico atual do agricultor, mencione isso no contexto.", localidade)
	mensagem += nomesDosDias(data, utils.Agora(ctx))
	if mz {
		mensagem += " " + vocabularioClimaMZ
	}
	return map[string]interface{}{
		"mensagem":   mensagem,
		"localidade": localidade,
		"clima":      data,
	}, nil
}

// nomesDosDias diz ao LLM qual data é hoje, amanhã e que dia da semana é cada
// uma. Só com as datas ele errava a conta: numa sexta, chamou o domingo de sábado.
func nomesDosDias(data *weather.WeatherData, agora time.Time) string {
	if data == nil {
		return ""
	}
	hoje := agora.Format(time.DateOnly)
	amanha := agora.AddDate(0, 0, 1).Format(time.DateOnly)
	var dias []string
	for _, f := range data.Forecast.ForecastDay {
		d, err := time.Parse(time.DateOnly, f.Date)
		if err != nil {
			continue
		}
		nome := utils.DiaDaSemana(d)
		switch f.Date {
		case hoje:
			nome = "hoje, " + nome
		case amanha:
			nome = "amanhã, " + nome
		}
		dias = append(dias, f.Date+" = "+nome)
	}
	if len(dias) == 0 {
		return ""
	}
	return " Dias da previsão: " + strings.Join(dias, "; ") + ". Use estes nomes e não calcule o dia da semana."
}

var errSemLocalizacao = errors.New("propriedade sem localização no cadastro")

// buscarPrevisao consulta o clima da cidade informada ou, sem ela, da
// propriedade. mz diz se a resposta deve sair em português de Moçambique.
func (s *Server) buscarPrevisao(cidade string, tenant TenantCtx) (data *weather.WeatherData, localidade string, mz bool, err error) {
	pais := s.paisDoTenant(tenant)
	mz = pais == "MZ"

	// Local vindo do cadastro: geocoding restrito ao país da propriedade. Um
	// local informado na conversa só é restrito se tiver forma de Moçambique.
	localidade, paisGeo := cidade, ""
	if localidade == "" {
		if s.supabase == nil || tenant.PropriedadeID == 0 {
			return nil, "", mz, errSemLocalizacao
		}
		if localidade, err = s.supabase.GetPropriedadeLocation(tenant.PropriedadeID); err != nil {
			return nil, "", mz, errSemLocalizacao
		}
		paisGeo = pais
		log.Printf("📍 [MCP] Localização obtida via Supabase: %s", localidade)
	}
	if _, _, okMZ := zae.SepararDistritoProvincia(localidade); okMZ {
		paisGeo, mz = "MZ", true
	}

	data, err = buscarClima(os.Getenv("WEATHER_API_KEY"), localidade, paisGeo)
	if err != nil {
		return nil, "", mz, fmt.Errorf("erro ao buscar previsão do tempo: %w", err)
	}
	return data, localidade, mz, nil
}

// buscarClima é variável para os testes não dependerem da internet.
var buscarClima = weather.FetchWeatherNoPais

// PrevisaoPronta devolve a previsão da propriedade já escrita para o WhatsApp,
// sem LLM. dia: "hoje", "amanha", "depois" ou "" (agora e os próximos dias).
// Vazio sem erro quando a previsão não cobre o dia pedido.
func (s *Server) PrevisaoPronta(ctx context.Context, profile *supabase.Profile, dia string) (string, error) {
	tenant, err := buildTenantCtx(profile)
	if err != nil {
		return "", err
	}
	data, localidade, mz, err := s.buscarPrevisao("", tenant)
	if err != nil {
		return "", err
	}
	return TextoPrevisao(data, localidade, dia, mz, utils.Agora(utils.ComFusoDoTelefone(ctx, tenant.Telefone))), nil
}

// TextoPrevisao escreve a previsão. A primeira linha de cada dia responde à
// pergunta mais comum, "vai chover?".
func TextoPrevisao(data *weather.WeatherData, localidade, dia string, mz bool, agora time.Time) string {
	if data == nil {
		return ""
	}
	deslocamento := map[string]int{"hoje": 0, "amanha": 1, "depois": 2}
	alvo, umDia := deslocamento[dia]

	var b strings.Builder
	fmt.Fprintf(&b, "🌦️ *Previsão do tempo — %s*\n", nomeDaLocalidade(localidade))
	if c := data.Current; (!umDia || alvo == 0) && c.Condition.Text != "" {
		umidade := "umidade"
		if mz {
			umidade = "humidade"
		}
		fmt.Fprintf(&b, "\nAgora: %.0f °C, %s, %s %d%%, vento %.0f km/h\n", c.TempC, condicao(c.Condition.Text, mz), umidade, c.Humidity, c.WindKph)
	}
	dias := 0
	for _, f := range data.Forecast.ForecastDay {
		d, err := time.Parse(time.DateOnly, f.Date)
		if err != nil {
			continue
		}
		hoje, _ := time.Parse(time.DateOnly, agora.Format(time.DateOnly))
		n := int(d.Sub(hoje).Hours() / 24)
		if n < 0 || (umDia && n != alvo) {
			continue
		}
		dias++
		fmt.Fprintf(&b, "\n*%s*\n%s\n🌡️ %.0f a %.0f °C · %s\n", tituloDoDia(d, n), textoChuva(f.Day.DailyChanceOfRain, mz),
			f.Day.MinTempC, f.Day.MaxTempC, condicao(f.Day.Condition.Text, mz))
	}
	if dias == 0 {
		return ""
	}
	return strings.TrimRight(b.String(), "\n")
}

func tituloDoDia(d time.Time, n int) string {
	data := d.Format("02/01")
	switch n {
	case 0:
		return "Hoje, " + data
	case 1:
		return "Amanhã, " + utils.DiaDaSemana(d) + ", " + data
	}
	nome := []rune(utils.DiaDaSemana(d))
	return strings.ToUpper(string(nome[0])) + string(nome[1:]) + ", " + data
}

func textoChuva(chance int, mz bool) string {
	frase := "☀️ Não deve chover"
	switch {
	case chance >= 70:
		frase = "🌧️ Deve chover"
	case chance >= 40:
		frase = "🌦️ Pode chover"
	case chance >= 20:
		frase = "🌤️ Pouca chuva à vista"
	}
	if mz {
		return fmt.Sprintf("%s (probabilidade de chuva: %d%%)", frase, chance)
	}
	return fmt.Sprintf("%s (chance de chuva: %d%%)", frase, chance)
}

func condicao(texto string, mz bool) string {
	texto = strings.ReplaceAll(strings.ToLower(texto), "/chuvisco", "")
	if mz {
		texto = strings.ReplaceAll(texto, "pancadas de chuva", "aguaceiros")
	}
	return texto
}

// nomeDaLocalidade: "Boane,L" vira "Boane, Maputo"; "Uberlândia,MG" vira
// "Uberlândia/MG".
func nomeDaLocalidade(l string) string {
	if distrito, prov, ok := zae.SepararDistritoProvincia(l); ok {
		return distrito + ", " + zae.Provincias[prov]
	}
	if cidade, uf, ok := strings.Cut(l, ","); ok {
		return strings.TrimSpace(cidade) + "/" + strings.TrimSpace(uf)
	}
	return l
}
