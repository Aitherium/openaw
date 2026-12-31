# openAW Developer & API Guide

Build **Worlds (`w/`)**, **Spaces (`s/`)**, and **Projects (`p/`)**, automate docs/tasks/members/GitHub sync, connect AI agents over Streamable HTTP MCP, and publish live web apps or `awpack` toolpacks through **openAW**.

- **Interactive Web Portal:** <https://www.openaw.org/developers>
- **Live OpenAPI 3.1 Schema:** <https://www.openaw.org/api/openapi.json>
- **MCP Discovery Manifest:** <https://www.openaw.org/.well-known/mcp.json>
- **Streamable HTTP MCP Endpoint:** `https://www.openaw.org/mcp`

---

## 1. Authentication

Every write endpoint and private workspace accepts standard HTTP Bearer tokens. Always include a descriptive `User-Agent` header in automated clients.

### Option A — Personal Access Token (`oaw_pat_...`)
Best for CI/CD pipelines, scripts, and MCP servers.
1. Sign in at <https://www.openaw.org>.
2. Open **Account → Settings → API & MCP Tokens** (or call `POST /api/tokens` from a signed-in browser session).
3. Choose `read` or `read write` scope (tokens expire after 90 days and can be revoked anytime).

### Option B — RFC 8628 Device Flow (`adk login`)
Best for local developer machines and agent harnesses:
```bash
adk login
```
Stores your AitherIdentity Bearer token in `~/.aither/auth.json`. openAW verifies it automatically via `Authorization: Bearer <access_token>`.

### Verify Auth
```bash
export OPENAW_TOKEN="oaw_pat_your_token_here"

curl -fsS "https://www.openaw.org/api/me" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "User-Agent: my-dev-tool/1.0"
```

---

## 2. Data Model: Worlds, Spaces & Projects

All three hierarchy levels share the unified `/api/projects` resource, differentiated by `world_link.entity_kind` and `world_link.parent_slug`:

| Entity | Prefix | `world_link` Config | Purpose |
| :--- | :--- | :--- | :--- |
| **World** | `w/<slug>` | `{ "entity_kind": "world", "is_org": true }` | Top-level organization, company, or open-source collective |
| **Space** | `s/<slug>` | `{ "entity_kind": "space", "parent_slug": "<world>" }` | Team room, community, or department nested inside a World |
| **Project** | `p/<slug>` | `{ "entity_kind": "project", "parent_slug": "<space>", "repos": [...] }` | Software repository, product, or package with Docs, Tasks, Milestones, and Releases |

### Key Fields on `POST /api/projects`
- `name` *(required, 2–60 chars)*: Display name.
- `slug` *(optional, 2–48 chars)*: URL slug (`[a-z0-9-]`); derived from `name` if omitted.
- `visibility`: `"private"` (default), `"unlisted"`, or `"public"`. Private entities return `404` to non-members.
- `group_kind`: `"community"` (default), `"team"`, or `"family"` (forces private + invite-only).
- `join_policy`: `"open"` or `"invite"`.
- `discussion_policy`: `"members"` or `"contributors"`.
- `repo`: Primary GitHub repository (`owner/repo`).
- `world_link`: `{ entity_kind, parent_slug, is_org, relay_channel, workspace_slug, repos }`.

---

## 3. Create & Manage Worlds, Spaces, and Projects

### Create a World → Space → Project Hierarchy
```bash
# 1. Create a World (w/acme-labs)
curl -fsS -X POST "https://www.openaw.org/api/projects" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -H "User-Agent: acme-cli/1.0" \
  -d '{
    "name": "Acme Labs",
    "slug": "acme-labs",
    "visibility": "public",
    "join_policy": "open",
    "description": "Open-source robotics and edge AI collective",
    "world_link": { "entity_kind": "world", "is_org": true }
  }'

# 2. Create a Space inside the World (s/acme-core)
curl -fsS -X POST "https://www.openaw.org/api/projects" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -H "User-Agent: acme-cli/1.0" \
  -d '{
    "name": "Core Engineering",
    "slug": "acme-core",
    "visibility": "private",
    "group_kind": "team",
    "world_link": { "entity_kind": "space", "parent_slug": "acme-labs" }
  }'

# 3. Create a Software Project with linked GitHub repos (p/acme-sdk)
curl -fsS -X POST "https://www.openaw.org/api/projects" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -H "User-Agent: acme-cli/1.0" \
  -d '{
    "name": "Acme SDK",
    "slug": "acme-sdk",
    "visibility": "public",
    "repo": "acme-labs/acme-sdk",
    "description": "TypeScript & Python SDK for Acme hardware",
    "world_link": {
      "entity_kind": "project",
      "parent_slug": "acme-core",
      "repos": [
        { "repo": "acme-labs/acme-sdk", "stack": "TypeScript", "status": "active" },
        { "repo": "acme-labs/acme-cli", "stack": "Rust", "status": "active" }
      ]
    }
  }'
```

### Update Metadata, Multi-Repo Bindings, Channels, Members & Invites
```bash
# Update project metadata (leads/owners)
curl -fsS -X PATCH "https://www.openaw.org/api/projects/acme-sdk" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "description": "v2 SDK with streaming MCP support", "visibility": "public" }'

# Bind multiple GitHub repositories
curl -fsS -X PUT "https://www.openaw.org/api/projects/acme-sdk/repos" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "primary_repo": "acme-labs/acme-sdk", "repos": ["acme-labs/acme-sdk", "acme-labs/acme-cli"] }'

# Create a channel
curl -fsS -X POST "https://www.openaw.org/api/projects/acme-sdk/channels" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "name": "releases", "type": "forum", "topic": "Release announcements and changelogs" }'

# Add a member by @login (roles: member | contributor | lead)
curl -fsS -X POST "https://www.openaw.org/api/projects/acme-sdk/members" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "login": "alex", "role": "lead" }'

# Create a shareable invite link
curl -fsS -X POST "https://www.openaw.org/api/projects/acme-sdk/invites" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "role": "member", "max_uses": 25 }'
```

