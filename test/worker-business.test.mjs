// node --test cloudflare/openaw-app/test/worker-business.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import worker, {
  deriveTenantSyncKey,
  ensureBusinessSyncTables,
  handleBusinessWorkspaceBootstrap,
  handleBusinessWorkspaceSync,
} from "../src/worker.js";
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  signSyncEnvelope,
  signSyncGetRequest,
} from "../src/workspace-business-sync.js";

const ORIGIN = "https://www.openaw.org";
const PUBLIC_DIR = path.resolve(import.meta.dirname, "../public");
const MASTER_SECRET = "worker-business-routing-master-secret-01";

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req["op"]
    try:
        if op == "query":
            cur = conn.execute(req["sql"], req.get("args", []))
            mode = req["mode"]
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
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`);
          return r.result;
        },
        async all() {
          const r = await send({ op: "query", mode: "all", sql, args });
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`);
          return { results: r.results };
        },
        async run() {
          const r = await send({ op: "query", mode: "run", sql, args });
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`);
          return { success: true, meta: { changes: r.changes } };
        },
      };
      return stmt;
    },
    async batch(stmts) {
      const r = await send({
        op: "batch",
        stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })),
      });
      if (!r.ok) throw new Error(`SQL batch error: ${r.error}`);
      return r.results.map((x) => ({ success: true, meta: { changes: x.changes } }));
    },
    close() {
      proc.kill();
    },
  };
}

const syncDb = createSqliteD1();
after(() => syncDb.close());

function makeAssetsEnv(extra = {}) {
  return {
    APP_ORIGIN: ORIGIN,
    DB: syncDb,
    AITHER_BUSINESS_SYNC_SECRET: MASTER_SECRET,
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        let rel = u.pathname.replace(/^\/+/, "");
        if (rel === "business") rel = "business.html";
        const full = path.join(PUBLIC_DIR, rel);
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          return new Response(fs.readFileSync(full, "utf8"), {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return new Response("Not found", { status: 404 });
      },
    },
    ...extra,
  };
}

test("GET /business serves strict-CSP Business Desk page with AitherOne, AitherCore & .WORKFORCE", async () => {
  const res = await worker.fetch(new Request(`${ORIGIN}/business`), makeAssetsEnv());
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Aither Business Desk/);
  assert.match(html, /AitherOne/);
  assert.match(html, /AitherCore/);
  assert.match(html, /\.WORKFORCE/);
  assert.match(html, /Switch from Claude/i);
  assert.match(html, /src="\/business\.js"/);
  // Strict CSP: zero inline scripts or inline style tags
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false);
  assert.equal(/<style\b/i.test(html), false);
});

test("GET /api/business/manifest returns canonical Business Desk manifest & rejects POST with 405", async () => {
  const res = await worker.fetch(new Request(`${ORIGIN}/api/business/manifest`), makeAssetsEnv());
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.flavor_id, "business-desk");
  assert.equal(data.zero_anthropic, true);
  assert.equal(data.default_privacy_mode, "sovereign");
  assert.equal(data.default_hosting_platform, "desktop_self_hosted");
  assert.equal(data.pillars.aitherone.openaw_url, `${ORIGIN}/one`);
  assert.equal(data.pillars.local_model_family.default_spine, "AitherCore-14B-Spine-v2.1");
  assert.equal(data.pillars.workforce_twins.platforms.length, 4);
  assert.equal(data.pillars.workforce_twins.departments.length, 7);
  assert.equal(data.claude_migration.cloud_egress_bytes, 0);

  const bad = await worker.fetch(
    new Request(`${ORIGIN}/api/business/manifest`, { method: "POST" }),
    makeAssetsEnv(),
  );
  assert.equal(bad.status, 405);
});

test("worker.fetch mounts /api/business/workspaces/bootstrap and /:slug/sync with fail-closed per-tenant HMAC & 405 guards", async () => {
  assert.equal(typeof ensureBusinessSyncTables, "function");
  assert.equal(typeof handleBusinessWorkspaceBootstrap, "function");
  assert.equal(typeof handleBusinessWorkspaceSync, "function");
  assert.equal(typeof deriveTenantSyncKey, "function");

  const env = makeAssetsEnv();
  const kAcme = await deriveTenantSyncKey(MASTER_SECRET, "acme-dental");
  const kGlobex = await deriveTenantSyncKey(MASTER_SECRET, "globex-corp");

  // 1. Method checks (405)
  assert.equal(
    (await worker.fetch(new Request(`${ORIGIN}/api/business/workspaces/bootstrap`, { method: "GET" }), env)).status,
    405,
  );
  assert.equal(
    (await worker.fetch(new Request(`${ORIGIN}/api/business/workspaces/acme-dental/sync`, { method: "DELETE" }), env))
      .status,
    405,
  );

  // 2. Fail-closed without secret (503) & without signature / untimestamped / cross-tenant key (401)
  const bootPayload = {
    tenant_slug: "acme-dental",
    business_name: "Acme Dental Studio",
    privacy_mode: "balanced",
    departments: ["executive-ops", "docs-proposals", "invoices-orders"],
  };
  const bootSigned = await signSyncEnvelope(bootPayload, kAcme);

  const noSecretRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/bootstrap`, {
      method: "POST",
      headers: bootSigned.headers,
      body: bootSigned.rawBody,
    }),
    makeAssetsEnv({ AITHER_BUSINESS_SYNC_SECRET: "" }),
  );
  assert.equal(noSecretRes.status, 503);

  const noSigRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/bootstrap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: bootSigned.rawBody,
    }),
    env,
  );
  assert.equal(noSigRes.status, 401);

  const legacySig = `sha256=${createHmac("sha256", kAcme).update(bootSigned.rawBody).digest("hex")}`;
  const untimestampedRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/bootstrap`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [SIGNATURE_HEADER]: legacySig,
      },
      body: bootSigned.rawBody,
    }),
    env,
  );
  assert.equal(untimestampedRes.status, 401);
  assert.equal((await untimestampedRes.json()).error.code, "timestamp_required");

  const crossSigned = await signSyncEnvelope(bootPayload, kGlobex);
  const crossBootRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/bootstrap`, {
      method: "POST",
      headers: crossSigned.headers,
      body: crossSigned.rawBody,
    }),
    env,
  );
  assert.equal(crossBootRes.status, 401);

  // 3. Valid signed bootstrap via worker.fetch -> 201 + security headers
  const okBootRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/bootstrap`, {
      method: "POST",
      headers: bootSigned.headers,
      body: bootSigned.rawBody,
    }),
    env,
  );
  assert.equal(okBootRes.status, 201);
  assert.equal(okBootRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(okBootRes.headers.get("cache-control"), "no-store");
  const bootJson = await okBootRes.json();
  assert.equal(bootJson.ok, true);
  assert.equal(bootJson.tenant_slug, "acme-dental");

  // 4. Signed POST sync push + signed GET pull round-trip through worker.fetch
  const syncPayload = {
    tenant_slug: "acme-dental",
    source_plane: "local_desk",
    documents: [
      {
        doc_id: "proposal-q4",
        kind: "proposal",
        title: "Q4 Hygiene Expansion",
        content: "# Q4 Proposal\nEstimated savings: $18,000",
      },
    ],
  };
  const syncSigned = await signSyncEnvelope(syncPayload, kAcme);
  const pushRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/acme-dental/sync`, {
      method: "POST",
      headers: syncSigned.headers,
      body: syncSigned.rawBody,
    }),
    env,
  );
  assert.equal(pushRes.status, 200);
  const pushJson = await pushRes.json();
  assert.equal(pushJson.ok, true);
  assert.equal(pushJson.applied.length, 1);
  assert.equal(pushJson.applied[0].doc_id, "proposal-q4");

  // Cross-tenant GET on acme-dental using kGlobex -> 401
  const crossGet = await signSyncGetRequest("/api/business/workspaces/acme-dental/sync", kGlobex);
  const crossGetRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/acme-dental/sync`, {
      method: "GET",
      headers: crossGet.headers,
    }),
    env,
  );
  assert.equal(crossGetRes.status, 401);

  // Valid signed GET on acme-dental -> 200 with synced proposal
  const okGet = await signSyncGetRequest("/api/business/workspaces/acme-dental/sync", kAcme);
  const okGetRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/acme-dental/sync`, {
      method: "GET",
      headers: okGet.headers,
    }),
    env,
  );
  assert.equal(okGetRes.status, 200);
  const getJson = await okGetRes.json();
  assert.equal(getJson.ok, true);
  assert.equal(getJson.count, 1);
  assert.equal(getJson.documents[0].doc_id, "proposal-q4");

  // Conflict check via worker.fetch -> 409 on stale ETag
  const conflictSigned = await signSyncEnvelope(
    {
      tenant_slug: "acme-dental",
      source_plane: "local_desk",
      documents: [
        {
          doc_id: "proposal-q4",
          kind: "proposal",
          content: "# Q4 Proposal\nConflicting edit",
          expected_etag: '"stale000000000000-v1"',
        },
      ],
    },
    kAcme,
  );
  const conflictRes = await worker.fetch(
    new Request(`${ORIGIN}/api/business/workspaces/acme-dental/sync`, {
      method: "POST",
      headers: conflictSigned.headers,
      body: conflictSigned.rawBody,
    }),
    env,
  );
  assert.equal(conflictRes.status, 409);
  const conflictJson = await conflictRes.json();
  assert.equal(conflictJson.error.code, "sync_conflict");
  assert.equal(conflictJson.conflicts.length, 1);
  assert.ok(TIMESTAMP_HEADER.length > 0);
});

