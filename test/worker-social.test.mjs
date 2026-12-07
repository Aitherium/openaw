// node --test test/worker-social.test.mjs
// Exercises the full openAW social layer (src/social/social-api.js) against REAL SQLite (same engine as Cloudflare D1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import test, { after } from 'node:test'
import { ensureSocialTables, createSocialRoutes, renderOgPermalink } from '../src/social/social-api.js'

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
CREATE TABLE votes (
  thread_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (thread_id, user_id)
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
CREATE TABLE member_profiles (
  user_id TEXT PRIMARY KEY,
  headline TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  skills_json TEXT NOT NULL DEFAULT '[]',
  languages_json TEXT NOT NULL DEFAULT '[]',
  non_tech_skills_json TEXT NOT NULL DEFAULT '[]',
  availability TEXT NOT NULL DEFAULT 'open',
  aither_space_handle TEXT NOT NULL DEFAULT '',
  github_url TEXT NOT NULL DEFAULT '',
  website_url TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  featured_projects_json TEXT NOT NULL DEFAULT '[]',
  linkedin_url TEXT NOT NULL DEFAULT '',
  discord_handle TEXT NOT NULL DEFAULT '',
  x_handle TEXT NOT NULL DEFAULT '',
  bsky_handle TEXT NOT NULL DEFAULT '',
  substack_url TEXT NOT NULL DEFAULT '',
  verification_tier TEXT NOT NULL DEFAULT 'unverified',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  reporter_id TEXT,
  message_id TEXT,
  thread_id TEXT,
  reason TEXT NOT NULL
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
  return {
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
}

// Mirror the exact helper signatures from src/worker.js
class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code)
    this.status = status
    this.code = code
  }
}

function fail(status, code, message) {
  throw new HttpError(status, code, message)
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })
}

async function readJson(req) {
  const ct = req.headers.get('content-type') || ''
  if (!ct.toLowerCase().startsWith('application/json')) fail(415, 'unsupported_media_type', 'Send JSON')
  const raw = await req.text()
  try {
    const v = JSON.parse(raw || '{}')
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw 0
    return v
  } catch {
    fail(400, 'bad_json', 'Body must be a JSON object')
  }
}

function str(v, max, { min = 0, name = 'value' } = {}) {
  if (typeof v !== 'string') fail(400, 'invalid', `${name} must be text`)
  const s = v.trim()
  if (s.length < min) fail(400, 'invalid', `${name} is required`)
  if (s.length > max) fail(400, 'invalid', `${name} is too long (max ${max})`)
  return s
}

let idSeq = 0
function newId(prefix) {
  idSeq += 1
  return `${prefix}_${Date.now().toString(36)}${idSeq.toString(36).padStart(4, '0')}`
}

function nowIso() {
  return new Date().toISOString()
}

const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first()
const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results || []
const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run()

const SITE_ADMINS = new Set(['david', 'wizzense'])
function isSiteAdmin(user, env) {
  if (!user || user.banned_at || !user.login) return false
  const extra = env && env.SITE_ADMIN_LOGINS ? String(env.SITE_ADMIN_LOGINS).split(',').map((s) => s.trim().toLowerCase()) : []
  const login = String(user.login).toLowerCase()
  return SITE_ADMINS.has(login) || extra.includes(login)
}

const RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 }
function effectiveRole(user, membership) {
  if (!user || user.banned_at || !membership || membership.banned_at) return 'visitor'
  return membership.role
}

function can(action, { user, membership, project, channel, thread }) {
  const role = effectiveRole(user, membership)
  const r = RANK[role]
  if (action === 'read') {
    if (project.visibility === 'public' || project.visibility === 'unlisted') return true
    return r >= 1
  }
  if (!user || user.banned_at) return false
  switch (action) {
    case 'reply_thread':
      if (!thread) return false
      if (channel.type === 'feed') return r >= 1
      if (channel.type === 'forum') return project.discussion_policy === 'members' ? r >= 1 : r >= 2
      return false
    case 'vote':
      if (membership && membership.muted_until && membership.muted_until > new Date().toISOString()) return false
      return project && project.discussion_policy === 'members' ? r >= 1 : r >= 2
    case 'lead':
      return r >= 3 || isSiteAdmin(user)
    default:
      return false
  }
}

const membershipOf = (env, projectId, userId) =>
  userId ? one(env, 'SELECT * FROM memberships WHERE project_id = ? AND user_id = ?', projectId, userId) : null

async function listProjects(env, user) {
  const rows = await all(
    env,
    `SELECT p.id, p.slug, p.name, p.description, p.visibility, p.join_policy, p.discussion_policy,
            m.role, m.banned_at AS member_banned
       FROM projects p
       LEFT JOIN memberships m ON m.project_id = p.id AND m.user_id = ?
      WHERE p.visibility = 'public' OR (m.role IS NOT NULL AND m.banned_at IS NULL)
      ORDER BY p.is_hub DESC, p.position, p.name`,
    user ? user.id : null
  )
  return rows.map((p) => ({
    slug: p.slug,
    name: p.name,
    description: p.description,
    visibility: p.visibility,
    joined: Boolean(p.role && !p.member_banned),
    role: p.member_banned ? 'visitor' : p.role || null,
  }))
}

async function loadProject(env, slug) {
  const p = await one(env, 'SELECT * FROM projects WHERE slug = ?', String(slug || '').toLowerCase())
  if (!p) fail(404, 'not_found', 'Project not found')
  return p
}

async function loadThread(env, id, user) {
  const thread = await one(env, 'SELECT * FROM threads WHERE id = ? AND deleted_at IS NULL', id)
  if (!thread) fail(404, 'not_found', 'Thread not found')
  const channel = await one(env, 'SELECT * FROM channels WHERE id = ?', thread.channel_id)
  if (!channel) fail(404, 'not_found', 'Channel not found')
  const project = await one(env, 'SELECT * FROM projects WHERE id = ?', thread.project_id)
  if (!project) fail(404, 'not_found', 'Project not found')
  const membership = await membershipOf(env, project.id, user && user.id)
  if (!can('read', { user, membership, project, channel })) fail(404, 'not_found', 'Thread not found')
  return { thread, channel, project, membership }
}

