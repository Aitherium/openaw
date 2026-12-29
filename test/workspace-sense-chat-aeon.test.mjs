// node --test cloudflare/openaw-app/test/workspace-sense-chat-aeon.test.mjs
// Real-SQLite D1 tests for AitherSense, AitherChat (OpenAI-compat + SSE + RAG + Sense),
// and AitherAeon Runtime (Custom Personas, Steerable Council, Routines & scoped API/MCP keys).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
import worker from '../src/worker.js'
import { verifyAwbeamSessionTicket } from '../src/workspace-mesh.js'
import { STORE_APPS_BY_SLUG } from '../src/app-store.js'
import { CATALOG_PRESETS } from '../src/workspace-apps.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'
const EDGE = 'https://os-edge.aitherium.com'
const KEY = 'test_asc_edge_signing_key_32bytes_min'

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
  name TEXT NOT NULL
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  banned_at TEXT,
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

const TOK_A = 'oaw_pat_asc_alice_secret_1234567890'
const TOK_B = 'oaw_pat_asc_bob_secret_0987654321'
const db = makeSqliteD1()
const env = { DB: db, APP_ORIGIN: ORIGIN, AITHER_BROWSER_EDGE_URL: EDGE, AWBEAM_EDGE_SIGNING_KEY: KEY }
const ctx = { waitUntil: () => {} }

