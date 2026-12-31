// node --test test/selfhost-admin.test.mjs
// Regression suite for T5-C2-01: self-hosted openAW instances must NEVER grant
// hardcoded vendor site-admin privileges (david/wizzense/jason) on third-party
// origins or OPENAW_PRIVATE_INSTANCE=1 deployments unless explicitly configured
// via SITE_ADMIN_LOGINS, while preserving first-party openaw.org owner parity.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { startSelfHostServer } from '../src/selfhost-server.mjs'
import worker from '../src/worker.js'

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const SELFHOST_ORIGIN = 'https://hub.example.org'
const FIRST_PARTY_ORIGIN = 'https://www.openaw.org'
const CTX = { waitUntil() {} }

async function seedUsersAndSpace(db) {
  const old = '2024-01-01T00:00:00.000Z'
  const future = '2029-01-01T00:00:00.000Z'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_alice', 201, 'alice', 'Alice', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_david', 202, 'david', 'David', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_wizzense', 203, 'wizzense', 'Wizzense', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_jason', 204, 'jason', 'Jason', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_bob', 205, 'bob', 'Bob', old, old, old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_alice'), 'u_alice', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_david'), 'u_david', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_wizzense'), 'u_wizzense', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_jason'), 'u_jason', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_bob'), 'u_bob', future),
    db.prepare('INSERT INTO projects (id, slug, name, description, visibility, join_policy) VALUES (?,?,?,?,?,?)').bind(
      'p_demo', 'demo', 'Demo Space', 'Public space owned by bob', 'public', 'open'
    ),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_demo', 'u_bob', 'owner'),
  ])
}

