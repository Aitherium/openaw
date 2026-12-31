# Self-Hosting openAW

This runbook covers all three ways to self-host **openAW**:

1. **60-Second Local Mode (Node 22)** — zero Docker, zero cloud accounts, persistent SQLite WAL on disk.
2. **Private Corporate / VPC Enterprise Stack (Docker Compose + Caddy HTTPS + OccupySaaS)** — turnkey replacement for Slack, Notion, Okta, Salesforce, DocuSign, and Jira with optional Company Brain RAG.
3. **Edge Deployment on Cloudflare Workers** — global edge Workers + D1 + Durable Objects + R2.

---

## Mode 1: 60-Second Local Server (Node 22)

### Prerequisites
- **Node.js 22+** (uses built-in `node:sqlite` with zero native builds; Node 20+ falls back to Python 3 `sqlite3`).

### Start in Local Evaluation Mode
```bash
git clone https://github.com/Aitherium/openaw.git
cd openaw
npm ci
npm run start:local
```

Verify health:
```bash
curl -fsS http://127.0.0.1:8787/healthz
```

### Start in Private Corporate Mode (`OPENAW_PRIVATE_INSTANCE=1`)
```bash
OPENAW_PRIVATE_INSTANCE=1 \
OPENAW_ORG_NAME="Acme Sovereign Hub" \
OPENAW_DATA_DIR=/var/lib/openaw \
APP_ORIGIN=https://hub.acme.internal \
SITE_ADMIN_LOGINS=alice \
SESSION_SECRET="$(openssl rand -hex 32)" \
npm start
```

When `OPENAW_PRIVATE_INSTANCE=1` is enabled:
- Anonymous requests to HTML pages return `401` (or `302 /auth/zeroauthy/start` when `ZEROAUTHY_OIDC_ISSUER` is configured).
- Anonymous requests to `/api/*` and `/.well-known/mcp.json` fail closed with `401 private_instance_auth_required`.
- `/healthz`, `/robots.txt` (`Disallow: /`), `/api/enterprise/status`, and login assets remain reachable.
- **Zero hardcoded vendor admins:** only usernames listed in `SITE_ADMIN_LOGINS` receive site-admin privileges.

---

## Mode 2: Turnkey Enterprise Stack (Docker Compose + Caddy HTTPS)

`docker-compose.enterprise.yml` deploys:
- **caddy** — automatic HTTPS/TLS (`CADDY_TLS=internal` for `*.enterprise.localhost` or your ACME email for public DNS) with `flush_interval -1` for unbuffered SSE streams.
- **openaw-enterprise** — built from `Dockerfile.enterprise` (Node 22, non-root `openaw` user, persistent `/data` volume, RFC 6455 WebSocket broker, scoped `/api/enterprise/blobs`).
- **zeroauthy** — OccupySaaS ZeroAuthy 1.0 OIDC + PKCE SSO (`Apache-2.0`).
- **salescompel** — OccupySaaS SalesCompel 0.1.1 CRM (`Apache-2.0`) with strict 3-principal Postgres role isolation.
- **signxline** — OccupySaaS SignXLine 0.1.0-rc2 e-Signature (`Apache-2.0`).
- **gidora** — OccupySaaS Gidora 0.1.0-rc1 Jira-compatible tracker (`Apache-2.0`).
- **postgres** *(optional `--profile embedded-db`)* — PostgreSQL 17, or omit the profile to use your own RDS / Cloud SQL / on-prem PostgreSQL.
- **aitheros-nexus & auto-ontology** *(optional `--profile company-brain`)* — local semantic/graph RAG and text-to-SQL MCP (works with both embedded and external PostgreSQL).

### Step 1: Configure `.env.enterprise` (Never Commit)

Option A — interactive CLI wizard:
```bash
brew tap aitherium/tap && brew install awdk
adk enterprise init
adk enterprise up
```

Option B — manual configuration:
```bash
cp .env.enterprise.example .env.enterprise
chmod 600 .env.enterprise
```

Generate strong random secrets for every `REPLACE_WITH_*` value:
```bash
openssl rand -hex 32     # DB passwords, SESSION_SECRET, GTM_WEBHOOK_SEAL_KEY
openssl rand -base64 32  # ZEROAUTHY_MASTER_KEY, SIGNXLINE_MASTER_KEY
```

