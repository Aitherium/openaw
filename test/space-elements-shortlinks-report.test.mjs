// node --test cloudflare/openaw-app/test/space-elements-shortlinks-report.test.mjs
// Real-SQLite D1 regression tests for:
// - /api/projects/:slug/elements CRUD & non-owner 403
// - /api/projects/:slug/custom-pages CRUD & non-owner 403
// - /api/me/shortlinks reserved-slug rejection, attribution, & A30LINK_DB sync
// - POST /api/report-link auto-quarantine at 3 distinct reports + /api/shortlinks/:slug/trust
// - https://a30.report/ and https://www.a30.report/ HTML abuse-report portal rendering
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
import worker from '../src/worker.js'

const ORIGIN = 'https://www.openaw.org'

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

const A30LINK_SCHEMA_SQL = `
CREATE TABLE links (
  slug TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  kind TEXT DEFAULT 'url',
  spec TEXT DEFAULT '{}'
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
const a30linkDb = createSqliteD1()
after(() => {
  db.close()
  a30linkDb.close()
})

const ENV = {
  APP_ORIGIN: ORIGIN,
  API_ORIGIN: 'https://api.aitherium.com',
  MIN_GITHUB_ACCOUNT_DAYS: '7',
  DB: db,
  A30LINK_DB: a30linkDb,
  RL_WRITE: { async limit() { return { success: true } } },
  RL_AUTH: { async limit() { return { success: true } } },
  RL_MCP: { async limit() { return { success: true } } },
}
const CTX = { waitUntil() {} }

let seeded = false
async function ensureSeeded() {
  if (seeded) return
  seeded = true
  await db.exec(SCHEMA_SQL)
  await a30linkDb.exec(A30LINK_SCHEMA_SQL)
  const old = '2024-01-01T00:00:00.000Z'
  const future = '2029-01-01T00:00:00.000Z'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_owner', 201, 'alice-owner', 'Alice Owner', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_member', 202, 'bob-member', 'Bob Member', old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_owner'), 'u_owner', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_member'), 'u_member', future),
    db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_lab','quantum-lab','Quantum Lab','Public research space',0,'public','open',1)"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_lab','u_owner','owner')"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_lab','u_member','member')"),
  ])
}

function apiReq(method, path, { cookie, body, headers: extra = {}, origin = ORIGIN } = {}) {
  const headers = { origin, 'x-openaw-csrf': '1', ...extra }
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  return worker.fetch(new Request(`${origin}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }), ENV, CTX)
}

test('owner CRUD on /api/projects/:slug/elements and non-owner 403 enforcement', async () => {
  await ensureSeeded()

  // Non-owner cannot create elements -> 403
  const forbiddenCreate = await apiReq('POST', '/api/projects/quantum-lab/elements', {
    cookie: 'sess_member',
    body: { symbol: 'Qz', name: 'Qubit Zero', group_name: 'Core' },
  })
  assert.equal(forbiddenCreate.status, 403)

  // Owner creates element -> 201
  const createRes = await apiReq('POST', '/api/projects/quantum-lab/elements', {
    cookie: 'sess_owner',
    body: {
      symbol: 'Aw',
      name: 'Aitherium Core',
      group_name: 'Runtime',
      badge: 'v1.0',
      summary: 'Sovereign agent runtime brick',
      install_cmd: 'awpack install aither-core',
      url: 'https://www.openaw.org/s/quantum-lab',
      color: '#38bdf8',
      atomic_num: 14,
    },
  })
  assert.equal(createRes.status, 201)
  const created = await createRes.json()
  assert.equal(created.ok, true)
  assert.equal(created.element.symbol, 'Aw')
  assert.equal(created.element.atomic_num, 14)
  assert.equal(created.element.created_by, 'alice-owner')
  const elId = created.element.id
  assert.match(elId, /^el_/)

  // Public/member GET lists the created element; can_edit reflects role
  const memberGet = await apiReq('GET', '/api/projects/quantum-lab/elements', { cookie: 'sess_member' })
  assert.equal(memberGet.status, 200)
  const memberData = await memberGet.json()
  assert.equal(memberData.can_edit, false)
  assert.equal(memberData.elements.length, 1)
  assert.equal(memberData.elements[0].id, elId)

  const ownerGet = await apiReq('GET', '/api/projects/quantum-lab/elements', { cookie: 'sess_owner' })
  assert.equal(ownerGet.status, 200)
  const ownerData = await ownerGet.json()
  assert.equal(ownerData.can_edit, true)

  // Non-owner cannot delete element -> 403
  const forbiddenDel = await apiReq('DELETE', `/api/projects/quantum-lab/elements/${elId}`, {
    cookie: 'sess_member',
  })
  assert.equal(forbiddenDel.status, 403)

  // Owner deletes element -> 200
  const delRes = await apiReq('DELETE', `/api/projects/quantum-lab/elements/${elId}`, {
    cookie: 'sess_owner',
  })
  assert.equal(delRes.status, 200)
  const delJson = await delRes.json()
  assert.equal(delJson.ok, true)
  assert.equal(delJson.deleted, elId)

  // Confirm deleted
  const afterDel = await (await apiReq('GET', '/api/projects/quantum-lab/elements')).json()
  assert.equal(afterDel.elements.length, 0)
})

