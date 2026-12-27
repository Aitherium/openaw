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

test('Plutus Desk Lane B end-to-end via worker.fetch + real SQLite D1', async () => {
  const db = makeSqliteD1()
  after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const ownerTok = 'oaw_pat_owner_plutus_test_123456'
  const friendTok = 'oaw_pat_friend_plutus_test_654321'
  await seedUser(db, 'usr_owner', 'owner', ownerTok)
  await seedUser(db, 'usr_friend', 'alex', friendTok)

  const env = { DB: db, APP_ORIGIN: ORIGIN, AITHER_BOT_BASE_DOMAIN: 'a30.run' }
  const ctx = { waitUntil() {} }

  // 1. /plutus HTML page (Obsidian UI), /api/plutus/client.js, & /api/plutus/manifest
  const pageRes = await worker.fetch(new Request(`${ORIGIN}/plutus?invite=plinv_demo`), env, ctx)
  assert.equal(pageRes.status, 200)
  const pageHtml = await pageRes.text()
  assert.match(pageHtml, /Claim Your Isolated Plutus Desk/)
  assert.match(pageHtml, /\/copilot\.css/)
  assert.match(pageHtml, /\/constellation-bar\.js/)
  assert.match(pageHtml, /\/api\/plutus\/client\.js/)

  const clientJsRes = await worker.fetch(new Request(`${ORIGIN}/api/plutus/client.js`), env, ctx)
  assert.equal(clientJsRes.status, 200)
  assert.match(clientJsRes.headers.get('content-type') || '', /javascript/)
  assert.match(await clientJsRes.text(), /createWsForm/)

  const manRes = await worker.fetch(new Request(`${ORIGIN}/api/plutus/manifest`), env, ctx)
  assert.equal(manRes.status, 200)
  const man = await manRes.json()
  assert.equal(man.custody_model, 'non_custodial_isolated_byok')
  assert.equal(man.isolation_domain, '*.a30.run')

  // 2. Unauthenticated /api/plutus/workspaces fails closed (401)
  const unauth = await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces`), env, ctx)
  assert.equal(unauth.status, 401)

  // 3. Rejects any payload containing PEM private key material
  const leak = await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ownerTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ slug: 'bad-desk', pem: '-----BEGIN PRIVATE KEY-----\nabc' })
  }), env, ctx)
  assert.equal(leak.status, 400)

  // 4. Owner creates hosted Lane B workspace
  const crRes = await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ownerTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ slug: 'prime-desk', mode: 'hosted_a30' })
  }), env, ctx)
  assert.equal(crRes.status, 201)
  const created = await crRes.json()
  assert.equal(created.workspace.sandbox_hostname, 'plutus-prime-desk.a30.run')

  // 5. Owner mints 1-use invite; friend claims their OWN isolated sandbox
  const invRes = await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces/prime-desk/invite`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ownerTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ note: 'Welcome to Plutus Desk', max_uses: 1 })
  }), env, ctx)
  assert.equal(invRes.status, 201)
  const inv = await invRes.json()
  assert.ok(inv.invite_token.startsWith('plinv_'))

  const claimRes = await worker.fetch(new Request(`${ORIGIN}/api/plutus/invites/${inv.invite_token}/claim`, {
    method: 'POST',
    headers: { authorization: `Bearer ${friendTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ slug: 'alex-desk' })
  }), env, ctx)
  assert.equal(claimRes.status, 201)
  const claimed = await claimRes.json()
  assert.equal(claimed.workspace.sandbox_hostname, 'plutus-alex-desk.a30.run')
  assert.equal(claimed.workspace.owner_user_id, 'usr_friend')

  // Second claim fails (409 exhausted)
  const claim2 = await worker.fetch(new Request(`${ORIGIN}/api/plutus/invites/${inv.invite_token}/claim`, {
    method: 'POST',
    headers: { authorization: `Bearer ${friendTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ slug: 'alex-desk-2' })
  }), env, ctx)
  assert.equal(claim2.status, 409)

  // 6. Strict cross-tenant list isolation
  const ownerList = await (await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces`, {
    headers: { authorization: `Bearer ${ownerTok}` }
  }), env, ctx)).json()
  assert.deepEqual(ownerList.workspaces.map((w) => w.slug), ['prime-desk'])

  const friendList = await (await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces`, {
    headers: { authorization: `Bearer ${friendTok}` }
  }), env, ctx)).json()
  assert.deepEqual(friendList.workspaces.map((w) => w.slug), ['alex-desk'])

  // 7. Anonymized telemetry & leaderboard
  const telRes = await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces/alex-desk/telemetry`, {
    method: 'POST',
    headers: { authorization: `Bearer ${friendTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ latelock_win_rate_pct: 97.5, latelock_resolved: 40, active_sleeves: ['kalshi_latelock'] })
  }), env, ctx)
  assert.equal(telRes.status, 201)
  const lb = await (await worker.fetch(new Request(`${ORIGIN}/api/plutus/leaderboard`), env, ctx)).json()
  assert.equal(lb.entries.length, 1)
  assert.equal(lb.entries[0].workspace_slug, 'alex-desk')

  // 8. OpenAPI & MCP discovery include Plutus endpoints/tools
  const oa = await (await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), env, ctx)).json()
  assert.ok('/api/plutus/workspaces' in oa.paths)

  const mcpRes = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${friendTok}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'plutus_list_workspaces', arguments: {} } })
  }), env, ctx)
  assert.equal(mcpRes.status, 200)
  const mcpJson = await mcpRes.json()
  const txt = mcpJson.result?.content?.[0]?.text || ''
  assert.match(txt, /alex-desk/)

  // 9. Auto-provisioning, owner-only /launch, and plutus-<slug>.a30.run host proxy (with lazy boot)
  const provisioned = new Set()
  const mockFetch = async (urlStr, init = {}) => {
    const u = new URL(urlStr)
    const hdrs = new Headers(init.headers || {})
    if (u.pathname === '/api/tenants/provision') {
      assert.equal(hdrs.get('authorization'), 'Bearer test_prov_secret')
      const body = JSON.parse(init.body)
      provisioned.add(body.workspace_slug)
      return new Response(JSON.stringify({
        ok: true,
        auth_session_url: `https://plutus-${body.workspace_slug}.a30.run/auth/session?token=tok_${body.workspace_slug}`,
        tenant: { slug: body.workspace_slug, port: 18801 }
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const slug = hdrs.get('x-plutus-tenant-slug')
    if (!provisioned.has(slug)) {
      return new Response(JSON.stringify({ ok: false, error: 'tenant_not_provisioned', slug }), {
        status: 404,
        headers: { 'content-type': 'application/json' }
      })
    }
    return new Response(`<html>Plutus Floor ${slug}</html>`, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' }
    })
  }
  const provEnv = {
    ...env,
    PLUTUS_PROVISION_TOKEN: 'test_prov_secret',
    PLUTUS_TENANT_ROUTER_ORIGIN: 'https://plutus-tenants.a30.services',
    __PLUTUS_FETCH: mockFetch
  }

  // Friend cannot launch owner's prime-desk (403); owner can launch and gets auth_session_url
  const denyLaunch = await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces/prime-desk/launch`, {
    method: 'POST',
    headers: { authorization: `Bearer ${friendTok}`, 'content-type': 'application/json' },
    body: '{}'
  }), provEnv, ctx)
  assert.equal(denyLaunch.status, 403)

  // Lazy proxy on plutus-prime-desk.a30.run sees 404 tenant_not_provisioned -> auto-provisions -> returns 200 floor!
  const proxyRes = await worker.fetch(new Request('https://plutus-prime-desk.a30.run/'), provEnv, ctx)
  assert.equal(proxyRes.status, 200)
  assert.match(await proxyRes.text(), /Plutus Floor prime-desk/)
  assert.ok(provisioned.has('prime-desk'))

  // Owner /launch returns launch_url
  const okLaunch = await worker.fetch(new Request(`${ORIGIN}/api/plutus/workspaces/prime-desk/launch`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ownerTok}`, 'content-type': 'application/json' },
    body: '{}'
  }), provEnv, ctx)
  assert.equal(okLaunch.status, 200)
  const launchData = await okLaunch.json()
  assert.equal(launchData.launch_url, 'https://plutus-prime-desk.a30.run/auth/session?token=tok_prime-desk')
})
