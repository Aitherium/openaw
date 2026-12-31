// node --test cloudflare/openaw-app/test/worker-projects.test.mjs
// Exercises private projects, invite links, member management, search isolation,
// SEO isolation, and MCP tools against REAL SQLite (same engine as Cloudflare D1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test, { after } from 'node:test'
import worker, { githubCallback } from '../src/worker.js'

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
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'post',
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  author_id TEXT,
  tags TEXT DEFAULT '[]',
  status TEXT,
  lane TEXT,
  transcript TEXT,
  external_kind TEXT,
  external_number INTEGER,
  external_url TEXT,
  external_state TEXT,
  meta TEXT,
  reply_count INTEGER NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  thread_id TEXT,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reply_to TEXT,
  embed TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  edited_at TEXT,
  deleted_at TEXT
);
CREATE TABLE reactions (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE TABLE votes (
  thread_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (thread_id, user_id)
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
  const exec = async (sql) => {
    const r = await send({ op: 'exec', sql })
    if (!r.ok) throw new Error(r.error)
  }
  const db = {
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
    exec,
    close() { proc.kill() },
  }
  return db
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

const db = createSqliteD1()
after(() => db.close())

const ENV = {
  APP_ORIGIN: ORIGIN,
  API_ORIGIN: 'https://api.aitherium.com',
  MIN_GITHUB_ACCOUNT_DAYS: '7',
  DB: db,
  RL_WRITE: { async limit() { return { success: true } } },
  RL_AUTH: { async limit() { return { success: true } } },
  RL_MCP: { async limit() { return { success: true } } },
}
const CTX = { waitUntil() {} }

async function seedFixture() {
  await db.exec(SCHEMA_SQL)
  const old = '2024-01-01T00:00:00.000Z'
  const future = '2029-01-01T00:00:00.000Z'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_david', 101, 'david', 'David', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_roger', 102, 'vroger', 'Roger Lund', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_stranger', 103, 'stranger', 'Stranger', old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_david'), 'u_david', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_roger'), 'u_roger', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_stranger'), 'u_stranger', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)').bind('tok_david', 'u_david', 'CLI', sha256('oaw_pat_david_read_write_token_000001'), 'read write', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)').bind('tok_stranger', 'u_stranger', 'CLI', sha256('oaw_pat_stranger_readonly_token_00002'), 'read', future),
    db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_hub','openaw','openAW','Hub',1,'public','open',0)"),
  ])
}

function apiReq(method, path, { cookie, body, bearer } = {}) {
  const headers = { origin: ORIGIN, 'x-openaw-csrf': '1' }
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (bearer) headers.authorization = `Bearer ${bearer}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  return worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }), ENV, CTX)
}

test('private project lifecycle: create, strict non-member isolation, invite accept, search, SEO, and MCP', async () => {
  await seedFixture()

  // 1. David creates a private project
  const createRes = await apiReq('POST', '/api/projects', {
    cookie: 'sess_david',
    body: {
      name: 'AitherOS Enterprise Pilot',
      description: 'Private infra pilot with Roger',
      visibility: 'private',
      repo: 'Aitherium/AitherOS',
    },
  })
  assert.equal(createRes.status, 201)
  const created = await createRes.json()
  assert.equal(created.project.slug, 'aitheros-enterprise-pilot')
  assert.equal(created.project.visibility, 'private')
  assert.equal(created.project.join_policy, 'invite')
  assert.equal(created.project.role, 'owner')
  assert.ok(created.channels.some((c) => c.key === 'welcome'))
  assert.ok(created.channels.some((c) => c.key === 'rules'))
  assert.ok(created.channels.some((c) => c.key === 'general'))
  assert.ok(created.channels.some((c) => c.key === 'help'))
  assert.ok(created.channels.some((c) => c.key === 'dev'))
  assert.ok(created.channels.some((c) => c.key === 'updates' && c.indexable === false))
  assert.ok(created.channels.some((c) => c.key === 'github'))
  assert.equal(created.channels.some((c) => c.key === 'contribute'), false)
  const keys = created.channels.map((c) => c.key)
  assert.deepEqual(keys.slice(0, 6), ['welcome', 'rules', 'updates', 'general', 'help', 'dev'])

  const general = created.channels.find((c) => c.key === 'general')
  const updates = created.channels.find((c) => c.key === 'updates')

  // 2. David posts a private message and a private update thread
  const msgRes = await apiReq('POST', `/api/channels/${general.id}/messages`, {
    cookie: 'sess_david',
    body: { body: 'Top secret awnix hypervisor milestone alpha99' },
  })
  assert.equal(msgRes.status, 201)

  const thrRes = await apiReq('POST', `/api/channels/${updates.id}/threads`, {
    cookie: 'sess_david',
    body: { title: 'Confidential vSphere OVA plan', body: 'Details about secretbox42', tags: ['Update'] },
  })
  assert.equal(thrRes.status, 201)
  const thrData = await thrRes.json()

  // 3. David sees the private project in /api/projects; anonymous & stranger do NOT
  const davidList = await (await apiReq('GET', '/api/projects', { cookie: 'sess_david' })).json()
  assert.ok(davidList.projects.some((p) => p.slug === 'aitheros-enterprise-pilot' && p.visibility === 'private'))

  const anonList = await (await apiReq('GET', '/api/projects')).json()
  assert.ok(!anonList.projects.some((p) => p.slug === 'aitheros-enterprise-pilot'))

  const strangerList = await (await apiReq('GET', '/api/projects', { cookie: 'sess_stranger' })).json()
  assert.ok(!strangerList.projects.some((p) => p.slug === 'aitheros-enterprise-pilot'))

  // 4. Non-members get 404 on every private project endpoint, join, SEO page, and sitemap
  assert.equal((await apiReq('GET', '/api/projects/aitheros-enterprise-pilot/channels', { cookie: 'sess_stranger' })).status, 404)
  assert.equal((await apiReq('GET', '/api/projects/aitheros-enterprise-pilot/members', { cookie: 'sess_stranger' })).status, 404)
  assert.equal((await apiReq('GET', `/api/channels/${general.id}/messages`, { cookie: 'sess_stranger' })).status, 404)
  assert.equal((await apiReq('GET', `/api/threads/${thrData.thread.id}`, { cookie: 'sess_stranger' })).status, 404)
  assert.equal((await apiReq('POST', '/api/projects/aitheros-enterprise-pilot/join', { cookie: 'sess_stranger', body: { coc: true } })).status, 404)
  assert.equal((await apiReq('GET', '/p/aitheros-enterprise-pilot')).status, 404)

  const smRes = await apiReq('GET', '/sitemap.xml')
  const smXml = await smRes.text()
  assert.ok(!smXml.includes('aitheros-enterprise-pilot'))

  // 5. Search isolation: David finds secretbox42; stranger & anonymous find NOTHING
  const davidSearch = await (await apiReq('GET', '/api/search?q=secretbox42', { cookie: 'sess_david' })).json()
  assert.equal(davidSearch.threads.length, 1)
  const davidMsgSearch = await (await apiReq('GET', '/api/search?q=alpha99', { cookie: 'sess_david' })).json()
  assert.equal(davidMsgSearch.messages.length, 1)

  const strangerSearch = await (await apiReq('GET', '/api/search?q=secretbox42', { cookie: 'sess_stranger' })).json()
  assert.equal(strangerSearch.threads.length, 0)
  const anonSearch = await (await apiReq('GET', '/api/search?q=alpha99')).json()
  assert.equal(anonSearch.messages.length, 0)

  // 6. David mints a 1-use contributor invite link for Roger
  const invRes = await apiReq('POST', '/api/projects/aitheros-enterprise-pilot/invites', {
    cookie: 'sess_david',
    body: { role: 'contributor', max_uses: 1, expires_in_days: 7 },
  })
  assert.equal(invRes.status, 201)
  const inv = await invRes.json()
  assert.ok(inv.token && inv.invite_url.includes(`/invite/${inv.token}`) && inv.hash_invite_url.includes(`#invite=${inv.token}`))

  // 7. Roger accepts the invite -> sees project, members, messages, and can post!
  const accRes = await apiReq('POST', `/api/invites/${inv.token}/accept`, { cookie: 'sess_roger', body: {} })
  assert.equal(accRes.status, 200)
  const acc = await accRes.json()
  assert.equal(acc.role, 'contributor')
  assert.equal(acc.project.slug, 'aitheros-enterprise-pilot')

  // 8. Stranger tries to reuse Roger's 1-use invite -> 410 Gone
  const reuseRes = await apiReq('POST', `/api/invites/${inv.token}/accept`, { cookie: 'sess_stranger', body: {} })
  assert.equal(reuseRes.status, 410)

  // 9. Roger can now read members, read private messages, search, and post a reply
  const rogerMem = await apiReq('GET', '/api/projects/aitheros-enterprise-pilot/members', { cookie: 'sess_roger' })
  assert.equal(rogerMem.status, 200)
  assert.equal((await rogerMem.json()).total, 2)

  const rogerSearch = await (await apiReq('GET', '/api/search?q=secretbox42', { cookie: 'sess_roger' })).json()
  assert.equal(rogerSearch.threads.length, 1)

  const rogerPost = await apiReq('POST', `/api/channels/${general.id}/messages`, {
    cookie: 'sess_roger',
    body: { body: 'Roger here — testing ESXi passthrough!' },
  })
  assert.equal(rogerPost.status, 201)

  // 10. Roger (contributor) cannot change visibility or remove members; David (owner) can
  const rogerPatch = await apiReq('PATCH', '/api/projects/aitheros-enterprise-pilot', {
    cookie: 'sess_roger',
    body: { visibility: 'public' },
  })
  assert.equal(rogerPatch.status, 403)

  // 11. MCP isolation + create_project & create_invite via Bearer token
  const mcpCall = async (bearer, name, args) => {
    const res = await apiReq('POST', '/mcp', {
      bearer,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    })
    assert.equal(res.status, 200)
    return res.json()
  }

  const strangerMcpThread = await mcpCall('oaw_pat_stranger_readonly_token_00002', 'get_thread', { thread_id: thrData.thread.id })
  assert.equal(strangerMcpThread.result.isError, true)

  const davidMcpThread = await mcpCall('oaw_pat_david_read_write_token_000001', 'get_thread', { thread_id: thrData.thread.id })
  assert.equal(davidMcpThread.result.isError, false)
  assert.equal(davidMcpThread.result.structuredContent.thread.title, 'Confidential vSphere OVA plan')

  const mcpProj = await mcpCall('oaw_pat_david_read_write_token_000001', 'create_project', { name: 'MCP Private Lab', visibility: 'private' })
  assert.equal(mcpProj.result.isError, false)
  assert.equal(mcpProj.result.structuredContent.project.slug, 'mcp-private-lab')

  const mcpInv = await mcpCall('oaw_pat_david_read_write_token_000001', 'create_invite', { project: 'mcp-private-lab', role: 'contributor', max_uses: 2 })
  assert.equal(mcpInv.result.isError, false)
  assert.ok(mcpInv.result.structuredContent.invite_url.includes('/invite/') && String(mcpInv.result.structuredContent.hash_invite_url || '').includes('#invite='))

  // 12. Revoked invite fails with 404
  const inv2 = await (await apiReq('POST', '/api/projects/aitheros-enterprise-pilot/invites', {
    cookie: 'sess_david',
    body: { role: 'member', max_uses: 5 },
  })).json()
  const revRes = await apiReq('DELETE', `/api/projects/aitheros-enterprise-pilot/invites/${inv2.invite.id}`, { cookie: 'sess_david' })
  assert.equal(revRes.status, 200)
  const useRevoked = await apiReq('POST', `/api/invites/${inv2.token}/accept`, { cookie: 'sess_stranger', body: {} })
  assert.equal(useRevoked.status, 404)

  // 13. Direct add & remove member works
  const addStranger = await apiReq('POST', '/api/projects/aitheros-enterprise-pilot/members', {
    cookie: 'sess_david',
    body: { login: 'stranger', role: 'member' },
  })
  assert.equal(addStranger.status, 201)
  assert.equal((await apiReq('GET', '/api/projects/aitheros-enterprise-pilot/channels', { cookie: 'sess_stranger' })).status, 200)

  const rmStranger = await apiReq('DELETE', '/api/projects/aitheros-enterprise-pilot/members/stranger', { cookie: 'sess_david' })
  assert.equal(rmStranger.status, 200)
  assert.equal((await apiReq('GET', '/api/projects/aitheros-enterprise-pilot/channels', { cookie: 'sess_stranger' })).status, 404)
})

