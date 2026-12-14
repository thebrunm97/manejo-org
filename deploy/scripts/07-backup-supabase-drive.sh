#!/usr/bin/env bash
# Backup diário do banco de produção (Supabase) para o Google Drive — item B2
# da auditoria de 2026-12-10. Existe porque o projeto está no plano Free do
# Supabase, que não tem backup gerenciado: sem isto, um dado apagado hoje não
# volta.
#
# Roda na VPS, pelo cron do usuário de deploy. Fluxo:
#   1. pg_dump (formato custom) dos schemas com dado do produto:
#      public, auth (logins), storage (índice dos arquivos) e
#      supabase_migrations (versão do schema).
#   2. Valida o dump (pg_restore --list) antes de qualquer coisa.
#   3. Criptografa com GPG simétrico (AES-256). O Drive nunca vê o conteúdo:
#      são telefones, cadernos de campo e PMOs de produtores (LGPD).
#   4. Envia ao Google Drive com rclone e apaga do Drive os backups com mais
#      de RETENCAO_DIAS.
#   5. Qualquer falha avisa no mesmo Telegram dos alertas do bot (DT-53).
#
# NÃO cobre: os ARQUIVOS dos buckets do Storage (áudios do cofre de auditoria,
# documentos enviados). Só o índice deles, que está no schema storage.
#
# Pré-requisitos na VPS (uma vez; passo a passo em deploy/backup/README.md):
#   - Docker (já existe) e gpg (vem no Ubuntu).
#   - ~/.config/pmo-backup/backup.env com SUPABASE_DB_URL, RCLONE_REMOTE e
#     PASSPHRASE_FILE (chmod 600).
#   - rclone configurado com um remote do Google Drive em ~/.config/rclone.
#
# Uso:
#   07-backup-supabase-drive.sh                 # faz um backup agora
#   07-backup-supabase-drive.sh --install-cron  # agenda diário às 03:17
#   07-backup-supabase-drive.sh --test-restore  # baixa o último backup do
#       Drive, restaura num Postgres descartável e confere as contagens
#
# Log: ~/.local/state/pmo-backup/backup.log

set -euo pipefail

SCRIPT_PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
REPO_DIR="${REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
CONFIG_FILE="${CONFIG_FILE:-$HOME/.config/pmo-backup/backup.env}"
STATE_DIR="${STATE_DIR:-$HOME/.local/state/pmo-backup}"
RCLONE_CONFIG_DIR="${RCLONE_CONFIG_DIR:-$HOME/.config/rclone}"
# A versão do pg_dump precisa ser >= à do servidor (Supabase está no 17).
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
# Imagem com pgvector para o teste de restauração (o schema usa vector).
PG_RESTORE_IMAGE="${PG_RESTORE_IMAGE:-pgvector/pgvector:pg17}"
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:latest}"

mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/backup.log"
log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }

# --- Alerta de falha no Telegram -------------------------------------------
# Lê TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID do .env.prod da stack, para não
# duplicar segredo. Sem eles, a falha fica só no log.
avisar_telegram() {
  local texto="$1" token="" chat=""
  if [ -f "$REPO_DIR/.env.prod" ]; then
    token="$(grep -E '^TELEGRAM_BOT_TOKEN=' "$REPO_DIR/.env.prod" | tail -1 | cut -d= -f2- | tr -d '"'"'" || true)"
    chat="$(grep -E '^TELEGRAM_CHAT_ID=' "$REPO_DIR/.env.prod" | tail -1 | cut -d= -f2- | tr -d '"'"'" || true)"
  fi
  if [ -z "$token" ] || [ -z "$chat" ]; then
    log "AVISO: Telegram não configurado no .env.prod; alerta só no log"
    return 0
  fi
  curl -fsS -m 15 "https://api.telegram.org/bot${token}/sendMessage" \
    --data-urlencode "chat_id=${chat}" \
    --data-urlencode "text=${texto}" >/dev/null || log "AVISO: falha ao enviar alerta ao Telegram"
}

TMP_DIR=""
MODO="Backup do banco (Supabase → Google Drive)"
limpar() { [ -n "$TMP_DIR" ] && rm -rf "$TMP_DIR"; }
falhou() {
  local linha="$1"
  log "ERRO: $MODO falhou (linha $linha)"
  avisar_telegram "❌ $MODO FALHOU em $(hostname) às $(date '+%d/%m %H:%M'). Ver $LOG"
}
trap 'falhou $LINENO' ERR
trap limpar EXIT

carregar_config() {
  [ -f "$CONFIG_FILE" ] || { log "ERRO: $CONFIG_FILE não existe (ver deploy/backup/README.md)"; exit 1; }
  # shellcheck disable=SC1090
  . "$CONFIG_FILE"
  : "${SUPABASE_DB_URL:?defina SUPABASE_DB_URL em $CONFIG_FILE}"
  : "${RCLONE_REMOTE:?defina RCLONE_REMOTE em $CONFIG_FILE (ex.: gdrive:manejo-org-backups)}"
  : "${PASSPHRASE_FILE:?defina PASSPHRASE_FILE em $CONFIG_FILE}"
  RETENCAO_DIAS="${RETENCAO_DIAS:-30}"
  [ -s "$PASSPHRASE_FILE" ] || { log "ERRO: $PASSPHRASE_FILE vazio ou ausente"; exit 1; }
  local perm
  perm="$(stat -c %a "$CONFIG_FILE")"
  [ "$perm" = "600" ] || log "AVISO: $CONFIG_FILE tem permissão $perm; recomendado 600 (contém a senha do banco)"
}

rclone_docker() {
  docker run --rm --network host \
    -v "$RCLONE_CONFIG_DIR:/config/rclone" \
    -v "$TMP_DIR:/data" \
    "$RCLONE_IMAGE" "$@"
}

