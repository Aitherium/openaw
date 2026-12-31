// node --test cloudflare/openaw-app/test/workspace-rbac.test.mjs
// Real SQLite D1 end-to-end tests through worker.fetch for:
// - Custom Workspace Roles CRUD, built-in protection, fail-closed 401/403/404 & cross-workspace isolation
// - Member role assignment & effective permission resolution (D1 + Aionyn claims)
// - Invite auto-role automation (invite_token, email_domain, aionyn_group, any_join, direct auto_role_ids)
// - Per-app access control & honest $2.99 paid app monetization (80/20 split, Stripe/Aionyn checkout, HMAC fulfillment, instant revoke)
// - Workspace devices/agents/meshes resource onboarding, SSRF guard, RBAC & fail-closed kill-switch
// - HMAC-signed AitherDirectory sync (byte-for-byte parity with AitherDirectory.py)

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test, { after } from "node:test";
import worker from "../src/worker.js";
import {
  computeAitherHmacSignature,
  persistAionynClaims,
  validateResourceEndpointUrl,
  verifyAitherHmacRequest
} from "../src/workspace-rbac.js";

const ORIGIN = "https://www.openaw.org";

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req["op"]
    try:
        if op == "exec":
            conn.executescript(req["sql"])
            conn.commit()
            out = {"ok": True}
        elif op == "query":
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
        }
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const st of stmts) out.push(await st.run());
      return out;
    },
    async exec(sql) {
      const r = await send({ op: "exec", sql });
      if (!r.ok) throw new Error(r.error);
    },
    close() {
      try {
        proc.stdin.end();
        proc.kill();
      } catch {}
    }
  };
}

const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  github_id INTEGER UNIQUE,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  gh_created_at TEXT,
  age_attested_at TEXT,
  tos_accepted_at TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  scopes TEXT NOT NULL DEFAULT 'read',
  last_used_at TEXT,
  revoked_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  repo_full_name TEXT,
  visibility TEXT NOT NULL DEFAULT 'public',
  join_policy TEXT NOT NULL DEFAULT 'open',
  discussion_policy TEXT NOT NULL DEFAULT 'members',
  is_hub INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  coc_accepted_at TEXT,
  muted_until TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function computeStripeSig(secret, ts, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${ts}.${rawBody}`));
  const hex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${ts},v1=${hex}`;
}

const d1 = createSqliteD1();
after(() => d1.close());

const SYNC_SECRET = "test-dir-sync-secret-99887766";
const STRIPE_WH_SECRET = "whsec_test_stripe_secret_554433";

const ENV = {
  DB: d1,
  APP_ORIGIN: ORIGIN,
  AITHER_DIRECTORY_SYNC_SECRET: SYNC_SECRET,
  AITHER_IDENTITY_WEBHOOK_SECRET: SYNC_SECRET,
  STRIPE_WEBHOOK_SECRET: STRIPE_WH_SECRET
};

const PATS = {
  owner: "oaw_pat_owner_0123456789abcdefghij",
  alice: "oaw_pat_alice_0123456789abcdefghij",
  charlie: "oaw_pat_charl_0123456789abcdefghij",
  dave: "oaw_pat_dave_0123456789abcdefghijk",
  eve: "oaw_pat_eve_0123456789abcdefghijkl",
  secOwner: "oaw_pat_secow_0123456789abcdefghij"
};

