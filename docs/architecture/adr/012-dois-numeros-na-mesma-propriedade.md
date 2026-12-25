# ADR-012: Dois números de WhatsApp na mesma propriedade

## Status: Aceito (2026-12-20). Etapas 1 a 3 em produção; etapa 4 (app) pronta, falta o PDF

## Contexto

Na agricultura familiar, quem trabalha no sítio costuma ser mais de uma pessoa.
Hoje o ManejoORG só conhece uma: cada número de WhatsApp é uma conta, e cada
propriedade tem um dono. Se o casal quer registrar o manejo, os dois usam o
mesmo celular, ou o segundo cria uma propriedade repetida.

O caso que motivou este desenho: uma produtora com pouca familiaridade com
tecnologia, cujo marido não lê nem escreve. Ele trabalha na mesma área e só
consegue usar o bot por voz.

**O que o sistema assume hoje** (levantado no código e no banco de produção em
2026-12-20):

- `profiles.telefone` é único e `propriedades.user_id` / `pmos.user_id` guardam
  um único dono.
- 57 policies de RLS citam `user_id`, e dezenas de RPCs do app comparam o dono
  com `auth.uid()`.
- `caderno_campo.user_id` é o dono para efeito de permissão no app (editar e
  apagar exigem `user_id = auth.uid()`). Não serve como autoria: dos 245
  registros, 107 estão sem `user_id` e 21 têm um `user_id` diferente do dono do
  PMO.
- O bot usa a chave de serviço, sem RLS. Nas RPCs `registrar_atividade_pmo`,
  `rpc_registrar_operacao_campo`, `rpc_registrar_compra_insumo` e
  `rpc_complementar_compra_insumo`, quem barra escrita em propriedade alheia é
  `assert_dono_pmo` (DT-102). `rpc_registrar_transacao_com_rateio` aceita o
  `user_id` que o bot envia.
- `pmo_acessos_profissionais` (DT-133) dá **leitura** a agrônomo e certificadora.
  `organizacao_usuarios` (ADR-010) dá gestão de cooperativa. Nenhuma das duas
  serve para alguém **registrar** no sítio de outra pessoa.

## Decisão

A propriedade continua com **um dono**. Outras pessoas entram como **ajudantes**:
cada uma tem a própria conta e o próprio número, e registra na propriedade do
dono. O dado é sempre do dono; o registro guarda quem o enviou.

### 1. Como convidar