test("openAW start.html Track 02, one.html, business.html, and copilot.html embed verified UI screenshots & sandbox security", () => {
  const startHtml = fs.readFileSync(path.join(PUBLIC_DIR, "start.html"), "utf8");
  assert.match(startHtml, /href="\/business"/);
  assert.match(startHtml, /href="\/one"/);
  assert.match(startHtml, /Download AitherDesk Business/);
  assert.match(startHtml, /Switch from Claude/);

  const oneHtml = fs.readFileSync(path.join(PUBLIC_DIR, "one.html"), "utf8");
  assert.match(oneHtml, /href="\/business"/);
  assert.match(oneHtml, /workforce\.aitherium\.com/);

  const bizHtml = fs.readFileSync(path.join(PUBLIC_DIR, "business.html"), "utf8");
  const copilotHtml = fs.readFileSync(path.join(PUBLIC_DIR, "copilot.html"), "utf8");
  for (const shot of [
    "hearth-local-ai.png",
    "salescompel-crm-aitherone.png",
    "company-brain-decision-gate.png",
    "workforce-mcp-ui.png",
  ]) {
    assert.ok(fs.existsSync(path.join(PUBLIC_DIR, "media", "ui", shot)), `missing ${shot}`);
    assert.ok(bizHtml.includes(`/media/ui/${shot}`), `business.html missing ${shot}`);
    assert.ok(copilotHtml.includes(`/media/ui/${shot}`), `copilot.html missing ${shot}`);
  }
  assert.match(bizHtml, /awwall/);
  assert.match(bizHtml, /Decision Card/i);
  assert.match(copilotHtml, /aitheros-ui/);
  assert.match(copilotHtml, /OUTPUT DROP/);
});

