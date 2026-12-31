// node --test cloudflare/openaw-app/test/workspace-zeroauthy.test.mjs
// Standalone unit + real-SQLite D1 tests for ZeroAuthy OIDC Discovery, PKCE Auth Flow,
// Group/Role/Tenant -> Space RBAC Sync, banned-user protection, owner preservation,
// lead/owner guards, and private-Space ACL isolation.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import test from 'node:test'
import {
  DEFAULT_ZEROAUTHY_ISSUER,
  ZEROAUTHY_OPENAPI_PATHS,
  clearOidcDiscoveryCache,
  createZeroAuthyRoutes,
  discoverOidcProvider,
  ensureZeroAuthyTables,
  handleZeroAuthyCallback,
  handleZeroAuthyStart,
  syncOidcClaimsToSpaces
} from '../src/workspace-zeroauthy.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'
const ISSUER = 'https://zeroauthy.aitherium.com'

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
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted','private')),
  join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','invite')),
  discussion_policy TEXT NOT NULL DEFAULT 'members' CHECK (discussion_policy IN ('members','contributors')),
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
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req['op']
    try:
        if op == 'exec':
            conn.executescript(req['sql'])
            out = {'ok': True}
        elif op == 'run':
            cur = conn.execute(req['sql'], req.get('params', []))
            conn.commit()
            out = {'ok': True, 'changes': cur.rowcount}
        elif op == 'all':
            cur = conn.execute(req['sql'], req.get('params', []))
            out = {'ok': True, 'results': [dict(r) for r in cur.fetchall()]}
        else:
            out = {'ok': False, 'error': 'unknown op'}
    except Exception as e:
        out = {'ok': False, 'error': str(e)}
    sys.stdout.write(json.dumps(out) + '\\n')
    sys.stdout.flush()
