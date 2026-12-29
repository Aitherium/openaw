// node --test cloudflare/openaw-app/test/workspace-gtm.test.mjs
// Real-SQLite D1 + unit tests for openAW Headless GTM Infrastructure:
// - SSRF validation, schema/record validation, condition evaluator, HMAC-SHA256 signing
// - Private-Space ACL isolation (non-member 404; contributor 403 on schema/workflow; lead 201)
// - Customer Graph (Companies, Contacts, Tickets, Custom Objects, Unified Timeline)
// - Declarative Event Workflow Engine (set_field, create_ticket, log_activity, signed HMAC webhook, Decision Card gate)
// - GTM_MCP_TOOLS + handleGtmMcpTool read/write scope gating + GTM_OPENAPI_PATHS
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import {
  GTM_MCP_TOOLS,
  GTM_OPENAPI_PATHS,
  GTM_WEBHOOK_SIGNATURE_HEADER,
  createGtmRoutes,
  ensureGtmTables,
  evaluateConditions,
  handleGtmMcpTool,
  signGtmWebhook,
  validateOutboundWebhookUrl,
  validateRecordData,
  validateSchemaFields,
} from '../src/workspace-gtm.js'

const ORIGIN = 'https://www.openaw.org'

const BASE_SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  banned_at TEXT
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private'
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
`

function createSqliteD1(initialSql = BASE_SCHEMA_SQL) {
  const py = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
conn.executescript(${JSON.stringify(initialSql)})
for line in sys.stdin:
    req = json.loads(line)
    op = req["op"]
    sql = req["sql"]
    params = req.get("params", [])
    try:
        cur = conn.execute(sql, params)
        if op == "first":
            row = cur.fetchone()
            out = {"ok": True, "row": dict(row) if row is not None else None}
        elif op == "all":
            rows = [dict(r) for r in cur.fetchall()]
            out = {"ok": True, "results": rows}
        else:
            conn.commit()
            out = {"ok": True, "changes": cur.rowcount}
    except Exception as exc:
        out = {"ok": False, "error": str(exc)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`
  const proc = spawn('python3', ['-c', py], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = []
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk) => {
    buf += chunk
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const waiter = pending.shift()
      if (waiter) waiter.resolve(JSON.parse(line))
    }
  })

  function rpc(op, sql, params) {
    return new Promise((resolve, reject) => {
      pending.push({ resolve, reject })
      proc.stdin.write(JSON.stringify({ op, sql, params }) + '\n')
    })
  }

  return {
    prepare(sql) {
      let bound = []
      const stmt = {
        bind(...params) {
          bound = params.map((p) => (p === undefined ? null : p))
          return stmt
        },
        async first() {
          const r = await rpc('first', sql, bound)
          if (!r.ok) throw new Error(r.error)
          return r.row
        },
        async all() {
          const r = await rpc('all', sql, bound)
          if (!r.ok) throw new Error(r.error)
          return { results: r.results }
        },
        async run() {
          const r = await rpc('run', sql, bound)
          if (!r.ok) throw new Error(r.error)
          return { success: true, meta: { changes: r.changes } }
        },
      }
      return stmt
    },
    close() {
      proc.stdin.end()
      proc.kill()
    },
  }
}