test('owner CRUD on /api/projects/:slug/custom-pages and non-owner 403 enforcement', async () => {
  await ensureSeeded()

  // Non-owner cannot create custom page -> 403
  const forbiddenPage = await apiReq('POST', '/api/projects/quantum-lab/custom-pages', {
    cookie: 'sess_member',
    body: { title: 'Unauthorized Page', mode: 'html', html_body: '<h1>Nope</h1>' },
  })
  assert.equal(forbiddenPage.status, 403)

  // Owner creates HTML custom page -> 201
  const createHtml = await apiReq('POST', '/api/projects/quantum-lab/custom-pages', {
    cookie: 'sess_owner',
    body: {
      title: 'Architecture Spec',
      page_slug: 'arch-spec',
      icon: '⚡',
      mode: 'html',
      html_body: '<section><h2>Quantum Mesh</h2></section>',
    },
  })
  assert.equal(createHtml.status, 201)
  const created = await createHtml.json()
  assert.equal(created.ok, true)
  assert.equal(created.page.page_slug, 'arch-spec')
  assert.equal(created.page.mode, 'html')

  // Owner updates same page_slug via upsert (url mode) -> 201
  const updateUrl = await apiReq('POST', '/api/projects/quantum-lab/custom-pages', {
    cookie: 'sess_owner',
    body: {
      title: 'Architecture Spec v2',
      page_slug: 'arch-spec',
      icon: '📐',
      mode: 'url',
      external_url: 'https://docs.openaw.org/quantum-lab',
    },
  })
  assert.equal(updateUrl.status, 201)

  // GET returns updated page and role-aware can_edit
  const listRes = await apiReq('GET', '/api/projects/quantum-lab/custom-pages', { cookie: 'sess_member' })
  assert.equal(listRes.status, 200)
  const listData = await listRes.json()
  assert.equal(listData.can_edit, false)
  assert.equal(listData.pages.length, 1)
  assert.equal(listData.pages[0].title, 'Architecture Spec v2')
  assert.equal(listData.pages[0].mode, 'url')
  assert.equal(listData.pages[0].external_url, 'https://docs.openaw.org/quantum-lab')
})

