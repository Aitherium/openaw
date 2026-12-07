// node --test cloudflare/openaw-app/test/workspace-gigs.test.mjs
// Exercises /gigs, /api/gigs/*, 90% openAW Builder / 10% Aitherium Foundation split,
// atomic claim/submit/approve auth gates, builder profile ledger, OpenAPI, and MCP tools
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

  const db = {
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
  return db
}

async function seedUser(db, id, login, token) {
  const tokenHash = createHash('sha256').update(token).digest('hex')
  await db.prepare('INSERT INTO users(id, login, name) VALUES(?,?,?)').bind(id, login, login).run()
  await db.prepare('INSERT INTO api_tokens(id, user_id, name, token_hash, scopes, expires_at) VALUES(?,?,?,?,?,?)')
    .bind(`tok_${id}`, id, 'test', tokenHash, 'read write', '2099-01-01T00:00:00.000Z').run()
}

const BUYER_TOK = 'oaw_pat_buyer_secret_token_1234567890'
const BUILDER_TOK = 'oaw_pat_builder_secret_token_12345678'
const OTHER_TOK = 'oaw_pat_other_secret_token_1234567890'

const db = makeSqliteD1()
after(() => db.close())

const env = {
  DB: db,
  APP_ORIGIN: ORIGIN,
  ADMIN_LOGINS: 'david'
}

const req = (path, init = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, { waitUntil() {} })

test('openAW Gigs: config, 90/10 Foundation split, atomic claim/submit/approve, and MCP tools', async () => {
  await db.exec(SCHEMA_SQL)
  await seedUser(db, 'u_buyer', 'buyer_co', BUYER_TOK)
  await seedUser(db, 'u_builder', 'alice_builder', BUILDER_TOK)
  await seedUser(db, 'u_other', 'bob_other', OTHER_TOK)

  // 1. /gigs page & /api/gigs/config return 200 with exact 90/10 Foundation split
  const pageRes = await req('/gigs')
  assert.equal(pageRes.status, 200)
  const pageHtml = await pageRes.text()
  assert.match(pageHtml, /openAW Gigs/i)

  const cfgRes = await req('/api/gigs/config')
  assert.equal(cfgRes.status, 200)
  const cfg = await cfgRes.json()
  assert.equal(cfg.foundation_split.foundation_fee_bps, 1000)
  assert.equal(cfg.foundation_split.foundation_fee_percent, 10)
  assert.equal(cfg.foundation_split.builder_share_percent, 90)
  const fullTier = cfg.tiers.find((t) => t.id === 'app_fullstack_brick')
  assert.equal(fullTier.budget_usd, 999)
  assert.equal(fullTier.builder_payout_usd, 899.1)
  assert.equal(fullTier.foundation_fee_usd, 99.9)

  // 2. Anonymous POST /api/gigs refused (401)
  const anonPost = await req('/api/gigs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Anon App', brief: 'Should fail without auth.' })
  })
  assert.equal(anonPost.status, 401)

  // 3. Buyer posts a $999 full-stack gig
  const postRes = await req('/api/gigs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BUYER_TOK}` },
    body: JSON.stringify({
      title: 'Solar Quote Studio',
      tier_id: 'app_fullstack_brick',
      brief: 'Build a solar installer quote calculator with SQLite persistence, PDF export, and composable aw* brick.'
    })
  })
  assert.equal(postRes.status, 201)
  const posted = await postRes.json()
  const gigId = posted.gig.id
  assert.equal(posted.gig.budget_cents, 99900)
  assert.equal(posted.gig.foundation_fee_cents, 9990)
  assert.equal(posted.gig.builder_payout_cents, 89910)
  assert.equal(posted.gig.brick_id, 'aw-solar-quote-studio')

  // 4. Builder registers Stripe Connect payout profile
  const profRes = await req('/api/gigs/builder/profile', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BUILDER_TOK}` },
    body: JSON.stringify({
      headline: 'Full-stack awdk agent builder',
      github_handle: 'alice-dev',
      skills: ['typescript', 'python', 'awdk'],
      stripe_connect_account_id: 'acct_1234567890ABCD'
    })
  })
  assert.equal(profRes.status, 200)
  const prof = await profRes.json()
  assert.equal(prof.profile.payouts_enabled, true)

  // 5. Alice claims gig; Bob double-claim is rejected (409)
  const claimRes = await req(`/api/gigs/${gigId}/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BUILDER_TOK}` },
    body: '{}'
  })
  assert.equal(claimRes.status, 200)
  assert.equal((await claimRes.json()).gig.status, 'claimed')

  const dupClaim = await req(`/api/gigs/${gigId}/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${OTHER_TOK}` },
    body: '{}'
  })
  assert.equal(dupClaim.status, 409)

  // 6. Bob cannot submit to Alice's gig (403); Alice submits GitHub repo + Pages + SHA-256
  const badSub = await req(`/api/gigs/${gigId}/submit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${OTHER_TOK}` },
    body: JSON.stringify({ repo_url: 'https://github.com/bob/fake' })
  })
  assert.equal(badSub.status, 403)

  const sha = 'a'.repeat(64)
  const subRes = await req(`/api/gigs/${gigId}/submit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BUILDER_TOK}` },
    body: JSON.stringify({
      repo_url: 'https://github.com/alice-dev/solar-quote-studio',
      pages_url: 'https://alice-dev.github.io/solar-quote-studio/',
      bundle_sha256: sha,
      notes: 'Clean-room verified + aw-solar-quote-studio brick tested.'
    })
  })
  assert.equal(subRes.status, 200)
  assert.equal((await subRes.json()).gig.status, 'in_review')

  // 7. Alice cannot self-approve (403); Buyer approves -> delivered + 90/10 ledger updated!
  const selfApprove = await req(`/api/gigs/${gigId}/approve`, {
    method: 'POST',
    headers: { authorization: `Bearer ${BUILDER_TOK}` }
  })
  assert.equal(selfApprove.status, 403)

  const approveRes = await req(`/api/gigs/${gigId}/approve`, {
    method: 'POST',
    headers: { authorization: `Bearer ${BUYER_TOK}` }
  })
  assert.equal(approveRes.status, 200)
  const approved = await approveRes.json()
  assert.equal(approved.gig.status, 'delivered')
  assert.equal(approved.payout_split.builder_payout_cents, 89910)
  assert.equal(approved.payout_split.foundation_fee_cents, 9990)
  assert.equal(approved.payout_split.builder_totals.completed_gigs, 1)
  assert.equal(approved.payout_split.builder_totals.total_earned_cents, 89910)
  assert.equal(approved.payout_split.builder_totals.foundation_contributed_cents, 9990)

  // 8. OpenAPI & MCP Streamable HTTP expose gigs_list
  const oa = await (await req('/api/openapi.json')).json()
  assert.ok(oa.paths['/api/gigs'])
  assert.ok(oa.paths['/api/gigs/{id}/claim'])

  const mcpRes = await req('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BUILDER_TOK}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'gigs_list', arguments: { status: 'delivered' } } })
  })
  assert.equal(mcpRes.status, 200)
  const mcpJson = await mcpRes.json()
  assert.match(JSON.stringify(mcpJson), /Solar Quote Studio/)
})
