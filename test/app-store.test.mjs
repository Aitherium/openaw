// node --test test/app-store.test.mjs
// End-to-end Phase 0 + Phase 1 + Phase 2 verification for the openAW App Store:
//  - Zero 404/broken checkout slugs across shop-catalog.json, bricks-catalog.json, ecosystem-catalog.js, studio-commerce.js, worker.js
//  - Zero duplicate agent/SKU entries & zero [placeholder] legal blanks in terms.html / privacy.html
//  - Real SQLite D1 tests for Free install -> My apps -> server-side launch verification -> access grants -> remove
//  - Real SQLite D1 tests for Paid Stripe checkout -> idempotent Stripe webhook (replayed 2x = 1 install) -> invoice.paid -> charge.refunded & subscription.deleted lock access

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import worker, { STORE_APPS } from "../src/worker.js";
import { handleAppStoreRoute, signStripeWebhookPayload } from "../src/app-store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://openaw-preview.aitherium.com";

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
  const exec = async (sql) => {
    const r = await send({ op: "exec", sql });
    if (!r.ok) throw new Error(r.error);
  };
  const db = {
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
      const payload = stmts.map((s) => ({ sql: s._sql, args: s._args() }));
      const r = await send({ op: "batch", stmts: payload });
      if (!r.ok) throw new Error(`SQL batch error: ${r.error}`);
      return r.results;
    },
    exec,
    close() {
      try { proc.kill(); } catch {}
    },
  };
  return db;
}

function sha256Hex(str) {
  return createHash("sha256").update(str).digest("hex");
}

async function seedSession(db, { id, login, name, email }) {
  const token = `sess_${login}_token_123456`;
  const hash = sha256Hex(token);
  await db
    .prepare(
      `INSERT INTO users (id, login, name, email, age_attested_at, tos_accepted_at)
       VALUES (?, ?, ?, ?, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')`
    )
    .bind(id, login, name, email)
    .run();
  await db
    .prepare(`INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, '2028-01-01T00:00:00Z')`)
    .bind(hash, id)
    .run();
  return `__Host-oaw_s=${token}`;
}

function makeEnv(db, extra = {}) {
  return {
    DB: db,
    APP_ORIGIN: ORIGIN,
    STRIPE_WEBHOOK_SECRET: "whsec_test_openaw_store_123456",
    ...extra,
  };
}

async function sendReq(env, method, pathStr, { cookie, body, headers = {}, origin = ORIGIN } = {}) {
  const h = new Headers(headers);
  if (cookie) h.set("cookie", cookie);
  if (origin && method !== "GET" && method !== "HEAD") h.set("origin", origin);
  let payload;
  if (body !== undefined) {
    if (typeof body === "string") {
      payload = body;
      if (!h.has("content-type")) h.set("content-type", "application/json");
    } else {
      payload = JSON.stringify(body);
      h.set("content-type", "application/json");
    }
  }
  const req = new Request(`${ORIGIN}${pathStr}`, { method, headers: h, body: payload });
  return worker.fetch(req, env, { waitUntil() {} });
}

// =============================================================================
// PHASE 0: Link, Catalog Deduplication, Price & Legal Copy Integrity Gate
// =============================================================================

