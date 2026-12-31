// node --test cloudflare/openaw-app/test/workspace-crm.test.mjs
// Standalone unit + real-SQLite D1 tests for SalesCompel CRM native openAW Space integration:
// - Lead-only GET/PUT /api/projects/:slug/integrations/salescompel (https:// validation, masked secret, zero echo)
// - Fail-closed constant-time HMAC-SHA256 webhook verification (403 on missing/invalid/tampered/disabled)
// - Valid webhook -> deal upsert + rich crm_deal embed card via insertMessage + broadcast
// - Auto-provisioning isolated private Client Space on closed_won when auto_create_client_space=1 (idempotent)
// - Private-Space ACL isolation across deals, integration config, and cross-Space IDs
// - Contributor POST /crm/deals + Lead PATCH /crm/deals/:dealId stage advance + broadcast + chat note
// - advanceDealOnSignxSigned helper (SignXLine signed -> closed_won + private Client Space + embed card)
// - CRM_MCP_TOOLS + handleCrmMcpTool contract (read/write scope gating) + CRM_OPENAPI_PATHS
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import {
  CRM_MCP_TOOLS,
  CRM_OPENAPI_PATHS,
  CRM_WEBHOOK_SIGNATURE_HEADER,
  VALID_CRM_STAGES,
  advanceDealOnSignxSigned,
  createCrmRoutes,
  ensureCrmTables,
  handleCrmMcpTool,
  normalizeCrmStage,
  signSalesCompelWebhook,
  verifySalesCompelWebhookSignature,
} from '../src/workspace-crm.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'

const SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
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
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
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
  position INTEGER NOT NULL DEFAULT 0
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
    bind(...p) { return makeStmt(sql, p.map((v) => (v === undefined ? null : v))) },
    async run() { const r = await rpc({ op: 'run', sql, params }); return { meta: { changes: r.changes } } },
    async all() { const r = await rpc({ op: 'all', sql, params }); return { results: r.results } },
    async first() { const r = await rpc({ op: 'all', sql, params }); return r.results[0] || null },
  })
  return {
    exec: (sql) => rpc({ op: 'exec', sql }),
    prepare: (sql) => makeStmt(sql),
    batch: async (stmts) => {
      const r = await rpc({ op: 'batch', stmts: stmts.map((s) => ({ sql: s.sql, params: s.params })) })
      return r.results
    },
    close: () => { try { child.kill() } catch {} },
  }
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

class ToolError extends Error {}

