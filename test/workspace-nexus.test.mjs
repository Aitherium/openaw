// node --test cloudflare/openaw-app/test/workspace-nexus.test.mjs
// Real-SQLite D1 tests for AitherNexus as a Service (/api/nexus/*, awnx_* API keys,
// /api/nexus/mcp, Notes/Vault sync, AI Chat RAG grounding with citations, and app gating).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test, { after } from 'node:test'
import worker from '../src/worker.js'
import { verifyAwbeamSessionTicket } from '../src/workspace-mesh.js'
import { STORE_APPS_BY_SLUG } from '../src/app-store.js'
import { CATALOG_PRESETS } from '../src/workspace-apps.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'
const EDGE = 'https://os-edge.aitherium.com'
const KEY = 'test_nexus_edge_signing_key_32bytes_min'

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

const TOK_A = 'oaw_pat_nexus_alice_secret_1234567890'
const TOK_B = 'oaw_pat_nexus_bob_secret_0987654321'
const db = makeSqliteD1()
const env = { DB: db, APP_ORIGIN: ORIGIN, AITHER_BROWSER_EDGE_URL: EDGE, AWBEAM_EDGE_SIGNING_KEY: KEY }
const ctx = { waitUntil: () => {} }

// In-memory stub os-edge verifying HMAC tickets & enforcing tenant isolation
const edgeStore = new Map() // tenant_id -> Map(collection -> Map(doc_id -> doc))
const edgeCalls = []
const realFetch = globalThis.fetch
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url)
  if (!u.startsWith(EDGE)) return realFetch(url, opts)
  const auth = String(opts.headers?.authorization || opts.headers?.Authorization || '')
  const ticket = auth.replace(/^Bearer\s+/i, '').trim()
  const ver = await verifyAwbeamSessionTicket(ticket, KEY)
  if (!ver.ok) return new Response(JSON.stringify({ ok: false, error: 'bad ticket' }), { status: 401 })
  const claims = ver.payload
  const p = u.slice(EDGE.length)
  const method = String(opts.method || 'GET').toUpperCase()
  const body = opts.body ? JSON.parse(String(opts.body)) : {}
  edgeCalls.push({ method, path: p, claims, body })

  if (p === '/api/llm/chat') {
    const sys = (body.messages || []).find((m) => m.role === 'system')?.content || ''
    return new Response(JSON.stringify({
      ok: true,
      model: 'aitherzeal-35b-8065s',
      choices: [{ message: { role: 'assistant', content: sys.includes('ALPHA_NEXUS_FACT') ? 'Grounded answer [1]: ALPHA_NEXUS_FACT' : 'Ungrounded answer' } }]
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  assert.ok((claims.caps || []).includes('nexus'), 'nexus cap required')
  if (method === 'GET' && p === '/api/nexus/health') {
    return new Response(JSON.stringify({
      ok: true,
      embedding_model: 'aither-omni-embed',
      embedding_dim: 1024,
      embedding_live: true
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (method === 'POST' && p === '/api/nexus/embed') {
    const arr = Array.isArray(body.input) ? body.input : [String(body.input || '')]
    return new Response(JSON.stringify({
      object: 'list',
      model: body.model || 'aither-omni-embed',
      dimensions: 1024,
      data: arr.map((_, idx) => ({ object: 'embedding', index: idx, embedding: [0.1, 0.2, 0.3, 0.4] })),
      usage: { prompt_tokens: arr.length * 4, total_tokens: arr.length * 4 }
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const tid = claims.tenant_id || `user:${claims.sub}`
  if (!edgeStore.has(tid)) edgeStore.set(tid, new Map())
  const cols = edgeStore.get(tid)

  if (p === '/api/nexus/collections' && method === 'GET') {
    const list = Array.from(cols.entries()).map(([name, m]) => ({ name, doc_count: m.size }))
    return new Response(JSON.stringify({ ok: true, tenant_id: tid, collections: list }), { status: 200 })
  }
  if (p === '/api/nexus/ingest' && method === 'POST') {
    const col = body.collection || 'default'
    if (!cols.has(col)) cols.set(col, new Map())
    const docId = `doc_${cols.get(col).size + 1}`
    cols.get(col).set(docId, { doc_id: docId, collection: col, title: body.title, content: body.content, source_url: body.source_url || '', tags: body.tags || [] })
    return new Response(JSON.stringify({ ok: true, doc_id: docId, collection: col, chunks: 1 }), { status: 201 })
  }
  if (p === '/api/nexus/search' && method === 'POST') {
    const q = String(body.query || '').toLowerCase()
    const results = []
    for (const [col, docs] of cols.entries()) {
      if (body.collection && body.collection !== col) continue
      for (const d of docs.values()) {
        if ((d.title + ' ' + d.content).toLowerCase().includes(q) || q === '*') {
          results.push({ doc_id: d.doc_id, title: d.title, snippet: d.content.slice(0, 160), score: 0.95, collection: col, source_url: d.source_url, tags: d.tags })
        }
      }
    }
    return new Response(JSON.stringify({ ok: true, query: body.query, results }), { status: 200 })
  }
  if (p === '/api/nexus/rag' && method === 'POST') {
    const q = String(body.query || '').toLowerCase()
    const citations = []
    const ctxParts = []
    for (const [col, docs] of cols.entries()) {
      if (body.collection && body.collection !== col) continue
      for (const d of docs.values()) {
        if ((d.title + ' ' + d.content).toLowerCase().includes(q) || q.includes('alpha')) {
          const idx = citations.length + 1
          citations.push({ index: idx, doc_id: d.doc_id, title: d.title, collection: col, score: 0.94, source_url: d.source_url, snippet: d.content.slice(0, 120) })
          ctxParts.push(`[${idx}] ${d.title}: ${d.content}`)
        }
      }
    }
    return new Response(JSON.stringify({ ok: true, context: ctxParts.join('\n'), citations }), { status: 200 })
  }
  const delM = /^\/api\/nexus\/documents\/([^/]+)\/([^/]+)$/.exec(p)
  if (delM && method === 'DELETE') {
    const col = decodeURIComponent(delM[1])
    const docId = decodeURIComponent(delM[2])
    const ok = cols.has(col) && cols.get(col).delete(docId)
    return new Response(JSON.stringify({ ok }), { status: ok ? 200 : 404 })
  }
  return new Response(JSON.stringify({ ok: false, error: 'not found' }), { status: 404 })
}

after(() => {
  globalThis.fetch = realFetch
  db.close()
})

async function reqJson(p, { method = 'GET', token = null, body = null, csrf = true } = {}) {
  const headers = { 'user-agent': 'openaw-nexus-test/1.0' }
  if (token) headers.authorization = `Bearer ${token}`
  if (csrf && method !== 'GET') headers['x-openaw-csrf'] = '1'
  if (body !== null) headers['content-type'] = 'application/json'
  const res = await worker.fetch(new Request(`${ORIGIN}${p}`, { method, headers, body: body !== null ? JSON.stringify(body) : undefined }), env, ctx)
  const text = await res.text()
  try { return { status: res.status, data: JSON.parse(text) } } catch { return { status: res.status, data: text } }
}

test('1. Setup schema + fail-closed 401 unauth + non-member Space 403', async () => {
  await db.exec(SCHEMA_SQL)
  await seedUser(db, 'u_alice', 'alice', TOK_A)
  await seedUser(db, 'u_bob', 'bob', TOK_B)
  await db.prepare('INSERT INTO projects(id, slug, name) VALUES(?,?,?)').bind('prj_1', 'acme', 'Acme').run()
  await db.prepare('INSERT INTO memberships(project_id, user_id, role) VALUES(?,?,?)').bind('prj_1', 'u_alice', 'owner').run()

  assert.equal((await reqJson('/api/nexus/config')).status, 401)
  assert.equal((await reqJson('/api/nexus/collections')).status, 401)
  assert.equal((await reqJson('/api/nexus/ingest', { method: 'POST', body: { content: 'hi' } })).status, 401)
  assert.equal((await reqJson('/api/nexus/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status, 401)

  // Bob is NOT a member of space:acme -> 403
  assert.equal((await reqJson('/api/nexus/config?scope=space:acme', { token: TOK_B })).status, 403)
  assert.equal((await reqJson('/api/nexus/keys', { method: 'POST', token: TOK_B, body: { scope: 'space:acme', name: 'steal' } })).status, 403)
})

test('2. Personal tenant isolation + ingest/search/rag/delete + Notes/Vault sync', async () => {
  const ing = await reqJson('/api/nexus/ingest', {
    method: 'POST',
    token: TOK_A,
    body: { scope: 'personal', collection: 'kb', title: 'Alpha Spec', content: 'ALPHA_NEXUS_FACT: launch at 0900 UTC' }
  })
  assert.equal(ing.status, 201)
  assert.equal(ing.data.tenant_id, 'user:u_alice')

  // Alice finds it; Bob sees 0 hits in his personal tenant
  const sa = await reqJson('/api/nexus/search', { method: 'POST', token: TOK_A, body: { scope: 'personal', query: 'ALPHA_NEXUS_FACT' } })
  assert.equal(sa.status, 200)
  assert.equal(sa.data.results.length, 1)

  const sb = await reqJson('/api/nexus/search', { method: 'POST', token: TOK_B, body: { scope: 'personal', query: 'ALPHA_NEXUS_FACT' } })
  assert.equal(sb.status, 200)
  assert.equal(sb.data.results.length, 0)

  // Sync Alice's Personal Notes & Vault into Nexus 'workstation' collection
  assert.equal((await reqJson('/api/os/notes', { method: 'POST', token: TOK_A, body: { scope: 'personal', title: 'Runbook', body: 'Restart quadlet cleanly' } })).status, 201)
  assert.equal((await reqJson('/api/os/vault', { method: 'POST', token: TOK_A, body: { scope: 'personal', kind: 'link', title: 'Portal', url: 'https://www.openaw.org/' } })).status, 201)
  const syncRes = await reqJson('/api/nexus/sync-os', { method: 'POST', token: TOK_A, body: { scope: 'personal' } })
  assert.equal(syncRes.status, 200)
  assert.equal(syncRes.data.synced_notes, 1)
  assert.equal(syncRes.data.synced_vault, 1)
  assert.equal(syncRes.data.collection, 'workstation')
})

test('3. Self-serve awnx_* key mint -> Streamable HTTP MCP -> revoke -> 401', async () => {
  const minted = await reqJson('/api/nexus/keys', { method: 'POST', token: TOK_A, body: { scope: 'personal', name: 'Claude Code' } })
  assert.equal(minted.status, 201)
  const rawKey = minted.data.token
  const keyId = minted.data.key.id
  assert.ok(rawKey.startsWith('awnx_'))

  // Plaintext token MUST NOT be stored in D1
  const dbRow = await db.prepare('SELECT * FROM workspace_nexus_keys WHERE id = ?').bind(keyId).first()
  assert.notEqual(dbRow.key_hash, rawKey)
  assert.equal(dbRow.key_hash.length, 64)

  // Bob cannot revoke Alice's personal key -> 404
  assert.equal((await reqJson(`/api/nexus/keys/${keyId}`, { method: 'DELETE', token: TOK_B })).status, 404)

  // MCP tools/list + tools/call using Bearer awnx_*
  const listRes = await reqJson('/api/nexus/mcp', {
    method: 'POST',
    token: rawKey,
    csrf: false,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
  })
  assert.equal(listRes.status, 200)
  const names = (listRes.data.result?.tools || []).map((t) => t.name)
  assert.deepEqual(names.sort(), ['nexus_collections', 'nexus_embed', 'nexus_ingest', 'nexus_rag', 'nexus_search'])

  const callRes = await reqJson('/api/nexus/mcp', {
    method: 'POST',
    token: rawKey,
    csrf: false,
    body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nexus_search', arguments: { query: 'ALPHA_NEXUS_FACT' } } }
  })
  assert.equal(callRes.status, 200)
  const parsed = JSON.parse(callRes.data.result.content[0].text)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.results.length, 1)

  // Embeddings REST (/api/nexus/embed + OpenAI /api/nexus/v1/embeddings) & MCP nexus_embed with scoped awnx_* key
  const emb1 = await reqJson('/api/nexus/v1/embeddings', {
    method: 'POST',
    token: rawKey,
    csrf: false,
    body: { model: 'aither-omni-embed', input: ['distributed mesh routing', 'tailscale overlay'] }
  })
  assert.equal(emb1.status, 200)
  assert.equal(emb1.data.object, 'list')
  assert.equal(emb1.data.dimensions, 1024)
  assert.equal(emb1.data.data.length, 2)

  const embMcp = await reqJson('/api/nexus/mcp', {
    method: 'POST',
    token: rawKey,
    csrf: false,
    body: { jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'nexus_embed', arguments: { input: 'hello sovereign world' } } }
  })
  assert.equal(embMcp.status, 200)
  assert.equal(JSON.parse(embMcp.data.result.content[0].text).dimensions, 1024)

  // Config reports embedding_live + embedding_dim
  const cfg = await reqJson('/api/nexus/config?scope=personal', { token: TOK_A })
  assert.equal(cfg.status, 200)
  assert.equal(cfg.data.embedding_live, true)
  assert.equal(cfg.data.embedding_dim, 1024)

  // Revoke key -> immediate 401 on MCP, embeddings & REST
  assert.equal((await reqJson(`/api/nexus/keys/${keyId}`, { method: 'DELETE', token: TOK_A })).status, 200)
  assert.equal((await reqJson('/api/nexus/mcp', { method: 'POST', token: rawKey, csrf: false, body: { jsonrpc: '2.0', id: 3, method: 'tools/list' } })).status, 401)
  assert.equal((await reqJson('/api/nexus/v1/embeddings', { method: 'POST', token: rawKey, csrf: false, body: { input: 'blocked' } })).status, 401)
  assert.equal((await reqJson('/api/nexus/collections', { token: rawKey })).status, 401)
})

test('4. AI Chat RAG grounding injects Nexus context and returns citations', async () => {
  const th = await reqJson('/api/os/chat/threads', { method: 'POST', token: TOK_A, body: { scope: 'personal', title: 'RAG Chat' } })
  assert.equal(th.status, 201)
  const msg = await reqJson(`/api/os/chat/threads/${th.data.thread.id}/messages`, {
    method: 'POST',
    token: TOK_A,
    body: { content: 'Tell me the alpha fact', use_nexus_rag: true }
  })
  assert.equal(msg.status, 200)
  assert.match(msg.data.message.content, /ALPHA_NEXUS_FACT/)
  assert.ok(Array.isArray(msg.data.citations) && msg.data.citations.length >= 1)
  assert.equal(msg.data.citations[0].title, 'Alpha Spec')
})

test('5. Store app, Catalog preset, OpenAPI, deepLink(), and zero hardcoded hex colors', async () => {
  const app = STORE_APPS_BY_SLUG.get('aithernexus')
  assert.ok(app && app.launch_url === '/#c=__nexus__' && app.price_cents === 0)
  assert.ok(CATALOG_PRESETS.some((p) => p.slug === 'aithernexus' && p.tab_key === '__nexus__'))

  const spec = await reqJson('/api/openapi.json')
  assert.equal(spec.status, 200)
  for (const k of ['/api/nexus/config', '/api/nexus/ingest', '/api/nexus/search', '/api/nexus/rag', '/api/nexus/keys', '/api/nexus/mcp', '/api/nexus/embed', '/api/nexus/v1/embeddings']) {
    assert.ok(spec.data.paths[k], `Missing OpenAPI path ${k}`)
  }

  const osJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'os-workstation.js'), 'utf8')
  const devJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'dev-panel.js'), 'utf8')
  const appJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'app.js'), 'utf8')
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(osJs), false)
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(devJs), false)
  assert.match(osJs, /OpenAWNexusPanel/)
  assert.match(osJs, /use_nexus_rag/)
  assert.match(appJs, /nexusAppInstalled/)
  assert.match(appJs, /state\.channel === "__nexus__"/)
})
