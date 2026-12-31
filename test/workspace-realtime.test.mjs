// node --test cloudflare/openaw-app/test/workspace-realtime.test.mjs
// Real-SQLite D1 tests for Slice 3: AitherFlux Events, Bounded SSE Stream, Presence/Typing TTL, AitherRelay Bridge & MCP.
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
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  topic TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  lanes INTEGER NOT NULL DEFAULT 0,
  slow_mode_s INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'post',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags TEXT DEFAULT '[]',
  status TEXT,
  lane TEXT,
  transcript TEXT,
  author_id TEXT,
  external_kind TEXT,
  external_number INTEGER,
  external_url TEXT,
  external_state TEXT,
  meta TEXT,
  reply_count INTEGER NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  thread_id TEXT,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reply_to TEXT,
  embed TEXT,
  edited_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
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
        }
      }
      return stmt
    },
    async batch(stmts) {
      const r = await send({ op: 'batch', stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })) })
      if (!r.ok) throw new Error(`Batch SQL error: ${r.error}`)
      return r.results
    },
    async exec(sql) {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(`Exec SQL error: ${r.error}`)
    },
    close() { try { proc.stdin.end(); proc.kill() } catch {} }
  }
}

function sha256Hex(s) { return createHash('sha256').update(s).digest('hex') }

const TOK_LEAD_RW = 'oaw_pat_rt_lead_rw_00000000001'
const TOK_LEAD_RO = 'oaw_pat_rt_lead_ro_00000000002'
const TOK_MEMBER_RW = 'oaw_pat_rt_member_rw_000000003'
const TOK_OUT_RW = 'oaw_pat_rt_out_rw_000000000004'

async function makeEnv() {
  const db = createSqliteD1()
  await db.exec(SCHEMA_SQL)
  const exp = new Date(Date.now() + 86400_000).toISOString()
  const oldGh = new Date(Date.now() - 30 * 86400_000).toISOString()
  await db.exec(`
    INSERT INTO users (id, github_id, login, name, gh_created_at, age_attested_at, tos_accepted_at) VALUES
      ('u_lead', 101, 'alice', 'Alice Lead', '${oldGh}', '${oldGh}', '${oldGh}'),
      ('u_member', 102, 'bob', 'Bob Member', '${oldGh}', '${oldGh}', '${oldGh}'),
      ('u_out', 103, 'eve', 'Eve Outsider', '${oldGh}', '${oldGh}', '${oldGh}');
    INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES
      ('tok_rw', 'u_lead', 'lead-rw', '${sha256Hex(TOK_LEAD_RW)}', 'read write', '${exp}'),
      ('tok_ro', 'u_lead', 'lead-ro', '${sha256Hex(TOK_LEAD_RO)}', 'read', '${exp}'),
      ('tok_mem', 'u_member', 'member-rw', '${sha256Hex(TOK_MEMBER_RW)}', 'read write', '${exp}'),
      ('tok_out', 'u_out', 'out-rw', '${sha256Hex(TOK_OUT_RW)}', 'read write', '${exp}');
    INSERT INTO projects (id, slug, name, description, visibility) VALUES
      ('p_pub', 'zeroauthy', 'ZeroAuthy', 'Open identity provider', 'public'),
      ('p_priv', 'vault-ops', 'Vault Ops', 'Private ops workspace', 'private');
    INSERT INTO memberships (project_id, user_id, role) VALUES
      ('p_pub', 'u_lead', 'owner'),
      ('p_pub', 'u_member', 'member'),
      ('p_priv', 'u_lead', 'owner');
    INSERT INTO channels (id, project_id, slug, name, type) VALUES
      ('ch_pub_gen', 'p_pub', 'general', 'general', 'text'),
      ('ch_priv_gen', 'p_priv', 'general', 'general', 'text');
  `)
  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    APP_VERSION: 'test-slice3',
    MIN_GITHUB_ACCOUNT_DAYS: '7',
    ASSETS: { fetch: () => new Response('not found', { status: 404 }) },
    RL_WRITE: { limit: async () => ({ success: true }) },
    RL_AUTH: { limit: async () => ({ success: true }) },
    RL_MCP: { limit: async () => ({ success: true }) }
  }
  const ctx = { waitUntil: (p) => { Promise.resolve(p).catch(() => {}) } }
  return { env, ctx, db }
}

