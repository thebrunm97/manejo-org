# B7: teste de carga por componente (2026-12-13)

Item B7 da [auditoria do piloto pago](2026-12-10-prontidao-piloto-pago.md): o que acontece com 20 produtores mandando áudio ao mesmo tempo.

## Por que não foi ponta a ponta

O teste de carga antigo (`pmo-bot-go/cmd/loadtest`) injeta áudios falsos no webhook. Em 2026-08-23 isso dessincronizou a sessão de WhatsApp de produção e deixou o bot 24 minutos fora do ar (DT-52). Só existe essa sessão. Por isso cada etapa foi medida separadamente, direto no serviço, sem passar pelo WhatsApp:

| Etapa | Como | Script |
|---|---|---|
| Transcrição (Groq `whisper-large-v3-turbo`) | 1, 5 e 20 pedidos simultâneos com áudio sintético do Piper (sem voz de ninguém) | [`deploy/load-test/b7/groq_carga.py`](../../deploy/load-test/b7/groq_carga.py) |
| IA (Gemini `gemini-3.1-flash-lite`, o modelo do bot) | 1, 5 e 20 chamadas simultâneas com um pedido curto de classificação | [`deploy/load-test/b7/gemini_carga.py`](../../deploy/load-test/b7/gemini_carga.py) |
| Voz das respostas (Piper) | 1, 5 e 20 sínteses simultâneas de uma resposta típica | [`deploy/load-test/b7/piper_carga.py`](../../deploy/load-test/b7/piper_carga.py) |
| RabbitMQ | só leitura: filas, mensagens pendentes, memória | `rabbitmqctl`, `rabbitmq-diagnostics` |

As chaves são lidas do container do bot na hora e não aparecem na saída. Exemplo:

```bash
GROQ_API_KEY=$(docker exec pmo-prod-stack-pmo-bot-go-1 printenv GROQ_API_KEY) \
  python3 -I deploy/load-test/b7/groq_carga.py /tmp/b7-out/amostra.mp3 1 5 20
```

## Resultados

### Transcrição (Groq)

| Simultâneos | Sucesso | Mediana | Máximo |
|---|---|---|---|
| 1 | 1/1 | 0,65 s | 0,65 s |
| 5 | 5/5 | 0,36 s | 0,77 s |
| 20 | 18/20 | 0,41 s | 1,07 s |

- A transcrição é rápida e a qualidade foi boa (o texto saiu igual ao falado).
- **Limite da conta: 20 transcrições por minuto** (`on_demand`). Os 2 erros da rodada de 20 foram 429, porque as rodadas anteriores já tinham usado 6 pedidos no mesmo minuto.
- No bot, são 3 workers de mídia, e o cliente da Groq tenta de novo em 200 e 400 ms, cedo demais para um limite por minuto. Depois disso, o job volta em 30 s. Na prática: com mais de 20 áudios no mesmo minuto, alguns atrasam cerca de 30 s, mas não se perdem.

### IA (Gemini)

| Simultâneos | Sucesso | Mediana | Máximo |
|---|---|---|---|
| 1 | 1/1 | 0,92 s | 0,92 s |
| 5 | 5/5 | 0,85 s | 1,56 s |
| 20 | 14/20 | 1,15 s | 27,2 s |

- ❗ **A chave do Gemini de produção está no plano gratuito:** a cota estourada foi `GenerateRequestsPerMinutePerProjectPerModel-FreeTier`, **15 chamadas por minuto** para esse modelo.
- Uma mensagem faz em média 2 chamadas. O teto é de cerca de **7 mensagens por minuto** no Gemini. O excesso vai para a reserva: o bot tenta de novo no Gemini e depois usa o OpenRouter, com um disjuntor que pula o Gemini por um tempo depois de uma sobrecarga (`internal/gemini/client.go`, `withFallback`).
- ❗ **A reserva tem teto de US$ 1 na chave do OpenRouter, e restavam US$ 0,35** em 2026-12-13. A US$ 0,003 a 0,006 por chamada, isso dá para algo entre 60 e 100 chamadas. Um pico de 20 áudios manda umas 25 chamadas para o OpenRouter; dois ou três picos esgotam o saldo, e aí a mensagem do produtor fica sem resposta (cai no dead letter com o alerta do B6).
- Ponto para a revisão jurídica do B5: nos termos da Google, o conteúdo enviado pelo plano gratuito da API do Gemini pode ser usado para melhorar os produtos deles; no plano pago, não. A política de privacidade precisa refletir o plano que estiver em uso.

