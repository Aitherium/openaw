// node --test cloudflare/openaw-app/test/workspace-os.test.mjs
// Private AitherOS Online backend (/api/os/notes, /api/os/chat, /api/os/vault) against REAL SQLite:
// auth gate, CSRF, cross-user personal isolation, Space membership, secret rejection, real edge LLM replies
// via HMAC llm tickets (verified with verifyAwbeamSessionTicket), no fake replies on edge failure, OpenAPI + MCP.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
import worker from '../src/worker.js'
import { verifyAwbeamSessionTicket } from '../src/workspace-mesh.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'
const EDGE_URL = 'https://os-edge.aitherium.com'
const EDGE_HOST = 'os-edge.aitherium.com'
const TEST_SIGNING_KEY = 'test_awbeam_edge_signing_key_32bytes_min_len'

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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  banned_at TEXT,
  coc_accepted_at TEXT,
  verified_via TEXT,
  PRIMARY KEY (project_id, user_id)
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
        else:
            out = {"ok": False, "error": "bad op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`

function makeSqliteD1() {
  const child = spawn('python3', ['-u', '-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = []
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const fn = pending.shift()
      if (fn) fn(JSON.parse(line))
    }
  })
  const call = (payload) =>
    new Promise((resolve, reject) => {
      pending.push((res) => (res.ok ? resolve(res) : reject(new Error(res.error))))
      child.stdin.write(JSON.stringify(payload) + '\n')
    })

  return {
    async exec(sql) {
      await call({ op: 'exec', sql })
    },
    async batch(stmts) {
      const out = []
      for (const s of stmts) out.push(await s.run())
      return out
    },
    prepare(sql) {
      let bound = []
      const stmt = {
        bind(...args) {
          bound = args
          return stmt
        },
        async first() {
          const r = await call({ op: 'query', mode: 'first', sql, args: bound })
          return r.result
        },
        async all() {
          const r = await call({ op: 'query', mode: 'all', sql, args: bound })
          return { results: r.results }
        },
        async run() {
          const r = await call({ op: 'query', mode: 'run', sql, args: bound })
          return { success: true, meta: { changes: r.changes } }
        }
      }
      return stmt
    },
    close() {
      child.kill()
    }
  }
}

async function seedUser(db, id, login, token) {
  const tokenHash = createHash('sha256').update(token).digest('hex')
  await db.prepare('INSERT INTO users(id, login, name) VALUES(?,?,?)').bind(id, login, login).run()
  await db.prepare('INSERT INTO api_tokens(id, user_id, name, token_hash, scopes, expires_at) VALUES(?,?,?,?,?,?)')
    .bind(`tok_${id}`, id, 'test', tokenHash, 'read write', '2099-01-01T00:00:00.000Z').run()
}

async function seedCookieSession(db, userId, raw) {
  const idHash = createHash('sha256').update(raw).digest('hex')
  await db.prepare('INSERT INTO sessions(id_hash, user_id, expires_at) VALUES(?,?,?)').bind(idHash, userId, '2099-01-01T00:00:00.000Z').run()
}

const A_TOK = 'oaw_pat_alice_os_secret_12345678901234'
const B_TOK = 'oaw_pat_bobby_os_secret_12345678901234'
const C_TOK = 'oaw_pat_carol_os_secret_12345678901234'
const A_COOKIE = 'alice_cookie_session_raw_value_0123456789'

const db = makeSqliteD1()
const env = { DB: db, APP_ORIGIN: ORIGIN, AWBEAM_EDGE_SIGNING_KEY: TEST_SIGNING_KEY, AITHER_BROWSER_EDGE_URL: EDGE_URL }
const envNoEdge = { DB: db, APP_ORIGIN: ORIGIN, AWBEAM_EDGE_SIGNING_KEY: TEST_SIGNING_KEY }
const ctx = { waitUntil: () => {} }

async function reqJson(path, { method = 'GET', token = null, body = null, cookie = null, csrf = false, useEnv = env } = {}) {
  const headers = { 'user-agent': 'openaw-os-test/1.0' }
  if (token) headers.authorization = `Bearer ${token}`
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (csrf) headers['x-openaw-csrf'] = '1'
  if (body !== null) headers['content-type'] = 'application/json'
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, body: body !== null ? JSON.stringify(body) : undefined }),
    useEnv,
    ctx
  )
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, data, headers: res.headers }
}