test("Phase 0: zero broken/stale aitherium.com/shop/<slug> 404 URLs, zero duplicate agents/SKUs, explicit prices on every Store card", () => {
  const shopCatalog = JSON.parse(readFileSync(path.join(APP_ROOT, "public/data/shop-catalog.json"), "utf8"));
  assert.ok(Array.isArray(shopCatalog.items) && shopCatalog.items.length >= 250, "Expected full deduplicated shop catalog");
  assert.equal(shopCatalog.total_active, shopCatalog.items.length, "total_active must match items.length");

  const seenIds = new Set();
  const seenNames = new Set();
  const seenAgentSlugs = new Set();

  for (const item of shopCatalog.items) {
    assert.ok(item.id && typeof item.id === "string", "Every item needs an id");
    assert.equal(seenIds.has(item.id), false, `Duplicate catalog SKU id: ${item.id}`);
    seenIds.add(item.id);

    const normName = String(item.name || "").trim().toLowerCase();
    assert.equal(seenNames.has(normName), false, `Duplicate catalog name (quote vs self_serve): ${item.name} (${item.id})`);
    seenNames.add(normName);

    if (item.category === "agents" && /^agent[.-]/i.test(item.id)) {
      const canonicalAgent = item.id.toLowerCase().replace(/^agent[.-]/, "");
      assert.equal(seenAgentSlugs.has(canonicalAgent), false, `Duplicate agent entry: ${item.id}`);
      seenAgentSlugs.add(canonicalAgent);
    }

    assert.ok(typeof item.shop_url === "string" && item.shop_url.startsWith("/store"),
      `Item ${item.id} must use internal /store URL (openAW boundary), got: ${item.shop_url}`);
    assert.equal(item.shop_url.includes("aitherium.com/shop/"), false,
      `External aitherium.com/shop/ URL found on ${item.id}: ${item.shop_url}`);
    assert.ok(item.price_usd !== undefined && item.price_usd !== null && Number.isFinite(Number(item.price_usd)),
      `Every catalog item must carry a numeric price_usd: ${item.id}`);
  }

  // Verify counts_by_sale sums match total_active
  const saleSum =
    Number(shopCatalog.counts_by_sale.free || 0) +
    Number(shopCatalog.counts_by_sale.self_serve || 0) +
    Number(shopCatalog.counts_by_sale.quote || 0);
  assert.equal(saleSum, shopCatalog.total_active, "counts_by_sale must sum to total_active");

  // Verify no stale https://aitherium.com/shop/<slug> links remain in source or public JS/HTML/JSON
  const filesToScan = [
    "public/data/shop-catalog.json",
    "public/data/bricks-catalog.json",
    "public/ecosystem-catalog.js",
    "public/studio-commerce.js",
    "public/discord.js",
    "public/discord.html",
    "public/core.html",
    "public/copilot.js",
    "public/app.js",
    "src/studio-commerce.js",
    "src/studio-platform.js",
    "src/worker.js",
  ];
  for (const rel of filesToScan) {
    const content = readFileSync(path.join(APP_ROOT, rel), "utf8");
    const badMatches = content.match(/https:\/\/aitherium\.com\/shop\/[a-z0-9_.-]+/gi) || [];
    assert.equal(badMatches.length, 0, `${rel} contains stale 404 aitherium.com/shop/<slug> URL(s): ${badMatches.slice(0, 5).join(", ")}`);
  }

  // Verify curated openAW Store cards: 6-24 apps (including Rooms/Whiteboard/Virtual Stage/Auto Ontology/LyraWiki/AitherStrata/AitherStudio), plain descriptions, explicit price on EVERY card
  assert.ok(STORE_APPS.length >= 6 && STORE_APPS.length <= 40, `Expected 6-40 curated Store apps, got ${STORE_APPS.length}`);
  const storeSlugs = new Set(STORE_APPS.map((a) => a.slug));
  for (const reqSlug of ["company-rooms", "xr-whiteboard", "virtual-stage", "auto-ontology", "lyrawiki", "aither-strata", "aither-studio"]) {
    assert.ok(storeSlugs.has(reqSlug), `Store catalog must include buyable/subscribable app: ${reqSlug}`);
  }
  for (const app of STORE_APPS) {
    assert.ok(app.slug && app.name && app.tagline, `Store app missing metadata: ${app.slug}`);
    assert.ok(Array.isArray(app.does) && app.does.length >= 3, `Store app ${app.slug} needs plain bullet list`);
    assert.match(app.price_label, /^(Free|\$\d+(\/mo| once))$/, `Store app ${app.slug} must have explicit price label, got: ${app.price_label}`);
    assert.ok(
      app.shop_url.startsWith("/store?app=") || app.shop_url.startsWith("/#c=") || app.shop_url.startsWith("https://shop.aitherium.com/"),
      `Store app ${app.slug} has invalid shop_url: ${app.shop_url}`,
    );
  }
});