const deps = {
  json, fail, one, all, run, newId, nowIso, readJson, str,
  can, isSiteAdmin, listProjects, loadProject, membershipOf, loadThread,
}
const ROUTES = createSocialRoutes(deps)

const db = createSqliteD1()
after(() => db.close())

const BASE_ENV = { APP_ORIGIN: ORIGIN, DB: db }

const USERS = {
  david: { id: 'u_david', login: 'david', name: 'David <Admin>', avatar_url: null, banned_at: null },
  roger: { id: 'u_roger', login: 'vroger', name: 'Roger Lund', avatar_url: null, banned_at: null },
  alice: { id: 'u_alice', login: 'alice', name: 'Alice Builder', avatar_url: null, banned_at: null },
  stranger: { id: 'u_stranger', login: 'stranger', name: 'Stranger', avatar_url: null, banned_at: null },
}

async function callRoute(method, path, { user = null, body, env = BASE_ENV } = {}) {
  const url = new URL(`${ORIGIN}${path}`)
  const cleanPath = url.pathname.replace(/\/+$/, '')
  const headers = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  const req = new Request(url.toString(), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  try {
    for (const [meth, re, fn] of ROUTES) {
      const m = meth === method ? re.exec(cleanPath) : null
      if (m) {
        return await fn({ req, env, ctx: { waitUntil() {} }, url, user, viaToken: false }, ...m.slice(1).map(decodeURIComponent))
      }
    }
    return json({ error: { code: 'not_found', message: 'No such endpoint' } }, 404)
  } catch (e) {
    if (e instanceof HttpError) {
      return json({ error: { code: e.code, message: e.message } }, e.status)
    }
    throw e
  }
}

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8')
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function seedFixture() {
  await db.exec(SCHEMA_SQL)
  const old = '2025-01-01T00:00:00.000Z'
  const recent = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_david', 101, 'david', 'David <Admin>', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_roger', 102, 'vroger', 'Roger Lund', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_alice', 103, 'alice', 'Alice Builder', old),
    db.prepare('INSERT INTO users (id, github_id, login, name, gh_created_at) VALUES (?,?,?,?,?)').bind('u_stranger', 104, 'stranger', 'Stranger', old),
    db.prepare("INSERT INTO member_profiles (user_id, headline, bio, skills_json) VALUES ('u_david', 'Chief Architect \"<script>alert(1)</script>\"', 'Building sovereign AI & openAW', '[\"Rust\",\"CUDA\"]')"),
    db.prepare("INSERT INTO member_profiles (user_id, headline, bio, skills_json) VALUES ('u_alice', 'Distributed Systems Engineer', 'Ships fast', '[\"TypeScript\",\"Cloudflare\"]')"),
    // Public Space
    db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, discussion_policy, position) VALUES ('prj_pub','openaw','openAW Hub','Public community hub & \"<img src=x>\"',1,'public','open','members',0)"),
    // Private Space
    db.prepare("INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, discussion_policy, position) VALUES ('prj_priv','secret-lab','Secret Lab','Top secret private R&D space',0,'private','invite','members',1)"),
    // Memberships
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_pub','u_david','owner')"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_pub','u_roger','lead')"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_pub','u_alice','member')"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_priv','u_david','owner')"),
    db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_priv','u_roger','member')"),
    // Channels
    db.prepare("INSERT INTO channels (id, project_id, key, name, type, indexable) VALUES ('ch_pub_upd','prj_pub','updates','Updates','forum',1)"),
    db.prepare("INSERT INTO channels (id, project_id, key, name, type, indexable) VALUES ('ch_priv_upd','prj_priv','updates','Secret Updates','forum',0)"),
    // Public thread & Private thread
    db.prepare("INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id, tags, reply_count, vote_count, created_at, updated_at, last_activity_at) VALUES ('thr_pub_1','ch_pub_upd','prj_pub','post','Public Launch <v1>','Welcome to openAW social layer','u_david','[\"Update\"]',2,5,?,?,?)").bind(recent, recent, recent),
    db.prepare("INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id, tags, reply_count, vote_count, created_at, updated_at, last_activity_at) VALUES ('thr_priv_1','ch_priv_upd','prj_priv','post','Classified Nuclear Blueprint','Ultra secret private body 999','u_david','[\"Secret\"]',1,99,?,?,?)").bind(recent, recent, recent),
  ])
}

test('ensureSocialTables is idempotent and migrates legacy messages/reports tables', async () => {
  await seedFixture()
  await ensureSocialTables(BASE_ENV)
  await ensureSocialTables(BASE_ENV) // second call hits WeakSet cache cleanly

  const msgCols = await all(BASE_ENV, 'PRAGMA table_info(messages)')
  assert.ok(msgCols.some((c) => c.name === 'parent_message_id'))
  assert.ok(msgCols.some((c) => c.name === 'vote_score'))

  const repCols = await all(BASE_ENV, 'PRAGMA table_info(reports)')
  assert.ok(repCols.some((c) => c.name === 'status'))
  assert.ok(repCols.some((c) => c.name === 'resolved_by'))
})