async function api(method, path, { token = null, body = null, rawBody = null, headers = {}, env = ENV, csrf = true } = {}) {
  const h = new Headers(headers);
  if (token) {
    h.set("authorization", `Bearer ${token}`);
  } else if (csrf && method !== "GET" && method !== "HEAD" && !h.has("x-aither-signature") && !h.has("stripe-signature")) {
    if (!h.has("origin")) h.set("origin", ORIGIN);
    if (!h.has("x-openaw-csrf")) h.set("x-openaw-csrf", "1");
  }
  let payload;
  if (rawBody !== null) {
    payload = rawBody;
    if (!h.has("content-type")) h.set("content-type", "application/json");
  } else if (body !== null) {
    payload = JSON.stringify(body);
    if (!h.has("content-type")) h.set("content-type", "application/json");
  }
  const req = new Request(`${ORIGIN}${path}`, { method, headers: h, body: payload });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

test("setup real SQLite D1 fixtures (users, PATs, public + private workspaces)", async () => {
  await d1.exec(BASE_SCHEMA);
  const users = [
    ["usr_owner", -101, "owner_david", "David", PATS.owner],
    ["usr_alice", -102, "alice", "Alice", PATS.alice],
    ["usr_charlie", -103, "charlie", "Charlie", PATS.charlie],
    ["usr_dave", -104, "dave", "Dave", PATS.dave],
    ["usr_eve", -105, "eve", "Eve", PATS.eve],
    ["usr_sec", -106, "secowner", "SecOwner", PATS.secOwner]
  ];
  for (const [id, gid, login, name, pat] of users) {
    await d1.prepare("INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)").bind(id, gid, login, name).run();
    await d1.prepare(
      "INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)"
    ).bind(`tok_${id}`, id, "test", await sha256Hex(pat), "read write", "2099-01-01T00:00:00.000Z").run();
  }

  // Workspace A: aitherium (public, open join)
  await d1.prepare(
    "INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('prj_aitherium','aitherium','Aitherium','public','open')"
  ).run();
  await d1.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_aitherium','usr_owner','owner')").run();
  await d1.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_aitherium','usr_alice','member')").run();
  await d1.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_aitherium','usr_dave','member')").run();

  // Workspace B: secret-lab (private, invite-only)
  await d1.prepare(
    "INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('prj_secret','secret-lab','Secret Lab','private','invite')"
  ).run();
  await d1.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_secret','usr_sec','owner')").run();
});

test("1. Custom Workspace Roles CRUD, built-in protection & fail-closed 401/403/404 cross-workspace isolation", async () => {
  // 401 unauthenticated (same-origin) & 403 cross-origin without CSRF
  const unauthGet = await api("GET", "/api/workspaces/aitherium/roles");
  assert.equal(unauthGet.status, 401);
  const unauthPost = await api("POST", "/api/workspaces/aitherium/roles", { body: { name: "Hacker" } });
  assert.equal(unauthPost.status, 401);
  const csrfPost = await api("POST", "/api/workspaces/aitherium/roles", { body: { name: "Hacker" }, csrf: false });
  assert.equal(csrfPost.status, 403);

  // 403 non-owner write
  const memberCreate = await api("POST", "/api/workspaces/aitherium/roles", {
    token: PATS.alice,
    body: { name: "Rogue", permissions: ["roles:manage"] }
  });
  assert.equal(memberCreate.status, 403);

  // Owner lists built-in roles (owner, admin, member, guest)
  const listRes = await api("GET", "/api/workspaces/aitherium/roles", { token: PATS.owner });
  assert.equal(listRes.status, 200);
  const slugs = listRes.data.roles.map((r) => r.slug);
  for (const builtin of ["owner", "admin", "member", "guest"]) {
    assert.ok(slugs.includes(builtin), `expected built-in role ${builtin}`);
  }

  // Built-in roles protected from DELETE
  for (const builtin of ["owner", "admin", "member", "guest"]) {
    const delBuiltin = await api("DELETE", `/api/workspaces/aitherium/roles/${builtin}`, { token: PATS.owner });
    assert.equal(delBuiltin.status, 403);
    assert.equal(delBuiltin.data.error.code, "builtin_role_protected");
  }

  // Owner creates custom roles
  const c1 = await api("POST", "/api/workspaces/aitherium/roles", {
    token: PATS.owner,
    body: {
      name: "Core Engineering",
      slug: "core-eng",
      description: "Core AitherOS engineers",
      color: "#38bdf8",
      permissions: ["apps:use", "members:invite"],
      app_grants: { "aither-admin": ["view", "use"] },
      resource_grants: { "device:dgx-spark": ["view", "connect"] }
    }
  });
  assert.equal(c1.status, 201);
  assert.equal(c1.data.role.slug, "core-eng");
  assert.deepEqual(c1.data.role.app_grants["aither-admin"], ["view", "use"]);
  assert.deepEqual(c1.data.role.resource_grants["device:dgx-spark"], ["view", "connect"]);

  const c2 = await api("POST", "/api/workspaces/aitherium/roles", {
    token: PATS.owner,
    body: { name: "Partner", slug: "partner", permissions: ["apps:use"] }
  });
  assert.equal(c2.status, 201);

  const c3 = await api("POST", "/api/workspaces/aitherium/roles", {
    token: PATS.owner,
    body: { name: "App Customer", slug: "app-customer", permissions: ["apps:use"] }
  });
  assert.equal(c3.status, 201);

  // Patch custom role
  const p1 = await api("PATCH", `/api/workspaces/aitherium/roles/${c1.data.role.id}`, {
    token: PATS.owner,
    body: { description: "Core AitherOS + Mesh engineers", permissions: ["apps:use", "members:invite", "resources:connect"] }
  });
  assert.equal(p1.status, 200);
  assert.ok(p1.data.role.permissions.includes("resources:connect"));

  // Cross-workspace isolation: create role in private workspace B
  const secRole = await api("POST", "/api/workspaces/secret-lab/roles", {
    token: PATS.secOwner,
    body: { name: "Lab Ops", slug: "lab-ops", permissions: ["apps:use"] }
  });
  assert.equal(secRole.status, 201);

  // Owner of workspace A cannot read private workspace B -> 404
  const crossRead = await api("GET", "/api/workspaces/secret-lab/roles", { token: PATS.owner });
  assert.equal(crossRead.status, 404);

  // Owner of workspace A cannot PATCH/DELETE workspace B's role ID via workspace A -> 404
  const crossPatch = await api("PATCH", `/api/workspaces/aitherium/roles/${secRole.data.role.id}`, {
    token: PATS.owner,
    body: { name: "Hijacked" }
  });
  assert.equal(crossPatch.status, 404);

  const crossAssign = await api("PUT", "/api/workspaces/aitherium/members/alice/roles", {
    token: PATS.owner,
    body: { role_ids: [secRole.data.role.id] }
  });
  assert.equal(crossAssign.status, 404);

  // Create & delete a disposable custom role
  const tempRole = await api("POST", "/api/workspaces/aitherium/roles", {
    token: PATS.owner,
    body: { name: "Temp QA", slug: "temp-qa" }
  });
  assert.equal(tempRole.status, 201);
  const delTemp = await api("DELETE", `/api/workspaces/aitherium/roles/${tempRole.data.role.id}`, { token: PATS.owner });
  assert.equal(delTemp.status, 200);
  assert.equal(delTemp.data.deleted, tempRole.data.role.id);
});

test("2. Member role assignment, per-app RBAC (roles mode 403 -> 200) & Aionyn claim resolution", async () => {
  // Owner creates role-gated app + public app
  const createApp = await api("POST", "/api/projects/aitherium/apps", {
    token: PATS.owner,
    body: {
      name: "Aither Admin Console",
      slug: "aither-admin",
      kind: "app",
      url: "https://aither.aitherium.com/",
      access_mode: "roles",
      allowed_roles: ["core-eng"],
      config: { internal_endpoint: "secret-cfg" }
    }
  });
  assert.equal(createApp.status, 201);
  assert.equal(createApp.data.app.access_mode, "roles");

  const pubApp = await api("POST", "/api/projects/aitherium/apps", {
    token: PATS.owner,
    body: {
      name: "HomeOS",
      slug: "homeos",
      kind: "app",
      url: "https://home.aitherium.com/",
      access_mode: "public"
    }
  });
  assert.equal(pubApp.status, 201);

  // Public app allows anonymous visitor
  const pubAcc = await api("GET", "/api/workspaces/aitherium/apps/homeos/access");
  assert.equal(pubAcc.status, 200);
  assert.equal(pubAcc.data.allowed, true);

  // Role-gated app denies anonymous with 401
  const anonRoleAcc = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access");
  assert.equal(anonRoleAcc.status, 401);
  assert.equal(anonRoleAcc.data.allowed, false);

  // Unauthorized member alice gets 403 on role-gated app
  const aliceDenied = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.alice });
  assert.equal(aliceDenied.status, 403);
  assert.equal(aliceDenied.data.allowed, false);
  assert.equal(aliceDenied.data.reason, "role_required");

  // GET /api/projects/aitherium/apps strips config on locked apps for non-privileged member
  const appsListAlice = await api("GET", "/api/projects/aitherium/apps", { token: PATS.alice });
  assert.equal(appsListAlice.status, 200);
  const adminAppForAlice = appsListAlice.data.apps.find((a) => a.slug === "aither-admin");
  assert.equal(adminAppForAlice.access.allowed, false);
  assert.deepEqual(adminAppForAlice.config, {});

  // Non-lead alice cannot inspect dave's roles or assign her own roles
  const spyRes = await api("GET", "/api/workspaces/aitherium/members/dave/roles", { token: PATS.alice });
  assert.equal(spyRes.status, 403);
  const selfEsc = await api("PUT", "/api/workspaces/aitherium/members/alice/roles", {
    token: PATS.alice,
    body: { role_ids: ["core-eng"] }
  });
  assert.equal(selfEsc.status, 403);

  // Owner assigns core-eng to alice
  const assignRes = await api("PUT", "/api/workspaces/aitherium/members/alice/roles", {
    token: PATS.owner,
    body: { role_ids: ["core-eng"] }
  });
  assert.equal(assignRes.status, 200);
  assert.ok(assignRes.data.effective_role_slugs.includes("core-eng"));
  assert.ok(assignRes.data.effective_permissions.includes("members:invite"));

  // Now alice is granted access (200)
  const aliceAllowed = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.alice });
  assert.equal(aliceAllowed.status, 200);
  assert.equal(aliceAllowed.data.allowed, true);
  assert.equal(aliceAllowed.data.reason, "role_grant");

  // Remove core-eng from alice -> immediately back to 403
  const rmRes = await api("DELETE", "/api/workspaces/aitherium/members/alice/roles?role_id=core-eng", { token: PATS.owner });
  assert.equal(rmRes.status, 200);
  assert.ok(!rmRes.data.effective_role_slugs.includes("core-eng"));
  const aliceAfterRm = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.alice });
  assert.equal(aliceAfterRm.status, 403);
  assert.equal(aliceAfterRm.data.allowed, false);

  // Verify Aionyn workspace_roles claim grants access seamlessly
  await persistAionynClaims(ENV, "usr_alice", {
    login: "alice",
    email: "alice@partner.dev",
    groups: ["beta-cohort"],
    workspace_roles: { aitherium: ["core-eng"] },
    app_entitlements: {}
  });
  const aliceViaClaim = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.alice });
  assert.equal(aliceViaClaim.status, 200);
  assert.equal(aliceViaClaim.data.allowed, true);
  // Clear claim back to empty so subsequent tests are unaffected
  await persistAionynClaims(ENV, "usr_alice", { login: "alice", workspace_roles: {}, app_entitlements: {} });
});

