// node --test test/mesh-trust-federation.test.mjs
// Real SQLite D1 tests for Tier-1 Headscale per-tenant user & tag isolation,
// safe merge-only ACL policy reconciliation (with unpolicied_headscale_guard),
// two-sided trust invite handshake (/mesh/trust/:token), bilateral kill-switch,
// mutual cross-mesh A2A discovery, and pull-bridge task lifecycle.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
import worker from '../src/worker.js'
import {
  ensureHeadscaleTenantUser,
  ensureMeshSchema,
  mintHeadscalePreauthKey,
  normalizeTenantIdentity,
  reconcileHeadscaleLinkedMeshPolicy
} from '../src/workspace-mesh.js'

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

async function seedUser(db, id, login, token, sessionId = null) {
  const tokenHash = createHash('sha256').update(token).digest('hex')
  await db.prepare('INSERT INTO users(id, login, name) VALUES(?,?,?)').bind(id, login, login).run()
  await db.prepare('INSERT INTO api_tokens(id, user_id, name, token_hash, scopes, expires_at) VALUES(?,?,?,?,?,?)')
    .bind(`tok_${id}`, id, 'test', tokenHash, 'read write', '2099-01-01T00:00:00.000Z').run()
  if (sessionId) {
    const sessHash = createHash('sha256').update(sessionId).digest('hex')
    await db.prepare('INSERT INTO sessions(id_hash, user_id, expires_at) VALUES(?,?,?)')
      .bind(sessHash, id, '2099-01-01T00:00:00.000Z').run()
  }
}

function makeMockHeadscale({ initialPolicy = null, rawPolicyMode = false, failUserCreate = false, userCreateConflict = false } = {}) {
  const users = new Map()
  const mintedKeys = []
  const calls = []
  let currentPolicy = initialPolicy !== null ? JSON.parse(JSON.stringify(initialPolicy)) : null
  let nextUid = 1

  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const method = String(init.method || 'GET').toUpperCase()
    const bodyText = init.body ? String(init.body) : ''
    let bodyJson = null
    if (bodyText) {
      try { bodyJson = JSON.parse(bodyText) } catch {}
    }
    calls.push({ method, path: u.pathname, body: bodyJson, auth: init.headers?.authorization || '' })

    if (u.pathname === '/api/v1/user' && method === 'GET') {
      return new Response(JSON.stringify({ users: Array.from(users.values()) }), { status: 200 })
    }
    if (u.pathname === '/api/v1/user' && method === 'POST') {
      if (failUserCreate) {
        return new Response('internal headscale db error', { status: 500 })
      }
      if (userCreateConflict) {
        return new Response('user already exists', { status: 500 })
      }
      const name = String(bodyJson?.name || '')
      if (users.has(name)) return new Response('user already exists', { status: 409 })
      const rec = { id: String(nextUid++), name }
      users.set(name, rec)
      return new Response(JSON.stringify({ user: rec }), { status: 200 })
    }
    if (u.pathname === '/api/v1/preauthkey' && method === 'POST') {
      const key = `hskey_${bodyJson.user}_${mintedKeys.length + 1}`
      mintedKeys.push({ ...bodyJson, key })
      return new Response(JSON.stringify({ preAuthKey: { key, user: bodyJson.user, aclTags: bodyJson.aclTags } }), { status: 200 })
    }
    if (u.pathname === '/api/v1/policy' && method === 'GET') {
      if (currentPolicy === null) {
        return new Response(JSON.stringify({ policy: '', updatedAt: null }), { status: 200 })
      }
      if (typeof currentPolicy === 'string') {
        return new Response(JSON.stringify({ policy: currentPolicy, updatedAt: '2026-01-01T00:00:00Z' }), { status: 200 })
      }
      if (rawPolicyMode) {
        return new Response(JSON.stringify(currentPolicy), { status: 200 })
      }
      return new Response(JSON.stringify({ policy: JSON.stringify(currentPolicy), updatedAt: '2026-01-01T00:00:00Z' }), { status: 200 })
    }
    if (u.pathname === '/api/v1/policy' && method === 'PUT') {
      const parsed = typeof bodyJson?.policy === 'string' ? JSON.parse(bodyJson.policy) : bodyJson
      currentPolicy = parsed
      return new Response(JSON.stringify({ policy: JSON.stringify(currentPolicy), updatedAt: new Date().toISOString() }), { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }

  return {
    fetchImpl,
    users,
    mintedKeys,
    calls,
    getPolicy: () => currentPolicy,
    setPolicy: (p) => { currentPolicy = p }
  }
}

const ALICE_TOK = 'oaw_pat_alice_federation_secret_11111'
const BOB_TOK = 'oaw_pat_bob_federation_secret_222222'
const CAROL_TOK = 'oaw_pat_carol_federation_secret_3333'
const BOB_SESS = 'sess_bob_cookie_secret_444444444444'

const db = makeSqliteD1()
const ctx = { waitUntil: () => {} }

async function reqJson(env, path, { method = 'GET', token = null, cookie = null, csrf = false, body = null } = {}) {
  const headers = { 'user-agent': 'openaw-federation-test/1.0' }
  if (token) headers.authorization = `Bearer ${token}`
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (csrf) headers['x-openaw-csrf'] = '1'
  if (body !== null) headers['content-type'] = 'application/json'
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined
    }),
    env,
    ctx
  )
  const text = await res.text()
  let data = null
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data, headers: res.headers }
}

after(() => db.close())

