//go:build e2e

package e2e

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/llm"
)

// Cada foto traz a resposta certa, anotada por quem olhou a foto. As da internet
// são de uso livre e ficam só como endereço, com a página e a licença; as de
// testdata/horta foram cedidas para teste.
//
//go:embed testdata/fotos_medicao.json
var fotosMedicao []byte

type fotoMedida struct {
	Nome    string   `json:"nome"`
	URL     string   `json:"url"`
	Arquivo string   `json:"arquivo"` // em testdata, no lugar da URL
	Pagina  string   `json:"pagina"`
	Licenca string   `json:"licenca"`
	Tipos   []string `json:"tipos"` // tipos aceitos, sem "TIPO:"
	Deve    []string `json:"deve"`  // regex que a leitura precisa ter, todas
	Nunca   string   `json:"nunca"` // regex que a leitura não pode ter

	// Faixa aceita na contagem de uma cultura: contar no olho também varia.
	Contagem *struct {
		Cultura string `json:"cultura"`
		Min     int    `json:"min"`
		Max     int    `json:"max"`
	} `json:"contagem"`
}

var reTipoLido = regexp.MustCompile(`(?m)^\W*TIPO:\W*([A-Z]+)`)

// TestMedirLeituraDeFotos mede o acerto da leitura com fotos reais. Não trava PR:
// roda pelo botão "Run workflow", com "medir_fotos" marcado.
func TestMedirLeituraDeFotos(t *testing.T) {
	if os.Getenv("MEDIR_FOTOS") != "true" {
		t.Skip("só roda com MEDIR_FOTOS=true")
	}
	var fotos []fotoMedida
	if err := json.Unmarshal(fotosMedicao, &fotos); err != nil {
		t.Fatal(err)
	}
	ia := SetupLLMProvider(t)
	var lidas, certas, tokens int
	for i, f := range fotos {
		if i > 0 && f.URL != "" {
			time.Sleep(3 * time.Second) // o site limita pedidos seguidos
		}
		img, err := baixarFotoMedida(f)
		if err != nil {
			t.Logf("SEM FOTO %s: %v", f.Nome, err)
			continue
		}
		var uso llm.UsoMetadados
		inicio := time.Now()
		leitura, modelo, err := ia.DescribeImage(llm.ComMedidor(t.Context(), &uso), img, "image/jpeg")
		if err != nil {
			t.Logf("SEM LEITURA %s: %v", f.Nome, err)
			continue
		}
		lidas++
		tokens += int(uso.TotalTokens)
		erros := f.conferir(leitura)
		if len(erros) == 0 {
			certas++
		}
		t.Logf("%s %s | %s | %dms | %d tokens | %s\n%s", map[bool]string{true: "CERTA", false: "ERRADA"}[len(erros) == 0],
			f.Nome, modelo, time.Since(inicio).Milliseconds(), uso.TotalTokens, strings.Join(erros, "; "), leitura)
	}
	t.Logf("RESULTADO: %d certas de %d lidas (%d na lista), %d tokens", certas, lidas, len(fotos), tokens)
	if lidas == 0 {
		t.Fatal("nenhuma foto foi lida")
	}
}

func (f fotoMedida) conferir(leitura string) (erros []string) {
	tipo := ""
	if m := reTipoLido.FindStringSubmatch(leitura); m != nil {
		tipo = m[1]
	}
	if !slices.Contains(f.Tipos, tipo) {
		erros = append(erros, fmt.Sprintf("tipo %q, esperado %v", tipo, f.Tipos))
	}
	for _, deve := range f.Deve {
		if !regexp.MustCompile("(?i)" + deve).MatchString(leitura) {
			erros = append(erros, "falta "+deve)
		}
	}
	if c := f.Contagem; c != nil {
		n := 0
		if m := regexp.MustCompile(`(?i)` + c.Cultura + `[^\n]*?cerca de (\d+)`).FindStringSubmatch(leitura); m != nil {
			n, _ = strconv.Atoi(m[1])
		}
		if n < c.Min || n > c.Max {
			erros = append(erros, fmt.Sprintf("contou %d de %s, esperado de %d a %d", n, c.Cultura, c.Min, c.Max))
		}
	}
	if f.Nunca != "" {
		if m := regexp.MustCompile("(?i)" + f.Nunca).FindString(leitura); m != "" {
			erros = append(erros, "não podia dizer "+m)
		}
	}
	return erros
}

func baixarFotoMedida(f fotoMedida) ([]byte, error) {
	if f.Arquivo != "" {
		return os.ReadFile(filepath.Join("testdata", filepath.FromSlash(f.Arquivo)))
	}
	req, err := http.NewRequest(http.MethodGet, f.URL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "teste-leitura-de-fotos/1.0")
	resp, err := (&http.Client{Timeout: 30 * time.Second}).Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 12<<20))
}
