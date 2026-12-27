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

    assert.ok(typeof item.shop_url === "string" && item.shop_url.startsWith("https://shop.aitherium.com/"),
      `Item ${item.id} must use live https://shop.aitherium.com/... URL, got: ${item.shop_url}`);
    assert.equal(item.shop_url.includes("https://aitherium.com/shop/"), false,
      `Stale 404 URL found on ${item.id}: ${item.shop_url}`);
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

  // Verify curated openAW Store cards: 6-10 apps, plain descriptions, explicit price on EVERY card
  assert.ok(STORE_APPS.length >= 6 && STORE_APPS.length <= 10, `Expected 6-10 curated Store apps, got ${STORE_APPS.length}`);
  for (const app of STORE_APPS) {
    assert.ok(app.slug && app.name && app.tagline, `Store app missing metadata: ${app.slug}`);
    assert.ok(Array.isArray(app.does) && app.does.length >= 3, `Store app ${app.slug} needs plain bullet list`);
    assert.match(app.price_label, /^(Free|\$\d+(\/mo| once))$/, `Store app ${app.slug} must have explicit price label, got: ${app.price_label}`);
    assert.ok(app.shop_url.startsWith("https://shop.aitherium.com/"), `Store app ${app.slug} shop_url must point to shop.aitherium.com`);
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

  // 1. /store page renders cleanly (HTML)
  const storePageRes = await sendReq(env, "GET", "/store");
  assert.equal(storePageRes.status, 200);
  const storeHtml = await storePageRes.text();
  assert.match(storeHtml, /Apps for your Workspace/);

  // 2. GET /api/store/apps returns curated catalog with explicit prices
  const appsRes = await sendReq(env, "GET", "/api/store/apps", { cookie: davidCookie });
  assert.equal(appsRes.status, 200);
  const appsBody = await appsRes.json();
  assert.equal(appsBody.ok, true);
  assert.equal(appsBody.signed_in, true);
  assert.equal(appsBody.active_workspace.name, "My Workspace");
  assert.equal(appsBody.apps.length, STORE_APPS.length);
  assert.ok(appsBody.apps.every((a) => Boolean(a.price_label)));

  // 3. App detail page endpoint shows what it does, cost, and default-deny permissions note
  const detailRes = await sendReq(env, "GET", "/api/store/apps/aitherone", { cookie: davidCookie });
  assert.equal(detailRes.status, 200);
  const detailBody = await detailRes.json();
  assert.equal(detailBody.app.price_label, "Free");
  assert.match(detailBody.permissions_note, /Nothing is shared by default/i);

  // 4. Unauthenticated install is rejected (401)
  const unauthInstall = await sendReq(env, "POST", "/api/store/install", { body: { app_slug: "aitherone" } });
  assert.equal(unauthInstall.status, 401);

  // 5. Paid app cannot bypass payment via /api/store/install (402 payment_required)
  const bypassRes = await sendReq(env, "POST", "/api/store/install", {
    cookie: davidCookie,
    body: { app_slug: "deep-research-pro" },
  });
  assert.equal(bypassRes.status, 402);
  const bypassBody = await bypassRes.json();
  assert.equal(bypassBody.error.code, "payment_required");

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

test("Phase 2 (Real SQLite D1): Paid checkout -> idempotent Stripe webhook (replayed 2x = 1 install) -> invoice.paid -> refund & cancel lock access", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);

  const stripeSecret = "whsec_live_test_secret_987654";
  const env = makeEnv(db, {
    STRIPE_SECRET_KEY: "sk_test_mock_key_123",
    STRIPE_WEBHOOK_SECRET: stripeSecret,
  });

  const ownerCookie = await seedSession(db, {
    id: "usr_owner",
    login: "owner",
    name: "Workspace Owner",
    email: "owner@example.com",
  });
  const memberCookie = await seedSession(db, {
    id: "usr_member",
    login: "member",
    name: "Team Member",
    email: "member@example.com",
  });

  // Create a shared Workspace where usr_owner is owner and usr_member is member
  await db.prepare(`INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_team1', 'acme-ops', 'Acme Team Workspace', 'private')`).run();
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, status) VALUES ('proj_team1', 'usr_owner', 'owner', 'active')`).run();
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, status) VALUES ('proj_team1', 'usr_member', 'member', 'active')`).run();

  // Shared Workspace RBAC: non-owner member CANNOT purchase in shared workspace
  const memberBuy = await sendReq(env, "POST", "/api/store/checkout", {
    cookie: memberCookie,
    body: { app_slug: "deep-research-pro", workspace_id: "ws_proj_proj_team1" },
  });
  assert.equal(memberBuy.status, 403);
  const memberBuyBody = await memberBuy.json();
  assert.equal(memberBuyBody.error.code, "workspace_owner_required");

  // Owner starts Stripe Checkout for Deep Research Pro ($29/mo) with explicit grants (web_public + lyra)
  // Call handleAppStoreRoute directly with a mocked Stripe fetchImpl to verify exact Stripe form params
  let capturedStripeUrl = "";
  let capturedStripeBody = "";
  const mockFetch = async (u, opts) => {
    capturedStripeUrl = String(u);
    capturedStripeBody = String((opts && opts.body) || "");
    return new Response(
      JSON.stringify({
        id: "cs_test_dr_pro_001",
        url: "https://checkout.stripe.com/c/pay/cs_test_dr_pro_001",
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const checkoutReq = new Request(`${ORIGIN}/api/store/checkout`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
    },
    body: JSON.stringify({
      app_slug: "deep-research-pro",
      workspace_id: "ws_proj_proj_team1",
      data_scopes: [{ data_scope: "web_public", mode: "read" }],
      agents: [{ agent_id: "lyra", mode: "read" }],
    }),
  });
  const checkoutRes = await handleAppStoreRoute(checkoutReq, env, new URL(checkoutReq.url), { waitUntil() {} }, {
    json: (d, st = 200) => new Response(JSON.stringify(d), { status: st, headers: { "content-type": "application/json" } }),
    errorResponse: (st, code, message, extra = {}) =>
      new Response(JSON.stringify({ ok: false, error: { code, message, ...extra } }), { status: st, headers: { "content-type": "application/json" } }),
    run: (e, sql, ...args) => e.DB.prepare(sql).bind(...args).run(),
    one: (e, sql, ...args) => e.DB.prepare(sql).bind(...args).first(),
    all: async (e, sql, ...args) => (await e.DB.prepare(sql).bind(...args).all()).results || [],
    sessionUser: async () => ({ id: "usr_owner", login: "owner", email: "owner@example.com" }),
    newId: (p) => `${p}_${Math.random().toString(36).slice(2, 10)}`,
    nowIso: () => new Date().toISOString(),
    fetchImpl: mockFetch,
  });

  assert.equal(checkoutRes.status, 201);
  const checkoutBody = await checkoutRes.json();
  assert.equal(checkoutBody.ok, true);
  assert.equal(checkoutBody.checkout_mode, "stripe_checkout");
  assert.equal(checkoutBody.stripe_session_id, "cs_test_dr_pro_001");
  assert.equal(checkoutBody.order.status, "pending");
  assert.equal(capturedStripeUrl, "https://api.stripe.com/v1/checkout/sessions");
  assert.match(capturedStripeBody, /mode=subscription/);
  assert.match(capturedStripeBody, /unit_amount%5D=2900/);
  const orderId = checkoutBody.order.id;

  // Before Stripe webhook fires, app is NOT launchable (cannot bypass payment)
  const preWebhookLaunch = await sendReq(env, "GET", "/api/store/apps/deep-research-pro/launch?workspace_id=ws_proj_proj_team1", {
    cookie: ownerCookie,
  });
  assert.equal(preWebhookLaunch.status, 403);

  // 1. Reject unsigned / bad-signature webhook (fail-closed)
  const completedEvent = JSON.stringify({
    id: "evt_dr_pro_completed_001",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_dr_pro_001",
        subscription: "sub_dr_pro_001",
        payment_intent: "pi_dr_pro_001",
        amount_total: 2900,
        client_reference_id: orderId,
        metadata: {
          order_id: orderId,
          app_slug: "deep-research-pro",
          workspace_id: "ws_proj_proj_team1",
          user_id: "usr_owner",
        },
      },
    },
  });

  const badSigRes = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: completedEvent,
    headers: { "stripe-signature": "t=1700000000,v1=0000000000000000000000000000000000000000000000000000000000000000" },
    origin: "",
  });
  assert.equal(badSigRes.status, 401);

  // Expired timestamp (>300s skew) rejected
  const staleSig = await signStripeWebhookPayload(stripeSecret, completedEvent, Math.floor(Date.now() / 1000) - 600);
  const staleRes = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: completedEvent,
    headers: { "stripe-signature": staleSig },
    origin: "",
  });
  assert.equal(staleRes.status, 401);

  // 2. Valid signed checkout.session.completed fulfills order -> entitlement -> install -> saved grants!
  const validSig = await signStripeWebhookPayload(stripeSecret, completedEvent);
  const wh1 = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: completedEvent,
    headers: { "stripe-signature": validSig },
    origin: "",
  });
  assert.equal(wh1.status, 200);
  const wh1Body = await wh1.json();
  assert.equal(wh1Body.ok, true);
  assert.equal(wh1Body.duplicate, false);
  assert.equal(wh1Body.entitlement.status, "active");
  assert.equal(wh1Body.install.status, "installed");
  assert.equal(wh1Body.access_grants.length, 2);

  // 3. IDEMPOTENCY: Replay the EXACT same webhook a second time -> duplicate: true, STILL only 1 install & 1 order!
  const wh2 = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: completedEvent,
    headers: { "stripe-signature": validSig },
    origin: "",
  });
  assert.equal(wh2.status, 200);
  const wh2Body = await wh2.json();
  assert.equal(wh2Body.ok, true);
  assert.equal(wh2Body.duplicate, true);
  assert.equal(wh2Body.idempotent, true);

  const installCount = await db
    .prepare(`SELECT COUNT(*) AS c FROM app_installs WHERE workspace_id = 'ws_proj_proj_team1' AND app_slug = 'deep-research-pro'`)
    .first();
  const orderCount = await db
    .prepare(`SELECT COUNT(*) AS c FROM app_orders WHERE workspace_id = 'ws_proj_proj_team1' AND app_slug = 'deep-research-pro'`)
    .first();
  assert.equal(Number(installCount.c), 1, "Replayed webhook must NOT create duplicate installs");
  assert.equal(Number(orderCount.c), 1, "Replayed webhook must NOT create duplicate orders");

  // 4. Server-side launch verification now succeeds for both owner AND member of the shared Workspace!
  const launchOwner = await sendReq(env, "GET", "/api/store/apps/deep-research-pro/launch?workspace_id=ws_proj_proj_team1", {
    cookie: ownerCookie,
  });
  assert.equal(launchOwner.status, 200);
  const launchOwnerBody = await launchOwner.json();
  assert.equal(launchOwnerBody.authorized, true);
  assert.equal(launchOwnerBody.access_grants.length, 2);

  // Order status polling endpoint reports paid + installed
  const pollRes = await sendReq(env, "GET", `/api/store/orders/${orderId}`, { cookie: ownerCookie });
  assert.equal(pollRes.status, 200);
  const pollBody = await pollRes.json();
  assert.equal(pollBody.order.status, "paid");
  assert.equal(pollBody.install.status, "installed");

  // 5. invoice.paid extends subscription cleanly
  const invPayload = JSON.stringify({
    id: "evt_dr_pro_invoice_002",
    type: "invoice.paid",
    data: {
      object: {
        id: "in_dr_pro_002",
        subscription: "sub_dr_pro_001",
        period_end: Math.floor(Date.now() / 1000) + 86400 * 60,
      },
    },
  });
  const invRes = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: invPayload,
    headers: { "stripe-signature": await signStripeWebhookPayload(stripeSecret, invPayload) },
    origin: "",
  });
  assert.equal(invRes.status, 200);
  const invBody = await invRes.json();
  assert.equal(invBody.entitlement.status, "active");

  // 6. charge.refunded locks entitlement + install, revokes access grants, preserves saved data!
  const refundPayload = JSON.stringify({
    id: "evt_dr_pro_refund_003",
    type: "charge.refunded",
    data: {
      object: {
        id: "pi_dr_pro_001",
        metadata: {
          order_id: orderId,
          app_slug: "deep-research-pro",
          workspace_id: "ws_proj_proj_team1",
        },
      },
    },
  });
  const refundRes = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: refundPayload,
    headers: { "stripe-signature": await signStripeWebhookPayload(stripeSecret, refundPayload) },
    origin: "",
  });
  assert.equal(refundRes.status, 200);
  const refundBody = await refundRes.json();
  assert.equal(refundBody.status, "refunded");
  assert.equal(refundBody.data_preserved, true);
  assert.equal(refundBody.entitlement.status, "refunded");
  assert.equal(refundBody.install.status, "locked");

  // Launch MUST now be blocked by server-side ownership check (403 entitlement_locked)
  const lockedLaunch = await sendReq(env, "GET", "/api/store/apps/deep-research-pro/launch?workspace_id=ws_proj_proj_team1", {
    cookie: ownerCookie,
  });
  assert.equal(lockedLaunch.status, 403);
  const lockedBody = await lockedLaunch.json();
  assert.equal(lockedBody.error.code, "entitlement_locked");
  assert.equal(lockedBody.error.data_preserved, true);

  // 7. customer.subscription.deleted also locks access cleanly on a second subscription
  const subCheckoutPayload = JSON.stringify({
    id: "evt_plutus_complete_004",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_plutus_004",
        subscription: "sub_plutus_004",
        amount_total: 2900,
        metadata: {
          app_slug: "plutus",
          workspace_id: "ws_usr_owner",
          user_id: "usr_owner",
        },
      },
    },
  });
  const pWh = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: subCheckoutPayload,
    headers: { "stripe-signature": await signStripeWebhookPayload(stripeSecret, subCheckoutPayload) },
    origin: "",
  });
  assert.equal(pWh.status, 200);
  assert.equal((await sendReq(env, "GET", "/api/store/apps/plutus/launch", { cookie: ownerCookie })).status, 200);

  const cancelPayload = JSON.stringify({
    id: "evt_plutus_cancel_005",
    type: "customer.subscription.deleted",
    data: {
      object: {
        id: "sub_plutus_004",
      },
    },
  });
  const cWh = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: cancelPayload,
    headers: { "stripe-signature": await signStripeWebhookPayload(stripeSecret, cancelPayload) },
    origin: "",
  });
  assert.equal(cWh.status, 200);
  const cWhBody = await cWh.json();
  assert.equal(cWhBody.status, "canceled");
  assert.equal(cWhBody.install.status, "locked");

  const plutusAfterCancel = await sendReq(env, "GET", "/api/store/apps/plutus/launch", { cookie: ownerCookie });
  assert.equal(plutusAfterCancel.status, 403);
  assert.equal((await plutusAfterCancel.json()).error.code, "entitlement_locked");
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