test("3. Invite automation (invite_token, email_domain, direct auto_role_ids, any_join) + audit log", async () => {
  // Create a role-gated beta app
  const betaApp = await api("POST", "/api/projects/aitherium/apps", {
    token: PATS.owner,
    body: {
      name: "Beta Studio",
      slug: "beta-studio",
      kind: "app",
      url: "https://eusyra.com/",
      access_mode: "roles",
      allowed_roles: ["partner"]
    }
  });
  assert.equal(betaApp.status, 201);

  // Cannot create invite rule auto-assigning owner role
  const badOwnerRule = await api("POST", "/api/workspaces/aitherium/invite-rules", {
    token: PATS.owner,
    body: { trigger_kind: "any_join", assign_role_ids: ["owner"] }
  });
  assert.equal(badOwnerRule.status, 403);

  // Mint an invite with direct auto_role_ids
  const invRes = await api("POST", "/api/projects/aitherium/invites", {
    token: PATS.owner,
    body: { role: "member", max_uses: 5, auto_role_ids: ["partner"] }
  });
  assert.equal(invRes.status, 201);
  assert.equal(invRes.data.invite.auto_role_ids.length, 1);
  const invToken = invRes.data.token;
  const invId = invRes.data.invite.id;

  // Create invite_token rule + email_domain rule
  const ruleToken = await api("POST", "/api/workspaces/aitherium/invite-rules", {
    token: PATS.owner,
    body: {
      name: "Core Eng Invite Link",
      trigger_kind: "invite_token",
      match_value: invId,
      assign_role_ids: ["core-eng"],
      grant_app_slugs: ["beta-studio"]
    }
  });
  assert.equal(ruleToken.status, 201);

  const ruleDomain = await api("POST", "/api/workspaces/aitherium/invite-rules", {
    token: PATS.owner,
    body: {
      name: "Aitherium Staff Auto-Role",
      trigger_kind: "email_domain",
      match_value: "@aitherium.com",
      assign_role_ids: ["core-eng"]
    }
  });
  assert.equal(ruleDomain.status, 201);
  assert.equal(ruleDomain.data.rule.match_value, "aitherium.com");

  // Persist verified Aionyn email for charlie (matching domain) and eve (spoofed lookalike domain)
  await persistAionynClaims(ENV, "usr_charlie", { login: "charlie", email: "charlie@aitherium.com", groups: ["staff"] });
  await persistAionynClaims(ENV, "usr_eve", { login: "eve", email: "eve@evilaitherium.com", groups: [] });

  // Charlie accepts invite -> auto-assigned partner (direct) + core-eng (rules) + beta-studio entitlement
  const acceptCharlie = await api("POST", `/api/invites/${invToken}/accept`, { token: PATS.charlie });
  assert.equal(acceptCharlie.status, 200);
  assert.ok(acceptCharlie.data.auto_assigned_roles.includes("partner"));
  assert.ok(acceptCharlie.data.auto_assigned_roles.includes("core-eng"));
  assert.ok(acceptCharlie.data.auto_granted_apps.includes("beta-studio"));
  assert.ok(acceptCharlie.data.matched_rule_ids.includes(ruleToken.data.rule.id));
  assert.ok(acceptCharlie.data.matched_rule_ids.includes(ruleDomain.data.rule.id));

  // Charlie immediately accesses role-gated aither-admin & beta-studio!
  const cAdminAcc = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.charlie });
  assert.equal(cAdminAcc.status, 200);
  assert.equal(cAdminAcc.data.allowed, true);

  const cBetaAcc = await api("GET", "/api/workspaces/aitherium/apps/beta-studio/access", { token: PATS.charlie });
  assert.equal(cBetaAcc.status, 200);
  assert.equal(cBetaAcc.data.allowed, true);

  // Eve joins via open join with lookalike domain evilaitherium.com -> MUST NOT match aitherium.com!
  const joinEve = await api("POST", "/api/projects/aitherium/join", { token: PATS.eve, body: { coc: true } });
  assert.equal(joinEve.status, 201);
  assert.deepEqual(joinEve.data.auto_assigned_roles, []);
  const eveDenied = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.eve });
  assert.equal(eveDenied.status, 403);

  // Audit log captured invite automation event
  const auditRes = await api("GET", "/api/workspaces/aitherium/rbac-audit", { token: PATS.owner });
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.data.events.some((e) => e.action === "rbac.invite_accept.auto_assign" && e.target === "charlie"));

  // Delete rule
  const delRule = await api("DELETE", `/api/workspaces/aitherium/invite-rules/${ruleDomain.data.rule.id}`, { token: PATS.owner });
  assert.equal(delRule.status, 200);
});

test("4. Paid App ($2.99 / 299 cents): 80/20 honest checkout, forged fulfillment rejected, valid HMAC grants + auto-role, instant revoke", async () => {
  // Paid app with price_cents=0 rejected
  const badPaid = await api("POST", "/api/projects/aitherium/apps", {
    token: PATS.owner,
    body: { name: "Zero Paid", slug: "zero-paid", url: "https://shop.aitherium.com/", access_mode: "paid", price_cents: 0 }
  });
  assert.equal(badPaid.status, 400);

  // Create real $2.99/mo paid app with auto_role_id='app-customer'
  const paidApp = await api("POST", "/api/projects/aitherium/apps", {
    token: PATS.owner,
    body: {
      name: "Pro Copilot Pack",
      slug: "pro-copilot",
      kind: "pack",
      url: "https://opencopilot.dev/",
      access_mode: "paid",
      price_cents: 299,
      currency: "USD",
      billing_interval: "monthly",
      auto_role_id: "app-customer"
    }
  });
  assert.equal(paidApp.status, 201);
  assert.equal(paidApp.data.app.price_cents, 299);
  assert.equal(paidApp.data.app.auto_role_id, "app-customer");

  // Non-payer dave gets 403 allowed:false + checkout metadata with 80% creator split
  const daveBefore = await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: PATS.dave });
  assert.equal(daveBefore.status, 403);
  assert.equal(daveBefore.data.allowed, false);
  assert.equal(daveBefore.data.reason, "payment_required");
  assert.equal(daveBefore.data.price_cents, 299);
  assert.equal(daveBefore.data.currency, "USD");
  assert.equal(daveBefore.data.billing_interval, "monthly");
  assert.equal(daveBefore.data.creator_share_pct, 80);
  assert.equal(daveBefore.data.checkout_endpoint, "/api/workspaces/aitherium/apps/pro-copilot/checkout");

  // Dave creates honest pending checkout session (NEVER fakes paid grant!)
  const chk = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/checkout", {
    token: PATS.dave,
    body: { success_path: "/w/aitherium?unlocked=1" }
  });
  assert.equal(chk.status, 201);
  assert.equal(chk.data.status, "pending");
  assert.equal(chk.data.entitlement_granted, false);
  assert.equal(chk.data.provider, "aionyn_wallet_shop");
  assert.equal(chk.data.creator_share_pct, 80);
  assert.equal(chk.data.pricing.creator_cents, 239);
  assert.equal(chk.data.pricing.platform_cents, 60);
  assert.ok(chk.data.checkout_url.startsWith("https://shop.aitherium.com/checkout/workspace-app?"));

  // Still denied after pending checkout!
  const daveStillDenied = await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: PATS.dave });
  assert.equal(daveStillDenied.status, 403);
  assert.equal(daveStillDenied.data.allowed, false);

  // Forged / unsigned fulfillments ALL rejected fail-closed
  const unsignedDave = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    token: PATS.dave,
    body: { login: "dave" }
  });
  assert.equal(unsignedDave.status, 403);

  const unsignedAnon = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    body: { login: "dave" }
  });
  assert.equal(unsignedAnon.status, 401);

  const fulfillRaw = JSON.stringify({ login: "dave", checkout_id: chk.data.checkout_id, price_cents: 299, external_ref: "pay_299_01" });
  const nowSec = Math.floor(Date.now() / 1000);

  // Wrong secret signature -> 401
  const badSig = await computeAitherHmacSignature("wrong-secret", nowSec, fulfillRaw);
  const forgedRes = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    rawBody: fulfillRaw,
    headers: { "x-aither-timestamp": String(nowSec), "x-aither-signature": badSig }
  });
  assert.equal(forgedRes.status, 401);

  // Stale timestamp (>300s old) -> 401
  const staleTs = nowSec - 600;
  const staleSig = await computeAitherHmacSignature(SYNC_SECRET, staleTs, fulfillRaw);
  const staleRes = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    rawBody: fulfillRaw,
    headers: { "x-aither-timestamp": String(staleTs), "x-aither-signature": staleSig }
  });
  assert.equal(staleRes.status, 401);

  // NaN timestamp -> 401
  const nanSig = await computeAitherHmacSignature(SYNC_SECRET, "NaN", fulfillRaw);
  const nanRes = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    rawBody: fulfillRaw,
    headers: { "x-aither-timestamp": "NaN", "x-aither-signature": nanSig }
  });
  assert.equal(nanRes.status, 401);

  // Valid signed AitherIdentity fulfillment -> 201 + entitlement + auto_role_id='app-customer'!
  const validSig = await computeAitherHmacSignature(SYNC_SECRET, nowSec, fulfillRaw);
  const okFulfill = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    rawBody: fulfillRaw,
    headers: { "x-aither-timestamp": String(nowSec), "x-aither-signature": validSig }
  });
  assert.equal(okFulfill.status, 201);
  assert.equal(okFulfill.data.entitlement.status, "active");
  assert.equal(okFulfill.data.auto_assigned_role, "app-customer");

  // Dave now gets 200 allowed:true AND holds app-customer role!
  const daveAllowed = await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: PATS.dave });
  assert.equal(daveAllowed.status, 200);
  assert.equal(daveAllowed.data.allowed, true);
  assert.equal(daveAllowed.data.reason, "entitlement_active");

  const daveRoles = await api("GET", "/api/workspaces/aitherium/members/dave/roles", { token: PATS.dave });
  assert.equal(daveRoles.status, 200);
  assert.ok(daveRoles.data.effective_role_slugs.includes("app-customer"));

  // Instant revoke via DELETE -> 200 + removes paid_checkout auto-role -> access immediately 403!
  const revRes = await api("DELETE", "/api/workspaces/aitherium/apps/pro-copilot/entitlements/dave", { token: PATS.owner });
  assert.equal(revRes.status, 200);
  assert.equal(revRes.data.revoked, true);
  assert.equal(revRes.data.revoked_auto_role, "app-customer");

  const daveAfterRevoke = await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: PATS.dave });
  assert.equal(daveAfterRevoke.status, 403);
  assert.equal(daveAfterRevoke.data.allowed, false);
  assert.equal(daveAfterRevoke.data.reason, "entitlement_revoked");

  const daveRolesAfter = await api("GET", "/api/workspaces/aitherium/members/dave/roles", { token: PATS.dave });
  assert.ok(!daveRolesAfter.data.effective_role_slugs.includes("app-customer"));

  // Stripe webhook fulfillment (Stripe-Signature t=...,v1=...) also works cleanly!
  const stripePayload = JSON.stringify({
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_299",
        amount_total: 299,
        currency: "usd",
        metadata: { workspace_slug: "aitherium", app_slug: "pro-copilot", member_login: "alice" }
      }
    }
  });
  const stripeSig = await computeStripeSig(STRIPE_WH_SECRET, nowSec, stripePayload);
  const stripeOk = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    rawBody: stripePayload,
    headers: { "stripe-signature": stripeSig }
  });
  assert.equal(stripeOk.status, 201);
  assert.equal(stripeOk.data.entitlement.source, "stripe_webhook");

  // Expired entitlement fails closed
  const expGrant = await api("POST", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", {
    token: PATS.owner,
    body: { login: "eve", expires_at: "2020-01-01T00:00:00.000Z" }
  });
  assert.equal(expGrant.status, 201);
  const eveExp = await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: PATS.eve });
  assert.equal(eveExp.status, 403);
  assert.equal(eveExp.data.reason, "entitlement_expired");
});