// ── Stubbed os-edge: verifies every HMAC ticket exactly like the real edge does ──
const realFetch = globalThis.fetch
const edgeCalls = []
let edgeMode = 'ok' // 'ok' | 'down' | '500' | 'gone'
globalThis.fetch = async (input, init = {}) => {
  const u = typeof input === 'string' ? input : input.url
  if (!String(u).startsWith(EDGE_URL)) return realFetch(input, init)
  const path = new URL(u).pathname
  const headers = new Headers(init.headers || {})
  const auth = headers.get('authorization') || ''
  const ticket = auth.replace(/^Bearer\s+/i, '')
  const verified = await verifyAwbeamSessionTicket(ticket, TEST_SIGNING_KEY)
  const body = init.body ? JSON.parse(init.body) : {}
  edgeCalls.push({ path, method: init.method, ua: headers.get('user-agent'), verified, body })
  if (edgeMode === 'down') throw new TypeError('fetch failed')
  const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })
  if (edgeMode === '500') return reply({ ok: false, error: 'upstream exploded' }, 500)
  if (!verified.ok) return reply({ ok: false, error: verified.error }, 401)
  const caps = verified.payload.caps || []
  if (verified.payload.host !== EDGE_HOST) return reply({ ok: false, error: 'host mismatch' }, 401)
  if (path === '/api/llm/chat') {
    if (!caps.includes('llm')) return reply({ ok: false, error: 'missing required capability: llm' }, 403)
    const last = [...body.messages].reverse().find((mm) => mm.role === 'user')
    return reply({ id: 'chatcmpl-test', model: 'aitherzeal-35b', choices: [{ index: 0, message: { role: 'assistant', content: `EDGE_REPLY to: ${last.content}` } }] })
  }
  if (!caps.includes('browser')) return reply({ ok: false, error: 'missing required capability: browser' }, 403)
  if (path === '/api/browser/session/open') return reply({ ok: true, session_id: `edge_sess_${edgeCalls.length}`, url: body.url })
  const m = /^\/api\/browser\/session\/([^/]+)\/(act|observe|close)$/.exec(path)
  if (m) {
    if (edgeMode === 'gone') return reply({ ok: false, error: 'session not owned by caller' }, 403)
    if (m[2] === 'observe') return reply({ ok: true, url: 'https://example.com/', title: 'Example Domain', screenshot_b64: '/9j/4AAQSkZJRgABAQ' })
    if (m[2] === 'act') return reply({ ok: true, forwarded_action: body })
    if (m[2] === 'close') return reply({ ok: true, closed: true })
  }
  return reply({ ok: false, error: 'not found' }, 404)
}

after(() => {
  globalThis.fetch = realFetch
  db.close()
})

async function setupSchemaOnce() {
  if (setupSchemaOnce.done) return
  setupSchemaOnce.done = true
  await db.exec(SCHEMA_SQL)
  await seedUser(db, 'u_alice', 'alice', A_TOK)
  await seedUser(db, 'u_bob', 'bob', B_TOK)
  await seedUser(db, 'u_carol', 'carol', C_TOK)
  await seedCookieSession(db, 'u_alice', A_COOKIE)
  await db.prepare('INSERT INTO projects(id, slug, name) VALUES(?,?,?)').bind('p_acme', 'acme', 'Acme').run()
  await db.prepare('INSERT INTO memberships(project_id, user_id, role) VALUES(?,?,?)').bind('p_acme', 'u_alice', 'owner').run()
  await db.prepare('INSERT INTO memberships(project_id, user_id, role) VALUES(?,?,?)').bind('p_acme', 'u_carol', 'member').run()
}

test('1. auth gate + CSRF on /api/os/*', async () => {
  await setupSchemaOnce()
  for (const [method, path] of [['GET', '/api/os/notes'], ['POST', '/api/os/notes'], ['GET', '/api/os/chat/threads'], ['POST', '/api/os/chat/threads/thr_x/messages'], ['GET', '/api/os/vault'], ['DELETE', '/api/os/vault/vlt_x']]) {
    const r = await reqJson(path, { method, body: method === 'POST' ? {} : null })
    assert.equal(r.status, 401, `${method} ${path} must be 401`)
    assert.equal(r.data.error.code, 'auth_required')
  }
  const noCsrf = await reqJson('/api/os/notes', { method: 'POST', cookie: A_COOKIE, body: { scope: 'personal', title: 'x' } })
  assert.equal(noCsrf.status, 403)
  assert.equal(noCsrf.data.error.code, 'csrf_required')
  const withCsrf = await reqJson('/api/os/notes', { method: 'POST', cookie: A_COOKIE, csrf: true, body: { scope: 'personal', title: 'Cookie note', body: 'hi', tags: ['a'] } })
  assert.equal(withCsrf.status, 201)
})