1. A pessoa dona escreve ou fala "adicionar meu marido" (ou "minha filha", "um
   ajudante").
2. O bot pede o número. Ela digita, dita ou **compartilha o contato da agenda**,
   o caminho mais fácil para quem tem dificuldade de digitar. O cartão só é lido
   quando o bot acabou de pedir o número.
3. O bot repete nome e número e explica o que a pessoa vai poder fazer. Só envia
   o convite depois do "sim".
4. O convidado recebe **um áudio**, com o mesmo conteúdo em texto:
   "Oi! A Maria te convidou para registrar o trabalho do sítio junto com ela. É
   só falar comigo por áudio. Quer participar? Responda sim ou não."
5. Ele responde "sim", falando ou escrevendo. O bot cria a conta, liga o modo
   áudio, pergunta o nome e dá um exemplo do que falar.
6. A dona recebe o aviso: "José entrou no sítio. Se não foi essa pessoa, mande
   *remover José*."

Regras do convite:

- Vale 7 dias e só pode ser aceito pelo número convidado.
- O bot envia o convite **uma única vez**, entre 7h e 20h, sem insistir. O
  WhatsApp pode bloquear números que escrevem para quem nunca falou com eles, e
  o bot usa uma API não oficial. Se a pessoa mandar qualquer mensagem antes, a
  resposta já é o convite.
- Se o envio falhar (número sem WhatsApp, por exemplo), o bot tenta até três
  vezes, com 10 minutos de intervalo; depois cancela e avisa a dona.
- Limites iniciais: 3 pessoas por propriedade, contando convites sem resposta, e
  5 convites por dia. O mesmo número recebe no máximo dois convites da mesma
  propriedade em cerca de um mês.
- A dona é avisada também quando o convite é recusado ou vence.
- Convite recusado, vencido ou cancelado tem o telefone apagado em até 30 dias:
  é dado de alguém que não aceitou participar. O apagamento vale para a tabela de
  convites. As mensagens da conversa em que a dona informou o número seguem a
  retenção das demais.

| Situação | O que acontece |
|---|---|
| Número sem conta | Segue o fluxo acima. |
| Número com conta, sem propriedade | Aceita e passa a ajudar, sem novo cadastro. |
| Número com propriedade própria | Recusado na primeira versão, com explicação a quem convidou, sem revelar dados da outra conta. |
| Número já ajuda em outra propriedade | Recusado na primeira versão, da mesma forma. |
| Número errado | Quem recebe vê só o primeiro nome de quem convidou, e pode recusar. Se aceitar, a dona é avisada e pode remover. |
| Resposta que não é "sim" nem "não" | O bot responde com a pergunta, e só quando a pessoa escreve. Nada é interpretado como aceite. |
| Dona desiste | "Cancelar convite" invalida na hora. |

### 2. O que cada um pode fazer

| Ação | Dono | Ajudante |
|---|---|---|
| Registrar plantio, manejo, colheita, criação, compostagem, limpeza, propagação | Sim | Sim |
| Registrar compra, venda e despesa | Sim | Sim |
| Consultar os registros e as áreas | Sim | Sim, sem os valores em dinheiro |
| Previsão do tempo, dúvidas técnicas, lembretes próprios | Sim | Sim |
| Ver o balanço financeiro | Sim | Não |
| Criar ou mudar áreas, propriedade, localização e plano de manejo | Sim | Não |
| Ofertar à cooperativa | Sim | Não |
| Entrar no app pelo link, receber o caderno em PDF | Sim | Não, na primeira versão |
| Corrigir ou apagar registros no app | Sim, todos | Não |
| Convidar, remover pessoas, apagar a propriedade | Sim | Não |
| Sair da propriedade | Não se aplica | Sim |

Os valores saem da consulta do ajudante porque a soma das compras e vendas é
quase o balanço, que ele não vê. O PDF traz os mesmos valores.

A lista do ajudante é de **permissão**: uma ferramenta nova nasce proibida para
ele até ser incluída. A checagem fica na execução, não só na lista enviada à IA,
e vale também para cada item de um rascunho com vários registros
(`commit_mutation_draft`), que hoje aceita cota de cooperativa.

Cada pessoa confirma apenas os próprios rascunhos. `hitl_pending` e
`mutation_drafts` já são buscados por telefone, então o "sim" de um não grava o
pedido do outro. O aviso de registro repetido passa a dizer quem registrou
("José já registrou essa colheita hoje"), porque casais tendem a contar a mesma
coisa duas vezes.

### 3. Como remover o acesso

- A dona manda "remover José" e confirma, ou usa o botão no app (etapa 4).
- O ajudante pode mandar "quero sair do sítio".
- O corte vale na hora, mesmo para mensagem já na fila e rascunho à espera de
  "sim": a permissão é conferida **no banco, no momento de gravar**.
- Os registros feitos continuam no caderno, com o nome de quem os enviou. São
  histórico de compliance e não se apagam.
- A conta e os áudios continuam sendo do ajudante. Ele pode pedir a exclusão, e
  nesse caso o registro permanece sem o nome.
- Os dois são avisados.

### 4. O que muda no banco

**`propriedade_convites`**: `propriedade_id`, `convidado_por`, `telefone`,
`nome_informado`, `status` (`pendente`, `aceito`, `recusado`, `expirado`,
`cancelado`), `criado_em`, `expira_em`, `respondido_em`. Um convite pendente por
telefone.

**`propriedade_membros`**: `propriedade_id`, `user_id`, `papel` (`ajudante`),
`adicionado_por`, `convite_id`, `criado_em`, `removido_em`, `removido_por`. Um
vínculo ativo por pessoa. A linha nunca é apagada, só recebe `removido_em`, como
em `pmo_acessos_profissionais`.

**`registrado_por`** em `caderno_campo` e `transacoes_financeiras`: quem enviou,
com `ON DELETE SET NULL`. Registros antigos ficam nulos, porque `user_id` não
prova autoria e preencher seria inventar. `caderno_campo.responsavel` continua
sendo quem **executou** o trabalho, que pode ser outra pessoa.

**`dono_para_registro(pmo, propriedade, pessoa)`**: devolve o dono se a pessoa for
ele ou um ajudante ativo; caso contrário, recusa com `42501`. Substitui
`assert_dono_pmo` nas quatro RPCs e entra na de transações. As RPCs passam a
gravar `user_id` = dono e `registrado_por` = pessoa. A assinatura não muda: o bot
segue enviando o id de quem falou.

Todos os registros permitidos ao ajudante já passam por essas cinco RPCs,
inclusive os rascunhos em lote. As ferramentas que gravam direto na tabela
(áreas, canteiros, insumo do PMO, propriedade) ficam fora da lista dele.

Com isso, **nenhuma das policies de RLS existentes precisa mudar**. O dono vê,
corrige e exporta tudo como hoje, inclusive o que o ajudante registrou.

As duas tabelas têm RLS e só são escritas por RPC. O dono lê as da sua
propriedade; o ajudante lê o próprio vínculo.

### 5. O que muda no bot

`GetProfileByPhone` continua devolvendo a **pessoa**. Se houver vínculo ativo, o
perfil recebe em memória o PMO e a propriedade do dono, e a marca de ajudante. O
PMO é o ativo do dono, se for daquela propriedade; se não, o mais recente dela.

| Item | De quem é |
|---|---|
| Dados do sítio, limites de segurança | Propriedade |
| Cota diária de mensagens | Dono |
| Aceite dos termos, lembretes, formato de resposta, histórico da conversa, áudios | Pessoa |
| Memória de contexto (`pmo_memory_cache` e Redis) | Dono. O ajudante não lê nem escreve nela, para a conversa de um não aparecer na resposta ao outro |

A memória é por PMO, e separá-la por pessoa exigiria mudar tabela e RPCs. Em
2026-12-20 a tabela estava vazia em produção, e o histórico da conversa já é por
pessoa: deixar o ajudante fora resolve sem migration.

As buscas de compra por `user_id` (`PesoUnidadeConhecido`) passam a usar o id do
dono.

Se a consulta do vínculo falhar, a pessoa sem propriedade própria recebe "não
consegui abrir o sítio agora". Tratá-la como produtor novo abriria o cadastro de
uma propriedade que ela não tem.

## Três armadilhas a evitar

1. **Gravar o PMO do dono em `profiles.pmo_ativo_id` do ajudante.** Parece o
   caminho curto, mas quatro policies usam essa coluna como permissão. A de
   `transacoes_financeiras` é `FOR ALL`: o ajudante que entrasse no app poderia
   alterar e apagar o financeiro, e continuaria podendo depois de removido. O
   vínculo é resolvido a cada mensagem e nunca gravado no perfil.
2. **Trocar o `UserID` do bot pelo id do dono.** `enviar_link_app` gera o link de
   entrada com esse id: o ajudante receberia um link que entra **na conta do
   dono**. Mantendo o id da pessoa, um ponto esquecido no código resulta em
   gravação recusada, e não em conta invadida.
3. **Deixar a seleção automática de PMO agir sobre o ajudante.** `fsm.go` grava
   `pmo_ativo_id` quando o perfil não tem PMO, e os cadastros guiados criam
   propriedade. Os dois precisam ignorar quem é ajudante.

## Uso por quem não lê

- O modo áudio já existe e é ligado no aceite. O convidado pode desligar.
- Toda pergunta precisa ser respondível com "sim", "não" ou uma frase curta.
- Link e lista longa não servem. O resumo falado tem de caber em poucas frases.
- O resumo antes do "sim" é a única conferência que ele tem. Precisa dizer
  produto, quantidade, local e data por extenso.
- Os termos de uso precisam de uma versão curta falada. Mandar um link a quem não
  lê não é informar. Se essa forma basta para a LGPD, e que prova guardar, é
  pergunta para a revisão jurídica do item B5 da auditoria.

## Alternativas descartadas

- **Dois telefones na mesma conta.** É a menor mudança, mas mistura histórico,
  lembretes, aceite e formato de resposta, e não diz quem registrou.
- **Dois donos com os mesmos direitos.** Exige rever as policies e RPCs de posse,
  e qualquer um poderia remover o outro ou apagar a propriedade.
- **Esperar o ADR-010 completo.** O desenho de organização como tenant cobre este
  caso, mas depende de o bot usar JWT por usuário. `propriedade_membros` segue o
  mesmo princípio (o vínculo é da pessoa) e pode ser migrada depois.
- **Código de convite digitado.** Seguro, mas inviável para quem não lê.

## Etapas

Cada etapa é um PR, com aprovação própria antes de ir para produção.

1. **Banco**: tabelas, `registrado_por`, `dono_para_registro` e as cinco RPCs.
   Para quem já usa, nada muda. Migration
   `20261220210000_propriedade_ajudantes.sql`.
2. **Bot reconhece o ajudante**: vínculo, lista de permissão, cota, recusa do
   link, aviso de repetido com o nome de quem registrou. Ainda sem convite.
   Conferida em 2026-12-20 com Postgres e PostgREST reais: os registros ficam no
   nome do dono com `registrado_por` do ajudante, e o ajudante removido tem tudo
   recusado.
3. **Convite, aceite e remoção pelo WhatsApp**, com áudio e contato da agenda. As
   regras ficam em seis RPCs da migration `20261221090000_convites_ajudantes.sql`,
   e a conversa, sem IA, em `internal/state/convite_*.go`. Conferida em 2026-12-20
   com Postgres e PostgREST reais; o envio pelo WhatsApp ainda não foi testado.
4. **App**: aba "Pessoas" na propriedade, com botão de remover e de cancelar o
   convite, e "Registrado por" no caderno quando quem anotou foi um ajudante.
   Migration `20261225180000_ajudantes_no_app.sql`, conferida no banco de testes.
   Convidar continua só pelo WhatsApp. Falta o "registrado por" no PDF do
   caderno, que é gerado pelo bot.

A produtora só é convidada a usar depois da etapa 3 testada com números nossos.

## Testes obrigatórios

Com banco real, não só com mocks:

- Ajudante grava: `user_id` é o dono e `registrado_por` é ele.
- Ajudante removido com rascunho pendente responde "sim": nada é gravado.
- Pessoa sem vínculo e ajudante de outra propriedade: recusa `42501` nas cinco
  RPCs.
- Ajudante autenticado no app não lê nem altera caderno, transações ou
  propriedade do dono.
- Ajudante pede o link do app: nenhum link é gerado.
- Cada ferramenta fora da lista é recusada na execução.
- Convite vencido, cancelado, já usado ou respondido por outro número não cria
  vínculo.
- O "sim" de um não confirma o rascunho do outro.
- Para o dono sem ajudantes, o resultado das cinco RPCs é igual ao de hoje.

## Consequências

- (+) O trabalho de quem não lê passa a entrar no caderno, com autoria.
- (+) A permissão de gravar fica no banco, e a remoção vale na hora.
- (+) As policies e o app continuam valendo sem reescrita.
- (-) `user_id` e `registrado_por` precisam ser explicados a quem mexer no
  caderno: um é o dono do dado, o outro é quem enviou.
- (-) Na primeira versão, quem tem sítio próprio não pode ajudar em outro.
- (-) Áudio custa mais: hoje uma mensagem respondida em áudio desconta 15
  créditos, contra 5 em texto, e o plano gratuito tem 100 por dia.
- (-) O convite manda mensagem a quem não escreveu antes. O risco de bloqueio
  diminui com as regras acima, mas não some.

## Decisões de produto (2026-12-20)

1. **O ajudante não vê o balanço financeiro.** Ele também pode ser um empregado.
   O dono poderá liberar numa versão futura.
2. **As mensagens do ajudante descontam da cota do dono**, para o plano valer pela
   propriedade.
3. **Quem tem sítio próprio não ajuda em outro na primeira versão**, para o bot
   não gravar no sítio errado.

Referências: [ADR-010](./010-multitenancy-por-organizacao.md),
[ADR-002](./002-fat-database.md),
[`debitos_tecnicos.md`](../../../pmo-bot-go/docs/debitos_tecnicos.md) (DT-29,
DT-102, DT-133),
[auditoria de prontidão](../../auditorias/2026-12-10-prontidao-piloto-pago.md)
(B5).
