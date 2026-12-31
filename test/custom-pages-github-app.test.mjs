// node --test cloudflare/openaw-app/test/custom-pages-github-app.test.mjs
// Real-SQLite D1 tests for per-Space GitHub App installation token & PAT lookup
// in openAW custom pages (fetchGitHubRepoHtml + PUT /api/projects/:slug/github/token).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, createVerify, generateKeyPairSync } from 'node:crypto'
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
  return {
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
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const db = createSqliteD1()
const originalFetch = globalThis.fetch

after(() => {
  globalThis.fetch = originalFetch
  db.close()
})

const { publicKey: RSA_PUB_PEM, privateKey: RSA_PRIV_PKCS8_PEM } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})
const { publicKey: RSA_PUB_PKCS1_PEM, privateKey: RSA_PRIV_PKCS1_PEM } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
})

const BASE_ENV = {
  APP_ORIGIN: ORIGIN,
  API_ORIGIN: 'https://api.aitherium.com',
  MIN_GITHUB_ACCOUNT_DAYS: '7',
  DB: db,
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
  const old = '2024-01-01T00:00:00.000Z'
  const future = '2029-01-01T00:00:00.000Z'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_owner', 301, 'alice-owner', 'Alice Owner', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_member', 302, 'bob-member', 'Bob Member', old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_owner'), 'u_owner', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_member'), 'u_member', future),
    db.prepare("INSERT INTO projects (id, slug, name, description, repo_full_name, is_hub, visibility, join_policy, position) VALUES ('prj_priv','private-lab','Private Lab','Private repo space','acme/private-pages',0,'public','open',1)"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_priv','u_owner','owner')"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_priv','u_member','member')"),
  ])
}

function apiReq(method, path, { cookie, body, env = BASE_ENV } = {}) {
  const headers = { origin: ORIGIN, 'x-openaw-csrf': '1' }
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  return worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }), env, CTX)
}

function verifyRs256Jwt(jwt, pubPem, expectedIss) {
  const parts = jwt.split('.')
  assert.equal(parts.length, 3, 'JWT must have 3 dot-separated parts')
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
  assert.equal(header.alg, 'RS256')
  assert.equal(header.typ, 'JWT')
  assert.equal(payload.iss, expectedIss)
  assert.ok(payload.exp > payload.iat)
  const verifier = createVerify('RSA-SHA256')
  verifier.update(`${parts[0]}.${parts[1]}`)
  verifier.end()
  assert.equal(verifier.verify(pubPem, Buffer.from(parts[2], 'base64url')), true, 'JWT RS256 signature must verify')
}

test('fallback to env.GITHUB_TOKEN when Space has no per-Space integration configured', async () => {
  await ensureSeeded()
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} })
    return new Response('<h1>Fallback Token Page</h1>', { status: 200 })
  }

  const env = { ...BASE_ENV, GITHUB_TOKEN: 'ghp_global_fallback_tok_999' }
  const res = await apiReq('POST', '/api/projects/private-lab/custom-pages', {
    cookie: 'sess_owner',
    env,
    body: {
      title: 'Fallback Page',
      page_slug: 'fallback-page',
      mode: 'github_repo',
      repo: 'acme/private-pages',
      file_path: 'docs/index.html',
      ref: 'main',
    },
  })
  assert.equal(res.status, 201)
  const data = await res.json()
  assert.equal(data.page.html_body, '<h1>Fallback Token Page</h1>')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].headers.Authorization, 'Bearer ghp_global_fallback_tok_999')
})

test('Space-scoped PAT in project_integrations overrides global GITHUB_TOKEN', async () => {
  await ensureSeeded()
  // Non-owner cannot set token -> 403
  const denyRes = await apiReq('PUT', '/api/projects/private-lab/github/token', {
    cookie: 'sess_member',
    body: { github_token: 'github_pat_space_secret_123456' },
  })
  assert.equal(denyRes.status, 403)

  const setRes = await apiReq('PUT', '/api/projects/private-lab/github/token', {
    cookie: 'sess_owner',
    body: { github_token: 'github_pat_space_secret_123456' },
  })
  assert.equal(setRes.status, 200)
  const setData = await setRes.json()
  assert.equal(setData.integration.has_github_token, true)
  assert.equal(setData.integration.has_github_installation, false)

  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} })
    return new Response('<h1>Space PAT Page</h1>', { status: 200 })
  }

  const env = { ...BASE_ENV, GITHUB_TOKEN: 'ghp_global_fallback_tok_999' }
  const res = await apiReq('POST', '/api/projects/private-lab/custom-pages', {
    cookie: 'sess_owner',
    env,
    body: {
      title: 'PAT Page',
      page_slug: 'pat-page',
      mode: 'github_repo',
      file_path: 'portal.html',
      ref: 'main',
    },
  })
  assert.equal(res.status, 201)
  const data = await res.json()
  assert.equal(data.page.html_body, '<h1>Space PAT Page</h1>')
  assert.equal(data.page.external_url, 'gh:acme/private-pages@main:portal.html')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].headers.Authorization, 'Bearer github_pat_space_secret_123456')
})

