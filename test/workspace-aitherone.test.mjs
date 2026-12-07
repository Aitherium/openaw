// node --test cloudflare/openaw-app/test/workspace-aitherone.test.mjs
// Real-SQLite D1 tests for AitherOne on openAW:
// free-for-openAW-members status, notebooks, unified workspace_docs + revisions,
// comments, agent tracked-change proposals (accept -> atomic revision bump),
// structured databases + rows, private tenant 404 isolation, /api/recall, and /mcp tools.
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
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
`

function makeSqliteD1() {
  const pyCode = [
    'import json, sqlite3, sys',
    'conn = sqlite3.connect(":memory:")',
    'conn.row_factory = sqlite3.Row',
    'for line in sys.stdin:',
    '    req = json.loads(line)',
    '    op = req["op"]',
    '    try:',
    '        if op == "exec":',
    '            conn.executescript(req["sql"])',
    '            conn.commit()',
    '            out = {"ok": True}',
    '        elif op == "batch":',
    '            res = []',
    '            for s in req["stmts"]:',
    '                cur = conn.execute(s["sql"], s["args"])',
    '                res.append({"rows": [dict(r) for r in cur.fetchall()], "changes": cur.rowcount})',
    '            conn.commit()',
    '            out = {"ok": True, "results": res}',
    '        else:',
    '            cur = conn.execute(req["sql"], req["args"])',
    '            rows = [dict(r) for r in cur.fetchall()] if cur.description else []',
    '            conn.commit()',
    '            out = {"ok": True, "rows": rows, "changes": cur.rowcount}',
    '    except Exception as e:',
    '        out = {"ok": False, "error": str(e)}',
    '    sys.stdout.write(json.dumps(out) + "\\n")',
    '    sys.stdout.flush()',
  ].join('\n')

  const proc = spawn('python3', ['-u', '-c', pyCode], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = []
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const next = pending.shift()
      if (next) next.resolve(JSON.parse(line))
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
        async first(col) {
          const r = await send({ op: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error: ${r.error} :: ${sql}`)
          const row = r.rows[0] || null
          return col && row ? row[col] : row
        },
        async all() {
          const r = await send({ op: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error: ${r.error} :: ${sql}`)
          return { results: r.rows, success: true }
        },
        async run() {
          const r = await send({ op: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error: ${r.error} :: ${sql}`)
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
const TOK_MEMBER = 'oaw_pat_aitherone_member_rw_0001'
const TOK_OUTSIDER = 'oaw_pat_aitherone_outsider_rw_02'
const TOK_RO = 'oaw_pat_aitherone_member_ro_0003'

async function seedDb(db) {
  await db.exec(SCHEMA_SQL)
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_m', -901, 'alice_one', 'Alice One'),
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_out', -902, 'bob_outsider', 'Bob Outsider'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_m', 'u_m', sha256(TOK_MEMBER), 'rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_out', 'u_out', sha256(TOK_OUTSIDER), 'rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_ro', 'u_m', sha256(TOK_RO), 'ro', 'read', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_openaw', 'openaw', 'openAW', 'public', 'open'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_priv', 'secret-org', 'Secret Org', 'private', 'invite'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_priv', 'u_m', 'owner'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_openaw', 'u_m', 'owner'),
  ])
}

