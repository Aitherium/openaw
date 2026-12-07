// src/workspace-aitherone.js — Native AitherOne Collaborative Notebooks, Unified Docs,
// Structured Databases, Comments & Tracked-Change Agent Proposals on openAW (D1 + REST + MCP).
import { ensureDocsTables } from "./workspace-docs.js";

const oneTablesReady = new WeakSet();
const oneSeededReady = new WeakSet();

const STARTER_NOTEBOOKS = [
  {
    id: "nb_openaw_knowledge",
    project_slug: "openaw",
    title: "AitherOne — Workspace Knowledge & Research",
    description: "Collaborative notebooks, meeting notes, architecture briefs, and Lyra/Vera research pages synced with openAW Docs.",
    icon: "📓",
    color: "#5FA8FF"
  },
  {
    id: "nb_openaw_grants_law",
    project_slug: "openaw",
    title: "GrantDesk, Global Law & Auto Ontology",
    description: "Nonprofit 501(c)(3) grant drafts, point-in-time lexifina/global-law citations, and NVIDIA Auto Ontology notes.",
    icon: "⚖",
    color: "#38D39F"
  }
];

const STARTER_DATABASES = [
  {
    id: "db_openaw_grant_tracker",
    project_slug: "openaw",
    name: "Grant & Compliance Pipeline Tracker",
    description: "Structured nonprofit NOFO pipeline linked to GrantDesk (Vesta), ProPublica 990s, and 2 CFR 200 audits.",
    icon: "📊",
    columns: [
      { key: "opportunity", label: "Opportunity", type: "text" },
      { key: "agency", label: "Agency / Funder", type: "text" },
      { key: "eligibility", label: "Eligibility", type: "badge" },
      { key: "status", label: "Stage", type: "badge" },
      { key: "owner", label: "Agent / Owner", type: "text" }
    ],
    rows: [
      {
        id: "row_grant_1",
        cells: {
          opportunity: "Community Disaster Resilience Fund",
          agency: "FEMA / DHS",
          eligibility: "501(c)(3) Code 25",
          status: "Stage 4 · Evidence",
          owner: "Vesta + Lyra"
        }
      },
      {
        id: "row_grant_2",
        cells: {
          opportunity: "Digital Literacy & Open AI Access",
          agency: "IMLS / NTIA",
          eligibility: "501(c)(3) Code 25",
          status: "Stage 5 · Drafting",
          owner: "Vesta + Vera"
        }
      },
      {
        id: "row_grant_3",
        cells: {
          opportunity: "Rural Clean Water Infrastructure",
          agency: "USDA Rural Dev",
          eligibility: "501(c)(3) / Tribal",
          status: "Stage 6 · Audit Gate",
          owner: "Vesta"
        }
      }
    ]
  },
  {
    id: "db_openaw_ontology_registry",
    project_slug: "openaw",
    name: "Knowledge Graphs & Ontology Registry",
    description: "Live semantic schemas, statutory corpora, and MCP packs integrated across openAW & AitherOne.",
    icon: "◈",
    columns: [
      { key: "domain", label: "Domain", type: "text" },
      { key: "contract", label: "Schema / Corpus", type: "text" },
      { key: "mcp_prefix", label: "MCP Tools", type: "badge" },
      { key: "surface", label: "Studio Route", type: "text" },
      { key: "status", label: "Status", type: "badge" }
    ],
    rows: [
      {
        id: "row_ont_1",
        cells: {
          domain: "Nonprofit Grants (Vesta)",
          contract: "NVIDIA Auto Ontology (Apache Ossie YAML)",
          mcp_prefix: "grant_* (9 tools)",
          surface: "/grants#ontology",
          status: "Live"
        }
      },
      {
        id: "row_ont_2",
        cells: {
          domain: "Global Law (~200 Jurisdictions)",
          contract: "lexifina/global-law (CC0-1.0 Git History)",
          mcp_prefix: "law_* (6 tools)",
          surface: "/grants#law",
          status: "Live"
        }
      },
      {
        id: "row_ont_3",
        cells: {
          domain: "AitherOne Notebooks & Databases",
          contract: "openAW Unified Docs + Structured Tables",
          mcp_prefix: "one_* (8 tools)",
          surface: "/one",
          status: "Live"
        }
      },
      {
        id: "row_ont_4",
        cells: {
          domain: "TaxDesk (1040 / 1099-B)",
          contract: "toolpack.taxdesk + IRS 26 U.S.C.",
          mcp_prefix: "tax_* (Genesis)",
          surface: "/#app=taxdesk",
          status: "Beta"
        }
      }
    ]
  }
];

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

function slugify(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72) || "untitled";
}

