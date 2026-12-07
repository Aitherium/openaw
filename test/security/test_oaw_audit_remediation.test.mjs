// Comprehensive security regression suite for OAW-M2 audit remediations
// Covers: OAW-P0-01..03, OAW-P1-01..11, OAW-P2-01..08, OAW-P3-01
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { openSqliteD1, runMigrations } from "../../src/local/d1-sqlite.js";
import worker, { ensureDiscordTables, handleAppSandbox, injectOpenawSdk } from "../../src/worker.js";
import { renderOgPermalink } from "../../src/social/social-api.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ORIGIN = "https://openaw.example.org";
const CTX = { waitUntil() {} };

function sha256Hex(s) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function allowAllRateLimit() {
  return { async limit() { return { success: true }; } };
}

async function setupEnv(overrides = {}) {
  const db = openSqliteD1(":memory:");
  await runMigrations(db, path.join(REPO_ROOT, "migrations"));
  const now = new Date().toISOString();

  await db.batch([
    db.prepare(
      "INSERT INTO users (id, github_id, login, email, name, auth_provider, created_at) VALUES (?,?,?,?,?,?,?)"
    ).bind("u_lead", 1001, "alice", "alice@example.org", "Alice Lead", "github", now),
    db.prepare(
      "INSERT INTO users (id, github_id, login, email, name, auth_provider, created_at) VALUES (?,?,?,?,?,?,?)"
    ).bind("u_member", 1002, "bob", "bob@example.org", "Bob Member", "github", now),
    db.prepare(
      "INSERT INTO users (id, github_id, login, email, name, auth_provider, created_at) VALUES (?,?,?,?,?,?,?)"
    ).bind("u_outsider", 1003, "carol", "carol@example.org", "Carol Outsider", "github", now),
    db.prepare(
      "INSERT INTO users (id, github_id, login, email, name, auth_provider, created_at) VALUES (?,?,?,?,?,?,?)"
    ).bind("u_david", 1004, "david", "david@example.org", "David User", "github", now),
    db.prepare(
      "INSERT INTO users (id, github_id, login, email, name, auth_provider, created_at, banned_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind("u_banned", 1005, "mallory", "mallory@example.org", "Mallory Banned", "github", now, now),

    db.prepare(
      "INSERT INTO projects (id, slug, name, description, visibility, join_policy, is_hub, repo_full_name) VALUES (?,?,?,?,?,?,?,?)"
    ).bind("p_hub", "openaw", "openAW", "Hub", "public", "open", 1, "Aitherium/openaw"),
    db.prepare(
      "INSERT INTO projects (id, slug, name, description, visibility, join_policy, is_hub, repo_full_name) VALUES (?,?,?,?,?,?,?,?)"
    ).bind("p_priv", "vault-ops", "Vault Ops", "Private", "private", "invite", 0, "Aitherium/private-ops"),

    db.prepare("INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?,?,?,?,?,?)")
      .bind("ch_hub_gen", "p_hub", "general", "General", "text", 1),
    db.prepare("INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?,?,?,?,?,?)")
      .bind("ch_priv_gen", "p_priv", "general", "General", "text", 1),

    db.prepare("INSERT INTO threads (id, project_id, channel_id, author_id, kind, title, body, created_at) VALUES (?,?,?,?,?,?,?,?)")
      .bind("th_priv_1", "p_priv", "ch_priv_gen", "u_lead", "post", "Secret Thread", "Confidential", now),

    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_hub", "u_lead", "owner"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_hub", "u_member", "member"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_priv", "u_lead", "owner"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_hub", "u_banned", "member"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role, banned_at) VALUES (?,?,?,?)").bind("p_priv", "u_member", "member", now),

    db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
      .bind(sha256Hex("sess_lead"), "u_lead", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
      .bind(sha256Hex("sess_member"), "u_member", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
      .bind(sha256Hex("sess_outsider"), "u_outsider", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
      .bind(sha256Hex("sess_david"), "u_david", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
      .bind(sha256Hex("sess_banned"), "u_banned", "2099-01-01T00:00:00.000Z"),

    db.prepare("INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)")
      .bind("tok_lead_rw", "u_lead", sha256Hex("oaw_pat_lead_rw_1234567890abcdef"), "lead-rw", "read write", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)")
      .bind("tok_lead_ro", "u_lead", sha256Hex("oaw_pat_lead_ro_1234567890abcdef"), "lead-ro", "read", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)")
      .bind("tok_member_rw", "u_member", sha256Hex("oaw_pat_member_rw_1234567890abcd"), "mem-rw", "read write", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)")
      .bind("tok_outsider_rw", "u_outsider", sha256Hex("oaw_pat_outsider_rw_1234567890ab"), "out-rw", "read write", "2099-01-01T00:00:00.000Z"),
    db.prepare("INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)")
      .bind("tok_banned_rw", "u_banned", sha256Hex("oaw_pat_banned_rw_1234567890abcd"), "ban-rw", "read write", "2099-01-01T00:00:00.000Z"),
  ]);

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    API_ORIGIN: "https://api.aitherium.com",
    TOKEN_ENCRYPTION_KEY: "test-audit-token-encryption-key-2026",
    RL_WRITE: allowAllRateLimit(),
    RL_AUTH: allowAllRateLimit(),
    RL_MCP: allowAllRateLimit(),
    ASSETS: { async fetch() { return new Response("ok", { status: 200 }); } },
    ...overrides,
  };
  return { db, env };
}

function callWorker(env, method, p, { cookie, bearer, csrf = true, origin = ORIGIN, body, headers: extra = {} } = {}) {
  const h = new Headers(extra);
  if (cookie) h.set("cookie", `__Host-oaw_s=${cookie}`);
  if (bearer) h.set("authorization", `Bearer ${bearer}`);
  if (origin !== null) h.set("origin", origin);
  if (csrf) h.set("x-openaw-csrf", "1");
  let payload;
  if (body !== undefined) {
    if (typeof body === "string") payload = body;
    else {
      h.set("content-type", "application/json");
      payload = JSON.stringify(body);
    }
  }
  return worker.fetch(new Request(`${ORIGIN}${p}`, { method, headers: h, body: payload }), env, CTX);
}

async function callMcp(env, toolName, args = {}, opts = {}) {
  const res = await callWorker(env, "POST", "/mcp", {
    ...opts,
    csrf: false,
    origin: null,
    body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: toolName, arguments: args } },
  });
  return res;
}

test("OAW-P0-01: awflow/run & MCP awflow_execute enforce auth, CSRF, ban, scope, roles, and project thread isolation", async () => {
  const { db, env } = await setupEnv();
  try {
    // 1. Unauthenticated -> 401
    const rUnauth = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      origin: null, csrf: false, body: { workflow: "review_pr" },
    });
    assert.equal(rUnauth.status, 401);

    // 2. Cookie mutation without CSRF -> 403
    const rNoCsrf = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      cookie: "sess_lead", csrf: false, body: { workflow: "review_pr" },
    });
    assert.equal(rNoCsrf.status, 403);

    // 3. Cross-origin cookie mutation -> 403
    const rBadOrig = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      cookie: "sess_lead", origin: "https://evil.example", body: { workflow: "review_pr" },
    });
    assert.equal(rBadOrig.status, 403);

    // 4. Banned user -> 403
    const rBan = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      cookie: "sess_banned", body: { workflow: "review_pr" },
    });
    assert.equal(rBan.status, 403);

    // 5. Read-only PAT -> 403
    const rRo = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      bearer: "oaw_pat_lead_ro_1234567890abcdef", body: { workflow: "review_pr" },
    });
    assert.equal(rRo.status, 403);

    // 6. Regular member cannot dispatch_github_action (lead/owner only) -> 403
    const rMemberDisp = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      cookie: "sess_member", body: { workflow: "review_pr", dispatch_github_action: true },
    });
    assert.equal(rMemberDisp.status, 403);

    // 7. Non-member cannot post_to_channel -> 403
    const rOutPost = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      cookie: "sess_outsider", body: { workflow: "review_pr", post_to_channel: true },
    });
    assert.equal(rOutPost.status, 403);

    // 8. Cross-project thread_id injection rejected
    const rCrossThread = await callWorker(env, "POST", "/api/projects/openaw/awflow/run", {
      cookie: "sess_lead", body: { workflow: "review_pr", thread_id: "th_priv_1" },
    });
    assert.ok([400, 404].includes(rCrossThread.status), `Expected 400/404 for cross-project thread_id, got ${rCrossThread.status}`);

    // 9. MCP awflow_execute enforces write scope, ban, and lead role
    const mcpRo = await callMcp(env, "awflow_execute", { project_slug: "openaw", workflow: "review_pr" }, { bearer: "oaw_pat_lead_ro_1234567890abcdef" });
    const mcpRoJson = await mcpRo.json();
    assert.equal(mcpRoJson.result?.isError, true);

    const mcpBan = await callMcp(env, "awflow_execute", { project_slug: "openaw", workflow: "review_pr" }, { bearer: "oaw_pat_banned_rw_1234567890abcd" });
    assert.equal(mcpBan.status, 403);

    const mcpMemberDisp = await callMcp(
      env,
      "awflow_execute",
      { project_slug: "openaw", workflow: "review_pr", dispatch_github_action: true },
      { bearer: "oaw_pat_member_rw_1234567890abcd" },
    );
    const mcpMemberJson = await mcpMemberDisp.json();
    assert.equal(mcpMemberJson.result?.isError, true);
  } finally {
    db.close();
  }
});

