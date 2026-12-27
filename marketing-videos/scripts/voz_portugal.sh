#!/bin/bash
# Voz feminina de Portugal (Kokoro treinado em pt-PT, licença Apache-2.0).
# Grava em .ambiente/voz-portugal/falas/ cada fala que ainda não existe, em um
# contêiner temporário e sem internet. Depois use --voice portugal nos gen_audio*.
#   scripts/voz_portugal.sh            todas as falas de src/tutoriais.json e do reel Transição
# A primeira vez baixa ~2 GB (6 GB instalados).
set -e
cd "$(dirname "$0")/.."; V="$PWD/.ambiente/voz-portugal"; mkdir -p "$V"/{pesos,falas,pacotes}
IMG=python:3.12-slim; EU="$(id -u):$(id -g)"
for f in d6a3e6d445b4721c8deb11618699f958bb1a17ae27dbd5aa36565286d155769f:tuga_kokoro.pth a2decde8e4396d813cf63a77d2df879c84a5db60c80df1449de469e2da904fda:tuga_voicepack.pt; do
  n="${f#*:}"
  [ -s "$V/pesos/$n" ] || curl -sSfL -o "$V/pesos/$n" "https://huggingface.co/logus2k/kokoro_tts_eu_pt/resolve/main/$n"
  echo "${f%%:*}  $V/pesos/$n" | sha256sum -c --quiet
done
if [ ! -d "$V/pacotes/tts_eu_pt" ]; then
  docker run --rm --cpus 2 --memory 4g -u "$EU" -e HOME=/tmp -v "$V/pacotes:/site" $IMG sh -ec '
    pip install -q --no-cache-dir --only-binary :all: --target /site torch --index-url https://download.pytorch.org/whl/cpu
    pip install -q --no-cache-dir --pre --prefer-binary --target /site --upgrade-strategy only-if-needed tts_eu_pt==0.1.1'
fi
docker run --rm --network none --cpus "${CPUS:-2}" --memory 3g -u "$EU" -e HOME=/tmp -e HF_HUB_OFFLINE=1 \
  -v "$V/pacotes:/site:ro" -v "$V/pesos:/pesos:ro" -v "$V/falas:/falas" -v "$PWD/src:/src:ro" -v "$PWD/scripts:/s:ro" \
  $IMG python -I /s/voz_portugal.py
