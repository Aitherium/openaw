// src/workspace-agent-access.js — Tenant/Workspace/User/Agent Scoped Credentials & Read-Only Repo Grants
// Unifies openAW's three workspace pillars for A2A & Workspace Agents:
//   1. Lockbox (Secrets)  — AES-256-GCM encrypted Personal Lockbox (`user_lockbox_secrets`),
//                           Workspace Lockbox (`workspace_lockbox_secrets`), or 1-repo read-only
//                           down-scoped GitHub App installation tokens. ZERO global env.GITHUB_TOKEN fallback.
//   2. Strata (Files/Docs/Repos) — Read-only GitHub contents fetch strictly bounded by explicit
//                           per-agent grants (`openaw_agent_repo_grants`: repo + refs + paths),
//                           plus workspace-scoped `workspace_docs` when enabled on the grant.
//   3. Nexus (Memory/RAG) — Workspace-scoped `workspace_nexus_memories` (`space:<slug>`) when enabled.

const accessTablesReady = new WeakSet();

const REPO_FULL_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;
const REF_RE = /^[A-Za-z0-9._\/-]{1,128}$/;
const SHA_RE = /^[0-9a-f]{7,40}$/i;
const VALID_AUTH_SOURCES = new Set([
  "github_app_installation",
  "workspace_lockbox",
  "user_lockbox",
  "local_bridge",
]);
const VALID_EXECUTION_MODES = new Set(["edge_assisted", "local_only", "webhook"]);
const MAX_FETCHED_FILES = 10;
const MAX_TOTAL_BYTES = 64 * 1024;
const MAX_SINGLE_FILE_BYTES = 18 * 1024;

function randomId(prefix, bytes = 8) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return `${prefix}_${Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function safeJsonArray(raw, fallback = []) {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function normalizeRepoFullName(raw) {
  const s = String(raw || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  const parts = s.split("/").filter(Boolean);
  if (parts.length < 2) return "";
  const candidate = `${parts[0]}/${parts[1]}`;
  return REPO_FULL_RE.test(candidate) ? candidate : "";
}

function normalizeRelPath(raw) {
  const s = String(raw || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!s) return "";
  const segs = s.split("/").filter(Boolean);
  for (const seg of segs) {
    if (seg === "." || seg === ".." || seg.includes("\0") || seg.includes("%")) return null;
  }
  return segs.join("/");
}

function normalizeRefsList(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,\n]+/)
      : [];
  const out = [];
  for (const item of arr) {
    const s = String(item || "").trim();
    if (!s || s === "*") continue;
    if (REF_RE.test(s) && !s.includes("..")) {
      if (!out.includes(s)) out.push(s);
    }
    if (out.length >= 16) break;
  }
  return out;
}

function normalizePathsList(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,\n]+/)
      : [];
  const out = [];
  for (const item of arr) {
    const p = normalizeRelPath(item);
    if (p && !out.includes(p)) out.push(p);
    if (out.length >= 16) break;
  }
  return out;
}

function cleanInstallationIdLocal(raw) {
  const s = String(raw == null ? "" : raw).trim();
  return /^\d{1,20}$/.test(s) ? s : "";
}

function toB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}

function fromB64(b64) {
  const bin = atob(String(b64 || "").replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveLockboxKey(env) {
  const seed = String(
    (env && (env.LOCKBOX_KMS_KEY || env.SESSION_SECRET || env.GITHUB_CLIENT_ID)) || "openaw-lockbox-v1"
  );
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptLockboxSecret(env, plaintext) {
  const val = String(plaintext || "").trim();
  const key = await deriveLockboxKey(env);
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv: ivBytes }, key, new TextEncoder().encode(val));
  const hint = val.length >= 6 ? `••••${val.slice(-4)}` : "••••";
  return {
    ciphertext: toB64(new Uint8Array(ctBuf)),
    iv: toB64(ivBytes),
    key_hint: hint,
  };
}

export async function decryptLockboxSecret(env, ciphertext, iv) {
  if (!ciphertext || !iv) return "";
  const key = await deriveLockboxKey(env);
  const ptBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(iv) },
    key,
    fromB64(ciphertext)
  );
  return new TextDecoder().decode(ptBuf);
}

export async function ensureAgentAccessTables(db) {
  if (!db || accessTablesReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_lockbox_secrets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      workspace_slug TEXT NOT NULL,
      name TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      key_hint TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL,
      created_by_login TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(project_id, name)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_lockbox_proj ON workspace_lockbox_secrets(project_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS user_lockbox_secrets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'personal',
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      key_hint TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(user_id, name, scope)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_user_lockbox_u ON user_lockbox_secrets(user_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS openaw_agent_repo_grants (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      workspace_slug TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      repo_full_name TEXT NOT NULL,
      permission TEXT NOT NULL DEFAULT 'read',
      allowed_refs_json TEXT NOT NULL DEFAULT '[]',
      allowed_paths_json TEXT NOT NULL DEFAULT '[]',
      strata_docs_read INTEGER NOT NULL DEFAULT 0,
      nexus_rag_read INTEGER NOT NULL DEFAULT 0,
      auth_source TEXT NOT NULL DEFAULT 'github_app_installation',
      auth_ref_id TEXT NOT NULL DEFAULT '',
      key_hint TEXT NOT NULL DEFAULT '',
      granted_by_user_id TEXT NOT NULL,
      granted_by_login TEXT NOT NULL DEFAULT '',
      granted_by_role TEXT NOT NULL DEFAULT 'contributor',
      expires_at TEXT,
      revoked_at TEXT,
      revoked_by_user_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_agent_repo_grants_ws ON openaw_agent_repo_grants(workspace_slug, agent_id, revoked_at)`,
    `CREATE INDEX IF NOT EXISTS idx_agent_repo_grants_agent ON openaw_agent_repo_grants(agent_id, revoked_at)`
  ];
  for (const sql of stmts) {
    await db.prepare(sql).run();
  }
  accessTablesReady.add(db);
}