test('2. notes: CRUD, search, cross-user personal isolation, space membership', async () => {
  await setupSchemaOnce()
  const created = await reqJson('/api/os/notes', { method: 'POST', token: A_TOK, body: { scope: 'personal', title: 'Alice diary', body: 'The launch code is pineapple', tags: ['#private', 'diary', 'diary'] } })
  assert.equal(created.status, 201)
  assert.equal(created.data.ok, true)
  const note = created.data.note
  assert.match(note.id, /^note_/)
  assert.equal(note.scope, 'personal')
  assert.deepEqual(note.tags, ['private', 'diary'])
  assert.ok(note.created_at && note.updated_at)

  const list = await reqJson('/api/os/notes?scope=personal&q=pineapple', { token: A_TOK })
  assert.equal(list.status, 200)
  assert.deepEqual(list.data.notes.map((n) => n.id), [note.id])
  const miss = await reqJson('/api/os/notes?scope=personal&q=%25', { token: A_TOK })
  assert.equal(miss.data.notes.length, 0, 'LIKE wildcards are escaped')

  // Bob: never sees, reads, edits or deletes Alice personal notes
  const bList = await reqJson('/api/os/notes?scope=personal', { token: B_TOK })
  assert.equal(bList.status, 200)
  assert.equal(bList.data.notes.length, 0)
  const bSearch = await reqJson('/api/os/notes?q=pineapple', { token: B_TOK })
  assert.equal(bSearch.data.notes.length, 0)
  for (const [method, body] of [['GET', null], ['PATCH', { title: 'pwned' }], ['DELETE', null]]) {
    const r = await reqJson(`/api/os/notes/${note.id}`, { method, token: B_TOK, body })
    assert.equal(r.status, 404, `Bob ${method} Alice note must be 404`)
  }
  const still = await reqJson(`/api/os/notes/${note.id}`, { token: A_TOK })
  assert.equal(still.status, 200)
  assert.equal(still.data.note.title, 'Alice diary')

  const patched = await reqJson(`/api/os/notes/${note.id}`, { method: 'PATCH', token: A_TOK, body: { title: 'Alice journal', tags: 'one, two' } })
  assert.equal(patched.status, 200)
  assert.equal(patched.data.note.title, 'Alice journal')
  assert.deepEqual(patched.data.note.tags, ['one', 'two'])
  assert.equal(patched.data.note.body, 'The launch code is pineapple')

  // Space notes
  const bSpace = await reqJson('/api/os/notes?scope=space:acme', { token: B_TOK })
  assert.equal(bSpace.status, 403)
  const bSpacePost = await reqJson('/api/os/notes', { method: 'POST', token: B_TOK, body: { scope: 'space:acme', title: 'intrude' } })
  assert.equal(bSpacePost.status, 403)
  const ghost = await reqJson('/api/os/notes?scope=space:nope', { token: A_TOK })
  assert.equal(ghost.status, 403)
  const sNote = await reqJson('/api/os/notes', { method: 'POST', token: A_TOK, body: { scope: 'space:acme', title: 'Acme standup', body: 'ship it' } })
  assert.equal(sNote.status, 201)
  const cList = await reqJson('/api/os/notes?scope=space:acme', { token: C_TOK })
  assert.deepEqual(cList.data.notes.map((n) => n.title), ['Acme standup'])
  const cPersonal = await reqJson('/api/os/notes?scope=personal', { token: C_TOK })
  assert.equal(cPersonal.data.notes.length, 0, 'space notes never leak into personal lists')
  const bRead = await reqJson(`/api/os/notes/${sNote.data.note.id}`, { token: B_TOK })
  assert.equal(bRead.status, 404)
  const cEdit = await reqJson(`/api/os/notes/${sNote.data.note.id}`, { method: 'PATCH', token: C_TOK, body: { body: 'shipped' } })
  assert.equal(cEdit.status, 200)

  const del = await reqJson(`/api/os/notes/${note.id}`, { method: 'DELETE', token: A_TOK })
  assert.equal(del.status, 200)
  const gone = await reqJson(`/api/os/notes/${note.id}`, { token: A_TOK })
  assert.equal(gone.status, 404)
})