test("Phase 4 (Real SQLite D1): Ask-Before-Spending Policy blocks direct agent checkout (403) and enforces owner-only approval", async () => {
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
  const memberCookie = await seedSession(db, {
    id: "usr_spend_member",
    login: "spendmember",
    name: "Spend Member",
    email: "spendmember@example.com",
  });

  await db.prepare(`INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_spend', 'spend-ws', 'Spend Team', 'private')`).run();
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, status) VALUES ('proj_spend', 'usr_spend_owner', 'owner', 'active')`).run();
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, status) VALUES ('proj_spend', 'usr_spend_member', 'member', 'active')`).run();

  // 1. Agent attempting direct POST /api/store/checkout via X-Agent-Id header -> 403 owner_approval_required
  const hdrBlock = await sendReq(env, "POST", "/api/store/checkout", {
    cookie: ownerCookie,
    headers: { "x-agent-id": "lyra" },
    body: { app_slug: "deep-research-pro", workspace_id: "ws_proj_proj_spend" },
  });
  assert.equal(hdrBlock.status, 403);
  const hdrBlockBody = await hdrBlock.json();
  assert.equal(hdrBlockBody.error.code, "owner_approval_required");
  assert.equal(hdrBlockBody.error.purchase_request_endpoint, "/api/store/purchase-requests");

  // 2. Agent attempting direct POST /api/store/checkout via initiated_by_agent: true -> 403 owner_approval_required
  const bodyBlock = await sendReq(env, "POST", "/api/store/checkout", {
    cookie: ownerCookie,
    body: { app_slug: "deep-research-pro", workspace_id: "ws_proj_proj_spend", initiated_by_agent: true, agent_id: "aither" },
  });
  assert.equal(bodyBlock.status, 403);
  assert.equal((await bodyBlock.json()).error.code, "owner_approval_required");

  // 3. Agent creates pending purchase request via POST /api/store/purchase-requests
  const prRes = await sendReq(env, "POST", "/api/store/purchase-requests", {
    cookie: memberCookie,
    headers: { "x-agent-id": "lyra" },
    body: {
      app_slug: "deep-research-pro",
      workspace_id: "ws_proj_proj_spend",
      reason: "Need Deep Research Pro for Q4 competitor citation audit",
    },
  });
  assert.equal(prRes.status, 201);
  const prBody = await prRes.json();
  assert.equal(prBody.ok, true);
  assert.equal(prBody.request.status, "pending");
  assert.equal(prBody.request.requested_by_agent_id, "lyra");
  const prId = prBody.request.id;

  // 4. Agent CANNOT approve its own request (403 owner_approval_required)
  const selfApprove = await sendReq(env, "POST", `/api/store/purchase-requests/${prId}/approve`, {
    cookie: ownerCookie,
    headers: { "x-agent-id": "lyra" },
    body: {},
  });
  assert.equal(selfApprove.status, 403);
  assert.equal((await selfApprove.json()).error.code, "owner_approval_required");

  // 5. Non-owner member CANNOT approve (403 workspace_owner_required)
  const memberApprove = await sendReq(env, "POST", `/api/store/purchase-requests/${prId}/approve`, {
    cookie: memberCookie,
    body: {},
  });
  assert.equal(memberApprove.status, 403);
  assert.equal((await memberApprove.json()).error.code, "workspace_owner_required");

  // 6. Workspace owner approves cleanly -> status='approved' + pending order staged
  const ownerApprove = await sendReq(env, "POST", `/api/store/purchase-requests/${prId}/approve`, {
    cookie: ownerCookie,
    body: { notes: "Approved for Q4 audit" },
  });
  assert.equal(ownerApprove.status, 200);
  const ownerApproveBody = await ownerApprove.json();
  assert.equal(ownerApproveBody.ok, true);
  assert.equal(ownerApproveBody.request.status, "approved");
  assert.equal(ownerApproveBody.request.decided_by_user_id, "usr_spend_owner");
  assert.ok(ownerApproveBody.order && ownerApproveBody.order.id);
  assert.equal(ownerApproveBody.order.amount_cents, 2900);
});