function createHarness(db) {
  const broadcasts = []
  const workspaceEvents = []
  const audits = []

  const env = {
    DB: db,
    APP_ORIGIN: ORIGIN,
    SESSION_SECRET: 'test-session-secret-for-crm-seal-0123456789',
  }

  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    })

  const fail = (status, code, message) => {
    throw new HttpError(status, code, message)
  }
  const deny = (message) => fail(403, 'forbidden', message)
  const newId = (prefix) => `${prefix}_${randomBytes(6).toString('hex')}`
  const nowIso = () => new Date().toISOString()
  const readJson = async (req) => {
    const raw = await req.text()
    try { return raw ? JSON.parse(raw) : {} } catch { fail(400, 'invalid_json', 'Invalid JSON') }
  }
  const str = (v, max, { min = 0, name = 'value' } = {}) => {
    const s = String(v ?? '').trim()
    if (s.length < min) fail(400, 'invalid', `${name} must be at least ${min} characters`)
    if (s.length > max) fail(400, 'invalid', `${name} exceeds ${max} characters`)
    return s
  }
  const slugify = (text, fallback = 'space') =>
    String(text || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || fallback

  const RANK = { visitor: 0, member: 1, contributor: 2, lead: 3, owner: 4 }
  const isSiteAdmin = (u) => Boolean(u && u.is_site_admin)
  const can = (action, { user, membership, project }) => {
    const role = (!user || user.banned_at || !membership || membership.banned_at) ? 'visitor' : membership.role
    const r = RANK[role] || 0
    if (action === 'read') {
      if (project.visibility === 'public' || project.visibility === 'unlisted') return true
      return r >= 1
    }
    if (!user || user.banned_at) return false
    if (action === 'lead') return r >= 3 || isSiteAdmin(user)
    if (action === 'owner') return r >= 4 || isSiteAdmin(user)
    return false
  }

  const projectBySlug = (e, slug) => e.DB.prepare('SELECT * FROM projects WHERE slug = ? LIMIT 1').bind(slug).first()
  const projectById = (e, id) => e.DB.prepare('SELECT * FROM projects WHERE id = ? LIMIT 1').bind(id).first()
  const loadProject = async (e, slug) => {
    const p = await projectBySlug(e, slug)
    if (!p) fail(404, 'not_found', 'Project not found')
    return p
  }
  const membershipOf = (e, projectId, userId) =>
    userId
      ? e.DB.prepare('SELECT * FROM memberships WHERE project_id = ? AND user_id = ? LIMIT 1').bind(projectId, userId).first()
      : null
  const channelByKey = (e, projectId, key) =>
    e.DB.prepare('SELECT * FROM channels WHERE project_id = ? AND key = ? LIMIT 1').bind(projectId, key).first()

  const insertMessage = async (e, { channel, threadId = null, userId, body, replyTo = null, embed = null }) => {
    const id = newId('msg')
    const ts = nowIso()
    await e.DB.prepare(
      'INSERT INTO messages (id, channel_id, thread_id, author_id, body, reply_to, embed, created_at) VALUES (?,?,?,?,?,?,?,?)'
    ).bind(id, channel.id, threadId, userId, body, replyTo, embed ? JSON.stringify(embed) : null, ts).run()
    return {
      id,
      channel_id: channel.id,
      thread_id: threadId,
      author_id: userId,
      body,
      embed,
      created_at: ts,
    }
  }

  const broadcast = async (_e, channelId, event) => {
    broadcasts.push({ channelId, event })
  }

  const emitWorkspaceEvent = async (_e, ev) => {
    workspaceEvents.push(ev)
  }

  const audit = async (e, entry) => {
    audits.push(entry)
    await e.DB.prepare(
      'INSERT INTO audit_log (id, project_id, actor_id, action, target, detail, created_at) VALUES (?,?,?,?,?,?,?)'
    ).bind(newId('aud'), entry.projectId || null, entry.actorId || null, entry.action, entry.target || null, JSON.stringify(entry.detail || {}), nowIso()).run()
  }

  const seedProjectChannels = async (e, projectId) => {
    await e.DB.batch([
      e.DB.prepare("INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?,?,'general','general','text',1)").bind(newId('ch'), projectId),
      e.DB.prepare("INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?,?,'updates','updates','forum',2)").bind(newId('ch'), projectId),
    ])
  }

  const deps = {
    json,
    fail,
    deny,
    newId,
    nowIso,
    readJson,
    str,
    can,
    isSiteAdmin,
    loadProject,
    projectBySlug,
    projectById,
    membershipOf,
    channelByKey,
    insertMessage,
    broadcast,
    emitWorkspaceEvent,
    audit,
    appOrigin: (e) => e.APP_ORIGIN,
    slugify,
    RESERVED_PROJECT_SLUGS: new Set(['new', 'api', 'admin', 'auth', 'mcp']),
    seedProjectChannels,
  }

  const routes = createCrmRoutes(deps)

  async function handleApi(req, e, ctx, url, user) {
    const path = url.pathname.replace(/\/+$/, '')
    const waitList = []
    const effectiveCtx = ctx || { waitUntil(p) { waitList.push(Promise.resolve(p)) } }
    try {
      for (const [meth, re, fn] of routes) {
        const m = meth === req.method && re.exec(path)
        if (m) {
          const res = await fn({ req, env: e, ctx: effectiveCtx, url, user }, ...m.slice(1).map(decodeURIComponent))
          await Promise.allSettled(waitList)
          return res
        }
      }
      return json({ error: { code: 'not_found', message: 'Route not found' } }, 404)
    } catch (err) {
      if (err instanceof HttpError) {
        return json({ ok: false, error: { code: err.code, message: err.message } }, err.status)
      }
      throw err
    }
  }

  async function dispatch(method, path, { user = null, body = undefined, rawBody = undefined, headers = {} } = {}) {
    const hdrs = { accept: 'application/json', ...headers }
    let payload
    if (rawBody !== undefined) {
      payload = rawBody
      if (!hdrs['content-type']) hdrs['content-type'] = 'application/json'
    } else if (body !== undefined) {
      payload = JSON.stringify(body)
      hdrs['content-type'] = 'application/json'
    }
    const req = new Request(`${ORIGIN}${path}`, { method, headers: hdrs, body: payload })
    const res = await handleApi(req, env, null, new URL(req.url), user)
    return { status: res.status, data: await res.json() }
  }

  return { env, deps, handleApi, dispatch, broadcasts, workspaceEvents, audits }
}

