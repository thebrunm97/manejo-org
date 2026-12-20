package state

import (
	"testing"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/ports"
)

const telMZ = "258841112233"

func TestLerTelefone(t *testing.T) {
	for texto, quer := range map[string]string{
		"34 99999-1234":             "5534999991234",
		"(34) 99999-1234":           "5534999991234",
		"+55 34 99999-1234":         "5534999991234",
		"o número é 034 99999 1234": "5534999991234",
		"99999-1234":                "5534999991234", // DDD de quem convida
		"9999-1234":                 "5534999991234",
		"34 9999-1234":              "5534999991234", // sem o nono dígito
		"553499991234":              "5534999991234",
		"três quatro nove nove nove nove nove um dois três quatro": "5534999991234",
		"34 nove nove nove nove nove 1234":                         "5534999991234",
		"tres quatro 9 9999 meia um dois 3":                        "5534999996123",
		"+258 84 123 4567":                                         "258841234567",
		"00258841234567":                                           "258841234567",
		"34 3210-1234":                                             "", // fixo
		"553432101234":                                             "",
		"84 123 4567":                                              "", // sem DDI, do Brasil
		"+351 912 345 678":                                         "",
		"123456":                                                   "",
		"José":                                                     "",
	} {
		if got := lerTelefone(texto, telBR); got != quer {
			t.Errorf("%q: %q, queria %q", texto, got, quer)
		}
	}
	for texto, quer := range map[string]string{"84 123 4567": "258841234567", "+55 34 99999-1234": "5534999991234", "21 123 456": ""} {
		if got := lerTelefone(texto, telMZ); got != quer {
			t.Errorf("de Moçambique, %q: %q, queria %q", texto, got, quer)
		}
	}
}

func TestPedidoDeConvite(t *testing.T) {
	for texto, quer := range map[string]dadosConvite{
		"Adicionar ajudante":                                                     {},
		"Quero adicionar meu marido.":                                            {Relacao: "marido"},
		"Oi, quero convidar a minha filha para me ajudar":                        {Relacao: "filha"},
		"Como eu faço para adicionar um ajudante?":                               {},
		"Adicionar meu marido José da Silva, o número dele é 34 99999-1234":      {Relacao: "marido", Nome: "José Silva", Telefone: "5534999991234"},
		"Cadastrar minha mãe Antônia 34 nove nove nove nove nove um dois três 4": {Relacao: "mae", Nome: "Antônia", Telefone: "5534999991234"},
		"adicionar ajudante\n34999991234":                                        {Telefone: "5534999991234"},
	} {
		d, numero, ok := pedidoDeConvite(texto)
		if numero != "" {
			d.Telefone = lerTelefone(numero, telBR)
		}
		if !ok || d.Nome != quer.Nome || d.Relacao != quer.Relacao || d.Telefone != quer.Telefone {
			t.Errorf("%q: ok=%t %+v (número %q)", texto, ok, d, numero)
		}
	}
	for _, texto := range []string{
		"Adicionar 20 kg de esterco no canteiro 3", "Incluir funcionário na despesa, 200 reais", "Adicionar ajudante 50 reais",
		"Meu marido plantou alface", "Colocar a mulher para colher amanhã cedo na horta", "Adicionar área de 2 hectares", "Cadastrar meu sítio",
		"Paguei o ajudante", "Incluir a filha na venda de ontem", "Adicionar composto", "Convidar cooperativa",
	} {
		if d, n, ok := pedidoDeConvite(texto); ok {
			t.Errorf("%q virou convite: %+v %q", texto, d, n)
		}
	}
}

func TestNomeInformado(t *testing.T) {
	for texto, quer := range map[string]string{
		"José": "José", "Meu nome é José Lima.": "José Lima", "Eu sou o Zé": "Zé", "Valdinei Souza": "Valdinei Souza", "maria das dores": "maria das dores",
		"Me chamo Ana": "Ana", "Plantei alface": "", "Colhi couve hoje": "", "colhi 20 quilos": "", "Bom dia": "", "sim": "", "Quero ajuda": "", "Reguei a horta": "",
	} {
		if got := nomeInformado(texto); got != quer {
			t.Errorf("%q: %q, queria %q", texto, got, quer)
		}
	}
}

func TestPedidosDoDonoEDoAjudante(t *testing.T) {
	for _, c := range []struct {
		texto                           string
		listar, remover, cancelar, sair bool
	}{
		{"Meus ajudantes", true, false, false, false},
		{"Quem ajuda no sítio?", true, false, false, false},
		{"Remover ajudante", false, true, false, false},
		{"Quero tirar o José", false, true, false, false},
		{"Cancelar convite", false, false, true, false},
		{"Cancelar o convite do José", false, false, true, false},
		{"Quero sair do sítio", false, false, false, true},
		{"Não quero mais ajudar", false, false, false, true},
		{"Não quero sair", false, false, false, false},
		{"Quem ajuda a controlar lagarta?", false, false, false, false},
		{"Cancelar lembrete", false, false, false, false},
	} {
		r := respostaCurta(c.texto)
		for nome, par := range map[string][2]bool{
			"listar": {reListarAjudantes.MatchString(r), c.listar}, "remover": {reRemoverAjudante.MatchString(r), c.remover},
			"cancelar": {reCancelarConvite.MatchString(r), c.cancelar}, "sair": {reSairDoSitio.MatchString(r), c.sair},
		} {
			if par[0] != par[1] {
				t.Errorf("%q, %s: %t", c.texto, nome, par[0])
			}
		}
	}
}

// O filtro de dados pessoais só é pulado quando a mensagem traz o número pedido.
func TestTrazNumeroDeAjudante(t *testing.T) {
	hist := history.NewManager(time.Hour, 20)
	confere := func(texto string, quer bool) {
		t.Helper()
		if got := TrazNumeroDeAjudante(hist, telBR, texto); got != quer {
			t.Errorf("%q: %t", texto, got)
		}
	}
	confere("34 99999-1234", false)
	confere("Adicionar meu marido 34 99999-1234", true)
	confere("Vendi para o João, 34 99999-1234", false)
	hist.SetFSMState(telBR, StateConviteNumero, nil, nil)
	confere("34 99999-1234", true)
	confere("Colhi 20 kg de couve", false)
	confere(TextoDoContato(ports.Contato{Nome: "José", Telefone: "5534999991234"}), true)
	hist.SetFSMState(telBR, StateAguardandoSitioBR, nil, nil)
	confere("Adicionar meu marido 34 99999-1234", false)
}
