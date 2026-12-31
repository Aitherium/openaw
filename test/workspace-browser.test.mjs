// node --test cloudflare/openaw-app/test/workspace-browser.test.mjs
// AitherBrowser backend (/api/browser/*) against REAL SQLite (same engine as Cloudflare D1):
// auth gate, CSRF, personal/space isolation, SSRF block list, exact action whitelist, edge_not_configured,
// HMAC-ticketed edge proxy (verified with verifyAwbeamSessionTicket), OpenAPI, MCP, and app registration.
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

test('1. auth gate, config, edge_not_configured, CSRF for cookie sessions', async () => {
  await setupSchemaOnce()
  for (const [method, path] of [['GET', '/api/browser/config'], ['POST', '/api/browser/session'], ['GET', '/api/browser/bookmarks'], ['POST', '/api/browser/session/bs_x/act'], ['DELETE', '/api/browser/session/bs_x']]) {
    const r = await reqJson(path, { method, body: method === 'POST' ? {} : null })
    assert.equal(r.status, 401, `${method} ${path} must be 401 unauthenticated`)
    assert.equal(r.data.error.code, 'auth_required')
  }

  const cfg = await reqJson('/api/browser/config?scope=personal', { token: A_TOK })
  assert.equal(cfg.status, 200)
  assert.equal(cfg.data.ok, true)
  assert.equal(cfg.data.edge_configured, true)
  assert.equal(cfg.data.edge_host, EDGE_HOST)
  assert.equal(cfg.data.scope, 'personal')
  assert.deepEqual(cfg.data.bookmarks, [])

  const cfgNo = await reqJson('/api/browser/config', { token: A_TOK, useEnv: envNoEdge })
  assert.equal(cfgNo.status, 200)
  assert.equal(cfgNo.data.edge_configured, false)
  assert.equal(cfgNo.data.edge_host, null)

  const before = edgeCalls.length
  const noEdge = await reqJson('/api/browser/session', { method: 'POST', token: A_TOK, body: { scope: 'personal', url: 'https://example.com' }, useEnv: envNoEdge })
  assert.equal(noEdge.status, 503)
  assert.equal(noEdge.data.error.code, 'edge_not_configured')
  assert.equal(edgeCalls.length, before, 'no edge call when edge is not configured')

  // Cookie-authenticated mutation without X-OpenAW-CSRF -> 403; with it -> allowed
  const noCsrf = await reqJson('/api/browser/bookmarks', { method: 'POST', cookie: A_COOKIE, body: { scope: 'personal', url: 'https://example.org', title: 'x' } })
  assert.equal(noCsrf.status, 403)
  assert.equal(noCsrf.data.error.code, 'csrf_required')
  const withCsrf = await reqJson('/api/browser/bookmarks', { method: 'POST', cookie: A_COOKIE, csrf: true, body: { scope: 'personal', url: 'https://example.org', title: 'Example Org' } })
  assert.equal(withCsrf.status, 201)
  assert.equal(withCsrf.data.bookmark.url, 'https://example.org/')
  const cookieGet = await reqJson('/api/browser/config', { cookie: A_COOKIE })
  assert.equal(cookieGet.status, 200)
  assert.equal(cookieGet.data.bookmarks.length, 1)
})