async function seedSpace(db, { id, slug, name, visibility = 'private', ownerId, ownerLogin }) {
  await db.prepare(
    "INSERT OR IGNORE INTO users (id, login, name) VALUES (?, ?, ?)"
  ).bind(ownerId, ownerLogin, ownerLogin).run()
  await db.prepare(
    "INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?, ?, ?, ?, ?)"
  ).bind(id, slug, name, visibility, visibility === 'private' ? 'invite' : 'open').run()
  await db.prepare(
    "INSERT INTO memberships (project_id, user_id, role) VALUES (?, ?, 'owner')"
  ).bind(id, ownerId).run()
  await db.prepare(
    "INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?, ?, 'general', 'general', 'text', 1)"
  ).bind(`ch_${slug}_gen`, id).run()
  await db.prepare(
    "INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?, ?, 'deals', 'deals', 'text', 2)"
  ).bind(`ch_${slug}_deals`, id).run()
}

test('pure helpers: stage normalization and constant-time HMAC signature verification', async () => {
  assert.deepEqual(VALID_CRM_STAGES, ['lead', 'qualified', 'proposal', 'negotiation', 'closed_won', 'closed_lost'])
  assert.equal(normalizeCrmStage('Prospecting'), 'lead')
  assert.equal(normalizeCrmStage('Proposal/Price Quote'), 'proposal')
  assert.equal(normalizeCrmStage('Closed Won'), 'closed_won')
  assert.equal(normalizeCrmStage('bogus_stage', { strict: true }), null)
  assert.equal(normalizeCrmStage('bogus_stage', { strict: false }), 'lead')

  const secret = 'whsec_salescompel_super_secret_99'
  const body = JSON.stringify({ external_deal_id: 'opp_1', title: 'Test Deal', stage: 'proposal' })
  const sig = await signSalesCompelWebhook(secret, body)
  assert.match(sig, /^sha256=[a-f0-9]{64}$/)
  assert.equal(await verifySalesCompelWebhookSignature(secret, body, sig), true)
  assert.equal(await verifySalesCompelWebhookSignature(secret, body + ' ', sig), false)
  assert.equal(await verifySalesCompelWebhookSignature('wrong-secret', body, sig), false)
  assert.equal(await verifySalesCompelWebhookSignature(secret, body, sig.replace('sha256=', '')), false)
  assert.equal(await verifySalesCompelWebhookSignature('', body, sig), false)
})

