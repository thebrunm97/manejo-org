# Versões e dependências (2026-12-15)

Levantamento só de leitura: nada foi atualizado. Fontes: containers em produção,
`go list -m -u`, `npm audit`, registro do npm, endoflife.date e releases do GitHub.

## Plataforma

| Componente | Em uso | Estável | Situação |
|---|---|---|---|
| Evolution Go | 0.6.1, whatsmeow de 2026-10-27, Go 1.26.2 | 0.7.3 (2026-11-12), Go 1.26.12 | 🔴 atrasado; ver abaixo |
| RabbitMQ | 3.13.7 | 4.4.1 | 🔴 sem suporte desde 2024-09-30 |
| VPS (Ubuntu 24.04.5) | kernel 6.8.0-147, no ar desde 2026-10-16 | 6.8.0-155 já instalado | 🟠 reinício pendente; cerca de 50 pacotes a atualizar |
| Node | 20 no CI e na VPS; 22 no Dockerfile do frontend | 24 (LTS) | 🟠 o 20 está sem suporte desde 2026-04-30 |
| Alpine (bot e Evolution) | 3.19 | série mais nova | 🟠 série antiga; a data de fim de suporte não foi confirmada (consulta falhou) |
| Go (bot) | `go.mod` 1.25.0; binário de produção em 1.27.5 | 1.27.5 | 🟡 produção em dia; o 1.25 do `go.mod`, usado no CI, está sem suporte desde 2026-08-19 |
| Redis | 8.10.1 | 8.10.5 | 🟡 correções |
| Caddy | 2.11.4 | 2.11.9 | 🟡 correções |
| Python (VPS) | 3.12.3, do Ubuntu | 3.12 com suporte até 2028-10 | ✅ |
| Docker | 29.8.0 | há pacote novo no apt | ✅ |

Imagens sem versão fixa (`piper`, `clockwork`, `golang:alpine`): cada rebuild ou
pull pode trazer outra versão.

### Evolution Go

Vai além de trocar um número, porque o código é um fork com ajustes locais:

- Desde 2026-11-02 o WhatsApp recusa a versão de cliente da 0.7.2
  (`2.3000.1042386815`). A nossa, fixada no compose, é `2.3000.1050728964`, e a
  da 0.7.3 é `2.3000.1052556849`. Se a nossa passar a ser recusada, o bot cai.
- A 0.7.2 trocou o fork do whatsmeow pela biblioteca oficial; os nossos ajustes
  (logs em Debug, 401 no keepalive, busca de LID) precisam ser reavaliados.
- A 0.7.3 muda o formato das respostas de lista de bloqueio.
- O banco da sessão ganha colunas (schema v16). Fazer cópia de `evolution_data` antes.

## Bibliotecas Go do bot

16 dependências diretas têm versão nova. Maior distância: `google.golang.org/genai`
1.52.1 → 1.82.0. As demais são atualizações menores.

Não verificado: vulnerabilidades conhecidas (`govulncheck` não foi executado) e a
lista completa do Evolution (a consulta falhou por permissão no cache do Go).

## Bibliotecas do frontend

`npm audit`: 41 alertas (5 críticos, 23 altos). Só **10 estão no que vai para
produção** (1 crítico, 6 altos); o resto é ferramenta de build e teste.

| Pacote | Em uso | Corrigido a partir de |
|---|---|---|
| maplibre-gl (crítico, XSS) | 5.21.1 | 5.24.1 |
| axios | 1.13.2 | acima de 1.19.0 |
| react-router-dom / react-router | 7.12.0 | acima de 7.18.4 |
| zod | 4.3.5 | 4.6.6 |
| ws, form-data (indiretas) | — | via `npm audit fix` |

O alerta descreve a versão, não prova que o nosso uso é explorável. Os alertas de
RCE do react-router são do modo servidor/RSC, e aqui é uma SPA estática.

Saltos de versão principal (Vite 8, Vitest 5, TypeScript 7, ESLint 10, MapLibre 6,
Sentry 11) ficam para depois: exigem migração e não são urgentes.

## Ordem sugerida

1. Frontend: correções de segurança sem trocar versão principal.
2. Bot: `go.mod` em 1.27, Alpine atual, bibliotecas menores; Node 24 no CI e no Dockerfile.
3. VPS: pacotes e reinício, em horário combinado (alguns minutos fora do ar).
4. Evolution 0.7.3, com cópia da sessão e plano de volta.
5. RabbitMQ 4.4.2: no compose, com a fila ligada de verdade; ativação em `deploy/MANUTENCAO-VPS.md`.
   Redis e Caddy depois.