class HttpErr extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function makeHarness(db, webhookCalls) {
  let seq = 0
  const deps = {
    json: (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    fail: (status, code, message) => {
      throw new HttpErr(status, code, message)
    },
    deny: (message) => {
      throw new HttpErr(403, 'forbidden', message)
    },
    newId: (prefix) => `${prefix}_${++seq}_${randomBytes(3).toString('hex')}`,
    nowIso: () => '2026-12-26T08:00:00.000Z',
    readJson: async (req) => await req.json(),
    can: (action, { user, membership, project }) => {
      if (!project) return false
      if (action === 'read') {
        if (project.visibility === 'public') return true
        return Boolean(user && membership && !membership.banned_at)
      }
      if (action === 'lead') return Boolean(membership && (membership.role === 'owner' || membership.role === 'lead'))
      if (action === 'write') return Boolean(membership && ['owner', 'lead', 'contributor'].includes(membership.role))
      return false
    },
    isSiteAdmin: () => false,
    loadProject: async (env, slug) => {
      const row = await env.DB.prepare('SELECT * FROM projects WHERE slug = ? LIMIT 1').bind(slug).first()
      if (!row) throw new HttpErr(404, 'not_found', 'Project not found')
      return row
    },
    membershipOf: async (env, projectId, userId) => {
      if (!userId) return null
      return await env.DB.prepare('SELECT * FROM memberships WHERE project_id = ? AND user_id = ? LIMIT 1')
        .bind(projectId, userId)
        .first()
    },
    appOrigin: () => ORIGIN,
    fetchImpl: async (url, init) => {
      webhookCalls.push({ url, headers: init.headers, body: init.body })
      return { ok: true, status: 200 }
    },
  }
  const routes = createGtmRoutes(deps)

  async function handleApi(req, env, ctx, url, user) {
    for (const [method, re, handler] of routes) {
      if (req.method !== method) continue
      const m = re.exec(url.pathname)
      if (!m) continue
      try {
        return await handler({ req, env, ctx, url, user }, ...m.slice(1))
      } catch (err) {
        if (err instanceof HttpErr) {
          return deps.json({ ok: false, error: err.code, message: err.message }, err.status)
        }
        throw err
      }
    }
    return deps.json({ ok: false, error: 'not_found' }, 404)
  }

  return { handleApi }
}

test('pure helpers: SSRF blocklist, schema validation, conditions & HMAC signing', async () => {
  assert.equal(validateOutboundWebhookUrl('https://ops.example.com/hooks/gtm').ok, true)
  assert.equal(validateOutboundWebhookUrl('http://ops.example.com/hooks/gtm').ok, false)
  assert.equal(validateOutboundWebhookUrl('https://127.0.0.1/hook').ok, false)
  assert.equal(validateOutboundWebhookUrl('https://169.254.169.254/latest/meta-data').ok, false)
  assert.equal(validateOutboundWebhookUrl('https://10.0.0.5/internal').ok, false)
  assert.equal(validateOutboundWebhookUrl('https://100.64.0.1:8124/v1').ok, false)
  assert.equal(validateOutboundWebhookUrl('https://user:pass@ops.example.com/hook').ok, false)

  const vf = validateSchemaFields([
    { name: 'region', type: 'enum', options: ['us-east', 'on-prem'], required: true },
    { name: 'seats', type: 'number', required: true },
    { name: 'sovereign', type: 'boolean' },
  ])
  assert.equal(vf.ok, true)
  const badRec = validateRecordData(vf.fields, { region: 'mars', seats: 'not-a-num' })
  assert.equal(badRec.ok, false)
  assert.equal(badRec.errors.length, 2)
  const goodRec = validateRecordData(vf.fields, { region: 'on-prem', seats: 12, sovereign: true })
  assert.equal(goodRec.ok, true)
  assert.deepEqual(goodRec.data, { region: 'on-prem', seats: 12, sovereign: true })

  assert.equal(
    evaluateConditions([{ field: 'lead_score', op: 'gte', value: 80 }], { lead_score: 92 }),
    true
  )
  assert.equal(
    evaluateConditions([{ field: 'lead_score', op: 'gte', value: 80 }], { lead_score: 40 }),
    false
  )

  const sig = await signGtmWebhook('whsec_test_123', '{"hello":"world"}')
  assert.match(sig, /^sha256=[a-f0-9]{64}$/)
})

test('Headless GTM D1 lifecycle: ACL, Customer Graph, Custom Objects, Event Workflows, HMAC Webhooks & MCP scopes', async () => {
  const db = createSqliteD1()
  const webhookCalls = []
  const env = { DB: db, GTM_WEBHOOK_SEAL_KEY: 'unit-test-seal-key' }
  try {
    await ensureGtmTables(env)
    await db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_lead','lead','Lead'), ('u_contrib','dev','Dev'), ('u_out','outsider','Outsider')`).run()
    await db.prepare(`INSERT INTO projects (id, slug, name, visibility) VALUES ('p_acme','acme-gtm','Acme GTM','private')`).run()
    await db.prepare(`INSERT INTO memberships (project_id, user_id, role) VALUES ('p_acme','u_lead','owner'), ('p_acme','u_contrib','contributor')`).run()

    const lead = { id: 'u_lead', login: 'lead', name: 'Lead', scopes: ['read', 'write'] }
    const contrib = { id: 'u_contrib', login: 'dev', name: 'Dev', scopes: ['read', 'write'] }
    const readOnlyLead = { id: 'u_lead', login: 'lead', name: 'Lead', scopes: ['read'] }
    const outsider = { id: 'u_out', login: 'outsider', name: 'Outsider', scopes: ['read', 'write'] }

    const { handleApi } = makeHarness(db, webhookCalls)
    const call = async (method, path, user, body = null) => {
      const req = new Request(`${ORIGIN}${path}`, {
        method,
        headers: body !== null ? { 'content-type': 'application/json' } : undefined,
        body: body !== null ? JSON.stringify(body) : undefined,
      })
      const res = await handleApi(req, env, {}, new URL(req.url), user)
      return { status: res.status, data: await res.json() }
    }

    // 1. Private-Space ACL isolation: outsider gets 404
    const outRes = await call('GET', '/api/projects/acme-gtm/gtm/overview', outsider)
    assert.equal(outRes.status, 404)

    // 2. Contributor cannot define schemas or workflows (lead-only)
    const cSchema = await call('POST', '/api/projects/acme-gtm/gtm/schemas', contrib, {
      slug: 'deployments',
      label: 'Deployment',
      fields: [{ name: 'region', type: 'string', required: true }],
    })
    assert.equal(cSchema.status, 403)

    // 3. Lead defines Custom Object Schema + rejects invalid record + accepts valid record
    const lSchema = await call('POST', '/api/projects/acme-gtm/gtm/schemas', lead, {
      slug: 'deployments',
      label: 'Customer Deployment',
      plural_label: 'Customer Deployments',
      fields: [
        { name: 'region', type: 'enum', options: ['us-east', 'on-prem'], required: true },
        { name: 'monthly_tokens', type: 'number', required: true },
      ],
    })
    assert.equal(lSchema.status, 201)

    const badRecord = await call('POST', '/api/projects/acme-gtm/gtm/objects/deployments/records', contrib, {
      title: 'Broken Deploy',
      data: { region: 'invalid', monthly_tokens: 'abc' },
    })
    assert.equal(badRecord.status, 400)

    const goodRecord = await call('POST', '/api/projects/acme-gtm/gtm/objects/deployments/records', contrib, {
      title: 'Northstar On-Prem Cluster',
      external_id: 'dep_northstar_1',
      data: { region: 'on-prem', monthly_tokens: 5000000 },
    })
    assert.equal(goodRecord.status, 201)
    assert.equal(goodRecord.data.record.data.region, 'on-prem')

    // 4. Lead creates Declarative Event Workflow on contact.created (lead_score >= 80)
    const wfSecret = 'whsec_live_supersecret_999'
    const wfRes = await call('POST', '/api/projects/acme-gtm/gtm/workflows', lead, {
      name: 'SQL Fast-Track',
      trigger_event: 'contact.created',
      conditions: [{ field: 'lead_score', op: 'gte', value: 80 }],
      actions: [
        { type: 'set_field', field: 'lifecycle_stage', value: 'sql' },
        { type: 'create_ticket', subject: 'Onboard {{full_name}}', priority: 'high' },
        { type: 'emit_webhook', url: 'https://ops.example.com/hooks/gtm' },
        { type: 'require_decision_card', summary: 'Approve outbound proposal for {{email}}' },
      ],
      webhook_secret: wfSecret,
    })
    assert.equal(wfRes.status, 201)
    assert.equal(wfRes.data.workflow.has_webhook_secret, true)
    assert.equal(JSON.stringify(wfRes.data).includes(wfSecret), false)

    // 5. Upsert Company + Low-score Contact (should NOT trigger) + High-score Contact (MUST trigger)
    const coRes = await call('POST', '/api/projects/acme-gtm/gtm/companies', contrib, {
      name: 'Northstar Robotics',
      domain: 'northstar.ai',
      arr_usd: 24000,
      stage: 'active',
    })
    assert.equal(coRes.status, 201)
    const companyId = coRes.data.company.id

    const lowCt = await call('POST', '/api/projects/acme-gtm/gtm/contacts', contrib, {
      email: 'cold@northstar.ai',
      full_name: 'Cold Lead',
      company_id: companyId,
      lead_score: 25,
    })
    assert.equal(lowCt.status, 201)
    assert.equal(lowCt.data.workflow_runs.length, 0)
    assert.equal(lowCt.data.contact.lifecycle_stage, 'lead')

    const hotCt = await call('POST', '/api/projects/acme-gtm/gtm/contacts', contrib, {
      email: 'cto@northstar.ai',
      full_name: 'Maya Chen',
      title: 'CTO',
      company_id: companyId,
      lead_score: 92,
    })
    assert.equal(hotCt.status, 201)
    assert.equal(hotCt.data.contact.lifecycle_stage, 'sql')
    assert.equal(hotCt.data.workflow_runs.length, 1)
    assert.equal(hotCt.data.workflow_runs[0].status, 'awaiting_decision')

    // Verify signed HMAC webhook was delivered with matching signature
    assert.equal(webhookCalls.length, 1)
    const expectedSig = await signGtmWebhook(wfSecret, webhookCalls[0].body)
    assert.equal(webhookCalls[0].headers[GTM_WEBHOOK_SIGNATURE_HEADER], expectedSig)

    // Verify auto-created ticket + decision_gate activity + overview rollups
    const ov = await call('GET', '/api/projects/acme-gtm/gtm/overview', contrib)
    assert.equal(ov.status, 200)
    assert.equal(ov.data.counts.companies, 1)
    assert.equal(ov.data.counts.total_arr_usd, 24000)
    assert.equal(ov.data.counts.contacts, 2)
    assert.equal(ov.data.counts.open_tickets, 1)
    assert.equal(ov.data.counts.custom_schemas, 1)
    assert.equal(ov.data.counts.custom_records, 1)
    assert.equal(ov.data.counts.active_workflows, 1)

    // 6. MCP tool scope enforcement (read-only fails closed on writes; write succeeds)
    class ToolError extends Error {}
    const need = (v, n) => {
      if (!v) throw new ToolError(`${n} required`)
      return String(v)
    }
    const mcpOverview = await handleGtmMcpTool('gtm_overview', { project: 'acme-gtm' }, {
      env, ctx: {}, user: readOnlyLead, handleApi, appOrigin: () => ORIGIN, need, ToolError,
    })
    assert.equal(mcpOverview.ok, true)
    assert.equal(mcpOverview.counts.contacts, 2)

    await assert.rejects(
      () => handleGtmMcpTool('gtm_upsert_contact', { project: 'acme-gtm', email: 'blocked@northstar.ai' }, {
        env, ctx: {}, user: readOnlyLead, handleApi, appOrigin: () => ORIGIN, need, ToolError,
      }),
      /read-only/i
    )

    const mcpWrite = await handleGtmMcpTool('gtm_log_activity', {
      project: 'acme-gtm',
      entity_type: 'contact',
      entity_id: hotCt.data.contact.id,
      kind: 'agent_action',
      summary: 'Drafted custom migration plan via MCP',
    }, {
      env, ctx: {}, user: lead, handleApi, appOrigin: () => ORIGIN, need, ToolError,
    })
    assert.equal(mcpWrite.ok, true)

    assert.equal(GTM_MCP_TOOLS.length, 13)
    assert.ok(Object.keys(GTM_OPENAPI_PATHS).includes('/api/projects/{slug}/gtm/workflows'))
  } finally {
    db.close()
  }
})