test('SalesCompel CRM integration: config validation, fail-closed HMAC webhook, deal card, auto-provisioned private Client Space, ACL & SignXLine auto-advance', async () => {
  const db = makeSqliteD1()
  try {
    await db.exec(SCHEMA_SQL)
    await ensureCrmTables(db ? { DB: db } : {})

    const owner = { id: 'u_owner', login: 'alice', name: 'Alice Lead', scopes: ['read', 'write'] }
    const contrib = { id: 'u_contrib', login: 'bob', name: 'Bob Contrib', scopes: ['read', 'write'] }
    const member = { id: 'u_member', login: 'carol', name: 'Carol Member', scopes: ['read'] }
    const outsider = { id: 'u_out', login: 'eve', name: 'Eve Outsider', scopes: ['read', 'write'] }

    await seedSpace(db, { id: 'prj_sales', slug: 'acme-sales', name: 'Acme Sales', visibility: 'private', ownerId: owner.id, ownerLogin: owner.login })
    await seedSpace(db, { id: 'prj_other', slug: 'other-corp', name: 'Other Corp', visibility: 'private', ownerId: outsider.id, ownerLogin: outsider.login })
    await db.prepare("INSERT INTO users (id, login, name) VALUES (?, ?, ?)").bind(contrib.id, contrib.login, contrib.name).run()
    await db.prepare("INSERT INTO users (id, login, name) VALUES (?, ?, ?)").bind(member.id, member.login, member.name).run()
    await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_sales', ?, 'contributor')").bind(contrib.id).run()
    await db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('prj_sales', ?, 'member')").bind(member.id).run()

    const h = createHarness(db)

    // 1. Private-Space ACL isolation: outsider gets 404 on private Space config & deals
    const outCfg = await h.dispatch('GET', '/api/projects/acme-sales/integrations/salescompel', { user: outsider })
    assert.equal(outCfg.status, 404)
    const outDeals = await h.dispatch('GET', '/api/projects/acme-sales/crm/deals', { user: outsider })
    assert.equal(outDeals.status, 404)

    // Non-lead member/contributor gets 403 on integration config
    const memCfg = await h.dispatch('GET', '/api/projects/acme-sales/integrations/salescompel', { user: member })
    assert.equal(memCfg.status, 403)
    const contribPut = await h.dispatch('PUT', '/api/projects/acme-sales/integrations/salescompel', {
      user: contrib,
      body: { crm_url: 'https://crm.aitherium.com' },
    })
    assert.equal(contribPut.status, 403)

    // 2. Reject non-https crm_url
    const badUrl = await h.dispatch('PUT', '/api/projects/acme-sales/integrations/salescompel', {
      user: owner,
      body: { crm_url: 'http://crm.aitherium.com', webhook_secret: 'whsec_test_123456' },
    })
    assert.equal(badUrl.status, 400)
    assert.equal(badUrl.data.error.code, 'invalid_crm_url')

    // 3. Lead configures SalesCompel binding with webhook secret; secret is NEVER echoed or stored plaintext
    const webhookSecret = 'whsec_acme_live_secret_987654321'
    const putOk = await h.dispatch('PUT', '/api/projects/acme-sales/integrations/salescompel', {
      user: owner,
      body: {
        crm_url: 'https://crm.aitherium.com/',
        tenant_slug: 'tnt_acme',
        webhook_secret: webhookSecret,
        target_channel_key: 'deals',
        auto_create_client_space: true,
        enabled: true,
      },
    })
    assert.equal(putOk.status, 200)
    assert.equal(putOk.data.binding.crm_url, 'https://crm.aitherium.com')
    assert.equal(putOk.data.binding.webhook_secret_configured, true)
    assert.equal(putOk.data.binding.webhook_secret_masked, '••••••••')
    assert.equal(JSON.stringify(putOk.data).includes(webhookSecret), false)

    const getOk = await h.dispatch('GET', '/api/projects/acme-sales/integrations/salescompel', { user: owner })
    assert.equal(getOk.status, 200)
    assert.equal(getOk.data.binding.webhook_secret_configured, true)
    assert.equal(JSON.stringify(getOk.data).includes(webhookSecret), false)

    // Verify D1 row stores SHA-256 hash and encrypted blob, never plaintext secret
    const dbBinding = await db.prepare('SELECT * FROM project_crm_bindings WHERE project_id = ?').bind('prj_sales').first()
    assert.match(dbBinding.webhook_secret_hash, /^[a-f0-9]{64}$/)
    assert.equal(dbBinding.webhook_secret_hash.includes(webhookSecret), false)
    assert.equal(dbBinding.webhook_secret_enc.startsWith('aes256gcm:'), true)
    assert.equal(dbBinding.webhook_secret_enc.includes(webhookSecret), false)

    // 4. Fail-closed HMAC webhook checks (missing header, wrong secret, tampered body -> 403)
    const dealPayload = JSON.stringify({
      external_deal_id: '006OPP001',
      title: 'Garg DOT Bridge Digital Twin',
      account_name: 'Garg Consulting',
      stage: 'Proposal/Price Quote',
      amount_usd: 125000,
      owner_login: 'alice',
      contact_email: 'pm@garg.example',
    })
    const unsigned = await h.dispatch('POST', '/api/projects/acme-sales/integrations/salescompel/webhook', {
      rawBody: dealPayload,
    })
    assert.equal(unsigned.status, 403)

    const wrongSig = await signSalesCompelWebhook('wrong_secret_value', dealPayload)
    const badSigRes = await h.dispatch('POST', '/api/projects/acme-sales/integrations/salescompel/webhook', {
      rawBody: dealPayload,
      headers: { [CRM_WEBHOOK_SIGNATURE_HEADER]: wrongSig },
    })
    assert.equal(badSigRes.status, 403)

    const goodSig = await signSalesCompelWebhook(webhookSecret, dealPayload)
    const tamperedRes = await h.dispatch('POST', '/api/projects/acme-sales/integrations/salescompel/webhook', {
      rawBody: dealPayload.replace('125000', '999999'),
      headers: { [CRM_WEBHOOK_SIGNATURE_HEADER]: goodSig },
    })
    assert.equal(tamperedRes.status, 403)

    // 5. Valid HMAC webhook -> upserts deal + posts rich crm_deal embed card + broadcasts
    const validWh = await h.dispatch('POST', '/api/projects/acme-sales/integrations/salescompel/webhook', {
      rawBody: dealPayload,
      headers: { [CRM_WEBHOOK_SIGNATURE_HEADER]: goodSig },
    })
    assert.equal(validWh.status, 200)
    assert.equal(validWh.data.ok, true)
    assert.equal(validWh.data.deal.stage, 'proposal')
    assert.equal(validWh.data.deal.amount_usd, 125000)
    assert.equal(validWh.data.deal.client_space_slug, null)
    assert.ok(validWh.data.message_id)

    const msgRow = await db.prepare('SELECT * FROM messages WHERE id = ?').bind(validWh.data.message_id).first()
    assert.equal(msgRow.channel_id, 'ch_acme-sales_deals')
    const embed = JSON.parse(msgRow.embed)
    assert.equal(embed.type, 'crm_deal')
    assert.equal(embed.deal_id, validWh.data.deal.id)
    assert.equal(embed.title, 'Garg DOT Bridge Digital Twin')
    assert.equal(embed.account_name, 'Garg Consulting')
    assert.equal(embed.stage, 'proposal')
    assert.equal(embed.amount_usd, 125000)
    assert.equal(embed.crm_url, 'https://crm.aitherium.com/opportunities/006OPP001')
    assert.equal(embed.client_space_slug, null)
    assert.equal(h.broadcasts.some((b) => b.channelId === 'ch_acme-sales_deals' && b.event.type === 'message.created'), true)

    // 6. closed_won webhook -> auto-provisions isolated private Client Space (idempotent on replay)
    const wonPayload = JSON.stringify({
      external_deal_id: '006OPP001',
      title: 'Garg DOT Bridge Digital Twin',
      account_name: 'Garg Consulting',
      stage: 'closed_won',
      amount_usd: 125000,
    })
    const wonSig = await signSalesCompelWebhook(webhookSecret, wonPayload)
    const wonWh = await h.dispatch('POST', '/api/projects/acme-sales/integrations/salescompel/webhook', {
      rawBody: wonPayload,
      headers: { [CRM_WEBHOOK_SIGNATURE_HEADER]: wonSig },
    })
    assert.equal(wonWh.status, 200)
    assert.equal(wonWh.data.deal.stage, 'closed_won')
    assert.ok(wonWh.data.client_space)
    assert.equal(wonWh.data.client_space.created, true)
    assert.equal(wonWh.data.client_space.visibility, 'private')
    const clientSlug = wonWh.data.deal.client_space_slug
    assert.match(clientSlug, /^client-garg-consulting/)

    const provisionedProject = await db.prepare('SELECT * FROM projects WHERE slug = ?').bind(clientSlug).first()
    assert.equal(provisionedProject.visibility, 'private')
    assert.equal(provisionedProject.join_policy, 'invite')

    // Verify private Client Space ACL isolation: outsider cannot see it; owner can
    const outsiderClientDeals = await h.dispatch('GET', `/api/projects/${clientSlug}/crm/deals`, { user: outsider })
    assert.equal(outsiderClientDeals.status, 404)
    const ownerClientDeals = await h.dispatch('GET', `/api/projects/${clientSlug}/crm/deals`, { user: owner })
    assert.equal(ownerClientDeals.status, 200)

    // Replay closed_won webhook -> idempotent, does NOT create a second Client Space
    const projectsBefore = await db.prepare('SELECT COUNT(*) AS n FROM projects').first()
    const replayWh = await h.dispatch('POST', '/api/projects/acme-sales/integrations/salescompel/webhook', {
      rawBody: wonPayload,
      headers: { [CRM_WEBHOOK_SIGNATURE_HEADER]: wonSig },
    })
    assert.equal(replayWh.status, 200)
    assert.equal(replayWh.data.deal.client_space_slug, clientSlug)
    assert.equal(replayWh.data.client_space, null)
    const projectsAfter = await db.prepare('SELECT COUNT(*) AS n FROM projects').first()
    assert.equal(projectsAfter.n, projectsBefore.n)

    // 7. Member read, Contributor POST /crm/deals, Lead PATCH /crm/deals/:dealId
    const memList = await h.dispatch('GET', '/api/projects/acme-sales/crm/deals', { user: member })
    assert.equal(memList.status, 200)
    assert.equal(memList.data.deals.length, 1)
    assert.equal(memList.data.summary.total_amount_usd, 125000)

    const memPostDenied = await h.dispatch('POST', '/api/projects/acme-sales/crm/deals', {
      user: member,
      body: { title: 'Unauthorized Deal', amount_usd: 1000 },
    })
    assert.equal(memPostDenied.status, 403)

    const contribCreate = await h.dispatch('POST', '/api/projects/acme-sales/crm/deals', {
      user: contrib,
      body: {
        external_deal_id: '006OPP002',
        title: 'Apex Sovereign Appliance',
        account_name: 'Apex Health',
        stage: 'negotiation',
        amount_usd: 48000,
        contact_email: 'cio@apex.example',
      },
    })
    assert.equal(contribCreate.status, 201)
    assert.equal(contribCreate.data.deal.stage, 'negotiation')
    const deal2Id = contribCreate.data.deal.id

    // Contributor cannot PATCH stage (lead-only)
    const contribPatch = await h.dispatch('PATCH', `/api/projects/acme-sales/crm/deals/${deal2Id}`, {
      user: contrib,
      body: { stage: 'proposal' },
    })
    assert.equal(contribPatch.status, 403)

    // Cross-Space lead cannot PATCH Space A's deal
    const crossSpacePatch = await h.dispatch('PATCH', `/api/projects/other-corp/crm/deals/${deal2Id}`, {
      user: outsider,
      body: { stage: 'closed_lost' },
    })
    assert.equal(crossSpacePatch.status, 404)

    // Lead PATCH advances stage with optional chat note + broadcasts crm.deal.updated
    const leadPatch = await h.dispatch('PATCH', `/api/projects/acme-sales/crm/deals/${deal2Id}`, {
      user: owner,
      body: { stage: 'proposal', note: 'Sent MSA + redlines to Apex legal' },
    })
    assert.equal(leadPatch.status, 200)
    assert.equal(leadPatch.data.previous_stage, 'negotiation')
    assert.equal(leadPatch.data.deal.stage, 'proposal')
    assert.ok(leadPatch.data.message_id)
    assert.equal(
      h.broadcasts.some((b) => b.event.type === 'crm.deal.updated' && b.event.deal.id === deal2Id),
      true
    )

    // 8. advanceDealOnSignxSigned helper: auto-advances linked deal -> closed_won + auto-provisions private Client Space
    const signxOut = await advanceDealOnSignxSigned(h.env, h.deps, {
      projectId: 'prj_sales',
      externalDealId: '006OPP002',
      documentTitle: 'Apex Sovereign Appliance MSA',
      sha256Digest: 'a'.repeat(64),
      envelopeId: 'env_signx_002',
    })
    assert.equal(signxOut.ok, true)
    assert.equal(signxOut.found, true)
    assert.equal(signxOut.previous_stage, 'proposal')
    assert.equal(signxOut.deal.stage, 'closed_won')
    assert.equal(signxOut.deal.signx_envelope_id, 'env_signx_002')
    assert.equal(signxOut.deal.metadata.signx_sha256_digest, 'a'.repeat(64))
    assert.ok(signxOut.client_space)
    assert.equal(signxOut.client_space.visibility, 'private')
    assert.match(signxOut.deal.client_space_slug, /^client-apex-health/)
    assert.ok(signxOut.message_id)

    // Missing deal returns { ok: false, found: false } cleanly
    const missingSignx = await advanceDealOnSignxSigned(h.env, h.deps, {
      projectId: 'prj_sales',
      externalDealId: 'NON_EXISTENT',
    })
    assert.equal(missingSignx.ok, false)
    assert.equal(missingSignx.found, false)

    // 9. MCP tools & OpenAPI contract
    assert.deepEqual(
      CRM_MCP_TOOLS.map((t) => t.name),
      ['list_crm_deals', 'upsert_crm_deal', 'advance_crm_deal_stage', 'get_salescompel_binding']
    )
    const need = (v, label) => {
      if (!v) throw new ToolError(`${label} is required`)
      return String(v)
    }
    const mcpCtx = (u) => ({ env: h.env, ctx: null, user: u, handleApi: h.handleApi, appOrigin: (e) => e.APP_ORIGIN, need, ToolError })

    const mcpListed = await handleCrmMcpTool('list_crm_deals', { project: 'acme-sales', stage: 'closed_won' }, mcpCtx(member))
    assert.equal(mcpListed.ok, true)
    assert.equal(mcpListed.deals.length, 2)

    // Read-only token rejected on write MCP tool
    await assert.rejects(
      () => handleCrmMcpTool('upsert_crm_deal', { project: 'acme-sales', title: 'Blocked' }, mcpCtx(member)),
      ToolError
    )

    const mcpUpserted = await handleCrmMcpTool(
      'upsert_crm_deal',
      { project: 'acme-sales', external_deal_id: '006OPP003', title: 'Delta Grid Ops', account_name: 'Delta Energy', stage: 'qualified', amount_usd: 75000 },
      mcpCtx(owner)
    )
    assert.equal(mcpUpserted.ok, true)
    assert.equal(mcpUpserted.deal.external_deal_id, '006OPP003')

    const mcpAdvanced = await handleCrmMcpTool(
      'advance_crm_deal_stage',
      { project: 'acme-sales', deal_id: '006OPP003', stage: 'proposal', note: 'MCP stage advance' },
      mcpCtx(owner)
    )
    assert.equal(mcpAdvanced.ok, true)
    assert.equal(mcpAdvanced.deal.stage, 'proposal')

    const mcpBinding = await handleCrmMcpTool('get_salescompel_binding', { project: 'acme-sales' }, mcpCtx(owner))
    assert.equal(mcpBinding.ok, true)
    assert.equal(mcpBinding.binding.webhook_secret_configured, true)
    assert.equal(JSON.stringify(mcpBinding).includes(webhookSecret), false)

    assert.equal(await handleCrmMcpTool('unrelated_tool', {}, mcpCtx(owner)), null)

    assert.ok(CRM_OPENAPI_PATHS['/api/projects/{slug}/integrations/salescompel'].get)
    assert.ok(CRM_OPENAPI_PATHS['/api/projects/{slug}/integrations/salescompel'].put)
    assert.ok(CRM_OPENAPI_PATHS['/api/projects/{slug}/integrations/salescompel/webhook'].post)
    assert.ok(CRM_OPENAPI_PATHS['/api/projects/{slug}/crm/deals'].get)
    assert.ok(CRM_OPENAPI_PATHS['/api/projects/{slug}/crm/deals'].post)
    assert.ok(CRM_OPENAPI_PATHS['/api/projects/{slug}/crm/deals/{dealId}'].patch)
  } finally {
    db.close()
  }
})
