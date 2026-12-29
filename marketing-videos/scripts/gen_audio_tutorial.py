#!/usr/bin/env python3
"""Voz e trilha dos tutoriais (src/tutoriais.json), no mesmo motor do gen_audio.py.

Uma gravação por frase (public/audio/tutorial-<id>/vo-N.mp3): para usar a voz de
uma pessoa, troque os arquivos e rode com --manter-voz, que só refaz os tempos.

Uso: python3 scripts/gen_audio_tutorial.py [--only plantio] [--manter-voz]
"""
import argparse
import json
import math
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

import gen_audio as g

# Em frames, por cena: espera antes da primeira fala e respiro depois da última.
ANTES = [8, 14, 34, 34, 22]
DEPOIS = [12, 26, 14, 30, 48]
MINIMO = [0, 0, 135, 0, 0]  # a mensagem do bot precisa de tempo para ser lida
ENTRE = 10
# gen_music usa os nomes das cenas do reel antigo para saber onde a música cresce
CENAS_MUSICA = ["hook", "problem", "chat", "benefit", "cta"]


def segundos(p: Path) -> float:
    r = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(p), "-f", "f32le", "-ac", "1", "-ar", "44100", "-"], capture_output=True, check=True)
    return len(r.stdout) / 4 / 44100


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default=str(g.ROOT / ".models"))
    ap.add_argument("--voice", default="pf_dora")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--manter-voz", action="store_true")
    a = ap.parse_args()
    if not a.manter_voz:
        k = g.motor(a.voice, a.models)
    destino = g.GEN / "tutorial-meta.json"
    meta = json.loads(destino.read_text()) if destino.exists() else {}
    for vid, t in json.loads((g.ROOT / "src/tutoriais.json").read_text()).items():
        if a.only and vid not in a.only:
            continue
        pasta = g.AUDIO / f"tutorial-{vid}"
        pasta.mkdir(parents=True, exist_ok=True)
        cenas, n, agora = [], 0, 0
        # curta: só abertura e assinatura; educa: cenas educativas curtas em sequência
        curta = len(t["cenas"]) == 2
        educa = vid.startswith("educa-")
        for i, falas in enumerate(t["cenas"]):
            if educa:
                antes = t.get("antes0", 4) if i == 0 else t.get("antes", 10)
            else:
                antes = t.get("antes0", ANTES[0]) if i == 0 else 16 if curta else ANTES[i]
            x, lista = agora + antes, []
            for fala in falas:
                arq = pasta / f"vo-{n}.mp3"
                if not a.manter_voz:
                    s, sr = k.create(fala["voz"], voice=a.voice, speed=1.0, lang=t["idioma"])
                    s = np.asarray(s, dtype=np.float32)
                    idx = np.where(np.abs(s) > 0.01)[0]
                    g.to_mp3(g.norm(s[max(idx[0] - 200, 0): idx[-1] + 2000], 0.95), arq, sr)
                dur = math.ceil(segundos(arq) * g.FPS)
                lista.append({"arquivo": f"audio/tutorial-{vid}/vo-{n}.mp3", "tela": fala["tela"], "de": x, "dur": dur})
                x += dur + ENTRE
                n += 1
            if educa:
                depois = t.get("depoisFim", 34) if i == len(t["cenas"]) - 1 else t.get("depois", 14)
                minimo = 0
            else:
                depois = t.get("depois0", DEPOIS[0]) if i == 0 else 44 if curta else DEPOIS[i]
                minimo = MINIMO[i]
            fim = max(x - ENTRE + depois, agora + minimo)
            cenas.append({"de": agora, "dur": fim - agora, "falas": lista})
            agora = fim
        # a batida entra no meio da abertura curta; o respiro cai antes da assinatura
        a0 = cenas[0]["dur"]
        if curta:
            partes = [a0 // 2, a0 - a0 // 2, 0, 0, cenas[-1]["dur"]]
        elif educa:
            durs = [c["dur"] for c in cenas]
            partes = [durs[0], durs[1], sum(durs[2:-2]), durs[-2], durs[-1]]
        else:
            partes = [c["dur"] for c in cenas]
        g.gen_music({c: {"duration": partes[i]} for i, c in enumerate(CENAS_MUSICA)}, agora / g.FPS, pasta)
        meta[vid] = {"total": agora, "cenas": cenas}
        print(vid, round(agora / g.FPS, 1), "s", [round(c["dur"] / g.FPS, 1) for c in cenas])
    destino.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
