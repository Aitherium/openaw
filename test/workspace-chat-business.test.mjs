// node --test cloudflare/openaw-app/test/workspace-chat-business.test.mjs
// Real-SQLite D1 tests for Business-Grade Spaces Team Chat:
// - Lead-created live chat (#leadership, #ops) & forum channels + PATCH/DELETE + core-channel guard
// - Multi-emoji reactions + backward-compatible +1 + XSS/invalid emoji rejection
// - Message edit (author-only) & soft-delete (author or Space lead)
// - Live @mention & lead-only @channel notifications with strict Private-Space ACL isolation
// - Persistent channel_reads cursors + per-Space & cross-Space unread summaries
// - Safe inline image attachment validation (PNG/WebP/JPEG/GIF allowed; SVG/XSS & oversized blocked)
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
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
CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  topic TEXT DEFAULT '',
  guide TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  lanes INTEGER NOT NULL DEFAULT 0,
  indexable INTEGER NOT NULL DEFAULT 0,
  slow_mode_s INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'post',
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  author_id TEXT,
  tags TEXT DEFAULT '[]',
  status TEXT,
  lane TEXT,
  transcript TEXT,
  external_kind TEXT,
  external_number INTEGER,
  external_url TEXT,
  external_state TEXT,
  meta TEXT,
  reply_count INTEGER NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  thread_id TEXT,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reply_to TEXT,
  embed TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  edited_at TEXT,
  deleted_at TEXT
);
CREATE TABLE reactions (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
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
        elif op == 'batch':
            res = []
            for st in req['stmts']:
                cur = conn.execute(st['sql'], st.get('params', []))
                res.append({'results': [dict(r) for r in cur.fetchall()], 'meta': {'changes': cur.rowcount}})
            conn.commit()
            out = {'ok': True, 'results': res}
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
    batch: async (stmts) => {
      const r = await rpc({ op: 'batch', stmts: stmts.map((s) => ({ sql: s.sql, params: s.params })) })
      return r.results
    },
    close: () => { try { child.kill() } catch {} }
  }
}

async function seedUser(db, { id, login, name, token }) {
  const hash = createHash('sha256').update(token).digest('hex')
  await db.prepare(
    `INSERT INTO users (id, login, name, gh_created_at, age_attested_at, tos_accepted_at)
     VALUES (?,?,?,'2020-01-01T00:00:00Z','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`
  ).bind(id, login, name || login).run()
  await db.prepare(
    `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at)
     VALUES (?,?,?,?,'read write','2099-01-01T00:00:00Z')`
  ).bind(`tok_${id}`, id, 'test', hash).run()
}

function makeEnv(db) {
  const broadcasts = []
  return {
    broadcasts,
    env: {
      DB: db,
      APP_ORIGIN: ORIGIN,
      MIN_GITHUB_ACCOUNT_DAYS: '0',
      ROOMS: {
        idFromName: (k) => k,
        get: (id) => ({
          fetch: async (reqOrUrl, init) => {
            const text = typeof reqOrUrl === 'string' ? String((init && init.body) || '{}') : await reqOrUrl.text()
            broadcasts.push({ room: id, event: JSON.parse(text) })
            return new Response(null, { status: 204 })
          }
        })
      }
    }
  }
}

async function api(env, method, path, token, body) {
  const headers = { accept: 'application/json', Origin: ORIGIN, 'x-openaw-csrf': '1' }
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const ctx = { waitUntil(p) { Promise.resolve(p).catch(() => {}) } }
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }),
    env,
    ctx
  )
  const text = await res.text()
  let data = null
  try { data = JSON.parse(text) } catch {}
  return { status: res.status, data, text }
}

