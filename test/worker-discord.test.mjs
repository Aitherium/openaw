// node --test cloudflare/openaw-app/test/worker-discord.test.mjs
// Exercises /discord, /api/discord/roster, Aionyn/openAW auth-gated
// /api/discord/servers/validate, /api/discord/servers/mine, owner approval
// (/approve & /reject), /api/discord/servers/:guildId/install,
// /api/discord/feedback (zero-PII), /api/discord/servers (fail-closed admin),
// legacy D1 ALTER TABLE migration, OpenAPI, and MCP list_discord_agent_roster
// against REAL SQLite (same engine as Cloudflare D1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
import worker, { ensureDiscordTables } from '../src/worker.js'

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
CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'forum',
  indexable INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'post',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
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

const MOCK_DISCORD_HTML = '<!doctype html><html><head><title>openAW Discord Agent Fleet</title></head><body><h1>Put Aither in your Discord free</h1></body></html>'

const BASE_ENV = {
  APP_ORIGIN: ORIGIN,
  API_ORIGIN: 'https://api.aitherium.com',
  MIN_GITHUB_ACCOUNT_DAYS: '7',
  SITE_ADMIN_LOGINS: 'david',
  DB: db,
  RL_WRITE: { async limit() { return { success: true } } },
  RL_AUTH: { async limit() { return { success: true } } },
  RL_MCP: { async limit() { return { success: true } } },
  ASSETS: {
    async fetch(req) {
      const p = new URL(req.url).pathname
      if (p === '/discord.html') {
        return new Response(MOCK_DISCORD_HTML, {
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
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_david', 201, 'david', 'David', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_alice', -9001, 'alice_aionyn', 'Alice Aionyn', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_stranger', 203, 'stranger', 'Stranger', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_ops', 204, 'opslead', 'Ops Lead', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, banned_at) VALUES (?,?,?,?,?,?)').bind('u_banned', 205, 'wizzense', 'Banned Admin', old, old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_david'), 'u_david', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_alice'), 'u_alice', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_stranger'), 'u_stranger', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_ops'), 'u_ops', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_banned'), 'u_banned', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('tok_david', 'u_david', 'Admin CLI', sha256('oaw_pat_david_discord_admin_00001'), 'read write', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('tok_david_ro', 'u_david', 'Admin RO CLI', sha256('oaw_pat_david_discord_admin_ro_005'), 'read', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('tok_alice', 'u_alice', 'Alice CLI', sha256('oaw_pat_alice_discord_owner_00003'), 'read write', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('tok_stranger', 'u_stranger', 'Regular CLI', sha256('oaw_pat_stranger_discord_user_002'), 'read', future),
    db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('tok_stranger_rw', 'u_stranger', 'Regular RW CLI', sha256('oaw_pat_stranger_discord_user_rw_004'), 'read write', future),
    db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, position) VALUES ('prj_hub','openaw','openAW','Hub',1,'public','open',0)"),
  ])
}

function sendReq(method, path, { env = BASE_ENV, cookie, bearer, origin, csrf, secFetchSite, body, contentType, ip } = {}) {
  const headers = {}
  const resolvedOrigin = origin !== undefined ? origin : (cookie && method !== 'GET' && method !== 'HEAD' ? ORIGIN : undefined)
  const resolvedCsrf = csrf !== undefined ? csrf : (cookie && method !== 'GET' && method !== 'HEAD')
  if (resolvedOrigin) headers.origin = resolvedOrigin
  if (resolvedCsrf) headers['x-openaw-csrf'] = resolvedCsrf === true ? '1' : String(resolvedCsrf)
  if (secFetchSite) headers['sec-fetch-site'] = secFetchSite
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

test('GET /discord, /discord/, HEAD /discord, sitemap.xml, and reserved slug guard', async () => {
  await seedFixture()

  const res = await sendReq('GET', '/discord')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300, stale-while-revalidate=86400')
  assert.ok(res.headers.get('content-security-policy'))
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  const html = await res.text()
  assert.ok(html.includes('Put Aither in your Discord free'))

  const trailing = await sendReq('GET', '/discord/')
  assert.equal(trailing.status, 200)
  assert.equal(trailing.headers.get('content-type'), 'text/html; charset=utf-8')

  const headRes = await sendReq('HEAD', '/discord')
  assert.equal(headRes.status, 200)
  assert.equal(await headRes.text(), '')

  // Fallback without ASSETS binding still returns 200 HTML with security headers
  const noAssetsEnv = { ...BASE_ENV, ASSETS: undefined, NOINDEX: '1' }
  const fallbackRes = await sendReq('GET', '/discord', { env: noAssetsEnv })
  assert.equal(fallbackRes.status, 200)
  assert.equal(fallbackRes.headers.get('x-robots-tag'), 'noindex, nofollow')
  assert.ok((await fallbackRes.text()).includes('openAW Discord Agent Fleet'))

  // sitemap.xml advertises /discord
  const smRes = await sendReq('GET', '/sitemap.xml')
  assert.equal(smRes.status, 200)
  const smXml = await smRes.text()
  assert.ok(smXml.includes(`<url><loc>${ORIGIN}/discord</loc></url>`))

  // "discord" is in RESERVED_PROJECT_SLUGS
  const reservedRes = await sendReq('POST', '/api/projects', {
    bearer: 'oaw_pat_david_discord_admin_00001',
    body: { name: 'Discord', slug: 'discord', visibility: 'public' },
  })
  assert.equal(reservedRes.status, 400)
})

test('GET /api/discord/roster returns 22 real Forge agents (Aither $0 + 21 paid SKUs), Aionyn/approval eligibility, honest exchange, inference modes, bundles, credits, and awdiscord CLI', async () => {
  const res = await sendReq('GET', '/api/discord/roster')
  assert.equal(res.status, 200)
  assert.ok((res.headers.get('cache-control') || '').includes('public, max-age=300'))

  const rawText = await res.text()
  assert.equal(/aether/i.test(rawText), false, 'Must strictly spell Aither, never Aether')

  const data = JSON.parse(rawText)
  assert.equal(data.ok, true)

  // Aither free eligibility requires Aionyn/openAW account + Discord registration + owner approval
  assert.ok(data.aither_free_eligibility)
  assert.equal(data.aither_free_eligibility.free_monthly_usd, 0)
  assert.equal(data.aither_free_eligibility.requires_aionyn_account, true)
  assert.equal(data.aither_free_eligibility.requires_discord_registration, true)
  assert.equal(data.aither_free_eligibility.requires_owner_approval, true)
  assert.equal(data.aither_free_eligibility.login_url, '/auth/aitherium/start?next=/discord')
  assert.equal(data.aither_free_eligibility.aionyn_url, 'https://aionyn.aitherium.com')

  // Honest feedback exchange statement
  assert.ok(data.honest_feedback_exchange)
  assert.ok(data.honest_feedback_exchange.summary.includes('$0/mo'))
  assert.ok(data.honest_feedback_exchange.summary.includes('👍'))
  assert.ok(data.honest_feedback_exchange.summary.includes('👎'))
  assert.ok(data.honest_feedback_exchange.summary.toLowerCase().includes('owner approval'))
  assert.ok(data.honest_feedback_exchange.summary.toLowerCase().includes('zero user ids'))
  assert.ok(data.honest_feedback_exchange.summary.toLowerCase().includes('zero server ids'))
  assert.ok(data.honest_feedback_exchange.summary.toLowerCase().includes('zero message text'))
  assert.deepEqual(data.honest_feedback_exchange.stored_fields, [
    'agent_id', 'rating', 'inference_mode', 'latency_bucket', 'tag', 'created_at',
  ])

  // Exactly 22 real Forge agents matching shop_catalog_seed.yaml
  assert.equal(data.agents.length, 22)
  const expectedPricing = {
    aither: { sku: 'agent.aither.discord.free', price: 0, free: true, family: 'core' },
    atlas: { sku: 'agent.atlas', price: 99, free: false, family: 'core' },
    demiurge: { sku: 'agent.demiurge', price: 149, free: false, family: 'core' },
    hermes: { sku: 'agent.hermes', price: 9, free: false, family: 'core' },
    athena: { sku: 'agent.athena', price: 149, free: false, family: 'engineering_security' },
    hydra: { sku: 'agent.hydra', price: 99, free: false, family: 'engineering_security' },
    morgana: { sku: 'agent.morgana', price: 99, free: false, family: 'engineering_security' },
    nimue: { sku: 'agent.nimue', price: 99, free: false, family: 'engineering_security' },
    mrrobot: { sku: 'agent.mrrobot', price: 99, free: false, family: 'engineering_security' },
    themis: { sku: 'agent.themis', price: 99, free: false, family: 'engineering_security' },
    lyra: { sku: 'agent.lyra', price: 99, free: false, family: 'research_docs' },
    vera: { sku: 'agent.vera', price: 49, free: false, family: 'research_docs' },
    argus: { sku: 'agent.argus', price: 149, free: false, family: 'research_docs' },
    gargbot: { sku: 'agent.gargbot', price: 149, free: false, family: 'research_docs' },
    iris: { sku: 'agent.iris', price: 199, free: false, family: 'creative' },
    prometheus: { sku: 'agent.prometheus', price: 149, free: false, family: 'creative' },
    saga: { sku: 'agent.saga', price: 149, free: false, family: 'creative' },
    viviane: { sku: 'agent.viviane', price: 99, free: false, family: 'creative' },
    hera: { sku: 'agent.hera', price: 199, free: false, family: 'revenue_ops' },
    prospero: { sku: 'agent.prospero', price: 199, free: false, family: 'revenue_ops' },
    plutus: { sku: 'agent.plutus', price: 149, free: false, family: 'revenue_ops' },
    chelle: { sku: 'agent.chelle', price: 149, free: false, family: 'revenue_ops' },
  }
  const byId = new Map(data.agents.map((a) => [a.id, a]))
  assert.equal(byId.size, 22)
  for (const [id, exp] of Object.entries(expectedPricing)) {
    const a = byId.get(id)
    assert.ok(a, `Missing agent ${id}`)
    assert.equal(a.sku, exp.sku)
    assert.equal(a.price_monthly_usd, exp.price)
    assert.equal(a.free, exp.free)
    assert.equal(a.family, exp.family)
    assert.ok(typeof a.slash_example === 'string' && a.slash_example.includes(`/ask persona:${id}`))
    assert.ok(Array.isArray(a.capabilities) && a.capabilities.length >= 3)
    if (exp.free) {
      assert.equal(a.shop_url, null)
      assert.equal(a.default_selected, true)
    } else {
      assert.equal(a.shop_url, `https://aitherium.com/shop?sku=${encodeURIComponent(exp.sku)}`)
      assert.equal(a.default_selected, false)
    }
  }

  // Bundles, inference modes, hosted credits, CLI
  assert.deepEqual(data.bundles.map((b) => [b.id, b.price_monthly_usd]), [
    ['agent-pack-5', 20],
    ['aither_pass_monthly', 20],
  ])
  assert.deepEqual(data.inference_modes.map((m) => [m.id, m.price_monthly_usd, m.sku]), [
    ['hosted_free', 0, null],
    ['hosted_community', 29, 'discord-hosted-inference'],
    ['hosted_server_pro', 99, 'discord-hosted-inference-server-pro'],
    ['self_host', 0, null],
  ])
  assert.deepEqual(data.hosted_credits.map((c) => [c.id, c.price_usd]), [
    ['credits_10', 10],
    ['credits_25', 25],
  ])
  assert.equal(data.awdiscord_cli.install, 'pip install "awdiscord[gateway]"')
  assert.equal(data.awdiscord_cli.setup, 'awdiscord setup')
  assert.equal(data.awdiscord_cli.run, 'awdiscord run')
  assert.deepEqual(data.awdiscord_cli.slash_commands, ['/ask', '/selfhost', '/model setup', '/plugins'])

  // Method check
  assert.equal((await sendReq('POST', '/api/discord/roster', { body: {} })).status, 405)
})

test('Aionyn/openAW auth gate (401), server validation -> pending_approval, /mine isolation, and fail-closed owner approval queue', async () => {
  // 1. Unauthenticated validate, install, and mine all return 401 with Aionyn login_url & aionyn_url
  const unauthValidate = await sendReq('POST', '/api/discord/servers/validate', {
    origin: ORIGIN,
    body: { guild_id: '1470279244113510466', server_name: 'Unauth Guild' },
  })
  assert.equal(unauthValidate.status, 401)
  const uv = await unauthValidate.json()
  assert.equal(uv.error, 'auth_required')
  assert.equal(uv.login_url, '/auth/aitherium/start?next=/discord')
  assert.equal(uv.aionyn_url, 'https://aionyn.aitherium.com')

  const unauthInstall = await sendReq('POST', '/api/discord/servers/1470279244113510466/install', {
    origin: ORIGIN,
    body: { agents: ['aither'], inference_mode: 'hosted_free' },
  })
  assert.equal(unauthInstall.status, 401)
  assert.equal((await unauthInstall.json()).error, 'auth_required')

  const unauthMine = await sendReq('GET', '/api/discord/servers/mine')
  assert.equal(unauthMine.status, 401)
  assert.equal((await unauthMine.json()).login_url, '/auth/aitherium/start?next=/discord')

  // 2. Cross-origin & missing CSRF blocked (403) & non-JSON rejected (415)
  const cross = await sendReq('POST', '/api/discord/servers/validate', {
    cookie: 'sess_alice',
    origin: 'https://evil.example',
    body: { guild_id: '1470279244113510466', server_name: 'Evil Guild' },
  })
  assert.equal(cross.status, 403)

  assert.equal((await sendReq('POST', '/api/discord/servers/validate', {
    cookie: 'sess_alice',
    origin: null,
    csrf: false,
    body: { guild_id: '1470279244113510466', server_name: 'No Origin No CSRF' },
  })).status, 403)

  assert.equal((await sendReq('POST', '/api/discord/servers/validate', {
    cookie: 'sess_alice',
    origin: ORIGIN,
    csrf: false,
    body: { guild_id: '1470279244113510466', server_name: 'No CSRF Header' },
  })).status, 403)

  assert.equal((await sendReq('POST', '/api/discord/servers/validate', {
    cookie: 'sess_alice',
    origin: null,
    secFetchSite: 'cross-site',
    csrf: true,
    body: { guild_id: '1470279244113510466', server_name: 'Cross-Site Fetch' },
  })).status, 403)

  const nonJson = await sendReq('POST', '/api/discord/servers/validate', {
    cookie: 'sess_alice',
    contentType: 'text/plain',
    body: 'guild_id=1470279244113510466',
  })
  assert.equal(nonJson.status, 415)

  // 3. Invalid payloads -> 400
  const badCases = [
    { label: 'missing guild_id', body: { server_name: 'No Guild' } },
    { label: 'short snowflake', body: { guild_id: '1234567890', server_name: 'Short' } },
    { label: 'alpha snowflake', body: { guild_id: '147027924411351046a', server_name: 'Alpha' } },
    { label: '21-digit snowflake', body: { guild_id: '123456789012345678901', server_name: 'TooLong' } },
    { label: '1-char server_name', body: { guild_id: '1470279244113510466', server_name: 'A' } },
    { label: 'bad invite host', body: { guild_id: '1470279244113510466', server_name: 'Valid Name', invite_url: 'https://evil.example/invite/abc' } },
    { label: 'http invite url', body: { guild_id: '1470279244113510466', server_name: 'Valid Name', invite_url: 'http://discord.gg/abc' } },
    { label: 'bad openaw_space', body: { guild_id: '1470279244113510466', server_name: 'Valid Name', openaw_space: 'BAD SLUG!' } },
    { label: 'bad owner_email', body: { guild_id: '1470279244113510466', server_name: 'Valid Name', owner_email: 'not-email' } },
    { label: 'non-boolean feedback_consent', body: { guild_id: '1470279244113510466', server_name: 'Valid Name', feedback_consent: 'yes' } },
  ]
  for (const tc of badCases) {
    const r = await sendReq('POST', '/api/discord/servers/validate', { cookie: 'sess_alice', origin: ORIGIN, body: tc.body })
    assert.equal(r.status, 400, `Expected 400 for ${tc.label}, got ${r.status}`)
    const err = await r.json()
    assert.equal(err.error.code, 'invalid')
  }

  // 4. Rate limit via RL_WRITE (429)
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
  const rlRes = await sendReq('POST', '/api/discord/servers/validate', {
    env: throttledEnv,
    cookie: 'sess_alice',
    ip: '203.0.113.55',
    body: { guild_id: '1470279244113510466', server_name: 'Rate Limited Guild' },
  })
  assert.equal(rlRes.status, 429)
  assert.equal(rlKeySeen, 'discord_validate:203.0.113.55')

  // 5. Authenticated registration by Alice (Aionyn user) -> 201 pending_approval, aither_free_unlocked=false
  const ok1 = await sendReq('POST', '/api/discord/servers/validate', {
    cookie: 'sess_alice',
    origin: ORIGIN,
    ip: '198.51.100.12',
    body: {
      guild_id: '1470279244113510466',
      server_name: 'Aitherium Builders Guild',
      invite_url: 'https://discord.gg/aitherium',
      openaw_space: 'aither-builders',
      owner_email: 'Alice@Example.org',
      discord_handle: 'alice.dev',
      feedback_consent: true,
    },
  })
  assert.equal(ok1.status, 201)
  const d1 = await ok1.json()
  assert.equal(d1.ok, true)
  assert.ok(d1.server_id.startsWith('dg_'))
  assert.equal(d1.guild_id, '1470279244113510466')
  assert.equal(d1.owner_login, 'alice_aionyn')
  assert.equal(d1.discord_handle, 'alice.dev')
  assert.equal(d1.status, 'validated_pending_bot')
  assert.equal(d1.approval_status, 'pending_approval')
  assert.equal(d1.aither_free_unlocked, false)
  assert.match(d1.verification_code, /^oaw-verify-[0-9a-f]{12}$/)
  assert.equal(d1.feedback_consent, true)

  // 6. Read-only PAT is blocked (403 insufficient_scope); read-write PAT registers second guild
  const roBlocked = await sendReq('POST', '/api/discord/servers/validate', {
    bearer: 'oaw_pat_stranger_discord_user_002',
    body: {
      guild_id: '1561399233846972457',
      server_name: 'Stranger Self-Host Lab',
      invite_url: 'https://discord.gg/xMv9hHKkkh',
    },
  })
  assert.equal(roBlocked.status, 403)
  assert.equal((await roBlocked.json()).error.code, 'insufficient_scope')

  const ok2 = await sendReq('POST', '/api/discord/servers/validate', {
    bearer: 'oaw_pat_stranger_discord_user_rw_004',
    body: {
      guild_id: '1561399233846972457',
      server_name: 'Stranger Self-Host Lab',
      invite_url: 'https://discord.gg/xMv9hHKkkh',
    },
  })
  assert.equal(ok2.status, 201)
  const d2 = await ok2.json()
  assert.equal(d2.owner_login, 'stranger')
  assert.equal(d2.approval_status, 'pending_approval')
  assert.equal(d2.aither_free_unlocked, false)

  // 7. GET /api/discord/servers/mine returns ONLY caller's own servers
  const aliceMineRes = await sendReq('GET', '/api/discord/servers/mine', { cookie: 'sess_alice' })
  assert.equal(aliceMineRes.status, 200)
  assert.equal(aliceMineRes.headers.get('cache-control'), 'no-store')
  const aliceMine = await aliceMineRes.json()
  assert.equal(aliceMine.ok, true)
  assert.equal(aliceMine.user.login, 'alice_aionyn')
  assert.equal(aliceMine.user.provider, 'aionyn')
  assert.equal(aliceMine.user.is_site_admin, false)
  assert.equal(aliceMine.user.can_approve, false)
  assert.equal(aliceMine.total, 1)
  assert.equal(aliceMine.servers[0].guild_id, '1470279244113510466')
  assert.equal(aliceMine.servers[0].approval_status, 'pending_approval')
  assert.equal(aliceMine.servers[0].aither_free_unlocked, false)

  // 8. Verify D1 persistence directly (IP hashed, never raw)
  const row1 = await db.prepare('SELECT * FROM discord_guilds WHERE id = ?').bind(d1.server_id).first()
  assert.ok(row1)
  assert.equal(row1.owner_user_id, 'u_alice')
  assert.equal(row1.owner_login, 'alice_aionyn')
  assert.equal(row1.approval_status, 'pending_approval')
  assert.equal(row1.source_ip_hash, sha256('198.51.100.12'))
  assert.notEqual(row1.source_ip_hash, '198.51.100.12')

  // 9. GET /api/discord/servers fails closed (401 unauth, 403 non-admin/banned)
  assert.equal((await sendReq('GET', '/api/discord/servers')).status, 401)
  assert.equal((await sendReq('GET', '/api/discord/servers', { bearer: 'oaw_pat_bad_token' })).status, 401)
  assert.equal((await sendReq('GET', '/api/discord/servers', { cookie: 'sess_alice' })).status, 403)
  assert.equal((await sendReq('GET', '/api/discord/servers', { cookie: 'sess_stranger' })).status, 403)
  assert.equal((await sendReq('GET', '/api/discord/servers', { cookie: 'sess_banned' })).status, 403)

  // 10. Site admin gets 200 with no-store, approval_status filter, and no source_ip_hash leaked
  const adminRes = await sendReq('GET', '/api/discord/servers?approval_status=pending_approval', { cookie: 'sess_david' })
  assert.equal(adminRes.status, 200)
  assert.equal(adminRes.headers.get('cache-control'), 'no-store')
  const listData = await adminRes.json()
  assert.equal(listData.ok, true)
  assert.equal(listData.total, 2)
  for (const s of listData.servers) {
    assert.equal(s.source_ip_hash, undefined)
    assert.equal(s.approval_status, 'pending_approval')
    assert.equal(s.aither_free_unlocked, false)
  }

  // SITE_ADMIN_LOGINS env override works for both /api/me and /api/discord/servers
  const extraAdminEnv = { ...BASE_ENV, SITE_ADMIN_LOGINS: 'opslead' }
  const opsMe = await (await sendReq('GET', '/api/me', { env: extraAdminEnv, cookie: 'sess_ops' })).json()
  assert.equal(opsMe.user.is_site_admin, true)
  assert.equal((await sendReq('GET', '/api/discord/servers', { env: extraAdminEnv, cookie: 'sess_ops' })).status, 200)

  // Method checks
  assert.equal((await sendReq('GET', '/api/discord/servers/validate')).status, 405)
  assert.equal((await sendReq('POST', '/api/discord/servers/mine', { body: {} })).status, 405)
  assert.equal((await sendReq('POST', '/api/discord/servers', { body: {} })).status, 405)
})

test('Owner approval lifecycle (approve -> aither_free_unlocked, reject -> blocks hosted_free 403 while allowing self_host) and exact install pricing', async () => {
  const aliceGuild = '1470279244113510466'
  const strangerGuild = '1561399233846972457'

  // 1. Non-admin / unauth cannot approve or reject (401 / 403)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/approve`, { body: {} })).status, 401)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/approve`, { cookie: 'sess_alice', body: { notes: 'self approve attempt' } })).status, 403)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/reject`, { cookie: 'sess_stranger', body: {} })).status, 403)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/approve`, { cookie: 'sess_banned', body: {} })).status, 403)

  // 2. Stranger cannot generate install plan for Alice's guild (403)
  const crossOwnerInstall = await sendReq('POST', `/api/discord/servers/${aliceGuild}/install`, {
    cookie: 'sess_stranger',
    origin: ORIGIN,
    body: { agents: ['aither'], inference_mode: 'hosted_free' },
  })
  assert.equal(crossOwnerInstall.status, 403)

  // 3. Unregistered guild returns 404
  const unregInstall = await sendReq('POST', '/api/discord/servers/999999999999999999/install', {
    cookie: 'sess_alice',
    origin: ORIGIN,
    body: { agents: ['aither'], inference_mode: 'hosted_free' },
  })
  assert.equal(unregInstall.status, 404)

  // 4. Alice installs while pending_approval -> 201 with aither_free_unlocked: false & activation_status: "pending_owner_approval"
  const pendingInstall = await sendReq('POST', `/api/discord/servers/${aliceGuild}/install`, {
    cookie: 'sess_alice',
    origin: ORIGIN,
    body: { agents: ['aither'], inference_mode: 'hosted_free', feedback_ratings_opt_in: true },
  })
  assert.equal(pendingInstall.status, 201)
  const pData = await pendingInstall.json()
  assert.equal(pData.ok, true)
  assert.equal(pData.owner_login, 'alice_aionyn')
  assert.equal(pData.approval_status, 'pending_approval')
  assert.equal(pData.aither_free_unlocked, false)
  assert.equal(pData.activation_status, 'pending_owner_approval')
  assert.equal(pData.pricing.aither_monthly_usd, 0)
  assert.equal(pData.pricing.total_monthly_usd, 0)
  assert.deepEqual(pData.paid_skus, [])
  assert.ok(pData.self_host_bundle.env_snippet.includes('AWDISCORD_FEEDBACK_RATINGS=anon'))

  // 5. Site admin (David) approves Alice's Discord server -> 200 approved & aither_free_unlocked: true
  const approveRes = await sendReq('POST', `/api/discord/servers/${aliceGuild}/approve`, {
    cookie: 'sess_david',
    origin: ORIGIN,
    body: { notes: 'Verified community server — welcome to openAW!' },
  })
  assert.equal(approveRes.status, 200)
  const appData = await approveRes.json()
  assert.equal(appData.ok, true)
  assert.equal(appData.server.guild_id, aliceGuild)
  assert.equal(appData.server.approval_status, 'approved')
  assert.equal(appData.server.aither_free_unlocked, true)
  assert.equal(appData.server.approved_by, 'david')
  assert.ok(appData.server.approved_at)
  assert.equal(appData.server.approval_notes, 'Verified community server — welcome to openAW!')

  // Confirm Alice sees APPROVED in GET /api/discord/servers/mine
  const aliceMineAfter = await (await sendReq('GET', '/api/discord/servers/mine', { cookie: 'sess_alice' })).json()
  assert.equal(aliceMineAfter.servers[0].approval_status, 'approved')
  assert.equal(aliceMineAfter.servers[0].aither_free_unlocked, true)

  // 6. After approval, Alice's install returns aither_free_unlocked: true, activation_status: "ready" + exact pricing
  // Aither ($0) + Atlas ($99) + Demiurge ($149) + hosted_community ($29) = $277/mo (deduped)
  const paidRes = await sendReq('POST', `/api/discord/servers/${aliceGuild}/install`, {
    bearer: 'oaw_pat_alice_discord_owner_00003',
    origin: ORIGIN,
    body: {
      agents: ['Aither', 'aither', ' ATLAS ', 'demiurge', 'atlas'],
      inference_mode: 'hosted_community',
      feedback_ratings_opt_in: true,
      openaw_space: 'aither-builders',
    },
  })
  assert.equal(paidRes.status, 201)
  const paidData = await paidRes.json()
  assert.equal(paidData.approval_status, 'approved')
  assert.equal(paidData.aither_free_unlocked, true)
  assert.equal(paidData.activation_status, 'ready')
  assert.deepEqual(paidData.agents, ['aither', 'atlas', 'demiurge'])
  assert.equal(paidData.pricing.aither_monthly_usd, 0)
  assert.equal(paidData.pricing.agents_monthly_usd, 248)
  assert.equal(paidData.pricing.inference_monthly_usd, 29)
  assert.equal(paidData.pricing.total_monthly_usd, 277)
  assert.deepEqual(paidData.paid_skus, [
    { sku: 'agent.atlas', name: 'Atlas', kind: 'agent', price_monthly_usd: 99, shop_url: 'https://aitherium.com/shop?sku=agent.atlas' },
    { sku: 'agent.demiurge', name: 'Demiurge', kind: 'agent', price_monthly_usd: 149, shop_url: 'https://aitherium.com/shop?sku=agent.demiurge' },
    { sku: 'discord-hosted-inference', name: 'Hosted Bot + Autoscaling Inference — Community', kind: 'inference', price_monthly_usd: 29, shop_url: 'https://aitherium.com/shop?sku=discord-hosted-inference' },
  ])
  assert.ok(paidData.self_host_bundle.env_snippet.includes('OPENAW_SPACE=aither-builders'))

  // Aither ($0) + Vera ($49) + hosted_server_pro ($99) = $148/mo
  const proRes = await sendReq('POST', `/api/discord/servers/${aliceGuild}/install`, {
    cookie: 'sess_alice',
    body: { agents: ['aither', 'vera'], inference_mode: 'hosted_server_pro' },
  })
  assert.equal(proRes.status, 201)
  const proData = await proRes.json()
  assert.equal(proData.pricing.agents_monthly_usd, 49)
  assert.equal(proData.pricing.inference_monthly_usd, 99)
  assert.equal(proData.pricing.total_monthly_usd, 148)
  assert.equal(proData.paid_skus[1].sku, 'discord-hosted-inference-server-pro')

  // 7. Site admin rejects Stranger's guild -> blocks hosted_free with 403 approval_rejected, still allows self_host
  const rejectRes = await sendReq('POST', `/api/discord/servers/${strangerGuild}/reject`, {
    bearer: 'oaw_pat_david_discord_admin_00001',
    body: { notes: 'Please use self-host mode for private test labs.' },
  })
  assert.equal(rejectRes.status, 200)
  const rejData = await rejectRes.json()
  assert.equal(rejData.server.approval_status, 'rejected')
  assert.equal(rejData.server.aither_free_unlocked, false)

  const blockedHostedFree = await sendReq('POST', `/api/discord/servers/${strangerGuild}/install`, {
    cookie: 'sess_stranger',
    origin: ORIGIN,
    body: { agents: ['aither'], inference_mode: 'hosted_free' },
  })
  assert.equal(blockedHostedFree.status, 403)
  const bhf = await blockedHostedFree.json()
  assert.equal(bhf.error, 'approval_rejected')
  assert.equal(bhf.approval_status, 'rejected')

  // Self-host ($0 inference) still works immediately on rejected guild with feedback opt-out
  const selfRes = await sendReq('POST', `/api/discord/servers/${strangerGuild}/install`, {
    cookie: 'sess_stranger',
    body: { agents: ['aither', 'lyra'], inference_mode: 'self_host', feedback_ratings_opt_in: false },
  })
  assert.equal(selfRes.status, 201)
  const selfData = await selfRes.json()
  assert.equal(selfData.approval_status, 'rejected')
  assert.equal(selfData.aither_free_unlocked, false)
  assert.equal(selfData.activation_status, 'self_host_ready')
  assert.equal(selfData.pricing.agents_monthly_usd, 99)
  assert.equal(selfData.pricing.inference_monthly_usd, 0)
  assert.equal(selfData.pricing.total_monthly_usd, 99)
  assert.equal(selfData.feedback_ratings_opt_in, false)
  assert.equal(selfData.paid_skus.length, 1)
  assert.equal(selfData.paid_skus[0].sku, 'agent.lyra')
  assert.ok(selfData.self_host_bundle.install_commands.includes('pip install "awdiscord[gateway]"'))
  assert.ok(selfData.self_host_bundle.discord_slash_setup.includes('/selfhost'))
  assert.ok(selfData.self_host_bundle.discord_slash_setup.includes('/model setup'))
  assert.ok(selfData.self_host_bundle.env_snippet.includes('AWDISCORD_FEEDBACK_RATINGS=off'))
  assert.ok(selfData.self_host_bundle.env_snippet.includes('AWDISCORD_LOCAL_BASE_URL='))

  // Validation & rate-limit checks on install
  assert.equal((await sendReq('POST', '/api/discord/servers/not-a-snowflake/install', {
    cookie: 'sess_alice',
    body: { agents: ['aither'], inference_mode: 'hosted_free' },
  })).status, 400)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/install`, {
    cookie: 'sess_alice',
    body: { agents: ['aither', 'fake_agent'], inference_mode: 'hosted_free' },
  })).status, 400)

  let rlKey = null
  const throttled = await sendReq('POST', `/api/discord/servers/${aliceGuild}/install`, {
    env: { ...BASE_ENV, RL_WRITE: { async limit({ key }) { rlKey = key; return { success: false } } } },
    cookie: 'sess_alice',
    ip: '203.0.113.77',
    body: { agents: ['aither'], inference_mode: 'hosted_free' },
  })
  assert.equal(throttled.status, 429)
  assert.equal(rlKey, 'discord_install:203.0.113.77')

  // Verify D1 persistence in discord_installs
  const installRow = await db.prepare('SELECT * FROM discord_installs WHERE id = ?').bind(paidData.install_id).first()
  assert.ok(installRow)
  assert.equal(installRow.owner_user_id, 'u_alice')
  assert.equal(installRow.activation_status, 'ready')
  assert.equal(installRow.total_monthly_usd, 277)

  // Method checks & CSRF checks on install/approve/reject
  assert.equal((await sendReq('GET', `/api/discord/servers/${aliceGuild}/install`)).status, 405)
  assert.equal((await sendReq('GET', `/api/discord/servers/${aliceGuild}/approve`)).status, 405)
  assert.equal((await sendReq('GET', `/api/discord/servers/${aliceGuild}/reject`)).status, 405)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/install`, {
    cookie: 'sess_alice',
    origin: null,
    csrf: false,
    body: { agents: ['aither'], inference_mode: 'hosted_free' },
  })).status, 403)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/approve`, {
    cookie: 'sess_david',
    origin: null,
    csrf: false,
    body: {},
  })).status, 403)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/reject`, {
    cookie: 'sess_david',
    origin: ORIGIN,
    csrf: false,
    body: {},
  })).status, 403)
  assert.equal((await sendReq('POST', `/api/discord/servers/${aliceGuild}/approve`, {
    cookie: 'sess_david',
    origin: null,
    secFetchSite: 'cross-site',
    csrf: true,
    body: {},
  })).status, 403)
})