test('1. Legacy DB migration: ensureMeshSchema idempotently adds bilateral trust columns and invite table', async () => {
  const legacyDb = makeSqliteD1()
  try {
    await legacyDb.exec(`
      CREATE TABLE openaw_mesh_planes (
        id TEXT PRIMARY KEY,
        owner_user_id TEXT NOT NULL,
        owner_login TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        server_url TEXT NOT NULL,
        cidr TEXT NOT NULL,
        dns_domain TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'sovereign',
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT '',
        UNIQUE(owner_user_id, name)
      );
      CREATE TABLE openaw_mesh_trusts (
        id TEXT PRIMARY KEY,
        owner_user_id TEXT NOT NULL,
        owner_login TEXT NOT NULL DEFAULT '',
        label TEXT NOT NULL DEFAULT '',
        source_plane_id TEXT NOT NULL,
        target_plane_id TEXT NOT NULL,
        direction TEXT NOT NULL DEFAULT 'one_way',
        allowed_ports_json TEXT NOT NULL DEFAULT '["22"]',
        killswitch_active INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT,
        created_at TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO openaw_mesh_trusts (id, owner_user_id, owner_login, label, source_plane_id, target_plane_id)
      VALUES ('trs_legacy1', 'u_1', 'legacy', 'Old Trust', 'pln_a', 'pln_b');
    `)
    await ensureMeshSchema(legacyDb)
    // Second call must be a clean idempotent no-op
    await ensureMeshSchema(legacyDb)

    const row = await legacyDb.prepare(
      "SELECT id, peer_user_id, peer_login, direction, invite_id, scopes_json, killswitched_by, policy_applied_at FROM openaw_mesh_trusts WHERE id = 'trs_legacy1'"
    ).first()
    assert.equal(row.id, 'trs_legacy1')
    assert.equal(row.peer_user_id, '')
    assert.equal(row.peer_login, '')
    assert.equal(row.direction, 'one_way')
    assert.equal(row.invite_id, '')
    assert.equal(row.killswitched_by, '')
    assert.equal(row.policy_applied_at, null)

    const invTable = await legacyDb.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='openaw_mesh_trust_invites'"
    ).first()
    assert.equal(invTable.name, 'openaw_mesh_trust_invites')
  } finally {
    legacyDb.close()
  }
})

test('2. Tier-1 Headscale per-tenant user & tag isolation (Athena CRITICAL #2)', async () => {
  // Normalization prevents double-prefixing
  assert.deepEqual(normalizeTenantIdentity('acme'), { slug: 'acme', user: 'tenant-acme', tag: 'tag:tenant-acme' })
  assert.deepEqual(normalizeTenantIdentity('tenant-acme'), { slug: 'acme', user: 'tenant-acme', tag: 'tag:tenant-acme' })
  assert.deepEqual(normalizeTenantIdentity('tag:tenant-acme'), { slug: 'acme', user: 'tenant-acme', tag: 'tag:tenant-acme' })

  // Offline / mock mode stays backward-compatible
  const offUser = await ensureHeadscaleTenantUser({}, 'acme')
  assert.equal(offUser.ok, false)
  assert.equal(offUser.reason, 'bridge_disabled')
  const offKey = await mintHeadscalePreauthKey({}, 'tag:tenant-acme', 24, { tenantSlug: 'acme' })
  assert.equal(offKey.live, false)
  assert.equal(offKey.key, null)

  // Live bridge: provisions tenant-acme, idempotent second call, mints key strictly under tenant-acme
  const hs = makeMockHeadscale()
  const hsEnv = {
    HEADSCALE_API_URL: 'https://hs.test.aitherium.com',
    HEADSCALE_API_KEY: 'hs_admin_secret_test',
    HEADSCALE_FETCH: hs.fetchImpl
  }

  const u1 = await ensureHeadscaleTenantUser(hsEnv, 'acme-labs')
  assert.equal(u1.ok, true)
  assert.equal(u1.created, true)
  assert.equal(u1.user, 'tenant-acme-labs')
  assert.equal(u1.tag, 'tag:tenant-acme-labs')

  const u2 = await ensureHeadscaleTenantUser(hsEnv, 'tenant-acme-labs')
  assert.equal(u2.ok, true)
  assert.equal(u2.created, false)
  assert.equal(hs.calls.filter((c) => c.path === '/api/v1/user' && c.method === 'POST').length, 1)

  const minted = await mintHeadscalePreauthKey(hsEnv, 'tag:tenant-beta', 12, {
    tenantSlug: 'beta',
    ephemeral: true
  })
  assert.equal(minted.live, true)
  assert.equal(minted.user, 'tenant-beta')
  assert.deepEqual(minted.acl_tags, ['tag:tenant-beta'])
  assert.equal(minted.ephemeral, true)
  assert.equal(hs.mintedKeys.length, 1)
  assert.equal(hs.mintedKeys[0].user, 'tenant-beta')
  assert.notEqual(hs.mintedKeys[0].user, 'aither', 'Must NEVER mint tenant keys under shared aither user')
  assert.deepEqual(hs.mintedKeys[0].aclTags, ['tag:tenant-beta'])
  assert.equal(hs.mintedKeys[0].ephemeral, true)

  // 409/500 "already exists" treated as idempotent success
  const hsConflict = makeMockHeadscale({ userCreateConflict: true })
  const uConf = await ensureHeadscaleTenantUser({ ...hsEnv, HEADSCALE_FETCH: hsConflict.fetchImpl }, 'gamma')
  assert.equal(uConf.ok, true)
  assert.equal(uConf.user, 'tenant-gamma')

  // Fail-closed: if tenant user provisioning fails, NEVER fall back to shared aither user
  const hsFail = makeMockHeadscale({ failUserCreate: true })
  const failedMint = await mintHeadscalePreauthKey(
    { ...hsEnv, HEADSCALE_FETCH: hsFail.fetchImpl },
    'tag:tenant-delta',
    24,
    { tenantSlug: 'delta' }
  )
  assert.equal(failedMint.live, false)
  assert.equal(failedMint.key, null)
  assert.equal(hsFail.mintedKeys.length, 0)
})

