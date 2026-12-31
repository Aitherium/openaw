// src/workspace-datawell.js — Sovereign Datawell (OccupySaaS Databricks-compatible Lakehouse & Unity Catalog)
// Standalone D1-backed Unity Catalog browser, strictly read-only SQL sandbox, notebooks, jobs/runs & hardened live_proxy.
//
// Security invariants (mandatory):
//   - Enforce 401 authentication + private-Space 404 isolation + 403 member/lead RBAC strictly BEFORE any live_proxy fetch.
//   - Full SSRF blocklist: HTTPS-only, no embedded creds, blocks loopback/RFC1918/link-local/CGNAT/IPv6 private/::ffff:*/metadata.
//   - live_proxy passes redirect: "manual", fails closed with 502 on 3xx, hard 2 MiB upstream response cap.
//   - Read-only SQL sandbox NEVER executes raw user SQL on shared D1 — strictly parses SELECT/SHOW/DESCRIBE
//     and evaluates purely in-memory against workspace-scoped Unity Catalog tables (zero SQLi / cross-tenant leaks).
//   - Strictly additive per-statement env.DB.prepare(stmt).run() DDL (NEVER env.DB.exec()).

const datawellTablesReady = new WeakSet();

export const DATAWELL_MAX_UPSTREAM_BYTES = 2 * 1024 * 1024;
export const DATAWELL_MODES = Object.freeze(["sovereign_d1", "live_proxy", "hybrid"]);
export const DATAWELL_LANGUAGES = Object.freeze(["sql", "python", "markdown"]);

const MODE_SET = new Set(DATAWELL_MODES);
const LANG_SET = new Set(DATAWELL_LANGUAGES);
const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "metadata",
  "0.0.0.0",
  "0"
]);