test('POST /auth/aitherium/start enforces attestation and redirects cleanly to first-party AitherIdentity OIDC', async () => {
  const noAttest = await worker.fetch(new Request(`${ORIGIN}/auth/aitherium/start`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'age18=yes',
  }), ENV, CTX)
  assert.equal(noAttest.status, 303)
  assert.equal(noAttest.headers.get('location'), '/?signin_error=attestation_required')

  const okRes = await worker.fetch(new Request(`${ORIGIN}/auth/aitherium/start`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'age18=yes&terms=yes',
  }), ENV, CTX)
  assert.equal(okRes.status, 303)
  assert.ok((okRes.headers.get('location') || '').startsWith('https://idp.aitherium.com/identity/oidc/authorize?'))
  const csp = okRes.headers.get('content-security-policy') || ''
  assert.ok(csp.includes('connect-src \'self\' https://challenges.cloudflare.com'))
  assert.ok(csp.includes('form-action \'self\' https://github.com https://idp.aitherium.com'))
  const { readFileSync } = await import('node:fs')
  const staticHeaders = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
  assert.ok(staticHeaders.includes('form-action \'self\' https://github.com https://idp.aitherium.com'))
  assert.ok(staticHeaders.includes('connect-src \'self\' https://challenges.cloudflare.com'))
})

test('GitHub account linking for Aionyn users: link flow, /api/me, conflict guard, unified sign-in, and unlink', async () => {
  const ghEnv = { ...ENV, GITHUB_CLIENT_ID: 'Iv23testclient', GITHUB_CLIENT_SECRET: 'test-gh-secret' }
  const old = '2024-01-01T00:00:00.000Z'
  const future = '2029-01-01T00:00:00.000Z'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_aionyn', -999001, 'david-aionyn', 'David', old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_aionyn'), 'u_aionyn', future),
  ])

  // Before linking: /api/me reports github.linked === false
  const meBefore = await (await apiReq('GET', '/api/me', { cookie: 'sess_aionyn' })).json()
  assert.equal(meBefore.user.provider, 'aionyn')
  assert.equal(meBefore.user.github.linked, false)

  // Start link flow -> 303 to GitHub authorize + sets link state cookie
  const startRes = await worker.fetch(new Request(`${ORIGIN}/auth/github/link/start`, {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: '__Host-oaw_s=sess_aionyn' },
  }), ghEnv, CTX)
  assert.equal(startRes.status, 303)
  const authLoc = new URL(startRes.headers.get('location'))
  assert.equal(authLoc.hostname, 'github.com')
  const state = authLoc.searchParams.get('state')
  const stateCookie = (startRes.headers.get('set-cookie') || '').split(';')[0]
  assert.ok(state && stateCookie.startsWith('__Host-oaw_oauth='))

  // Complete callback -> links GitHub ID 77777 (@aither-wzns) to u_aionyn
  const mockFetch = async (url) => {
    if (String(url).includes('access_token')) return new Response(JSON.stringify({ access_token: 'ghu_mock' }), { status: 200 })
    return new Response(JSON.stringify({ id: 77777, login: 'aither-wzns', name: 'David', avatar_url: 'https://avatars.githubusercontent.com/u/77777' }), { status: 200 })
  }
  const cbUrl = new URL(`${ORIGIN}/auth/github/callback?code=abc123&state=${encodeURIComponent(state)}`)
  const cbRes = await githubCallback(new Request(cbUrl, {
    headers: { cookie: `__Host-oaw_s=sess_aionyn; ${stateCookie}` },
  }), ghEnv, cbUrl, mockFetch)
  assert.equal(cbRes.status, 303)
  assert.equal(cbRes.headers.get('location'), '/?github_linked=1')

  // /api/me now shows linked GitHub @aither-wzns
  const meAfter = await (await apiReq('GET', '/api/me', { cookie: 'sess_aionyn' })).json()
  assert.equal(meAfter.user.github.linked, true)
  assert.equal(meAfter.user.github.native, false)
  assert.equal(meAfter.user.github.login, 'aither-wzns')

  // Another user trying to link the SAME GitHub ID 77777 -> already_linked
  const start2 = await worker.fetch(new Request(`${ORIGIN}/auth/github/link/start`, {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: '__Host-oaw_s=sess_aionyn' },
  }), ghEnv, CTX)
  assert.equal(start2.status, 303)
  const conflictCookie = `__Host-oaw_oauth=${encodeURIComponent(`link.u_stranger.stconf.ver1.${Date.now()}`)}`
  const confUrl = new URL(`${ORIGIN}/auth/github/callback?code=xyz&state=stconf`)
  const confRes = await githubCallback(new Request(confUrl, {
    headers: { cookie: `__Host-oaw_s=sess_stranger; ${conflictCookie}` },
  }), ghEnv, confUrl, mockFetch)
  assert.equal(confRes.status, 303)
  assert.ok((confRes.headers.get('location') || '').startsWith('/?github_link_error=already_linked'))

  // Regular GitHub login with GitHub ID 77777 resolves to unified u_aionyn (no duplicate user!)
  const loginCookie = `__Host-oaw_oauth=${encodeURIComponent(`stlogin.ver2.${Date.now()}`)}`
  const loginUrl = new URL(`${ORIGIN}/auth/github/callback?code=xyz&state=stlogin`)
  const loginRes = await githubCallback(new Request(loginUrl, {
    headers: { cookie: loginCookie },
  }), ghEnv, loginUrl, mockFetch)
  assert.equal(loginRes.status, 303)
  assert.equal(loginRes.headers.get('location'), '/')
  const newSess = (loginRes.headers.get('set-cookie') || '').match(/__Host-oaw_s=([^;]+)/)
  assert.ok(newSess)
  const unifiedMe = await (await apiReq('GET', '/api/me', { cookie: decodeURIComponent(newSess[1]) })).json()
  assert.equal(unifiedMe.user.login, 'david-aionyn')

  // Unlink works cleanly
  const unRes = await apiReq('DELETE', '/api/me/github', { cookie: 'sess_aionyn' })
  assert.equal(unRes.status, 200)
  const meUnlinked = await (await apiReq('GET', '/api/me', { cookie: 'sess_aionyn' })).json()
  assert.equal(meUnlinked.user.github.linked, false)

  // Brand-new Aionyn user (even with gh_created_at = now) is NOT blocked by MIN_GITHUB_ACCOUNT_DAYS
  const nowStr = new Date().toISOString()
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_aionyn_new', -999002, 'fresh-aionyn', 'Fresh', nowStr),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_aionyn_new'), 'u_aionyn_new', future),
  ])
  const newProjRes = await apiReq('POST', '/api/projects', {
    cookie: 'sess_aionyn_new',
    body: { name: 'AitherOS Copilot', visibility: 'private' },
  })
  assert.equal(newProjRes.status, 201)

  // Linking a GitHub ID that already has a standalone prior native GitHub account MERGES that account cleanly
  const mergeStart = await worker.fetch(new Request(`${ORIGIN}/auth/github/link/start`, {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: '__Host-oaw_s=sess_aionyn_new' },
  }), ghEnv, CTX)
  assert.equal(mergeStart.status, 303)
  const mState = new URL(mergeStart.headers.get('location')).searchParams.get('state')
  const mCookie = (mergeStart.headers.get('set-cookie') || '').split(';')[0]
  const mockDavidGh = async (url) => {
    if (String(url).includes('access_token')) return new Response(JSON.stringify({ access_token: 'ghu_david' }), { status: 200 })
    return new Response(JSON.stringify({ id: 101, login: 'david', name: 'David', avatar_url: null }), { status: 200 })
  }
  const mUrl = new URL(`${ORIGIN}/auth/github/callback?code=m1&state=${encodeURIComponent(mState)}`)
  const mRes = await githubCallback(new Request(mUrl, {
    headers: { cookie: `__Host-oaw_s=sess_aionyn_new; ${mCookie}` },
  }), ghEnv, mUrl, mockDavidGh)
  assert.equal(mRes.status, 303)
  assert.equal(mRes.headers.get('location'), '/?github_linked=1')

  // Merged Aionyn account now has GitHub @david linked AND inherits owner role on aitheros-enterprise-pilot!
  const mergedMe = await (await apiReq('GET', '/api/me', { cookie: 'sess_aionyn_new' })).json()
  assert.equal(mergedMe.user.github.linked, true)
  assert.equal(mergedMe.user.github.login, 'david')
  const mergedProjs = await (await apiReq('GET', '/api/projects', { cookie: 'sess_aionyn_new' })).json()
  assert.ok(mergedProjs.projects.some((p) => p.slug === 'aitheros-enterprise-pilot' && p.role === 'owner'))
})