async function req(method, routePath, { env, cookie, body } = {}) {
  const headers = { origin: env.APP_ORIGIN, 'x-openaw-csrf': '1' }
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  return worker.fetch(
    new Request(`${env.APP_ORIGIN}${routePath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    CTX,
  )
}

test('T5-C2-01: self-hosted openAW removes hardcoded vendor admin backdoor and honors SITE_ADMIN_LOGINS across /api/me, admin, relay, docs, tasks, and crosslink', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'openaw-admin-test-'))
  let srv = null
  try {
    srv = await startSelfHostServer({ host: '127.0.0.1', port: 0, dataDir, privateInstance: false })
    const db = srv.db
    await seedUsersAndSpace(db)

    const baseRl = {
      RL_WRITE: { async limit() { return { success: true } } },
      RL_AUTH: { async limit() { return { success: true } } },
      RL_MCP: { async limit() { return { success: true } } },
    }

    const configuredEnv = {
      DB: db,
      APP_ORIGIN: SELFHOST_ORIGIN,
      SITE_ADMIN_LOGINS: 'alice',
      ...baseRl,
    }

    // 1. /api/me: alice is admin; david, wizzense & jason are NOT
    const aliceMe = await (await req('GET', '/api/me', { env: configuredEnv, cookie: 'sess_alice' })).json()
    assert.equal(aliceMe.user.is_site_admin, true)

    for (const [login, cookie] of [['david', 'sess_david'], ['wizzense', 'sess_wizzense'], ['jason', 'sess_jason']]) {
      const me = await (await req('GET', '/api/me', { env: configuredEnv, cookie })).json()
      assert.equal(me.user.is_site_admin, false, `${login} must not be site admin on third-party origin`)

      const delRes = await req('DELETE', '/api/admin/users/alice', { env: configuredEnv, cookie })
      assert.equal(delRes.status, 403, `${login} must receive 403 on admin delete`)
      assert.equal((await delRes.json()).error.code, 'forbidden')

      const relayRes = await req('PUT', '/api/projects/demo/relay', {
        env: configuredEnv,
        cookie,
        body: { room_id: 'r1', relay_url: 'https://relay.example.org' },
      })
      assert.equal(relayRes.status, 403, `${login} must receive 403 on relay PUT`)
      assert.equal((await relayRes.json()).error.code, 'forbidden')
    }

    // 2. alice (configured SITE_ADMIN_LOGINS) has admin access across relay, tasks, docs, crosslink town-venue
    const aliceRelayGet = await (await req('GET', '/api/projects/demo/relay', { env: configuredEnv, cookie: 'sess_alice' })).json()
    assert.equal(aliceRelayGet.can_configure, true)

    const aliceRelayPut = await req('PUT', '/api/projects/demo/relay', {
      env: configuredEnv,
      cookie: 'sess_alice',
      body: { room_id: 'r1', relay_url: 'https://relay.example.org' },
    })
    assert.equal(aliceRelayPut.status, 200)

    const aliceTasksGet = await (await req('GET', '/api/projects/demo/tasks', { env: configuredEnv, cookie: 'sess_alice' })).json()
    assert.equal(aliceTasksGet.can_edit, true)

    const aliceDocsGet = await (await req('GET', '/api/projects/demo/docs', { env: configuredEnv, cookie: 'sess_alice' })).json()
    assert.equal(aliceDocsGet.can_edit, true)

    const aliceTownGet = await (await req('GET', '/api/projects/demo/town-venue', { env: configuredEnv, cookie: 'sess_alice' })).json()
    assert.equal(aliceTownGet.can_manage, true)

    const davidTownGet = await (await req('GET', '/api/projects/demo/town-venue', { env: configuredEnv, cookie: 'sess_david' })).json()
    assert.equal(davidTownGet.can_manage, false)

    // 3. With SITE_ADMIN_LOGINS unset on third-party origin OR OPENAW_PRIVATE_INSTANCE=1, vendor logins stay non-admin
    for (const env of [
      { DB: db, APP_ORIGIN: SELFHOST_ORIGIN, ...baseRl },
      { DB: db, APP_ORIGIN: FIRST_PARTY_ORIGIN, OPENAW_PRIVATE_INSTANCE: '1', ...baseRl },
    ]) {
      for (const cookie of ['sess_david', 'sess_wizzense', 'sess_jason']) {
        const me = await (await req('GET', '/api/me', { env, cookie })).json()
        assert.equal(me.user.is_site_admin, false)
        const delRes = await req('DELETE', '/api/admin/users/alice', { env, cookie })
        assert.equal(delRes.status, 403)
      }
    }

    // 4. First-party non-private openaw.org preserves owner parity for david, wizzense, jason
    const firstPartyEnv = { DB: db, APP_ORIGIN: FIRST_PARTY_ORIGIN, ...baseRl }
    for (const cookie of ['sess_david', 'sess_wizzense', 'sess_jason']) {
      const me = await (await req('GET', '/api/me', { env: firstPartyEnv, cookie })).json()
      assert.equal(me.user.is_site_admin, true)
    }

    // 5. POST /api/me/username blocks claiming unclaimed SITE_ADMIN_LOGINS, default vendor admins, or sensitive handles
    const hijackEnv = { DB: db, APP_ORIGIN: SELFHOST_ORIGIN, SITE_ADMIN_LOGINS: 'alice,unclaimed_ops', ...baseRl }
    for (const forbiddenHandle of ['unclaimed_ops', 'alice', 'david', 'wizzense', 'jason', 'security', 'billing', 'enterprise']) {
      const renRes = await req('POST', '/api/me/username', {
        env: hijackEnv,
        cookie: 'sess_bob',
        body: { login: forbiddenHandle },
      })
      assert.equal(renRes.status, 400, `bob must not be allowed to claim reserved/admin handle ${forbiddenHandle}`)
      assert.equal((await renRes.json()).error.code, 'reserved_username')
    }

    // 6. POST /api/my/lockbox/secrets succeeds via readJson(req) (no body() ReferenceError) and never echoes plaintext
    const lockboxEnv = { DB: db, APP_ORIGIN: SELFHOST_ORIGIN, SESSION_SECRET: 'test-lockbox-kms-seed-32-chars-min', ...baseRl }
    const lbPost = await req('POST', '/api/my/lockbox/secrets', {
      env: lockboxEnv,
      cookie: 'sess_bob',
      body: { name: 'OPENAI_API_KEY', value: 'demo-secret-val-9988', scope: 'personal', note: 'unit test' },
    })
    assert.equal(lbPost.status, 201)
    const lbJson = await lbPost.json()
    assert.equal(lbJson.ok, true)
    assert.equal(JSON.stringify(lbJson).includes('demo-secret-val-9988'), false)
    const lbGet = await req('GET', '/api/my/lockbox/secrets', { env: lockboxEnv, cookie: 'sess_bob' })
    assert.equal(lbGet.status, 200)
    const lbList = await lbGet.json()
    assert.equal(lbList.secrets.length, 1)
    assert.equal(lbList.secrets[0].name, 'OPENAI_API_KEY')
  } finally {
    if (srv) await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
