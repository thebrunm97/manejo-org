# Auditoria de prontidão: piloto pago com 20 produtores

**Data:** 2026-12-10 · **Escopo:** repositório (`origin/main` @ `f71e9ac`), VPS Hostinger `srv1961891` (via API da Hostinger) e Supabase de produção `pmo-inteligente` (consultas somente leitura).
**Nada foi alterado:** nenhum código, serviço, banco ou configuração.

**Limites desta auditoria:**
- Não houve acesso SSH à VPS. Não vi logs de container, `.env.prod`, `ufw`/`sshd` nem crontab.
- Os domínios `bot.fyto.io` e `manejo.fyto.io` estão bloqueados pela rede deste ambiente, então o HTTPS não foi testado por fora.

---

## Resumo

**Veredito: ainda não está pronto para vender. Está perto.** A infraestrutura sobra para 20 produtores e o bot tem retentativas e isolamento por produtor. Os bloqueios são outros:

1. **Vazamento de dados:** telefones e trechos de mensagens dos produtores podem ser lidos por qualquer pessoa com a chave pública do app.
2. **Sem backup do banco:** o Supabase está no plano Free.
3. **Organização e exportação:** não há como entregar à coordenação um consolidado dos 20 produtores.
4. **LGPD:** não existe termo de consentimento.
5. **Falta de validação em uso real:** 8 mensagens e nenhum áudio passaram pela fila nos últimos 30 dias.

**Esforço estimado para os bloqueantes: cerca de 20 h, numa faixa de 16 a 24 h.**

---

## 1. Saúde da VPS e dos containers

| Item | Situação | Avaliação |
|---|---|---|
| Plano | Hostinger KVM 4: 4 vCPU, 16 GB de RAM, 200 GB de disco, Ubuntu 24.04 | ✅ |
| Uptime da VM | 54,6 dias, sem reinícios na última semana | ✅ |
| Containers (`pmo-prod-stack`) | 9 rodando: caddy, pmo-bot-go, evolution-go, pmo-frontend, redis, rabbitmq, piper, clockwork, ai-memory | ✅ |
| Uptime dos containers | bot e evolution-go: 2 dias (deploy de 08/12); frontend: 6 semanas; o resto: 7 semanas | ✅ |
| Restart automático | `restart: always` em bot, evolution, caddy, piper e clockwork; `unless-stopped` em redis, rabbitmq e frontend | ✅ |
| Healthcheck | redis, rabbitmq e ai-memory têm no compose. Para bot, evolution-go e caddy há o vigia `deploy/scripts/08-vigia-containers.sh` (2026-12-15), que reinicia processo travado e avisa no Telegram. Cron ativo desde 2026-12-15 | ✅ |
| CPU (7 dias) | média de 5,7%, pico de 23,9%, sem throttling | ✅ |
| RAM (7 dias) | pico de 4,4 GB de 16 GB | ✅ |
| Disco | 22,5 GB de 200 GB | ✅ |
| RabbitMQ | **13% de CPU e 320 MB de 512 MB (60% do limite) com tráfego quase zero.** É anômalo para uma fila parada e pode indicar mensagens acumuladas ou não confirmadas | ⚠️ investigar |
| Portas expostas | Só 80/443 (Caddy) em `0.0.0.0`. As portas 8080, 8082, 5672 e 15672 estão em `127.0.0.1` | ✅ |
| Firewall | **Nenhum firewall da Hostinger configurado.** Não consegui verificar `ufw` nem SSH (porta 22, login por senha) | ⚠️ verificar |
| SSL/HTTPS | Caddy com Let's Encrypt automático; os containers estão no ar há 7 semanas, o que sugere renovação funcionando. **Não verificado externamente** | ⚠️ verificar |

