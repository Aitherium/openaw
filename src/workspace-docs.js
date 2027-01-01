// src/workspace-docs.js — Native Notion-Grade Workspace Docs, Nested Pages, Version History & GitHub Sync
// Modular D1 + REST + MCP backend for openAW workspaces (Notion / Confluence parity).
import { emitWorkspaceEvent } from "./workspace-realtime.js";
import { isInternalDiagnosticSource } from "./a30-search-client.js";

const docsTableReady = new WeakSet();
const autoDocsSyncAt = new Map();
const AUTO_DOCS_COOLDOWN_MS = 10 * 60 * 1000;

export function normalizeSavedSources(rawSources, max = 20) {
  if (!Array.isArray(rawSources)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of rawSources) {
    let item = raw;
    if (typeof raw === "string") {
      const s = raw.trim();
      if (!s) continue;
      item = { url: s, title: s };
    }
    if (!item || typeof item !== "object") continue;
    if (isInternalDiagnosticSource(item)) continue;
    const url = cleanUrl(item.url || item.href || "");
    if (!url) continue;
    const key = url.toLowerCase().replace(/\/+$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    let fallbackHost = url;
    try {
      fallbackHost = new URL(url).hostname.replace(/^www\./, "");
    } catch {}
    const title = String(item.title || item.name || fallbackHost).replace(/[\r\n[\]]+/g, " ").trim().slice(0, 180) || fallbackHost;
    out.push({ title, url });
    if (out.length >= max) break;
  }
  return out;
}

export function formatSourcesMarkdown(rawSources, existingMd = "") {
  const sources = normalizeSavedSources(rawSources);
  if (!sources.length) return { markdown: String(existingMd || ""), sources_saved: 0, first_url: null };
  const base = String(existingMd || "").trimEnd();
  const baseLow = base.toLowerCase();
  const missing = sources.filter((s) => !baseLow.includes(s.url.toLowerCase()));
  if (!missing.length) {
    return { markdown: base, sources_saved: sources.length, first_url: sources[0].url };
  }
  const hasHeading = /(?:^|\n)#{1,3}\s+sources\b/i.test(base);
  const lines = missing.map((s, idx) => `${idx + 1}. [${s.title}](${s.url})`).join("\n");
  const block = hasHeading ? `\n${lines}` : `\n\n## Sources\n${lines}`;
  const combined = base ? `${base}${block}` : `## Sources\n${lines}`;
  return { markdown: combined, sources_saved: sources.length, first_url: sources[0].url };
}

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
    `CREATE INDEX IF NOT EXISTS idx_ws_doc_rev_doc ON workspace_doc_revisions(doc_id, version DESC)`,
    `CREATE TABLE IF NOT EXISTS workspace_doc_mirrors (
      project_id TEXT PRIMARY KEY,
      repo TEXT NOT NULL,
      branch TEXT NOT NULL DEFAULT 'main',
      docs_dir TEXT NOT NULL DEFAULT 'docs',
      auto_mirror INTEGER NOT NULL DEFAULT 1,
      last_sync_at TEXT,
      last_mirror_at TEXT,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS openaw_automations (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      project_id TEXT NOT NULL DEFAULT '',
      project_slug TEXT NOT NULL DEFAULT 'openaw',
      name TEXT NOT NULL,
      schedule TEXT NOT NULL DEFAULT '0 9 * * *',
      action_kind TEXT NOT NULL DEFAULT 'prompt',
      prompt TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_run_at TEXT,
      last_status TEXT NOT NULL DEFAULT '',
      last_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_auto_owner ON openaw_automations(owner_user_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS openaw_automation_runs (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      project_slug TEXT NOT NULL DEFAULT 'openaw',
      status TEXT NOT NULL DEFAULT 'ok',
      summary TEXT NOT NULL DEFAULT '',
      artifact_id TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_auto_runs ON openaw_automation_runs(automation_id, started_at DESC)`,
    `CREATE TABLE IF NOT EXISTS openaw_artifacts (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      project_id TEXT NOT NULL DEFAULT '',
      project_slug TEXT NOT NULL DEFAULT 'openaw',
      thread_id TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'private',
      kind TEXT NOT NULL DEFAULT 'markdown',
      title TEXT NOT NULL,
      content_md TEXT NOT NULL DEFAULT '',
      doc_slug TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_art_owner ON openaw_artifacts(owner_user_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_art_proj ON openaw_artifacts(project_id, scope, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS openaw_feedback (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT '',
      user_login TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      details TEXT NOT NULL,
      allow_email INTEGER NOT NULL DEFAULT 0,
      context_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`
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

function normalizeGithubRepo(raw) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleaned)) return null;
  if (cleaned.includes("..")) return null;
  return cleaned;
}

