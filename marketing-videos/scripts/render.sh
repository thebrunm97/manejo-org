#!/usr/bin/env bash
# Renderiza um ou mais reels e normaliza o áudio para -14 LUFS (padrão do Instagram).
# Uso: scripts/render.sh [certificacao transicao agroecologico]   (sem argumentos = todos)
set -euo pipefail
cd "$(dirname "$0")/.."
ids=("$@")
if [ ${#ids[@]} -eq 0 ]; then
  ids=($(node -e 'console.log(Object.keys(require("./src/variants.json").variants).join(" "))'))
fi
mkdir -p out
for id in "${ids[@]}"; do
  npx remotion render src/index.ts "Reel-$id" "out/.raw-$id.mp4"
  ffmpeg -loglevel error -y -i "out/.raw-$id.mp4" -c:v copy \
    -af loudnorm=I=-14:TP=-1.5:LRA=11 -c:a aac -b:a 192k -ar 48000 "out/reel-$id.mp4"
  rm "out/.raw-$id.mp4"
  echo "✓ out/reel-$id.mp4"
done
