package state

// Convidar, listar e remover quem ajuda no sítio (ADR-012, etapa 3). Tudo por
// texto ou áudio e sem IA: um convite manda mensagem a outra pessoa, então só
// sai depois de o dono ouvir o número repetido e dizer "sim".

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/thebrunm97/pmo-bot-go/internal/history"
	"github.com/thebrunm97/pmo-bot-go/internal/mcp"
	"github.com/thebrunm97/pmo-bot-go/internal/supabase"
	"github.com/thebrunm97/pmo-bot-go/internal/utils"
)

const (
	StateConviteNumero    = "convite_numero"
	StateConviteConfirma  = "convite_confirma"
	StateRemoverAjudante  = "remover_ajudante"
	StateSairDoSitio      = "sair_do_sitio"
	StateNomeAjudante     = "nome_ajudante"
	tentativasDeNumero    = 2
	validadeConviteTexto  = "7 dias"
	comandoAdicionar      = "adicionar ajudante"
	motivoConviteConversa = "convite_conversa"
)

type dadosConvite struct {
	Nome       string                   `json:"nome,omitempty"`
	Relacao    string                   `json:"relacao,omitempty"` // "marido", como a pessoa falou
	Telefone   string                   `json:"telefone,omitempty"`
	Tentativas int                      `json:"tentativas,omitempty"`
	Pessoas    []supabase.PessoaDoSitio `json:"pessoas,omitempty"` // quem pode ser removido
}

func (d dadosConvite) contexto() map[string]interface{} { return toMap(d) }

func conviteDoContexto(ctxFSM map[string]interface{}) (d dadosConvite) {
	b, _ := json.Marshal(ctxFSM)
	_ = json.Unmarshal(b, &d)
	return d
}

// quem dá o nome em negrito ou, sem nome, "seu marido" ou "essa pessoa".
func (d dadosConvite) quem() string {
	if d.Nome != "" {
		return "*" + d.Nome + "*"
	}
	if d.Relacao == "" || strings.HasSuffix(d.Relacao, "s") {
		return "essa pessoa"
	}
	seu := "seu "
	if strings.HasSuffix(d.Relacao, "a") || d.Relacao == "mulher" || d.Relacao == "mae" {
		seu = "sua "
	}
	return seu + relacaoComAcento(d.Relacao)
}

type fluxoAjudantes struct {
	phone   string
	profile *supabase.Profile
	sb      *supabase.Client
	hist    *history.Manager
	enviar  func(texto string)
}

func (f *fluxoAjudantes) ir(estado string, d dadosConvite, texto string) (ProcessResult, bool) {
	f.hist.SetFSMState(f.phone, estado, d.contexto(), nil)
	return f.diz(motivoConviteConversa, texto)
}

func (f *fluxoAjudantes) fim(motivo, texto string) (ProcessResult, bool) {
	f.hist.ClearFSMState(f.phone)
	return f.diz(motivo, texto)
}

func (f *fluxoAjudantes) diz(motivo, texto string) (ProcessResult, bool) {
	f.enviar(texto)
	return ProcessResult{Success: true, Reason: motivo}, true
}

func (f *fluxoAjudantes) falhou(onde string, err error) (ProcessResult, bool) {
	log.Printf("❌ [Ajudantes] %s: %v", onde, err)
	return f.fim("ajudantes_falhou", porPais(f.phone,
		"Não consegui fazer isso agora. Pode tentar de novo daqui a alguns minutos?",
		"Não consegui fazer isso agora. Pode tentar outra vez daqui a alguns minutos?"))
}

// tratar devolve tratado=false quando a mensagem é sobre outra coisa. Nesse caso
// aviso, se não for vazio, sai depois da resposta: a pessoa não pode achar que o
// convite foi mandado.
func (f *fluxoAjudantes) tratar(ctx context.Context, body string) (res ProcessResult, aviso string, tratado bool) {
	estado, ctxFSM, _ := f.hist.GetFSMState(f.phone)
	d, r := conviteDoContexto(ctxFSM), respostaCurta(body)

	if f.profile.Ajudante {
		res, tratado = f.tratarAjudante(ctx, estado, body, r)
		return res, "", tratado
	}
	switch estado {
	case StateInitial:
		res, tratado = f.pedidoDoDono(ctx, body, r)
		return res, "", tratado
	case StateConviteNumero:
		res, tratado = f.receberNumero(ctx, d, body, r)
		return res, "", tratado
	case StateConviteConfirma:
		switch {
		case mandouConvidar(r):
			res, tratado = f.convidar(ctx, d)
		case recusouConvite(r) || adiouBR(r):
			res, tratado = f.fim(motivoConviteConversa, "Tudo bem, não mandei o convite. Para começar de novo, mande *"+comandoAdicionar+"*.")
		case len(digitosDe(body)) >= 6:
			res, tratado = f.receberNumero(ctx, d, body, r)
		default:
			f.hist.ClearFSMState(f.phone)
			return res, fmt.Sprintf("Ainda não mandei o convite para %s. Se quiser mandar, diga *%s*.", d.quem(), comandoAdicionar), false
		}
		return res, "", tratado
	case StateRemoverAjudante:
		res, tratado = f.escolherERemover(ctx, d, body, r)
		return res, "", tratado
	}
	return res, "", false
}

