# Manutenção da VPS: pacotes, reinício e RabbitMQ

Plano escrito em 2026-12-15. Duas janelas separadas, para saber qual mudança
causou um eventual problema.

**Situação:** janela 1 feita em 2026-12-15 (52 pacotes, kernel 6.8.0-155, reinício às
20:03 UTC, tudo validado). RabbitMQ 4.4.2 ativado em 2026-12-16. Falta atualizar o Redis e o Caddy.

## O que já foi conferido

- Docker, cron, ufw e fail2ban sobem no boot. O SSH sobe pelo `ssh.socket`.
- Todos os containers têm `restart: always` ou `unless-stopped`.
- A sessão do WhatsApp fica no disco (`evolution_data`, 6 MB) e sobrevive ao reinício.
- No boot o Docker ignora o `depends_on`. O bot aborta se o Redis não estiver
  pronto e o Docker o sobe de novo. O Evolution pode subir antes do RabbitMQ;
  por isso a validação confere a conexão entre os dois.
- O Claude roda nesta VPS: a sessão cai no reinício e volta pelos serviços
  `claude-rc` e `agent-watchdog`. Se não voltar, o acesso é por SSH.

## Janela 1: pacotes e reinício

O bot fica fora do ar duas vezes, alguns minutos em cada: quando o Docker é
atualizado e no reinício. O WhatsApp guarda as mensagens recebidas enquanto isso.

Antes:

1. Não haver PR sendo mesclado nem deploy em andamento.
2. Snapshot da VPS no painel da Hostinger. Se já existir um, o novo o substitui.
3. Cópia da sessão, com o Evolution parado para o SQLite ficar consistente:

   ```bash
   cd ~/manejo-org-app-clean && mkdir -p -m 700 ~/backups
   docker stop pmo-prod-stack-evolution-go-1
   (umask 077; sudo tar -czf - evolution_data > ~/backups/evolution_data-$(date +%F).tgz)
   docker start pmo-prod-stack-evolution-go-1
   tar -tzf ~/backups/evolution_data-$(date +%F).tgz
   ```

Execução:

```bash
sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a \
  apt-get -y -o Dpkg::Options::=--force-confold upgrade
# validar (abaixo); só reiniciar se estiver tudo certo
sudo systemctl reboot
```

Validação, depois dos pacotes e de novo depois do reinício:

```bash
uname -r                                        # após o reinício: 6.8.0-155-generic
docker ps                                       # 9 containers no ar
~/manejo-org-app-clean/deploy/scripts/08-vigia-containers.sh --status
curl -fsS https://bot.fyto.io/health
curl -fsSI https://manejo.fyto.io | head -1
docker logs --since 10m pmo-prod-stack-evolution-go-1 2>&1 | grep -i "Connected to Whatsapp"
docker exec pmo-prod-stack-rabbitmq-1 rabbitmqctl -q list_connections user peer_host state
sudo ufw status | head -3
```

Por fim, mandar uma mensagem real ao bot e receber a resposta.

Se der errado:

| Sintoma | O que fazer |
|---|---|
| Evolution sem conexão com o RabbitMQ | `docker restart pmo-prod-stack-evolution-go-1` |
| WhatsApp não reconecta | o mesmo restart; se o log mostrar `Found 0 connected instances`, `POST /instance/reconnect` |
| Sessão corrompida | parar o Evolution, restaurar `evolution_data` da cópia, iniciar |
| VPS não volta | console da Hostinger; em último caso, restaurar o snapshot |

Restaurar o snapshot volta a VPS inteira no tempo. Os dados dos produtores ficam
no Supabase e não são afetados.

## Ativação do RabbitMQ 4.4 (feita em 2026-12-16)

Testada com mensagens reais em 2026-12-18. Mensagem enviada com o bot parado às 09:56:58;
webhook desistiu às 09:59:28; bot religado às 10:01:10; resposta às 10:02:07, uma só. Os
comandos abaixo ficam como referência, por exemplo para trocar a senha de novo (nesse
caso, com o volume já criado, é preciso também `rabbitmqctl change_password`).

A partir daqui a Evolution entrega cada mensagem recebida por dois caminhos: o webhook
e a fila `message`. Bot fora do ar: a fila guarda as mensagens, e o bot processa na volta
as do mesmo dia com até 6 h. Broker fora do ar: o webhook continua entregando. O bot
descarta a duplicata.

O volume é novo (`rabbitmq4_data`): a fila antiga nunca recebeu mensagem, não há o que
migrar. Volume novo cria o usuário de novo, então a senha é trocada junto.

Depois do merge e do deploy automático do bot. O WhatsApp cai por alguns segundos:

```bash
cd ~/manejo-org-app-clean
C="docker compose --env-file .env.prod -f docker-compose.prod.yml"
$PWD/deploy/scripts/08-vigia-containers.sh --remove-cron

# Senha nova, sem mostrar na tela. Hexadecimal: ela entra numa URL.
(umask 077; cp .env.prod ~/backups/env.prod-$(date +%F))
NOVA=$(openssl rand -hex 24) perl -pi -e 's/^RABBITMQ_PASSWORD=.*/RABBITMQ_PASSWORD=$ENV{NOVA}/' .env.prod

$C up -d --no-deps rabbitmq             # esperar ficar (healthy), ~1 min
$C up -d --no-deps evolution-go
$C up -d --no-deps pmo-bot-go

$PWD/deploy/scripts/08-vigia-containers.sh --install-cron
```

Validação:

```bash
docker exec pmo-prod-stack-rabbitmq-1 rabbitmqctl -q list_queues name messages consumers  # message 0 1
docker exec pmo-prod-stack-rabbitmq-1 rabbitmqctl -q list_operator_policies               # limites
docker logs --since 10m pmo-prod-stack-evolution-go-1 2>&1 | grep -i "Connected to Whatsapp"
```

Mandar uma mensagem real: o log do bot mostra a chegada por um canal e, logo depois,
`[DEDUP]` pelo outro. Para provar a fila: parar o bot, mandar uma mensagem, esperar
3 minutos (o webhook desiste depois de ~2) e ligar o bot. A resposta tem de chegar.

Se der errado: `docker stop pmo-prod-stack-rabbitmq-1`. Bot e Evolution seguem só com o
webhook, como era antes. Depois de alguns dias estável, remover o volume antigo:
`docker volume rm pmo-prod-stack_rabbitmq_data`.

## Janela 2: Redis e Caddy

Atualizar Redis (8.10.5) e Caddy (2.11.9), um de cada vez.

A atualização do Evolution Go para a 0.7.3 é um trabalho à parte; ver
`docs/auditorias/2026-12-15-versoes-e-dependencias.md`.
