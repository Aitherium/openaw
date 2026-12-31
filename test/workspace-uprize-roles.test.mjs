import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

import {
  UPRIZE_COMPOSITE_PROFILE_ID,
  UPRIZE_ROLE_IDS,
  UPRIZE_ROLES_OPENAPI_PATHS,
  createUprizeRolesRoutes,
  ensureUprizeRolesTables,
  isValidIpv4Cidr,
  validateRoleConfig,
} from "../src/workspace-uprize-roles.js";

const PY_SQLITE_BRIDGE = `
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
        else:
            out = {"ok": False, "error": "unknown op"}
    except Exception as e:
        out = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function createSqliteD1() {
  const proc = spawn("python3", ["-c", PY_SQLITE_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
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
  const call = (payload) =>
    new Promise((resolveFn, rejectFn) => {
      pending.push({
        resolve: (res) => (res.ok ? resolveFn(res) : rejectFn(new Error(res.error || "sqlite error"))),
      });
      proc.stdin.write(JSON.stringify(payload) + "\n");
    });

  return {
    exec: (sql) => call({ op: "exec", sql }),
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) {
          args = a;
          return stmt;
        },
        async run() {
          const r = await call({ op: "query", mode: "run", sql, args });
          return { success: true, meta: { changes: r.changes || 0 } };
        },
        async first() {
          const r = await call({ op: "query", mode: "first", sql, args });
          return r.result ?? null;
        },
        async all() {
          const r = await call({ op: "query", mode: "all", sql, args });
          return { results: r.results || [] };
        },
      };
      return stmt;
    },
    close() {
      try {
        proc.stdin.end();
        proc.kill();
      } catch {}
    },
  };
}

class HttpFail extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function makeHarness(DB) {
  let seq = 1;
  const auditEvents = [];

  const deps = {
    json: (data, status = 200, headers = {}) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { "content-type": "application/json", ...headers },
      }),
    fail: (status, code, message) => {
      throw new HttpFail(status, code, message);
    },
    deny: (message) => {
      throw new HttpFail(403, "forbidden", message);
    },
    one: async (env, sql, ...b) => env.DB.prepare(sql).bind(...b).first(),
    all: async (env, sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results || [],
    run: async (env, sql, ...b) => env.DB.prepare(sql).bind(...b).run(),
    newId: (p) => `${p}_${seq++}`,
    nowIso: () => "2026-12-29T16:00:00.000Z",
    readJson: async (req) => {
      const txt = await req.text();
      return txt ? JSON.parse(txt) : {};
    },
    isSiteAdmin: (u) => Boolean(u && u.is_site_admin),
    loadProject: async (env, slug) => {
      const row = await env.DB.prepare("SELECT * FROM projects WHERE LOWER(slug) = ?")
        .bind(String(slug || "").toLowerCase())
        .first();
      if (!row) throw new HttpFail(404, "not_found", "Project not found");
      return row;
    },
    membershipOf: async (env, projectId, userId) => {
      if (!userId) return null;
      return env.DB.prepare("SELECT * FROM memberships WHERE project_id = ? AND user_id = ?")
        .bind(projectId, userId)
        .first();
    },
    can: (action, { user, membership, project }) => {
      if (user && user.is_site_admin) return true;
      if (action === "read") {
        if (project.visibility === "private") {
          return Boolean(membership && !membership.banned_at);
        }
        return true;
      }
      if (action === "lead") {
        return Boolean(membership && !membership.banned_at && ["owner", "lead"].includes(membership.role));
      }
      return false;
    },
    audit: async (_env, evt) => {
      auditEvents.push(evt);
    },
  };

  const routes = createUprizeRolesRoutes(deps);

  async function dispatch(method, path, { user = null, body = null } = {}) {
    const url = new URL(`https://www.openaw.org${path}`);
    const req = new Request(url.toString(), {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const [m, re, handler] of routes) {
      if (m !== method) continue;
      const match = url.pathname.match(re);
      if (!match) continue;
      try {
        const res = await handler({ req, env: { DB }, url, user }, ...match.slice(1));
        return { status: res.status, data: await res.json() };
      } catch (err) {
        if (err instanceof HttpFail) {
          return { status: err.status, data: { ok: false, error: err.code, message: err.message } };
        }
        throw err;
      }
    }
    return { status: 404, data: { ok: false, error: "route_not_found" } };
  }

  return { dispatch, auditEvents };
}