test('Follow/Connect graph: follow, mutual, unfollow, self-follow blocked, notification emitted', async () => {
  // Self-follow blocked
  const selfRes = await callRoute('POST', '/api/profiles/david/follow', { user: USERS.david })
  assert.equal(selfRes.status, 400)

  // Alice follows Roger
  const f1 = await callRoute('POST', '/api/profiles/vroger/follow', { user: USERS.alice })
  assert.equal(f1.status, 200)
  const f1Data = await f1.json()
  assert.equal(f1Data.is_following, true)
  assert.equal(f1Data.is_mutual, false)
  assert.equal(f1Data.followers_count, 1)

  // Roger got a follow notification
  const nRes = await callRoute('GET', '/api/notifications?unread=1', { user: USERS.roger })
  assert.equal(nRes.status, 200)
  const nData = await nRes.json()
  assert.ok(nData.unread_count >= 1)
  assert.ok(nData.notifications.some((n) => n.kind === 'follow' && n.actor_login === 'alice'))

  // Roger follows Alice back -> mutual!
  const f2 = await callRoute('POST', '/api/profiles/alice/follow', { user: USERS.roger })
  assert.equal(f2.status, 200)
  assert.equal((await f2.json()).is_mutual, true)

  // Network endpoint reflects counts + mutual + lists
  const netRes = await callRoute('GET', '/api/profiles/vroger/network', { user: USERS.alice })
  assert.equal(netRes.status, 200)
  const net = await netRes.json()
  assert.equal(net.followers_count, 1)
  assert.equal(net.following_count, 1)
  assert.equal(net.is_following, true)
  assert.equal(net.is_mutual, true)
  assert.equal(net.followers[0].login, 'alice')
  assert.equal(net.following[0].login, 'alice')

  // Alice unfollows Roger
  const uf = await callRoute('DELETE', '/api/profiles/vroger/follow', { user: USERS.alice })
  assert.equal(uf.status, 200)
  const ufData = await uf.json()
  assert.equal(ufData.is_following, false)
  assert.equal(ufData.is_mutual, false)
  assert.equal(ufData.followers_count, 0)

  // Re-establish Alice -> Roger follow for feed tests below
  await callRoute('POST', '/api/profiles/vroger/follow', { user: USERS.alice })
})

test('Proof-of-Work endorsements: self-endorse blocked, space membership verified, notification emitted', async () => {
  // Self-endorse blocked
  const selfEnd = await callRoute('POST', '/api/profiles/alice/endorse', {
    user: USERS.alice,
    body: { skill: 'TypeScript', note: 'I am great' },
  })
  assert.equal(selfEnd.status, 400)

  // Stranger trying to endorse Alice in openaw (stranger is NOT a member of openaw) -> 403
  const nonMem = await callRoute('POST', '/api/profiles/alice/endorse', {
    user: USERS.stranger,
    body: { skill: 'TypeScript', space_slug: 'openaw' },
  })
  assert.equal(nonMem.status, 403)

  // David trying to endorse Alice in secret-lab (Alice is NOT a member of secret-lab) -> 400
  const targetNotMem = await callRoute('POST', '/api/profiles/alice/endorse', {
    user: USERS.david,
    body: { skill: 'TypeScript', space_slug: 'secret-lab' },
  })
  assert.equal(targetNotMem.status, 400)

  // Roger endorses Alice in openaw (both are members) -> 201
  const okEnd = await callRoute('POST', '/api/profiles/alice/endorse', {
    user: USERS.roger,
    body: { skill: 'TypeScript', note: 'Built the edge worker cleanly', space_slug: 'openaw' },
  })
  assert.equal(okEnd.status, 201)
  const endData = await okEnd.json()
  assert.equal(endData.endorsement.skill, 'TypeScript')
  assert.equal(endData.endorsement.space_slug, 'openaw')
  assert.equal(endData.endorsement.endorser_login, 'vroger')

  // List endorsements
  const listRes = await callRoute('GET', '/api/profiles/alice/endorsements', { user: USERS.stranger })
  assert.equal(listRes.status, 200)
  const list = await listRes.json()
  assert.equal(list.endorsements.length, 1)
  assert.equal(list.endorsements[0].endorser_login, 'vroger')

  // Alice received endorsement notification
  const nRes = await callRoute('GET', '/api/notifications?unread=1', { user: USERS.alice })
  const nData = await nRes.json()
  assert.ok(nData.notifications.some((n) => n.kind === 'endorsement' && n.actor_login === 'vroger'))
})

test('Cross-World Home Feed & Personal Posts: private Space isolation, followers visibility, https-only URLs, polls, voting & sorting', async () => {
  // Reject non-https link_url / media_url
  const badUrl = await callRoute('POST', '/api/feed/posts', {
    user: USERS.roger,
    body: { body: 'Bad link', link_url: 'javascript:alert(1)' },
  })
  assert.equal(badUrl.status, 400)

  const httpMedia = await callRoute('POST', '/api/feed/posts', {
    user: USERS.roger,
    body: { body: 'Insecure image', media_url: 'http://example.com/img.png' },
  })
  assert.equal(httpMedia.status, 400)

  // Roger posts a public post with poll + https link
  const pubPostRes = await callRoute('POST', '/api/feed/posts', {
    user: USERS.roger,
    body: {
      body: 'Shipping openAW social layer today! cc @alice',
      visibility: 'public',
      link_url: 'https://www.openaw.org/',
      poll: { question: 'Favorite feature?', options: ['Nested Comments', 'DMs', 'Bounties'] },
    },
  })
  assert.equal(pubPostRes.status, 201)
  const pubPost = (await pubPostRes.json()).post
  assert.equal(pubPost.poll.options.length, 3)

  // Roger posts a followers-only post
  const folPostRes = await callRoute('POST', '/api/feed/posts', {
    user: USERS.roger,
    body: {
      body: 'Followers-only roadmap preview 777',
      visibility: 'followers',
    },
  })
  assert.equal(folPostRes.status, 201)
  const folPost = (await folPostRes.json()).post

  // Upvote public post
  const voteRes = await callRoute('POST', `/api/feed/posts/${pubPost.id}/vote`, {
    user: USERS.alice,
    body: { dir: 1 },
  })
  assert.equal(voteRes.status, 200)
  assert.equal((await voteRes.json()).votes, 1)

  // Outsider cannot vote on followers-only post -> 404
  const strangerVoteFol = await callRoute('POST', `/api/feed/posts/${folPost.id}/vote`, {
    user: USERS.stranger,
    body: { dir: 1 },
  })
  assert.equal(strangerVoteFol.status, 404)

  // SECURITY ISOLATION: Stranger & anonymous NEVER see private Space thread OR followers-only post
  for (const viewer of [null, USERS.stranger]) {
    const feedRes = await callRoute('GET', '/api/feed?sort=hot&limit=30', { user: viewer })
    assert.equal(feedRes.status, 200)
    const feed = await feedRes.json()
    assert.ok(feed.items.some((i) => i.id === 'thr_pub_1'), 'public thread visible')
    assert.ok(feed.items.some((i) => i.id === pubPost.id), 'public post visible')
    assert.equal(feed.items.some((i) => i.id === 'thr_priv_1'), false, 'private Space thread MUST NOT leak')
    assert.equal(feed.items.some((i) => i.id === folPost.id), false, 'followers-only post MUST NOT leak')
  }

  // Alice follows Roger (but is NOT in secret-lab): sees followers-only post, still does NOT see secret-lab thread
  const aliceFeed = await (await callRoute('GET', '/api/feed?sort=new&limit=30', { user: USERS.alice })).json()
  assert.ok(aliceFeed.items.some((i) => i.id === folPost.id))
  assert.equal(aliceFeed.items.some((i) => i.id === 'thr_priv_1'), false)

  // Following feed for Alice includes Roger's posts and NOT David's unfollowed thread
  const aliceFollowing = await (await callRoute('GET', '/api/feed?sort=following&limit=30', { user: USERS.alice })).json()
  assert.ok(aliceFollowing.items.some((i) => i.id === pubPost.id))
  assert.ok(aliceFollowing.items.some((i) => i.id === folPost.id))
  assert.equal(aliceFollowing.items.some((i) => i.id === 'thr_pub_1'), false)

  // David IS a member of secret-lab: sees private thread in top sort at #1 (99 votes)
  const davidTop = await (await callRoute('GET', '/api/feed?sort=top&limit=30', { user: USERS.david })).json()
  assert.equal(davidTop.items[0].id, 'thr_priv_1')
})