test("OAW-P0-02: /api/one/* enforces handleApi CSRF, bans, project_privacy isolation, membership roles, and project-scoped doc updates", async () => {
  const { db, env } = await setupEnv();
  try {
    // Seed a doc in openaw and a secret doc in vault-ops
    const dLead = await callWorker(env, "POST", "/api/one/docs", {
      bearer: "oaw_pat_lead_rw_1234567890abcdef",
      body: { project: "vault-ops", title: "Secret Spec", content_md: "Private body" },
    });
    assert.equal(dLead.status, 201);
    const privDocId = (await dLead.json()).doc.id;

    // 1. Cookie write without CSRF -> 403
    assert.equal((await callWorker(env, "POST", "/api/one/notebooks", {
      cookie: "sess_lead", csrf: false, body: { project: "openaw", title: "CSRF" },
    })).status, 403);

    // 2. Banned user rejected on BOTH GET and POST
    assert.equal((await callWorker(env, "GET", "/api/one/status?project=openaw", { cookie: "sess_banned" })).status, 403);
    assert.equal((await callWorker(env, "POST", "/api/one/notebooks", {
      cookie: "sess_banned", body: { project: "openaw", title: "Ban" },
    })).status, 403);

    // 3. Read-only PAT rejected -> 403
    assert.equal((await callWorker(env, "POST", "/api/one/notebooks", {
      bearer: "oaw_pat_lead_ro_1234567890abcdef", body: { project: "openaw", title: "RO" },
    })).status, 403);

    // 4. Outsider cannot access private project -> 404
    assert.equal((await callWorker(env, "GET", "/api/one/status?project=vault-ops", { cookie: "sess_outsider" })).status, 404);

    // 5. Outsider cannot write to openaw -> 403
    assert.equal((await callWorker(env, "POST", "/api/one/notebooks", {
      cookie: "sess_outsider", body: { project: "openaw", title: "NoMember" },
    })).status, 403);

    // 6. Regular member cannot accept/reject proposals in own project -> 403
    const openDocRes = await callWorker(env, "POST", "/api/one/docs", {
      cookie: "sess_lead", body: { project: "openaw", title: "OpenAW Spec", content_md: "Public body" },
    });
    assert.equal(openDocRes.status, 201);
    const openDocId = (await openDocRes.json()).doc.id;
    const propRes = await callWorker(env, "POST", `/api/one/docs/${openDocId}/proposals`, {
      cookie: "sess_lead", body: { project: "openaw", summary: "Update spec", proposed_md: "V2" },
    });
    assert.equal(propRes.status, 201);
    const propId = (await propRes.json()).proposal.id;
    assert.equal((await callWorker(env, "POST", `/api/one/docs/${openDocId}/proposals/${propId}/accept`, {
      cookie: "sess_member", body: { project: "openaw" },
    })).status, 403);

    // Cross-project doc tampering: lead of openaw trying to update privDocId under ?project=openaw -> 404
    assert.equal((await callWorker(env, "PUT", `/api/one/docs/${privDocId}`, {
      cookie: "sess_lead", body: { project: "openaw", title: "Tampered", content_md: "x" },
    })).status, 404);

    // Client public/one.js sends CSRF header
    const oneJs = fs.readFileSync(path.join(REPO_ROOT, "public/one.js"), "utf8");
    assert.match(oneJs, /x-openaw-csrf/);
  } finally {
    db.close();
  }
});

