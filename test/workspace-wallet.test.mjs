// node --test cloudflare/openaw-app/test/workspace-wallet.test.mjs
// Exercises /wallet, /api/wallet/client.js, /api/wallet, /api/wallet/ledger,
// OpenAPI discovery, and MCP openaw_wallet_status against REAL SQLite (same engine as Cloudflare D1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'
import { normalizeSmartWallet } from '../src/workspace-wallet.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(HERE, '..', 'public')
const ORIGIN = 'https://openaw-preview.aitherium.com'
const GATEWAY = 'https://gateway.aitherium.com'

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
    prepare(sql) {
      let bound = []
      const stmt = {
        bind(...args) {
          bound = args.map((v) => (v === undefined ? null : v))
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

function sha256(s) {
  return createHash('sha256').update(s).digest('hex')
}

test('Wallet non-commercial cutoff: /wallet redirects 301, /api/wallet* returns 410 Gone, zero wallet MCP tools & UI links', async () => {
  const db = makeSqliteD1()
  after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const ghPat = 'oaw_pat_github_user_token_0123456789abcdef'
  await db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)')
    .bind('usr_gh', 424242, 'octobuilder', 'Octo Builder').run()
  await db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
    .bind('tok_gh', 'usr_gh', 'pat', sha256(ghPat), 'read write', '2099-01-01T00:00:00.000Z').run()

  const env = { DB: db, APP_ORIGIN: ORIGIN }
  const ctx = { waitUntil() {} }

  // 1. GET & HEAD /wallet, /wallet/, /wallet.html redirect 301 to https://aionyn.com/
  for (const p of ['/wallet', '/wallet/', '/wallet.html']) {
    const r = await worker.fetch(new Request(`${ORIGIN}${p}`), env, ctx)
    assert.equal(r.status, 301, `${p} must redirect 301`)
    assert.equal(r.headers.get('location'), 'https://aionyn.com/')
  }
  const headRes = await worker.fetch(new Request(`${ORIGIN}/wallet`, { method: 'HEAD' }), env, ctx)
  assert.equal(headRes.status, 301)
  assert.equal(headRes.headers.get('location'), 'https://aionyn.com/')

  // 2. /api/wallet, /api/wallet/ledger, /api/wallet/client.js return 410 Gone with code moved_to_aitherium
  for (const p of ['/api/wallet', '/api/wallet/ledger', '/api/wallet/client.js']) {
    const r = await worker.fetch(new Request(`${ORIGIN}${p}`, {
      headers: { authorization: `Bearer ${ghPat}` }
    }), env, ctx)
    assert.equal(r.status, 410, `${p} must return 410 Gone`)
    const j = await r.json()
    assert.equal(j.ok, false)
    assert.equal(j.error.code, 'moved_to_aitherium')
    assert.equal(j.error.moved_to, 'https://aionyn.com/')
  }

  // 3. Guardrail helper remains intact
  assert.equal(normalizeSmartWallet({
    provider: 'lazorkit_v1',
    cluster: 'devnet',
    wallet_pda: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    vault_pda: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
  }), null)

  // 4. OpenAPI and MCP tools exclude all wallet paths & tools
  const oa = await (await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), env, ctx)).json()
  for (const k of Object.keys(oa.paths || {})) {
    assert.equal(k.startsWith('/api/wallet'), false, `OpenAPI must not include ${k}`)
  }

  const mcpListRes = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ghPat}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
  }), env, ctx)
  assert.equal(mcpListRes.status, 200)
  const mcpList = await mcpListRes.json()
  assert.equal(mcpList.result.tools.some((t) => t.name.includes('wallet')), false, 'MCP tools/list must have zero wallet tools')

  // 5. Public UI surfaces have zero /wallet links
  const indexHtml = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8')
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  assert.equal(indexHtml.includes('href="/wallet"'), false, 'public/index.html must not link to /wallet')
  assert.equal(appJs.includes('href="/wallet"'), false, 'public/app.js must not link to /wallet')
})