### Fila e tempo de resposta

- O bot tem **2 workers de IA** (`cmd/server/main.go`, `AIWorkers: 2`). Nos 5 jobs concluídos de dezembro, cada um levou de 16 a 40 s (mediana de 23,5 s) e esperou de 5 a 8 s para começar.
- Estimativa para 20 áudios ao mesmo tempo: 10 rodadas de cerca de 24 s. **A mediana dos produtores espera uns 2 minutos e o último, uns 4 minutos.** Esse é o gargalo principal, mais do que a transcrição.
- Aumentar os workers de IA só ajuda se o Gemini aguentar mais chamadas por minuto; com o plano gratuito, mais workers só mandam mais coisa para o OpenRouter.

### Voz das respostas (Piper)

| Simultâneos | Sucesso | Mediana | Máximo |
|---|---|---|---|
| 1 | 1/1 | 11,0 s | 11,0 s |
| 5 | 5/5 | 40,2 s | 44,5 s |
| 20 | 3/20 | 88,7 s | 143,5 s |

- Com 20 simultâneos, o Piper bateu no limite de 1 GB do container e 17 sínteses foram mortas por falta de memória (`Piper failed with exit code -9`). O container não reiniciou e voltou ao normal logo depois (163 MB, síntese de teste em 2,5 s).
- **Isso não acontece em produção:** o bot manda uma síntese por vez (`tts.NewConcurrencyLimiter(localSynth, 1)`), e desde outubro a resposta padrão é **só texto**. Os 22 perfis estão com a preferência padrão, então hoje o Piper só trabalha para quem pedir "modo áudio". Quem pedir espera cerca de 11 s por resposta à frente na fila.

### RabbitMQ

- Fila `pmo_bot_events` vazia, nenhuma mensagem sem confirmação, 1 consumidor.
- CPU em 0,3% e 287 MB de 512 MB. A memória é quase toda reserva da própria VM do Erlang (`reserved_unallocated` 57%, código 26%); as filas usam menos de 1 MB.
- O consumo alto visto na auditoria (13% de CPU) não se repetiu. A explicação mais provável é o healthcheck antigo, trocado no PR #37.

## O que fazer antes de vender

| # | Ação | Quem | Custo |
|---|---|---|---|
| 1 | **Subir o teto da chave do OpenRouter** (por exemplo, para US$ 10) | painel do OpenRouter | o que for gasto; o uso normal estimado é de US$ 5 a 10 por mês no total |
| 2 | **Ativar o faturamento no projeto do Gemini** (plano pago, Tier 1): cota por minuto bem maior e dados fora do treino da Google | Google AI Studio / Cloud | por uso; já estimado na auditoria em ~US$ 2 a 3 por mês |
| 3 | Depois do item 2, subir `AIWorkers` de 2 para 4 ou 6 | código (`cmd/server/main.go`) | nenhum; o bot espera a rede, não CPU. Medir o limite de 0,5 CPU do container depois |
| 4 | ✅ Feito em 2026-12-15: o cliente da Groq respeita o `retry-after` do 429 quando a espera cabe no prazo do worker; senão devolve o job à fila | código (`internal/groq/audio.go`) | baixo; prioridade baixa |
| 5 | Teste real com pessoas: alguns produtores ou conhecidos mandando áudio ao mesmo tempo | pessoas | é o único teste ponta a ponta seguro com uma sessão de WhatsApp só |