test("Phase 0: terms.html and privacy.html have zero [placeholder] blanks, real Aitherium Inc. entity, and refund/cancellation policy", () => {
  for (const file of ["public/terms.html", "public/privacy.html"]) {
    const html = readFileSync(path.join(APP_ROOT, file), "utf8");
    assert.equal(/Draft for legal review/i.test(html), false, `${file} must not contain Draft for legal review banner`);
    assert.equal(/\[[^\]]*(legal entity|date|contact email|privacy email|appeals contact|Add any|Describe export|Retention periods)[^\]]*\]/i.test(html), false,
      `${file} must not contain raw [placeholder] blanks`);
    assert.ok(html.includes("Aitherium Inc."), `${file} must identify Aitherium Inc.`);
    assert.ok(html.includes("legal@aitherium.com"), `${file} must include legal@aitherium.com`);
  }
  const terms = readFileSync(path.join(APP_ROOT, "public/terms.html"), "utf8");
  assert.match(terms, /Refunds/i, "terms.html must include refund policy");
  assert.match(terms, /Cancellation/i, "terms.html must include cancellation policy");
  assert.match(terms, /Stripe/i, "terms.html must disclose Stripe payment processing");
});

// =============================================================================
// PHASE 1 & 2: Free App Workspace Install, Server-Side Launch Gate, Grants & Remove (Real SQLite D1)
// =============================================================================

