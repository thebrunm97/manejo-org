// Package logseguro tira dados pessoais do que o bot escreve no log.
//
// Fica na saída, e não em cada log.Printf, porque são dezenas de linhas com o
// telefone, e a próxima que alguém escrever também precisa sair mascarada. O
// texto das mensagens não dá para reconhecer aqui: quem loga não deve pô-lo.
package logseguro

import (
	"bytes"
	"io"
	"regexp"
)

var (
	// Celular ou fixo do Brasil e de Moçambique com o código do país, e o LID,
	// que o WhatsApp usa no lugar do número. Ficam os 4 últimos dígitos, que
	// bastam para achar uma conversa ao investigar um problema.
	reTelefone = regexp.MustCompile(`\b(?:55\d{6,7}|258\d{5})(\d{4})\b`)
	reLID      = regexp.MustCompile(`\b\d{6,}(\d{4})(@lid\b|:\d+@lid\b)`)
	reEmail    = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+`)

	enderecosWhatsApp = [][]byte{[]byte("@s.whatsapp.net"), []byte("@g.us"), []byte("@c.us")}
)

type saida struct{ destino io.Writer }

// Nova devolve um Writer que mascara telefones e e-mails antes de gravar em destino.
func Nova(destino io.Writer) io.Writer { return saida{destino} }

func (s saida) Write(linha []byte) (int, error) {
	if _, err := s.destino.Write(mascarar(linha)); err != nil {
		return 0, err
	}
	// O log espera o tamanho que entregou, não o da linha mascarada.
	return len(linha), nil
}

func mascarar(linha []byte) []byte {
	linha = reTelefone.ReplaceAll(linha, []byte("***$1"))
	linha = reLID.ReplaceAll(linha, []byte("***$1$2"))
	return reEmail.ReplaceAllFunc(linha, func(e []byte) []byte {
		for _, sufixo := range enderecosWhatsApp {
			if bytes.HasSuffix(e, sufixo) {
				return e
			}
		}
		return []byte("[e-mail]")
	})
}
