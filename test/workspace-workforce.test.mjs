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
  banned_at TEXT,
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
    assert.equal(j.pack.install_cmd, `adk hire ${id}`);
    assert.equal(j.pack.source_ref, `github:Aitherium/workforce/.INTEGRATIONS/brain-packs/pack/${id}`);
    assert.doesNotMatch(j.pack.install_cmd, /\.INTEGRATIONS\/brain-packs\//);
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

test("Wave 2: 12 packs carry agy_url/a2a_card_url/visibility/execution_modes, presets & repeatable /api/workforce/bundle, and live A2A Agent Cards (plutus owner-private)", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);

  const memberTok = "sess_wf_member_001";
  const adminTok = "sess_wf_admin_001";
  await db.prepare(
    "INSERT INTO users (id, login, name, email, gh_created_at, age_attested_at, tos_accepted_at) VALUES ('u_mem', 'regularuser', 'Regular', 'reg@example.com', '2024-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();
  await db.prepare(
    "INSERT INTO users (id, login, name, email, gh_created_at, age_attested_at, tos_accepted_at) VALUES ('u_adm', 'david', 'David', 'david@example.com', '2024-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 'u_mem', '2029-01-01T00:00:00Z')").bind(sha256(memberTok)).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 'u_adm', '2029-01-01T00:00:00Z')").bind(sha256(adminTok)).run();

  const env = { DB: db, APP_ORIGIN: ORIGIN, SITE_ADMIN_LOGINS: "david,wizzense", ASSETS: makeAssets() };

  // 1. /api/workforce enriched fields + presets
  const wfRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce`), env, CTX);
  assert.equal(wfRes.status, 200);
  const wf = await wfRes.json();
  assert.equal(wf.packs.length, 12);
  assert.ok(Array.isArray(wf.presets) && wf.presets.length >= 7);
  const byId = new Map(wf.packs.map((p) => [p.id, p]));
  assert.equal(byId.get("iris").agy_url, "https://eusyra.com/");
  assert.equal(byId.get("athena").agy_url, "https://app.aitherium.com/microsec");
  assert.equal(byId.get("atlas").agy_url, "https://app.aitherium.com/atlas");
  assert.equal(byId.get("demiurge").agy_url, "https://app.aitherium.com/demiurge");
  assert.equal(byId.get("plutus").visibility, "private");
  for (const id of CORE_PERSONA_IDS) {
    const p = byId.get(id);
    assert.equal(p.a2a_card_url, `${ORIGIN}/.well-known/a2a/aitherium/${id}/agent.json`);
    assert.deepEqual(p.execution_modes, ["local_twin", "managed_cloud_twin", "hybrid_burst"]);
    if (id !== "plutus") assert.equal(p.visibility, "public");
  }

  // 2. GET /api/workforce/bundle
  const bundleRes = await worker.fetch(
    new Request(`${ORIGIN}/api/workforce/bundle?preset=engineering_team&mode=managed_cloud_twin&room=acme-hq`),
    env,
    CTX
  );
  assert.equal(bundleRes.status, 200);
  const bundleRaw = await bundleRes.text();
  assert.doesNotMatch(bundleRaw, /\$\d/, "/api/workforce/bundle must stay strictly non-commercial");
  const bundle = JSON.parse(bundleRaw);
  assert.equal(bundle.kind, "WorkforceBundle");
  assert.equal(bundle.preset, "engineering_team");
  assert.equal(bundle.execution_mode, "managed_cloud_twin");
  assert.equal(bundle.twin_runtime, "managed_cloud_twin");
  assert.equal(bundle.room_slug, "acme-hq");
  assert.equal(bundle.install_cmd, "adk hire --team engineering_team --room acme-hq --mode managed_cloud_twin");
  assert.deepEqual(bundle.install_commands.slice().sort(), [
    "adk hire athena",
    "adk hire demiurge",
    "adk hire hydra",
    "adk hire prometheus",
  ]);
  assert.ok(bundle.cli_quickstart.includes(bundle.install_cmd));
  for (const cmd of [bundle.install_cmd, ...bundle.install_commands, ...bundle.cli_quickstart]) {
    assert.doesNotMatch(cmd, /\.INTEGRATIONS\/brain-packs\//, "user-facing hire command must not leak internal .INTEGRATIONS path");
  }
  assert.deepEqual(bundle.packs.map((p) => p.id).sort(), ["athena", "demiurge", "hydra", "prometheus"]);

  // Default all_12 local_twin bundle uses crisp `adk hire all`
  const allBundleRes = await worker.fetch(new Request(`${ORIGIN}/api/workforce/bundle`), env, CTX);
  assert.equal(allBundleRes.status, 200);
  const allBundle = await allBundleRes.json();
  assert.equal(allBundle.install_cmd, "adk hire all");

  // 3. First-party Google A2A Agent Cards (/.well-known/a2a/aitherium/:id/agent.json)
  const atlasCardRes = await worker.fetch(new Request(`${ORIGIN}/.well-known/a2a/aitherium/atlas/agent.json`), env, CTX);
  assert.equal(atlasCardRes.status, 200);
  const atlasCard = await atlasCardRes.json();
  assert.equal(atlasCard.documentationUrl, "https://app.aitherium.com/atlas");
  assert.equal(atlasCard.provider.organization, "Aitherium / openAW");
  assert.ok(Array.isArray(atlasCard.skills) && atlasCard.skills.length >= 1);

  const irisCardRes = await worker.fetch(new Request(`${ORIGIN}/.well-known/a2a/aitherium/iris/agent.json`), env, CTX);
  assert.equal(irisCardRes.status, 200);
  const irisCard = await irisCardRes.json();
  assert.equal(irisCard.documentationUrl, "https://eusyra.com/");

  // Plutus stays strictly owner-private: 401 anonymous, 403 non-admin, 200 site admin
  const plutusAnon = await worker.fetch(new Request(`${ORIGIN}/.well-known/a2a/aitherium/plutus/agent.json`), env, CTX);
  assert.equal(plutusAnon.status, 401);
  const plutusMem = await worker.fetch(
    new Request(`${ORIGIN}/.well-known/a2a/aitherium/plutus/agent.json`, { headers: { cookie: `__Host-oaw_s=${memberTok}` } }),
    env,
    CTX
  );
  assert.equal(plutusMem.status, 403);
  const plutusAdm = await worker.fetch(
    new Request(`${ORIGIN}/.well-known/a2a/aitherium/plutus/agent.json`, { headers: { cookie: `__Host-oaw_s=${adminTok}` } }),
    env,
    CTX
  );
  assert.equal(plutusAdm.status, 200);
  assert.equal((await plutusAdm.json()).documentationUrl, "https://app.aitherium.com/plutus");

  // 4. GET /api/mesh/a2a/agents merges all 11 public core + Vesta specialist workforce/v1 cards (omitting plutus)
  const meshListRes = await worker.fetch(new Request(`${ORIGIN}/api/mesh/a2a/agents`), env, CTX);
  assert.equal(meshListRes.status, 200);
  const meshList = await meshListRes.json();
  assert.ok(meshList.count >= 12, `Expected >= 12 public A2A agents, got ${meshList.count}`);
  const wfAgents = meshList.agents.filter((a) => a.source === "workforce/v1");
  assert.equal(wfAgents.length, 12);
  assert.equal(wfAgents.some((a) => a.slug === "plutus"), false, "plutus must never appear in public anonymous A2A discovery");
  assert.ok(wfAgents.some((a) => a.slug === "iris" && a.agy_url === "https://eusyra.com/"));
  assert.ok(wfAgents.some((a) => a.slug === "vesta" && a.agy_url === "https://www.openaw.org/grants"));

  // Vesta specialist A2A Agent Card (/.well-known/a2a/aitherium/vesta/agent.json)
  const vestaCardRes = await worker.fetch(new Request(`${ORIGIN}/.well-known/a2a/aitherium/vesta/agent.json`), env, CTX);
  assert.equal(vestaCardRes.status, 200);
  const vestaCard = await vestaCardRes.json();
  assert.equal(vestaCard.documentationUrl, "https://www.openaw.org/grants");
  assert.equal(vestaCard["x-openaw"].install_cmd, "adk hire vesta");
});

test("Wave 2 Real SQLite D1: POST /api/workspaces/:slug/workforce/provision idempotently upserts Managed Cloud Twins + room A2A cards + bundle.json export + MCP tools", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);

  const ownerTok = "sess_room_owner_001";
  const memberTok = "sess_room_member_001";
  const ownerPat = "oaw_pat_room_owner_mcp_writer_00001";
  await db.prepare(
    "INSERT INTO users (id, login, name, email, gh_created_at, age_attested_at, tos_accepted_at) VALUES ('u_own', 'roomowner', 'Room Owner', 'own@example.com', '2024-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();
  await db.prepare(
    "INSERT INTO users (id, login, name, email, gh_created_at, age_attested_at, tos_accepted_at) VALUES ('u_m2', 'roommember', 'Room Member', 'm2@example.com', '2024-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 'u_own', '2029-01-01T00:00:00Z')").bind(sha256(ownerTok)).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 'u_m2', '2029-01-01T00:00:00Z')").bind(sha256(memberTok)).run();
  await db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_own', 'u_own', 'OwnerCLI', ?, 'read,write', '2029-01-01T00:00:00Z')").bind(sha256(ownerPat)).run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('prj_acme', 'acme-room', 'Acme Company Room', 'private')").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role, status) VALUES ('prj_acme', 'u_own', 'owner', 'active')").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role, status) VALUES ('prj_acme', 'u_m2', 'member', 'active')").run();

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    RL_MCP: { async limit() { return { success: true }; } },
  };
  const ownerCookie = `__Host-oaw_s=${ownerTok}`;
  const memberCookie = `__Host-oaw_s=${memberTok}`;

  // 1. Anonymous rejected (401), non-admin member rejected (403)
  const anonRes = await worker.fetch(
    new Request(`${ORIGIN}/api/workspaces/acme-room/workforce/provision`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ preset: "engineering_team", execution_mode: "managed_cloud_twin" }),
    }),
    env,
    CTX
  );
  assert.equal(anonRes.status, 401);

  const memRes = await worker.fetch(
    new Request(`${ORIGIN}/api/workspaces/acme-room/workforce/provision`, {
      method: "POST",
      headers: { cookie: memberCookie, origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ preset: "engineering_team", execution_mode: "managed_cloud_twin" }),
    }),
    env,
    CTX
  );
  assert.equal(memRes.status, 403);

  // 2a. Owner WITHOUT Managed Plan entitlement CAN self-host via local_twin (200)
  const localProv = await worker.fetch(
    new Request(`${ORIGIN}/api/workspaces/acme-room/workforce/provision`, {
      method: "POST",
      headers: { cookie: ownerCookie, origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ preset: "engineering_team", execution_mode: "local_twin" }),
    }),
    env,
    CTX
  );
  assert.equal(localProv.status, 200);
  const localJson = await localProv.json();
  assert.equal(localJson.ok, true);
  assert.equal(localJson.execution_mode, "local_twin");

  // 2b. Owner WITHOUT Managed Plan entitlement attempting managed_cloud_twin or hybrid_burst gets 403 entitlement_required
  for (const gatedMode of ["managed_cloud_twin", "hybrid_burst"]) {
    const denied = await worker.fetch(
      new Request(`${ORIGIN}/api/workspaces/acme-room/workforce/provision`, {
        method: "POST",
        headers: { cookie: ownerCookie, origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ preset: "engineering_team", execution_mode: gatedMode }),
      }),
      env,
      CTX
    );
    assert.equal(denied.status, 403, `${gatedMode} must require active entitlement or site admin`);
    const deniedJson = await denied.json();
    assert.equal(deniedJson.error, "entitlement_required");
    assert.equal(deniedJson.activate_url, "https://a30.sh/workforce");
    assert.equal(deniedJson.self_host_mode, "local_twin");
  }

  // 2c. Grant active Managed Plan entitlement in app_entitlements -> managed_cloud_twin succeeds!
  await db.exec(`CREATE TABLE IF NOT EXISTS app_entitlements (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    app_slug TEXT NOT NULL,
    order_id TEXT NOT NULL DEFAULT '',
    stripe_sub_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    active_until TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  await db.prepare(
    "INSERT INTO app_entitlements (id, user_id, workspace_id, app_slug, status, active_until, created_at, updated_at) VALUES ('ent_wf_1', 'u_own', 'prj_acme', 'workforce', 'active', '2029-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();

  const prov1 = await worker.fetch(
    new Request(`${ORIGIN}/api/workspaces/acme-room/workforce/provision`, {
      method: "POST",
      headers: { cookie: ownerCookie, origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ preset: "engineering_team", execution_mode: "managed_cloud_twin" }),
    }),
    env,
    CTX
  );
  assert.equal(prov1.status, 200);
  const p1Json = await prov1.json();
  assert.equal(p1Json.ok, true);
  assert.equal(p1Json.provisioned_count, 4);
  assert.equal(p1Json.created_count, 0);
  assert.equal(p1Json.updated_count, 4);
  assert.equal(p1Json.source_runtime, "managed_cloud_twin");
  assert.ok(p1Json.twins.every((t) => t.source_runtime === "managed_cloud_twin" && t.mirror_mode === "managed_agent"));

  // 3. Re-provisioning same preset is 100% idempotent (0 created, 4 updated)
  const prov2 = await worker.fetch(
    new Request(`${ORIGIN}/api/workspaces/acme-room/workforce/provision`, {
      method: "POST",
      headers: { cookie: ownerCookie, origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ preset: "engineering_team", execution_mode: "managed_cloud_twin" }),
    }),
    env,
    CTX
  );
  assert.equal(prov2.status, 200);
  const p2Json = await prov2.json();
  assert.equal(p2Json.created_count, 0);
  assert.equal(p2Json.updated_count, 4);

  // 4. Provisioned agent immediately serves live Room A2A Agent Card with agy_url documentationUrl
  const roomCardRes = await worker.fetch(
    new Request(`${ORIGIN}/api/workspaces/acme-room/a2a/agents/demiurge/card.json`, { headers: { cookie: memberCookie } }),
    env,
    CTX
  );
  assert.equal(roomCardRes.status, 200);
  const roomCard = await roomCardRes.json();
  assert.equal(roomCard.handle, "demiurge");
  assert.equal(roomCard.documentationUrl, "https://app.aitherium.com/demiurge");
  assert.equal(roomCard.provider.sourceRuntime, "managed_cloud_twin");

  // 5. Authenticated member can export clonable bundle.json
  const roomBundleRes = await worker.fetch(
    new Request(`${ORIGIN}/api/workspaces/acme-room/workforce/bundle.json`, { headers: { cookie: memberCookie } }),
    env,
    CTX
  );
  assert.equal(roomBundleRes.status, 200);
  const roomBundle = await roomBundleRes.json();
  assert.equal(roomBundle.kind, "CompanyRoomWorkforceBundle");
  assert.equal(roomBundle.execution_mode, "managed_cloud_twin");
  assert.deepEqual(roomBundle.pack_ids.sort(), ["athena", "demiurge", "hydra", "prometheus"]);

  // 6. MCP tools: workforce_export_bundle & workforce_provision_company_room
  const mcpBundle = await worker.fetch(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${ownerPat}`, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: { name: "workforce_export_bundle", arguments: { preset: "growth_studio", mode: "hybrid_burst", room: "acme-room" } },
      }),
    }),
    env,
    CTX
  );
  assert.equal(mcpBundle.status, 200);
  const mcpBundleJson = await mcpBundle.json();
  assert.equal(mcpBundleJson.result.isError, false);
  assert.equal(mcpBundleJson.result.structuredContent.preset, "growth_studio");
  assert.equal(mcpBundleJson.result.structuredContent.execution_mode, "hybrid_burst");

  const mcpProv = await worker.fetch(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${ownerPat}`, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 102,
        method: "tools/call",
        params: {
          name: "workforce_provision_company_room",
          arguments: { workspace_slug: "acme-room", preset: "executive_ops", execution_mode: "local_twin" },
        },
      }),
    }),
    env,
    CTX
  );
  assert.equal(mcpProv.status, 200);
  const mcpProvJson = await mcpProv.json();
  assert.equal(mcpProvJson.result.isError, false);
  assert.equal(mcpProvJson.result.structuredContent.provisioned_count, 3);
  assert.equal(mcpProvJson.result.structuredContent.source_runtime, "aither");
});

