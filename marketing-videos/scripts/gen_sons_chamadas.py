#!/usr/bin/env python3
"""Sons das chamadas animadas: batida da estaca na terra e lápis no papel.

A voz e os tempos saem de gen_audio_tutorial.py --only chamada-cartaz (e as outras).
Uso: python3 scripts/gen_sons_chamadas.py
"""
import numpy as np
import soundfile as sf

from gen_audio import AUDIO, SR, noise, norm, smooth


def sons():
    # batida da estaca na terra: grave curto + terra
    t = np.arange(int(0.4 * SR)) / SR
    f = 48 + 90 * np.exp(-t * 28)
    grave = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 13)
    terra = smooth(noise(0.4, 5), 14) * np.exp(-t * 20)
    sf.write(AUDIO / "sfx-batida.wav", norm(grave + terra * 0.9, 0.85).astype(np.float32), SR)
    # lápis no papel: ruído fino, em traços
    t = np.arange(int(1.0 * SR)) / SR
    fino = noise(1.0, 21) - smooth(noise(1.0, 21), 9)
    tracos = 0.35 + 0.65 * np.abs(np.sin(2 * np.pi * 4.3 * t + 0.8 * np.sin(2 * np.pi * 1.7 * t)))
    ponta = np.minimum(1, np.minimum(t / 0.03, (1 - t) / 0.08))
    sf.write(AUDIO / "sfx-lapis.wav", norm(fino * tracos * ponta, 0.35).astype(np.float32), SR)


if __name__ == "__main__":
    sons()