test('Nested comment trees + voting + @mention notifications + private thread isolation', async () => {
  // Outsider cannot read or comment on private thread -> 404
  assert.equal((await callRoute('GET', '/api/threads/thr_priv_1/comments', { user: USERS.stranger })).status, 404)
  assert.equal((await callRoute('POST', '/api/threads/thr_priv_1/comments', { user: USERS.stranger, body: { body: 'Sneak in' } })).status, 404)

  // Alice posts top-level comment on public thread
  const c1Res = await callRoute('POST', '/api/threads/thr_pub_1/comments', {
    user: USERS.alice,
    body: { body: 'First root comment!' },
  })
  assert.equal(c1Res.status, 201)
  const c1 = (await c1Res.json()).comment

  // Roger replies nested under Alice's comment and @mentions david
  const c2Res = await callRoute('POST', '/api/threads/thr_pub_1/comments', {
    user: USERS.roger,
    body: { body: 'Nested reply to Alice cc @david', parent_id: c1.id },
  })
  assert.equal(c2Res.status, 201)
  const c2 = (await c2Res.json()).comment
  assert.equal(c2.parent_message_id, c1.id)

  // Second root comment by Roger with higher votes
  const c3Res = await callRoute('POST', '/api/threads/thr_pub_1/comments', {
    user: USERS.roger,
    body: { body: 'Second root comment (will be top voted)' },
  })
  const c3 = (await c3Res.json()).comment

  // Vote on c3 (+1 from David and Alice -> score 2) and downvote c1 (-1)
  await callRoute('POST', `/api/comments/${c3.id}/vote`, { user: USERS.david, body: { dir: 1 } })
  const v2 = await callRoute('POST', `/api/comments/${c3.id}/vote`, { user: USERS.alice, body: { dir: 1 } })
  assert.equal((await v2.json()).vote_score, 2)
  await callRoute('POST', `/api/comments/${c1.id}/vote`, { user: USERS.david, body: { dir: -1 } })

  // Fetch nested comment tree sorted by top
  const treeRes = await callRoute('GET', '/api/threads/thr_pub_1/comments?sort=top', { user: USERS.alice })
  assert.equal(treeRes.status, 200)
  const tree = await treeRes.json()
  assert.equal(tree.total, 3)
  assert.equal(tree.comments.length, 2)
  assert.equal(tree.comments[0].id, c3.id)
  assert.equal(tree.comments[0].vote_score, 2)
  assert.equal(tree.comments[0].my_vote, 1)
  assert.equal(tree.comments[1].id, c1.id)
  assert.equal(tree.comments[1].children.length, 1)
  assert.equal(tree.comments[1].children[0].id, c2.id)

  // Private comment created by David mentioning @stranger MUST NOT notify stranger or let stranger vote on it
  const privCommentRes = await callRoute('POST', '/api/threads/thr_priv_1/comments', {
    user: USERS.david,
    body: { body: 'Private note mentioning @stranger and @vroger' },
  })
  assert.equal(privCommentRes.status, 201)
  const privComment = (await privCommentRes.json()).comment
  assert.equal((await callRoute('POST', `/api/comments/${privComment.id}/vote`, { user: USERS.stranger, body: { dir: 1 } })).status, 404)

  const strangerNotifs = await (await callRoute('GET', '/api/notifications', { user: USERS.stranger })).json()
  assert.equal(strangerNotifs.notifications.some((n) => n.body.includes('Private note')), false)

  // Notifications mark read ({ ids } and { all: true })
  const aliceNotifs = await (await callRoute('GET', '/api/notifications?unread=1', { user: USERS.alice })).json()
  assert.ok(aliceNotifs.unread_count >= 1)
  const firstId = aliceNotifs.notifications[0].id
  const readOne = await callRoute('POST', '/api/notifications/read', { user: USERS.alice, body: { ids: [firstId] } })
  assert.equal(readOne.status, 200)
  assert.equal((await readOne.json()).unread_count, aliceNotifs.unread_count - 1)

  const readAll = await callRoute('POST', '/api/notifications/read', { user: USERS.alice, body: { all: true } })
  assert.equal(readAll.status, 200)
  assert.equal((await readAll.json()).unread_count, 0)
})