test('ensureDiscordTables safely migrates legacy discord_guilds table via idempotent ALTER TABLE', async () => {
  const legacyDb = createSqliteD1()
  try {
    await legacyDb.exec(`
      CREATE TABLE discord_guilds (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        server_name TEXT NOT NULL,
        invite_url TEXT NOT NULL DEFAULT '',
        openaw_space TEXT NOT NULL DEFAULT '',
        owner_email TEXT NOT NULL DEFAULT '',
        feedback_consent INTEGER NOT NULL DEFAULT 1,
        verification_code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'validated_pending_bot',
        source_ip_hash TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      INSERT INTO discord_guilds (id, guild_id, server_name, verification_code)
      VALUES ('dg_legacy', '111222333444555666', 'Legacy Server', 'oaw-verify-001122334455');
    `)
    await ensureDiscordTables({ DB: legacyDb })
    const cols = (await legacyDb.prepare('PRAGMA table_info(discord_guilds)').all()).results.map((c) => c.name)
    for (const requiredCol of ['owner_user_id', 'owner_login', 'discord_handle', 'approval_status', 'approved_by', 'approved_at', 'approval_notes']) {
      assert.ok(cols.includes(requiredCol), `Missing migrated column ${requiredCol}`)
    }
    const row = await legacyDb.prepare('SELECT * FROM discord_guilds WHERE id = ?').bind('dg_legacy').first()
    assert.equal(row.approval_status, 'pending_approval')
  } finally {
    legacyDb.close()
  }
})

