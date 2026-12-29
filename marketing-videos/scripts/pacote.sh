#!/bin/bash
# Monta out/pacote uma vez; prova.sh, fundos.sh e entrega.sh usam esse pacote.
# Rode de novo sempre que mudar código, texto, áudio ou imagem de public/.
cd "$(dirname "$0")/.."; [ -f .ambiente/env.sh ] && . .ambiente/env.sh
nice -n 10 npx remotion bundle src/index.ts --out-dir=out/pacote --log=error
