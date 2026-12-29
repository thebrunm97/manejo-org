# ⚙️ RPCs — Funções de Banco de Dados

O ManejoORG utiliza Funções Postgres (RPCs) para garantir que operações complexas sejam atômicas (tudo ou nada) e que a lógica de negócio seja consistente entre o Bot do WhatsApp e o Frontend PWA.

---

## 1. RPCs de Registro (Caderno de Campo)

### `registrar_atividade_pmo`
É a função principal utilizada pelo Bot para registros genéricos.
- **Uso:** Plantio, Colheita, Manejo, etc.
- **Principais Argumentos:** `pmo_id_arg`, `atividade_arg`, `produto_arg`, `quantidade_valor_arg`, `talhao_nome_arg`.
- **Lógica Interna:** Verifica se o talhão existe, cria o registro no caderno e vincula ao PMO ativo.

### `rpc_registrar_compra_insumo`
Especializada para o Formulário 06 (Aquisição).
- **Uso:** Registro de compra de sementes, adubos ou ferramentas.
- **Argumentos:** `pmo_id_arg`, `produto_arg`, `quantidade_arg`, `fornecedor_arg`.
- **Lógica Interna:** Se o insumo for novo, ele é adicionado ao catálogo do PMO automaticamente.

### `rpc_registrar_operacao_campo`
Função polimórfica que lida com operações técnicas específicas.
- **Tipos de Operação:** `Limpeza`, `Propagacao`, `Plantio`, `Manejo`, `Compostagem`, `Colheita`, `Venda`, `Avicultura`.
- **Local:** `talhao_nome` é o que o produtor disse ("Talhão 1, canteiro 3"). `talhao_id` e `canteiro_ids` saem de `resolver_local_do_caderno`; o texto fica sempre em `talhao_canteiro`.
- **Financeiro:** com `valor_total`, chama `lancar_caderno_no_financeiro`.
- **Diferencial:** Aceita uma estrutura JSON flexível para `detalhes_arg`, permitindo campos específicos para cada tipo de tarefa (ex: temperatura da pilha de compostagem).
- **Propagacao / Plantio:** `sistema_organico` no payload é `true`, `false` ou ausente. Ausente grava vazio ("não informado"); a modalidade do talhão não é usada (DT-175).
- **Compostagem:** grava só no `caderno_campo`, com os mesmos campos do app em `detalhes_tecnicos` (`acao`, `n_pilha`, `ingredientes`, `temperatura`). `acao`: `Nova Pilha`, `Revirada`, `Temperatura`, `Agua` ou `Uso`. A pilha não precisa ter sido cadastrada antes.
- **Hardening (Zero-Trust):** Inclui validação server-side via `is_chemical_input`. Esta função consulta a tabela `insumos_proibidos` dinamicamente. Se o talhão for `ORGANICO` ou `TRANSICAO`, a função bloqueia sumariamente qualquer insumo que conste na blacklist química, retornando um erro `P0001` (Raise Exception).

---

### `create_caderno_registro(p_payload)`, `update_caderno_registro(p_id, p_payload)` e `delete_caderno_registro(p_id)`
Registros feitos no app, pelo gateway Go. Só o dono grava.
- Preenchem `talhao_id` e `canteiro_ids` a partir do texto em `talhao_canteiro` e chamam `lancar_caderno_no_financeiro`.
- Na edição, o financeiro só é refeito quando muda valor, tipo, data, comprador, nota, local ou destinação.
- Para tirar um valor na edição, mande `valor_total: null`; um campo ausente fica como estava.

### `lancar_caderno_no_financeiro(p_registro_id, p_local_mudou)`
**Função interna.** Deixa o lançamento igual ao registro do caderno: cria, acerta ou retira. É a única regra de categoria para bot e app.
- Venda e saída ou abate de aves são `RECEITA`; o resto é `DESPESA` (colheita em Mão de Obra; plantio, manejo e compras em Insumos).
- Sem valor, registro cancelado, e venda com destinação de doação, consumo, perda ou processamento: não há lançamento.
- Vários talhões dividem o valor em partes iguais. Sem talhão conhecido, vale para a propriedade toda.
- Não mexe em lançamento ligado a mais de um registro, nem na categoria e na situação do pagamento que o produtor ajustou.

### `resolver_local_do_caderno(p_propriedade_id, p_pmo_id, p_texto)`
**Função interna.** Texto livre -> `talhao_ids` e `canteiro_ids` cadastrados na propriedade. Ambíguo ou desconhecido fica de fora: "Canteiro 3", com dois talhões que têm um, não escolhe nenhum.

