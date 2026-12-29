#!/bin/bash
# Folha de quadros reduzidos para conferir antes de renderizar o vídeo inteiro.
#   scripts/prova.sh Reel-chamada-ovos 0 60 130 260     vários quadros de uma composição
#   QUADRO=110 scripts/prova.sh Chamada-cena-ovos Chamada-cena-mapa     um quadro de várias
# Opções: ESCALA (0.35), COL (6). Resultado: out/prova/folha.jpg (ou SAIDA=nome).
cd "$(dirname "$0")/.."; [ -f .ambiente/env.sh ] && . .ambiente/env.sh
mkdir -p out/prova; pares=()
if [ -n "$QUADRO" ]; then for c in "$@"; do pares+=("$c $QUADRO"); done
else c=$1; shift; for q in "$@"; do pares+=("$c $q"); done; fi
printf '%s\n' "${pares[@]}" | xargs -P 4 -L1 sh -c 'nice -n 10 npx remotion still "${PACOTE:-out/pacote}" "$0" "out/prova/q-$0-$1.png" --frame="$1" --scale='"${ESCALA:-0.35}"' --log=error'
col=${COL:-6}; n=${#pares[@]}; [ "$n" -lt "$col" ] && col=$n
for p in "${pares[@]}"; do set -- $p; cat "out/prova/q-$1-$2.png"; done |
  ffmpeg -v error -y -f image2pipe -c:v png -i - -vf "tile=${col}x$(((n + col - 1) / col)):padding=12:color=white" -frames:v 1 -q:v 2 "out/prova/${SAIDA:-folha}.jpg"