test('Space-scoped github_installation_id mints GitHub App installation token on create and sync (PKCS#8 + PKCS#1)', async () => {
  await ensureSeeded()
  // Reject invalid installation ID
  const badRes = await apiReq('PUT', '/api/projects/private-lab/github/token', {
    cookie: 'sess_owner',
    body: { github_installation_id: 'not-a-number' },
  })
  assert.equal(badRes.status, 400)

  // Save valid Space github_installation_id
  const saveRes = await apiReq('PUT', '/api/projects/private-lab/github/token', {
    cookie: 'sess_owner',
    body: { github_installation_id: '55123456' },
  })
  assert.equal(saveRes.status, 200)
  const saveData = await saveRes.json()
  assert.equal(saveData.integration.has_github_installation, true)
  assert.equal(saveData.integration.github_installation_id, '55123456')

  // 1) Create page using PKCS#8 GITHUB_APP_PRIVATE_KEY
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    calls.push({ url: u, method: init.method || 'GET', headers: init.headers || {} })
    if (u === 'https://api.github.com/app/installations/55123456/access_tokens') {
      assert.equal(init.method, 'POST')
      const auth = String(init.headers.Authorization || '')
      assert.ok(auth.startsWith('Bearer '))
      verifyRs256Jwt(auth.slice(7), RSA_PUB_PEM, '987654')
      return new Response(JSON.stringify({ token: 'ghs_minted_install_tok_v1' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (u.startsWith('https://api.github.com/repos/acme/private-pages/contents/')) {
      assert.equal(init.headers.Authorization, 'Bearer ghs_minted_install_tok_v1')
      return new Response('<h1>App Installation Page v1</h1>', { status: 200 })
    }
    throw new Error(`Unexpected fetch URL: ${u}`)
  }

  const appEnvPkcs8 = {
    ...BASE_ENV,
    GITHUB_APP_ID: '987654',
    GITHUB_APP_PRIVATE_KEY: RSA_PRIV_PKCS8_PEM,
    GITHUB_TOKEN: 'ghp_should_not_be_used',
  }
  const createRes = await apiReq('POST', '/api/projects/private-lab/custom-pages', {
    cookie: 'sess_owner',
    env: appEnvPkcs8,
    body: {
      title: 'Private App Page',
      page_slug: 'app-page',
      mode: 'github_repo',
      repo: 'acme/private-pages',
      file_path: 'app/index.html',
      ref: 'release',
    },
  })
  assert.equal(createRes.status, 201)
  const createData = await createRes.json()
  assert.equal(createData.page.html_body, '<h1>App Installation Page v1</h1>')
  assert.equal(calls.length, 2)

  // 2) Sync page using PKCS#1 RSA PRIVATE KEY PEM format (GitHub App default download format)
  const syncCalls = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    syncCalls.push({ url: u, method: init.method || 'GET', headers: init.headers || {} })
    if (u === 'https://api.github.com/app/installations/55123456/access_tokens') {
      const auth = String(init.headers.Authorization || '')
      verifyRs256Jwt(auth.slice(7), RSA_PUB_PKCS1_PEM, '987654')
      return new Response(JSON.stringify({ token: 'ghs_minted_install_tok_v2' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (u.startsWith('https://api.github.com/repos/acme/private-pages/contents/')) {
      assert.equal(init.headers.Authorization, 'Bearer ghs_minted_install_tok_v2')
      return new Response('<h1>App Installation Page v2</h1>', { status: 200 })
    }
    throw new Error(`Unexpected fetch URL: ${u}`)
  }

  const appEnvPkcs1 = {
    ...BASE_ENV,
    GITHUB_APP_ID: '987654',
    GITHUB_APP_PRIVATE_KEY: RSA_PRIV_PKCS1_PEM,
  }
  const syncRes = await apiReq('POST', '/api/projects/private-lab/custom-pages/app-page/sync', {
    cookie: 'sess_owner',
    env: appEnvPkcs1,
  })
  assert.equal(syncRes.status, 200)
  const syncData = await syncRes.json()
  assert.equal(syncData.page_slug, 'app-page')
  assert.equal(syncData.bytes, '<h1>App Installation Page v2</h1>'.length)
  assert.equal(syncCalls.length, 2)

  // Clean up integration via DELETE and verify status resets
  const delRes = await apiReq('DELETE', '/api/projects/private-lab/github/token', {
    cookie: 'sess_owner',
  })
  assert.equal(delRes.status, 200)
  const delData = await delRes.json()
  assert.equal(delData.integration.has_github_token, false)
  assert.equal(delData.integration.has_github_installation, false)
  assert.equal(delData.integration.github_installation_id, null)
})