### `dono_para_registro`
**Função interna das RPCs acima e de `rpc_registrar_transacao_com_rateio` (ADR-012).** Recebe PMO, propriedade e a pessoa que falou com o bot, e devolve o dono do dado. Recusa com `42501` quem não é o dono nem ajudante ativo daquela propriedade.
- Nas tabelas, `user_id` é o dono do dado e `registrado_por` é quem enviou.
- Roda a cada gravação: remover um ajudante (`propriedade_membros.removido_em`) vale na hora.
- Só `service_role` executa.

### Convites de ajudantes (ADR-012)
Só o bot (`service_role`) executa. Quando a resposta é `{ status }`, a recusa vem no status, não como erro.
- `convidar_ajudante(p_dono, p_propriedade_id, p_telefone, p_nome)`: cria o convite e aplica os limites. Devolve também `enviar_em` (entre 7h e 20h de quem recebe).
- `reservar_convites(p_convite)`: chamada a cada minuto; vence os antigos, apaga telefones de quem não aceitou e devolve os convites a enviar, já marcados. Com `p_convite`, só aquele.
- `convite_nao_enviado(p_convite)`: devolve à fila; na terceira falha cancela e avisa quem convidou.
- `responder_convite(p_convite, p_telefone, p_pessoa, p_aceita)`: cria o vínculo, se o número e a conta forem os convidados.
- `remover_ajudante(p_membro, p_por)`: pelo dono ou pelo próprio ajudante; avisa a outra parte.
- `cancelar_convite(p_convite, p_dono)`.

**Pelo app** (só `authenticated`; quem pede é sempre `auth.uid()`; migration `20261225180000_ajudantes_no_app.sql`):

- `pessoas_da_propriedade(p_propriedade_id)`: só para o dono; para os outros, vazia. Devolve `id`, `user_id`, `nome`, `telefone_final` (4 dígitos), `situacao` (`ativo`, `saiu`, `convidado`), `desde` e `ate`. Quem saiu continua na lista para o caderno mostrar quem registrou.
- `remover_ajudante_app(p_membro)` e `cancelar_convite_app(p_convite)`: as mesmas regras das funções acima. `status`: `removido` ou `cancelado`, e `nao_encontrado`.

## 2. RPCs de Infraestrutura

### `criar_infraestrutura_pmo`
Utilizada para configurar a fazenda rapidamente.
- **Ação:** Cria um **Talhão** e múltiplos **Canteiros** associados em uma única transação.
- **Benefício:** Evita estados inconsistentes (canteiro sem talhão pai).

---

## 2.1. RPCs de Onboarding

### `complete_onboarding`
Finaliza o cadastro do produtor no fluxo web (PWA).
- **Argumentos:** `p_tipo_perfil`, `p_culturas_interesse`, `p_latitude`, `p_longitude`, `p_modalidade_producao`, `p_nome_propriedade` (opcional, DT-76).
- **Nome da propriedade (DT-76):** o informado; sem ele, `Propriedade de <primeiro nome do produtor>`; só cai em `Sítio / Fazenda` se o perfil não tiver nome.
- **Ação:** Atualiza o `profile`, cria a propriedade e o talhão default ("Sede") do produtor,
  e marca `profiles.propriedade_ativa_id`.
- **Retorno:** `{ success, propriedade_id, talhao_id, already_onboarded? }`. Em erro de
  autenticação ou modalidade inválida: `{ success: false, error }`.
- **Idempotência (DT-74):** se o produtor já tiver `propriedade_ativa_id` setado, a função não
  insere de novo — apenas retorna `already_onboarded: true` com os ids já existentes. A corrida de
  duas chamadas concorrentes é coberta por um advisory lock por usuário no início da transação
  (desde o DT-76; antes era um índice único parcial pelo nome fixo, que não serve mais com nome livre).
- **Permissões:** só `authenticated` e `service_role`.
- **Validação de modalidade (DT-75):** `p_modalidade_producao` fora do enum conhecido
  (`ORGANICO`/`CONVENCIONAL`/`TRANSICAO`/`EM_CONVERSAO`/`CONVERSAO`) retorna erro explícito, em
  vez de cair silenciosamente em `CONVENCIONAL`.

---

## 2.2. RPCs de Organização (OPAC/OCS/cooperativa)

