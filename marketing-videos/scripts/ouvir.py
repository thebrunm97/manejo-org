"""Transcreve a narração, para achar palavra que a voz sintética pronuncia errado.

Uso: $PY scripts/ouvir.py chamada-ovos curta-mapa   (antes: scripts/ambiente.sh --ouvir)
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

modelo = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=2)
for video in sys.argv[1:]:
    print("==", video)
    pasta = Path(__file__).parent.parent / f"public/audio/tutorial-{video}"
    for arq in sorted(pasta.glob("vo-*.mp3"), key=lambda p: int(p.stem[3:])):
        cru = subprocess.run(["ffmpeg", "-v", "error", "-i", str(arq), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"], capture_output=True, check=True).stdout
        trechos, _ = modelo.transcribe(np.frombuffer(cru, np.float32), language="pt", beam_size=1)
        print(f"  {arq.name}: {''.join(t.text for t in trechos).strip()}", flush=True)
