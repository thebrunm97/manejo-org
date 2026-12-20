package mcp

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"testing"
)

// A categoria que a IA escolhe precisa existir no banco: nome desconhecido vira
// "Outros" sem avisar ninguém.
func TestCategoriasDespesaExistemNoBanco(t *testing.T) {
	arquivos, _ := filepath.Glob("../../../supabase/migrations/*.sql")
	linha := regexp.MustCompile(`\('([^']+)', 'DESPESA', '`)
	var noBanco []string
	for _, a := range arquivos {
		sql, err := os.ReadFile(a)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range linha.FindAllStringSubmatch(string(sql), -1) {
			if !slices.Contains(noBanco, m[1]) {
				noBanco = append(noBanco, m[1])
			}
		}
	}
	oferecidas := slices.Clone(categoriasDespesa)
	slices.Sort(oferecidas)
	slices.Sort(noBanco)
	if !slices.Equal(oferecidas, noBanco) {
		t.Errorf("a IA escolhe entre %v, o banco tem %v", oferecidas, noBanco)
	}
}