test('AitherOne on openAW: free status, notebooks, unified docs, proposals, databases, private 404 isolation & MCP tools', async () => {
  const db = makeSqliteD1()
  try {
    await seedDb(db)
    const env = {
      DB: db,
      APP_ORIGIN: ORIGIN,
      ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
    }
    const call = (method, path, { bearer, body } = {}) => {
      const headers = new Headers()
      if (bearer) headers.set('authorization', `Bearer ${bearer}`)
      if (body !== undefined) headers.set('content-type', 'application/json')
      return worker.fetch(new Request(ORIGIN + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env, CTX)
    }

    // 1. Free-for-openAW-members status & starter seeds
    const stRes = await call('GET', '/api/one/status?project=openaw')
    assert.equal(stRes.status, 200)
    const st = await stRes.json()
    assert.equal(st.ok, true)
    assert.equal(st.pricing.tier, 'free_for_openaw_members')
    assert.equal(st.pricing.provider, 'Aitherium')
    assert.ok(st.counts.notebooks >= 2)
    assert.ok(st.counts.databases >= 2)
    assert.ok(st.counts.docs >= 1)
    assert.ok(st.counts.pending_proposals >= 1)

    // 2. Unauthenticated write rejected (401); read-only token rejected (403)
    assert.equal((await call('POST', '/api/one/notebooks', { body: { title: 'No Auth' } })).status, 401)
    assert.equal((await call('POST', '/api/one/notebooks', { bearer: TOK_RO, body: { title: 'RO Token' } })).status, 403)

    // 3. Create notebook, unified doc, comment, and export Markdown
    const nbRes = await call('POST', '/api/one/notebooks', {
      bearer: TOK_MEMBER,
      body: { project: 'openaw', title: 'Nonprofit Strategy Notes', description: 'Vesta + Lyra workspace' },
    })
    assert.equal(nbRes.status, 201)
    assert.equal((await nbRes.json()).notebook.title, 'Nonprofit Strategy Notes')

    const docRes = await call('POST', '/api/one/docs', {
      bearer: TOK_MEMBER,
      body: { project: 'openaw', title: 'FEMA Grant Outline', content_md: '# Draft\nInitial baseline.' },
    })
    assert.equal(docRes.status, 201)
    const docId = (await docRes.json()).doc.id

    const cmtRes = await call('POST', `/api/one/docs/${docId}/comments`, {
      bearer: TOK_MEMBER,
      body: { body: 'Check 2 CFR 200.414 rate before submitting.' },
    })
    assert.equal(cmtRes.status, 201)

    const expRes = await call('GET', `/api/one/docs/${docId}/export/markdown`)
    assert.equal(expRes.status, 200)
    assert.match(await expRes.text(), /FEMA Grant Outline/)

    // 4. Agent tracked-change proposal -> accept atomically updates workspace_docs + bumps version
    const propRes = await call('POST', `/api/one/docs/${docId}/proposals`, {
      bearer: TOK_MEMBER,
      body: {
        proposer: 'vesta',
        summary: 'Add 501(c)(3) citation check',
        proposed_md: '# Draft\nVerified 26 U.S.C. § 501(c)(3) eligibility.',
      },
    })
    assert.equal(propRes.status, 201)
    const propId = (await propRes.json()).proposal.id

    const accRes = await call('POST', `/api/one/docs/${docId}/proposals/${propId}/accept`, { bearer: TOK_MEMBER })
    assert.equal(accRes.status, 200)
    const accJson = await accRes.json()
    assert.equal(accJson.status, 'accepted')
    assert.equal(accJson.new_version, 2)

    const docAfter = await (await call('GET', `/api/one/docs/${docId}`)).json()
    assert.equal(docAfter.doc.version, 2)
    assert.match(docAfter.doc.content_md, /501\(c\)\(3\)/)
    assert.ok(docAfter.revisions.length >= 2)
    assert.equal(docAfter.comments.length, 1)

    // 5. Structured Database & Row CRUD
    const dbRes = await call('POST', '/api/one/databases', {
      bearer: TOK_MEMBER,
      body: {
        project: 'openaw',
        name: '2026 Deadlines',
        columns: [
          { key: 'funder', label: 'Funder', type: 'text' },
          { key: 'due', label: 'Due Date', type: 'date' },
        ],
      },
    })
    assert.equal(dbRes.status, 201)
    const newDbId = (await dbRes.json()).database.id

    const rowRes = await call('POST', `/api/one/databases/${newDbId}/rows`, {
      bearer: TOK_MEMBER,
      body: { cells: { funder: 'Kresge Foundation', due: '2026-09-30' } },
    })
    assert.equal(rowRes.status, 201)
    const rowId = (await rowRes.json()).row.id

    const rowsList = await (await call('GET', `/api/one/databases/${newDbId}/rows`)).json()
    assert.equal(rowsList.rows.length, 1)
    assert.equal(rowsList.rows[0].cells.funder, 'Kresge Foundation')

    const delRes = await call('DELETE', `/api/one/databases/${newDbId}/rows/${rowId}`, { bearer: TOK_MEMBER })
    assert.equal(delRes.status, 200)

    // 6. Strict private-tenant 404 isolation
    const privOwner = await call('POST', '/api/one/notebooks', {
      bearer: TOK_MEMBER,
      body: { project: 'secret-org', title: 'Private Board Minutes' },
    })
    assert.equal(privOwner.status, 201)
    const privAnon = await call('GET', '/api/one/notebooks?project=secret-org')
    assert.equal(privAnon.status, 404)
    const privOutsider = await call('GET', '/api/one/notebooks?project=secret-org', { bearer: TOK_OUTSIDER })
    assert.equal(privOutsider.status, 404)

    // 7. Unified /api/recall surfaces AitherOne notebooks & databases
    const recallRes = await call('GET', '/api/recall?q=AitherOne')
    assert.equal(recallRes.status, 200)
    const recallJson = await recallRes.json()
    assert.ok(recallJson.world_model.results.some((r) => r.source === 'openaw-aitherone'))

    // 8. Streamable HTTP MCP exposes 8 one_* tools and executes them live
    const mcpList = await (await call('POST', '/mcp', {
      bearer: TOK_MEMBER,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    })).json()
    const toolNames = new Set(mcpList.result.tools.map((t) => t.name))
    assert.ok(toolNames.has('one_status') && toolNames.has('one_propose_doc_edit') && toolNames.has('one_add_database_row'))

    const mcpCall = await (await call('POST', '/mcp', {
      bearer: TOK_MEMBER,
      body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'one_status', arguments: { project: 'openaw' } } },
    })).json()
    assert.equal(mcpCall.result.isError, false)
    const payload = JSON.parse(mcpCall.result.content[0].text)
    assert.equal(payload.pricing.tier, 'free_for_openaw_members')
  } finally {
    db.close()
  }
})