test("OAW-P0-03: GitHub PATs fail closed without encryption secret, encrypt with v1 AES-GCM, and restrict PAT mutations to leads", async () => {
  // 1. Fail closed when TOKEN_ENCRYPTION_KEY & SESSION_SECRET are missing
  {
    const { db, env } = await setupEnv({ TOKEN_ENCRYPTION_KEY: "", SESSION_SECRET: "" });
    try {
      const res = await callWorker(env, "PUT", "/api/projects/openaw/github/token", {
        cookie: "sess_lead", body: { github_token: "ghp_secret_plaintext_1234567890" },
      });
      assert.equal(res.status, 503);
      const tbl = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_integrations'").first();
      if (tbl) {
        const row = await db.prepare("SELECT github_token FROM project_integrations WHERE project_id = 'p_hub'").first();
        assert.equal(row, null);
      }
    } finally {
      db.close();
    }
  }

  // 2. With key configured: stores v1:... ciphertext, never plaintext, and blocks regular member GH mutations
  {
    const { db, env } = await setupEnv();
    try {
      const secretPat = "ghp_TestSecretPat9876543210";
      const putRes = await callWorker(env, "PUT", "/api/projects/openaw/github/token", {
        cookie: "sess_lead", body: { github_token: secretPat },
      });
      assert.equal(putRes.status, 200);
      const row = await db.prepare("SELECT github_token FROM project_integrations WHERE project_id = 'p_hub'").first();
      assert.match(row.github_token, /^v1:[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      assert.equal(row.github_token.includes(secretPat), false);

      // Overview reports has_github_token without leaking raw PAT
      const stRes = await callWorker(env, "GET", "/api/projects/openaw/github/overview", { cookie: "sess_lead" });
      assert.equal(stRes.status, 200);
      const stJson = await stRes.json();
      assert.equal(stJson.integration?.has_github_token, true);
      assert.equal(JSON.stringify(stJson).includes(secretPat), false);

      // Member cannot trigger PAT-backed issue push or github/sync
      const memIss = await callWorker(env, "POST", "/api/projects/openaw/github/issues", {
        cookie: "sess_member", body: { kind: "issue", title: "Push", push_to_github: true },
      });
      assert.equal(memIss.status, 403);
      const memSync = await callWorker(env, "POST", "/api/projects/openaw/github/sync", {
        cookie: "sess_member", body: {},
      });
      assert.equal(memSync.status, 403);
    } finally {
      db.close();
    }
  }
});

test("OAW-P1-01: no hardcoded SITE_ADMIN_LOGINS; env.SITE_ADMIN_LOGINS drives isSiteAdmin", async () => {
  // Without SITE_ADMIN_LOGINS, 'david' is NOT site admin
  {
    const { db, env } = await setupEnv();
    try {
      const meRes = await callWorker(env, "GET", "/api/me", { cookie: "sess_david" });
      assert.equal(meRes.status, 200);
      const me = await meRes.json();
      assert.equal(me.user.is_site_admin, false);
      const appRes = await callWorker(env, "GET", "/api/partners/applications", { cookie: "sess_david" });
      assert.equal(appRes.status, 403);
    } finally {
      db.close();
    }
  }
  // With SITE_ADMIN_LOGINS='Alice', 'alice' IS site admin (case-insensitive) and 'david' is not
  {
    const { db, env } = await setupEnv({ SITE_ADMIN_LOGINS: "Alice" });
    try {
      const meLead = await (await callWorker(env, "GET", "/api/me", { cookie: "sess_lead" })).json();
      assert.equal(meLead.user.is_site_admin, true);
      const meDavid = await (await callWorker(env, "GET", "/api/me", { cookie: "sess_david" })).json();
      assert.equal(meDavid.user.is_site_admin, false);

      // Single-doc GET returns can_edit: true for non-member SITE_ADMIN_LOGINS admin (david) when listed, false otherwise
      const docCreate = await callWorker(env, "POST", "/api/projects/openaw/docs", {
        cookie: "sess_lead",
        body: { title: "Admin Flag Doc", slug: "admin-flag-doc", content_md: "Body" },
      });
      assert.equal(docCreate.status, 201);
      const nonAdminDoc = await (await callWorker(env, "GET", "/api/projects/openaw/docs/admin-flag-doc", { cookie: "sess_david" })).json();
      assert.equal(nonAdminDoc.can_edit, false);

      const adminEnv = { ...env, SITE_ADMIN_LOGINS: "David" };
      const adminDoc = await (await callWorker(adminEnv, "GET", "/api/projects/openaw/docs/admin-flag-doc", { cookie: "sess_david" })).json();
      assert.equal(adminDoc.can_edit, true);
    } finally {
      db.close();
    }
  }
});

test("OAW-P1-02: handleTaxdeskProxy blocks encoded traversal, backslashes, null bytes, and offline non-loopback", async () => {
  const { db, env } = await setupEnv();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  try {
    for (const bad of [
      "/api/taxdesk/..%2fadmin",
      "/api/taxdesk/%252e%252e/secret",
      "/api/taxdesk/a%5cb",
      "/api/taxdesk/%00",
      "/api/taxdesk/%ZZ",
    ]) {
      const res = await callWorker(env, "GET", bad);
      assert.equal(res.status, 400, `Expected 400 for ${bad}, got ${res.status}`);
    }
    const offEnv = { ...env, SELF_HOSTED_OFFLINE: "1", API_ORIGIN: "https://api.aitherium.com" };
    const offRes = await callWorker(offEnv, "GET", "/api/taxdesk/health");
    assert.equal(offRes.status, 503);
  } finally {
    globalThis.fetch = origFetch;
    db.close();
  }
});

test("OAW-P1-03: /auth/aitherium/start is POST-only, checks same-origin, attestation, and Turnstile when configured", async () => {
  const { db, env } = await setupEnv({ TURNSTILE_SECRET: "ts-secret" });
  try {
    const g = await callWorker(env, "GET", "/auth/aitherium/start", { origin: null, csrf: false });
    assert.equal(g.status, 405);
    assert.equal(g.headers.get("allow"), "POST");

    // Bad origin -> 403
    const badOrig = await callWorker(env, "POST", "/auth/aitherium/start", {
      origin: "https://evil.example", csrf: false,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "age18=yes&terms=yes",
    });
    assert.equal(badOrig.status, 403);

    // Missing attestation -> redirects back with attestation_required (never to idp)
    const noAttest = await callWorker(env, "POST", "/auth/aitherium/start", {
      csrf: false,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "age18=no&terms=yes",
    });
    assert.equal(noAttest.status, 303);
    assert.match(noAttest.headers.get("location") || "", /attestation_required/);

    // TURNSTILE_SECRET configured & missing token -> redirects back with bot_check_failed (never to idp)
    const noTurnstile = await callWorker(env, "POST", "/auth/aitherium/start", {
      csrf: false,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "age18=yes&terms=yes",
    });
    assert.equal(noTurnstile.status, 303);
    assert.match(noTurnstile.headers.get("location") || "", /bot_check_failed/);

    // UI files do not trigger GET /auth/aitherium/start
    const discordHtml = fs.readFileSync(path.join(REPO_ROOT, "public/discord.html"), "utf8");
    assert.equal(/<a[^>]+href=["']\/auth\/aitherium\/start/i.test(discordHtml), false);
    const appJs = fs.readFileSync(path.join(REPO_ROOT, "public/app.js"), "utf8");
    assert.equal(/href=["']\/auth\/aitherium\/start/i.test(appJs), false);
    assert.equal(/location\.href\s*=\s*["']\/auth\/aitherium\/start/i.test(appJs), false);
  } finally {
    db.close();
  }
});

test("OAW-P1-04: /app-sandbox.html and public/app.js RPC enforce origin/source, slug matching, escaping, and quotas", () => {
  const res = handleAppSandbox(new Request(`${ORIGIN}/app-sandbox.html`));
  assert.equal(res.status, 200);
  const appJs = fs.readFileSync(path.join(REPO_ROOT, "public/app.js"), "utf8");
  assert.match(appJs, /e\.origin !== "null" && e\.origin !== window\.location\.origin/);
  assert.match(appJs, /d\.slug !== app\.slug/);
  assert.match(appJs, /APP_RPC_MAX_KEYS = 64/);
  assert.match(appJs, /APP_RPC_FORBIDDEN_KEYS/);
});

test("OAW-P1-04b: handleAppSandbox escapes slug, uses parent origin target, and blocks $' replacement breakout", async () => {
  const res = handleAppSandbox(new Request(`${ORIGIN}/app-sandbox.html`));
  const html = await res.text();
  assert.match(html, /e\.source!==window\.parent/);
  assert.match(html, /e\.origin!==parentOrigin/);
  assert.equal(html.includes('postMessage({__openaw_sandbox_ready:1},"*")'), false);

  // Execute sandbox outer script in vm with $' payload in d.storage and verify injected <script> parses cleanly
  const outerMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(outerMatch, "Expected outer bootstrap script in /app-sandbox.html");
  let writtenHtml = "";
  let msgHandler = null;
  const fakeParent = { postMessage() {} };
  const sandboxCtx = {
    window: {
      parent: fakeParent,
      location: { origin: ORIGIN },
      addEventListener(ev, fn) {
        if (ev === "message") msgHandler = fn;
      },
    },
    document: {
      referrer: `${ORIGIN}/`,
      open() {},
      write(s) { writtenHtml += String(s); },
      close() {},
    },
    URL,
    Object,
    String,
    JSON,
  };
  sandboxCtx.window.window = sandboxCtx.window;
  vm.runInNewContext(outerMatch[1], sandboxCtx);
  assert.equal(typeof msgHandler, "function");

  msgHandler({
    source: fakeParent,
    origin: ORIGIN,
    data: {
      __openaw_render: 1,
      slug: "app1",
      html: '<html><head></head><body>";alert(1);//</script></body></html>',
      storage: { k: "$'" },
    },
  });

  const injectedMatch = writtenHtml.match(/<head><script>([\s\S]*?)<\/script>/);
  assert.ok(injectedMatch, "Expected injected boot <script> inside <head>");
  assert.doesNotThrow(() => new Function(injectedMatch[1]), "Injected sandbox script must parse without breakout");
  const bootCtx = { window: {}, Object, String, JSON };
  bootCtx.window.window = bootCtx.window;
  vm.runInNewContext(injectedMatch[1], bootCtx);
  assert.equal(bootCtx.window.__OPENAW_INIT_STORE__.k, "$'");

  // injectOpenawSdk must also resist $' / $` / $& replacement interpolation across head/closing-head/body paths
  for (const tpl of [
    '<html><head></head><body>";alert(1);//</script></body></html>',
    '<html></head><body>";alert(1);//</script></body></html>',
    '<html><body>";alert(1);//</script></body></html>',
  ]) {
    const sdkOut = injectOpenawSdk(tpl, { slug: "test", name: "$' $` $&", kind: "app" });
    const sdkMatch = sdkOut.match(/<script data-openaw-sdk="1">([\s\S]*?)<\/script>/);
    assert.ok(sdkMatch, "Expected injected SDK script");
    assert.doesNotThrow(() => new Function(sdkMatch[1]), "Injected SDK script must parse without breakout");
    assert.equal(sdkOut.includes('alert(1);//</script></body></html>"'), false);
  }
});

test("OAW-P1-05: Bearer JWT requires genuine JWKS signature verification, rejects alg:none, enforces scope claims, and rate-limits", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" });
  jwk.kid = "kid-audit-1";
  jwk.alg = "RS256";
  jwk.use = "sig";

  const { db, env } = await setupEnv({
    AITHERIUM_OIDC_ISSUER: "https://idp.aitherium.test/identity",
  });
  await db.prepare(
    "INSERT INTO users (id, github_id, login, email, name, auth_provider, aither_sub, created_at) VALUES (?,?,?,?,?,?,?,?)"
  ).bind("u_oidc", -999, "oidcuser", "oidc@example.org", "OIDC User", "aionyn", "sub-oidc-1", new Date().toISOString()).run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)")
    .bind("p_hub", "u_oidc", "member", new Date().toISOString()).run();

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u === "https://idp.aitherium.test/identity/.well-known/jwks.json") {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: "unexpected" }), { status: 401 });
  };

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    // 1. alg:none rejected -> /api/me returns null user, /api/me/profile returns 401
    const noneJwt = `${b64url(JSON.stringify({ alg: "none", typ: "JWT" }))}.${b64url(JSON.stringify({ sub: "sub-oidc-1", exp: nowSec + 300 }))}.`;
    assert.equal((await callWorker(env, "GET", "/api/me/profile", { bearer: noneJwt, origin: null, csrf: false })).status, 401);
    const noneMe = await (await callWorker(env, "GET", "/api/me", { bearer: noneJwt, origin: null, csrf: false })).json();
    assert.equal(noneMe.user, null);

    // 2. Forged signature rejected -> 401 on /api/me/profile
    const header = b64url(JSON.stringify({ alg: "RS256", kid: "kid-audit-1", typ: "JWT" }));
    const roPayload = b64url(JSON.stringify({
      iss: "https://idp.aitherium.test/identity",
      sub: "sub-oidc-1",
      scope: "openid profile read",
      exp: nowSec + 300,
    }));
    const badSigJwt = `${header}.${roPayload}.forged_sig`;
    assert.equal((await callWorker(env, "GET", "/api/me/profile", { bearer: badSigJwt, origin: null, csrf: false })).status, 401);

    // 3. Valid RS256 JWT with read-only scope authenticates GET /api/me (200) but is rejected on write (403)
    const signJwt = (hdr, pay) => {
      const signingInput = `${hdr}.${pay}`;
      const sig = crypto.createSign("RSA-SHA256").update(signingInput).sign(privateKey);
      return `${signingInput}.${b64url(sig)}`;
    };
    const validRoJwt = signJwt(header, roPayload);
    const meOk = await callWorker(env, "GET", "/api/me", { bearer: validRoJwt, origin: null, csrf: false });
    assert.equal(meOk.status, 200);
    assert.equal((await meOk.json()).user.login, "oidcuser");

    const postRo = await callWorker(env, "POST", "/api/channels/ch_hub_gen/messages", {
      bearer: validRoJwt, origin: null, csrf: false,
      body: { body: "Should fail: no write scope" },
    });
    assert.equal(postRo.status, 403);

    // 4. Valid RS256 JWT with write scope succeeds on write
    const rwPayload = b64url(JSON.stringify({
      iss: "https://idp.aitherium.test/identity",
      sub: "sub-oidc-1",
      scope: "openid read write",
      exp: nowSec + 300,
    }));
    const validRwJwt = signJwt(header, rwPayload);
    const postRw = await callWorker(env, "POST", "/api/channels/ch_hub_gen/messages", {
      bearer: validRwJwt, origin: null, csrf: false,
      body: { body: "Allowed write via RS256 with write scope" },
    });
    assert.equal(postRw.status, 201);

    // 5. Missing iss, mismatched aud, and valid aud checks
    const noIssPayload = b64url(JSON.stringify({
      sub: "sub-oidc-1",
      aud: "aionyn-openaw",
      scope: "openid read",
      exp: nowSec + 300,
    }));
    const noIssJwt = signJwt(header, noIssPayload);
    assert.equal((await callWorker(env, "GET", "/api/me/profile", { bearer: noIssJwt, origin: null, csrf: false })).status, 401);
    assert.equal((await (await callWorker(env, "GET", "/api/me", { bearer: noIssJwt, origin: null, csrf: false })).json()).user, null);

    const badAudPayload = b64url(JSON.stringify({
      iss: "https://idp.aitherium.test/identity",
      sub: "sub-oidc-1",
      aud: "unrelated-client",
      scope: "openid read",
      exp: nowSec + 300,
    }));
    const badAudJwt = signJwt(header, badAudPayload);
    assert.equal((await callWorker(env, "GET", "/api/me/profile", { bearer: badAudJwt, origin: null, csrf: false })).status, 401);
    assert.equal((await (await callWorker(env, "GET", "/api/me", { bearer: badAudJwt, origin: null, csrf: false })).json()).user, null);

    const goodAudPayload = b64url(JSON.stringify({
      iss: "https://idp.aitherium.test/identity",
      sub: "sub-oidc-1",
      aud: ["other-service", "aionyn-openaw"],
      scope: "openid read",
      exp: nowSec + 300,
    }));
    const goodAudJwt = signJwt(header, goodAudPayload);
    const goodAudRes = await callWorker(env, "GET", "/api/me", { bearer: goodAudJwt, origin: null, csrf: false });
    assert.equal(goodAudRes.status, 200);
    assert.equal((await goodAudRes.json()).user.login, "oidcuser");

    // 6. Rate-limited Bearer auth -> 429
    const limitedEnv = { ...env, RL_AUTH: { async limit() { return { success: false }; } } };
    const rlRes = await callWorker(limitedEnv, "GET", "/api/me", { bearer: badSigJwt, origin: null, csrf: false });
    assert.equal(rlRes.status, 429);
  } finally {
    globalThis.fetch = origFetch;
    db.close();
  }
});

test("OAW-P1-06: Global and project bans block reads, writes, search, WS, MCP, presence, docs, and tasks", async () => {
  const { db, env } = await setupEnv();
  try {
    // Global ban blocks all authenticated paths
    assert.equal((await callWorker(env, "GET", "/api/me", { cookie: "sess_banned" })).status, 403);
    assert.equal((await callWorker(env, "GET", "/api/projects", { cookie: "sess_banned" })).status, 403);
    assert.equal((await callWorker(env, "POST", "/api/search", { cookie: "sess_banned", body: { query: "test" } })).status, 403);
    assert.equal((await callWorker(env, "GET", "/api/grantdesk/ontology/query?q=tax", { cookie: "sess_banned" })).status, 403);
    assert.equal((await callWorker(env, "GET", "/ws/channels/ch_hub_gen", { cookie: "sess_banned", headers: { upgrade: "websocket" } })).status, 403);
    assert.equal((await callMcp(env, "whoami", {}, { bearer: "oaw_pat_banned_rw_1234567890abcd" })).status, 403);

    // Project ban (u_member banned in p_priv) blocks private project access & presence/docs/tasks
    assert.equal((await callWorker(env, "GET", "/api/projects/vault-ops/docs", { cookie: "sess_member" })).status, 404);
    assert.equal((await callWorker(env, "POST", "/api/projects/vault-ops/presence", {
      cookie: "sess_member", body: { status: "online" },
    })).status, 404);
  } finally {
    db.close();
  }
});

test("OAW-P1-07: Wiki SSRF filter blocks private/loopback hosts, manual redirects to loopback, and offline external fetches", async () => {
  const { db, env } = await setupEnv();
  const origFetch = globalThis.fetch;
  try {
    // Redirect SSRF test: public URL 302 -> http://127.0.0.1:8787/internal
    globalThis.fetch = async (url) => {
      if (String(url).startsWith("https://wiki.example.org")) {
        return new Response("", { status: 302, headers: { location: "http://127.0.0.1:8787/secret" } });
      }
      throw new Error("Should not follow redirect to loopback");
    };
    const linkRes = await callWorker(env, "PUT", "/api/projects/openaw/wiki", {
      cookie: "sess_lead", body: { base_url: "https://wiki.example.org/w/api.php", wiki_type: "mediawiki" },
    });
    assert.ok([400, 502].includes(linkRes.status), `Expected 400/502 on redirect SSRF, got ${linkRes.status}`);

    // Private / decimal IP literal rejected immediately
    const privRes = await callWorker(env, "PUT", "/api/projects/openaw/wiki", {
      cookie: "sess_lead", body: { base_url: "http://169.254.169.254/latest/meta-data", wiki_type: "mediawiki" },
    });
    assert.equal(privRes.status, 400);

    // Offline mode blocks external wiki fetch
    const offRes = await callWorker({ ...env, SELF_HOSTED_OFFLINE: "1" }, "PUT", "/api/projects/openaw/wiki", {
      cookie: "sess_lead", body: { base_url: "https://wiki.example.org/w/api.php", wiki_type: "mediawiki" },
    });
    assert.equal(offRes.status, 503);
  } finally {
    globalThis.fetch = origFetch;
    db.close();
  }
});

test("OAW-P1-08: /api/grantdesk/*, /api/law/*, /api/osint/* enforce CSRF (even with invalid Bearer + Cookie), bans, scopes, and rate limits", async () => {
  const { db, env } = await setupEnv({ SITE_ADMIN_LOGINS: "alice" });
  try {
    // Missing CSRF header -> 403
    const noCsrf = await callWorker(env, "POST", "/api/grantdesk/kb/publish", {
      cookie: "sess_lead", csrf: false, body: { project: "openaw", title: "Draft" },
    });
    assert.equal(noCsrf.status, 403);

    // Invalid Bearer + victim Cookie + evil Origin (no CSRF header) MUST return 403 across all GrantDesk/Law POST routes
    const postRoutes = [
      ["/api/grantdesk/kb/publish", { project: "openaw", title: "Draft" }],
      ["/api/grantdesk/investigations", { org_name: "Evil Org", topic: "grant" }],
      ["/api/law/kb/sync", { cards: [] }],
      ["/api/grantdesk/audit", { draft_markdown: "Ten chars or more draft text." }],
      ["/api/law/resolve-citations", { text: "26 U.S.C. 501(c)(3)" }],
      ["/api/grantdesk/ontology/query", { question: "501c3 eligibility" }],
    ];
    for (const [route, payload] of postRoutes) {
      const bypassAttempt = await callWorker(env, "POST", route, {
        cookie: "sess_lead",
        bearer: "invalid_bearer_bypass_1234567890",
        origin: "https://evil.com",
        csrf: false,
        body: payload,
      });
      assert.equal(bypassAttempt.status, 403, `Expected 403 on ${route} for invalid Bearer + Cookie + evil Origin, got ${bypassAttempt.status}`);
    }

    // Same-origin + CSRF + Cookie + invalid Bearer MUST NOT fall back to Cookie user (returns 401 on auth-required POSTs)
    for (const [route, payload] of [
      ["/api/grantdesk/kb/publish", { project: "openaw", title: "Draft" }],
      ["/api/grantdesk/investigations", { org_name: "Test Org", topic: "grant" }],
      ["/api/law/kb/sync", { cards: [] }],
    ]) {
      const noFallback = await callWorker(env, "POST", route, {
        cookie: "sess_lead",
        bearer: "invalid_bearer_no_fallback_12345",
        origin: ORIGIN,
        csrf: true,
        body: payload,
      });
      assert.equal(noFallback.status, 401, `Expected 401 on ${route} when explicit Bearer fails verification, got ${noFallback.status}`);
    }

    // Legitimate Bearer PAT without Cookie/Origin continues to work
    const patSync = await callWorker(env, "POST", "/api/law/kb/sync", {
      bearer: "oaw_pat_lead_rw_1234567890abcdef",
      origin: null,
      csrf: false,
      body: { cards: [] },
    });
    assert.equal(patSync.status, 200);

    // Rate limited -> 429
    const rlEnv = { ...env, SITE_ADMIN_LOGINS: "alice", RL_WRITE: { async limit() { return { success: false }; } } };
    const rlRes = await callWorker(rlEnv, "POST", "/api/law/kb/sync", {
      cookie: "sess_lead", body: {},
    });
    assert.equal(rlRes.status, 429);

    // grants.js attaches x-openaw-csrf
    const grantsJs = fs.readFileSync(path.join(REPO_ROOT, "public/grants.js"), "utf8");
    assert.match(grantsJs, /x-openaw-csrf/);
  } finally {
    db.close();
  }
});

test("OAW-P1-09: Discord guild_id uniqueness across statuses, unbanned owner & verification_code check, PK approval", async () => {
  const { db, env } = await setupEnv({ SITE_ADMIN_LOGINS: "alice" });
  try {
    await ensureDiscordTables(env);
    // Validate guild as bob (pending_approval)
    const vBob = await callWorker(env, "POST", "/api/discord/servers/validate", {
      cookie: "sess_member",
      body: { guild_id: "123456789012345678", server_name: "Bob Guild" },
    });
    assert.equal(vBob.status, 201);
    const bobGuild = await vBob.json();

    // Duplicate guild_id by carol (even while pending_approval) -> 409
    const vCarol = await callWorker(env, "POST", "/api/discord/servers/validate", {
      cookie: "sess_outsider",
      body: { guild_id: "123456789012345678", server_name: "Hijack Guild" },
    });
    assert.equal(vCarol.status, 409);

    // Wrong verification_code on approve -> 403
    const badCode = await callWorker(env, "POST", `/api/discord/servers/${bobGuild.server_id}/approve`, {
      cookie: "sess_lead",
      body: { verification_code: "wrong-code" },
    });
    assert.equal(badCode.status, 403);

    // Valid approval by primary key id + matching code -> 200
    const okApprove = await callWorker(env, "POST", `/api/discord/servers/${bobGuild.server_id}/approve`, {
      cookie: "sess_lead",
      body: { verification_code: bobGuild.verification_code },
    });
    assert.equal(okApprove.status, 200);
    assert.equal((await okApprove.json()).server.approval_status, "approved");

    // Banned owner cannot be approved
    const vBan = await db.prepare(
      "INSERT INTO discord_guilds (id, guild_id, server_name, owner_user_id, owner_login, verification_code) VALUES (?,?,?,?,?,?)"
    ).bind("dg_banned_1", "987654321098765432", "Ban Guild", "u_banned", "mallory", "oaw-verify-123456").run();
    assert.ok(vBan);
    const appBanned = await callWorker(env, "POST", "/api/discord/servers/dg_banned_1/approve", {
      cookie: "sess_lead", body: {},
    });
    assert.equal(appBanned.status, 403);
  } finally {
    db.close();
  }
});

test("OAW-P1-10: /api/search strips caller credentials before upstream and bypasses shared cache when credentials present", async () => {
  const { db, env } = await setupEnv();
  const origFetch = globalThis.fetch;
  let capturedHeaders = null;
  let fetchCount = 0;
  globalThis.fetch = async (url, init) => {
    fetchCount++;
    capturedHeaders = new Headers(init.headers);
    return new Response(JSON.stringify({ results: [{ title: "Hit", url: "https://example.org" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const r1 = await callWorker(env, "POST", "/api/search", {
      cookie: "sess_lead",
      body: { query: "confidential query" },
    });
    assert.equal(r1.status, 200);
    assert.equal(fetchCount, 1);
    assert.equal(capturedHeaders.get("cookie"), null);
    assert.equal(capturedHeaders.get("authorization"), null);

    // Second call with credentials MUST NOT hit shared cache (fetchCount increments, cached !== true)
    const r2 = await callWorker(env, "POST", "/api/search", {
      cookie: "sess_member",
      body: { query: "confidential query" },
    });
    assert.equal(r2.status, 200);
    const b2 = await r2.json();
    assert.equal(fetchCount, 2);
    assert.notEqual(b2.cached, true);
  } finally {
    globalThis.fetch = origFetch;
    db.close();
  }
});

test("OAW-P1-11: MCP get_thread isolates private threads and POST /api/opportunities returns opaque 409 on unreadable duplicate URL", async () => {
  const { db, env } = await setupEnv();
  try {
    // 1. MCP get_thread for private thread by outsider -> error
    const mcpRes = await callMcp(env, "get_thread", { thread_id: "th_priv_1" }, { bearer: "oaw_pat_outsider_rw_1234567890ab" });
    const mcpJson = await mcpRes.json();
    assert.equal(mcpJson.result?.isError, true);

    // 2. Private opportunity created by lead
    const oppRes = await callWorker(env, "POST", "/api/opportunities", {
      cookie: "sess_lead",
      body: {
        title: "Secret Bounty",
        project_slug: "vault-ops",
        kind: "bounty",
        external_url: "https://example.org/bounty/42",
      },
    });
    assert.equal(oppRes.status, 201);

    // Duplicate external_url submitted by outsider -> opaque 409 without leaking vault-ops
    const dupRes = await callWorker(env, "POST", "/api/opportunities", {
      cookie: "sess_outsider",
      body: {
        title: "Probe Bounty",
        project_slug: "openaw",
        kind: "bounty",
        external_url: "https://example.org/bounty/42",
      },
    });
    assert.equal(dupRes.status, 409);
    const dupText = await dupRes.text();
    assert.equal(dupText.includes("vault-ops"), false);
  } finally {
    db.close();
  }
});

test("OAW-P2-01..08 & OAW-P3-01: safe URLs, POST-only GH sync, cookie/body guards, hygiene scrub, and HMAC session storage", async () => {
  const { db, env } = await setupEnv();
  const origFetch = globalThis.fetch;
  let ghCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("github.com")) ghCalls++;
    return new Response("{}", { status: 404 });
  };
  try {
    // OAW-P2-02: GET ?sync=github does not trigger GitHub sync even with existing seeded rows; unauthed POST sync-github -> 401
    assert.equal((await callWorker(env, "POST", "/api/projects/openaw/docs", {
      cookie: "sess_lead", body: { title: "Seed Doc", slug: "seed-doc", content_md: "hi" },
    })).status, 201);
    assert.equal((await callWorker(env, "POST", "/api/projects/openaw/tasks", {
      cookie: "sess_lead", body: { title: "Seed Task" },
    })).status, 201);
    ghCalls = 0;

    // OAW-P3-01: With SESSION_SECRET configured, unsalted sha256 session digest is rejected (HMAC-SHA-256 required)
    const hmacEnv = { ...env, SESSION_SECRET: "audit-session-hmac-secret-2026" };
    const unsaltedMe = await (await callWorker(hmacEnv, "GET", "/api/me", { cookie: "sess_lead" })).json();
    assert.equal(unsaltedMe.user, null);
    const hmacTok = "sess_hmac_verified_token_12345";
    const hmacDigest = crypto.createHmac("sha256", hmacEnv.SESSION_SECRET).update(`session:${hmacTok}`).digest("hex");
    await db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)")
      .bind(hmacDigest, "u_lead", "2099-01-01T00:00:00.000Z").run();
    const saltedMe = await (await callWorker(hmacEnv, "GET", "/api/me", { cookie: hmacTok })).json();
    assert.equal(saltedMe.user?.login, "alice");
    const getDocs = await callWorker(env, "GET", "/api/projects/openaw/docs?sync=github");
    assert.equal(getDocs.status, 200);
    const getTasks = await callWorker(env, "GET", "/api/projects/openaw/tasks?sync=github");
    assert.equal(getTasks.status, 200);
    assert.equal(ghCalls, 0);
    assert.equal((await callWorker(env, "POST", "/api/projects/openaw/docs/sync-github", { origin: null, csrf: false, body: {} })).status, 401);
    assert.equal((await callWorker(env, "POST", "/api/projects/openaw/tasks/sync-github", { origin: null, csrf: false, body: {} })).status, 401);

    // OAW-P2-03: Malformed %ZZ cookie does not cause 500; oversized MCP body returns 413
    const badCookieRes = await callWorker(env, "GET", "/api/me", {
      headers: { cookie: "__Host-oaw_s=%ZZ%E0%A4%A" },
    });
    assert.equal(badCookieRes.status, 200);
    const bigMcp = await callWorker(env, "POST", "/mcp", {
      bearer: "oaw_pat_lead_rw_1234567890abcdef",
      origin: null,
      csrf: false,
      body: "x".repeat(300 * 1024),
    });
    assert.equal(bigMcp.status, 413);

    // OAW-P2-04 & OAW-P2-05: No static security.txt, no cloudflareinsights, no 192.168., no inline script in OG permalink
    assert.equal(fs.existsSync(path.join(REPO_ROOT, "public/.well-known/security.txt")), false);
    const secRes = await callWorker(env, "GET", "/.well-known/security.txt");
    assert.equal(secRes.status, 200);
    assert.match(await secRes.text(), /Policy: .*\/privacy\.html/);

    for (const pg of ["public/privacy.html", "public/terms.html"]) {
      const txt = fs.readFileSync(path.join(REPO_ROOT, pg), "utf8");
      assert.equal(txt.includes("cloudflareinsights.com"), false);
      assert.equal(txt.includes("/cdn-cgi/challenge-platform/"), false);
    }
    for (const f of ["public/deck.html", "public/core.js"]) {
      const txt = fs.readFileSync(path.join(REPO_ROOT, f), "utf8");
      assert.equal(txt.includes("192.168."), false);
    }
    const ogRes = await renderOgPermalink(env, new URL(`${ORIGIN}/u/alice`), {});
    const ogHtml = await ogRes.text();
    assert.equal(ogHtml.includes("window.location.replace"), false);

    // OAW-P2-06/07/08: Catalog & deploy-preview hygiene
    const ecoJs = fs.readFileSync(path.join(REPO_ROOT, "public/ecosystem-catalog.js"), "utf8");
    assert.equal(ecoJs.includes("eusyra-studio"), false);
    assert.equal(ecoJs.includes("https://github.com/Aitherium/AitherOS"), false);
    assert.equal(ecoJs.includes("https://github.com/Aitherium/media-forge"), false);
    const deploySh = fs.readFileSync(path.join(REPO_ROOT, "scripts/deploy-preview.sh"), "utf8");
    assert.equal(deploySh.includes("/tmp/"), false);
    assert.equal(deploySh.includes("aither_secret.py"), false);

    // OAW-P2-07: core.html & deck.html reflect canonical catalog counts/pricing with zero stale drift
    for (const pg of ["public/core.html", "public/deck.html"]) {
      const txt = fs.readFileSync(path.join(REPO_ROOT, pg), "utf8");
      for (const stale of ["2,999", "62-agent", "62 agents", "62 Forge", "1 / 62", "2,090+", "2,543", "97 / 106"]) {
        assert.equal(txt.includes(stale), false, `${pg} must not contain stale catalog string '${stale}'`);
      }
      assert.equal(txt.includes("63"), true, `${pg} must reflect 63 agents`);
      assert.equal(txt.includes("2,749"), true, `${pg} must reflect 2,749 tools`);
      assert.equal(txt.includes("$299–$999/mo"), true, `${pg} must reflect $299–$999/mo Company Rooms`);
    }

    // OAW-P2-01 & OAW-P2-07 in public/app.js
    const appJs = fs.readFileSync(path.join(REPO_ROOT, "public/app.js"), "utf8");
    assert.equal(appJs.includes("safeHttpUrl(t.github_issue_url)"), true);
    assert.equal(appJs.includes("safeHttpUrl(cur.source_url)"), true);
    assert.equal(appJs.includes("|| 2535"), false);
    assert.equal(appJs.includes("|| 102"), false);

    // /api/projects/:slug/awflow rejects banned users and cross-origin CSRF
    const awfBan = await callWorker(env, "POST", "/api/projects/openaw/awflow", {
      cookie: "sess_banned", body: { workflow: "review_pr" },
    });
    assert.equal(awfBan.status, 403);
    const awfCsrf = await callWorker(env, "POST", "/api/projects/openaw/awflow", {
      cookie: "sess_lead", origin: "https://evil.com", csrf: false, body: { workflow: "review_pr" },
    });
    assert.equal(awfCsrf.status, 403);
  } finally {
    globalThis.fetch = origFetch;
    db.close();
  }
});