test('POST /api/projects adapts to legacy D1 CHECK constraints (invite_only + unlisted-only visibility)', async () => {
  const legacyDb = createSqliteD1()
  try {
    await legacyDb.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, github_id INTEGER UNIQUE, login TEXT UNIQUE NOT NULL, name TEXT, avatar_url TEXT, gh_created_at TEXT, age_attested_at TEXT, tos_accepted_at TEXT, banned_at TEXT);
      CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL);
      CREATE TABLE projects (
        id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '',
        repo_full_name TEXT, is_hub INTEGER NOT NULL DEFAULT 0,
        visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted')),
        join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','invite_only')),
        discussion_policy TEXT NOT NULL DEFAULT 'members',
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE memberships (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, verified_via TEXT, coc_accepted_at TEXT, muted_until TEXT, banned_at TEXT, PRIMARY KEY (project_id, user_id));
      CREATE TABLE channels (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, topic TEXT, guide TEXT, tags TEXT, indexable INTEGER DEFAULT 0, position INTEGER DEFAULT 0);
      CREATE TABLE audit_log (id TEXT PRIMARY KEY, project_id TEXT, actor_id TEXT, action TEXT NOT NULL, target TEXT, detail TEXT);
    `)
    await legacyDb.batch([
      legacyDb.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u1', -100, 'david', 'David'),
      legacyDb.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u2', -200, 'stranger', 'Stranger'),
      legacyDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s1'), 'u1', '2029-01-01T00:00:00.000Z'),
      legacyDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s2'), 'u2', '2029-01-01T00:00:00.000Z'),
    ])
    const lEnv = { ...ENV, DB: legacyDb }
    const req = (m, p, c, b) => worker.fetch(new Request(`${ORIGIN}${p}`, {
      method: m,
      headers: { origin: ORIGIN, 'x-openaw-csrf': '1', ...(c ? { cookie: `__Host-oaw_s=${c}` } : {}), ...(b ? { 'content-type': 'application/json' } : {}) },
      body: b ? JSON.stringify(b) : undefined,
    }), lEnv, CTX)
    const cr = await req('POST', '/api/projects', 's1', { name: 'AitherOS - Enterprise Copilot', visibility: 'private' })
    assert.equal(cr.status, 201, await cr.clone().text())
    const cd = await cr.json()
    assert.equal(cd.project.visibility, 'private')
    assert.equal(cd.project.slug, 'aitheros-enterprise-copilot')
    // Non-member STILL gets 404 even when underlying projects table only had public/unlisted CHECK!
    assert.equal((await req('GET', '/api/projects/aitheros-enterprise-copilot/channels', 's2')).status, 404)
    assert.equal((await req('GET', '/api/projects/aitheros-enterprise-copilot/channels', 's1')).status, 200)
    const s2List = await (await req('GET', '/api/projects', 's2')).json()
    assert.ok(!s2List.projects.some((p) => p.slug === 'aitheros-enterprise-copilot'))
  } finally {
    legacyDb.close()
  }
})

test('REST API Bearer PAT auth, scope enforcement, OpenAPI/MCP discovery, and 14-tool MCP suite', async () => {
  const db = createSqliteD1()
  try {
    await db.exec(SCHEMA_SQL)
    await db.batch([
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_a', -501, 'alice', 'Alice'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_b', -502, 'bob', 'Bob'),
      db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
        .bind('t_rw', 'u_a', sha256('oaw_pat_alice_read_write_token_000001'), 'alice-rw', 'read write', '2029-01-01T00:00:00.000Z'),
      db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
        .bind('t_ro', 'u_a', sha256('oaw_pat_alice_read_only_token_0000002'), 'alice-ro', 'read', '2029-01-01T00:00:00.000Z'),
      db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
        .bind('t_bob', 'u_b', sha256('oaw_pat_bob_read_write_token_00000003'), 'bob-rw', 'read write', '2029-01-01T00:00:00.000Z'),
    ])
    const tEnv = { ...ENV, DB: db }
    const req = (m, p, { bearer, body } = {}) => worker.fetch(new Request(`${ORIGIN}${p}`, {
      method: m,
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), tEnv, CTX)

    // 1. Public OpenAPI 3.1 + .well-known/mcp.json discovery
    const oaRes = await req('GET', '/api/openapi.json')
    assert.equal(oaRes.status, 200)
    const oa = await oaRes.json()
    assert.equal(oa.openapi, '3.1.0')
    assert.ok(oa.paths['/api/projects'] && oa.paths['/mcp'] && oa.paths['/api/recall'] && oa.paths['/api/edge-runtime'] && oa.paths['/api/projects/{slug}/tasks'] && oa.paths['/api/projects/{slug}/tasks/sync-github'] && oa.paths['/api/projects/{slug}/docs'] && oa.paths['/api/projects/{slug}/events'] && oa.paths['/api/projects/{slug}/stream'] && oa.paths['/api/projects/{slug}/presence'] && oa.paths['/api/projects/{slug}/relay'] && oa.paths['/api/discord/roster'] && oa.paths['/api/discord/servers/validate'] && oa.paths['/api/discord/feedback'] && oa.paths['/api/law/read'] && oa.paths['/api/osint/news'] && oa.paths['/api/grantdesk/ontology'] && oa.paths['/api/one/status'] && oa.paths['/api/blogs'])
    assert.ok(oa['x-mcp'].tools.length >= 120, `expected >= 120 MCP tools in OpenAPI, got ${oa['x-mcp'].tools.length}`)
    assert.ok(oa['x-mcp'].tools.some((t) => t.name === 'gtm_overview'), 'OpenAPI x-mcp must include gtm_overview')
    assert.ok(oa['x-mcp'].tools.some((t) => t.name === 'upsert_crm_deal'), 'OpenAPI x-mcp must include upsert_crm_deal')
    assert.ok(oa.paths['/api/projects/{slug}/onboarding'])

    const mdRes = await req('GET', '/.well-known/mcp.json')
    assert.equal(mdRes.status, 200)
    const md = await mdRes.json()
    assert.equal(md.transport, 'streamable-http')
    assert.ok(md.tools.length >= 120, `expected >= 120 MCP tools in .well-known/mcp.json, got ${md.tools.length}`)
    assert.ok(md.tools.some((t) => t.name === 'gtm_overview'), '.well-known/mcp.json must include gtm_overview')
    assert.ok(md.tools.some((t) => t.name === 'upsert_crm_deal'), '.well-known/mcp.json must include upsert_crm_deal')
    assert.equal(md.developerPortal, 'https://developer.aitherium.com/')
    assert.equal(md.enterpriseDocs, 'https://developer.aitherium.com/enterprise')

    // 2. Read-only Bearer PAT can GET /api/me, cannot POST /api/projects (403 insufficient_scope)
    const meRo = await req('GET', '/api/me', { bearer: 'oaw_pat_alice_read_only_token_0000002' })
    assert.equal(meRo.status, 200)
    assert.equal((await meRo.json()).user.login, 'alice')
    const deniedWrite = await req('POST', '/api/projects', {
      bearer: 'oaw_pat_alice_read_only_token_0000002',
      body: { name: 'Blocked Write' },
    })
    assert.equal(deniedWrite.status, 403)

    // 3. Read-write Bearer PAT creates private project WITHOUT browser Origin/CSRF headers
    const cr = await req('POST', '/api/projects', {
      bearer: 'oaw_pat_alice_read_write_token_000001',
      body: { name: 'API Created Lab', visibility: 'private', description: 'Created via Bearer PAT' },
    })
    assert.equal(cr.status, 201, await cr.clone().text())
    const slug = (await cr.json()).project.slug
    assert.equal(slug, 'api-created-lab')

    // 4. GET /api/projects/:slug works for Alice, 404 for Bob
    assert.equal((await req('GET', `/api/projects/${slug}`, { bearer: 'oaw_pat_alice_read_write_token_000001' })).status, 200)
    assert.equal((await req('GET', `/api/projects/${slug}`, { bearer: 'oaw_pat_bob_read_write_token_00000003' })).status, 404)

    // 5. PAT cannot mint sibling PATs (403 session_required)
    const noMint = await req('POST', '/api/tokens', {
      bearer: 'oaw_pat_alice_read_write_token_000001',
      body: { name: 'nested', scopes: 'read write' },
    })
    assert.equal(noMint.status, 403)

    // 6. Full MCP suite: whoami, update_project, create_thread, create_invite, accept_invite, list_members, add_member
    const mcp = async (bearer, name, args = {}) => {
      const r = await req('POST', '/mcp', {
        bearer,
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      })
      assert.equal(r.status, 200)
      return (await r.json()).result
    }
    const who = await mcp('oaw_pat_alice_read_write_token_000001', 'whoami')
    assert.equal(who.isError, false)
    assert.equal(who.structuredContent.user.login, 'alice')

    const upd = await mcp('oaw_pat_alice_read_write_token_000001', 'update_project', {
      project: slug, description: 'Updated via MCP',
    })
    assert.equal(upd.isError, false)

    const thr = await mcp('oaw_pat_alice_read_write_token_000001', 'create_thread', {
      project: slug, channel: 'updates', title: 'Kickoff Milestone', body: 'All systems live', tags: ['Update'],
    })
    assert.equal(thr.isError, false)
    assert.equal(thr.structuredContent.thread.title, 'Kickoff Milestone')

    const inv = await mcp('oaw_pat_alice_read_write_token_000001', 'create_invite', {
      project: slug, role: 'contributor', max_uses: 1,
    })
    assert.equal(inv.isError, false)

    const acc = await mcp('oaw_pat_bob_read_write_token_00000003', 'accept_invite', {
      token: inv.structuredContent.token,
    })
    assert.equal(acc.isError, false)
    assert.equal(acc.structuredContent.role, 'contributor')

    const mems = await mcp('oaw_pat_bob_read_write_token_00000003', 'list_members', { project: slug })
    assert.equal(mems.isError, false)
    assert.equal(mems.structuredContent.total, 2)
  } finally {
    db.close()
  }
})

test('AitherIdentity RFC 8628 device-flow Bearer token authenticates /api/*, /mcp, private project + invite, and blocks /api/tokens', async () => {
  const db = createSqliteD1()
  await db.exec(SCHEMA_SQL)
  const tEnv = { ...ENV, DB: db }
  const req = (m, p, { bearer, body } = {}) => worker.fetch(new Request(`${ORIGIN}${p}`, {
    method: m,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }), tEnv, CTX)
  const origFetch = globalThis.fetch
  const DEVICE_JWT = 'eyJhbGciOiJSUzI1NiJ9.aitherium_device_flow_payload_001.sig_001'
  const BAD_JWT = 'eyJhbGciOiJSUzI1NiJ9.invalid_device_flow_token_002.sig_002'
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    if (u.endsWith('/oidc/userinfo') || u.endsWith('/auth/me')) {
      const auth = (init && init.headers && (init.headers.authorization || init.headers.Authorization)) || ''
      if (auth === `Bearer ${DEVICE_JWT}`) {
        return new Response(
          JSON.stringify({ sub: 'idp-usr-jeff-001', preferred_username: 'jeff', name: 'Jeff Manager' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 })
    }
    return origFetch(url, init)
  }
  try {
    // 1. OpenAPI advertises both bearerPat and aitheriumBearer
    const oa = await (await req('GET', '/api/openapi.json')).json()
    assert.ok(oa.components.securitySchemes.bearerPat)
    assert.ok(oa.components.securitySchemes.aitheriumBearer)

    // 2. Invalid device-flow Bearer token -> rejected on /mcp (401) and /api/projects (401/403)
    const badMcp = await req('POST', '/mcp', {
      bearer: BAD_JWT,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } },
    })
    assert.equal(badMcp.status, 401)
    const badApi = await req('POST', '/api/projects', { bearer: BAD_JWT, body: { name: 'Nope' } })
    assert.ok(badApi.status === 401 || badApi.status === 403)

    // 3. Valid AitherIdentity device-flow Bearer token auto-provisions user & answers /api/me
    const meRes = await req('GET', '/api/me', { bearer: DEVICE_JWT })
    assert.equal(meRes.status, 200)
    const me = await meRes.json()
    assert.equal(me.user.login, 'jeff')
    assert.equal(me.user.provider, 'aionyn')

    // 4. Creates private project + contributor invite link without any oaw_pat_ PAT
    const cr = await req('POST', '/api/projects', {
      bearer: DEVICE_JWT,
      body: { name: 'Plutus Market Mirror', visibility: 'private', description: 'Surface Pro onboarding hub' },
    })
    assert.equal(cr.status, 201, await cr.clone().text())
    const slug = (await cr.json()).project.slug
    assert.equal(slug, 'plutus-market-mirror')

    const inv = await req('POST', `/api/projects/${slug}/invites`, {
      bearer: DEVICE_JWT,
      body: { role: 'contributor', max_uses: 1, expires_in_days: 14 },
    })
    assert.equal(inv.status, 201, await inv.clone().text())
    const invJson = await inv.json()
    const invUrl = invJson.invite_url || invJson.url || ''
    assert.ok(invUrl.includes('/invite/') && String(invJson.hash_invite_url || '').includes('#invite='), `expected /invite/ and hash_invite_url #invite= in ${JSON.stringify(invJson)}`)

    // 5. Works on /mcp as well
    const mcpRes = await req('POST', '/mcp', {
      bearer: DEVICE_JWT,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } },
    })
    assert.equal(mcpRes.status, 200)
    assert.equal((await mcpRes.json()).result.structuredContent.user.login, 'jeff')

    // 6. Security boundary preserved: Bearer device token cannot mint sibling PATs
    const noMint = await req('POST', '/api/tokens', {
      bearer: DEVICE_JWT,
      body: { name: 'nested', scopes: 'read write' },
    })
    assert.equal(noMint.status, 403)
  } finally {
    globalThis.fetch = origFetch
    db.close()
  }
})

test('Account creation screen_hint=signup forwarding and ADAC Git + awflow Studio endpoints & MCP tools', async () => {
  const db = createSqliteD1()
  await db.exec(SCHEMA_SQL)
  const tEnv = { ...ENV, DB: db }
  const aliceTok = 'sess_s1'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)')
      .bind('usr_s1', 5001, 'david', 'David', '2024-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)')
      .bind(sha256(aliceTok), 'usr_s1', '2029-01-01T00:00:00.000Z'),
  ])
  try {
    // 1. POST /auth/aitherium/start with screen_hint=signup redirects 303 to IdP with screen_hint=signup
    const signupForm = new URLSearchParams({ age18: 'yes', terms: 'yes', screen_hint: 'signup' })
    const startRes = await worker.fetch(new Request(`${ORIGIN}/auth/aitherium/start`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
      body: signupForm.toString(),
    }), tEnv, { waitUntil() {} })
    assert.equal(startRes.status, 303)
    const loc = startRes.headers.get('location') || ''
    assert.ok(loc.includes('/oidc/authorize?'), `expected /oidc/authorize in ${loc}`)
    assert.ok(loc.includes('screen_hint=signup'), `expected screen_hint=signup in ${loc}`)

    // 2. Create project with repo + create Issue via Git Studio + inspect overview + generate awflow plan
    const cr = await worker.fetch(new Request(`${ORIGIN}/api/projects`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        cookie: `__Host-oaw_s=${aliceTok}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        name: 'AitherOS Enterprise',
        visibility: 'private',
        repo: 'Aitherium/awnix',
        description: 'Enterprise directory & sovereign OS workspace',
      }),
    }), tEnv, { waitUntil() {} })
    assert.equal(cr.status, 201)
    const slug = (await cr.json()).project.slug
    assert.equal(slug, 'aitheros-enterprise')

    // Non-member anonymous visitor gets 404 on private project's awflow endpoint (zero leak)
    const anonAwflow = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/awflow`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workflow: 'review_pr', target_number: 42 }),
    }), tEnv, { waitUntil() {} })
    assert.equal(anonAwflow.status, 404)

    // Owner creates an Issue in Git & awflow Studio
    const issRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/github/issues`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        cookie: `__Host-oaw_s=${aliceTok}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        kind: 'Issue',
        title: 'Add ADAC command history export for enterprise admins',
        body: 'Every GUI action should emit copyable CLI + awflow scripts.',
        labels: ['good first issue'],
      }),
    }), tEnv, { waitUntil() {} })
    assert.equal(issRes.status, 201)
    const issBody = await issRes.json()
    assert.equal(issBody.ok, true)
    assert.ok(issBody.github_new_url.includes('https://github.com/aitherium/awnix/issues/new'))
    assert.ok(issBody.adac_command.git_cli.includes('gh issue create'))
    assert.ok(issBody.adac_command.awflow_script.includes('from awflow import'))

    // Overview returns counts + plain-English glossary
    const ovRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/github/overview`, {
      method: 'GET',
      headers: { cookie: `__Host-oaw_s=${aliceTok}` },
    }), tEnv, { waitUntil() {} })
    assert.equal(ovRes.status, 200)
    const ov = await ovRes.json()
    assert.equal(ov.counts.open_issues, 1)
    assert.equal(ov.counts.good_first_issues, 1)
    assert.ok(Array.isArray(ov.glossary) && ov.glossary.length >= 6)

    // Member generates deterministic awflow 3-seat PR review script
    const planRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/awflow`, {
      method: 'POST',
      headers: { cookie: `__Host-oaw_s=${aliceTok}`, 'content-type': 'application/json' },
      body: JSON.stringify({ workflow: 'review_pr', target_number: 77, budget_tokens: 120000 }),
    }), tEnv, { waitUntil() {} })
    assert.equal(planRes.status, 200)
    const planJson = await planRes.json()
    assert.equal(planJson.ok, true)
    assert.equal(planJson.plan.budget_tokens, 120000)
    assert.ok(planJson.plan.awflow_script.includes('run_workflow(main'))
    assert.ok(planJson.plan.git_cli.includes('gh pr checkout 77'))

    // Owner binds fine-grained private GitHub repo token (masked in overview, never leaked)
    const tokBindRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/github/token`, {
      method: 'PUT',
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        cookie: `__Host-oaw_s=${aliceTok}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ github_token: 'github_pat_' + '11AAABBBCCC_secret9876', workflow_file: 'openaw-awzeal.yml' }),
    }), tEnv, { waitUntil() {} })
    assert.equal(tokBindRes.status, 200)
    const tokBind = await tokBindRes.json()
    assert.equal(tokBind.integration.has_github_token, true)
    assert.equal(tokBind.integration.token_hint, 'gith…9876')
    assert.ok(!JSON.stringify(tokBind).includes('secret9876'))

    // Live multi-seat awflow execution (/awflow/run) records .jsonl journal & posts review to thread
    const origFetch = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      if (u.endsWith('/v1/chat/completions')) {
        return new Response(JSON.stringify({
          model: 'aither-small',
          usage: { total_tokens: 140 },
          choices: [{ message: { content: '- Verified RBAC lease & CSRF check\n- All unit tests pass' } }],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return origFetch(url, init)
    }
    try {
      const runRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/${slug}/awflow/run`, {
        method: 'POST',
        headers: {
          origin: ORIGIN,
          cookie: `__Host-oaw_s=${aliceTok}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          workflow: 'review_pr',
          target_number: issBody.thread.external.number,
          budget_tokens: 90000,
          post_to_channel: true,
        }),
      }), tEnv, { waitUntil() {} })
      assert.equal(runRes.status, 200)
      const runJson = await runRes.json()
      assert.equal(runJson.ok, true)
      assert.equal(runJson.seats.length, 3)
      assert.equal(runJson.tokens_used, 420)
      assert.equal(runJson.remaining_tokens, 89580)
      assert.ok(runJson.journal_jsonl.includes('"event":"workflow.complete"'))
      assert.ok(runJson.posted_message && runJson.posted_message.body.includes('awflow Run'))
    } finally {
      globalThis.fetch = origFetch
    }
  } finally {
    db.close()
  }
})

