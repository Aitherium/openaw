import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const MIGRATIONS_DIR = join(__dirname, '..', 'migrations')

function createFreshD1() {
  const conn = new DatabaseSync(':memory:')
  conn.exec('PRAGMA foreign_keys = ON;')
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
  for (const f of files) {
    conn.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'))
  }
  return {
    prepare(sql) {
      let args = []
      const stmt = {
        _sql: sql,
        _args: () => args,
        bind(...a) {
          args = a
          return stmt
        },
        async first() {
          const row = conn.prepare(sql).get(...args)
          return row ? { ...row } : null
        },
        async all() {
          const rows = conn.prepare(sql).all(...args).map((r) => ({ ...r }))
          return { results: rows }
        },
        async run() {
          const res = conn.prepare(sql).run(...args)
          return { success: true, meta: { changes: Number(res.changes || 0) } }
        },
      }
      return stmt
    },
    async batch(stmts) {
      return stmts.map((s) => {
        const res = conn.prepare(s._sql).run(...s._args())
        return { success: true, meta: { changes: Number(res.changes || 0) } }
      })
    },
    close() {
      conn.close()
    },
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const ORIGIN = 'https://hub.example.org'
const CTX = { waitUntil() {} }

const db = createFreshD1()
after(() => db.close())

async function seedUsersAndSpace() {
  const old = '2024-01-01T00:00:00.000Z'
  const future = '2029-01-01T00:00:00.000Z'
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_alice', 201, 'alice', 'Alice', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_david', 202, 'david', 'David', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_wizzense', 203, 'wizzense', 'Wizzense', old, old, old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)').bind('u_bob', 204, 'bob', 'Bob', old, old, old),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_alice'), 'u_alice', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_david'), 'u_david', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_wizzense'), 'u_wizzense', future),
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256('sess_bob'), 'u_bob', future),
    db.prepare("INSERT INTO projects (id, slug, name, description, visibility, join_policy) VALUES (?,?,?,?,?,?)").bind(
      'p_demo', 'demo', 'Demo Space', 'Public space owned by bob', 'public', 'open'
    ),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)").bind('p_demo', 'u_bob', 'owner'),
  ])
}

async function req(method, path, { env, cookie, body } = {}) {
  const headers = { origin: env.APP_ORIGIN, 'x-openaw-csrf': '1' }
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  return worker.fetch(
    new Request(`${env.APP_ORIGIN}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    CTX,
  )
}

test('T5-C2-01: self-hosted openAW removes hardcoded david/wizzense backdoor and honors SITE_ADMIN_LOGINS across /api/me, admin, relay, docs, tasks, and crosslink', async () => {
  await seedUsersAndSpace()

  const configuredEnv = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    SITE_ADMIN_LOGINS: 'alice',
    RL_WRITE: { async limit() { return { success: true } } },
    RL_AUTH: { async limit() { return { success: true } } },
    RL_MCP: { async limit() { return { success: true } } },
  }

  // 1. /api/me: alice is admin, david & wizzense are NOT
  const aliceMe = await (await req('GET', '/api/me', { env: configuredEnv, cookie: 'sess_alice' })).json()
  assert.equal(aliceMe.user.is_site_admin, true)

  const davidMe = await (await req('GET', '/api/me', { env: configuredEnv, cookie: 'sess_david' })).json()
  assert.equal(davidMe.user.is_site_admin, false)

  const wizzMe = await (await req('GET', '/api/me', { env: configuredEnv, cookie: 'sess_wizzense' })).json()
  assert.equal(wizzMe.user.is_site_admin, false)

  // 2. david & wizzense receive 403 forbidden on DELETE /api/admin/users/alice and PUT /api/projects/demo/relay
  const davidDel = await req('DELETE', '/api/admin/users/alice', { env: configuredEnv, cookie: 'sess_david' })
  assert.equal(davidDel.status, 403)
  assert.equal((await davidDel.json()).error.code, 'forbidden')

  const wizzDel = await req('DELETE', '/api/admin/users/alice', { env: configuredEnv, cookie: 'sess_wizzense' })
  assert.equal(wizzDel.status, 403)
  assert.equal((await wizzDel.json()).error.code, 'forbidden')

  const davidRelay = await req('PUT', '/api/projects/demo/relay', {
    env: configuredEnv,
    cookie: 'sess_david',
    body: { room_id: 'r1', relay_url: 'https://relay.example.org' },
  })
  assert.equal(davidRelay.status, 403)
  assert.equal((await davidRelay.json()).error.code, 'forbidden')

  const wizzRelay = await req('PUT', '/api/projects/demo/relay', {
    env: configuredEnv,
    cookie: 'sess_wizzense',
    body: { room_id: 'r1', relay_url: 'https://relay.example.org' },
  })
  assert.equal(wizzRelay.status, 403)
  assert.equal((await wizzRelay.json()).error.code, 'forbidden')

  // 3. alice (configured SITE_ADMIN_LOGINS) has can_configure=true and HTTP 200 on relay, tasks, docs, crosslink town-venue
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

  // 4. With SITE_ADMIN_LOGINS unset on third-party origin, david & wizzense STILL get is_site_admin: false and 403
  const unsetEnv = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    RL_WRITE: { async limit() { return { success: true } } },
    RL_AUTH: { async limit() { return { success: true } } },
    RL_MCP: { async limit() { return { success: true } } },
  }
  const davidUnset = await (await req('GET', '/api/me', { env: unsetEnv, cookie: 'sess_david' })).json()
  assert.equal(davidUnset.user.is_site_admin, false)
  const wizzUnset = await (await req('GET', '/api/me', { env: unsetEnv, cookie: 'sess_wizzense' })).json()
  assert.equal(wizzUnset.user.is_site_admin, false)
  assert.equal((await req('DELETE', '/api/admin/users/alice', { env: unsetEnv, cookie: 'sess_david' })).status, 403)
  assert.equal((await req('DELETE', '/api/admin/users/alice', { env: unsetEnv, cookie: 'sess_wizzense' })).status, 403)
})