`

function makeSqliteD1() {
  const child = spawn('python3', ['-u', '-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buf = ''
  const pending = []
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const p = pending.shift()
      if (!p) continue
      const parsed = JSON.parse(line)
      if (!parsed.ok) p.reject(new Error(parsed.error))
      else p.resolve(parsed)
    }
  })
  const rpc = (payload) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject })
    child.stdin.write(JSON.stringify(payload) + '\n')
  })
  const makeStmt = (sql, params = []) => ({
    sql,
    params,
    bind(...p) { return makeStmt(sql, p) },
    async run() { const r = await rpc({ op: 'run', sql, params }); return { meta: { changes: r.changes } } },
    async all() { const r = await rpc({ op: 'all', sql, params }); return { results: r.results } },
    async first() { const r = await rpc({ op: 'all', sql, params }); return r.results[0] || null }
  })
  return {
    exec: (sql) => rpc({ op: 'exec', sql }),
    prepare: (sql) => makeStmt(sql),
    close: () => { try { child.kill() } catch {} }
  }
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

const RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 }

function makeDeps(extra = {}) {
  let seq = 1
  const one = async (env, sql, ...params) => {
    const res = await env.DB.prepare(sql).bind(...params).all()
    return (res.results && res.results[0]) || null
  }
  const all = async (env, sql, ...params) => {
    const res = await env.DB.prepare(sql).bind(...params).all()
    return res.results || []
  }
  const run = async (env, sql, ...params) => env.DB.prepare(sql).bind(...params).run()
  const nowIso = () => new Date().toISOString()
  const fail = (status, code, msg) => { throw new HttpError(status, code, msg) }
  const deny = (msg) => fail(403, 'forbidden', msg)
  const json = (data, status = 200, headers = {}) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', ...headers }
    })
  const redirect = (location, status = 303, headers = {}) =>
    new Response(null, { status, headers: { location, 'cache-control': 'no-store', ...headers } })
  const back = (code, headers = {}) => redirect(`/?signin_error=${code}`, 303, headers)
  const can = (action, { user, membership, project }) => {
    const role = (!user || user.banned_at || !membership || membership.banned_at) ? 'visitor' : membership.role
    const r = RANK[role] || 0
    if (action === 'read') {
      if (project.visibility === 'public' || project.visibility === 'unlisted') return true
      return r >= 1
    }
    if (!user || user.banned_at) return false
    if (action === 'lead') return r >= 3
    if (action === 'owner') return r >= 4
    return false
  }
  const loadProject = async (env, slug) => {
    const p = await one(env, 'SELECT * FROM projects WHERE slug = ?', slug)
    if (!p) fail(404, 'not_found', 'Project not found')
    return p
  }
  const membershipOf = async (env, projectId, userId) => {
    if (!userId) return null
    return one(env, 'SELECT * FROM memberships WHERE project_id = ? AND user_id = ?', projectId, userId)
  }
  const audit = async (env, { projectId = null, actorId = null, action, target = null, detail = null }) => {
    await run(
      env,
      'INSERT INTO audit_log (id, project_id, actor_id, action, target, detail) VALUES (?,?,?,?,?,?)',
      `aud_${seq++}`,
      projectId,
      actorId,
      action,
      target,
      detail ? JSON.stringify(detail) : null
    )
  }
  const parseCookies = (req) => {
    const out = {}
    const raw = req.headers.get('cookie') || ''
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=')
      if (idx === -1) continue
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim())
    }
    return out
  }
  const setCookie = (name, val, { maxAge = 600 } = {}) =>
    `${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
  const clearCookie = (name) => `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
  const appOrigin = (env) => (env.APP_ORIGIN || ORIGIN).replace(/\/$/, '')
  const readJson = async (req) => req.json()
  const readForm = async (req) => new URLSearchParams(await req.text())
  const assertSameOrigin = () => {}

  return {
    one, all, run, nowIso, fail, deny, json, redirect, back, can,
    loadProject, membershipOf, audit, parseCookies, setCookie, clearCookie,
    appOrigin, readJson, readForm, assertSameOrigin,
    STATE_COOKIE: '__Host-oaw_oauth',
    ...extra
  }
}

async function dispatchRoute(routes, req, env, user = null) {
  const url = new URL(req.url)
  for (const [method, re, handler] of routes) {
    if (method !== req.method) continue
    const match = re.exec(url.pathname)
    if (!match) continue
    try {
      return await handler({ req, env, url, user }, ...match.slice(1))
    } catch (err) {
      if (err instanceof HttpError) {
        return new Response(JSON.stringify({ error: err.code, message: err.message }), {
          status: err.status,
          headers: { 'content-type': 'application/json' }
        })
      }
      throw err
    }
  }
  return new Response('not found', { status: 404 })
}

function makeFakeDiscoveryDoc(issuer = ISSUER) {
  const base = issuer.replace(/\/+$/, '')
  return {
    issuer: `${base}/`,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/oauth/token`,
    userinfo_endpoint: `${base}/userinfo`,
    jwks_uri: `${base}/.well-known/jwks.json`,
    end_session_endpoint: `${base}/oidc/logout`,
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['openid', 'profile', 'email']
  }
}