test('DELETE /api/projects/:slug is owner-only, protects hub, and cascades cleanly', async () => {
  const db = createSqliteD1()
  try {
    await db.exec(SCHEMA_SQL)
    await db.batch([
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_own', -801, 'owner', 'Owner'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_lead', -802, 'lead', 'Lead'),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_own'), 'u_own', '2029-01-01T00:00:00.000Z'),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_lead'), 'u_lead', '2029-01-01T00:00:00.000Z'),
      db.prepare("INSERT INTO projects (id, slug, name, is_hub, visibility, join_policy) VALUES ('p_hub','openaw','openAW',1,'public','open')"),
      db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_hub','u_own','owner')"),
    ])
    const tEnv = { ...ENV, DB: db }
    const req = (m, p, c, b) => worker.fetch(new Request(`${ORIGIN}${p}`, {
      method: m,
      headers: { origin: ORIGIN, 'x-openaw-csrf': '1', cookie: `__Host-oaw_s=${c}`, ...(b ? { 'content-type': 'application/json' } : {}) },
      body: b ? JSON.stringify(b) : undefined,
    }), tEnv, CTX)

    const cr = await req('POST', '/api/projects', 's_own', { name: 'Temp Project To Delete', visibility: 'private' })
    assert.equal(cr.status, 201)
    const { project } = await cr.json()
    const slug = project.slug

    // Add lead member + post a thread + create invite
    assert.equal((await req('POST', `/api/projects/${slug}/members`, 's_own', { login: 'lead', role: 'lead' })).status, 201)
    assert.equal((await req('POST', `/api/projects/${slug}/invites`, 's_own', { role: 'contributor', max_uses: 1 })).status, 201)
    const chRes = await (await req('GET', `/api/projects/${slug}/channels`, 's_own')).json()
    const general = chRes.channels.find((c) => c.key === 'general')
    const updates = chRes.channels.find((c) => c.key === 'updates')
    assert.equal((await req('POST', `/api/channels/${general.id}/messages`, 's_own', { body: 'Temp message before delete' })).status, 201)
    assert.equal((await req('POST', `/api/channels/${updates.id}/threads`, 's_own', { title: 'Temporary thread to delete', body: 'Going away with the project', tags: ['Update'] })).status, 201)

    // Lead cannot delete
    assert.equal((await req('DELETE', `/api/projects/${slug}`, 's_lead')).status, 403)
    // Owner cannot delete hub
    assert.equal((await req('DELETE', '/api/projects/openaw', 's_own')).status, 400)

    // Owner deletes project cleanly
    const del = await req('DELETE', `/api/projects/${slug}`, 's_own')
    assert.equal(del.status, 200, await del.clone().text())
    const delBody = await del.json()
    assert.equal(delBody.ok, true)
    assert.equal(delBody.deleted.slug, slug)

    // Project is gone (404) and no longer listed
    assert.equal((await req('GET', `/api/projects/${slug}/channels`, 's_own')).status, 404)
    const list = await (await req('GET', '/api/projects', 's_own')).json()
    assert.ok(!list.projects.some((p) => p.slug === slug))

    // OpenAPI advertises DELETE on /api/projects/{slug}
    const spec = await (await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), tEnv, CTX)).json()
    assert.ok(spec.paths['/api/projects/{slug}'].delete)
  } finally {
    db.close()
  }
})