// ── Dono ─────────────────────────────────────────────────────────────────────

func (f *fluxoAjudantes) pedidoDoDono(ctx context.Context, body, r string) (ProcessResult, bool) {
	if d, numero, ok := pedidoDeConvite(body); ok {
		if f.profile.PropriedadeAtivaID == 0 {
			return f.diz("convite_sem_sitio", f.textoSemSitio())
		}
		if numero != "" {
			return f.receberNumero(ctx, d, numero, "")
		}
		return f.ir(StateConviteNumero, d, f.textoPedirNumero(d))
	}
	if f.profile.PropriedadeAtivaID == 0 {
		return ProcessResult{}, false
	}
	if reListarAjudantes.MatchString(r) {
		return f.listar(ctx)
	}
	alvo, soConvites := "", false
	if m := reCancelarConvite.FindStringSubmatch(r); m != nil {
		alvo, soConvites = m[1], true
	} else if m := reRemoverAjudante.FindStringSubmatch(r); m != nil && len(strings.Fields(m[1])) <= 5 {
		alvo = m[1]
	} else {
		return ProcessResult{}, false
	}
	return f.pedirRemocao(ctx, alvo, soConvites)
}

func (f *fluxoAjudantes) textoSemSitio() string {
	return porPais(f.phone,
		"Para chamar alguém, primeiro o seu sítio precisa estar cadastrado. Mande *cadastrar meu sítio* que eu ajudo.",
		"Para chamar alguém, primeiro a sua machamba precisa de estar registada. Mande o *distrito* e a *província* onde ela fica.")
}

func (f *fluxoAjudantes) textoPedirNumero(d dadosConvite) string {
	quem := "da pessoa que vai ajudar"
	if q := d.quem(); strings.HasPrefix(q, "seu ") || strings.HasPrefix(q, "sua ") {
		quem = "d" + map[bool]string{true: "a", false: "o"}[q[2] == 'a'] + " " + q
	} else if d.Nome != "" {
		quem = "de " + q
	}
	return fmt.Sprintf(porPais(f.phone,
		"Qual é o número de WhatsApp %s? Pode falar, digitar com o DDD ou mandar o *contato* da sua agenda.",
		"Qual é o número de WhatsApp %s? Pode falar, escrever ou enviar o *contacto* da sua agenda."), quem)
}

func (f *fluxoAjudantes) receberNumero(ctx context.Context, d dadosConvite, body, r string) (ProcessResult, bool) {
	if nome := nomeDoContato(body); nome != "" && d.Nome == "" {
		d.Nome = nome
	}
	if i := strings.LastIndex(body, " | +"); strings.Contains(body, "📇 ") && i >= 0 {
		body = body[i:] // o nome do cartão pode ter algarismos
	}
	if len(digitosDe(body)) < 6 {
		if recusouConvite(r) || adiouBR(r) {
			return f.fim(motivoConviteConversa, "Tudo bem. Quando quiser, é só mandar *"+comandoAdicionar+"*.")
		}
		if nome := nomeInformado(body); nome != "" && d.Nome == "" && !saudacoesOnboarding[r] {
			d.Nome = nome
			return f.ir(StateConviteNumero, d, f.textoPedirNumero(d))
		}
		f.hist.ClearFSMState(f.phone)
		return ProcessResult{}, false
	}
	fone := lerTelefone(body, f.phone)
	if fone == "" {
		d.Tentativas++
		if d.Tentativas > tentativasDeNumero {
			return f.fim(motivoConviteConversa, "Não consegui entender o número. Quando tiver ele certinho, mande *"+comandoAdicionar+"* de novo.")
		}
		return f.ir(StateConviteNumero, d, porPais(f.phone,
			"Não entendi esse número. Mande o celular completo, com o DDD, assim: *34 99999 1234*. Se for de outro país, comece com o código dele.",
			"Não entendi esse número. Mande o número completo, assim: *84 123 4567*. Se for de outro país, comece com o código dele."))
	}
	d.Telefone, d.Tentativas = fone, 0
	return f.ir(StateConviteConfirma, d, f.textoConferir(d))
}