test('2. bookmarks: http(s) only, personal isolation, space membership', async () => {
  await setupSchemaOnce()
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'ftp://x.org', 'not a url']) {
    const r = await reqJson('/api/browser/bookmarks', { method: 'POST', token: A_TOK, body: { scope: 'personal', url: bad, title: 'bad' } })
    assert.equal(r.status, 400, `bookmark ${bad} must be rejected`)
  }
  const aPriv = await reqJson('/api/browser/bookmarks', { method: 'POST', token: A_TOK, body: { scope: 'personal', url: 'https://alice.example/private', title: 'Alice private' } })
  assert.equal(aPriv.status, 201)
  const aId = aPriv.data.bookmark.id

  const bList = await reqJson('/api/browser/bookmarks?scope=personal', { token: B_TOK })
  assert.equal(bList.status, 200)
  assert.equal(bList.data.bookmarks.length, 0, 'Bob must not see Alice personal bookmarks')
  const bDel = await reqJson(`/api/browser/bookmarks/${aId}`, { method: 'DELETE', token: B_TOK })
  assert.equal(bDel.status, 404)

  // Space scope: Bob is not a member of acme -> 403; Carol is -> shared list
  const bSpace = await reqJson('/api/browser/bookmarks?scope=space:acme', { token: B_TOK })
  assert.equal(bSpace.status, 403)
  const bSpacePost = await reqJson('/api/browser/bookmarks', { method: 'POST', token: B_TOK, body: { scope: 'space:acme', url: 'https://x.org' } })
  assert.equal(bSpacePost.status, 403)
  const badScope = await reqJson('/api/browser/bookmarks?scope=space:../etc', { token: A_TOK })
  assert.equal(badScope.status, 400)

  const aSpace = await reqJson('/api/browser/bookmarks', { method: 'POST', token: A_TOK, body: { scope: 'space:acme', url: 'https://acme.example/wiki', title: 'Acme wiki' } })
  assert.equal(aSpace.status, 201)
  const cSpace = await reqJson('/api/browser/bookmarks?scope=space:acme', { token: C_TOK })
  assert.equal(cSpace.status, 200)
  assert.deepEqual(cSpace.data.bookmarks.map((b) => b.url), ['https://acme.example/wiki'])
  const bSpaceDel = await reqJson(`/api/browser/bookmarks/${aSpace.data.bookmark.id}`, { method: 'DELETE', token: B_TOK })
  assert.equal(bSpaceDel.status, 404)

  const aDel = await reqJson(`/api/browser/bookmarks/${aId}`, { method: 'DELETE', token: A_TOK })
  assert.equal(aDel.status, 200)
  assert.equal(aDel.data.ok, true)
})

test('3. SSRF guard on session open + goto', async () => {
  await setupSchemaOnce()
  const blocked = [
    'http://localhost:8080/', 'http://foo.localhost/', 'http://127.0.0.1/', 'http://127.8.9.10/', 'http://10.0.0.5/',
    'http://172.16.0.1/', 'http://172.31.255.255/', 'http://192.168.1.112:8132/', 'http://169.254.169.254/latest/meta-data/',
    'http://100.64.0.10/', 'http://100.127.1.1/', 'http://0.0.0.0/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
    'http://2130706433/', 'http://0x7f000001/', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'ftp://example.com/'
  ]
  const before = edgeCalls.length
  for (const url of blocked) {
    const r = await reqJson('/api/browser/session', { method: 'POST', token: A_TOK, body: { scope: 'personal', url } })
    assert.equal(r.status, 400, `session open ${url} must be blocked`)
    assert.equal(r.data.error.code, 'ssrf_blocked', `session open ${url} -> ssrf_blocked`)
  }
  assert.equal(edgeCalls.length, before, 'blocked URLs must never reach the edge')

  const open = await reqJson('/api/browser/session', { method: 'POST', token: A_TOK, body: { scope: 'personal', url: 'https://example.com' } })
  assert.equal(open.status, 201)
  const sid = open.data.sid
  for (const url of ['http://127.0.0.1:8132/session/open', 'http://172.20.0.1/', 'file:///etc/shadow', 'javascript:fetch(1)']) {
    const r = await reqJson(`/api/browser/session/${sid}/act`, { method: 'POST', token: A_TOK, body: { action: 'goto', url } })
    assert.equal(r.status, 400, `goto ${url} must be blocked`)
    assert.equal(r.data.error.code, 'ssrf_blocked')
  }
  await reqJson(`/api/browser/session/${sid}`, { method: 'DELETE', token: A_TOK })
})