**Margem para 20 usuários mandando áudio ao mesmo tempo:** a VM sobra; folga de mais de 10 GB de RAM e de 3 núcleos. Os gargalos estão nos limites por container e nas APIs externas:
- O bot está limitado a 0,5 CPU e 512 MB, e o evolution-go a 0,3 CPU e 256 MB.
- O Piper (voz das respostas) tem 1 CPU. Com 20 respostas em áudio simultâneas, a síntese fica em fila e a latência sobe.
- A transcrição tem limite de segundos de áudio por hora no plano da Groq.
- A fila assíncrona absorve picos, mas **a latência já é alta**: mediana de 34 s e máxima de 48 s nos 8 jobs dos últimos 30 dias.

## 2. Fluxo crítico do bot (WhatsApp)

**Recepção de mensagens:** o webhook exige token Bearer, responde rápido e enfileira o processamento (camadas de mídia e de IA, via Postgres e RabbitMQ). Não há risco estrutural de timeout na recepção.
- **Últimos 30 dias:** 8 jobs, todos concluídos, nenhuma falha.
- **Uso real quase nulo:** nenhum áudio nesses jobs; o último áudio arquivado é de 12/11. O caminho de áudio não é exercitado há semanas.

**Histórico de falhas (143 jobs no total):**

| Motivo | Jobs | Quando |
|---|---|---|
| `quota_exceeded` | 64 | um único dia, 29/08 (provavelmente teste) |
| `profile_not_found` | 42 | |
| Download de áudio com erro 500 do Evolution | 11 | agosto (DT-51, mídia expirada) |
| `rpc_database_error` | 9 | |

Nada disso se repetiu depois de outubro.

**Quando a transcrição (Groq Whisper) falha:**
- Há retentativa dentro do cliente e depois retentativa do job: 30 s, 5 min e então dead letter.
- No dead letter, **o produtor recebe aviso** ("Não consegui ouvir esse áudio… pode gravar de novo ou me escrever?"). O texto atribui sempre a falha a "áudio expirado", mesmo quando a causa é a Groq.
- **Não há provedor alternativo de transcrição.**

**Quando o LLM falha:**
- Há fallback de modelo (Gemini direto ou via OpenRouter, com modelo reserva configurável).
- Em alguns caminhos, o produtor recebe "Ocorreu um erro interno… tente novamente".
- ❌ **Se a falha acontece sem que nada tenha sido enviado ao produtor, o job é retentado e, no dead letter, morre em silêncio** (`internal/queue/ai_worker.go`, `finalizeJob`). O produtor fica sem resposta e sem aviso.

**Cota diária:**
- 21 dos 22 perfis estão no plano `free`, com 100 unidades por dia: texto custa 5 e áudio custa 15, ou seja, cerca de 6 áudios por dia.
- Para 3 áudios por semana basta, mas quem passar do limite recebe só "🪙 Limite esgotado.".
- **Recomendação:** marcar os 20 produtores do piloto como `pro`.

**Custo estimado de API:** 20 produtores × 3 áudios por semana dá cerca de 260 áudios por mês.

| Componente | Base | Estimativa mensal |
|---|---|---|
| Transcrição (Groq `whisper-large-v3-turbo`) | cerca de 1 min por áudio, ~US$ 0,04/h de áudio (preço público; confirmar no plano) | **< US$ 0,50** |
| LLM (`gemini-3.1-flash-lite`) | custo medido em `logs_consumo`: US$ 0,003 a 0,006 por chamada; cerca de 2 chamadas por mensagem | **~US$ 2 a 3** |
| Mensagens de texto e follow-ups | estimando o dobro do volume dos áudios | **~US$ 3 a 5** |
| Voz das respostas (Piper) | roda na própria VPS | US$ 0 |
| **Total de API** | | **~US$ 5 a 10 por mês (R$ 30 a 60)** |

> **Atualização (2026-12-25):** medido em produção, o Gemini sozinho fica entre R$ 56 e R$ 78 por mês para 20 produtores com 5 mensagens por dia cada. Ver o [ADR-013](../architecture/adr/013-gemini-pago-em-producao.md).

O custo relevante é fixo: a VPS, que já existe, e o Supabase Pro (US$ 25 por mês, se for contratado; ver item 4).

## 3. Dados, multi-tenancy e exportação