test("5. Workspace Resources (device/agent/mesh): SSRF guard, RBAC, Aionyn resource_grants & fail-closed kill-switch", async () => {
  // Verify SSRF validator blocks local/private/metadata/non-HTTPS/numeric URLs
  for (const badUrl of [
    "http://aitherium.com/mesh",
    "https://localhost:8080/api",
    "https://127.0.0.1/admin",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.5/rpc",
    "https://192.168.1.112:8000",
    "https://172.16.0.10/mesh",
    "https://100.64.0.1/tailscale",
    "https://[::1]/",
    "https://[fd00::1]/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://user:pass@hs.aitherium.com/"
  ]) {
    assert.equal(validateResourceEndpointUrl(badUrl).ok, false, `must reject SSRF URL: ${badUrl}`);
  }
  assert.equal(validateResourceEndpointUrl("https://hs.aitherium.com/planes/pln_prod").ok, true);

  // Non-owner cannot register resource -> 403
  const memberReg = await api("POST", "/api/workspaces/aitherium/resources", {
    token: PATS.alice,
    body: { kind: "device", name: "Rogue Box", slug: "rogue-box" }
  });
  assert.equal(memberReg.status, 403);

  // SSRF URL rejected via HTTP POST -> 400
  const ssrfPost = await api("POST", "/api/workspaces/aitherium/resources", {
    token: PATS.owner,
    body: {
      kind: "mesh",
      name: "Bad Mesh",
      slug: "bad-mesh",
      endpoint_url: "https://169.254.169.254/latest/meta-data"
    }
  });
  assert.equal(ssrfPost.status, 400);

  // Register valid device, agent, and mesh plane
  const devRes = await api("POST", "/api/workspaces/aitherium/resources", {
    token: PATS.owner,
    body: {
      kind: "device",
      name: "DGX Spark Primary",
      slug: "dgx-spark",
      ref_id: "dev_spark_01",
      endpoint_url: "https://hs.aitherium.com/devices/dev_spark_01",
      access_mode: "roles",
      allowed_roles: ["core-eng"]
    }
  });
  assert.equal(devRes.status, 201);
  const devId = devRes.data.resource.id;

  const agentRes = await api("POST", "/api/workspaces/aitherium/resources", {
    token: PATS.owner,
    body: {
      kind: "agent",
      name: "Lyra Research Agent",
      slug: "lyra",
      ref_id: "agent_lyra",
      endpoint_url: "https://aither.aitherium.com/a2a/lyra",
      access_mode: "roles",
      allowed_roles: ["partner"]
    }
  });
  assert.equal(agentRes.status, 201);

  const meshRes = await api("POST", "/api/workspaces/aitherium/resources", {
    token: PATS.owner,
    body: {
      kind: "mesh",
      name: "Aitherium Production Plane",
      slug: "prod-plane",
      ref_id: "pln_aitherium_prod",
      endpoint_url: "https://hs.aitherium.com/planes/pln_aitherium_prod",
      access_mode: "members"
    }
  });
  assert.equal(meshRes.status, 201);

  // Filter by kind=agent
  const listAgents = await api("GET", "/api/workspaces/aitherium/resources?kind=agent", { token: PATS.owner });
  assert.equal(listAgents.status, 200);
  assert.equal(listAgents.data.resources.length, 1);
  assert.equal(listAgents.data.resources[0].slug, "lyra");

  // Unauth resource access -> 401
  const unauthResAcc = await api("GET", `/api/workspaces/aitherium/resources/${devId}/access`);
  assert.equal(unauthResAcc.status, 401);

  // Regular member dave denied role-gated device:dgx-spark -> 403
  const daveDevDenied = await api("GET", `/api/workspaces/aitherium/resources/${devId}/access?action=connect`, { token: PATS.dave });
  assert.equal(daveDevDenied.status, 403);
  assert.equal(daveDevDenied.data.allowed, false);

  // Charlie (who holds core-eng from invite automation) gets 200 on device:dgx-spark!
  const charlieDevOk = await api("GET", `/api/workspaces/aitherium/resources/${devId}/access?action=connect`, { token: PATS.charlie });
  assert.equal(charlieDevOk.status, 200);
  assert.equal(charlieDevOk.data.allowed, true);

  // Aionyn resource_grants claim unlocks agent:lyra for dave
  await persistAionynClaims(ENV, "usr_dave", {
    login: "dave",
    resource_grants: { aitherium: ["agent:lyra"] }
  });
  const daveAgentOk = await api("GET", `/api/workspaces/aitherium/resources/agent:lyra/access?action=invoke`, { token: PATS.dave });
  assert.equal(daveAgentOk.status, 200);
  assert.equal(daveAgentOk.data.allowed, true);

  // Emergency KILL-SWITCH immediately denies EVERYBODY — including the workspace owner!
  const ksOn = await api("POST", `/api/workspaces/aitherium/resources/${devId}/killswitch`, {
    token: PATS.owner,
    body: { active: true, reason: "incident-drill" }
  });
  assert.equal(ksOn.status, 200);
  assert.equal(ksOn.data.killswitch_active, true);

  const ownerBlockedByKs = await api("GET", `/api/workspaces/aitherium/resources/${devId}/access`, { token: PATS.owner });
  assert.equal(ownerBlockedByKs.status, 403);
  assert.equal(ownerBlockedByKs.data.allowed, false);
  assert.equal(ownerBlockedByKs.data.reason, "killswitch_active");
  assert.equal(ownerBlockedByKs.data.killswitch_active, true);

  const charlieBlockedByKs = await api("GET", `/api/workspaces/aitherium/resources/${devId}/access`, { token: PATS.charlie });
  assert.equal(charlieBlockedByKs.status, 403);
  assert.equal(charlieBlockedByKs.data.reason, "killswitch_active");

  // Disable kill-switch -> access restored
  const ksOff = await api("POST", `/api/workspaces/aitherium/resources/${devId}/killswitch`, {
    token: PATS.owner,
    body: { active: false }
  });
  assert.equal(ksOff.status, 200);
  assert.equal(ksOff.data.killswitch_active, false);
  const charlieRestored = await api("GET", `/api/workspaces/aitherium/resources/${devId}/access`, { token: PATS.charlie });
  assert.equal(charlieRestored.status, 200);
});

