// node --test cloudflare/openaw-app/test/workspace-tasks.test.mjs
// Real-SQLite D1 tests for openAW Workspace Tasks, Sub-Checklists, Milestone Roadmap, and MCP tools.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'
import worker from '../src/worker.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'

const SCHEMA_SQL = `
CREATE TABLE users (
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
  repo_full_name TEXT,
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted','private')),
  join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','invite')),
  discussion_policy TEXT NOT NULL DEFAULT 'members' CHECK (discussion_policy IN ('members','contributors')),
  verify_min_merged INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  verified_via TEXT,
  coc_accepted_at TEXT,
  muted_until TEXT,
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  topic TEXT DEFAULT '',
  guide TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  lanes INTEGER NOT NULL DEFAULT 0,
  indexable INTEGER NOT NULL DEFAULT 0,
  slow_mode_s INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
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
`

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
`

function createSqliteD1() {
  const proc = spawn('python3', ['-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = []
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk) => {
    buf += chunk
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const job = pending.shift()
      if (job) job.resolve(JSON.parse(line))
    }
  })
  const send = (payload) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject })
    proc.stdin.write(JSON.stringify(payload) + '\n')
  })
  return {
    prepare(sql) {
      let args = []
      const stmt = {
        _sql: sql,
        _args: () => args,
        bind(...a) { args = a.map((v) => (v === undefined ? null : v)); return stmt },
        async first() {
          const r = await send({ op: 'query', mode: 'first', sql, args })
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`)
          return r.result
        },
        async all() {
          const r = await send({ op: 'query', mode: 'all', sql, args })
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`)
          return { results: r.results }
        },
        async run() {
          const r = await send({ op: 'query', mode: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`)
          return { success: true, meta: { changes: r.changes } }
        },
      }
      return stmt
    },
    async batch(stmts) {
      const r = await send({ op: 'batch', stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })) })
      if (!r.ok) throw new Error(`SQL batch error: ${r.error}`)
      return r.results.map((x) => ({ success: true, meta: { changes: x.changes } }))
    },
    async exec(sql) {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(r.error)
    },
    close() { proc.kill() },
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const CTX = { waitUntil() {} }

const TOK_ALICE_RW = 'oaw_pat_tasks_alice_rw_000001'
const TOK_ALICE_RO = 'oaw_pat_tasks_alice_ro_000002'
const TOK_BOB_RW = 'oaw_pat_tasks_bob_rw_00000003'

async function seedDb(db) {
  await db.exec(SCHEMA_SQL)
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_alice', -801, 'alice', 'Alice Lead'),
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_bob', -802, 'bob', 'Bob Outsider'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_a_rw', 'u_alice', sha256(TOK_ALICE_RW), 'alice-rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_a_ro', 'u_alice', sha256(TOK_ALICE_RO), 'alice-ro', 'read', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_b_rw', 'u_bob', sha256(TOK_BOB_RW), 'bob-rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_pub', 'awzeal-core', 'awzeal-core', 'public', 'open'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_priv', 'secret-lab', 'Secret Lab', 'private', 'invite'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_pub', 'u_alice', 'owner'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_priv', 'u_alice', 'owner'),
  ])
}