### `is_gestor_organizacao`
Diz se o usuário logado é gestor da organização: admin, coordenação vinculada em
`organizacao_usuarios` (ADR-010, peça 1) ou gestor legado por propriedade em
`organizacao_membros`. É a regra única usada por `get_coop_dashboard_stats`,
`rpc_exportar_organizacao`, o RLS de `organizacoes`/`organizacao_membros` e o frontend.
- **Argumentos:** `p_organizacao_id bigint`. **Retorno:** `boolean`.

### `rpc_admin_configurar_organizacao`
Monta uma organização de piloto a partir de telefones de produtores e e-mails da coordenação.
Só `service_role` (SQL Editor/MCP); nenhum usuário do app executa.
- **Argumentos:** `p_nome`, `p_tipo`, `p_slug`, `p_cnpj`, `p_telefones_produtores text[]`,
  `p_emails_gestores text[]`, `p_marcar_pro` (padrão `true`), `p_aplicar` (padrão `false` = simulação).
- **Ação:** cria a organização pelo slug se não existir; para cada telefone acha o perfil
  (`normalize_phone`) e a propriedade (a ativa, ou a única) e vincula como `membro`; marca o
  produtor vinculado como `pro`; adiciona a coordenação em `organizacao_usuarios`.
  Idempotente; nunca desvincula nem rebaixa plano.
- **Retorno:** `{ aplicado, organizacao, resumo, produtores[{telefone (4 últimos dígitos), status,
  nome, propriedade_id, plano}], gestores[{email, status}] }`.
- **Roteiro:** [`docs/guides/montar-organizacao-piloto.md`](../guides/montar-organizacao-piloto.md).

### `rpc_exportar_organizacao`
Exportação consolidada de todas as propriedades de uma organização (auditoria do piloto, B3).
- **Argumentos:** `p_organizacao_id bigint`.
- **Acesso:** `is_gestor_organizacao` (coordenação em `organizacao_usuarios`, gestor por
  propriedade ou admin). Os outros recebem erro `42501`; `anon` nem executa.
- **Retorno:** JSONB `{ formato, versao, gerado_em, organizacao, propriedades, pmos, talhoes,
  pmo_insumos, pmo_manejo, caderno_campo }`. Cada linha traz `propriedade_id` para ligar as listas.
- **Escopo:** propriedades de `organizacao_membros`; PMOs com `propriedade_id` delas, mais os PMOs
  legados com `propriedade_id` nulo cujo dono tem **uma única** propriedade (com mais de uma, o PMO
  fica de fora por ser ambíguo); caderno, talhões, insumos e manejos desses PMOs/propriedades.
  O caderno vai inteiro, inclusive registros `CANCELADO`. Ficam de fora o telefone do produtor e
  campos internos (`audio_url`, `raw_payload_id`, `idempotency_key`).
- **Uso:** botão "Exportar dados" do painel `/coop/organizacao/:slug/dashboard`, que gera um `.zip`
  com `dados.json` e um CSV por lista (`coopExportService.ts`). Por SQL, como admin:
  ```sql
  select set_config('request.jwt.claims', json_build_object('sub', '<uuid do admin>')::text, true);
  select public.rpc_exportar_organizacao(7);
  ```

## 2.3. RPCs de LGPD

### `registrar_consentimento`
Registra o aceite ou a recusa dos Termos de Uso e da Política de Privacidade (auditoria do piloto, B5).
- **Argumentos:** `p_versao text`, `p_canal text` (`whatsapp`|`web`), `p_aceito boolean`,
  `p_evidencia jsonb` (ex.: `message_id`, `texto`, `raw_payload_id`), `p_user_id uuid` (só service_role).
- **Acesso:** usuário logado registra só para si (`auth.uid()`); o bot (service_role) informa
  `p_user_id`; `anon` não executa.
- **Ação:** insere em `consentimentos` (só inserção, prova do aceite); com `p_aceito = true`,
  atualiza `profiles.termos_versao_aceita` e `termos_aceitos_em`, que o bot consulta a cada mensagem.
- **Retorno:** `{ success, consentimento_id }`.

## 2.4. RPCs de Lembretes

