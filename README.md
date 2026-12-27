# openAW (`openaw.org`)

**Open Access World** — the sovereign community platform, Model Context Protocol (MCP) registry, Aither Field Partners hub, and OccupySaaS commons built by [Aitherium](https://aitherium.com/).

- **Live:** <https://www.openaw.org>
- **License:** [GNU AGPL-3.0](LICENSE) (with an explicit [Apache-2.0 embed carve-out](#constellation-bar-apache-20-embed-carve-out) on `public/constellation-bar.js`)
- **Ecosystem:** [Aitherium](https://aitherium.com/) · [AitherOS](https://developer.aitherium.com/) · [AitherZero](https://github.com/Aitherium/AitherZero) · [awpack](https://github.com/Aitherium/awpack) · [Aitherium Foundation](https://aitherium.org/)

---

## Architecture

`openAW` runs as a single edge-native Cloudflare Worker backed by SQLite D1, Durable Objects, static asset serving, OIDC identity, and a native Streamable HTTP MCP server:

| Layer | Implementation |
| :--- | :--- |
| **Edge Runtime** | Cloudflare Workers (`src/worker.js`) with `[assets]` (`public/`) and `run_worker_first = true` |
| **Relational Store** | Cloudflare D1 (SQLite) for Spaces, Projects, Channels, Threads, Docs, Tasks, Milestones, Opportunities, Events, Partners, and Discord Guild rosters |
| **Real-Time Rooms & Flux** | Durable Objects (`ChannelRoom`) + bounded AitherFlux SSE streams (`src/workspace-realtime.js`) |
| **Identity & Auth** | Aionyn Vault / AitherIdentity / ZeroAuthy OIDC + PKCE (`POST /auth/aitherium/start`), RFC 8628 device-flow Bearer tokens, scoped `oaw_` Personal Access Tokens, and optional GitHub linking in Settings for repository sync |
| **Agent & Tool Interface** | Streamable HTTP MCP endpoint (`/mcp`) + discovery (`/.well-known/mcp.json`, `/api/openapi.json`) exposing workspace docs, tasks, GrantDesk, Global Law, Field Partners kit, and Discord agent roster tools |
| **Workspaces & Apps** | AitherOne notebooks/databases (`src/workspace-aitherone.js`), nested Workspace Docs (`src/workspace-docs.js`), Tasks & Milestones (`src/workspace-tasks.js`), GrantDesk & Global Law (`src/workspace-grantdesk.js`), and Social/Community API (`src/social/social-api.js`) |
| **Constellation Bar** | Zero-dependency Obsidian Shadow-DOM switcher (`public/constellation-bar.js`) embedded across Aitherium & openAW surfaces |

### Directory Layout

```text
.
├── src/
│   ├── worker.js                 # Cloudflare Worker router, SSR pages, REST API, /mcp, OIDC
│   ├── social/social-api.js      # Home feed, profiles, DMs, opportunities, events, OG permalinks
│   ├── workspace-aitherone.js    # AitherOne notebooks, proposals, databases
│   ├── workspace-docs.js         # Nested workspace docs, revisions, GitHub raw sync
│   ├── workspace-grantdesk.js    # GrantDesk, Global Law immutable edge cache, Auto Ontology YAML
│   ├── workspace-realtime.js     # AitherFlux SSE, presence, typing, AitherRelay bindings
│   └── workspace-tasks.js        # Tasks, sub-checklists, milestones, GitHub Issues/PR sync
├── migrations/
│   ├── 0001_init.sql             # Canonical D1 core (14 tables) + worker auxiliary (18 tables) schema
│   └── 0002_workspaces_and_social.sql # Social + workspace modules schema (Docs, Tasks, AitherOne, Blogs, GrantDesk, Gigs, Crosslink)
├── docs/
│   └── EDGE_INFRA_REMEDIATION.md # Operator runbook for external Cloudflare / edge endpoints
├── public/                       # Static SPA, standalone pages (/one, /grants, /partners, /discord, /core, /start), llms.txt, catalogs, logos
├── scripts/
│   ├── sync-catalog.py           # Catalog & constellation-bar.js generator
│   └── deploy-preview.sh         # Preview deployment helper
├── test/                         # 160+ real-SQLite D1 integration, migration & security tests (node:test)
├── wrangler.example.toml         # Scrubbed Cloudflare Workers configuration template
├── LICENSE                       # Verbatim GNU AGPL-3.0
├── CONTRIBUTING.md
└── SECURITY.md
```

---

## Local Testing (Real SQLite D1 Suite)

The test suite runs directly against `src/worker.js` using Node's built-in test runner (`node:test`) and an in-memory Python 3 `sqlite3` bridge implementing the Cloudflare D1 prepared-statement contract — **zero npm dependencies and zero cloud credentials required**.

### Prerequisites

- **Node.js 20+** (Node 22 recommended; CI runs Node 22)
- **Python 3** with standard-library `sqlite3`

### Run the Full Suite

```bash
npm test
```

All suites (`test/*.test.mjs`) run offline in a few seconds, covering SSR permalinks, XSS/ReDoS neutralization, OIDC/PKCE & RFC 8628 Bearer auth, private Space ACL isolation, Workspace Docs/Tasks/AitherOne/GrantDesk/Realtime, Discord roster & approval workflows, Field Partners applications, and Streamable HTTP `/mcp` tool contracts.

---

## Self-Hosting on Cloudflare Workers

1. **Create your local config** (never commit `wrangler.toml`):

   ```bash
   cp wrangler.example.toml wrangler.toml
   ```

2. **Provision a Cloudflare D1 database** and paste the resulting `database_id` into `wrangler.toml`:

   ```bash
   npx wrangler d1 create openaw
   ```

3. **Apply the canonical D1 SQLite migrations** before starting `wrangler dev` or deploying:

   ```bash
   # Apply D1 SQLite migrations locally (for `wrangler dev`):
   npx wrangler d1 migrations apply openaw --local

   # Apply to your remote production D1 database before deploying:
   npx wrangler d1 migrations apply openaw --remote

   # (For preview env: `npx wrangler d1 migrations apply openaw-preview --env preview --remote`)
   ```

4. **Configure domains & vars** in `wrangler.toml`:
   - Set `routes` and `APP_ORIGIN` to your custom domain.
   - Configure `API_ORIGIN`, `GATEWAY_ORIGIN`, `WEIGHTS_ORIGIN`, and `SITE_ADMIN_LOGINS` (comma-separated admin logins).
   - Optional overrides: `AITHERIUM_OIDC_ISSUER`, `AITHERIUM_OIDC_CLIENT_ID`, `GITHUB_CLIENT_ID`, `TURNSTILE_SITE_KEY`, `TURNSTILE_ACTION`, `SHADOWBROKER_URL`, and `BLOG_DEFAULT_*` / `VEIL_BLOG_RSS_URL`.

5. **Set optional Worker secrets** via Wrangler (never in `wrangler.toml` or `.env`):

   ```bash
   # Optional: Cloudflare Turnstile bot protection (required whenever TURNSTILE_SITE_KEY is set;
   # leave both TURNSTILE_SITE_KEY and TURNSTILE_SECRET unset on local/private self-hosts):
   npx wrangler secret put TURNSTILE_SECRET

   # Optional: GitHub OAuth / repository verification & webhooks:
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GITHUB_WEBHOOK_SECRET
   ```

   > **Note:** `openAW` uses public OIDC + PKCE (`S256`) and 256-bit opaque session tokens stored hashed in D1 `sessions`, so neither `SESSION_SECRET` nor `AITHERIUM_OIDC_CLIENT_SECRET` is required.

6. **Run local dev or deploy:**

   ```bash
   npx wrangler dev
   # Verify health & discovery endpoints:
   curl -fsS http://127.0.0.1:8787/api/health
   curl -fsS http://127.0.0.1:8787/llms.txt
   # Deploy preview:
   npx wrangler deploy --env preview
   # Deploy production:
   npx wrangler deploy
   ```

### Self-Hosted Auth Options

- **OIDC + PKCE (Recommended):** Set `AITHERIUM_OIDC_ISSUER` and `AITHERIUM_OIDC_CLIENT_ID` in `wrangler.toml` (defaults to AitherIdentity; point to any OIDC provider serving `/oidc/authorize`, `/oidc/token`, and `/oidc/userinfo` with PKCE `S256` for independent deployments). Browser sign-in flows go through the 18+ / Terms attestation form (`POST /auth/aitherium/start`); `GET`/`HEAD /auth/aitherium/start` redirect cleanly to `/#signin=1` or `/#signup=1`.
- **Optional GitHub OAuth & Repo Linking:** Set both `GITHUB_CLIENT_ID` (in `[vars]`) and `GITHUB_CLIENT_SECRET` (via `wrangler secret put`) to enable repository ownership verification on any custom `APP_ORIGIN` (advertised automatically by `GET /api/config` → `github: true`).
- **Local / Read-Only & PAT Mode:** Leave Turnstile and GitHub unset for local `wrangler dev`. Browse public spaces read-only, or authenticate REST and `/mcp` calls with `Authorization: Bearer oaw_pat_...` Personal Access Tokens stored in D1 `api_tokens` (and assign site admins via `SITE_ADMIN_LOGINS`).

### External Edge Infrastructure Runbook

For operator-side remediation of external Cloudflare edge endpoints (`www.openaw.org` sync, `get.aitherium.com`, `a30.sh`/`a30.run`, `artifact.aitherium.com`, `goodbyewindows.sh`, `gateway.aitherium.com`, `shadowbroker.aitherium.com`), see [docs/EDGE_INFRA_REMEDIATION.md](docs/EDGE_INFRA_REMEDIATION.md).

---

## Licensing

### GNU AGPL-3.0 (Primary License)

Except where explicitly noted below, this repository is licensed under the **GNU Affero General Public License v3.0** (`AGPL-3.0-only`). See [LICENSE](LICENSE) for the full verbatim text.

If you run a modified version of `openAW` over a network, AGPL-3.0 requires making the Corresponding Source of your modified version available to users interacting with it remotely.

### Constellation Bar Apache-2.0 Embed Carve-Out

`public/constellation-bar.js` (and the generated output of `render_constellation_bar_js()` in `scripts/sync-catalog.py`) carries an explicit `// SPDX-License-Identifier: Apache-2.0` header and is licensed under the **Apache License, Version 2.0**.

This carve-out allows first-party Aitherium properties, Field Partner portals, and third-party open-source or commercial web surfaces to embed `constellation-bar.js` via `<script defer src="https://www.openaw.org/constellation-bar.js"></script>` without triggering AGPL-3.0 network copyleft obligations on the host site.