function normalizeMirrorBranch(raw) {
  const s = String(raw || "main").trim().replace(/^refs\/heads\//, "");
  if (!s || s.length > 80 || s.includes("..") || !/^[A-Za-z0-9._/-]+$/.test(s)) return null;
  return s;
}

function normalizeMirrorDir(raw) {
  const s = String(raw ?? "docs").trim().replace(/^\/+|\/+$/g, "");
  if (!s) return "";
  if (s.length > 120 || s.includes("..") || !/^[A-Za-z0-9._/-]+$/.test(s)) return null;
  return s;
}

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function repoForProject(project) {
  const direct = normalizeGithubRepo(project && project.repo_full_name);
  if (direct) return direct;
  const desc = String((project && project.description) || "");
  const m = /github\.com\/([\w.-]+\/[\w.-]+)/i.exec(desc);
  if (m && m[1]) return normalizeGithubRepo(m[1].replace(/[.,;)]+$/, ""));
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

  async function getDocMirrorConfig(env, projectId) {
    if (!env || !env.DB || !projectId) return null;
    await ensureDocsTables(env);
    const row = await one(env, "SELECT * FROM workspace_doc_mirrors WHERE project_id = ?", projectId);
    if (!row) return null;
    return {
      project_id: row.project_id,
      repo: row.repo,
      branch: row.branch || "main",
      docs_dir: row.docs_dir ?? "docs",
      auto_mirror: Number(row.auto_mirror || 0) === 1,
      last_sync_at: row.last_sync_at || null,
      last_mirror_at: row.last_mirror_at || null,
      updated_by: row.updated_by || null,
      updated_at: row.updated_at || null
    };
  }

  async function mirrorDocToGithub(env, project, doc, actorLogin, cfgOverride = null) {
    const cfg = cfgOverride || await getDocMirrorConfig(env, project.id);
    if (!cfg || !cfg.repo) return { mirrored: false, reason: "no_mirror_configured" };
    const tok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
    if (!tok) return { mirrored: false, reason: "github_token_required", repo: cfg.repo };

    const relPath = cfg.docs_dir ? `${cfg.docs_dir}/${doc.slug}.md` : `${doc.slug}.md`;
    const encPath = relPath.split("/").map(encodeURIComponent).join("/");
    const apiHeaders = {
      "accept": "application/vnd.github+json",
      "authorization": `Bearer ${tok}`,
      "user-agent": "openAW-DocsSync/1.0",
      "x-github-api-version": "2022-11-28"
    };

    let existingSha = null;
    try {
      const getRes = await fetch(
        `https://api.github.com/repos/${cfg.repo}/contents/${encPath}?ref=${encodeURIComponent(cfg.branch)}`,
        { headers: apiHeaders, redirect: "error", signal: AbortSignal.timeout(6000) }
      );
      if (getRes.ok) {
        const cur = await getRes.json().catch(() => null);
        if (cur && typeof cur.sha === "string") existingSha = cur.sha;
      }
    } catch {}

    try {
      const putRes = await fetch(
        `https://api.github.com/repos/${cfg.repo}/contents/${encPath}`,
        {
          method: "PUT",
          headers: { ...apiHeaders, "content-type": "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            message: `docs(openaw): sync ${String(doc.title || doc.slug).slice(0, 72)} from w/${project.slug} (@${actorLogin || "member"})`,
            content: encodeUtf8Base64(doc.content_md || ""),
            branch: cfg.branch,
            ...(existingSha ? { sha: existingSha } : {})
          })
        }
      );
      if (!putRes.ok) {
        return { mirrored: false, reason: "github_write_failed", status: putRes.status, repo: cfg.repo, path: relPath };
      }
      const data = await putRes.json().catch(() => ({}));
      const now = nowIso();
      await run(env, "UPDATE workspace_doc_mirrors SET last_mirror_at = ? WHERE project_id = ?", now, project.id);
      return {
        mirrored: true,
        repo: cfg.repo,
        branch: cfg.branch,
        path: relPath,
        html_url: (data && data.content && data.content.html_url) || `https://github.com/${cfg.repo}/blob/${cfg.branch}/${relPath}`,
        commit_url: (data && data.commit && data.commit.html_url) || null
      };
    } catch {
      return { mirrored: false, reason: "github_network_error", repo: cfg.repo, path: relPath };
    }
  }

  async function fetchRawGithubDoc(repo, file, headers, preferredBranch = null) {
    const branches = [];
    for (const b of [preferredBranch, "main", "master", "develop"]) {
      if (b && !branches.includes(b)) branches.push(b);
    }
    for (const branch of branches) {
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

  async function fetchGithubDirDocs(repo, docsDir, branch, headers) {
    if (!docsDir) return [];
    const encDir = docsDir.split("/").map(encodeURIComponent).join("/");
    try {
      const res = await fetch(
        `https://api.github.com/repos/${repo}/contents/${encDir}?ref=${encodeURIComponent(branch || "main")}`,
        {
          headers: { ...headers, "accept": "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
          signal: AbortSignal.timeout(5000)
        }
      );
      if (!res.ok) return [];
      const items = await res.json().catch(() => null);
      if (!Array.isArray(items)) return [];
      const mdFiles = items
        .filter((it) => it && it.type === "file" && /\.(md|markdown)$/i.test(String(it.name || "")) && Number(it.size || 0) <= 120000)
        .slice(0, 25);
      const fetched = await Promise.all(
        mdFiles.map(async (it) => {
          const filePath = String(it.path || `${docsDir}/${it.name}`);
          const baseName = String(it.name || "").replace(/\.(md|markdown)$/i, "");
          const slug = slugifyDoc(baseName);
          const got = await fetchRawGithubDoc(repo, filePath, headers, branch);
          if (!got) return null;
          return {
            cand: { file: filePath, slug, title: baseName.replace(/[_-]+/g, " "), icon: "📄", pinned: 0, pos: 50 },
            got
          };
        })
      );
      return fetched.filter(Boolean);
    } catch {
      return [];
    }
  }

  async function syncGithubIntoDocs(env, project, actorLogin, { throwOnError = false, repoOverride = null, branchOverride = null, docsDirOverride = null } = {}) {
    await ensureDocsTables(env);
    const mirrorCfg = await getDocMirrorConfig(env, project.id);
    const repo = normalizeGithubRepo(repoOverride) || (mirrorCfg && mirrorCfg.repo) || repoForProject(project);
    if (!repo) {
      if (throwOnError) fail(400, "no_repo_linked", `No GitHub repository is linked to ${project.name} yet.`);
      return { ok: false, repo: null, docs_synced: 0, note: "no_repo_linked" };
    }
    const preferredBranch = normalizeMirrorBranch(branchOverride || (mirrorCfg && mirrorCfg.branch) || "main") || "main";
    const docsDir = docsDirOverride !== null ? normalizeMirrorDir(docsDirOverride) : ((mirrorCfg && mirrorCfg.docs_dir) || "docs");
    const rawHeaders = { "user-agent": "openAW-DocsSync/1.0" };
    const projTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
    if (projTok) rawHeaders.authorization = `Bearer ${projTok}`;

    const [rootResults, dirResults] = await Promise.all([
      Promise.all(
        GITHUB_DOC_CANDIDATES.map(async (cand) => {
          const got = await fetchRawGithubDoc(repo, cand.file, rawHeaders, preferredBranch);
          return got ? { cand, got } : null;
        })
      ),
      docsDir ? fetchGithubDirDocs(repo, docsDir, preferredBranch, rawHeaders) : Promise.resolve([])
    ]);
    const seenSlugs = new Set();
    const results = [];
    for (const item of [...rootResults, ...dirResults]) {
      if (!item || seenSlugs.has(item.cand.slug)) continue;
      seenSlugs.add(item.cand.slug);
      results.push(item);
    }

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
    if (mirrorCfg) {
      await run(env, "UPDATE workspace_doc_mirrors SET last_sync_at = ? WHERE project_id = ?", now, project.id);
    }
    return {
      ok: true,
      repo,
      branch: preferredBranch,
      docs_dir: docsDir,
      docs_synced: synced,
      note: synced === 0 ? `No Markdown docs found in github.com/${repo} (root or /${docsDir || "docs"})` : null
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
    ["GET", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs$/, async ({ env, url, user }, slug) => {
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

    ["GET", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs\/github-mirror$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureDocsTables(env);
      const mirror = await getDocMirrorConfig(env, project.id);
      const projTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
      return json({
        ok: true,
        project: project.slug,
        mirror,
        default_repo: (mirror && mirror.repo) || repoForProject(project),
        has_github_token: Boolean(projTok)
      });
    }],

    ["POST", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs\/github-mirror$/, async ({ req, env, user }, slug) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const body = await readJson(req);
      const repo = normalizeGithubRepo(body.repo);
      if (!repo) fail(400, "invalid_repo", "Provide a valid GitHub repository as owner/repo");
      const branch = normalizeMirrorBranch(body.branch || "main");
      if (!branch) fail(400, "invalid_branch", "Invalid branch name");
      const docsDir = normalizeMirrorDir(body.docs_dir ?? "docs");
      if (docsDir === null) fail(400, "invalid_docs_dir", "Invalid docs folder path");
      const autoMirror = body.auto_mirror === false ? 0 : 1;
      const now = nowIso();
      const actor = user.login || user.id;

      await run(
        env,
        `INSERT INTO workspace_doc_mirrors (project_id, repo, branch, docs_dir, auto_mirror, updated_by, updated_at)
         VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           repo = excluded.repo,
           branch = excluded.branch,
           docs_dir = excluded.docs_dir,
           auto_mirror = excluded.auto_mirror,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id, repo, branch, docsDir, autoMirror, actor, now
      );
      if (!project.repo_full_name) {
        await run(env, "UPDATE projects SET repo_full_name = ? WHERE id = ?", repo, project.id).catch(() => {});
      }
      await audit(env, { projectId: project.id, actorId: user.id, action: "doc.mirror_config", targetId: repo, detail: `${branch}:${docsDir || "/"} auto=${autoMirror}` });
      const mirror = await getDocMirrorConfig(env, project.id);
      const projTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
      return json({ ok: true, mirror, has_github_token: Boolean(projTok) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/docs\/mirror-github$/, async ({ req, env, user }, slug) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const body = (await readJson(req).catch(() => ({}))) || {};
      const mirrorCfg = await getDocMirrorConfig(env, project.id);
      const effectiveCfg = mirrorCfg || (repoForProject(project) ? {
        repo: repoForProject(project),
        branch: normalizeMirrorBranch(body.branch || "main") || "main",
        docs_dir: normalizeMirrorDir(body.docs_dir ?? "docs") ?? "docs",
        auto_mirror: true
      } : null);
      if (!effectiveCfg || !effectiveCfg.repo) {
        fail(400, "no_mirror_configured", "Configure a GitHub repo for this workspace first.");
      }
      const actor = user.login || user.id;
      const targetDocs = body.doc_slug
        ? [await findDoc(env, project.id, body.doc_slug)].filter(Boolean)
        : (await all(env, "SELECT * FROM workspace_docs WHERE project_id = ? ORDER BY pinned DESC, position ASC, updated_at DESC LIMIT 50", project.id));

      const results = [];
      let mirroredCount = 0;
      let failedCount = 0;
      for (const d of targetDocs) {
        const out = await mirrorDocToGithub(env, project, d, actor, effectiveCfg);
        results.push({ slug: d.slug, title: d.title, ...out });
        if (out.mirrored) mirroredCount++;
        else failedCount++;
      }
      await audit(env, { projectId: project.id, actorId: user.id, action: "doc.mirror_github", targetId: effectiveCfg.repo, detail: `mirrored=${mirroredCount} failed=${failedCount}` });
      return json({
        ok: true,
        repo: effectiveCfg.repo,
        branch: effectiveCfg.branch,
        docs_dir: effectiveCfg.docs_dir,
        mirrored_count: mirroredCount,
        failed_count: failedCount,
        results
      });
    }],

    ["POST", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs\/sync-github$/, async ({ req, env, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to sync GitHub docs");
      const { project, membership } = await requireRead(env, user, slug);
      if (project.visibility !== "public" && !canEditWorkspaceDocs({ user, membership, project, can, isSiteAdmin, env })) {
        fail(403, "forbidden", "Join this workspace to sync GitHub docs");
      }
      const body = (await readJson(req).catch(() => ({}))) || {};
      const sr = await syncGithubIntoDocs(env, project, user.login || user.id, {
        throwOnError: true,
        repoOverride: body.repo || null,
        branchOverride: body.branch || null,
        docsDirOverride: body.docs_dir !== void 0 ? body.docs_dir : null
      });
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

    ["POST", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs$/, async ({ req, env, user }, slug) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const body = await readJson(req);
      const title = String(body.title || "").trim().slice(0, 160);
      if (!title) fail(400, "invalid", "Document title is required");

      const rawBody = body.content_md ?? body.markdown ?? body.body ?? body.content ?? "";
      const formatted = formatSourcesMarkdown(body.sources ?? body.citations, String(rawBody || ""));
      const content_md = formatted.markdown.slice(0, 120000);
      const icon = cleanIcon(body.icon);
      const pinned = body.pinned ? 1 : 0;
      const source_url = cleanUrl(body.source_url) || formatted.first_url;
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
      const mirrorCfg = await getDocMirrorConfig(env, project.id);
      const github_mirror = (mirrorCfg && mirrorCfg.auto_mirror)
        ? await mirrorDocToGithub(env, project, created, actor, mirrorCfg)
        : null;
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
      return json({ ok: true, doc: formatDocFull(created), sources_saved: formatted.sources_saved, ...(github_mirror ? { github_mirror } : {}) }, 201);
    }],

    ["GET", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs\/([\w-]+)$/, async ({ env, user }, slug, docKey) => {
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

    ["PATCH", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs\/([\w-]+)$/, async ({ req, env, user }, slug, docKey) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureDocsTables(env);
      const existing = await findDoc(env, project.id, docKey);
      if (!existing) fail(404, "not_found", "Document not found");
      const body = await readJson(req);

      // Optimistic concurrency guard: prevent silent overwrite when two family/team members edit the same page
      const expectedVerRaw = body.expected_version !== void 0 ? body.expected_version : body.base_version;
      const currentVer = Number(existing.version || 1);
      if (expectedVerRaw !== void 0 && expectedVerRaw !== null && body.force !== true) {
        const expectedVer = Number(expectedVerRaw);
        if (Number.isFinite(expectedVer) && expectedVer !== currentVer) {
          return json(
            {
              ok: false,
              error: {
                code: "version_conflict",
                message: `This page was updated to v${currentVer}${existing.updated_by ? ` by @${existing.updated_by}` : ""} since you opened it. Reload the latest version or save anyway to keep a revision.`
              },
              server_version: currentVer,
              server_updated_by: existing.updated_by || "",
              server_doc: formatDocFull(existing)
            },
            409
          );
        }
      }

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
      const mirrorCfg = await getDocMirrorConfig(env, project.id);
      const github_mirror = (changedContent && mirrorCfg && mirrorCfg.auto_mirror)
        ? await mirrorDocToGithub(env, project, updated, actor, mirrorCfg)
        : null;
      const revisions = await all(
        env,
        "SELECT id, version, title, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? ORDER BY version DESC LIMIT 20",
        existing.id
      );
      return json({ doc: formatDocFull(updated), revisions, ...(github_mirror ? { github_mirror } : {}) });
    }],

    ["POST", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs\/([\w-]+)\/restore$/, async ({ req, env, user }, slug, docKey) => {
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
      const mirrorCfg = await getDocMirrorConfig(env, project.id);
      const github_mirror = (mirrorCfg && mirrorCfg.auto_mirror)
        ? await mirrorDocToGithub(env, project, updated, actor, mirrorCfg)
        : null;
      const revisions = await all(
        env,
        "SELECT id, version, title, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? ORDER BY version DESC LIMIT 20",
        existing.id
      );
      return json({ doc: formatDocFull(updated), revisions, ...(github_mirror ? { github_mirror } : {}) });
    }],

    ["DELETE", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/docs\/([\w-]+)$/, async ({ env, user }, slug, docKey) => {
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
    }],

    // =========================================================================
    // Automations & Routines (Identity-Scoped, Real Execution)
    // =========================================================================
    ["GET", /^\/api\/automations\/?$/, async ({ url, env, user }) => {
      if (!user) fail(401, "auth_required", "Sign in to view your automations");
      await ensureDocsTables(env);
      const projFilter = String(url.searchParams.get("project") || "").trim().toLowerCase();
      const rows = projFilter
        ? await all(
            env,
            "SELECT * FROM openaw_automations WHERE owner_user_id = ? AND LOWER(project_slug) = ? ORDER BY updated_at DESC LIMIT 80",
            String(user.id), projFilter
          )
        : await all(
            env,
            "SELECT * FROM openaw_automations WHERE owner_user_id = ? ORDER BY updated_at DESC LIMIT 80",
            String(user.id)
          );
      const runRows = await all(
        env,
        "SELECT * FROM openaw_automation_runs WHERE owner_user_id = ? ORDER BY started_at DESC LIMIT 60",
        String(user.id)
      );
      const runsByAuto = new Map();
      for (const r of (runRows || [])) {
        const list = runsByAuto.get(r.automation_id) || [];
        if (list.length < 5) list.push(r);
        runsByAuto.set(r.automation_id, list);
      }
      return json({
        ok: true,
        automations: (rows || []).map((a) => ({
          ...a,
          enabled: Number(a.enabled || 0) === 1,
          recent_runs: runsByAuto.get(a.id) || []
        }))
      });
    }],

    ["POST", /^\/api\/automations\/?$/, async ({ req, env, user }) => {
      if (!user) fail(401, "auth_required", "Sign in to create an automation");
      await ensureDocsTables(env);
      const body = await readJson(req);
      const name = String(body.name || "").trim().slice(0, 120);
      if (!name) fail(400, "invalid", "Automation name is required");
      const rawKind = String(body.action_kind || "prompt").trim().toLowerCase();
      const allowedKinds = new Set(["prompt", "github_sync", "github_mirror", "agent_brief"]);
      if (!allowedKinds.has(rawKind)) fail(400, "invalid", "Unsupported action_kind");
      const schedule = String(body.schedule || "0 9 * * *").trim().slice(0, 64) || "0 9 * * *";
      const prompt = String(body.prompt || "").trim().slice(0, 8000);
      if ((rawKind === "prompt" || rawKind === "agent_brief") && !prompt) {
        fail(400, "invalid", "Prompt or instructions are required for prompt routines");
      }
      const rawSlug = String(body.project_slug || body.workspace || "openaw").trim().toLowerCase();
      let projectId = "";
      let projectSlug = rawSlug || "openaw";
      try {
        const { project } = await requireRead(env, user, projectSlug);
        projectId = project.id;
        projectSlug = project.slug;
      } catch {
        projectId = "";
      }
      const now = nowIso();
      const id = newId("auto");
      const enabled = body.enabled === false ? 0 : 1;
      await run(
        env,
        `INSERT INTO openaw_automations
           (id, owner_user_id, owner_login, project_id, project_slug, name, schedule, action_kind, prompt, enabled, last_status, last_summary, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, String(user.id), String(user.login || ""), projectId, projectSlug, name, schedule, rawKind, prompt, enabled, "", "", now, now
      );
      const created = await one(env, "SELECT * FROM openaw_automations WHERE id = ?", id);
      return json({ ok: true, automation: { ...created, enabled: Number(created.enabled || 0) === 1, recent_runs: [] } }, 201);
    }],

    ["PATCH", /^\/api\/automations\/([\w-]+)\/?$/, async ({ req, env, user }, autoId) => {
      if (!user) fail(401, "auth_required", "Sign in to edit automations");
      await ensureDocsTables(env);
      const existing = await one(env, "SELECT * FROM openaw_automations WHERE id = ?", autoId);
      const isAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!existing || (String(existing.owner_user_id) !== String(user.id) && !isAdmin)) {
        fail(404, "not_found", "Automation not found");
      }
      const body = await readJson(req);
      const name = body.name !== void 0 ? String(body.name || "").trim().slice(0, 120) : existing.name;
      if (!name) fail(400, "invalid", "Automation name cannot be empty");
      const schedule = body.schedule !== void 0 ? String(body.schedule || "").trim().slice(0, 64) : existing.schedule;
      const prompt = body.prompt !== void 0 ? String(body.prompt || "").trim().slice(0, 8000) : existing.prompt;
      const enabled = body.enabled !== void 0 ? (body.enabled ? 1 : 0) : Number(existing.enabled || 0);
      const now = nowIso();
      await run(
        env,
        "UPDATE openaw_automations SET name = ?, schedule = ?, prompt = ?, enabled = ?, updated_at = ? WHERE id = ?",
        name, schedule || "0 9 * * *", prompt, enabled, now, existing.id
      );
      const updated = await one(env, "SELECT * FROM openaw_automations WHERE id = ?", existing.id);
      return json({ ok: true, automation: { ...updated, enabled: Number(updated.enabled || 0) === 1 } });
    }],

    ["DELETE", /^\/api\/automations\/([\w-]+)\/?$/, async ({ env, user }, autoId) => {
      if (!user) fail(401, "auth_required", "Sign in to delete automations");
      await ensureDocsTables(env);
      const existing = await one(env, "SELECT * FROM openaw_automations WHERE id = ?", autoId);
      const isAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!existing || (String(existing.owner_user_id) !== String(user.id) && !isAdmin)) {
        fail(404, "not_found", "Automation not found");
      }
      await run(env, "DELETE FROM openaw_automation_runs WHERE automation_id = ?", existing.id);
      await run(env, "DELETE FROM openaw_automations WHERE id = ?", existing.id);
      return json({ ok: true, deleted: existing.id });
    }],

    ["POST", /^\/api\/automations\/([\w-]+)\/run\/?$/, async ({ env, user }, autoId) => {
      if (!user) fail(401, "auth_required", "Sign in to run automations");
      await ensureDocsTables(env);
      const auto = await one(env, "SELECT * FROM openaw_automations WHERE id = ?", autoId);
      const isAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!auto || (String(auto.owner_user_id) !== String(user.id) && !isAdmin)) {
        fail(404, "not_found", "Automation not found");
      }
      const startedAt = nowIso();
      let status = "ok";
      let summary = "";
      let artifactId = "";
      const actor = String(user.login || user.id);

      if (auto.action_kind === "github_sync") {
        try {
          const { project } = await requireEdit(env, user, auto.project_slug || "openaw");
          const sr = await syncGithubIntoDocs(env, project, actor, { throwOnError: true });
          summary = `Synced ${sr.docs_synced} doc(s) from ${sr.repo} (${sr.branch}) into w/${project.slug}.`;
        } catch (err) {
          status = "error";
          summary = String((err && err.message) || "GitHub sync failed");
        }
      } else if (auto.action_kind === "github_mirror") {
        try {
          const { project } = await requireEdit(env, user, auto.project_slug || "openaw");
          const cfg = await getDocMirrorConfig(env, project.id);
          const repo = (cfg && cfg.repo) || repoForProject(project);
          if (!repo) fail(400, "no_repo_linked", "No GitHub repo configured for mirror");
          const effCfg = { repo, branch: (cfg && cfg.branch) || "main", docs_dir: (cfg && cfg.docs_dir !== void 0) ? cfg.docs_dir : "docs", auto_mirror: true };
          const docs = await all(env, "SELECT * FROM workspace_docs WHERE project_id = ? ORDER BY position ASC LIMIT 40", project.id);
          let okCount = 0;
          let failCount = 0;
          for (const d of (docs || [])) {
            const mr = await mirrorDocToGithub(env, project, d, actor, effCfg);
            if (mr.mirrored) okCount++; else failCount++;
          }
          summary = `Mirrored ${okCount} doc(s) to ${repo} (${failCount} failed).`;
          if (okCount === 0 && failCount > 0) status = "error";
        } catch (err) {
          status = "error";
          summary = String((err && err.message) || "GitHub mirror failed");
        }
      } else {
        // Record a real private Automation Run Artifact capturing the workspace state & prompt
        // Re-verify live workspace read permission (fail closed if user was removed/banned)
        const artId = newId("art");
        let docRows = [];
        if (auto.project_id && auto.project_slug) {
          try {
            const { project: liveProj } = await requireRead(env, user, auto.project_slug);
            if (liveProj && String(liveProj.id) === String(auto.project_id)) {
              docRows = await all(env, "SELECT title, slug, updated_at FROM workspace_docs WHERE project_id = ? ORDER BY updated_at DESC LIMIT 8", liveProj.id);
            }
          } catch {
            docRows = [];
          }
        }
        const bodyMd = [
          `# ${auto.name}`,
          ``,
          `- **Schedule:** \`${auto.schedule}\``,
          `- **Workspace:** \`w/${auto.project_slug}\``,
          `- **Triggered by:** @${actor} at ${startedAt}`,
          ``,
          `## Routine Prompt`,
          ``,
          auto.prompt || "_No prompt body._",
          ``,
          `## Workspace Snapshot (${(docRows || []).length} recent docs)`,
          ``,
          ...(docRows && docRows.length
            ? docRows.map((d) => `- **${d.title}** (\`${d.slug}\`) — updated ${String(d.updated_at || "").slice(0, 16)}`)
            : [`- No docs indexed yet in \`w/${auto.project_slug}\`.`])
        ].join("\n");
        await run(
          env,
          `INSERT INTO openaw_artifacts
             (id, owner_user_id, owner_login, project_id, project_slug, thread_id, scope, kind, title, content_md, doc_slug, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          artId, String(user.id), actor, auto.project_id || "", auto.project_slug || "openaw", "", "private", "automation_run",
          `${auto.name} · ${startedAt.slice(0, 10)}`, bodyMd, "", startedAt, startedAt
        );
        artifactId = artId;
        summary = `Executed routine "${auto.name}" and saved private run artifact (${artId}).`;
      }

      const finishedAt = nowIso();
      const runId = newId("arun");
      await run(
        env,
        `INSERT INTO openaw_automation_runs (id, automation_id, owner_user_id, project_slug, status, summary, artifact_id, started_at, finished_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        runId, auto.id, String(user.id), auto.project_slug || "openaw", status, summary.slice(0, 400), artifactId, startedAt, finishedAt
      );
      await run(
        env,
        "UPDATE openaw_automations SET last_run_at = ?, last_status = ?, last_summary = ?, updated_at = ? WHERE id = ?",
        finishedAt, status, summary.slice(0, 400), finishedAt, auto.id
      );
      return json({
        ok: status === "ok",
        run: { id: runId, automation_id: auto.id, status, summary, artifact_id: artifactId, started_at: startedAt, finished_at: finishedAt }
      });
    }],

    // =========================================================================
    // Conversation & Workspace Artifacts (Identity + Workspace Scoped)
    // =========================================================================
    ["GET", /^\/api\/artifacts\/?$/, async ({ url, env, user }) => {
      if (!user) fail(401, "auth_required", "Sign in to view artifacts");
      await ensureDocsTables(env);
      const projSlug = String(url.searchParams.get("project") || "").trim().toLowerCase();
      const threadId = String(url.searchParams.get("thread_id") || "").trim();
      let projectId = "";
      if (projSlug) {
        try {
          const { project, membership } = await requireRead(env, user, projSlug);
          if ((membership && !membership.banned_at) || (typeof isSiteAdmin === "function" && isSiteAdmin(user, env))) {
            projectId = project.id;
          }
        } catch {}
      }
      let rows = [];
      if (threadId) {
        rows = await all(
          env,
          "SELECT * FROM openaw_artifacts WHERE owner_user_id = ? AND thread_id = ? ORDER BY updated_at DESC LIMIT 60",
          String(user.id), threadId
        );
      } else if (projectId) {
        rows = await all(
          env,
          `SELECT * FROM openaw_artifacts
            WHERE (owner_user_id = ? AND (project_id = ? OR LOWER(project_slug) = ?))
               OR (project_id = ? AND scope = 'workspace')
            ORDER BY updated_at DESC LIMIT 80`,
          String(user.id), projectId, projSlug, projectId
        );
      } else {
        rows = await all(
          env,
          "SELECT * FROM openaw_artifacts WHERE owner_user_id = ? ORDER BY updated_at DESC LIMIT 80",
          String(user.id)
        );
      }
      return json({ ok: true, artifacts: rows || [] });
    }],

    ["POST", /^\/api\/artifacts\/?$/, async ({ req, env, user }) => {
      if (!user) fail(401, "auth_required", "Sign in to create artifacts");
      await ensureDocsTables(env);
      const body = await readJson(req);
      const title = String(body.title || "").trim().slice(0, 160);
      if (!title) fail(400, "invalid", "Artifact title is required");
      const contentMd = String(body.content_md ?? body.content ?? "").slice(0, 120000);
      const rawKind = String(body.kind || "markdown").trim().toLowerCase();
      const kind = new Set(["markdown", "plan", "walkthrough", "spec", "automation_run"]).has(rawKind) ? rawKind : "markdown";
      const threadId = String(body.thread_id || "").trim().slice(0, 80);
      const projSlug = String(body.project_slug || body.workspace || "openaw").trim().toLowerCase();
      let project = null;
      let membership = null;
      try {
        const rr = await requireRead(env, user, projSlug);
        project = rr.project;
        membership = rr.membership;
      } catch {}
      const wantWorkspaceScope = String(body.scope || "private").toLowerCase() === "workspace";
      const canEditWs = Boolean(project && canEditWorkspaceDocs({ user, membership, project, can, isSiteAdmin, env }));
      const scope = (wantWorkspaceScope && canEditWs && project && project.visibility !== "public") ? "workspace" : "private";
      const now = nowIso();
      const id = newId("art");
      const actor = String(user.login || user.id);
      let docSlug = "";
      let promotedDoc = null;
      let githubMirror = null;

      if (body.promote_to_doc && project && canEditWs) {
        docSlug = await uniqueSlug(env, project.id, title);
        const docId = newId("doc");
        await run(
          env,
          `INSERT INTO workspace_docs (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
           VALUES (?,?,NULL,?,?,'📄',?,0,NULL,0,1,?,?,?,?)`,
          docId, project.id, docSlug, title, contentMd, actor, actor, now, now
        );
        await run(
          env,
          `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
           VALUES (?,?,?,?,1,?,?,?,?)`,
          newId("drev"), docId, project.id, title, contentMd, actor, "Promoted from Artifact", now
        );
        promotedDoc = await one(env, "SELECT * FROM workspace_docs WHERE id = ?", docId);
        const mirrorCfg = await getDocMirrorConfig(env, project.id);
        if (mirrorCfg && mirrorCfg.auto_mirror && promotedDoc) {
          githubMirror = await mirrorDocToGithub(env, project, promotedDoc, actor, mirrorCfg);
        }
      }

      await run(
        env,
        `INSERT INTO openaw_artifacts
           (id, owner_user_id, owner_login, project_id, project_slug, thread_id, scope, kind, title, content_md, doc_slug, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, String(user.id), actor, (project && project.id) || "", (project && project.slug) || projSlug, threadId, scope, kind, title, contentMd, docSlug, now, now
      );
      const created = await one(env, "SELECT * FROM openaw_artifacts WHERE id = ?", id);
      return json({
        ok: true,
        artifact: created,
        ...(promotedDoc ? { doc: formatDocSummary(promotedDoc) } : {}),
        ...(githubMirror ? { github_mirror: githubMirror } : {})
      }, 201);
    }],

    ["PATCH", /^\/api\/artifacts\/([\w-]+)\/?$/, async ({ req, env, user }, artId) => {
      if (!user) fail(401, "auth_required", "Sign in to edit artifacts");
      await ensureDocsTables(env);
      const existing = await one(env, "SELECT * FROM openaw_artifacts WHERE id = ?", artId);
      const isAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!existing || (String(existing.owner_user_id) !== String(user.id) && !isAdmin)) {
        fail(404, "not_found", "Artifact not found");
      }
      const body = await readJson(req);
      const title = body.title !== void 0 ? String(body.title || "").trim().slice(0, 160) : existing.title;
      if (!title) fail(400, "invalid", "Artifact title cannot be empty");
      const contentMd = body.content_md !== void 0
        ? String(body.content_md || "").slice(0, 120000)
        : (body.content !== void 0 ? String(body.content || "").slice(0, 120000) : existing.content_md);
      const now = nowIso();
      const actor = String(user.login || user.id);
      let docSlug = existing.doc_slug || "";
      let promotedDoc = null;
      let githubMirror = null;

      if (body.promote_to_doc) {
        const targetSlug = String(body.project_slug || existing.project_slug || "openaw").trim().toLowerCase();
        const { project } = await requireEdit(env, user, targetSlug);
        const exDoc = docSlug ? await findDoc(env, project.id, docSlug) : null;
        if (exDoc) {
          const nextVer = Number(exDoc.version || 1) + 1;
          await run(env, "UPDATE workspace_docs SET title = ?, content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?", title, contentMd, nextVer, actor, now, exDoc.id);
          await run(env, "INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at) VALUES (?,?,?,?,?,?,?,?,?)", newId("drev"), exDoc.id, project.id, nextVer, title, contentMd, actor, "Synced from Artifact", now);
          promotedDoc = await one(env, "SELECT * FROM workspace_docs WHERE id = ?", exDoc.id);
        } else {
          docSlug = await uniqueSlug(env, project.id, title);
          const docId = newId("doc");
          await run(env, "INSERT INTO workspace_docs (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at) VALUES (?,?,NULL,?,?,'📄',?,0,NULL,0,1,?,?,?,?)", docId, project.id, docSlug, title, contentMd, actor, actor, now, now);
          await run(env, "INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at) VALUES (?,?,?,?,1,?,?,?,?)", newId("drev"), docId, project.id, title, contentMd, actor, "Promoted from Artifact", now);
          promotedDoc = await one(env, "SELECT * FROM workspace_docs WHERE id = ?", docId);
        }
        const mirrorCfg = await getDocMirrorConfig(env, project.id);
        if (mirrorCfg && mirrorCfg.auto_mirror && promotedDoc) {
          githubMirror = await mirrorDocToGithub(env, project, promotedDoc, actor, mirrorCfg);
        }
      }

      await run(
        env,
        "UPDATE openaw_artifacts SET title = ?, content_md = ?, doc_slug = ?, updated_at = ? WHERE id = ?",
        title, contentMd, docSlug, now, existing.id
      );
      const updated = await one(env, "SELECT * FROM openaw_artifacts WHERE id = ?", existing.id);
      return json({
        ok: true,
        artifact: updated,
        ...(promotedDoc ? { doc: formatDocSummary(promotedDoc) } : {}),
        ...(githubMirror ? { github_mirror: githubMirror } : {})
      });
    }],

    ["DELETE", /^\/api\/artifacts\/([\w-]+)\/?$/, async ({ env, user }, artId) => {
      if (!user) fail(401, "auth_required", "Sign in to delete artifacts");
      await ensureDocsTables(env);
      const existing = await one(env, "SELECT * FROM openaw_artifacts WHERE id = ?", artId);
      const isAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      if (!existing || (String(existing.owner_user_id) !== String(user.id) && !isAdmin)) {
        fail(404, "not_found", "Artifact not found");
      }
      await run(env, "DELETE FROM openaw_artifacts WHERE id = ?", existing.id);
      return json({ ok: true, deleted: existing.id });
    }],

    // =========================================================================
    // Send Feedback (Antigravity [!] button)
    // =========================================================================
    ["POST", /^\/api\/feedback\/?$/, async ({ req, env, user }) => {
      await ensureDocsTables(env);
      const body = await readJson(req);
      const category = String(body.category || "").trim().slice(0, 80);
      const details = String(body.details || "").trim().slice(0, 4000);
      if (!category) fail(400, "invalid", "Select an issue category");
      if (!details) fail(400, "invalid", "Tell us a bit more about the issue");
      const allowEmail = body.allow_email ? 1 : 0;
      const ctxObj = (body.context && typeof body.context === "object") ? body.context : {};
      const ctxJson = JSON.stringify(ctxObj).slice(0, 4000);
      const now = nowIso();
      const id = newId("fb");
      await run(
        env,
        `INSERT INTO openaw_feedback (id, user_id, user_login, category, details, allow_email, context_json, created_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        id, (user && user.id) ? String(user.id) : "", (user && user.login) ? String(user.login) : "", category, details, allowEmail, ctxJson, now
      );
      return json({ ok: true, id, created_at: now }, 201);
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
