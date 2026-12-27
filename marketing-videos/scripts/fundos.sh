#!/bin/bash
# Fundos de papel parados viram imagem em public/ilustra/fundo-<cena>.jpg.
#   scripts/fundos.sh ovos mapa     (depois rode scripts/pacote.sh de novo)
cd "$(dirname "$0")/.."; [ -f .ambiente/env.sh ] && . .ambiente/env.sh
printf '%s\n' "$@" | xargs -P 4 -I{} nice -n 10 npx remotion still out/pacote Chamada-fundo-{} public/ilustra/fundo-{}.jpg --image-format=jpeg --jpeg-quality=86 --log=error
mkdir -p out/pacote/public/ilustra && cp public/ilustra/*.jpg out/pacote/public/ilustra/