**Isolamento entre produtores:**
- ✅ O bot isola dados por PMO pelo tipo `TenantCtx`: o `pmo_id` sempre vem da sessão, nunca do LLM. Há teste real de vazamento entre tenants (DT-66/67).
- O painel web usa RLS por `user_id`/`pmo_id`.
- ⚠️ **O bot usa `service_role`**, então o isolamento depende do código Go, não do banco. Migrar o bot para o JWT de cada usuário é o que propõe o ADR-010, ainda com status "Proposto".

**Vincular 20 produtores a uma OPAC/OCS:**
- **Possível com o que existe, sem código novo, mas nunca foi usado:** `organizacoes` e `organizacao_membros` têm 0 linhas. Já existem as RPCs `rpc_insert_organizacao` e `rpc_add_organizacao_membro`, as páginas `/coop/*` no frontend e `pmo_acessos_profissionais`, que dá à coordenação acesso somente de leitura, PMO por PMO.
- **Falta validar o fluxo completo.** Dois pontos a testar: o RLS de `organizacoes` só deixa ver a organização quem é admin ou membro via propriedade; e o acesso da coordenação ao caderno de campo depende de uma concessão por PMO.

**Exportação para a coordenação:**
- **Existe, mas só por produtor.**
  - Backup em JSON por propriedade, com talhões, financeiro e caderno de campo (`PropertyProfilePage` → `backupService.ts`).
  - PMO em PDF pela impressão do navegador (`PmoDetailPage`).
- ❌ **Não existe exportação consolidada por organização** (CSV, PDF ou JSON dos 20 produtores juntos), nem script ou rota pronta para isso.

## 4. Segurança e backup

**Backup:**
- ❌ **O banco principal (Supabase `pmo-inteligente`) está no plano Free.** O plano Free não inclui backups gerenciados nem recuperação para um ponto no tempo (PITR). Se um dado for apagado ou corrompido hoje, **não há como restaurar**.
- O banco fica fora da VPS. Se um container cair, **os dados do Supabase não se perdem**. O que fica na VPS:
  - a sessão do WhatsApp (`evolution_data/*.db`) e os logs;
  - o Redis e o RabbitMQ, que guardam estado transitório.
- Essas peças só estão cobertas pelo **backup semanal da Hostinger** (3 pontos: 26/11, 03/12 e 10/12). Perder a sessão do WhatsApp exige parear de novo, e já existe o comando `/reconectar` pelo Telegram para isso.
- O plano Free também tem risco de **pausa por inatividade**, baixo enquanto o bot estiver ativo.

**Vazamentos:**
- ❌ **Crítico (LGPD):**
  - As views `message_queue_dead_letter` e `message_queue_monitor` são `SECURITY DEFINER` e têm `SELECT` liberado para `anon` e `authenticated`.
  - A `message_queue_dead_letter` expõe `from_phone` e `message_preview` (telefone do produtor e trecho da mensagem).
  - A chave `anon` é pública, porque vai no bundle do frontend. **Qualquer pessoa pode ler esses dados pela API do Supabase.**
  - O Supabase Advisor classifica isso como ERROR. Não li o conteúdo das views; confirmei só os grants e as colunas.
- ✅ Nenhum segredo real versionado no repositório. Os JWTs nos testes são as chaves de demonstração públicas do Supabase local (`iss: supabase-demo`).
- ✅ As rotas do bot estão protegidas:
  - webhook com Bearer;
  - `/api/v1/*` com JWT;
  - `/admin` com JWT de admin;
  - Telegram com secret;
  - o proxy de RPC usa allowlist e repassa o JWT do usuário.
- ⚠️ `/metrics` (Prometheus) só tem autenticação se `PROMETHEUS_AUTH_TOKEN` estiver definida, e o Caddy publica o bot inteiro em `bot.fyto.io`. Não consegui ver o `.env.prod`. **Verificar.**
- ⚠️ 47 funções `SECURITY DEFINER` podem ser chamadas por `anon`. 41 delas checam `auth.uid()`; as outras são públicas por desenho (rastreabilidade) ou triggers. Há também 28 avisos de `search_path` mutável e a proteção contra senhas vazadas desligada.
- ⚠️ **LGPD (DT-42, alta):**
  - Mensagens, localização e voz (dado biométrico) vão sem pseudonimização para fornecedores externos (Google e Groq).
  - Os links "Termos de Serviço" e "Política de Privacidade" da landing page apontam para `#`.
  - O onboarding do bot não pede consentimento.

