package supabase

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"time"
)

const FREE_TIER_DAILY_LIMIT = 100

// CheckAndDeductQuota verifica o saldo do perfil e deduz os créditos equivalentes (15 para áudio, 5 para texto).
// Retorna (true, saldo) se autorizado, ou (false, saldo) se o limite for estourado.
func (c *Client) CheckAndDeductQuota(profileID string, pmoAtivoID int64, isAudio bool) (bool, int, error) {
	// Bypass de Quota para o uduário Benchmark (PMO 524)
	if pmoAtivoID == 524 {
		return true, 99999, nil
	}

	custo := 5
	if isAudio {
		custo = 15
	}

	// Como a lógica nativa do Postgres é complexa de reproduzir no client,
	// idealmente chamamos uma RPC (Remote Procedure Call) no Supabase.
	// Se a RPC 'deduzir_creditos' não existir, faremos em duas etapas (Read -> Update).

	// Passo 1: Buscar perfil atual para verificar o saldo e limite
	reqURL := fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s&select=plan_tier,daily_request_count,last_usage_date,bonus_credits,bonus_expires_at", c.config.URL, profileID)

	body, err := c.doRequest(http.MethodGet, reqURL, nil)
	if err != nil {
		return false, 0, err
	}

	var records []struct {
		PlanTier          string     `json:"plan_tier"`
		DailyRequestCount int        `json:"daily_request_count"`
		LastUsageDate     string     `json:"last_usage_date"` // expected "YYYY-MM-DD" or similar
		BonusCredits      int        `json:"bonus_credits"`
		BonusExpiresAt    *time.Time `json:"bonus_expires_at"`
	}

	if err := json.Unmarshal(body, &records); err != nil {
		return false, 0, fmt.Errorf("falha ao ler quotas: %v", err)
	}

	if len(records) == 0 {
		return false, 0, fmt.Errorf("perfil não encontrado ao checar quota")
	}

	p := records[0]
	today := time.Now().UTC().Format("2006-01-02")

	dailyCount := p.DailyRequestCount
	if p.LastUsageDate != "" {
		// Just take first 10 chars for YYYY-MM-DD to avoid time zone mismatches if saved as timestamp
		lastDateOnly := p.LastUsageDate
		if len(lastDateOnly) >= 10 {
			lastDateOnly = lastDateOnly[:10]
		}
		if lastDateOnly != today {
			dailyCount = 0 // Reset daily limit since it's a new day
		}
	}

	limit := FREE_TIER_DAILY_LIMIT
	isPremium := p.PlanTier == "premium" || p.PlanTier == "pro"
	if isPremium {
		limit = 99999
	} else if p.BonusExpiresAt != nil && time.Now().Before(*p.BonusExpiresAt) {
		limit += p.BonusCredits
	}

	saldoRestante := limit - dailyCount

	// Se for plano gratuito/ilimitado sem limite rígido (ex: limite 0 ou muito alto),
	// aprova. Mas supondo que o limite real bloqueie:
	if !isPremium && saldoRestante < custo {
		log.Printf("⛔ [Quota] Bloqueado: Saldo insuficiente (%d restantes, precisa de %d)", saldoRestante, custo)
		return false, saldoRestante, nil
	}

	// Passo 2: Deduzir incrementando tokens_usados (ou daily_request_count)
	updateURL := fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s", c.config.URL, profileID)

	patchData := map[string]interface{}{
		"daily_request_count": dailyCount + custo,
		"last_usage_date":     today,
	}

	patchBytes, _ := json.Marshal(patchData)

	req, _ := http.NewRequest(http.MethodPatch, updateURL, bytes.NewReader(patchBytes))
	req.Header.Set("apikey", c.config.Key)
	req.Header.Set("Authorization", "Bearer "+c.config.Key)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return true, saldoRestante, fmt.Errorf("aviso: quota validada, mas falha ao descontar: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		respBody, _ := io.ReadAll(resp.Body)
		log.Printf("⚠️ [Quota] Falha no Update (%d): %s", resp.StatusCode, string(respBody))
	} else {
		log.Printf("🪙 [Quota] %d créditos deduzidos do usuário %s. (Usados Hoje: %d -> %d)", custo, profileID, dailyCount, dailyCount+custo)
	}

	return true, saldoRestante - custo, nil
}

