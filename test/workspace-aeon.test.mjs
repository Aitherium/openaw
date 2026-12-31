import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import worker from '../src/worker.js'
import { verifyAwbeamSessionTicket } from '../src/workspace-mesh.js'
import { STORE_APPS_BY_SLUG } from '../src/app-store.js'
import { CATALOG_PRESETS } from '../src/workspace-apps.js'

const ORIGIN = 'https://www.openaw.org'
const EDGE = 'https://os-edge.aitherium.com'
const KEY = 'test-aeon-edge-signing-key-32bytes-minimum!!!'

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
                out = {"ok": True, "results": [dict(r) for r in cur.fetchall()]}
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
  const call = (payload) => new Promise((resolve, reject) => {
    pending.push((res) => (res.ok ? resolve(res) : reject(new Error(res.error))))
    child.stdin.write(JSON.stringify(payload) + '\n')
  })
  return {
    async exec(sql) { await call({ op: 'exec', sql }) },
    prepare(sql) {
      let bound = []
      const stmt = {
        bind(...args) { bound = args; return stmt },
        async first() { return (await call({ op: 'query', mode: 'first', sql, args: bound })).result },
        async all() { return { results: (await call({ op: 'query', mode: 'all', sql, args: bound })).results } },
        async run() { return { success: true, meta: { changes: (await call({ op: 'query', mode: 'run', sql, args: bound })).changes } } }
      }
      return stmt
    },
    close() { child.kill() }
  }
}

async function seedUser(db, id, login, token) {
  const tokenHash = createHash('sha256').update(token).digest('hex')
  await db.prepare('INSERT INTO users(id, login, name) VALUES(?,?,?)').bind(id, login, login).run()
  await db.prepare('INSERT INTO api_tokens(id, user_id, name, token_hash, scopes, expires_at) VALUES(?,?,?,?,?,?)')
    .bind(`tok_${id}`, id, 'test', tokenHash, 'read write', '2099-01-01T00:00:00.000Z').run()
}

const TOK_A = 'oaw_pat_aeon_alice_secret_1234567890'
const TOK_B = 'oaw_pat_aeon_bob_secret_0987654321'
const db = makeSqliteD1()
const env = { DB: db, APP_ORIGIN: ORIGIN, AITHER_BROWSER_EDGE_URL: EDGE, AWBEAM_EDGE_SIGNING_KEY: KEY }
const ctx = { waitUntil: () => {} }

