# marketing-videos

Reels e posts do ManejoORG feitos com código ([Remotion](https://www.remotion.dev)), sem filmagem e sem After Effects.
Cores e fonte seguem `pmo-frontend/DESIGN_SYSTEM.md` (`src/theme.ts`).

## Uso

```bash
npm install
npm run studio                    # preview interativo no navegador
npm run render                    # renderiza todas as versões → out/reel-<id>.mp4
npm run render -- transicao       # só uma versão
npm run still -- Reel-transicao out/capa.png --frame=60   # capa / post estático
```

Se o Remotion não conseguir baixar o Chrome, aponte para um Chromium local:
`REMOTION_BROWSER=/caminho/chrome-headless-shell npm run render`

## Som: narração, trilha e efeitos

Tudo é gerado offline por `scripts/gen_audio.py`, sem samples de terceiros:

- **Narração pt-BR**: [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), um TTS neural que roda local (vozes `pf_dora`, `pm_alex`, `pm_santa`)
- **Trilha**: sintetizada em código (pad, arpejo, baixo e bateria), com a entrada da batida alinhada às cenas
- **Efeitos**: whoosh, pop, teclado, envio, notificação, tick e chime

- **Voz em uso**: a feminina de Portugal, do modelo [kokoro_tts_eu_pt](https://huggingface.co/logus2k/kokoro_tts_eu_pt) (Apache-2.0). `scripts/voz_portugal.sh` grava as falas; depois use `--voice portugal`

A duração de cada cena sai do tamanho da fala (`src/generated/audio-meta.json`), e a trilha abaixa sozinha quando a voz entra.

```bash
pip install kokoro-onnx soundfile numpy
mkdir -p .models && cd .models
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
cd .. && npm run audio -- --voice pm_alex   # troca a voz e regenera todas as versões
```

Para usar uma música licenciada no lugar da trilha sintetizada, substitua `public/audio/<id>/music.mp3`.
O `render` já normaliza o volume para -14 LUFS, o padrão do Instagram.

## Logo

`src/components/Logo.tsx` tem a logo oficial redesenhada em vetor (`LogoIcon`, `LogoLockup`), com animação
de traço sendo desenhado (`draw`). A original fica em `public/brand/logo-original.jpg`.

## Versões por público

Um único template (`src/compositions/Reel.tsx`) e um arquivo de conteúdo (`src/variants.json`):

| id | público | gancho |
|---|---|---|
| `certificacao` | quer certificar / já é certificado | "Auditoria chegando e o caderno de campo ainda no papel?" |
| `transicao` | saindo do convencional | "Saindo do convencional e sem saber o que pode usar?" |
| `agroecologico` | agroecológico, sem foco em certificação | "Você lembra o que plantou em cada canteiro no ano passado?" |

Todas terminam com a mensagem principal: *"Seu manejo agroecológico, organizado pelo WhatsApp."*

Para criar uma versão nova: adicione uma entrada em `variants.json` (textos da tela em `props`,
fala em `narration`), rode `npm run audio -- --only <id>` e depois `npm run render -- <id>`.

## Tutoriais

Vídeos que ensinam a fazer cada registro (`src/compositions/Tutorial.tsx`). Cada um sai em dois estilos,
`foto` (usado no Brasil) e `desenho` (usado em Moçambique, com o id terminado em `-mz`).

- Textos da tela e da voz: `src/tutoriais.json`. As falas do bot repetem as mensagens reais do `pmo-bot-go`:
  se mudarem lá, mude aqui.
- Voz, trilha e tempos: `scripts/voz_portugal.sh` e `python3 scripts/gen_audio_tutorial.py --voice portugal --only plantio`. Sai um arquivo por frase; para usar
  a voz de uma pessoa, troque os `vo-N.mp3` e rode com `--manter-voz`, que reposiciona a animação.
- Vídeo: `npx remotion render src/index.ts Tutorial-plantio-foto out/plantio.mp4`
- As fotos de `public/horta` são da horta do dono do projeto, com autorização para divulgação.

## Chamadas

Doze modelos de tela de abertura em `src/compositions/Chamadas.tsx` (`Chamada-01-foto` a `Chamada-12-placa`).
Os modelos 2, 4, 5, 11 e 12 são animados e abrem reels completos (`src/compositions/ReelChamada.tsx`): `Reel-chamada-cartaz`,
`Reel-chamada-couve`, `Reel-chamada-caderno`, `Reel-chamada-placa` e `Reel-chamada-colheita`. Textos em `src/tutoriais.json`, legendas em `posts/04-chamadas.md`.
O modelo 11 (`Granulado.tsx`) é uma ilustração com sombra em pontinhos, toda desenhada por código.

## Uma função por vídeo

`src/compositions/Funcoes.tsx` guarda as cenas em papel e granulado, uma por função do aplicativo. Cada cena vira
um vídeo curto (`Reel-curta-<cena>`) ou abre um reel completo (`Reel-chamada-<cena>`). A avicultura tem versões para o Brasil e
para Moçambique (`-mz`). Legendas em `posts/05-avicultura.md` e `posts/06-funcoes.md`.

O passo a passo, a direção de arte e os scripts estão na skill [`criar-reels`](../.claude/skills/criar-reels/SKILL.md).
Numa máquina nova, comece por `scripts/ambiente.sh`.

## Estrutura

- `src/components/` — peças reaproveitáveis (texto cinético, mockup de celular/WhatsApp, logo)
- `src/compositions/` — um arquivo por vídeo
- `src/Root.tsx` — registra as composições

Licença: o Remotion é gratuito para indivíduos e empresas com até 3 pessoas; acima disso precisa de licença paga.