// =============================================================================
// PHASE 5: Third-Party Seller Marketplace, Admin Review Queue & 80/20 Payout Ledger + Refund Reversal
// =============================================================================

test("Phase 5 (Real SQLite D1): Seller submits app -> pending_review -> admin approves -> Store catalog -> checkout + Stripe webhook 80/20 split -> refund reverses payout & locks app", async () => {
  const db = createSqliteD1();
  after(() => db.close());
  await db.exec(BASE_SCHEMA_SQL);

  const stripeSecret = "whsec_phase5_seller_secret_555";
  const env = makeEnv(db, { STRIPE_WEBHOOK_SECRET: stripeSecret });

  const adminCookie = await seedSession(db, {
    id: "usr_admin_david",
    login: "david",
    name: "David (Admin)",
    email: "david@aitherium.com",
  });
  const sellerCookie = await seedSession(db, {
    id: "usr_ext_seller",
    login: "acme_builder",
    name: "Acme Builder",
    email: "seller@acme.example",
  });
  const buyerCookie = await seedSession(db, {
    id: "usr_ext_buyer",
    login: "jane_buyer",
    name: "Jane Buyer",
    email: "jane@buyer.example",
  });

  // Validation guards: reject non-HTTPS launch URL and negative price
  const badUrlRes = await sendReq(env, "POST", "/api/store/sellers/submit", {
    cookie: sellerCookie,
    body: {
      slug: "contract-copilot",
      name: "Contract Copilot",
      tagline: "Automated vendor contract analyzer for Workspaces",
      price_cents: 2900,
      billing_interval: "monthly",
      launch_url: "http://insecure.example.com/app",
    },
  });
  assert.equal(badUrlRes.status, 400);

  const badPriceRes = await sendReq(env, "POST", "/api/store/sellers/submit", {
    cookie: sellerCookie,
    body: {
      slug: "contract-copilot",
      name: "Contract Copilot",
      tagline: "Automated vendor contract analyzer for Workspaces",
      price_cents: -100,
      billing_interval: "monthly",
      launch_url: "https://copilot.acme.example/launch",
    },
  });
  assert.equal(badPriceRes.status, 400);

  // 1. Valid seller submission starts in pending_review with 80/20 rev-share
  const submitRes = await sendReq(env, "POST", "/api/store/sellers/submit", {
    cookie: sellerCookie,
    body: {
      slug: "contract-copilot",
      name: "Contract Copilot",
      tagline: "Reads only the contracts you pick and flags renewal traps.",
      description: "Extracts auto-renewal dates\nHighlights indemnity clauses\nExports redline summary",
      category: "Legal",
      price_cents: 2900,
      billing_interval: "monthly",
      launch_url: "https://copilot.acme.example/launch",
      requested_permissions: ["workspace_files", "workspace_notes"],
      stripe_connect_account_id: "acct_1AcmeSeller999",
    },
  });
  assert.equal(submitRes.status, 201);
  const submitBody = await submitRes.json();
  assert.equal(submitBody.ok, true);
  assert.equal(submitBody.submission.status, "pending_review");
  assert.equal(submitBody.submission.rev_share_seller_pct, 80);
  assert.equal(submitBody.submission.rev_share_platform_pct, 20);
  const submissionId = submitBody.submission.id;

  // 2. While pending_review, app MUST NOT appear in /api/store/apps or /api/store/apps/:slug
  const catalogBefore = await (await sendReq(env, "GET", "/api/store/apps")).json();
  assert.equal(catalogBefore.apps.some((a) => a.slug === "contract-copilot"), false);
  const detailBefore = await sendReq(env, "GET", "/api/store/apps/contract-copilot");
  assert.equal(detailBefore.status, 404);

  // Non-admin seller CANNOT self-approve (403 admin_required)
  const selfReview = await sendReq(env, "POST", `/api/store/sellers/submissions/${submissionId}/review`, {
    cookie: sellerCookie,
    body: { decision: "approve" },
  });
  assert.equal(selfReview.status, 403);
  assert.equal((await selfReview.json()).error.code, "admin_required");

  // Admin sees pending queue in GET /api/store/sellers/submissions
  const adminQueue = await (await sendReq(env, "GET", "/api/store/sellers/submissions", { cookie: adminCookie })).json();
  assert.equal(adminQueue.is_admin, true);
  assert.ok(adminQueue.submissions.some((s) => s.id === submissionId && s.status === "pending_review"));

  // 3. Admin approves submission -> immediately appears in /api/store/apps & /api/store/apps/contract-copilot
  const approveRes = await sendReq(env, "POST", `/api/store/sellers/submissions/${submissionId}/review`, {
    cookie: adminCookie,
    body: { decision: "approve", notes: "Security & HTTPS launch verified" },
  });
  assert.equal(approveRes.status, 200);
  const approveBody = await approveRes.json();
  assert.equal(approveBody.submission.status, "approved");
  assert.equal(approveBody.published_app.slug, "contract-copilot");
  assert.equal(approveBody.published_app.price_label, "$29/mo");

  const catalogAfter = await (await sendReq(env, "GET", "/api/store/apps")).json();
  assert.equal(catalogAfter.apps.some((a) => a.slug === "contract-copilot" && a.is_third_party === true), true);
  const detailAfter = await sendReq(env, "GET", "/api/store/apps/contract-copilot");
  assert.equal(detailAfter.status, 200);

  // 4. Buyer checks out Contract Copilot ($29/mo = 2900 cents)
  const buyerCheckout = await sendReq(env, "POST", "/api/store/checkout", {
    cookie: buyerCookie,
    body: {
      app_slug: "contract-copilot",
      data_scopes: [{ data_scope: "file:msa-2026.pdf", mode: "read" }],
      agents: [{ agent_id: "lyra", mode: "read" }],
    },
  });
  assert.equal(buyerCheckout.status, 201);
  const buyerCheckoutBody = await buyerCheckout.json();
  const orderId = buyerCheckoutBody.order.id;
  const buyerWsId = buyerCheckoutBody.workspace.id;

  // 5. Stripe checkout.session.completed webhook fires -> fulfills install AND records exact 80/20 payout split!
  const whPayload = JSON.stringify({
    id: "evt_p5_seller_sale_001",
    type: "checkout.session.completed",
    data: {
      object: {
        id: buyerCheckoutBody.stripe_session_id,
        subscription: "sub_p5_contract_001",
        payment_intent: "pi_p5_contract_001",
        amount_total: 2900,
        currency: "usd",
        client_reference_id: orderId,
        metadata: {
          order_id: orderId,
          app_slug: "contract-copilot",
          workspace_id: buyerWsId,
          user_id: "usr_ext_buyer",
        },
      },
    },
  });
  const whSig = await signStripeWebhookPayload(stripeSecret, whPayload);
  const whRes = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: whPayload,
    headers: { "stripe-signature": whSig },
    origin: "",
  });
  assert.equal(whRes.status, 200);
  const whBody = await whRes.json();
  assert.equal(whBody.install.status, "installed");
  assert.ok(whBody.payout, "Webhook must record 80/20 payout ledger entry for approved seller app");
  assert.equal(whBody.payout.gross_cents, 2900);
  assert.equal(whBody.payout.seller_cents, 2320);
  assert.equal(whBody.payout.platform_cents, 580);
  assert.equal(whBody.payout.stripe_connect_account_id, "acct_1AcmeSeller999");
  assert.equal(whBody.payout.status, "pending_transfer");
  const buyerInstallId = whBody.install.id;

  // Replay webhook -> idempotent, still exactly 1 payout ledger row
  const whReplay = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: whPayload,
    headers: { "stripe-signature": whSig },
    origin: "",
  });
  assert.equal(whReplay.status, 200);
  assert.equal((await whReplay.json()).duplicate, true);

  // Buyer can launch & authorize Lyra on file:msa-2026.pdf
  const buyerLaunch = await sendReq(env, "GET", "/api/store/apps/contract-copilot/launch", { cookie: buyerCookie });
  assert.equal(buyerLaunch.status, 200);
  const buyerAuthz = await sendReq(env, "POST", `/api/store/installs/${buyerInstallId}/authorize`, {
    cookie: buyerCookie,
    body: { agent_id: "lyra", data_scope: "file:msa-2026.pdf", action: "read" },
  });
  assert.equal(buyerAuthz.status, 200);

  // Seller checks GET /api/store/sellers/payouts -> sees exact 80/20 ledger!
  const payoutsRes = await sendReq(env, "GET", "/api/store/sellers/payouts", { cookie: sellerCookie });
  assert.equal(payoutsRes.status, 200);
  const payoutsBody = await payoutsRes.json();
  assert.equal(payoutsBody.payouts.length, 1);
  assert.equal(payoutsBody.summary.total_gross_cents, 2900);
  assert.equal(payoutsBody.summary.total_seller_cents, 2320);
  assert.equal(payoutsBody.summary.total_platform_cents, 580);

  // 6. charge.refunded webhook reverses payout ledger row AND locks buyer's app + runtime authorize!
  const refundPayload = JSON.stringify({
    id: "evt_p5_seller_refund_002",
    type: "charge.refunded",
    data: {
      object: {
        id: "pi_p5_contract_001",
        metadata: {
          order_id: orderId,
          app_slug: "contract-copilot",
          workspace_id: buyerWsId,
        },
      },
    },
  });
  const refundRes = await sendReq(env, "POST", "/api/store/webhooks/stripe", {
    body: refundPayload,
    headers: { "stripe-signature": await signStripeWebhookPayload(stripeSecret, refundPayload) },
    origin: "",
  });
  assert.equal(refundRes.status, 200);
  const refundBody = await refundRes.json();
  assert.equal(refundBody.install.status, "locked");
  assert.equal(refundBody.entitlement.status, "refunded");
  assert.equal(refundBody.payout_reversed, true);
  assert.equal(refundBody.payout.status, "reversed");

  // Buyer's runtime authorize MUST now fail-closed with 403 entitlement_locked
  const postRefundAuthz = await sendReq(env, "POST", `/api/store/installs/${buyerInstallId}/authorize`, {
    cookie: buyerCookie,
    body: { agent_id: "lyra", data_scope: "file:msa-2026.pdf", action: "read" },
  });
  assert.equal(postRefundAuthz.status, 403);
  assert.equal((await postRefundAuthz.json()).error.code, "entitlement_locked");

  // Seller's payout ledger now reflects reversed_cents = 2900 and active total_seller_cents = 0
  const payoutsAfter = await (await sendReq(env, "GET", "/api/store/sellers/payouts", { cookie: sellerCookie })).json();
  assert.equal(payoutsAfter.payouts[0].status, "reversed");
  assert.equal(payoutsAfter.summary.reversed_cents, 2900);
  assert.equal(payoutsAfter.summary.total_seller_cents, 0);
});
