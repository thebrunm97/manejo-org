"""B7: carga no Piper (TTS) com N pedidos simultâneos, direto no container.

Não passa pelo WhatsApp. Uso: python3 -I piper_carga.py URL N [N ...]
Salva um mp3 de exemplo em /tmp/b7-out/amostra.mp3 (voz sintética, sem dado pessoal).
"""
import json
import os
import statistics
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

TEXTO = (
    "Pronto, registrei a colheita de cento e vinte quilos de tomate no talhão Gleba 1, "
    "com data de hoje. Se quiser, também posso anotar para onde foi a produção, "
    "se foi venda direta, feira ou entrega para a cooperativa. "
    "Lembre que esse registro entra no caderno de campo e aparece na rastreabilidade do lote."
)


def pedir(url):
    corpo = json.dumps({
        "model": "pt_BR-faber-medium",
        "input": TEXTO,
        "voice": "pt_BR-faber-medium",
        "response_format": "mp3",
    }).encode()
    req = urllib.request.Request(url, data=corpo, headers={"Content-Type": "application/json"})
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            dados = r.read()
            return time.monotonic() - t0, r.status, dados
    except Exception as e:  # noqa: BLE001
        return time.monotonic() - t0, repr(e), b""


def rodada(url, n):
    t0 = time.monotonic()
    with ThreadPoolExecutor(max_workers=n) as ex:
        res = list(ex.map(lambda _: pedir(url), range(n)))
    total = time.monotonic() - t0
    lat = sorted(r[0] for r in res)
    ok = [r for r in res if r[1] == 200]
    p95 = lat[max(0, int(round(0.95 * len(lat))) - 1)]
    print(f"N={n:>2}  ok={len(ok)}/{n}  mediana={statistics.median(lat):5.1f}s  "
          f"p95={p95:5.1f}s  max={lat[-1]:5.1f}s  parede={total:5.1f}s", flush=True)
    for r in res:
        if r[1] != 200:
            print("   erro:", r[1])
    return ok


def main():
    url, ns = sys.argv[1], [int(x) for x in sys.argv[2:]]
    for n in ns:
        ok = rodada(url, n)
        if ok and n == ns[0]:
            os.makedirs("/tmp/b7-out", exist_ok=True)
            with open("/tmp/b7-out/amostra.mp3", "wb") as f:
                f.write(ok[0][2])
        time.sleep(5)


if __name__ == "__main__":
    main()