# --- Instalação do cron ----------------------------------------------------
if [ "${1:-}" = "--install-cron" ]; then
  carregar_config
  linha="17 3 * * * $SCRIPT_PATH >>$STATE_DIR/cron.log 2>&1"
  (crontab -l 2>/dev/null | grep -v '07-backup-supabase-drive.sh' || true; echo "$linha") | crontab -
  echo "cron instalado: $linha"
  exit 0
fi

# --- Teste de restauração --------------------------------------------------
if [ "${1:-}" = "--test-restore" ]; then
  MODO="Teste de restauração do backup"
  carregar_config
  TMP_DIR="$(mktemp -d)"
  ultimo="$(rclone_docker lsf "$RCLONE_REMOTE" --include 'pmo-*.dump.gpg' | sort | tail -1)"
  [ -n "$ultimo" ] || { log "ERRO: nenhum backup encontrado em $RCLONE_REMOTE"; exit 1; }
  log "teste de restauração: baixando $ultimo"
  rclone_docker copyto "$RCLONE_REMOTE/$ultimo" "/data/$ultimo"
  gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" \
    --decrypt --output "$TMP_DIR/restore.dump" "$TMP_DIR/$ultimo"

  nome="pmo-restore-test-$$"
  docker run -d --rm --name "$nome" -e POSTGRES_PASSWORD=teste "$PG_RESTORE_IMAGE" >/dev/null
  trap 'docker stop '"$nome"' >/dev/null 2>&1 || true; limpar' EXIT
  for _ in $(seq 1 30); do docker exec "$nome" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done

  # Papéis e schema de extensões que o dump do Supabase referencia. Sem eles a
  # restauração gera erro em cascata em policies, grants e defaults.
  docker exec "$nome" psql -q -U postgres -c "
    do \$\$ begin
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create role supabase_admin nologin; create role supabase_auth_admin nologin; create role supabase_storage_admin nologin;
    exception when duplicate_object then null; end \$\$;
    create schema if not exists extensions;
    -- Em produção, vector e unaccent ficam no schema public (o resto em
    -- extensions). O dump com --schema=public não leva o CREATE EXTENSION, então
    -- elas precisam existir antes, no mesmo schema; sem isso farm_documents,
    -- knowledge_chunks e pmo_memory_cache (colunas vector) não são restauradas.
    create extension if not exists vector schema public;
    create extension if not exists unaccent schema public;
    create extension if not exists pgcrypto schema extensions;
    create extension if not exists \"uuid-ossp\" schema extensions;"

  docker cp "$TMP_DIR/restore.dump" "$nome:/tmp/restore.dump"
  # Erros residuais de objetos exclusivos do Supabase (funções internas,
  # publicações) são esperados; o que vale é o dado estar lá — conferido abaixo.
  docker exec "$nome" pg_restore -U postgres -d postgres --no-owner --no-privileges /tmp/restore.dump \
    >"$STATE_DIR/ultimo-restore.log" 2>&1 || true
  erros="$(grep -c 'error:' "$STATE_DIR/ultimo-restore.log" || true)"

  contagens="$(docker exec "$nome" psql -At -U postgres -c "
    select 'profiles='||count(*) from public.profiles
    union all select 'pmos='||count(*) from public.pmos
    union all select 'caderno_campo='||count(*) from public.caderno_campo
    union all select 'propriedades='||count(*) from public.propriedades
    union all select 'auth.users='||count(*) from auth.users
    union all select 'farm_documents='||count(*) from public.farm_documents;" | tr '\n' ' ')"
  log "teste de restauração de $ultimo: $contagens(avisos do pg_restore: $erros; detalhes em $STATE_DIR/ultimo-restore.log)"
  echo "Compare com produção (SQL Editor do Supabase): mesmas tabelas, mesmas contagens."
  exit 0
fi

# --- Backup ----------------------------------------------------------------
carregar_config
TMP_DIR="$(mktemp -d)"
carimbo="$(date -u +%Y%m%dT%H%MZ)"
arquivo="pmo-$carimbo.dump"

log "início do backup $arquivo"
# --network host: a VPS tem IPv6, e a conexão direta do Supabase Free é só
# IPv6. Com o pooler de sessão (IPv4) também funciona.
docker run --rm --network host -v "$TMP_DIR:/out" "$PG_IMAGE" \
  pg_dump "$SUPABASE_DB_URL" \
    --format=custom --compress=9 \
    --schema=public --schema=auth --schema=storage --schema=supabase_migrations \
    --file="/out/$arquivo"

# Owner e grants ficam no dump (necessários para restaurar num novo projeto
# Supabase); o teste de restauração os ignora com --no-owner/--no-privileges.
# Um dump truncado ou corrompido falha aqui, antes de substituir nada no Drive.
docker run --rm -v "$TMP_DIR:/out" "$PG_IMAGE" pg_restore --list "/out/$arquivo" >/dev/null
tamanho="$(du -h "$TMP_DIR/$arquivo" | cut -f1)"

gpg --batch --quiet --yes --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" \
  --symmetric --cipher-algo AES256 --output "$TMP_DIR/$arquivo.gpg" "$TMP_DIR/$arquivo"
rm -f "$TMP_DIR/$arquivo"

rclone_docker copy "/data/$arquivo.gpg" "$RCLONE_REMOTE"
rclone_docker delete "$RCLONE_REMOTE" --min-age "${RETENCAO_DIAS}d" --include 'pmo-*.dump.gpg'

log "ok: $arquivo.gpg ($tamanho) enviado a $RCLONE_REMOTE; retenção ${RETENCAO_DIAS} dias"