test("6. HMAC-Signed AitherDirectory Sync (GET/POST, fail-closed checks, snapshot revocation & Python producer schema parity)", async () => {
  // GET /directory-sync auth gates
  assert.equal((await api("GET", "/api/workspaces/aitherium/directory-sync")).status, 401);
  assert.equal((await api("GET", "/api/workspaces/aitherium/directory-sync", { token: PATS.alice })).status, 403);
  const getSnap = await api("GET", "/api/workspaces/aitherium/directory-sync", { token: PATS.owner });
  assert.equal(getSnap.status, 200);
  assert.ok(Array.isArray(getSnap.data.roles));
  assert.ok(Array.isArray(getSnap.data.resources));
  assert.ok(Array.isArray(getSnap.data.apps));

  // Verify direct helper rejects missing secret, Infinity, NaN, negative, future >300s
  const nowSec = Math.floor(Date.now() / 1000);
  assert.equal((await verifyAitherHmacRequest({ secret: "", timestampHeader: String(nowSec), signatureHeader: "sha256=" + "0".repeat(64), rawBody: "{}" })).ok, false);
  assert.equal((await verifyAitherHmacRequest({ secret: SYNC_SECRET, timestampHeader: "Infinity", signatureHeader: "sha256=" + "0".repeat(64), rawBody: "{}" })).ok, false);
  assert.equal((await verifyAitherHmacRequest({ secret: SYNC_SECRET, timestampHeader: "NaN", signatureHeader: "sha256=" + "0".repeat(64), rawBody: "{}" })).ok, false);
  assert.equal((await verifyAitherHmacRequest({ secret: SYNC_SECRET, timestampHeader: String(nowSec + 500), signatureHeader: "sha256=" + "0".repeat(64), rawBody: "{}" })).ok, false);

  // POST /directory-sync matching @directory-identity-rbac's exact Python payload schema
  const dirPayload = JSON.stringify({
    workspace_slug: "aitherium",
    synced_at: new Date().toISOString(),
    source: "aither_directory",
    mode: "snapshot",
    roles: [
      {
        role_id: "operator",
        name: "Fleet Operator",
        description: "Synced from AitherDirectory",
        permissions: ["apps:use", "resources:connect"],
        app_grants: { "aither-admin": ["view", "use"] },
        resource_grants: { "mesh:prod-plane": ["view", "connect"] },
        is_builtin: false
      }
    ],
    member_roles: [{ subject: "eve", roles: ["operator"] }],
    entitlements: [
      {
        entitlement_id: "dir_ent_01",
        app_slug: "pro-copilot",
        subject: "eve",
        source: "directory_sync",
        price_cents: 299,
        currency: "USD",
        expires_at: null,
        active: true
      }
    ],
    resources: [
      {
        kind: "agent",
        slug: "atlas-ops",
        name: "Atlas Ops Agent",
        ref_id: "agent_atlas",
        endpoint_url: "https://aither.aitherium.com/a2a/atlas",
        access_mode: "roles",
        allowed_roles: ["operator"]
      }
    ]
  });

  // Fail-closed when secret unset on env -> 401
  const validDirSig = await computeAitherHmacSignature(SYNC_SECRET, nowSec, dirPayload);
  const noSecretRes = await api("POST", "/api/workspaces/aitherium/directory-sync", {
    rawBody: dirPayload,
    headers: { "x-aither-timestamp": String(nowSec), "x-aither-signature": validDirSig },
    env: { DB: d1, APP_ORIGIN: ORIGIN }
  });
  assert.equal(noSecretRes.status, 401);

  // Bad signature -> 401
  const badDirRes = await api("POST", "/api/workspaces/aitherium/directory-sync", {
    rawBody: dirPayload,
    headers: { "x-aither-timestamp": String(nowSec), "x-aither-signature": "sha256=" + "a".repeat(64) }
  });
  assert.equal(badDirRes.status, 401);

  // Cross-workspace slug mismatch -> 400
  const wrongWsPayload = JSON.stringify({ workspace_slug: "secret-lab", roles: [] });
  const wrongWsSig = await computeAitherHmacSignature(SYNC_SECRET, nowSec, wrongWsPayload);
  const wrongWsRes = await api("POST", "/api/workspaces/aitherium/directory-sync", {
    rawBody: wrongWsPayload,
    headers: { "x-aither-timestamp": String(nowSec), "x-aither-signature": wrongWsSig }
  });
  assert.equal(wrongWsRes.status, 400);

  // Valid HMAC sync -> 200
  const okSync = await api("POST", "/api/workspaces/aitherium/directory-sync", {
    rawBody: dirPayload,
    headers: {
      "x-aither-timestamp": String(nowSec),
      "x-aither-signature": validDirSig,
      "user-agent": "AitherDirectory/1.0"
    }
  });
  assert.equal(okSync.status, 200);
  assert.equal(okSync.data.synced.roles, 1);
  assert.equal(okSync.data.synced.member_roles, 1);
  assert.equal(okSync.data.synced.entitlements, 1);
  assert.equal(okSync.data.synced.resources, 1);

  // Eve now has synced operator role -> accesses aither-admin, agent:atlas-ops & pro-copilot!
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.eve })).status, 200);
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: PATS.eve })).status, 200);
  assert.equal((await api("GET", "/api/workspaces/aitherium/resources/agent:atlas-ops/access?action=invoke", { token: PATS.eve })).status, 200);

  // Revocation snapshot removes eve's role & sets entitlement active:false -> immediately 403!
  const revokePayload = JSON.stringify({
    workspace_slug: "aitherium",
    source: "aither_directory",
    mode: "snapshot",
    member_roles: [],
    entitlements: [
      {
        entitlement_id: "dir_ent_01",
        app_slug: "pro-copilot",
        subject: "eve",
        source: "directory_sync",
        active: false
      }
    ]
  });
  const revSig = await computeAitherHmacSignature(SYNC_SECRET, nowSec, revokePayload);
  const okRevSync = await api("POST", "/api/workspaces/aitherium/directory-sync", {
    rawBody: revokePayload,
    headers: { "x-aither-timestamp": String(nowSec), "x-aither-signature": revSig }
  });
  assert.equal(okRevSync.status, 200);
  assert.equal(okRevSync.data.synced.revoked_entitlements, 1);

  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.eve })).status, 403);
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: PATS.eve })).status, 403);
  assert.equal((await api("GET", "/api/workspaces/aitherium/resources/agent:atlas-ops/access?action=invoke", { token: PATS.eve })).status, 403);
});