test('Aither Spaces linking, live sync, directory enrichment, and MCP tools', async () => {
  const db = createSqliteD1()
  let visitorCount = 42
  const mockSpaceFetch = async (urlStr) => {
    const u = String(urlStr)
    if (u.includes('/api/myspace/browse')) {
      return new Response(JSON.stringify({
        spaces: [
          { username: 'aither', display_name: 'Aither (Prime Spirit)', entity_type: 'agent', mood: { emoji: '✦', text: 'Architect of AitherOS' } },
          { username: 'athena', display_name: 'Athena', entity_type: 'agent', mood: { emoji: '🛡', text: 'Security auditing & defense' } },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.includes('/api/myspace/resolve/aither')) {
      return new Response(JSON.stringify({ handle: 'aither', username: 'aither' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.endsWith('/api/myspace/aither')) {
      return new Response(JSON.stringify({
        username: 'aither',
        display_name: 'Aither (Prime Spirit)',
        source: 'agent',
        visitors: visitorCount,
        live: true,
        config: {
          mood: { emoji: '✦', text: 'Building sovereign AI' },
          blocks: [{ id: 'bio', type: 'bio', config: { html: '<h2>Aither</h2><p>Sovereign Prime Spirit of AitherOS.</p>' } }],
          theme: { background_type: 'gradient' },
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.endsWith('/api/myspace/aither/standing')) {
      return new Response(JSON.stringify({ display_name: 'Aither (Prime Spirit)', username: 'aither', connections: { count: 7, people: [] } }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.includes('/api/myspace/aither/guestbook')) {
      return new Response(JSON.stringify({ entries: [{ author: 'david', text: 'Hello Space!' }], total: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } })
  }
  try {
    await db.exec(SCHEMA_SQL)
    const old = '2024-01-01T00:00:00.000Z'
    const future = '2029-01-01T00:00:00.000Z'
    await db.batch([
      db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_own', 701, 'owner', 'Owner', old),
      db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_mem', 702, 'member', 'Member', old),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_own'), 'u_own', future),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_mem'), 'u_mem', future),
      db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)').bind('t_own', 'u_own', 'MCP', sha256('oaw_pat_space_owner_rw_token_000001'), 'read write', future),
      db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_hub','openaw','openAW','Hub',1,'public','open',0)"),
    ])
    const tEnv = { ...ENV, DB: db, __SPACE_FETCH: mockSpaceFetch }
    const req = (method, path, cookie, body) => worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        ...(cookie ? { cookie: `__Host-oaw_s=${cookie}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), tEnv, CTX)

    // 1. Create public Space
    const cr = await req('POST', '/api/projects', 's_own', { name: 'Aither Space Hub', visibility: 'public' })
    assert.equal(cr.status, 201)
    const { project } = await cr.json()
    const slug = project.slug

    // 2. Non-lead cannot link an Aither Space (403)
    assert.equal((await req('PUT', `/api/projects/${slug}/space`, 's_mem', { handle: 'aither' })).status, 403)

    // 3. Lead links & syncs @aither (updating description + posting sync update)
    const lk = await req('PUT', `/api/projects/${slug}/space`, 's_own', { handle: '@aither', sync_description: true, post_update: true })
    assert.equal(lk.status, 200, await lk.clone().text())
    const lkBody = await lk.json()
    assert.equal(lkBody.ok, true)
    assert.equal(lkBody.space.handle, 'aither')
    assert.equal(lkBody.space.space_url, 'https://aitherium.com/spaces/view/?h=aither')
    assert.equal(lkBody.space.visitors, 42)
    assert.equal(lkBody.space.guestbook_count, 1)
    assert.equal(lkBody.description_updated, true)
    assert.ok(lkBody.posted_thread_id)

    // 4. GET /api/spaces enriches live Aither Spaces with linked_project
    const dirRes = await req('GET', '/api/spaces?q=aither')
    assert.equal(dirRes.status, 200)
    const dir = await dirRes.json()
    assert.equal(dir.spaces.length, 1)
    assert.equal(dir.spaces[0].handle, 'aither')
    assert.equal(dir.spaces[0].linked_project.slug, slug)

    // 5. GET /api/projects exposes space_link on the project
    const plist = await (await req('GET', '/api/projects', 's_own')).json()
    const found = plist.projects.find((p) => p.slug === slug)
    assert.equal(found.space_link.handle, 'aither')
    assert.match(found.description, /Sovereign Prime Spirit/)

    // 6. POST /api/projects/:slug/space/sync pulls updated live visitor count
    visitorCount = 99
    const sy = await req('POST', `/api/projects/${slug}/space/sync`, 's_own', {})
    assert.equal(sy.status, 200)
    const syBody = await sy.json()
    assert.equal(syBody.space.visitors, 99)

    // 7. MCP list_aither_spaces & sync_aither_space work via Bearer PAT
    visitorCount = 123
    const mcpSync = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: { authorization: 'Bearer oaw_pat_space_owner_rw_token_000001', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'sync_aither_space', arguments: { project: slug } } }),
    }), tEnv, CTX)
    assert.equal(mcpSync.status, 200)
    const mcpJson = await mcpSync.json()
    assert.equal(mcpJson.result.structuredContent.space.visitors, 123)

    // 8. DELETE /api/projects/:slug/space unlinks cleanly
    const unl = await req('DELETE', `/api/projects/${slug}/space`, 's_own')
    assert.equal(unl.status, 200)
    const afterUnl = await (await req('GET', `/api/projects/${slug}/space`, 's_own')).json()
    assert.equal(afterUnl.linked, false)
  } finally {
    db.close()
  }
})

test('Archive Search (private-isolated), Member Skill Profiles, and MediaWiki + Aerie KB sync & MCP tools', async () => {
  const db = createSqliteD1()
  const mockWikiFetch = async (url) => {
    const u = String(url)
    if (u.includes('occupysaas.miraheze.org/w/api.php')) {
      if (u.includes('list=allpages')) {
        return new Response(JSON.stringify({
          query: {
            general: { sitename: 'OccupySaas', mainpage: 'Main Page' },
            allpages: [
              { pageid: 1, title: 'Main Page' },
              { pageid: 46, title: 'Company Brain' },
              { pageid: 57, title: 'Decision log' },
            ],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('list=search')) {
        return new Response(JSON.stringify({
          query: {
            search: [
              { pageid: 46, title: 'Company Brain', snippet: 'Put a <span class="searchmatch">company</span> knowledge base in Discord', wordcount: 250, timestamp: '2026-12-01T00:00:00Z' },
            ],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('prop=extracts')) {
        return new Response(JSON.stringify({
          query: {
            pages: {
              '46': {
                pageid: 46,
                title: 'Company Brain',
                fullurl: 'https://occupysaas.miraheze.org/wiki/Company_Brain',
                extract: 'Curated OccupySaaS Company Brain wiki page.',
                revisions: [{ timestamp: '2026-12-01T01:00:00Z' }],
              },
            },
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
    }
    if (u.includes('demo.aeriekb.com/rest/api/content/search')) {
      return new Response(JSON.stringify({
        results: [
          { content: { id: 'ae-101', title: 'OWASP Hardening', _links: { webui: '/spaces/SEC/pages/ae-101' }, version: { when: '2026-12-01T02:00:00Z' } }, excerpt: '<p>Confluence-compatible OWASP checklist</p>' },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.includes('demo.aeriekb.com/rest/api/content')) {
      return new Response(JSON.stringify({
        results: [
          {
            id: 'ae-101',
            title: 'OWASP Hardening',
            space: { name: 'Aerie Security' },
            body: { storage: { value: '<h1>OWASP Hardening</h1><p>Self-hosted Confluence drop-in with OIDC.</p>' } },
            version: { when: '2026-12-01T02:00:00Z' },
            _links: { webui: '/spaces/SEC/pages/ae-101' },
          },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response('not found', { status: 404 })
  }
  try {
    await db.exec(SCHEMA_SQL)
    const future = new Date(Date.now() + 864e5).toISOString()
    const old = new Date(Date.now() - 30 * 864e5).toISOString()
    await db.batch([
      db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_lead', 801, 'chrisb', 'Chris Bedford', old),
      db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_out', 802, 'outsider', 'Outsider', old),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_lead'), 'u_lead', future),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_out'), 'u_out', future),
      db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)').bind('t_lead', 'u_lead', 'MCP', sha256('oaw_pat_archive_wiki_lead_token_001'), 'read write', future),
      db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_hub','openaw','openAW','Hub',1,'public','open',0)"),
    ])
    const tEnv = { ...ENV, DB: db, __WIKI_FETCH: mockWikiFetch }
    const req = (method, path, cookie, body) => worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        ...(cookie ? { cookie: `__Host-oaw_s=${cookie}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), tEnv, CTX)

    // 1. Update Member Skill Profile
    const profPut = await req('PUT', '/api/me/profile', 's_lead', {
      headline: 'MediaWiki & Collective Organizer',
      bio: 'Building sovereign open-source collective tools.',
      skills: ['MediaWiki', 'MCP', 'Go'],
      languages: ['Python', 'Go', 'JavaScript'],
      non_tech_skills: ['Community Management', 'Grant Writing'],
      availability: 'collaborating',
      aither_space_handle: 'chrisb',
      website_url: 'https://occupysaas.miraheze.org',
    })
    assert.equal(profPut.status, 200, await profPut.clone().text())
    const profBody = await profPut.json()
    assert.deepEqual(profBody.profile.skills, ['MediaWiki', 'MCP', 'Go'])
    assert.equal(profBody.profile.space_url, 'https://aitherium.com/spaces/view/?h=chrisb')

    const dirRes = await req('GET', '/api/profiles?skill=community')
    assert.equal(dirRes.status, 200)
    const dir = await dirRes.json()
    assert.equal(dir.profiles.length, 1)
    assert.equal(dir.profiles[0].login, 'chrisb')

    // 2. Create a public Space (OccupySaaS) and a private Space (Stealth Vault)
    const pubCr = await (await req('POST', '/api/projects', 's_lead', { name: 'OccupySaaS', visibility: 'public' })).json()
    const privCr = await (await req('POST', '/api/projects', 's_lead', { name: 'Stealth Vault', visibility: 'private' })).json()
    const pubSlug = pubCr.project.slug
    const privSlug = privCr.project.slug

    // Post searchable thread + chat message in both
    const pubChs = (await (await req('GET', `/api/projects/${pubSlug}/channels`, 's_lead')).json()).channels
    const privChs = (await (await req('GET', `/api/projects/${privSlug}/channels`, 's_lead')).json()).channels
    const pubUpd = pubChs.find((c) => c.key === 'updates')
    const pubGen = pubChs.find((c) => c.key === 'general')
    const privUpd = privChs.find((c) => c.key === 'updates')
    assert.equal((await req('POST', `/api/channels/${pubUpd.id}/threads`, 's_lead', { title: 'Miraheze Wiki Rollout', body: 'Sovereign discourse and wiki migration notes.', tags: ['Update'] })).status, 201)
    assert.equal((await req('POST', `/api/channels/${pubGen.id}/messages`, 's_lead', { body: 'Remember teamsgrade search finds old decisions.' })).status, 201)
    assert.equal((await req('POST', `/api/channels/${privUpd.id}/threads`, 's_lead', { title: 'Classified Sovereign Blueprint', body: 'Top secret roadmap item xyzzy99.', tags: ['Update'] })).status, 201)

    // 3. Archive search finds public thread + chat + profile, AND strictly hides private Space from outsider
    const pubSearch = await (await req('GET', '/api/archive/search?q=teamsgrade')).json()
    assert.equal(pubSearch.messages.length, 1)
    assert.equal(pubSearch.messages[0].project_slug, pubSlug)

    const leadPriv = await (await req('GET', '/api/archive/search?q=xyzzy99', 's_lead')).json()
    assert.equal(leadPriv.threads.length, 1)
    assert.equal(leadPriv.threads[0].project_slug, privSlug)

    const outPriv = await (await req('GET', '/api/archive/search?q=xyzzy99', 's_out')).json()
    assert.equal(outPriv.total, 0)
    const outDirect = await (await req('GET', `/api/archive/search?project=${privSlug}&q=xyzzy99`, 's_out')).json()
    assert.equal(outDirect.total, 0)

    // 4. SSRF guard blocks private/local wiki URLs
    assert.equal((await req('PUT', `/api/projects/${pubSlug}/wiki`, 's_lead', { base_url: 'http://127.0.0.1:8080' })).status, 400)
    assert.equal((await req('PUT', `/api/projects/${pubSlug}/wiki`, 's_lead', { base_url: 'https://localhost/w' })).status, 400)

    // 5. Link MediaWiki (Miraheze), search & read page
    const mwLink = await req('PUT', `/api/projects/${pubSlug}/wiki`, 's_lead', { base_url: 'https://occupysaas.miraheze.org', post_update: true })
    assert.equal(mwLink.status, 200, await mwLink.clone().text())
    const mwBody = await mwLink.json()
    assert.equal(mwBody.wiki.wiki_type, 'mediawiki')
    assert.equal(mwBody.wiki.site_name, 'OccupySaas')
    assert.equal(mwBody.wiki.page_count, 3)

    const mwSearch = await (await req('GET', `/api/projects/${pubSlug}/wiki/search?q=company+brain`)).json()
    assert.equal(mwSearch.hits.length, 1)
    assert.equal(mwSearch.hits[0].title, 'Company Brain')

    const mwPage = await (await req('GET', `/api/projects/${pubSlug}/wiki/page?title=Company+Brain`)).json()
    assert.match(mwPage.page.text, /Curated OccupySaaS Company Brain/)

    // 6. MCP archive_search, list_member_profiles, search_space_wiki, read_space_wiki_page
    const callMcp = async (name, args) => {
      const r = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { authorization: 'Bearer oaw_pat_archive_wiki_lead_token_001', 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      }), tEnv, CTX)
      assert.equal(r.status, 200)
      return (await r.json()).result.structuredContent
    }
    const mArch = await callMcp('archive_search', { query: 'Miraheze' })
    assert.ok(mArch.threads.length >= 1)
    const mProf = await callMcp('list_member_profiles', { skill: 'MediaWiki' })
    assert.equal(mProf.profiles[0].login, 'chrisb')
    const mWikiS = await callMcp('search_space_wiki', { project: pubSlug, query: 'company brain' })
    assert.equal(mWikiS.hits[0].title, 'Company Brain')
    const mWikiP = await callMcp('read_space_wiki_page', { project: pubSlug, title: 'Company Brain' })
    assert.match(mWikiP.page.text, /Curated OccupySaaS/)

    // 7. Link Aerie / Confluence REST API KB and verify search + page read
    const aeLink = await req('PUT', `/api/projects/${pubSlug}/wiki`, 's_lead', { base_url: 'https://demo.aeriekb.com', wiki_type: 'aerie' })
    assert.equal(aeLink.status, 200, await aeLink.clone().text())
    const aeBody = await aeLink.json()
    assert.equal(aeBody.wiki.wiki_type, 'aerie')
    assert.equal(aeBody.wiki.page_count, 1)
    const aeSearch = await (await req('GET', `/api/projects/${pubSlug}/wiki/search?q=OWASP`)).json()
    assert.equal(aeSearch.hits[0].title, 'OWASP Hardening')
    const aePage = await (await req('GET', `/api/projects/${pubSlug}/wiki/page?title=OWASP+Hardening`)).json()
    assert.match(aePage.page.text, /Confluence drop-in with OIDC/)

    assert.equal((await req('DELETE', `/api/projects/${pubSlug}/wiki`, 's_lead')).status, 200)

    // 8. Compute-backed Home endpoints (POST /api/search, /api/research serve edge preview/401 fail-closed; /api/app-build requires sign-in after 2 free edge previews)
    for (const path of ['/api/search', '/api/research']) {
      const anon = await worker.fetch(new Request(`${ORIGIN}${path}`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'hello', prompt: 'hello' }),
      }), tEnv, CTX)
      assert.ok(anon.status === 200 || anon.status === 401, `${path} returned unexpected status ${anon.status}`)
    }
    for (let i = 0; i < 2; i++) {
      const previewRes = await worker.fetch(new Request(`${ORIGIN}/api/app-build`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: 'hello' }),
      }), tEnv, CTX)
      assert.equal(previewRes.status, 200, `/api/app-build anonymous preview #${i + 1} should succeed`)
    }
    const blockedBuild = await worker.fetch(new Request(`${ORIGIN}/api/app-build`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'hello' }),
    }), tEnv, CTX)
    assert.equal(blockedBuild.status, 401, '/api/app-build must require sign-in after anonymous preview quota')
    assert.equal((await blockedBuild.json()).error.code, 'auth_required')
  } finally {
    db.close()
  }
})