const COOKIE_TO_PAT = {
  sess_lead: TOK_LEAD_RW,
  sess_member: TOK_MEMBER_RW,
  sess_out: TOK_OUT_RW,
  pat_rw_lead: TOK_LEAD_RW,
  pat_ro_lead: TOK_LEAD_RO
}

async function req(env, ctx, method, path, { cookie, bearer, body, headers = {} } = {}) {
  const hdrs = new Headers({ ...headers })
  const tok = bearer ? (COOKIE_TO_PAT[bearer] || bearer) : (cookie ? COOKIE_TO_PAT[cookie] : null)
  if (tok) hdrs.set('Authorization', `Bearer ${tok}`)
  let payload
  if (body !== undefined) {
    hdrs.set('Content-Type', 'application/json')
    payload = JSON.stringify(body)
  }
  const r = new Request(`${ORIGIN}${path}`, { method, headers: hdrs, body: payload })
  return worker.fetch(r, env, ctx)
}

test('AitherFlux live events emitted for tasks, todos, milestones, docs, and channel messages with cursor & ACL isolation', async () => {
  const { env, ctx, db } = await makeEnv()
  try {
    // 1. Create a milestone, task, todo, doc, and channel message in public project
    const msRes = await req(env, ctx, 'POST', '/api/projects/zeroauthy/milestones', {
      cookie: 'sess_lead',
      body: { title: 'v1.0 Launch' }
    })
    assert.equal(msRes.status, 201)
    const ms = (await msRes.json()).milestone

    const tRes = await req(env, ctx, 'POST', '/api/projects/zeroauthy/tasks', {
      cookie: 'sess_lead',
      body: { title: 'Ship OIDC Device Flow', status: 'in_progress', milestone_id: ms.id }
    })
    assert.equal(tRes.status, 201)
    const task = (await tRes.json()).task

    const chkRes = await req(env, ctx, 'POST', `/api/projects/zeroauthy/tasks/${task.id}/checks`, {
      cookie: 'sess_lead',
      body: { label: 'Add PKCE tests' }
    })
    assert.equal(chkRes.status, 201)
    const chk = (await chkRes.json()).check

    const chkUpd = await req(env, ctx, 'PATCH', `/api/projects/zeroauthy/tasks/${task.id}/checks/${chk.id}`, {
      cookie: 'sess_lead',
      body: { done: true }
    })
    assert.equal(chkUpd.status, 200)

    const dRes = await req(env, ctx, 'POST', '/api/projects/zeroauthy/docs', {
      cookie: 'sess_lead',
      body: { title: 'Architecture', content_md: '# ZeroAuthy\nInitial spec.' }
    })
    assert.equal(dRes.status, 201)
    const doc = (await dRes.json()).doc

    const mRes = await req(env, ctx, 'POST', '/api/channels/ch_pub_gen/messages', {
      cookie: 'sess_member',
      body: { body: 'Live comms check from Bob!' }
    })
    assert.equal(mRes.status, 201)

    // 2. Fetch full AitherFlux event stream from cursor 0
    const evRes = await req(env, ctx, 'GET', '/api/projects/zeroauthy/events?since=0')
    assert.equal(evRes.status, 200)
    const evBody = await evRes.json()
    assert.equal(evBody.stream, 'aither.flux.v1')
    const types = evBody.events.map((e) => e.type)
    assert.ok(types.includes('milestone.created'))
    assert.ok(types.includes('task.created'))
    assert.ok(types.includes('todo.created'))
    assert.ok(types.includes('todo.updated'))
    assert.ok(types.includes('doc.created'))
    assert.ok(types.includes('message.created'))

    // Verify AitherFlux envelope structure
    const msgEv = evBody.events.find((e) => e.type === 'message.created')
    assert.equal(msgEv.stream, 'aither.flux.v1')
    assert.equal(msgEv.topic, 'openaw.zeroauthy.message.created')
    assert.equal(msgEv.actor.login, 'bob')
    assert.equal(msgEv.channel, 'general')
    assert.ok(msgEv.data.excerpt.includes('Live comms check'))

    // 3. Cursor polling: since=next_since returns empty until new mutation arrives
    const cursor = evBody.next_since
    const emptyRes = await req(env, ctx, 'GET', `/api/projects/zeroauthy/events?since=${cursor}`)
    const emptyBody = await emptyRes.json()
    assert.equal(emptyBody.events.length, 0)
    assert.equal(emptyBody.next_since, cursor)

    // 4. Delete doc -> appears strictly after cursor
    const delDoc = await req(env, ctx, 'DELETE', `/api/projects/zeroauthy/docs/${doc.slug}`, { cookie: 'sess_lead' })
    assert.equal(delDoc.status, 200)

    const deltaRes = await req(env, ctx, 'GET', `/api/projects/zeroauthy/events?since=${cursor}`)
    const deltaBody = await deltaRes.json()
    assert.equal(deltaBody.events.length, 1)
    assert.equal(deltaBody.events[0].type, 'doc.deleted')
    assert.ok(deltaBody.next_since > cursor)

    // 5. Private project isolation: outsider gets 404 on /events and /stream
    const privEvOut = await req(env, ctx, 'GET', '/api/projects/vault-ops/events?since=0', { cookie: 'sess_out' })
    assert.equal(privEvOut.status, 404)
    const privStreamOut = await req(env, ctx, 'GET', '/api/projects/vault-ops/stream?once=1', { cookie: 'sess_out' })
    assert.equal(privStreamOut.status, 404)
  } finally {
    db.close()
  }
})