test('R2-GAP-06: repoForProject() rejects .. traversal segments in description and repo_full_name for docs/tasks sync', async () => {
  const db = makeSqliteD1()
  const origFetch = globalThis.fetch
  const fetchedUrls = []
  try {
    await seedDb(db)
    await db.prepare('INSERT INTO projects (id, slug, name, description, repo_full_name, visibility, join_policy) VALUES (?,?,?,?,?,?,?)')
      .bind('p_trav1', 'trav-desc', 'Trav Desc', 'Repo: https://github.com/../acme check', null, 'public', 'open')
      .run()
    await db.prepare('INSERT INTO projects (id, slug, name, description, repo_full_name, visibility, join_policy) VALUES (?,?,?,?,?,?,?)')
      .bind('p_trav2', 'trav-col', 'Trav Col', '', '../acme', 'public', 'open')
      .run()
    await db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)')
      .bind('p_trav1', 'u_m', 'owner')
      .run()
    await db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)')
      .bind('p_trav2', 'u_m', 'owner')
      .run()

    globalThis.fetch = async (url) => {
      fetchedUrls.push(String(url))
      return new Response('not found', { status: 404 })
    }

    const env = { DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
    for (const slug of ['trav-desc', 'trav-col']) {
      const docsSync = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/docs/sync-github`, {
        method: 'POST',
        headers: { authorization: `Bearer ${TOK_MEMBER}`, 'content-type': 'application/json' },
        body: '{}',
      }), env, CTX)
      assert.equal(docsSync.status, 400)

      const tasksSync = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/tasks/sync-github`, {
        method: 'POST',
        headers: { authorization: `Bearer ${TOK_MEMBER}`, 'content-type': 'application/json' },
        body: '{}',
      }), env, CTX)
      assert.equal(tasksSync.status, 400)

      const docsList = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/docs`), env, CTX)
      assert.equal(docsList.status, 200)
      assert.equal((await docsList.json()).repo, null)

      const tasksList = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/tasks`), env, CTX)
      assert.equal(tasksList.status, 200)
      assert.equal((await tasksList.json()).repo, null)
    }

    assert.equal(fetchedUrls.some((u) => u.includes('..')), false, `Unexpected .. fetch: ${fetchedUrls.join(', ')}`)
    assert.equal(fetchedUrls.length, 0)
  } finally {
    globalThis.fetch = origFetch
    db.close()
  }
})
