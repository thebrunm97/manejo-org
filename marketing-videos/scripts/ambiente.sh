#!/bin/bash
# Prepara, sem root, tudo que falta numa máquina limpa: bibliotecas do Chrome,
# ffmpeg, a voz Kokoro e (com --ouvir) o Whisper para conferir a narração.
# Fica em .ambiente/ (fora do git). Pode rodar de novo: só baixa o que faltar.
set -e
cd "$(dirname "$0")/.."; A="$PWD/.ambiente"; mkdir -p "$A"/{debs,raiz,fc-cache,bin,modelos}
[ -d node_modules ] || npm ci --no-audit --no-fund
if [ ! -f "$A/raiz/usr/lib/x86_64-linux-gnu/libnss3.so" ]; then
  (cd "$A/debs" && apt-get download libnss3 libnspr4 fonts-dejavu-core fontconfig-config >/dev/null)
  for d in "$A"/debs/*.deb; do dpkg-deb -x "$d" "$A/raiz"; done
fi
cat > "$A/fonts.conf" <<F
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig><dir>$A/raiz/usr/share/fonts</dir><cachedir>$A/fc-cache</cachedir></fontconfig>
F
if [ ! -x "$A/venv/bin/python" ]; then
  python3 -m venv --without-pip "$A/venv"
  curl -sSfL -o "$A/pip.pyz" https://bootstrap.pypa.io/pip/pip.pyz
fi
"$A/venv/bin/python" -c "import kokoro_onnx, soundfile, imageio_ffmpeg" 2>/dev/null ||
  "$A/venv/bin/python" "$A/pip.pyz" install -q kokoro-onnx==0.7.0 soundfile==0.14.0 numpy imageio-ffmpeg
ln -sfn "$("$A/venv/bin/python" -c 'import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())')" "$A/bin/ffmpeg"
for m in kokoro-v1.0.int8.onnx voices-v1.0.bin; do
  [ -s "$A/modelos/$m" ] || { curl -sSfL -o "$A/modelos/$m.parte" "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$m"; mv "$A/modelos/$m.parte" "$A/modelos/$m"; }
done
if [ "$1" = "--ouvir" ]; then "$A/venv/bin/python" "$A/pip.pyz" install -q faster-whisper; fi
cat > "$A/env.sh" <<E
export LD_LIBRARY_PATH="$A/raiz/usr/lib/x86_64-linux-gnu" FONTCONFIG_FILE="$A/fonts.conf" PATH="$A/bin:\$PATH" PY="$A/venv/bin/python" MODELOS="$A/modelos"
E
echo "Pronto. Use: . .ambiente/env.sh"
