#!/bin/bash
# Renderiza, acerta o volume (-14 LUFS, padrão do Instagram) e comprime para o celular.
#   scripts/entrega.sh chamada-ovos curta-mapa  Tutorial-plantio-mz-desenho
# Sai out/enviar/<id>.mp4 e uma folha de conferência em out/prova/final-<id>.jpg.
cd "$(dirname "$0")/.."; [ -f .ambiente/env.sh ] && . .ambiente/env.sh
mkdir -p out/enviar out/prova
for c in "$@"; do
  nice -n 15 npx remotion render "${PACOTE:-out/pacote}" "$(case $c in Tutorial-*) echo "$c";; *) echo "Reel-$c";; esac)" "out/bruto-$c.mp4" --concurrency="${ABAS:-2}" --log=error || { echo "FALHOU $c"; continue; }
  nice -n 15 ffmpeg -v error -y -i "out/bruto-$c.mp4" -c:v libx264 -preset medium -crf 24 -pix_fmt yuv420p -af loudnorm=I=-14:TP=-1.5:LRA=11 -ar 48000 -c:a aac -b:a 192k -movflags +faststart "out/enviar/$c.mp4"
  ffmpeg -v error -y -i "out/enviar/$c.mp4" -vf "fps=1.2,scale=170:-2,tile=16x2:padding=6:color=white" -frames:v 1 -q:v 3 "out/prova/final-$c.jpg"
  echo "$c $(ffmpeg -hide_banner -nostats -i "out/enviar/$c.mp4" -vn -af ebur128 -f null - 2>&1 | grep -E 'I:' | tail -1) $(stat -c %s "out/enviar/$c.mp4") bytes"
done