test("Aither Business Desk is registered across openAW Apps, Catalog, Anchors & Explore nav", async () => {
  const { CATALOG_PRESETS } = await import("../src/workspace-apps.js");
  const { AIONYN_PLATFORM_ANCHORS } = await import("../src/workspace-crosslink.js");

  const preset = CATALOG_PRESETS.find((x) => x.slug === "business-desk");
  assert.ok(preset, "CATALOG_PRESETS missing business-desk");
  assert.equal(preset.url, "/business");

  const anchor = AIONYN_PLATFORM_ANCHORS.find((x) => x.id === "business-desk");
  assert.ok(anchor, "AIONYN_PLATFORM_ANCHORS missing business-desk");
  assert.equal(anchor.url, "https://www.openaw.org/business");
  assert.equal(anchor.space_url, "https://www.openaw.org/p/business-desk");

  const appJs = fs.readFileSync(path.join(PUBLIC_DIR, "app.js"), "utf8");
  assert.match(appJs, /"business-desk":\s*\{[\s\S]*?liveUrl:\s*"\/business"/);
  assert.match(appJs, /if \(sl === "business-desk"\)/);
  assert.match(appJs, /href="\/business"[^>]*>.*Aither Business Desk/);

  const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
  assert.match(indexHtml, /href="\/business"/);
  assert.match(indexHtml, /href="\/p\/business-desk"/);

  const ecoCatalog = fs.readFileSync(path.join(PUBLIC_DIR, "ecosystem-catalog.js"), "utf8");
  assert.match(ecoCatalog, /"id":\s*"business-desk"/);
  assert.match(ecoCatalog, /"tier":\s*"application"/);
});
