---
name: criar-reels
description: Cria reels, vídeos curtos e artes de divulgação do ManejoORG (Instagram, TikTok, WhatsApp) no estilo papel com sombra granulada, com narração, conversa real do bot e versões para Brasil e Moçambique. Use quando pedirem vídeo, reel, chamada, post animado, tutorial em vídeo ou uma nova cena ilustrada, e para corrigir os que existem.
---

# Criar reels do ManejoORG

Os vídeos são código (Remotion) em `marketing-videos/`. Nada de banco de imagens nem de IA de imagem: a ilustração é SVG desenhado em React, a voz é sintetizada na própria máquina (Kokoro) e a trilha é sintetizada. Custo zero.

## Os dois formatos

| Formato | Duração | Id | Quando usar |
|---|---|---|---|
| **Curta** (`ReelCurto.tsx`) | ~10 s | `curta-<cena>` | Uma função, uma pergunta. Serve também para função que só existe no app (mapa, lucro, QR code). |
| **Completo** (`ReelChamada.tsx`) | ~25 s | `chamada-<cena>` | Mostra o uso: chamada, conversa no WhatsApp, assinatura. |

Os dois usam a mesma cena, definida em `src/compositions/Funcoes.tsx` (`CENAS`).

## Passo a passo

Trabalhe num worktree, nunca direto no diretório de produção.

1. **Confirme que a função existe.** Procure no `pmo-frontend/src/data/changelog.ts` e no código. Não prometa o que o app não faz.
2. **Copie as mensagens reais do bot** (ver "Fidelidade").
3. **Prepare a máquina** (uma vez): `scripts/ambiente.sh`, depois `. .ambiente/env.sh`. Com `--ouvir`, instala também o Whisper.
4. **Escreva o texto** em `src/tutoriais.json`: `tela` é o que aparece, `voz` é o que se fala.
5. **Gere a voz e os tempos:**
   `scripts/voz_portugal.sh && $PY scripts/gen_audio_tutorial.py --voice portugal --only chamada-ovos`
6. **Confira a pronúncia:** `$PY scripts/ouvir.py chamada-ovos`.
7. **Desenhe a cena:** um componente `Arte` e uma linha em `CENAS`. Reel completo novo: acrescente o id em `AvesId`/`ChamadaId`, em `ReelChamada.tsx`.
8. **Monte e confira parado:**
   ```bash
   npx tsc --noEmit -p .
   scripts/pacote.sh && scripts/fundos.sh ovos && scripts/pacote.sh
   QUADRO=110 scripts/prova.sh Chamada-cena-ovos
   scripts/prova.sh Reel-chamada-ovos 0 60 170 260 440 600 760
   ```
   **Abra `out/prova/folha.jpg` e olhe.** Corrija antes de renderizar.
9. **Renderize:** `scripts/entrega.sh chamada-ovos`. O arquivo sai em `out/enviar/`, já com o volume do Instagram. Leva de 1 minuto (curta) a 3 minutos (completo). Em lote, no máximo dois comandos ao mesmo tempo e em segundo plano: a máquina é a mesma da produção.
   Não rode `pacote.sh` durante uma renderização: ela lê `out/pacote`.
10. **Confira o resultado** em `out/prova/final-<id>.jpg` e escreva a legenda em `posts/`.

## Direção de arte

O que o dono do projeto aprovou, e o que ele recusou:

- **Papel amassado com fibras** no fundo e **sombra em pontinhos** (granulado) em todas as formas.
- **A marca é o único elemento no centro.** Título, apoio, legendas e site ficam alinhados à esquerda.
- **Margem única de 96 px** dos dois lados.
- **Preencha a tela.** Título em cima, ilustração grande embaixo, saindo pela borda. Vazio sem função foi criticado.
- **Cada cena tem a sua cor, o seu desenho e a sua composição.** Não repita a mesma cena trocando a cor.
- **Uma ideia visual por cena**, de preferência uma fusão: o regador que é despertador, os canteiros que são barras de gráfico, a marca dentro da nuvem.
- **Fonte:** Plus Jakarta Sans 800. Nada de letra de mão nem de plaquinha desenhada: pareceram amadoras.
- **Contraste:** `noite` sobre fundo claro, `creme` com apoio em `sol` sobre fundo escuro.
- **A foto, quando houver, tem que ser do assunto.** Alface não ilustra couve.

Área segura (1080 × 1920): nada importante acima de 220 px nem abaixo de 1510 px. O Instagram cobre com botões e legenda; ali só entra desenho.

## Peças prontas

- `Granulado.tsx`: paleta `COR`, `Forma` (cor chapada, sombra e luz granuladas), `Folha`, `Couve`, `Cenoura`, `Beterraba`, `Tomate`, `Galho`, `oval`, `contorno`.
- `Papel.tsx`: `Papel` (textura; baixe `fibra` para 0.15 onde houver texto), `Lapis`.
- `Funcoes.tsx`: `Rotulo`, `Tabuas`, `Broto`, `Tomateiro`, `Galinha` (com `Plumagem`), `Pintinho`, `Ovo`, `Balanca`, `Engradado`, `Capulana`.

```tsx
// `f` é o quadro. A cena entra com `salto` e continua viva (vento, balanço) até o fim.
const Colmeia: Arte = ({ f }) => (
  <g transform={`translate(0 ${(1 - salto(f, -10)) * 700})`}>
    <Forma d={oval(540, 1500, 300, 340)} cor="palha" escura="tronco" clara="creme" />
  </g>
);
// em CENAS:
"mel": { Arte: Colmeia, papel: "#ffd253", borda: "brasa", cor: noite, linhas: ["Colheu", "mel hoje?"], sub: ["Anote no WhatsApp."], size: 156 },
```