### `reservar_lembretes`
Devolve os lembretes vencidos da tabela `lembretes` e os marca como `enviando`. O bot chama a cada minuto (`internal/jobs/lembretes.go`).
- **Argumentos:** `p_limite integer` (padrão 50).
- **Acesso:** só `service_role`. O produtor lê os próprios lembretes pela tabela (RLS) e cria ou cancela pela conversa.
- **Ação:** a reserva é atômica (`FOR UPDATE SKIP LOCKED`), então dois bots no ar durante um deploy não enviam o mesmo aviso. Reserva sem confirmação há mais de 10 min volta a ser tentada; vencido há mais de 24 h vira `expirado`.
- **Retorno:** linhas `id, telefone, texto, quando, tipo`. `lembrete` foi pedido pelo produtor; `aviso` vem da cooperativa e é enviado como está.

### `agendar_aviso`
Põe um aviso da cooperativa na fila dos lembretes, entre 7h e 20h no horário de quem recebe.
- **Argumentos:** `p_user_id uuid`, `p_texto text` (`{moeda}` vira `R$` ou `MT`). Sem telefone no perfil, não faz nada.
- **Acesso:** só outras funções do banco.

## 2.5. RPCs da Cooperativa

Uma demanda (`demandas_coletivas`) pertence à organização de `cooperativa_id`. As ofertas ficam em
`cotas_produtores`, uma por propriedade em cada demanda, e só mudam por estas funções. Um trigger
soma as ofertas aceitas em `demandas_coletivas.quantidade_assumida`. `demandas_intencoes` é só histórico.

### `create_demanda_coletiva`
Publica uma demanda e avisa no WhatsApp os produtores da organização (trigger `avisar_nova_demanda`, um aviso por produtor).
- **Argumentos:** `p_payload jsonb` (`titulo`, `descricao`, `cultura`, `unidade`, `quantidade_total`, `preco_referencia`, `data_entrega`, `modalidade_exigida`, `cooperativa_id`). Status e total do payload são ignorados.
- **Acesso:** `is_gestor_organizacao`.

### `ofertar_demanda`
O produtor oferta para uma demanda aberta da organização dele. Ofertar de novo corrige a quantidade, enquanto a oferta não foi aceita.
- **Argumentos:** `p_demanda_id uuid`, `p_propriedade_id bigint`, `p_quantidade numeric`, `p_observacao text`, `p_user_id uuid` (só service_role, usado pelo bot).
- **Retorno:** `{ cota_id, status, quantidade }`.
- **Erros com código:** `DEMANDA_ENCERRADA`, `OFERTA_ACEITA`, `ERRO_CAPACIDADE` (só em kg). As telas tiram o código e mostram o resto.

### `listar_ofertas_demanda`
Ofertas de uma demanda, com o nome do produtor e da propriedade.
- **Argumentos:** `p_demanda_id uuid`. **Acesso:** `is_gestor_organizacao`.
- **Retorno:** linhas `id, produtor, propriedade, quantidade, status, observacao, created_at`.

### `responder_oferta`
A coordenação aceita ou recusa, e o produtor é avisado no WhatsApp. Pode voltar atrás enquanto nada foi entregue.
- **Argumentos:** `p_cota_id uuid`, `p_aceitar boolean`. **Acesso:** `is_gestor_organizacao`.
- **Retorno:** o novo status (`confirmada` ou `recusada`).

### `encerrar_demanda`
A demanda sai do mural e não recebe mais ofertas (`fechada`). As ofertas aceitas continuam valendo; as sem resposta são recusadas, com um aviso no WhatsApp por produtor.
- **Argumentos:** `p_demanda_id uuid`. **Acesso:** `is_gestor_organizacao`.
- **Retorno:** quantos produtores foram avisados. Repetir não avisa de novo.

### `retirar_oferta`
O produtor desiste da oferta que a cooperativa ainda não respondeu (`cancelada`). Pode ofertar de novo enquanto a demanda estiver aberta.
- **Argumentos:** `p_demanda_id uuid`, `p_propriedade_id bigint`. **Acesso:** quem é dono da propriedade.
- **Erro com código:** `OFERTA_ACEITA`.

---

## 2.6. RPCs do Perfil, do Plano e do Monitor

### `update_profile(p_updates jsonb)`
Grava só os campos enviados do próprio perfil: `nome`, `telefone`, `avatar_url`, `pmo_ativo_id`, `propriedade_ativa_id`, `consentimento_replay_sessao` e `preferencia_resposta` (`texto`, `audio` ou `automatico`; vazio = o padrão do bot). Um campo fora dessa lista é ignorado. `telefone` só aceita vazio (desconectar); um número enviado é ignorado, porque ele entra pelo código `CONECTAR` ou pelo cadastro no WhatsApp.

