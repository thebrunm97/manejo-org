# Scripts de migração pra VPS

Ordem de execução (ver conversa/checklist completo nas fases 0–7):

| Script | Onde roda | Fase | O que faz |
|---|---|---|---|
| (Fase 0 — feita no compose/`.env.prod` direto, sem script) | local | 0 | Senha forte do RabbitMQ, portas em 127.0.0.1, limits de memória |
| `01-harden-host.sh` | VPS | 2 | Chave SSH, ufw, fail2ban, unattended-upgrades, usuário `deploy`, Docker |
| `02-deploy-fase4.sh` | VPS | 4 | Clona o repo, sobe a stack sem `evolution_data` (sem tráfego real) |
| `03-cutover-local.sh` | local | 5 | Derruba a stack local, empacota `evolution_data`, envia pra VPS via rsync |
| `04-cutover-vps.sh` | VPS | 5 | Recria os containers com os dados reais, acompanha reconexão do WhatsApp |
| `05-validate-fase6.sh` | VPS | 6 | Checklist de validação ponta a ponta |
| `06-deploy-ai-memory.sh` | VPS | — | Sobe o ai-memory (memória de longo prazo cross-agent) mesclado na mesma stack/Caddy. Independente das fases 0-6, roda quando quiser depois que a VPS já estiver de pé. |
| `auto-deploy.sh` | VPS (cron) | — | Deploy contínuo (DT-128): a cada 5 min busca o `origin/main` e, se CI e `go test` passarem, rebuilda só `pmo-bot-go`/`pmo-frontend`/Caddy afetados, com health check e rollback automático. Para repositório privado, aceita um PAT somente leitura (`Contents: Read`, `Actions: Read`) em `~/.local/state/pmo-auto-deploy/github_token` (`chmod 600`) ou `GH_TOKEN`. Avisa no Telegram após 3 falhas seguidas ao falar com o GitHub ou se o teste não rodar (minutos esgotados). Teste dos avisos: `bash deploy/scripts/tests/auto-deploy-avisos.sh`. Instalar uma vez com `--install-cron`. Log em `~/.local/state/pmo-auto-deploy/deploy.log`. |
| `07-backup-supabase-drive.sh` | VPS (cron) | — | Backup diário do banco do Supabase (plano Free não tem backup): `pg_dump` cifrado com GPG e enviado ao Google Drive via rclone, retenção de 30 dias, alerta no Telegram se falhar. `--install-cron` agenda às 03:17; `--test-restore` restaura o último backup num Postgres descartável. Configuração em [`deploy/backup/README.md`](../backup/README.md). |
| `08-vigia-containers.sh` | VPS (cron) | — | A cada minuto testa se `pmo-bot-go`, `evolution-go` e `caddy` respondem. Com 3 falhas seguidas reinicia o container (`docker restart`, sem recriar) e avisa no Telegram; no máximo 3 reinícios por incidente. Não age durante deploy nem em container parado. `--install-cron` agenda, `--remove-cron` desagenda, `--status` só testa. Antes de uma manutenção, desagende. Log em `~/.local/state/pmo-vigia/vigia.log`. |
| `09-autorizar-drive-backup.sh` | VPS (uma vez) | — | Autoriza o Google Drive para o backup, com credencial própria: pede ID e chave secreta (entrada oculta), mostra o link e testa o acesso antes de gravar. Passos em [`deploy/backup/README.md`](../backup/README.md). |

Todos exigem variáveis de ambiente específicas (`REPO_URL`, `VPS_HOST`, etc.) —
cada script lista as suas no cabeçalho e falha cedo se faltar alguma.

**Os scripts 03 e 04 (Fase 5, o corte) pedem confirmação manual antes de
qualquer ação destrutiva e não devem ser rodados sem você acompanhando ao
vivo** — é o único ponto da migração com risco real de precisar reconectar o
WhatsApp do zero (novo QR).

Pré-requisito comum a partir da Fase 2: acesso SSH funcionando à VPS.
