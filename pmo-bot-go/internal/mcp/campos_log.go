package mcp

import (
	"maps"
	"slices"
)

// camposDe diz quais campos a IA preencheu, sem os valores: produto, preço,
// comprador e localização são dados do produtor e não vão para o log.
func camposDe(args map[string]interface{}) []string {
	return slices.Sorted(maps.Keys(args))
}
