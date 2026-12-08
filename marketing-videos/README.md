# marketing-videos

Reels e posts do ManejoORG feitos com código ([Remotion](https://www.remotion.dev)), sem filmagem e sem After Effects.
Cores e fonte seguem `pmo-frontend/DESIGN_SYSTEM.md` (`src/theme.ts`).

## Uso

```bash
npm install
npm run studio          # preview interativo no navegador, com edição das props
npm run render:reel01   # → out/reel-01-caderno-whatsapp.mp4 (1080×1920, 30fps)
npm run still:reel01    # → out/reel-01-capa.png (capa / post estático)
```

Se o Remotion não conseguir baixar o Chrome, aponte para um Chromium local:
`REMOTION_BROWSER=/caminho/chrome-headless-shell npm run render:reel01`

## Som: narração, trilha e efeitos

Tudo é gerado offline por `scripts/gen_audio.py`, sem samples de terceiros:

- **Narração pt-BR**: [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), um TTS neural que roda local (vozes `pf_dora`, `pm_alex`, `pm_santa`)
- **Trilha**: sintetizada em código (pad, arpejo, baixo e bateria), com a entrada da batida alinhada às cenas
- **Efeitos**: whoosh, pop, teclado, envio, notificação, tick e chime

A duração de cada cena sai do tamanho da fala (`src/generated/reel01-audio.json`), e a trilha abaixa sozinha quando a voz entra.

```bash
pip install kokoro-onnx soundfile numpy
mkdir -p .models && cd .models
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
cd .. && npm run audio -- --voice pm_alex   # troca a voz e regenera tudo
```

Para usar uma música licenciada no lugar da trilha sintetizada, substitua `public/audio/music-reel01.mp3`.
O `render:reel01` já normaliza o volume para -14 LUFS, o padrão do Instagram.

## Logo

`src/components/Logo.tsx` tem a logo oficial redesenhada em vetor (`LogoIcon`, `LogoLockup`), com animação
de traço sendo desenhado (`draw`). A original fica em `public/brand/logo-original.jpg`.

## Variações sem mexer no código

Todos os textos do Reel01 são props (`reel01Default` em `src/compositions/Reel01.tsx`):

```bash
npx remotion render src/index.ts Reel01 out/variacao.mp4 --props='{"hook":"Ainda anota tudo no caderninho?", ...}'
```

## Estrutura

- `src/components/` — peças reaproveitáveis (texto cinético, mockup de celular/WhatsApp, logo)
- `src/compositions/` — um arquivo por vídeo
- `src/Root.tsx` — registra as composições

Licença: o Remotion é gratuito para indivíduos e empresas com até 3 pessoas; acima disso precisa de licença paga.