// RefundQuota devolve os créditos descontados por CheckAndDeductQuota quando a
// mensagem não chegou a ser respondida (ex.: todos os provedores de LLM
// falharam). Antes, o produtor perdia 5 créditos por mensagem e recebia só o
// aviso de erro — foi o que aconteceu no incidente de 2026-12-04.
//
// Mesmo padrão read → update de CheckAndDeductQuota (não atômico). Só devolve
// créditos do dia corrente e nunca deixa o contador negativo.
func (c *Client) RefundQuota(profileID string, pmoAtivoID int64, isAudio bool) error {
	if pmoAtivoID == 524 {
		return nil // Benchmark: nunca foi descontado.
	}

	custo := 5
	if isAudio {
		custo = 15
	}

	reqURL := fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s&select=daily_request_count,last_usage_date", c.config.URL, url.QueryEscape(profileID))
	body, err := c.doRequest(http.MethodGet, reqURL, nil)
	if err != nil {
		return err
	}

	var records []struct {
		DailyRequestCount int    `json:"daily_request_count"`
		LastUsageDate     string `json:"last_usage_date"`
	}
	if err := json.Unmarshal(body, &records); err != nil {
		return fmt.Errorf("falha ao ler quota para estorno: %v", err)
	}
	if len(records) == 0 {
		return fmt.Errorf("perfil não encontrado ao estornar quota")
	}

	p := records[0]
	today := time.Now().UTC().Format("2006-01-02")
	if len(p.LastUsageDate) < 10 || p.LastUsageDate[:10] != today {
		return nil // Virou o dia: o contador já foi zerado, nada a devolver.
	}

	novo := p.DailyRequestCount - custo
	if novo < 0 {
		novo = 0
	}

	patchBytes, _ := json.Marshal(map[string]interface{}{"daily_request_count": novo})
	updateURL := fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s", c.config.URL, url.QueryEscape(profileID))
	req, _ := http.NewRequest(http.MethodPatch, updateURL, bytes.NewReader(patchBytes))
	req.Header.Set("apikey", c.config.Key)
	req.Header.Set("Authorization", "Bearer "+c.config.Key)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("falha ao estornar quota: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		respBody, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("estorno de quota retornou %d: %s", resp.StatusCode, string(respBody))
	}

	log.Printf("↩️ [Quota] %d créditos estornados ao usuário %s (resposta não entregue). (Usados Hoje: %d -> %d)", custo, profileID, p.DailyRequestCount, novo)
	return nil
}

// CheckSaldo retorna os dados de limite do usuário
func (c *Client) CheckSaldo(profileID string) (int, int, error) {
	reqURL := fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s&select=plan_tier,daily_request_count,last_usage_date,bonus_credits,bonus_expires_at", c.config.URL, profileID)

	body, err := c.doRequest(http.MethodGet, reqURL, nil)
	if err != nil {
		return 0, 0, err
	}

	var records []struct {
		PlanTier          string     `json:"plan_tier"`
		DailyRequestCount int        `json:"daily_request_count"`
		LastUsageDate     string     `json:"last_usage_date"` // expected "YYYY-MM-DD" or similar
		BonusCredits      int        `json:"bonus_credits"`
		BonusExpiresAt    *time.Time `json:"bonus_expires_at"`
	}

	if err := json.Unmarshal(body, &records); err != nil {
		log.Printf("❌ [Quota Debug] Erro ao decodificar saldo. Body Raw: %s | Erro: %v", string(body), err)
		return 0, 0, err
	}

	if len(records) == 0 {
		return 0, 0, fmt.Errorf("perfil não encontrado")
	}

	p := records[0]
	today := time.Now().UTC().Format("2006-01-02")

	dailyCount := p.DailyRequestCount
	if p.LastUsageDate != "" {
		lastDateOnly := p.LastUsageDate
		if len(lastDateOnly) >= 10 {
			lastDateOnly = lastDateOnly[:10]
		}
		if lastDateOnly != today {
			dailyCount = 0 // Reset daily limit since it's a new day
		}
	}

	limit := FREE_TIER_DAILY_LIMIT
	isPremium := p.PlanTier == "premium" || p.PlanTier == "pro"
	if isPremium {
		limit = 99999
	} else if p.BonusExpiresAt != nil && time.Now().Before(*p.BonusExpiresAt) {
		limit += p.BonusCredits
	}

	return dailyCount, limit, nil
}

// LinkDeviceToWeb handles the "CONECTAR" command process pairing the device.
// It searches for the 6-digit code in the profiles table (only if still
// dentro da validade — DT-109), and if found, updates the telefone column.
func (c *Client) LinkDeviceToWeb(phone string, code string) error {
	// DT-109: código só é aceito dentro da janela de 10min definida por
	// generate_whatsapp_link_code; e.QueryEscape evita que caracteres do
	// código quebrem o filtro do PostgREST (mesma classe do DT-89).
	nowISO := url.QueryEscape(time.Now().UTC().Format(time.RFC3339))
	reqURL := fmt.Sprintf(
		"%s/rest/v1/profiles?codigo_vinculo=eq.%s&codigo_vinculo_expira_em=gt.%s&select=id",
		c.config.URL, url.QueryEscape(code), nowISO,
	)
	body, err := c.doRequest(http.MethodGet, reqURL, nil)
	if err != nil {
		return fmt.Errorf("falha ao buscar código: %w", err)
	}

	var profiles []struct {
		ID string `json:"id"`
	}

	err = json.Unmarshal(body, &profiles)
	if err != nil || len(profiles) == 0 {
		return fmt.Errorf("código inválido ou expirado")
	}

	profileID := profiles[0].ID

	// Update the profile with the sanitized phone number and clear the code
	updateURL := fmt.Sprintf("%s/rest/v1/profiles?id=eq.%s", c.config.URL, url.QueryEscape(profileID))

	patchData := map[string]interface{}{
		"telefone":                 phone,
		"codigo_vinculo":           nil, // Limpa para não reutilizarem
		"codigo_vinculo_expira_em": nil,
	}

	patchBytes, _ := json.Marshal(patchData)

	req, _ := http.NewRequest(http.MethodPatch, updateURL, bytes.NewReader(patchBytes))
	req.Header.Set("apikey", c.config.Key)
	req.Header.Set("Authorization", "Bearer "+c.config.Key)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("falha HTTP ao vincular: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		respBody, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("erro do supabase (%d): %s", resp.StatusCode, string(respBody))
	}

	log.Printf("🔗 [Vínculo] Objeto Web ID `%s` vinculado ao WhatsApp `%s`", profileID, phone)
	return nil
}