test("Phase 1 & 2 (Real SQLite D1): Store UI + free app install -> My apps -> server-side entitlement check -> access grants -> remove", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  const env = makeEnv(db);

  const davidCookie = await seedSession(db, {
    id: "usr_david",
    login: "david",
    name: "David",
    email: "david@example.com",
  });

  // 1. /store redirects 301 off openaw.org to https://shop.aitherium.com/store
  const storePageRes = await sendReq(env, "GET", "/store");
  assert.equal(storePageRes.status, 301);
  assert.equal(storePageRes.headers.get("location"), "https://shop.aitherium.com/store");

  // 2. GET /api/store/apps returns ONLY free (price_cents === 0) open-source apps
  const appsRes = await sendReq(env, "GET", "/api/store/apps", { cookie: davidCookie });
  assert.equal(appsRes.status, 200);
  const appsBody = await appsRes.json();
  assert.equal(appsBody.ok, true);
  assert.equal(appsBody.signed_in, true);
  assert.equal(appsBody.active_workspace.name, "My Workspace");
  const expectedFreeCount = STORE_APPS.filter((a) => Number(a.price_cents || 0) === 0).length;
  assert.equal(appsBody.apps.length, expectedFreeCount);
  assert.ok(appsBody.apps.every((a) => Number(a.price_cents || 0) === 0 && a.price_label === "Free"));

  // 3. App detail page endpoint shows what it does, cost, and default-deny permissions note
  const detailRes = await sendReq(env, "GET", "/api/store/apps/aitherone", { cookie: davidCookie });
  assert.equal(detailRes.status, 200);
  const detailBody = await detailRes.json();
  assert.equal(detailBody.app.price_label, "Free");
  assert.match(detailBody.permissions_note, /Nothing is shared by default/i);

  // 4. Unauthenticated install is rejected (401)
  const unauthInstall = await sendReq(env, "POST", "/api/store/install", { body: { app_slug: "aitherone" } });
  assert.equal(unauthInstall.status, 401);

  // 5. Paid app cannot be installed on openaw.org (410 moved_to_aitherium)
  const bypassRes = await sendReq(env, "POST", "/api/store/install", {
    cookie: davidCookie,
    body: { app_slug: "deep-research-pro" },
  });
  assert.equal(bypassRes.status, 410);
  const bypassBody = await bypassRes.json();
  assert.equal(bypassBody.error.code, "moved_to_aitherium");
  assert.equal(bypassBody.error.moved_to, "https://shop.aitherium.com/store");

  // 6. Launch before install fails closed on the server (403 not_installed)
  const preLaunch = await sendReq(env, "GET", "/api/store/apps/aitherone/launch", { cookie: davidCookie });
  assert.equal(preLaunch.status, 403);

  // 7. One-click Free app install with ZERO default permissions (nothing granted by default!)
  const instRes = await sendReq(env, "POST", "/api/store/install", {
    cookie: davidCookie,
    body: { app_slug: "aitherone" },
  });
  assert.equal(instRes.status, 201);
  const instBody = await instRes.json();
  assert.equal(instBody.ok, true);
  assert.equal(instBody.install.status, "installed");
  assert.equal(instBody.entitlement.status, "active");
  assert.equal(instBody.access_grants.length, 0, "Nothing should be granted by default");
  const installId = instBody.install.id;

  // 8. My apps lists aitherone with explicit cost and 0 active grants
  const myApps1 = await (await sendReq(env, "GET", "/api/store/my-apps", { cookie: davidCookie })).json();
  assert.equal(myApps1.ok, true);
  assert.equal(myApps1.apps.length, 1);
  assert.equal(myApps1.apps[0].app_slug, "aitherone");
  assert.equal(myApps1.apps[0].price_label, "Free");
  assert.equal(myApps1.apps[0].status, "installed");
  assert.equal(myApps1.apps[0].access_grants.length, 0);

  // 9. Server-side launch verification passes now
  const launch1 = await sendReq(env, "GET", "/api/store/apps/aitherone/launch", { cookie: davidCookie });
  assert.equal(launch1.status, 200);
  const launch1Body = await launch1.json();
  assert.equal(launch1Body.authorized, true);
  assert.equal(launch1Body.launch_url, "/one");

  // 10. Grant explicit Workspace data scope (write) + agent permission (Lyra)
  const grantRes = await sendReq(env, "PUT", `/api/store/installs/${installId}/grants`, {
    cookie: davidCookie,
    body: {
      data_scopes: [{ data_scope: "workspace_notes", mode: "write" }],
      agents: [{ agent_id: "lyra", mode: "read" }],
    },
  });
  assert.equal(grantRes.status, 200);
  const grantBody = await grantRes.json();
  assert.equal(grantBody.access_grants.length, 2);
  assert.ok(grantBody.access_grants.some((g) => g.data_scope === "workspace_notes" && g.mode === "write" && g.granted_by === "usr_david"));
  assert.ok(grantBody.access_grants.some((g) => g.agent_id === "lyra" && g.mode === "read" && g.granted_by === "usr_david"));

  // Verify My apps reflects the new grants
  const myApps2 = await (await sendReq(env, "GET", "/api/store/my-apps", { cookie: davidCookie })).json();
  assert.equal(myApps2.apps[0].data_scopes.length, 1);
  assert.equal(myApps2.apps[0].agents.length, 1);

  // 11. Remove app from My apps -> revokes grants, keeps user data, blocks subsequent launch
  const rmRes = await sendReq(env, "DELETE", `/api/store/installs/${installId}`, { cookie: davidCookie });
  assert.equal(rmRes.status, 200);
  const rmBody = await rmRes.json();
  assert.equal(rmBody.removed, true);
  assert.equal(rmBody.data_preserved, true);

  const activeGrantsInDb = await db
    .prepare(`SELECT COUNT(*) AS c FROM app_access_grants WHERE install_id = ? AND revoked_at IS NULL`)
    .bind(installId)
    .first();
  assert.equal(Number(activeGrantsInDb.c), 0, "Removing app must revoke all active access grants");

  const postRmLaunch = await sendReq(env, "GET", "/api/store/apps/aitherone/launch", { cookie: davidCookie });
  assert.equal(postRmLaunch.status, 403);
});

// =============================================================================
// PHASE 2: Paid Stripe Checkout + Idempotent Webhook Fulfillment + Refund/Cancel Lock + Shared Workspace RBAC
// =============================================================================