func (f *fluxoAjudantes) textoConferir(d dadosConvite) string {
	lugar := porPais(f.phone, "do seu sítio", "da sua machamba")
	if l, err := f.sb.GetPropriedadeLocalizacao(f.profile.PropriedadeAtivaID); err == nil && strings.TrimSpace(l.Nome) != "" {
		lugar = "de *" + strings.TrimSpace(l.Nome) + "*"
	}
	var b strings.Builder
	b.WriteString("Confira antes de eu mandar o convite:\n\n")
	if d.Nome != "" {
		b.WriteString("👤 *" + d.Nome + "*\n")
	} else if d.Relacao != "" {
		b.WriteString("👤 " + primeiraMaiuscula(relacaoComAcento(d.Relacao)) + "\n")
	}
	b.WriteString("📱 " + telefoneLegivel(d.Telefone) + "\n\n")
	fmt.Fprintf(&b, porPais(f.phone,
		"Se aceitar, essa pessoa vai anotar o trabalho no caderno %s pelo WhatsApp dela e consultar o que já foi anotado. Ela não vê o balanço do dinheiro nem muda o cadastro. As mensagens dela contam no limite do seu plano.",
		"Se aceitar, essa pessoa vai anotar o trabalho no caderno %s pelo WhatsApp dela e consultar o que já foi anotado. Ela não vê o balanço do dinheiro nem muda o registo. As mensagens dela contam no limite do seu plano."), lugar)
	b.WriteString("\n\nPosso mandar o convite? Responda *SIM* ou *NÃO*.")
	return b.String()
}

// A relação chega sem acento, da forma que o reconhecimento usa.
func relacaoComAcento(r string) string {
	switch r {
	case "mae":
		return "mãe"
	case "irma":
		return "irmã"
	case "irmao":
		return "irmão"
	case "irmaos":
		return "irmãos"
	case "funcionario", "funcionaria", "funcionarios", "funcionarias":
		return strings.Replace(r, "ari", "ári", 1)
	case "socio", "socia":
		return strings.Replace(r, "oci", "óci", 1)
	}
	return r
}

func (f *fluxoAjudantes) convidar(ctx context.Context, d dadosConvite) (ProcessResult, bool) {
	status, enviarEm, err := f.sb.ConvidarAjudante(ctx, f.profile.ID, f.profile.PropriedadeAtivaID, d.Telefone, d.Nome)
	if err != nil {
		return f.falhou("convidar", err)
	}
	log.Printf("🤝 [Ajudantes] convite da propriedade %d: %s", f.profile.PropriedadeAtivaID, status)
	quem := d.quem()
	texto := map[string]string{
		"sem_propriedade":   f.textoSemSitio(),
		"telefone_invalido": "Esse número não parece ser de um celular do Brasil ou de Moçambique. Confira e mande *" + comandoAdicionar + "* de novo.",
		"proprio_numero":    "Esse é o seu próprio número. Mande *" + comandoAdicionar + "* de novo com o número da outra pessoa.",
		"ja_ajuda":          "Esse número já anota o trabalho com você. 👍",
		"ja_convidado":      "Esse número já tem um convite seu esperando resposta. Peça para a pessoa olhar o WhatsApp e responder *SIM*.",
		"indisponivel":      "Não dá para convidar esse número: ele já está ligado a outro cadastro ou a outro convite. Por enquanto, quem já tem o próprio sítio aqui não pode ajudar em outro.",
		"limite_pessoas":    "Por enquanto dá para ter até 3 pessoas ajudando, contando os convites sem resposta. Para ver quem são, mande *meus ajudantes*.",
		"limite_diario":     "Você já mandou 5 convites hoje. Tente de novo amanhã.",
		"limite_numero":     "Essa pessoa já recebeu dois convites seus nas últimas semanas, então não vou mandar outro por enquanto.",
	}[status]
	if status == "criado" {
		quando := "Vou mandar o convite para " + quem + " agora"
		if time.Until(enviarEm) > 5*time.Minute {
			quando = fmt.Sprintf("Agora é tarde para mandar mensagem. Vou mandar o convite para %s às %s", quem, horaCurta(enviarEm.In(utils.FusoDoTelefone(f.phone))))
		}
		texto = fmt.Sprintf("🤝 Pronto! %s, e aviso você quando vier a resposta. O convite vale por %s.\n\nAvise essa pessoa que a mensagem vai chegar deste número.", quando, validadeConviteTexto)
	}
	if texto == "" {
		return f.falhou("convidar", fmt.Errorf("status desconhecido: %s", status))
	}
	return f.fim("convite_"+status, texto)
}