let circuitOpen = false
const realFetch = globalThis.fetch
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url)
  if (!u.startsWith(EDGE)) return realFetch(url, opts)
  const auth = String(opts.headers?.authorization || opts.headers?.Authorization || '')
  const ticket = auth.replace(/^Bearer\s+/i, '').trim()
  const ver = await verifyAwbeamSessionTicket(ticket, KEY)
  if (!ver.ok) return new Response(JSON.stringify({ ok: false }), { status: 401 })
  const p = u.slice(EDGE.length)
  const body = opts.body ? JSON.parse(String(opts.body)) : {}

  if (p.startsWith('/api/sense/circuit/') && p.endsWith('/can_proceed')) {
    return new Response(JSON.stringify({ ok: true, state: circuitOpen ? 'open' : 'closed', can_proceed: !circuitOpen }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (p === '/api/llm/chat' || p === '/v1/chat/completions') {
    const sys = (body.messages || []).find((m) => m.role === 'system')?.content || ''
    const hasClarif = sys.includes('Use PostgreSQL 16')
    const hasSteer = sys.includes('Focus on zero-downtime')
    return new Response(JSON.stringify({
      id: 'cmpl_aeon',
      object: 'chat.completion',
      model: body.model || 'aitherzeal-35b-8065s',
      choices: [{ index: 0, message: { role: 'assistant', content: `CouncilReply(steer=${hasSteer},clarif=${hasClarif})` } }]
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
}

async function reqJson(pathname, { method = 'GET', token = null, body = null, csrf = true } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (csrf && method !== 'GET' && method !== 'HEAD') headers['x-openaw-csrf'] = '1'
  if (body !== null) headers['content-type'] = 'application/json'
  const req = new Request(`${ORIGIN}${pathname}`, { method, headers, body: body !== null ? JSON.stringify(body) : undefined })
  const res = await worker.fetch(req, env, ctx)
  const text = await res.text()
  let data = null
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data }
}

test.after(() => {
  globalThis.fetch = realFetch
  db.close()
})

test('1. Setup schema + fail-closed 401 unauth + non-member Space 403 + zero internal spirits', async () => {
  await db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, login TEXT, name TEXT);
    CREATE TABLE api_tokens (id TEXT PRIMARY KEY, user_id TEXT, name TEXT, token_hash TEXT, scopes TEXT, expires_at TEXT, revoked_at TEXT, last_used_at TEXT);
    CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT);
    CREATE TABLE memberships (project_id TEXT, user_id TEXT, role TEXT);
  `)
  await seedUser(db, 'u_alice', 'alice', TOK_A)
  await seedUser(db, 'u_bob', 'bob', TOK_B)
  await db.prepare('INSERT INTO projects(id, slug, name) VALUES(?,?,?)').bind('p_garg', 'garg', 'Garg').run()
  await db.prepare('INSERT INTO memberships(project_id, user_id, role) VALUES(?,?,?)').bind('p_garg', 'u_alice', 'owner').run()

  assert.equal((await reqJson('/api/aeon/config')).status, 401)
  assert.equal((await reqJson('/api/aeon/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status, 401)
  assert.equal((await reqJson('/api/aeon/config?scope=space:garg', { token: TOK_B })).status, 403)
  const cfg = await reqJson('/api/aeon/config?scope=space:garg', { token: TOK_A })
  assert.equal(cfg.status, 200)

  // Verify zero internal Aitherium spirits are seeded
  const listA = await reqJson('/api/aeon/personas', { token: TOK_A })
  assert.equal(listA.status, 200)
  assert.equal(listA.data.personas.length, 0)
})

test('2. Custom persona -> council session -> steer + clarification -> step -> Sense CB 503 -> routine run -> personal isolation', async () => {
  const p1 = await reqJson('/api/aeon/personas', {
    method: 'POST', token: TOK_A,
    body: { name: 'DB Architect', role: 'Storage', system_prompt: 'Design resilient databases.' }
  })
  assert.equal(p1.status, 201)
  const pid = p1.data.persona.id
  assert.equal((await reqJson('/api/aeon/personas', { token: TOK_B })).data.personas.length, 0)

  const sess = await reqJson('/api/aeon/sessions', {
    method: 'POST', token: TOK_A,
    body: { title: 'Migration Review', goal: 'Zero-downtime cutover', persona_ids: [pid] }
  })
  assert.equal(sess.status, 201)
  const sid = sess.data.session.id
  assert.equal((await reqJson(`/api/aeon/sessions/${sid}`, { token: TOK_B })).status, 404)

  // Steer + Clarification + Answer
  assert.equal((await reqJson(`/api/aeon/sessions/${sid}/steer`, { method: 'POST', token: TOK_A, body: { directive: 'Focus on zero-downtime' } })).status, 200)
  const c1 = await reqJson(`/api/aeon/sessions/${sid}/clarifications`, { method: 'POST', token: TOK_A, body: { question: 'Which Postgres version?', options: ['PG 15', 'PG 16'] } })
  assert.equal(c1.status, 201)
  const cid = c1.data.clarification.id
  const ans = await reqJson(`/api/aeon/sessions/${sid}/clarifications/${cid}/answer`, { method: 'POST', token: TOK_A, body: { answer: 'Use PostgreSQL 16' } })
  assert.equal(ans.status, 200)
  assert.equal(ans.data.clarification.status, 'answered')

  // Step sees both steer directive and answered clarification
  const step = await reqJson(`/api/aeon/sessions/${sid}/step`, { method: 'POST', token: TOK_A, body: { prompt: 'Propose plan' } })
  assert.equal(step.status, 200)
  const personaTurn = step.data.turns.find((t) => t.speaker_type === 'persona')
  assert.match(personaTurn.content, /steer=true,clarif=true/)

  // Session GET returns turns + clarifications
  const detail = await reqJson(`/api/aeon/sessions/${sid}`, { token: TOK_A })
  assert.equal(detail.data.clarifications.length, 1)

  // Sense circuit breaker open -> 503 circuit_open
  circuitOpen = true
  const blocked = await reqJson(`/api/aeon/sessions/${sid}/step`, { method: 'POST', token: TOK_A, body: { prompt: 'Should trip' } })
  assert.equal(blocked.status, 503)
  assert.equal(blocked.data.error.code, 'circuit_open')
  circuitOpen = false

  // Routine create + live run
  const rt = await reqJson('/api/aeon/routines', { method: 'POST', token: TOK_A, body: { name: 'Daily Check', persona_id: pid, prompt: 'Audit replication' } })
  assert.equal(rt.status, 201)
  const run = await reqJson(`/api/aeon/routines/${rt.data.routine.id}/run`, { method: 'POST', token: TOK_A, body: {} })
  assert.equal(run.status, 200)
  assert.ok(run.data.output)
})

test('3. Self-serve awae_* key -> Streamable HTTP MCP (incl. aeon_start_session) -> revoke -> 401', async () => {
  const minted = await reqJson('/api/aeon/keys', { method: 'POST', token: TOK_A, body: { name: 'Aeon CLI' } })
  assert.equal(minted.status, 201)
  assert.match(minted.data.token, /^awae_/)
  const rawKey = minted.data.token
  const keyId = minted.data.key.id

  const list = await reqJson('/api/aeon/mcp', { method: 'POST', token: rawKey, csrf: false, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })
  assert.equal(list.status, 200)
  const names = list.data.result.tools.map((t) => t.name)
  assert.ok(names.includes('aeon_start_session') && names.includes('aeon_step_session') && names.includes('aeon_steer_session'))

  const start = await reqJson('/api/aeon/mcp', {
    method: 'POST', token: rawKey, csrf: false,
    body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'aeon_start_session', arguments: { title: 'MCP Council' } } }
  })
  assert.equal(start.status, 200)
  assert.equal(JSON.parse(start.data.result.content[0].text).ok, true)

  assert.equal((await reqJson(`/api/aeon/keys/${keyId}`, { method: 'DELETE', token: TOK_A })).status, 200)
  assert.equal((await reqJson('/api/aeon/mcp', { method: 'POST', token: rawKey, csrf: false, body: { jsonrpc: '2.0', id: 3, method: 'tools/list' } })).status, 401)
})

test('4. Store app, Catalog preset, OpenAPI, deepLink(), and zero hardcoded hex colors', async () => {
  const app = STORE_APPS_BY_SLUG.get('aitheraeon')
  assert.ok(app && app.launch_url === '/#c=__aeon__' && app.price_cents === 0)
  assert.ok(CATALOG_PRESETS.some((p) => p.slug === 'aitheraeon' && p.tab_key === '__aeon__'))

  const spec = await reqJson('/api/openapi.json')
  for (const k of ['/api/aeon/config', '/api/aeon/personas', '/api/aeon/sessions', '/api/aeon/sessions/{id}/step', '/api/aeon/sessions/{id}/steer', '/api/aeon/sessions/{id}/clarifications', '/api/aeon/routines', '/api/aeon/keys', '/api/aeon/mcp']) {
    assert.ok(spec.data.paths[k], `Missing OpenAPI path ${k}`)
  }

  const osJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'os-workstation.js'), 'utf8')
  const appJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'app.js'), 'utf8')
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(osJs), false)
  assert.match(osJs, /OpenAWAeonPanel/)
  assert.match(appJs, /aeonAppInstalled/)
  assert.match(appJs, /state\.channel === "__aeon__"/)
})