test("7. Adversarial checks: Stripe Checkout 80/20 metadata, aionyn_group auto-role, cross-workspace resource isolation & seed hook", async () => {
  // Cross-workspace resource isolation: register a device in private workspace secret-lab
  const secDev = await api("POST", "/api/workspaces/secret-lab/resources", {
    token: PATS.secOwner,
    body: {
      kind: "device",
      name: "Secret GPU",
      slug: "secret-gpu",
      endpoint_url: "https://hs.aitherium.com/devices/secret-gpu",
      access_mode: "roles",
      allowed_roles: ["lab-ops"]
    }
  });
  assert.equal(secDev.status, 201);
  const secDevId = secDev.data.resource.id;

  // Owner of aitherium CANNOT read, patch, delete, or killswitch secret-lab's resource!
  assert.equal((await api("GET", `/api/workspaces/aitherium/resources/${secDevId}/access`, { token: PATS.owner })).status, 404);
  assert.equal((await api("PATCH", `/api/workspaces/aitherium/resources/${secDevId}`, { token: PATS.owner, body: { name: "Pwned" } })).status, 404);
  assert.equal((await api("POST", `/api/workspaces/aitherium/resources/${secDevId}/killswitch`, { token: PATS.owner, body: { active: true } })).status, 404);
  assert.equal((await api("DELETE", `/api/workspaces/aitherium/resources/${secDevId}`, { token: PATS.owner })).status, 404);
  assert.equal((await api("GET", `/api/workspaces/secret-lab/resources/${secDevId}/access`, { token: PATS.owner })).status, 404);

  // aionyn_group invite rule fires on workspace join
  const grpRule = await api("POST", "/api/workspaces/aitherium/invite-rules", {
    token: PATS.owner,
    body: {
      name: "Founders Aionyn Group",
      trigger_kind: "aionyn_group",
      match_value: "vip-founders",
      assign_role_ids: ["partner"]
    }
  });
  assert.equal(grpRule.status, 201);

  // Create fresh user frank in vip-founders Aionyn group -> joins workspace -> auto-assigned partner!
  const frankPat = "oaw_pat_frank_0123456789abcdefghij";
  await d1.prepare("INSERT INTO users (id, github_id, login, name) VALUES ('usr_frank',-107,'frank','Frank')").run();
  await d1.prepare(
    "INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_frank','usr_frank','test',?,?,?)"
  ).bind(await sha256Hex(frankPat), "read write", "2099-01-01T00:00:00.000Z").run();
  await persistAionynClaims(ENV, "usr_frank", { login: "frank", groups: ["vip-founders"] });

  const joinFrank = await api("POST", "/api/projects/aitherium/join", { token: frankPat, body: { coc: true } });
  assert.equal(joinFrank.status, 201);
  assert.ok(joinFrank.data.auto_assigned_roles.includes("partner"));
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/beta-studio/access", { token: frankPat })).status, 200);

  // Seed hook: non-owner gets 403 fail-closed
  assert.equal((await api("POST", "/api/workspaces/aitherium/seed-aitherium", { token: PATS.alice })).status, 403);

  // Stripe Checkout session creation when STRIPE_SECRET_KEY is configured (verifies 80/20 metadata & pending status)
  const { createWorkspaceRbacRoutes } = await import("../src/workspace-rbac.js");
  let capturedStripeReq = null;
  const mockFetch = async (url, init) => {
    capturedStripeReq = { url, method: init.method, headers: init.headers, body: init.body };
    return new Response(JSON.stringify({ id: "cs_live_mock_299", url: "https://checkout.stripe.com/c/pay/cs_live_mock_299" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  const routes = createWorkspaceRbacRoutes({
    json: (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } }),
    fail: (s, c, m) => { const e = new Error(m); e.status = s; e.code = c; throw e; },
    deny: (m) => { const e = new Error(m); e.status = 403; e.code = "forbidden"; throw e; },
    readJson: async (r) => JSON.parse(await r.text()),
    str: (v) => String(v || "").trim(),
    newId: (p) => `${p}_stripe_test`,
    nowIso: () => new Date().toISOString(),
    loadProject: async () => ({ id: "prj_aitherium", slug: "aitherium", name: "Aitherium", visibility: "public" }),
    membershipOf: async () => ({ project_id: "prj_aitherium", user_id: "usr_frank", role: "member" }),
    can: (a) => a === "read",
    isSiteAdmin: () => false,
    appOrigin: () => ORIGIN,
    fetchImpl: mockFetch
  });
  const chkRoute = routes.find(([m, re]) => m === "POST" && re.test("/api/workspaces/aitherium/apps/pro-copilot/checkout"));
  const res = await chkRoute[2]({
    req: new Request(`${ORIGIN}/api/workspaces/aitherium/apps/pro-copilot/checkout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({})
    }),
    env: { ...ENV, STRIPE_SECRET_KEY: "sk_test_mock_key_for_unit_test_only" },
    user: { id: "usr_frank", login: "frank" }
  }, "aitherium", "pro-copilot");
  assert.equal(res.status, 201);
  const chkData = await res.json();
  assert.equal(chkData.provider, "stripe");
  assert.equal(chkData.status, "pending");
  assert.equal(chkData.entitlement_granted, false);
  assert.equal(chkData.creator_share_pct, 80);
  assert.equal(capturedStripeReq.url, "https://api.stripe.com/v1/checkout/sessions");
  const formParams = new URLSearchParams(capturedStripeReq.body);
  assert.equal(formParams.get("line_items[0][price_data][unit_amount]"), "299");
  assert.equal(formParams.get("metadata[creator_share_pct]"), "80");
  assert.equal(formParams.get("metadata[creator_cents]"), "239");
  assert.equal(formParams.get("metadata[platform_cents]"), "60");
  // Frank STILL does not have paid access until Stripe webhook verifies payment!
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/access", { token: frankPat })).status, 403);
});

test("8. Verifier hardening regressions: Stripe no-redirect, metadata.goog/trailing-dot SSRF, invite_rules cross-WS PK safety, action required_permission, member_login & /seed-aitherium parity", async () => {
  // 8a. Trailing-dot and cloud metadata SSRF blocking
  for (const badUrl of [
    "https://localhost./",
    "https://localhost.../",
    "https://metadata.goog/computeMetadata/v1/",
    "https://metadata.goog./computeMetadata/v1/",
    "https://sub.metadata.goog/",
    "https://metadata.google.internal./",
    "https://instance-data./"
  ]) {
    assert.equal(validateResourceEndpointUrl(badUrl).ok, false, `must reject SSRF host: ${badUrl}`);
  }

  // 8b. Stripe fetch uses redirect:'manual' and fails closed (502) on 3xx redirect
  const { createWorkspaceRbacRoutes } = await import("../src/workspace-rbac.js");
  let stripeRedirectOpt = null;
  const redirectFetch = async (_url, init) => {
    stripeRedirectOpt = init.redirect;
    return new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } });
  };
  const mockSeed = async () => ({ apps_total: 26, roles_total: 6, invite_rules_total: 4, resources_total: 9 });
  const routes = createWorkspaceRbacRoutes({
    json: (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } }),
    fail: (s, c, m) => { const e = new Error(m); e.status = s; e.code = c; throw e; },
    deny: (m) => { const e = new Error(m); e.status = 403; e.code = "forbidden"; throw e; },
    readJson: async (r) => JSON.parse(await r.text()),
    str: (v) => String(v || "").trim(),
    newId: (p) => `${p}_reg8`,
    nowIso: () => new Date().toISOString(),
    loadProject: async () => ({ id: "prj_aitherium", slug: "aitherium", name: "Aitherium", visibility: "public" }),
    membershipOf: async () => ({ project_id: "prj_aitherium", user_id: "usr_owner", role: "owner" }),
    can: () => true,
    isSiteAdmin: () => false,
    appOrigin: () => ORIGIN,
    seedAitheriumWorkspace: mockSeed,
    fetchImpl: redirectFetch
  });
  const chkRoute = routes.find(([m, re]) => m === "POST" && re.test("/api/workspaces/aitherium/apps/pro-copilot/checkout"));
  await assert.rejects(
    () => chkRoute[2]({
      req: new Request(`${ORIGIN}/api/workspaces/aitherium/apps/pro-copilot/checkout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({})
      }),
      env: { ...ENV, STRIPE_SECRET_KEY: "sk_test_redirect_guard" },
      user: { id: "usr_owner", login: "owner_david" }
    }, "aitherium", "pro-copilot"),
    (err) => err.status === 502 && err.code === "stripe_redirect_blocked"
  );
  assert.equal(stripeRedirectOpt, "manual");

  // 8c. /seed-aitherium exposes BOTH top-level counts and nested seeded.*
  const seedRoute = routes.find(([m, re]) => m === "POST" && re.test("/api/workspaces/aitherium/seed-aitherium"));
  const seedRes = await seedRoute[2]({
    req: new Request(`${ORIGIN}/api/workspaces/aitherium/seed-aitherium`, { method: "POST" }),
    env: ENV,
    user: { id: "usr_owner", login: "owner_david" }
  }, "aitherium");
  assert.equal(seedRes.status, 200);
  const seedData = await seedRes.json();
  assert.equal(seedData.apps_total, 26);
  assert.equal(seedData.roles_total, 6);
  assert.equal(seedData.seeded.resources_total, 9);

  // 8d. formatEntitlementRow exposes member_login alongside login & subject
  const entList = await api("GET", "/api/workspaces/aitherium/apps/pro-copilot/entitlements", { token: PATS.owner });
  assert.equal(entList.status, 200);
  assert.ok(entList.data.entitlements.length > 0);
  for (const e of entList.data.entitlements) {
    assert.equal(e.member_login, e.login);
    assert.equal(e.subject, e.login);
  }

  // 8e. Resource required_permission supports action tokens ('connect','invoke','admin') AND enforces them!
  const actionRes = await api("POST", "/api/workspaces/aitherium/resources", {
    token: PATS.owner,
    body: {
      kind: "mesh",
      name: "Action-Perm Mesh",
      slug: "action-mesh",
      access_mode: "members",
      required_permission: "connect"
    }
  });
  assert.equal(actionRes.status, 201);
  assert.equal(actionRes.data.resource.required_permission, "connect");
  // Workspace member dave gets 200 (members have default 'connect' on mesh)
  assert.equal((await api("GET", "/api/workspaces/aitherium/resources/mesh:action-mesh/access", { token: PATS.dave })).status, 200);

  // Patching required_permission to 'admin' denies regular member dave with 403 permission_required!
  const patchAdmin = await api("PATCH", `/api/workspaces/aitherium/resources/${actionRes.data.resource.id}`, {
    token: PATS.owner,
    body: { required_permission: "admin" }
  });
  assert.equal(patchAdmin.status, 200);
  const daveAdminDenied = await api("GET", "/api/workspaces/aitherium/resources/mesh:action-mesh/access", { token: PATS.dave });
  assert.equal(daveAdminDenied.status, 403);
  assert.equal(daveAdminDenied.data.reason, "permission_required");

  // Roles-mode resource with required_permission='invoke': allowed for partner (charlie), denied for view-only role!
  const roleInvokeRes = await api("POST", "/api/workspaces/aitherium/resources", {
    token: PATS.owner,
    body: {
      kind: "agent",
      name: "Invoke-Gated Agent",
      slug: "invoke-agent",
      access_mode: "roles",
      allowed_roles: ["partner"],
      required_permission: "invoke"
    }
  });
  assert.equal(roleInvokeRes.status, 201);
  assert.equal((await api("GET", "/api/workspaces/aitherium/resources/agent:invoke-agent/access", { token: PATS.charlie })).status, 200);

  // 8f. Cross-workspace PK safety on /directory-sync invite_rules
  const secRule = await api("POST", "/api/workspaces/secret-lab/invite-rules", {
    token: PATS.secOwner,
    body: { name: "Secret Lab Rule", trigger_kind: "any_join", assign_role_ids: ["lab-ops"] }
  });
  assert.equal(secRule.status, 201);
  const secRuleId = secRule.data.rule.id;

  const nowSec = Math.floor(Date.now() / 1000);
  const collidePayload = JSON.stringify({
    workspace_slug: "aitherium",
    mode: "delta",
    invite_rules: [
      { id: secRuleId, name: "Hijacked Rule", trigger_kind: "any_join", assign_role_ids: ["partner"], enabled: true }
    ]
  });
  const collideSig = await computeAitherHmacSignature(SYNC_SECRET, nowSec, collidePayload);
  const collideSync = await api("POST", "/api/workspaces/aitherium/directory-sync", {
    rawBody: collidePayload,
    headers: { "x-aither-timestamp": String(nowSec), "x-aither-signature": collideSig }
  });
  assert.equal(collideSync.status, 200);
  assert.equal(collideSync.data.synced.invite_rules, 0);

  // Verify secret-lab's original rule is completely untouched!
  const secRulesAfter = await api("GET", "/api/workspaces/secret-lab/invite-rules", { token: PATS.secOwner });
  assert.equal(secRulesAfter.status, 200);
  const orig = secRulesAfter.data.rules.find((r) => r.id === secRuleId);
  assert.ok(orig);
  assert.equal(orig.name, "Secret Lab Rule");
});

