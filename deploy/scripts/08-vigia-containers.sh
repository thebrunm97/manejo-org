#!/usr/bin/env bash
# Vigia dos containers: detecta processo travado que não caiu e o reinicia.
#
# Por que não um `healthcheck:` no compose: o Docker só MARCA o container como
# unhealthy; `restart: always` age apenas quando o processo termina. Além
# disso, acrescentar healthcheck exige recriar o container, e recriar o
# evolution-go trocaria a imagem em uso (sessão do WhatsApp). Este script roda
# no host e usa `docker restart`, que mantém container, imagem e volumes.
#
# A cada minuto, para pmo-bot-go, evolution-go e caddy:
#   - testa se o serviço responde HTTP;
#   - 3 falhas seguidas: reinicia e avisa no Telegram;
#   - no máximo 1 reinício a cada 10 min e 3 por incidente; depois disso só
#     avisa que precisa de gente (reiniciar em laço não conserta e atrapalha);
#   - avisa quando voltar.
#
# Não faz:
#   - não inicia container parado (pode ter sido parado de propósito): só avisa;
#   - não reinicia durante um deploy (usa o mesmo lock do auto-deploy.sh);
#   - não vê se a sessão do WhatsApp está pareada, só se o processo responde.
#
# Uso:
#   08-vigia-containers.sh                  uma rodada
#   08-vigia-containers.sh --status         mostra o teste de cada um, sem agir
#   08-vigia-containers.sh --install-cron   agenda a cada minuto
#   08-vigia-containers.sh --remove-cron    desagenda
#
# Log: ~/.local/state/pmo-vigia/vigia.log

set -euo pipefail
export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"

SCRIPT_PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
REPO_DIR="${REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
STATE_DIR="${STATE_DIR:-$HOME/.local/state/pmo-vigia}"
DEPLOY_LOCK="${DEPLOY_LOCK:-$HOME/.local/state/pmo-auto-deploy/lock}"
PROJECT="${PROJECT:-pmo-prod-stack}"
SERVICOS="${SERVICOS:-pmo-bot-go evolution-go caddy}"
URL_BOT="${URL_BOT:-http://127.0.0.1:8080/health}"
URL_EVOLUTION="${URL_EVOLUTION:-http://127.0.0.1:8082/server/ok}"
FALHAS_PARA_REINICIAR="${FALHAS_PARA_REINICIAR:-3}"
INTERVALO_REINICIO="${INTERVALO_REINICIO:-600}"
MAX_REINICIOS="${MAX_REINICIOS:-3}"

mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/vigia.log"
log() { echo "$(date -u +%FT%TZ) $*" >>"$LOG"; }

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

responde() {
  case "$1" in
    pmo-bot-go) curl -fsS -m 10 -o /dev/null "$URL_BOT" 2>/dev/null ;;
    evolution-go) curl -fsS -m 10 -o /dev/null "$URL_EVOLUTION" 2>/dev/null ;;
    caddy)
      # Qualquer resposta HTTP serve: um 502 é o bot fora, não o Caddy. O -k é
      # porque certificado vencido não se resolve reiniciando.
      local dominio
      dominio="$(do_env SITE_DOMAIN)"
      if [ -z "$dominio" ]; then
        log "AVISO: SITE_DOMAIN ausente no .env.prod; caddy não verificado"
        return 0
      fi
      curl -sSk -m 10 -o /dev/null --resolve "$dominio:443:127.0.0.1" "https://$dominio/health" 2>/dev/null
      ;;
    *) log "ERRO: serviço desconhecido: $1"; return 0 ;;
  esac
}

# Estado por serviço: falhas seguidas, reinícios no incidente, hora do último
# reinício e se já avisamos que desistimos (ou que está parado).
ler() {
  falhas=0 reinicios=0 ultimo=0 avisado=0
  if [ -f "$STATE_DIR/$1.estado" ]; then
    read -r falhas reinicios ultimo avisado <"$STATE_DIR/$1.estado" || true
  fi
}
gravar() { echo "$falhas $reinicios $ultimo $avisado" >"$STATE_DIR/$1.estado"; }

verificar() {
  local s="$1" c="$PROJECT-$1-1" estado agora
  local falhas reinicios ultimo avisado
  ler "$s"

  if responde "$s"; then
    if [ "$reinicios" -gt 0 ] || [ "$avisado" -eq 1 ]; then
      avisar "✅ $s voltou a responder."
    fi
    falhas=0 reinicios=0 ultimo=0 avisado=0
    gravar "$s"
    return 0
  fi

  falhas=$((falhas + 1))
  log "$s não respondeu (falha $falhas)"
  if [ "$falhas" -lt "$FALHAS_PARA_REINICIAR" ]; then gravar "$s"; return 0; fi

  # O deploy recria o bot; não competir com ele.
  mkdir -p "$(dirname "$DEPLOY_LOCK")"
  exec 8>"$DEPLOY_LOCK"
  if ! flock -n 8; then
    log "$s: deploy em andamento, não reinicio agora"
    gravar "$s"
    return 0
  fi

  estado="$(docker inspect -f '{{.State.Status}}' "$c" 2>/dev/null || echo inexistente)"
  agora="$(date +%s)"
  if [ "$estado" != running ]; then
    if [ "$avisado" -eq 0 ]; then
      avisado=1
      avisar "⚠️ $s não responde e o container está '$estado'. Não iniciei: pode ter sido parado de propósito."
    fi
  elif [ "$reinicios" -ge "$MAX_REINICIOS" ]; then
    if [ "$avisado" -eq 0 ] && [ $((agora - ultimo)) -ge "$INTERVALO_REINICIO" ]; then
      avisado=1
      avisar "🚨 $s continua sem responder depois de $reinicios reinícios. Parei de tentar: precisa de alguém olhar."
    fi
  elif [ $((agora - ultimo)) -ge "$INTERVALO_REINICIO" ]; then
    reinicios=$((reinicios + 1)) ultimo=$agora
    # Grava antes: se o script morrer no meio, o limite continua valendo.
    gravar "$s"
    if docker restart "$c" >/dev/null 2>&1 8>&-; then
      avisar "🔄 $s parou de responder e foi reiniciado (tentativa $reinicios de $MAX_REINICIOS)."
    else
      avisar "❌ $s parou de responder e o reinício falhou (tentativa $reinicios de $MAX_REINICIOS)."
    fi
  fi
  exec 8>&-
  gravar "$s"
}

case "${1:-}" in
  --status)
    for s in $SERVICOS; do
      if responde "$s"; then echo "$s: ok"; else echo "$s: SEM RESPOSTA"; fi
    done
    exit 0
    ;;
  --install-cron)
    linha="* * * * * $SCRIPT_PATH >>$STATE_DIR/cron.log 2>&1"
    (crontab -l 2>/dev/null | grep -v '08-vigia-containers.sh' || true; echo "$linha") | crontab -
    echo "cron instalado: $linha"
    exit 0
    ;;
  --remove-cron)
    (crontab -l 2>/dev/null | grep -v '08-vigia-containers.sh' || true) | crontab -
    echo "cron removido"
    exit 0
    ;;
  "") ;;
  *) echo "opção desconhecida: $1" >&2; exit 2 ;;
esac

# Uma rodada por vez: um reinício pode passar de um minuto.
exec 9>"$STATE_DIR/lock"
flock -n 9 || exit 0
for s in $SERVICOS; do verificar "$s"; done
