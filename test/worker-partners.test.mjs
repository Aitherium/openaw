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
  SITE_ADMIN_LOGINS: 'david',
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

test('GET /partners and /partners/ serve 200 HTML with security and cache headers', async () => {
  await seedFixture()

  const res = await sendReq('GET', '/partners')
  assert.equal(res.status, 200)
  assert.ok((res.headers.get('content-type') || '').includes('text/html'))
  assert.ok((res.headers.get('cache-control') || '').includes('public'))
  assert.ok(res.headers.get('content-security-policy'))
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  const html = await res.text()
  assert.ok(html.includes('Aither Field Partners'))

  const trailing = await sendReq('GET', '/partners/')
  assert.equal(trailing.status, 200)
  assert.ok((trailing.headers.get('content-type') || '').includes('text/html'))

  const headRes = await sendReq('HEAD', '/partners')
  assert.equal(headRes.status, 200)
  assert.equal(await headRes.text(), '')

  // Even without ASSETS binding, fallback still returns 200 HTML with security headers
  const noAssetsEnv = { ...BASE_ENV, ASSETS: undefined, NOINDEX: '1' }
  const fallbackRes = await sendReq('GET', '/partners', { env: noAssetsEnv })
  assert.equal(fallbackRes.status, 200)
  assert.equal(fallbackRes.headers.get('x-robots-tag'), 'noindex, nofollow')
  assert.ok((await fallbackRes.text()).includes('Aither Field Partners'))
})

test('GET /api/partners/kit returns full SMB Field Kit (5 packs), ShadowBroker, and awzeal Plane 1 metadata', async () => {
  const res = await sendReq('GET', '/api/partners/kit')
  assert.equal(res.status, 200)
  assert.ok((res.headers.get('cache-control') || '').includes('public'))

  const rawText = await res.text()
  assert.equal(/aether/i.test(rawText), false, 'Must strictly spell Aither, never Aether')

  const data = JSON.parse(rawText)
  assert.equal(data.ok, true)
  assert.equal(data.program.name, 'Aither Field Partners')
  assert.equal(data.program.economics.setup_and_retainer_keep_pct, 100)
  assert.equal(data.program.economics.aithershop_royalty_pct_min, 80)
  assert.equal(data.program.economics.aithershop_royalty_pct_max, 90)
  assert.equal(data.program.economics.customer_cloud_egress_bytes, 0)
  assert.ok(data.program.economics.geographic_cap.toLowerCase().includes('global'))
  assert.ok(data.program.guarantees.some((g) => g.id === 'decision_cards'))
  assert.ok(data.program.guarantees.some((g) => g.id === 'anb_receipts'))
  assert.ok(data.program.guarantees.some((g) => g.id === 'awwall'))

  // All 5 SMB Field Kit packs present with required fields
  const expectedPackIds = [
    'smb-order-intake',
    'smb-lead-response',
    'smb-invoicing',
    'smb-customer-followup',
    'smb-ops-desk',
  ]
  assert.equal(data.smb_packs.length, 5)
  assert.deepEqual(data.smb_packs.map((p) => p.id), expectedPackIds)
  for (const pack of data.smb_packs) {
    assert.ok(pack.title && pack.tagline, `pack ${pack.id} missing title/tagline`)
    assert.ok(pack.install_cmd.includes('git clone --depth 1 https://github.com/Aitherium/awpack.git'))
    assert.ok(pack.install_cmd.includes(`adk pack install ./awpack/packs/${pack.id}`))
    assert.ok(pack.install_cmd.includes(`adk pack enable ${pack.id}`))
    assert.ok(pack.notebook.startsWith(`awpack/packs/${pack.id}/notebooks/`) && pack.notebook.endsWith('.anb'))
    assert.ok(pack.decision_card_gate.length > 10)
    assert.ok(Array.isArray(pack.target_verticals) && pack.target_verticals.length >= 2)
    assert.equal(pack.cloud_egress_bytes, 0)
  }

  // Platform integrations: ShadowBroker + awzeal Plane 1
  const sb = data.platform_integrations.shadowbroker
  assert.equal(sb.url, `${ORIGIN}/grants#osint`)
  assert.equal(sb.external_console_status, 'maintenance')
  assert.ok(sb.title.includes('Obsidian Radial Command Console'))

  const az = data.platform_integrations.awzeal_plane1
  assert.equal(az.metrics.vad_latency_ms, 0.011)
  assert.ok(az.metrics.vad_label.includes('0.011 ms'))
  assert.ok(az.metrics.ear_qa.includes('Phoneme Ear QA'))
  assert.deepEqual(az.metrics.unified_engines, ['Kokoro', 'Chatterbox-Turbo', 'Whisper'])

  // Method check: POST /api/partners/kit -> 405
  assert.equal((await sendReq('POST', '/api/partners/kit', { body: {} })).status, 405)
})