test('Bounded SSE stream (/stream) emits text/event-stream frames, supports Last-Event-ID, and never hangs', async () => {
  const { env, ctx, db } = await makeEnv()
  try {
    const t1 = await req(env, ctx, 'POST', '/api/projects/zeroauthy/tasks', {
      cookie: 'sess_lead',
      body: { title: 'Task One' }
    })
    assert.equal(t1.status, 201)
    const t2 = await req(env, ctx, 'POST', '/api/projects/zeroauthy/tasks', {
      cookie: 'sess_lead',
      body: { title: 'Task Two' }
    })
    assert.equal(t2.status, 201)

    // Initial SSE dump with once=1 closes cleanly with both events, presence, and cursor
    const s1 = await req(env, ctx, 'GET', '/api/projects/zeroauthy/stream?since=0&once=1')
    assert.equal(s1.status, 200)
    assert.match(s1.headers.get('content-type') || '', /text\/event-stream/i)
    const txt1 = await s1.text()
    assert.match(txt1, /retry: 3000/)
    assert.match(txt1, /event: task\.created/)
    assert.match(txt1, /event: presence/)
    assert.match(txt1, /event: cursor/)

    const nextSince = Number(s1.headers.get('x-openaw-next-since') || '0')
    assert.ok(nextSince >= 2)

    // Emit one more event and reconnect with Last-Event-ID header
    const t3 = await req(env, ctx, 'POST', '/api/projects/zeroauthy/tasks', {
      cookie: 'sess_lead',
      body: { title: 'Task Three After Reconnect' }
    })
    assert.equal(t3.status, 201)

    const s2 = await req(env, ctx, 'GET', '/api/projects/zeroauthy/stream?once=1', {
      headers: { 'Last-Event-ID': String(nextSince) }
    })
    assert.equal(s2.status, 200)
    const txt2 = await s2.text()
    assert.ok(!txt2.includes('Task One'))
    assert.ok(!txt2.includes('Task Two'))
    assert.ok(txt2.includes('Task Three After Reconnect'))
  } finally {
    db.close()
  }
})