### Docs, Tasks, Milestones & GitHub Sync
```bash
# Create a versioned Markdown doc page
curl -fsS -X POST "https://www.openaw.org/api/projects/acme-sdk/docs" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "title": "Quickstart", "slug": "quickstart", "content_md": "# Quickstart\n\nInstall with `npm i @acme/sdk`." }'

# Create a structured task with checklist items
curl -fsS -X POST "https://www.openaw.org/api/projects/acme-sdk/tasks" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "title": "Ship v1.2.0", "priority": "high", "lane": "in_progress", "checks": ["Tests pass", "Tag release"] }'

# Sync live GitHub Issues, PRs, and Releases into openAW
curl -fsS -X POST "https://www.openaw.org/api/projects/acme-sdk/github/sync" \
  -H "Authorization: Bearer $OPENAW_TOKEN"
```

---

## 4. Publish Software & Apps through openAW

### Lane 1 — Standalone Web Apps (`POST /api/studio/projects` → `/apps/<slug>`)
Publish self-contained web apps hosted directly on openAW with built-in cloud KV (`POST /api/studio/db`), AI inference (`POST /api/studio/ai`), MCP tool bridge (`POST /api/studio/mcp-call`), and automatic secret-leak linting (`PKA006`):

```bash
curl -fsS -X POST "https://www.openaw.org/api/studio/projects" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Acme Telemetry Console",
    "slug": "acme-console",
    "kind": "app",
    "visibility": "public",
    "prompt": "Live robotics telemetry dashboard",
    "connectors": ["openaw"],
    "html": "<!doctype html><html><body><h1>Acme Telemetry</h1></body></html>"
  }'
```

### Lane 2 — Isolated Edge Workers via Workers for Platforms (`POST /api/wfp/build` → `/wfp/<script>`)
Deploy isolated edge workers onto openAW's `openaw-apps` Cloudflare dispatch namespace (every worker gets `./_openaw/search` live edge search):

```bash
curl -fsS -X POST "https://www.openaw.org/api/wfp/build" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "workspace_slug": "acme-sdk",
    "name": "release-tracker",
    "title": "Acme Release Tracker",
    "prompt": "Interactive release tracker dashboard with version filter and changelog search"
  }'
```

### Lane 3 — `awpack` Toolpacks & Workspace App Store
Package agent tools and workspace apps with `awdk` and install apps into any workspace:

```bash
# Scaffold, validate, and build an awpack toolpack
adk pack new acme-tools
adk pack validate ./acme-tools
adk pack build ./acme-tools

# Browse available free open-source apps & manage workspace installs
curl -fsS "https://www.openaw.org/api/store/apps" -H "User-Agent: acme-cli/1.0"

curl -fsS -X POST "https://www.openaw.org/api/store/install" \
  -H "Authorization: Bearer $OPENAW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "workspace_id": "acme-sdk", "app_slug": "aither-nexus" }'

curl -fsS "https://www.openaw.org/api/store/installed?workspace_id=acme-sdk" \
  -H "Authorization: Bearer $OPENAW_TOKEN"
```

> **Non-Commercial Boundary:** `openaw.org` serves strictly free open-source apps (`price_cents === 0`) and community infrastructure. Commercial plans, paid packs, and Aither Pass live separately on <https://shop.aitherium.com/>.

---

## 5. Personal Agents (`/docs/agents`) & Headless GTM

- **Personal Agents Guide & Portable Blueprints:** <https://www.openaw.org/docs/agents> (`aither.agent.portable/v1` schema, T0/T1/T2 autonomy tiers, Hard T2 safety floor, and `/api/agent-portal/{templates,mine,agents}`).
- **Space Headless GTM API:** `GET /api/projects/<slug>/gtm/overview`, `POST /api/projects/<slug>/gtm/{companies,contacts,tickets,schemas,workflows}`, and `POST /api/projects/<slug>/gtm/objects/<schema>/records` (Private-Space ACLs, SSRF-hardened HMAC-SHA256 webhooks, and Decision Card gates).
- **Machine-Readable Health & AI Discovery:** <https://www.openaw.org/api/health> and <https://www.openaw.org/llms.txt>.

---

## 6. Connect AI Agents via MCP (`/mcp`) & Local Inference

Point Claude Code, Cursor, Codex, or `awdk` at `https://www.openaw.org/mcp`:

```json
{
  "mcpServers": {
    "openaw": {
      "type": "http",
      "url": "https://www.openaw.org/mcp",
      "headers": {
        "Authorization": "Bearer ${OPENAW_TOKEN}"
      }
    }
  }
}
```

When running against a local AitherOS workstation, route all local LLM calls through MicroScheduler (`https://127.0.0.1:8150/v1/models`, trusting the internal CA — never `verify=False`). Current verified local fleet models include `aitherzeal-35b` / `aitherzeal-35b-v3`, `aitherzeal-35b-engineer-mixed`, `bonsai2.5-27b`, and the load-balanced `aither-awzeal-pool` alias.

Inspect all live endpoints and MCP tools at any time via <https://www.openaw.org/developers> or `GET https://www.openaw.org/api/openapi.json`.
