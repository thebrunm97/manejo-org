#!/usr/bin/env bash
# Testa os avisos do auto-deploy.sh com curl e git fetch simulados. Não acessa a
# rede, não publica nada e não lê o .env.prod de verdade.
set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/auto-deploy.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
export HOME="$T" STATE_DIR="$T/estado" REPO_DIR="$T/repo" GH_TOKEN="segredo-github"
mkdir -p "$T/bin" "$STATE_DIR"

git init -q -b main "$T/origem"
commit() { git -C "$T/origem" -c user.name=t -c user.email=t@t commit -q --allow-empty -m "$1"; }
commit um
git clone -q "$T/origem" "$REPO_DIR"
git -C "$REPO_DIR" rev-parse HEAD >"$STATE_DIR/last_deployed"
printf 'TELEGRAM_BOT_TOKEN=segredo-telegram\nTELEGRAM_CHAT_ID=1\n' >"$REPO_DIR/.env.prod"
commit dois

# curl simulado: Telegram grava o texto; a API devolve o que o caso pedir.
cat >"$T/bin/curl" <<'EOF'
#!/usr/bin/env bash
echo "$*" >>"$T/argumentos"
case "$*" in
  *text=*) cat >/dev/null; for a in "$@"; do case "$a" in text=*) echo "${a#text=}" >>"$T/telegram" ;; esac; done ;;
  *"/jobs"*) cat "$T/jobs" ;;
  *) if [ -f "$T/erro" ]; then echo "curl: (22) The requested URL returned error: $(cat "$T/erro")" >&2; exit 22; fi; cat "$T/runs" ;;
esac
EOF
chmod +x "$T/bin/curl"
export T
# O script põe os caminhos do sistema na frente: a cópia testada usa os simulados.
sed "s|^export PATH=.*|export PATH=\"$T/bin:\$PATH\"|" "$SCRIPT" >"$T/auto-deploy.sh"

rodar() { local i; for ((i = 0; i < $1; i++)); do bash "$T/auto-deploy.sh"; done; }
avisos() { wc -l <"$T/telegram" | tr -d ' '; }
espera() { if [ "$2" != "$3" ]; then echo "FALHOU $1: esperado $2, veio $3"; cat "$STATE_DIR/deploy.log"; exit 1; fi; echo "ok: $1"; }
teste() { echo "{\"workflow_runs\":[{\"name\":\"Tests & Coverage\",\"id\":7,\"status\":\"$1\",\"conclusion\":\"${2:-}\"}]}" >"$T/runs"; }
: >"$T/telegram"

echo 401 >"$T/erro"; rodar 2; espera "duas falhas da API não avisam" 0 "$(avisos)"
rodar 4; espera "a terceira avisa, uma vez só" 1 "$(avisos)"
grep -q "erro 401" "$T/telegram" || { echo "FALHOU: sem o código do erro"; exit 1; }
rm "$T/erro"; teste in_progress; rodar 1; espera "avisa que a API voltou" 2 "$(avisos)"
rodar 5; espera "teste rodando não é problema" 2 "$(avisos)"

echo '{"workflow_runs":[]}' >"$T/runs"; rodar 2; teste queued; rodar 3
espera "teste ausente ou parado na fila avisa uma vez" 3 "$(avisos)"
teste completed failure; echo '{"jobs":[{"steps":[]}]}' >"$T/jobs"; rodar 1
espera "sem minutos, o commit não é marcado como falho" nao "$([ -f "$STATE_DIR/failed" ] && echo sim || echo nao)"

mv "$T/origem" "$T/fora"; rodar 4; espera "busca do código falhando avisa uma vez" 4 "$(avisos)"
mv "$T/fora" "$T/origem"; rodar 1; espera "avisa que a busca voltou" 5 "$(avisos)"

teste completed success; rodar 1
espera "teste verde publica" "$(git -C "$T/origem" rev-parse HEAD)" "$(cat "$STATE_DIR/last_deployed")"
espera "e avisa que o teste voltou" 6 "$(avisos)"

commit tres; teste completed failure; echo '{"jobs":[{"steps":[{"name":"x"}]}]}' >"$T/jobs"; rodar 1
espera "teste vermelho de verdade marca o commit" "$(git -C "$T/origem" rev-parse HEAD)" "$(cat "$STATE_DIR/failed")"

if grep -rq "segredo-" "$STATE_DIR" "$T/telegram" "$T/argumentos"; then echo "FALHOU: segredo apareceu"; exit 1; fi
echo "ok: nenhum segredo no log, no aviso ou nos argumentos"
