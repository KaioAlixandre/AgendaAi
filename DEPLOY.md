# Deploy do Filux na VPS

O Filux roda em Docker e usa o Caddy que já atende a VPS (container `staydesk-web-1`, rede `staydesk_edge`). Nenhuma porta nova é aberta.

| Serviço | Função |
|---|---|
| `filux-db` | MySQL 8.4, sem acesso de fora |
| `filux-migrate` | aplica as migrações a cada subida e termina |
| `filux-api` | API, tempo real e envio de mensagens |
| `filux-web` | arquivos do site |
| `filux-backup` | backup diário em `./backups` (guarda 14 dias) |

## 1. DNS (Cloudflare)

- Crie o registro que falta: `A`, nome `www`, conteúdo `216.22.5.245`.
- Deixe `filux.com.br`, `api` e `www` como **DNS only** (nuvem cinza) até o passo 5, para o Caddy conseguir emitir os certificados.

## 2. Código e `.env`

Na VPS:

```bash
cd /root
git clone https://github.com/KaioAlixandre/AgendaAi.git Filux
cd Filux
cp .env.production.example .env
chmod 600 .env
nano .env
```

- `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `JWT_SECRET` e `ENCRYPTION_KEY`: gere um valor para cada com `openssl rand -hex 32`. Não use os de desenvolvimento.
- `SENDAPI_*`, `CLOUDINARY_*` e `MP_*`: copie do `apps/api/.env` do seu computador.
- Guarde uma cópia da `ENCRYPTION_KEY` fora da VPS.

## 3. Subir

Confira se a rede do Caddy existe e suba:

```bash
docker network inspect staydesk_edge --format '{{.Name}}'
docker compose up -d --build
docker compose ps -a
```

O esperado é `filux-api` e `filux-db` como `healthy` e `filux-migrate` como `Exited (0)`.

Não rode o seed em produção: ele cria usuários com a senha `123456`. A primeira barbearia é cadastrada pelo próprio site.

## 4. Caddy

```bash
cp deploy/filux.caddy /root/Hospeda/deploy/caddy-sites/filux.caddy
docker exec staydesk-web-1 caddy validate --config /etc/caddy/Caddyfile
```

Só recarregue se aparecer `Valid configuration`. Se der erro, apague o arquivo copiado: esse Caddy atende também os outros sistemas.

```bash
docker exec staydesk-web-1 caddy reload --config /etc/caddy/Caddyfile
```

## 5. Conferir e ligar a Cloudflare

```bash
curl https://filux.com.br/api/health
curl https://api.filux.com.br/api/health
```

Os dois devem responder `{"ok":true}`. Depois, na Cloudflare:

1. SSL/TLS: modo **Full (strict)**. Não use Flexible, que causa redirecionamento infinito.
2. Volte os três registros para **Proxied** (nuvem laranja).

## 6. Mercado Pago

Na aplicação do Filux, no painel de desenvolvedor, cadastre:

- URL de redirecionamento: `https://api.filux.com.br/api/mercadopago/callback`
- Webhook, tópico **Order**: `https://api.filux.com.br/api/webhooks/mercadopago`

O webhook da send-api é configurado sozinho quando a barbearia conecta o WhatsApp no painel.

## Atualizar

```bash
cd /root/Filux
docker compose exec filux-backup sh /backup.sh once
git pull
docker compose up -d --build
```

## Backup

Os arquivos ficam em `/root/Filux/backups`, na mesma VPS. Copie-os para outro lugar com frequência. As imagens ficam no Cloudinary e não entram no backup.

Restaurar (**substitui os dados atuais**):

```bash
docker compose stop filux-api
gunzip -c backups/ARQUIVO.sql.gz | docker compose exec -T filux-db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot filux'
docker compose up -d
```

## Problemas comuns

| Sintoma | O que ver |
|---|---|
| Erro 525 na Cloudflare | O Caddy ainda não tem certificado: deixe em DNS only e veja `docker logs --tail 50 staydesk-web-1` |
| Erro 502 | `docker compose ps -a` e `docker compose logs --tail 50 filux-api` |
| `filux-migrate` falhou | `docker compose logs filux-migrate` |
| WhatsApp não envia | `SENDAPI_*` no `.env`; se a senha tem `$` ou `#`, use aspas simples |

Depois de mudar o `.env`: `docker compose up -d`.
