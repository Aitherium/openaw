# openAW (`openaw.org`)

**Open Access World** — the sovereign community platform, Model Context Protocol (MCP) registry, Aither Field Partners hub, and OccupySaaS commons built by [Aitherium](https://aitherium.com/).

- **Live:** <https://www.openaw.org>
- **Developer Docs & API Reference:** <https://www.openaw.org/developers> · [docs/DEVELOPERS.md](docs/DEVELOPERS.md) · [OpenAPI 3.1](https://www.openaw.org/api/openapi.json) · [MCP Discovery](https://www.openaw.org/.well-known/mcp.json)
- **License:** Dual-licensed under [GNU AGPL-3.0](LICENSE) (with an explicit [Apache-2.0 embed carve-out](#constellation-bar-apache-20-embed-carve-out) on `public/constellation-bar.js`) and an Aitherium, LLC [Commercial Enterprise License](#commercial-enterprise-license) for private self-hosted deployments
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
├── public/                       # Static SPA, standalone pages (/one, /grants, /partners, /discord, /core, /start), catalogs, logos
├── scripts/
│   ├── sync-catalog.py           # Catalog & constellation-bar.js generator
│   └── deploy-preview.sh         # Preview deployment helper
├── test/                         # 100+ real-SQLite D1 integration & security tests (node:test)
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

3. **Configure domains & vars** in `wrangler.toml`:
   - Set `routes` and `APP_ORIGIN` to your custom domain.
   - Set `API_ORIGIN`, `GATEWAY_ORIGIN`, `WEIGHTS_ORIGIN`, `GITHUB_CLIENT_ID`, and `TURNSTILE_SITE_KEY` for your environment.

4. **Set Worker secrets** via Wrangler (never in `wrangler.toml` or `.env`):

   ```bash
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put AITHERIUM_OIDC_CLIENT_SECRET
   npx wrangler secret put TURNSTILE_SECRET
   # Optional (for GitHub repo linking & webhooks):
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GITHUB_WEBHOOK_SECRET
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
