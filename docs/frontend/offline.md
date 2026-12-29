# 📶 Offline — o que é salvo sem internet

O produtor registra na roça, sem sinal. O registro fica no aparelho e sobe
sozinho quando a internet volta.

> Vale para o **caderno** (inclusive limpeza e compostagem) e para o **plano de
> manejo**. Fotos, áudios, talhões e demandas exigem internet.

## Onde fica guardado

IndexedDB `pmo-digital-db` ([`utils/db.ts`](../../pmo-frontend/src/utils/db.ts)):

| Store | Uso |
|---|---|
| `offline-sync-queue` | A fila. Tudo o que espera envio está aqui. |
| `pending-caderno` | Só leitura: itens de versões antigas do app, movidos para a fila ao abrir. |
| `pending-pmos` | Sem uso. Existe porque versões antigas gravavam nela. |

Cada item da fila tem: `id`, `type` (`CADERNO_SAVE`, `LIMPEZA_SAVE`,
`COMPOSTAGEM_SAVE`, `PMODATA_SAVE`), `payload`, `userId`, `revisao`, `retries`,
`status` (`pending` ou `failed`) e `error`.

## Regras ([`utils/filaOffline.ts`](../../pmo-frontend/src/utils/filaOffline.ts))

1. **Um registro nunca vira dois.** O id é escolhido no aparelho
   (`offline_<uuid>`) antes da primeira tentativa e é o mesmo em todas. No
   caderno, o UUID é o próprio id da linha: se ela já existe, a resposta
   anterior se perdeu e o app só atualiza. No plano, é a `idempotency_key` de
   `create_pmo`.
2. **Uma edição nunca some.** Cada salvamento muda a `revisao`. O item só sai da
   fila se a revisão ainda for a que foi enviada.
3. **O mais novo vence.** Salvar direto, com internet, tira da fila a versão
   antiga do mesmo registro.
   No plano, só vão as seções que mudaram neste aparelho (`base`, no payload, é o
   plano como veio do servidor). Se a mesma seção mudou nos dois lados, nada é
   gravado, o item fica `failed` e a pessoa escolhe a versão ao salvar o plano.
4. **Uma aba por vez.** Cada item é enviado dentro de uma trava
   (`navigator.locks`) que vale entre abas.
5. **Cada um envia o seu.** Num aparelho dividido, os itens de outra pessoa
   ficam guardados até ela entrar. Sair da conta não apaga a fila.

## Quando envia ([`useSyncEngine`](../../pmo-frontend/src/hooks/offline/useSyncEngine.ts))

Ao abrir o app, ao voltar a internet, ao voltar para a aba e a cada 2 minutos.

| Erro | O que acontece |
|---|---|
| Rede, ou servidor fora (408, 429, 502–504) | Tenta sempre, com espera crescente até 1 hora. |
| Sessão vencida | Para tudo e pede para entrar. Não conta tentativa. |
| O servidor recusou | 5 tentativas; depois vira `failed` e espera a pessoa. |

## O que a pessoa vê

O botão **"Esperando envio: N"** só aparece quando há algo na fila (vermelho se
algo foi recusado). Ele abre a lista, com o motivo da recusa e as opções de
enviar agora, abrir o plano ou apagar.

## Abrir o app sem internet

`src/utils/semInternet.ts` guarda no aparelho quem entrou por último e uma cópia
do perfil, sem telefone, CAR nem matrícula. Sem sinal, o app abre com essa cópia;
se não houver cópia, mostra "tentar de novo" em vez de mandar para o cadastro.
Sair da conta apaga tudo.

## Limites conhecidos

- Dois aparelhos editando o mesmo registro do caderno: vale o último a chegar.
- Navegador sem `navigator.locks` (Safari anterior ao 15.4) funciona sem a trava
  entre abas; a regra 1 continua evitando o registro em dobro.
