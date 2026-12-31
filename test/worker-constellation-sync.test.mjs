// node --test cloudflare/openaw-app/test/worker-constellation-sync.test.mjs
// Real SQLite D1 black-box acceptance test verifying:
// 1. linkAndSyncProjectSpace / PUT /api/projects/:slug/space syncs readme_card +
//    aionyn_verified from live Aither Space payload into project_space_links.
// 2. Project/Space API responses (PUT/GET /api/projects/:slug/space, GET /api/spaces/:handle)
//    expose sanitized readme_card (with constellation links) + aionyn_verified.
// 3. group_kind === 'family' fail-closed isolation prevents family projects or
//    their linked spaces from leaking across anonymous/non-member API endpoints.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'
import worker from '../src/worker.js'

const ORIGIN = 'https://www.openaw.org'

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
  const proc = spawn('python3', ['-u', '-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buf = ''
  const pending = []
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const next = pending.shift()
      if (next) {
        const msg = JSON.parse(line)
        if (msg.ok) next.resolve(msg)
        else next.reject(new Error(msg.error || 'sqlite error'))
      }
    }
  })
  const rpc = (payload) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject })
    proc.stdin.write(JSON.stringify(payload) + '\n')
  })

  function makeStmt(sql, args = []) {
    return {
      bind(...a) { return makeStmt(sql, a) },
      async first() { return (await rpc({ op: 'query', mode: 'first', sql, args })).result },
      async all() { return { results: (await rpc({ op: 'query', mode: 'all', sql, args })).results } },
      async run() {
        const r = await rpc({ op: 'query', mode: 'run', sql, args })
        return { success: true, meta: { changes: r.changes } }
      },
      _sql: sql,
      _args: args,
    }
  }

  return {
    prepare(sql) { return makeStmt(sql, []) },
    async batch(stmts) {
      const out = []
      for (const s of stmts) out.push(await s.run())
      return out
    },
    async exec(sql) { await rpc({ op: 'exec', sql }) },
    close() { proc.kill() },
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

async function seedBase(db) {
  await db.exec(SCHEMA_SQL)
  const now = new Date().toISOString()
  const exp = new Date(Date.now() + 86400_000).toISOString()
  await db.prepare(
    "INSERT INTO projects (id, slug, name, description, is_hub, visibility, join_policy, discussion_policy, position) VALUES ('prj_hub','openaw','openAW','Public hub',1,'public','open','members',0)"
  ).run()
  await db.prepare(
    "INSERT INTO channels (id, project_id, key, name, type, indexable, position) VALUES ('ch_hub_gen','prj_hub','general','general','text',0,1),('ch_hub_upd','prj_hub','updates','updates','forum',1,2)"
  ).run()
  for (const [id, ghId, login, name, sess] of [
    ['usr_alice', 2001, 'alice', 'Alice Lead', 'sess_alice'],
    ['usr_eve', 2002, 'eve', 'Eve Outsider', 'sess_eve'],
  ]) {
    await db.prepare(
      'INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?,?,?)'
    ).bind(id, ghId, login, name, '2020-01-01T00:00:00Z', now, now).run()
    await db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)').bind(sha256(sess), id, exp).run()
  }
}

