#!/usr/bin/env python3
"""Gera toda a parte sonora dos reels, offline e sem samples de terceiros.

- Narração pt-BR com Kokoro (TTS neural local, modelo Apache-2.0)
- Trilha sintetizada (pad + arpejo + baixo + bateria) alinhada às cenas
- Efeitos sonoros sintetizados (whoosh, pop, cliques, ding...)
- src/generated/audio-meta.json com a duração de cada cena (em frames),
  calculada a partir do tamanho de cada fala: é a fonte de verdade do timing.

Uso:
  python3 scripts/gen_audio.py [--only transicao] [--voice pf_dora] [--speed 1.05]

Modelos (baixe uma vez para .models/):
  https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
  https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
"""
import argparse
import hashlib
import json
import math
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
AUDIO = ROOT / "public" / "audio"
GEN = ROOT / "src" / "generated"
SR = 44100
FPS = 30

# Textos de narração vêm de src/variants.json (um conjunto por público).
# "base" = duração mínima da cena em frames (a animação precisa desse tempo);
# "delay" = frame em que a fala começa dentro da cena.
# "minFrames" em variants.json alonga uma cena com muito texto para ler.
SCENES = [
    {"id": "hook", "base": 110, "delay": 6},
    {"id": "problem", "base": 80, "delay": 4},
    {"id": "chat", "base": 240, "delay": 10},
    {"id": "benefit", "base": 100, "delay": 4},
    {"id": "cta", "base": 110, "delay": 14},
]
TAIL = 10  # respiro depois de cada fala, em frames


def to_mp3(wav: np.ndarray, path: Path, sr: int = SR):
    tmp = path.with_suffix(".tmp.wav")
    sf.write(tmp, wav.astype(np.float32), sr)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(tmp), "-b:a", "160k", str(path)], check=True)
    tmp.unlink()


def norm(x, peak=0.9):
    m = np.max(np.abs(x)) or 1.0
    return x / m * peak


# --------------------------------------------------------------------------- voz
class Portugal:
    """Falas gravadas antes por scripts/voz_portugal.sh, com a mesma interface do Kokoro."""

    def create(self, texto, **_):
        arq = ROOT / ".ambiente/voz-portugal/falas" / f"{hashlib.sha256(texto.encode()).hexdigest()[:16]}.wav"
        if not arq.exists():
            raise SystemExit(f"Falta gravar: {texto!r}. Rode scripts/voz_portugal.sh")
        return sf.read(arq, dtype="float32")


def motor(voz: str, modelos):
    if voz == "portugal":
        return Portugal()
    from kokoro_onnx import Kokoro

    return Kokoro(f"{modelos}/kokoro-v1.0.int8.onnx", f"{modelos}/voices-v1.0.bin")


def gen_voice(k, narration: dict, outdir: Path, voice: str, speed: float, minimo: dict):
    out = {}
    for sc in SCENES:
        text = narration[sc["id"]]
        samples, sr = k.create(text, voice=voice, speed=speed, lang="pt-br")
        samples = np.asarray(samples, dtype=np.float32)
        # corta silêncio nas pontas
        idx = np.where(np.abs(samples) > 0.01)[0]
        samples = samples[max(idx[0] - 200, 0): idx[-1] + 2000]
        samples = norm(samples, 0.95)
        to_mp3(samples, outdir / f"vo-{sc['id']}.mp3", sr)
        frames = math.ceil(len(samples) / sr * FPS)
        dur = max(sc["base"], minimo.get(sc["id"], 0), sc["delay"] + frames + TAIL)
        out[sc["id"]] = {"voDelay": sc["delay"], "voFrames": frames, "duration": dur, "text": text}
        print(f"  vo-{sc['id']}: {frames / FPS:.2f}s → cena {dur} frames")
    return out


# --------------------------------------------------------------------------- síntese
def env_ad(n, a, d):
    t = np.arange(n) / SR
    return np.minimum(t / a, 1.0) * np.exp(-t * d)


def tone(freq, dur, harmonics=(1.0,), detune=0.0):
    t = np.arange(int(dur * SR)) / SR
    y = np.zeros_like(t)
    for h, amp in enumerate(harmonics, start=1):
        for dt in ((-detune, detune) if detune else (0.0,)):
            y += amp * np.sin(2 * np.pi * freq * h * (1 + dt) * t)
    return y