test('Direct Messages (1:1): canonical pair reuse, strict outsider 404 isolation, DM notifications', async () => {
  // Anonymous blocked
  assert.equal((await callRoute('GET', '/api/dms')).status, 401)

  // Alice starts DM with Roger
  const start1 = await callRoute('POST', '/api/dms/start', { user: USERS.alice, body: { to_login: 'vroger' } })
  assert.equal(start1.status, 201)
  const convId = (await start1.json()).conversation.id

  // Roger starting DM with Alice returns the EXACT same canonical conversation
  const start2 = await callRoute('POST', '/api/dms/start', { user: USERS.roger, body: { to_login: 'alice' } })
  assert.equal(start2.status, 200)
  assert.equal((await start2.json()).conversation.id, convId)

  // Alice sends a private DM
  const sendRes = await callRoute('POST', `/api/dms/${convId}/messages`, {
    user: USERS.alice,
    body: { body: 'Hey Roger, confidential DM 12345' },
  })
  assert.equal(sendRes.status, 201)

  // Outsider (stranger) is strictly blocked from reading or posting in this DM!
  assert.equal((await callRoute('GET', `/api/dms/${convId}/messages`, { user: USERS.stranger })).status, 404)
  assert.equal((await callRoute('POST', `/api/dms/${convId}/messages`, { user: USERS.stranger, body: { body: 'Intruder' } })).status, 404)

  // Roger lists DMs and reads the message
  const dmList = await (await callRoute('GET', '/api/dms', { user: USERS.roger })).json()
  assert.equal(dmList.conversations.length, 1)
  assert.equal(dmList.conversations[0].peer.login, 'alice')
  assert.ok(dmList.conversations[0].last_message.includes('confidential DM 12345'))

  const msgs = await (await callRoute('GET', `/api/dms/${convId}/messages`, { user: USERS.roger })).json()
  assert.equal(msgs.messages.length, 1)
  assert.equal(msgs.messages[0].sender_login, 'alice')

  // Roger received DM notification
  const rogerNotifs = await (await callRoute('GET', '/api/notifications?unread=1', { user: USERS.roger })).json()
  assert.ok(rogerNotifs.notifications.some((n) => n.kind === 'dm' && n.actor_login === 'alice'))
})

test('Opportunities (Jobs, Bounties & Gigs): create, external_url idempotent dedupe, filter, 1-click apply with profile summary', async () => {
  const payload = {
    kind: 'bounty',
    project_slug: 'openaw',
    title: 'Build WebGPU Shader Cache',
    body: 'Optimize shader pipeline startup time',
    compensation: '$500 USD',
    skills: ['TypeScript', 'WebGPU'],
    external_url: 'https://github.com/Aitherium/awdk/issues/42',
  }
  const c1 = await callRoute('POST', '/api/opportunities', { user: USERS.david, body: payload })
  assert.equal(c1.status, 201)
  const opp1 = (await c1.json()).opportunity

  // Duplicate external_url dedupes idempotently (returns 200 with same id)
  const c2 = await callRoute('POST', '/api/opportunities', {
    user: USERS.david,
    body: { ...payload, compensation: '$750 USD' },
  })
  assert.equal(c2.status, 200)
  const c2Json = await c2.json()
  assert.equal(c2Json.deduped, true)
  assert.equal(c2Json.opportunity.id, opp1.id)
  assert.equal(c2Json.opportunity.compensation, '$750 USD')

  // Search & filter
  const listRes = await callRoute('GET', '/api/opportunities?kind=bounty&q=WebGPU', { user: USERS.alice })
  assert.equal(listRes.status, 200)
  const list = await listRes.json()
  assert.equal(list.opportunities.length, 1)
  assert.equal(list.opportunities[0].applied, false)

  // Alice 1-click applies -> attaches her openAW profile summary & notifies David
  const appRes = await callRoute('POST', `/api/opportunities/${opp1.id}/apply`, {
    user: USERS.alice,
    body: { note: 'I can ship this in 2 days' },
  })
  assert.equal(appRes.status, 201)
  const appData = await appRes.json()
  assert.equal(appData.application.profile_summary.headline, 'Distributed Systems Engineer')
  assert.deepEqual(appData.application.profile_summary.skills, ['TypeScript', 'Cloudflare'])

  // Duplicate apply rejected -> 409
  assert.equal((await callRoute('POST', `/api/opportunities/${opp1.id}/apply`, { user: USERS.alice, body: { note: 'again' } })).status, 409)

  // David received application notification
  const dNotifs = await (await callRoute('GET', '/api/notifications?unread=1', { user: USERS.david })).json()
  assert.ok(dNotifs.notifications.some((n) => n.kind === 'opportunity_application' && n.actor_login === 'alice'))
})