function makeSpaceFetchMock(spacesByHandle) {
  return async (url) => {
    const u = new URL(String(url))
    const p = u.pathname
    if (p.startsWith('/api/myspace/resolve/')) {
      const handle = decodeURIComponent(p.split('/').pop() || '')
      return new Response(JSON.stringify({ username: handle }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (p.endsWith('/standing')) {
      const parts = p.split('/')
      const handle = decodeURIComponent(parts[parts.length - 2] || '')
      const data = spacesByHandle[handle]
      return new Response(JSON.stringify({ display_name: data ? data.display_name : handle, entity_type: 'human' }), {
        status: data ? 200 : 404,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (p.includes('/guestbook')) {
      return new Response(JSON.stringify({ entries: [], total: 0 }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (p.startsWith('/api/myspace/')) {
      const handle = decodeURIComponent(p.split('/').pop() || '')
      const data = spacesByHandle[handle]
      if (!data) return new Response(JSON.stringify({ detail: 'not found' }), { status: 404 })
      return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ detail: 'unexpected path' }), { status: 404 })
  }
}

function makeEnv(db, spaceFetch) {
  return {
    DB: db,
    APP_ORIGIN: ORIGIN,
    ASSETS: { fetch: async () => new Response('static', { status: 200 }) },
    __SPACE_FETCH: spaceFetch,
  }
}

function makeReq(env, method, path, { cookie, body } = {}) {
  const headers = { origin: ORIGIN, 'x-openaw-csrf': '1' }
  if (cookie) headers.cookie = `__Host-oaw_s=${cookie}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const r = new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  return worker.fetch(r, env, { waitUntil() {} })
}

test('Project Space linking syncs readme_card + aionyn_verified into project_space_links and API payloads', async () => {
  const db = createSqliteD1()
  try {
    await seedBase(db)
    const spaceMock = makeSpaceFetchMock({
      alice_verified: {
        username: 'alice_verified',
        display_name: 'Alice Sovereign',
        entity_type: 'human',
        source: 'pages',
        live: true,
        aionyn_verified: true,
        visitors: { total: 42 },
        config: {
          theme: { background_type: 'solid', background_value: '#07080B' },
          mood: { emoji: '🛰️', text: 'Broadcasting signed README' },
          blocks: [
            {
              id: 'readme-card-1',
              type: 'readme_card',
              order: 0,
              config: {
                title: 'Alice Constellation',
                tagline: 'Verified signed README.md',
                accent_color: '#5ad1ff',
                markdown: '# Alice Constellation\n\nAll 6 surfaces wired from one **README.md**.',
                badges: ['aionyn_verified', 'oss'],
                constellation: {
                  audience: 'developer',
                  town_parcel: 'alice_verified',
                  openaw_project: 'constellation-proj',
                  shadowbroker_topics: ['cyber', 'ai'],
                  relay_channels: ['#space-alice_verified'],
                  aionyn_feed: true,
                  workspace_id: 'ws_alice',
                  academy_id: 'ac_stem',
                  classroom_id: 'cls_101',
                  enclave_id: 'core_01',
                },
              },
            },
          ],
        },
      },
      plain_space: {
        username: 'plain_space',
        display_name: 'Plain Space',
        entity_type: 'human',
        source: 'platform',
        live: false,
        aionyn_verified: false,
        config: { blocks: [] },
      },
    })
    const env = makeEnv(db, spaceMock)

    // Create a public project as alice
    const createRes = await makeReq(env, 'POST', '/api/projects', {
      cookie: 'sess_alice',
      body: {
        name: 'Constellation Proj',
        slug: 'constellation-proj',
        visibility: 'public',
        group_kind: 'community',
      },
    })
    assert.equal(createRes.status, 201)

    // Link & sync the verified P-256 Space
    const putRes = await makeReq(env, 'PUT', '/api/projects/constellation-proj/space', {
      cookie: 'sess_alice',
      body: { handle: 'alice_verified', post_update: true },
    })
    assert.equal(putRes.status, 200)
    const putBody = await putRes.json()
    assert.equal(putBody.ok, true)
    assert.equal(putBody.space.aionyn_verified, true)
    assert.equal(putBody.space.readme_card.title, 'Alice Constellation')
    assert.equal(putBody.space.readme_card.tagline, 'Verified signed README.md')
    assert.equal(putBody.space.readme_card.accent_color, '#5ad1ff')
    assert.deepEqual(putBody.space.readme_card.badges, ['aionyn_verified', 'oss'])
    assert.deepEqual(putBody.space.readme_card.constellation.shadowbroker_topics, ['cyber', 'ai'])
    assert.equal(putBody.space.readme_card.constellation.town_parcel, 'alice_verified')
    assert.equal(putBody.space.readme_card.constellation.enclave_id, 'core_01')

    // Verify D1 persistence in project_space_links directly
    const row = await db.prepare('SELECT readme_card_json, aionyn_verified FROM project_space_links WHERE space_handle = ?')
      .bind('alice_verified')
      .first()
    assert.ok(row, 'project_space_links row must exist')
    assert.equal(Number(row.aionyn_verified), 1)
    const parsedCard = JSON.parse(row.readme_card_json)
    assert.equal(parsedCard.title, 'Alice Constellation')

    // Verify GET /api/projects/:slug/space returns readme_card + aionyn_verified
    const getProjSpace = await makeReq(env, 'GET', '/api/projects/constellation-proj/space')
    assert.equal(getProjSpace.status, 200)
    const projSpaceBody = await getProjSpace.json()
    assert.equal(projSpaceBody.linked, true)
    assert.equal(projSpaceBody.space.aionyn_verified, true)
    assert.equal(projSpaceBody.space.readme_card.constellation.openaw_project, 'constellation-proj')

    // Verify GET /api/spaces/:handle exposes readme_card + aionyn_verified + linked_project
    const getSpaceRes = await makeReq(env, 'GET', '/api/spaces/alice_verified')
    assert.equal(getSpaceRes.status, 200)
    const getSpaceBody = await getSpaceRes.json()
    assert.equal(getSpaceBody.space.aionyn_verified, true)
    assert.equal(getSpaceBody.space.readme_card.title, 'Alice Constellation')
    assert.equal(getSpaceBody.linked_project.slug, 'constellation-proj')

    // Unverified space yields aionyn_verified === false
    const createPlain = await makeReq(env, 'POST', '/api/projects', {
      cookie: 'sess_alice',
      body: { name: 'Plain Proj', slug: 'plain-proj', visibility: 'public' },
    })
    assert.equal(createPlain.status, 201)
    const putPlain = await makeReq(env, 'PUT', '/api/projects/plain-proj/space', {
      cookie: 'sess_alice',
      body: { handle: 'plain_space' },
    })
    assert.equal(putPlain.status, 200)
    const plainBody = await putPlain.json()
    assert.equal(plainBody.space.aionyn_verified, false)
  } finally {
    db.close()
  }
})

test('group_kind === family enforces fail-closed isolation across create, update, listing, search, and space views', async () => {
  const db = createSqliteD1()
  try {
    await seedBase(db)
    const spaceMock = makeSpaceFetchMock({
      family_secret: {
        username: 'family_secret',
        display_name: 'Family Secret Space',
        entity_type: 'human',
        source: 'pages',
        live: true,
        aionyn_verified: true,
        config: {
          blocks: [
            {
              id: 'readme-card-1',
              type: 'readme_card',
              order: 0,
              config: {
                title: 'Private Family Vault',
                tagline: 'Never leaks publicly',
                constellation: { audience: 'family', town_parcel: 'family-home' },
              },
            },
          ],
        },
      },
    })
    const env = makeEnv(db, spaceMock)

    // 1. Cannot create a public or unlisted family project
    const badCreate = await makeReq(env, 'POST', '/api/projects', {
      cookie: 'sess_alice',
      body: { name: 'Leaky Family', slug: 'leaky-fam', visibility: 'public', group_kind: 'family' },
    })
    assert.equal(badCreate.status, 400)

    // 2. Create private family project and link a space
    const famCreate = await makeReq(env, 'POST', '/api/projects', {
      cookie: 'sess_alice',
      body: {
        name: 'Garg Family Hearth',
        slug: 'garg-family',
        group_kind: 'family',
        visibility: 'private',
        description: 'Private family household',
      },
    })
    assert.equal(famCreate.status, 201)
    const famBody = await famCreate.json()
    assert.equal(famBody.project.group_kind, 'family')
    assert.equal(famBody.project.visibility, 'private')

    const famLink = await makeReq(env, 'PUT', '/api/projects/garg-family/space', {
      cookie: 'sess_alice',
      body: { handle: 'family_secret', post_update: true },
    })
    assert.equal(famLink.status, 200)

    // 3. Cannot PATCH a family project to public
    const badPatch = await makeReq(env, 'PATCH', '/api/projects/garg-family', {
      cookie: 'sess_alice',
      body: { visibility: 'public' },
    })
    assert.equal(badPatch.status, 400)

    // 4. Even if visibility were corrupted to 'public' in D1, fail-closed family isolation holds
    await db.prepare("UPDATE projects SET visibility = 'public' WHERE slug = 'garg-family'").run()

    const anonList = await makeReq(env, 'GET', '/api/projects')
    assert.equal(anonList.status, 200)
    const anonSlugs = (await anonList.json()).projects.map((p) => p.slug)
    assert.equal(anonSlugs.includes('garg-family'), false)

    const eveProject = await makeReq(env, 'GET', '/api/projects/garg-family', { cookie: 'sess_eve' })
    assert.equal(eveProject.status, 404)

    const eveSpace = await makeReq(env, 'GET', '/api/projects/garg-family/space', { cookie: 'sess_eve' })
    assert.equal(eveSpace.status, 404)

    const anonSearch = await makeReq(env, 'GET', '/api/search?q=Garg%20Family')
    assert.equal(anonSearch.status, 200)
    assert.equal((await anonSearch.text()).includes('garg-family'), false)

    const anonFeed = await makeReq(env, 'GET', '/api/social/feed')
    assert.equal(anonFeed.status, 200)
    assert.equal((await anonFeed.text()).includes('garg-family'), false)

    const anonNews = await makeReq(env, 'GET', '/api/news')
    assert.equal(anonNews.status, 200)
    assert.equal((await anonNews.text()).includes('garg-family'), false)

    // Public /api/spaces/:handle must NOT expose the family project as linked_project
    const pubSpace = await makeReq(env, 'GET', '/api/spaces/family_secret')
    assert.equal(pubSpace.status, 200)
    assert.equal((await pubSpace.json()).linked_project, null)

    // Member (alice) still retains access
    const aliceSpace = await makeReq(env, 'GET', '/api/projects/garg-family/space', { cookie: 'sess_alice' })
    assert.equal(aliceSpace.status, 200)
    assert.equal((await aliceSpace.json()).space.handle, 'family_secret')
  } finally {
    db.close()
  }
})

test('Private AitherSpace 403 returns clean 200 stub (never 502) and OIDC auth auto-seeds member_profiles.aither_space_handle without overwriting custom handles', async () => {
  const db = createSqliteD1()
  const origFetch = globalThis.fetch
  try {
    await seedBase(db)
    const env = makeEnv(db, async (url) => {
      const u = String(url)
      if (u.endsWith('/api/myspace/resolve/aditazzz')) {
        return new Response(JSON.stringify({ handle: 'aditazzz', username: 'aditazzz' }), { status: 200 })
      }
      if (u.endsWith('/api/myspace/aditazzz')) {
        return new Response(JSON.stringify({ detail: 'Access denied: space is not public or you are not authorized' }), { status: 403 })
      }
      if (u.endsWith('/api/myspace/resolve/adita_no_resolve')) {
        return new Response(JSON.stringify({ detail: 'No space found for that handle' }), { status: 404 })
      }
      if (u.endsWith('/api/myspace/adita_no_resolve')) {
        return new Response(JSON.stringify({ detail: 'Access denied: space is not public or you are not authorized' }), { status: 403 })
      }
      if (u.endsWith('/api/myspace/resolve/suppressed_space')) {
        return new Response(JSON.stringify({ detail: 'Gone' }), { status: 410 })
      }
      if (u.endsWith('/api/myspace/suppressed_space')) {
        return new Response(JSON.stringify({ detail: 'Gone' }), { status: 410 })
      }
      if (u.endsWith('/api/myspace/resolve/no_such_space')) {
        return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
      }
      if (u.endsWith('/api/myspace/no_such_space')) {
        return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
      }
      return new Response('{}', { status: 404 })
    })

    // 1. Private space with resolve=200 + page=403 -> clean 200 private stub (no-store, zero 502)
    const priv1 = await makeReq(env, 'GET', '/api/spaces/aditazzz')
    assert.equal(priv1.status, 200)
    assert.equal(priv1.headers.get('cache-control'), 'no-store')
    const p1 = await priv1.json()
    assert.equal(p1.ok, true)
    assert.equal(p1.handle, 'aditazzz')
    assert.equal(p1.private, true)
    assert.equal(p1.visibility, 'private')
    assert.equal(p1.space_url, 'https://aitherium.com/spaces/view/?h=aditazzz')
    assert.equal(p1.edit_url, 'https://aitherium.com/spaces/edit/')
    assert.equal(p1.space.private, true)
    assert.equal(p1.space.handle, 'aditazzz')

    // 2. Private space with resolve=404 + page=403 (live api.aitherium.com fail-closed shape) -> clean 200 stub
    const priv2 = await makeReq(env, 'GET', '/api/spaces/adita_no_resolve')
    assert.equal(priv2.status, 200)
    const p2 = await priv2.json()
    assert.equal(p2.ok, true)
    assert.equal(p2.handle, 'adita_no_resolve')
    assert.equal(p2.private, true)
    assert.equal(p2.space_url, 'https://aitherium.com/spaces/view/?h=adita_no_resolve')

    // 3. Suppressed (410) & missing (404) spaces still return 410 / 404 cleanly
    const gone = await makeReq(env, 'GET', '/api/spaces/suppressed_space')
    assert.equal(gone.status, 410)
    const missing = await makeReq(env, 'GET', '/api/spaces/no_such_space')
    assert.equal(missing.status, 404)

    // 4. Aitherium Bearer OIDC auth auto-seeds member_profiles.aither_space_handle when blank
    let activeUserinfo = {
      sub: 'aionyn-sub-adita-1',
      preferred_username: 'aditazzz',
      name: 'Adita Zeqollari',
      email: 'adita0123@gmail.com',
    }
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      if (u.endsWith('/oidc/userinfo') || u.endsWith('/auth/me')) {
        return new Response(JSON.stringify(activeUserinfo), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return origFetch(url, init)
    }

    const meRes = await worker.fetch(
      new Request('https://www.openaw.org/api/me', {
        headers: { authorization: 'Bearer aither_idp_tok_adita_1234567890abcdef' },
      }),
      env
    )
    assert.equal(meRes.status, 200)
    const aditaUser = await db.prepare("SELECT id, login FROM users WHERE login = 'aditazzz'").first()
    assert.ok(aditaUser, 'OIDC Bearer created aditazzz user')
    const seededProfile = await db.prepare('SELECT aither_space_handle FROM member_profiles WHERE user_id = ?').bind(aditaUser.id).first()
    assert.equal(seededProfile.aither_space_handle, 'aditazzz')

    // 5. Existing custom aither_space_handle is NEVER overwritten by subsequent OIDC logins
    await db.prepare("UPDATE member_profiles SET aither_space_handle = 'adita-custom' WHERE user_id = ?").bind(aditaUser.id).run()
    activeUserinfo = {
      ...activeUserinfo,
      aither_space_handle: 'different-handle',
    }
    const meRes2 = await worker.fetch(
      new Request('https://www.openaw.org/api/me', {
        headers: { authorization: 'Bearer aither_idp_tok_adita_1234567890abcdef' },
      }),
      env
    )
    assert.equal(meRes2.status, 200)
    const preservedProfile = await db.prepare('SELECT aither_space_handle FROM member_profiles WHERE user_id = ?').bind(aditaUser.id).first()
    assert.equal(preservedProfile.aither_space_handle, 'adita-custom')

    // 6. Explicit aither_space_handle claim takes precedence over preferred_username for brand-new users
    activeUserinfo = {
      sub: 'aionyn-sub-creator-2',
      preferred_username: 'creator_login',
      aither_space_handle: '@CreatorStudio',
      name: 'Creator Studio',
      email: 'creator@example.com',
    }
    const meRes3 = await worker.fetch(
      new Request('https://www.openaw.org/api/me', {
        headers: { authorization: 'Bearer aither_idp_tok_creator_9876543210fedcba' },
      }),
      env
    )
    assert.equal(meRes3.status, 200)
    const creatorUser = await db.prepare("SELECT id FROM users WHERE login = 'creator_login'").first()
    const creatorProfile = await db.prepare('SELECT aither_space_handle FROM member_profiles WHERE user_id = ?').bind(creatorUser.id).first()
    assert.equal(creatorProfile.aither_space_handle, 'creatorstudio')
  } finally {
    globalThis.fetch = origFetch
    db.close()
  }
})
