package guardrails

import (
	"strings"
	"testing"
)

// Regressão: uma ferramenta de dados externos ao vivo (previsão do tempo) deve
// contar como fonte legítima. Antes só RAG contava, e por isso TODA resposta de
// previsão era bloqueada como ALUCINACAO_DADOS mesmo com a API real consultada.
func TestBuildJudgePrompt_ExternalToolCountsAsSource(t *testing.T) {
	prompt := buildJudgePrompt(JudgeRequest{
		UserInput:    "qual a previsão para hoje?",
		LLMOutput:    "Máxima de 29,7°C, UV 7,4.",
		Intent:       "RAG",
		ModalityFarm: "ORGANICO",
		ToolsUsed:    []string{"consultar_previsao_tempo"},
	})

	if !strings.Contains(prompt, "[FONTE_EXTERNA (alguma ferramenta de consulta foi executada)]: sim") {
		t.Errorf("ferramenta de consulta deveria marcar FONTE_EXTERNA=sim.\nPrompt:\n%s", prompt)
	}
	if !strings.Contains(prompt, "consultar_previsao_tempo") {
		t.Error("a ferramenta usada precisa aparecer no prompt")
	}
}

// Sem nenhuma ferramenta, não há fonte — o juiz deve seguir rigoroso.
func TestBuildJudgePrompt_NoToolsMeansNoSource(t *testing.T) {
	prompt := buildJudgePrompt(JudgeRequest{
		UserInput: "quanto colhi em março?",
		LLMOutput: "Você colheu 420kg.",
		Intent:    "RAG",
	})

	if !strings.Contains(prompt, "[FONTE_EXTERNA (alguma ferramenta de consulta foi executada)]: não") {
		t.Errorf("sem ferramentas, FONTE_EXTERNA deveria ser não.\nPrompt:\n%s", prompt)
	}
}

// Uma ferramenta de ESCRITA não é fonte de dados — não pode servir de álibi.
func TestBuildJudgePrompt_WriteToolIsNotASource(t *testing.T) {
	prompt := buildJudgePrompt(JudgeRequest{
		UserInput: "registra a colheita",
		LLMOutput: "Registrado. Sua média histórica é 420kg.",
		Intent:    "DATABASE",
		ToolsUsed: []string{"registrar_colheita"},
	})

	if !strings.Contains(prompt, "[FONTE_EXTERNA (alguma ferramenta de consulta foi executada)]: não") {
		t.Errorf("ferramenta de escrita não deveria marcar FONTE_EXTERNA=sim.\nPrompt:\n%s", prompt)
	}
}

// RAG continua sendo sinalizado à parte, além de contar como fonte externa.
func TestBuildJudgePrompt_RAGSetsBothSignals(t *testing.T) {
	prompt := buildJudgePrompt(JudgeRequest{
		Intent:    "RAG",
		ToolsUsed: []string{"ConsultarLeiOrganica_RAG"},
	})

	if !strings.Contains(prompt, "[FONTE_RAG (base de documentos consultada)]: sim") {
		t.Errorf("RAG deveria manter FONTE_RAG=sim.\nPrompt:\n%s", prompt)
	}
	if !strings.Contains(prompt, "[FONTE_EXTERNA (alguma ferramenta de consulta foi executada)]: sim") {
		t.Errorf("RAG também é fonte externa.\nPrompt:\n%s", prompt)
	}
}

// Em 2026-12-19 o juiz barrou "Lembrete cancelado: Regar a horta, 20/12": a
// ferramenta tinha devolvido os dois dados, mas ele só recebia o nome dela.
func TestBuildJudgePrompt_LevaResultadoEData(t *testing.T) {
	prompt := buildJudgePrompt(JudgeRequest{
		UserInput:   "Cancela o lembrete de regar",
		ToolsUsed:   []string{"cancelar_lembrete"},
		ToolResults: []string{`cancelar_lembrete: {"feito":"Lembrete cancelado: Regar a horta, amanhã, 20/12 às 07:00."}`, "longa: " + strings.Repeat("ã", maxResultadoFerramenta+1)},
		Hoje:        "19/12/2026 07:59",
	})
	for _, quer := range []string{"[HOJE]: 19/12/2026 07:59", "Regar a horta, amanhã, 20/12", "ã (cortado)"} {
		if !strings.Contains(prompt, quer) {
			t.Errorf("faltou %q no prompt", quer)
		}
	}
}

func TestBuildJudgePrompt_LevaAFotoAnterior(t *testing.T) {
	com := buildJudgePrompt(JudgeRequest{UserInput: "É uma única planta", Foto: "cultura: alfafa"})
	if !strings.Contains(com, "[FOTO MANDADA ANTES]:\ncultura: alfafa\n[PERGUNTA DO PRODUTOR]") {
		t.Errorf("faltou a foto:\n%s", com)
	}
	if strings.Contains(buildJudgePrompt(JudgeRequest{UserInput: "oi"}), "[FOTO MANDADA ANTES]") {
		t.Error("sem foto não há seção")
	}
}
