# openAW (`openaw.org`)

**Open Access World** — the sovereign community platform, collaborative workspace suite, Model Context Protocol (MCP) registry, and OccupySaaS commons built by [Aitherium](https://aitherium.com/).

- **Live:** <https://www.openaw.org>
- **Self-Hosting Runbook:** [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)
- **Developer Docs & API Reference:** <https://www.openaw.org/developers> · [docs/DEVELOPERS.md](docs/DEVELOPERS.md) · [OpenAPI 3.1](https://www.openaw.org/api/openapi.json) · [MCP Discovery](https://www.openaw.org/.well-known/mcp.json)
- **License:** Dual-licensed under [GNU AGPL-3.0](LICENSE) (with an explicit [Apache-2.0 embed carve-out](#constellation-bar-apache-20-embed-carve-out) on `public/constellation-bar.js`) and an Aitherium, LLC [Commercial Enterprise License](#commercial-enterprise-license) for private self-hosted deployments
- **Ecosystem:** [Aitherium](https://aitherium.com/) · [a30.sh](https://a30.sh/) · [Eusyra](https://eusyra.com/) · [AitherOS](https://developer.aitherium.com/) · [awpack](https://github.com/Aitherium/awpack) · [Aitherium Foundation](https://aitherium.org/)

---

## 60-Second Local Quickstart (Node 22, Zero Cloud Accounts)

Run the full `openAW` web app, REST API, RFC 6455 WebSocket rooms, persistent SQLite WAL database, and `/mcp` server directly on your machine in under 60 seconds:

```bash
git clone https://github.com/Aitherium/openaw.git
cd openaw
npm ci
npm run start:local
```

Then open **<http://127.0.0.1:8787>** and verify health:

```bash
curl -fsS http://127.0.0.1:8787/healthz
```

- Stores persistent SQLite WAL data and local blobs in `./.openaw-data/` (gitignored).
- Uses Node 22's built-in `node:sqlite` (zero native compilation; falls back to Python 3 `sqlite3` on Node 20).
- To lock down the server as a fail-closed corporate intranet requiring ZeroAuthy OIDC SSO or scoped `oaw_pat_*` Bearer tokens, run `npm start` (defaults to `OPENAW_PRIVATE_INSTANCE=1`).
- Set `SITE_ADMIN_LOGINS=alice,bob` to grant site-admin privileges on your self-hosted instance — self-hosted deployments never grant hardcoded vendor admin logins.

---

## Self-Hosted Enterprise Stack (Docker Compose + Caddy TLS + OccupySaaS)

Deploy the complete private sovereign stack (**openAW** + **Caddy automatic HTTPS** + **ZeroAuthy 1.0 OIDC SSO** + **SalesCompel CRM** + **SignXLine e-Sign** + **Gidora Jira-compatible Tracker**):

### Option A — Interactive 2-Command Wizard (`awdk`)

```bash
brew tap aitherium/tap && brew install awdk   # or: pip install awdk
adk enterprise init                           # generates 0600 .env.enterprise (embedded or BYO Postgres)
adk enterprise up
```

### Option B — Manual Docker Compose

```bash
cp .env.enterprise.example .env.enterprise
chmod 600 .env.enterprise
# Fill REPLACE_WITH_* secrets in .env.enterprise (use `openssl rand -hex 32` / `openssl rand -base64 32`)

# Embedded PostgreSQL 17:
docker compose -f docker-compose.enterprise.yml --env-file .env.enterprise --profile embedded-db up -d

# Bring-Your-Own external PostgreSQL (set POSTGRES_MODE=external, POSTGRES_HOST, POSTGRES_SSLMODE=require):
docker compose -f docker-compose.enterprise.yml --env-file .env.enterprise up -d

# Optional Sovereign Company Brain (AitherNexus + Auto Ontology, works with embedded OR external Postgres):
docker compose -f docker-compose.enterprise.yml --env-file .env.enterprise --profile embedded-db --profile company-brain up -d
```

- Register ZeroAuthy OIDC callback URL: `https://<OPENAW_DOMAIN>/auth/zeroauthy/callback`
- Take atomic live SQLite backups anytime (`VACUUM INTO`, zero downtime):

  ```bash
  OPENAW_DATA_DIR=/data npm run backup -- /backups/openaw-$(date +%F).sqlite
  ```

See [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md) for full VPC, external PostgreSQL, ZeroAuthy SSO, backup/restore, and troubleshooting guidance.

---

## Architecture

`openAW` runs identically as a standalone Node 22 self-hosted server (`src/selfhost-server.mjs`) or as an edge-native Cloudflare Worker (`src/worker.js`) backed by SQLite D1, Durable Objects, static asset serving, OIDC identity, and a native Streamable HTTP MCP server:

| Layer | Implementation |
| :--- | :--- |
| **Runtime** | Standalone Node 22 (`src/selfhost-server.mjs`) OR Cloudflare Workers (`src/worker.js`) with `[assets]` (`public/`) |
| **Relational Store** | Persistent SQLite WAL (`node:sqlite`) self-hosted OR Cloudflare D1 (SQLite) at the edge |
| **Real-Time Rooms & Flux** | Built-in RFC 6455 WebSocket broker (`selfhost-server.mjs`) / Durable Objects (`ChannelRoom`) + unbuffered AitherFlux SSE streams |
| **Identity & Auth** | ZeroAuthy OIDC + PKCE (`/auth/zeroauthy/start`, `/auth/zeroauthy/callback`), Aionyn / AitherIdentity OIDC (`/auth/aitherium/start`), RFC 8628 device-flow Bearer tokens, scoped `oaw_pat_*` Personal Access Tokens, and optional GitHub linking |
| **Agent & Tool Interface** | Streamable HTTP MCP endpoint (`/mcp`) + discovery (`/.well-known/mcp.json`, `/api/openapi.json`) exposing workspace docs, tasks, GrantDesk, Global Law, Connectors, Decisions, Agent Portal, and Hydra ops tools |
| **Workspaces & Apps** | AitherOne Office (`src/workspace-aitherone.js`), Docs (`src/workspace-docs.js`), Tasks (`src/workspace-tasks.js`), Swarms (`src/workspace-swarms.js`), BYO Connectors (`src/workspace-connectors.js`), Action Mailbox (`src/workspace-decisions.js`), OccupySaaS bridges (ZeroAuthy, SalesCompel, SignXLine, Gidora, Servidora, Sophidora, SereneHR, Greetwell, Datawell), and Social/Community API (`src/social/social-api.js`) |
| **Constellation Bar** | Zero-dependency Obsidian Shadow-DOM switcher (`public/constellation-bar.js`) embedded across Aitherium & openAW surfaces |

### Directory Layout

```text
.
├── src/
│   ├── selfhost-server.mjs       # Standalone Node 22 self-hosted runtime (WAL SQLite, RFC 6455 WS, blobs, backups)
│   ├── worker.js                 # Worker router, SSR pages, REST API, /mcp, OIDC, private-instance gate
│   ├── social/social-api.js      # Home feed, profiles, DMs, opportunities, events, OG permalinks
│   └── workspace-*.js            # AitherOne, Docs, Tasks, Swarms, Connectors, Decisions, OccupySaaS bridges
├── public/                       # Static SPA, standalone pages (/developers, /enterprise, /one, /workforce, /start), catalogs, logos
├── docs/
│   ├── SELF-HOSTING.md           # Day-1 local, Docker Compose Enterprise & Cloudflare Workers runbook
│   └── DEVELOPERS.md             # REST API, Worlds/Spaces/Projects, App publishing & MCP guide
├── scripts/
│   ├── sync-catalog.py           # Catalog & constellation-bar.js generator
│   └── deploy-preview.sh         # Preview deployment helper
├── test/                         # 90+ real-SQLite D1 integration, self-host & security tests (node:test)
├── Dockerfile.enterprise         # Production container image for openAW Enterprise (Node 22 + npm ci)
├── docker-compose.enterprise.yml # Turnkey sovereign stack (Caddy + openAW + ZeroAuthy + SalesCompel + SignXLine + Gidora)
├── Caddyfile.enterprise          # Automatic HTTPS/TLS reverse proxy with unbuffered SSE streaming
├── .env.enterprise.example       # Scrubbed Enterprise environment template
├── wrangler.example.toml         # Scrubbed Cloudflare Workers configuration template
├── .gitleaks.toml                # Secret-hygiene scanner rules
├── LICENSE                       # Verbatim GNU AGPL-3.0
├── CONTRIBUTING.md
└── SECURITY.md
```

---

## Local Testing (Real SQLite D1 Suite)

The test suite runs directly against `src/worker.js` and `src/selfhost-server.mjs` using Node's built-in test runner (`node:test`) with real SQLite (`node:sqlite` + Python 3 `sqlite3` bridge) — **zero cloud credentials required**.

### Prerequisites

- **Node.js 22+** (CI runs Node 22; Node 20+ supported with Python 3 fallback)
- **Python 3** with standard-library `sqlite3`

### Run the Full Suite

```bash
npm ci
npm test
```

All suites (`test/*.test.mjs`) run offline, covering self-hosted Enterprise mode (private gate, live RFC 6455 WebSocket broadcast, scoped blobs, `VACUUM INTO` backups, T5-C2-01 site-admin isolation), SSR permalinks, XSS/ReDoS neutralization, OIDC/PKCE & RFC 8628 Bearer auth, private Space ACL isolation, Workspace Docs/Tasks/AitherOne/Swarms/Connectors/Decisions, and Streamable HTTP `/mcp` tool contracts.

---

## Self-Hosting on Cloudflare Workers

1. **Install dependencies and create your local config** (never commit `wrangler.toml`):

   ```bash
   npm ci
   cp wrangler.example.toml wrangler.toml
   ```

2. **Provision Cloudflare D1 databases** and paste each resulting `database_id` into `wrangler.toml`:

   ```bash
   npx wrangler d1 create openaw
   npx wrangler d1 create a30link
   ```

3. **Configure domains & vars** in `wrangler.toml`:
   - Set `routes` and `APP_ORIGIN` to your custom domain.
   - Set `SITE_ADMIN_LOGINS` to your comma-separated admin username(s).
   - Set optional `ZEROAUTHY_OIDC_ISSUER`, `GITHUB_CLIENT_ID`, `TURNSTILE_SITE_KEY`, and edge origin vars for your environment.

4. **Set Worker secrets** via Wrangler (never in `wrangler.toml` or `.env`):

   ```bash
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put AITHERIUM_OIDC_CLIENT_SECRET
   npx wrangler secret put ZEROAUTHY_OIDC_CLIENT_SECRET
   npx wrangler secret put TURNSTILE_SECRET
   # Optional (for GitHub repo linking, webhooks, and Exa agentic search):
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GITHUB_WEBHOOK_SECRET
   npx wrangler secret put EXA_API_KEY
   ```

5. **Run local dev or deploy:**

   ```bash
   npx wrangler dev
   # Deploy preview:
   npx wrangler deploy --env preview
   # Deploy production:
   npx wrangler deploy
   ```

---

## Licensing

### GNU AGPL-3.0 (Primary License)

Except where explicitly noted below, this repository is licensed under the **GNU Affero General Public License v3.0** (`AGPL-3.0-only`). See [LICENSE](LICENSE) for the full verbatim text.

If you run a modified version of `openAW` over a network, AGPL-3.0 requires making the Corresponding Source of your modified version available to users interacting with it remotely.

### Commercial Enterprise License

Organizations deploying `openAW` internally for private self-hosted, VPC, or air-gapped corporate workspaces — or organizations that wish to customize, embed, or integrate `openAW` without **GNU AGPL-3.0** network copyleft and source-disclosure obligations — may obtain a **Commercial Enterprise License** from **Aitherium, LLC**.

- **Open Source (GNU AGPL-3.0):** Free to use, study, modify, and self-host under the terms of [LICENSE](LICENSE), provided Corresponding Source of modified versions is made available to remote network users as required by AGPL-3.0.
- **Commercial Enterprise License (Aitherium, LLC):** Grants private self-hosted deployment rights without AGPL-3.0 source-disclosure requirements, optional commercial SLA & security advisory coverage, and turnkey integration support for the OccupySaaS stack (ZeroAuthy, SalesCompel, SignXLine, Gidora).
- **Licensing & Scoping Contact:** Email **[licensing@aitherium.com](mailto:licensing@aitherium.com)** or submit an inquiry via `/enterprise` (`POST /api/enterprise/inquiries`).

### Constellation Bar Apache-2.0 Embed Carve-Out

`public/constellation-bar.js` (and the generated output of `render_constellation_bar_js()` in `scripts/sync-catalog.py`) carries an explicit `// SPDX-License-Identifier: Apache-2.0` header and is licensed under the **Apache License, Version 2.0**.

This carve-out allows first-party Aitherium properties, Field Partner portals, and third-party open-source or commercial web surfaces to embed `constellation-bar.js` via `<script defer src="https://www.openaw.org/constellation-bar.js"></script>` without triggering AGPL-3.0 network copyleft obligations on the host site.