test('Workspace Tasks, Sub-Checklists & Milestones: REST CRUD, ACL isolation, filters, and progress rollups', async () => {
  const db = createSqliteD1()
  try {
    await seedDb(db)
    const env = { DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
    const req = (m, p, { bearer, body } = {}) => worker.fetch(new Request(`${ORIGIN}${p}`, {
      method: m,
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), env, CTX)

    // 1. Public workspace readable anonymously (can_edit: false); private workspace hidden (404)
    const pubAnon = await req('GET', '/api/projects/awzeal-core/tasks')
    assert.equal(pubAnon.status, 200)
    const pubData = await pubAnon.json()
    assert.equal(pubData.project, 'awzeal-core')
    assert.equal(pubData.can_edit, false)
    assert.deepEqual(pubData.tasks, [])

    const privAnon = await req('GET', '/api/projects/secret-lab/tasks')
    assert.equal(privAnon.status, 404)

    const privOutsider = await req('GET', '/api/projects/secret-lab/tasks', { bearer: TOK_BOB_RW })
    assert.equal(privOutsider.status, 404)

    // 2. Non-member cannot create tasks on public project (403)
    const deniedCreate = await req('POST', '/api/projects/awzeal-core/tasks', {
      bearer: TOK_BOB_RW,
      body: { title: 'Unauthorized task' },
    })
    assert.equal(deniedCreate.status, 403)

    // 3. Owner creates a milestone + task with initial sub-checklist
    const msRes = await req('POST', '/api/projects/awzeal-core/milestones', {
      bearer: TOK_ALICE_RW,
      body: { title: 'GTC v0.2 Release', description: 'Zero-libc CUDA parity', due_date: '2026-12-15' },
    })
    assert.equal(msRes.status, 201)
    const ms = (await msRes.json()).milestone
    assert.equal(ms.title, 'GTC v0.2 Release')
    assert.equal(ms.status, 'open')

    const t1Res = await req('POST', '/api/projects/awzeal-core/tasks', {
      bearer: TOK_ALICE_RW,
      body: {
        title: 'Publish Blackwell SM120 cuBLAS benchmarks',
        description: 'Verify batch=1 streaming decode TPS on RTX 5090',
        status: 'in_progress',
        lane: 'now',
        priority: 'p0',
        assignee_login: '@alice',
        milestone_id: ms.id,
        due_date: '2026-12-10',
        labels: ['cuda', 'bench'],
        checks: ['Run Q2_K_XL decode', 'Upload CSV receipt'],
      },
    })
    assert.equal(t1Res.status, 201)
    const t1 = (await t1Res.json()).task
    assert.equal(t1.priority, 'p0')
    assert.equal(t1.assignee_login, 'alice')
    assert.equal(t1.checks_total, 2)
    assert.equal(t1.checks_done, 0)
    assert.equal(t1.milestone_id, ms.id)

    // 4. Add a third sub-check, toggle first check done, delete second check
    const addChk = await req('POST', `/api/projects/awzeal-core/tasks/${t1.id}/checks`, {
      bearer: TOK_ALICE_RW,
      body: { label: 'Cross-check llama.cpp baseline' },
    })
    assert.equal(addChk.status, 201)
    const chk3 = (await addChk.json()).check

    const togChk = await req('PATCH', `/api/projects/awzeal-core/tasks/${t1.id}/checks/${t1.checks[0].id}`, {
      bearer: TOK_ALICE_RW,
      body: { done: true },
    })
    assert.equal(togChk.status, 200)
    assert.equal((await togChk.json()).check.done, true)

    const delChk = await req('DELETE', `/api/projects/awzeal-core/tasks/${t1.id}/checks/${t1.checks[1].id}`, {
      bearer: TOK_ALICE_RW,
    })
    assert.equal(delChk.status, 200)

    // 5. Move task to done -> milestone progress_pct hits 100%
    const doneRes = await req('PATCH', `/api/projects/awzeal-core/tasks/${t1.id}`, {
      bearer: TOK_ALICE_RW,
      body: { status: 'done', lane: 'next' },
    })
    assert.equal(doneRes.status, 200)
    const t1Done = (await doneRes.json()).task
    assert.equal(t1Done.status, 'done')
    assert.equal(t1Done.lane, 'next')
    assert.equal(t1Done.checks_total, 2)
    assert.equal(t1Done.checks_done, 1)
    assert.ok(t1Done.checks.some((c) => c.id === chk3.id))

    const listRes = await req('GET', `/api/projects/awzeal-core/tasks?status=done&milestone_id=${encodeURIComponent(ms.id)}`, {
      bearer: TOK_ALICE_RW,
    })
    assert.equal(listRes.status, 200)
    const listData = await listRes.json()
    assert.equal(listData.can_edit, true)
    assert.equal(listData.tasks.length, 1)
    assert.equal(listData.summary.done, 1)
    assert.equal(listData.summary.checks_done, 1)
    assert.equal(listData.summary.checks_total, 2)
    assert.equal(listData.milestones.length, 1)
    assert.equal(listData.milestones[0].progress_pct, 100)

    // 6. Delete milestone unassigns task milestone_id cleanly
    const delMs = await req('DELETE', `/api/projects/awzeal-core/milestones/${ms.id}`, { bearer: TOK_ALICE_RW })
    assert.equal(delMs.status, 200)
    const afterMs = await (await req('GET', '/api/projects/awzeal-core/tasks', { bearer: TOK_ALICE_RW })).json()
    assert.equal(afterMs.milestones.length, 0)
    assert.equal(afterMs.tasks[0].milestone_id, null)

    // 7. Delete task cascades checks
    const delTask = await req('DELETE', `/api/projects/awzeal-core/tasks/${t1.id}`, { bearer: TOK_ALICE_RW })
    assert.equal(delTask.status, 200)
    const afterDel = await (await req('GET', '/api/projects/awzeal-core/tasks', { bearer: TOK_ALICE_RW })).json()
    assert.equal(afterDel.tasks.length, 0)
    const remChecks = await db.prepare('SELECT COUNT(*) AS n FROM workspace_task_checks').first()
    assert.equal(remChecks.n, 0)
  } finally {
    db.close()
  }
})

test('Workspace Tasks MCP tools: discovery, end-to-end CRUD via /mcp, and read-only scope guard', async () => {
  const db = createSqliteD1()
  try {
    await seedDb(db)
    const env = { DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
    const mcp = (bearer, payload) => worker.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...payload }),
    }), env, CTX)

    // 1. tools/list exposes all 5 workspace task tools
    const listTools = await (await mcp(TOK_ALICE_RO, { method: 'tools/list', params: {} })).json()
    const names = listTools.result.tools.map((t) => t.name)
    for (const expected of ['list_tasks', 'create_task', 'update_task', 'toggle_task_check', 'create_milestone']) {
      assert.ok(names.includes(expected), `missing MCP tool: ${expected}`)
    }

    // 2. Read-only PAT is blocked from create_task
    const roCreate = await (await mcp(TOK_ALICE_RO, {
      method: 'tools/call',
      params: { name: 'create_task', arguments: { project: 'awzeal-core', title: 'Should be blocked' } },
    })).json()
    assert.equal(roCreate.result.isError, true)

    // 3. Read-write PAT runs create_milestone -> create_task -> toggle_task_check -> update_task -> list_tasks
    const msCall = await (await mcp(TOK_ALICE_RW, {
      method: 'tools/call',
      params: { name: 'create_milestone', arguments: { project: 'awzeal-core', title: 'M1 Alpha', due_date: '2026-12-20' } },
    })).json()
    assert.ok(!msCall.result.isError)
    const msData = JSON.parse(msCall.result.content[0].text)

    const tCall = await (await mcp(TOK_ALICE_RW, {
      method: 'tools/call',
      params: {
        name: 'create_task',
        arguments: {
          project: 'awzeal-core',
          title: 'Wire AitherFlux SSE stream into tasks',
          priority: 'p1',
          lane: 'now',
          milestone_id: msData.milestone.id,
          checks: ['Add DO broadcast', 'Verify live DOM sync'],
        },
      },
    })).json()
    assert.ok(!tCall.result.isError)
    const tData = JSON.parse(tCall.result.content[0].text)
    assert.equal(tData.task.checks.length, 2)

    const chkCall = await (await mcp(TOK_ALICE_RW, {
      method: 'tools/call',
      params: {
        name: 'toggle_task_check',
        arguments: {
          project: 'awzeal-core',
          task_id: tData.task.id,
          check_id: tData.task.checks[0].id,
          done: true,
        },
      },
    })).json()
    assert.ok(!chkCall.result.isError)
    assert.equal(JSON.parse(chkCall.result.content[0].text).check.done, true)

    const updCall = await (await mcp(TOK_ALICE_RW, {
      method: 'tools/call',
      params: {
        name: 'update_task',
        arguments: { project: 'awzeal-core', task_id: tData.task.id, status: 'review', assignee_login: 'alice' },
      },
    })).json()
    assert.ok(!updCall.result.isError)
    assert.equal(JSON.parse(updCall.result.content[0].text).task.status, 'review')

    const readCall = await (await mcp(TOK_ALICE_RO, {
      method: 'tools/call',
      params: { name: 'list_tasks', arguments: { project: 'awzeal-core', status: 'review' } },
    })).json()
    assert.ok(!readCall.result.isError)
    const readData = JSON.parse(readCall.result.content[0].text)
    assert.equal(readData.tasks.length, 1)
    assert.equal(readData.tasks[0].checks_done, 1)
    assert.equal(readData.tasks[0].checks_total, 2)
  } finally {
    db.close()
  }
})

