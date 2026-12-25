# ADR-013: Gemini no plano pago em produção

## Status: Aceito (2026-12-25). Complementa o [ADR-004](./004-multi-llm.md)

> Este repositório é público. Saldo, créditos, valor do teto, conta de
> faturamento e identificação de chaves **não** entram aqui: ficam no AI Studio.

## Contexto

O bot usa o Gemini (`gemini-3.1-flash-lite`) como modelo principal e a
OpenRouter como reserva. Até 25/12/2026 o Gemini estava no plano gratuito, com
limite de 500 chamadas por dia.

- Entre 18 e 20/12 o log de produção registrou 11 erros de cota esgotada.
- Os testes automáticos com IA real (`backend-e2e.yml`) rodaram 29 vezes só no
  dia 20/12, enquanto o bot fez cerca de 51 chamadas. Os testes provavelmente
  dividiam a cota com a produção.
- Com a cota esgotada, a resposta passava pela OpenRouter, que é paga, e
  demorava mais: cerca de 14 s, contra 10 s (corrigido em parte no DT-168).

**O que diz a documentação do Google** (consultada em 25/12/2026,
[billing](https://aistudio.google.com/docs/billing) e
[pricing](https://aistudio.google.com/docs/pricing)):

- A cota gratuita vale para projeto **sem** faturamento. No plano pago, a
  documentação não menciona nenhuma franquia grátis de tokens ou chamadas.
- Dá para ter projetos pagos e gratuitos e alternar entre eles pela chave.
- Desligar o faturamento devolve o projeto ao plano gratuito.
- No plano gratuito, o conteúdo pode ser usado para melhorar os produtos do
  Google. No pago, não.
- No pré-pago, a API só responde com saldo positivo. Saldo zerado **não** volta
  sozinho para o plano gratuito: as chamadas param.

## Decisão

1. **O bot em produção usa um projeto com faturamento ativado** e não volta ao
   plano gratuito. Os motivos são o limite diário e a privacidade das conversas.
2. **A recarga automática fica desligada e há um teto mensal** no AI Studio. Um
   erro de código ou abuso para no teto, em vez de gerar uma conta sem limite.
3. **A OpenRouter continua como reserva, mas não é gratuita.** O que passar por
   ela é gasto extra. Serve para falha temporária, não para economizar.
4. **Cota esgotada não é repetida** (DT-168): a chamada vai direto à reserva, e
   o Gemini fica em pausa pelo tempo que o Google pedir, entre 2 min e 1 h.

## Custo estimado

Medido em produção, com câmbio de R$ 5,65 por dólar em 25/12/2026:

| Medida | Valor |
|---|---|
| Custo médio por mensagem com IA (últimas 11, mais as chamadas simples) | US$ 0,0046 (R$ 0,026) |
| Mensagens que usam IA | 72% (46 de 64) |
| Mensagens por pessoa, em dia de uso | 5 a 6,5 |
| **20 produtores × 5 mensagens por dia** | **R$ 56 por mês; R$ 78 se todas usarem IA** |

A amostra é pequena. Refazer a conta com os dados reais nas primeiras semanas do
piloto. Preço de tabela por milhão de tokens: US$ 0,25 (entrada de texto),
US$ 0,50 (entrada de áudio) e US$ 1,50 (saída).

## Consequências

- (+) O limite de 500 chamadas por dia deixa de derrubar o bot para a reserva.
- (+) As conversas dos produtores não são usadas para melhorar os produtos do
  Google. Isso vale só para o Gemini; a reserva tem regras próprias.
- (-) Toda chamada passa a ter custo.
- (-) Se o saldo zerar ou o teto for atingido, o Gemini para e tudo passa pela
  reserva, que também é paga. O saldo precisa ser acompanhado.

## Em aberto (ainda não decidido)

- **Teto mensal:** rever antes da entrada dos 20 produtores, depois de conferir
  no AI Studio como o gasto está sendo cobrado.
- **Limite mensal na chave da OpenRouter:** proposto, para a reserva não gastar
  sem controle.
- **Projeto separado e gratuito para os testes do GitHub:** separa os testes da
  produção e economiza até US$ 0,05 por rodada (60 rodadas entre 18 e 25/12).
  Em dia de muito teste, o limite gratuito pode acabar e os testes falharem.
  Esse projeto não pode receber conversas reais.
