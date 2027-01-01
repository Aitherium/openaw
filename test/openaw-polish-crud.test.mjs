// node --test cloudflare/openaw-app/test/openaw-polish-crud.test.mjs
// Real-SQLite D1 + static UX regression tests for Ask @-mentions, Docs/Tasks CRUD RBAC+CSRF,
// Mail hide/Compose gate, consumer nav hold-back, Reminders honesty, and Remote Control oawRcDevMount.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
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
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  repo_full_name TEXT,
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted','private')),
  join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','invite')),
  discussion_policy TEXT NOT NULL DEFAULT 'members' CHECK (discussion_policy IN ('members','contributors')),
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
            out = {"ok": False, "error": "unknown op"}
    except Exception as e:
        out = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`

function createSqliteD1() {
  const proc = spawn('python3', ['-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buf = ''
  const pending = []
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const p = pending.shift()
      if (p) p.resolve(JSON.parse(line))
    }
  })
  const send = (payload) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject })
    proc.stdin.write(JSON.stringify(payload) + '\n')
  })
  const mkStmt = (sql, args = []) => ({
    bind: (...next) => mkStmt(sql, next),
    first: async () => {
      const r = await send({ op: 'query', mode: 'first', sql, args })
      if (!r.ok) throw new Error(r.error)
      return r.result
    },
    all: async () => {
      const r = await send({ op: 'query', mode: 'all', sql, args })
      if (!r.ok) throw new Error(r.error)
      return { results: r.results }
    },
    run: async () => {
      const r = await send({ op: 'query', mode: 'run', sql, args })
      if (!r.ok) throw new Error(r.error)
      return { success: true, meta: { changes: r.changes } }
    }
  })
  return {
    exec: async (sql) => {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(r.error)
    },
    prepare: (sql) => mkStmt(sql),
    batch: async (stmts) => {
      const out = []
      for (const s of stmts) out.push(await s.run())
      return out
    },
    close: () => { try { proc.kill() } catch {} }
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

test('Docs & Tasks PATCH/DELETE enforce auth, CSRF, private 404, and author/lead/admin RBAC on real SQLite D1', async () => {
  const db = createSqliteD1()
  try {
    await db.exec(SCHEMA_SQL)
    const exp = '2099-01-01T00:00:00.000Z'
    const SESS_ALICE = 'sess_alice_owner_tok'
    const SESS_BOB = 'sess_bob_member_tok'
    const SESS_CAROL = 'sess_carol_member_tok'
    const SESS_OUTSIDER = 'sess_outsider_tok'
    const SESS_ADMIN = 'sess_site_admin_tok'

    await db.batch([
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_alice', 101, 'alice', 'Alice Owner'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_bob', 102, 'bob', 'Bob Member'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_carol', 103, 'carol', 'Carol Member'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_out', 104, 'outsider', 'Outsider'),
      db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_adm', 105, 'siteboss', 'Site Admin'),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256(SESS_ALICE), 'u_alice', exp),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256(SESS_BOB), 'u_bob', exp),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256(SESS_CAROL), 'u_carol', exp),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256(SESS_OUTSIDER), 'u_out', exp),
      db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256(SESS_ADMIN), 'u_adm', exp),
      db.prepare('INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)').bind('p_pub', 'team-ws', 'Team WS', 'public'),
      db.prepare('INSERT INTO projects (id, slug, name, visibility) VALUES (?,?,?,?)').bind('p_priv', 'stealth-ws', 'Stealth WS', 'private'),
      db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_pub', 'u_alice', 'owner'),
      db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_pub', 'u_bob', 'member'),
      db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_pub', 'u_carol', 'member'),
      db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_priv', 'u_alice', 'owner'),
    ])

    const env = {
      DB: db,
      APP_ORIGIN: ORIGIN,
      SITE_ADMIN_LOGINS: 'siteboss',
      ASSETS: { fetch: () => new Response('not found', { status: 404 }) }
    }

    async function call(method, path, { sess, csrf = true, body } = {}) {
      const headers = { accept: 'application/json' }
      if (sess) headers.cookie = `__Host-oaw_s=${sess}`
      if (method !== 'GET' && method !== 'HEAD') {
        headers.origin = ORIGIN
        if (csrf) headers['x-openaw-csrf'] = '1'
      }
      if (body !== undefined) headers['content-type'] = 'application/json'
      const req = new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      })
      const res = await worker.fetch(req, env, { waitUntil() {} })
      const data = await res.json().catch(() => ({}))
      return { status: res.status, data }
    }

    // Bob creates a doc & a task in team-ws
    const mkDoc = await call('POST', '/api/projects/team-ws/docs', {
      sess: SESS_BOB,
      body: { title: 'Bob Runbook', content_md: 'Initial notes' }
    })
    assert.equal(mkDoc.status, 201)
    const docSlug = mkDoc.data.doc.slug

    const mkTask = await call('POST', '/api/projects/team-ws/tasks', {
      sess: SESS_BOB,
      body: { title: 'Bob Task', priority: 'p2', status: 'todo' }
    })
    assert.equal(mkTask.status, 201)
    const taskId = mkTask.data.task.id

    // Alice creates a doc & task in private stealth-ws
    const mkPrivDoc = await call('POST', '/api/projects/stealth-ws/docs', {
      sess: SESS_ALICE,
      body: { title: 'Secret Plan', content_md: 'Top secret' }
    })
    assert.equal(mkPrivDoc.status, 201)
    const privDocSlug = mkPrivDoc.data.doc.slug

    const mkPrivTask = await call('POST', '/api/projects/stealth-ws/tasks', {
      sess: SESS_ALICE,
      body: { title: 'Secret Task', priority: 'p1', status: 'todo' }
    })
    assert.equal(mkPrivTask.status, 201)
    const privTaskId = mkPrivTask.data.task.id

    // 1. Unauthenticated PATCH/DELETE -> 401
    assert.equal((await call('PATCH', `/api/projects/team-ws/docs/${docSlug}`, { body: { title: 'Hacked' } })).status, 401)
    assert.equal((await call('DELETE', `/api/projects/team-ws/docs/${docSlug}`)).status, 401)
    assert.equal((await call('PATCH', `/api/projects/team-ws/tasks/${taskId}`, { body: { title: 'Hacked' } })).status, 401)
    assert.equal((await call('DELETE', `/api/projects/team-ws/tasks/${taskId}`)).status, 401)

    // 2. Missing X-OpenAW-CSRF header on cookie session -> 403 csrf
    const noCsrfDoc = await call('PATCH', `/api/projects/team-ws/docs/${docSlug}`, { sess: SESS_BOB, csrf: false, body: { title: 'No CSRF' } })
    assert.equal(noCsrfDoc.status, 403)
    const noCsrfTask = await call('DELETE', `/api/projects/team-ws/tasks/${taskId}`, { sess: SESS_BOB, csrf: false })
    assert.equal(noCsrfTask.status, 403)

    // 3. Fail-closed 404 on private workspace for non-members (Bob / Outsider)
    assert.equal((await call('PATCH', `/api/projects/stealth-ws/docs/${privDocSlug}`, { sess: SESS_BOB, body: { title: 'Nope' } })).status, 404)
    assert.equal((await call('DELETE', `/api/projects/stealth-ws/docs/${privDocSlug}`, { sess: SESS_OUTSIDER })).status, 404)
    assert.equal((await call('PATCH', `/api/projects/stealth-ws/tasks/${privTaskId}`, { sess: SESS_BOB, body: { title: 'Nope' } })).status, 404)
    assert.equal((await call('DELETE', `/api/projects/stealth-ws/tasks/${privTaskId}`, { sess: SESS_OUTSIDER })).status, 404)

    // 4. Non-member on public workspace -> 403
    assert.equal((await call('PATCH', `/api/projects/team-ws/docs/${docSlug}`, { sess: SESS_OUTSIDER, body: { title: 'Nope' } })).status, 403)
    assert.equal((await call('PATCH', `/api/projects/team-ws/tasks/${taskId}`, { sess: SESS_OUTSIDER, body: { title: 'Nope' } })).status, 403)

    // 5. Another regular member (Carol) CANNOT PATCH or DELETE Bob's doc or task -> 403
    assert.equal((await call('PATCH', `/api/projects/team-ws/docs/${docSlug}`, { sess: SESS_CAROL, body: { title: 'Carol Edit' } })).status, 403)
    assert.equal((await call('DELETE', `/api/projects/team-ws/docs/${docSlug}`, { sess: SESS_CAROL })).status, 403)
    assert.equal((await call('PATCH', `/api/projects/team-ws/tasks/${taskId}`, { sess: SESS_CAROL, body: { title: 'Carol Edit' } })).status, 403)
    assert.equal((await call('DELETE', `/api/projects/team-ws/tasks/${taskId}`, { sess: SESS_CAROL })).status, 403)

    // 6. Author (Bob) CAN PATCH his own doc & task
    const bobPatchDoc = await call('PATCH', `/api/projects/team-ws/docs/${docSlug}`, {
      sess: SESS_BOB,
      body: { title: 'Bob Runbook v2', content_md: 'Updated by Bob' }
    })
    assert.equal(bobPatchDoc.status, 200)
    assert.equal(bobPatchDoc.data.doc.title, 'Bob Runbook v2')

    const bobPatchTask = await call('PATCH', `/api/projects/team-ws/tasks/${taskId}`, {
      sess: SESS_BOB,
      body: { title: 'Bob Task Updated', priority: 'p1', status: 'in_progress' }
    })
    assert.equal(bobPatchTask.status, 200)
    assert.equal(bobPatchTask.data.task.title, 'Bob Task Updated')
    assert.equal(bobPatchTask.data.task.priority, 'p1')

    // 7. Workspace Owner (Alice) CAN PATCH Bob's doc & task
    const alicePatchDoc = await call('PATCH', `/api/projects/team-ws/docs/${docSlug}`, {
      sess: SESS_ALICE,
      body: { title: 'Bob Runbook (Lead Edited)' }
    })
    assert.equal(alicePatchDoc.status, 200)
    assert.equal(alicePatchDoc.data.doc.title, 'Bob Runbook (Lead Edited)')

    const alicePatchTask = await call('PATCH', `/api/projects/team-ws/tasks/${taskId}`, {
      sess: SESS_ALICE,
      body: { status: 'done' }
    })
    assert.equal(alicePatchTask.status, 200)
    assert.equal(alicePatchTask.data.task.status, 'done')

    // 8. Site Admin CAN PATCH & DELETE Bob's doc & task
    const admPatchDoc = await call('PATCH', `/api/projects/team-ws/docs/${docSlug}`, {
      sess: SESS_ADMIN,
      body: { title: 'Admin Verified Doc' }
    })
    assert.equal(admPatchDoc.status, 200)

    const admDelDoc = await call('DELETE', `/api/projects/team-ws/docs/${docSlug}`, { sess: SESS_ADMIN })
    assert.equal(admDelDoc.status, 200)
    assert.equal(admDelDoc.data.ok, true)

    const admDelTask = await call('DELETE', `/api/projects/team-ws/tasks/${taskId}`, { sess: SESS_ADMIN })
    assert.equal(admDelTask.status, 200)
    assert.equal(admDelTask.data.ok, true)

    // Verify deleted items are gone (404)
    assert.equal((await call('GET', `/api/projects/team-ws/docs/${docSlug}`, { sess: SESS_ALICE })).status, 404)
    assert.equal((await call('DELETE', `/api/projects/team-ws/tasks/${taskId}`, { sess: SESS_ALICE })).status, 404)
  } finally {
    db.close()
  }
})

test('Static UI contracts: @-mentions, Android v1.9.50, Mail hide/Compose gate, DevTools collapse, Swarm hold-back, Reminders honesty & oawRcDevMount', () => {
  const p3 = readFileSync(new URL('../public/workspace-3pane.js', import.meta.url), 'utf8')
  const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  const wbJs = readFileSync(new URL('../public/workbench.js', import.meta.url), 'utf8')
  const mailJs = readFileSync(new URL('../public/workspace-mail.js', import.meta.url), 'utf8')

  // 1. Ask @-mentions + Android v1.9.50 + Swarm hold-back + Reminders honesty in workspace-3pane.js
  assert.match(p3, /id="oaw3MentionPop"/, 'Mention autocomplete popover element must exist above #oaw3Q')
  assert.match(p3, /function renderMentionPop\(/, 'renderMentionPop must be implemented')
  assert.match(p3, /function applyMentionPick\(/, 'applyMentionPick must be implemented')
  assert.match(p3, /data-3mentionpick=/, 'Clickable mention items must use data-3mentionpick')
  assert.match(p3, /handle:\s*"aither"[\s\S]*handle:\s*"atlas"[\s\S]*handle:\s*"lyra"[\s\S]*handle:\s*"vesta"[\s\S]*handle:\s*"demiurge"[\s\S]*handle:\s*"iris"/, 'Core workforce agents must be in mention candidates')
  assert.match(p3, /push\("here"/, '@here broadcast mention must be listed')
  assert.match(p3, /push\("channel"/, '@channel broadcast mention must be listed')
  assert.match(p3, /\/members/, 'Workspace members must be loaded for @-mentions')
  assert.match(p3, /aither-android-v1\.9\.50/, 'Android release version must be unified to v1.9.50')
  assert.doesNotMatch(p3, /aither-android-v1\.9\.44/, 'Stale aither-android-v1.9.44 must be removed')
  assert.match(p3, /visibleModes\s*=\s*\(curMode === "swarm" \|\| state\.devModesOpen\)[\s\S]*\["ask", "research", "build", "agent"\]/, 'Swarm must be hidden from default consumer Ask mode list')
  assert.match(p3, /Daily Reminders \(Coming soon\)/, 'Daily Reminders must be clearly marked Coming soon')
  assert.doesNotMatch(p3, /<\w[^>]*\bonclick\s*=/i, 'Strict CSP: zero inline HTML onclick attributes in workspace-3pane.js')

  // 2. Mail hide + Developer Tools collapse + Workforce collapse + Tasks/Docs CRUD in app.js
  assert.match(appJs, /const canAccessMail\s*=\s*Boolean\([\s\S]*ME\.is_admin[\s\S]*ME\.is_site_admin/, 'Mail sidebar button must be gated by owner/lead/admin role')
  assert.match(appJs, /canAccessMail \? '<button type="button"[^>]+data-act="openmailtab"/, 'Mail button must only render when canAccessMail is true')
  assert.match(appJs, /<details class="snav-dev-sec" id="snavDevToolsSec"/, 'Plugins & Remote Control must be tucked in collapsible Developer Tools <details>')
  assert.match(appJs, /<details class="snav-wf-sec" id="snavWorkforceSec"/, '#22250 Workforce collapse must be preserved')
  assert.match(appJs, /data-act="taskedit"/, 'app.js Tasks must expose Edit button')
  assert.match(appJs, /class="tk-edit-form"/, 'app.js Tasks must expose inline Edit form')
  assert.match(appJs, /a === "taskdelete"[\s\S]{0,400}confirm\(/, 'app.js taskdelete must prompt confirmation')
  assert.match(appJs, /a === "docdelete"[\s\S]{0,400}confirm\(/, 'app.js docdelete must prompt confirmation')

  // 3. Docs/Tasks Edit+Delete & #22247 oawRcDevMount in workbench.js
  assert.match(wbJs, /data-dact="edit"/, 'workbench.js Docs must expose Edit control')
  assert.match(wbJs, /data-dact="delete"/, 'workbench.js Docs must expose Delete control')
  assert.match(wbJs, /data-dform="edit"/, 'workbench.js Docs must expose Edit form submitting PATCH')
  assert.match(wbJs, /data-kact="edit"/, 'workbench.js Tasks must expose Edit control')
  assert.match(wbJs, /data-kact="delete"/, 'workbench.js Tasks must expose Delete control')
  assert.match(wbJs, /data-kform="edit"/, 'workbench.js Tasks must expose Edit form submitting PATCH')
  assert.match(wbJs, /id="oawRcDevMount"/, '#22247 oawRcDevMount must be present inside mountRemoteControlTab')
  assert.doesNotMatch(wbJs, /<\w[^>]*\bonclick\s*=/i, 'Strict CSP: zero inline HTML onclick attributes in workbench.js')

  // 4. Mail Compose gate when outbound_delivery_live is false in workspace-mail.js
  assert.match(mailJs, /if \(!state\.outboundDeliveryLive\)/, 'renderCompose must gate on outboundDeliveryLive')
  assert.match(mailJs, /Outbound email delivery is not configured on this workspace/, 'workspace-mail.js must display clear notice when outbound delivery is not configured')
  assert.match(mailJs, /if \(!asDraft && !state\.outboundDeliveryLive\)/, 'sendCompose must refuse non-draft sends when outbound delivery is off')
  assert.doesNotMatch(mailJs, /<\w[^>]*\bonclick\s*=/i, 'Strict CSP: zero inline HTML onclick attributes in workspace-mail.js')
})
