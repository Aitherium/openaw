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

test("GET /business redirects 301 off openaw.org to https://aitherium.com/business/", async () => {
  for (const p of ["/business", "/business/", "/business.html"]) {
    const res = await worker.fetch(new Request(`${ORIGIN}${p}`), makeAssetsEnv());
    assert.equal(res.status, 301, `${p} must redirect 301`);
    assert.equal(res.headers.get("location"), "https://aitherium.com/business/");
  }
});

test("GET /api/business/* returns 410 Gone with code moved_to_aitherium", async () => {
  for (const [method, p] of [
    ["GET", "/api/business/manifest"],
    ["POST", "/api/business/workspaces/bootstrap"],
    ["GET", "/api/business/workspaces/acme-dental/sync"],
  ]) {
    const res = await worker.fetch(
      new Request(`${ORIGIN}${p}`, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined }),
      makeAssetsEnv(),
    );
    assert.equal(res.status, 410, `${method} ${p} must return 410 Gone`);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.equal(data.error.code, "moved_to_aitherium");
    assert.equal(data.error.moved_to, "https://aitherium.com/");
  }
});

test("Direct business sync helpers remain intact for self-hosted library callers", async () => {
  assert.equal(typeof ensureBusinessSyncTables, "function");
  assert.equal(typeof handleBusinessWorkspaceBootstrap, "function");
  assert.equal(typeof handleBusinessWorkspaceSync, "function");
  assert.equal(typeof deriveTenantSyncKey, "function");
  const kAcme = await deriveTenantSyncKey(MASTER_SECRET, "acme-dental");
  const kGlobex = await deriveTenantSyncKey(MASTER_SECRET, "globex-corp");
  assert.notEqual(kAcme, kGlobex);
  assert.ok(TIMESTAMP_HEADER.length > 0);
  assert.ok(SIGNATURE_HEADER.length > 0);
});

test("openAW start.html Track 02, one.html, business.html, and copilot.html embed verified UI screenshots & sandbox security", () => {
  const startHtml = fs.readFileSync(path.join(PUBLIC_DIR, "start.html"), "utf8");
  assert.match(startHtml, /href="https:\/\/aitherium\.com\/business\/"/);
  assert.match(startHtml, /href="\/one"/);
  assert.match(startHtml, /Download AitherDesk Business/);
  assert.match(startHtml, /Switch from Claude/);

  const oneHtml = fs.readFileSync(path.join(PUBLIC_DIR, "one.html"), "utf8");
  assert.match(oneHtml, /href="https:\/\/aitherium\.com\/business\/"/);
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

test("Non-commercial cutoff removes /business links from public/app.js and public/index.html", () => {
  const appJs = fs.readFileSync(path.join(PUBLIC_DIR, "app.js"), "utf8");
  assert.doesNotMatch(appJs, /href="\/business"/);
  assert.doesNotMatch(appJs, /liveUrl:\s*"\/business"/);

  const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
  assert.doesNotMatch(indexHtml, /href="\/business"/);
});