test('3. AI chat: real edge reply via llm ticket, isolation, edge failure stores no assistant message', async () => {
  await setupSchemaOnce()
  const t = await reqJson('/api/os/chat/threads', { method: 'POST', token: A_TOK, body: { scope: 'personal', title: 'Planning' } })
  assert.equal(t.status, 201)
  const tid = t.data.thread.id
  assert.match(tid, /^thr_/)

  edgeCalls.length = 0
  const send = await reqJson(`/api/os/chat/threads/${tid}/messages`, { method: 'POST', token: A_TOK, body: { content: 'What is 2+2?' } })
  assert.equal(send.status, 200)
  assert.equal(send.data.ok, true)
  assert.equal(send.data.message.role, 'assistant')
  assert.equal(send.data.message.content, 'EDGE_REPLY to: What is 2+2?')
  assert.equal(send.data.message.model, 'aitherzeal-35b')
  const call = edgeCalls.find((c) => c.path === '/api/llm/chat')
  assert.ok(call, 'edge /api/llm/chat must be called')
  assert.equal(call.ua, 'openaw-worker/1.0')
  assert.equal(call.verified.ok, true)
  assert.deepEqual(call.verified.payload.caps, ['llm'])
  assert.equal(call.verified.payload.host, EDGE_HOST)
  assert.equal(call.verified.payload.sub, 'u_alice')
  assert.equal(call.verified.payload.scope, 'personal')
  assert.equal(call.body.messages.at(-1).content, 'What is 2+2?')

  // Context window = last 20 stored messages
  for (let i = 0; i < 11; i++) {
    const r = await reqJson(`/api/os/chat/threads/${tid}/messages`, { method: 'POST', token: A_TOK, body: { content: `msg ${i}` } })
    assert.equal(r.status, 200)
  }
  const lastCall = edgeCalls.filter((c) => c.path === '/api/llm/chat').pop()
  const convo = lastCall.body.messages.filter((mm) => mm.role !== 'system')
  assert.equal(convo.length, 20, 'only the last 20 messages are sent')
  assert.equal(convo.at(-1).content, 'msg 10')

  const thread = await reqJson(`/api/os/chat/threads/${tid}`, { token: A_TOK })
  assert.equal(thread.status, 200)
  assert.equal(thread.data.messages.length, 24)
  assert.deepEqual(thread.data.messages.slice(0, 2).map((mm) => mm.role), ['user', 'assistant'])

  // Edge down -> 502, user message saved, NO assistant message stored
  for (const mode of ['down', '500']) {
    edgeMode = mode
    const fail = await reqJson(`/api/os/chat/threads/${tid}/messages`, { method: 'POST', token: A_TOK, body: { content: `are you there (${mode})?` } })
    edgeMode = 'ok'
    assert.equal(fail.status, 502)
    assert.equal(fail.data.error.code, 'edge_unavailable')
    assert.equal(fail.data.user_message_saved, true)
  }
  const afterFail = await reqJson(`/api/os/chat/threads/${tid}`, { token: A_TOK })
  const msgs = afterFail.data.messages
  assert.equal(msgs.length, 26)
  assert.deepEqual(msgs.slice(-2).map((mm) => mm.role), ['user', 'user'], 'no fake assistant reply after edge failure')

  // edge not configured -> 503, still no assistant message
  const noEdge = await reqJson(`/api/os/chat/threads/${tid}/messages`, { method: 'POST', token: A_TOK, body: { content: 'no edge' }, useEnv: envNoEdge })
  assert.equal(noEdge.status, 503)
  assert.equal(noEdge.data.error.code, 'edge_not_configured')
  assert.equal(noEdge.data.user_message_saved, true)

  // Isolation
  const bThreads = await reqJson('/api/os/chat/threads?scope=personal', { token: B_TOK })
  assert.equal(bThreads.data.threads.length, 0)
  const bRead = await reqJson(`/api/os/chat/threads/${tid}`, { token: B_TOK })
  assert.equal(bRead.status, 404)
  const nBefore = edgeCalls.length
  const bSend = await reqJson(`/api/os/chat/threads/${tid}/messages`, { method: 'POST', token: B_TOK, body: { content: 'hijack' } })
  assert.equal(bSend.status, 404)
  assert.equal(edgeCalls.length, nBefore, 'foreign thread never reaches the edge')
  const bDel = await reqJson(`/api/os/chat/threads/${tid}`, { method: 'DELETE', token: B_TOK })
  assert.equal(bDel.status, 404)
  const bSpace = await reqJson('/api/os/chat/threads?scope=space:acme', { token: B_TOK })
  assert.equal(bSpace.status, 403)

  // Space thread: private to owner by default (P0 privacy fix #1); sharing requires explicit opt-in
  const privSt = await reqJson('/api/os/chat/threads', { method: 'POST', token: A_TOK, body: { scope: 'space:acme', title: 'Alice Private Space Ask' } })
  assert.equal(privSt.status, 201)
  assert.equal(privSt.data.thread.shared, false)
  const cListPriv = await reqJson('/api/os/chat/threads?scope=space:acme', { token: C_TOK })
  assert.ok(!cListPriv.data.threads.some((x) => x.id === privSt.data.thread.id), 'other members must NOT see unshared threads')
  const cReadPriv = await reqJson(`/api/os/chat/threads/${privSt.data.thread.id}`, { token: C_TOK })
  assert.equal(cReadPriv.status, 404)
  const cPatchPriv = await reqJson(`/api/os/chat/threads/${privSt.data.thread.id}`, { method: 'PATCH', token: C_TOK, body: { title: 'hijacked' } })
  assert.equal(cPatchPriv.status, 404)
  const cDelPriv = await reqJson(`/api/os/chat/threads/${privSt.data.thread.id}`, { method: 'DELETE', token: C_TOK })
  assert.equal(cDelPriv.status, 404)

  // Explicit opt-in shared space thread: members can read & reply, only owner can rename/delete
  const st = await reqJson('/api/os/chat/threads', { method: 'POST', token: A_TOK, body: { scope: 'space:acme', title: 'Acme AI', shared: true } })
  assert.equal(st.status, 201)
  assert.equal(st.data.thread.shared, true)
  const cSend = await reqJson(`/api/os/chat/threads/${st.data.thread.id}/messages`, { method: 'POST', token: C_TOK, body: { content: 'hello team', scope: 'space:acme' } })
  assert.equal(cSend.status, 200)
  const sc = edgeCalls.filter((c) => c.path === '/api/llm/chat').pop()
  assert.equal(sc.verified.payload.scope, 'space:acme')
  assert.equal(sc.verified.payload.sub, 'u_carol')
  const cThreads = await reqJson('/api/os/chat/threads?scope=space:acme', { token: C_TOK })
  assert.ok(cThreads.data.threads.some((x) => x.id === st.data.thread.id))
  const cPatchShared = await reqJson(`/api/os/chat/threads/${st.data.thread.id}`, { method: 'PATCH', token: C_TOK, body: { title: 'stolen' } })
  assert.equal(cPatchShared.status, 403, 'non-owner cannot rename even a shared thread')
  const cDelShared = await reqJson(`/api/os/chat/threads/${st.data.thread.id}`, { method: 'DELETE', token: C_TOK })
  assert.equal(cDelShared.status, 403, 'non-owner cannot delete even a shared thread')
  // Scope mismatch guard (#4): posting with a different workspace scope fails closed with 409
  const crossScope = await reqJson(`/api/os/chat/threads/${st.data.thread.id}/messages`, { method: 'POST', token: A_TOK, body: { content: 'wrong ws', scope: 'personal' } })
  assert.equal(crossScope.status, 409)
  assert.equal(crossScope.data.error.code, 'scope_mismatch')
})