test('/api/me/shortlinks rejects reserved slugs, records attribution, and syncs to A30LINK_DB', async () => {
  await ensureSeeded()

  const origFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const s = String(url)
    if (s.includes('index.aitherium.com/api/trust/check')) {
      return new Response(JSON.stringify({ ok: true, verdict: 'ok', score: 98 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return origFetch(url)
  }

  try {
    // Reserved slug rejected with 400
    for (const reserved of ['admin', 'api', 'openaw', 'aitherium']) {
      const badRes = await apiReq('POST', '/api/me/shortlinks', {
        cookie: 'sess_owner',
        body: { slug: reserved, target_url: 'https://www.openaw.org/s/quantum-lab' },
      })
      assert.equal(badRes.status, 400, `Expected reserved slug "${reserved}" to be rejected`)
    }

    // Valid slug succeeds with attribution and syncs to A30LINK_DB
    const okRes = await apiReq('POST', '/api/me/shortlinks', {
      cookie: 'sess_owner',
      body: {
        slug: 'qlab-demo',
        space_slug: 'quantum-lab',
        target_url: 'https://www.openaw.org/s/quantum-lab',
      },
    })
    assert.equal(okRes.status, 201)
    const created = await okRes.json()
    assert.equal(created.ok, true)
    assert.equal(created.shortlink.slug, 'qlab-demo')
    assert.equal(created.shortlink.short_url, 'https://a30.link/qlab-demo')
    assert.equal(created.shortlink.owner_login, 'alice-owner')
    assert.equal(created.shortlink.space_slug, 'quantum-lab')
    assert.equal(created.shortlink.space_url, 'https://www.openaw.org/s/quantum-lab')
    assert.equal(created.shortlink.live_on_a30link, true)

    // Verify A30LINK_DB row and attribution spec
    const linkRow = await a30linkDb.prepare('SELECT slug, url, spec FROM links WHERE slug = ?').bind('qlab-demo').first()
    assert.ok(linkRow)
    assert.equal(linkRow.url, 'https://www.openaw.org/s/quantum-lab')
    const spec = JSON.parse(linkRow.spec)
    assert.equal(spec.owner_login, 'alice-owner')
    assert.equal(spec.space_slug, 'quantum-lab')
    assert.equal(spec.report_url, 'https://a30.report/?slug=qlab-demo')

    // Another member cannot hijack the same slug -> 409
    const hijackRes = await apiReq('POST', '/api/me/shortlinks', {
      cookie: 'sess_member',
      body: { slug: 'qlab-demo', target_url: 'https://example.com/evil' },
    })
    assert.equal(hijackRes.status, 409)

    // GET /api/me/shortlinks lists owner's shortlink with attribution
    const listRes = await apiReq('GET', '/api/me/shortlinks', { cookie: 'sess_owner' })
    assert.equal(listRes.status, 200)
    const listJson = await listRes.json()
    assert.equal(listJson.shortlinks.length, 1)
    assert.equal(listJson.shortlinks[0].owner_login, 'alice-owner')

    // GET /api/shortlinks/:slug/trust returns attribution and report_url
    const trustRes = await apiReq('GET', '/api/shortlinks/qlab-demo/trust')
    assert.equal(trustRes.status, 200)
    const trustJson = await trustRes.json()
    assert.equal(trustJson.found, true)
    assert.equal(trustJson.quarantined, false)
    assert.equal(trustJson.report_count, 0)
    assert.equal(trustJson.report_url, 'https://a30.report/?slug=qlab-demo')
    assert.equal(trustJson.attribution.owner_login, 'alice-owner')
  } finally {
    globalThis.fetch = origFetch
  }
})

test('POST /api/report-link auto-quarantines shortlink at 3 distinct reporter hashes', async () => {
  await ensureSeeded()

  // Seed a target shortlink in A30LINK_DB
  await a30linkDb.prepare(
    "INSERT OR REPLACE INTO links (slug, url, note, created_at, updated_at, kind, spec) VALUES (?, ?, ?, ?, ?, 'url', '{}')"
  ).bind('phish-test', 'https://evil.example/login', 'test', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z').run()

  // Helper: anonymous report from a30.report origin with distinct IP
  const submitReport = (ip, reason, details) => worker.fetch(new Request('https://a30.report/api/report-link', {
    method: 'POST',
    headers: {
      origin: 'https://a30.report',
      'content-type': 'application/json',
      'cf-connecting-ip': ip,
    },
    body: JSON.stringify({ slug: 'phish-test', reason, details }),
  }), ENV, CTX)

  // Report #1 (IP A) -> not quarantined
  const r1 = await submitReport('198.51.100.1', 'phishing', 'Fake login prompt')
  assert.equal(r1.status, 201)
  const j1 = await r1.json()
  assert.equal(j1.ok, true)
  assert.match(j1.report_id, /^rpt_/)
  assert.equal(j1.quarantined, false)
  assert.equal(j1.report_portal, 'https://a30.report')
  assert.equal(j1.trust_portal, 'https://index.aitherium.com')

  // Duplicate report from same IP A -> still 1 distinct reporter, not quarantined
  const r1Dup = await submitReport('198.51.100.1', 'phishing', 'Duplicate from same IP')
  assert.equal(r1Dup.status, 201)
  assert.equal((await r1Dup.json()).quarantined, false)

  // Report #2 (IP B) -> 2 distinct reporters, still not quarantined
  const r2 = await submitReport('198.51.100.2', 'scam', 'Second independent report')
  assert.equal(r2.status, 201)
  assert.equal((await r2.json()).quarantined, false)
  assert.ok(await a30linkDb.prepare('SELECT slug FROM links WHERE slug = ?').bind('phish-test').first())

  // Report #3 (IP C) -> 3 distinct reporters -> AUTO-QUARANTINED & removed from A30LINK_DB
  const r3 = await submitReport('198.51.100.3', 'malware', 'Third independent report')
  assert.equal(r3.status, 201)
  const j3 = await r3.json()
  assert.equal(j3.ok, true)
  assert.equal(j3.quarantined, true)

  const afterQuarantine = await a30linkDb.prepare('SELECT slug FROM links WHERE slug = ?').bind('phish-test').first()
  assert.equal(afterQuarantine, null, 'Quarantined shortlink should be deleted from A30LINK_DB')

  // Trust endpoint reflects quarantined = true and report_count = 3
  const trustRes = await worker.fetch(new Request('https://a30.report/api/shortlinks/phish-test/trust'), ENV, CTX)
  assert.equal(trustRes.status, 200)
  const trust = await trustRes.json()
  assert.equal(trust.report_count, 3)
  assert.equal(trust.quarantined, true)
})

test('a30.report and www.a30.report render Obsidian HTML abuse-report portal with prefilled ?slug= and XSS safety', async () => {
  await ensureSeeded()

  for (const host of ['a30.report', 'www.a30.report']) {
    const res = await worker.fetch(new Request(`https://${host}/?slug=suspicious-link-42`), ENV, CTX)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /text\/html/i)
    const csp = res.headers.get('content-security-policy') || ''
    assert.match(csp, /script-src 'self' 'nonce-[0-9a-f]{32}'/)

    const htmlBody = await res.text()
    assert.match(htmlBody, /a30\.report/)
    assert.match(htmlBody, /value="suspicious-link-42"/)
    assert.match(htmlBody, /\/api\/report-link/)
    assert.match(htmlBody, /https:\/\/index\.aitherium\.com/)
    assert.match(htmlBody, /Report ID:/)
    assert.match(htmlBody, /QUARANTINED/)
  }

  // Reflected XSS attempt in ?slug= and ?url= is sanitized/escaped
  const xssRes = await worker.fetch(
    new Request('https://a30.report/?slug=%22%3E%3Cscript%3Ealert(1)%3C/script%3E&url=%22%3E%3Cimg%20src=x%20onerror=alert(1)%3E'),
    ENV,
    CTX
  )
  assert.equal(xssRes.status, 200)
  const xssHtml = await xssRes.text()
  assert.doesNotMatch(xssHtml, /<script>alert\(1\)<\/script>/i)
  assert.doesNotMatch(xssHtml, /<img src=x onerror=alert\(1\)>/i)
})
