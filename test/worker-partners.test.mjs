// node --test cloudflare/openaw-app/test/worker-partners.test.mjs
// Exercises /partners, /api/partners/kit, /api/partners/apply,
// /api/partners/applications (fail-closed admin), OpenAPI, and MCP get_smb_field_kit
// against REAL SQLite (same engine as Cloudflare D1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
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
  visibility TEXT NOT NULL DEFAULT 'public',
  join_policy TEXT NOT NULL DEFAULT 'open',
  discussion_policy TEXT NOT NULL DEFAULT 'members',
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

const MOCK_PARTNERS_HTML = '<!doctype html><html><head><title>Aither Field Partners</title></head><body><h1>Aither Field Partners &amp; SMB Field Kit</h1></body></html>'

const BASE_ENV = {
  APP_ORIGIN: ORIGIN,
  API_ORIGIN: 'https://api.aitherium.com',
  MIN_GITHUB_ACCOUNT_DAYS: '7',
  DB: db,
  RL_WRITE: { async limit() { return { success: true } } },
  RL_AUTH: { async limit() { return { success: true } } },
  RL_MCP: { async limit() { return { success: true } } },
  ASSETS: {
    async fetch(req) {
      const p = new URL(req.url).pathname
      if (p === '/partners.html') {
        return new Response(MOCK_PARTNERS_HTML, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      }
      return new Response('Not found', { status: 404 })
    },
  },
}
const CTX = { waitUntil() {} }

async function seedFixture() {
  await db.exec(SCHEMA_SQL)
  const old = '2024-01-01T00:00:00.000Z'
  const future = '2029-01-01T00:00:00.000Z'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_david', 101, 'david', 'David', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_stranger', 103, 'stranger', 'Stranger', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_ops', 104, 'opslead', 'Ops Lead', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, banned_at) VALUES (?,?,?,?,?,?)').bind('u_banned', 105, 'wizzense', 'Banned Admin', old, old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_david'), 'u_david', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_stranger'), 'u_stranger', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_ops'), 'u_ops', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_banned'), 'u_banned', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('tok_david', 'u_david', 'Admin CLI', sha256('oaw_pat_david_partners_admin_00001'), 'read write', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('tok_stranger', 'u_stranger', 'Regular CLI', sha256('oaw_pat_stranger_partners_user_002'), 'read', future),
    db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_hub','openaw','openAW','Hub',1,'public','open',0)"),
  ])
}

function sendReq(method, path, { env = BASE_ENV, cookie, bearer, origin, body, contentType, ip } = {}) {
  const headers = {}
  if (origin !== undefined) headers.origin = origin
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (bearer) headers.authorization = `Bearer ${bearer}`
  if (ip) headers['cf-connecting-ip'] = ip
  if (contentType !== undefined) headers['content-type'] = contentType
  else if (body !== undefined) headers['content-type'] = 'application/json'
  return worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  }), env, CTX)
}

test('GET /partners, /partners/, /partners.html redirect 301 off openaw.org to https://developer.aitherium.com/partners', async () => {
  await seedFixture()

  for (const p of ['/partners', '/partners/', '/partners.html']) {
    const res = await sendReq('GET', p)
    assert.equal(res.status, 301, `${p} must redirect 301`)
    assert.equal(res.headers.get('location'), 'https://developer.aitherium.com/partners')
  }

  const headRes = await sendReq('HEAD', '/partners')
  assert.equal(headRes.status, 301)
  assert.equal(headRes.headers.get('location'), 'https://developer.aitherium.com/partners')
})

test('/api/partners/* endpoints return 410 Gone with code moved_to_aitherium', async () => {
  for (const [method, p] of [
    ['GET', '/api/partners/kit'],
    ['POST', '/api/partners/apply'],
    ['GET', '/api/partners/applications'],
  ]) {
    const res = await sendReq(method, p, { origin: ORIGIN, body: method === 'POST' ? {} : undefined })
    assert.equal(res.status, 410, `${method} ${p} must return 410 Gone`)
    const j = await res.json()
    assert.equal(j.ok, false)
    assert.equal(j.error.code, 'moved_to_aitherium')
    assert.equal(j.error.moved_to, 'https://aitherium.com/')
  }
})

test('OpenAPI, .well-known/mcp.json, and /mcp get_smb_field_kit tool return expected schemas and results', async () => {
  // 1. OpenAPI 3.1 excludes 410 Gone partner endpoints while keeping get_smb_field_kit MCP tool
  const oaRes = await sendReq('GET', '/api/openapi.json')
  assert.equal(oaRes.status, 200)
  const oa = await oaRes.json()
  assert.equal(oa.paths['/api/partners/kit'], undefined)
  assert.equal(oa.paths['/api/partners/apply'], undefined)
  assert.equal(oa.paths['/api/partners/applications'], undefined)
  assert.ok(oa['x-mcp'].tools.some((t) => t.name === 'get_smb_field_kit' && t.readOnly === true))

  // 2. /.well-known/mcp.json advertises get_smb_field_kit
  const mdRes = await sendReq('GET', '/.well-known/mcp.json')
  assert.equal(mdRes.status, 200)
  const md = await mdRes.json()
  const toolSpec = md.tools.find((t) => t.name === 'get_smb_field_kit')
  assert.ok(toolSpec)
  assert.deepEqual(toolSpec.inputSchema.properties.pack_id.enum, [
    'smb-order-intake',
    'smb-lead-response',
    'smb-invoicing',
    'smb-customer-followup',
    'smb-ops-desk',
  ])

  // 3. /mcp tools/list includes get_smb_field_kit
  const listRes = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_partners_user_002',
    body: { jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} },
  })
  assert.equal(listRes.status, 200)
  const listJson = await listRes.json()
  assert.ok(listJson.result.tools.some((t) => t.name === 'get_smb_field_kit'))

  // 4. /mcp tools/call get_smb_field_kit (full manifest)
  const fullCall = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_partners_user_002',
    body: { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'get_smb_field_kit', arguments: {} } },
  })
  assert.equal(fullCall.status, 200)
  const fullJson = await fullCall.json()
  assert.equal(fullJson.result.isError, false)
  assert.equal(fullJson.result.structuredContent.smb_packs.length, 5)
  assert.equal(fullJson.result.structuredContent.platform_integrations.shadowbroker.url, 'https://aithernet.aitherium.com/')
  assert.equal(fullJson.result.structuredContent.platform_integrations.awzeal_plane1.metrics.vad_latency_ms, 0.011)

  // 5. /mcp tools/call get_smb_field_kit filtered by pack_id
  const oneCall = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_partners_user_002',
    body: { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'get_smb_field_kit', arguments: { pack_id: 'smb-invoicing' } } },
  })
  assert.equal(oneCall.status, 200)
  const oneJson = await oneCall.json()
  assert.equal(oneJson.result.isError, false)
  assert.equal(oneJson.result.structuredContent.smb_packs.length, 1)
  assert.equal(oneJson.result.structuredContent.smb_packs[0].id, 'smb-invoicing')

  // 6. Unknown pack_id returns clean MCP tool error
  const badCall = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_partners_user_002',
    body: { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'get_smb_field_kit', arguments: { pack_id: 'smb-nonexistent' } } },
  })
  assert.equal(badCall.status, 200)
  const badJson = await badCall.json()
  assert.equal(badJson.result.isError, true)
})