test('POST /api/discord/feedback enforces strict validation and ZERO PII storage in D1', async () => {
  // 1. Cross-origin blocked (403)
  assert.equal((await sendReq('POST', '/api/discord/feedback', {
    origin: 'https://evil.example',
    body: { agent_id: 'aither', rating: 'up' },
  })).status, 403)

  // 2. Validation errors (400)
  const badPayloads = [
    { agent_id: 'unknown_bot', rating: 'up' },
    { agent_id: 'aither', rating: 'five_stars' },
    { agent_id: 'aither', rating: 'up', inference_mode: 'cloud_magic' },
    { agent_id: 'aither', rating: 'up', latency_bucket: '123ms' },
    { agent_id: 'aither', rating: 'up', tag: 'contains spaces!' },
    { rating: 'up' },
    { agent_id: 'aither' },
  ]
  for (const payload of badPayloads) {
    const r = await sendReq('POST', '/api/discord/feedback', { origin: ORIGIN, body: payload })
    assert.equal(r.status, 400)
  }

  // 3. Rate limit via RL_WRITE (429)
  let rlKey = null
  const rlRes = await sendReq('POST', '/api/discord/feedback', {
    env: { ...BASE_ENV, RL_WRITE: { async limit({ key }) { rlKey = key; return { success: false } } } },
    ip: '203.0.113.99',
    body: { agent_id: 'aither', rating: 'up' },
  })
  assert.equal(rlRes.status, 429)
  assert.equal(rlKey, 'discord_feedback:203.0.113.99')

  // 4. Valid feedback with extraneous PII fields sent by caller -> MUST be stripped and NEVER stored
  const resUp = await sendReq('POST', '/api/discord/feedback', {
    origin: ORIGIN,
    ip: '198.51.100.200',
    body: {
      agent_id: 'aither',
      rating: 'up',
      inference_mode: 'hosted_free',
      latency_bucket: 'fast',
      tag: 'helpful',
      user_id: '999888777666555444',
      guild_id: '1470279244113510466',
      email: 'secret@private.example',
      message_text: 'Top secret DM contents',
      ip: '198.51.100.200',
    },
  })
  assert.equal(resUp.status, 201)
  const dUp = await resUp.json()
  assert.equal(dUp.ok, true)
  assert.equal(dUp.recorded, true)
  assert.equal(dUp.pii_stored, false)
  assert.deepEqual(dUp.stored_fields, ['agent_id', 'rating', 'inference_mode', 'latency_bucket', 'tag', 'created_at'])
  assert.equal(dUp.user_id, undefined)
  assert.equal(dUp.guild_id, undefined)
  assert.equal(dUp.message_text, undefined)

  // Also test "down" rating with minimal payload
  const resDown = await sendReq('POST', '/api/discord/feedback', {
    body: { agent_id: 'atlas', rating: 'down' },
  })
  assert.equal(resDown.status, 201)
  const dDown = await resDown.json()
  assert.equal(dDown.rating, 'down')
  assert.equal(dDown.pii_stored, false)

  // 5. Inspect real SQLite schema & stored row to prove ZERO PII columns or values exist
  const colsRes = await db.prepare('PRAGMA table_info(discord_anon_feedback)').all()
  const colNames = colsRes.results.map((c) => c.name)
  assert.deepEqual(colNames, ['id', 'agent_id', 'rating', 'inference_mode', 'latency_bucket', 'tag', 'created_at'])

  const storedRow = await db.prepare('SELECT * FROM discord_anon_feedback WHERE id = ?').bind(dUp.id).first()
  assert.ok(storedRow)
  const serialized = JSON.stringify(storedRow)
  assert.equal(serialized.includes('999888777666555444'), false)
  assert.equal(serialized.includes('1470279244113510466'), false)
  assert.equal(serialized.includes('secret@private.example'), false)
  assert.equal(serialized.includes('Top secret DM contents'), false)
  assert.equal(serialized.includes('198.51.100.200'), false)
  assert.equal(serialized.includes(sha256('198.51.100.200')), false)

  // Method check
  assert.equal((await sendReq('GET', '/api/discord/feedback')).status, 405)
})

