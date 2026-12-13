# Montar a organização do piloto (OPAC/OCS/cooperativa)

Roteiro para vincular os produtores de um piloto a uma organização, dar acesso
à coordenação e liberar a cota dos produtores. Auditoria do piloto pago, item B4.

## Antes de começar

1. **Cada produtor precisa estar cadastrado e com uma propriedade.** Pelo
   WhatsApp ou pelo site, com o telefone igual ao que você vai pôr na lista.
   Quem ainda não entrou aparece como `sem_cadastro` e pode ser incluído
   depois: a rotina pode rodar de novo sem duplicar nada.
2. **A coordenação precisa de uma conta no site** (e-mail e senha). Ela não
   precisa ter propriedade.
3. Escolha um **slug**: só letras minúsculas, números e hífens (ex.:
   `opac-serra-verde`). Ele aparece no endereço do painel.
4. **Tipo:** `spg` para OPAC (Sistema Participativo de Garantia),
   `grupo_informal` para OCS, `cooperativa` ou `associacao`.

## 1. Simular

No SQL Editor do Supabase (ou pelo MCP), em produção:

```sql
select jsonb_pretty(public.rpc_admin_configurar_organizacao(
    p_nome  => 'OPAC Serra Verde',
    p_tipo  => 'spg',
    p_slug  => 'opac-serra-verde',
    p_cnpj  => null,
    p_telefones_produtores => array['5531999990001', '5531999990002'],
    p_emails_gestores      => array['coordenacao@exemplo.org']
));
```

Sem `p_aplicar`, **nada é gravado**: a resposta só diz o que aconteceria.

## 2. Conferir o relatório

Status de cada produtor (o telefone aparece só com os 4 últimos dígitos):

| Status | O que fazer |
|---|---|
| `seria_vinculado` / `vinculado` | Nada. |
| `ja_vinculado` | Nada, já estava. |
| `sem_cadastro` | Produtor ainda não se cadastrou, ou o telefone da lista está diferente do cadastro. |
| `sem_propriedade` | Cadastrado, mas sem propriedade. Terminar o cadastro e rodar de novo. |
| `propriedade_ambigua` | Tem mais de uma propriedade e nenhuma marcada como ativa. Ele escolhe a propriedade ativa no site, ou você vincula à mão. |
| `telefone_em_varios_perfis` | Dois perfis com o mesmo telefone. Investigar antes de vincular. |
| `repetido_na_lista` / `telefone_invalido` | Corrigir a lista. |

Status da coordenação: `seria_gestor` / `gestor_adicionado` / `ja_gestor`, ou
`conta_nao_encontrada` (a pessoa ainda não criou conta com esse e-mail).

## 3. Aplicar

A mesma chamada com `p_aplicar => true`. Ela cria a organização (se o slug
ainda não existir), vincula as propriedades, marca os produtores vinculados
como `pro` (sem limite diário no bot) e dá acesso à coordenação.

Para não marcar como `pro`, use `p_marcar_pro => false`. A rotina nunca
desvincula ninguém nem rebaixa plano.

## 4. Conferir pela coordenação

Com a conta da coordenação: menu **Cooperativas** → a organização →
**Painel**. O painel deve mostrar o número de produtores vinculados, e
**Exportar dados** deve baixar o `.zip` com o caderno de campo de todos.

## Desfazer

Não há rotina para desfazer. Pelo SQL Editor:

```sql
delete from organizacao_membros where organizacao_id = <id> and propriedade_id = <id>;
delete from organizacao_usuarios where organizacao_id = <id> and user_id = '<uuid>';
update profiles set plan_tier = 'free' where id = '<uuid>';
```