test('4. edge happy path: HMAC ticket caps/host, screenshot data URL, action whitelist, sid ownership', async () => {
  await setupSchemaOnce()
  edgeCalls.length = 0
  const open = await reqJson('/api/browser/session', { method: 'POST', token: A_TOK, body: { scope: 'personal', url: 'https://example.com' } })
  assert.equal(open.status, 201)
  assert.equal(open.data.ok, true)
  assert.match(open.data.sid, /^bs_[0-9a-f]+$/)
  assert.equal(open.data.scope, 'personal')
  assert.equal(open.data.url, 'https://example.com/')
  assert.equal(open.data.title, 'Example Domain')
  assert.equal(open.data.screenshot, 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ')
  assert.deepEqual(open.data.viewport, { width: 1280, height: 800 })
  const sid = open.data.sid

  const openCall = edgeCalls.find((c) => c.path === '/api/browser/session/open')
  assert.ok(openCall, 'edge open must be called')
  assert.equal(openCall.ua, 'openaw-worker/1.0')
  assert.equal(openCall.verified.ok, true, 'ticket must verify with AWBEAM_EDGE_SIGNING_KEY')
  assert.equal(openCall.verified.payload.host, EDGE_HOST)
  assert.equal(openCall.verified.payload.sub, 'u_alice')
  assert.equal(openCall.verified.payload.login, 'alice')
  assert.equal(openCall.verified.payload.scope, 'personal')
  assert.equal(openCall.verified.payload.role, 'user')
  assert.deepEqual(openCall.verified.payload.caps, ['browser'])
  const ttl = openCall.verified.payload.exp - Math.floor(Date.now() / 1000)
  assert.ok(ttl > 200 && ttl <= 300, `ticket TTL should be ~300s, got ${ttl}`)
  assert.equal(openCall.body.url, 'https://example.com/')

  // Whitelisted action with normalized coordinates -> pixel click forwarded to edge, then observe
  edgeCalls.length = 0
  const click = await reqJson(`/api/browser/session/${sid}/act`, { method: 'POST', token: A_TOK, body: { action: 'click', nx: 0.5, ny: 0.25 } })
  assert.equal(click.status, 200)
  assert.equal(click.data.sid, sid)
  assert.equal(click.data.screenshot, 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ')
  const actCall = edgeCalls.find((c) => c.path.endsWith('/act'))
  assert.match(actCall.path, /^\/api\/browser\/session\/edge_sess_\d+\/act$/)
  assert.deepEqual(actCall.body, { action: 'click', x: 640, y: 200, button: 'left' })
  assert.ok(edgeCalls.some((c) => c.path.endsWith('/observe')), 'observe after act without screenshot')

  for (const body of [
    { action: 'goto', url: 'https://www.wikipedia.org/' }, { action: 'back' }, { action: 'forward' }, { action: 'reload' },
    { action: 'dblclick', x: 10, y: 10 }, { action: 'scroll', delta_y: 600 }, { action: 'type', text: 'hello' },
    { action: 'press', key: 'Enter' }, { action: 'wait', ms: 99999 }
  ]) {
    const r = await reqJson(`/api/browser/session/${sid}/act`, { method: 'POST', token: A_TOK, body })
    assert.equal(r.status, 200, `action ${body.action} must be allowed`)
  }
  const waitCall = edgeCalls.filter((c) => c.path.endsWith('/act')).pop()
  assert.equal(waitCall.body.ms, 5000, 'wait is clamped to 5000ms')

  // Anything outside the whitelist -> 400 action_not_allowed, never forwarded
  const nAct = edgeCalls.length
  for (const action of ['eval', 'evaluate', 'network', 'console', 'download', 'upload', 'EVAL', '']) {
    const r = await reqJson(`/api/browser/session/${sid}/act`, { method: 'POST', token: A_TOK, body: { action, script: 'document.cookie' } })
    assert.equal(r.status, 400, `action '${action}' must be rejected`)
    assert.equal(r.data.error.code, 'action_not_allowed')
  }
  assert.equal(edgeCalls.length, nAct, 'disallowed actions never reach the edge')

  // Observe
  const obs = await reqJson(`/api/browser/session/${sid}/observe`, { method: 'POST', token: A_TOK })
  assert.equal(obs.status, 200)
  assert.equal(obs.data.title, 'Example Domain')
  assert.equal(obs.data.url, 'https://example.com/')

  // Another user can never drive Alice's sid
  for (const [method, path] of [['POST', `/api/browser/session/${sid}/act`], ['POST', `/api/browser/session/${sid}/observe`], ['DELETE', `/api/browser/session/${sid}`]]) {
    const r = await reqJson(path, { method, token: B_TOK, body: method === 'POST' ? { action: 'reload' } : null })
    assert.equal(r.status, 404, `Bob ${method} ${path} must be 404`)
  }
  const unknown = await reqJson('/api/browser/session/bs_doesnotexist/observe', { method: 'POST', token: A_TOK })
  assert.equal(unknown.status, 404)

  // Edge unreachable / 5xx -> 502 edge_unavailable (no fake screenshot)
  edgeMode = 'down'
  const down = await reqJson(`/api/browser/session/${sid}/observe`, { method: 'POST', token: A_TOK })
  assert.equal(down.status, 502)
  assert.equal(down.data.error.code, 'edge_unavailable')
  edgeMode = '500'
  const five = await reqJson(`/api/browser/session/${sid}/act`, { method: 'POST', token: A_TOK, body: { action: 'reload' } })
  assert.equal(five.status, 502)
  assert.equal(five.data.error.code, 'edge_unavailable')
  const openDown = await reqJson('/api/browser/session', { method: 'POST', token: A_TOK, body: { scope: 'personal' } })
  assert.equal(openDown.status, 502)
  edgeMode = 'ok'

  // Close
  const del = await reqJson(`/api/browser/session/${sid}`, { method: 'DELETE', token: A_TOK })
  assert.equal(del.status, 200)
  assert.equal(del.data.ok, true)
  const after = await reqJson(`/api/browser/session/${sid}/observe`, { method: 'POST', token: A_TOK })
  assert.equal(after.status, 404)
})

test('5. space-scoped sessions: non-member 403, ticket scope forwarded, edge-lost session -> 410', async () => {
  await setupSchemaOnce()
  const bOpen = await reqJson('/api/browser/session', { method: 'POST', token: B_TOK, body: { scope: 'space:acme' } })
  assert.equal(bOpen.status, 403)
  edgeCalls.length = 0
  const cOpen = await reqJson('/api/browser/session', { method: 'POST', token: C_TOK, body: { scope: 'space:acme' } })
  assert.equal(cOpen.status, 201)
  assert.equal(cOpen.data.scope, 'space:acme')
  const openCall = edgeCalls.find((c) => c.path === '/api/browser/session/open')
  assert.equal(openCall.verified.payload.scope, 'space:acme')
  assert.equal(openCall.verified.payload.sub, 'u_carol')
  // Sessions are owned by the opener even inside a Space
  const aAct = await reqJson(`/api/browser/session/${cOpen.data.sid}/act`, { method: 'POST', token: A_TOK, body: { action: 'reload' } })
  assert.equal(aAct.status, 404)

  edgeMode = 'gone'
  const gone = await reqJson(`/api/browser/session/${cOpen.data.sid}/act`, { method: 'POST', token: C_TOK, body: { action: 'reload' } })
  edgeMode = 'ok'
  assert.equal(gone.status, 410)
  assert.equal(gone.data.error.code, 'session_expired')
  const gone2 = await reqJson(`/api/browser/session/${cOpen.data.sid}/observe`, { method: 'POST', token: C_TOK })
  assert.equal(gone2.status, 404)
})

test('6. OpenAPI, MCP tools, wrangler var, and aitherbrowser app registration', async () => {
  await setupSchemaOnce()
  const spec = await reqJson('/api/openapi.json')
  assert.equal(spec.status, 200)
  for (const p of ['/api/browser/config', '/api/browser/session', '/api/browser/session/{sid}', '/api/browser/session/{sid}/act', '/api/browser/session/{sid}/observe', '/api/browser/bookmarks', '/api/browser/bookmarks/{id}']) {
    assert.ok(spec.data.paths[p], `OpenAPI missing ${p}`)
  }
  const mcpList = await reqJson('/mcp', { method: 'POST', token: A_TOK, body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } })
  assert.equal(mcpList.status, 200)
  const names = (mcpList.data.result?.tools || []).map((t) => t.name)
  for (const n of ['browser_list_bookmarks', 'browser_add_bookmark', 'browser_open_session', 'browser_act', 'browser_observe', 'browser_close_session']) {
    assert.ok(names.includes(n), `Missing MCP tool ${n}`)
  }
  const add = await reqJson('/mcp', { method: 'POST', token: A_TOK, body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'browser_add_bookmark', arguments: { url: 'https://mcp.example/', title: 'via mcp' } } } })
  assert.equal(add.status, 200)
  const added = JSON.parse(add.data.result.content[0].text)
  assert.equal(added.bookmark.url, 'https://mcp.example/')
  const list = await reqJson('/mcp', { method: 'POST', token: B_TOK, body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'browser_list_bookmarks', arguments: {} } } })
  const listed = JSON.parse(list.data.result.content[0].text)
  assert.ok(!listed.bookmarks.some((b) => b.url === 'https://mcp.example/'), 'MCP list is personal-isolated')
  const evil = await reqJson('/mcp', { method: 'POST', token: A_TOK, body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'browser_act', arguments: { sid: 'bs_nope', action: 'eval' } } } })
  assert.equal(evil.status, 200)
  assert.ok(evil.data.error || evil.data.result?.isError, 'MCP browser_act on foreign/unknown sid must error')

  const { STORE_APPS_BY_SLUG } = await import('../src/app-store.js')
  const { CATALOG_PRESETS } = await import('../src/workspace-apps.js')
  const app = STORE_APPS_BY_SLUG.get('aitherbrowser')
  assert.ok(app, 'aitherbrowser must be in STORE_APPS')
  assert.equal(app.price_label, 'Free')
  assert.equal(app.price_cents, 0)
  assert.equal(app.launch_url, '/#c=__browser__')
  assert.equal(app.shop_url, '/store?app=aitherbrowser')
  const preset = CATALOG_PRESETS.find((p) => p.slug === 'aitherbrowser')
  assert.ok(preset, 'aitherbrowser must be in CATALOG_PRESETS')
  assert.equal(preset.tab_key, '__browser__')
  assert.equal(preset.url, '/#c=__browser__')

  const fs = await import('node:fs')
  const wranglerUrl = new URL('../wrangler.toml', import.meta.url)
  if (fs.existsSync(wranglerUrl)) {
    const toml = fs.readFileSync(wranglerUrl, 'utf8')
    const hits = toml.match(/^AITHER_BROWSER_EDGE_URL = "https:\/\/os-edge\.aitherium\.com"$/gm) || []
    assert.equal(hits.length, 2, 'AITHER_BROWSER_EDGE_URL must be set in [vars] and [env.preview.vars]')
  } else {
    const exampleToml = fs.readFileSync(new URL('../wrangler.example.toml', import.meta.url), 'utf8')
    const hits = exampleToml.match(/^AITHER_BROWSER_EDGE_URL = "https:\/\/[^"]+"$/gm) || []
    assert.equal(hits.length, 2, 'AITHER_BROWSER_EDGE_URL placeholder must be set in [vars] and [env.preview.vars] of wrangler.example.toml')
  }
})