test('GET /api/universe/health flags Origin unavailable cleanly instead of letting iframe break', async () => {
  const origFetch = globalThis.fetch
  const env = { DB: null, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
  try {
    globalThis.fetch = async () => new Response('Origin unavailable', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })
    const badRes = await worker.fetch(new Request(`${ORIGIN}/api/universe/health`), env, CTX)
    assert.equal(badRes.status, 200)
    const bad = await badRes.json()
    assert.equal(bad.ok, false)
    assert.equal(bad.reason, 'origin_unavailable')

    globalThis.fetch = async () => new Response('<!DOCTYPE html><html><head><title>AitherNet</title></head></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })
    const okRes = await worker.fetch(new Request(`${ORIGIN}/api/universe/health`), env, CTX)
    assert.equal(okRes.status, 200)
    const good = await okRes.json()
    assert.equal(good.ok, true)
    assert.equal(good.reason, 'ok')
  } finally {
    globalThis.fetch = origFetch
  }
})

test('Workspace Tasks GitHub sync: upserts Milestones, Issues, PRs & Markdown checklists idempotently + description repo fallback', async () => {
  const db = createSqliteD1()
  const origFetch = globalThis.fetch
  try {
    await seedDb(db)
    await db.prepare('INSERT INTO projects (id, slug, name, description, visibility, join_policy) VALUES (?,?,?,?,?,?)')
      .bind('p_za', 'zeroauthy', 'ZeroAuthy', '[OccupySaaS] Auth0 replacement (github.com/occupysaas/zeroauthy).', 'public', 'open')
      .run()
    await db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)')
      .bind('p_za', 'u_alice', 'owner')
      .run()

    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('/repos/occupysaas/zeroauthy/milestones')) {
        return new Response(JSON.stringify([
          { number: 1, title: 'v1.0 GA', description: 'Auth0 parity release', state: 'open', due_on: '2026-12-31T00:00:00Z' },
        ]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('/repos/occupysaas/zeroauthy/issues')) {
        return new Response(JSON.stringify([
          {
            number: 101,
            title: 'Ship OIDC Device Flow',
            body: 'Checklist:\n- [x] Device code endpoint\n- [ ] Token polling rate limit\n',
            state: 'open',
            html_url: 'https://github.com/occupysaas/zeroauthy/issues/101',
            labels: [{ name: 'p0' }, { name: 'in-progress' }],
            assignee: { login: 'alice' },
            milestone: { number: 1, title: 'v1.0 GA' },
          },
          {
            number: 102,
            title: 'Fix SAML metadata signature check',
            body: 'Done and merged.',
            state: 'closed',
            html_url: 'https://github.com/occupysaas/zeroauthy/pull/102',
            pull_request: { url: 'https://api.github.com/repos/occupysaas/zeroauthy/pulls/102' },
            labels: [{ name: 'security' }],
            user: { login: 'bob' },
            milestone: { number: 1, title: 'v1.0 GA' },
          },
        ]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('not found', { status: 404 })
    }

    const env = { DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
    // 1. First anonymous GET auto-hydrates from github.com/occupysaas/zeroauthy parsed from description!
    const getRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/zeroauthy/tasks`), env, CTX)
    assert.equal(getRes.status, 200)
    const data = await getRes.json()
    assert.equal(data.repo, 'occupysaas/zeroauthy')
    assert.equal(data.milestones.length, 1)
    assert.equal(data.milestones[0].progress_pct, 50)
    assert.equal(data.tasks.length, 2)
    const openIssue = data.tasks.find((t) => t.title.includes('#101'))
    const closedPr = data.tasks.find((t) => t.title.includes('#102'))
    assert.equal(openIssue.status, 'in_progress')
    assert.equal(openIssue.priority, 'p0')
    assert.equal(openIssue.checks_total, 2)
    assert.equal(openIssue.checks_done, 1)
    assert.equal(closedPr.status, 'done')

    // 2. Explicit POST /tasks/sync-github is idempotent (no duplicate tasks or milestones)
    const syncRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/zeroauthy/tasks/sync-github`, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOK_ALICE_RW}`, 'content-type': 'application/json' },
      body: '{}',
    }), env, CTX)
    assert.equal(syncRes.status, 200)
    const synced = await syncRes.json()
    assert.equal(synced.tasks.length, 2)
    assert.equal(synced.milestones.length, 1)
    assert.equal(synced.tasks_synced, 2)

    // 3. Rate-limited api.github.com (HTTP 403) fails over seamlessly to github.com JSON issues endpoint
    await db.prepare('INSERT INTO projects (id, slug, name, repo_full_name, visibility, join_policy) VALUES (?,?,?,?,?,?)')
      .bind('p_sc', 'salescompel', 'SalesCompel', 'occupysaas/salescompel', 'public', 'open')
      .run()
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.startsWith('https://api.github.com/')) {
        return new Response('{"message":"API rate limit exceeded"}', { status: 403, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('github.com/occupysaas/salescompel/issues')) {
        return new Response(JSON.stringify({
          payload: {
            issuesIndexContentRoute: {
              results: [{
                issue: {
                  number: 43,
                  title: 'Migration 1 collation guard',
                  state: 'REPO_ISSUE_STATE_OPEN',
                  permalink: 'https://github.com/occupysaas/salescompel/issues/43',
                  author: { login: 'thebardan' },
                },
              }],
            },
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('not found', { status: 404 })
    }
    const scRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/salescompel/tasks`), env, CTX)
    assert.equal(scRes.status, 200)
    const scData = await scRes.json()
    assert.equal(scData.tasks.length, 1)
    assert.ok(scData.tasks[0].title.includes('#43'))
  } finally {
    globalThis.fetch = origFetch
    db.close()
  }
})