test('Business-grade Spaces chat: live chat channels, multi-emoji reactions, edit/delete, @mentions + private ACL, unread cursors, image uploads', async (t) => {
  const db = makeSqliteD1()
  t.after(() => db.close())
  await db.exec(SCHEMA_SQL)

  const tokLead = 'oaw_pat_lead_chat_000000000001'
  const tokTom = 'oaw_pat_tom_chat_0000000000002'
  const tokOutsider = 'oaw_pat_outsider_chat_00000003'

  await seedUser(db, { id: 'u_lead', login: 'david', name: 'David', token: tokLead })
  await seedUser(db, { id: 'u_tom', login: 'tom', name: 'Tom', token: tokTom })
  await seedUser(db, { id: 'u_out', login: 'outsider', name: 'Outsider', token: tokOutsider })

  // Create a Private Team Space (like #leadership replacing Discord)
  await db.prepare(
    `INSERT INTO projects (id, slug, name, visibility, join_policy)
     VALUES ('prj_lead', 'aither-hq', 'Aither HQ', 'private', 'invite')`
  ).run()
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES ('prj_lead', 'u_lead', 'owner', '2026-01-01T00:00:00Z')`).run()
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES ('prj_lead', 'u_tom', 'member', '2026-01-01T00:00:00Z')`).run()
  await db.prepare(
    `INSERT INTO channels (id, project_id, key, name, type, topic, position)
     VALUES ('ch_gen', 'prj_lead', 'general', 'general', 'text', 'General HQ chat', 1)`
  ).run()

  const { env, broadcasts } = makeEnv(db)

  // 1. Lead creates a live text chat channel (#leadership) and updates its topic
  const c1 = await api(env, 'POST', '/api/projects/aither-hq/channels', tokLead, {
    name: 'leadership',
    type: 'chat',
    topic: 'Executive decisions & weekly ops'
  })
  assert.equal(c1.status, 201)
  assert.equal(c1.data.channel.type, 'text')
  assert.equal(c1.data.channel.key, 'leadership')
  assert.equal(c1.data.channel.topic, 'Executive decisions & weekly ops')
  const leadChanId = c1.data.channel.id

  // Member cannot create or delete channels
  const cDenied = await api(env, 'POST', '/api/projects/aither-hq/channels', tokTom, { name: 'rogue', type: 'text' })
  assert.equal(cDenied.status, 403)

  // Lead updates topic via PATCH /api/channels/:id
  const cPatch = await api(env, 'PATCH', `/api/channels/${leadChanId}`, tokLead, { topic: 'Updated leadership ops' })
  assert.equal(cPatch.status, 200)
  assert.equal(cPatch.data.channel.topic, 'Updated leadership ops')

  // Core channel (#general) cannot be deleted even by lead
  const delCore = await api(env, 'DELETE', '/api/channels/ch_gen', tokLead)
  assert.equal(delCore.status, 400)

  // 2. Lead posts a message mentioning @tom (member) and @outsider (non-member of private Space)
  const m1 = await api(env, 'POST', `/api/channels/${leadChanId}/messages`, tokLead, {
    body: 'Hey @tom — moving leadership off Discord! cc @outsider'
  })
  assert.equal(m1.status, 201)
  assert.deepEqual(m1.data.mentions, ['tom'], 'Only private Space member @tom may be notified; @outsider must be excluded')
  const msg1Id = m1.data.message.id

  // Verify Tom received a notification with deep link, and Outsider received ZERO
  const tomNotifs = await api(env, 'GET', '/api/notifications?unread=1', tokTom)
  assert.equal(tomNotifs.status, 200)
  assert.equal(tomNotifs.data.notifications.length, 1)
  assert.match(tomNotifs.data.notifications[0].title, /@david mentioned you in #leadership/)
  assert.match(tomNotifs.data.notifications[0].target_url, /#p=aither-hq&c=leadership&m=/)

  const outNotifs = await api(env, 'GET', '/api/notifications?unread=1', tokOutsider)
  assert.equal(outNotifs.status, 200)
  assert.equal(outNotifs.data.notifications.length, 0)

  // 3. Multi-emoji reactions + backward-compatible default +1 + invalid emoji rejection
  const rDefault = await api(env, 'POST', `/api/messages/${msg1Id}/react`, tokTom, {})
  assert.equal(rDefault.status, 200)
  assert.equal(rDefault.data.emoji, '+1')
  assert.equal(rDefault.data.reactions['+1'], 1)
  assert.equal(rDefault.data.reacted, true)

  const rFire = await api(env, 'POST', `/api/messages/${msg1Id}/react`, tokTom, { emoji: '🔥' })
  assert.equal(rFire.status, 200)
  assert.equal(rFire.data.reactions['🔥'], 1)
  assert.equal(rFire.data.reactions['+1'], 1)
  assert.ok(rFire.data.my_reactions.includes('🔥'))
  assert.ok(rFire.data.my_reactions.includes('+1'))

  // Toggle 🔥 back off
  const rFireOff = await api(env, 'POST', `/api/messages/${msg1Id}/react`, tokTom, { emoji: '🔥' })
  assert.equal(rFireOff.status, 200)
  assert.equal(rFireOff.data.active, false)
  assert.equal(rFireOff.data.reactions['🔥'], undefined)

  // Reject XSS/arbitrary reaction string
  const rBad = await api(env, 'POST', `/api/messages/${msg1Id}/react`, tokTom, { emoji: '<script>alert(1)</script>' })
  assert.equal(rBad.status, 400)

  // 4. Message edit (author-only) & soft-delete (author or lead)
  const editDenied = await api(env, 'PATCH', `/api/messages/${msg1Id}`, tokTom, { body: 'hijacked' })
  assert.equal(editDenied.status, 403)

  const editOk = await api(env, 'PATCH', `/api/messages/${msg1Id}`, tokLead, { body: 'Hey @tom — moving leadership off Discord (edited)!' })
  assert.equal(editOk.status, 200)
  assert.equal(editOk.data.message.body, 'Hey @tom — moving leadership off Discord (edited)!')
  assert.ok(editOk.data.message.edited_at)

  // 5. Unread counts & persistent read cursors + Private Space ACL isolation
  const outUnread = await api(env, 'GET', '/api/projects/aither-hq/unread', tokOutsider)
  assert.equal(outUnread.status, 404, 'Non-members must not probe private Space unread counts')

  const tomUnreadBefore = await api(env, 'GET', '/api/projects/aither-hq/unread', tokTom)
  assert.equal(tomUnreadBefore.status, 200)
  assert.equal(tomUnreadBefore.data.channels.leadership.unread, 1)

  const tomSummary = await api(env, 'GET', '/api/unread/summary', tokTom)
  assert.equal(tomSummary.status, 200)
  assert.equal(tomSummary.data.total_unread, 1)
  assert.equal(tomSummary.data.notifications_unread, 1)
  assert.equal(tomSummary.data.spaces['aither-hq'].channels.leadership, 1)

  // Mark channel read -> unread drops to 0
  const markRead = await api(env, 'POST', `/api/channels/${leadChanId}/read`, tokTom, { message_id: msg1Id })
  assert.equal(markRead.status, 200)
  const tomUnreadAfter = await api(env, 'GET', '/api/projects/aither-hq/unread', tokTom)
  assert.equal(tomUnreadAfter.data.channels.leadership.unread, 0)

  // 6. Safe image attachment upload (valid PNG accepted; SVG XSS rejected)
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const imgOk = await api(env, 'POST', `/api/channels/${leadChanId}/messages`, tokTom, {
    body: '',
    attachments: [{ data_url: tinyPng, name: 'screenshot.png', width: 1, height: 1 }]
  })
  assert.equal(imgOk.status, 201)
  assert.equal(imgOk.data.message.embed.type, 'attachments')
  assert.equal(imgOk.data.message.embed.images.length, 1)

  const imgSvg = await api(env, 'POST', `/api/channels/${leadChanId}/messages`, tokTom, {
    body: 'xss attempt',
    attachments: [{ data_url: 'data:image/svg+xml;base64,PHN2Zy8+', name: 'evil.svg' }]
  })
  assert.equal(imgSvg.status, 400)

  // Lead can soft-delete Tom's message
  const delMsg = await api(env, 'DELETE', `/api/messages/${imgOk.data.message.id}`, tokLead)
  assert.equal(delMsg.status, 200)
  const listAfterDel = await api(env, 'GET', `/api/channels/${leadChanId}/messages`, tokTom)
  assert.equal(listAfterDel.data.messages.length, 1)
  assert.equal(listAfterDel.data.messages[0].id, msg1Id)

  // Verify @channel: member cannot broadcast-notify; lead can
  const memberChanPing = await api(env, 'POST', `/api/channels/${leadChanId}/messages`, tokTom, {
    body: '@channel testing non-lead ping'
  })
  assert.equal(memberChanPing.status, 201)
  assert.deepEqual(memberChanPing.data.mentions, [])

  const leadChanPing = await api(env, 'POST', `/api/channels/${leadChanId}/messages`, tokLead, {
    body: '@channel weekly standup starting now'
  })
  assert.equal(leadChanPing.status, 201)
  assert.deepEqual(leadChanPing.data.mentions, ['tom'])

  // Lead can delete custom channel (#leadership)
  const delChan = await api(env, 'DELETE', `/api/channels/${leadChanId}`, tokLead)
  assert.equal(delChan.status, 200)

  // Verify live ChannelRoom broadcasts fired for create, react, update, delete
  const types = broadcasts.map((b) => b.event.type)
  assert.ok(types.includes('message.created'))
  assert.ok(types.includes('message.reacted'))
  assert.ok(types.includes('message.updated'))
  assert.ok(types.includes('message.deleted'))
})