test('OpenAPI, .well-known/mcp.json, and /mcp list_discord_agent_roster tool return expected schemas and filtered results', async () => {
  // 1. OpenAPI 3.1 documents all /api/discord/* endpoints and MCP tool
  const oaRes = await sendReq('GET', '/api/openapi.json')
  assert.equal(oaRes.status, 200)
  const oa = await oaRes.json()
  assert.ok(oa.paths['/api/discord/roster'] && oa.paths['/api/discord/roster'].get)
  assert.ok(oa.paths['/api/discord/servers/validate'] && oa.paths['/api/discord/servers/validate'].post)
  assert.ok(oa.paths['/api/discord/servers/mine'] && oa.paths['/api/discord/servers/mine'].get)
  assert.ok(oa.paths['/api/discord/servers/{guildId}/approve'] && oa.paths['/api/discord/servers/{guildId}/approve'].post)
  assert.ok(oa.paths['/api/discord/servers/{guildId}/reject'] && oa.paths['/api/discord/servers/{guildId}/reject'].post)
  assert.ok(oa.paths['/api/discord/servers/{guildId}/install'] && oa.paths['/api/discord/servers/{guildId}/install'].post)
  assert.ok(oa.paths['/api/discord/feedback'] && oa.paths['/api/discord/feedback'].post)
  assert.ok(oa.paths['/api/discord/servers'] && oa.paths['/api/discord/servers'].get)
  assert.ok(oa['x-mcp'].tools.some((t) => t.name === 'list_discord_agent_roster' && t.readOnly === true))

  // 2. /.well-known/mcp.json advertises list_discord_agent_roster
  const mdRes = await sendReq('GET', '/.well-known/mcp.json')
  assert.equal(mdRes.status, 200)
  const md = await mdRes.json()
  const toolSpec = md.tools.find((t) => t.name === 'list_discord_agent_roster')
  assert.ok(toolSpec)
  assert.deepEqual(toolSpec.inputSchema.properties.family.enum, [
    'core', 'engineering_security', 'research_docs', 'creative', 'revenue_ops',
  ])
  assert.equal(toolSpec.inputSchema.properties.free_only.type, 'boolean')

  // 3. /mcp tools/list & tools/call list_discord_agent_roster
  const listRes = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_discord_user_002',
    body: { jsonrpc: '2.0', id: 20, method: 'tools/list', params: {} },
  })
  assert.equal(listRes.status, 200)
  assert.ok((await listRes.json()).result.tools.some((t) => t.name === 'list_discord_agent_roster'))

  const fullCall = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_discord_user_002',
    body: { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'list_discord_agent_roster', arguments: {} } },
  })
  const fullJson = await fullCall.json()
  assert.equal(fullJson.result.isError, false)
  assert.equal(fullJson.result.structuredContent.agents.length, 22)
  assert.equal(fullJson.result.structuredContent.aither_free_eligibility.requires_owner_approval, true)

  const coreCall = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_discord_user_002',
    body: { jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'list_discord_agent_roster', arguments: { family: 'core' } } },
  })
  const coreJson = await coreCall.json()
  assert.equal(coreJson.result.isError, false)
  assert.deepEqual(coreJson.result.structuredContent.agents.map((a) => a.id), ['aither', 'atlas', 'demiurge', 'hermes'])

  const freeCall = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_discord_user_002',
    body: { jsonrpc: '2.0', id: 23, method: 'tools/call', params: { name: 'list_discord_agent_roster', arguments: { free_only: true } } },
  })
  const freeJson = await freeCall.json()
  assert.equal(freeJson.result.isError, false)
  assert.equal(freeJson.result.structuredContent.agents.length, 1)
  assert.equal(freeJson.result.structuredContent.agents[0].id, 'aither')

  const badCall = await sendReq('POST', '/mcp', {
    bearer: 'oaw_pat_stranger_discord_user_002',
    body: { jsonrpc: '2.0', id: 24, method: 'tools/call', params: { name: 'list_discord_agent_roster', arguments: { family: 'unknown_family' } } },
  })
  assert.equal((await badCall.json()).result.isError, true)
})

