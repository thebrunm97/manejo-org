# Backup diário do banco (Supabase → Google Drive)

Script: [`deploy/scripts/07-backup-supabase-drive.sh`](../scripts/07-backup-supabase-drive.sh).
Origem: auditoria de prontidão do piloto pago, item **B2**
(`docs/auditorias/2026-12-10-prontidao-piloto-pago.md`). Substitui, por ora,
o backup gerenciado do Supabase Pro (o projeto de produção está no plano Free,
que não tem backup).

## O que faz

Todo dia às 03:17 (horário da VPS), na VPS:

1. `pg_dump` dos schemas `public`, `auth`, `storage` e `supabase_migrations`
   (formato custom, comprimido), rodando em container `postgres:17-alpine`.
2. Confere o arquivo com `pg_restore --list` (dump corrompido não é enviado).
3. Cifra com GPG (AES-256, senha num arquivo local). **O Google Drive só vê
   o arquivo cifrado.**
4. Envia para o Google Drive com `rclone` (container `rclone/rclone`).
5. Apaga do Drive os backups com mais de 30 dias (`RETENCAO_DIAS`).

Se qualquer etapa falhar, manda alerta no mesmo Telegram dos outros avisos
(`TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` do `.env.prod`). Log em
`~/.local/state/pmo-backup/backup.log`.

**Não cobre:** os arquivos dos buckets do Storage (só o índice deles, que
fica no schema `storage`). Hoje os áudios são processados e descartados; se
algum bucket passar a guardar arquivo importante, incluir um `rclone sync`
do bucket.

## Configuração (uma vez, na VPS, ~20 min)

Rode como o usuário que já roda a stack (o mesmo do `auto-deploy`).

### 1. String de conexão do banco

No painel do Supabase: **Project Settings → Database → Connection string →
Session pooler** (porta 5432). Use o *pooler*: a conexão direta do plano Free
é só IPv6.

```
postgresql://postgres.hejewayflbuemnffrhae:<SENHA_DO_BANCO>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres
```

(Confira o host exato no painel; o prefixo `aws-0`/`aws-1` varia.)

### 2. Senha de cifragem

```bash
mkdir -p ~/.config/pmo-backup && chmod 700 ~/.config/pmo-backup
openssl rand -base64 32 > ~/.config/pmo-backup/passphrase
chmod 600 ~/.config/pmo-backup/passphrase
cat ~/.config/pmo-backup/passphrase   # copie para o gerenciador de senhas
```

**Guarde essa senha fora da VPS** (gerenciador de senhas). Se a VPS for
perdida e a senha só estiver nela, os backups do Drive viram lixo.

### 3. Arquivo de configuração

```bash
cat > ~/.config/pmo-backup/backup.env <<'CFG'
SUPABASE_DB_URL='postgresql://postgres.hejewayflbuemnffrhae:<SENHA>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres'
RCLONE_REMOTE='gdrive:manejo-org-backups'
PASSPHRASE_FILE="$HOME/.config/pmo-backup/passphrase"
RETENCAO_DIAS=30
CFG
chmod 600 ~/.config/pmo-backup/backup.env
```

### 4. Autorizar o Google Drive

A credencial pública do rclone deixa de funcionar em 2026, então usamos uma
própria. Não custa nada e não é preciso instalar programa no computador.

**No navegador**, em <https://console.cloud.google.com>, num projeto da conta:

1. **APIs e serviços → Biblioteca → Google Drive API → Ativar.**
2. **Google Auth Platform → Começar:** nome do app, e-mail, público
   **Externo**.
3. **Público → Publicar app.** Em "Teste", a autorização vence em uma semana e
   o backup para.
4. **Clientes → Criar cliente → App para computador.** Deixe abertos o ID e a
   chave secreta.

**Na VPS:**

```bash
deploy/scripts/09-autorizar-drive-backup.sh
```