### `create_propagacao_item(p_pmo_id bigint, p_payload jsonb)`
Item de semente ou muda da seção 9 do plano. Com `id` (uuid) no payload, repetir o envio devolve a mesma linha; um `id` usado em outro plano é recusado.

### `toggle_bot_pause(p_phone text, p_paused boolean)` e `get_bot_pause_status(p_phone text)`
Pausam o bot para um telefone (Monitor ao Vivo). Só a administração pausa e consulta; o bot consulta com a chave de serviço. Sem login, ninguém executa.

### `salvar_plano(p_id bigint, p_dados jsonb, p_secoes jsonb, p_base jsonb)`
Como o aplicativo salva um plano existente, pelo gateway Go. `p_dados` aceita `nome_identificador` e `status`; `p_secoes` são só as seções alteradas, e `p_base` as mesmas seções como foram lidas. Devolve `{"status":"salvo"}` ou, se alguma mudou no servidor desde a leitura, `{"status":"conflito","secoes":{...}}` com a versão do servidor, sem gravar nada. `update_pmo`, que regrava o plano inteiro, fica para versões antigas do aplicativo.
- **Exemplo:** `SELECT public.salvar_plano(1, '{"status":"RASCUNHO"}', '{"secao_16_sac":{}}', '{}');`

### `plano_para_conversa(p_pmo_id bigint, p_pessoa uuid)`
Só o bot (`service_role`), e só para a pessoa dona do plano. Devolve o que a conversa do plano de manejo precisa: `nome`, `secoes` (11, 12, 14, 15 e 16), `rascunho` e `caderno` (contagens do último ano e até 5 compradores, para sugerir respostas).

### `guardar_rascunho_do_plano(p_pmo_id bigint, p_pessoa uuid, p_conteudo jsonb)`
Só o bot. Guarda em `plano_rascunhos` as respostas ainda não confirmadas, para continuar outro dia. O rascunho some quando uma seção é salva.

### `salvar_secao_do_plano(p_pmo_id bigint, p_pessoa uuid, p_secao text, p_campos jsonb, p_visto jsonb)`
Só o bot. Grava em `pmos.form_data` apenas os campos enviados de uma seção; o resto do plano não muda. `p_visto` é a seção como foi lida: se um dos campos mudou desde então, nada é gravado e a resposta é `{"status":"mudou"}`.
- **Exemplo:** `SELECT public.salvar_secao_do_plano(1, '<uuid>', 'secao_16_sac', '{"formas_reclamacoes_criticas":{"formas_reclamacoes_criticas":"Na feira"}}', NULL);`

---

## 3. RPCs de Inteligência (IA)

### `match_farm_documents`
Base para o Agente Agronomist.
- **Funcionamento:** Recebe um `embedding` (vetor 1536) e realiza uma busca de similaridade de cosseno na tabela `farm_documents`.
- **Retorno:** Os top N fragmentos de texto mais próximos à dúvida do usuário.

---

## 4. Vantagens desta Abordagem
1. **Atomicidade:** Se o registro do caderno falhar, a atualização do estoque ou do PMO também é revertida.
2. **Performance:** Reduz o número de viagens (round-trips) entre o backend e o banco de dados.
3. **Segurança:** A lógica de validação de dados reside no banco, impedindo que dados malformados sejam inseridos por qualquer cliente.
4. **DRY (Don't Repeat Yourself):** O Bot (Go) e o App (React) chamam exatamente a mesma função, garantindo que o comportamento seja idêntico em ambas as interfaces.

---

## Rastreabilidade pública (QR)

Abertas a qualquer pessoa (`anon`). Não podem devolver nome do produtor, nome da propriedade, telefone, endereço nem coordenada.

### `get_rastreabilidade_publica(p_registro_id uuid)`
Página `/t/:id`. Só responde por registro de colheita; para os outros devolve `NULL`.
- **Retorno:** `produto`, `data_operacao`, `municipio`, `estado`, `cooperativa_nome`, `tipo_atividade`.
- **Exemplo:** `SELECT public.get_rastreabilidade_publica('00000000-0000-0000-0000-000000000000');`

### `get_traceability_data(p_codigo_lote text)`
Página `/trace/:codigoLote`.
- **Retorno:** `lote`, `propriedade` (modalidade, cidade, UF) e `historico_manejo` do último ano.
- **Exemplo:** `SELECT public.get_traceability_data('LOT-20261220-ABC');`
