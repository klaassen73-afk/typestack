# Deploy to a Linux VPS

This guide assumes a single-host deployment to a Linux VPS using Docker
Compose. The same approach works on bare metal, an EC2 instance, a Hetzner
box, etc. — anything that runs Docker.

For a multi-host / k8s deploy, the compose files are not the right shape;
treat them as a reference for the service topology and write your own
manifests.

## Prerequisites

- Linux VPS (Ubuntu 24.04+ tested; Debian 12+ should work identically)
- Docker Engine 24+ and Compose v2 (`docker compose`, not the legacy
  `docker-compose`)
- A registered DNS name pointing at the VPS (e.g.
  `typestack.pinnacleadvertising.com`)
- An open inbound 80 + 443 in your firewall
- ~5 GB of disk for the Postgres + fonts volumes (more if you sync the full
  ~1500-family Google Fonts catalog)

## 1. Bring code onto the host

```bash
ssh deploy@your-vps
git clone <your-fork-url> /opt/typestack
cd /opt/typestack
cp .env.example .env
```

## 2. Set production environment variables in `.env`

**Critical**, in this order:

### Rotate the exposed Google Fonts API key

The default `.env.example` ships with a key that was disclosed during initial
development. Before any production deploy:

1. Revoke the existing key in the Google Cloud Console (APIs & Services →
   Credentials)
2. Generate a new key, restrict it to the Web Fonts API and to your VPS's
   outbound IP
3. Put the new value in `/opt/typestack/.env` as `GOOGLE_FONTS_API_KEY=...`

### Generate strong secrets

```bash
JWT_SECRET=$(openssl rand -hex 64)
echo "JWT_SECRET=$JWT_SECRET" >> .env
JWT_REFRESH_SECRET=$(openssl rand -hex 64)  # reserved/unused but kept for future
echo "JWT_REFRESH_SECRET=$JWT_REFRESH_SECRET" >> .env
```

### Set CORS, storage, env

```bash
cat >> .env <<EOF
NODE_ENV=production
CORS_ORIGINS=https://typestack.pinnacleadvertising.com
STORAGE_PATH=/fonts
BCRYPT_ROUNDS=12
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
EOF
```

### Database / Redis URLs

Inside the Docker network the defaults work (compose sets them via
`environment:`). You don't need to add them to `.env` unless you're pointing
at an external Postgres/Redis.

## 3. TLS — get certificates

This compose stack expects nginx to read certificates from
`./infra/nginx/certs/`. The compose file includes a `certbot` profile (not
auto-run) you can use to obtain them:

```bash
# Bring up nginx temporarily without TLS so certbot's HTTP challenge can reach it
# (you may need a stripped-down nginx config for this step)
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d nginx server

# Obtain a cert via certbot
docker compose -f docker-compose.prod.yml --profile manual run --rm certbot certonly \
  --webroot -w /var/www/certbot \
  -d typestack.pinnacleadvertising.com \
  --email ops@pinnacleadvertising.com \
  --agree-tos --no-eff-email
```

Then symlink the issued cert and key into `./infra/nginx/certs/`:

```bash
mkdir -p infra/nginx/certs
ln -s /opt/typestack/infra/nginx/certs-letsencrypt/live/typestack.pinnacleadvertising.com/fullchain.pem \
      infra/nginx/certs/fullchain.pem
ln -s /opt/typestack/infra/nginx/certs-letsencrypt/live/typestack.pinnacleadvertising.com/privkey.pem \
      infra/nginx/certs/privkey.pem
```

(Adjust paths to match where you mount the certbot volume.)

For renewals, add a cron job:

```bash
# /etc/cron.d/typestack-cert-renew
0 3 * * * cd /opt/typestack && docker compose -f docker-compose.prod.yml --profile manual run --rm certbot renew --quiet && docker compose -f docker-compose.yml -f docker-compose.prod.yml exec nginx nginx -s reload
```

## 4. Edit the nginx config

`infra/nginx/typestack.conf` ships with `example.com` placeholders. Replace
them with your real domain:

```bash
sed -i 's/example.com/typestack.pinnacleadvertising.com/g' infra/nginx/typestack.conf
```

