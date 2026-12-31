// src/workspace-docs.js — Native Notion-Grade Workspace Docs, Nested Pages, Version History & GitHub Sync
// Modular D1 + REST + MCP backend for openAW workspaces (Notion / Confluence parity).
import { emitWorkspaceEvent } from "./workspace-realtime.js";

const docsTableReady = new WeakSet();
const autoDocsSyncAt = new Map();
const AUTO_DOCS_COOLDOWN_MS = 10 * 60 * 1000;

export async function ensureDocsTables(env) {
  if (!env || !env.DB || docsTableReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_docs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      parent_id TEXT,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '📄',
      content_md TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      source_url TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, slug)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_docs_proj ON workspace_docs(project_id, pinned DESC, position ASC, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_docs_parent ON workspace_docs(parent_id)`,
    `CREATE TABLE IF NOT EXISTS workspace_doc_revisions (
      id TEXT PRIMARY KEY,
      doc_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      content_md TEXT NOT NULL,
      edited_by TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_doc_rev_doc ON workspace_doc_revisions(doc_id, version DESC)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  docsTableReady.add(env.DB);
}

function slugifyDoc(raw) {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return s || "untitled";
}

function cleanIcon(v) {
  const s = String(v || "").trim();
  if (!s) return "📄";
  return Array.from(s).slice(0, 2).join("");
}

function cleanUrl(v) {
  if (v === null || v === void 0 || v === "") return null;
  const s = String(v).trim().slice(0, 400);
  if (!/^https?:\/\//i.test(s)) return null;
  return s;
}

function repoForProject(project) {
  const direct = String((project && project.repo_full_name) || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (/^[\w.-]+\/[\w.-]+$/.test(direct)) return direct;
  const desc = String((project && project.description) || "");
  const m = /github\.com\/([\w.-]+\/[\w.-]+)/i.exec(desc);
  if (m && m[1]) return m[1].replace(/[.,;)]+$/, "").replace(/\.git$/i, "");
  return null;
}

function canEditWorkspaceDocs({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (can("lead", { user, membership, project, env })) return true;
  if (membership && ["owner", "lead", "contributor", "member"].includes(membership.role)) return true;
  return false;
}

function formatDocSummary(row) {
  const body = String(row.content_md || "");
  const excerpt = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`[\]()!-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return {
    id: row.id,
    project_id: row.project_id,
    parent_id: row.parent_id || null,
    slug: row.slug,
    title: row.title,
    icon: row.icon || "📄",
    pinned: Boolean(row.pinned),
    source_url: row.source_url || null,
    position: Number(row.position || 0),
    version: Number(row.version || 1),
    excerpt,
    word_count: body.trim() ? body.trim().split(/\s+/).length : 0,
    created_by: row.created_by,
    updated_by: row.updated_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatDocFull(row) {
  return {
    ...formatDocSummary(row),
    content_md: String(row.content_md || "")
  };
}

function extractTitleFromMd(md, fallbackTitle) {
  const m = /^\s*#\s+(.+?)\s*$/m.exec(String(md || ""));
  if (m && m[1]) return m[1].replace(/[*_`~]/g, "").trim().slice(0, 160);
  return fallbackTitle;
}

const GITHUB_DOC_CANDIDATES = [
  { file: "README.md", slug: "readme", title: "Overview (README)", icon: "📘", pinned: 1, pos: 0 },
  { file: "ROADMAP.md", slug: "roadmap", title: "Roadmap", icon: "🗺️", pinned: 1, pos: 1 },
  { file: "ARCHITECTURE.md", slug: "architecture", title: "Architecture", icon: "🏗️", pinned: 0, pos: 2 },
  { file: "CONTRIBUTING.md", slug: "contributing", title: "Contributing", icon: "🤝", pinned: 0, pos: 3 },
  { file: "CHANGELOG.md", slug: "changelog", title: "Changelog", icon: "🚀", pinned: 0, pos: 4 }
];

export function createDocRoutes(deps) {
  const {
    json, fail, one, all, run, newId, nowIso, readJson,
    can, isSiteAdmin, loadProject, membershipOf, audit, projectGithubToken
  } = deps;

  async function requireRead(env, user, slug) {
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
    return { project, membership };
  }

  async function requireEdit(env, user, slug) {
    if (!user) fail(401, "auth_required", "Sign in to edit workspace docs");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
    if (!canEditWorkspaceDocs({ user, membership, project, can, isSiteAdmin, env })) {
      fail(403, "forbidden", "Join this workspace to create or edit docs");
    }
    return { project, membership };
  }

  async function findDoc(env, projectId, docSlugOrId) {
    const key = String(docSlugOrId || "").trim();
    if (!key) return null;
    return await one(
      env,
      "SELECT * FROM workspace_docs WHERE project_id = ? AND (slug = ? OR id = ?) LIMIT 1",
      projectId, key.toLowerCase(), key
    );
  }

  async function uniqueSlug(env, projectId, desired) {
    const base = slugifyDoc(desired);
    const existing = await all(env, "SELECT slug FROM workspace_docs WHERE project_id = ?", projectId);
    const taken = new Set(existing.map((r) => String(r.slug || "").toLowerCase()));
    if (!taken.has(base)) return base;
    for (let i = 2; i < 200; i++) {
      const cand = `${base.slice(0, 66)}-${i}`;
      if (!taken.has(cand)) return cand;
    }
    return `${base.slice(0, 60)}-${Date.now().toString(36)}`;
  }

  async function fetchRawGithubDoc(repo, file, headers) {
    for (const branch of ["main", "master"]) {
      try {
        const res = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/${file}`, {
          headers,
          signal: AbortSignal.timeout(4500)
        });
        if (!res.ok) continue;
        const text = await res.text();
        if (text && text.trim().length > 10) {
          return {
            branch,
            content: text.slice(0, 120000),
            url: `https://github.com/${repo}/blob/${branch}/${file}`
          };
        }
      } catch {}
    }
    return null;
  }

  async function syncGithubIntoDocs(env, project, actorLogin, { throwOnError = false } = {}) {
    const repo = repoForProject(project);
    if (!repo) {
      if (throwOnError) fail(400, "no_repo_linked", `No GitHub repository is linked to ${project.name} yet.`);
      return { ok: false, repo: null, docs_synced: 0, note: "no_repo_linked" };
    }
    await ensureDocsTables(env);
    const rawHeaders = { "user-agent": "openAW-DocsSync/1.0" };
    const projTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
    if (projTok) rawHeaders.authorization = `Bearer ${projTok}`;

    const results = await Promise.all(
      GITHUB_DOC_CANDIDATES.map(async (cand) => {
        const got = await fetchRawGithubDoc(repo, cand.file, rawHeaders);
        return got ? { cand, got } : null;
      })
    );

    const now = nowIso();
    let synced = 0;
    const editor = actorLogin || "github-sync";

    for (const item of results) {
      if (!item) continue;
      const { cand, got } = item;
      const title = extractTitleFromMd(got.content, cand.title);
      const existing = await one(env, "SELECT * FROM workspace_docs WHERE project_id = ? AND slug = ?", project.id, cand.slug);
      if (existing) {
        if (existing.content_md !== got.content || existing.title !== title || existing.source_url !== got.url) {
          const nextVer = Number(existing.version || 1) + 1;
          await run(
            env,
            `UPDATE workspace_docs
               SET title = ?, content_md = ?, source_url = ?, version = ?, updated_by = ?, updated_at = ?
             WHERE id = ?`,
            title, got.content, got.url, nextVer, editor, now, existing.id
          );
          await run(
            env,
            `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
             VALUES (?,?,?,?,?,?,?,?,?)`,
            newId("drev"), existing.id, project.id, nextVer, title, got.content, editor, `Synced ${cand.file} from github.com/${repo}`, now
          );
        }
      } else {
        const id = newId("doc");
        await run(
          env,
          `INSERT INTO workspace_docs (
             id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version,
             created_by, updated_by, created_at, updated_at
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          id, project.id, null, cand.slug, title, cand.icon, got.content, cand.pinned, got.url, cand.pos, 1,
          editor, editor, now, now
        );
        await run(
          env,
          `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          newId("drev"), id, project.id, 1, title, got.content, editor, `Imported ${cand.file} from github.com/${repo}`, now
        );
      }
      synced++;
    }

    autoDocsSyncAt.set(project.id, Date.now());
    return {
      ok: true,
      repo,
      docs_synced: synced,
      note: synced === 0 ? `No root Markdown docs (README.md/ROADMAP.md/ARCHITECTURE.md) found in github.com/${repo}` : null
    };
  }

  async function buildDocsList(env, project, membership, user, qFilter) {
    const rows = await all(
      env,
      "SELECT * FROM workspace_docs WHERE project_id = ? ORDER BY pinned DESC, position ASC, updated_at DESC",
      project.id
    );
    const q = String(qFilter || "").trim().toLowerCase();
    const filtered = q
      ? rows.filter((r) => `${r.title} ${r.slug} ${r.content_md || ""}`.toLowerCase().includes(q))
      : rows;
    return {
      project: project.slug,
      repo: repoForProject(project),
      docs: filtered.map(formatDocSummary),
      total: rows.length,
      can_edit: canEditWorkspaceDocs({ user, membership, project, can, isSiteAdmin, env })
    };
  }

  async function seedPlatformDocsIfNeeded(env, project) {
    if (!project || String(project.slug || "").toLowerCase() !== "openaw") return;
    const seeds = [
      {
        slug: "personal-agents",
        title: "Personal Agents Guide & Portable Blueprints",
        icon: "✦",
        pinned: 1,
        pos: 0,
        source_url: "https://www.openaw.org/docs/agents",
        content_md: [
          "# Personal Agents on openAW",
          "",
          "Creating an agent happens **interactively inside the openAW chat** — click **✦ Create Your Agent** (or open [/?create-agent=1](/?create-agent=1)), describe what you want off your plate in plain English, assign it to a **World, Space, or Project** (or keep it Personal), test it live, save to your account, or export a portable `.aither-agent.json` blueprint.",
          "",
          "## Autonomy Tiers & Hard T2 Safety Floor",
          "- **T2 · Ask First (Full Control):** Prepares every draft, reply, or action and waits for your tap.",
          "- **T1 · 60-Second Morning Brief (Recommended):** Organizes overnight updates into one calm daily brief you approve in 1 click.",
          "- **T0 · Quiet Autopilot with Receipts:** Safe routine tasks run quietly with timestamped, undoable receipts.",
          "- **Hard T2 Floor:** `external_send`, `delete_data`, `security_patch`, and `billing_write` always require explicit human approval.",
          "",
          "## Portable Blueprint Schema & Full Reference",
          "- Read the full interactive schema, REST API table, and Android/Desktop/`awdk` import commands on [/docs/agents](/docs/agents).",
          "- Import locally via CLI: `pip install awdk && adk agent import my-agent.aither-agent.json`"
        ].join("\n")
      },
      {
        slug: "developers-api",
        title: "Developers, Worlds/Spaces/Projects & API Reference",
        icon: "⌘",
        pinned: 1,
        pos: 1,
        source_url: "https://www.openaw.org/developers",
        content_md: [
          "# openAW Developers — Worlds, Spaces, Projects & MCP",
          "",
          "Every surface on openAW is backed by an edge-native REST API, OpenAPI 3.1 schema (`/api/openapi.json`), and Streamable HTTP MCP server (`/mcp`).",
          "",
          "## Hierarchy",
          "- **Worlds (`w/`):** Top-level sovereign workspaces and ecosystems.",
          "- **Spaces (`s/`):** Focused communities, teams, docs, chat, and agent rosters.",
          "- **Projects (`p/`):** Public or private software, docs, tasks, and GitHub-synced repositories.",
          "",
          "## Full Reference",
          "- Open the live Interactive API Explorer and MCP Tool Catalog at [/developers](/developers).",
          "- Authenticate via Personal Access Token (`oaw_pat_...`) or RFC 8628 device flow (`adk login`)."
        ].join("\n")
      }
    ];
    const now = nowIso();
    for (const s of seeds) {
      const ex = await one(env, "SELECT id FROM workspace_docs WHERE project_id = ? AND slug = ?", project.id, s.slug);
      if (ex) continue;
      const id = newId("doc");
      await run(
        env,
        `INSERT INTO workspace_docs (
           id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version,
           created_by, updated_by, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, project.id, null, s.slug, s.title, s.icon, s.content_md, s.pinned, s.source_url, s.pos, 1,
        "openaw", "openaw", now, now
      );
    }
  }

  return [
    ["GET", /^\/api\/projects\/([\w-]+)\/docs$/, async ({ env, url, user }, slug) => {
      const { project, membership } = await requireRead(env, user, slug);
      await ensureDocsTables(env);
      await seedPlatformDocsIfNeeded(env, project).catch(() => null);

      const repo = repoForProject(project);
      let syncNote = null;
      if (repo && project.visibility === "public") {
        const lastAt = autoDocsSyncAt.get(project.id) || 0;
        const wantForce = url.searchParams.get("sync") === "github";
        if (wantForce || (Date.now() - lastAt) > AUTO_DOCS_COOLDOWN_MS) {
          const existing = await one(env, "SELECT COUNT(*) AS n FROM workspace_docs WHERE project_id = ?", project.id);
          if (wantForce || !existing || Number(existing.n || 0) === 0) {
            const sr = await syncGithubIntoDocs(env, project, (user && user.login) || "github-sync", { throwOnError: false }).catch(() => null);
            if (sr && sr.note) syncNote = sr.note;
          } else {
            autoDocsSyncAt.set(project.id, Date.now());
          }
        }
      }

      const payload = await buildDocsList(env, project, membership, user, url.searchParams.get("q"));
      if (syncNote) payload.sync_note = syncNote;
      return json(payload);
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/docs\/sync-github$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to sync GitHub docs");
      const { project, membership } = await requireRead(env, user, slug);
      if (project.visibility !== "public" && !canEditWorkspaceDocs({ user, membership, project, can, isSiteAdmin, env })) {
        fail(403, "forbidden", "Join this workspace to sync GitHub docs");
      }
      const sr = await syncGithubIntoDocs(env, project, user.login || user.id, { throwOnError: true });
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "doc.sync_github",
        targetId: sr.repo,
        detail: `${sr.docs_synced} docs synced`
      });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "docs",
        eventType: "docs.synced",
        entityKind: "doc",
        entityId: sr.repo || project.slug,
        actor: user,
        payload: { repo: sr.repo, docs_synced: sr.docs_synced }
      });
      const payload = await buildDocsList(env, project, membership, user, "");
      return json({ ...sr, ...payload });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/docs$/, async ({ req, env, user }, slug) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const body = await readJson(req);
      const title = String(body.title || "").trim().slice(0, 160);
      if (!title) fail(400, "invalid", "Document title is required");

      const content_md = String(body.content_md ?? body.content ?? "").slice(0, 120000);
      const icon = cleanIcon(body.icon);
      const pinned = body.pinned ? 1 : 0;
      const source_url = cleanUrl(body.source_url);
      let parent_id = body.parent_id ? String(body.parent_id).trim() : null;
      if (parent_id) {
        const parent = await one(env, "SELECT id FROM workspace_docs WHERE id = ? AND project_id = ?", parent_id, project.id);
        if (!parent) fail(400, "invalid_parent", "Parent document not found in this workspace");
      }

      const docSlug = await uniqueSlug(env, project.id, body.slug || title);
      const maxPos = await one(env, "SELECT COALESCE(MAX(position), -1) AS m FROM workspace_docs WHERE project_id = ?", project.id);
      const position = Number.isFinite(Number(body.position)) ? Number(body.position) : Number((maxPos && maxPos.m) ?? -1) + 1;
      const now = nowIso();
      const id = newId("doc");
      const actor = user.login || user.id;
      const summary = String(body.summary || "Created page").trim().slice(0, 200);

      await run(
        env,
        `INSERT INTO workspace_docs (
           id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version,
           created_by, updated_by, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, project.id, parent_id, docSlug, title, icon, content_md, pinned, source_url, position, 1,
        actor, actor, now, now
      );
      await run(
        env,
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        newId("drev"), id, project.id, 1, title, content_md, actor, summary, now
      );
      await audit(env, { projectId: project.id, actorId: user.id, action: "doc.create", targetId: id, detail: docSlug });
      const created = await one(env, "SELECT * FROM workspace_docs WHERE id = ?", id);
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "docs",
        eventType: "doc.created",
        entityKind: "doc",
        entityId: id,
        actor: user,
        payload: { doc_id: id, slug: docSlug, title, version: 1 }
      });
      return json({ doc: formatDocFull(created) }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/docs\/([\w-]+)$/, async ({ env, user }, slug, docKey) => {
      const { project, membership } = await requireRead(env, user, slug);
      await ensureDocsTables(env);
      const doc = await findDoc(env, project.id, docKey);
      if (!doc) fail(404, "not_found", "Document not found");
      const revisions = await all(
        env,
        "SELECT id, version, title, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? ORDER BY version DESC LIMIT 20",
        doc.id
      );
      return json({
        project: project.slug,
        doc: formatDocFull(doc),
        revisions,
        can_edit: canEditWorkspaceDocs({ user, membership, project, can, isSiteAdmin, env })
      });
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/docs\/([\w-]+)$/, async ({ req, env, user }, slug, docKey) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const existing = await findDoc(env, project.id, docKey);
      if (!existing) fail(404, "not_found", "Document not found");
      const body = await readJson(req);

      const title = body.title !== void 0 ? String(body.title || "").trim().slice(0, 160) : existing.title;
      if (!title) fail(400, "invalid", "Document title cannot be empty");
      const content_md = body.content_md !== void 0
        ? String(body.content_md || "").slice(0, 120000)
        : (body.content !== void 0 ? String(body.content || "").slice(0, 120000) : existing.content_md);
      const icon = body.icon !== void 0 ? cleanIcon(body.icon) : existing.icon;
      const pinned = body.pinned !== void 0 ? (body.pinned ? 1 : 0) : existing.pinned;
      const source_url = body.source_url !== void 0 ? cleanUrl(body.source_url) : existing.source_url;
      let parent_id = existing.parent_id;
      if (body.parent_id !== void 0) {
        parent_id = body.parent_id ? String(body.parent_id).trim() : null;
        if (parent_id === existing.id) fail(400, "invalid_parent", "A document cannot be its own parent");
        if (parent_id) {
          const parent = await one(env, "SELECT id FROM workspace_docs WHERE id = ? AND project_id = ?", parent_id, project.id);
          if (!parent) fail(400, "invalid_parent", "Parent document not found in this workspace");
        }
      }
      const position = body.position !== void 0 && Number.isFinite(Number(body.position)) ? Number(body.position) : existing.position;
      const changedContent = title !== existing.title || content_md !== existing.content_md;
      const nextVer = changedContent ? Number(existing.version || 1) + 1 : Number(existing.version || 1);
      const now = nowIso();
      const actor = user.login || user.id;
      const summary = String(body.summary || "Updated page").trim().slice(0, 200);

      await run(
        env,
        `UPDATE workspace_docs
           SET parent_id = ?, title = ?, icon = ?, content_md = ?, pinned = ?, source_url = ?, position = ?,
               version = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`,
        parent_id, title, icon, content_md, pinned, source_url, position, nextVer, actor, now, existing.id
      );
      if (changedContent) {
        await run(
          env,
          `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          newId("drev"), existing.id, project.id, nextVer, title, content_md, actor, summary, now
        );
      }
      await audit(env, { projectId: project.id, actorId: user.id, action: "doc.update", targetId: existing.id, detail: `v${nextVer}` });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "docs",
        eventType: "doc.updated",
        entityKind: "doc",
        entityId: existing.id,
        actor: user,
        payload: { doc_id: existing.id, slug: existing.slug, title, version: nextVer, summary }
      });
      const updated = await one(env, "SELECT * FROM workspace_docs WHERE id = ?", existing.id);
      const revisions = await all(
        env,
        "SELECT id, version, title, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? ORDER BY version DESC LIMIT 20",
        existing.id
      );
      return json({ doc: formatDocFull(updated), revisions });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/docs\/([\w-]+)\/restore$/, async ({ req, env, user }, slug, docKey) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const existing = await findDoc(env, project.id, docKey);
      if (!existing) fail(404, "not_found", "Document not found");
      const body = await readJson(req);
      const revId = String(body.revision_id || "").trim();
      if (!revId) fail(400, "invalid", "revision_id is required");
      const rev = await one(env, "SELECT * FROM workspace_doc_revisions WHERE id = ? AND doc_id = ?", revId, existing.id);
      if (!rev) fail(404, "not_found", "Revision not found");

      const nextVer = Number(existing.version || 1) + 1;
      const now = nowIso();
      const actor = user.login || user.id;
      await run(
        env,
        "UPDATE workspace_docs SET title = ?, content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?",
        rev.title, rev.content_md, nextVer, actor, now, existing.id
      );
      await run(
        env,
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        newId("drev"), existing.id, project.id, nextVer, rev.title, rev.content_md, actor, `Restored v${rev.version}`, now
      );
      await audit(env, { projectId: project.id, actorId: user.id, action: "doc.restore", targetId: existing.id, detail: `v${rev.version}->v${nextVer}` });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "docs",
        eventType: "doc.restored",
        entityKind: "doc",
        entityId: existing.id,
        actor: user,
        payload: { doc_id: existing.id, slug: existing.slug, restored_from: rev.version, version: nextVer }
      });
      const updated = await one(env, "SELECT * FROM workspace_docs WHERE id = ?", existing.id);
      const revisions = await all(
        env,
        "SELECT id, version, title, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? ORDER BY version DESC LIMIT 20",
        existing.id
      );
      return json({ doc: formatDocFull(updated), revisions });
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/docs\/([\w-]+)$/, async ({ env, user }, slug, docKey) => {
      const { project, membership } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const existing = await findDoc(env, project.id, docKey);
      if (!existing) fail(404, "not_found", "Document not found");
      const isLeadOrAdmin = can("lead", { user, membership, project, env }) || (typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
      const actor = user.login || user.id;
      if (!isLeadOrAdmin && existing.created_by !== actor && existing.created_by !== user.id) {
        fail(403, "forbidden", "Only the page creator or a workspace lead can delete pages");
      }
      // Re-parent any child pages cleanly so no sub-pages are orphaned.
      await run(env, "UPDATE workspace_docs SET parent_id = ? WHERE parent_id = ? AND project_id = ?", existing.parent_id || null, existing.id, project.id);
      await run(env, "DELETE FROM workspace_doc_revisions WHERE doc_id = ? AND project_id = ?", existing.id, project.id);
      await run(env, "DELETE FROM workspace_docs WHERE id = ? AND project_id = ?", existing.id, project.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "doc.delete", targetId: existing.id, detail: existing.slug });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "docs",
        eventType: "doc.deleted",
        entityKind: "doc",
        entityId: existing.id,
        actor: user,
        payload: { doc_id: existing.id, slug: existing.slug, title: existing.title }
      });
      return json({ ok: true, deleted: existing.slug });
    }]
  ];
}

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const DOC_MCP_TOOLS = [
  {
    name: "list_docs",
    title: "List workspace docs & pages",
    description: "List or search native Notion-style documentation pages in an openAW project (auto-syncs linked GitHub Markdown docs when empty).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug, e.g. aither-awzeal-core" },
        q: { type: "string", description: "Optional search filter across titles and Markdown content" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "read_doc",
    title: "Read a workspace doc page & revision history",
    description: "Read the full Markdown body and version history of a specific page inside an openAW project.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        doc: { type: "string", description: "Document slug (e.g. readme, architecture) or doc ID" }
      },
      required: ["project", "doc"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "upsert_doc",
    title: "Create or update a workspace doc page",
    description: "Create a new Notion-style Markdown page (or update an existing page by slug, recording an immutable revision snapshot). Requires write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        slug: { type: "string", description: "Optional page slug; if it already exists, updates that page" },
        title: { type: "string", minLength: 1, maxLength: 160 },
        content_md: { type: "string", maxLength: 120000 },
        icon: { type: "string", description: "Single emoji icon, e.g. 📘" },
        parent_id: { type: "string", description: "Optional parent doc ID for nested sub-pages" },
        pinned: { type: "boolean" },
        summary: { type: "string", description: "Short revision summary" }
      },
      required: ["project", "title", "content_md"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "sync_docs_github",
    title: "Sync GitHub Markdown docs into workspace Docs",
    description: "Pull README.md, ROADMAP.md, ARCHITECTURE.md, CONTRIBUTING.md, and CHANGELOG.md from the project's linked GitHub repo into native openAW Docs. Requires write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: wr
  }
];

export async function handleDocMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = appOrigin(env) || "https://www.openaw.org";
  if (name === "list_docs") {
    const slug = need(args.project, "project");
    const qs = typeof args.q === "string" && args.q.trim() ? `?q=${encodeURIComponent(args.q.trim())}` : "";
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/docs${qs}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "read_doc") {
    const slug = need(args.project, "project");
    const docKey = need(args.doc, "doc");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/docs/${encodeURIComponent(docKey)}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "upsert_doc") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to edit workspace docs.");
    const slug = need(args.project, "project");
    const targetSlug = typeof args.slug === "string" && args.slug.trim() ? slugifyDoc(args.slug) : null;
    if (targetSlug) {
      let exists = false;
      try {
        const checkReq = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/docs/${encodeURIComponent(targetSlug)}`, { method: "GET" });
        const checkRes = await handleApi(checkReq, env, ctx, new URL(checkReq.url), user);
        exists = checkRes && checkRes.status === 200;
      } catch {
        exists = false;
      }
      if (exists) {
        const patchReq = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/docs/${encodeURIComponent(targetSlug)}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: args.title,
            content_md: args.content_md,
            ...(args.icon !== void 0 ? { icon: args.icon } : {}),
            ...(args.parent_id !== void 0 ? { parent_id: args.parent_id } : {}),
            ...(args.pinned !== void 0 ? { pinned: args.pinned } : {}),
            summary: args.summary || "Updated via MCP"
          })
        });
        const patchRes = await handleApi(patchReq, env, ctx, new URL(patchReq.url), user);
        return await patchRes.json();
      }
    }
    const postReq = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/docs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug: targetSlug || undefined,
        title: need(args.title, "title"),
        content_md: String(args.content_md || ""),
        icon: args.icon,
        parent_id: args.parent_id || null,
        pinned: Boolean(args.pinned),
        summary: args.summary || "Created via MCP"
      })
    });
    const postRes = await handleApi(postReq, env, ctx, new URL(postReq.url), user);
    return await postRes.json();
  }
  if (name === "sync_docs_github") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to sync docs.");
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/docs/sync-github`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  return null;
}

export const DOC_OPENAPI_PATHS = {
  "/api/projects/{slug}/docs": {
    get: { summary: "List or search native Notion-style workspace docs & nested pages (auto-syncs linked GitHub Markdown docs when empty)" },
    post: { summary: "Create a native Markdown page or nested sub-page with version history" }
  },
  "/api/projects/{slug}/docs/sync-github": {
    post: { summary: "Sync README.md, ROADMAP.md, ARCHITECTURE.md, CONTRIBUTING.md, and CHANGELOG.md from GitHub into native workspace docs" }
  },
  "/api/projects/{slug}/docs/{doc}": {
    get: { summary: "Read a workspace doc page and its revision history" },
    patch: { summary: "Update a workspace doc page and record a new revision snapshot" },
    delete: { summary: "Delete a workspace doc page (re-parents child pages cleanly)" }
  },
  "/api/projects/{slug}/docs/{doc}/restore": {
    post: { summary: "Restore a workspace doc page to a previous revision snapshot" }
  }
};
