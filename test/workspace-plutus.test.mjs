// node --test cloudflare/openaw-app/test/workspace-plutus.test.mjs
// Exercises /plutus, /api/plutus/*, Lane B isolated *.a30.run tenant creation,
// 1-use collaborator invite/claim isolation, PEM secret rejection, anonymized telemetry,
// OpenAPI, and MCP tools against REAL SQLite (same engine as Cloudflare D1).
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

test('Plutus non-commercial cutoff: /plutus & tenant host redirect 301, /api/plutus/* returns 410 Gone, zero Plutus MCP tools & OpenAPI paths', async () => {
  const db = makeSqliteD1()
  after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const ownerTok = 'oaw_pat_owner_plutus_test_123456'
  await seedUser(db, 'usr_owner', 'owner', ownerTok)

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    AITHER_BOT_BASE_DOMAIN: 'a30.run',
    __PLUTUS_FETCH: async () => {
      throw new Error('openaw.org must NEVER proxy Plutus upstream')
    }
  }
  const ctx = { waitUntil() {} }

  // 1. /plutus and /plutus.html redirect 301 to https://plutus.aitherium.com/
  for (const p of ['/plutus', '/plutus/', '/plutus.html']) {
    const r = await worker.fetch(new Request(`${ORIGIN}${p}`), env, ctx)
    assert.equal(r.status, 301, `${p} must return 301`)
    assert.equal(r.headers.get('location'), 'https://plutus.aitherium.com/')
  }

  // 2. plutus-<slug>.* host NEVER proxies upstream; returns 301 to https://plutus.aitherium.com/
  const proxyRes = await worker.fetch(new Request('https://plutus-prime-desk.a30.run/'), env, ctx)
  assert.equal(proxyRes.status, 301)
  assert.equal(proxyRes.headers.get('location'), 'https://plutus.aitherium.com/')

  // 3. /api/plutus/* returns 410 Gone with code: moved_to_aitherium
  for (const [method, p] of [['GET', '/api/plutus/manifest'], ['GET', '/api/plutus/workspaces'], ['POST', '/api/plutus/workspaces'], ['GET', '/api/plutus/leaderboard']]) {
    const r = await worker.fetch(new Request(`${ORIGIN}${p}`, {
      method,
      headers: { authorization: `Bearer ${ownerTok}`, 'content-type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined
    }), env, ctx)
    assert.equal(r.status, 410, `${method} ${p} must return 410 Gone`)
    const j = await r.json()
    assert.equal(j.ok, false)
    assert.equal(j.error.code, 'moved_to_aitherium')
    assert.equal(j.error.moved_to, 'https://plutus.aitherium.com/')
  }

  // 4. OpenAPI and MCP tools exclude all Plutus paths & tools
  const oa = await (await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), env, ctx)).json()
  for (const k of Object.keys(oa.paths || {})) {
    assert.equal(k.startsWith('/api/plutus'), false, `OpenAPI must not include ${k}`)
  }
  const mcpRes = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ownerTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
  }), env, ctx)
  assert.equal(mcpRes.status, 200)
  const mcpJson = await mcpRes.json()
  const toolNames = (mcpJson.result?.tools || []).map((t) => t.name)
  assert.equal(toolNames.some((n) => n.startsWith('plutus_')), false, 'MCP tools/list must have zero plutus_* tools')
})