test('POST /api/partners/apply validates payloads, rate-limits via RL_WRITE, persists to D1, and GET /api/partners/applications fails closed', async () => {
  // 1. Cross-origin browser request blocked (403)
  const crossRes = await sendReq('POST', '/api/partners/apply', {
    origin: 'https://evil.example',
    body: { name: 'Jane', email: 'jane@acme.test', company: 'Acme', region: 'US-TX', role: 'msp' },
  })
  assert.equal(crossRes.status, 403)

  // 2. Non-JSON content type rejected (415)
  const nonJson = await sendReq('POST', '/api/partners/apply', {
    contentType: 'text/plain',
    body: 'name=Jane',
  })
  assert.equal(nonJson.status, 415)

  // 3. Invalid payloads rejected with HTTP 400 and clear JSON error
  const badCases = [
    { label: 'missing required fields', payload: { name: 'A' } },
    { label: 'invalid email', payload: { name: 'Jane Doe', email: 'not-an-email', company: 'Acme IT', region: 'Austin, TX', role: 'msp' } },
    { label: 'invalid role', payload: { name: 'Jane Doe', email: 'jane@acme.example', company: 'Acme IT', region: 'Austin, TX', role: 'hacker' } },
    { label: 'missing company', payload: { name: 'Jane Doe', email: 'jane@acme.example', company: '   ', region: 'Austin, TX', role: 'consultant' } },
    { label: 'javascript website', payload: { name: 'Jane Doe', email: 'jane@acme.example', company: 'Acme IT', region: 'Austin, TX', role: 'agency', website: 'javascript:alert(1)' } },
    { label: 'negative monthly_clients', payload: { name: 'Jane Doe', email: 'jane@acme.example', company: 'Acme IT', region: 'Austin, TX', role: 'msp', monthly_clients: -3 } },
    { label: 'oversized notes', payload: { name: 'Jane Doe', email: 'jane@acme.example', company: 'Acme IT', region: 'Austin, TX', role: 'msp', notes: 'x'.repeat(2005) } },
  ]
  for (const tc of badCases) {
    const r = await sendReq('POST', '/api/partners/apply', { origin: ORIGIN, body: tc.payload })
    assert.equal(r.status, 400, `Expected 400 for ${tc.label}, got ${r.status}`)
    const err = await r.json()
    assert.ok(err.error && err.error.code === 'invalid' && typeof err.error.message === 'string', `Bad error JSON for ${tc.label}`)
  }

  // 4. Rate limit enforced via RL_WRITE (429)
  let rlKeySeen = null
  const throttledEnv = {
    ...BASE_ENV,
    RL_WRITE: {
      async limit({ key }) {
        rlKeySeen = key
        return { success: false }
      },
    },
  }
  const rlRes = await sendReq('POST', '/api/partners/apply', {
    env: throttledEnv,
    ip: '203.0.113.42',
    body: { name: 'Jane Doe', email: 'jane@acme.example', company: 'Acme IT', region: 'Austin, TX', role: 'msp' },
  })
  assert.equal(rlRes.status, 429)
  assert.equal(rlKeySeen, 'partner_apply:203.0.113.42')

  // 5. Valid submission (201) — browser same-origin with full fields
  const ok1 = await sendReq('POST', '/api/partners/apply', {
    origin: ORIGIN,
    ip: '198.51.100.7',
    body: {
      name: '  Elena Vance\x07 ',
      email: 'Elena@VanceMSP.example',
      company: 'Vance Managed Systems',
      region: 'Melbourne, AU',
      role: 'msp',
      monthly_clients: '15-30',
      verticals: ['Trades & Field Services', 'Dental Clinics', 'Dental Clinics'],
      notes: 'Deploying local-first invoice triage for 18 SMB clients.',
      website: 'https://vancemsp.example',
    },
  })
  assert.equal(ok1.status, 201)
  const d1 = await ok1.json()
  assert.equal(d1.ok, true)
  assert.ok(typeof d1.application_id === 'string' && d1.application_id.startsWith('pa_'))
  assert.equal(d1.status, 'received')
  assert.ok(Array.isArray(d1.next_steps) && d1.next_steps.length >= 3)
  // Must not leak other applicants' data
  assert.equal(d1.applications, undefined)

  // 6. Second valid submission (201) — curl/API style without Origin header, comma-separated verticals & integer monthly_clients
  const ok2 = await sendReq('POST', '/api/partners/apply', {
    body: {
      name: 'Marcus Sterling',
      email: 'marcus@sterlingops.example',
      company: 'Sterling Advisory',
      region: 'London, UK',
      role: 'consultant',
      monthly_clients: 8,
      verticals: 'Accounting, Logistics',
      notes: 'Interested in SMB Field Kit packs.',
    },
  })
  assert.equal(ok2.status, 201)
  const d2 = await ok2.json()
  assert.notEqual(d2.application_id, d1.application_id)

  // 7. Verify D1 persistence directly (and IP is hashed, never raw)
  const row1 = await db.prepare('SELECT * FROM partner_applications WHERE id = ?').bind(d1.application_id).first()
  assert.ok(row1)
  assert.equal(row1.name, 'Elena Vance')
  assert.equal(row1.email, 'elena@vancemsp.example')
  assert.equal(row1.role, 'msp')
  assert.deepEqual(JSON.parse(row1.verticals_json), ['Trades & Field Services', 'Dental Clinics'])
  assert.equal(row1.source_ip_hash, sha256('198.51.100.7'))
  assert.notEqual(row1.source_ip_hash, '198.51.100.7')

  // 8. GET /api/partners/applications fails closed when unauthenticated (401)
  const anonList = await sendReq('GET', '/api/partners/applications')
  assert.equal(anonList.status, 401)

  const badBearer = await sendReq('GET', '/api/partners/applications', { bearer: 'oaw_pat_invalid_token_999' })
  assert.equal(badBearer.status, 401)

  // 9. GET /api/partners/applications fails closed for non-admin user (403)
  const strangerCookie = await sendReq('GET', '/api/partners/applications', { cookie: 'sess_stranger' })
  assert.equal(strangerCookie.status, 403)

  const strangerBearer = await sendReq('GET', '/api/partners/applications', { bearer: 'oaw_pat_stranger_partners_user_002' })
  assert.equal(strangerBearer.status, 403)

  // 10. Banned admin is rejected (403)
  const bannedAdmin = await sendReq('GET', '/api/partners/applications', { cookie: 'sess_banned' })
  assert.equal(bannedAdmin.status, 403)

  // 11. Site admin via session cookie gets 200 with persisted applications and no-store cache header
  const adminCookieRes = await sendReq('GET', '/api/partners/applications', { cookie: 'sess_david' })
  assert.equal(adminCookieRes.status, 200)
  assert.equal(adminCookieRes.headers.get('cache-control'), 'no-store')
  const adminList = await adminCookieRes.json()
  assert.equal(adminList.ok, true)
  assert.equal(adminList.total, 2)
  assert.equal(adminList.applications.length, 2)
  const ids = new Set(adminList.applications.map((a) => a.id))
  assert.ok(ids.has(d1.application_id) && ids.has(d2.application_id))
  // Never expose source_ip_hash in listing
  for (const app of adminList.applications) {
    assert.equal(app.source_ip_hash, undefined)
  }

  // 12. Site admin via Bearer PAT + SITE_ADMIN_LOGINS env override also work
  const adminBearerRes = await sendReq('GET', '/api/partners/applications?status=received&limit=1', {
    bearer: 'oaw_pat_david_partners_admin_00001',
  })
  assert.equal(adminBearerRes.status, 200)
  const bearerData = await adminBearerRes.json()
  assert.equal(bearerData.total, 2)
  assert.equal(bearerData.applications.length, 1)

  const extraAdminEnv = { ...BASE_ENV, SITE_ADMIN_LOGINS: 'opslead' }
  const extraAdminRes = await sendReq('GET', '/api/partners/applications', { env: extraAdminEnv, cookie: 'sess_ops' })
  assert.equal(extraAdminRes.status, 200)

  // 13. Method checks (405)
  assert.equal((await sendReq('GET', '/api/partners/apply')).status, 405)
  assert.equal((await sendReq('POST', '/api/partners/applications', { body: {} })).status, 405)
})

test('OpenAPI, .well-known/mcp.json, and /mcp get_smb_field_kit tool return expected schemas and results', async () => {
  // 1. OpenAPI 3.1 documents partner endpoints and get_smb_field_kit MCP tool
  const oaRes = await sendReq('GET', '/api/openapi.json')
  assert.equal(oaRes.status, 200)
  const oa = await oaRes.json()
  assert.ok(oa.paths['/api/partners/kit'] && oa.paths['/api/partners/kit'].get)
  assert.ok(oa.paths['/api/partners/apply'] && oa.paths['/api/partners/apply'].post)
  assert.ok(oa.paths['/api/partners/applications'] && oa.paths['/api/partners/applications'].get)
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
  assert.equal(fullJson.result.structuredContent.platform_integrations.shadowbroker.url, `${ORIGIN}/grants#osint`)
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