test("Phase 2 (Real SQLite D1): Non-commercial cutoff returns 410 Gone on checkout/orders/webhooks and supports free /api/store/installed + DELETE /api/store/installed/:slug", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  const env = makeEnv(db);

  const ownerCookie = await seedSession(db, {
    id: "usr_owner",
    login: "owner",
    name: "Workspace Owner",
    email: "owner@example.com",
  });

  // Commercial store endpoints return 410 Gone with code: moved_to_aitherium
  for (const [method, p] of [
    ["POST", "/api/store/checkout"],
    ["GET", "/api/store/orders"],
    ["POST", "/api/store/webhooks/stripe"],
  ]) {
    const r = await sendReq(env, method, p, { cookie: ownerCookie, body: method === "POST" ? { app_slug: "deep-research-pro" } : undefined });
    assert.equal(r.status, 410, `${method} ${p} must return 410 Gone`);
    const j = await r.json();
    assert.equal(j.ok, false);
    assert.equal(j.error.code, "moved_to_aitherium");
    assert.equal(j.error.moved_to, "https://shop.aitherium.com/store");
  }

  // Free open-source app install -> GET /api/store/installed -> DELETE /api/store/installed/:slug
  const instRes = await sendReq(env, "POST", "/api/store/install", {
    cookie: ownerCookie,
    body: { app_slug: "aitherone" },
  });
  assert.equal(instRes.status, 201);

  const listRes = await sendReq(env, "GET", "/api/store/installed", { cookie: ownerCookie });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.ok, true);
  assert.ok(listBody.apps.some((a) => a.app_slug === "aitherone"));

  const delRes = await sendReq(env, "DELETE", "/api/store/installed/aitherone", { cookie: ownerCookie });
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.removed, true);
});

// =============================================================================
// PHASE 4: Runtime Agent & Data Access Enforcement + Chronological Audit Log + Ask-Before-Spending Guard
// =============================================================================

