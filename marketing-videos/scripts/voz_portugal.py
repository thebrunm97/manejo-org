"""Roda dentro do contêiner de voz_portugal.sh: grava as falas que faltam."""
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, "/site")
import numpy as np
import soundfile as sf
from loguru import logger

logger.remove()
from tts_eu_pt import TTS, g2p

# Em Lisboa "manejo" soa "manâjo"; aqui a marca fica com "ê". E "QR code" fica em inglês.
FONEMAS = {"mɐˈnɐʒu ˈɔɾɡ": "maˈneʒu ˈɔɾɡi", "mɐˈnɐʒu": "mɐˈneʒu", "ˈɛʁɨ ˈkɔdɨ": "ˈɛʁɨ ˈkowd"}


def fonemas(texto, original=g2p.phonemize):
    r = original(texto)
    for de, para in FONEMAS.items():
        r = r.replace(de, para)
    return r


g2p.phonemize = fonemas
falas = [f["voz"] for t in json.loads(Path("/src/tutoriais.json").read_text()).values() for c in t["cenas"] for f in c]
v = json.loads(Path("/src/variants.json").read_text())
falas += list({**v["common"]["narration"], **v["variants"]["transicao"]["narration"]}.values())
voz = None
for texto in dict.fromkeys(falas):
    # mudou um ajuste de fonema? apague o .wav da fala para gravar de novo
    arq = Path("/falas") / f"{hashlib.sha256(texto.encode()).hexdigest()[:16]}.wav"
    if arq.exists():
        continue
    voz = voz or TTS(model_path="/pesos/tuga_kokoro.pth", voicepack_path="/pesos/tuga_voicepack.pt")
    sf.write(arq, np.asarray(voz.say(texto), np.float32), 24000)
    print(arq.stem, "|", texto, "|", fonemas(texto), flush=True)
