// node --test cloudflare/openaw-app/test/workspace-serenehr.test.mjs
// Real-SQLite D1 tests for SereneHR (OccupySaaS BambooHR-compatible HRIS) Worker module:
// - Full SSRF blocklist (127.0.0.0/8, RFC1918, link-local, 100.64.0.0/10, ::ffff:*,
//   metadata.google.internal, metadata.goog, instance-data, localhost, numeric IPs)
// - Mandatory 401 auth + 403 member/lead RBAC enforced strictly BEFORE live_proxy fetch
// - live_proxy redirect: "manual" + fail-closed 502 on 3xx + 2 MiB response cap
// - Sovereign D1 employees, BambooHR-shaped directory, org chart, time-off balances/requests/approvals,
//   who's-out, onboarding/offboarding checklists cross-linked to Servidora + SignXLine
// - SERENEHR_MCP_TOOLS + handleSereneHrMcpTool + SERENEHR_OPENAPI_PATHS contract

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import {
  SERENEHR_MAX_UPSTREAM_BYTES,
  SERENEHR_MCP_TOOLS,
  SERENEHR_OPENAPI_PATHS,
  cleanSereneHrHttpsUrl,
  createSereneHrRoutes,
  ensureSereneHrTables,
  handleSereneHrMcpTool,
  isBlockedSereneHrHost
} from "../src/workspace-serenehr.js";

const ORIGIN = "https://openaw-preview.aitherium.com";

const BASE_SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req['op']
    try:
        if op == 'exec':
            conn.executescript(req['sql'])
            out = {'ok': True}
        elif op == 'run':
            cur = conn.execute(req['sql'], req.get('params', []))
            conn.commit()
            out = {'ok': True, 'changes': cur.rowcount}
        elif op == 'all':
            cur = conn.execute(req['sql'], req.get('params', []))
            out = {'ok': True, 'results': [dict(r) for r in cur.fetchall()]}
        else:
            out = {'ok': False, 'error': 'unknown op'}
    except Exception as e:
        out = {'ok': False, 'error': str(e)}
    sys.stdout.write(json.dumps(out) + '\\n')
    sys.stdout.flush()