function parseJsonSafe(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function ensureAitherOneTables(env) {
  if (!env || !env.DB) return;
  await ensureDocsTables(env);
  if (!oneTablesReady.has(env.DB)) {
    const stmts = [
      `CREATE TABLE IF NOT EXISTS aitherone_notebooks (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '📓',
        color TEXT NOT NULL DEFAULT '#5FA8FF',
        owner_id TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_nb_proj ON aitherone_notebooks(project_slug, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_databases (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '📊',
        columns_json TEXT NOT NULL DEFAULT '[]',
        owner_id TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_db_proj ON aitherone_databases(project_slug, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_db_rows (
        id TEXT PRIMARY KEY,
        database_id TEXT NOT NULL,
        project_slug TEXT NOT NULL,
        cells_json TEXT NOT NULL DEFAULT '{}',
        created_by TEXT NOT NULL DEFAULT 'system',
        updated_by TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_rows_db ON aitherone_db_rows(database_id, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_doc_comments (
        id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL,
        project_slug TEXT NOT NULL,
        author_login TEXT NOT NULL,
        body TEXT NOT NULL,
        anchor_text TEXT NOT NULL DEFAULT '',
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_comments_doc ON aitherone_doc_comments(doc_id, created_at ASC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_doc_proposals (
        id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL,
        project_slug TEXT NOT NULL,
        proposer TEXT NOT NULL,
        summary TEXT NOT NULL,
        proposed_md TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        reviewer TEXT,
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_proposals_proj ON aitherone_doc_proposals(project_slug, status, created_at DESC)`
    ];
    for (const sql of stmts) {
      await env.DB.prepare(sql).run();
    }
    oneTablesReady.add(env.DB);
  }

  if (!oneSeededReady.has(env.DB)) {
    const ts = nowIso();
    for (const nb of STARTER_NOTEBOOKS) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO aitherone_notebooks (id, project_slug, title, description, icon, color, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'aither', ?, ?)`
      )
        .bind(nb.id, nb.project_slug, nb.title, nb.description, nb.icon, nb.color, ts, ts)
        .run();
    }
    for (const db of STARTER_DATABASES) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO aitherone_databases (id, project_slug, name, description, icon, columns_json, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'aither', ?, ?)`
      )
        .bind(db.id, db.project_slug, db.name, db.description, db.icon, JSON.stringify(db.columns), ts, ts)
        .run();
      for (const row of db.rows) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO aitherone_db_rows (id, database_id, project_slug, cells_json, created_by, updated_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'aither', 'aither', ?, ?)`
        )
          .bind(row.id, db.id, db.project_slug, JSON.stringify(row.cells), ts, ts)
          .run();
      }
    }
    // Seed a welcome AitherOne doc in workspace_docs when the openaw project exists
    const openawProj = await env.DB.prepare(`SELECT id FROM projects WHERE slug = 'openaw' LIMIT 1`).first().catch(() => null);
    if (openawProj && openawProj.id) {
      const projId = openawProj.id;
      const welcomeDocId = "doc_one_welcome";
      const welcomeMd =
        "# Welcome to AitherOne on openAW\n\n" +
        "AitherOne brings **Notebooks**, **Collaborative Markdown Docs**, **Structured Databases**, and **Agent Tracked-Change Proposals** directly into openAW.\n\n" +
        "## Connected Surfaces\n" +
        "- **GrantDesk (Vesta):** `/grants` — Grants.gov NOFO radar, ProPublica 990 verification, 6-stage grant writing & compliance gate\n" +
        "- **Global Law (`lexifina/global-law`):** `/grants#law` — point-in-time statutes across ~200 jurisdictions\n" +
        "- **NVIDIA Auto Ontology:** `/grants#ontology` — Apache Ossie YAML semantic model + verified SQL\n" +
        "- **TaxDesk:** `/#app=taxdesk` — 1040, Schedule C & 1099-B CPA packages\n" +
        "- **AitherOS Veil AitherOne:** `https://aitherium.com/workspace/one` (Strata-backed rich editor + Nexus/KnowledgeGraph sync)\n";
      await env.DB.prepare(
        `INSERT OR IGNORE INTO workspace_docs
         (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, NULL, 'aitherone-welcome', 'AitherOne Workspace Guide', '📓', ?, 1, 'https://aitherium.com/workspace/one', 0, 1, 'aither', 'aither', ?, ?)`
      )
        .bind(welcomeDocId, projId, welcomeMd, ts, ts)
        .run();
      await env.DB.prepare(
        `INSERT OR IGNORE INTO aitherone_doc_proposals
         (id, doc_id, project_slug, proposer, summary, proposed_md, status, created_at)
         VALUES ('prop_one_welcome_vesta', ?, 'openaw', 'vesta', 'Add 2 CFR 200.414 de minimis indirect cost note & Global Law verification reminder', ?, 'pending', ?)`
      )
        .bind(
          welcomeDocId,
          welcomeMd +
            "\n## Agent Compliance Reminder (Vesta)\n" +
            "Always verify `26 U.S.C. § 501(c)(3)` and `2 CFR Part 200` citations via `/grants#law` before filing any nonprofit proposal.\n",
          ts
        )
        .run();
    }

    oneSeededReady.add(env.DB);
  }
}

const ONE_ROLE_RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 };