test('World Events & RSVPs: idempotent source+external_id upsert, RSVP toggles, valid RFC 5545 .ics export & private Space isolation', async () => {
  const evPayload = {
    project_slug: 'openaw',
    title: 'Weekly openAW Community Hangout',
    description: 'Live demos, roadmap Q&A, and contributor onboarding',
    starts_at: '2026-12-10T18:00:00Z',
    ends_at: '2026-12-10T19:00:00Z',
    location_url: 'https://discord.gg/aitherium',
    source: 'awgather',
    external_id: 'evt_discord_999',
  }
  const e1 = await callRoute('POST', '/api/events', { user: USERS.david, body: evPayload })
  assert.equal(e1.status, 201)
  const ev1 = (await e1.json()).event

  // Idempotent upsert by source + external_id updates in place
  const e2 = await callRoute('POST', '/api/events', {
    user: USERS.david,
    body: { ...evPayload, title: 'Weekly openAW Community Hangout (Updated)' },
  })
  assert.equal(e2.status, 200)
  const e2Data = await e2.json()
  assert.equal(e2Data.upserted, true)
  assert.equal(e2Data.event.id, ev1.id)
  assert.equal(e2Data.event.title, 'Weekly openAW Community Hangout (Updated)')

  // Private Space event hidden from outsiders
  const privEv = await (await callRoute('POST', '/api/events', {
    user: USERS.david,
    body: {
      project_slug: 'secret-lab',
      title: 'Private Lab Sync',
      starts_at: '2026-12-11T18:00:00Z',
    },
  })).json()
  const strangerEvents = await (await callRoute('GET', '/api/events', { user: USERS.stranger })).json()
  assert.equal(strangerEvents.events.some((e) => e.id === privEv.event.id), false)
  assert.equal((await callRoute('GET', `/api/events/${privEv.event.id}/ics`, { user: USERS.stranger })).status, 404)

  // RSVP going -> interested -> none
  const r1 = await callRoute('POST', `/api/events/${ev1.id}/rsvp`, { user: USERS.alice, body: { status: 'going' } })
  assert.equal(r1.status, 200)
  assert.equal((await r1.json()).going_count, 1)

  const r2 = await callRoute('POST', `/api/events/${ev1.id}/rsvp`, { user: USERS.alice, body: { status: 'interested' } })
  const r2Data = await r2.json()
  assert.equal(r2Data.going_count, 0)
  assert.equal(r2Data.interested_count, 1)

  const r3 = await callRoute('POST', `/api/events/${ev1.id}/rsvp`, { user: USERS.alice, body: { status: 'none' } })
  assert.equal((await r3.json()).interested_count, 0)

  // Valid .ics calendar file
  const icsRes = await callRoute('GET', `/api/events/${ev1.id}/ics`)
  assert.equal(icsRes.status, 200)
  assert.ok((icsRes.headers.get('content-type') || '').includes('text/calendar'))
  const icsText = await icsRes.text()
  assert.ok(icsText.includes('BEGIN:VCALENDAR\r\n'))
  assert.ok(icsText.includes('BEGIN:VEVENT\r\n'))
  assert.ok(icsText.includes('DTSTART:20261210T180000Z\r\n'))
  assert.ok(icsText.includes('DTEND:20261210T190000Z\r\n'))
  assert.ok(icsText.includes('SUMMARY:Weekly openAW Community Hangout (Updated)\r\n'))
  assert.ok(icsText.includes('END:VCALENDAR\r\n'))
})

test('Moderation Queue: outsiders and regular members blocked, Space leads can inspect & dismiss/remove', async () => {
  // Seed a spam message + two reports in openaw
  await run(BASE_ENV, "INSERT INTO messages (id, channel_id, thread_id, author_id, body) VALUES ('msg_spam_1','ch_pub_upd','thr_pub_1','u_stranger','Buy cheap spam!')")
  await run(BASE_ENV, "INSERT INTO reports (id, project_id, reporter_id, message_id, reason) VALUES ('rep_1','prj_pub','u_alice','msg_spam_1','Spam link')")
  await run(BASE_ENV, "INSERT INTO reports (id, project_id, reporter_id, thread_id, reason) VALUES ('rep_2','prj_pub','u_alice','thr_pub_1','False alarm')")

  // Anonymous -> 401, Stranger -> 403, regular member Alice -> 403
  assert.equal((await callRoute('GET', '/api/projects/openaw/modqueue')).status, 401)
  assert.equal((await callRoute('GET', '/api/projects/openaw/modqueue', { user: USERS.stranger })).status, 403)
  assert.equal((await callRoute('GET', '/api/projects/openaw/modqueue', { user: USERS.alice })).status, 403)
  assert.equal((await callRoute('POST', '/api/projects/openaw/modqueue/rep_1/resolve', { user: USERS.alice, body: { action: 'remove' } })).status, 403)

  // Private Space modqueue returns 404 to non-member outsider
  assert.equal((await callRoute('GET', '/api/projects/secret-lab/modqueue', { user: USERS.stranger })).status, 404)

  // Space lead Roger views queue
  const qRes = await callRoute('GET', '/api/projects/openaw/modqueue', { user: USERS.roger })
  assert.equal(qRes.status, 200)
  const qData = await qRes.json()
  assert.equal(qData.reports.length, 2)

  // Roger resolves rep_1 with 'remove' -> soft-deletes msg_spam_1
  const remRes = await callRoute('POST', '/api/projects/openaw/modqueue/rep_1/resolve', {
    user: USERS.roger,
    body: { action: 'remove' },
  })
  assert.equal(remRes.status, 200)
  const deletedMsg = await one(BASE_ENV, "SELECT deleted_at FROM messages WHERE id = 'msg_spam_1'")
  assert.ok(deletedMsg.deleted_at, 'removed message must have deleted_at set')

  // Roger resolves rep_2 with 'dismiss' -> thread stays intact
  const disRes = await callRoute('POST', '/api/projects/openaw/modqueue/rep_2/resolve', {
    user: USERS.roger,
    body: { action: 'dismiss' },
  })
  assert.equal(disRes.status, 200)
  const intactThread = await one(BASE_ENV, "SELECT deleted_at FROM threads WHERE id = 'thr_pub_1'")
  assert.equal(intactThread.deleted_at, null)

  // Open queue is now empty
  const qAfter = await (await callRoute('GET', '/api/projects/openaw/modqueue', { user: USERS.roger })).json()
  assert.equal(qAfter.reports.length, 0)
})

