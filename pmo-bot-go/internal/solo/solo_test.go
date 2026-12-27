package solo

import "testing"

// Os mesmos casos do teste do app (referenciaSolo.test.ts).
func TestDaCultura(t *testing.T) {
	for cultura, nome := range map[string]string{
		"Tomate Cereja": "Tomate", "Couve-flor": "Couve", "Cebolinha": "Folhas e temperos", "Cebola": "Cebola e alho",
		"Morango": "Morango", "Moranga": "Abóbora e abobrinha", "Milho verde": "Milho-verde", "MILHO": "Milho",
		"Feijão": "Feijão", "feijão-vagem": "Vagem e ervilha", "Mandioca": "Mandioca", "Mandioquinha-salsa": "Batata, inhame e cará",
		"Café+Banana+Pupunha": "Café", "Banana + café": "Banana", "Manga": "Abacate e manga",
	} {
		if r := DaCultura(cultura); r == nil || r.Nome != nome {
			t.Errorf("%s: veio %+v, esperado %s", cultura, r, nome)
		}
	}
	for _, c := range []string{"", "Não informada", "Pupunha"} {
		if r := DaCultura(c); r != nil {
			t.Errorf("%q não devia ter referência, veio %s", c, r.Nome)
		}
	}
}

func TestFosforoCritico(t *testing.T) {
	for argila, geral := range map[float64]float64{65: 8, 60: 12, 35: 12, 34.9: 20, 15: 20, 14: 30} {
		if v := DaCultura("milho").FosforoCritico(argila); v != geral {
			t.Errorf("milho, argila %v: %v", argila, v)
		}
		if v := DaCultura("alface").FosforoCritico(argila); v != geral*4 {
			t.Errorf("alface, argila %v: %v", argila, v)
		}
	}
}