Cuidados:
- O quadro 0 é a capa: o título já aparece nele. Use `em` negativo.
- `sombra` e `luz` seguem a forma; para tábua e faixa, use `sombra="pe"` ou `"lado"`.
- O papel do fundo é parado e vira imagem (`scripts/fundos.sh`). Refazer o ruído a cada quadro deixa a renderização muito lenta.
- Legenda da conversa: até duas linhas (umas 34 letras); a terceira some atrás do celular.
- Título com até 13 letras por linha cabe em 134 px. Confira se não passa da margem direita.

## Movimento natural

- **Pense em como a coisa se mexe de verdade** antes de animar. Balançar tudo com `Math.sin` e `skewX` parece defeito: o dono do projeto recusou a minhoca que ia e voltava.
- **Quem anda vai em uma direção.** O exemplo é a `Minhoca`, em `Funcoes.tsx`: ela segue uma galeria fixa, o corpo encurta e engrossa, depois estica e afina, e a onda corre da cabeça para a cauda. Com `recuo = passo * ciclo / 2π`, a parte apoiada fica parada e nada volta.
- **Vento e balanço são lentos e pequenos:** 1 a 3 graus, `Math.sin(f / 15)` ou mais devagar.
- **Sombra em corpo que muda de forma:** desenhe a faixa da barriga com o próprio contorno. O degradê de `Forma` segue a caixa do desenho e muda de lugar a cada quadro.
- **Para conferir,** recorte 4 a 8 quadros de um ciclo e empilhe. O movimento tem que fazer sentido só olhando os quadros.

## Texto e voz

- Frases curtas, de conversa. Abra com uma pergunta do dia a dia: "Quantos ovos hoje?", "Vai chover na sua roça?".
- Um pedido por vídeo. Feche com "Seu caderno de campo, pelo WhatsApp." e `manejo.fyto.io`.
- **Voz: a feminina de Portugal** (`--voice portugal`), escolhida pelo dono do projeto para todos os vídeos, no Brasil e em Moçambique. `scripts/voz_portugal.sh` grava as falas novas num contêiner sem internet; leva uns 3 segundos por fala.
- Pronúncia da marca e do "QR code": tabela `FONEMAS`, em `scripts/voz_portugal.py`. Mudou a tabela? Apague os `.wav` afetados em `.ambiente/voz-portugal/falas/`.
- Voz brasileira, se pedirem: `--voice pm_santa --models $MODELOS`.
- Não achamos voz moçambicana liberada para uso comercial. A melhor opção para Moçambique continua sendo uma pessoa de lá gravar.
- O reconhecedor de `ouvir.py` estranha o sotaque ("cove" para "couve" é normal). Preocupe-se quando a frase inteira virar outra coisa.
- Pergunta de duas palavras embola ("Colheu hoje?"). Fale uma frase maior ("Colheu alguma coisa hoje?") e deixe a curta na tela.
- Escreva como se fala em `voz`: "Manejo Órg", "quiú érre code", "aplicativo" no lugar de "app".
- Se `ouvir.py` entender errado, mude a frase. "Se é corte ou postura" embolou; "se são de corte ou de postura" saiu limpo.
- Dá para usar a voz de uma pessoa: troque os `vo-N.mp3` e rode `gen_audio_tutorial.py --manter-voz`.

## Fidelidade

A conversa do vídeo tem que ser a que a pessoa vai ver:

- **Pede SIM:** plantio, manejo, colheita e **chegada de aves**. Use `pergunta`, `campos`, `salvar`. Rótulos em `pmo-bot-go/internal/guardrails/hitl.go`.
- **Entra direto:** ovos, vacina, pesagem, mortes e abate sem valor alto. Use `sucesso`, `consulta` e `lote`. O resumo do lote vem de `TextoAvicultura`, em `internal/mcp/tools_avicultura.go`.
- Confira a conta: aves = entraram − morreram − abatidas; ovos por dia = 7 dias ÷ 7.
- Se a mensagem mudar no bot, o vídeo precisa mudar.
- Insumo: a calda bordalesa só pode ser usada no orgânico com autorização da certificadora ou da OCS e com limite de cobre. Diga isso na legenda.
- Abate: mostre as aves vivas, nunca a cena.

## Brasil e Moçambique

Cada país tem o seu vídeo (id terminado em `-mz`, `idioma: "pt"`). Não basta trocar palavra: a cena também muda.

| Brasil | Moçambique |
|---|---|
| registre, registro | registe, registo |
| roça, sítio | machamba |
| pintinhos | pintos |
| salvar, "me diga" | guardar, "diga-me" |
| R$ | MT |

- Moçambique leva a faixa `Capulana` em cima e embaixo, e galinha landim (`LANDIM`).
- Não use em Moçambique: plano de manejo orgânico e faixas de solo, que são regras e dados brasileiros.
- Antes de divulgar, um moçambicano precisa assistir.

## Limites

- **Quem publica é o dono do projeto.** Entregue o arquivo e a legenda.
- Não dispare vídeo em massa no WhatsApp: o número pode ser banido.
- Sem nome, rosto, telefone ou conversa de produtor sem autorização.
- Foto do dono só entra no repositório com autorização para aquela foto, e sem os metadados (local e aparelho).
- Remotion é gratuito para indivíduos e empresas de até 3 pessoas. Acima disso, exige licença.
