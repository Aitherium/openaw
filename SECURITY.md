# Security Policy

## Reporting a Vulnerability

**Please do not report security vulnerabilities in public GitHub issues, pull requests, or openAW chat channels.**

Report security issues privately through any of the following channels:

- **GitHub Security Advisories:** <https://github.com/Aitherium/openaw/security/advisories/new>
- **Email:** `security@aitherium.com` or `security@openaw.org`
- **RFC 9116 metadata:** <https://www.openaw.org/.well-known/security.txt>

Please include:

- Affected route, MCP tool, or component (e.g., `/api/*`, `/mcp`, `/auth/*`, `src/selfhost-server.mjs`, SSR permalink rendering, Durable Object `ChannelRoom`)
- Minimal reproduction steps or proof-of-concept request
- Potential impact (e.g., cross-tenant Space ACL bypass, BOLA/IDOR, XSS/CSP bypass, auth/session confusion, SSRF)

## Response Targets

- **Acknowledgment:** within 48 hours
- **Triage & severity assessment:** within 5 business days
- **Coordinated disclosure:** we publish advisories on [Aitherium Security](https://www.openaw.org/p/aitherium-security) once a fix is deployed to `www.openaw.org` and released in `Aitherium/openaw`.

## Security Hardening in This Repository

- **Fail-closed authorization:** Private Spaces, admin approval queues, and `OPENAW_PRIVATE_INSTANCE=1` self-hosted hubs reject unauthenticated or non-member callers by default.
- **Zero hardcoded self-hosted admin backdoors:** Self-hosted deployments (`OPENAW_PRIVATE_INSTANCE=1` or any non-first-party `APP_ORIGIN`) grant site-admin privileges strictly from the operator's explicit `SITE_ADMIN_LOGINS` environment variable (tested in `test/openaw-gtm-backend-audit.test.mjs`).
- **Scoped enterprise blob ownership:** `GET /api/enterprise/blobs` lists only the caller's own uploads unless the caller is a configured site admin, `DELETE /api/enterprise/blobs/:id` enforces uploader-or-admin ownership, and downloads set `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment` (tested in `test/selfhost-enterprise.test.mjs`).
- **No committed credentials:** Live `wrangler.toml`, `.env.enterprise` (mode `0600`), Cloudflare D1 UUIDs, API tokens, OIDC client secrets, and Turnstile secrets are gitignored, never stored in this repository, and verified with `.gitleaks.toml` and CI hygiene checks.
- **XSS & ReDoS testing:** Markdown rendering, SSR permalinks, and OG cards are tested against adversarial XSS and ReDoS suites in `test/markdown-core.test.mjs` and `test/worker-seo-cards.test.mjs`.