test('4. vault: links/snippets, secret rejection, isolation', async () => {
  await setupSchemaOnce()
  const link = await reqJson('/api/os/vault', { method: 'POST', token: A_TOK, body: { scope: 'personal', kind: 'link', title: 'Docs', url: 'https://docs.example.com/guide' } })
  assert.equal(link.status, 201)
  assert.equal(link.data.item.kind, 'link')
  const snip = await reqJson('/api/os/vault', { method: 'POST', token: A_TOK, body: { scope: 'personal', kind: 'snippet', title: 'Deploy', body: 'npx wrangler deploy --env preview' } })
  assert.equal(snip.status, 201)

  for (const body of [
    { kind: 'snippet', title: 'creds', body: 'api_key = abc123' },
    { kind: 'snippet', title: 'creds', body: 'API-KEY: zzz' },
    { kind: 'snippet', title: 'pw', body: 'password=hunter2' },
    { kind: 'snippet', title: 'tok', body: 'token: abcdef' },
    { kind: 'snippet', title: 'auth', body: 'Authorization: Bearer: xyz' },
    { kind: 'snippet', title: 'key', body: '-----BEGIN OPENSSH PRIVATE KEY-----\nsynthetic-test-fixture\n-----END OPENSSH PRIVATE KEY-----' },
    { kind: 'snippet', title: 'gh', body: 'ghp_' + 'a'.repeat(36) },
    { kind: 'link', title: 'leak', url: 'https://x.example/?token=abc' }
  ]) {
    const r = await reqJson('/api/os/vault', { method: 'POST', token: A_TOK, body: { scope: 'personal', ...body } })
    assert.equal(r.status, 400, `secret-like ${JSON.stringify(body)} must be rejected`)
    assert.equal(r.data.error.code, 'secret_like_content')
  }
  for (const body of [{ kind: 'secret', title: 'x', body: 'y' }, { kind: 'link', title: 'x', url: 'javascript:alert(1)' }, { kind: 'snippet', title: 'x', body: '' }]) {
    const r = await reqJson('/api/os/vault', { method: 'POST', token: A_TOK, body: { scope: 'personal', ...body } })
    assert.equal(r.status, 400)
  }

  const aList = await reqJson('/api/os/vault?scope=personal', { token: A_TOK })
  assert.equal(aList.data.items.length, 2)
  const bList = await reqJson('/api/os/vault?scope=personal', { token: B_TOK })
  assert.equal(bList.data.items.length, 0)
  const bDel = await reqJson(`/api/os/vault/${link.data.item.id}`, { method: 'DELETE', token: B_TOK })
  assert.equal(bDel.status, 404)
  const bGet = await reqJson(`/api/os/vault/${link.data.item.id}`, { token: B_TOK })
  assert.equal(bGet.status, 404)
  const bSpace = await reqJson('/api/os/vault', { method: 'POST', token: B_TOK, body: { scope: 'space:acme', kind: 'snippet', title: 'x', body: 'y' } })
  assert.equal(bSpace.status, 403)
  const aSpace = await reqJson('/api/os/vault', { method: 'POST', token: A_TOK, body: { scope: 'space:acme', kind: 'link', title: 'Acme board', url: 'https://acme.example/board' } })
  assert.equal(aSpace.status, 201)
  const cSpace = await reqJson('/api/os/vault?scope=space:acme', { token: C_TOK })
  assert.deepEqual(cSpace.data.items.map((i) => i.title), ['Acme board'])

  const aDel = await reqJson(`/api/os/vault/${link.data.item.id}`, { method: 'DELETE', token: A_TOK })
  assert.equal(aDel.status, 200)
  assert.equal(aDel.data.ok, true)
})