let edgeDown = false
const edgeCalls = []
const realFetch = globalThis.fetch
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url)
  if (!u.startsWith(EDGE)) return realFetch(url, opts)
  const auth = String(opts.headers?.authorization || opts.headers?.Authorization || '')
  const ticket = auth.replace(/^Bearer\s+/i, '').trim()
  const ver = await verifyAwbeamSessionTicket(ticket, KEY)
  if (!ver.ok) return new Response(JSON.stringify({ ok: false, error: 'bad ticket' }), { status: 401 })
  const p = u.slice(EDGE.length)
  const body = opts.body ? JSON.parse(String(opts.body)) : {}
  edgeCalls.push({ method: opts.method || 'GET', path: p, claims: ver.payload, body })

  if (edgeDown) return new Response(JSON.stringify({ ok: false, error: 'down' }), { status: 503 })

  if (p === '/api/llm/models') {
    return new Response(JSON.stringify({
      ok: true,
      default_model: 'aitherzeal-35b-8065s',
      models: [
        'aitherzeal-35b-8065s',
        'aitherzeal-35b-5090',
        'aitherzeal-35b-dgx',
        'aither-code-embed-0.6b',
        'qwen3-14b-abliterated',
        'aithercore-nano-73m',
        'qwen4-35b-a3b-ptq1-mote',
        'aitherapex:metaskills',
        'aitherzeal-35b',
        'superintelligence-1'
      ],
      upstream_live: true
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (p === '/api/nexus/rag') {
    return new Response(JSON.stringify({
      ok: true,
      context: '[1] Runbook (default)\nSOVEREIGN_FACT_42: use local 35B.',
      citations: [{ index: 1, doc_id: 'doc_1', title: 'Runbook', collection: 'default', score: 0.99, source_url: '', snippet: 'SOVEREIGN_FACT_42' }]
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (p === '/api/llm/chat') {
    const sys = (body.messages || []).find((m) => m.role === 'system')?.content || ''
    if (body.stream === true) {
      const sse = 'data: {"choices":[{"delta":{"content":"STREAM_OK"}}]}\n\ndata: [DONE]\n\n'
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }
    const tags = []
    if (sys.includes('SOVEREIGN_FACT_42')) tags.push('RAG')
    if (sys.includes('AitherSense Context')) tags.push('SENSE')
    if (sys.includes('STEER_SHORT_ONLY')) tags.push('STEERED')
    return new Response(JSON.stringify({
      ok: true,
      model: body.model || 'aitherzeal-35b-8065s',
      choices: [{ message: { role: 'assistant', content: `LIVE_REPLY:${tags.join('+') || 'PLAIN'}` } }],
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 }
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify({ ok: false, error: 'not found' }), { status: 404 })
}

async function req(method, p, { token = null, body = null, headers = {} } = {}) {
  const h = { ...headers }
  if (token) h.authorization = `Bearer ${token}`
  if (body !== null) h['content-type'] = 'application/json'
  const r = await worker.fetch(new Request(`${ORIGIN}${p}`, { method, headers: h, body: body !== null ? JSON.stringify(body) : undefined }), env, ctx)
  const text = await r.text()
  let data = null
  try { data = JSON.parse(text) } catch { /* raw */ }
  return { status: r.status, data, text, headers: r.headers }
}

after(() => {
  globalThis.fetch = realFetch
  db.close()
})

test('0. Seed SQLite D1, Store/Catalog registration, OpenAPI & 401 unauth guards', async () => {
  await db.exec(SCHEMA_SQL)
  await seedUser(db, 'usr_alice', 'alice', TOK_A)
  await seedUser(db, 'usr_bob', 'bob', TOK_B)
  await db.prepare('INSERT INTO projects(id, slug, name) VALUES(?,?,?)').bind('prj_a', 'acme', 'Acme').run()
  await db.prepare('INSERT INTO memberships(project_id, user_id, role, status) VALUES(?,?,?,?)').bind('prj_a', 'usr_alice', 'owner', 'active').run()

  for (const slug of ['aithersense', 'aitherchat', 'aitheraeon']) {
    assert.ok(STORE_APPS_BY_SLUG.get(slug), `${slug} in STORE_APPS`)
    assert.ok(CATALOG_PRESETS.some((x) => x.slug === slug), `${slug} in CATALOG_PRESETS`)
  }
  const oa = await req('GET', '/api/openapi.json')
  assert.equal(oa.status, 200)
  for (const pathKey of ['/api/sense/affect', '/api/sense/mcp', '/api/chat/v1/chat/completions', '/api/aeon/sessions', '/api/aeon/mcp']) {
    assert.ok(oa.data.paths[pathKey], `OpenAPI has ${pathKey}`)
  }
  for (const p of ['/api/sense/config', '/api/chat/config', '/api/aeon/config']) {
    assert.equal((await req('GET', p)).status, 401)
  }
})

test('1. AitherSense: tenant isolation, affect/pain/circuits, awns_* API key & MCP revoke', async () => {
  // Alice sets alert preset, emits pain, trips circuit breaker
  const aff = await req('POST', '/api/sense/affect', { token: TOK_A, body: { scope: 'personal', preset: 'alert', notes: 'ALICE_ONLY_NOTE' } })
  assert.equal(aff.status, 200)
  assert.equal(aff.data.affect.preset, 'alert')

  const pain = await req('POST', '/api/sense/pain', { token: TOK_A, body: { scope: 'personal', component_id: 'gpu-0', severity: 'high', message: 'ALICE_PAIN_99' } })
  assert.equal(pain.status, 201)

  for (let i = 0; i < 3; i++) {
    await req('POST', '/api/sense/circuit/deploy-lane/record_failure', { token: TOK_A, body: { scope: 'personal', threshold: 3, error: 'timeout' } })
  }
  const chkA = await req('GET', '/api/sense/circuit/deploy-lane/can_proceed?scope=personal', { token: TOK_A })
  assert.equal(chkA.data.can_proceed, false)
  assert.equal(chkA.data.circuit.state, 'open')

  // Bob sees ZERO of Alice's affect, pain, or tripped circuit
  const promptB = await req('GET', '/api/sense/affect/prompt?scope=personal', { token: TOK_B })
  assert.equal(promptB.status, 200)
  assert.equal(promptB.data.prompt.includes('ALICE_ONLY_NOTE'), false)
  assert.equal(promptB.data.active_pains.length, 0)
  const chkB = await req('GET', '/api/sense/circuit/deploy-lane/can_proceed?scope=personal', { token: TOK_B })
  assert.equal(chkB.data.can_proceed, true)

  // Non-member Bob gets 403 on space:acme
  assert.equal((await req('GET', '/api/sense/affect?scope=space:acme', { token: TOK_B })).status, 403)

  // Mint awns_* key -> MCP tools/list & tools/call -> revoke -> 401
  const mint = await req('POST', '/api/sense/keys', { token: TOK_A, body: { scope: 'personal', name: 'CI Agent' } })
  assert.equal(mint.status, 201)
  assert.ok(mint.data.token.startsWith('awns_'))

  const mcpList = await req('POST', '/api/sense/mcp', { token: mint.data.token, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })
  assert.equal(mcpList.status, 200)
  assert.ok(mcpList.data.result.tools.some((t) => t.name === 'sense_get_affect'))

  const mcpCall = await req('POST', '/api/sense/mcp', { token: mint.data.token, body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'sense_get_affect', arguments: {} } } })
  assert.equal(mcpCall.status, 200)
  assert.ok(mcpCall.data.result.content[0].text.includes('ALICE_PAIN_99'))

  const rev = await req('DELETE', `/api/sense/keys/${mint.data.key.id}`, { token: TOK_A })
  assert.equal(rev.status, 200)
  assert.equal((await req('POST', '/api/sense/mcp', { token: mint.data.token, body: { jsonrpc: '2.0', id: 3, method: 'tools/list' } })).status, 401)
})

test('2. AitherChat: OpenAI-compat JSON & SSE, RAG+Sense grounding, awch_* key & honest 502', async () => {
  const mint = await req('POST', '/api/chat/keys', { token: TOK_A, body: { scope: 'personal', name: 'OpenAI SDK' } })
  assert.equal(mint.status, 201)
  assert.ok(mint.data.token.startsWith('awch_'))

  const models = await req('GET', '/api/chat/v1/models', { token: mint.data.token })
  assert.equal(models.status, 200)
  assert.equal(models.data.default_model, 'aither-auto')
  const modelIds = models.data.models.map((m) => m.id)
  assert.deepEqual(modelIds, ['aither-auto', 'aitherzeal-35b', 'superintelligence-1'])
  for (const banned of ['aither-code-embed-0.6b', 'qwen3-14b-abliterated', 'aithercore-nano-73m', 'aitherzeal-35b-8065s', 'aitherzeal-35b-5090', 'aitherzeal-35b-dgx', 'qwen4-35b-a3b-ptq1-mote', 'aitherapex:metaskills']) {
    assert.equal(modelIds.includes(banned), false, `Banned model leaked: ${banned}`)
  }
  assert.ok(models.data.models[0].label.includes('Aither Auto'))

  const comp = await req('POST', '/api/chat/v1/chat/completions', {
    token: mint.data.token,
    body: {
      model: 'aitherzeal-35b-8065s',
      use_nexus_rag: true,
      use_sense: true,
      messages: [{ role: 'user', content: 'Summarize status' }]
    }
  })
  assert.equal(comp.status, 200)
  assert.equal(comp.data.object, 'chat.completion')
  assert.equal(comp.data.choices[0].message.content, 'LIVE_REPLY:RAG+SENSE')
  assert.equal(comp.data.aither.citations.length, 1)
  assert.equal(comp.data.aither.sense_applied, true)

  const sse = await req('POST', '/api/chat/v1/chat/completions', {
    token: mint.data.token,
    body: { model: 'aitherzeal-35b-8065s', stream: true, messages: [{ role: 'user', content: 'hi' }] }
  })
  assert.equal(sse.status, 200)
  assert.match(sse.headers.get('content-type') || '', /text\/event-stream/)
  assert.ok(sse.text.includes('STREAM_OK'))

  // Honest 502 when edge is down
  edgeDown = true
  const fail = await req('POST', '/api/chat/v1/chat/completions', {
    token: mint.data.token,
    body: { messages: [{ role: 'user', content: 'hi' }] }
  })
  assert.equal(fail.status, 502)
  edgeDown = false

  // Revoke awch_* key -> 401
  await req('DELETE', `/api/chat/keys/${mint.data.key.id}`, { token: TOK_A })
  assert.equal((await req('GET', '/api/chat/v1/models', { token: mint.data.token })).status, 401)
})

test('3. AitherAeon Runtime: custom personas (zero internal spirits), steerable council, routines & awae_* MCP', async () => {
  const cfg = await req('GET', '/api/aeon/config?scope=personal', { token: TOK_A })
  assert.equal(cfg.status, 200)
  const tmplNames = cfg.data.starter_templates.map((t) => t.name.toLowerCase()).join(',')
  for (const internal of ['demiurge', 'hera', 'lyra', 'atlas', 'iris']) {
    assert.equal(tmplNames.includes(internal), false, 'never expose internal Aitherium spirits in Aeon templates')
  }

  const p1 = await req('POST', '/api/aeon/personas', { token: TOK_A, body: { scope: 'personal', template: 'architect', use_nexus_rag: true, use_sense: true } })
  assert.equal(p1.status, 201)

  const sess = await req('POST', '/api/aeon/sessions', { token: TOK_A, body: { scope: 'personal', title: 'Launch Plan', goal: 'Review rollout', persona_ids: [p1.data.persona.id] } })
  assert.equal(sess.status, 201)

  // Bob cannot see Alice's personal session (404)
  assert.equal((await req('GET', `/api/aeon/sessions/${sess.data.session.id}`, { token: TOK_B })).status, 404)

  // Steer + Step council
  const steer = await req('POST', `/api/aeon/sessions/${sess.data.session.id}/steer`, { token: TOK_A, body: { scope: 'personal', directive: 'STEER_SHORT_ONLY' } })
  assert.equal(steer.status, 200)

  const step = await req('POST', `/api/aeon/sessions/${sess.data.session.id}/step`, { token: TOK_A, body: { scope: 'personal', prompt: 'Give verdict' } })
  assert.equal(step.status, 200)
  const pTurn = step.data.turns.find((t) => t.speaker_type === 'persona')
  assert.ok(pTurn)
  assert.equal(pTurn.content, 'LIVE_REPLY:RAG+SENSE+STEERED')

  // Routine create + live run
  const rt = await req('POST', '/api/aeon/routines', { token: TOK_A, body: { scope: 'personal', name: 'Daily Check', prompt: 'Check health', persona_id: p1.data.persona.id } })
  assert.equal(rt.status, 201)
  const run = await req('POST', `/api/aeon/routines/${rt.data.routine.id}/run`, { token: TOK_A, body: { scope: 'personal' } })
  assert.equal(run.status, 200)
  assert.ok(run.data.output.includes('LIVE_REPLY'))

  // Mint awae_* key -> MCP tools/call -> revoke -> 401
  const mint = await req('POST', '/api/aeon/keys', { token: TOK_A, body: { scope: 'personal', name: 'Council CLI' } })
  assert.equal(mint.status, 201)
  assert.ok(mint.data.token.startsWith('awae_'))
  const mcpCall = await req('POST', '/api/aeon/mcp', { token: mint.data.token, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'aeon_list_personas', arguments: {} } } })
  assert.equal(mcpCall.status, 200)
  assert.ok(mcpCall.data.result.content[0].text.includes('Systems Architect'))
  await req('DELETE', `/api/aeon/keys/${mint.data.key.id}`, { token: TOK_A })
  assert.equal((await req('POST', '/api/aeon/mcp', { token: mint.data.token, body: { jsonrpc: '2.0', id: 2, method: 'tools/list' } })).status, 401)
})
