# Security Policy

## Reporting a Vulnerability

**Please do not report security vulnerabilities in public GitHub issues, pull requests, or openAW chat channels.**

Report security issues privately through any of the following channels:

- **GitHub Security Advisories:** <https://github.com/Aitherium/openaw/security/advisories/new>
- **Email:** `security@aitherium.com` or `security@openaw.org`
- **RFC 9116 metadata:** <https://www.openaw.org/.well-known/security.txt>

Please include:

- Affected route, MCP tool, or component (e.g., `/api/*`, `/mcp`, `/auth/*`, SSR permalink rendering, Durable Object `ChannelRoom`)
- Minimal reproduction steps or proof-of-concept request
- Potential impact (e.g., cross-tenant Space ACL bypass, XSS/CSP bypass, auth/session confusion, SSRF)

## Response Targets

- **Acknowledgment:** within 48 hours
- **Triage & severity assessment:** within 5 business days
- **Coordinated disclosure:** we publish advisories on [Aitherium Security](https://www.openaw.org/p/aitherium-security) once a fix is deployed to `www.openaw.org` and released in `Aitherium/openaw`.

## Security Hardening in This Repository

- **Fail-closed authorization:** Private Spaces, admin approval queues, and Partner applications reject unauthenticated or non-member callers by default.
- **No committed credentials:** Live `wrangler.toml`, Cloudflare D1 UUIDs, API tokens, OIDC client secrets, and Turnstile secrets are never stored in this repository.
- **XSS & ReDoS testing:** Markdown rendering, SSR permalinks, and OG cards are tested against adversarial XSS and ReDoS suites in `test/markdown-core.test.mjs` and `test/worker-seo-cards.test.mjs`.
