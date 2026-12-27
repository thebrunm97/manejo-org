#!/usr/bin/env bash
# Deploy automático da VPS (DT-128) — modelo "pull", rodado pelo cron do
# usuário de deploy a cada 5 min. Não precisa de chave SSH nem secret no
# GitHub: a VPS é quem busca o origin/main.
#
# Fluxo a cada execução:
#   1. git fetch; se origin/main não mudou desde o último deploy, sai.
#   2. Portões (qualquer um falhando = não faz nada, só registra no log):
#      - working tree limpo (arquivos versionados), na branch main, e HEAD
#        ancestral do origin/main (fast-forward possível) — nunca atropela
#        trabalho em andamento no diretório de produção;
#      - workflow "Tests & Coverage" verde no GitHub para o commit;
#      - se o backend mudou: `go test ./internal/...` num worktree separado.
#   3. Fast-forward, build só dos serviços afetados, `up -d --no-deps`.
#   4. Health check (container rodando, sem restart, sem panic nos logs; o
#      frontend precisa responder 200). Falhou → volta a imagem anterior
#      (tag :pre-auto-deploy) e marca o commit como falho, sem retentar.
#
# Fora do escopo automático (só avisa no log, deploy continua manual):
#   evolution-go (sessão do WhatsApp) e serviços de infra cujo compose mudou.
#
# Log: ~/.local/state/pmo-auto-deploy/deploy.log
# Repo privado (opcional): salve um Fine-grained PAT somente leitura
# (Contents: Read, Actions: Read) em ~/.local/state/pmo-auto-deploy/github_token
# (chmod 600) ou passe GH_TOKEN. Sem ele, funciona igual para repo público.
# Avisos no Telegram (TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID do .env.prod): depois
# de 3 falhas seguidas ao falar com o GitHub, ou se o teste não rodar (minutos
# grátis esgotados). Um aviso por problema e outro quando ele passa.
# Instalação (uma vez): deploy/scripts/auto-deploy.sh --install-cron

set -euo pipefail

export PATH="/usr/local/go/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

REPO_DIR="${REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
STATE_DIR="${STATE_DIR:-$HOME/.local/state/pmo-auto-deploy}"
GH_REPO="${GH_REPO:-thebrunm97/manejo-org}"
GH_TOKEN_FILE="${GH_TOKEN_FILE:-$STATE_DIR/github_token}"
CI_WORKFLOW_NAME="${CI_WORKFLOW_NAME:-Tests & Coverage}"
FALHAS_PARA_AVISAR="${FALHAS_PARA_AVISAR:-3}"
COMPOSE=(docker compose --env-file .env.prod -f docker-compose.prod.yml)
PROJECT="pmo-prod-stack"

mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/deploy.log"

log() { echo "$(date -u +%FT%TZ) $*" >>"$LOG"; }

if [ "${1:-}" = "--install-cron" ]; then
  linha="*/5 * * * * $REPO_DIR/deploy/scripts/auto-deploy.sh >>$STATE_DIR/cron.log 2>&1"
  (crontab -l 2>/dev/null | grep -v 'auto-deploy.sh' || true; echo "$linha") | crontab -
  git -C "$REPO_DIR" rev-parse HEAD >"$STATE_DIR/last_deployed"
  echo "cron instalado; último deploy marcado como $(cat "$STATE_DIR/last_deployed")"
  exit 0
fi

exec 9>"$STATE_DIR/lock"
flock -n 9 || exit 0

cd "$REPO_DIR"

# Registra um motivo de "não fiz deploy" só uma vez por commit, pra o log
# não crescer a cada 5 min enquanto a situação persiste.
skip() {
  local marca="$alvo $1"
  if [ "$(cat "$STATE_DIR/last_skip" 2>/dev/null)" != "$marca" ]; then
    log "SKIP ${alvo:0:7}: $1"
    echo "$marca" >"$STATE_DIR/last_skip"
  fi
  exit 0
}

do_env() {
  grep -E "^$1=" "$REPO_DIR/.env.prod" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'" || true
}