async function resolveProjectAccess(env, rawSlug, user, { requireWrite = false, minRole = "member", isSiteAdmin, effectiveProject, projectBySlug } = {}) {
  if (user && user.banned_at) {
    return { ok: false, status: 403, code: "banned", message: "This account is suspended" };
  }
  const slug = slugify(rawSlug || "openaw");
  let project = null;
  try {
    if (typeof projectBySlug === "function") {
      project = await projectBySlug(env, slug);
    } else {
      const raw = await env.DB.prepare(`SELECT id, slug, name, visibility FROM projects WHERE slug = ? LIMIT 1`)
        .bind(slug)
        .first();
      if (raw) {
        if (typeof effectiveProject === "function") {
          project = await effectiveProject(env, raw);
        } else {
          project = raw;
          if (project.visibility === "hidden") project = { ...project, visibility: "private" };
          else if (project.visibility !== "private") {
            const ov = await env.DB.prepare(`SELECT visibility FROM project_privacy WHERE project_id = ? LIMIT 1`).bind(project.id).first().catch(() => null);
            if (ov && ov.visibility) project = { ...project, visibility: ov.visibility === "hidden" ? "private" : ov.visibility };
          }
        }
      }
    }
  } catch {
    project = null;
  }

  if (!project) {
    return { ok: false, status: 404, code: "not_found", message: "Workspace not found" };
  }

  const admin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
  const mem = user
    ? await env.DB.prepare(
        `SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ? LIMIT 1`
      )
        .bind(project.id, user.id)
        .first()
        .catch(() => null)
    : null;

  if (project.visibility === "private" && !admin) {
    if (!user || !mem || mem.banned_at) return { ok: false, status: 404, code: "not_found", message: "Workspace not found" };
  }

  if (user && mem && mem.banned_at && !admin) {
    return { ok: false, status: 403, code: "banned", message: "You are banned from this workspace" };
  }

  if (requireWrite) {
    if (!user) return { ok: false, status: 401, code: "unauthorized", message: "Sign in or send a Bearer PAT with write scope." };
    if (user.scopes && !user.scopes.includes("write")) {
      return { ok: false, status: 403, code: "forbidden", message: "Token requires write scope." };
    }
    if (!admin) {
      const minRank = ONE_ROLE_RANK[minRole] || 1;
      const curRank = mem ? (ONE_ROLE_RANK[mem.role] || 0) : 0;
      if (!mem || curRank < minRank) {
        return {
          ok: false,
          status: 403,
          code: "forbidden",
          message: minRank >= 3 ? "Lead or owner role required in this workspace." : "Active workspace membership required."
        };
      }
    }
  }

  return {
    ok: true,
    slug: project.slug || slug,
    projectId: project.id,
    projectName: project.name || slug,
    visibility: project.visibility || "public"
  };
}

async function resolveOneDocAndAccess(env, docIdOrSlug, requestedSlug, user, accessOpts) {
  const cleanKey = String(docIdOrSlug || "").trim();
  if (!cleanKey) return { ok: false, status: 404, code: "not_found", message: "Document not found" };
  if (requestedSlug) {
    const acc = await resolveProjectAccess(env, requestedSlug, user, accessOpts);
    if (!acc.ok) return acc;
    const doc = await env.DB.prepare(
      `SELECT * FROM workspace_docs WHERE project_id = ? AND (id = ? OR slug = ?) LIMIT 1`
    ).bind(acc.projectId, cleanKey, cleanKey.toLowerCase()).first();
    if (!doc) return { ok: false, status: 404, code: "not_found", message: "Document not found" };
    return { ok: true, doc, acc };
  }
  let doc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? LIMIT 1`).bind(cleanKey).first();
  if (!doc) {
    const openawProj = await env.DB.prepare(`SELECT id FROM projects WHERE slug = 'openaw' LIMIT 1`).first().catch(() => null);
    if (openawProj) {
      doc = await env.DB.prepare(
        `SELECT * FROM workspace_docs WHERE project_id = ? AND slug = ? LIMIT 1`
      ).bind(openawProj.id, cleanKey.toLowerCase()).first();
    }
  }
  if (!doc) return { ok: false, status: 404, code: "not_found", message: "Document not found" };
  const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
  if (!projRow || !projRow.slug) return { ok: false, status: 404, code: "not_found", message: "Document not found" };
  const acc = await resolveProjectAccess(env, projRow.slug, user, accessOpts);
  if (!acc.ok) return acc;
  return { ok: true, doc, acc };
}

export async function searchAitherOneKnowledge(env, q, limit = 8) {
  if (!env || !env.DB) return [];
  await ensureAitherOneTables(env);
  const query = String(q || "").trim();
  const like = `%${query}%`;
  const cap = Math.max(1, Math.min(20, Number(limit) || 8));
  const out = [];
  try {
    const nbs = await env.DB.prepare(
      `SELECT id, project_slug, title, description, icon, updated_at
       FROM aitherone_notebooks
       WHERE project_slug = 'openaw' AND (? = '' OR title LIKE ? OR description LIKE ?)
       ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(query, like, like, cap)
      .all();
    for (const r of (nbs && nbs.results) || []) {
      out.push({
        title: `${r.icon || "📓"} ${r.title}`,
        url: `https://www.openaw.org/one#notebooks`,
        snippet: r.description || "AitherOne collaborative notebook on openAW.",
        category: "aitherone_notebook",
        source: "openaw-aitherone"
      });
    }
    const dbs = await env.DB.prepare(
      `SELECT id, project_slug, name, description, icon, updated_at
       FROM aitherone_databases
       WHERE project_slug = 'openaw' AND (? = '' OR name LIKE ? OR description LIKE ?)
       ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(query, like, like, cap)
      .all();
    for (const r of (dbs && dbs.results) || []) {
      out.push({
        title: `${r.icon || "📊"} ${r.name}`,
        url: `https://www.openaw.org/one#databases`,
        snippet: r.description || "AitherOne structured database on openAW.",
        category: "aitherone_database",
        source: "openaw-aitherone"
      });
    }
  } catch {
    return out;
  }
  return out.slice(0, cap);
}

