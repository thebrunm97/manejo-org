package state

import "testing"

func TestPedeLembrete(t *testing.T) {
	for texto, quer := range map[string]bool{
		"Me lembra sexta de aplicar a calda":          true,
		"ME LEMBRE amanhã de irrigar":                 true,
		"Avisa-me amanhã às 6 para vacinar os pintos": true,
		"pode me avisar daqui a 2 horas?":             true,
		"Quais são meus lembretes?":                   true,
		"cancela o lembrete da irrigação":             true,
		"não me lembro quanto colhi":                  false,
		"Colhi 20 kg de tomate":                       false,
		"o vizinho avisou que vai chover":             false,
	} {
		if got := pedeLembrete(texto); got != quer {
			t.Errorf("%q: %v", texto, got)
		}
	}
}