avisar() {
  log "$1"
  local token chat
  token="$(do_env TELEGRAM_BOT_TOKEN)"
  chat="$(do_env TELEGRAM_CHAT_ID)"
  if [ -z "$token" ] || [ -z "$chat" ]; then
    log "AVISO: Telegram não configurado; alerta só no log"
    return 0
  fi
  # URL por stdin (-K -), para o token não aparecer na lista de processos.
  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$token" |
    curl -fsS -m 15 -K - --data-urlencode "chat_id=$chat" --data-urlencode "text=$1" \
      >/dev/null 2>&1 || log "AVISO: falha ao enviar alerta ao Telegram"
}

# Cada problema (busca, api, teste) tem o seu arquivo: falhas seguidas e se já avisou.
problema() {
  local arq="$STATE_DIR/problema-$1" falhas=0 avisado=0
  if [ -f "$arq" ]; then read -r falhas avisado <"$arq" || true; fi
  falhas=$((falhas + 1))
  if [ "$falhas" -ge "$FALHAS_PARA_AVISAR" ] && [ "$avisado" -eq 0 ]; then
    avisado=1
    avisar "🚨 $2"
  elif [ "$falhas" -lt "$FALHAS_PARA_AVISAR" ]; then
    log "AVISO: $2 (falha $falhas)"
  fi
  echo "$falhas $avisado" >"$arq"
}

resolvido() {
  local arq="$STATE_DIR/problema-$1" falhas=0 avisado=0
  [ -f "$arq" ] || return 0
  read -r falhas avisado <"$arq" || true
  rm -f "$arq"
  if [ "$avisado" -eq 1 ]; then avisar "✅ $2"; fi
}

gh_token="${GH_TOKEN:-}"
if [ -z "$gh_token" ] && [ -r "$GH_TOKEN_FILE" ]; then
  gh_token="$(tr -d '\r\n' <"$GH_TOKEN_FILE")"
fi

git_fetch_main() {
  local remote_url
  remote_url="$(git remote get-url origin 2>/dev/null || true)"
  if [ -n "$gh_token" ] && [[ "$remote_url" == https://github.com/* ]]; then
    local askpass
    askpass="$(umask 077 && mktemp)"
    cat >"$askpass" <<'EOF'
#!/usr/bin/env sh
case "$1" in
  *Username*) printf '%s\n' "x-access-token" ;;
  *) printf '%s\n' "${PMO_GH_TOKEN:-}" ;;
esac
EOF
    chmod 700 "$askpass"
    local rc=0
    GIT_TERMINAL_PROMPT=0 GIT_ASKPASS="$askpass" PMO_GH_TOKEN="$gh_token" \
      timeout 120 git fetch -q origin main || rc=$?
    rm -f "$askpass"
    return "$rc"
  fi
  GIT_TERMINAL_PROMPT=0 timeout 120 git fetch -q origin main
}

gh_api_get() {
  local url="$1"
  if [ -n "$gh_token" ]; then
    curl -fsS -m 30 -H "Accept: application/vnd.github+json" \
      -K <(printf 'header = "Authorization: Bearer %s"\n' "$gh_token") \
      "$url"
  else
    curl -fsS -m 30 -H "Accept: application/vnd.github+json" "$url"
  fi
}

if ! git_fetch_main; then
  problema busca "Publicação automática parada: a VPS não conseguiu buscar o código no GitHub. O token pode ter vencido ou perdido a permissão Contents."
  exit 0
fi
resolvido busca "A VPS voltou a buscar o código no GitHub."
alvo="$(git rev-parse origin/main)"
ultimo="$(cat "$STATE_DIR/last_deployed" 2>/dev/null || true)"
[ -n "$ultimo" ] || { log "ERRO: $STATE_DIR/last_deployed ausente — rode --install-cron"; exit 1; }
[ "$alvo" != "$ultimo" ] || exit 0
[ "$alvo" != "$(cat "$STATE_DIR/failed" 2>/dev/null)" ] || exit 0

# --- Portões -----------------------------------------------------------------