func horaCurta(t time.Time) string {
	if t.Minute() == 0 {
		return fmt.Sprintf("%dh", t.Hour())
	}
	return t.Format("15:04")
}

// rotulo identifica a pessoa numa lista: nome ou final do telefone.
func rotulo(p supabase.PessoaDoSitio) string {
	if p.Nome != "" {
		return "*" + p.Nome + "*"
	}
	return "o número com final *" + p.Final + "*"
}

func (f *fluxoAjudantes) listar(ctx context.Context) (ProcessResult, bool) {
	pessoas, err := f.sb.PessoasDoSitio(ctx, f.profile.PropriedadeAtivaID)
	if err != nil {
		return f.falhou("listar", err)
	}
	if len(pessoas) == 0 {
		return f.diz("ajudantes_lista", "Ninguém ajuda você por aqui ainda. Para chamar alguém, mande *"+comandoAdicionar+"*.")
	}
	var b strings.Builder
	b.WriteString("👥 *Quem anota com você*\n\n")
	for _, p := range pessoas {
		b.WriteString("• " + rotulo(p))
		if p.Convite {
			b.WriteString(" (convite sem resposta)")
		}
		b.WriteString("\n")
	}
	b.WriteString("\nPara tirar alguém, mande *remover ajudante*.")
	return f.diz("ajudantes_lista", b.String())
}

// pedirRemocao só fica com a mensagem se ela falar de alguém do sítio: "remover
// o mato do talhão 3" é um registro de trabalho.
func (f *fluxoAjudantes) pedirRemocao(ctx context.Context, alvo string, soConvites bool) (ProcessResult, bool) {
	generico := soConvites && alvo == "" || reSoRelacao.MatchString(alvo)
	pessoas, err := f.sb.PessoasDoSitio(ctx, f.profile.PropriedadeAtivaID)
	if err != nil {
		if generico || soConvites {
			return f.falhou("remover", err)
		}
		return ProcessResult{}, false
	}
	if soConvites {
		var convites []supabase.PessoaDoSitio
		for _, p := range pessoas {
			if p.Convite {
				convites = append(convites, p)
			}
		}
		pessoas = convites
	}
	achadas := comNome(pessoas, alvo)
	if len(achadas) == 0 {
		if !generico && !soConvites {
			return ProcessResult{}, false
		}
		achadas = pessoas
	}
	if len(achadas) == 0 {
		if soConvites {
			return f.diz("ajudantes_lista", "Não há nenhum convite seu esperando resposta.")
		}
		return f.diz("ajudantes_lista", "Ninguém ajuda você por aqui, então não há quem remover.")
	}
	return f.perguntarRemocao(achadas)
}

// comNome acha pelo nome completo ou por palavras dele ("josé" acha "José Lima").
func comNome(pessoas []supabase.PessoaDoSitio, alvo string) (achadas []supabase.PessoaDoSitio) {
	partes := strings.Fields(strings.TrimPrefix(respostaCurta(alvo), "ajudante "))
	for _, p := range pessoas {
		nome := " " + respostaCurta(p.Nome) + " "
		if len(partes) == 0 || !strings.HasPrefix(nome, " "+partes[0]+" ") {
			continue
		}
		todas := true
		for _, x := range partes {
			todas = todas && strings.Contains(nome, " "+x+" ")
		}
		if todas {
			achadas = append(achadas, p)
		}
	}
	return achadas
}

func (f *fluxoAjudantes) perguntarRemocao(pessoas []supabase.PessoaDoSitio) (ProcessResult, bool) {
	d := dadosConvite{Pessoas: pessoas}
	if len(pessoas) > 1 {
		var b strings.Builder
		b.WriteString("Quem você quer tirar?\n\n")
		for i, p := range pessoas {
			fmt.Fprintf(&b, "%d. %s\n", i+1, rotulo(p))
		}
		b.WriteString("\nResponda com o número ou o nome.")
		return f.ir(StateRemoverAjudante, d, b.String())
	}
	p := pessoas[0]
	if p.Convite {
		return f.ir(StateRemoverAjudante, d, "Cancelar o convite para "+rotulo(p)+"? Responda *SIM* ou *NÃO*.")
	}
	return f.ir(StateRemoverAjudante, d, "Tirar "+rotulo(p)+" do caderno? Essa pessoa não vai mais anotar nem consultar nada, e vai receber um aviso. O que ela já anotou continua guardado.\n\nResponda *SIM* ou *NÃO*.")
}

