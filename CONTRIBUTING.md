# Contributing to openAW

Thank you for contributing to **openAW (`openaw.org`)** — Open Access World by [Aitherium](https://aitherium.com/).

## Quick Start

1. Fork and clone `https://github.com/Aitherium/openaw`.
2. Verify your environment has **Node.js 22+** (Node 20+ supported with Python 3 fallback) and **Python 3** (`sqlite3` stdlib).
3. Install dependencies and run the real-SQLite D1 test suite before making changes:

   ```bash
   npm ci
   npm test
   ```

4. Optionally boot a local self-hosted instance to verify UI/API changes end-to-end:

   ```bash
   npm run start:local
   ```

## Development Guidelines

- **Minimal runtime footprint:** Keep `src/` and `public/` lightweight and edge-native for both Cloudflare Workers and standalone Node 22 (`src/selfhost-server.mjs`).
- **Test every behavior change:** Add or update tests in `test/*.test.mjs`. Security boundaries (ACL isolation, XSS neutralization, CSRF/origin checks, fail-closed auth gates, self-hosted `SITE_ADMIN_LOGINS` isolation) must have regression tests.
- **Spelling & naming:** Strictly use **Aither / AitherOS / AitherZero / Aitherium / openAW** across docs, UI copy, and code.
- **Never commit secrets, local databases, or live Cloudflare IDs:**
  - `wrangler.toml`, `.dev.vars`, `.wrangler/`, `.env.enterprise`, `.openaw-data/`, `*.sqlite*`, and `node_modules/` are gitignored and must never appear in a PR.
  - If you add a new binding or environment variable, document a scrubbed placeholder in `wrangler.example.toml` (`00000000-0000-0000-0000-000000000000`, `YOUR_*`) and/or `.env.enterprise.example` (`REPLACE_WITH_*`).
  - Keep `gitleaks` clean against `.gitleaks.toml`.
- **Constellation Bar generator:** Do not hand-edit `public/constellation-bar.js` without updating `render_constellation_bar_js()` in `scripts/sync-catalog.py`, and preserve its `// SPDX-License-Identifier: Apache-2.0` header.

## Pull Requests

1. Create a focused branch from `main`.
2. Ensure `npm ci && npm test` passes 100% locally.
3. Open a Pull Request describing the motivation, architectural impact, and verification output.
4. GitHub Actions CI runs `npm ci`, public hygiene/syntax checks, and `npm test` on Node 22 for every pull request.

## Licensing of Contributions

By submitting a contribution to `Aitherium/openaw`, you agree that your contribution is licensed under the repository's **GNU AGPL-3.0** license (see [LICENSE](LICENSE)), except for changes to `public/constellation-bar.js` (and its template in `scripts/sync-catalog.py`), which are contributed under **Apache-2.0** per the Constellation Bar embed carve-out.