`;

function makeSqliteD1() {
  const child = spawn("python3", ["-u", "-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const pending = [];
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const p = pending.shift();
      if (!p) continue;
      const parsed = JSON.parse(line);
      if (!parsed.ok) p.reject(new Error(parsed.error));
      else p.resolve(parsed);
    }
  });
  const rpc = (payload) =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  const makeStmt = (sql, params = []) => ({
    sql,
    params,
    bind(...p) {
      return makeStmt(sql, p);
    },
    async run() {
      const r = await rpc({ op: "run", sql, params });
      return { meta: { changes: r.changes } };
    },
    async all() {
      const r = await rpc({ op: "all", sql, params });
      return { results: r.results };
    },
    async first() {
      const r = await rpc({ op: "all", sql, params });
      return r.results[0] || null;
    }
  });
  return {
    exec: (sql) => rpc({ op: "exec", sql }),
    prepare: (sql) => makeStmt(sql),
    close: () => {
      try {
        child.kill();
      } catch {}
    }
  };
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class ToolError extends Error {}

function makeHarness(db, fetchImpl = null) {
  let idSeq = 0;
  const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
  const all = async (env, sql, ...args) =>
    (await env.DB.prepare(sql).bind(...args).all()).results || [];
  const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();
  const newId = (prefix) => `${prefix}_${++idSeq}`;
  const nowIso = () => new Date().toISOString();
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json" }
    });
  const fail = (status, code, message) => {
    throw new HttpError(status, code, message);
  };
  const readJson = async (req) => {
    try {
      return await req.json();
    } catch {
      fail(400, "bad_json", "Invalid JSON body");
    }
  };
  const loadProject = async (env, slug) => {
    const p = await one(env, "SELECT * FROM projects WHERE slug = ?", slug);
    if (!p) fail(404, "not_found", "Project not found");
    return p;
  };
  const membershipOf = (env, projectId, userId) => {
    if (!userId) return Promise.resolve(null);
    return one(
      env,
      "SELECT * FROM memberships WHERE project_id = ? AND user_id = ?",
      projectId,
      userId
    );
  };
  const RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 };
  const can = (action, { user, membership }) => {
    const role = !user || user.banned_at || !membership || membership.banned_at ? "visitor" : membership.role;
    const r = RANK[role] || 0;
    if (action === "lead") return r >= 3;
    return r >= 1;
  };
  const audit = async (env, { projectId = null, actorId = null, action, target = null, detail = null }) => {
    await run(
      env,
      "INSERT INTO audit_log (id, project_id, actor_id, action, target, detail) VALUES (?,?,?,?,?,?)",
      newId("aud"),
      projectId,
      actorId,
      action,
      target,
      detail ? JSON.stringify(detail) : null
    );
  };

  const deps = {
    one,
    all,
    run,
    newId,
    nowIso,
    json,
    fail,
    readJson,
    loadProject,
    membershipOf,
    can,
    audit,
    fetchImpl
  };
  return {
    env: { DB: db, SERENEHR_SEAL_KEY: "test-serenehr-seal-key-0123456789" },
    deps,
    routes: createSereneHrRoutes(deps)
  };
}

async function seedSpace(db) {
  await db.exec(BASE_SCHEMA_SQL);
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_lead", "lead", "HR Lead").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_member", "member", "Staff Member").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_other", "other", "Other Member").run();
  await db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind("u_outsider", "outsider", "Outsider").run();
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)").bind("p_acme", "acme-hr", "Acme HR", "public").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_acme", "u_lead", "lead").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_acme", "u_member", "member").run();
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind("p_acme", "u_other", "member").run();
}

const LEAD_USER = { id: "u_lead", login: "lead", email: "grace@acme.example", name: "HR Lead", banned_at: null };
const MEMBER_USER = { id: "u_member", login: "member", email: "ada@acme.example", name: "Staff Member", banned_at: null };
const OTHER_MEMBER_USER = { id: "u_other", login: "other", email: "other@acme.example", name: "Other Member", banned_at: null };
const OUTSIDER_USER = { id: "u_outsider", login: "outsider", email: "outsider@evil.example", name: "Outsider", banned_at: null };

test("SSRF blocklist rejects loopback, RFC1918, link-local, CGNAT, ::ffff:*, and metadata hosts", () => {
  const blockedUrls = [
    "http://hr.acme.example.com",
    "https://user:pass@hr.acme.example.com",
    "https://127.0.0.1",
    "https://127.255.255.254:8443",
    "https://10.0.0.1",
    "https://172.16.0.5",
    "https://172.31.255.254",
    "https://192.168.1.10",
    "https://169.254.169.254",
    "https://100.64.0.1",
    "https://100.127.255.254",
    "https://0.0.0.0",
    "https://[::1]",
    "https://[fe80::1]",
    "https://[fc00::1]",
    "https://[fd12:3456::1]",
    "https://[::ffff:127.0.0.1]",
    "https://[::ffff:169.254.169.254]",
    "https://[::ffff:7f00:1]",
    "https://[0:0:0:0:0:ffff:127.0.0.1]",
    "https://localhost",
    "https://api.localhost",
    "https://metadata.google.internal",
    "https://metadata.goog",
    "https://instance-data",
    "https://2130706433",
    "https://0x7f000001",
    "https://0177.0.0.1"
  ];
  for (const url of blockedUrls) {
    assert.equal(cleanSereneHrHttpsUrl(url), null, `Expected SSRF reject for ${url}`);
  }
  assert.equal(isBlockedSereneHrHost("hr.acme.example.com"), false);
  assert.equal(cleanSereneHrHttpsUrl("https://hr.acme.example.com/"), "https://hr.acme.example.com");
});

test("401 auth and 403 RBAC execute strictly BEFORE live_proxy fetch", async () => {
  const db = makeSqliteD1();
  try {
    await seedSpace(db);
    let fetchCalls = 0;
    const fakeFetch = async (url, init) => {
      fetchCalls += 1;
      assert.equal(init.redirect, "manual");
      return new Response(JSON.stringify({ employees: [{ id: "1", firstName: "Ada" }] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    const { env, routes } = makeHarness(db, fakeFetch);
    await ensureSereneHrTables(env);

    // Lead configures live_proxy mode with a valid public HTTPS endpoint
    const bindRes = await routes.putBinding({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/binding`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "live_proxy",
          serenehr_url: "https://hr.acme.example.com",
          api_token: "shr_live_secret_token_abcdef"
        })
      }),
      params: { slug: "acme-hr" },
      user: LEAD_USER
    });
    assert.equal(bindRes.status, 200);
    const bindJson = await bindRes.json();
    assert.equal(bindJson.binding.has_api_token, true);
    assert.equal(JSON.stringify(bindJson).includes("shr_live_secret_token_abcdef"), false);

    // 1. Unauthenticated request -> 401 and ZERO upstream fetches
    await assert.rejects(
      () =>
        routes.listEmployees({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`),
          params: { slug: "acme-hr" },
          user: null
        }),
      (err) => err instanceof HttpError && err.status === 401
    );
    assert.equal(fetchCalls, 0);

    // 2. Authenticated non-member (even on public project!) -> 403 and ZERO upstream fetches
    await assert.rejects(
      () =>
        routes.listEmployees({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`),
          params: { slug: "acme-hr" },
          user: OUTSIDER_USER
        }),
      (err) => err instanceof HttpError && err.status === 403
    );
    assert.equal(fetchCalls, 0);

    // 3. Regular member attempting lead-only decision -> 403 and ZERO upstream fetches
    await assert.rejects(
      () =>
        routes.decideTimeOffRequest({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/time-off/requests/42/status`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status: "approved" })
          }),
          params: { slug: "acme-hr", requestId: "42" },
          user: MEMBER_USER
        }),
      (err) => err instanceof HttpError && err.status === 403
    );
    assert.equal(fetchCalls, 0);

    // 3b. Regular member attempting createTimeOffRequest in live_proxy mode -> 403 and ZERO upstream fetches
    await assert.rejects(
      () =>
        routes.createTimeOffRequest({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/time-off/requests`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              employee_id: "999",
              time_off_type: "Vacation",
              start_date: "2027-04-01",
              end_date: "2027-04-02",
              amount: 16
            })
          }),
          params: { slug: "acme-hr" },
          user: MEMBER_USER
        }),
      (err) => err instanceof HttpError && err.status === 403
    );
    assert.equal(fetchCalls, 0);

    // 4. Active member reading directory -> succeeds via live_proxy with redirect: "manual"
    const dirRes = await routes.listEmployees({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`),
      params: { slug: "acme-hr" },
      user: MEMBER_USER
    });
    assert.equal(dirRes.status, 200);
    assert.equal(fetchCalls, 1);
    const dirData = await dirRes.json();
    assert.equal(dirData.source, "live_proxy");
    assert.equal(dirData.directory.employees[0].firstName, "Ada");
  } finally {
    db.close();
  }
});

test("live_proxy fails closed with 502 on 3xx redirects and >2 MiB payloads", async () => {
  const db = makeSqliteD1();
  try {
    await seedSpace(db);

    // Case A: 302 redirect -> 502 upstream_redirect_blocked
    let mode = "redirect";
    const fakeFetch = async (_url, init) => {
      assert.equal(init.redirect, "manual");
      if (mode === "redirect") {
        return new Response(null, {
          status: 302,
          headers: { location: "https://169.254.169.254/latest/meta-data/" }
        });
      }
      if (mode === "oversized_header") {
        return new Response("{}", {
          status: 200,
          headers: { "content-length": String(SERENEHR_MAX_UPSTREAM_BYTES + 1) }
        });
      }
      return new Response(new Uint8Array(SERENEHR_MAX_UPSTREAM_BYTES + 32), { status: 200 });
    };

    const { env, routes } = makeHarness(db, fakeFetch);
    await ensureSereneHrTables(env);
    await routes.putBinding({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/binding`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "live_proxy",
          serenehr_url: "https://hr.acme.example.com"
        })
      }),
      params: { slug: "acme-hr" },
      user: LEAD_USER
    });

    await assert.rejects(
      () =>
        routes.listEmployees({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`),
          params: { slug: "acme-hr" },
          user: MEMBER_USER
        }),
      (err) => err instanceof HttpError && err.status === 502 && err.code === "upstream_redirect_blocked"
    );

    mode = "oversized_header";
    await assert.rejects(
      () =>
        routes.listEmployees({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`),
          params: { slug: "acme-hr" },
          user: MEMBER_USER
        }),
      (err) => err instanceof HttpError && err.status === 502 && err.code === "upstream_payload_too_large"
    );

    mode = "oversized_body";
    await assert.rejects(
      () =>
        routes.listEmployees({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`),
          params: { slug: "acme-hr" },
          user: MEMBER_USER
        }),
      (err) => err instanceof HttpError && err.status === 502 && err.code === "upstream_payload_too_large"
    );
  } finally {
    db.close();
  }
});

test("sovereign D1 HR lifecycle: directory, org chart, time-off approvals, checklists, and MCP tools", async () => {
  const db = makeSqliteD1();
  try {
    await seedSpace(db);
    const { env, deps, routes } = makeHarness(db);
    await ensureSereneHrTables(env);

    // 1. Create manager + onboarding employee with Servidora & SignXLine cross-links
    const mgrRes = await routes.createEmployee({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          first_name: "Grace",
          last_name: "Hopper",
          work_email: "grace@acme.example",
          job_title: "VP Engineering",
          department: "Engineering",
          hire_date: "2025-01-10"
        })
      }),
      params: { slug: "acme-hr" },
      user: LEAD_USER
    });
    assert.equal(mgrRes.status, 201);
    const mgr = (await mgrRes.json()).employee;

    const hireRes = await routes.createEmployee({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          first_name: "Ada",
          last_name: "Lovelace",
          work_email: "ada@acme.example",
          job_title: "Staff Engineer",
          department: "Engineering",
          supervisor_id: mgr.id,
          employment_status: "onboarding",
          hire_date: "2027-01-15",
          servidora_ticket_ref: "SRVD-W1-1001",
          signxline_envelope_ref: "SIGNX-OFFER-88"
        })
      }),
      params: { slug: "acme-hr" },
      user: LEAD_USER
    });
    assert.equal(hireRes.status, 201);
    const hireBody = await hireRes.json();
    const ada = hireBody.employee;
    assert.ok(hireBody.onboarding_checklist);
    assert.equal(hireBody.onboarding_checklist.cross_links.servidora_ticket_ref, "SRVD-W1-1001");
    assert.equal(hireBody.onboarding_checklist.cross_links.signxline_envelope_ref, "SIGNX-OFFER-88");

    // 2. Org chart links Ada under Grace
    const orgRes = await routes.getOrgChart({
      env,
      params: { slug: "acme-hr" },
      user: MEMBER_USER
    });
    const org = await orgRes.json();
    assert.equal(org.headcount, 2);
    assert.equal(org.roots.length, 1);
    assert.equal(org.roots[0].id, mgr.id);
    assert.equal(org.roots[0].direct_reports[0].id, ada.id);

    // 3. BambooHR-shaped directory view
    const bhrDir = await (
      await routes.listEmployees({
        env,
        req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees?view=directory`),
        params: { slug: "acme-hr" },
        user: MEMBER_USER
      })
    ).json();
    assert.equal(bhrDir.employees.length, 2);
    assert.ok(bhrDir.fields.some((f) => f.id === "workEmail"));

    // 4. Time-off balance, request, approval, balance deduction, and who's-out
    await routes.putTimeOffBalance({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees/${ada.id}/time-off/balances`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          time_off_type: "Vacation",
          policy_type: "accruing",
          units: "hours",
          balance: 120,
          used_ytd: 0
        })
      }),
      params: { slug: "acme-hr", id: ada.id },
      user: LEAD_USER
    });

    // Non-lead member targeting ANOTHER employee's record -> 403 IDOR blocked
    await assert.rejects(
      () =>
        routes.createTimeOffRequest({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/time-off/requests`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              employee_id: ada.id,
              time_off_type: "Vacation",
              start_date: "2027-03-01",
              end_date: "2027-03-03",
              amount: 24
            })
          }),
          params: { slug: "acme-hr" },
          user: OTHER_MEMBER_USER
        }),
      (err) => err instanceof HttpError && err.status === 403
    );

    // Non-lead member attempting to mutate a checklist -> 403 blocked (lead-only)
    await assert.rejects(
      () =>
        routes.patchChecklist({
          env,
          req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/checklists/${hireBody.onboarding_checklist.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status: "completed", servidora_ticket_ref: "HIJACKED-1" })
          }),
          params: { slug: "acme-hr", checklistId: hireBody.onboarding_checklist.id },
          user: MEMBER_USER
        }),
      (err) => err instanceof HttpError && err.status === 403
    );

    // Lead can update checklist status cleanly
    const chkPatch = await routes.patchChecklist({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/checklists/${hireBody.onboarding_checklist.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "in_progress" })
      }),
      params: { slug: "acme-hr", checklistId: hireBody.onboarding_checklist.id },
      user: LEAD_USER
    });
    assert.equal((await chkPatch.json()).checklist.status, "in_progress");

    // Own employee (ada@acme.example) submits her own time-off request -> 201
    const reqRes = await routes.createTimeOffRequest({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/time-off/requests`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          employee_id: ada.id,
          time_off_type: "Vacation",
          start_date: "2027-03-01",
          end_date: "2027-03-03",
          amount: 24,
          note: "Spring trip"
        })
      }),
      params: { slug: "acme-hr" },
      user: MEMBER_USER
    });
    assert.equal(reqRes.status, 201);
    const tor = (await reqRes.json()).request;

    const decRes = await routes.decideTimeOffRequest({
      env,
      req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/time-off/requests/${tor.id}/status`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "approved", note: "Have fun!" })
      }),
      params: { slug: "acme-hr", requestId: tor.id },
      user: LEAD_USER
    });
    assert.equal((await decRes.json()).request.status, "approved");

    const balAfter = await (
      await routes.getTimeOffBalances({
        env,
        req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/employees/${ada.id}/time-off/balances`),
        params: { slug: "acme-hr", id: ada.id },
        user: MEMBER_USER
      })
    ).json();
    assert.equal(balAfter.balances[0].balance, 96);
    assert.equal(balAfter.balances[0].used_ytd, 24);

    const whosOut = await (
      await routes.getWhosOut({
        env,
        req: new Request(`${ORIGIN}/api/projects/acme-hr/serenehr/whos-out?start=2027-03-01&end=2027-03-31`),
        params: { slug: "acme-hr" },
        user: MEMBER_USER
      })
    ).json();
    assert.equal(whosOut.count, 1);
    assert.equal(whosOut.items[0].name, "Ada Lovelace");

    // 5. MCP tools + OpenAPI contract
    assert.equal(SERENEHR_MCP_TOOLS.length, 4);
    assert.ok(SERENEHR_OPENAPI_PATHS["/api/projects/{slug}/serenehr/employees"]);
    const mcpList = await handleSereneHrMcpTool(
      "serenehr_list_employees",
      { slug: "acme-hr" },
      { env, deps, user: MEMBER_USER, canWrite: false, ToolError }
    );
    assert.equal(mcpList.count, 2);

    await assert.rejects(
      () =>
        handleSereneHrMcpTool(
          "serenehr_create_checklist",
          { slug: "acme-hr", employee_id: ada.id, kind: "offboarding" },
          { env, deps, user: LEAD_USER, canWrite: false, ToolError }
        ),
      ToolError
    );

    const summary = await (
      await routes.getSummary({ env, params: { slug: "acme-hr" }, user: MEMBER_USER })
    ).json();
    assert.equal(summary.headcount, 2);
    assert.equal(summary.active_onboarding_checklists, 1);
  } finally {
    db.close();
  }
});