test('Workspace presence heartbeats, channel typing indicator, and automatic >45s stale expiration', async () => {
  const { env, ctx, db } = await makeEnv()
  try {
    // Unauthenticated POST presence -> 401
    const unauth = await req(env, ctx, 'POST', '/api/projects/zeroauthy/presence', {
      headers: { Origin: ORIGIN, 'x-openaw-csrf': '1' },
      body: { channel: 'general', typing: true, status: 'online' }
    })
    assert.equal(unauth.status, 401)

    // Alice & Bob send heartbeats; Alice is typing in #general, Bob is reading in #tasks
    const p1 = await req(env, ctx, 'POST', '/api/projects/zeroauthy/presence', {
      cookie: 'sess_lead',
      body: { channel: 'general', typing: true, status: 'online' }
    })
    assert.equal(p1.status, 200)

    const p2 = await req(env, ctx, 'POST', '/api/projects/zeroauthy/presence', {
      cookie: 'sess_member',
      body: { channel: 'tasks', typing: false, status: 'focus' }
    })
    assert.equal(p2.status, 200)

    // GET presence scoped to general
    const g1 = await req(env, ctx, 'GET', '/api/projects/zeroauthy/presence?channel=general')
    assert.equal(g1.status, 200)
    const b1 = await g1.json()
    assert.equal(b1.online_count, 2)
    assert.equal(b1.ttl_seconds, 45)
    assert.equal(b1.typing.length, 1)
    assert.equal(b1.typing[0].login, 'alice')

    // Backdate Bob's heartbeat by 60s (>45s TTL) and Alice's typing_at by 15s (>8s typing TTL)
    const staleSeen = new Date(Date.now() - 60_000).toISOString()
    const staleTyping = new Date(Date.now() - 15_000).toISOString()
    await db.prepare('UPDATE workspace_presence SET last_seen_at = ? WHERE user_id = ?').bind(staleSeen, 'u_member').run()
    await db.prepare('UPDATE workspace_presence SET typing_at = ? WHERE user_id = ?').bind(staleTyping, 'u_lead').run()

    const g2 = await req(env, ctx, 'GET', '/api/projects/zeroauthy/presence?channel=general')
    const b2 = await g2.json()
    assert.equal(b2.online_count, 1, 'Stale >45s contributor should be auto-pruned')
    assert.equal(b2.contributors[0].login, 'alice')
    assert.equal(b2.typing.length, 0, 'Stale >8s typing indicator should expire')

    // Private project isolation on presence
    const privOut = await req(env, ctx, 'GET', '/api/projects/vault-ops/presence', { cookie: 'sess_out' })
    assert.equal(privOut.status, 404)
  } finally {
    db.close()
  }
})

