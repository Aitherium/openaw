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

test('Aitherium Wallet /wallet HTML, /api/wallet, /api/wallet/ledger, and MCP openaw_wallet_status with real SQLite D1', async () => {
  const db = makeSqliteD1()
  after(() => db.close())
  await db.exec(SCHEMA_SQL)

  // Seed GitHub-only user + session cookie + PAT
  const ghSession = 'sess_github_only_token_0123456789abcdef'
  const ghPat = 'oaw_pat_github_user_token_0123456789abcdef'
  await db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)')
    .bind('usr_gh', 424242, 'octobuilder', 'Octo Builder').run()
  await db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)')
    .bind(sha256(ghSession), 'usr_gh', '2099-01-01T00:00:00.000Z').run()
  await db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)')
    .bind('tok_gh', 'usr_gh', 'pat', sha256(ghPat), 'read write', '2099-01-01T00:00:00.000Z').run()

  // Seed Aitherium OIDC session-only user (negative synthetic github_id)
  const aithSession = 'sess_aither_only_token_0123456789abcdef'
  await db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)')
    .bind('usr_aith_cookie', -998877, 'aither_web', 'Aither Web User').run()
  await db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)')
    .bind(sha256(aithSession), 'usr_aith_cookie', '2099-01-01T00:00:00.000Z').run()

  // Seed hub project so upsertAitheriumUser succeeds cleanly
  await db.prepare('INSERT INTO projects (id, slug, name, is_hub) VALUES (?,?,?,1)')
    .bind('prj_hub', 'openaw', 'openAW').run()

  const aitherBearer = 'atk_live_device_flow_opaque_bearer_token_9876543210abcdef_secret'
  const seenCalls = []
  let forceGatewayError = false

  const mockFetch = async (url, init = {}) => {
    const u = String(url)
    const hdrs = new Headers(init.headers || {})
    seenCalls.push({
      url: u,
      auth: hdrs.get('authorization'),
      ua: hdrs.get('user-agent')
    })

    // Simulate AitherIdentity RFC 8628 device-flow behavior:
    // /oidc/userinfo returns 401 for opaque device-flow tokens; /auth/me returns 200.
    if (u === 'https://idp.aitherium.com/identity/oidc/userinfo') {
      return new Response(JSON.stringify({ error: 'invalid_token' }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
    }
    if (u === 'https://idp.aitherium.com/identity/auth/me') {
      if (hdrs.get('authorization') === `Bearer ${aitherBearer}`) {
        return new Response(JSON.stringify({
          id: 'idp_usr_77',
          username: 'sovereign_dev',
          display_name: 'Sovereign Dev',
          email: 'dev@aitherium.com'
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
    }

    if (u === `${GATEWAY}/v1/wallet`) {
      if (forceGatewayError) {
        return new Response(JSON.stringify({ error: 'upstream_down' }), {
          status: 503,
          headers: { 'content-type': 'application/json' }
        })
      }
      assert.equal(hdrs.get('authorization'), `Bearer ${aitherBearer}`)
      assert.equal(hdrs.get('user-agent'), 'openaw-worker/1.0')
      return new Response(JSON.stringify({
        user_id: 'idp_usr_77',
        balance: 24500,
        plan: 'pro',
        bought: 20000,
        earned: 3500,
        granted: 5000,
        spent: 4000,
        other: 0,
        unreconciled: 0,
        ledger_rows: 12,
        credits_per_usd: 1000,
        buy: {
          card: 'https://shop.aitherium.com/?category=credits',
          x402_quote: `${GATEWAY}/v1/billing/x402/quote`,
          x402_topup: `${GATEWAY}/v1/billing/x402/topup`
        },
        pool: {
          org_id: 'org_aitherium',
          balance: 150000,
          member_cap: 50000,
          member_spent: 4000,
          member_remaining: 46000,
          org_cap: 500000,
          org_spent: 22000
        },
        smart_wallet: {
          provider: 'lazorkit_v1',
          cluster: 'devnet',
          program_id: '4h3XoNReAgEcHVxcZ8sw2aufi9MTr7BbvYYjzjWDyDxS',
          wallet_pda: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
          vault_pda: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
          authority_id_hash: 'sha256_auth_abc123',
          label: 'Primary Passkey Wallet',
          linked_at: '2026-12-26T14:20:00+00:00',
          updated_at: '2026-12-26T14:20:00+00:00',
          private_key: 'MUST_NEVER_APPEAR_IN_OUTPUT',
          active_sessions: [
            {
              session_pda: '3nT2vR5pQ8kMmN4xYzW7aBcDeFgHhJkKmNpPqRsTuVwX',
              session_pubkey: '5yU9wS4rT7mNpQ2zXaY8bCdEfGhJjKmMnPpQrStUvWxY',
              wallet_pda: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
              cluster: 'devnet',
              expires_at: '2027-01-10T14:20:00+00:00',
              max_usdc: 25.0,
              mint: 'USDC',
              label: 'Coding Agent Session',
              allowed_programs: ['4h3XoNReAgEcHVxcZ8sw2aufi9MTr7BbvYYjzjWDyDxS'],
              status: 'active',
              created_at: '2026-12-26T14:20:00+00:00',
              revoked_at: null,
              secret_key: 'ALSO_STRIP'
            },
            {
              session_pda: '6zV1xT5sU8nPqR3aYbZ9cDeFgHhJkKmNpPqRsTuVwXyZ',
              session_pubkey: '8aW2yU6tV9pQrS4bZcA1dEfGhJjKmMnPpQrStUvWxYz2',
              wallet_pda: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
              cluster: 'devnet',
              expires_at: '2027-01-15T14:20:00+00:00',
              max_usdc: 50.0,
              mint: 'USDC',
              label: 'Research Swarm Cap',
              allowed_programs: [],
              status: 'active',
              created_at: '2026-12-26T14:25:00+00:00',
              revoked_at: null
            }
          ]
        }
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }

    if (u.startsWith(`${GATEWAY}/v1/wallet/ledger`)) {
      assert.equal(hdrs.get('authorization'), `Bearer ${aitherBearer}`)
      assert.equal(hdrs.get('user-agent'), 'openaw-worker/1.0')
      return new Response(JSON.stringify({
        user_id: 'idp_usr_77',
        events: [
          {
            id: 'led_101',
            at: '2026-12-26T10:15:00Z',
            type: 'x402_settle',
            bucket: 'bought',
            delta: 10000,
            balance_after: 24500,
            usd: 10.0,
            method: 'x402_usdc_base',
            details: { tx_hash: '0xabc123', api_key: 'SHOULD_STRIP', secret: 'NOPE', email: 'hide@me' }
          },
          {
            id: 'led_100',
            at: '2026-12-25T21:00:00Z',
            type: 'inference_usage',
            bucket: 'spent',
            delta: -500,
            balance_after: 14500,
            usd: 0.5,
            method: 'acta_hold',
            details: { model: 'aitherzeal-35b' }
          }
        ],
        next: '2026-12-25T21:00:00Z'
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }

    throw new Error(`Unexpected fetch URL in wallet test: ${u}`)
  }

  const origFetch = globalThis.fetch
  globalThis.fetch = mockFetch
  after(() => { globalThis.fetch = origFetch })

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    WALLET_GATEWAY_ORIGIN: GATEWAY
  }
  const ctx = { waitUntil() {} }

  // 1. GET & HEAD /wallet HTML (Obsidian UI, zero inline scripts, top-up + x402 + adk wallet CLI)
  const pageRes = await worker.fetch(new Request(`${ORIGIN}/wallet`), env, ctx)
  assert.equal(pageRes.status, 200)
  assert.match(pageRes.headers.get('content-type') || '', /text\/html/i)
  const html = await pageRes.text()
  assert.match(html, /Wallet &amp; Credits/)
  assert.match(html, /\/copilot\.css/)
  assert.match(html, /\/constellation-bar\.js/)
  assert.match(html, /\/api\/wallet\/client\.js/)
  assert.match(html, /https:\/\/shop\.aitherium\.com\/\?category=credits/)
  assert.match(html, /x402/i)
  assert.match(html, /adk wallet/)
  assert.match(html, /openaw_wallet_status/)
  assert.match(html, /Passkey Smart Wallet &amp; Agent Session Keys/)
  assert.match(html, /Manage Passkey Wallet &amp; Sessions on Aionyn/)
  // Ensure strict CSP compliance: no inline <script> tags without src
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i)
  // Ensure openaw.org NEVER mints WebAuthn passkeys (RP ID stays anchored on Aionyn)
  assert.doesNotMatch(html, /navigator\.credentials\.create/i)

  const headRes = await worker.fetch(new Request(`${ORIGIN}/wallet`, { method: 'HEAD' }), env, ctx)
  assert.equal(headRes.status, 200)
  assert.equal(await headRes.text(), '')

  // 2. GET /api/wallet/client.js serves JS (including read-only Vault PDA + sessions display, zero WebAuthn create)
  const jsRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet/client.js`), env, ctx)
  assert.equal(jsRes.status, 200)
  assert.match(jsRes.headers.get('content-type') || '', /javascript/i)
  const clientJs = await jsRes.text()
  assert.match(clientJs, /\/api\/wallet\/ledger/)
  assert.match(clientJs, /Copy Vault PDA/)
  assert.match(clientJs, /Manage Passkey Wallet &amp; Sessions on Aionyn/)
  assert.doesNotMatch(clientJs, /navigator\.credentials\.create/i)

  // 3. Unauthenticated /api/wallet and /api/wallet/ledger fail closed with 401 JSON
  for (const path of ['/api/wallet', '/api/wallet/ledger']) {
    const r = await worker.fetch(new Request(`${ORIGIN}${path}`), env, ctx)
    assert.equal(r.status, 401, `${path} must return 401 when unauthenticated`)
    assert.match(r.headers.get('content-type') || '', /application\/json/i)
    const j = await r.json()
    assert.equal(j.error && j.error.code, 'unauthorized')
  }

  // 4. Disallowed method on /api/wallet returns 405
  const postRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet`, { method: 'POST' }), env, ctx)
  assert.equal(postRes.status, 405)

  // 5. GitHub-only session cookie returns structured linked:false state (no crash, no gateway call)
  const callsBeforeGh = seenCalls.length
  const ghRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet`, {
    headers: { cookie: `__Host-oaw_s=${ghSession}` }
  }), env, ctx)
  assert.equal(ghRes.status, 200)
  const ghBody = await ghRes.json()
  assert.equal(ghBody.ok, true)
  assert.equal(ghBody.linked, false)
  assert.equal(ghBody.auth_provider, 'github_only')
  assert.equal(ghBody.user.login, 'octobuilder')
  assert.equal(ghBody.link_instructions.web_sso_url, '/auth/aitherium/start')
  assert.equal(ghBody.link_instructions.cli_login, 'adk login')
  assert.equal(seenCalls.length, callsBeforeGh, 'GitHub-only session must not call wallet gateway')

  const ghLedgerRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet/ledger`, {
    headers: { cookie: `__Host-oaw_s=${ghSession}` }
  }), env, ctx)
  assert.equal(ghLedgerRes.status, 200)
  const ghLedger = await ghLedgerRes.json()
  assert.equal(ghLedger.linked, false)
  assert.deepEqual(ghLedger.events, [])

  // 6. Aitherium session cookie without Bearer token returns clean linked:false state
  const aithCookieRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet`, {
    headers: { cookie: `__Host-oaw_s=${aithSession}` }
  }), env, ctx)
  assert.equal(aithCookieRes.status, 200)
  const aithCookieBody = await aithCookieRes.json()
  assert.equal(aithCookieBody.linked, false)
  assert.equal(aithCookieBody.auth_provider, 'aitherium_session')

  // 7. openAW PAT (oaw_pat_*) returns linked:false and NEVER forwards PAT to gateway
  const callsBeforePat = seenCalls.length
  const patRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet`, {
    headers: { authorization: `Bearer ${ghPat}` }
  }), env, ctx)
  assert.equal(patRes.status, 200)
  const patText = await patRes.text()
  assert.equal(patText.includes(ghPat), false, 'Response must never leak oaw_pat token')
  const patBody = JSON.parse(patText)
  assert.equal(patBody.linked, false)
  assert.equal(patBody.auth_provider, 'openaw_pat')
  assert.equal(seenCalls.length, callsBeforePat, 'openAW PAT must never be forwarded to gateway')

  // 8. AitherIdentity Bearer token proxies /v1/wallet cleanly and never leaks token
  const wRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet`, {
    headers: { authorization: `Bearer ${aitherBearer}` }
  }), env, ctx)
  assert.equal(wRes.status, 200)
  const wText = await wRes.text()
  assert.equal(wText.includes(aitherBearer), false, 'Response must never leak AitherIdentity Bearer token')
  const w = JSON.parse(wText)
  assert.equal(w.ok, true)
  assert.equal(w.linked, true)
  assert.equal(w.balance, 24500)
  assert.equal(w.balance_usd, 24.5)
  assert.equal(w.credits_per_usd, 1000)
  assert.equal(w.plan, 'pro')
  assert.equal(w.bought, 20000)
  assert.equal(w.earned, 3500)
  assert.equal(w.granted, 5000)
  assert.equal(w.spent, 4000)
  assert.equal(w.breakdown.bought, 20000)
  assert.equal(w.buy.card, 'https://shop.aitherium.com/?category=credits')
  assert.equal(w.x402.asset, 'USDC')
  assert.equal(w.pool.org_id, 'org_aitherium')
  assert.equal(w.pool.balance, 150000)
  // LazorKit v1 read-only smart_wallet normalization + secret stripping
  assert.equal(wText.includes('MUST_NEVER_APPEAR_IN_OUTPUT'), false, 'Smart wallet secret fields must be stripped')
  assert.equal(wText.includes('ALSO_STRIP'), false, 'Session secret fields must be stripped')
  assert.ok(w.smart_wallet)
  assert.equal(w.smart_wallet.provider, 'lazorkit_v1')
  assert.equal(w.smart_wallet.cluster, 'devnet')
  assert.equal(w.smart_wallet.program_id, '4h3XoNReAgEcHVxcZ8sw2aufi9MTr7BbvYYjzjWDyDxS')
  assert.equal(w.smart_wallet.vault_pda, '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin')
  assert.notEqual(w.smart_wallet.vault_pda, w.smart_wallet.wallet_pda)
  assert.equal(w.smart_wallet.active_sessions_count, 2)
  assert.equal(w.smart_wallet.active_sessions_total_cap_usdc, 75)
  assert.equal(w.smart_wallet.manage_url, 'https://aitherium.com/aionyn')
  assert.equal(w.smart_wallet.private_key, undefined)
  assert.equal(w.smart_wallet.active_sessions[0].secret_key, undefined)

  // Guardrail: normalizeSmartWallet rejects vault_pda === wallet_pda
  assert.equal(normalizeSmartWallet({
    provider: 'lazorkit_v1',
    cluster: 'devnet',
    wallet_pda: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    vault_pda: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
  }), null)

  // 9. GET /api/wallet/ledger?limit=10&before=... proxies cleanly & strips sensitive detail keys
  const lRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet/ledger?limit=10&before=2026-12-26T12:00:00Z`, {
    headers: { authorization: `Bearer ${aitherBearer}` }
  }), env, ctx)
  assert.equal(lRes.status, 200)
  const lText = await lRes.text()
  assert.equal(lText.includes(aitherBearer), false)
  assert.equal(lText.includes('SHOULD_STRIP'), false)
  assert.equal(lText.includes('hide@me'), false)
  const ledger = JSON.parse(lText)
  assert.equal(ledger.ok, true)
  assert.equal(ledger.linked, true)
  assert.equal(ledger.events.length, 2)
  assert.equal(ledger.events[0].id, 'led_101')
  assert.equal(ledger.events[0].bucket, 'bought')
  assert.equal(ledger.events[0].details.tx_hash, '0xabc123')
  assert.equal(ledger.events[0].details.api_key, undefined)
  assert.equal(ledger.next, '2026-12-25T21:00:00Z')
  const ledgerCall = seenCalls.find((c) => c.url.includes('/v1/wallet/ledger'))
  assert.ok(ledgerCall && ledgerCall.url.includes('limit=10') && ledgerCall.url.includes('before=2026-12-26T12%3A00%3A00Z'))

  // 10. Upstream gateway 503 returns clean 502 JSON without leaking token
  forceGatewayError = true
  const errRes = await worker.fetch(new Request(`${ORIGIN}/api/wallet`, {
    headers: { authorization: `Bearer ${aitherBearer}` }
  }), env, ctx)
  forceGatewayError = false
  assert.equal(errRes.status, 502)
  const errText = await errRes.text()
  assert.equal(errText.includes(aitherBearer), false)
  const errJson = JSON.parse(errText)
  assert.equal(errJson.error && errJson.error.code, 'wallet_gateway_error')

  // 11. OpenAPI advertises /api/wallet, /api/wallet/ledger, and x-mcp openaw_wallet_status
  const oaRes = await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), env, ctx)
  assert.equal(oaRes.status, 200)
  const oa = await oaRes.json()
  assert.ok(oa.paths['/api/wallet'] && oa.paths['/api/wallet'].get)
  assert.ok(oa.paths['/api/wallet/ledger'] && oa.paths['/api/wallet/ledger'].get)
  assert.ok(oa['x-mcp'].tools.some((t) => t.name === 'openaw_wallet_status'))

  // 12. MCP tools/list & tools/call openaw_wallet_status with AitherIdentity Bearer token
  const mcpListRes = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${aitherBearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
  }), env, ctx)
  assert.equal(mcpListRes.status, 200)
  const mcpList = await mcpListRes.json()
  assert.ok(mcpList.result.tools.some((t) => t.name === 'openaw_wallet_status'))

  const mcpCallRes = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${aitherBearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'openaw_wallet_status', arguments: { include_ledger: true, ledger_limit: 5 } }
    })
  }), env, ctx)
  assert.equal(mcpCallRes.status, 200)
  const mcpCallText = await mcpCallRes.text()
  assert.equal(mcpCallText.includes(aitherBearer), false, 'MCP response must never leak Bearer token')
  const mcpCall = JSON.parse(mcpCallText)
  assert.equal(mcpCall.result.isError, false)
  const sc = mcpCall.result.structuredContent
  assert.equal(sc.linked, true)
  assert.equal(sc.balance, 24500)
  assert.equal(sc.plan, 'pro')
  assert.equal(sc.smart_wallet.provider, 'lazorkit_v1')
  assert.equal(sc.smart_wallet.vault_pda, '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin')
  assert.equal(sc.smart_wallet.active_sessions_count, 2)
  assert.equal(sc.smart_wallet.active_sessions_total_cap_usdc, 75)
  assert.equal(Array.isArray(sc.ledger), true)
  assert.equal(sc.ledger.length, 2)

  // 13. MCP tools/call openaw_wallet_status with openAW PAT returns linked:false gracefully
  const mcpPatRes = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ghPat}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'openaw_wallet_status', arguments: {} }
    })
  }), env, ctx)
  assert.equal(mcpPatRes.status, 200)
  const mcpPat = await mcpPatRes.json()
  assert.equal(mcpPat.result.isError, false)
  assert.equal(mcpPat.result.structuredContent.linked, false)
  assert.equal(mcpPat.result.structuredContent.auth_provider, 'openaw_pat')

  // 14. Public nav surfaces include /wallet links
  const indexHtml = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8')
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  assert.ok(indexHtml.includes('href="/wallet"'), 'public/index.html should link to /wallet')
  assert.ok(appJs.includes('href="/wallet"'), 'public/app.js should link to /wallet')
})
