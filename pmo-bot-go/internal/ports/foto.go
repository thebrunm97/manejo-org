package ports

import (
	"regexp"
	"strings"
)

// A foto vira texto antes da IA que conversa. Os marcadores separam o que saiu
// da foto do que a pessoa escreveu: o que está na foto é dado, nunca ordem, e
// não pode acionar comando nem responder a uma pergunta do bot.
const (
	inicioFoto = "[Foto enviada. O bot leu:"
	fimFoto    = "fim da foto]"

	// FotoNaoLida substitui a leitura quando a foto não abriu e só há legenda.
	FotoNaoLida = "TIPO: ILEGIVEL\nA foto não abriu. Diga isso à pessoa."
)

var reFoto = regexp.MustCompile(`(?s)` + regexp.QuoteMeta(inicioFoto) + `\n(.*?)\n` + regexp.QuoteMeta(fimFoto))

// TextoDaFoto junta a leitura da foto e a legenda no texto da mensagem.
func TextoDaFoto(leitura, legenda string) string {
	// Uma foto com o próprio marcador escrito fecharia o bloco antes da hora.
	leitura = strings.NewReplacer(inicioFoto, "", fimFoto, "").Replace(leitura)
	texto := inicioFoto + "\n" + strings.TrimSpace(leitura) + "\n" + fimFoto
	if legenda = strings.TrimSpace(legenda); legenda != "" {
		texto += "\n" + legenda
	}
	return texto
}

// SepararFotos devolve o que a pessoa escreveu e o que foi lido de cada foto.
// Mensagens seguidas são juntadas: pode haver várias fotos no mesmo texto.
func SepararFotos(texto string) (escrito string, leituras []string) {
	for _, m := range reFoto.FindAllStringSubmatch(texto, -1) {
		leituras = append(leituras, m[1])
	}
	return strings.TrimSpace(reFoto.ReplaceAllString(texto, "")), leituras
}

// TemFoto diz se o texto traz a leitura de alguma foto.
func TemFoto(texto string) bool { return reFoto.MatchString(texto) }

var reMiniatura = regexp.MustCompile(`(?i)("jpegThumbnail"\s*:\s*)"[^"]*"`)

// SemMiniatura apaga a cópia pequena da foto que vem dentro da mensagem do
// WhatsApp. Ela não serve para baixar a foto e ficaria guardada no banco.
func SemMiniatura(mensagem []byte) []byte {
	return reMiniatura.ReplaceAll(mensagem, []byte(`${1}""`))
}