test('R2-GAP-02: Read-only PATs (normal user & site admin) are rejected 403 on all Discord mutation endpoints', async () => {
  const strangerGuild = '1561399233846972457'
  for (const tok of ['oaw_pat_stranger_discord_user_002', 'oaw_pat_david_discord_admin_ro_005']) {
    const vRes = await sendReq('POST', '/api/discord/servers/validate', {
      bearer: tok,
      body: { guild_id: '1671399233846972499', server_name: 'ReadOnly Blocked Guild' },
    })
    assert.equal(vRes.status, 403)
    assert.equal((await vRes.json()).error.code, 'insufficient_scope')

    const iRes = await sendReq('POST', `/api/discord/servers/${strangerGuild}/install`, {
      bearer: tok,
      body: { agents: ['aither'], inference_mode: 'hosted_free' },
    })
    assert.equal(iRes.status, 403)
    assert.equal((await iRes.json()).error.code, 'insufficient_scope')

    const aRes = await sendReq('POST', `/api/discord/servers/${strangerGuild}/approve`, {
      bearer: tok,
      body: { notes: 'Should not approve with read-only PAT' },
    })
    assert.equal(aRes.status, 403)
    assert.equal((await aRes.json()).error.code, 'insufficient_scope')

    const rRes = await sendReq('POST', `/api/discord/servers/${strangerGuild}/reject`, {
      bearer: tok,
      body: { notes: 'Should not reject with read-only PAT' },
    })
    assert.equal(rRes.status, 403)
    assert.equal((await rRes.json()).error.code, 'insufficient_scope')

    const fRes = await sendReq('POST', '/api/discord/feedback', {
      bearer: tok,
      body: { agent_id: 'aither', rating: 'up' },
    })
    assert.equal(fRes.status, 403)
    assert.equal((await fRes.json()).error.code, 'insufficient_scope')
  }
})