test('AitherRelay bindings CRUD, URL validation, lead-only guard, and 3 Slice 3 MCP tools', async () => {
  const { env, ctx, db } = await makeEnv()
  try {
    // Non-lead member cannot bind relay (403)
    const forbidden = await req(env, ctx, 'PUT', '/api/projects/zeroauthy/relay', {
      cookie: 'sess_member',
      body: { room_id: 'relay:zeroauthy', relay_url: 'https://relay.aitherium.com', sync_mode: 'bidirectional' }
    })
    assert.equal(forbidden.status, 403)

    // Invalid relay_url rejected (400)
    const badUrl = await req(env, ctx, 'PUT', '/api/projects/zeroauthy/relay', {
      cookie: 'sess_lead',
      body: { room_id: 'relay:zeroauthy', relay_url: 'javascript:alert(1)', sync_mode: 'bidirectional' }
    })
    assert.equal(badUrl.status, 400)

    // Lead binds project-wide AitherRelay room
    const bindRes = await req(env, ctx, 'PUT', '/api/projects/zeroauthy/relay', {
      cookie: 'sess_lead',
      body: { channel: '*', room_id: 'relay:zeroauthy-core', relay_url: 'https://relay.aitherium.com', sync_mode: 'bidirectional' }
    })
    assert.equal(bindRes.status, 200)
    const bindJson = await bindRes.json()
    assert.equal(bindJson.binding.room_id, 'relay:zeroauthy-core')
    assert.equal(bindJson.active_binding.sync_mode, 'bidirectional')

    // Verify GET /relay returns the active binding
    const getRelay = await req(env, ctx, 'GET', '/api/projects/zeroauthy/relay')
    assert.equal(getRelay.status, 200)
    const getRelayJson = await getRelay.json()
    assert.equal(getRelayJson.bindings.length, 1)
    assert.equal(getRelayJson.active_binding.room_id, 'relay:zeroauthy-core')

    // Verify OpenAPI & MCP discovery list the 3 new tools
    const oaRes = await req(env, ctx, 'GET', '/api/openapi.json')
    const oa = await oaRes.json()
    assert.ok(oa.paths['/api/projects/{slug}/events'])
    assert.ok(oa.paths['/api/projects/{slug}/stream'])
    assert.ok(oa.paths['/api/projects/{slug}/presence'])
    assert.ok(oa.paths['/api/projects/{slug}/relay'])

    const wkRes = await req(env, ctx, 'GET', '/.well-known/mcp.json')
    const wk = await wkRes.json()
    const toolNames = wk.tools.map((t) => t.name)
    assert.ok(toolNames.includes('list_workspace_events'))
    assert.ok(toolNames.includes('get_workspace_presence'))
    assert.ok(toolNames.includes('configure_relay_bridge'))
    assert.ok(toolNames.length >= 40, `Expected >=40 MCP tools, got ${toolNames.length}`)

    // Authenticated MCP tools/list + tool calls
    const mcpListRes = await req(env, ctx, 'POST', '/mcp', {
      bearer: 'pat_rw_lead',
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
    })
    assert.equal(mcpListRes.status, 200)
    const mcpList = await mcpListRes.json()
    assert.equal(mcpList.result.tools.length, toolNames.length)

    // Call list_workspace_events via MCP (should see relay.updated)
    const mcpEvRes = await req(env, ctx, 'POST', '/mcp', {
      bearer: 'pat_ro_lead',
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'list_workspace_events', arguments: { project: 'zeroauthy', since: 0 } }
      }
    })
    const mcpEv = await mcpEvRes.json()
    const evPayload = JSON.parse(mcpEv.result.content[0].text)
    assert.ok(evPayload.events.some((e) => e.type === 'relay.updated'))

    // Call get_workspace_presence via MCP
    await req(env, ctx, 'POST', '/api/projects/zeroauthy/presence', {
      cookie: 'sess_lead',
      body: { channel: 'general', typing: false, status: 'online' }
    })
    const mcpPrRes = await req(env, ctx, 'POST', '/mcp', {
      bearer: 'pat_ro_lead',
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_workspace_presence', arguments: { project: 'zeroauthy' } }
      }
    })
    const mcpPr = await mcpPrRes.json()
    const prPayload = JSON.parse(mcpPr.result.content[0].text)
    assert.equal(prPayload.online_count, 1)

    // Read-only PAT cannot call configure_relay_bridge
    const roDenied = await req(env, ctx, 'POST', '/mcp', {
      bearer: 'pat_ro_lead',
      body: {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'configure_relay_bridge',
          arguments: { project: 'zeroauthy', channel: 'general', room_id: 'relay:ro-blocked', relay_url: 'https://relay.aitherium.com', sync_mode: 'outbound' }
        }
      }
    })
    const roDeniedJson = await roDenied.json()
    assert.equal(roDeniedJson.result.isError, true)

    // Read-write PAT configures channel-specific relay bridge via MCP
    const rwOk = await req(env, ctx, 'POST', '/mcp', {
      bearer: 'pat_rw_lead',
      body: {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'configure_relay_bridge',
          arguments: { project: 'zeroauthy', channel: 'general', room_id: 'relay:zeroauthy-general', relay_url: 'wss://relay.aitherium.com/ws', sync_mode: 'outbound' }
        }
      }
    })
    const rwOkJson = await rwOk.json()
    const rwPayload = JSON.parse(rwOkJson.result.content[0].text)
    assert.equal(rwPayload.ok, true)
    assert.equal(rwPayload.binding.room_id, 'relay:zeroauthy-general')
    assert.equal(rwPayload.binding.sync_mode, 'outbound')
  } finally {
    db.close()
  }
})