Set `SITE_ADMIN_LOGINS=your_username` in `.env.enterprise` to designate your initial site administrator(s).

### Step 2: Validate & Launch

```bash
# Validate Compose config before starting:
docker compose -f docker-compose.enterprise.yml --env-file .env.enterprise --profile embedded-db config --quiet

# Launch with embedded Postgres 17:
docker compose -f docker-compose.enterprise.yml --env-file .env.enterprise --profile embedded-db up -d

# OR launch with Bring-Your-Own external PostgreSQL:
# (Set POSTGRES_MODE=external, POSTGRES_HOST=<host>, POSTGRES_SSLMODE=require in .env.enterprise)
docker compose -f docker-compose.enterprise.yml --env-file .env.enterprise up -d

# Optional: add Company Brain (works with embedded OR external Postgres):
docker compose -f docker-compose.enterprise.yml --env-file .env.enterprise --profile embedded-db --profile company-brain up -d
```

### Step 3: Register ZeroAuthy OIDC Callbacks

In the ZeroAuthy admin console (`https://<ZEROAUTHY_SYSTEM_HOST>`), register these exact callback URLs:

| Application | Redirect / Callback URL |
| :--- | :--- |
| **openAW** | `https://<OPENAW_DOMAIN>/auth/zeroauthy/callback` |
| **SalesCompel** | `https://<SALESCOMPEL_DOMAIN>/services/authcallback/zeroauthy` |
| **Gidora** | `https://<GIDORA_DOMAIN>/rest/gidora/1/oidc/callback` |

Copy the resulting client secrets into `.env.enterprise` (`OPENAW_OIDC_CLIENT_SECRET`, `SALESCOMPEL_OIDC_CLIENT_SECRET`, `GIDORA_OIDC_CLIENT_SECRET`) and run `docker compose ... up -d` to apply.

### Live SQLite Backups & Disaster Recovery

`src/selfhost-server.mjs --backup <path>` performs an atomic online SQLite `VACUUM INTO` snapshot without stopping the server:

```bash
# On host:
OPENAW_DATA_DIR=/var/lib/openaw npm run backup -- /backups/openaw-$(date +%F).sqlite

# Inside Docker Compose container:
docker compose -f docker-compose.enterprise.yml exec openaw-enterprise \
  node src/selfhost-server.mjs --backup /data/openaw-backup-$(date +%F).sqlite
```

To restore, stop `openaw-enterprise`, copy the snapshot to `$OPENAW_DATA_DIR/openaw.sqlite` (removing stale `-wal`/`-shm` sidecars), and start `openaw-enterprise`.

---

## Mode 3: Cloudflare Workers (Global Edge)

```bash
npm ci
cp wrangler.example.toml wrangler.toml
npx wrangler d1 create openaw
npx wrangler d1 create a30link
```

1. Fill in both `database_id` UUIDs, `routes`, `APP_ORIGIN`, and `SITE_ADMIN_LOGINS` in `wrangler.toml`.
2. Push required secrets with `npx wrangler secret put SESSION_SECRET` (plus OIDC, Turnstile, GitHub, and optional `EXA_API_KEY`).
3. Validate and deploy:

   ```bash
   npx wrangler dev
   bash scripts/deploy-preview.sh --dry-run
   npx wrangler deploy
   ```

---

## Troubleshooting

- **`ERR_MODULE_NOT_FOUND: Cannot find package 'exa-js'`**: Run `npm ci` before `npm start` or `npm test` (and rebuild `Dockerfile.enterprise` if upgrading from an older image).
- **ZeroAuthy `redirect_uri_mismatch`**: Confirm the registered openAW callback is `https://<OPENAW_DOMAIN>/auth/zeroauthy/callback` and that `APP_ORIGIN` matches `https://<OPENAW_DOMAIN>` with no trailing slash.
- **Reverse proxy HTTPS detection**: Ensure your reverse proxy sends `X-Forwarded-Proto: https` and `Host` headers (`Caddyfile.enterprise` configures both automatically, plus `flush_interval -1` for SSE).
- **Site admin returns `403`**: Self-hosted instances never hardcode vendor admins. Explicitly set `SITE_ADMIN_LOGINS=your_login` in your environment and restart.
- **Clean shutdown**: `src/selfhost-server.mjs` traps `SIGTERM` and `SIGINT` to close active WebSockets and flush SQLite WAL cleanly on `docker compose down`.