test('discoverOidcProvider caches 5 min TTL and enforces https:// URLs', async () => {
  clearOidcDiscoveryCache()
  let calls = 0
  let now = 1_700_000_000_000

  const fakeFetch = async (url) => {
    calls += 1
    assert.equal(url, `${ISSUER}/.well-known/openid-configuration`)
    return new Response(JSON.stringify(makeFakeDiscoveryDoc(ISSUER)), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  }

  const first = await discoverOidcProvider(ISSUER, fakeFetch, { nowFn: () => now })
  assert.equal(first.cached, false)
  assert.equal(first.issuer, ISSUER)
  assert.equal(first.authorization_endpoint, `${ISSUER}/authorize`)
  assert.equal(first.token_endpoint, `${ISSUER}/oauth/token`)
  assert.equal(first.userinfo_endpoint, `${ISSUER}/userinfo`)
  assert.equal(calls, 1)

  // Within 5 min TTL -> served from cache
  now += 4 * 60 * 1000
  const second = await discoverOidcProvider(`${ISSUER}/`, fakeFetch, { nowFn: () => now })
  assert.equal(second.cached, true)
  assert.equal(calls, 1)

  // After 5 min TTL -> re-fetched
  now += 2 * 60 * 1000
  const third = await discoverOidcProvider(ISSUER, fakeFetch, { nowFn: () => now })
  assert.equal(third.cached, false)
  assert.equal(calls, 2)

  // Rejects http:// issuer and credentials in URL
  await assert.rejects(() => discoverOidcProvider('http://zeroauthy.aitherium.com', fakeFetch), /https:\/\//)
  await assert.rejects(() => discoverOidcProvider('https://user:pass@zeroauthy.aitherium.com', fakeFetch), /credentials/)

  // Rejects discovery document with non-https endpoint
  const badFetch = async () => new Response(JSON.stringify({
    issuer: ISSUER,
    authorization_endpoint: 'http://zeroauthy.aitherium.com/authorize',
    token_endpoint: `${ISSUER}/oauth/token`
  }), { status: 200 })
  await assert.rejects(() => discoverOidcProvider('https://bad.example.com', badFetch), /https:\/\//)
})

test('syncOidcClaimsToSpaces maps groups/roles/tenant_id, protects owners & banned members, enforces issuer & auto_provision', async (t) => {
  const db = makeSqliteD1()
  t.after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const env = { DB: db, APP_ORIGIN: ORIGIN }
  const deps = makeDeps()
  await ensureZeroAuthyTables(env)

  // Seed users & projects
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_new','alice','Alice')").run()
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_owner','boss','Boss')").run()
  await db.prepare("INSERT INTO users (id, login, name) VALUES ('u_banned','mallory','Mallory')").run()

  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_eng','eng','Engineering','private')").run()
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_ops','ops','Operations','private')").run()
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_noauto','noauto','NoAuto','private')").run()
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_other','other','OtherIdP','private')").run()

  // Seed existing memberships: u_owner is owner of p_eng; u_banned is banned in p_eng; u_new is member in p_noauto
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_eng','u_owner','owner')").run()
  await db.prepare("INSERT INTO memberships (project_id, user_id, role, banned_at) VALUES ('p_eng','u_banned','member','2026-01-01T00:00:00Z')").run()

  const now = new Date().toISOString()
  // p_eng maps groups/roles/tenant_id with default role_claim='groups'
  await db.prepare(
    `INSERT INTO project_oidc_bindings (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, created_at, updated_at)
     VALUES ('p_eng', ?, 'openaw', 'groups', ?, 1, 1, ?, ?)`
  ).bind(ISSUER, JSON.stringify({ 'tnt_acme': 'member', 'eng-devs': 'contributor', 'eng-leads': 'lead' }), now, now).run()

  // p_ops maps custom role_claim='roles'
  await db.prepare(
    `INSERT INTO project_oidc_bindings (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, created_at, updated_at)
     VALUES ('p_ops', ?, 'openaw', 'roles', ?, 1, 1, ?, ?)`
  ).bind(ISSUER, JSON.stringify({ 'ops_admin': 'owner' }), now, now).run()

  // p_noauto has auto_provision = 0
  await db.prepare(
    `INSERT INTO project_oidc_bindings (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, created_at, updated_at)
     VALUES ('p_noauto', ?, 'openaw', 'groups', ?, 0, 1, ?, ?)`
  ).bind(ISSUER, JSON.stringify({ 'eng-leads': 'lead' }), now, now).run()

  // p_other bound to a different issuer
  await db.prepare(
    `INSERT INTO project_oidc_bindings (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, created_at, updated_at)
     VALUES ('p_other', 'https://other-idp.example.com', 'other', 'groups', ?, 1, 1, ?, ?)`
  ).bind(JSON.stringify({ 'eng-leads': 'owner' }), now, now).run()

  // 1. Alice has tenant_id='tnt_acme' (member), groups=['eng-devs','eng-leads'] (highest = lead), roles=['ops_admin'] (owner in p_ops)
  const resAlice = await syncOidcClaimsToSpaces(env, deps, {
    user: { id: 'u_new', login: 'alice', banned_at: null },
    issuer: ISSUER,
    claims: { sub: 'za_alice', tenant_id: 'tnt_acme', groups: ['eng-devs', 'eng-leads'], roles: ['ops_admin'] }
  })
  assert.equal(resAlice.synced.length, 2)
  const memEng = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_eng' AND user_id='u_new'")
  assert.equal(memEng.role, 'lead')
  assert.equal(memEng.verified_via, 'zeroauthy')

  const memOps = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_ops' AND user_id='u_new'")
  assert.equal(memOps.role, 'owner')

  // auto_provision=0 prevented creating membership in p_noauto
  const memNoAuto = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_noauto' AND user_id='u_new'")
  assert.equal(memNoAuto, null)

  // issuer mismatch prevented syncing into p_other
  const memOther = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_other' AND user_id='u_new'")
  assert.equal(memOther, null)

  // 2. Owner preservation: u_owner only has tenant_id='tnt_acme' (member), must STAY owner!
  const resOwner = await syncOidcClaimsToSpaces(env, deps, {
    user: { id: 'u_owner', login: 'boss', banned_at: null },
    issuer: ISSUER,
    claims: { sub: 'za_boss', tenant_id: 'tnt_acme' }
  })
  assert.equal(resOwner.synced.length, 0)
  const ownerRow = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_eng' AND user_id='u_owner'")
  assert.equal(ownerRow.role, 'owner')
  assert.ok(resOwner.skipped.some((s) => s.project_id === 'p_eng' && s.reason === 'preserved_owner'))

  // 3. Banned-member protection: u_banned has eng-leads, must STAY banned and role unchanged!
  const resBanned = await syncOidcClaimsToSpaces(env, deps, {
    user: { id: 'u_banned', login: 'mallory', banned_at: null },
    issuer: ISSUER,
    claims: { sub: 'za_mallory', groups: ['eng-leads'] }
  })
  assert.equal(resBanned.synced.length, 0)
  const bannedRow = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_eng' AND user_id='u_banned'")
  assert.equal(bannedRow.role, 'member')
  assert.ok(bannedRow.banned_at, 'banned_at must remain set')
  assert.ok(resBanned.skipped.some((s) => s.project_id === 'p_eng' && s.reason === 'member_banned'))

  // Audit entries recorded
  const audits = await deps.all(env, "SELECT * FROM audit_log WHERE action = 'oidc.membership_sync'")
  assert.equal(audits.length, 2)
})

test('createZeroAuthyRoutes enforces lead-only guard, owner escalation guard, private-Space ACL, and zero secret echo', async (t) => {
  const db = makeSqliteD1()
  t.after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    ZEROAUTHY_OIDC_ISSUER: ISSUER,
    ZEROAUTHY_OIDC_CLIENT_ID: 'openaw-client',
    ZEROAUTHY_OIDC_CLIENT_SECRET: 'super-secret-must-never-leak'
  }
  const deps = makeDeps()
  const routes = createZeroAuthyRoutes(deps)

  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_pub','public-space','Public','public')").run()
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_priv','secret-space','Secret','private')").run()
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv','u_owner','owner')").run()
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv','u_lead','lead')").run()
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_priv','u_mem','member')").run()
  await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_pub','u_mem','member')").run()

  const uOwner = { id: 'u_owner', login: 'owner', banned_at: null }
  const uLead = { id: 'u_lead', login: 'lead', banned_at: null }
  const uMem = { id: 'u_mem', login: 'member', banned_at: null }
  const uOutsider = { id: 'u_out', login: 'outsider', banned_at: null }

  // 1. Public discovery endpoint returns issuer + enabled, NEVER leaks client secret
  const discRes = await dispatchRoute(routes, new Request(`${ORIGIN}/api/integrations/zeroauthy/discovery`), env, null)
  assert.equal(discRes.status, 200)
  const discText = await discRes.text()
  assert.ok(!discText.includes('super-secret-must-never-leak'), 'secret must never appear in discovery response')
  const disc = JSON.parse(discText)
  assert.equal(disc.enabled, true)
  assert.equal(disc.issuer, ISSUER)
  assert.equal(disc.login_url, '/auth/zeroauthy/start')

  // 2. Private-Space ACL: outsider and anonymous get 404 (not 403/200)
  for (const caller of [null, uOutsider]) {
    const rGet = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`), env, caller)
    assert.equal(rGet.status, 404)
    const rPut = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ issuer: ISSUER, role_map: { g: 'member' } })
    }), env, caller)
    assert.equal(rPut.status, 404)
  }

  // 3. Lead-only guard: regular member in private & public Space gets 403
  const memGet = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`), env, uMem)
  assert.equal(memGet.status, 403)
  const memPut = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/public-space/integrations/zeroauthy`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ issuer: ISSUER, role_map: { g: 'member' } })
  }), env, uMem)
  assert.equal(memPut.status, 403)

  // 4. Space lead can configure member/contributor/lead mappings, but CANNOT escalate to owner
  const leadEsc = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ issuer: ISSUER, role_map: { 'my-group': 'owner' } })
  }), env, uLead)
  assert.equal(leadEsc.status, 403)

  const leadOk = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      issuer: `${ISSUER}/`,
      client_id: 'openaw-secret-space',
      role_claim: 'groups',
      role_map: { 'secret-eng': 'contributor', 'secret-leads': 'lead' },
      auto_provision: true,
      enabled: true
    })
  }), env, uLead)
  assert.equal(leadOk.status, 200)
  const saved = await leadOk.json()
  assert.equal(saved.ok, true)
  assert.equal(saved.binding.issuer, ISSUER)
  assert.deepEqual(saved.binding.role_map, { 'secret-eng': 'contributor', 'secret-leads': 'lead' })

  // 5. Space owner CAN map owner role, and rejects http:// issuer
  const badUrl = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ issuer: 'http://insecure.local', role_map: { a: 'member' } })
  }), env, uOwner)
  assert.equal(badUrl.status, 400)

  const ownerOk = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      issuer: ISSUER,
      role_claim: 'groups',
      role_map: { 'execs': 'owner', 'staff': 'member' },
      enabled: true
    })
  }), env, uOwner)
  assert.equal(ownerOk.status, 200)

  const getBack = await dispatchRoute(routes, new Request(`${ORIGIN}/api/projects/secret-space/integrations/zeroauthy`), env, uLead)
  assert.equal(getBack.status, 200)
  const getJson = await getBack.json()
  assert.equal(getJson.configured, true)
  assert.deepEqual(getJson.binding.role_map, { execs: 'owner', staff: 'member' })
})

test('handleZeroAuthyStart and handleZeroAuthyCallback execute full PKCE OIDC flow + Space RBAC sync', async (t) => {
  clearOidcDiscoveryCache()
  const db = makeSqliteD1()
  t.after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    ZEROAUTHY_OIDC_ISSUER: ISSUER,
    ZEROAUTHY_OIDC_CLIENT_ID: 'openaw-pkce'
  }

  await ensureZeroAuthyTables(env)
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_team','team','Team','private')").run()
  const now = new Date().toISOString()
  await db.prepare(
    `INSERT INTO project_oidc_bindings (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, created_at, updated_at)
     VALUES ('p_team', ?, 'openaw-pkce', 'groups', ?, 1, 1, ?, ?)`
  ).bind(ISSUER, JSON.stringify({ 'team-builders': 'contributor' }), now, now).run()

  let capturedTokenBody = ''
  const fakeFetch = async (url, init = {}) => {
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return new Response(JSON.stringify(makeFakeDiscoveryDoc(ISSUER)), { status: 200 })
    }
    if (url === `${ISSUER}/oauth/token`) {
      capturedTokenBody = String(init.body || '')
      return new Response(JSON.stringify({
        access_token: 'za_access_tok_123',
        token_type: 'Bearer'
      }), { status: 200 })
    }
    if (url === `${ISSUER}/userinfo`) {
      assert.equal(init.headers.authorization, 'Bearer za_access_tok_123')
      return new Response(JSON.stringify({
        sub: 'za-user-42',
        preferred_username: 'zara',
        name: 'Zara Zero',
        email: 'zara@acme.example',
        groups: ['team-builders']
      }), { status: 200 })
    }
    throw new Error(`Unexpected fetch URL: ${url}`)
  }

  const deps = makeDeps({
    fetch: fakeFetch,
    upsertAitheriumUser: async (e, info) => {
      await e.DB.prepare(
        "INSERT OR IGNORE INTO users (id, github_id, login, name) VALUES ('u_zara', -42, ?, ?)"
      ).bind(info.preferred_username, info.name).run()
      return deps.one(e, "SELECT * FROM users WHERE id = 'u_zara'")
    },
    createSession: async (_e, userId) => `__Host-oaw_s=sess_${userId}; Path=/; HttpOnly; Secure; SameSite=Lax`
  })

  // 1. Start PKCE flow
  const startRes = await handleZeroAuthyStart(new Request(`${ORIGIN}/auth/zeroauthy/start`), env, deps)
  assert.equal(startRes.status, 303)
  const loc = new URL(startRes.headers.get('location'))
  assert.equal(loc.origin + loc.pathname, `${ISSUER}/authorize`)
  assert.equal(loc.searchParams.get('client_id'), 'openaw-pkce')
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(loc.searchParams.get('redirect_uri'), `${ORIGIN}/auth/zeroauthy/callback`)
  const state = loc.searchParams.get('state')
  assert.ok(state && state.length >= 16)

  const stateCookie = startRes.headers.get('set-cookie').split(';')[0]
  assert.ok(stateCookie.startsWith('__Host-oaw_oauth=za.'))

  // 2. Callback with tampered state fails closed
  const badCbUrl = new URL(`${ORIGIN}/auth/zeroauthy/callback?code=abc&state=tampered`)
  const badCbRes = await handleZeroAuthyCallback(
    new Request(badCbUrl.toString(), { headers: { cookie: stateCookie } }),
    env,
    badCbUrl,
    deps
  )
  assert.equal(badCbRes.status, 303)
  assert.equal(badCbRes.headers.get('location'), '/?signin_error=expired')

  // 3. Valid callback exchanges code, upserts user, syncs Space RBAC, sets session cookie
  const cbUrl = new URL(`${ORIGIN}/auth/zeroauthy/callback?code=authcode999&state=${encodeURIComponent(state)}`)
  const cbRes = await handleZeroAuthyCallback(
    new Request(cbUrl.toString(), { headers: { cookie: stateCookie } }),
    env,
    cbUrl,
    deps
  )
  assert.equal(cbRes.status, 303)
  assert.equal(cbRes.headers.get('location'), '/')
  assert.ok(capturedTokenBody.includes('code=authcode999'))
  assert.ok(capturedTokenBody.includes('code_verifier='))

  // Verify Space membership was auto-provisioned via OIDC group claim!
  const mem = await deps.one(env, "SELECT * FROM memberships WHERE project_id = 'p_team' AND user_id = 'u_zara'")
  assert.ok(mem, 'membership should be provisioned on callback')
  assert.equal(mem.role, 'contributor')
  assert.equal(mem.verified_via, 'zeroauthy')

  // Verify OpenAPI paths exported
  assert.ok(ZEROAUTHY_OPENAPI_PATHS['/api/integrations/zeroauthy/discovery'])
  assert.ok(ZEROAUTHY_OPENAPI_PATHS['/api/projects/{slug}/integrations/zeroauthy'])
  assert.equal(DEFAULT_ZEROAUTHY_ISSUER, ISSUER)
})

test('handleZeroAuthyStart POST attestation, id_token claim merge, banned user block, and ?probe=1 discovery', async (t) => {
  clearOidcDiscoveryCache()
  const db = makeSqliteD1()
  t.after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    ZEROAUTHY_OIDC_ISSUER: ISSUER,
    ZEROAUTHY_OIDC_CLIENT_ID: 'openaw-pkce'
  }
  await ensureZeroAuthyTables(env)
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_dis','dis','Disabled','private')").run()
  await db.prepare("INSERT INTO projects (id, slug, name, visibility) VALUES ('p_idtok','idtok','IdToken','private')").run()
  const now = new Date().toISOString()
  await db.prepare(
    `INSERT INTO project_oidc_bindings (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, created_at, updated_at)
     VALUES ('p_dis', ?, 'openaw-pkce', 'groups', ?, 1, 0, ?, ?)`
  ).bind(ISSUER, JSON.stringify({ 'idtok-leads': 'lead' }), now, now).run()
  await db.prepare(
    `INSERT INTO project_oidc_bindings (project_id, issuer, client_id, role_claim, role_map_json, auto_provision, enabled, created_at, updated_at)
     VALUES ('p_idtok', ?, 'openaw-pkce', 'groups', ?, 1, 1, ?, ?)`
  ).bind(ISSUER, JSON.stringify({ 'idtok-leads': 'lead' }), now, now).run()

  // Construct unsigned test JWT payload containing groups claim (while userinfo omits groups)
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const fakeIdToken = `${b64({ alg: 'RS256' })}.${b64({ sub: 'za-user-99', groups: ['idtok-leads'] })}.sig`

  const fakeFetch = async (url) => {
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return new Response(JSON.stringify(makeFakeDiscoveryDoc(ISSUER)), { status: 200 })
    }
    if (url === `${ISSUER}/oauth/token`) {
      return new Response(JSON.stringify({ access_token: 'tok99', id_token: fakeIdToken }), { status: 200 })
    }
    if (url === `${ISSUER}/userinfo`) {
      return new Response(JSON.stringify({ sub: 'za-user-99', preferred_username: 'nina', name: 'Nina' }), { status: 200 })
    }
    throw new Error(`Unexpected URL ${url}`)
  }

  let returnBanned = false
  const deps = makeDeps({
    fetch: fakeFetch,
    upsertAitheriumUser: async (e, info) => {
      await e.DB.prepare(
        "INSERT OR IGNORE INTO users (id, github_id, login, name, banned_at) VALUES ('u_nina', -99, ?, ?, ?)"
      ).bind(info.preferred_username, info.name, returnBanned ? '2026-01-01T00:00:00Z' : null).run()
      const u = await deps.one(e, "SELECT * FROM users WHERE id = 'u_nina'")
      return returnBanned ? { ...u, banned_at: '2026-01-01T00:00:00Z' } : u
    },
    createSession: async (_e, userId) => `__Host-oaw_s=sess_${userId}; Path=/; HttpOnly; Secure; SameSite=Lax`
  })

  // 1. POST start without attestation fails closed
  const noAttest = await handleZeroAuthyStart(
    new Request(`${ORIGIN}/auth/zeroauthy/start`, { method: 'POST', body: 'age18=no&terms=yes' }),
    env,
    deps
  )
  assert.equal(noAttest.status, 303)
  assert.equal(noAttest.headers.get('location'), '/?signin_error=attestation_required')

  // 2. POST start with attestation succeeds and merges id_token groups on callback
  const startRes = await handleZeroAuthyStart(
    new Request(`${ORIGIN}/auth/zeroauthy/start`, { method: 'POST', body: 'age18=yes&terms=yes&mode=signup' }),
    env,
    deps
  )
  const loc = new URL(startRes.headers.get('location'))
  assert.equal(loc.searchParams.get('screen_hint'), 'signup')
  const state = loc.searchParams.get('state')
  const stateCookie = startRes.headers.get('set-cookie').split(';')[0]

  const cbUrl = new URL(`${ORIGIN}/auth/zeroauthy/callback?code=c99&state=${encodeURIComponent(state)}`)
  const cbRes = await handleZeroAuthyCallback(new Request(cbUrl.toString(), { headers: { cookie: stateCookie } }), env, cbUrl, deps)
  assert.equal(cbRes.status, 303)
  assert.equal(cbRes.headers.get('location'), '/')

  // Enabled binding synced from id_token groups; disabled binding (enabled=0) skipped!
  const memEnabled = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_idtok' AND user_id='u_nina'")
  assert.equal(memEnabled.role, 'lead')
  const memDisabled = await deps.one(env, "SELECT * FROM memberships WHERE project_id='p_dis' AND user_id='u_nina'")
  assert.equal(memDisabled, null)

  // 3. Globally banned user receives suspended redirect
  returnBanned = true
  const startRes2 = await handleZeroAuthyStart(new Request(`${ORIGIN}/auth/zeroauthy/start`), env, deps)
  const state2 = new URL(startRes2.headers.get('location')).searchParams.get('state')
  const cookie2 = startRes2.headers.get('set-cookie').split(';')[0]
  const cbUrl2 = new URL(`${ORIGIN}/auth/zeroauthy/callback?code=c99&state=${encodeURIComponent(state2)}`)
  const bannedCb = await handleZeroAuthyCallback(new Request(cbUrl2.toString(), { headers: { cookie: cookie2 } }), env, cbUrl2, deps)
  assert.equal(bannedCb.headers.get('location'), '/?signin_error=suspended')

  // 4. Discovery ?probe=1 returns live discovery endpoints
  const routes = createZeroAuthyRoutes(deps)
  const probeRes = await dispatchRoute(routes, new Request(`${ORIGIN}/api/integrations/zeroauthy/discovery?probe=1`), env, null)
  assert.equal(probeRes.status, 200)
  const probeJson = await probeRes.json()
  assert.equal(probeJson.discovery.authorization_endpoint, `${ISSUER}/authorize`)
  assert.equal(probeJson.discovery.token_endpoint, `${ISSUER}/oauth/token`)
})