test('awNest Human Verification Attestation: fail-closed when unconfigured, rejects forged/expired/mismatched tokens, accepts valid HMAC-SHA256 & Ed25519', async () => {
  // 1. Fail-closed 501 when AWNEST_VERIFY_SECRET is unset
  const unconf = await callRoute('POST', '/api/me/verify/awnest', {
    user: USERS.alice,
    body: { token: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJhbGljZSJ9.fake' },
    env: { ...BASE_ENV },
  })
  assert.equal(unconf.status, 501)
  assert.equal((await unconf.json()).error.code, 'awnest_not_configured')

  const secret = 'super-secret-awnest-hmac-key-2026'
  const hmacEnv = { ...BASE_ENV, AWNEST_VERIFY_SECRET: secret }
  const futureExp = Math.floor(Date.now() / 1000) + 600

  function makeHs256(payload, key = secret) {
    const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    const p = b64url(JSON.stringify(payload))
    const sig = b64url(createHmac('sha256', key).update(`${h}.${p}`).digest())
    return `${h}.${p}.${sig}`
  }

  // 2. Reject alg:none
  const noneTok = `${b64url(JSON.stringify({ alg: 'none' }))}.${b64url(JSON.stringify({ sub: 'alice', exp: futureExp }))}.aaaa`
  assert.equal((await callRoute('POST', '/api/me/verify/awnest', { user: USERS.alice, body: { token: noneTok }, env: hmacEnv })).status, 400)

  // 3. Reject wrong secret signature
  const badSig = makeHs256({ sub: 'alice', exp: futureExp }, 'wrong-secret')
  assert.equal((await callRoute('POST', '/api/me/verify/awnest', { user: USERS.alice, body: { token: badSig }, env: hmacEnv })).status, 401)

  // 4. Reject expired token
  const expired = makeHs256({ sub: 'alice', exp: Math.floor(Date.now() / 1000) - 60 })
  assert.equal((await callRoute('POST', '/api/me/verify/awnest', { user: USERS.alice, body: { token: expired }, env: hmacEnv })).status, 401)

  // 5. Reject subject mismatch (Roger's token replayed by Alice)
  const wrongSub = makeHs256({ login: 'vroger', exp: futureExp })
  assert.equal((await callRoute('POST', '/api/me/verify/awnest', { user: USERS.alice, body: { token: wrongSub }, env: hmacEnv })).status, 403)

  // 6. Valid HS256 token upgrades Alice to awnest_human
  const goodHs = makeHs256({ sub: 'u_alice', login: 'alice', exp: futureExp })
  const okHs = await callRoute('POST', '/api/me/verify/awnest', { user: USERS.alice, body: { token: goodHs }, env: hmacEnv })
  assert.equal(okHs.status, 200)
  const okHsData = await okHs.json()
  assert.equal(okHsData.verification_tier, 'awnest_human')
  assert.equal(okHsData.awnest_verified, true)
  const aliceRow = await one(BASE_ENV, "SELECT verification_tier FROM member_profiles WHERE user_id = 'u_alice'")
  assert.equal(aliceRow.verification_tier, 'awnest_human')

  // 7. Valid Ed25519 token upgrades Roger to awnest_human
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const edEnv = { ...BASE_ENV, AWNEST_VERIFY_SECRET: pubPem }
  const h = b64url(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }))
  const p = b64url(JSON.stringify({ login: 'vroger', exp: futureExp }))
  const edSig = b64url(cryptoSign(null, Buffer.from(`${h}.${p}`, 'utf8'), privateKey))
  const okEd = await callRoute('POST', '/api/me/verify/awnest', { user: USERS.roger, body: { token: `${h}.${p}.${edSig}` }, env: edEnv })
  assert.equal(okEd.status, 200)
  const rogerRow = await one(BASE_ENV, "SELECT verification_tier FROM member_profiles WHERE user_id = 'u_roger'")
  assert.equal(rogerRow.verification_tier, 'awnest_human')
})