## 5. Veredito final

### 🔴 Bloqueantes (corrigir antes de vender)

| # | Item | Esforço |
|---|---|---|
| B1 | **Fechar o vazamento das views da fila:** revogar `anon` e `authenticated` e trocar para `security_invoker`, liberando só para admin. ✅ *Feito em 2026-12-10, aplicado e verificado em produção* (migration `20261210120000_fecha_views_fila_para_anon.sql`): anônimo não lê mais as views; autenticado comum vê 0 linhas; admin continua vendo | feito |
| B2 | **Backup do banco:** contratar o Supabase Pro (backup diário de 7 dias) **ou** agendar `pg_dump` diário na VPS com cópia para fora dela. Nos dois casos, **fazer um teste de restauração**. 🟡 *Escolhido o Google Drive (2026-12-10):* script `deploy/scripts/07-backup-supabase-drive.sh` pronto e testado localmente (dump cifrado, retenção de 30 dias, alerta no Telegram, `--test-restore`). *Testado na VPS em 2026-12-13:* backup real de produção (12 MB cifrado) restaurado num Postgres descartável com as mesmas contagens de produção, depois de corrigir a restauração das tabelas com `vector` (`farm_documents`, 1.687 linhas, não voltava). Falta autorizar o Google Drive no rclone (login no navegador) e instalar o cron, ver `deploy/backup/README.md` | autorizar o Drive + cron |
| B3 | **Exportação consolidada por organização:** script SQL ou rota que gere CSV e JSON do caderno de campo, insumos e PMO dos 20 produtores. É preciso no fim do piloto, mas precisa estar prometido e testado antes de vender. 🟡 *Feito em 2026-12-11:* RPC `rpc_exportar_organizacao` (só gestor ou admin) e botão "Exportar dados" no painel da organização, que baixa um `.zip` com `dados.json` e CSVs (caderno, propriedades, PMOs, talhões, insumos e manejos do PMO). Testado no staging com cenário de vazamento (propriedade de fora, PMO ambíguo, membro comum, anônimo). Migration aplicada em produção em 2026-12-13 (`20261211120000_rpc_exportar_organizacao`, junto com `20261211150000_organizacao_usuarios_gestor`). Falta exportar uma organização real depois do B4 | exportar após o B4 |
| B4 | **Montar e validar a organização do piloto:** criar a OPAC/OCS, vincular 20 propriedades, dar acesso de leitura à coordenação e marcar os produtores como `pro` (sem cota diária). 🟡 *Ferramenta pronta em 2026-12-11:* a coordenação agora entra sem precisar de propriedade (`organizacao_usuarios`, peça 1 do ADR-010) e a rotina `rpc_admin_configurar_organizacao` monta tudo a partir dos telefones, com simulação e sem duplicar. Fluxo completo testado no staging. Falta rodar com os dados reais, ver `docs/guides/montar-organizacao-piloto.md` | rodar com a lista real |
| B5 | **LGPD mínima:** política de privacidade e termo de uso publicados, e aceite no primeiro contato do bot. O texto jurídico não está incluído no esforço. 🟡 *Feito em 2026-12-11, desligado:* páginas `/termos` e `/privacidade` (rascunho, com aviso de versão preliminar), links da landing e aviso no cadastro do site; tabela `consentimentos` + RPC `registrar_consentimento`; no bot, trava antes de qualquer processamento (áudio não vai para transcrição sem aceite) e SIM do cadastro como aceite, atrás de `TERMOS_EXIGIR_ACEITE`. PR #39 mesclado e migration `20261211180000_consentimentos_termos` aplicada em produção em 2026-12-13; o bot segue sem exigir aceite até a variável ser ligada. Falta: dados do responsável (nome, CPF/CNPJ, endereço) em `legalConfig.ts`, revisão jurídica, conferir `/termos` e `/privacidade` no site publicado e ligar `TERMOS_EXIGIR_ACEITE=true` na VPS | dados do responsável + revisão |
| B6 | **Falha do LLM sem resposta ao produtor.** ✅ *Parte operacional feita em 2026-12-10:* o dead letter do AI worker agora dispara alerta no mesmo canal do Telegram/e-mail das quedas do WhatsApp (chave `ia_sem_resposta`, cooldown de 30 min). ✅ *Resto feito em 2026-12-14:* o produtor também recebe aviso quando a IA desiste da mensagem (e o alerta diz se o aviso chegou), e o aviso de mídia passou a depender da causa (áudio que não baixou, áudio sem fala reconhecível, falha técnica na transcrição, imagem, tipo não suportado) em vez de sempre "áudio expirado" | feito |
| B7 | **Teste ponta a ponta e de carga:** 20 áudios reais simultâneos, medir latência, consumo da Groq e efeito no Piper; investigar o consumo do RabbitMQ. 🟡 *Feito por componente em 2026-12-13, sem passar pelo WhatsApp* (o teste antigo derrubou a sessão em agosto, DT-52), ver [`2026-12-13-b7-carga-por-componente.md`](2026-12-13-b7-carga-por-componente.md): Groq rápida (mediana de 0,4 s com 20 simultâneos) com limite de 20 por minuto; **Gemini no plano gratuito, com 15 chamadas por minuto, e reserva do OpenRouter com só US$ 0,35 de saldo**; com 2 workers de IA, 20 áudios simultâneos dão espera estimada de ~2 min na mediana e ~4 min para o último; Piper estoura a memória com 20 simultâneos, mas o bot sintetiza um por vez e responde só em texto por padrão; RabbitMQ normal. Falta: subir o teto do OpenRouter, ativar o faturamento do Gemini e, se possível, um teste real com pessoas | teto do OpenRouter + faturamento do Gemini |
| B8 | **Verificações rápidas na VPS:** certificado HTTPS, `/metrics` com token, `ufw`/SSH só com chave, firewall da Hostinger liberando só 22, 80 e 443. ✅ *Feito em 2026-12-13:* certificados Let's Encrypt válidos em `bot.fyto.io` (até 03/02/2027) e `manejo.fyto.io` (até 04/02/2027), HTTP redireciona para HTTPS (308); `/metrics` sem token responde 401; SSH só com chave (`passwordauthentication no`, `kbdinteractiveauthentication no`, root `without-password`); `ufw` ativo, negando entrada por padrão e liberando só 22, 80 e 443 (IPv4 e IPv6); no Docker só o Caddy publica portas para fora (80 e 443), o resto está em `127.0.0.1` ou só na rede interna. Não havia firewall da Hostinger: criado o `manejo-prod-22-80-443` (TCP 22, 80 e 443), ativado e sincronizado na VPS, com sites, SSH e `/health` do bot respondendo depois. Varredura de todas as portas TCP por IPv4 encontrou só 22, 80 e 443 abertas | feito |
| | **Total** | **~16 a 24 h** |

### 🟡 Secundários (podem ficar para depois)

- Healthcheck em pmo-bot-go, evolution-go e caddy: ✅ feito em 2026-12-15 (`08-vigia-containers.sh`, no cron da VPS).
- Alerta ativo (Telegram) para jobs em dead letter e container reiniciando.
- Latência: mediana de 34 s por resposta (DT-34, roteador de modelos).
- Provedor alternativo de transcrição.
- Pseudonimização de PII antes do LLM (DT-42, código), e retenção e TTL dos áudios.
- Migrar o bot de `service_role` para JWT por usuário (ADR-010).
- Avisos do Supabase Advisor: `search_path`, proteção contra senhas vazadas, extensões no schema `public`.
- CI de E2E quebrado (DT-129); migrations indo direto para produção sem staging (DT-92).
- Mídia expirada no download do Evolution (DT-51).
- Política de restart uniforme (`always`) em todos os serviços.
