// node --test test/workspace-workforce.test.mjs
// Real SQLite D1 & HTTP verification for openAW Free / Open Tier
// Aitherium Workforce (12 workforce/v1 AgentPacks + 3 starter templates)
// and local-first zero-noise BusinessPilot ops loop.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import worker from "../src/worker.js";
import { STORE_APPS_BY_SLUG } from "../src/app-store.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const ORIGIN = "https://www.openaw.org";
const CTX = { waitUntil() {} };

const CORE_PERSONA_IDS = [
  "athena",
  "atlas",
  "demiurge",
  "hera",
  "hydra",
  "iris",
  "lyra",
  "plutus",
  "prometheus",
  "prospero",
  "saga",
  "vera",
];
const STARTER_IDS = ["alice", "bob", "carol"];

const BASE_SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  github_id INTEGER UNIQUE,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  email TEXT,
  avatar_url TEXT,
  gh_created_at TEXT,
  age_attested_at TEXT,
  tos_accepted_at TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT 'read',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  PRIMARY KEY (project_id, user_id)
);
`;

const PY_BRIDGE = `
import sys, json, sqlite3
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
conn.execute("PRAGMA foreign_keys = ON")
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req = json.loads(line)
    op = req.get("op")
    try:
        if op == "exec":
            conn.executescript(req["sql"])
            out = {"ok": True}
        elif op == "query":
            cur = conn.execute(req["sql"], req.get("args", []))
            mode = req.get("mode")
            if mode == "first":
                row = cur.fetchone()
                out = {"ok": True, "result": dict(row) if row else None}
            elif mode == "all":
                rows = [dict(r) for r in cur.fetchall()]
                out = {"ok": True, "results": rows}
            else:
                conn.commit()
                out = {"ok": True, "changes": cur.rowcount}
        elif op == "batch":
            results = []
            for item in req["stmts"]:
                cur = conn.execute(item["sql"], item.get("args", []))
                results.append({"changes": cur.rowcount})
            conn.commit()
            out = {"ok": True, "results": results}
        else:
            out = {"ok": False, "error": "unknown op"}
    except Exception as e:
        out = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function createSqliteD1() {
  const proc = spawn("python3", ["-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = [];
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const job = pending.shift();
      if (job) job.resolve(JSON.parse(line));
    }
  });
  const send = (payload) =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      proc.stdin.write(JSON.stringify(payload) + "\n");
    });
  return {
    prepare(sql) {
      let args = [];
      const stmt = {
        _sql: sql,
        _args: () => args,
        bind(...a) {
          args = a.map((v) => (v === undefined ? null : v));
          return stmt;
        },
        async first() {
          const r = await send({ op: "query", mode: "first", sql, args });
          if (!r.ok) throw new Error(r.error);
          return r.result;
        },
        async all() {
          const r = await send({ op: "query", mode: "all", sql, args });
          if (!r.ok) throw new Error(r.error);
          return { results: r.results };
        },
        async run() {
          const r = await send({ op: "query", mode: "run", sql, args });
          if (!r.ok) throw new Error(r.error);
          return { success: true, meta: { changes: r.changes } };
        },
      };
      return stmt;
    },
    async batch(stmts) {
      const r = await send({ op: "batch", stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })) });
      if (!r.ok) throw new Error(r.error);
      return r.results;
    },
    async exec(sql) {
      const r = await send({ op: "exec", sql });
      if (!r.ok) throw new Error(r.error);
    },
    close() {
      try { proc.kill(); } catch {}
    },
  };
}

function sha256(s) {
  return createHash("sha256").update(s).digest("hex");
}

function makeAssets() {
  const wfHtml = readFileSync(path.join(ROOT, "public", "workforce.html"), "utf8");
  return {
    async fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/workforce.html") {
        return new Response(wfHtml, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      return new Response("Not found", { status: 404 });
    },
  };
}

