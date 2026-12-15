# Manutenção da VPS: pacotes, reinício e RabbitMQ

Plano escrito em 2026-12-15. Duas janelas separadas, para saber qual mudança
causou um eventual problema.

**Situação:** 50 pacotes a atualizar (Docker 29.8 → 29.10, containerd 2.3 → 2.4,
systemd), kernel 6.8.0-155 instalado e esperando reinício, RabbitMQ 3.13 sem suporte.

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

## Janela 2: RabbitMQ, Redis e Caddy

Só depois da janela 1 estável por alguns dias.

1. Confirmar na documentação do RabbitMQ o caminho de 3.13 até a 4.x escolhida.
2. Ensaiar em container descartável com uma cópia do volume e o `20-pmo.conf`.
3. Em produção, com a fila vazia (`list_queues`; hoje 0 mensagens, 1 fila clássica):
   `rabbitmqctl enable_feature_flag all`, parar o broker, copiar o volume, trocar a
   imagem no compose e recriar **só** o `rabbitmq`.
4. Reiniciar o Evolution e conferir a conexão e o consumidor da `pmo_bot_events`.
5. Atualizar Redis (8.10.5) e Caddy (2.11.9), um de cada vez.

Volta: imagem 3.13 com a cópia do volume. Um volume já aberto pela 4.x não deve
ser usado de novo pela 3.13.

A atualização do Evolution Go para a 0.7.3 é um trabalho à parte; ver
`docs/auditorias/2026-12-15-versoes-e-dependencias.md`.