test("Wave 3 Real SQLite D1: Edge-to-Genesis A2A Bridge (POST /api/mesh/a2a/agents/wf_*:rpc, live_genesis vs queued_managed_twin, SSRF guard, plutus 401/403)", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);

  const memberTok = "sess_w3_member_001";
  const adminTok = "sess_w3_admin_001";
  await db.prepare(
    "INSERT INTO users (id, login, name, email, gh_created_at, age_attested_at, tos_accepted_at) VALUES ('u_w3_mem', 'w3member', 'W3 Member', 'm@example.com', '2024-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();
  await db.prepare(
    "INSERT INTO users (id, login, name, email, gh_created_at, age_attested_at, tos_accepted_at) VALUES ('u_w3_adm', 'david', 'David', 'd@example.com', '2024-01-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
  ).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 'u_w3_mem', '2029-01-01T00:00:00Z')").bind(sha256(memberTok)).run();
  await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 'u_w3_adm', '2029-01-01T00:00:00Z')").bind(sha256(adminTok)).run();

  const baseEnv = { DB: db, APP_ORIGIN: ORIGIN, SITE_ADMIN_LOGINS: "david,wizzense", ASSETS: makeAssets() };

  // 1. Anonymous POST to wf_atlas/rpc -> 401
  const anonRpc = await worker.fetch(
    new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_atlas/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tasks/send", params: { message: { role: "user", parts: [{ type: "text", text: "Hello Atlas" }] } } }),
    }),
    baseEnv,
    CTX
  );
  assert.equal(anonRpc.status, 401);

  // 2. Authenticated POST to wf_atlas/rpc without GENESIS_A2A_URL -> clean queued_managed_twin (never fakes completion)
  const queuedRes = await worker.fetch(
    new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_atlas/rpc`, {
      method: "POST",
      headers: { cookie: `__Host-oaw_s=${memberTok}`, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "q1",
        method: "tasks/send",
        params: {
          message: { role: "user", parts: [{ type: "text", text: "Summarize sprint blockers" }] },
          metadata: { room_slug: "eusyra-studio" },
        },
      }),
    }),
    baseEnv,
    CTX
  );
  assert.equal(queuedRes.status, 200);
  const queuedJson = await queuedRes.json();
  assert.equal(queuedJson.result.agent_id, "wf_atlas");
  assert.equal(queuedJson.result.status.state, "submitted");
  assert.equal(queuedJson.result.dispatch_mode, "queued_managed_twin");
  const queuedTaskId = queuedJson.result.id;

  // 3. tasks/get returns the exact persisted task & dispatch_mode
  const getRes = await worker.fetch(
    new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_atlas/rpc`, {
      method: "POST",
      headers: { cookie: `__Host-oaw_s=${memberTok}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: "g1", method: "tasks/get", params: { id: queuedTaskId } }),
    }),
    baseEnv,
    CTX
  );
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.result.id, queuedTaskId);
  assert.equal(getJson.result.dispatch_mode, "queued_managed_twin");

  // 4. wf_plutus strictly owner-gated: 401 anonymous, 403 non-admin, 200 site admin
  const plutusAnon = await worker.fetch(
    new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_plutus/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tasks/send", params: { message: { role: "user", parts: [{ type: "text", text: "Ledger check" }] } } }),
    }),
    baseEnv,
    CTX
  );
  assert.equal(plutusAnon.status, 401);

  const plutusMem = await worker.fetch(
    new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_plutus/rpc`, {
      method: "POST",
      headers: { cookie: `__Host-oaw_s=${memberTok}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tasks/send", params: { message: { role: "user", parts: [{ type: "text", text: "Ledger check" }] } } }),
    }),
    baseEnv,
    CTX
  );
  assert.equal(plutusMem.status, 403);

  const plutusAdm = await worker.fetch(
    new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_plutus/rpc`, {
      method: "POST",
      headers: { cookie: `__Host-oaw_s=${adminTok}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tasks/send", params: { message: { role: "user", parts: [{ type: "text", text: "Ledger check" }] } } }),
    }),
    baseEnv,
    CTX
  );
  assert.equal(plutusAdm.status, 200);
  assert.equal((await plutusAdm.json()).result.agent_id, "wf_plutus");

  // 5. Live Genesis Bridge dispatch (mocked HTTPS GENESIS_A2A_URL) -> live_genesis + completed
  const origFetch = globalThis.fetch;
  let capturedUrl = "";
  let capturedRedirect = "";
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedRedirect = String((init && init.redirect) || "");
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "gen_mock",
        result: {
          status: {
            state: "completed",
            message: { role: "agent", parts: [{ type: "text", text: "Genesis live response from Demiurge." }] },
          },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  try {
    const liveRes = await worker.fetch(
      new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_demiurge/rpc`, {
        method: "POST",
        headers: { cookie: `__Host-oaw_s=${memberTok}`, "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "live1",
          method: "tasks/send",
          params: { message: { role: "user", parts: [{ type: "text", text: "Review PR architecture" }] } },
        }),
      }),
      { ...baseEnv, GENESIS_A2A_URL: "https://genesis.example.com" },
      CTX
    );
    assert.equal(liveRes.status, 200);
    const liveJson = await liveRes.json();
    assert.equal(capturedUrl, "https://genesis.example.com/a2a/call");
    assert.equal(capturedRedirect, "manual");
    assert.equal(liveJson.result.status.state, "completed");
    assert.equal(liveJson.result.dispatch_mode, "live_genesis");
    assert.ok(liveJson.result.history.some((m) => m.role === "agent" && m.parts[0].text.includes("Genesis live response")));

    // 6. SSRF guard rejects loopback/metadata GENESIS_A2A_URL without calling fetch
    capturedUrl = "";
    const ssrfRes = await worker.fetch(
      new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_atlas/rpc`, {
        method: "POST",
        headers: { cookie: `__Host-oaw_s=${memberTok}`, "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "ssrf1",
          method: "tasks/send",
          params: { message: { role: "user", parts: [{ type: "text", text: "SSRF test" }] } },
        }),
      }),
      { ...baseEnv, GENESIS_A2A_URL: "https://169.254.169.254/latest/meta-data" },
      CTX
    );
    assert.equal(ssrfRes.status, 200);
    assert.equal(capturedUrl, "", "SSRF-blocked GENESIS_A2A_URL must never invoke fetch");
    const ssrfJson = await ssrfRes.json();
    assert.equal(ssrfJson.result.status.state, "submitted");
    assert.equal(ssrfJson.result.dispatch_mode, "queued_managed_twin");
  } finally {
    globalThis.fetch = origFetch;
  }

  // 7. Vesta specialist A2A RPC (POST /api/mesh/a2a/agents/wf_vesta/rpc)
  const vestaRpcRes = await worker.fetch(
    new Request(`${ORIGIN}/api/mesh/a2a/agents/wf_vesta/rpc`, {
      method: "POST",
      headers: { cookie: `__Host-oaw_s=${memberTok}`, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "v1",
        method: "tasks/send",
        params: { message: { role: "user", parts: [{ type: "text", text: "Find SBIR grants for open-source AI" }] } },
      }),
    }),
    baseEnv,
    CTX
  );
  assert.equal(vestaRpcRes.status, 200);
  const vestaRpcJson = await vestaRpcRes.json();
  assert.equal(vestaRpcJson.result.agent_id, "wf_vesta");
  assert.equal(vestaRpcJson.result.dispatch_mode, "queued_managed_twin");

  // 8. 3-Pane Native Workforce UI source contracts & zero-dollar invariant
  const paneSrc = readFileSync(path.join(ROOT, "public/workspace-3pane.js"), "utf8");
  const wbSrc = readFileSync(path.join(ROOT, "public/workbench.js"), "utf8");
  const appSrc = readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  assert.match(paneSrc, /window\.OpenAWWorkforceStore/);
  assert.match(paneSrc, /id: "vesta"/);
  assert.match(appSrc, /snavWorkforceSec/);
  assert.match(appSrc, /openwfagent/);
  assert.match(appSrc, /openwfhire/);
  assert.match(wbSrc, /mountWorkforceAgentTab/);
  assert.match(wbSrc, /mountWorkforceHireTab/);
  assert.match(wbSrc, /Open Deep Studio/);
  assert.match(wbSrc, /Open GrantDesk/);
  assert.match(wbSrc, /https:\/\/eusyra\.com\//);
  assert.match(wbSrc, /https:\/\/www\.openaw\.org\/grants/);
  assert.match(wbSrc, /https:\/\/studio\.aitherium\.com\//);
});