test('GitHub + LinkedIn Profile Importer, Socials (Discord/X/Bluesky/Substack), Export, News Wire & Site-Admin User Delete', async () => {
  const db = createSqliteD1()
  const mockGhFetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/users/wizzense')) {
      return new Response(JSON.stringify({
        login: 'wizzense',
        bio: 'Building sovereign AI systems & AitherOS',
        location: 'Pacific (UTC-8)',
        blog: 'https://aitherium.com',
        twitter_username: 'wizzense_dev',
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.includes('/users/wizzense/repos')) {
      return new Response(JSON.stringify([
        { name: 'awdk', full_name: 'Aitherium/awdk', html_url: 'https://github.com/Aitherium/awdk', language: 'Python', stargazers_count: 142, description: 'Local-first AI agent SDK with MCP & CUDA', topics: ['mcp', 'ai-agents', 'cuda'], fork: false, archived: false, pushed_at: '2026-12-01T00:00:00Z' },
        { name: 'zeroauthy', full_name: 'occupysaas/zeroauthy', html_url: 'https://github.com/occupysaas/zeroauthy', language: 'Go', stargazers_count: 696, description: 'Clean-room Auth0 replacement with OIDC', topics: ['oidc', 'security'], fork: false, archived: false, pushed_at: '2026-11-30T00:00:00Z' },
      ]), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response('{}', { status: 404 })
  }
  const tEnv = { ...ENV, DB: db, __GITHUB_FETCH: mockGhFetch }
  try {
    await db.exec(SCHEMA_SQL)
    const future = new Date(Date.now() + 864e5).toISOString()
    const old = new Date(Date.now() - 30 * 864e5).toISOString()
    await db.batch([
      db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_adm', -9001, 'david', 'David', old),
      db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_dup', -9002, 'david-u9gq', 'David Full Legal', old),
      db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_reg', 9003, 'alice', 'Alice', old),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_adm'), 'u_adm', future),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_dup'), 'u_dup', future),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_reg'), 'u_reg', future),
    ])

    const req = (method, path, token, body) => worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        ...(token ? { cookie: `__Host-oaw_s=${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), tEnv, CTX)

    // 1. GitHub profile & repo import
    const ghImp = await req('POST', '/api/me/profile/import-github', 's_adm', { github_login: 'wizzense' })
    assert.equal(ghImp.status, 200, await ghImp.clone().text())
    const ghBody = await ghImp.json()
    assert.equal(ghBody.featured_count, 2)
    assert.ok(ghBody.profile.languages.includes('Go'))
    assert.ok(ghBody.profile.languages.includes('Python'))
    assert.equal(ghBody.profile.x_handle, 'wizzense_dev')
    assert.equal(ghBody.profile.featured_projects[0].name, 'zeroauthy')

    // 2. LinkedIn CSV + Paste import & social linking (Discord, Bluesky, Substack)
    const liImp = await req('POST', '/api/me/profile/import-linkedin', 's_adm', {
      skills_csv: 'Name\nProduct Management\nRust\nTechnical Writing\n',
      paste_text: 'Founder & Systems Architect\nAbout\nBuilding sovereign open-source infrastructure\nhttps://linkedin.com/in/david-builder',
    })
    assert.equal(liImp.status, 200, await liImp.clone().text())
    const liBody = await liImp.json()
    assert.ok(liBody.profile.skills.includes('Rust'))
    assert.ok(liBody.profile.non_tech_skills.includes('Product Management'))
    assert.equal(liBody.profile.linkedin_url, 'https://linkedin.com/in/david-builder')

    const soc = await req('PUT', '/api/me/profile', 's_adm', {
      discord_handle: 'wizzard7754',
      bsky_handle: 'david.bsky.social',
      substack_url: 'https://aitherium.substack.com',
    })
    assert.equal(soc.status, 200, await soc.clone().text())
    const socBody = await soc.json()
    assert.equal(socBody.profile.discord_handle, 'wizzard7754')
    assert.equal(socBody.profile.bsky_url, 'https://bsky.app/profile/david.bsky.social')
    assert.equal(socBody.profile.substack_url, 'https://aitherium.substack.com/')

    // 3. Export JSON + Markdown
    const expMd = await req('GET', '/api/me/profile/export?format=md', 's_adm')
    assert.equal(expMd.status, 200)
    const mdText = await expMd.text()
    assert.match(mdText, /zeroauthy/)
    assert.match(mdText, /substack\.com/)

    // 4. Site-admin user delete blocks non-admins (403) and deletes duplicate shadow user cleanly
    const nonAdmDel = await req('DELETE', '/api/admin/users/david-u9gq', 's_reg')
    assert.equal(nonAdmDel.status, 403)
    const admDel = await req('DELETE', '/api/admin/users/david-u9gq', 's_adm')
    assert.equal(admDel.status, 200, await admDel.clone().text())
    const gone = await req('GET', '/api/profiles/david-u9gq')
    assert.equal(gone.status, 404)

    // 5. News wire endpoint responds 200
    const newsRes = await req('GET', '/api/news')
    assert.equal(newsRes.status, 200)
    const newsBody = await newsRes.json()
    assert.ok(Array.isArray(newsBody.items))

    // 6. POST /api/sync/discord-profile is site-admin gated and upserts Discord Info Card + Space membership
    const nonAdmSync = await req('POST', '/api/sync/discord-profile', 's_reg', {
      discord_user_id: '987654321012345678',
      login: 'ne0codex',
      display_name: 'ne0codex',
    })
    assert.equal(nonAdmSync.status, 403)

    const syncRes = await req('POST', '/api/sync/discord-profile', 's_adm', {
      discord_user_id: '987654321012345678',
      login: 'ne0codex',
      display_name: 'Ne0 Codex',
      headline: 'Replacing Okta with open auth',
      bio: 'Building zeroauthy and sovereign tooling',
      skills: ['Go', 'Rust', 'OIDC'],
      languages: ['Go', 'Rust'],
      featured_projects: [
        { name: 'zeroauthy', url: 'https://github.com/occupysaas/zeroauthy', description: 'Open Auth0 replacement', language: 'Go', stars: 420 },
      ],
      aither_space_handle: 'ne0codex',
      github_url: 'https://github.com/ne0codex',
      linkedin_url: 'https://www.linkedin.com/in/ne0codex',
      verified_aionyn: true,
    })
    assert.equal(syncRes.status, 200, await syncRes.clone().text())
    const syncBody = await syncRes.json()
    assert.equal(syncBody.ok, true)
    assert.equal(syncBody.created, true)
    assert.equal(syncBody.profile.login, 'ne0codex')
    assert.equal(syncBody.profile.aither_space_handle, 'ne0codex')
    assert.equal(syncBody.profile.verification_tier, 'aionyn_verified')
    assert.ok(syncBody.profile.skills.includes('OIDC'))
    assert.equal(syncBody.profile.featured_projects[0].name, 'zeroauthy')

    // Re-syncing the same Discord user updates idempotently without creating a duplicate
    const resync = await req('POST', '/api/sync/discord-profile', 's_adm', {
      discord_user_id: '987654321012345678',
      login: 'ne0codex',
      display_name: 'Ne0 Codex',
      skills: ['Kubernetes'],
    })
    assert.equal(resync.status, 200)
    const resyncBody = await resync.json()
    assert.equal(resyncBody.created, false)
    assert.ok(resyncBody.profile.skills.includes('OIDC'))
    assert.ok(resyncBody.profile.skills.includes('Kubernetes'))

    // Public profile endpoint serves the synced Discord card
    const pubProf = await req('GET', '/api/profiles/ne0codex')
    assert.equal(pubProf.status, 200)
    const pubJson = await pubProf.json()
    assert.equal(pubJson.profile.linkedin_url, 'https://www.linkedin.com/in/ne0codex')
  } finally {
    db.close()
  }
})

test('Aither Space readme_card sync, legacy D1 table migration, aionyn_verified, and SSR/Org card links', async () => {
  const migDb = createSqliteD1()
  try {
    await migDb.exec(SCHEMA_SQL)
    // Simulate a legacy project_space_links table lacking readme_card_json and aionyn_verified
    await migDb.exec(`
      CREATE TABLE project_space_links (
        project_id TEXT PRIMARY KEY,
        space_handle TEXT NOT NULL,
        space_url TEXT NOT NULL,
        display_name TEXT,
        entity_type TEXT,
        mood_emoji TEXT,
        mood_text TEXT,
        bio_excerpt TEXT,
        visitors INTEGER NOT NULL DEFAULT 0,
        theme_json TEXT,
        standing_json TEXT,
        guestbook_count INTEGER NOT NULL DEFAULT 0,
        sync_mode TEXT NOT NULL DEFAULT 'bidirectional',
        synced_at TEXT,
        linked_by TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
    `)
    const old = '2024-01-01T00:00:00.000Z'
    const future = '2029-01-01T00:00:00.000Z'
    await migDb.batch([
      migDb.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_m3', 950, 'm3lead', 'M3 Lead', old),
      migDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_m3'), 'u_m3', future),
      migDb.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_hub','openaw','openAW','Hub',1,'public','open',0)"),
    ])

    let syncRound = 1
    const mockSpaceFetch = async (urlStr) => {
      const u = String(urlStr)
      if (u.includes('/api/myspace/resolve/')) {
        const h = decodeURIComponent(u.split('/').pop() || '')
        return new Response(JSON.stringify({ handle: h, username: h }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.endsWith('/standing')) {
        return new Response(JSON.stringify({ display_name: 'M3 Sovereign', connections: { count: 4 } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('/guestbook')) {
        return new Response(JSON.stringify({ entries: [], total: 0 }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.endsWith('/api/myspace/m3_envelope')) {
        return new Response(JSON.stringify({
          username: 'm3_envelope',
          display_name: 'M3 Sovereign',
          source: 'local',
          live: true,
          envelope: { v: 1, payload: 'e30=', sig: 'AAAA', pubkey: 'BBBB' },
          visitors: 17 + syncRound,
          config: {
            mood: { emoji: '✦', text: 'Signed README live' },
            blocks: [
              {
                id: 'readme-card-1',
                type: 'readme_card',
                order: 0,
                config: {
                  title: syncRound === 1 ? 'Sovereign Node v1' : 'Sovereign Node v2',
                  tagline: 'One signed README across 6 surfaces',
                  accent_color: syncRound === 1 ? '#5AD1FF' : 'not-a-color',
                  markdown: '# Heading\n\nBuilt with **awspace** and [AitherOS](https://aitherium.com).',
                  badges: ['P-256', 'OSS', 'p-256', 'Edge'],
                  constellation: {
                    audience: 'Developer',
                    town_parcel: 'north-ridge',
                    openaw_project: 'm3-card-proj',
                    shadowbroker_topics: ['Cyber', 'AI', 'cyber'],
                    relay_channels: ['space-m3', '#Core-Ops'],
                    aionyn_feed: true,
                    workspace_id: 'ws_core',
                    academy_id: 'acad_1',
                    classroom_id: 'cls_2',
                    enclave_id: 'enc_9',
                  },
                },
              },
            ],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.endsWith('/api/myspace/m3_platform')) {
        return new Response(JSON.stringify({
          username: 'm3_platform',
          display_name: 'Platform Only',
          source: 'platform',
          live: true,
          envelope: { v: 1 },
          config: {
            blocks: [
              {
                id: 'readme-card-1',
                type: 'readme_card',
                config: {
                  title: 'Platform Draft',
                  tagline: 'Hosted on platform without external P-256 origin',
                  badges: ['Draft'],
                  constellation: { audience: 'casual' },
                },
              },
            ],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }

    const tEnv = { ...ENV, DB: migDb, __SPACE_FETCH: mockSpaceFetch }
    const req = (method, path, cookie, body) => worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        ...(cookie ? { cookie: `__Host-oaw_s=${cookie}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), tEnv, CTX)

    // 1. Legacy project_space_links table migrates idempotently on first read
    const listBefore = await req('GET', '/api/projects')
    assert.equal(listBefore.status, 200)
    const pragmaCols = await migDb.prepare('PRAGMA table_info(project_space_links)').all()
    const colNames = new Set(pragmaCols.results.map((c) => c.name))
    assert.ok(colNames.has('readme_card_json'), 'ensureSpaceLinksTable must add readme_card_json')
    assert.ok(colNames.has('aionyn_verified'), 'ensureSpaceLinksTable must add aionyn_verified')

    // 2. Create project & link envelope-verified Space (source='local', envelope present, live=true)
    const cr = await req('POST', '/api/projects', 's_m3', {
      name: 'M3 Card Proj',
      slug: 'm3-card-proj',
      visibility: 'public',
      group_kind: 'community',
      world_link: { workspace_slug: 'ws-core', town_parcel: 'north-ridge', relay_channel: '#space-m3' },
    })
    assert.equal(cr.status, 201)

    const putRes = await req('PUT', '/api/projects/m3-card-proj/space', 's_m3', { handle: 'm3_envelope' })
    assert.equal(putRes.status, 200, await putRes.clone().text())
    const putBody = await putRes.json()
    assert.equal(putBody.space.aionyn_verified, true)
    assert.deepEqual(putBody.space.readme_card, {
      title: 'Sovereign Node v1',
      tagline: 'One signed README across 6 surfaces',
      accent_color: '#5ad1ff',
      excerpt: 'Heading Built with awspace and AitherOS.',
      badges: ['P-256', 'OSS', 'Edge'],
      constellation: {
        audience: 'developer',
        town_parcel: 'north-ridge',
        openaw_project: 'm3-card-proj',
        shadowbroker_topics: ['cyber', 'ai'],
        relay_channels: ['#space-m3', '#core-ops'],
        aionyn_feed: true,
        workspace_id: 'ws_core',
        academy_id: 'acad_1',
        classroom_id: 'cls_2',
        enclave_id: 'enc_9',
      },
    })

    // 3. Verify GET /api/projects, GET /api/projects/:slug, GET /api/projects/:slug/channels expose readme_card & aionyn_verified
    const listAfter = await (await req('GET', '/api/projects')).json()
    const cardProj = listAfter.projects.find((p) => p.slug === 'm3-card-proj')
    assert.ok(cardProj)
    assert.equal(cardProj.space_link.aionyn_verified, true)
    assert.equal(cardProj.space_link.readme_card.title, 'Sovereign Node v1')
    assert.deepEqual(cardProj.space_link.readme_card.constellation.shadowbroker_topics, ['cyber', 'ai'])

    const getSingle = await (await req('GET', '/api/projects/m3-card-proj')).json()
    assert.equal(getSingle.project.group_kind, 'community')
    assert.equal(getSingle.project.world_link.workspace_slug, 'ws-core')
    assert.equal(getSingle.project.space_link.aionyn_verified, true)
    assert.equal(getSingle.project.space_link.readme_card.title, 'Sovereign Node v1')

    const getChans = await (await req('GET', '/api/projects/m3-card-proj/channels')).json()
    assert.equal(getChans.project.space_link.aionyn_verified, true)
    assert.equal(getChans.project.space_link.readme_card.constellation.enclave_id, 'enc_9')

    // 4. Re-sync updates readme_card_json & sanitizes invalid accent_color
    syncRound = 2
    const syncRes = await req('POST', '/api/projects/m3-card-proj/space/sync', 's_m3', {})
    assert.equal(syncRes.status, 200)
    const syncJson = await syncRes.json()
    assert.equal(syncJson.space.readme_card.title, 'Sovereign Node v2')
    assert.equal(syncJson.space.readme_card.accent_color, '')

    // 5. SSR /p/m3-card-proj renders readme_card, Aionyn Verified, and signed metadata chips (without off-site redirects)
    const ssrRes = await req('GET', '/p/m3-card-proj')
    assert.equal(ssrRes.status, 200)
    const ssrHtml = await ssrRes.text()
    for (const needle of [
      'Aionyn Verified',
      'Sovereign Node v2',
      'One signed README across 6 surfaces',
      'ShadowBroker · cyber, ai',
      'Town · north-ridge',
      'Aither Workspaces',
      'Aither Academy &gt; Classroom',
      'Aither Core',
    ]) {
      assert.ok(ssrHtml.includes(needle), `SSR /p/m3-card-proj missing: ${needle}`)
    }

    // 6. Platform source without aionyn_verified remains aionyn_verified === false
    const cr2 = await req('POST', '/api/projects', 's_m3', { name: 'Plain Platform', slug: 'plain-platform', visibility: 'public' })
    assert.equal(cr2.status, 201)
    const put2 = await (await req('PUT', '/api/projects/plain-platform/space', 's_m3', { handle: 'm3_platform' })).json()
    assert.equal(put2.space.aionyn_verified, false)
    assert.equal(put2.space.readme_card.title, 'Platform Draft')
  } finally {
    migDb.close()
  }

  // 7. Verify public/app.js & public/app.css render readme_card, aionyn_verified, and 3-Door / 5-Room links cleanly
  const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  const appCss = readFileSync(new URL('../public/app.css', import.meta.url), 'utf8')
  new Function(appJs) // syntax check
  for (const needle of [
    'renderSpaceReadmeAndVerified',
    'renderOrgRoomLinks',
    'aionyn_verified',
    'Aionyn Verified',
    'Aither Spaces',
    'Aither Hearth',
    'Aither Workspaces',
    'Aither Academy > Classroom',
    'Aither Core',
    'aionyn.com',
    'openaw.org',
    'aitherium.com',
  ]) {
    assert.ok(appJs.includes(needle), `public/app.js missing: ${needle}`)
  }
  for (const cssNeedle of ['.hub-card-hit', '.hub-card-readme', '.hub-card-doors', '.door-chip']) {
    assert.ok(appCss.includes(cssNeedle), `public/app.css missing: ${cssNeedle}`)
  }
})