def noise(dur, seed=0):
    return np.random.default_rng(seed).uniform(-1, 1, int(dur * SR))


def smooth(x, k):
    return np.convolve(x, np.ones(k) / k, mode="same")


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def place(buf, clip, t):
    i = int(t * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(clip))
    buf[i:j] += clip[: j - i]


# --------------------------------------------------------------------------- trilha
def gen_music(scenes: dict, total_s: float, outdir: Path):
    bpm = 104
    beat = 60 / bpm
    n = int((total_s + 1.0) * SR)
    pad = np.zeros(n); arp = np.zeros(n); bass = np.zeros(n); drums = np.zeros(n)

    # C – G – Am – F (I–V–vi–IV), um acorde por compasso
    prog = [[60, 64, 67, 71], [55, 62, 67, 71], [57, 60, 64, 69], [53, 60, 65, 69]]
    roots = [36, 43, 45, 41]

    starts, acc = {}, 0
    for sc in SCENES:
        starts[sc["id"]] = acc / FPS
        acc += scenes[sc["id"]]["duration"]
    groove_in = starts["problem"]          # gancho só com pad
    break_s, break_e = starts["benefit"] - beat * 2, starts["benefit"]  # respiro antes do benefício
    cta = starts["cta"]

    bar = beat * 4
    nbars = int(total_s / bar) + 2
    for b in range(nbars):
        t0 = b * bar
        chord = prog[b % 4]
        # pad: acorde sustentado, levemente desafinado (chorus)
        for m in chord:
            y = tone(midi(m), bar + 0.6, harmonics=(1.0, 0.25, 0.1), detune=0.0035)
            e = np.minimum(np.arange(len(y)) / SR / 0.4, 1.0) * np.minimum((len(y) / SR - np.arange(len(y)) / SR) / 0.6, 1.0)
            place(pad, y * e * 0.05, t0)
        for k in range(8):  # colcheias
            tk = t0 + k * beat / 2
            if tk < groove_in - 0.01:
                continue
            note = chord[[0, 2, 1, 3, 2, 1, 3, 2][k]] + 12
            y = tone(midi(note), 0.5, harmonics=(1.0, 0.4, 0.15)) * env_ad(int(0.5 * SR), 0.003, 9)
            place(arp, y * 0.07, tk)
        for k in range(4):
            tk = t0 + k * beat
            if tk < groove_in - 0.01 or (break_s <= tk < break_e):
                continue
            y = tone(midi(roots[b % 4]), beat * 0.95, harmonics=(1.0, 0.3)) * env_ad(int(beat * 0.95 * SR), 0.01, 3.5)
            place(bass, y * 0.22, tk)
            # kick nos tempos 1 e 3, clap no 2 e 4, chimbal no contratempo
            if k in (0, 2):
                kt = np.arange(int(0.25 * SR)) / SR
                f = 45 + 85 * np.exp(-kt * 30)
                kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-kt * 14)
                place(drums, kick * 0.55, tk)
            else:
                cl = smooth(noise(0.18, seed=b * 4 + k), 3) - smooth(noise(0.18, seed=b * 4 + k), 40)
                place(drums, cl * env_ad(len(cl), 0.002, 22) * 0.22, tk)
            hh = np.diff(noise(0.06, seed=999 + b * 4 + k), prepend=0)
            place(drums, hh * env_ad(len(hh), 0.001, 70) * 0.06, tk + beat / 2)

    # riser antes do groove entrar
    rl = min(groove_in, 1.6)
    r = smooth(noise(rl, 7), 6) * np.linspace(0, 1, int(rl * SR)) ** 2
    place(drums, r * 0.12, groove_in - rl)

    # pad "respira" no ritmo (sidechain simples)
    t = np.arange(n) / SR
    pump = 1 - 0.35 * np.exp(-((t - groove_in) % beat) * 7) * (t >= groove_in)
    mix = pad * pump + arp + bass + drums
    # final: depois do CTA tira a bateria aos poucos
    fade_drums = np.clip(1 - (t - (cta + 1.5)) / 1.5, 0, 1)
    mix = pad * pump + arp + bass + drums * fade_drums
    mix = np.tanh(mix * 1.4) / 1.4  # cola o mix
    mix = mix[: int(total_s * SR)]
    # estéreo leve: arpejo um pouco para a direita
    left = mix - 0.25 * arp[: len(mix)]
    right = mix + 0.25 * arp[: len(mix)]
    st = norm(np.stack([left, right], axis=1), 0.85)
    tmp = outdir / "music.tmp.wav"
    sf.write(tmp, st.astype(np.float32), SR)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(tmp), "-b:a", "192k", str(outdir / "music.mp3")], check=True)
    tmp.unlink()