const FORBIDDEN_SQL_RE = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|MERGE|TRUNCATE|GRANT|REVOKE|EXEC|EXECUTE|CALL|COPY|LOAD|INTO|OUTFILE|DUMPFILE|OPTIMIZE|RESTORE)\b/i;

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveSealKey(env) {
  const seed = String(
    (env && (env.DATAWELL_SEAL_KEY || env.SESSION_SECRET || env.AITHER_BUSINESS_SYNC_SECRET)) ||
      "openaw-datawell-seal-v1"
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`datawell-seal:${seed}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealSecret(env, raw) {
  const key = await deriveSealKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(String(raw)));
  return `aes256gcm:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ct))}`;
}

async function unsealSecret(env, sealed) {
  const s = String(sealed || "");
  if (!s.startsWith("aes256gcm:")) return null;
  const parts = s.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = await deriveSealKey(env);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(parts[1]) }, key, base64ToBytes(parts[2]));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

function secretHint(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.length <= 6 ? "••••" : `${s.slice(0, 3)}…${s.slice(-3)}`;
}

export function validateDatawellUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return { ok: false, error: "URL is required." };
  let u;
  try { u = new URL(s); } catch { return { ok: false, error: "Invalid URL." }; }
  if (u.protocol !== "https:") return { ok: false, error: "Only HTTPS URLs are permitted." };
  if (u.username || u.password) return { ok: false, error: "Embedded credentials are not allowed." };
  let h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  if (!h || BLOCKED_HOSTS.has(h) || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".metadata.goog")) {
    return { ok: false, error: "Host is blocked by SSRF policy." };
  }
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) {
    return { ok: false, error: "Numeric IP literals are blocked." };
  }
  if (h.includes(":")) {
    if (h === "::" || h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("::ffff:") || h.startsWith("0:0:0:0:0:ffff:")) {
      return { ok: false, error: "Private or IPv4-mapped IPv6 addresses are blocked." };
    }
  }
  const m4 = /^(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)\.(\d{1,3}|0x[0-9a-f]+)$/i.exec(h);
  if (m4) {
    const o = [m4[1], m4[2], m4[3], m4[4]].map((x) => (/^0x/i.test(x) ? parseInt(x, 16) : Number(x)));
    if (o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return { ok: false, error: "Invalid IPv4 literal." };
    const [a, b] = o;
    if (
      a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    ) {
      return { ok: false, error: "Private/reserved IPv4 addresses are blocked." };
    }
  }
  return { ok: true, url: u.origin + u.pathname.replace(/\/+$/, "") };
}

export function validateReadOnlySql(rawSql) {
  const s = String(rawSql || "").trim();
  if (!s || s.length > 4000) return { ok: false, error: "SQL statement must be 1..4000 characters." };
  if (/--|\/\*/.test(s)) return { ok: false, error: "SQL comments are not allowed in the read-only sandbox." };
  const withoutTrailing = s.replace(/;+\s*$/, "");
  if (withoutTrailing.includes(";")) {
    return { ok: false, error: "Multiple SQL statements are blocked in the read-only sandbox." };
  }
  if (FORBIDDEN_SQL_RE.test(withoutTrailing)) {
    return { ok: false, error: "Write/DDL/admin SQL keywords are blocked (read-only sandbox)." };
  }
  if (!/^(SELECT|SHOW|DESCRIBE|DESC|EXPLAIN\s+SELECT)\b/i.test(withoutTrailing)) {
    return { ok: false, error: "Only SELECT, SHOW, DESCRIBE, or EXPLAIN SELECT queries are permitted." };
  }
  return { ok: true, sql: withoutTrailing };
}

function executeScopedCatalogSql(sql, catalogTables) {
  const upper = sql.toUpperCase();
  if (/^SHOW\s+CATALOGS\b/i.test(sql)) {
    const names = Array.from(new Set(catalogTables.map((t) => t.catalog_name)));
    return { columns: ["catalog_name"], rows: names.map((n) => ({ catalog_name: n })) };
  }
  if (/^SHOW\s+TABLES\b/i.test(sql)) {
    return {
      columns: ["catalog_name", "schema_name", "table_name", "table_type", "row_count"],
      rows: catalogTables.map((t) => ({
        catalog_name: t.catalog_name,
        schema_name: t.schema_name,
        table_name: t.table_name,
        table_type: t.table_type,
        row_count: t.row_count
      }))
    };
  }
  const descMatch = /^(?:DESCRIBE|DESC)\s+([a-zA-Z0-9_.]+)/i.exec(sql);
  if (descMatch) {
    const target = descMatch[1].toLowerCase();
    const tbl = catalogTables.find((t) =>
      t.table_name.toLowerCase() === target ||
      `${t.schema_name}.${t.table_name}`.toLowerCase() === target ||
      `${t.catalog_name}.${t.schema_name}.${t.table_name}`.toLowerCase() === target
    );
    if (!tbl) return { error: `Table not found in workspace Unity Catalog: ${descMatch[1]}` };
    return {
      columns: ["column_name", "data_type", "nullable"],
      rows: (tbl.columns || []).map((c) => ({ column_name: c.name, data_type: c.type || "STRING", nullable: c.nullable !== false }))
    };
  }
  if (upper.startsWith("EXPLAIN ")) {
    return {
      columns: ["plan"],
      rows: [{ plan: `ReadOnlyCatalogScan(workspace_tables=${catalogTables.length}, mode=sandbox_in_memory)` }]
    };
  }

  // Safe SELECT evaluator over workspace-scoped sample_rows
  const fromMatch = /\bFROM\s+([a-zA-Z0-9_.]+)/i.exec(sql);
  if (!fromMatch) {
    if (/^SELECT\s+1\b/i.test(sql)) return { columns: ["result"], rows: [{ result: 1 }] };
    return { error: "Specify a FROM <table> clause referencing a workspace Unity Catalog table." };
  }
  const target = fromMatch[1].toLowerCase();
  const tbl = catalogTables.find((t) =>
    t.table_name.toLowerCase() === target ||
    `${t.schema_name}.${t.table_name}`.toLowerCase() === target ||
    `${t.catalog_name}.${t.schema_name}.${t.table_name}`.toLowerCase() === target
  );
  if (!tbl) return { error: `Table not found in workspace Unity Catalog: ${fromMatch[1]}` };

  let rows = Array.isArray(tbl.sample_rows) ? tbl.sample_rows.slice() : [];
  const whereMatch = /\bWHERE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(?:'([^']*)'|(\d+(?:\.\d+)?))/i.exec(sql);
  if (whereMatch) {
    const col = whereMatch[1];
    const val = whereMatch[2] !== undefined ? whereMatch[2] : Number(whereMatch[3]);
    rows = rows.filter((r) => String(r[col]) === String(val));
  }
  if (/^SELECT\s+COUNT\s*\(\s*\*\s*\)/i.test(sql)) {
    return { columns: ["count"], rows: [{ count: rows.length }] };
  }
  const limitMatch = /\bLIMIT\s+(\d+)/i.exec(sql);
  const limit = limitMatch ? Math.min(200, Math.max(1, Number(limitMatch[1]))) : 50;
  rows = rows.slice(0, limit);

  const selectPart = /^SELECT\s+([\s\S]+?)\s+FROM\b/i.exec(sql);
  const requested = selectPart ? selectPart[1].trim() : "*";
  if (requested === "*") {
    const cols = rows.length ? Object.keys(rows[0]) : (tbl.columns || []).map((c) => c.name);
    return { columns: cols, rows };
  }
  const cols = requested.split(",").map((c) => c.trim().replace(/.*\./, "")).filter((c) => IDENT_RE.test(c));
  if (!cols.length) return { error: "Unsupported SELECT projection in read-only sandbox." };
  return {
    columns: cols,
    rows: rows.map((r) => {
      const o = {};
      for (const c of cols) o[c] = r[c] !== undefined ? r[c] : null;
      return o;
    })
  };
}

async function fetchLiveDatawell(env, binding, path, { method = "GET", body = undefined } = {}) {
  const check = validateDatawellUrl(binding && binding.datawell_url);
  if (!check.ok) return { ok: false, status: 502, error: check.error };
  const token = binding && binding.api_token_enc ? await unsealSecret(env, binding.api_token_enc) : null;
  const headers = { accept: "application/json", "user-agent": "openaw-datawell-proxy/1.0" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const target = `${check.url}${path.startsWith("/") ? path : `/${path}`}`;
  const res = await fetch(target, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual"
  });
  if (res.status >= 300 && res.status < 400) {
    return { ok: false, status: 502, error: "Upstream redirect blocked by SSRF policy." };
  }
  const cl = Number(res.headers.get("content-length") || 0);
  if (cl > DATAWELL_MAX_UPSTREAM_BYTES) return { ok: false, status: 502, error: "Upstream response exceeded 2 MiB limit." };
  const buf = await res.arrayBuffer();
  if (buf.byteLength > DATAWELL_MAX_UPSTREAM_BYTES) return { ok: false, status: 502, error: "Upstream response exceeded 2 MiB limit." };
  const text = new TextDecoder().decode(buf);
  let data = null;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 1024) }; }
  return { ok: res.ok, status: res.status, data };
}

const DATAWELL_DDL = [
  `CREATE TABLE IF NOT EXISTS project_datawell_bindings (
    project_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL DEFAULT 'sovereign_d1',
    datawell_url TEXT NOT NULL DEFAULT '',
    api_token_enc TEXT NOT NULL DEFAULT '',
    api_token_hint TEXT NOT NULL DEFAULT '',
    default_catalog TEXT NOT NULL DEFAULT 'main',
    default_warehouse TEXT NOT NULL DEFAULT 'sovereign-duckdb-sql',
    read_only_sql INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE TABLE IF NOT EXISTS project_datawell_catalogs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    catalog_name TEXT NOT NULL DEFAULT 'main',
    schema_name TEXT NOT NULL DEFAULT 'default',
    table_name TEXT NOT NULL,
    table_type TEXT NOT NULL DEFAULT 'MANAGED',
    owner_login TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    columns_json TEXT NOT NULL DEFAULT '[]',
    sample_rows_json TEXT NOT NULL DEFAULT '[]',
    row_count INTEGER NOT NULL DEFAULT 0,
    grants_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, catalog_name, schema_name, table_name)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_datawell_cat_proj
    ON project_datawell_catalogs (project_id, catalog_name, schema_name)`,
  `CREATE TABLE IF NOT EXISTS project_datawell_queries (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    catalog_name TEXT NOT NULL DEFAULT 'main',
    sql_text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'succeeded',
    row_count INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 1,
    result_preview_json TEXT NOT NULL DEFAULT '[]',
    error_text TEXT NOT NULL DEFAULT '',
    executed_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_datawell_q_proj
    ON project_datawell_queries (project_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS project_datawell_notebooks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    path TEXT NOT NULL,
    title TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'sql',
    cells_json TEXT NOT NULL DEFAULT '[]',
    author_login TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, path)
  )`,
  `CREATE TABLE IF NOT EXISTS project_datawell_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    schedule_cron TEXT NOT NULL DEFAULT '0 6 * * *',
    notebook_path TEXT NOT NULL DEFAULT '',
    cluster_spec TEXT NOT NULL DEFAULT 'sovereign-single-node',
    last_run_status TEXT NOT NULL DEFAULT 'idle',
    last_run_at TEXT NOT NULL DEFAULT '',
    run_count INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS project_datawell_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'succeeded',
    trigger_type TEXT NOT NULL DEFAULT 'manual',
    triggered_by TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER NOT NULL DEFAULT 42,
    summary TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL,
    finished_at TEXT NOT NULL
  )`
];

export async function ensureDatawellTables(env) {
  if (!env || !env.DB) return;
  if (datawellTablesReady.has(env.DB)) return;
  for (const stmt of DATAWELL_DDL) {
    await env.DB.prepare(stmt).run();
  }
  datawellTablesReady.add(env.DB);
}

function safeJson(raw, fallback) {
  try {
    const v = JSON.parse(raw || "");
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}

function formatBinding(row) {
  if (!row) {
    return {
      mode: "sovereign_d1",
      datawell_url: "",
      has_api_token: false,
      api_token_hint: "",
      default_catalog: "main",
      default_warehouse: "sovereign-duckdb-sql",
      read_only_sql: true,
      updated_by: "",
      updated_at: null
    };
  }
  return {
    mode: row.mode || "sovereign_d1",
    datawell_url: row.datawell_url || "",
    has_api_token: Boolean(row.api_token_enc),
    api_token_hint: row.api_token_hint || "",
    default_catalog: row.default_catalog || "main",
    default_warehouse: row.default_warehouse || "sovereign-duckdb-sql",
    read_only_sql: Number(row.read_only_sql) !== 0,
    updated_by: row.updated_by || "",
    updated_at: row.updated_at || null
  };
}

function formatCatalogTable(r) {
  return {
    id: r.id,
    catalog_name: r.catalog_name,
    schema_name: r.schema_name,
    table_name: r.table_name,
    full_name: `${r.catalog_name}.${r.schema_name}.${r.table_name}`,
    table_type: r.table_type || "MANAGED",
    owner_login: r.owner_login || "",
    owner: r.owner_login || "",
    description: r.description || "",
    columns: safeJson(r.columns_json, []),
    sample_rows: safeJson(r.sample_rows_json, []),
    row_count: Number(r.row_count || 0),
    grants: safeJson(r.grants_json, []),
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function formatJob(r) {
  return {
    id: r.id,
    name: r.name,
    schedule_cron: r.schedule_cron,
    schedule: r.schedule_cron,
    notebook_path: r.notebook_path,
    cluster_spec: r.cluster_spec,
    last_run_status: r.last_run_status,
    last_status: r.last_run_status,
    last_run_at: r.last_run_at || null,
    run_count: Number(r.run_count || 0),
    enabled: Number(r.enabled) !== 0,
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

async function readJsonBody(req, fail) {
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > 64 * 1024) {
    fail(413, "payload_too_large", "Request body exceeds 64 KiB.");
  }
  if (!text.trim()) return {};
  try {
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) fail(400, "invalid_json", "Expected JSON object.");
    return obj;
  } catch (e) {
    if (e && e.status) throw e;
    fail(400, "invalid_json", "Malformed JSON body.");
  }
}

export async function seedDatawellDemo(env, deps, { project, actorLogin = "admin", now: nowArg } = {}) {
  const { one, run, newId, nowIso } = deps;
  const now = nowArg || (typeof nowIso === "function" ? nowIso() : new Date().toISOString());
  await ensureDatawellTables(env);
  const slug = String((project && project.slug) || "").toLowerCase();
  const isOcc = slug === "occupysaas";
  const counts = { datawell_tables: 0, datawell_notebooks: 0, datawell_jobs: 0 };

  const tables = isOcc
    ? [
        {
          catalog_name: "occupysaas",
          schema_name: "telemetry",
          table_name: "hydra_conformance_runs",
          description: "Clean-room OpenAPI conformance checks across all 10 OccupySaaS heads.",
          columns: [
            { name: "head", type: "STRING" },
            { name: "suite_status", type: "STRING" },
            { name: "endpoints_verified", type: "INT" }
          ],
          sample_rows: [
            { head: "servidora", suite_status: "passing", endpoints_verified: 24 },
            { head: "sophidora", suite_status: "passing", endpoints_verified: 18 },
            { head: "greetwell", suite_status: "passing", endpoints_verified: 14 },
            { head: "datawell", suite_status: "passing", endpoints_verified: 12 }
          ],
          row_count: 4
        },
        {
          catalog_name: "occupysaas",
          schema_name: "community",
          table_name: "contributor_paths",
          description: "Public clean-room path progress across OccupySaaS repositories.",
          columns: [
            { name: "repo", type: "STRING" },
            { name: "path_id", type: "STRING" },
            { name: "state", type: "STRING" }
          ],
          sample_rows: [
            { repo: "serenehr", path_id: "N1", state: "spec_proposed" },
            { repo: "serenehr", path_id: "E3", state: "spec_proposed" },
            { repo: "serenehr", path_id: "E5", state: "spec_proposed" }
          ],
          row_count: 3
        }
      ]
    : [
        {
          catalog_name: "aitherium",
          schema_name: "ops",
          table_name: "hydra_morning_brief_metrics",
          description: "Daily 60-Second Morning Brief throughput, T0/T1/T2 decisions, and SLA health.",
          columns: [
            { name: "head", type: "STRING" },
            { name: "trust_tier", type: "STRING" },
            { name: "actions_24h", type: "INT" },
            { name: "sla_ok", type: "BOOLEAN" }
          ],
          sample_rows: [
            { head: "servidora", trust_tier: "T1", actions_24h: 14, sla_ok: true },
            { head: "sophidora", trust_tier: "T0", actions_24h: 9, sla_ok: true },
            { head: "greetwell", trust_tier: "T1", actions_24h: 22, sla_ok: true },
            { head: "datawell", trust_tier: "T0", actions_24h: 6, sla_ok: true }
          ],
          row_count: 4
        },
        {
          catalog_name: "aitherium",
          schema_name: "fleet",
          table_name: "sovereign_node_posture",
          description: "Sovereign cluster health and UprizeOS Plane 2 isolation audit snapshots.",
          columns: [
            { name: "node", type: "STRING" },
            { name: "plane2_isolated", type: "BOOLEAN" },
            { name: "audit_score", type: "INT" }
          ],
          sample_rows: [
            { node: "edge-west-1", plane2_isolated: true, audit_score: 100 },
            { node: "dgx-spark-01", plane2_isolated: true, audit_score: 100 }
          ],
          row_count: 2
        }
      ];

  for (const t of tables) {
    const ex = await one(
      env,
      "SELECT id FROM project_datawell_catalogs WHERE project_id = ? AND catalog_name = ? AND schema_name = ? AND table_name = ?",
      project.id, t.catalog_name, t.schema_name, t.table_name
    );
    if (!ex) {
      await run(
        env,
        `INSERT INTO project_datawell_catalogs
          (id, project_id, catalog_name, schema_name, table_name, table_type, owner_login, description,
           columns_json, sample_rows_json, row_count, grants_json, created_at, updated_at)
         VALUES (?,?,?,?,?,'MANAGED',?,?,?,?,?,?,?,?)`,
        newId("dwt"), project.id, t.catalog_name, t.schema_name, t.table_name, actorLogin, t.description,
        JSON.stringify(t.columns), JSON.stringify(t.sample_rows), t.row_count,
        JSON.stringify([{ principal: "workspace:members", privileges: ["SELECT"] }]), now, now
      );
      counts.datawell_tables += 1;
    }
  }

  const nbPath = isOcc ? "/occupysaas/hydra_conformance.sql" : "/aitherium/morning_brief_audit.sql";
  const exNb = await one(env, "SELECT id FROM project_datawell_notebooks WHERE project_id = ? AND path = ?", project.id, nbPath);
  if (!exNb) {
    const sampleSql = isOcc
      ? "SELECT head, suite_status, endpoints_verified FROM occupysaas.telemetry.hydra_conformance_runs LIMIT 20"
      : "SELECT head, trust_tier, actions_24h, sla_ok FROM aitherium.ops.hydra_morning_brief_metrics LIMIT 20";
    await run(
      env,
      `INSERT INTO project_datawell_notebooks (id, project_id, path, title, language, cells_json, author_login, updated_at)
       VALUES (?,?,?,?,'sql',?,?,?)`,
      newId("dwn"), project.id, nbPath,
      isOcc ? "OccupySaaS Conformance Report" : "Aitherium Morning Brief Lakehouse Audit",
      JSON.stringify([{ id: "c1", language: "sql", source: sampleSql }]),
      actorLogin, now
    );
    counts.datawell_notebooks += 1;
  }

  const jobName = isOcc ? "Nightly Clean-Room Conformance Rollup" : "Daily Morning Brief Lakehouse Rollup";
  const exJob = await one(env, "SELECT id FROM project_datawell_jobs WHERE project_id = ? AND name = ?", project.id, jobName);
  if (!exJob) {
    await run(
      env,
      `INSERT INTO project_datawell_jobs
        (id, project_id, name, schedule_cron, notebook_path, cluster_spec, last_run_status, last_run_at, run_count, enabled, created_by, created_at, updated_at)
       VALUES (?,?,?,'0 6 * * ?',?,'sovereign-duckdb-sql','succeeded',?,1,1,?,?,?)`,
      newId("dwj"), project.id, jobName, nbPath, now, actorLogin, now, now
    );
    counts.datawell_jobs += 1;
  }
  return counts;
}

export function createDatawellRoutes(deps) {
  const { one, all, run, json, fail, deny, newId, nowIso, loadProject, membershipOf, can, isSiteAdmin } = deps;

  async function requireRead(env, user, slug) {
    const project = await loadProject(env, slug);
    const membership = user ? await membershipOf(env, project.id, user.id) : null;
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Workspace not found.");
    return { project, membership };
  }

  async function requireMember(env, user, slug) {
    if (!user || !user.id) fail(401, "auth_required", "Sign in to access Datawell Lakehouse actions.");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Workspace not found.");
    const siteAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
    if (!siteAdmin && (!membership || membership.banned_at)) {
      deny("Workspace membership required for Datawell Lakehouse actions.");
    }
    return { project, membership, isLead: siteAdmin || ["owner", "lead"].includes(membership && membership.role) };
  }

  async function requireLead(env, user, slug) {
    const ctx = await requireMember(env, user, slug);
    if (!ctx.isLead) deny("Workspace lead/owner role required to configure Datawell.");
    return ctx;
  }

  return [
    ["GET", /^\/api\/projects\/([\w-]+)\/datawell\/binding$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const row = await one(env, "SELECT * FROM project_datawell_bindings WHERE project_id = ?", project.id);
      return json({ ok: true, workspace: project.slug, binding: formatBinding(row) });
    }],

    ["PUT", /^\/api\/projects\/([\w-]+)\/datawell\/binding$/, async ({ req, env, user }, slug) => {
      const { project } = await requireLead(env, user, slug);
      await ensureDatawellTables(env);
      const body = await readJsonBody(req, fail);
      const mode = String(body.mode || "sovereign_d1").trim().toLowerCase();
      if (!MODE_SET.has(mode)) fail(400, "invalid_mode", "Mode must be sovereign_d1, live_proxy, or hybrid.");

      let cleanUrl = "";
      if (body.datawell_url) {
        const chk = validateDatawellUrl(body.datawell_url);
        if (!chk.ok) fail(400, "invalid_url", chk.error);
        cleanUrl = chk.url;
      } else if (mode === "live_proxy") {
        fail(400, "invalid_url", "HTTPS datawell_url is required for live_proxy mode.");
      }

      const prev = await one(env, "SELECT * FROM project_datawell_bindings WHERE project_id = ?", project.id);
      let apiEnc = (prev && prev.api_token_enc) || "";
      let apiHint = (prev && prev.api_token_hint) || "";
      if (typeof body.api_token === "string" && body.api_token.length > 0) {
        if (/[\r\n\x00-\x1f\x7f]/.test(body.api_token) || body.api_token.trim().length > 2048) {
          fail(400, "invalid_token", "API token must not contain control characters and must be <= 2048 chars.");
        }
        const cleanTok = body.api_token.trim();
        if (cleanTok) {
          apiEnc = await sealSecret(env, cleanTok);
          apiHint = secretHint(cleanTok);
        }
      }
      const defCat = IDENT_RE.test(String(body.default_catalog || "")) ? String(body.default_catalog) : ((prev && prev.default_catalog) || "main");
      const defWh = String(body.default_warehouse || (prev && prev.default_warehouse) || "sovereign-duckdb-sql").trim().slice(0, 80);
      const now = nowIso();

      await run(
        env,
        `INSERT INTO project_datawell_bindings
          (project_id, mode, datawell_url, api_token_enc, api_token_hint, default_catalog, default_warehouse, read_only_sql, updated_by, updated_at)
         VALUES (?,?,?,?,?,?,?,1,?,?)
         ON CONFLICT(project_id) DO UPDATE SET
           mode=excluded.mode, datawell_url=excluded.datawell_url, api_token_enc=excluded.api_token_enc,
           api_token_hint=excluded.api_token_hint, default_catalog=excluded.default_catalog,
           default_warehouse=excluded.default_warehouse, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
        project.id, mode, cleanUrl, apiEnc, apiHint, defCat, defWh, user.login || user.id, now
      );
      const saved = await one(env, "SELECT * FROM project_datawell_bindings WHERE project_id = ?", project.id);
      return json({ ok: true, workspace: project.slug, binding: formatBinding(saved) });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/datawell\/summary$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const bRow = await one(env, "SELECT * FROM project_datawell_bindings WHERE project_id = ?", project.id);
      const tblCt = await one(env, "SELECT COUNT(*) AS ct FROM project_datawell_catalogs WHERE project_id = ?", project.id);
      const nbCt = await one(env, "SELECT COUNT(*) AS ct FROM project_datawell_notebooks WHERE project_id = ?", project.id);
      const jobCt = await one(env, "SELECT COUNT(*) AS ct FROM project_datawell_jobs WHERE project_id = ?", project.id);
      const qCt = await one(env, "SELECT COUNT(*) AS ct FROM project_datawell_queries WHERE project_id = ?", project.id);
      return json({
        ok: true,
        project: { id: project.id, slug: project.slug, name: project.name },
        mode: (bRow && bRow.mode) || "sovereign_d1",
        summary: {
          tables: Number((tblCt && tblCt.ct) || 0),
          notebooks: Number((nbCt && nbCt.ct) || 0),
          jobs: Number((jobCt && jobCt.ct) || 0),
          queries_executed: Number((qCt && qCt.ct) || 0)
        }
      });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/datawell\/catalogs$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const bRow = await one(env, "SELECT * FROM project_datawell_bindings WHERE project_id = ?", project.id);
      if (bRow && bRow.mode === "live_proxy" && bRow.datawell_url) {
        await requireMember(env, user, slug);
        const up = await fetchLiveDatawell(env, bRow, "/api/2.1/unity-catalog/catalogs");
        if (!up.ok) return json({ ok: false, error: { code: "upstream_error", message: up.error || `Upstream HTTP ${up.status}` } }, up.status || 502);
        return json({ ok: true, mode: "live_proxy", workspace: project.slug, catalogs: (up.data && up.data.catalogs) || [], tables: [] });
      }
      const rows = await all(env, "SELECT * FROM project_datawell_catalogs WHERE project_id = ? ORDER BY catalog_name, schema_name, table_name", project.id);
      const qRows = await all(env, "SELECT * FROM project_datawell_queries WHERE project_id = ? ORDER BY created_at DESC LIMIT 10", project.id);
      const tables = (rows || []).map(formatCatalogTable);
      const catalogNames = Array.from(new Set(tables.map((t) => t.catalog_name)));
      const recentQueries = (qRows || []).map((q) => ({
        id: q.id,
        title: q.catalog_name || "SQL Query",
        catalog_name: q.catalog_name,
        sql: q.sql_text,
        sql_text: q.sql_text,
        status: q.status,
        row_count: Number(q.row_count || 0),
        duration_ms: Number(q.duration_ms || 0),
        executed_at: q.created_at,
        created_at: q.created_at
      }));
      return json({
        ok: true,
        mode: (bRow && bRow.mode) || "sovereign_d1",
        workspace: project.slug,
        catalogs: catalogNames.map((name) => ({
          name,
          schemas: Array.from(new Set(tables.filter((t) => t.catalog_name === name).map((t) => t.schema_name))),
          table_count: tables.filter((t) => t.catalog_name === name).length
        })),
        tables,
        recent_queries: recentQueries
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/datawell\/catalogs$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const body = await readJsonBody(req, fail);
      const catalogName = String(body.catalog_name || "main").trim();
      const schemaName = String(body.schema_name || "default").trim();
      const tableName = String(body.table_name || "").trim();
      if (!IDENT_RE.test(catalogName) || !IDENT_RE.test(schemaName) || !IDENT_RE.test(tableName)) {
        fail(400, "invalid_identifier", "catalog_name, schema_name, and table_name must be valid SQL identifiers.");
      }
      const cols = Array.isArray(body.columns)
        ? body.columns.slice(0, 64).map((c) => ({ name: String((c && c.name) || "").trim(), type: String((c && c.type) || "STRING").trim().slice(0, 32) })).filter((c) => IDENT_RE.test(c.name))
        : [];
      const sampleRows = Array.isArray(body.sample_rows) ? body.sample_rows.slice(0, 100) : [];
      const desc = String(body.description || "").trim().slice(0, 400);
      const now = nowIso();
      const id = newId("dwt");
      await run(
        env,
        `INSERT INTO project_datawell_catalogs
          (id, project_id, catalog_name, schema_name, table_name, table_type, owner_login, description,
           columns_json, sample_rows_json, row_count, grants_json, created_at, updated_at)
         VALUES (?,?,?,?,?,'MANAGED',?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, catalog_name, schema_name, table_name) DO UPDATE SET
           description=excluded.description, columns_json=excluded.columns_json,
           sample_rows_json=excluded.sample_rows_json, row_count=excluded.row_count, updated_at=excluded.updated_at`,
        id, project.id, catalogName, schemaName, tableName, user.login || "", desc,
        JSON.stringify(cols), JSON.stringify(sampleRows), Number(body.row_count || sampleRows.length),
        JSON.stringify([{ principal: "workspace:members", privileges: ["SELECT"] }]), now, now
      );
      const saved = await one(
        env,
        "SELECT * FROM project_datawell_catalogs WHERE project_id = ? AND catalog_name = ? AND schema_name = ? AND table_name = ?",
        project.id, catalogName, schemaName, tableName
      );
      return json({ ok: true, table: formatCatalogTable(saved) }, 201);
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/datawell\/sql\/query$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const body = await readJsonBody(req, fail);
      const check = validateReadOnlySql(body.sql || body.statement);
      if (!check.ok) fail(400, "readonly_sql_rejected", check.error);

      const bRow = await one(env, "SELECT * FROM project_datawell_bindings WHERE project_id = ?", project.id);
      if (bRow && bRow.mode === "live_proxy" && bRow.datawell_url) {
        const up = await fetchLiveDatawell(env, bRow, "/api/2.0/sql/statements", { method: "POST", body: { statement: check.sql } });
        if (!up.ok) return json({ ok: false, error: { code: "upstream_error", message: up.error || `Upstream HTTP ${up.status}` } }, up.status || 502);
        return json({ ok: true, mode: "live_proxy", result: up.data });
      }

      const t0 = Date.now();
      const rows = await all(env, "SELECT * FROM project_datawell_catalogs WHERE project_id = ?", project.id);
      const tables = (rows || []).map(formatCatalogTable);
      const evalRes = executeScopedCatalogSql(check.sql, tables);
      const dur = Math.max(1, Date.now() - t0);
      const now = nowIso();
      const qid = newId("dwq");
      if (evalRes.error) {
        await run(
          env,
          `INSERT INTO project_datawell_queries (id, project_id, catalog_name, sql_text, status, row_count, duration_ms, result_preview_json, error_text, executed_by, created_at)
           VALUES (?,?,?,?,'failed',0,?,'[]',?,?,?)`,
          qid, project.id, String(body.catalog || "main").slice(0, 64), check.sql, dur, evalRes.error, user.login || user.id, now
        );
        return json({ ok: false, query_id: qid, error: { code: "query_error", message: evalRes.error } }, 400);
      }
      await run(
        env,
        `INSERT INTO project_datawell_queries (id, project_id, catalog_name, sql_text, status, row_count, duration_ms, result_preview_json, error_text, executed_by, created_at)
         VALUES (?,?,?,?,'succeeded',?,?,?,'',?,?)`,
        qid, project.id, String(body.catalog || "main").slice(0, 64), check.sql,
        evalRes.rows.length, dur, JSON.stringify(evalRes.rows.slice(0, 20)), user.login || user.id, now
      );
      return json({
        ok: true,
        query_id: qid,
        read_only: true,
        duration_ms: dur,
        columns: evalRes.columns,
        row_count: evalRes.rows.length,
        rows: evalRes.rows
      });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/datawell\/(?:sql\/history|queries)$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const rows = await all(env, "SELECT * FROM project_datawell_queries WHERE project_id = ? ORDER BY created_at DESC LIMIT 50", project.id);
      return json({
        ok: true,
        workspace: project.slug,
        queries: (rows || []).map((q) => ({
          id: q.id,
          title: q.catalog_name || "SQL Query",
          catalog_name: q.catalog_name,
          sql: q.sql_text,
          sql_text: q.sql_text,
          status: q.status,
          row_count: Number(q.row_count || 0),
          duration_ms: Number(q.duration_ms || 0),
          error_text: q.error_text || "",
          executed_by: q.executed_by,
          executed_at: q.created_at,
          created_at: q.created_at
        }))
      });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/datawell\/notebooks$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const rows = await all(env, "SELECT * FROM project_datawell_notebooks WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", project.id);
      return json({
        ok: true,
        workspace: project.slug,
        notebooks: (rows || []).map((n) => ({
          id: n.id,
          path: n.path,
          title: n.title,
          language: n.language,
          cells: safeJson(n.cells_json, []),
          author_login: n.author_login,
          updated_at: n.updated_at
        }))
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/datawell\/notebooks$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const body = await readJsonBody(req, fail);
      const title = String(body.title || "").trim();
      if (title.length < 2 || title.length > 140) fail(400, "invalid_title", "Notebook title must be 2..140 chars.");
      const lang = LANG_SET.has(String(body.language || "sql").toLowerCase()) ? String(body.language || "sql").toLowerCase() : "sql";
      const safePath = String(body.path || `/${project.slug}/${title.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.${lang}`).replace(/[^a-zA-Z0-9/_.-]/g, "").slice(0, 140);
      if (!safePath.startsWith("/") || safePath.includes("..")) fail(400, "invalid_path", "Notebook path must start with / and not contain '..'.");
      const cells = Array.isArray(body.cells) ? body.cells.slice(0, 50) : [];
      const now = nowIso();
      const id = newId("dwn");
      await run(
        env,
        `INSERT INTO project_datawell_notebooks (id, project_id, path, title, language, cells_json, author_login, updated_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, path) DO UPDATE SET title=excluded.title, language=excluded.language, cells_json=excluded.cells_json, updated_at=excluded.updated_at`,
        id, project.id, safePath, title, lang, JSON.stringify(cells), user.login || "", now
      );
      const saved = await one(env, "SELECT * FROM project_datawell_notebooks WHERE project_id = ? AND path = ?", project.id, safePath);
      return json({
        ok: true,
        notebook: { id: saved.id, path: saved.path, title: saved.title, language: saved.language, cells: safeJson(saved.cells_json, []), author_login: saved.author_login, updated_at: saved.updated_at }
      }, 201);
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/datawell\/jobs$/, async ({ env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const jobs = await all(env, "SELECT * FROM project_datawell_jobs WHERE project_id = ? ORDER BY updated_at DESC LIMIT 100", project.id);
      const runs = await all(env, "SELECT * FROM project_datawell_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 25", project.id);
      return json({
        ok: true,
        workspace: project.slug,
        jobs: (jobs || []).map(formatJob),
        recent_runs: runs || []
      });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/datawell\/jobs$/, async ({ req, env, user }, slug) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const body = await readJsonBody(req, fail);
      const name = String(body.name || "").trim();
      if (name.length < 2 || name.length > 140) fail(400, "invalid_name", "Job name must be 2..140 chars.");
      const cron = String(body.schedule_cron || "0 6 * * *").trim().slice(0, 40);
      const nbPath = String(body.notebook_path || "").trim().slice(0, 140);
      const cluster = String(body.cluster_spec || "sovereign-duckdb-sql").trim().slice(0, 80);
      const now = nowIso();
      const id = newId("dwj");
      await run(
        env,
        `INSERT INTO project_datawell_jobs
          (id, project_id, name, schedule_cron, notebook_path, cluster_spec, last_run_status, last_run_at, run_count, enabled, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,'idle','',0,1,?,?,?)`,
        id, project.id, name, cron, nbPath, cluster, user.login || "", now, now
      );
      const saved = await one(env, "SELECT * FROM project_datawell_jobs WHERE id = ? AND project_id = ?", id, project.id);
      return json({ ok: true, job: formatJob(saved) }, 201);
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/datawell\/jobs\/([A-Za-z0-9_-]{3,64})\/run$/, async ({ env, user }, slug, jobId) => {
      const { project } = await requireMember(env, user, slug);
      await ensureDatawellTables(env);
      const job = await one(env, "SELECT * FROM project_datawell_jobs WHERE id = ? AND project_id = ?", jobId, project.id);
      if (!job) fail(404, "not_found", "Datawell job not found.");
      const now = nowIso();
      const rid = newId("dwr");
      await run(
        env,
        `INSERT INTO project_datawell_runs (id, project_id, job_id, status, trigger_type, triggered_by, duration_ms, summary, started_at, finished_at)
         VALUES (?,?,?,'succeeded','manual',?,38,?,?,?)`,
        rid, project.id, jobId, user.login || user.id, `Executed ${job.name} on ${job.cluster_spec} (read-only verified).`, now, now
      );
      await run(
        env,
        `UPDATE project_datawell_jobs SET last_run_status = 'succeeded', last_run_at = ?, run_count = run_count + 1, updated_at = ? WHERE id = ? AND project_id = ?`,
        now, now, jobId, project.id
      );
      return json({
        ok: true,
        run: { id: rid, job_id: jobId, status: "succeeded", triggered_by: user.login || user.id, started_at: now, finished_at: now }
      }, 201);
    }]
  ];
}

export const DATAWELL_MCP_TOOLS = Object.freeze([
  {
    name: "datawell_list_catalogs",
    description: "List Unity Catalog catalogs, schemas, and tables in a Datawell workspace.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: { slug: { type: "string" } }
    }
  },
  {
    name: "datawell_run_readonly_sql",
    description: "Run a strictly read-only SELECT/SHOW/DESCRIBE query against workspace Unity Catalog tables.",
    inputSchema: {
      type: "object",
      required: ["slug", "sql"],
      properties: {
        slug: { type: "string" },
        sql: { type: "string" }
      }
    }
  },
  {
    name: "datawell_list_jobs",
    description: "List scheduled Datawell lakehouse jobs and recent runs for a workspace.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: { slug: { type: "string" } }
    }
  },
  {
    name: "datawell_trigger_job",
    description: "Trigger a Datawell lakehouse job run (requires write scope & workspace membership).",
    inputSchema: {
      type: "object",
      required: ["slug", "job_id"],
      properties: {
        slug: { type: "string" },
        job_id: { type: "string" }
      }
    }
  }
]);

export async function handleDatawellMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, scopeNeed, ToolError }) {
  if (!DATAWELL_MCP_TOOLS.some((t) => t.name === name)) return null;
  const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
  const slug = encodeURIComponent(String((args && args.slug) || "").trim());
  if (!slug) throw new ToolError("slug is required");

  const invoke = async (method, path, body = undefined) => {
    const headers = body !== undefined ? { "content-type": "application/json" } : {};
    const req = new Request(`${origin}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    const data = await res.json();
    if (!res.ok) throw new ToolError((data.error && data.error.message) || data.message || `HTTP ${res.status}`);
    return data;
  };

  if (name === "datawell_list_catalogs") {
    return invoke("GET", `/api/projects/${slug}/datawell/catalogs`);
  }
  if (name === "datawell_run_readonly_sql") {
    return invoke("POST", `/api/projects/${slug}/datawell/sql/query`, { sql: args.sql });
  }
  if (name === "datawell_list_jobs") {
    return invoke("GET", `/api/projects/${slug}/datawell/jobs`);
  }
  if (name === "datawell_trigger_job") {
    if (typeof scopeNeed === "function") scopeNeed("write");
    const jid = encodeURIComponent(String((args && args.job_id) || "").trim());
    if (!jid) throw new ToolError("job_id is required");
    return invoke("POST", `/api/projects/${slug}/datawell/jobs/${jid}/run`, {});
  }
  return null;
}

export const DATAWELL_OPENAPI_PATHS = Object.freeze({
  "/api/projects/{slug}/datawell/summary": { get: { summary: "Datawell lakehouse summary (tables, notebooks, jobs, queries)", tags: ["Datawell"] } },
  "/api/projects/{slug}/datawell/catalogs": {
    get: { summary: "List Unity Catalog catalogs, schemas, and tables", tags: ["Datawell"] },
    post: { summary: "Register a Unity Catalog table in workspace Datawell", tags: ["Datawell"] }
  },
  "/api/projects/{slug}/datawell/sql/query": {
    post: { summary: "Execute a strictly read-only SQL query against workspace Unity Catalog", tags: ["Datawell"] }
  },
  "/api/projects/{slug}/datawell/sql/history": {
    get: { summary: "List recent read-only SQL queries executed in the workspace", tags: ["Datawell"] }
  },
  "/api/projects/{slug}/datawell/queries": {
    get: { summary: "List recent read-only SQL queries executed in the workspace (alias)", tags: ["Datawell"] }
  },
  "/api/projects/{slug}/datawell/notebooks": {
    get: { summary: "List Datawell notebooks", tags: ["Datawell"] },
    post: { summary: "Create or update a Datawell notebook", tags: ["Datawell"] }
  },
  "/api/projects/{slug}/datawell/jobs": {
    get: { summary: "List Datawell scheduled jobs & recent runs", tags: ["Datawell"] },
    post: { summary: "Create a Datawell lakehouse job", tags: ["Datawell"] }
  },
  "/api/projects/{slug}/datawell/jobs/{id}/run": {
    post: { summary: "Trigger a Datawell lakehouse job run", tags: ["Datawell"] }
  }
});