test("UprizeOS Sovereign Roles Control Plane (Real SQLite D1): auth, ACL, Plane 2 deps, audit & Quadlet export", async (t) => {
  const DB = createSqliteD1();
  t.after(() => DB.close());

  await DB.exec(`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public'
    );
    CREATE TABLE memberships (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      banned_at TEXT,
      PRIMARY KEY (project_id, user_id)
    );
    INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_occ', 'occupysaas', 'OccupySaaS', 'public');
    INSERT INTO projects (id, slug, name, visibility) VALUES ('proj_priv', 'secret-vault', 'Secret Vault', 'private');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_occ', 'u_lead', 'lead');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_occ', 'u_member', 'member');
    INSERT INTO memberships (project_id, user_id, role, banned_at) VALUES ('proj_occ', 'u_banned', 'lead', '2026-12-01T00:00:00Z');
    INSERT INTO memberships (project_id, user_id, role) VALUES ('proj_priv', 'u_priv_owner', 'owner');
  `);

  await ensureUprizeRolesTables({ DB });
  const { dispatch, auditEvents } = makeHarness(DB);

  const lead = { id: "u_lead", login: "tom" };
  const member = { id: "u_member", login: "alice" };
  const banned = { id: "u_banned", login: "mallory" };
  const outsider = { id: "u_outsider", login: "eve" };
  const privOwner = { id: "u_priv_owner", login: "owner" };

  // 1. Unauthenticated read -> 401; Private Space non-member -> 404 (no existence leak);
  //    Public Space signed-in non-member -> 403 on list/audit/export/single (no posture/bundle leak)
  const unauth = await dispatch("GET", "/api/projects/occupysaas/uprize-roles");
  assert.equal(unauth.status, 401);

  const privLeak = await dispatch("GET", "/api/projects/secret-vault/uprize-roles", { user: outsider });
  assert.equal(privLeak.status, 404);

  for (const pubPath of [
    "/api/projects/occupysaas/uprize-roles",
    "/api/projects/occupysaas/uprize-roles/audit",
    "/api/projects/occupysaas/uprize-roles/export",
    "/api/projects/occupysaas/uprize-roles/secure-secrets",
  ]) {
    const outRes = await dispatch("GET", pubPath, { user: outsider });
    assert.equal(outRes.status, 403, `outsider must get 403 on ${pubPath}`);
  }

  const privOk = await dispatch("GET", "/api/projects/secret-vault/uprize-roles", { user: privOwner });
  assert.equal(privOk.status, 200);
  assert.equal(privOk.data.can_manage, true);

  // 2. Authenticated member can read (200, can_manage=false) but cannot write (403)
  const memberList = await dispatch("GET", "/api/projects/occupysaas/uprize-roles", { user: member });
  assert.equal(memberList.status, 200);
  assert.equal(memberList.data.can_manage, false);
  assert.deepEqual(
    memberList.data.roles.map((r) => r.id),
    [...UPRIZE_ROLE_IDS]
  );
  assert.equal(memberList.data.posture.overall_status, "unconfigured");

  const memberWrite = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/secure-secrets", {
    user: member,
    body: { enabled: true },
  });
  assert.equal(memberWrite.status, 403);

  const bannedWrite = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/secure-secrets", {
    user: banned,
    body: { enabled: true },
  });
  assert.equal(bannedWrite.status, 403);

  // 3. Plane 2 dependency enforcement: enabling ai-governance before secure-secrets fails with 409
  const missingDep = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/ai-governance", {
    user: lead,
    body: { enabled: true },
  });
  assert.equal(missingDep.status, 409);
  assert.equal(missingDep.data.error, "missing_dependency");

  // 4. Reject plaintext secret values & weakened security invariants
  const secretAttempt = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/secure-secrets", {
    user: lead,
    body: {
      enabled: true,
      config: { AITHER_LOCKBOX_MASTER_SEAL: "super-secret-plaintext" },
    },
  });
  assert.equal(secretAttempt.status, 400);
  assert.match(secretAttempt.data.message, /Plane 2 secret reference/);

  const badEgress = validateRoleConfig("ai-governance", { AITHER_EGRESS_BUDGET_USD: 25 });
  assert.equal(badEgress.ok, false);

  const badPorts = validateRoleConfig("secure-networking", { AITHER_ZERO_EXPOSED_PORTS: false });
  assert.equal(badPorts.ok, false);

  // Strict IPv4 CIDR validation (0..255 octets, no octal leading zeros, 0..32 prefix)
  assert.equal(isValidIpv4Cidr("10.66.0.0/24"), true);
  assert.equal(isValidIpv4Cidr("100.64.0.0/10"), true);
  assert.equal(isValidIpv4Cidr("0.0.0.0/0"), true);
  for (const badCidr of [
    "999.999.999.999/99",
    "10.0.0.1/33",
    "010.66.0.0/24",
    "10.66.0.256/24",
    "10.66.0.0/08",
    "10.66.0/24",
    "not-a-cidr",
  ]) {
    assert.equal(isValidIpv4Cidr(badCidr), false, `must reject invalid CIDR ${badCidr}`);
    assert.equal(
      validateRoleConfig("secure-networking", { AITHER_WG_SUBNET: badCidr }).ok,
      false,
      `validateRoleConfig must reject ${badCidr}`
    );
  }

  // 5. Enable Plane 2 secure-secrets cleanly, then ai-governance
  const enSec = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/secure-secrets", {
    user: lead,
    body: { enabled: true, config: { AITHER_KEY_ROTATION_DAYS: 30 } },
  });
  assert.equal(enSec.status, 200);
  assert.equal(enSec.data.role.enabled, true);
  assert.equal(enSec.data.role.plane, "plane2-isolated");
  assert.equal(enSec.data.receipt.receipt_sha256.length, 64);

  const enGov = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/ai-governance", {
    user: lead,
    body: { enabled: true, config: { AITHER_DEFAULT_TRUST_TIER: "T2" } },
  });
  assert.equal(enGov.status, 200);
  assert.equal(enGov.data.role.config.AITHER_DEFAULT_TRUST_TIER, "T2");

  // 6. Disabling secure-secrets while ai-governance is enabled -> 409 role_dependency_active
  const disableConflict = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/secure-secrets", {
    user: lead,
    body: { enabled: false },
  });
  assert.equal(disableConflict.status, 409);
  assert.equal(disableConflict.data.error, "role_dependency_active");

  // 7. Apply composite uprizeos-sovereign-hydra profile: first with audit-mode warning to verify
  //    persisted DB posture_status/audit_score matches computed posture, then full sovereign_ready
  const applyWarn = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/profile", {
    user: lead,
    body: {
      profile: UPRIZE_COMPOSITE_PROFILE_ID,
      enabled: true,
      role_configs: { "ai-governance": { AITHER_HYDRA_DECISION_CARDS: "audit" } },
    },
  });
  assert.equal(applyWarn.status, 200);
  const govDbRow = await DB.prepare(
    "SELECT posture_status, audit_score FROM workspace_uprize_roles WHERE project_id = ? AND role_id = ?"
  )
    .bind("proj_occ", "ai-governance")
    .first();
  assert.equal(govDbRow.posture_status, "warning");
  assert.equal(govDbRow.audit_score, 85);

  const applyProf = await dispatch("PUT", "/api/projects/occupysaas/uprize-roles/profile", {
    user: lead,
    body: {
      profile: UPRIZE_COMPOSITE_PROFILE_ID,
      enabled: true,
      role_configs: { "ai-governance": { AITHER_HYDRA_DECISION_CARDS: "enforce" } },
    },
  });
  assert.equal(applyProf.status, 200);
  assert.equal(applyProf.data.posture.overall_status, "sovereign_ready");
  assert.equal(applyProf.data.posture.overall_score, 100);
  assert.equal(applyProf.data.posture.enabled_count, 4);
  assert.equal(applyProf.data.posture.plane2_isolated, true);
  const govDbHealthy = await DB.prepare(
    "SELECT posture_status, audit_score FROM workspace_uprize_roles WHERE project_id = ? AND role_id = ?"
  )
    .bind("proj_occ", "ai-governance")
    .first();
  assert.equal(govDbHealthy.posture_status, "healthy");
  assert.equal(govDbHealthy.audit_score, 100);

  // 8. Persist explicit posture audit & read audit history
  const postAudit = await dispatch("POST", "/api/projects/occupysaas/uprize-roles/audit", {
    user: lead,
  });
  assert.equal(postAudit.status, 200);
  assert.equal(postAudit.data.receipt.receipt_sha256.length, 64);

  const getAudit = await dispatch("GET", "/api/projects/occupysaas/uprize-roles/audit", {
    user: member,
  });
  assert.equal(getAudit.status, 200);
  assert.ok(getAudit.data.audit_history.length >= 4);
  assert.ok(auditEvents.length >= 3);

  // 9. Inspect single role endpoint & 404 for unknown role
  const single = await dispatch("GET", "/api/projects/occupysaas/uprize-roles/secure-storage", {
    user: member,
  });
  assert.equal(single.status, 200);
  assert.equal(single.data.role.id, "secure-storage");
  assert.equal(single.data.role.enabled, true);

  const unknownRole = await dispatch("GET", "/api/projects/occupysaas/uprize-roles/not-a-role", {
    user: member,
  });
  assert.equal(unknownRole.status, 404);

  // 10. Export hardened awnix-role Quadlet/systemd bundle
  const exp = await dispatch("GET", "/api/projects/occupysaas/uprize-roles/export", {
    user: member,
  });
  assert.equal(exp.status, 200);
  const bundle = exp.data.bundle;
  assert.equal(bundle.schema, "uprizeos-awnix-bundle/v1");
  assert.equal(bundle.profile, UPRIZE_COMPOSITE_PROFILE_ID);
  assert.equal(bundle.bundle_sha256.length, 64);
  assert.deepEqual(bundle.roles, [
    "secure-secrets",
    "ai-governance",
    "secure-networking",
    "secure-storage",
  ]);
  assert.equal(bundle.install_commands.length, 4);

  // Verify every exported .container file enforces loopback-only, NoNewPrivileges, ReadOnly,
  // and strict Plane 2 isolation for Trustd/Lockbox
  const containerFiles = Object.entries(bundle.files).filter(([k]) => k.endsWith(".container"));
  assert.equal(containerFiles.length, 8);
  for (const [path, content] of containerFiles) {
    assert.ok(!content.includes("0.0.0.0"), `${path} must never bind 0.0.0.0`);
    assert.ok(content.includes("PublishPort=127.0.0.1:"), `${path} must bind loopback`);
    assert.ok(content.includes("NoNewPrivileges=true"), `${path} missing NoNewPrivileges=true`);
    assert.ok(content.includes("ReadOnly=true"), `${path} missing ReadOnly=true`);
    assert.ok(content.includes("DropCapability=ALL"), `${path} missing DropCapability=ALL`);
    if (path.includes("secure-secrets/")) {
      assert.ok(content.includes("Slice=aither-plane2-secrets.slice"), `${path} must use Plane 2 slice`);
      assert.ok(content.includes("PodmanArgs=--ipc=private"), `${path} must isolate IPC`);
      assert.ok(content.includes("PodmanArgs=--pid=private"), `${path} must isolate PID`);
      assert.ok(content.includes("AITHER_ALLOW_INFERENCE_COLOCATION=false"));
    } else {
      assert.ok(!content.includes("/var/lib/aither-secrets"), `${path} must not mount Plane 2 secrets`);
    }
  }

  // Exported env file for secure-secrets never writes secret values
  const secEnv = bundle.files["etc/aither/roles/secure-secrets.env"];
  assert.ok(secEnv.includes("# AITHER_LOCKBOX_MASTER_SEAL: Plane 2 vault key"));
  assert.ok(!secEnv.includes("super-secret-plaintext"));

  // OpenAPI descriptors cover all control plane endpoints
  assert.ok(UPRIZE_ROLES_OPENAPI_PATHS["/api/projects/{slug}/uprize-roles"]);
  assert.ok(UPRIZE_ROLES_OPENAPI_PATHS["/api/projects/{slug}/uprize-roles/export"]);
  assert.ok(UPRIZE_ROLES_OPENAPI_PATHS["/api/projects/{slug}/uprize-roles/audit"]);
  assert.ok(UPRIZE_ROLES_OPENAPI_PATHS["/api/projects/{slug}/uprize-roles/profile"]);
  assert.ok(UPRIZE_ROLES_OPENAPI_PATHS["/api/projects/{slug}/uprize-roles/{roleId}"]);
});
