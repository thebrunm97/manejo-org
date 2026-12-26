package llm

import "context"

type chaveMedidor struct{}

// ComMedidor faz as chamadas que só devolvem texto (DescribeImage) anotarem em
// uso os tokens gastos.
func ComMedidor(ctx context.Context, uso *UsoMetadados) context.Context {
	return context.WithValue(ctx, chaveMedidor{}, uso)
}

// AnotarUso soma ao medidor do contexto, se houver um.
func AnotarUso(ctx context.Context, entrada, saida int32) {
	if uso, ok := ctx.Value(chaveMedidor{}).(*UsoMetadados); ok && uso != nil {
		uso.PromptTokens += entrada
		uso.CandidatesTokens += saida
		uso.TotalTokens += entrada + saida
	}
}