test('5. OpenAPI + MCP expose AitherOS Online tools with isolation', async () => {
  await setupSchemaOnce()
  const spec = await reqJson('/api/openapi.json')
  assert.equal(spec.status, 200)
  for (const p of ['/api/os/notes', '/api/os/notes/{id}', '/api/os/chat/threads', '/api/os/chat/threads/{id}', '/api/os/chat/threads/{id}/messages', '/api/os/vault', '/api/os/vault/{id}']) {
    assert.ok(spec.data.paths[p], `OpenAPI missing ${p}`)
  }
  const mcpList = await reqJson('/mcp', { method: 'POST', token: A_TOK, body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } })
  const names = (mcpList.data.result?.tools || []).map((t) => t.name)
  for (const n of ['os_list_notes', 'os_create_note', 'os_list_chat_threads', 'os_send_chat_message', 'os_list_vault', 'os_add_vault_item']) {
    assert.ok(names.includes(n), `Missing MCP tool ${n}`)
  }
  const mk = await reqJson('/mcp', { method: 'POST', token: A_TOK, body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'os_create_note', arguments: { title: 'MCP note', body: 'from mcp' } } } })
  assert.equal(mk.status, 200)
  const made = JSON.parse(mk.data.result.content[0].text)
  assert.equal(made.note.title, 'MCP note')
  const aList = await reqJson('/mcp', { method: 'POST', token: A_TOK, body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'os_list_notes', arguments: { q: 'from mcp' } } } })
  assert.equal(JSON.parse(aList.data.result.content[0].text).notes.length, 1)
  const bList = await reqJson('/mcp', { method: 'POST', token: B_TOK, body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'os_list_notes', arguments: { q: 'from mcp' } } } })
  assert.equal(JSON.parse(bList.data.result.content[0].text).notes.length, 0)
  const secret = await reqJson('/mcp', { method: 'POST', token: A_TOK, body: { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'os_add_vault_item', arguments: { kind: 'snippet', title: 'k', body: 'secret: x' } } } })
  assert.ok(secret.data.error || secret.data.result?.isError, 'MCP vault must reject secret-like content')
})