test('renderOgPermalink: /u/:login, /s/:slug, /t/:id with strict HTML escaping, SPA redirect, and 404 for private Spaces/threads', async () => {
  // 1. User permalink escapes HTML/XSS in name & headline
  const uRes = await renderOgPermalink(BASE_ENV, new URL(`${ORIGIN}/u/david`), deps)
  assert.equal(uRes.status, 200)
  const uHtml = await uRes.text()
  assert.ok(uHtml.includes('property="og:title" content="David &lt;Admin&gt; (@david) · openAW"'))
  assert.ok(uHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.equal(uHtml.includes('<script>alert(1)</script>'), false, 'raw script tag MUST be escaped')
  assert.ok(uHtml.includes('name="twitter:card" content="summary_large_image"'))
  assert.ok(uHtml.includes('http-equiv="refresh" content="0;url=/#u=david"'))
  assert.equal(uHtml.includes('window.location.replace'), false, 'CSP-safe redirect uses meta refresh without inline script')
  assert.equal(/<script(?![^>]*\bsrc=)/i.test(uHtml), false, 'permalink HTML must contain zero inline scripts')

  // 2. Public Space permalink
  const sRes = await renderOgPermalink(BASE_ENV, new URL(`${ORIGIN}/s/openaw`), deps)
  assert.equal(sRes.status, 200)
  const sHtml = await sRes.text()
  assert.ok(sHtml.includes('property="og:title" content="openAW Hub · openAW"'))
  assert.ok(sHtml.includes('&lt;img src=x&gt;'))
  assert.ok(sHtml.includes('http-equiv="refresh" content="0;url=/#p=openaw"'))

  // 3. Private Space permalink -> 404 (no leak!)
  const sPriv = await renderOgPermalink(BASE_ENV, new URL(`${ORIGIN}/s/secret-lab`), deps)
  assert.equal(sPriv.status, 404)
  const sPrivHtml = await sPriv.text()
  assert.equal(sPrivHtml.includes('Secret Lab'), false)

  // 4. Public Thread permalink
  const tRes = await renderOgPermalink(BASE_ENV, new URL(`${ORIGIN}/t/thr_pub_1`), deps)
  assert.equal(tRes.status, 200)
  const tHtml = await tRes.text()
  assert.ok(tHtml.includes('Public Launch &lt;v1&gt;'))
  assert.ok(tHtml.includes('http-equiv="refresh" content="0;url=/#p=openaw&amp;t=thr_pub_1"'))

  // 5. Private Thread permalink -> 404 (no leak!)
  const tPriv = await renderOgPermalink(BASE_ENV, new URL(`${ORIGIN}/t/thr_priv_1`), deps)
  assert.equal(tPriv.status, 404)
  const tPrivHtml = await tPriv.text()
  assert.equal(tPrivHtml.includes('Classified Nuclear Blueprint'), false)

  // 6. Unmatched path returns null
  const unmatched = await renderOgPermalink(BASE_ENV, new URL(`${ORIGIN}/api/config`), deps)
  assert.equal(unmatched, null)
})

test('GAP-03 & GAP-06: Opportunities & Events enforce project_slug membership/ban checks, prevent Space-lead hijack, and reject schemaless/credentialed URLs', async () => {
  // 1. Non-member outsider cannot tag public Space "openaw" in opportunities or events (403)
  assert.equal((await callRoute('POST', '/api/opportunities', {
    user: USERS.stranger,
    body: { kind: 'bounty', project_slug: 'openaw', title: 'Spoofed Hub Bounty' },
  })).status, 403)
  assert.equal((await callRoute('POST', '/api/events', {
    user: USERS.stranger,
    body: { project_slug: 'openaw', title: 'Spoofed Event', starts_at: '2026-12-20T12:00:00Z' },
  })).status, 403)

  // Non-existent project_slug rejected (404)
  assert.equal((await callRoute('POST', '/api/opportunities', {
    user: USERS.alice,
    body: { kind: 'bounty', project_slug: 'no-such-space', title: 'Ghost Space Bounty' },
  })).status, 404)

  // 2. Project-banned member cannot tag that Space in opportunities or events (403)
  await run(BASE_ENV, "INSERT OR REPLACE INTO memberships (project_id, user_id, role, banned_at) VALUES ('prj_pub','u_alice','member',?)", nowIso())
  try {
    assert.equal((await callRoute('POST', '/api/opportunities', {
      user: USERS.alice,
      body: { kind: 'job', project_slug: 'openaw', title: 'Banned Member Opp' },
    })).status, 403)
    assert.equal((await callRoute('POST', '/api/events', {
      user: USERS.alice,
      body: { project_slug: 'openaw', title: 'Banned Member Event', starts_at: '2026-12-20T12:00:00Z' },
    })).status, 403)
  } finally {
    await run(BASE_ENV, "UPDATE memberships SET banned_at = NULL WHERE project_id = 'prj_pub' AND user_id = 'u_alice'")
  }

  // 3. Even if a legacy opportunity row exists for a non-member tagged to openaw, Space lead cannot PATCH/hijack it (403)
  await run(
    BASE_ENV,
    "INSERT INTO opportunities (id, author_id, project_slug, kind, title, body, compensation, skills_json, external_url, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    'opp_legacy_outsider', 'u_stranger', 'openaw', 'bounty', 'Outsider Opp', 'Body', '$10', '[]', '', 'open', nowIso()
  )
  assert.equal((await callRoute('PATCH', '/api/opportunities/opp_legacy_outsider', {
    user: USERS.roger, // lead of openaw
    body: { title: 'Hijacked Title', status: 'closed' },
  })).status, 403)
  assert.equal((await callRoute('GET', '/api/opportunities/opp_legacy_outsider/applications', {
    user: USERS.roger,
  })).status, 403)

  // 4. URL sanitizer rejects schemaless https:host, credentialed/empty userinfo, and authority backslash (400)
  for (const badUrl of [
    'https:evil.example/foo',
    'https://user:pass@evil.example/foo',
    'https://@evil.example/foo',
    'https://:@evil.example/foo',
    'https://evil.example\\@good.example/foo',
  ]) {
    assert.equal((await callRoute('POST', '/api/opportunities', {
      user: USERS.alice,
      body: { kind: 'bounty', title: 'Bad URL Opp', external_url: badUrl },
    })).status, 400, `POST /api/opportunities must reject ${badUrl}`)
    assert.equal((await callRoute('POST', '/api/feed/posts', {
      user: USERS.alice,
      body: { body: 'Bad URL Feed', link_url: badUrl },
    })).status, 400, `POST /api/feed/posts must reject ${badUrl}`)
    assert.equal((await callRoute('POST', '/api/events', {
      user: USERS.alice,
      body: { title: 'Bad URL Event', starts_at: '2026-12-20T12:00:00Z', location_url: badUrl },
    })).status, 400, `POST /api/events must reject ${badUrl}`)
  }
})

test('R2-GAP-03: POST /api/comments/:id/vote enforces can("vote") and blocks non-members and project-banned members in public Spaces', async () => {
  await run(
    BASE_ENV,
    "INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, discussion_policy, position) VALUES ('prj_contrib','contrib-space','Contrib Space','Contrib-only public space',0,'public','open','contributors',2)"
  )
  await run(BASE_ENV, "INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_contrib','u_david','owner')")
  await run(BASE_ENV, "INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_contrib','u_alice','contributor')")
  await run(BASE_ENV, "INSERT INTO channels (id, project_id, key, name, type, indexable) VALUES ('ch_contrib_upd','prj_contrib','updates','Updates','forum',1)")
  const now = nowIso()
  await run(
    BASE_ENV,
    "INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id, tags, reply_count, vote_count, created_at, updated_at, last_activity_at) VALUES ('thr_contrib_1','ch_contrib_upd','prj_contrib','post','Contrib Thread','Body','u_david','[\"Update\"]',1,0,?,?,?)",
    now, now, now
  )
  await run(
    BASE_ENV,
    "INSERT INTO messages (id, channel_id, thread_id, author_id, body, vote_score, created_at) VALUES ('msg_contrib_1','ch_contrib_upd','thr_contrib_1','u_david','Contrib comment',0,?)",
    now
  )

  // Non-member (stranger) -> 403
  assert.equal(
    (await callRoute('POST', '/api/comments/msg_contrib_1/vote', { user: USERS.stranger, body: { dir: 1 } })).status,
    403
  )

  // Active contributor (alice) -> 200
  const okVote = await callRoute('POST', '/api/comments/msg_contrib_1/vote', { user: USERS.alice, body: { dir: 1 } })
  assert.equal(okVote.status, 200)
  assert.equal((await okVote.json()).vote_score, 1)

  // Project-banned member (alice banned in prj_contrib) -> 403
  await run(BASE_ENV, "UPDATE memberships SET banned_at = ? WHERE project_id = 'prj_contrib' AND user_id = 'u_alice'", now)
  try {
    assert.equal(
      (await callRoute('POST', '/api/comments/msg_contrib_1/vote', { user: USERS.alice, body: { dir: -1 } })).status,
      403
    )
  } finally {
    await run(BASE_ENV, "UPDATE memberships SET banned_at = NULL WHERE project_id = 'prj_contrib' AND user_id = 'u_alice'")
  }
})