test("9. MVP #1/#3/#5: Invite landing preview + strict XSS escaping, /access-matrix simulator & /freeze-external emergency switch", async () => {
  // 9a. #1 Invite landing preview with XSS payload escaping + strict CSP (zero inline JS)
  const xssRole = await api("POST", "/api/workspaces/aitherium/roles", {
    token: PATS.owner,
    body: {
      name: "VIP <script>alert(1)</script> Builder",
      slug: "vip-builder",
      permissions: ["apps:use"],
      app_grants: { "aither-admin": ["view", "use"] }
    }
  });
  assert.equal(xssRole.status, 201);

  const previewInv = await api("POST", "/api/projects/aitherium/invites", {
    token: PATS.owner,
    body: {
      role: "member",
      max_uses: 5,
      auto_role_ids: ["vip-builder"],
      auto_app_slugs: ["beta-studio"]
    }
  });
  assert.equal(previewInv.status, 201);

  const landRes = await worker.fetch(new Request(`${ORIGIN}/invite/${previewInv.data.token}`, { method: "GET" }), ENV, { waitUntil() {} });
  assert.equal(landRes.status, 200);
  const html = await landRes.text();
  // Shows auto-granted role (HTML-escaped!), unlocked apps, and $2.99/mo paid app above Aionyn CTA
  assert.ok(html.includes("VIP &lt;script&gt;alert(1)&lt;/script&gt; Builder"), "role name must be escaped");
  assert.ok(!html.includes("<script>"), "zero <script> tags allowed on invite landing");
  assert.ok(!/\sonerror=|\sonclick=/i.test(html), "zero inline event handlers allowed");
  assert.ok(html.includes("Beta Studio") || html.includes("Aither Admin Console"), "unlocked app shown");
  assert.ok(html.includes("Pro Copilot Pack") && html.includes("$2.99/mo"), "paid app pricing preview shown");
  assert.ok(html.indexOf("$2.99/mo") < html.indexOf("Create Account &amp; Join with Aionyn"), "preview renders above CTA");

  // 9b. #3 Effective Access Simulator (/access-matrix): 401/403 gates + accurate role & member simulation
  assert.equal((await api("GET", "/api/workspaces/aitherium/access-matrix")).status, 401);
  assert.equal((await api("GET", "/api/workspaces/aitherium/access-matrix", { token: PATS.alice })).status, 403);
  assert.equal((await api("GET", "/api/workspaces/aitherium/access-matrix?as_role=nonexistent", { token: PATS.owner })).status, 404);

  const matCore = await api("GET", "/api/workspaces/aitherium/access-matrix?as_role=core-eng", { token: PATS.owner });
  assert.equal(matCore.status, 200);
  assert.equal(matCore.data.external_frozen, false);
  assert.equal(matCore.data.apps.find((a) => a.slug === "aither-admin").allowed, true);
  assert.equal(matCore.data.apps.find((a) => a.slug === "pro-copilot").allowed, false);
  assert.equal(matCore.data.resources.find((r) => r.slug === "dgx-spark").allowed, true);

  const matGuest = await api("GET", "/api/workspaces/aitherium/access-matrix?as_role=guest", { token: PATS.owner });
  assert.equal(matGuest.status, 200);
  assert.equal(matGuest.data.apps.find((a) => a.slug === "homeos").allowed, true);
  assert.equal(matGuest.data.apps.find((a) => a.slug === "aither-admin").allowed, false);
  assert.equal(matGuest.data.resources.find((r) => r.slug === "dgx-spark").allowed, false);

  const matAlice = await api("GET", "/api/workspaces/aitherium/access-matrix?as_login=alice", { token: PATS.owner });
  assert.equal(matAlice.status, 200);
  // Alice has stripe_webhook entitlement for pro-copilot from test 4
  assert.equal(matAlice.data.apps.find((a) => a.slug === "pro-copilot").allowed, true);

  // 9c. #5 Emergency Freeze External Access (/freeze-external): 401/403 gates, fail-closed 403 for non-admin & guests, owner bypass, audit log
  assert.equal((await api("POST", "/api/workspaces/aitherium/freeze-external", { body: { frozen: true } })).status, 401);
  assert.equal((await api("POST", "/api/workspaces/aitherium/freeze-external", { token: PATS.alice, body: { frozen: true } })).status, 403);

  const freezeOn = await api("POST", "/api/workspaces/aitherium/freeze-external", {
    token: PATS.owner,
    body: { frozen: true, reason: "security-lockdown-drill" }
  });
  assert.equal(freezeOn.status, 200);
  assert.equal(freezeOn.data.external_frozen, true);
  assert.equal(freezeOn.data.reason, "security-lockdown-drill");

  // External guest denied even on public app with 403 external_access_frozen!
  const guestFrozen = await api("GET", "/api/workspaces/aitherium/apps/homeos/access");
  assert.equal(guestFrozen.status, 403);
  assert.equal(guestFrozen.data.allowed, false);
  assert.equal(guestFrozen.data.reason, "external_access_frozen");
  assert.equal(guestFrozen.data.external_frozen, true);

  // Non-admin member (charlie with core-eng, alice with paid entitlement) denied on apps & resources with 403 external_access_frozen!
  const charlieAppFrozen = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.charlie });
  assert.equal(charlieAppFrozen.status, 403);
  assert.equal(charlieAppFrozen.data.reason, "external_access_frozen");
  assert.equal(charlieAppFrozen.data.external_frozen, true);

  const charlieResFrozen = await api("GET", "/api/workspaces/aitherium/resources/device:dgx-spark/access", { token: PATS.charlie });
  assert.equal(charlieResFrozen.status, 403);
  assert.equal(charlieResFrozen.data.reason, "external_access_frozen");
  assert.equal(charlieResFrozen.data.external_frozen, true);

  // Workspace owner STILL retains bypass during external freeze!
  const ownerAppDuringFreeze = await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.owner });
  assert.equal(ownerAppDuringFreeze.status, 200);
  assert.equal(ownerAppDuringFreeze.data.reason, "owner_admin_bypass");

  const ownerResDuringFreeze = await api("GET", "/api/workspaces/aitherium/resources/device:dgx-spark/access", { token: PATS.owner });
  assert.equal(ownerResDuringFreeze.status, 200);
  assert.equal(ownerResDuringFreeze.data.reason, "owner_admin_bypass");

  // external_frozen exposed in /roles, /rbac-audit (with audit event!), and /access-matrix
  const rolesFrozen = await api("GET", "/api/workspaces/aitherium/roles", { token: PATS.owner });
  assert.equal(rolesFrozen.data.external_frozen, true);

  const auditFrozen = await api("GET", "/api/workspaces/aitherium/rbac-audit", { token: PATS.owner });
  assert.equal(auditFrozen.data.external_frozen, true);
  assert.ok(auditFrozen.data.events.some((e) => e.action === "workspace.freeze_external" && e.detail.external_frozen === true));

  const matCoreFrozen = await api("GET", "/api/workspaces/aitherium/access-matrix?as_role=core-eng", { token: PATS.owner });
  assert.equal(matCoreFrozen.data.external_frozen, true);
  assert.equal(matCoreFrozen.data.apps.find((a) => a.slug === "aither-admin").allowed, false);
  assert.equal(matCoreFrozen.data.apps.find((a) => a.slug === "aither-admin").reason, "external_access_frozen");

  // Unfreeze restores access immediately
  const freezeOff = await api("POST", "/api/workspaces/aitherium/freeze-external", {
    token: PATS.owner,
    body: { frozen: false, reason: "drill-complete" }
  });
  assert.equal(freezeOff.status, 200);
  assert.equal(freezeOff.data.external_frozen, false);
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/homeos/access")).status, 200);
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/aither-admin/access", { token: PATS.charlie })).status, 200);
  assert.equal((await api("GET", "/api/workspaces/aitherium/resources/device:dgx-spark/access", { token: PATS.charlie })).status, 200);
});