test("GET /api/workforce, /api/workforce/packs, /api/workforce/packs/:id, and /api/business-pilot return complete free-tier manifests with zero dollar strings", async () => {
  const env = { APP_ORIGIN: ORIGIN, ASSETS: makeAssets() };

  const wfRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce`), env, CTX);
  assert.equal(wfRes.status, 200);
  const wfRaw = await wfRes.text();
  assert.doesNotMatch(wfRaw, /\$\d/, "/api/workforce JSON must contain zero dollar prices");
  const wf = JSON.parse(wfRaw);
  assert.equal(wf.ok, true);
  assert.equal(wf.tier, "free");
  assert.equal(wf.non_commercial, true);
  assert.equal(wf.schema_version, "workforce/v1");
  assert.equal(wf.repo_url, "https://github.com/Aitherium/workforce");
  assert.equal(wf.total_core_packs, 12);
  assert.equal(wf.total_starter_packs, 3);
  assert.deepEqual(wf.packs.map((p) => p.id).sort(), CORE_PERSONA_IDS);
  assert.deepEqual(wf.starter_packs.map((p) => p.id).sort(), STARTER_IDS);
  assert.equal(wf.hosted_option.url, "https://a30.sh/workforce");

  // Filtering by department, query, and include_starters
  const engRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce/packs?department=engineering`), env, CTX);
  assert.equal(engRes.status, 200);
  const eng = await engRes.json();
  assert.deepEqual(eng.packs.map((p) => p.id).sort(), ["demiurge", "hydra"]);

  const withStartersRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce/packs?include_starters=1`), env, CTX);
  assert.equal(withStartersRes.status, 200);
  const withStarters = await withStartersRes.json();
  assert.equal(withStarters.total, 15);

  const searchRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce/packs?q=evidence-grounded`), env, CTX);
  assert.equal(searchRes.status, 200);
  const searched = await searchRes.json();
  assert.ok(searched.packs.some((p) => p.id === "lyra"));

  // Single-pack lookup for all 12 core + 3 starter packs + 404 on unknown
  for (const id of [...CORE_PERSONA_IDS, ...STARTER_IDS]) {
    const r = await worker.fetch(new Request(`${ORIGIN}/api/workforce/packs/${id}`), env, CTX);
    assert.equal(r.status, 200, `Expected 200 for pack ${id}`);
    const j = await r.json();
    assert.equal(j.pack.id, id);
    assert.equal(j.pack.api_version, "workforce/v1");
    assert.equal(j.pack.safety.decision_card_gated, true);
    assert.ok(j.pack.github_url.startsWith("https://github.com/Aitherium/workforce/"));
  }
  const missing = await worker.fetch(new Request(`${ORIGIN}/api/workforce/packs/nonexistent`), env, CTX);
  assert.equal(missing.status, 404);

  // BusinessPilot manifest + alias
  for (const route of ["/api/business-pilot", "/api/workforce/business-pilot"]) {
    const bpRes = await worker.fetch(new Request(`${ORIGIN}${route}`), env, CTX);
    assert.equal(bpRes.status, 200);
    const bpRaw = await bpRes.text();
    assert.doesNotMatch(bpRaw, /\$\d/, `${route} must contain zero dollar prices`);
    const bp = JSON.parse(bpRaw);
    assert.equal(bp.ok, true);
    assert.equal(bp.tier, "free");
    assert.equal(bp.business_pilot.zero_noise_prechecks, true);
    assert.equal(bp.business_pilot.decision_card_gated, true);
    assert.deepEqual(
      bp.business_pilot.loop_stages.map((s) => s.id),
      ["research", "drafts", "decision_card"]
    );
    assert.ok(bp.business_pilot.engines.length >= 9);
  }

  // Read-only enforcement & CORS preflight
  const postRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce`, { method: "POST" }), env, CTX);
  assert.equal(postRes.status, 405);
  const optRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce`, { method: "OPTIONS" }), env, CTX);
  assert.equal(optRes.status, 204);
});