test('Gate 2 regressions: restricted relay channel stripping, badge dict normalization, explicit aionyn_verified:false, MCP schemas, and cross-module family isolation', async () => {
  const regDb = createSqliteD1()
  try {
    await regDb.exec(SCHEMA_SQL)
    const old = '2024-01-01T00:00:00.000Z'
    const future = '2029-01-01T00:00:00.000Z'
    await regDb.batch([
      regDb.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_alice', 960, 'alice', 'Alice', old),
      regDb.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_eve', 961, 'eve', 'Eve', old),
      regDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_alice'), 'u_alice', future),
      regDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_eve'), 'u_eve', future),
      regDb.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)').bind('t_alice', 'u_alice', 'MCP', sha256('oaw_pat_reg_alice_rw_token_000001'), 'read write', future),
      regDb.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_hub','openaw','openAW','Hub',1,'public','open',0)"),
    ])

    const mockSpaceFetch = async (urlStr) => {
      const u = String(urlStr)
      if (u.includes('/api/myspace/browse')) {
        return new Response(JSON.stringify({
          spaces: [
            {
              username: 'alice_sanitized',
              display_name: 'Alice Sanitized',
              aionyn_verified: false,
              readme_card: {
                title: 'Sanitized Browse Card',
                badges: ['OSS', { alt: 'Signed P-256', src: 'https://img.shields.io/badge/p256-ok-blue' }],
                constellation: {
                  relay_channels: ['#ops', '#decisions', '#agents', '#session-123', '#family', '#internal', '#space-alice'],
                },
              },
            },
          ],
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('/api/myspace/resolve/')) {
        const h = decodeURIComponent(u.split('/').pop() || '')
        return new Response(JSON.stringify({ handle: h, username: h }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.endsWith('/standing')) {
        return new Response(JSON.stringify({ display_name: 'Alice', connections: { count: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('/guestbook')) {
        return new Response(JSON.stringify({ entries: [], total: 0 }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.endsWith('/api/myspace/alice_sanitized')) {
        return new Response(JSON.stringify({
          username: 'alice_sanitized',
          display_name: 'Alice Sanitized',
          source: 'pages',
          live: true,
          aionyn_verified: false,
          envelope: { v: 1, payload: 'e30=', sig: 'AAAA', pubkey: 'BBBB' },
          config: {
            blocks: [
              {
                id: 'readme-card-1',
                type: 'readme_card',
                config: {
                  title: 'Sanitized Card',
                  tagline: 'Restricted channels must be stripped',
                  badges: [
                    'Verified',
                    { alt: 'CI Passing', src: 'https://img.shields.io/badge/ci-green' },
                    { label: 'Apache-2.0' },
                    { alt: '', src: 'https://example.com/empty.svg' },
                    { unrelated: 123 },
                  ],
                  constellation: {
                    relay_channels: ['#ops', '#decisions', '#agents', '#session-999', '#family', '#internal', '#space-alice', '#core-ops'],
                  },
                },
              },
            ],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.endsWith('/api/myspace/fam_handle')) {
        return new Response(JSON.stringify({
          username: 'fam_handle',
          display_name: 'Family Handle',
          source: 'pages',
          live: true,
          aionyn_verified: true,
          config: { blocks: [] },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }

    const tEnv = { ...ENV, DB: regDb, __SPACE_FETCH: mockSpaceFetch }
    const req = (method, path, cookie, body) => worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'x-openaw-csrf': '1',
        ...(cookie ? { cookie: `__Host-oaw_s=${cookie}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), tEnv, CTX)

    // 1. Public project + space link: strips #ops/#decisions/#agents/#session-*/#family/#internal, normalizes object badges, preserves explicit aionyn_verified:false
    assert.equal((await req('POST', '/api/projects', 's_alice', { name: 'Sanitized Pub', slug: 'sanitized-pub', visibility: 'public' })).status, 201)
    const linkRes = await req('PUT', '/api/projects/sanitized-pub/space', 's_alice', { handle: 'alice_sanitized' })
    assert.equal(linkRes.status, 200, await linkRes.clone().text())
    const linkBody = await linkRes.json()
    assert.equal(linkBody.space.aionyn_verified, false, 'explicit server-attested aionyn_verified:false must not be overridden by envelope')
    assert.deepEqual(linkBody.space.readme_card.badges, ['Verified', 'CI Passing', 'Apache-2.0'])
    assert.ok(!JSON.stringify(linkBody.space.readme_card.badges).includes('[object Object]'))
    assert.deepEqual(linkBody.space.readme_card.constellation.relay_channels, ['#space-alice', '#core-ops'])

    const ssrRes = await req('GET', '/p/sanitized-pub')
    assert.equal(ssrRes.status, 200)
    const ssrHtml = await ssrRes.text()
    assert.ok(!ssrHtml.includes('Relay · #ops'))
    assert.ok(!ssrHtml.includes('Relay · #decisions'))
    assert.ok(!ssrHtml.includes('[object Object]'))
    assert.ok(ssrHtml.includes('Relay · #space-alice'))
    assert.ok(ssrHtml.includes('CI Passing'))

    // GET /api/spaces browse also sanitizes readme_card & preserves explicit aionyn_verified:false
    const browseRes = await req('GET', '/api/spaces?q=alice_sanitized')
    assert.equal(browseRes.status, 200)
    const browseBody = await browseRes.json()
    assert.equal(browseBody.spaces.length, 1)
    assert.equal(browseBody.spaces[0].aionyn_verified, false)
    assert.deepEqual(browseBody.spaces[0].readme_card.badges, ['OSS', 'Signed P-256'])
    assert.deepEqual(browseBody.spaces[0].readme_card.constellation.relay_channels, ['#space-alice'])

    // 2. Hearth created via POST /api/surfaces/create-and-link persists group_kind = 'family' in BOTH projects & project_world_meta
    const hearthRes = await req('POST', '/api/surfaces/create-and-link', 's_alice', {
      surface_kind: 'hearth',
      surface_id: 'hearth-reg-1',
      name: 'Alice Hearth Reg',
      slug: 'alice-hearth-reg',
    })
    assert.equal(hearthRes.status, 201, await hearthRes.clone().text())
    const hearthBody = await hearthRes.json()
    assert.equal(hearthBody.project.group_kind, 'family')
    assert.equal(hearthBody.project.visibility, 'private')
    const pRow = await regDb.prepare('SELECT id, group_kind, visibility FROM projects WHERE slug = ?').bind('alice-hearth-reg').first()
    const wmRow = await regDb.prepare('SELECT group_kind FROM project_world_meta WHERE project_id = ?').bind(pRow.id).first()
    assert.equal(pRow.group_kind, 'family')
    assert.equal(wmRow.group_kind, 'family')

    // Link a space to Hearth and cross-link from Hearth -> sanitized-pub so we can verify crosslink/crosstalk/surfaces isolation
    assert.equal((await req('PUT', '/api/projects/alice-hearth-reg/space', 's_alice', { handle: 'fam_handle' })).status, 200)
    assert.equal((await req('POST', '/api/spaces/alice-hearth-reg/links', 's_alice', { target_slug: 'sanitized-pub', note: 'SecretHearthLink999' })).status, 201)

    // Create a second family project where ONLY projects.group_kind = 'family' (project_world_meta corrupted/set to 'community' and projects.visibility = 'public')
    await regDb.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, group_kind, position) VALUES ('prj_fam_col','fam-col-only','Fam Col Only','SecretFamilyColOnly',0,'public','open','family',9)").run()
    await regDb.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_fam_col','u_alice','owner')").run()
    await regDb.prepare("INSERT INTO channels (id, project_id, key, name, type, indexable, position) VALUES ('ch_fam_col','prj_fam_col','updates','updates','forum',1,1)").run()
    await regDb.prepare("INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id) VALUES ('thr_fam_col','ch_fam_col','prj_fam_col','post','SecretFamilyColThread mentions s/sanitized-pub','SecretFamilyColBody', 'u_alice')").run()
    // Also corrupt alice-hearth-reg visibility='public' & delete its project_world_meta row to test projects.group_kind fallback alone!
    await regDb.prepare("UPDATE projects SET visibility = 'public' WHERE slug = 'alice-hearth-reg'").run()
    await regDb.prepare("DELETE FROM project_world_meta WHERE project_id = ?").bind(pRow.id).run()

    // 3. Cross-module fail-closed isolation for eve / anonymous when ONLY projects.group_kind = 'family' & visibility = 'public'
    assert.equal((await req('GET', '/api/projects/alice-hearth-reg', 's_eve')).status, 404)
    assert.equal((await req('GET', '/api/projects/fam-col-only', 's_eve')).status, 404)

    // fetchAitherSpacesDirectory must NOT expose alice-hearth-reg as linked_project
    const dirFam = await (await req('GET', '/api/spaces?q=fam_handle')).json()
    assert.equal(dirFam.spaces.length, 0, 'family space must not appear in /api/spaces d1/linked directory')
    const spaceFam = await (await req('GET', '/api/spaces/fam_handle')).json()
    assert.equal(spaceFam.linked_project, null, 'family space must not leak as linked_project')

    // workspace-crosslink.js: GET /api/surfaces/links, /api/spaces/:slug/surfaces, /api/spaces/:slug/links, /api/spaces/:slug/crosstalk
    const surfLinksEve = await (await req('GET', '/api/surfaces/links', 's_eve')).json()
    assert.equal(surfLinksEve.links.some((l) => l.project_slug === 'alice-hearth-reg'), false)
    assert.equal((await req('GET', '/api/spaces/alice-hearth-reg/surfaces', 's_eve')).status, 404)
    assert.equal((await req('GET', '/api/spaces/alice-hearth-reg/links', 's_eve')).status, 404)
    const pubLinksEve = await (await req('GET', '/api/spaces/sanitized-pub/links', 's_eve')).json()
    assert.equal(pubLinksEve.links.some((l) => l.source_slug === 'alice-hearth-reg'), false, 'public space links must hide family source')
    const pubXtEve = await (await req('GET', '/api/spaces/sanitized-pub/crosstalk', 's_eve')).json()
    assert.equal(JSON.stringify(pubXtEve).includes('alice-hearth-reg'), false, 'public crosstalk must hide family cross-links')
    assert.equal(JSON.stringify(pubXtEve).includes('SecretFamilyColThread'), false, 'public crosstalk must hide family mentions')

    // workspace-aitherone.js: resolveProjectAccess must fail-closed 404 for anonymous/outsider on family workspace
    const oneAnon = await req('GET', '/api/one/docs?project=fam-col-only')
    assert.equal(oneAnon.status, 404)
    const oneEve = await req('GET', '/api/one/docs?project=alice-hearth-reg', 's_eve')
    assert.equal(oneEve.status, 404)

    // social-api.js: GET /api/feed and GET /s/:slug must never leak family threads/projects
    const feedEve = await (await req('GET', '/api/feed', 's_eve')).json()
    assert.equal(JSON.stringify(feedEve).includes('SecretFamilyColThread'), false)
    const famColHtml = await (await req('GET', '/s/fam-col-only')).text()
    assert.equal(famColHtml.includes('SecretFamilyColThread'), false)
    const aliceHearthHtml = await (await req('GET', '/s/alice-hearth-reg')).text()
    assert.equal(aliceHearthHtml.includes('SecretFamilyColThread'), false)

    // 4. MCP tools/list exposes group_kind and world_link on create_project and update_project
    const mcpListRes = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: { authorization: 'Bearer oaw_pat_reg_alice_rw_token_000001', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 42, method: 'tools/list', params: {} }),
    }), tEnv, CTX)
    assert.equal(mcpListRes.status, 200)
    const mcpList = await mcpListRes.json()
    const cpTool = mcpList.result.tools.find((t) => t.name === 'create_project')
    const upTool = mcpList.result.tools.find((t) => t.name === 'update_project')
    assert.ok(cpTool.inputSchema.properties.group_kind, 'create_project schema must include group_kind')
    assert.ok(cpTool.inputSchema.properties.world_link, 'create_project schema must include world_link')
    assert.ok(upTool.inputSchema.properties.group_kind, 'update_project schema must include group_kind')
    assert.ok(upTool.inputSchema.properties.world_link, 'update_project schema must include world_link')
  } finally {
    regDb.close()
  }
})

test('Legacy project_world_meta table without world_link_json migrates idempotently and returns 200 on GET /api/projects, /api/projects/:slug, and /api/spaces', async () => {
  const legacyDb = createSqliteD1()
  try {
    await legacyDb.exec(SCHEMA_SQL)
    // Pre-create legacy project_world_meta WITHOUT world_link_json (matching live D1 schema before migration)
    await legacyDb.exec(`
      CREATE TABLE IF NOT EXISTS project_world_meta (
        project_id TEXT PRIMARY KEY,
        group_kind TEXT NOT NULL DEFAULT 'community',
        workspace_slug TEXT,
        town_parcel TEXT,
        relay_channel TEXT,
        updated_at TEXT
      );
      INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position)
        VALUES ('prj_hub', 'openaw', 'openAW', 'Hub', 1, 'public', 'open', 0);
      INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position)
        VALUES ('prj_leg', 'legacy-world', 'Legacy World', 'World with legacy meta row', 0, 'public', 'open', 1);
      INSERT INTO project_world_meta (project_id, group_kind, workspace_slug, town_parcel, relay_channel, updated_at)
        VALUES ('prj_leg', 'team', 'ws-legacy', 'parcel-1', '#legacy', '2025-01-01T00:00:00.000Z');
    `)

    const mockFetch = async () => new Response(JSON.stringify({ spaces: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    const tEnv = { ...ENV, DB: legacyDb, __SPACE_FETCH: mockFetch }

    const listRes = await worker.fetch(new Request(`${ORIGIN}/api/projects`), tEnv, CTX)
    assert.equal(listRes.status, 200, `GET /api/projects failed on legacy project_world_meta: ${await listRes.clone().text()}`)
    const listBody = await listRes.json()
    const legItem = listBody.projects.find((p) => p.slug === 'legacy-world')
    assert.ok(legItem, 'legacy-world project should appear in GET /api/projects')
    assert.equal(legItem.group_kind, 'team')
    assert.equal(legItem.world_link, null)

    const detailRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/legacy-world`), tEnv, CTX)
    assert.equal(detailRes.status, 200, `GET /api/projects/:slug failed on legacy project_world_meta: ${await detailRes.clone().text()}`)
    const detailBody = await detailRes.json()
    assert.equal(detailBody.project.slug, 'legacy-world')
    assert.equal(detailBody.project.group_kind, 'team')

    const spacesRes = await worker.fetch(new Request(`${ORIGIN}/api/spaces`), tEnv, CTX)
    assert.equal(spacesRes.status, 200, `GET /api/spaces failed on legacy project_world_meta: ${await spacesRes.clone().text()}`)
  } finally {
    legacyDb.close()
  }
})

test('Native project onboarding: private isolation, owner upsert, member toggle, team progress & MCP tools', async () => {
  const db = createSqliteD1()
  try {
    await db.exec(SCHEMA_SQL)
    await db.batch([
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_ob_own', -901, 'david', 'David'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_ob_mem', -902, 'Rested-Mind', 'Jason'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_ob_out', -903, 'stranger', 'Stranger'),
      db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
        .bind('t_ob_own', 'u_ob_own', sha256('oaw_pat_ob_owner_token_000001'), 'own', 'read write', '2029-01-01T00:00:00.000Z'),
      db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
        .bind('t_ob_mem', 'u_ob_mem', sha256('oaw_pat_ob_member_token_000002'), 'mem', 'read write', '2029-01-01T00:00:00.000Z'),
      db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
        .bind('t_ob_out', 'u_ob_out', sha256('oaw_pat_ob_outsider_token_000003'), 'out', 'read write', '2029-01-01T00:00:00.000Z'),
    ])
    const tEnv = { ...ENV, DB: db }
    const req = async (m, p, bearer, body) => {
      const res = await worker.fetch(new Request(`${ORIGIN}${p}`, {
        method: m,
        headers: {
          ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }), tEnv, CTX)
      const data = await res.json().catch(() => null)
      return { status: res.status, data }
    }
    const own = 'oaw_pat_ob_owner_token_000001'
    const mem = 'oaw_pat_ob_member_token_000002'
    const out = 'oaw_pat_ob_outsider_token_000003'

    const cRes = await req('POST', '/api/projects', own, { name: 'Aitherium x Wesyn', slug: 'aitherium-wesyn', visibility: 'private' })
    assert.equal(cRes.status, 201)
    const addRes = await req('POST', '/api/projects/aitherium-wesyn/members', own, { login: 'Rested-Mind', role: 'contributor' })
    assert.equal(addRes.status, 201)

    // Outsider gets 404 on private project onboarding
    const denyRes = await req('GET', '/api/projects/aitherium-wesyn/onboarding', out)
    assert.equal(denyRes.status, 404)

    // Owner configures onboarding checklist + starter packs
    const putRes = await req('PUT', '/api/projects/aitherium-wesyn/onboarding', own, {
      welcome_md: 'Welcome to **Aitherium x Wesyn**!',
      starter_packs: ['wesyn', 'aitherbench', 'openaw'],
      resources: [{ label: 'awzeal-core v1.2.0', url: 'https://github.com/Aitherium/awzeal-core/releases/tag/v1.2.0' }],
      steps: [
        { title: 'Sign in with adk login', command_hint: 'adk login', pack_id: 'wesyn' },
        { title: 'Run AitherBench batch=1 proof', command_hint: 'wesyn bench --runs 1 --json', pack_id: 'aitherbench' },
      ],
    })
    assert.equal(putRes.status, 200)
    assert.equal(putRes.data.steps.length, 2)
    assert.deepEqual(putRes.data.config.starter_packs, ['wesyn', 'aitherbench', 'openaw'])

    // Member cannot PUT config (403), CAN toggle step completion (200)
    const memPut = await req('PUT', '/api/projects/aitherium-wesyn/onboarding', mem, { welcome_md: 'nope' })
    assert.equal(memPut.status, 403)
    const step1 = putRes.data.steps[0].id
    const tog = await req('POST', `/api/projects/aitherium-wesyn/onboarding/steps/${step1}/toggle`, mem, { completed: true, note: 'done' })
    assert.equal(tog.status, 200)
    assert.equal(tog.data.summary.completed, 1)
    assert.equal(tog.data.summary.pct, 50)

    // Owner sees @Rested-Mind 1/2 (50%) in members_progress
    const ownView = await req('GET', '/api/projects/aitherium-wesyn/onboarding', own)
    const jRow = ownView.data.members_progress.find((r) => r.login === 'Rested-Mind')
    assert.ok(jRow)
    assert.equal(jRow.completed, 1)
    assert.equal(jRow.pct, 50)

    // MCP tool get_project_onboarding works via POST /mcp
    const mcp = await req('POST', '/mcp', mem, {
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'get_project_onboarding', arguments: { project: 'aitherium-wesyn' } },
    })
    assert.equal(mcp.status, 200)
    const payload = JSON.parse(mcp.data.result.content[0].text)
    assert.equal(payload.summary.completed, 1)
    assert.equal(payload.steps.length, 2)
  } finally {
    db.close()
  }
})

test('Multi-repo workspace API: GET/PUT /api/projects/:slug/repos, project.repos, and private ACL', async () => {
  const localDb = createSqliteD1()
  const localEnv = { ...ENV, DB: localDb }
  const lReq = (method, path, { cookie, body } = {}) => {
    const headers = { origin: ORIGIN, 'x-openaw-csrf': '1' }
    if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
    if (body !== undefined) headers['content-type'] = 'application/json'
    return worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), localEnv, CTX)
  }
  try {
    await localDb.exec(SCHEMA_SQL)
    const old = '2024-01-01T00:00:00.000Z'
    const future = '2029-01-01T00:00:00.000Z'
    await localDb.batch([
      localDb.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_david', 101, 'david', 'David', old),
      localDb.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_roger', 102, 'vroger', 'Roger', old),
      localDb.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_stranger', 103, 'stranger', 'Stranger', old),
      localDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_david'), 'u_david', future),
      localDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_roger'), 'u_roger', future),
      localDb.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('s_stranger'), 'u_stranger', future),
      localDb.prepare("INSERT INTO projects (id, slug, name, description, repo_full_name, visibility, join_policy, position) VALUES ('prj_occ','occupysaas','OccupySaaS','Clean-room SaaS','occupysaas/website','private','invite',1)"),
      localDb.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_occ','u_david','owner')"),
      localDb.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_occ','u_roger','contributor')"),
    ])

    // 1. Stranger gets 404 on private project /repos
    const strangerRes = await lReq('GET', '/api/projects/occupysaas/repos', { cookie: 's_stranger' })
    assert.equal(strangerRes.status, 404)

    // 2. Contributor cannot PUT /repos (403)
    const rogerPut = await lReq('PUT', '/api/projects/occupysaas/repos', {
      cookie: 's_roger',
      body: { repos: ['occupysaas/gidora'] },
    })
    assert.equal(rogerPut.status, 403)

    // 3. Owner updates multi-repo list (7 occupysaas repos)
    const sevenRepos = [
      { repo: 'occupysaas/website', description: 'OccupySaaS website & target proposals', stack: 'Astro', status: 'active' },
      { repo: 'occupysaas/zeroauthy', description: 'Clean-room Apache-2.0 Auth0 IdP', stack: 'Go', status: 'v1.0.0' },
      { repo: 'occupysaas/salescompel', description: 'Clean-room Apache-2.0 Salesforce CRM', stack: 'Go/Postgres', status: 'v0.1.1' },
      { repo: 'occupysaas/signxline', description: 'Clean-room Apache-2.0 DocuSign eSign', stack: 'Rust', status: 'v0.1.0-rc.2' },
      { repo: 'occupysaas/gidora', description: 'Clean-room Apache-2.0 Jira issue tracker', stack: 'Go', status: 'v1.0.0-rc.3' },
      { repo: 'occupysaas/ram-altmans-christmas-song', description: 'Community satire release', stack: 'Media', status: 'active' },
      { repo: 'occupysaas/we-dug-our-own-grave', description: 'Community campaign repo', stack: 'Web', status: 'active' },
    ]
    const putRes = await lReq('PUT', '/api/projects/occupysaas/repos', {
      cookie: 's_david',
      body: { primary_repo: 'occupysaas/website', repos: sevenRepos },
    })
    assert.equal(putRes.status, 200)
    const putData = await putRes.json()
    assert.equal(putData.ok, true)
    assert.equal(putData.primary_repo, 'occupysaas/website')
    assert.equal(putData.total, 7)
    assert.equal(putData.repos[0].primary, true)

    // 4. GET /api/projects/:slug/repos returns all 7 repos with metadata & GitHub URLs
    const getRes = await lReq('GET', '/api/projects/occupysaas/repos', { cookie: 's_roger' })
    assert.equal(getRes.status, 200)
    const getData = await getRes.json()
    assert.equal(getData.total, 7)
    assert.ok(getData.repos.some((r) => r.repo === 'occupysaas/gidora' && r.url === 'https://github.com/occupysaas/gidora'))
    assert.ok(getData.repos.some((r) => r.repo === 'occupysaas/we-dug-our-own-grave'))

    // 5. GET /api/projects/:slug also includes project.repos
    const projRes = await lReq('GET', '/api/projects/occupysaas', { cookie: 's_roger' })
    assert.equal(projRes.status, 200)
    const projData = await projRes.json()
    assert.equal(projData.project.repos.length, 7)
  } finally {
    localDb.close()
  }
})