[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || skip "diretório de produção fora da branch main"
[ -z "$(git status --porcelain --untracked-files=no)" ] || skip "há alterações não commitadas no diretório de produção"
git merge-base --is-ancestor HEAD "$alvo" || skip "HEAD local tem commits que não estão no origin/main"

falha_api() {
  local http
  http="$(grep -oE 'error: [0-9]{3}' "$STATE_DIR/api.erro" | tail -1 | grep -oE '[0-9]{3}' || true)"
  problema api "Publicação automática parada: a API do GitHub não respondeu${http:+ (erro $http)}. O token pode ter vencido ou perdido a permissão Actions."
  exit 0
}

runs="$(gh_api_get "https://api.github.com/repos/$GH_REPO/actions/runs?head_sha=$alvo&per_page=50" 2>"$STATE_DIR/api.erro")" || falha_api
read -r ci run_id < <(python3 -c "
import sys, json
runs = [r for r in json.load(sys.stdin).get('workflow_runs', []) if r['name'] == sys.argv[1]]
if not runs: print('ausente', 0)
elif runs[0]['status'] == 'completed': print(runs[0]['conclusion'], runs[0]['id'])
else: print('rodando' if runs[0]['status'] == 'in_progress' else 'na_fila', runs[0]['id'])
" "$CI_WORKFLOW_NAME" <<<"$runs") || { : >"$STATE_DIR/api.erro"; falha_api; }

# Sem minutos grátis, o GitHub encerra o teste como "failure" sem executar nenhum
# passo. Isso não é teste vermelho: o commit não pode ser marcado como falho.
if [ "$ci" = failure ]; then
  jobs="$(gh_api_get "https://api.github.com/repos/$GH_REPO/actions/runs/$run_id/jobs" 2>"$STATE_DIR/api.erro")" || falha_api
  if python3 -c "
import sys, json
sys.exit(any(j.get('steps') for j in json.load(sys.stdin).get('jobs', [])))
" <<<"$jobs"; then ci=nao_rodou; fi
fi
resolvido api "A API do GitHub voltou a responder."

case "$ci" in
  success) resolvido teste "O teste '$CI_WORKFLOW_NAME' voltou a rodar." ;;
  rodando) exit 0 ;; # tenta de novo no próximo ciclo
  ausente | na_fila | nao_rodou)
    problema teste "Publicação automática parada: o teste '$CI_WORKFLOW_NAME' não rodou para o commit ${alvo:0:7}. Os minutos grátis do GitHub podem ter acabado."
    exit 0
    ;;
  *) log "SKIP ${alvo:0:7}: CI '$CI_WORKFLOW_NAME' = $ci"; echo "$alvo" >"$STATE_DIR/failed"; exit 0 ;;
esac

mudou="$(git diff --name-only "$ultimo" "$alvo")"
tem() { grep -E "$1" <<<"$mudou" | grep -vE '(\.md$|/docs/)' | grep -q .; }

servicos=()
tem '^pmo-bot-go/' && servicos+=(pmo-bot-go)
tem '^pmo-frontend/' && servicos+=(pmo-frontend)
recarregar_caddy=false
tem '^deploy/Caddyfile$' && recarregar_caddy=true
tem '^evolution-go-source/' && log "AVISO ${alvo:0:7}: evolution-go mudou — deploy dele continua MANUAL (sessão do WhatsApp)"
tem '^docker-compose\.prod\.yml$' && log "AVISO ${alvo:0:7}: docker-compose.prod.yml mudou — serviços de infra não são recriados automaticamente"

if printf '%s\n' "${servicos[@]}" | grep -qx pmo-bot-go; then
  wt="$STATE_DIR/worktree"
  git worktree remove --force "$wt" 2>/dev/null || true
  git worktree add -q --detach "$wt" "$alvo"
  if ! (cd "$wt/pmo-bot-go" && timeout 600 go test ./internal/... >"$STATE_DIR/go-test.log" 2>&1); then
    git worktree remove --force "$wt"
    log "FALHA ${alvo:0:7}: go test ./internal/... falhou (ver $STATE_DIR/go-test.log) — nada foi alterado"
    echo "$alvo" >"$STATE_DIR/failed"
    exit 1
  fi
  git worktree remove --force "$wt"
fi

# --- Deploy ------------------------------------------------------------------