## 5. Build the web bundle (once, into the volume the server serves from)

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile build-only run --rm web npm run build
```

This produces `web/dist/` which the prod server image mounts at
`/app/server/public` and serves as static assets.

## 6. Start the stack

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

This starts: postgres, redis, server (prod target, compiled), nginx. The dev
ports (`5432`, `6379`, `3001`, `5173`) are NOT exposed — nginx is the only
public surface.

## 7. Run migrations + seed

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec server npm run seed
```

The server's startup also runs migrations automatically; `npm run seed`
additionally creates users + collections + triggers Google Fonts.

**Change every seeded password immediately** by signing in as each user and
updating the password via the admin UI, or by deleting the seed users and
creating fresh ones.

## 8. Smoke check

```bash
curl -fsS https://typestack.pinnacleadvertising.com/api/health | jq
# Expect: { "status": "ok", "database": "ok", "cache": "ok", ... }

curl -I https://typestack.pinnacleadvertising.com/
# Expect: 200, served by nginx
```

## Daily operations

### Logs

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f server
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f nginx
```

### Backups

The data you care about is **Postgres** + **fonts-data**. Both are named
volumes.

```bash
# Backup Postgres
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec postgres \
  pg_dump -U typestack typestack | gzip > /opt/backups/typestack-$(date +%Y%m%d).sql.gz

# Backup fonts (rsync to wherever)
docker run --rm -v typestack_fonts-data:/data -v /opt/backups:/backup alpine \
  tar czf /backup/fonts-$(date +%Y%m%d).tar.gz -C /data .
```

Cron these. Test a restore once before you trust the backup pipeline.

### Updates / redeploy

```bash
cd /opt/typestack
git pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Migrations apply on server boot automatically. Downtime is ~5-10 seconds
during the container swap.

For zero-downtime, run two replicas behind nginx with a rolling restart — not
configured out of the box; involves splitting the compose file further.

### Rotating JWT secrets

Updating `JWT_SECRET` invalidates all existing access tokens. Refresh tokens
keep working until users hit a 401 + refresh, which transparently issues a
token signed with the new secret.

```bash
NEW_SECRET=$(openssl rand -hex 64)
sed -i "s/^JWT_SECRET=.*/JWT_SECRET=$NEW_SECRET/" /opt/typestack/.env
docker compose -f docker-compose.yml -f docker-compose.prod.yml restart server
```

## Pre-prod env var checklist

| Variable                  | Required for prod? | Notes |
|---------------------------|-----|-------|
| `NODE_ENV=production`     | yes | enables `trust proxy 1`, hides stack traces |
| `JWT_SECRET`              | yes | ≥16 chars; rotate via `openssl rand -hex 64` |
| `JWT_REFRESH_SECRET`      | no  | currently reserved (refresh tokens are opaque) |
| `GOOGLE_FONTS_API_KEY`    | yes | **rotate the dev-leaked key first** |
| `CORS_ORIGINS`            | yes | the exact origin(s) the web client serves from |
| `DATABASE_URL`            | overrides compose default | only if using an external Postgres |
| `REDIS_URL`               | overrides compose default | only if using an external Redis |
| `STORAGE_PATH`            | no  | default `/fonts` matches the compose volume |
| `MAX_UPLOAD_SIZE_MB`      | no  | default 500MB |
| `S3_BUCKET` and friends   | no  | not yet implemented — local storage only |
| `FONT_PREVIEW_CACHE_TTL`  | no  | seconds; default 86400 (24h) |

## Things this guide deliberately does not cover

- **Multi-tenant** deployment (one TypeStack per customer). Not the design
  goal; this stack is internal for one company.
- **Kubernetes**. The compose files would translate to ~5 Deployments + 1
  StatefulSet (postgres) + a few Services + an Ingress. Greenfield work.
- **S3 storage backend**. The `S3_*` env vars are documented but the code
  always reads/writes the local `STORAGE_PATH`. Implementing S3 means adding
  an abstraction layer in `services/fontIngestion.ts` and the preview /
  download controllers; not done yet.
- **Hot backups of Redis**. Redis is treated as ephemeral cache; nothing
  there is irreplaceable (sessions get re-issued on next login, preview cache
  rebuilds on next request, rate-limit counters reset).
