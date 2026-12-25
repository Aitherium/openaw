import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const MIGRATIONS_DIR = join(__dirname, '..', 'migrations')

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
conn.execute("PRAGMA foreign_keys = ON;")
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
            out = {"ok": False, "error": "bad op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`

function makeFreshSqliteD1() {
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
        _sql: sql,
        _bound: () => bound,
        bind(...args) {
          bound = args
          return stmt
        },
        async first() {
          return (await call({ op: 'query', mode: 'first', sql, args: bound })).result
        },
        async all() {
          return { results: (await call({ op: 'query', mode: 'all', sql, args: bound })).results }
        },
        async run() {
          return { success: true, meta: { changes: (await call({ op: 'query', mode: 'run', sql, args: bound })).changes } }
        },
      }
      return stmt
    },
    async batch(stmts) {
      return (await call({
        op: 'batch',
        stmts: stmts.map((s) => ({ sql: s._sql, args: s._bound() })),
      })).results
    },
    close() {
      child.kill()
    },
  }
}

const db = makeFreshSqliteD1()
after(() => db.close())

const CUSTOM_ORIGIN = 'https://community.example.org'
const CTX = { waitUntil() {} }

test('OAW-03: blank SQLite DB boots cleanly solely from migrations/*.sql (idempotently) and serves health, config, me, projects, blogs & llms.txt', async () => {
  const migrationFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
  assert.ok(migrationFiles.length >= 2, `expected >= 2 migration files, got ${migrationFiles.join(', ')}`)
  assert.equal(migrationFiles[0], '0001_init.sql')

  // Apply all migrations from scratch
  for (const file of migrationFiles) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    assert.equal(/\bALTER\s+TABLE\b/i.test(sql), false, `${file} must not contain non-idempotent ALTER TABLE statements`)
    await db.exec(sql)
  }

  // Verify idempotency: re-applying all migrations must succeed cleanly
  for (const file of migrationFiles) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    await db.exec(sql)
  }

  const baseEnv = {
    DB: db,
    APP_ORIGIN: CUSTOM_ORIGIN,
    APP_VERSION: 'test-selfhost-1',
    SITE_ADMIN_LOGINS: 'alice',
  }

  // 1. GET & HEAD /api/health
  const healthGet = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/health`), baseEnv, CTX)
  assert.equal(healthGet.status, 200)
  const healthJson = await healthGet.json()
  assert.equal(healthJson.ok, true)
  assert.equal(healthJson.status, 'ok')
  assert.equal(healthJson.db, 'ok')
  assert.equal(healthJson.service, 'openaw')
  assert.equal(healthJson.version, 'test-selfhost-1')

  const healthHead = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/health`, { method: 'HEAD' }), baseEnv, CTX)
  assert.equal(healthHead.status, 200)
  assert.equal(await healthHead.text(), '')

  // 2. GET /api/config (github capability accurately reflects both ID + SECRET on any APP_ORIGIN)
  const cfgNoGh = await (await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/config`), baseEnv, CTX)).json()
  assert.equal(cfgNoGh.github, false)
  assert.equal(cfgNoGh.aitherium, true)
  assert.equal(cfgNoGh.edge_runtime.d1_search_cache, true)

  const cfgOnlyId = await (await worker.fetch(
    new Request(`${CUSTOM_ORIGIN}/api/config`),
    { ...baseEnv, GITHUB_CLIENT_ID: 'only-id' },
    CTX,
  )).json()
  assert.equal(cfgOnlyId.github, false)

  const cfgWithGh = await (await worker.fetch(
    new Request(`${CUSTOM_ORIGIN}/api/config`),
    { ...baseEnv, GITHUB_CLIENT_ID: 'gh-id', GITHUB_CLIENT_SECRET: 'gh-secret' },
    CTX,
  )).json()
  assert.equal(cfgWithGh.github, true)

  // 3. GET /api/me (unauthenticated -> { user: null })
  const meAnonRes = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/me`), baseEnv, CTX)
  assert.equal(meAnonRes.status, 200)
  assert.deepEqual(await meAnonRes.json(), { user: null })

  // Seed user + session directly against migrated tables and verify GET /api/me
  const rawSession = 'fresh_boot_session_token_001'
  const sessionHash = createHash('sha256').update(rawSession).digest('hex')
  await db.prepare(
    'INSERT INTO users (id, login, name, age_attested_at, tos_accepted_at) VALUES (?, ?, ?, ?, ?)'
  ).bind('usr_alice', 'alice', 'Alice Builder', '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z').run()
  await db.prepare(
    'INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)'
  ).bind(sessionHash, 'usr_alice', '2099-01-01T00:00:00.000Z').run()

  const meAuthRes = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/me`, {
    headers: { cookie: `__Host-oaw_s=${rawSession}` },
  }), baseEnv, CTX)
  assert.equal(meAuthRes.status, 200)
  const meAuthJson = await meAuthRes.json()
  assert.equal(meAuthJson.user.login, 'alice')
  assert.equal(meAuthJson.user.is_site_admin, true)

  // 4. GET /api/projects on blank DB + POST /api/projects -> GET /api/projects round-trip
  const projEmptyRes = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/projects`), baseEnv, CTX)
  assert.equal(projEmptyRes.status, 200)
  const projEmptyJson = await projEmptyRes.json()
  assert.deepEqual(projEmptyJson.projects, [])

  const createProjRes = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/projects`, {
    method: 'POST',
    headers: {
      origin: CUSTOM_ORIGIN,
      'x-openaw-csrf': '1',
      cookie: `__Host-oaw_s=${rawSession}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      slug: 'selfhost-demo',
      name: 'Selfhost Demo',
      description: 'Created on freshly migrated D1 schema',
      visibility: 'public',
    }),
  }), baseEnv, CTX)
  assert.equal(createProjRes.status, 201)

  const projAfterRes = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/projects`), baseEnv, CTX)
  assert.equal(projAfterRes.status, 200)
  const projAfterJson = await projAfterRes.json()
  assert.equal(projAfterJson.projects.length, 1)
  assert.equal(projAfterJson.projects[0].slug, 'selfhost-demo')

  // 5. GET & HEAD /llms.txt (reflects custom self-hosted origin, no login-walled URLs)
  const llmsGet = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/llms.txt`), baseEnv, CTX)
  assert.equal(llmsGet.status, 200)
  assert.match(llmsGet.headers.get('content-type') || '', /^text\/plain/i)
  const llmsBody = await llmsGet.text()
  assert.ok(llmsBody.includes(`${CUSTOM_ORIGIN}/api/health`))
  assert.ok(llmsBody.includes(`${CUSTOM_ORIGIN}/mcp`))
  assert.ok(llmsBody.includes(`${CUSTOM_ORIGIN}/api/openapi.json`))
  assert.ok(llmsBody.includes(`${CUSTOM_ORIGIN}/start`))
  assert.equal(llmsBody.includes('get.aitherium.com'), false)

  const llmsHead = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/llms.txt`, { method: 'HEAD' }), baseEnv, CTX)
  assert.equal(llmsHead.status, 200)
  assert.equal(await llmsHead.text(), '')

  // 6. Self-hosted Blog Studio env-gating: custom APP_ORIGIN must NOT auto-seed Aitherium/AitherOS or leak aitherium.com
  const blogsRes = await worker.fetch(new Request(`${CUSTOM_ORIGIN}/api/blogs`), baseEnv, CTX)
  assert.equal(blogsRes.status, 200)
  const blogsJson = await blogsRes.json()
  assert.equal(blogsJson.site.github_repo, '')
  assert.equal(blogsJson.site.website_url, '')
  assert.equal(blogsJson.site.import_rss_url, '')
  assert.ok(blogsJson.tracks.engineering.canonical_feed.startsWith(`${CUSTOM_ORIGIN}/`))
  assert.ok(blogsJson.tracks.journal.canonical_feed.startsWith(`${CUSTOM_ORIGIN}/`))
  assert.equal(blogsJson.tracks.engineering.canonical_feed.includes('aitherium.com'), false)
  assert.equal(blogsJson.tracks.journal.canonical_feed.includes('aitherium.com'), false)
  assert.equal(blogsJson.tracks.engineering.canonical_feed, blogsJson.feeds.engineering)
  assert.equal(blogsJson.tracks.journal.canonical_feed, blogsJson.feeds.journal)
})