git merge -q --ff-only "$alvo"

if [ ${#servicos[@]} -eq 0 ] && ! $recarregar_caddy; then
  echo "$alvo" >"$STATE_DIR/last_deployed"
  log "OK ${alvo:0:7}: nada implantável mudou (só docs/migrations/etc.)"
  exit 0
fi

log "INICIO ${alvo:0:7}: serviços=[${servicos[*]}] caddy=$recarregar_caddy"

for s in "${servicos[@]}"; do
  docker tag "$PROJECT-$s:latest" "$PROJECT-$s:pre-auto-deploy"
done

if [ ${#servicos[@]} -gt 0 ]; then
  if ! "${COMPOSE[@]}" build "${servicos[@]}" >"$STATE_DIR/build.log" 2>&1; then
    log "FALHA ${alvo:0:7}: build falhou (ver $STATE_DIR/build.log) — produção intacta"
    echo "$alvo" >"$STATE_DIR/failed"
    exit 1
  fi
  # --force-recreate: sem ele o compose às vezes mantém o container antigo
  # ("Running") mesmo com :latest apontando para imagem nova — aconteceu no
  # primeiro ciclo real, e o health check aprovou o container velho.
  "${COMPOSE[@]}" up -d --no-deps --force-recreate "${servicos[@]}" >>"$STATE_DIR/build.log" 2>&1
fi

saudavel() {
  local s="$1" c="$PROJECT-$1-1"
  [ "$(docker inspect -f '{{.State.Status}}' "$c" 2>/dev/null)" = running ] || return 1
  # Tem que estar rodando a imagem que acabou de ser buildada.
  [ "$(docker inspect -f '{{.Image}}' "$c")" = "$(docker image inspect -f '{{.Id}}' "$PROJECT-$s:latest")" ] || return 1
  [ "$(docker inspect -f '{{.RestartCount}}' "$c")" = 0 ] || return 1
  if docker logs --since 5m "$c" 2>&1 | grep -qE '^panic:|fatal error:'; then return 1; fi
  if [ "$s" = pmo-frontend ]; then
    docker exec "$c" wget -q -O /dev/null http://localhost/ || return 1
  fi
}

falhos=()
if [ ${#servicos[@]} -gt 0 ]; then
  sleep 45
  for s in "${servicos[@]}"; do saudavel "$s" || falhos+=("$s"); done
  if [ ${#falhos[@]} -eq 0 ]; then
    sleep 45
    for s in "${servicos[@]}"; do saudavel "$s" || falhos+=("$s"); done
  fi
fi

if [ ${#falhos[@]} -gt 0 ]; then
  for s in "${servicos[@]}"; do
    docker tag "$PROJECT-$s:latest" "$PROJECT-$s:falhou-auto-deploy"
    docker tag "$PROJECT-$s:pre-auto-deploy" "$PROJECT-$s:latest"
  done
  "${COMPOSE[@]}" up -d --no-deps --force-recreate "${servicos[@]}" >>"$STATE_DIR/build.log" 2>&1
  log "ROLLBACK ${alvo:0:7}: health check falhou em [${falhos[*]}] — imagens anteriores restauradas (a quebrada ficou em :falhou-auto-deploy)"
  echo "$alvo" >"$STATE_DIR/failed"
  exit 1
fi

# O git troca o arquivo por rename (inode novo) e o bind mount de arquivo
# continua vendo o antigo — por isso restart do container, não `caddy reload`.
if $recarregar_caddy; then
  if docker run --rm --env-file .env.prod -v "$REPO_DIR/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine \
       caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >"$STATE_DIR/caddy-validate.log" 2>&1; then
    "${COMPOSE[@]}" restart caddy >/dev/null 2>&1 || log "AVISO ${alvo:0:7}: restart do caddy falhou"
  else
    log "AVISO ${alvo:0:7}: deploy/Caddyfile inválido — Caddy NÃO reiniciado (ver $STATE_DIR/caddy-validate.log)"
  fi
fi

echo "$alvo" >"$STATE_DIR/last_deployed"
log "OK ${alvo:0:7}: deploy concluído [${servicos[*]}]"