test("GET /workforce & /business-pilot render accessible, CSP-clean, strictly non-commercial HTML", async () => {
  const env = { APP_ORIGIN: ORIGIN, ASSETS: makeAssets() };

  for (const route of ["/workforce", "/workforce/", "/business-pilot", "/business-pilot/"]) {
    const res = await worker.fetch(new Request(`${ORIGIN}${route}`), env, CTX);
    assert.equal(res.status, 200, `GET ${route} must return 200`);
    assert.match(res.headers.get("content-type") || "", /text\/html/i);
    const html = await res.text();
    assert.match(html, /<html\s+lang="en"\s+data-theme="aither">/i);
    assert.match(html, /<h1\b/i);
    assert.match(html, /Aitherium Workforce/i);
    assert.match(html, /BusinessPilot/i);
    assert.match(html, /workforce\/v1/i);
    assert.match(html, /https:\/\/a30\.sh\/workforce/);
    assert.equal(
      html.match(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/gi),
      null,
      `${route} must have zero inline executable scripts`
    );
  }

  const headRes = await worker.fetch(new Request(`${ORIGIN}/workforce`, { method: "HEAD" }), env, CTX);
  assert.equal(headRes.status, 200);
  assert.equal(await headRes.text(), "");

  // Fallback without ASSETS binding still returns 200 HTML
  const fallbackRes = await worker.fetch(new Request(`${ORIGIN}/workforce`), { APP_ORIGIN: ORIGIN }, CTX);
  assert.equal(fallbackRes.status, 200);
  assert.match(await fallbackRes.text(), /Aitherium Workforce/);

  // Static non-commercial audit across all Workforce files
  const files = [
    "src/workspace-workforce.js",
    "public/workforce.html",
    "public/workforce.css",
    "public/workforce.js",
  ];
  const forbidden = [/\$\d/, /Aither Pass/i, /Solo Pro/i, /AitherShop/i, /href="\/store/i, /href="\/pro"/i, /href="\/wallet"/i];
  for (const rel of files) {
    const text = readFileSync(path.join(ROOT, rel), "utf8");
    for (const pat of forbidden) {
      assert.doesNotMatch(text, pat, `${rel} must not contain commercial pattern ${pat}`);
    }
  }
});

test("Real SQLite D1: Store catalog exposes free aitherium-workforce & business-pilot apps + OpenAPI & MCP get_workforce_catalog", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);

  const token = "sess_wf_user_123456";
  const pat = "oaw_pat_workforce_mcp_reader_00001";
  await db.prepare(
    "INSERT INTO users (id, login, name, email, gh_created_at, age_attested_at, tos_accepted_at) VALUES ('u_wf', 'wfuser', 'WF User', 'wf@example.com', '2024-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 'u_wf', '2029-01-01T00:00:00Z')")
    .bind(sha256(token)).run();
  await db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_wf', 'u_wf', 'CLI', ?, 'read', '2029-01-01T00:00:00Z')")
    .bind(sha256(pat)).run();

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    RL_MCP: { async limit() { return { success: true }; } },
  };
  const cookie = `__Host-oaw_s=${token}`;

  // 1. Both apps exist in STORE_APPS as free apps and appear in GET /api/store/apps
  for (const slug of ["aitherium-workforce", "business-pilot"]) {
    const entry = STORE_APPS_BY_SLUG.get(slug);
    assert.ok(entry, `${slug} must be in STORE_APPS`);
    assert.equal(entry.price_cents, 0);
    assert.equal(entry.price_label, "Free");
  }
  const appsRes = await worker.fetch(new Request(`${ORIGIN}/api/store/apps`), env, CTX);
  assert.equal(appsRes.status, 200);
  const appsJson = await appsRes.json();
  assert.ok(appsJson.apps.some((a) => a.slug === "aitherium-workforce" && a.price_cents === 0));
  assert.ok(appsJson.apps.some((a) => a.slug === "business-pilot" && a.price_cents === 0));

  // 2. Install aitherium-workforce in Workspace & verify server-side launch returns /workforce
  const instRes = await worker.fetch(
    new Request(`${ORIGIN}/api/store/install`, {
      method: "POST",
      headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ app_slug: "aitherium-workforce" }),
    }),
    env,
    CTX
  );
  assert.equal(instRes.status, 201);
  const launchRes = await worker.fetch(
    new Request(`${ORIGIN}/api/store/apps/aitherium-workforce/launch`, { headers: { cookie } }),
    env,
    CTX
  );
  assert.equal(launchRes.status, 200);
  const launchJson = await launchRes.json();
  assert.equal(launchJson.authorized, true);
  assert.equal(launchJson.launch_url, "/workforce");

  // 3. OpenAPI exposes workforce + business-pilot paths and get_workforce_catalog MCP tool
  const oaRes = await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), env, CTX);
  assert.equal(oaRes.status, 200);
  const oa = await oaRes.json();
  assert.ok(oa.paths["/api/workforce"]?.get);
  assert.ok(oa.paths["/api/workforce/packs"]?.get);
  assert.ok(oa.paths["/api/workforce/packs/{id}"]?.get);
  assert.ok(oa.paths["/api/business-pilot"]?.get);
  assert.ok(oa["x-mcp"].tools.some((t) => t.name === "get_workforce_catalog" && t.readOnly === true));

  // 4. MCP tools/call get_workforce_catalog works cleanly
  const mcpCall = await worker.fetch(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${pat}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 42,
        method: "tools/call",
        params: { name: "get_workforce_catalog", arguments: { pack_id: "lyra" } },
      }),
    }),
    env,
    CTX
  );
  assert.equal(mcpCall.status, 200);
  const mcpJson = await mcpCall.json();
  assert.equal(mcpJson.result.isError, false);
  assert.equal(mcpJson.result.structuredContent.pack.id, "lyra");
  assert.equal(mcpJson.result.structuredContent.business_pilot.zero_noise_prechecks, true);
});