export async function handleAitherOneRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, readJson, sessionUser, tokenUser, isSiteAdmin, effectiveProject, projectBySlug, assertSameOrigin, viaHandleApi } = deps;
  const p = url.pathname;
  const m = req.method;

  await ensureAitherOneTables(env);

  async function resolveUser() {
    const bearer = await tokenUser(req, env);
    if (bearer) return bearer;
    return await sessionUser(req, env);
  }

  const accessBase = { isSiteAdmin, effectiveProject, projectBySlug };

  if (!viaHandleApi && m !== "GET" && m !== "HEAD" && typeof assertSameOrigin === "function") {
    const hasBearer = Boolean(req.headers && req.headers.get && /^Bearer\s+/i.test(req.headers.get("authorization") || ""));
    if (!hasBearer) assertSameOrigin(req, env);
  }

  // GET /api/one/status
  if (p === "/api/one/status" && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, accessBase);
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);

    const [nbRow, dbRow, rowCnt, docRow, propRow] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_notebooks WHERE project_slug = ?`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_databases WHERE project_slug = ?`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_db_rows WHERE project_slug = ?`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM workspace_docs WHERE project_id = ?`).bind(acc.projectId).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_doc_proposals WHERE project_slug = ? AND status = 'pending'`).bind(acc.slug).first()
    ]);

    return json({
      ok: true,
      service: "AitherOne",
      pricing: {
        tier: "free_for_openaw_members",
        provider: "Aitherium",
        label: "Free for openAW members through Aitherium"
      },
      project: acc.slug,
      project_name: acc.projectName,
      visibility: acc.visibility,
      counts: {
        notebooks: Number((nbRow && nbRow.c) || 0),
        databases: Number((dbRow && dbRow.c) || 0),
        database_rows: Number((rowCnt && rowCnt.c) || 0),
        docs: Number((docRow && docRow.c) || 0),
        pending_proposals: Number((propRow && propRow.c) || 0)
      },
      agents: ["lyra", "vera", "vesta"],
      surfaces: {
        openaw_one: "/one",
        veil_one: "https://aitherium.com/workspace/one",
        grantdesk: "/grants",
        global_law: "/grants#law",
        auto_ontology: "/grants#ontology",
        taxdesk: "/#app=taxdesk"
      },
      mcp_tools: AITHERONE_MCP_TOOLS.map((t) => t.name)
    });
  }

  // GET / POST /api/one/notebooks
  if (p === "/api/one/notebooks") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, accessBase);
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, project_slug, title, description, icon, color, owner_id, created_at, updated_at
         FROM aitherone_notebooks WHERE project_slug = ? ORDER BY updated_at DESC LIMIT 100`
      )
        .bind(acc.slug)
        .all();
      return json({ ok: true, project: acc.slug, notebooks: (rows && rows.results) || [] });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        ...accessBase,
        requireWrite: true
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const title = String((body && body.title) || "").trim().slice(0, 140);
      if (!title) return errorResponse(400, "bad_request", "Notebook title is required.");
      const description = String((body && body.description) || "").trim().slice(0, 400);
      const icon = Array.from(String((body && body.icon) || "📓").trim()).slice(0, 2).join("") || "📓";
      const color = /^#[0-9a-fA-F]{6}$/.test(String((body && body.color) || "")) ? String(body.color) : "#5FA8FF";
      const id = makeId("nb");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO aitherone_notebooks (id, project_slug, title, description, icon, color, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, acc.slug, title, description, icon, color, String(user.login || user.id), ts, ts)
        .run();
      return json({ ok: true, notebook: { id, project_slug: acc.slug, title, description, icon, color, owner_id: String(user.login || user.id), created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET / POST /api/one/docs (unified directly with workspace_docs!)
  if (p === "/api/one/docs") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, accessBase);
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const q = String(url.searchParams.get("q") || "").trim();
      const like = `%${q}%`;
      const rows = await env.DB.prepare(
        `SELECT id, project_id, slug, title, icon, content_md, pinned, source_url, version, created_by, updated_by, created_at, updated_at
         FROM workspace_docs
         WHERE project_id = ? AND (? = '' OR title LIKE ? OR content_md LIKE ?)
         ORDER BY pinned DESC, updated_at DESC LIMIT 100`
      )
        .bind(acc.projectId, q, like, like)
        .all();
      const docs = ((rows && rows.results) || []).map((d) => ({
        ...d,
        project_slug: acc.slug,
        excerpt: String(d.content_md || "").replace(/[#>*_`[\]()!-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180)
      }));
      return json({ ok: true, project: acc.slug, docs });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        ...accessBase,
        requireWrite: true
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const title = String((body && body.title) || "").trim().slice(0, 160);
      if (!title) return errorResponse(400, "bad_request", "Document title is required.");
      const contentMd = String((body && body.content_md) || "").slice(0, 200000);
      const icon = Array.from(String((body && body.icon) || "📄").trim()).slice(0, 2).join("") || "📄";
      const baseSlug = slugify((body && body.slug) || title);
      const id = makeId("doc");
      const slug = `${baseSlug}-${id.slice(-4)}`;
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO workspace_docs
         (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, 0, NULL, 0, 1, ?, ?, ?, ?)`
      )
        .bind(id, acc.projectId, slug, title, icon, contentMd, actor, actor, ts, ts)
        .run();
      await env.DB.prepare(
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, 'Created in AitherOne', ?)`
      )
        .bind(makeId("rev"), id, acc.projectId, title, contentMd, actor, ts)
        .run();
      return json({ ok: true, doc: { id, project_slug: acc.slug, slug, title, icon, content_md: contentMd, version: 1, created_by: actor, updated_by: actor, created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // /api/one/docs/:id/export/markdown
  const expMatch = /^\/api\/one\/docs\/([^/]+)\/export\/markdown$/.exec(p);
  if (expMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const docId = decodeURIComponent(expMatch[1]);
    const reqSlug = url.searchParams.get("project") || "";
    const resolved = await resolveOneDocAndAccess(env, docId, reqSlug, user, accessBase);
    if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
    const { doc, acc } = resolved;
    const mdOut = `---\ntitle: "${String(doc.title || "").replace(/"/g, '\\"')}"\nproject: "${acc.slug}"\nversion: ${doc.version || 1}\nupdated_at: "${doc.updated_at || ""}"\n---\n\n${doc.content_md || ""}\n`;
    return new Response(mdOut, {
      status: 200,
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${slugify(doc.slug || doc.title)}.md"`
      }
    });
  }

  // /api/one/docs/:id/comments
  const cmtMatch = /^\/api\/one\/docs\/([^/]+)\/comments$/.exec(p);
  if (cmtMatch) {
    const user = await resolveUser();
    const docId = decodeURIComponent(cmtMatch[1]);
    const reqSlug = url.searchParams.get("project") || "";
    if (m === "GET" || m === "HEAD") {
      const resolved = await resolveOneDocAndAccess(env, docId, reqSlug, user, accessBase);
      if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
      const { doc } = resolved;
      const rows = await env.DB.prepare(
        `SELECT id, doc_id, project_slug, author_login, body, anchor_text, resolved, created_at
         FROM aitherone_doc_comments WHERE doc_id = ? ORDER BY created_at ASC LIMIT 100`
      )
        .bind(doc.id)
        .all();
      return json({ ok: true, doc_id: doc.id, comments: (rows && rows.results) || [] });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const resolved = await resolveOneDocAndAccess(env, docId, (body && body.project) || reqSlug, user, {
        ...accessBase,
        requireWrite: true
      });
      if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
      const { doc, acc } = resolved;
      const text = String((body && body.body) || "").trim().slice(0, 4000);
      if (!text) return errorResponse(400, "bad_request", "Comment body is required.");
      const anchor = String((body && body.anchor_text) || "").trim().slice(0, 240);
      const id = makeId("cmt");
      const ts = nowIso();
      const author = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_doc_comments (id, doc_id, project_slug, author_login, body, anchor_text, resolved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      )
        .bind(id, doc.id, acc.slug, author, text, anchor, ts)
        .run();
      return json({ ok: true, comment: { id, doc_id: doc.id, project_slug: acc.slug, author_login: author, body: text, anchor_text: anchor, resolved: 0, created_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // /api/one/proposals (project-wide list)
  if (p === "/api/one/proposals" && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, accessBase);
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const status = String(url.searchParams.get("status") || "").trim();
    const rows = await env.DB.prepare(
      `SELECT p.id, p.doc_id, p.project_slug, p.proposer, p.summary, p.proposed_md, p.status, p.reviewer, p.created_at, p.reviewed_at,
              d.title AS doc_title, d.version AS doc_version
       FROM aitherone_doc_proposals p
       LEFT JOIN workspace_docs d ON d.id = p.doc_id
       WHERE p.project_slug = ? AND (? = '' OR p.status = ?)
       ORDER BY p.created_at DESC LIMIT 100`
    )
      .bind(acc.slug, status, status)
      .all();
    return json({ ok: true, project: acc.slug, proposals: (rows && rows.results) || [] });
  }

  // /api/one/docs/:id/proposals
  const propListMatch = /^\/api\/one\/docs\/([^/]+)\/proposals$/.exec(p);
  if (propListMatch) {
    const user = await resolveUser();
    const docId = decodeURIComponent(propListMatch[1]);
    const reqSlug = url.searchParams.get("project") || "";
    if (m === "GET" || m === "HEAD") {
      const resolved = await resolveOneDocAndAccess(env, docId, reqSlug, user, accessBase);
      if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
      const { doc } = resolved;
      const rows = await env.DB.prepare(
        `SELECT id, doc_id, project_slug, proposer, summary, proposed_md, status, reviewer, created_at, reviewed_at
         FROM aitherone_doc_proposals WHERE doc_id = ? ORDER BY created_at DESC LIMIT 50`
      )
        .bind(doc.id)
        .all();
      return json({ ok: true, doc_id: doc.id, doc_title: doc.title, proposals: (rows && rows.results) || [] });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const resolved = await resolveOneDocAndAccess(env, docId, (body && body.project) || reqSlug, user, {
        ...accessBase,
        requireWrite: true
      });
      if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
      const { doc, acc } = resolved;
      const summary = String((body && body.summary) || "").trim().slice(0, 300);
      const proposedMd = String((body && body.proposed_md) || "").slice(0, 200000);
      if (!summary || !proposedMd) return errorResponse(400, "bad_request", "Both summary and proposed_md are required.");
      const proposer = String((body && body.proposer) || user.login || user.id).slice(0, 80);
      const id = makeId("prop");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO aitherone_doc_proposals (id, doc_id, project_slug, proposer, summary, proposed_md, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
        .bind(id, doc.id, acc.slug, proposer, summary, proposedMd, ts)
        .run();
      return json({ ok: true, proposal: { id, doc_id: doc.id, project_slug: acc.slug, proposer, summary, proposed_md: proposedMd, status: "pending", created_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // /api/one/docs/:id/proposals/:pid/(accept|reject)
  const propActMatch = /^\/api\/one\/docs\/([^/]+)\/proposals\/([^/]+)\/(accept|reject)$/.exec(p);
  if (propActMatch && m === "POST") {
    const user = await resolveUser();
    const docId = decodeURIComponent(propActMatch[1]);
    const propId = decodeURIComponent(propActMatch[2]);
    const action = propActMatch[3];
    const reqSlug = url.searchParams.get("project") || "";
    const resolved = await resolveOneDocAndAccess(env, docId, reqSlug, user, {
      ...accessBase,
      requireWrite: true,
      minRole: "lead"
    });
    if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
    const { doc, acc } = resolved;
    const prop = await env.DB.prepare(`SELECT * FROM aitherone_doc_proposals WHERE id = ? AND doc_id = ? LIMIT 1`).bind(propId, doc.id).first();
    if (!prop) return errorResponse(404, "not_found", "Proposal not found");
    const ts = nowIso();
    const reviewer = String(user.login || user.id);
    if (action === "accept") {
      const nextVersion = Number(doc.version || 1) + 1;
      await env.DB.prepare(
        `UPDATE workspace_docs SET content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ? AND project_id = ?`
      )
        .bind(prop.proposed_md, nextVersion, reviewer, ts, doc.id, acc.projectId)
        .run();
      await env.DB.prepare(
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(makeId("rev"), doc.id, acc.projectId, nextVersion, doc.title, prop.proposed_md, reviewer, `Accepted proposal (${prop.proposer}): ${prop.summary}`, ts)
        .run();
      await env.DB.prepare(
        `UPDATE aitherone_doc_proposals SET status = 'accepted', reviewer = ?, reviewed_at = ? WHERE id = ?`
      )
        .bind(reviewer, ts, prop.id)
        .run();
      return json({ ok: true, status: "accepted", doc_id: doc.id, new_version: nextVersion, reviewer, reviewed_at: ts });
    }
    await env.DB.prepare(
      `UPDATE aitherone_doc_proposals SET status = 'rejected', reviewer = ?, reviewed_at = ? WHERE id = ?`
    )
      .bind(reviewer, ts, prop.id)
      .run();
    return json({ ok: true, status: "rejected", doc_id: doc.id, reviewer, reviewed_at: ts });
  }

  // GET / PUT /api/one/docs/:id
  const docMatch = /^\/api\/one\/docs\/([^/]+)$/.exec(p);
  if (docMatch) {
    const user = await resolveUser();
    const docId = decodeURIComponent(docMatch[1]);
    const reqSlug = url.searchParams.get("project") || "";
    if (m === "GET" || m === "HEAD") {
      const resolved = await resolveOneDocAndAccess(env, docId, reqSlug, user, accessBase);
      if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
      const { doc, acc } = resolved;
      const [revs, cmts, props] = await Promise.all([
        env.DB.prepare(`SELECT id, version, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? AND project_id = ? ORDER BY version DESC LIMIT 20`).bind(doc.id, acc.projectId).all(),
        env.DB.prepare(`SELECT id, author_login, body, anchor_text, resolved, created_at FROM aitherone_doc_comments WHERE doc_id = ? ORDER BY created_at ASC LIMIT 50`).bind(doc.id).all(),
        env.DB.prepare(`SELECT id, proposer, summary, proposed_md, status, reviewer, created_at, reviewed_at FROM aitherone_doc_proposals WHERE doc_id = ? ORDER BY created_at DESC LIMIT 20`).bind(doc.id).all()
      ]);
      return json({
        ok: true,
        doc: { ...doc, project_slug: acc.slug },
        revisions: (revs && revs.results) || [],
        comments: (cmts && cmts.results) || [],
        proposals: (props && props.results) || []
      });
    }
    if (m === "PUT") {
      const body = await readJson(req);
      const resolved = await resolveOneDocAndAccess(env, docId, (body && body.project) || reqSlug, user, {
        ...accessBase,
        requireWrite: true
      });
      if (!resolved.ok) return errorResponse(resolved.status, resolved.code, resolved.message);
      const { doc, acc } = resolved;
      const title = String((body && body.title) !== undefined ? body.title : doc.title).trim().slice(0, 160) || doc.title;
      const contentMd = String((body && body.content_md) !== undefined ? body.content_md : doc.content_md).slice(0, 200000);
      const summary = String((body && body.summary) || "Edited in AitherOne").trim().slice(0, 200);
      const nextVersion = Number(doc.version || 1) + 1;
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `UPDATE workspace_docs SET title = ?, content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ? AND project_id = ?`
      )
        .bind(title, contentMd, nextVersion, actor, ts, doc.id, acc.projectId)
        .run();
      await env.DB.prepare(
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(makeId("rev"), doc.id, acc.projectId, nextVersion, title, contentMd, actor, summary, ts)
        .run();
      return json({ ok: true, doc: { ...doc, project_slug: acc.slug, title, content_md: contentMd, version: nextVersion, updated_by: actor, updated_at: ts } });
    }
    return errorResponse(405, "method_not_allowed", "Use GET or PUT");
  }

  // GET / POST /api/one/databases
  if (p === "/api/one/databases") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, accessBase);
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT d.id, d.project_slug, d.name, d.description, d.icon, d.columns_json, d.owner_id, d.created_at, d.updated_at,
                (SELECT COUNT(*) FROM aitherone_db_rows r WHERE r.database_id = d.id) AS row_count
         FROM aitherone_databases d WHERE d.project_slug = ? ORDER BY d.updated_at DESC LIMIT 100`
      )
        .bind(acc.slug)
        .all();
      const databases = ((rows && rows.results) || []).map((d) => ({
        id: d.id,
        project_slug: d.project_slug,
        name: d.name,
        description: d.description,
        icon: d.icon,
        columns: parseJsonSafe(d.columns_json, []),
        row_count: Number(d.row_count || 0),
        owner_id: d.owner_id,
        created_at: d.created_at,
        updated_at: d.updated_at
      }));
      return json({ ok: true, project: acc.slug, databases });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        ...accessBase,
        requireWrite: true
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const name = String((body && body.name) || "").trim().slice(0, 140);
      if (!name) return errorResponse(400, "bad_request", "Database name is required.");
      const description = String((body && body.description) || "").trim().slice(0, 400);
      const icon = Array.from(String((body && body.icon) || "📊").trim()).slice(0, 2).join("") || "📊";
      const rawCols = Array.isArray(body && body.columns) && body.columns.length
        ? body.columns
        : [
            { key: "title", label: "Title", type: "text" },
            { key: "status", label: "Status", type: "badge" },
            { key: "owner", label: "Owner", type: "text" }
          ];
      const columns = rawCols.slice(0, 20).map((c) => ({
        key: slugify((c && c.key) || (c && c.label) || "col").replace(/-/g, "_"),
        label: String((c && c.label) || (c && c.key) || "Column").slice(0, 48),
        type: ["text", "badge", "number", "date", "url"].includes(c && c.type) ? c.type : "text"
      }));
      const id = makeId("db");
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_databases (id, project_slug, name, description, icon, columns_json, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, acc.slug, name, description, icon, JSON.stringify(columns), actor, ts, ts)
        .run();
      return json({ ok: true, database: { id, project_slug: acc.slug, name, description, icon, columns, row_count: 0, owner_id: actor, created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET / POST /api/one/databases/:id/rows
  const rowsMatch = /^\/api\/one\/databases\/([^/]+)\/rows$/.exec(p);
  if (rowsMatch) {
    const user = await resolveUser();
    const dbId = decodeURIComponent(rowsMatch[1]);
    const db = await env.DB.prepare(`SELECT * FROM aitherone_databases WHERE id = ? LIMIT 1`).bind(dbId).first();
    if (!db) return errorResponse(404, "not_found", "Database not found");
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, db.project_slug, user, accessBase);
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, database_id, project_slug, cells_json, created_by, updated_by, created_at, updated_at
         FROM aitherone_db_rows WHERE database_id = ? AND project_slug = ? ORDER BY updated_at DESC LIMIT 250`
      )
        .bind(db.id, acc.slug)
        .all();
      return json({
        ok: true,
        database: {
          id: db.id,
          project_slug: db.project_slug,
          name: db.name,
          description: db.description,
          icon: db.icon,
          columns: parseJsonSafe(db.columns_json, [])
        },
        rows: ((rows && rows.results) || []).map((r) => ({
          id: r.id,
          cells: parseJsonSafe(r.cells_json, {}),
          created_by: r.created_by,
          updated_by: r.updated_by,
          created_at: r.created_at,
          updated_at: r.updated_at
        }))
      });
    }
    if (m === "POST") {
      const acc = await resolveProjectAccess(env, db.project_slug, user, { ...accessBase, requireWrite: true });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const cells = body && typeof body.cells === "object" && body.cells !== null ? body.cells : body || {};
      const cleanCells = {};
      for (const [k, v] of Object.entries(cells)) {
        if (k === "project") continue;
        cleanCells[String(k).slice(0, 64)] = String(v ?? "").slice(0, 1000);
      }
      const id = makeId("row");
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_db_rows (id, database_id, project_slug, cells_json, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, db.id, acc.slug, JSON.stringify(cleanCells), actor, actor, ts, ts)
        .run();
      await env.DB.prepare(`UPDATE aitherone_databases SET updated_at = ? WHERE id = ? AND project_slug = ?`).bind(ts, db.id, acc.slug).run();
      return json({ ok: true, row: { id, database_id: db.id, cells: cleanCells, created_by: actor, updated_by: actor, created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // DELETE /api/one/databases/:id/rows/:rid
  const rowDelMatch = /^\/api\/one\/databases\/([^/]+)\/rows\/([^/]+)$/.exec(p);
  if (rowDelMatch && m === "DELETE") {
    const user = await resolveUser();
    const dbId = decodeURIComponent(rowDelMatch[1]);
    const rowId = decodeURIComponent(rowDelMatch[2]);
    const db = await env.DB.prepare(`SELECT id, project_slug FROM aitherone_databases WHERE id = ? LIMIT 1`).bind(dbId).first();
    if (!db) return errorResponse(404, "not_found", "Database not found");
    const acc = await resolveProjectAccess(env, db.project_slug, user, { ...accessBase, requireWrite: true, minRole: "lead" });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    await env.DB.prepare(`DELETE FROM aitherone_db_rows WHERE id = ? AND database_id = ? AND project_slug = ?`).bind(rowId, db.id, acc.slug).run();
    return json({ ok: true, deleted: rowId });
  }

  return null;
}

const ro = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
const rw = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const AITHERONE_MCP_TOOLS = [
  {
    name: "one_status",
    description: "Inspect AitherOne workspace counts (notebooks, unified docs, structured databases, rows, pending agent proposals) and linked surfaces.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (default 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_list_notebooks",
    description: "List AitherOne collaborative notebooks in an openAW workspace.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (default 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_create_notebook",
    description: "Create a new AitherOne collaborative notebook in an openAW workspace (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        project: { type: "string", description: "Workspace slug (default 'openaw')." },
        title: { type: "string" },
        description: { type: "string" },
        icon: { type: "string" }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_list_databases",
    description: "List AitherOne Notion-style structured databases and column schemas in a workspace.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (default 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_create_database",
    description: "Create a new AitherOne structured database table with typed columns (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        project: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        columns: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string" },
              label: { type: "string" },
              type: { type: "string", enum: ["text", "badge", "number", "date", "url"] }
            }
          }
        }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_list_database_rows",
    description: "List rows and schema for an AitherOne structured database.",
    inputSchema: {
      type: "object",
      required: ["database_id"],
      properties: { database_id: { type: "string" } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_add_database_row",
    description: "Append a typed row to an AitherOne structured database (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["database_id", "cells"],
      properties: {
        database_id: { type: "string" },
        cells: { type: "object", description: "Map of column keys to string values." }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_propose_doc_edit",
    description: "File a tracked-change Markdown proposal on an AitherOne / openAW workspace document for human Accept/Reject review (never overwrites without approval).",
    inputSchema: {
      type: "object",
      required: ["doc_id", "summary", "proposed_md"],
      properties: {
        doc_id: { type: "string", description: "Document ID or slug." },
        summary: { type: "string", description: "Short summary of proposed edit." },
        proposed_md: { type: "string", description: "Complete proposed Markdown text." },
        proposer: { type: "string", description: "Agent or author name (e.g. lyra, vera, vesta)." }
      },
      additionalProperties: false
    },
    annotations: rw
  }
];

export async function handleAitherOneMcpTool(name, args, { env, user, need, ToolError, isSiteAdmin, effectiveProject, projectBySlug }) {
  const names = new Set(AITHERONE_MCP_TOOLS.map((t) => t.name));
  if (!names.has(name)) return null;
  if (user && user.banned_at) throw new ToolError("This account is suspended");

  await ensureAitherOneTables(env);

  const syntheticDeps = {
    json: (data, status = 200) => ({ __mcpStatus: status, data }),
    errorResponse: (status, code, message) => ({ __mcpStatus: status, error: { code, message } }),
    readJson: async (r) => r.__body || {},
    sessionUser: async () => user || null,
    tokenUser: async () => user || null,
    isSiteAdmin,
    effectiveProject,
    projectBySlug,
    viaHandleApi: true
  };

  async function invoke(method, path, body = null) {
    const u = new URL(`https://openaw.local${path}`);
    const req = { method, headers: new Headers(), __body: body };
    const out = await handleAitherOneRoute(req, env, null, u, syntheticDeps);
    if (!out) throw new ToolError(`AitherOne route failed: ${method} ${path}`);
    if (out.error) throw new ToolError(out.error.message || out.error.code || "AitherOne error");
    return out.data;
  }

  const proj = encodeURIComponent(String((args && args.project) || "openaw"));
  if (name === "one_status") return await invoke("GET", `/api/one/status?project=${proj}`);
  if (name === "one_list_notebooks") return await invoke("GET", `/api/one/notebooks?project=${proj}`);
  if (name === "one_create_notebook") {
    return await invoke("POST", `/api/one/notebooks`, {
      project: (args && args.project) || "openaw",
      title: need(args.title, "title"),
      description: args.description || "",
      icon: args.icon || "📓"
    });
  }
  if (name === "one_list_databases") return await invoke("GET", `/api/one/databases?project=${proj}`);
  if (name === "one_create_database") {
    return await invoke("POST", `/api/one/databases`, {
      project: (args && args.project) || "openaw",
      name: need(args.name, "name"),
      description: args.description || "",
      columns: Array.isArray(args.columns) ? args.columns : undefined
    });
  }
  if (name === "one_list_database_rows") {
    return await invoke("GET", `/api/one/databases/${encodeURIComponent(need(args.database_id, "database_id"))}/rows`);
  }
  if (name === "one_add_database_row") {
    return await invoke("POST", `/api/one/databases/${encodeURIComponent(need(args.database_id, "database_id"))}/rows`, {
      cells: args.cells || {}
    });
  }
  if (name === "one_propose_doc_edit") {
    const docId = encodeURIComponent(need(args.doc_id, "doc_id"));
    return await invoke("POST", `/api/one/docs/${docId}/proposals`, {
      summary: need(args.summary, "summary"),
      proposed_md: need(args.proposed_md, "proposed_md"),
      proposer: args.proposer || (user && user.login) || "agent"
    });
  }
  return null;
}

export const AITHERONE_OPENAPI_PATHS = {
  "/api/one/status": { get: { summary: "AitherOne notebooks, unified docs, databases, and proposal queue status" } },
  "/api/one/notebooks": {
    get: { summary: "List AitherOne collaborative notebooks for a workspace" },
    post: { summary: "Create an AitherOne notebook (authenticated write)" }
  },
  "/api/one/docs": {
    get: { summary: "List AitherOne documents (unified with openAW workspace_docs)" },
    post: { summary: "Create an AitherOne document with initial revision" }
  },
  "/api/one/docs/{id}": {
    get: { summary: "Read an AitherOne document with revisions, comments, and tracked-change proposals" },
    put: { summary: "Update an AitherOne document and append a versioned revision" }
  },
  "/api/one/docs/{id}/proposals": {
    get: { summary: "List tracked-change edit proposals on a document" },
    post: { summary: "Submit an agent or human tracked-change proposal without overwriting live text" }
  },
  "/api/one/docs/{id}/proposals/{pid}/accept": {
    post: { summary: "Accept a tracked-change proposal and atomically write a new document revision" }
  },
  "/api/one/databases": {
    get: { summary: "List AitherOne structured databases and column schemas" },
    post: { summary: "Create an AitherOne structured database" }
  },
  "/api/one/databases/{id}/rows": {
    get: { summary: "List rows in an AitherOne structured database" },
    post: { summary: "Append a row to an AitherOne structured database" }
  }
};
