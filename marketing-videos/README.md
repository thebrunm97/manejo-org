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
