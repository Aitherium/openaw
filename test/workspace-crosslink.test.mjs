// node --test test/workspace-crosslink.test.mjs
// Real-SQLite D1 tests for Cross-Linking (Messages & Projects), Cross-Pollination Auto-Sync Rules,
// Loop Prevention (A<->B), Chatter Aggregator, and s/<slug> Markdown inline rendering.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import worker from '../src/worker.js'
import { signCrosstalkPayload, fetchLiveTownVenue } from '../src/workspace-crosslink.js'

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
  type TEXT NOT NULL DEFAULT 'text',
  topic TEXT DEFAULT '',
  guide TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  lanes INTEGER NOT NULL DEFAULT 0,
  indexable INTEGER NOT NULL DEFAULT 0,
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
      const r = await send({
        op: 'batch',
        stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() }))
      })
      if (!r.ok) throw new Error(`Batch error: ${r.error}`)
      return r.results
    },
    async exec(sql) {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(`Exec error: ${r.error}`)
      return r
    },
    close() {
      proc.stdin.end()
      proc.kill()
    }
  }
}

function sha256Hex(s) {
  return createHash('sha256').update(s).digest('hex')
}

async function setupEnv() {
  const db = createSqliteD1()
  await db.exec(SCHEMA_SQL)
  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    MIN_ACCOUNT_AGE_DAYS: '0',
    ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) }
  }
  const pendingWaitUntil = []
  const ctx = { waitUntil(p) { if (p && typeof p.then === 'function') pendingWaitUntil.push(p) } }
  const flushWaitUntil = async () => {
    while (pendingWaitUntil.length) {
      const batch = pendingWaitUntil.splice(0, pendingWaitUntil.length)
      await Promise.all(batch)
    }
  }

  const oldDate = '2025-01-01T00:00:00.000Z'
  // Users: lead (maintainer of salescompel & aitherium), member (regular member), outsider
  await db.prepare(`INSERT INTO users (id, login, name, gh_created_at, age_attested_at, tos_accepted_at, created_at) VALUES (?,?,?,?,?,?,?)`)
    .bind('u_lead', 'alice', 'Alice Lead', oldDate, oldDate, oldDate, oldDate).run()
  await db.prepare(`INSERT INTO users (id, login, name, gh_created_at, age_attested_at, tos_accepted_at, created_at) VALUES (?,?,?,?,?,?,?)`)
    .bind('u_mem', 'bob', 'Bob Member', oldDate, oldDate, oldDate, oldDate).run()
  await db.prepare(`INSERT INTO users (id, login, name, gh_created_at, age_attested_at, tos_accepted_at, created_at) VALUES (?,?,?,?,?,?,?)`)
    .bind('u_out', 'charlie', 'Charlie Outsider', oldDate, oldDate, oldDate, oldDate).run()

  // Tokens
  const leadTok = 'oaw_pat_xl_lead_token_00000001'
  const memTok = 'oaw_pat_xl_mem_token_000000002'
  const outTok = 'oaw_pat_xl_out_token_000000003'
  const exp = '2030-01-01T00:00:00.000Z'
  await db.prepare(`INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)`)
    .bind('tok_1', 'u_lead', 'lead', sha256Hex(leadTok), 'read write', exp).run()
  await db.prepare(`INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)`)
    .bind('tok_2', 'u_mem', 'mem', sha256Hex(memTok), 'read write', exp).run()
  await db.prepare(`INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)`)
    .bind('tok_3', 'u_out', 'out', sha256Hex(outTok), 'read write', exp).run()

  // Spaces: salescompel (public), aitherium (public), salescompel-labs (public, substring test), secret-ops (private)
  await db.prepare(`INSERT INTO projects (id, slug, name, description, visibility) VALUES (?,?,?,?,?)`)
    .bind('p_sc', 'salescompel', 'SalesCompel', 'AI sales enablement platform', 'public').run()
  await db.prepare(`INSERT INTO projects (id, slug, name, description, visibility) VALUES (?,?,?,?,?)`)
    .bind('p_ai', 'aitherium', 'Aitherium', 'Sovereign AI platform', 'public').run()
  await db.prepare(`INSERT INTO projects (id, slug, name, description, visibility) VALUES (?,?,?,?,?)`)
    .bind('p_scl', 'salescompel-labs', 'SalesCompel Labs', 'Experimental lab', 'public').run()
  await db.prepare(`INSERT INTO projects (id, slug, name, description, visibility) VALUES (?,?,?,?,?)`)
    .bind('p_priv', 'secret-ops', 'Secret Ops', 'Private stealth space', 'private').run()

  // Memberships
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)`)
    .bind('p_sc', 'u_lead', 'owner', oldDate).run()
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)`)
    .bind('p_ai', 'u_lead', 'owner', oldDate).run()
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)`)
    .bind('p_scl', 'u_lead', 'owner', oldDate).run()
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)`)
    .bind('p_priv', 'u_lead', 'owner', oldDate).run()
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)`)
    .bind('p_sc', 'u_mem', 'member', oldDate).run()
  await db.prepare(`INSERT INTO memberships (project_id, user_id, role, coc_accepted_at) VALUES (?,?,?,?)`)
    .bind('p_ai', 'u_mem', 'member', oldDate).run()

  // Channels
  await db.prepare(`INSERT INTO channels (id, project_id, key, name, type, tags) VALUES (?,?,?,?,?,?)`)
    .bind('ch_sc_gen', 'p_sc', 'general', 'general', 'text', '[]').run()
  await db.prepare(`INSERT INTO channels (id, project_id, key, name, type, tags) VALUES (?,?,?,?,?,?)`)
    .bind('ch_sc_upd', 'p_sc', 'updates', 'updates', 'forum', '["Update","Release"]').run()
  await db.prepare(`INSERT INTO channels (id, project_id, key, name, type, tags) VALUES (?,?,?,?,?,?)`)
    .bind('ch_ai_gen', 'p_ai', 'general', 'general', 'text', '[]').run()
  await db.prepare(`INSERT INTO channels (id, project_id, key, name, type, tags) VALUES (?,?,?,?,?,?)`)
    .bind('ch_ai_upd', 'p_ai', 'updates', 'updates', 'forum', '["Update","Release"]').run()
  await db.prepare(`INSERT INTO channels (id, project_id, key, name, type, tags) VALUES (?,?,?,?,?,?)`)
    .bind('ch_scl_gen', 'p_scl', 'general', 'general', 'text', '[]').run()
  await db.prepare(`INSERT INTO channels (id, project_id, key, name, type, tags) VALUES (?,?,?,?,?,?)`)
    .bind('ch_priv_gen', 'p_priv', 'general', 'general', 'text', '[]').run()

  async function req(method, path, { token = null, body = null, headers: extraHeaders = null, rawBody = null } = {}) {
    const headers = { 'user-agent': 'openaw-test/1.0' }
    if (token) headers.authorization = `Bearer ${token}`
    if (body !== null || rawBody !== null) headers['content-type'] = 'application/json'
    if (extraHeaders) Object.assign(headers, extraHeaders)
    const r = await worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: rawBody !== null ? rawBody : (body !== null ? JSON.stringify(body) : undefined)
    }), env, ctx)
    const text = await r.text()
    let data = null
    try { data = JSON.parse(text) } catch {}
    return { status: r.status, data, text }
  }

  return { db, env, ctx, req, flushWaitUntil, leadTok, memTok, outTok }
}

test('Cross-links CRUD: project & message cross-links, idempotent dedupe, self-link block, and delete ACL', async () => {
  const { db, req, leadTok, memTok, outTok } = await setupEnv()
  try {
    // Post a message in salescompel #general
    const msgRes = await req('POST', '/api/channels/ch_sc_gen/messages', {
      token: memTok,
      body: { body: 'Let us integrate our CRM webhook with Aitherium!' }
    })
    assert.equal(msgRes.status, 201)
    const msgId = msgRes.data.message.id

    // Self-link rejected (400)
    const selfRes = await req('POST', '/api/spaces/salescompel/links', {
      token: memTok,
      body: { target_slug: 'salescompel', source_kind: 'project' }
    })
    assert.equal(selfRes.status, 400)

    // Cross-link the message from s/salescompel -> s/aitherium
    const linkRes = await req('POST', '/api/spaces/salescompel/links', {
      token: memTok,
      body: {
        target_slug: 'aitherium',
        source_kind: 'message',
        source_id: msgId,
        note: 'CRM integration discussion'
      }
    })
    assert.equal(linkRes.status, 201)
    assert.equal(linkRes.data.link.source_slug, 'salescompel')
    assert.equal(linkRes.data.link.target_slug, 'aitherium')
    assert.equal(linkRes.data.link.source_kind, 'message')
    assert.equal(linkRes.data.link.source_id, msgId)
    assert.equal(linkRes.data.link.note, 'CRM integration discussion')
    const linkId = linkRes.data.link.id

    // Idempotent duplicate returns 200 existing: true
    const dupRes = await req('POST', '/api/spaces/salescompel/links', {
      token: memTok,
      body: { target_slug: 'aitherium', source_kind: 'message', source_id: msgId }
    })
    assert.equal(dupRes.status, 200)
    assert.equal(dupRes.data.existing, true)
    assert.equal(dupRes.data.link.id, linkId)

    // GET /api/spaces/aitherium/links shows it as incoming
    const aiLinks = await req('GET', '/api/spaces/aitherium/links')
    assert.equal(aiLinks.status, 200)
    assert.equal(aiLinks.data.incoming.length, 1)
    assert.equal(aiLinks.data.incoming[0].id, linkId)

    // GET /api/cross-links?space=salescompel shows it as outgoing
    const scLinks = await req('GET', '/api/cross-links?space=salescompel')
    assert.equal(scLinks.status, 200)
    assert.equal(scLinks.data.outgoing.length, 1)
    assert.equal(scLinks.data.outgoing[0].id, linkId)

    // Outsider cannot delete link (403)
    const delOut = await req('DELETE', `/api/spaces/salescompel/links/${linkId}`, { token: outTok })
    assert.equal(delOut.status, 403)

    // Creator can delete link
    const delMem = await req('DELETE', `/api/spaces/salescompel/links/${linkId}`, { token: memTok })
    assert.equal(delMem.status, 200)
    assert.equal(delMem.data.ok, true)

    // Verify removed
    const afterDel = await req('GET', '/api/spaces/aitherium/links')
    assert.equal(afterDel.data.incoming.length, 0)
  } finally {
    db.close()
  }
})

test('Auto-Sync Rules CRUD, lead-only guard, and filtered fan-out (updates & keyword)', async () => {
  const { db, req, leadTok, memTok } = await setupEnv()
  try {
    // Regular member blocked from creating sync rules (403)
    const denied = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: memTok,
      body: { target_slug: 'aitherium', filter_mode: 'updates' }
    })
    assert.equal(denied.status, 403)

    // Keyword mode requires keyword_tag (400)
    const badKw = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: { target_slug: 'aitherium', filter_mode: 'keyword', keyword_tag: '' }
    })
    assert.equal(badKw.status, 400)

    // Lead creates updates rule: salescompel -> aitherium (#general)
    const r1 = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: { target_slug: 'aitherium', filter_mode: 'updates', target_channel_key: 'general' }
    })
    assert.equal(r1.status, 201)
    assert.equal(r1.data.rule.source_slug, 'salescompel')
    assert.equal(r1.data.rule.target_slug, 'aitherium')
    assert.equal(r1.data.rule.filter_mode, 'updates')
    assert.equal(r1.data.rule.enabled, true)

    // Lead creates keyword rule: salescompel -> aitherium (#crm)
    const r2 = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: { target_slug: 'aitherium', filter_mode: 'keyword', keyword_tag: 'crm', target_channel_key: 'general' }
    })
    assert.equal(r2.status, 201)

    // Unrelated chat message does NOT fan out
    await req('POST', '/api/channels/ch_sc_gen/messages', {
      token: memTok,
      body: { body: 'Good morning everyone!' }
    })
    let aiMsgs = await req('GET', '/api/channels/ch_ai_gen/messages', { token: leadTok })
    assert.equal(aiMsgs.data.messages.length, 0)

    // Keyword-matching chat message DOES fan out
    const kwMsg = await req('POST', '/api/channels/ch_sc_gen/messages', {
      token: memTok,
      body: { body: 'New #crm webhook pipeline is ready for review!' }
    })
    assert.equal(kwMsg.status, 201)
    aiMsgs = await req('GET', '/api/channels/ch_ai_gen/messages', { token: leadTok })
    assert.equal(aiMsgs.data.messages.length, 1)
    assert.equal(aiMsgs.data.messages[0].embed.type, 'crosspost')
    assert.equal(aiMsgs.data.messages[0].embed.source_slug, 'salescompel')
    assert.equal(aiMsgs.data.messages[0].embed.sync_hop, 1)
    assert.equal(aiMsgs.data.messages[0].embed.origin_message_id, kwMsg.data.message.id)

    // Posting an Update thread in salescompel fans out via updates rule
    const updThr = await req('POST', '/api/channels/ch_sc_upd/threads', {
      token: leadTok,
      body: { title: 'SalesCompel v2.1 Release', body: 'Ships native Aitherium sync', tags: ['Update'] }
    })
    assert.equal(updThr.status, 201)
    aiMsgs = await req('GET', '/api/channels/ch_ai_gen/messages', { token: leadTok })
    assert.equal(aiMsgs.data.messages.length, 2)
    assert.equal(aiMsgs.data.messages[1].embed.source_kind, 'thread')
    assert.equal(aiMsgs.data.messages[1].embed.source_title, 'SalesCompel v2.1 Release')

    // Pause rule r2 via PATCH and verify keyword message no longer fans out
    const patchRes = await req('PATCH', `/api/spaces/salescompel/sync-rules/${r2.data.rule.id}`, {
      token: leadTok,
      body: { enabled: false }
    })
    assert.equal(patchRes.status, 200)
    assert.equal(patchRes.data.rule.enabled, false)

    await req('POST', '/api/channels/ch_sc_gen/messages', {
      token: memTok,
      body: { body: 'Another #crm test while paused' }
    })
    aiMsgs = await req('GET', '/api/channels/ch_ai_gen/messages', { token: leadTok })
    assert.equal(aiMsgs.data.messages.length, 2)

    // Delete rule r2
    const delRes = await req('DELETE', `/api/spaces/salescompel/sync-rules/${r2.data.rule.id}`, { token: leadTok })
    assert.equal(delRes.status, 200)
    const listAfter = await req('GET', '/api/spaces/salescompel/sync-rules', { token: leadTok })
    assert.equal(listAfter.data.outbound.length, 1)
  } finally {
    db.close()
  }
})

test('Loop prevention: bidirectional A <-> B auto-sync rules never ping-pong', async () => {
  const { db, req, leadTok, memTok } = await setupEnv()
  try {
    // Configure bidirectional "all" rules: salescompel <-> aitherium
    const ab = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: { target_slug: 'aitherium', filter_mode: 'all', target_channel_key: 'general' }
    })
    assert.equal(ab.status, 201)
    const ba = await req('POST', '/api/spaces/aitherium/sync-rules', {
      token: leadTok,
      body: { target_slug: 'salescompel', filter_mode: 'all', target_channel_key: 'general' }
    })
    assert.equal(ba.status, 201)

    // Post 1 message in salescompel #general
    const orig = await req('POST', '/api/channels/ch_sc_gen/messages', {
      token: memTok,
      body: { body: 'Cross-pollinating A to B without infinite loop!' }
    })
    assert.equal(orig.status, 201)

    // s/aitherium #general should have EXACTLY 1 crosspost message
    const aiMsgs = await req('GET', '/api/channels/ch_ai_gen/messages', { token: leadTok })
    assert.equal(aiMsgs.data.messages.length, 1)
    assert.equal(aiMsgs.data.messages[0].embed.type, 'crosspost')
    assert.equal(aiMsgs.data.messages[0].embed.sync_hop, 1)
    assert.equal(aiMsgs.data.messages[0].embed.origin_message_id, orig.data.message.id)

    // s/salescompel #general should STILL have ONLY the 1 original message (zero bounce-back!)
    const scMsgs = await req('GET', '/api/channels/ch_sc_gen/messages', { token: leadTok })
    assert.equal(scMsgs.data.messages.length, 1)
    assert.equal(scMsgs.data.messages[0].id, orig.data.message.id)
  } finally {
    db.close()
  }
})

test('Chatter aggregator: combines cross-links, s/<slug> mentions (word-boundary safe), auto-sync posts, and private ACL', async () => {
  const { db, req, leadTok, memTok, outTok } = await setupEnv()
  try {
    // 1. Explicit cross-link from s/aitherium -> s/salescompel
    const xlRes = await req('POST', '/api/spaces/aitherium/links', {
      token: leadTok,
      body: { target_slug: 'salescompel', source_kind: 'project', note: 'Shared inference engine' }
    })
    assert.equal(xlRes.status, 201)

    // 2. Public mention of s/salescompel in s/aitherium #general
    await req('POST', '/api/channels/ch_ai_gen/messages', {
      token: memTok,
      body: { body: 'We should coordinate this launch with s/salescompel next week!' }
    })

    // 3. Substring false-positive mention of s/salescompel-labs in s/aitherium #general (must NOT match s/salescompel)
    await req('POST', '/api/channels/ch_ai_gen/messages', {
      token: memTok,
      body: { body: 'Testing s/salescompel-labs prototype only' }
    })

    // 4. Private space mention of s/salescompel in s/secret-ops (must NOT leak to outsider!)
    await req('POST', '/api/channels/ch_priv_gen/messages', {
      token: leadTok,
      body: { body: 'Confidential stealth notes about s/salescompel' }
    })

    // 5. Auto-sync rule from s/aitherium -> s/salescompel (keyword: launch)
    await req('POST', '/api/spaces/aitherium/sync-rules', {
      token: leadTok,
      body: { target_slug: 'salescompel', filter_mode: 'keyword', keyword_tag: 'launch', target_channel_key: 'general' }
    })
    await req('POST', '/api/channels/ch_ai_gen/messages', {
      token: leadTok,
      body: { body: 'Big #launch announcement for all partners!' }
    })

    // Outsider views s/salescompel Chatter: sees cross-link (1) + public mention (1) + auto-sync (1) = 3
    // Does NOT see private mention or substring false positive!
    const outChatter = await req('GET', '/api/spaces/salescompel/chatter', { token: outTok })
    assert.equal(outChatter.status, 200)
    assert.equal(outChatter.data.counts.links, 1)
    assert.equal(outChatter.data.counts.mentions, 1)
    assert.equal(outChatter.data.counts.synced, 1)
    assert.equal(outChatter.data.counts.total, 3)
    assert.ok(!outChatter.data.items.some((it) => it.source_slug === 'secret-ops'))
    assert.ok(!outChatter.data.items.some((it) => it.excerpt.includes('salescompel-labs')))

    // Lead (who IS a member of secret-ops) sees the private mention too (mentions: 2, total: 4)
    const leadChatter = await req('GET', '/api/spaces/salescompel/chatter', { token: leadTok })
    assert.equal(leadChatter.status, 200)
    assert.equal(leadChatter.data.counts.mentions, 2)
    assert.equal(leadChatter.data.counts.total, 4)

    // Filter parameter works (?filter=synced)
    const syncedOnly = await req('GET', '/api/spaces/salescompel/chatter?filter=synced', { token: outTok })
    assert.equal(syncedOnly.data.items.length, 1)
    assert.equal(syncedOnly.data.items[0].kind, 'auto_sync')
  } finally {
    db.close()
  }
})

test('Markdown inline renderer turns s/<slug> into clickable space-ref pills while preserving inline code', () => {
  const code = readFileSync(new URL('../public/markdown-core.js', import.meta.url), 'utf8')
  const sandbox = { window: {}, globalThis: {} }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  vm.runInNewContext(code, sandbox)
  const md = sandbox.OpenAWMarkdown
  assert.ok(md && typeof md.renderInline === 'function')

  const html = md.renderInline('Check s/salescompel and (s/aitherium) but not `s/in-code`')
  assert.ok(html.includes('data-act="openspaceref" data-slug="salescompel">s/salescompel</button>'))
  assert.ok(html.includes('data-act="openspaceref" data-slug="aitherium">s/aitherium</button>'))
  assert.ok(html.includes('<code class="ic">s/in-code</code>'))
})

test('Tagalong Town venue binding CRUD: lead-only guard, validation, sync toggle, and unbind', async () => {
  const { db, req, leadTok, memTok } = await setupEnv()
  try {
    // Initially null
    const init = await req('GET', '/api/spaces/salescompel/town-venue')
    assert.equal(init.status, 200)
    assert.equal(init.data.venue, null)

    // Non-lead blocked (403)
    const denied = await req('PUT', '/api/spaces/salescompel/town-venue', {
      token: memTok,
      body: { town_venue_id: 'salescompel-hq', venue_name: 'SalesCompel HQ' }
    })
    assert.equal(denied.status, 403)

    // Lead binds venue
    const bound = await req('PUT', '/api/spaces/salescompel/town-venue', {
      token: leadTok,
      body: {
        town_venue_id: 'salescompel-hq',
        venue_name: 'SalesCompel HQ',
        district: 'Commerce Row',
        auto_sync_chatter: true
      }
    })
    assert.equal(bound.status, 200)
    assert.equal(bound.data.venue.town_venue_id, 'salescompel-hq')
    assert.equal(bound.data.venue.venue_name, 'SalesCompel HQ')
    assert.equal(bound.data.venue.district, 'Commerce Row')
    assert.equal(bound.data.venue.auto_sync_chatter, true)
    assert.ok(bound.data.venue.venue_url.includes('venue=salescompel-hq'))

    // Lead toggles auto_sync_chatter off
    const paused = await req('PUT', '/api/spaces/salescompel/town-venue', {
      token: leadTok,
      body: {
        town_venue_id: 'salescompel-hq',
        venue_name: 'SalesCompel HQ',
        district: 'Commerce Row',
        auto_sync_chatter: false
      }
    })
    assert.equal(paused.status, 200)
    assert.equal(paused.data.venue.auto_sync_chatter, false)

    // Lead unbinds venue
    const del = await req('DELETE', '/api/spaces/salescompel/town-venue', { token: leadTok })
    assert.equal(del.status, 200)
    const after = await req('GET', '/api/spaces/salescompel/town-venue')
    assert.equal(after.data.venue, null)
  } finally {
    db.close()
  }
})

test('Typed endpoints (aither_space & town_venue): sync rules, loop-safe fan-out deliveries, and Chatter aggregation', async () => {
  const { db, req, leadTok, memTok, outTok } = await setupEnv()
  try {
    // Bind Tagalong Town venue
    await req('PUT', '/api/spaces/salescompel/town-venue', {
      token: leadTok,
      body: { town_venue_id: 'salescompel-hq', venue_name: 'SalesCompel HQ', district: 'Commerce Row' }
    })

    // Create outbound rule to Aither Space (@salescompel)
    const asRule = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: {
        direction: 'outbound',
        target_kind: 'aither_space',
        aither_space_handle: '@salescompel',
        filter_mode: 'keyword',
        keyword_tag: 'crm'
      }
    })
    assert.equal(asRule.status, 201)
    assert.equal(asRule.data.rule.target_kind, 'aither_space')
    assert.equal(asRule.data.rule.aither_space_handle, 'salescompel')

    // Create outbound rule to Tagalong Town venue (salescompel-hq)
    const tvRule = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: {
        direction: 'outbound',
        target_kind: 'town_venue',
        town_venue_id: 'salescompel-hq',
        filter_mode: 'keyword',
        keyword_tag: 'crm'
      }
    })
    assert.equal(tvRule.status, 201)
    assert.equal(tvRule.data.rule.target_kind, 'town_venue')
    assert.equal(tvRule.data.rule.town_venue_id, 'salescompel-hq')

    // Post matching #crm message in salescompel #general -> fans out to both external endpoints
    const msg = await req('POST', '/api/channels/ch_sc_gen/messages', {
      token: memTok,
      body: { body: 'Live #crm pipeline demo starts at 3pm in Town Square!' }
    })
    assert.equal(msg.status, 201)

    // Verify Chatter aggregates both external deliveries + bound town_venue metadata
    const chatter = await req('GET', '/api/spaces/salescompel/chatter', { token: outTok })
    assert.equal(chatter.status, 200)
    assert.equal(chatter.data.town_venue.town_venue_id, 'salescompel-hq')
    assert.equal(chatter.data.counts.synced, 2)

    const aitherItem = chatter.data.items.find((i) => i.endpoint_kind === 'aither_space')
    const townItem = chatter.data.items.find((i) => i.endpoint_kind === 'town_venue')
    assert.ok(aitherItem, 'expected aither_space delivery in chatter')
    assert.ok(townItem, 'expected town_venue delivery in chatter')
    assert.equal(aitherItem.source_slug, 'salescompel')
    assert.ok(aitherItem.jump_url.startsWith('https://aitherium.com/spaces/view/?h=salescompel'))
    assert.equal(townItem.source_slug, 'salescompel-hq')
    assert.ok(townItem.jump_url.startsWith('https://aitherium.com/town/?venue=salescompel-hq'))

    // Filter by endpoint_kind (?filter=town_venue and ?filter=aither_space)
    const townOnly = await req('GET', '/api/spaces/salescompel/chatter?filter=town_venue', { token: outTok })
    assert.equal(townOnly.data.items.length, 1)
    assert.equal(townOnly.data.items[0].endpoint_kind, 'town_venue')

    const aitherOnly = await req('GET', '/api/spaces/salescompel/chatter?filter=aither_space', { token: outTok })
    assert.equal(aitherOnly.data.items.length, 1)
    assert.equal(aitherOnly.data.items[0].endpoint_kind, 'aither_space')

    // Create inbound typed rule from Aither Space -> openAW Space and verify listing
    const inAs = await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: {
        direction: 'inbound',
        source_kind: 'aither_space',
        aither_space_handle: '@salescompel',
        filter_mode: 'updates'
      }
    })
    assert.equal(inAs.status, 201)
    assert.equal(inAs.data.rule.source_kind, 'aither_space')
    assert.equal(inAs.data.rule.target_kind, 'openaw_space')
    assert.equal(inAs.data.rule.aither_space_handle, 'salescompel')

    const listed = await req('GET', '/api/spaces/salescompel/sync-rules', { token: leadTok })
    assert.equal(listed.status, 200)
    assert.equal(listed.data.outbound.length, 2)
    assert.equal(listed.data.inbound.length, 1)
    assert.equal(listed.data.inbound[0].source_kind, 'aither_space')

    // Private space ACL: outsider gets 404 on private space town-venue and chatter/crosstalk
    const privTown = await req('GET', '/api/spaces/secret-ops/town-venue', { token: outTok })
    assert.equal(privTown.status, 404)
    const privChatter = await req('GET', '/api/spaces/secret-ops/chatter', { token: outTok })
    assert.equal(privChatter.status, 404)
    const privCrosstalk = await req('GET', '/api/spaces/secret-ops/crosstalk', { token: outTok })
    assert.equal(privCrosstalk.status, 404)
  } finally {
    db.close()
  }
})

test('Crosstalk primary route & /chatter alias + Aionyn Platform Anchors', async () => {
  const { db, req, outTok } = await setupEnv()
  try {
    const ct = await req('GET', '/api/spaces/salescompel/crosstalk', { token: outTok })
    const ch = await req('GET', '/api/spaces/salescompel/chatter', { token: outTok })
    assert.equal(ct.status, 200)
    assert.equal(ch.status, 200)
    assert.deepEqual(ct.data, ch.data)

    const anchorsRes = await req('GET', '/api/crosstalk/anchors')
    assert.equal(anchorsRes.status, 200)
    const ids = anchorsRes.data.anchors.map((a) => a.id)
    for (const expected of ['aionyn', 'aitherium', 'openaw', 'aither-spaces', 'tagalong-town', 'salescompel']) {
      assert.ok(ids.includes(expected), `missing anchor ${expected}`)
    }
  } finally {
    db.close()
  }
})

test('Outbound Crosstalk webhook dispatch: signed JSON delivery_status & fail-soft on upstream error', async () => {
  const { db, env, req, flushWaitUntil, leadTok, memTok, outTok } = await setupEnv()
  try {
    const calls = []
    env.CROSSTALK_SIGNING_SECRET = 'test_crosstalk_hmac_secret_123'
    env.AITHER_SPACES_INGEST_URL = 'https://spaces.example.test/api/ingest'
    env.TAGALONG_TOWN_INGEST_URL = 'https://town.example.test/api/ingest'
    env.__CROSSTALK_FETCH = async (url, opts) => {
      calls.push({ url, method: opts.method, headers: opts.headers, body: opts.body })
      if (url.includes('spaces.example.test')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response('upstream unavailable', { status: 503 })
    }

    await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: { target_kind: 'aither_space', aither_space_handle: '@salescompel', filter_mode: 'all' }
    })
    await req('POST', '/api/spaces/salescompel/sync-rules', {
      token: leadTok,
      body: { target_kind: 'town_venue', town_venue_id: 'salescompel-hq', filter_mode: 'all' }
    })

    // Message POST succeeds (201) even though one upstream returns 503 (fail-soft)
    const msg = await req('POST', '/api/channels/ch_sc_gen/messages', {
      token: memTok,
      body: { body: 'Webhook dispatch verification broadcast!' }
    })
    assert.equal(msg.status, 201)
    await flushWaitUntil()

    assert.equal(calls.length, 2)
    const spacesCall = calls.find((c) => c.url.includes('spaces.example.test'))
    assert.ok(spacesCall)
    assert.equal(spacesCall.headers['x-openaw-origin'], 'openaw')
    assert.ok(spacesCall.headers['x-openaw-signature'].startsWith('sha256='))
    const expectedSig = await signCrosstalkPayload(env.CROSSTALK_SIGNING_SECRET, spacesCall.body)
    assert.equal(spacesCall.headers['x-openaw-signature'], `sha256=${expectedSig}`)

    const crosstalk = await req('GET', '/api/spaces/salescompel/crosstalk', { token: outTok })
    assert.equal(crosstalk.status, 200)
    const aitherItem = crosstalk.data.items.find((i) => i.endpoint_kind === 'aither_space')
    const townItem = crosstalk.data.items.find((i) => i.endpoint_kind === 'town_venue')
    assert.equal(aitherItem.delivery_status, 'delivered')
    assert.equal(aitherItem.http_status, 200)
    assert.equal(townItem.delivery_status, 'failed')
    assert.equal(townItem.http_status, 503)
  } finally {
    db.close()
  }
})

test('Signed inbound POST /api/crosstalk/ingest: fail-closed 401/403, valid HMAC ingest, loop & dedupe guards', async () => {
  const { db, env, req, outTok } = await setupEnv()
  try {
    const payloadObj = {
      source_kind: 'town_venue',
      town_venue_id: 'salescompel-hq',
      target_slug: 'salescompel',
      origin_event_id: 'evt_town_9001',
      sync_hop: 0,
      title: 'Live Town Square Q&A',
      body: 'Visitors in Commerce Row asked about CRM webhooks!',
      author_login: 'town_mayor'
    }
    const rawBody = JSON.stringify(payloadObj)

    // 1. Unconfigured secret -> 401 fail-closed
    const unconf = await req('POST', '/api/crosstalk/ingest', { rawBody })
    assert.equal(unconf.status, 401)

    // Configure secret
    env.CROSSTALK_INGEST_SECRET = 'super_secret_ingest_key_xyz'

    // 2. Missing auth header -> 401
    const noAuth = await req('POST', '/api/crosstalk/ingest', { rawBody })
    assert.equal(noAuth.status, 401)

    // 3. Bad signature -> 403
    const badSig = await req('POST', '/api/crosstalk/ingest', {
      rawBody,
      headers: { 'x-crosstalk-signature': 'sha256=' + '0'.repeat(64) }
    })
    assert.equal(badSig.status, 403)

    // 4. Valid HMAC signature -> 201 and immediately surfaces in Crosstalk
    const validSig = await signCrosstalkPayload(env.CROSSTALK_INGEST_SECRET, rawBody)
    const okRes = await req('POST', '/api/crosstalk/ingest', {
      rawBody,
      headers: { 'x-crosstalk-signature': `sha256=${validSig}` }
    })
    assert.equal(okRes.status, 201)
    assert.equal(okRes.data.ok, true)
    assert.equal(okRes.data.sync_hop, 1)

    // 5. Replaying same origin_event_id -> 200 duplicate: true
    const dupRes = await req('POST', '/api/crosstalk/ingest', {
      rawBody,
      headers: { 'x-crosstalk-signature': `sha256=${validSig}` }
    })
    assert.equal(dupRes.status, 200)
    assert.equal(dupRes.data.duplicate, true)

    // 6. Event with sync_hop >= 1 -> 200 skipped: true (loop guard)
    const hopBody = JSON.stringify({ ...payloadObj, origin_event_id: 'evt_town_9002', sync_hop: 1 })
    const hopSig = await signCrosstalkPayload(env.CROSSTALK_INGEST_SECRET, hopBody)
    const hopRes = await req('POST', '/api/crosstalk/ingest', {
      rawBody: hopBody,
      headers: { 'x-crosstalk-signature': `sha256=${hopSig}` }
    })
    assert.equal(hopRes.status, 200)
    assert.equal(hopRes.data.skipped, true)
    assert.equal(hopRes.data.reason, 'sync_hop_limit')

    // 7. Verify ingested event surfaces in /api/spaces/salescompel/crosstalk
    const ct = await req('GET', '/api/spaces/salescompel/crosstalk', { token: outTok })
    assert.equal(ct.status, 200)
    assert.equal(ct.data.counts.synced, 1)
    assert.equal(ct.data.items[0].endpoint_kind, 'town_venue')
    assert.equal(ct.data.items[0].direction, 'inbound')
    assert.equal(ct.data.items[0].title, 'Live Town Square Q&A')
  } finally {
    db.close()
  }
})

test('fetchLiveTownVenue: live lookup when TAGALONG_TOWN_API_URL is set, graceful fallback when unconfigured', async () => {
  const { db, env, req, leadTok } = await setupEnv()
  try {
    // Unconfigured fallback
    const fallback = await fetchLiveTownVenue({}, 'salescompel-hq')
    assert.equal(fallback.live, false)
    assert.equal(fallback.town_venue_id, 'salescompel-hq')
    assert.equal(fallback.district, 'Town Square')

    // Live lookup wired into PUT /api/spaces/:slug/town-venue
    env.TAGALONG_TOWN_API_URL = 'https://town-api.example.test'
    env.__TOWN_FETCH = async (url) => {
      assert.ok(url.endsWith('/api/venues/salescompel-hq'))
      return new Response(JSON.stringify({
        venue: {
          venue_id: 'salescompel-hq',
          name: 'SalesCompel Grand Pavilion',
          district: 'Commerce Row',
          status: 'open',
          url: 'https://aitherium.com/town/?venue=salescompel-hq'
        }
      }), { status: 200 })
    }

    const res = await req('PUT', '/api/spaces/salescompel/town-venue', {
      token: leadTok,
      body: { town_venue_id: 'salescompel-hq' }
    })
    assert.equal(res.status, 200)
    assert.equal(res.data.live_lookup.live, true)
    assert.equal(res.data.live_lookup.status, 'open')
    assert.equal(res.data.venue.venue_name, 'SalesCompel Grand Pavilion')
    assert.equal(res.data.venue.district, 'Commerce Row')
  } finally {
    db.close()
  }
})

test('Surface bindings: create, link, sync, and enforce private-only Hearths for Hearth / Classroom / Aither Workspace', async () => {
  const { db, req, leadTok } = await setupEnv()
  try {
    // 1. Hearth CANNOT create a public openAW space (privacy guardrail).
    const pubHearth = await req('POST', '/api/surfaces/create-and-link', {
      token: leadTok,
      body: {
        surface_kind: 'hearth',
        surface_id: 'my-family-hearth',
        name: 'Family Hearth Private',
        slug: 'family-hearth-priv',
        visibility: 'public'
      }
    })
    assert.equal(pubHearth.status, 400)
    assert.equal(pubHearth.data.error.code, 'hearth_requires_private')

    // 2. Hearth CANNOT link to an existing public openAW space.
    const pubLink = await req('PUT', '/api/surfaces/link', {
      token: leadTok,
      body: {
        surface_kind: 'hearth',
        surface_id: 'my-family-hearth',
        space_slug: 'salescompel'
      }
    })
    assert.equal(pubLink.status, 400)
    assert.equal(pubLink.data.error.code, 'hearth_requires_private')

    // 3. Hearth CAN create-and-link a private openAW space.
    const okHearth = await req('POST', '/api/surfaces/create-and-link', {
      token: leadTok,
      body: {
        surface_kind: 'hearth',
        surface_id: 'my-family-hearth',
        name: 'Family Hearth Space',
        slug: 'family-hearth-space'
      }
    })
    assert.equal(okHearth.status, 201)
    assert.equal(okHearth.data.project.visibility, 'private')
    assert.equal(okHearth.data.link.surface_kind, 'hearth')
    assert.equal(okHearth.data.link.project_slug, 'family-hearth-space')

    // 4. Classroom (Aither Academy College Study Studio) create-and-link + live sync push.
    const okClass = await req('POST', '/api/surfaces/create-and-link', {
      token: leadTok,
      body: {
        surface_kind: 'classroom',
        surface_id: 'study-studio',
        surface_name: 'SCC Spring 2027 CS Study Studio',
        name: 'SCC CS Study Hub',
        slug: 'scc-cs-study-hub',
        visibility: 'private'
      }
    })
    assert.equal(okClass.status, 201)
    const classLinkId = okClass.data.link.id
    assert.equal(okClass.data.link.surface_kind, 'classroom')

    const syncRes = await req('POST', `/api/surfaces/links/${classLinkId}/sync`, {
      token: leadTok,
      body: {
        title: 'CMPR 120 Week 1 Pointers & Memory Guide',
        summary: 'GI Bill full-term verified (14 units). Synced study guide & flashcards.'
      }
    })
    assert.equal(syncRes.status, 201)
    assert.equal(syncRes.data.ok, true)
    assert.equal(syncRes.data.space, 'scc-cs-study-hub')
    assert.ok(syncRes.data.link.last_synced_at)

    // 5. Aitherium Workspace links to an existing openAW space + lists + unlinks.
    const wsLink = await req('PUT', '/api/surfaces/link', {
      token: leadTok,
      body: {
        surface_kind: 'aither_workspace',
        surface_id: 'aitherium-main',
        surface_name: 'Aitherium Workspace',
        space_slug: 'salescompel',
        target_channel_key: 'general'
      }
    })
    assert.equal(wsLink.status, 201)
    const wsLinkId = wsLink.data.link.id

    const listRes = await req('GET', '/api/surfaces/links?surface_kind=aither_workspace&surface_id=aitherium-main', {
      token: leadTok
    })
    assert.equal(listRes.status, 200)
    assert.equal(listRes.data.links.length, 1)
    assert.equal(listRes.data.links[0].project_slug, 'salescompel')
    assert.ok(Array.isArray(listRes.data.my_spaces) && listRes.data.my_spaces.length >= 2)
    assert.ok(listRes.data.anchors.some((a) => a.id === 'aither-academy'))
    assert.ok(listRes.data.anchors.some((a) => a.id === 'grantdesk'))

    const delRes = await req('DELETE', `/api/surfaces/links/${wsLinkId}`, { token: leadTok })
    assert.equal(delRes.status, 200)
    assert.equal(delRes.data.ok, true)
  } finally {
    db.close()
  }
})

test('Surface bindings: supports surface_kind="aither_space" and migrates pre-existing 3-value CHECK tables without losing rows', async () => {
  const { db, req, leadTok } = await setupEnv()
  try {
    // Simulate a legacy production D1 database whose surface_bindings table only allowed 3 surface_kind values
    await db.prepare(`CREATE TABLE surface_bindings (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      project_slug TEXT NOT NULL,
      surface_kind TEXT NOT NULL CHECK (surface_kind IN ('hearth','classroom','aither_workspace')),
      surface_id TEXT NOT NULL,
      surface_name TEXT NOT NULL DEFAULT '',
      surface_url TEXT NOT NULL DEFAULT '',
      visibility_policy TEXT NOT NULL DEFAULT 'private' CHECK (visibility_policy IN ('private','unlisted','public')),
      sync_enabled INTEGER NOT NULL DEFAULT 1,
      sync_direction TEXT NOT NULL DEFAULT 'bidirectional' CHECK (sync_direction IN ('outbound','inbound','bidirectional')),
      target_channel_key TEXT NOT NULL DEFAULT 'general',
      last_synced_at TEXT,
      last_sync_summary TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_by_login TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, surface_kind, surface_id)
    )`).run()
    await db.prepare(`INSERT INTO surface_bindings
      (id, project_id, project_slug, surface_kind, surface_id, surface_name, surface_url, visibility_policy, sync_enabled, sync_direction, target_channel_key, created_by, created_by_login, created_at, updated_at)
      VALUES ('sfb_legacy_1', 'p_sc', 'salescompel', 'aither_workspace', 'eusyra-ws', 'Legacy WS', 'https://app.aitherium.com/workspace', 'public', 1, 'bidirectional', 'general', 'u_lead', 'lead', '2026-12-31T00:00:00Z', '2026-12-31T00:00:00Z')`).run()

    // Bind an Aither Space surface_kind="aither_space" — triggers automatic non-destructive migration
    const asLink = await req('PUT', '/api/surfaces/link', {
      token: leadTok,
      body: {
        surface_kind: 'aither_space',
        surface_id: 'eusyra',
        surface_name: 'Eusyra AitherSpace',
        space_slug: 'salescompel',
        target_channel_key: 'general'
      }
    })
    assert.equal(asLink.status, 201)
    assert.equal(asLink.data.link.surface_kind, 'aither_space')
    assert.equal(asLink.data.link.surface_id, 'eusyra')
    assert.equal(asLink.data.link.surface_url, 'https://aitherium.com/spaces/view/?h=eusyra')
    const asLinkId = asLink.data.link.id

    // Verify legacy row survived migration intact alongside the new aither_space row
    const allSurfaces = await req('GET', '/api/spaces/salescompel/surfaces', { token: leadTok })
    assert.equal(allSurfaces.status, 200)
    assert.equal(allSurfaces.data.surfaces.length, 2)
    assert.ok(allSurfaces.data.surfaces.some((s) => s.id === 'sfb_legacy_1' && s.surface_kind === 'aither_workspace'))
    assert.ok(allSurfaces.data.surfaces.some((s) => s.id === asLinkId && s.surface_kind === 'aither_space'))

    // Filter by surface_kind=aither_space
    const filtered = await req('GET', '/api/surfaces/links?surface_kind=aither_space&surface_id=eusyra', { token: leadTok })
    assert.equal(filtered.status, 200)
    assert.equal(filtered.data.links.length, 1)
    assert.equal(filtered.data.links[0].surface_url, 'https://aitherium.com/spaces/view/?h=eusyra')

    // Sync from aither_space posts cleanly with [Aither Space · ...] badge
    const syncRes = await req('POST', `/api/surfaces/links/${asLinkId}/sync`, {
      token: leadTok,
      body: { title: 'Director v2 Mood Update', summary: 'New 6-phase expedition reel live on eusyra.com' }
    })
    assert.equal(syncRes.status, 201)
    assert.equal(syncRes.data.ok, true)
    const msgRow = await db.prepare('SELECT body FROM messages WHERE id = ?').bind(syncRes.data.message_id).first()
    assert.ok(msgRow.body.includes('[Aither Space · Eusyra AitherSpace]'))

    // Clean unlink
    const delAs = await req('DELETE', `/api/surfaces/links/${asLinkId}`, { token: leadTok })
    assert.equal(delAs.status, 200)
  } finally {
    db.close()
  }
})
