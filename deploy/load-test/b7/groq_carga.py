"""B7: N transcrições simultâneas na Groq (whisper-large-v3-turbo), como o media_worker faz.

Não passa pelo WhatsApp. A chave vem de GROQ_API_KEY no ambiente e nunca é impressa.
Uso: GROQ_API_KEY=... python3 -I groq_carga.py ARQUIVO.mp3 N [N ...]
"""
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor

URL = "https://api.groq.com/openai/v1/audio/transcriptions"


def multipart(audio, nome):
    b = uuid.uuid4().hex
    partes = []
    for k, v in (("model", "whisper-large-v3-turbo"), ("language", "pt"), ("response_format", "json")):
        partes.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    partes.append(
        f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{nome}"\r\n'
        f"Content-Type: audio/mpeg\r\n\r\n".encode() + audio + b"\r\n")
    partes.append(f"--{b}--\r\n".encode())
    return b"".join(partes), f"multipart/form-data; boundary={b}"


def pedir(audio, chave):
    corpo, ctype = multipart(audio, "amostra.mp3")
    req = urllib.request.Request(URL, data=corpo, headers={
        "Authorization": f"Bearer {chave}", "Content-Type": ctype,
        "User-Agent": "b7-carga/1.0"})
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            txt = json.loads(r.read()).get("text", "")
            lim = {k: v for k, v in r.headers.items() if k.lower().startswith("x-ratelimit")}
            return time.monotonic() - t0, 200, txt, lim
    except urllib.error.HTTPError as e:
        return time.monotonic() - t0, e.code, e.read()[:200].decode(errors="replace"), {}
    except Exception as e:  # noqa: BLE001
        return time.monotonic() - t0, repr(e), "", {}


def main():
    chave = os.environ["GROQ_API_KEY"]
    audio = open(sys.argv[1], "rb").read()
    for n in [int(x) for x in sys.argv[2:]]:
        t0 = time.monotonic()
        with ThreadPoolExecutor(max_workers=n) as ex:
            res = list(ex.map(lambda _: pedir(audio, chave), range(n)))
        parede = time.monotonic() - t0
        lat = sorted(r[0] for r in res)
        ok = [r for r in res if r[1] == 200]
        p95 = lat[max(0, int(round(0.95 * len(lat))) - 1)]
        print(f"N={n:>2}  ok={len(ok)}/{n}  mediana={statistics.median(lat):5.2f}s  "
              f"p95={p95:5.2f}s  max={lat[-1]:5.2f}s  parede={parede:5.2f}s", flush=True)
        for r in res:
            if r[1] != 200:
                print("   erro:", r[1], r[2])
        if ok and n == 1:
            print("   transcrição:", ok[0][2][:160])
        if ok:
            print("   limites:", ok[-1][3])
        time.sleep(5)


if __name__ == "__main__":
    main()