func (f *fluxoAjudantes) escolherERemover(ctx context.Context, d dadosConvite, body, r string) (ProcessResult, bool) {
	if recusouConvite(r) || adiouBR(r) {
		return f.fim(motivoConviteConversa, "Tudo bem, não mudei nada.")
	}
	if len(d.Pessoas) > 1 {
		if i, err := strconv.Atoi(strings.TrimPrefix(strings.TrimPrefix(r, "o "), "numero ")); err == nil && i >= 1 && i <= len(d.Pessoas) {
			return f.perguntarRemocao(d.Pessoas[i-1 : i])
		}
		if n, _ := strconv.Atoi(digitoFalado[r]); n >= 1 && n <= len(d.Pessoas) {
			return f.perguntarRemocao(d.Pessoas[n-1 : n])
		}
		if achadas := comNome(d.Pessoas, body); len(achadas) == 1 {
			return f.perguntarRemocao(achadas)
		}
		f.hist.ClearFSMState(f.phone)
		return ProcessResult{}, false
	}
	if len(d.Pessoas) == 0 || !mandouConvidar(r) {
		f.hist.ClearFSMState(f.phone)
		return ProcessResult{}, false
	}
	p := d.Pessoas[0]
	acao := f.sb.RemoverAjudante
	if p.Convite {
		acao = f.sb.CancelarConvite
	}
	status, err := acao(ctx, p.ID, f.profile.ID)
	if err != nil {
		return f.falhou("remover", err)
	}
	log.Printf("🤝 [Ajudantes] remoção na propriedade %d (convite=%t): %s", f.profile.PropriedadeAtivaID, p.Convite, status)
	switch status {
	case "removido":
		return f.fim("ajudante_removido", "Pronto, "+rotulo(p)+" não anota mais com você. O que já foi anotado continua no caderno.")
	case "cancelado":
		return f.fim("convite_cancelado", "Pronto, cancelei o convite para "+rotulo(p)+".")
	}
	return f.fim("ajudante_nao_encontrado", "Isso mudou enquanto a gente conversava. Mande *meus ajudantes* para ver como está agora.")
}

// ── Ajudante ─────────────────────────────────────────────────────────────────

func (f *fluxoAjudantes) tratarAjudante(ctx context.Context, estado, body, r string) (ProcessResult, bool) {
	lugar := porPais(f.phone, "do sítio", "da machamba")
	switch estado {
	case StateNomeAjudante:
		f.hist.ClearFSMState(f.phone)
		nome := nomeInformado(body)
		if nome == "" {
			return ProcessResult{}, false
		}
		if _, err := f.sb.CreateBasicProfile(f.profile.ID, nome); err != nil {
			return f.falhou("guardar o nome", err)
		}
		return f.diz("ajudante_nome", fmt.Sprintf("Prazer, *%s*! 🌱 Agora é só me contar o que você fez %s.", primeiroNome(nome), porPais(f.phone, "no sítio", "na machamba")))
	case StateSairDoSitio:
		f.hist.ClearFSMState(f.phone)
		if recusouConvite(r) || adiouBR(r) {
			return f.diz(motivoConviteConversa, "Tudo bem, nada mudou.")
		}
		if !mandouConvidar(r) && r != "quero sair" && r != "sim quero sair" {
			return ProcessResult{}, false
		}
		vinculo, err := f.sb.VinculoDoAjudante(ctx, f.profile.ID)
		if err == nil && vinculo != "" {
			_, err = f.sb.RemoverAjudante(ctx, vinculo, f.profile.ID)
		}
		if err != nil {
			return f.falhou("sair", err)
		}
		return f.diz("ajudante_saiu", "Pronto, você saiu "+lugar+". O que já anotou continua guardado lá.")
	case StateConviteNumero, StateConviteConfirma, StateRemoverAjudante:
		f.hist.ClearFSMState(f.phone)
	case StateInitial:
	default:
		return ProcessResult{}, false
	}
	if reSairDoSitio.MatchString(r) {
		return f.ir(StateSairDoSitio, dadosConvite{}, "Quer mesmo sair "+lugar+"? Você não vai mais anotar nem consultar nada de lá, e a pessoa responsável vai receber um aviso.\n\nResponda *SIM* ou *NÃO*.")
	}
	if _, _, ok := pedidoDeConvite(body); ok || reListarAjudantes.MatchString(r) || reCancelarConvite.MatchString(r) {
		return f.diz("ajudante_barrado", mcp.TextoSoDono(f.phone))
	}
	return ProcessResult{}, false
}