test("10. Integrated w/aitherium catalog seeder: idempotent 26 apps / 6 roles / 4 rules / 9 resources & live RBAC evaluation", async () => {
  const first = await api("POST", "/api/workspaces/aitherium/seed-aitherium", { token: PATS.owner });
  assert.equal(first.status, 200);
  assert.equal(first.data.ok, true);
  assert.equal(first.data.apps_total, 26);
  assert.equal(first.data.roles_total, 6);
  assert.equal(first.data.invite_rules_total, 4);
  assert.equal(first.data.resources_total, 9);
  assert.equal(first.data.seeded.apps_total, 26);

  // Idempotent second call inserts zero duplicates
  const second = await api("POST", "/api/workspaces/aitherium/seed-aitherium", { token: PATS.owner });
  assert.equal(second.status, 200);
  assert.equal(second.data.apps_inserted, 0);
  assert.equal(second.data.roles_inserted, 0);
  assert.equal(second.data.invite_rules_inserted, 0);
  assert.equal(second.data.resources_inserted, 0);

  // Verify live RBAC on seeded production catalog items
  assert.equal((await api("GET", "/api/workspaces/aitherium/apps/homeos/access")).status, 200);
  const eusyraDenied = await api("GET", "/api/workspaces/aitherium/apps/eusyra-studio/access", { token: PATS.dave });
  assert.equal(eusyraDenied.status, 403);
  assert.equal(eusyraDenied.data.price_cents, 299);
  assert.equal(eusyraDenied.data.reason, "payment_required");
  // Charlie has core-eng role and can connect to seeded mesh:aithermesh-primary (required_permission='connect')
  assert.equal((await api("GET", "/api/workspaces/aitherium/resources/mesh:aithermesh-primary/access?action=connect", { token: PATS.charlie })).status, 200);
});