export function formatGrantRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    workspace_slug: row.workspace_slug,
    agent_id: row.agent_id,
    repo_full_name: row.repo_full_name,
    permission: row.permission || "read",
    allowed_refs: safeJsonArray(row.allowed_refs_json, []),
    allowed_paths: safeJsonArray(row.allowed_paths_json, []),
    strata_docs_read: Boolean(Number(row.strata_docs_read || 0)),
    nexus_rag_read: Boolean(Number(row.nexus_rag_read || 0)),
    auth_source: row.auth_source || "github_app_installation",
    auth_ref_id: row.auth_source === "github_app_installation" ? String(row.auth_ref_id || "") : String(row.auth_ref_id || ""),
    key_hint: row.key_hint || "",
    granted_by_user_id: row.granted_by_user_id,
    granted_by_login: row.granted_by_login || "",
    granted_by_role: row.granted_by_role || "contributor",
    expires_at: row.expires_at || null,
    revoked_at: row.revoked_at || null,
    active: !row.revoked_at && (!row.expires_at || row.expires_at > new Date().toISOString()),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function pathAllowedByPrefixes(relPath, allowedPaths) {
  if (!Array.isArray(allowedPaths) || allowedPaths.length === 0) return true;
  const clean = normalizeRelPath(relPath);
  if (clean === null) return false;
  if (!clean) return false;
  const lower = clean.toLowerCase();
  for (const rawPref of allowedPaths) {
    const pref = normalizeRelPath(rawPref);
    if (!pref) continue;
    const lp = pref.toLowerCase();
    if (lower === lp || lower.startsWith(`${lp}/`)) return true;
  }
  return false;
}