# --------------------------------------------------------------------------- efeitos
def gen_sfx():
    def save(name, y, peak=0.8):
        sf.write(AUDIO / f"sfx-{name}.wav", norm(y, peak).astype(np.float32), SR)

    # whoosh: ruído com envelope em sino e "filtro" que abre e fecha
    d = 0.45
    nz = noise(d, 1)
    lo, hi = smooth(nz, 60), smooth(nz, 8)
    w = np.sin(np.linspace(0, np.pi, len(nz))) ** 2
    save("whoosh", (lo * (1 - w) + hi * w) * w, 0.6)

    # pop: seno com queda de pitch
    t = np.arange(int(0.12 * SR)) / SR
    f = 220 + 700 * np.exp(-t * 40)
    save("pop", np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 35), 0.7)

    # clique de teclado
    c = np.diff(noise(0.02, 3), prepend=0) * env_ad(int(0.02 * SR), 0.0005, 250)
    save("click", c, 0.35)

    # enviar: chirp ascendente
    t = np.arange(int(0.18 * SR)) / SR
    f = 500 + 1400 * (t / t[-1]) ** 2
    save("send", np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * t / t[-1]) ** 1.5, 0.45)

    # receber / notificação: duas notas de sino
    def bell(fr, dur=0.9):
        y = tone(fr, dur, harmonics=(1.0, 0.0, 0.35, 0.0, 0.12))
        return y * env_ad(len(y), 0.002, 6)
    rec = np.zeros(int(1.1 * SR)); place(rec, bell(midi(81)), 0); place(rec, bell(midi(88)), 0.11)
    save("receive", rec, 0.5)

    # tick de checklist
    tk = tone(midi(84), 0.25, harmonics=(1.0, 0.3)) * env_ad(int(0.25 * SR), 0.002, 18)
    save("tick", tk, 0.45)

    # chime final: arpejo maior
    ch = np.zeros(int(2.2 * SR))
    for i, m in enumerate([72, 76, 79, 84]):
        place(ch, bell(midi(m), 1.6), i * 0.07)
    save("chime", ch, 0.55)

    # traço riscando (caderno)
    sc = smooth(noise(0.35, 11), 4) * np.sin(np.linspace(0, np.pi, int(0.35 * SR)))
    save("scratch", sc, 0.4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default=str(ROOT / ".models"))
    ap.add_argument("--voice", default="pf_dora", help="portugal | pm_santa | pm_alex | pf_dora")
    ap.add_argument("--speed", type=float, default=1.05)
    ap.add_argument("--only", nargs="*", help="ids de variantes (padrão: todas)")
    a = ap.parse_args()

    k = motor(a.voice, a.models)
    cfg = json.loads((ROOT / "src" / "variants.json").read_text())
    meta_path = GEN / "audio-meta.json"
    GEN.mkdir(parents=True, exist_ok=True)
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {"fps": FPS, "variants": {}}

    for vid, v in cfg["variants"].items():
        if a.only and vid not in a.only:
            continue
        outdir = AUDIO / vid
        outdir.mkdir(parents=True, exist_ok=True)
        narration = {**cfg["common"]["narration"], **v["narration"]}
        print(f"[{vid}] narração…")
        scenes = gen_voice(k, narration, outdir, a.voice, a.speed, v.get("minFrames", {}))
        total = sum(s["duration"] for s in scenes.values())
        print(f"[{vid}] trilha ({total / FPS:.1f}s)…")
        gen_music(scenes, total / FPS, outdir)
        meta["variants"][vid] = {"voice": a.voice, "totalFrames": total, "scenes": scenes}

    print("Efeitos…")
    gen_sfx()
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    print("OK →", meta_path)


if __name__ == "__main__":
    main()