O script pede o ID e a chave secreta, mostra um link para autorizar no
navegador e pede o endereço da página que "não abriu" no fim. Ele testa o
acesso antes de gravar `~/.config/rclone/rclone.conf`.

O escopo `drive.file` deixa o rclone ver só os arquivos que ele mesmo criou,
não o resto do Drive da conta. Isso vale por credencial: se ela for trocada, os
backups antigos continuam no Drive, mas o script não os enxerga mais (nem para
apagar os vencidos).

### 5. Primeiro backup, agendamento e teste de restauração

```bash
cd ~/manejo-org-app-clean
deploy/scripts/07-backup-supabase-drive.sh                 # backup agora
deploy/scripts/07-backup-supabase-drive.sh --install-cron  # todo dia 03:17
deploy/scripts/07-backup-supabase-drive.sh --test-restore  # restaura num Postgres descartável
```

O `--test-restore` baixa o último backup do Drive, decifra, restaura num
container `pgvector/pgvector:pg17` temporário e imprime contagens de
`profiles`, `pmos`, `caderno_campo`, `propriedades` e `auth.users`. Compare
com produção:

```sql
select (select count(*) from public.profiles) profiles,
       (select count(*) from public.pmos) pmos,
       (select count(*) from public.caderno_campo) caderno_campo,
       (select count(*) from public.propriedades) propriedades,
       (select count(*) from auth.users) auth_users;
```

Avisos do `pg_restore` sobre objetos internos do Supabase ("already exists",
funções/publicações do sistema) são esperados. Repita o teste de restauração
uma vez por mês.

## Restaurar de verdade (desastre)

1. Baixe o arquivo do Drive e decifre:
   ```bash
   gpg --batch --pinentry-mode loopback --passphrase-file ~/.config/pmo-backup/passphrase \
       --decrypt --output pmo.dump pmo-AAAAMMDDTHHMMZ.dump.gpg
   ```
2. Restaure num projeto Supabase **novo** (não por cima do de produção), com
   a string de conexão dele. **Antes**, crie no projeto novo as extensões que
   em produção ficam no schema `public` (o dump não leva o `create extension`;
   sem elas, `farm_documents` e as outras tabelas com coluna `vector` não são
   criadas):
   ```sql
   create extension if not exists vector schema public;
   create extension if not exists unaccent schema public;
   ```
   Depois:
   ```bash
   pg_restore --no-owner --no-privileges -d "<URL_DO_PROJETO_NOVO>" --schema=public pmo.dump
   ```
   Os usuários (`auth`) exigem cuidado extra: restaure `auth.users` e
   `auth.identities` com `--data-only --table=...` depois que o projeto novo
   subir. Faça isso acompanhado; não é um passo para automatizar.
3. Aponte `SUPABASE_URL`/chaves do `.env.prod` e do frontend para o projeto
   novo.

## Teste real na VPS (2026-12-13)

Backup de produção gerado na VPS (14 s, 12 MB cifrado), mas enviado a um
destino local temporário em vez do Drive, que ainda não estava autorizado
(`CONFIG_FILE`, `RCLONE_CONFIG_DIR` e `STATE_DIR` apontando para `/tmp`, com
`RCLONE_REMOTE=':local:/config/rclone/destino'`). O `--test-restore` restaurou
com as mesmas contagens de produção: profiles 22, pmos 239, caderno_campo 244,
propriedades 16, auth.users 22 e farm_documents 1687. O primeiro teste mostrou
que as tabelas com `vector` não voltavam (extensão em `public` em produção);
corrigido no script e no passo de restauração acima. **Falta autorizar o
Google Drive (passo 4) e instalar o cron.**

## Teste local feito antes do commit

Com `docker` simulado e Postgres local: backup gerado, cifrado (AES-256),
"enviado", só decifra com a senha certa, `pg_restore --list` mostra os dados,
restauração conferiu as contagens, e o alerta de falha foi acionado quando o
banco estava fora. **Falta o teste real na VPS** (passo 5).