export function extractGitHubReferences(text) {
  const src = String(text || "");
  const refs = [];
  const seen = new Set();

  // 1. Explicit GitHub tree/blob URLs: https://github.com/owner/repo/(tree|blob)/ref(/path...)
  const urlRe = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(tree|blob)\/([A-Za-z0-9._-]+)(?:\/([^\s"'<>)\]]+))?/gi;
  let m;
  while ((m = urlRe.exec(src)) !== null) {
    const repo = normalizeRepoFullName(`${m[1]}/${m[2]}`);
    if (!repo) continue;
    const kind = String(m[3] || "tree").toLowerCase();
    const ref = String(m[4] || "").trim();
    const rawPath = String(m[5] || "").replace(/[.,;:!?]+$/, "");
    const path = normalizeRelPath(rawPath);
    if (path === null) continue;
    const key = `${repo.toLowerCase()}@${ref}:${path}`;
    if (!seen.has(key)) {
      seen.add(key);
      refs.push({ repo, kind, ref, path });
    }
  }

  // 2. Bare repo mentions like Aitherium/tendril (if no URL already matched that repo)
  const bareRe = /\b([A-Za-z0-9][A-Za-z0-9_.-]{1,38}\/[A-Za-z0-9_.-]{2,80})\b/g;
  const branchMatch = /\bbranch\s+`?([A-Za-z0-9._\/-]{1,80})`?/i.exec(src);
  const hintedBranch = branchMatch ? String(branchMatch[1]).replace(/[.,;:!?`]+$/, "") : "";
  while ((m = bareRe.exec(src)) !== null) {
    const repo = normalizeRepoFullName(m[1]);
    if (!repo) continue;
    // Skip common non-repo slashes like text/plain, application/json, w/slug, api/mesh
    const first = repo.split("/")[0].toLowerCase();
    if (["text", "application", "image", "audio", "video", "http", "https", "api", "w", "h", "s", "p", "research", "docs", "src", "public"].includes(first)) {
      continue;
    }
    if (!refs.some((r) => r.repo.toLowerCase() === repo.toLowerCase())) {
      refs.push({ repo, kind: "repo", ref: hintedBranch, path: "" });
    }
  }
  return refs;
}

async function resolveGrantGitHubToken(env, grant, agentRow, deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  const repoParts = String(grant.repo_full_name || "").split("/");
  const repoNameOnly = repoParts[1] || "";
  if (!repoNameOnly) return { ok: false, reason: "invalid_repo" };

  if (grant.auth_source === "github_app_installation") {
    const installId = cleanInstallationIdLocal(grant.auth_ref_id);
    if (!installId) return { ok: false, reason: "missing_installation_id" };
    if (typeof deps.mintGitHubInstallationToken !== "function") {
      return { ok: false, reason: "github_app_unavailable" };
    }
    // Cryptographically down-scope GitHub App installation token to ONE repo + READ-ONLY!
    const token = await deps.mintGitHubInstallationToken(env, installId, fetchImpl, {
      repositories: [repoNameOnly],
      permissions: { contents: "read", metadata: "read" },
    });
    return token ? { ok: true, token, label: `github_app:${installId} (1-repo RO)` } : { ok: false, reason: "mint_failed" };
  }

  if (grant.auth_source === "workspace_lockbox") {
    const row = await env.DB.prepare(
      "SELECT ciphertext, iv FROM workspace_lockbox_secrets WHERE id = ? AND project_id = ?"
    ).bind(String(grant.auth_ref_id || ""), String(grant.project_id || "")).first();
    if (!row) return { ok: false, reason: "workspace_secret_missing" };
    const token = await decryptLockboxSecret(env, row.ciphertext, row.iv);
    return token ? { ok: true, token, label: `workspace_lockbox:${grant.key_hint || "••••"}` } : { ok: false, reason: "decrypt_failed" };
  }

  if (grant.auth_source === "user_lockbox") {
    // Strict invariant: contributor Personal Lockbox secret may ONLY run for agents owned by that exact grantor
    if (String(grant.granted_by_user_id) !== String(agentRow.owner_user_id)) {
      return { ok: false, reason: "personal_secret_owner_mismatch" };
    }
    const row = await env.DB.prepare(
      "SELECT ciphertext, iv FROM user_lockbox_secrets WHERE id = ? AND user_id = ?"
    ).bind(String(grant.auth_ref_id || ""), String(grant.granted_by_user_id || "")).first();
    if (!row) return { ok: false, reason: "personal_secret_missing" };
    const token = await decryptLockboxSecret(env, row.ciphertext, row.iv);
    return token ? { ok: true, token, label: `personal_lockbox:${grant.key_hint || "••••"}` } : { ok: false, reason: "decrypt_failed" };
  }

  return { ok: false, reason: "unsupported_auth_source" };
}

async function isRefAllowedForGrant(ownerRepo, requestedRef, allowedRefs, token, fetchImpl) {
  if (!Array.isArray(allowedRefs) || allowedRefs.length === 0) return true;
  if (!requestedRef) return true;
  const reqLower = requestedRef.toLowerCase();
  if (allowedRefs.some((r) => String(r).toLowerCase() === reqLower)) return true;

  // If the caller supplied a pinned commit SHA (e.g. from a GitHub permalink), verify via GitHub compare API
  // that this commit actually lives inside one of the allowed branches (status === "behind" or "identical").
  if (SHA_RE.test(requestedRef) && token) {
    for (const allowedBranch of allowedRefs.slice(0, 3)) {
      try {
        const cmpUrl = `https://api.github.com/repos/${ownerRepo}/compare/${encodeURIComponent(requestedRef)}...${encodeURIComponent(allowedBranch)}`;
        const res = await fetchImpl(cmpUrl, {
          method: "GET",
          redirect: "manual",
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "User-Agent": "openaw-a2a-reader/1.0",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          const status = String((data && data.status) || "").toLowerCase();
          if (status === "identical" || status === "behind") return true;
        }
      } catch {}
    }
  }
  return false;
}

async function ghGetContents(ownerRepo, relPath, ref, token, fetchImpl) {
  const clean = normalizeRelPath(relPath);
  if (clean === null) return { ok: false, status: 400, data: null };
  const encodedPath = clean ? clean.split("/").map(encodeURIComponent).join("/") : "";
  const qs = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const url = `https://api.github.com/repos/${ownerRepo}/contents${encodedPath ? "/" + encodedPath : ""}${qs}`;
  const res = await fetchImpl(url, {
    method: "GET",
    redirect: "manual",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "openaw-a2a-reader/1.0",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return { ok: false, status: res.status, data: null };
  const data = await res.json().catch(() => null);
  return { ok: true, status: res.status, data };
}

function decodeGitHubBase64(b64) {
  try {
    const u8 = fromB64(b64);
    return new TextDecoder("utf-8", { fatal: false }).decode(u8);
  } catch {
    return "";
  }
}

function scoreCandidateFile(fileName, promptLower) {
  const low = String(fileName || "").toLowerCase();
  if (!low) return 0;
  let score = 0;
  if (promptLower.includes(low)) score += 100;
  if (low === "sha256sums" || low.startsWith("sha256sums")) score += 85;
  if (low.includes("architecture")) score += 75;
  if (low === "readme.md") score += 40;
  if (low.endsWith(".md")) score += 20;
  return score;
}

/**
 * Build strictly workspace- and grant-scoped read-only context (Lockbox + Strata + Nexus)
 * for an A2A agent invocation. NEVER falls back to global env.GITHUB_TOKEN.
 */
export async function buildGroundedA2aContext(env, agentRow, taskRow, history, deps = {}) {
  if (!env || !env.DB || !agentRow) {
    return { skipEdgeReply: false, contextBlock: "", verifiedFiles: [], deniedRepos: [], grantIds: [] };
  }
  await ensureAgentAccessTables(env.DB);

  // Respect local_only sovereign execution mode — leave task queued for local adk a2a bridge
  if (String(agentRow.execution_mode || "").toLowerCase() === "local_only") {
    return { skipEdgeReply: true, contextBlock: "", verifiedFiles: [], deniedRepos: [], grantIds: [] };
  }

  // Fail-closed trust kill-switch check before resolving ANY credential
  const activeTrustId = String((taskRow && taskRow.trust_id) || agentRow.trust_id || "").trim();
  if (activeTrustId) {
    let tr = null;
    try {
      tr = await env.DB.prepare(
        "SELECT killswitch_active, expires_at FROM openaw_mesh_trusts WHERE id = ?"
      ).bind(activeTrustId).first();
    } catch {
      return {
        skipEdgeReply: false,
        contextBlock: "ACCESS POLICY: Unable to verify backing mesh trust status; failing closed and denying all repository and workspace credential access.",
        verifiedFiles: [],
        deniedRepos: [{ repo: "*", reason: "trust_check_failed" }],
        grantIds: [],
      };
    }
    if (!tr || Number(tr.killswitch_active || 0) === 1 || (tr.expires_at && tr.expires_at <= new Date().toISOString())) {
      return {
        skipEdgeReply: false,
        contextBlock: "ACCESS POLICY: Backing mesh trust is inactive or kill-switched; all repository and workspace credential access is denied.",
        verifiedFiles: [],
        deniedRepos: [{ repo: "*", reason: "trust_inactive" }],
        grantIds: [],
      };
    }
  }

  let taskMeta = {};
  try { taskMeta = JSON.parse((taskRow && taskRow.metadata_json) || "{}"); } catch { taskMeta = {}; }
  const wsSlug = String(
    (taskRow && taskRow.workspace_slug) ||
    taskMeta.workspace_slug ||
    taskMeta.workspace ||
    taskMeta.room_slug ||
    agentRow.workspace_slug ||
    ""
  ).trim().toLowerCase();

  const nowIso = new Date().toISOString();
  let grantRows = [];
  if (wsSlug) {
    grantRows = (await env.DB.prepare(
      `SELECT * FROM openaw_agent_repo_grants
        WHERE agent_id = ? AND LOWER(workspace_slug) = ?
          AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
        ORDER BY updated_at DESC LIMIT 20`
    ).bind(String(agentRow.id), wsSlug, nowIso).all())?.results || [];
  } else {
    // Only use grants bound to this exact agent's bound workspace (never bleed across workspaces)
    const boundWs = String(agentRow.workspace_slug || "").trim().toLowerCase();
    if (boundWs) {
      grantRows = (await env.DB.prepare(
        `SELECT * FROM openaw_agent_repo_grants
          WHERE agent_id = ? AND LOWER(workspace_slug) = ?
            AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
          ORDER BY updated_at DESC LIMIT 20`
      ).bind(String(agentRow.id), boundWs, nowIso).all())?.results || [];
    }
  }

  // Filter out any grant whose grantor is no longer an active non-banned member of the grant's workspace
  const activeGrants = [];
  for (const gr of grantRows) {
    try {
      const mem = await env.DB.prepare(
        "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ?"
      ).bind(String(gr.project_id), String(gr.granted_by_user_id)).first();
      if (!mem || mem.banned_at) continue;
      const roleLow = String(mem.role || "").toLowerCase();
      const isLeadNow = roleLow === "owner" || roleLow === "lead";
      if (gr.auth_source === "workspace_lockbox" && !isLeadNow) {
        continue;
      }
      if (gr.auth_source === "github_app_installation" && !isLeadNow && String(gr.granted_by_user_id) !== String(agentRow.owner_user_id)) {
        continue;
      }
      activeGrants.push(gr);
    } catch {}
  }

  const recentText = (Array.isArray(history) ? history : [])
    .slice(-4)
    .map((m) =>
      Array.isArray(m && m.parts)
        ? m.parts.map((pt) => (pt && pt.text != null ? String(pt.text) : "")).join("\n")
        : String((m && (m.text || m.body)) || "")
    )
    .join("\n\n");
  const promptLower = recentText.toLowerCase();
  const repoRefs = extractGitHubReferences(recentText);

  const fetchImpl = deps.fetchImpl || fetch;
  const verifiedFiles = [];
  const deniedRepos = [];
  const usedGrantIds = [];
  const sections = [];
  let totalBytes = 0;

  const appendFile = (ownerRepo, ref, path, content) => {
    if (!content || verifiedFiles.length >= MAX_FETCHED_FILES || totalBytes >= MAX_TOTAL_BYTES) return false;
    const clipped = content.slice(0, Math.min(MAX_SINGLE_FILE_BYTES, MAX_TOTAL_BYTES - totalBytes));
    totalBytes += clipped.length;
    verifiedFiles.push({ repo: ownerRepo, ref: ref || "default", path, bytes: clipped.length });
    sections.push(`--- VERIFIED READ-ONLY FILE: ${ownerRepo}@${ref || "default"} :: ${path} ---\n${clipped}`);
    return true;
  };

  for (const refItem of repoRefs) {
    const grant = activeGrants.find(
      (g) => String(g.repo_full_name || "").toLowerCase() === refItem.repo.toLowerCase()
    );
    if (!grant) {
      deniedRepos.push({ repo: refItem.repo, reason: "no_workspace_agent_grant" });
      continue;
    }
    const allowedPaths = safeJsonArray(grant.allowed_paths_json, []);
    const allowedRefs = safeJsonArray(grant.allowed_refs_json, []);
    const targetPath = refItem.path || (allowedPaths[0] || "");
    if (!pathAllowedByPrefixes(targetPath, allowedPaths)) {
      deniedRepos.push({ repo: refItem.repo, path: targetPath, reason: "path_outside_grant" });
      continue;
    }

    const tokRes = await resolveGrantGitHubToken(env, grant, agentRow, deps);
    if (!tokRes.ok || !tokRes.token) {
      deniedRepos.push({ repo: refItem.repo, reason: tokRes.reason || "credential_unavailable" });
      continue;
    }

    const effectiveRef = refItem.ref || (allowedRefs[0] || "");
    const refOk = await isRefAllowedForGrant(grant.repo_full_name, effectiveRef, allowedRefs, tokRes.token, fetchImpl);
    if (!refOk) {
      deniedRepos.push({ repo: refItem.repo, ref: effectiveRef, reason: "ref_outside_grant" });
      continue;
    }

    if (!usedGrantIds.includes(grant.id)) usedGrantIds.push(grant.id);

    const rootRes = await ghGetContents(grant.repo_full_name, targetPath, effectiveRef, tokRes.token, fetchImpl);
    if (!rootRes.ok || !rootRes.data) {
      deniedRepos.push({ repo: refItem.repo, ref: effectiveRef, path: targetPath, reason: `github_http_${rootRes.status}` });
      continue;
    }

    if (!Array.isArray(rootRes.data)) {
      if (rootRes.data.type === "file" && rootRes.data.content) {
        appendFile(grant.repo_full_name, effectiveRef, rootRes.data.path || targetPath, decodeGitHubBase64(rootRes.data.content));
      }
      continue;
    }

    // Directory listing
    const entries = rootRes.data;
    sections.push(
      `--- VERIFIED DIRECTORY: ${grant.repo_full_name}@${effectiveRef || "default"} :: ${targetPath || "/"} ---\n` +
      entries.map((e) => `${e.type === "dir" ? "[dir] " : "[file] "}${e.path || e.name}`).join("\n")
    );

    // Prioritize files explicitly mentioned in the prompt, SHA256SUMS, architecture docs, README
    const fileCandidates = entries
      .filter((e) => e && e.type === "file" && pathAllowedByPrefixes(e.path, allowedPaths))
      .map((e) => ({ entry: e, score: scoreCandidateFile(e.name, promptLower) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    // Also inspect 1-level-down subdirectories when relevant (e.g. `architecture/`, `docs/`)
    const subDirs = entries.filter((e) => {
      if (!e || e.type !== "dir" || !pathAllowedByPrefixes(e.path, allowedPaths)) return false;
      const nm = String(e.name || "").toLowerCase();
      return nm === "architecture" || nm === "docs" || promptLower.includes(nm);
    });

    for (const sd of subDirs.slice(0, 2)) {
      if (verifiedFiles.length >= MAX_FETCHED_FILES || totalBytes >= MAX_TOTAL_BYTES) break;
      const subRes = await ghGetContents(grant.repo_full_name, sd.path, effectiveRef, tokRes.token, fetchImpl);
      if (subRes.ok && Array.isArray(subRes.data)) {
        sections.push(
          `--- VERIFIED SUBDIRECTORY: ${grant.repo_full_name}@${effectiveRef || "default"} :: ${sd.path} ---\n` +
          subRes.data.map((e) => `${e.type === "dir" ? "[dir] " : "[file] "}${e.path || e.name}`).join("\n")
        );
        for (const se of subRes.data) {
          if (se && se.type === "file" && pathAllowedByPrefixes(se.path, allowedPaths)) {
            const sc = scoreCandidateFile(se.name, promptLower) + (String(sd.name || "").toLowerCase() === "architecture" ? 60 : 10);
            fileCandidates.push({ entry: se, score: sc });
          }
        }
      }
    }

    fileCandidates.sort((a, b) => b.score - a.score);
    const fetchedPaths = new Set();
    for (const cand of fileCandidates) {
      if (verifiedFiles.length >= MAX_FETCHED_FILES || totalBytes >= MAX_TOTAL_BYTES) break;
      const fp = cand.entry.path;
      if (!fp || fetchedPaths.has(fp)) continue;
      fetchedPaths.add(fp);
      const fRes = await ghGetContents(grant.repo_full_name, fp, effectiveRef, tokRes.token, fetchImpl);
      if (fRes.ok && fRes.data && fRes.data.content) {
        appendFile(grant.repo_full_name, effectiveRef, fp, decodeGitHubBase64(fRes.data.content));
      }
    }
  }

  // Optional Workspace Strata Docs & Nexus RAG Memory (strictly for the granted workspace's project_id)
  const strataGrant = activeGrants.find((g) => Number(g.strata_docs_read || 0) === 1);
  if (strataGrant && totalBytes < MAX_TOTAL_BYTES) {
    try {
      const docs = (await env.DB.prepare(
        "SELECT title, slug, content_md, updated_at FROM workspace_docs WHERE project_id = ? ORDER BY updated_at DESC LIMIT 4"
      ).bind(String(strataGrant.project_id)).all())?.results || [];
      if (docs.length) {
        const docText = docs
          .map((d) => `### ${d.title} (${d.slug})\n${String(d.content_md || "").slice(0, 1200)}`)
          .join("\n\n")
          .slice(0, Math.max(0, MAX_TOTAL_BYTES - totalBytes));
        if (docText) {
          totalBytes += docText.length;
          sections.push(`--- WORKSPACE STRATA DOCS (${strataGrant.workspace_slug}) ---\n${docText}`);
        }
      }
    } catch {}
  }

  const nexusGrant = activeGrants.find((g) => Number(g.nexus_rag_read || 0) === 1);
  if (nexusGrant && totalBytes < MAX_TOTAL_BYTES) {
    try {
      const mems = (await env.DB.prepare(
        "SELECT title, body, tags_json FROM workspace_nexus_memories WHERE project_id = ? ORDER BY updated_at DESC LIMIT 5"
      ).bind(String(nexusGrant.project_id)).all())?.results || [];
      if (mems.length) {
        const memText = mems
          .map((m) => `- ${m.title || "Memory"}: ${String(m.body || "").slice(0, 600)}`)
          .join("\n")
          .slice(0, Math.max(0, MAX_TOTAL_BYTES - totalBytes));
        if (memText) {
          totalBytes += memText.length;
          sections.push(`--- WORKSPACE NEXUS MEMORIES (space:${nexusGrant.workspace_slug}) ---\n${memText}`);
        }
      }
    } catch {}
  }

  let contextBlock = "";
  if (sections.length || deniedRepos.length) {
    const policyLines = [
      "STRICT REPOSITORY & WORKSPACE ACCESS BOUNDARY (READ-ONLY):",
      "- You may ONLY cite file contents, digests, or headings that appear VERBATIM in the verified sections below.",
      "- NEVER guess, extrapolate, or fabricate hashes, headings, or private repository files.",
      "- If a requested file or repository is listed under DENIED or missing from VERIFIED sections, report NO ACCESS or UNVERIFIED honestly.",
    ];
    if (deniedRepos.length) {
      policyLines.push(
        "DENIED / UNVERIFIED REPOSITORIES: " +
        deniedRepos.map((d) => `${d.repo}${d.path ? "/" + d.path : ""} (${d.reason})`).join(", ")
      );
    }
    contextBlock = policyLines.join("\n") + (sections.length ? "\n\n" + sections.join("\n\n") : "");
  }

  return {
    skipEdgeReply: false,
    contextBlock,
    verifiedFiles,
    deniedRepos,
    grantIds: usedGrantIds,
  };
}

/**
 * HTTP Routes for Workspace-Scoped Agent Credentials, Lockbox, Strata/Nexus & Repo Grants:
 *   GET    /api/workspaces/:slug/agents/access
 *   POST   /api/workspaces/:slug/agents/:agentId/bind
 *   POST   /api/workspaces/:slug/agents/:agentId/grants
 *   DELETE /api/workspaces/:slug/agents/:agentId/grants/:grantId
 *   POST   /api/workspaces/:slug/lockbox
 *   DELETE /api/workspaces/:slug/lockbox/:secretId
 */
export function isWorkspaceAgentAccessPath(p) {
  return (
    /^\/api\/workspaces\/[a-z0-9_-]+\/agents\/access$/i.test(p) ||
    /^\/api\/workspaces\/[a-z0-9_-]+\/agents\/agt_[a-zA-Z0-9_-]+\/(bind|grants(?:\/agrt_[a-zA-Z0-9_-]+)?)$/i.test(p) ||
    /^\/api\/workspaces\/[a-z0-9_-]+\/lockbox(?:\/wlsec_[a-zA-Z0-9_-]+)?$/i.test(p)
  );
}

export async function handleWorkspaceAgentAccessRoute(req, env, ctx, url, deps = {}) {
  const p = url.pathname.replace(/\/+$/, "");
  if (!isWorkspaceAgentAccessPath(p)) return null;
  const { json, errorResponse, readJson, sessionUser, tokenUser, isSiteAdmin, csrfCheck } = deps;
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Database unavailable");
  await ensureAgentAccessTables(env.DB);

  // Resolve authenticated user (session or Bearer PAT)
  let user = null;
  let viaCookie = false;
  if (typeof tokenUser === "function") {
    const tu = await tokenUser(req, env);
    if (tu) user = tu;
  }
  if (!user && typeof sessionUser === "function") {
    const su = await sessionUser(req, env);
    if (su) {
      user = su;
      viaCookie = true;
    }
  }
  if (!user) return errorResponse(401, "auth_required", "Sign in to manage workspace agent access and credentials");

  if (viaCookie && m !== "GET" && m !== "HEAD") {
    if (typeof csrfCheck === "function" && csrfCheck(req)) {
      return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
    }
    const hdr = String(req.headers.get("x-openaw-csrf") || "").trim();
    if (!hdr) return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header");
  }

  const slugMatch = /^\/api\/workspaces\/([a-z0-9_-]+)\//i.exec(p);
  if (!slugMatch) return null;
  const slug = slugMatch[1].toLowerCase();

  const project = await env.DB.prepare(
    "SELECT id, slug, name, visibility FROM projects WHERE LOWER(slug) = ?"
  ).bind(slug).first();
  if (!project) return errorResponse(404, "workspace_not_found", "Workspace not found");

  const mem = await env.DB.prepare(
    "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ?"
  ).bind(project.id, String(user.id)).first();
  const admin = typeof isSiteAdmin === "function" ? Boolean(isSiteAdmin(user, env)) : false;
  if ((!mem || mem.banned_at) && !admin) {
    return errorResponse(403, "forbidden", "Join this workspace to view or configure workspace agent access");
  }

  const myRole = admin && !mem ? "admin" : String((mem && mem.role) || "member").toLowerCase();
  const canManageWorkspaceCreds = admin || myRole === "owner" || myRole === "lead";
  const canManageOwnAgentCreds = admin || ["owner", "lead", "contributor", "member"].includes(myRole);

  // 1. GET /api/workspaces/:slug/agents/access
  if (p === `/api/workspaces/${slug}/agents/access`) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const safeAll = async (sql, ...binds) => {
      try {
        return (await env.DB.prepare(sql).bind(...binds).all())?.results || [];
      } catch {
        return [];
      }
    };
    const [repos, ghRow, wsSecrets, personalSecrets, boundAgents, myAgents, grants, docCt, fileCt, memCt] = await Promise.all([
      safeAll("SELECT id, repo_full_name, default_branch, is_primary FROM project_repos WHERE project_id = ? ORDER BY is_primary DESC, updated_at DESC LIMIT 30", project.id),
      env.DB.prepare("SELECT github_installation_id, CASE WHEN github_token IS NOT NULL AND github_token != '' THEN 1 ELSE 0 END AS has_token, workflow_file, updated_at FROM project_integrations WHERE project_id = ?").bind(project.id).first().catch(() => null),
      safeAll("SELECT id, name, key_hint, note, created_by_login, created_at, updated_at FROM workspace_lockbox_secrets WHERE project_id = ? ORDER BY updated_at DESC LIMIT 50", project.id),
      safeAll("SELECT id, name, scope, key_hint, note, created_at, updated_at FROM user_lockbox_secrets WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50", String(user.id)),
      safeAll("SELECT id, owner_user_id, owner_login, slug, name, description, workspace_slug, project_id, execution_mode, trust_id, visibility, status FROM openaw_mesh_a2a_agents WHERE LOWER(workspace_slug) = ? AND status != 'archived' ORDER BY updated_at DESC LIMIT 50", slug),
      safeAll("SELECT id, owner_user_id, owner_login, slug, name, workspace_slug, execution_mode, trust_id, visibility, status FROM openaw_mesh_a2a_agents WHERE owner_user_id = ? AND status != 'archived' ORDER BY updated_at DESC LIMIT 50", String(user.id)),
      safeAll("SELECT * FROM openaw_agent_repo_grants WHERE project_id = ? ORDER BY revoked_at IS NOT NULL ASC, updated_at DESC LIMIT 100", project.id),
      env.DB.prepare("SELECT COUNT(*) AS c FROM workspace_docs WHERE project_id = ?").bind(project.id).first().catch(() => ({ c: 0 })),
      env.DB.prepare("SELECT COUNT(*) AS c FROM workspace_files WHERE project_id = ? AND scope = 'workspace'").bind(project.id).first().catch(() => ({ c: 0 })),
      env.DB.prepare("SELECT COUNT(*) AS c FROM workspace_nexus_memories WHERE project_id = ?").bind(project.id).first().catch(() => ({ c: 0 })),
    ]);

    return json({
      ok: true,
      workspace: { id: project.id, slug: project.slug, name: project.name, visibility: project.visibility || "public" },
      my_role: myRole,
      can_manage_workspace_creds: canManageWorkspaceCreds,
      can_manage_own_agent_creds: canManageOwnAgentCreds,
      workspace_repos: repos,
      github_integration: {
        has_installation: Boolean(ghRow && ghRow.github_installation_id),
        installation_id: (ghRow && ghRow.github_installation_id) || null,
        has_space_token: Boolean(ghRow && Number(ghRow.has_token || 0) === 1),
        workflow_file: (ghRow && ghRow.workflow_file) || "openaw-awzeal.yml",
      },
      workspace_lockbox: wsSecrets,
      personal_lockbox: personalSecrets,
      strata: { docs_count: Number((docCt && docCt.c) || 0), workspace_files_count: Number((fileCt && fileCt.c) || 0) },
      nexus: { memories_count: Number((memCt && memCt.c) || 0), tenant_id: `space:${project.slug}` },
      workspace_agents: boundAgents,
      my_agents: myAgents,
      grants: grants.map(formatGrantRow),
    });
  }

  // 2. POST /api/workspaces/:slug/lockbox & DELETE /api/workspaces/:slug/lockbox/:secretId
  const lbMatch = /^\/api\/workspaces\/[a-z0-9_-]+\/lockbox(?:\/(wlsec_[a-zA-Z0-9_-]+))?$/i.exec(p);
  if (lbMatch) {
    if (!canManageWorkspaceCreds) {
      return errorResponse(403, "forbidden", "Only workspace owners or leads may manage Workspace Lockbox credentials; contributors can store credentials in their Personal Lockbox for their own agents");
    }
    const secIdParam = lbMatch[1] || "";
    if (m === "POST" && !secIdParam) {
      const b = await readJson(req);
      const rawName = String((b && b.name) || "").trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, "_").slice(0, 80);
      const rawVal = String((b && b.value) || "").trim();
      const note = String((b && b.note) || "").trim().slice(0, 200);
      if (!rawName || rawName.length < 2) return errorResponse(400, "invalid_name", "Secret name is required (e.g. GITHUB_TENDRIL_RO)");
      if (!rawVal || rawVal.length < 6) return errorResponse(400, "invalid_value", "Secret value is required");
      const enc = await encryptLockboxSecret(env, rawVal);
      const nowIso = new Date().toISOString();
      const existing = await env.DB.prepare(
        "SELECT id FROM workspace_lockbox_secrets WHERE project_id = ? AND name = ?"
      ).bind(project.id, rawName).first();
      const id = existing ? existing.id : randomId("wlsec", 8);
      if (existing) {
        await env.DB.prepare(
          "UPDATE workspace_lockbox_secrets SET ciphertext = ?, iv = ?, key_hint = ?, note = ?, updated_at = ? WHERE id = ?"
        ).bind(enc.ciphertext, enc.iv, enc.key_hint, note, nowIso, id).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO workspace_lockbox_secrets (id, project_id, workspace_slug, name, ciphertext, iv, key_hint, note, created_by_user_id, created_by_login, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(id, project.id, project.slug, rawName, enc.ciphertext, enc.iv, enc.key_hint, note, String(user.id), String(user.login || "member"), nowIso, nowIso).run();
      }
      return json({
        ok: true,
        secret: { id, name: rawName, key_hint: enc.key_hint, note, workspace_slug: project.slug, updated_at: nowIso }
      }, existing ? 200 : 201);
    }
    if (m === "DELETE" && secIdParam) {
      await env.DB.prepare(
        "DELETE FROM workspace_lockbox_secrets WHERE id = ? AND project_id = ?"
      ).bind(secIdParam, project.id).run();
      // Fail-closed: also revoke any grants referencing this deleted secret
      await env.DB.prepare(
        "UPDATE openaw_agent_repo_grants SET revoked_at = ?, revoked_by_user_id = ? WHERE project_id = ? AND auth_source = 'workspace_lockbox' AND auth_ref_id = ? AND revoked_at IS NULL"
      ).bind(new Date().toISOString(), String(user.id), project.id, secIdParam).run();
      return json({ ok: true, deleted: secIdParam });
    }
    return errorResponse(405, "method_not_allowed", "Use POST or DELETE");
  }

  // 3. POST /api/workspaces/:slug/agents/:agentId/bind
  const bindMatch = /^\/api\/workspaces\/[a-z0-9_-]+\/agents\/(agt_[a-zA-Z0-9_-]+)\/bind$/i.exec(p);
  if (bindMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const agentId = bindMatch[1];
    const ag = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_a2a_agents WHERE id = ? AND status != 'archived'"
    ).bind(agentId).first();
    if (!ag) return errorResponse(404, "agent_not_found", "Agent not found");
    const isAgentOwner = String(ag.owner_user_id) === String(user.id);
    const agWsLower = String(ag.workspace_slug || "").trim().toLowerCase();
    const isBoundHere = Boolean(agWsLower && agWsLower === project.slug.toLowerCase());
    if (!isAgentOwner && !admin) {
      if (!canManageWorkspaceCreds || !isBoundHere) {
        return errorResponse(403, "forbidden", "Only the agent owner may bind an external or unbound agent; workspace leads may only update agents already bound to this workspace");
      }
    }
    const b = await readJson(req);
    const nextModeRaw = String((b && b.execution_mode) || ag.execution_mode || "edge_assisted").trim().toLowerCase();
    const nextMode = VALID_EXECUTION_MODES.has(nextModeRaw) ? nextModeRaw : "edge_assisted";
    const unbind = Boolean(b && b.unbind);
    const nextSlug = unbind ? "" : project.slug;
    const nextProjId = unbind ? "" : project.id;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE openaw_mesh_a2a_agents SET workspace_slug = ?, project_id = ?, execution_mode = ?, updated_at = ? WHERE id = ?"
    ).bind(nextSlug, nextProjId, nextMode, nowIso, agentId).run();
    if (!unbind && b && b.backfill_tasks !== false && (isAgentOwner || admin)) {
      await env.DB.prepare(
        "UPDATE openaw_mesh_a2a_tasks SET workspace_slug = ?, project_id = ? WHERE agent_id = ? AND (workspace_slug IS NULL OR workspace_slug = '')"
      ).bind(project.slug, project.id, agentId).run().catch(() => {});
    }
    return json({ ok: true, agent_id: agentId, workspace_slug: nextSlug, project_id: nextProjId, execution_mode: nextMode });
  }

  // 4. POST / DELETE /api/workspaces/:slug/agents/:agentId/grants(/:grantId)
  const grantMatch = /^\/api\/workspaces\/[a-z0-9_-]+\/agents\/(agt_[a-zA-Z0-9_-]+)\/grants(?:\/(agrt_[a-zA-Z0-9_-]+))?$/i.exec(p);
  if (grantMatch) {
    const agentId = grantMatch[1];
    const grantId = grantMatch[2] || "";
    const ag = await env.DB.prepare(
      "SELECT * FROM openaw_mesh_a2a_agents WHERE id = ? AND status != 'archived'"
    ).bind(agentId).first();
    if (!ag) return errorResponse(404, "agent_not_found", "Agent not found");
    const isAgentOwner = String(ag.owner_user_id) === String(user.id);
    const agWsLower = String(ag.workspace_slug || "").trim().toLowerCase();
    const isBoundHere = Boolean(agWsLower && agWsLower === project.slug.toLowerCase());

    if (m === "DELETE" && grantId) {
      const existing = await env.DB.prepare(
        "SELECT * FROM openaw_agent_repo_grants WHERE id = ? AND project_id = ? AND agent_id = ?"
      ).bind(grantId, project.id, agentId).first();
      if (!existing) return errorResponse(404, "grant_not_found", "Grant not found");
      const isGrantor = String(existing.granted_by_user_id) === String(user.id);
      if (!isGrantor && !isAgentOwner && !canManageWorkspaceCreds) {
        return errorResponse(403, "forbidden", "Only the grantor, agent owner, or workspace owner/lead may revoke this grant");
      }
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE openaw_agent_repo_grants SET revoked_at = ?, revoked_by_user_id = ?, updated_at = ? WHERE id = ?"
      ).bind(nowIso, String(user.id), nowIso, grantId).run();
      return json({ ok: true, revoked: grantId });
    }

    if (m === "POST" && !grantId) {
      if (agWsLower && !isBoundHere) {
        return errorResponse(403, "agent_bound_elsewhere", "This agent is bound to another workspace and cannot receive grants here");
      }
      if (!agWsLower && !isAgentOwner && !admin) {
        return errorResponse(403, "forbidden", "Only the agent owner may bind an unbound agent and grant it workspace access");
      }
      const b = await readJson(req);
      const repoFull = normalizeRepoFullName(b && b.repo_full_name);
      if (!repoFull) return errorResponse(400, "invalid_repo", "repo_full_name must be owner/repo (e.g. Aitherium/tendril)");
      const authSource = String((b && b.auth_source) || "github_app_installation").trim().toLowerCase();
      if (!VALID_AUTH_SOURCES.has(authSource)) {
        return errorResponse(400, "invalid_auth_source", "auth_source must be github_app_installation, workspace_lockbox, user_lockbox, or local_bridge");
      }
      const allowedRefs = normalizeRefsList(b && b.allowed_refs);
      const allowedPaths = normalizePathsList(b && b.allowed_paths);
      const strataDocsRead = b && b.strata_docs_read ? 1 : 0;
      const nexusRagRead = b && b.nexus_rag_read ? 1 : 0;
      const expiresHours = Number((b && b.expires_in_hours) || 0);
      const expiresAt = expiresHours > 0 && expiresHours <= 8760
        ? new Date(Date.now() + expiresHours * 3600 * 1000).toISOString()
        : null;

      let authRefId = String((b && b.auth_ref_id) || "").trim();
      let keyHint = "";

      // Enforce Role × Credential Ownership Matrix
      if (authSource === "local_bridge") {
        if (!isAgentOwner && !admin) {
          return errorResponse(403, "forbidden", "Only the agent owner can configure local_bridge execution mode");
        }
        await env.DB.prepare(
          "UPDATE openaw_mesh_a2a_agents SET workspace_slug = ?, project_id = ?, execution_mode = 'local_only', updated_at = ? WHERE id = ?"
        ).bind(project.slug, project.id, new Date().toISOString(), agentId).run();
        authRefId = "local_awdk_bridge";
        keyHint = "Local PC (0 cloud creds)";
      } else if (authSource === "workspace_lockbox") {
        if (!canManageWorkspaceCreds) {
          return errorResponse(403, "forbidden", "Only workspace owners or leads may bind Workspace Lockbox credentials");
        }
        const inlinePat = String((b && b.secret_value) || "").trim();
        if (!authRefId && inlinePat) {
          if (inlinePat.length < 6) {
            return errorResponse(400, "invalid_value", "Secret value must be at least 6 characters");
          }
          const secName = String((b && b.secret_name) || `GH_${repoFull.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}_RO`).slice(0, 80);
          const enc = await encryptLockboxSecret(env, inlinePat);
          const nowIso = new Date().toISOString();
          const exSec = await env.DB.prepare(
            "SELECT id FROM workspace_lockbox_secrets WHERE project_id = ? AND name = ?"
          ).bind(project.id, secName).first();
          authRefId = exSec ? exSec.id : randomId("wlsec", 8);
          if (exSec) {
            await env.DB.prepare(
              "UPDATE workspace_lockbox_secrets SET ciphertext = ?, iv = ?, key_hint = ?, updated_at = ? WHERE id = ?"
            ).bind(enc.ciphertext, enc.iv, enc.key_hint, nowIso, authRefId).run();
          } else {
            await env.DB.prepare(
              `INSERT INTO workspace_lockbox_secrets (id, project_id, workspace_slug, name, ciphertext, iv, key_hint, note, created_by_user_id, created_by_login, created_at, updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
            ).bind(authRefId, project.id, project.slug, secName, enc.ciphertext, enc.iv, enc.key_hint, `Scoped read-only repo grant for ${repoFull}`, String(user.id), String(user.login || "member"), nowIso, nowIso).run();
          }
          keyHint = enc.key_hint;
        } else {
          const secRow = await env.DB.prepare(
            "SELECT id, key_hint FROM workspace_lockbox_secrets WHERE id = ? AND project_id = ?"
          ).bind(authRefId, project.id).first();
          if (!secRow) return errorResponse(404, "secret_not_found", "Referenced Workspace Lockbox secret not found in this workspace");
          keyHint = secRow.key_hint || "••••";
        }
      } else if (authSource === "user_lockbox") {
        if (!isAgentOwner && !admin) {
          return errorResponse(403, "forbidden", "Contributors may only bind their Personal Lockbox credentials to agents they own");
        }
        const inlinePat = String((b && b.secret_value) || "").trim();
        if (!authRefId && inlinePat) {
          if (inlinePat.length < 6) {
            return errorResponse(400, "invalid_value", "Secret value must be at least 6 characters");
          }
          const secName = String((b && b.secret_name) || `GH_${repoFull.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}_RO`).slice(0, 80);
          const secScope = `space:${project.slug}`;
          const enc = await encryptLockboxSecret(env, inlinePat);
          const nowIso = new Date().toISOString();
          const exSec = await env.DB.prepare(
            "SELECT id FROM user_lockbox_secrets WHERE user_id = ? AND name = ? AND scope = ?"
          ).bind(String(user.id), secName, secScope).first();
          authRefId = exSec ? exSec.id : randomId("lsec", 8);
          if (exSec) {
            await env.DB.prepare(
              "UPDATE user_lockbox_secrets SET ciphertext = ?, iv = ?, key_hint = ?, updated_at = ? WHERE id = ?"
            ).bind(enc.ciphertext, enc.iv, enc.key_hint, nowIso, authRefId).run();
          } else {
            await env.DB.prepare(
              `INSERT INTO user_lockbox_secrets (id, user_id, name, scope, ciphertext, iv, key_hint, note, created_at, updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?)`
            ).bind(authRefId, String(user.id), secName, secScope, enc.ciphertext, enc.iv, enc.key_hint, `Personal read-only grant for ${repoFull} in ${project.slug}`, nowIso, nowIso).run();
          }
          keyHint = enc.key_hint;
        } else {
          const secRow = await env.DB.prepare(
            "SELECT id, key_hint FROM user_lockbox_secrets WHERE id = ? AND user_id = ?"
          ).bind(authRefId, String(user.id)).first();
          if (!secRow) return errorResponse(404, "secret_not_found", "Referenced Personal Lockbox secret not found for your account");
          keyHint = secRow.key_hint || "••••";
        }
      } else if (authSource === "github_app_installation") {
        // Confused-deputy defense: never let an arbitrary user guess another org's numeric installation_id!
        // Allowed ONLY when:
        //   (a) caller is a site admin, OR
        //   (b) caller is workspace owner/lead using the workspace's already-configured installation_id, OR
        //   (c) caller owns the target agent AND GitHub App API verifies installation.account.login === caller's GitHub login (personal account install).
        if (!canManageWorkspaceCreds && !isAgentOwner) {
          return errorResponse(403, "forbidden", "Only workspace owners/leads or the agent owner may bind a GitHub App installation");
        }
        const ghRow = await env.DB.prepare(
          "SELECT github_installation_id FROM project_integrations WHERE project_id = ?"
        ).bind(project.id).first().catch(() => null);
        const wsInstallId = cleanInstallationIdLocal(ghRow && ghRow.github_installation_id);
        let installId = cleanInstallationIdLocal(authRefId);
        if (!installId && canManageWorkspaceCreds && wsInstallId) {
          installId = wsInstallId;
        }
        if (!installId) {
          return errorResponse(400, "invalid_installation_id", "Provide a valid numeric GitHub App installation ID (or configure one on the workspace)");
        }
        const matchesWorkspaceInstall = Boolean(wsInstallId && installId === wsInstallId && canManageWorkspaceCreds);
        if (!admin && !matchesWorkspaceInstall) {
          let verifiedOwner = false;
          if (typeof deps.verifyGitHubInstallationOwner === "function") {
            verifiedOwner = Boolean(await deps.verifyGitHubInstallationOwner(env, installId, user, repoFull));
          }
          if (!verifiedOwner) {
            return errorResponse(
              403,
              "installation_not_verified",
              "You can only bind a GitHub App installation verified for your GitHub account or configured by this workspace's owner. For external private repos, store a fine-grained read-only PAT in Personal/Workspace Lockbox or use Local awdk Bridge."
            );
          }
        }
        authRefId = installId;
        keyHint = `App #${installId} · 1-repo RO`;
      }

      const nowIso = new Date().toISOString();
      const newGrantId = randomId("agrt", 8);
      await env.DB.prepare(
        `INSERT INTO openaw_agent_repo_grants (
          id, project_id, workspace_slug, agent_id, repo_full_name, permission,
          allowed_refs_json, allowed_paths_json, strata_docs_read, nexus_rag_read,
          auth_source, auth_ref_id, key_hint,
          granted_by_user_id, granted_by_login, granted_by_role, expires_at, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        newGrantId, project.id, project.slug, agentId, repoFull, "read",
        JSON.stringify(allowedRefs), JSON.stringify(allowedPaths), strataDocsRead, nexusRagRead,
        authSource, authRefId, keyHint,
        String(user.id), String(user.login || "member"), myRole, expiresAt, nowIso, nowIso
      ).run();

      // Ensure agent is bound to this workspace if currently unbound
      if (!ag.workspace_slug) {
        await env.DB.prepare(
          "UPDATE openaw_mesh_a2a_agents SET workspace_slug = ?, project_id = ?, updated_at = ? WHERE id = ?"
        ).bind(project.slug, project.id, nowIso, agentId).run().catch(() => {});
      }

      const created = await env.DB.prepare("SELECT * FROM openaw_agent_repo_grants WHERE id = ?").bind(newGrantId).first();
      return json({ ok: true, grant: formatGrantRow(created) }, 201);
    }

    return errorResponse(405, "method_not_allowed", "Use POST or DELETE");
  }

  return null;
}
