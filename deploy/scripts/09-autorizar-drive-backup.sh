#!/usr/bin/env bash
# Autoriza o Google Drive para o backup do banco (deploy/backup/README.md,
# passo 4). Rode na VPS; o navegador pode estar em qualquer computador.
#
# Usa uma credencial OAuth própria: a credencial pública do rclone deixa de
# funcionar em 2026. O script mostra um link, a pessoa autoriza no navegador e
# cola aqui o endereço da página que "não abriu". Segredos têm entrada oculta e
# não passam pela linha de comando. Nada é gravado se algum passo falhar.
#
# Uso: deploy/scripts/09-autorizar-drive-backup.sh
set -euo pipefail
umask 077

RCLONE_DIR="${RCLONE_CONFIG_DIR:-$HOME/.config/rclone}"
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:latest}"
PASTA="gdrive:manejo-org-backups"
mkdir -p "$RCLONE_DIR"
chmod 700 "$RCLONE_DIR"
NOVO="$(mktemp -d)"
trap 'rm -rf "$NOVO"' EXIT

cat >"$NOVO/autorizar.py" <<'PY'
import base64, datetime, getpass, hashlib, json, os, secrets, sys
import urllib.error, urllib.parse, urllib.request

destino = sys.argv[1]
# GOOGLE_TOKEN_URL só muda em teste.
TOKEN_URL = os.environ.get("GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token")
RETORNO = "http://localhost:53682/"


def parar(msg):
    sys.exit(f"\n{msg}\nNada foi gravado.")


cid = input("1/3  ID do cliente (termina em .apps.googleusercontent.com): ").strip()
if not cid.endswith(".apps.googleusercontent.com"):
    parar("Isso não parece um ID do cliente.")
segredo = getpass.getpass("2/3  Chave secreta do cliente (não aparece ao colar): ").strip()
if not segredo:
    parar("Chave secreta vazia.")

verificador = secrets.token_urlsafe(64)
desafio = base64.urlsafe_b64encode(hashlib.sha256(verificador.encode()).digest()).rstrip(b"=").decode()
estado = secrets.token_urlsafe(16)
print("\n3/3  Abra este link no navegador e autorize com a conta que vai guardar os backups:\n")
print("https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
    "client_id": cid, "redirect_uri": RETORNO, "response_type": "code",
    "scope": "https://www.googleapis.com/auth/drive.file",  # só vê o que ele mesmo criar
    "access_type": "offline", "prompt": "consent", "state": estado,
    "code_challenge": desafio, "code_challenge_method": "S256",
}))
print("\nNo fim, o navegador vai dizer que a página localhost não abriu. É o esperado.")
endereco = getpass.getpass("Copie o endereço inteiro dessa página e cole aqui (não aparece ao colar): ").strip()

volta = urllib.parse.parse_qs(urllib.parse.urlsplit(endereco).query)
if "error" in volta:
    parar(f"O Google recusou: {volta['error'][0]}")
if volta.get("state") != [estado] or "code" not in volta:
    parar("Endereço incompleto ou de outra tentativa. Rode de novo e use o link novo.")

pedido = urllib.parse.urlencode({
    "client_id": cid, "client_secret": segredo, "code": volta["code"][0],
    "code_verifier": verificador, "grant_type": "authorization_code", "redirect_uri": RETORNO,
}).encode()
try:
    with urllib.request.urlopen(TOKEN_URL, pedido, timeout=30) as r:
        t = json.load(r)
except urllib.error.HTTPError as e:
    try:
        motivo = json.load(e).get("error", "")
    except ValueError:
        motivo = ""
    parar(f"O Google não aceitou ({e.code} {motivo}). Confira o ID e a chave secreta, e rode de novo.")
except OSError as e:
    parar(f"Sem conexão com o Google: {e}")
if not t.get("refresh_token"):
    parar("O Google não devolveu a autorização permanente. Rode de novo.")
if "https://www.googleapis.com/auth/drive.file" not in t.get("scope", "").split():
    parar("A permissão do Drive não foi marcada na tela do Google. Rode de novo e marque.")

validade = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=int(t.get("expires_in", 0)))
token = {"access_token": t["access_token"], "token_type": "Bearer",
         "refresh_token": t["refresh_token"], "expiry": validade.isoformat()}
with open(destino, "w") as f:
    f.write(f"[gdrive]\ntype = drive\nclient_id = {cid}\nclient_secret = {segredo}\nscope = drive.file\n")
    f.write("token = " + json.dumps(token, separators=(",", ":")) + "\nteam_drive =\n")
PY

mkdir "$NOVO/conf"
python3 -I "$NOVO/autorizar.py" "$NOVO/conf/rclone.conf"

echo
echo "Testando o acesso ao Drive..."
# Guardado antes do teste: o rclone roda como root e pode regravar o arquivo dele.
cp "$NOVO/conf/rclone.conf" "$NOVO/pronto.conf"
rclone_novo() { docker run --rm --network host -v "$NOVO/conf:/config/rclone" "$RCLONE_IMAGE" "$@"; }
if ! saida="$(rclone_novo mkdir "$PASTA" 2>&1 && rclone_novo lsf "$PASTA" 2>&1)"; then
  if grep -qiE 'accessNotConfigured|has not been used|is disabled' <<<"$saida"; then
    echo "Falta ativar a Google Drive API no projeto do Google Cloud. Ative, espere 2 minutos e rode de novo."
  else
    echo "O acesso ao Drive falhou. Avise o Claude."
  fi
  echo "Nada foi gravado."
  exit 1
fi

# mv, e não escrita por cima: o container do rclone roda como root e pode ser o
# dono do arquivo antigo.
cp "$NOVO/pronto.conf" "$RCLONE_DIR/.rclone.conf.novo"
chmod 600 "$RCLONE_DIR/.rclone.conf.novo"
mv -f "$RCLONE_DIR/.rclone.conf.novo" "$RCLONE_DIR/rclone.conf"
echo "Pronto: Google Drive autorizado (pasta manejo-org-backups). Avise o Claude."