test('3. Seed users & full Two-Sided Trust Invite -> Accept -> SSR Page -> Safe Policy Reconciler -> Mutual A2A Pull-Bridge -> Peer Kill-Switch', async () => {
  await db.exec(SCHEMA_SQL)
  await seedUser(db, 'u_alice', 'alice', ALICE_TOK)
  await seedUser(db, 'u_bob', 'bob', BOB_TOK, BOB_SESS)
  await seedUser(db, 'u_carol', 'carol', CAROL_TOK)

  // Start with UNPOLICIED Headscale (empty policy) to verify critical unpolicied_headscale_guard
  const hs = makeMockHeadscale({ initialPolicy: null })
  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    HEADSCALE_API_URL: 'https://hs.test.aitherium.com',
    HEADSCALE_API_KEY: 'hs_admin_secret_test',
    HEADSCALE_FETCH: hs.fetchImpl
  }

  // ── A. Create Trust Invite input validation & closed scope allowlist ──
  assert.equal((await reqJson(env, '/api/mesh/trusts/invite', { method: 'POST', body: {} })).status, 401)
  assert.equal(
    (await reqJson(env, '/api/mesh/trusts/invite', { method: 'POST', cookie: BOB_SESS, body: {} })).status,
    403,
    'Cookie mutation without X-OpenAW-CSRF: 1 must be rejected'
  )
  const badDir = await reqJson(env, '/api/mesh/trusts/invite', {
    method: 'POST',
    token: ALICE_TOK,
    body: { direction: 'any_way' }
  })
  assert.equal(badDir.status, 400)
  assert.equal(badDir.data.error.code, 'invalid_direction')

  const badScope = await reqJson(env, '/api/mesh/trusts/invite', {
    method: 'POST',
    token: ALICE_TOK,
    body: { direction: 'mutual', scopes: ['a2a', 'root_shell'] }
  })
  assert.equal(badScope.status, 400)
  assert.equal(badScope.data.error.code, 'invalid_scopes')

  const badExp = await reqJson(env, '/api/mesh/trusts/invite', {
    method: 'POST',
    token: ALICE_TOK,
    body: { direction: 'mutual', scopes: ['a2a'], expires_in_hours: 999 }
  })
  assert.equal(badExp.status, 400)
  assert.equal(badExp.data.error.code, 'invalid_expiry')

  // Alice creates a mutual trust invite restricted to @bob (auto-creates Alice's plane!)
  const invRes = await reqJson(env, '/api/mesh/trusts/invite', {
    method: 'POST',
    token: ALICE_TOK,
    body: {
      direction: 'mutual',
      scopes: ['a2a', 'mcp'],
      grantee_login: 'bob',
      label: 'Alice <-> Bob Research Trust',
      expires_in_hours: 48
    }
  })
  assert.equal(invRes.status, 201)
  assert.equal(invRes.data.ok, true)
  const inviteToken = invRes.data.token
  assert.match(inviteToken, /^mtr_[a-f0-9]{32}$/)
  assert.equal(invRes.data.invite_url, `${ORIGIN}/mesh/trust/${inviteToken}`)
  assert.equal(invRes.data.cli_command, `adk join ${ORIGIN}/mesh/trust/${inviteToken}`)
  assert.equal(invRes.data.invite.direction, 'mutual')
  assert.deepEqual(invRes.data.invite.scopes, ['a2a', 'mcp'])
  assert.deepEqual(invRes.data.invite.allowed_ports, ['8080', '8182', '8488', '8790'])
  assert.equal(invRes.data.invite.source_plane.tenant_tag, 'tag:tenant-alice')

  // Verify raw token is NEVER stored in DB (only SHA-256 hash)
  const dbInv = await db.prepare('SELECT * FROM openaw_mesh_trust_invites WHERE id = ?').bind(invRes.data.invite.id).first()
  assert.ok(dbInv && dbInv.token_hash && dbInv.token_hash !== inviteToken)
  assert.equal(JSON.stringify(dbInv).includes(inviteToken), false)

  // ── B. Safe public preview + CSP-safe SSR /mesh/trust/:token page ──
  const preview = await reqJson(env, `/api/mesh/trusts/invites/${inviteToken}`)
  assert.equal(preview.status, 200)
  assert.equal(preview.data.acceptable, true)
  assert.equal(preview.data.invite.inviter_login, 'alice')
  assert.equal(preview.data.invite.source_plane.cidr, '100.65.0.0/16')
  assert.equal(preview.data.invite.source_plane.tenant_tag, 'tag:tenant-alice')
  assert.equal(preview.data.invite.token_hash, undefined)

  const ssrRes = await worker.fetch(new Request(`${ORIGIN}/mesh/trust/${inviteToken}`), env, ctx)
  assert.equal(ssrRes.status, 200)
  const ssrHtml = await ssrRes.text()
  assert.match(ssrHtml, /data-mesh-trust-token="mtr_/)
  assert.match(ssrHtml, /adk join https:\/\/openaw-preview\.aitherium\.com\/mesh\/trust\/mtr_/)
  assert.match(ssrHtml, /@alice/)
  assert.match(ssrHtml, /Mutual \(Bi-Directional\)/)
  assert.doesNotMatch(ssrHtml, /\bon[a-z]+\s*=/i, 'SSR /mesh/trust page must have ZERO inline event handlers')
  const ssrScripts = [...ssrHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  assert.equal(ssrScripts.length, 1)
  assert.match(ssrScripts[0][1], /src="\/mesh\.js\?v=/)
  assert.equal(ssrScripts[0][2].trim(), '')
  const csp = ssrRes.headers.get('content-security-policy') || ''
  assert.ok(csp && !((csp.match(/script-src[^;]*/) || [''])[0]).includes('unsafe-inline'))

  // ── C. Accept handshake security checks + Bob accepts via Cookie + X-OpenAW-CSRF: 1 ──
  // Unauth -> 401
  assert.equal((await reqJson(env, `/api/mesh/trusts/invites/${inviteToken}/accept`, { method: 'POST', body: {} })).status, 401)
  // Cookie without CSRF -> 403
  assert.equal(
    (await reqJson(env, `/api/mesh/trusts/invites/${inviteToken}/accept`, { method: 'POST', cookie: BOB_SESS, body: {} })).status,
    403
  )
  // Self-accept by Alice -> 400
  const selfAcc = await reqJson(env, `/api/mesh/trusts/invites/${inviteToken}/accept`, {
    method: 'POST',
    token: ALICE_TOK,
    body: {}
  })
  assert.equal(selfAcc.status, 400)
  assert.equal(selfAcc.data.error.code, 'self_accept_not_allowed')
  // Wrong peer Carol -> 403 grantee_mismatch
  const wrongPeer = await reqJson(env, `/api/mesh/trusts/invites/${inviteToken}/accept`, {
    method: 'POST',
    token: CAROL_TOK,
    body: {}
  })
  assert.equal(wrongPeer.status, 403)
  assert.equal(wrongPeer.data.error.code, 'grantee_mismatch')

  // Bob accepts via session cookie + X-OpenAW-CSRF: 1, requesting ephemeral join key under tenant-bob-lab
  const bobAccept = await reqJson(env, `/api/mesh/trusts/invites/${inviteToken}/accept`, {
    method: 'POST',
    cookie: BOB_SESS,
    csrf: true,
    body: {
      peer_plane_slug: 'bob-lab',
      peer_plane_name: 'Bob Lab Sovereign Mesh',
      mint_join_key: true
    }
  })
  assert.equal(bobAccept.status, 200)
  assert.equal(bobAccept.data.ok, true)
  const trustId = bobAccept.data.trust.id
  assert.equal(bobAccept.data.trust.direction, 'mutual')
  assert.equal(bobAccept.data.trust.owner_login, 'alice')
  assert.equal(bobAccept.data.trust.peer_login, 'bob')
  assert.equal(bobAccept.data.trust.my_role, 'peer')
  assert.equal(bobAccept.data.peer_plane.slug, 'bob-lab')
  assert.equal(bobAccept.data.peer_plane.tenant_tag, 'tag:tenant-bob-lab')
  assert.notEqual(bobAccept.data.peer_plane.cidr, bobAccept.data.source_plane.cidr, 'Auto-allocated peer CIDR must not overlap source plane')
  assert.equal(bobAccept.data.join_bundle.tenant_user, 'tenant-bob-lab')
  assert.equal(bobAccept.data.join_bundle.acl_tag, 'tag:tenant-bob-lab')
  assert.equal(bobAccept.data.join_bundle.ephemeral, true)
  assert.match(bobAccept.data.join_bundle.preauth_key, /^hskey_tenant-bob-lab_/)
  assert.equal(hs.mintedKeys[0].user, 'tenant-bob-lab')
  assert.deepEqual(hs.mintedKeys[0].aclTags, ['tag:tenant-bob-lab'])

  // Policy reconcile dry-run in accept response flags unpolicied_headscale_guard and does ZERO PUTs
  assert.equal(bobAccept.data.policy_reconcile.dry_run, true)
  assert.equal(bobAccept.data.policy_reconcile.applied, false)
  assert.equal(bobAccept.data.policy_reconcile.live_policy_present, false)
  assert.equal(bobAccept.data.policy_reconcile.blocked_reason, 'unpolicied_headscale_guard')
  assert.equal(bobAccept.data.policy_reconcile.managed_rules.length, 2)
  assert.equal(hs.calls.filter((c) => c.path === '/api/v1/policy' && c.method === 'PUT').length, 0)

  // Replay accept -> 410 invite_already_accepted, and SSR page now returns 410
  const replay = await reqJson(env, `/api/mesh/trusts/invites/${inviteToken}/accept`, {
    method: 'POST',
    token: BOB_TOK,
    body: {}
  })
  assert.equal(replay.status, 410)
  assert.equal(replay.data.error.code, 'invite_already_accepted')
  const gonePage = await worker.fetch(new Request(`${ORIGIN}/mesh/trust/${inviteToken}`), env, ctx)
  assert.equal(gonePage.status, 410)

  // ── D. Safe Merge-Only Headscale ACL Policy Reconciler + Unpolicied Guard ──
  // 1. Live apply on unpolicied Headscale MUST BE BLOCKED without force_initial_policy
  const blockedApply = await reqJson(env, `/api/mesh/trusts/${trustId}/reconcile-policy`, {
    method: 'POST',
    token: ALICE_TOK,
    body: { apply_live_policy: true }
  })
  assert.equal(blockedApply.status, 200)
  assert.equal(blockedApply.data.applied, false)
  assert.equal(blockedApply.data.live_policy_present, false)
  assert.equal(blockedApply.data.blocked_reason, 'unpolicied_headscale_guard')
  assert.equal(hs.calls.filter((c) => c.path === '/api/v1/policy' && c.method === 'PUT').length, 0)

  // 2. Stranger Carol gets 403 on reconcile-policy and scoped preview
  assert.equal(
    (await reqJson(env, `/api/mesh/trusts/${trustId}/reconcile-policy`, { method: 'POST', token: CAROL_TOK, body: {} })).status,
    403
  )
  assert.equal(
    (await reqJson(env, `/api/mesh/policy/preview?trust_id=${trustId}`, { token: CAROL_TOK })).status,
    403
  )

  // 3. Load an existing rich Headscale policy with groups, hosts, tagOwners, platform ACLs, Strata ACLs, ssh, autoApprovers
  const existingLivePolicy = {
    groups: { 'group:ops': ['aither-nodes'] },
    hosts: { 'bastion': '100.64.0.99' },
    tagOwners: {
      'tag:ops': ['aither-nodes'],
      'tag:tenant-alice': ['custom-existing-owner']
    },
    acls: [
      { action: 'accept', src: ['aither-nodes'], dst: ['aither-nodes:*'] },
      { action: 'accept', src: ['group:ops'], dst: ['bastion:22'] },
      { action: 'accept', src: ['tag:tenant-strata-x'], dst: ['tag:tenant-strata-y:8080'] }
    ],
    ssh: [{ action: 'accept', src: ['group:ops'], dst: ['tag:ops'], users: ['root'] }],
    autoApprovers: { routes: { '10.99.0.0/16': ['tag:ops'] } }
  }
  hs.setPolicy(existingLivePolicy)

  // Default reconcile is dry_run: true (ZERO PUT calls)
  const dryRec = await reqJson(env, `/api/mesh/trusts/${trustId}/reconcile-policy`, {
    method: 'POST',
    token: BOB_TOK,
    body: {}
  })
  assert.equal(dryRec.status, 200)
  assert.equal(dryRec.data.dry_run, true)
  assert.equal(dryRec.data.applied, false)
  assert.equal(dryRec.data.live_policy_present, true)
  assert.equal(dryRec.data.blocked_reason, null)
  assert.equal(dryRec.data.diff_summary.added_rules.length, 2)
  assert.equal(dryRec.data.diff_summary.preserved_rule_count, 3)
  assert.equal(hs.calls.filter((c) => c.path === '/api/v1/policy' && c.method === 'PUT').length, 0)

  // Explicit opt-in live apply merges ONLY openAW entries, preserving ALL existing sections & rules!
  const liveRec = await reqJson(env, `/api/mesh/trusts/${trustId}/reconcile-policy`, {
    method: 'POST',
    token: ALICE_TOK,
    body: { apply_live_policy: true }
  })
  assert.equal(liveRec.status, 200)
  assert.equal(liveRec.data.dry_run, false)
  assert.equal(liveRec.data.applied, true)
  assert.ok(liveRec.data.policy_applied_at)
  assert.equal(hs.calls.filter((c) => c.path === '/api/v1/policy' && c.method === 'PUT').length, 1)

  const liveAfter = hs.getPolicy()
  assert.deepEqual(liveAfter.groups, existingLivePolicy.groups, 'groups must be preserved verbatim')
  assert.deepEqual(liveAfter.hosts, existingLivePolicy.hosts, 'hosts must be preserved verbatim')
  assert.deepEqual(liveAfter.ssh, existingLivePolicy.ssh, 'ssh must be preserved verbatim')
  assert.deepEqual(liveAfter.autoApprovers, existingLivePolicy.autoApprovers, 'autoApprovers must be preserved verbatim')
  assert.deepEqual(liveAfter.tagOwners['tag:ops'], ['aither-nodes'], 'existing tagOwners must be preserved')
  assert.deepEqual(liveAfter.tagOwners['tag:tenant-alice'], ['custom-existing-owner'], 'existing tenant tagOwner must NOT be overwritten')
  assert.deepEqual(liveAfter.tagOwners['tag:tenant-bob-lab'], ['aither-tag-admin'], 'missing tenant tagOwner added with aither-tag-admin')
  assert.ok(liveAfter.acls.some((r) => r.src[0] === 'aither-nodes'), 'platform ACL preserved')
  assert.ok(liveAfter.acls.some((r) => r.src[0] === 'group:ops' && r.dst[0] === 'bastion:22'), 'custom ACL preserved')
  assert.ok(liveAfter.acls.some((r) => r.src[0] === 'tag:tenant-strata-x'), 'non-openAW Strata cross-tenant ACL preserved')
  assert.ok(
    liveAfter.acls.some((r) => r.src[0] === 'tag:tenant-alice' && r.dst[0] === 'tag:tenant-bob-lab:8080,8182,8488,8790'),
    'forward tag-to-tag rule added'
  )
  assert.ok(
    liveAfter.acls.some((r) => r.src[0] === 'tag:tenant-bob-lab' && r.dst[0] === 'tag:tenant-alice:8080,8182,8488,8790'),
    'reverse tag-to-tag rule added for mutual trust'
  )
  // Verify NO user-based rule was added
  assert.equal(
    liveAfter.acls.some((r) => (r.src || []).some((s) => s.startsWith('tenant-'))),
    false,
    'Reconciler must NEVER emit user-based tenant rules (D-618)'
  )

  // GET /api/mesh/policy/preview returns dry-run with zero diff now that policy is converged
  const prevAfter = await reqJson(env, '/api/mesh/policy/preview', { token: ALICE_TOK })
  assert.equal(prevAfter.status, 200)
  assert.equal(prevAfter.data.dry_run, true)
  assert.equal(prevAfter.data.diff_summary.added_rules.length, 0)
  assert.equal(prevAfter.data.diff_summary.removed_rules.length, 0)

  // ── E. Bilateral Trusts in GET /api/mesh/trusts & GET /api/mesh/overview ──
  const aliceTrusts = await reqJson(env, '/api/mesh/trusts', { token: ALICE_TOK })
  assert.equal(aliceTrusts.status, 200)
  const aliceTr = aliceTrusts.data.trusts.find((t) => t.id === trustId)
  assert.ok(aliceTr)
  assert.equal(aliceTr.my_role, 'owner')
  assert.equal(aliceTr.peer_login, 'bob')
  assert.ok(aliceTr.policy_applied_at)
  assert.equal(aliceTr.target_plane.slug, 'bob-lab')

  const bobOverview = await reqJson(env, '/api/mesh/overview', { token: BOB_TOK })
  assert.equal(bobOverview.status, 200)
  const bobTr = bobOverview.data.trusts.find((t) => t.id === trustId)
  assert.ok(bobTr)
  assert.equal(bobTr.my_role, 'peer')
  assert.equal(bobTr.owner_login, 'alice')
  assert.equal(bobTr.source_plane.slug, 'alice')

  // ── F. Mutual A2A Registration, Discovery, Task Send, Pull-Bridge & Completion ──
  // Alice binds her agent to trustId (no allowed_logins needed — bilateral trust authorizes Bob!)
  const aliceAgRes = await reqJson(env, '/api/mesh/a2a/agents', {
    method: 'POST',
    token: ALICE_TOK,
    body: {
      slug: 'alice-planner',
      name: 'Alice Sovereign Planner',
      trust_id: trustId,
      visibility: 'trust',
      skills: [{ id: 'plan', name: 'Plan' }]
    }
  })
  assert.equal(aliceAgRes.status, 201)
  const aliceAgentId = aliceAgRes.data.agent.id

  // Bob (peer_user_id!) ALSO binds his local awdk agent to trustId
  const bobAgRes = await reqJson(env, '/api/mesh/a2a/agents', {
    method: 'POST',
    token: BOB_TOK,
    body: {
      slug: 'bob-executor',
      name: 'Bob Local AWK Executor',
      trust_id: trustId,
      visibility: 'trust',
      skills: [{ id: 'exec', name: 'Execute Locally' }]
    }
  })
  assert.equal(bobAgRes.status, 201)
  const bobAgentId = bobAgRes.data.agent.id

  // Stranger Carol cannot bind to trustId or discover either agent
  assert.equal(
    (await reqJson(env, '/api/mesh/a2a/agents', {
      method: 'POST',
      token: CAROL_TOK,
      body: { slug: 'carol-spy', name: 'Spy', trust_id: trustId, visibility: 'trust' }
    })).status,
    403
  )
  assert.equal((await reqJson(env, '/.well-known/a2a/alice/alice-planner/agent.json', { token: CAROL_TOK })).status, 403)
  assert.equal((await reqJson(env, '/.well-known/a2a/bob/bob-executor/agent.json', { token: CAROL_TOK })).status, 403)

  // Both sides discover each other's agent cards under the mutual trust
  assert.equal((await reqJson(env, '/.well-known/a2a/alice/alice-planner/agent.json', { token: BOB_TOK })).status, 200)
  assert.equal((await reqJson(env, '/.well-known/a2a/bob/bob-executor/agent.json', { token: ALICE_TOK })).status, 200)

  const aliceTrustedList = await reqJson(env, '/api/mesh/a2a/agents?scope=trusted', { token: ALICE_TOK })
  assert.ok(aliceTrustedList.data.trusted.some((a) => a.id === bobAgentId))
  const bobTrustedList = await reqJson(env, '/api/mesh/a2a/agents?scope=trusted', { token: BOB_TOK })
  assert.ok(bobTrustedList.data.trusted.some((a) => a.id === aliceAgentId))

  // Alice sends A2A JSON-RPC task to Bob's agent (auto_respond: false so Bob's pull-bridge picks it up)
  const sendToBob = await reqJson(env, `/api/mesh/a2a/agents/${bobAgentId}/rpc`, {
    method: 'POST',
    token: ALICE_TOK,
    body: {
      jsonrpc: '2.0',
      id: 'mut-1',
      method: 'tasks/send',
      params: {
        message: { role: 'user', parts: [{ type: 'text', text: 'Run local pytest on branch main' }] },
        metadata: { auto_respond: false, caller_agent_slug: 'alice-planner' }
      }
    }
  })
  assert.equal(sendToBob.status, 200)
  const task1Id = sendToBob.data.result.id
  assert.equal(sendToBob.data.result.status.state, 'submitted')

  // Bob's awdk pull-bridge polls GET /api/mesh/a2a/tasks?role=owner&state=submitted&trust_id=...
  const bobPull = await reqJson(env, `/api/mesh/a2a/tasks?role=owner&state=submitted&trust_id=${trustId}`, { token: BOB_TOK })
  assert.equal(bobPull.status, 200)
  assert.equal(bobPull.data.count, 1)
  assert.equal(bobPull.data.tasks[0].id, task1Id)

  // Bob marks task working -> completed with reply string + artifacts
  const markWorking = await reqJson(env, `/api/mesh/a2a/tasks/${task1Id}`, {
    method: 'PATCH',
    token: BOB_TOK,
    body: { state: 'working' }
  })
  assert.equal(markWorking.status, 200)
  assert.equal(markWorking.data.task.status.state, 'working')

  // Polling submitted now returns 0 (task moved to working!)
  const bobPullEmpty = await reqJson(env, `/api/mesh/a2a/tasks?role=owner&state=submitted&trust_id=${trustId}`, { token: BOB_TOK })
  assert.equal(bobPullEmpty.data.count, 0)

  const markDone = await reqJson(env, `/api/mesh/a2a/tasks/${task1Id}`, {
    method: 'PATCH',
    token: BOB_TOK,
    body: {
      state: 'completed',
      reply: 'All 42 local tests passed on bob-lab.',
      artifacts: [{ name: 'pytest.json', parts: [{ type: 'data', data: { passed: 42 } }] }]
    }
  })
  assert.equal(markDone.status, 200)
  assert.equal(markDone.data.task.status.state, 'completed')
  assert.equal(markDone.data.task.artifacts.length, 1)
  assert.equal(markDone.data.task.history.at(-1).parts[0].text, 'All 42 local tests passed on bob-lab.')

  // Alice reads completed task via A2A JSON-RPC tasks/get
  const aliceRead = await reqJson(env, `/api/mesh/a2a/agents/${bobAgentId}/rpc`, {
    method: 'POST',
    token: ALICE_TOK,
    body: { jsonrpc: '2.0', id: 'mut-2', method: 'tasks/get', params: { id: task1Id } }
  })
  assert.equal(aliceRead.status, 200)
  assert.equal(aliceRead.data.result.status.state, 'completed')

  // ── G. Peer Kill-Switch -> Immediate 403 trust_killswitched + ACL Removal ──
  // Submit a second task before kill-switch so we can prove PATCH is fail-closed too
  const sendToBob2 = await reqJson(env, `/api/mesh/a2a/agents/${bobAgentId}/rpc`, {
    method: 'POST',
    token: ALICE_TOK,
    body: {
      jsonrpc: '2.0',
      id: 'mut-3',
      method: 'tasks/send',
      params: {
        message: { role: 'user', parts: [{ type: 'text', text: 'Pending task before killswitch' }] },
        metadata: { auto_respond: false }
      }
    }
  })
  assert.equal(sendToBob2.status, 200)
  const task2Id = sendToBob2.data.result.id

  // PEER (Bob!) engages Kill-Switch with live policy reconcile
  const peerKs = await reqJson(env, `/api/mesh/trusts/${trustId}/killswitch`, {
    method: 'POST',
    token: BOB_TOK,
    body: { active: true, apply_live_policy: true }
  })
  assert.equal(peerKs.status, 200)
  assert.equal(peerKs.data.killswitch_active, true)
  assert.equal(peerKs.data.killswitched_by, 'bob')
  assert.equal(peerKs.data.trust.killswitched_by, 'bob')
  assert.equal(peerKs.data.policy_reconcile.applied, true)
  assert.equal(peerKs.data.policy_reconcile.diff_summary.removed_rules.length, 2)

  // Live Headscale policy had Alice<->Bob rules removed while platform & Strata rules survived!
  const liveAfterKs = hs.getPolicy()
  assert.equal(liveAfterKs.acls.some((r) => r.src[0] === 'tag:tenant-alice'), false)
  assert.equal(liveAfterKs.acls.some((r) => r.src[0] === 'tag:tenant-bob-lab'), false)
  assert.ok(liveAfterKs.acls.some((r) => r.src[0] === 'aither-nodes'))
  assert.ok(liveAfterKs.acls.some((r) => r.src[0] === 'tag:tenant-strata-x'))

  // Fail-closed 403 trust_killswitched on ALL cross-side discovery, RPC, pull-bridge & task PATCH!
  const aliceBlockedCard = await reqJson(env, '/.well-known/a2a/bob/bob-executor/agent.json', { token: ALICE_TOK })
  assert.equal(aliceBlockedCard.status, 403)
  assert.equal(aliceBlockedCard.data.error.code, 'trust_killswitched')

  const bobBlockedCard = await reqJson(env, '/.well-known/a2a/alice/alice-planner/agent.json', { token: BOB_TOK })
  assert.equal(bobBlockedCard.status, 403)
  assert.equal(bobBlockedCard.data.error.code, 'trust_killswitched')

  const aliceBlockedRpc = await reqJson(env, `/api/mesh/a2a/agents/${bobAgentId}/rpc`, {
    method: 'POST',
    token: ALICE_TOK,
    body: { jsonrpc: '2.0', id: 'mut-4', method: 'tasks/get', params: { id: task1Id } }
  })
  assert.equal(aliceBlockedRpc.status, 403)
  assert.equal(aliceBlockedRpc.data.error.code, 'trust_killswitched')

  const pollBlockedByTrust = await reqJson(env, `/api/mesh/a2a/tasks?role=owner&state=submitted&trust_id=${trustId}`, { token: BOB_TOK })
  assert.equal(pollBlockedByTrust.status, 403)
  assert.equal(pollBlockedByTrust.data.error.code, 'trust_killswitched')

  const pollUnfiltered = await reqJson(env, '/api/mesh/a2a/tasks?role=owner&state=submitted', { token: BOB_TOK })
  assert.equal(pollUnfiltered.status, 200)
  assert.equal(pollUnfiltered.data.tasks.some((t) => t.id === task2Id), false, 'Unfiltered pull-bridge must skip kill-switched trust tasks')

  const patchBlocked = await reqJson(env, `/api/mesh/a2a/tasks/${task2Id}`, {
    method: 'PATCH',
    token: BOB_TOK,
    body: { state: 'working' }
  })
  assert.equal(patchBlocked.status, 403)
  assert.equal(patchBlocked.data.error.code, 'trust_killswitched')
})

test('4. One-Way Trust Invite enforces unidirectional ACL & A2A + force_initial_policy & unparseable HuJSON guards', async () => {
  const hsRaw = makeMockHeadscale({ initialPolicy: null })
  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    HEADSCALE_API_URL: 'https://hs.test.aitherium.com',
    HEADSCALE_API_KEY: 'hs_admin_secret_test',
    HEADSCALE_FETCH: hsRaw.fetchImpl
  }

  // Alice creates a ONE-WAY invite to Carol scoped strictly to ssh + a2a
  const inv = await reqJson(env, '/api/mesh/trusts/invite', {
    method: 'POST',
    token: ALICE_TOK,
    body: {
      direction: 'one_way',
      scopes: ['a2a', 'ssh'],
      grantee_login: 'carol'
    }
  })
  assert.equal(inv.status, 201)
  assert.deepEqual(inv.data.invite.allowed_ports, ['22', '8182', '8790'])

  const acc = await reqJson(env, `/api/mesh/trusts/invites/${inv.data.token}/accept`, {
    method: 'POST',
    token: CAROL_TOK,
    body: { peer_plane_slug: 'carol-edge' }
  })
  assert.equal(acc.status, 200)
  const oneWayTrustId = acc.data.trust.id
  assert.equal(acc.data.trust.direction, 'one_way')

  // One-way trust emits ONLY forward tag:tenant-alice -> tag:tenant-carol-edge (no reverse rule!)
  const rules = acc.data.policy_reconcile.managed_rules
  assert.equal(rules.length, 1)
  assert.deepEqual(rules[0], {
    action: 'accept',
    src: ['tag:tenant-alice'],
    dst: ['tag:tenant-carol-edge:22,8182,8790']
  })

  // One-way A2A access: peer (Carol) can access owner's (Alice's) agent, but owner CANNOT auto-access peer's agent
  const aliceOwAg = await reqJson(env, '/api/mesh/a2a/agents', {
    method: 'POST',
    token: ALICE_TOK,
    body: { slug: 'alice-oneway', name: 'Alice One-Way', trust_id: oneWayTrustId, visibility: 'trust' }
  })
  assert.equal(aliceOwAg.status, 201)
  const carolOwAg = await reqJson(env, '/api/mesh/a2a/agents', {
    method: 'POST',
    token: CAROL_TOK,
    body: { slug: 'carol-oneway', name: 'Carol One-Way', trust_id: oneWayTrustId, visibility: 'trust' }
  })
  assert.equal(carolOwAg.status, 201)
  assert.equal((await reqJson(env, '/.well-known/a2a/alice/alice-oneway/agent.json', { token: CAROL_TOK })).status, 200)
  assert.equal((await reqJson(env, '/.well-known/a2a/carol/carol-oneway/agent.json', { token: ALICE_TOK })).status, 403)

  // Unparseable hand-authored HuJSON live policy -> fail-closed unparseable_live_policy (0 PUTs)
  hsRaw.setPolicy('// hand-authored HuJSON comment\n{ "acls": [] }')
  const hujsonRec = await reconcileHeadscaleLinkedMeshPolicy(env, db, { apply_live_policy: true })
  assert.equal(hujsonRec.applied, false)
  assert.equal(hujsonRec.blocked_reason, 'unparseable_live_policy')
  assert.equal(hsRaw.calls.filter((c) => c.path === '/api/v1/policy' && c.method === 'PUT').length, 0)

  // Empty Headscale policy WITH force_initial_policy: true -> explicitly allowed
  hsRaw.setPolicy(null)
  const forcedRec = await reqJson(env, `/api/mesh/trusts/${oneWayTrustId}/reconcile-policy`, {
    method: 'POST',
    token: ALICE_TOK,
    body: { apply_live_policy: true, force_initial_policy: true }
  })
  assert.equal(forcedRec.status, 200)
  assert.equal(forcedRec.data.applied, true)
  assert.equal(hsRaw.calls.filter((c) => c.path === '/api/v1/policy' && c.method === 'PUT').length, 1)

  // Raw JSON policy response format from Headscale is also handled cleanly
  const hsDirectJson = makeMockHeadscale({
    initialPolicy: { acls: [{ action: 'accept', src: ['aither-nodes'], dst: ['aither-nodes:*'] }] },
    rawPolicyMode: true
  })
  const directRec = await reconcileHeadscaleLinkedMeshPolicy(
    { ...env, HEADSCALE_FETCH: hsDirectJson.fetchImpl },
    db,
    { dry_run: true }
  )
  assert.equal(directRec.live_policy_present, true)
  assert.equal(directRec.blocked_reason, null)
  assert.equal(directRec.diff_summary.preserved_rule_count, 1)
  assert.equal(directRec.diff_summary.added_rules.length, 1)

  // OpenAPI & MCP expose new trust invite & reconcile-policy contracts
  const spec = await reqJson(env, '/api/openapi.json')
  for (const pKey of [
    '/api/mesh/overview',
    '/api/mesh/policy/preview',
    '/api/mesh/trusts/invite',
    '/api/mesh/trusts/invites/{token}',
    '/api/mesh/trusts/invites/{token}/accept',
    '/api/mesh/trusts/{id}/reconcile-policy'
  ]) {
    assert.ok(spec.data.paths[pKey], `Missing OpenAPI path ${pKey}`)
  }
})