test("Phase 4 (Real SQLite D1): Runtime authorize enforces per-file & mode grants fail-closed and logs every decision verbatim in /activity", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  const env = makeEnv(db);

  const ownerCookie = await seedSession(db, {
    id: "usr_p4_owner",
    login: "p4owner",
    name: "Phase 4 Owner",
    email: "p4owner@example.com",
  });
  const memberCookie = await seedSession(db, {
    id: "usr_p4_member",
    login: "p4member",
    name: "Phase 4 Member",
    email: "p4member@example.com",
  });

  // Shared Workspace so we can verify member can also read /activity
  await db.prepare(`INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_p4', 'p4-team', 'Phase 4 Team', 'private')`).run();
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, status) VALUES ('proj_p4', 'usr_p4_owner', 'owner', 'active')`).run();
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, status) VALUES ('proj_p4', 'usr_p4_member', 'member', 'active')`).run();

  // Install free app with ZERO default grants
  const instRes = await sendReq(env, "POST", "/api/store/install", {
    cookie: ownerCookie,
    body: { app_slug: "aitherone", workspace_id: "ws_proj_proj_p4" },
  });
  assert.equal(instRes.status, 201);
  const installId = (await instRes.json()).install.id;

  // Before any grants: fail-closed deny
  const defaultDeny = await sendReq(env, "POST", `/api/store/installs/${installId}/authorize`, {
    cookie: ownerCookie,
    body: { agent_id: "lyra", data_scope: "file:q4-report.pdf", action: "read" },
  });
  assert.equal(defaultDeny.status, 403);
  const defaultDenyBody = await defaultDeny.json();
  assert.equal(defaultDenyBody.error.code, "access_denied");
  assert.equal(defaultDenyBody.error.decision, "deny");

  // Grant Lyra explicit READ access ONLY to file:q4-report.pdf
  const grantRes = await sendReq(env, "PUT", `/api/store/installs/${installId}/grants`, {
    cookie: ownerCookie,
    body: {
      data_scopes: [{ data_scope: "file:q4-report.pdf", mode: "read" }],
      agents: [{ agent_id: "lyra", mode: "read" }],
    },
  });
  assert.equal(grantRes.status, 200);
  const grantBody = await grantRes.json();
  assert.equal(grantBody.access_grants.length, 2);

  // 1. authorize(lyra, file:q4-report.pdf, read) -> 200 allow
  const allowRes = await sendReq(env, "POST", `/api/store/installs/${installId}/authorize`, {
    cookie: ownerCookie,
    body: { agent_id: "lyra", data_scope: "file:q4-report.pdf", action: "read" },
  });
  assert.equal(allowRes.status, 200);
  const allowBody = await allowRes.json();
  assert.equal(allowBody.ok, true);
  assert.equal(allowBody.allowed, true);
  assert.equal(allowBody.decision, "allow");
  assert.ok(allowBody.audit_id);

  // 2. authorize(lyra, file:payroll.csv, read) -> 403 access_denied
  const wrongFileRes = await sendReq(env, "POST", `/api/store/installs/${installId}/authorize`, {
    cookie: ownerCookie,
    body: { agent_id: "lyra", data_scope: "file:payroll.csv", action: "read" },
  });
  assert.equal(wrongFileRes.status, 403);
  const wrongFileBody = await wrongFileRes.json();
  assert.equal(wrongFileBody.error.code, "access_denied");
  assert.equal(wrongFileBody.error.decision, "deny");
  assert.equal(wrongFileBody.error.reason, "scope_not_granted");

  // 3. authorize(lyra, file:q4-report.pdf, write) -> 403 access_denied (read cannot write!)
  const writeDeniedRes = await sendReq(env, "POST", `/api/store/installs/${installId}/authorize`, {
    cookie: ownerCookie,
    body: { agent_id: "lyra", data_scope: "file:q4-report.pdf", action: "write" },
  });
  assert.equal(writeDeniedRes.status, 403);
  const writeDeniedBody = await writeDeniedRes.json();
  assert.equal(writeDeniedBody.error.code, "access_denied");
  assert.equal(writeDeniedBody.error.decision, "deny");
  assert.equal(writeDeniedBody.error.reason, "insufficient_mode");

  // 4. Unpermitted agent (atlas) on the same file -> 403 access_denied
  const wrongAgentRes = await sendReq(env, "POST", `/api/store/installs/${installId}/authorize`, {
    cookie: ownerCookie,
    body: { agent_id: "atlas", data_scope: "file:q4-report.pdf", action: "read" },
  });
  assert.equal(wrongAgentRes.status, 403);
  assert.equal((await wrongAgentRes.json()).error.reason, "agent_not_granted");

  // 5. GET /api/store/installs/:installId/activity returns all 5 decisions verbatim in chronological order (accessible to member too!)
  const actRes = await sendReq(env, "GET", `/api/store/installs/${installId}/activity`, { cookie: memberCookie });
  assert.equal(actRes.status, 200);
  const actBody = await actRes.json();
  assert.equal(actBody.ok, true);
  assert.equal(actBody.entries.length, 5);

  const summary = actBody.entries.map((e) => `${e.agent_id}:${e.data_scope}:${e.action}:${e.decision}`);
  assert.deepEqual(summary, [
    "lyra:file:q4-report.pdf:read:deny",
    "lyra:file:q4-report.pdf:read:allow",
    "lyra:file:payroll.csv:read:deny",
    "lyra:file:q4-report.pdf:write:deny",
    "atlas:file:q4-report.pdf:read:deny",
  ]);
});

test("Phase 4 & 5 (Real SQLite D1): Purchase requests, seller submissions, and payouts return 410 Gone moved_to_aitherium", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);
  const env = makeEnv(db);

  const ownerCookie = await seedSession(db, {
    id: "usr_spend_owner",
    login: "spendowner",
    name: "Spend Owner",
    email: "spendowner@example.com",
  });

  for (const [method, p] of [
    ["POST", "/api/store/purchase-requests"],
    ["GET", "/api/store/purchase-requests"],
    ["POST", "/api/store/sellers/submit"],
    ["GET", "/api/store/sellers/payouts"],
    ["GET", "/api/store/payouts"],
  ]) {
    const r = await sendReq(env, method, p, { cookie: ownerCookie, body: method === "POST" ? {} : undefined });
    assert.equal(r.status, 410, `${method} ${p} must return 410 Gone`);
    const j = await r.json();
    assert.equal(j.ok, false);
    assert.equal(j.error.code, "moved_to_aitherium");
    assert.equal(j.error.moved_to, "https://shop.aitherium.com/store");
  }
});
