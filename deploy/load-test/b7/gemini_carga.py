"""B7: N chamadas simultâneas ao Gemini (mesmo modelo do bot), sem WhatsApp.

A chave vem de GEMINI_API_KEY no ambiente e nunca é impressa.
Uso: GEMINI_API_KEY=... python3 -I gemini_carga.py MODELO N [N ...]
"""
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

PROMPT = (
    "Você é o assistente de um caderno de campo de agricultura orgânica. "
    "Classifique a intenção da mensagem do produtor em uma de: CHAT, RAG, DATABASE, FINANCE, "
    "e extraia os campos relevantes em JSON com as chaves intent, cultura, quantidade_kg, talhao.\n\n"
    "Mensagem: Pronto, colhi cento e vinte quilos de tomate no talhão Gleba 1 hoje de manhã."
)


def pedir(modelo, chave):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent"
    corpo = json.dumps({"contents": [{"role": "user", "parts": [{"text": PROMPT}]}],
                        "generationConfig": {"responseMimeType": "application/json"}}).encode()
    req = urllib.request.Request(url, data=corpo, headers={
        "Content-Type": "application/json", "x-goog-api-key": chave})
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            d = json.loads(r.read())
            return time.monotonic() - t0, 200, d.get("usageMetadata", {})
    except urllib.error.HTTPError as e:
        return time.monotonic() - t0, e.code, e.read()[:200].decode(errors="replace")
    except Exception as e:  # noqa: BLE001
        return time.monotonic() - t0, repr(e), ""


def main():
    chave = os.environ["GEMINI_API_KEY"]
    modelo = sys.argv[1]
    for n in [int(x) for x in sys.argv[2:]]:
        t0 = time.monotonic()
        with ThreadPoolExecutor(max_workers=n) as ex:
            res = list(ex.map(lambda _: pedir(modelo, chave), range(n)))
        parede = time.monotonic() - t0
        lat = sorted(r[0] for r in res)
        ok = [r for r in res if r[1] == 200]
        p95 = lat[max(0, int(round(0.95 * len(lat))) - 1)]
        print(f"N={n:>2}  ok={len(ok)}/{n}  mediana={statistics.median(lat):5.2f}s  "
              f"p95={p95:5.2f}s  max={lat[-1]:5.2f}s  parede={parede:5.2f}s", flush=True)
        for r in res:
            if r[1] != 200:
                print("   erro:", r[1], r[2])
        time.sleep(5)


if __name__ == "__main__":
    main()
