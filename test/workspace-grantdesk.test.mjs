// node --test cloudflare/openaw-app/test/workspace-grantdesk.test.mjs
// Real-SQLite D1 tests for GrantDesk, lexifina/global-law immutable caching,
// ShadowBroker read-only OSINT lead quarantine, NVIDIA Auto Ontology / Ossie YAML,
// unified Knowledge Base recall, workspace_docs auto-publishing, and Streamable HTTP MCP.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import worker from '../src/worker.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const PUBLIC_DIR = path.join(ROOT, 'public')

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
        },
      }
      return stmt
    },
    async batch(stmts) {
      const r = await send({ op: 'batch', stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })) })
      if (!r.ok) throw new Error(`SQL batch error: ${r.error}`)
      return r.results.map((x) => ({ success: true, meta: { changes: x.changes } }))
    },
    async exec(sql) {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(r.error)
    },
    close() { proc.kill() },
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const CTX = { waitUntil() {} }
const TOK_RW = 'oaw_pat_vesta_grantdesk_rw_00001'
const TOK_RO = 'oaw_pat_vesta_grantdesk_ro_00002'

async function seedDb(db) {
  await db.exec(SCHEMA_SQL)
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_admin', -801, 'vesta_lead', 'Vesta Lead'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_rw', 'u_admin', sha256(TOK_RW), 'rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_ro', 'u_admin', sha256(TOK_RO), 'ro', 'read', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_grants', 'nonprofit-grants', 'Nonprofit Grants', 'public', 'open'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_grants', 'u_admin', 'owner'),
  ])
}

function makeFakeFetch(calls) {
  return async (url) => {
    const u = String(url)
    calls.push(u)
    const jsonResp = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
    if (u.includes('/law/read')) {
      return jsonResp({ ok: true, result: { path: 'united-states/federal/usc/title-11/1182.md', date: '2022-05-01', text: 'Pub. L. 117-151' } })
    }
    if (u.includes('/law/resolve-citations')) {
      return jsonResp({ ok: true, result: { citations: [{ citation: '26 U.S.C. § 501(c)(3)', in_force: true }] } })
    }
    if (u.includes('/osint/news')) {
      return jsonResp({ ok: true, results: [{ title: 'Regional river flood warning issued', source: 'GDELT', link: 'https://example.org/r1' }] })
    }
    if (u.includes('api.grants.gov')) {
      return jsonResp({ data: { hitCount: 1, oppHits: [{ id: '401', number: 'FEMA-26-01', title: 'Community Resilience Grant', agency: 'FEMA', oppStatus: 'posted', closeDate: '2027-03-01', cfdaList: ['97.047'] }] } })
    }
    if (u.includes('projects.propublica.org') && u.includes('/organizations/')) {
      return jsonResp({ organization: { name: 'Austin Civic Trust', city: 'Austin', state: 'TX', ntee_code: 'M20', subsection_code: '03', ruling_date: '2016-05' }, filings_with_data: [{ tax_prd: 202512, totrevenue: 500000 }] })
    }
    if (u.includes('projects.propublica.org') && u.includes('/search.json')) {
      return jsonResp({ total_results: 1, organizations: [{ ein: '741234567', name: 'Hill Country Foundation', city: 'Austin', state: 'TX', subseccd: '03' }] })
    }
    if (u.includes('api.usaspending.gov')) {
      return jsonResp({ results: [{ 'Award ID': 'AW-1', 'Recipient Name': 'Texas Relief Org', 'Award Amount': 300000, 'Awarding Agency': 'FEMA', 'CFDA Number': '97.047' }] })
    }
    return jsonResp({ error: 'upstream_offline' }, 503)
  }
}

test('Global Law immutable edge cache, path hardening, ShadowBroker lead tagging & Auto Ontology YAML', async () => {
  const db = createSqliteD1()
  try {
    await seedDb(db)
    const calls = []
    const env = {
      DB: db,
      APP_ORIGIN: ORIGIN,
      API_ORIGIN: 'https://genesis.internal.test',
      __GRANT_FETCH: makeFakeFetch(calls),
      ASSETS: { fetch: () => new Response('not found', { status: 404 }) },
    }
    const call = (m, p, { bearer, body } = {}) => worker.fetch(new Request(`${ORIGIN}${p}`, {
      method: m,
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), env, CTX)

    // 1. Path traversal refused on /api/law/read
    const badPath = await call('GET', '/api/law/read?path=../../etc/passwd')
    assert.equal(badPath.status, 422)

    // 2. Dated /api/law/read hits upstream once, then serves from immutable openaw-d1 cache
    const r1 = await call('GET', '/api/law/read?path=united-states/federal/usc/title-11/1182.md&date=2022-05-01')
    assert.equal(r1.status, 200)
    const j1 = await r1.json()
    assert.equal(j1.result.text, 'Pub. L. 117-151')
    const lawReadsAfterFirst = calls.filter((u) => u.includes('/law/read')).length
    assert.equal(lawReadsAfterFirst, 1)

    const r2 = await call('GET', '/api/law/read?path=united-states/federal/usc/title-11/1182.md&date=2022-05-01')
    assert.equal(r2.status, 200)
    const j2 = await r2.json()
    assert.equal(j2.cached, true)
    assert.equal(j2.cache_layer, 'openaw-d1')
    assert.equal(calls.filter((u) => u.includes('/law/read')).length, 1)

    // 3. ShadowBroker OSINT stamps every hit lead_unverified + LEADS NOT FACTS notice
    const osint = await call('GET', '/api/osint/news?q=flood')
    assert.equal(osint.status, 200)
    const oj = await osint.json()
    assert.equal(oj.results[0].verification_status, 'lead_unverified')
    assert.match(oj.notice, /Leads to verify, not facts/i)

    // 4. NVIDIA Auto Ontology Apache Ossie YAML export & semantic query
    const yamlRes = await call('GET', '/api/grantdesk/ontology?format=yaml')
    assert.equal(yamlRes.status, 200)
    const yamlText = await yamlRes.text()
    assert.match(yamlText, /grantdesk_nonprofit_ontology/)
    assert.match(yamlText, /INDICATES_NEED_FOR/)

    const ontQ = await call('GET', '/api/grantdesk/ontology/query?q=shadowbroker+501c3')
    assert.equal(ontQ.status, 200)
    const ontJ = await ontQ.json()
    assert.equal(ontJ.answerable, true)
    assert.ok(ontJ.verified_sql_templates.length >= 2)

    // 5. Unified /api/recall surfaces Global Law & GrantDesk CC0 KB cards
    const rec = await call('GET', '/api/recall?q=auto-ontology')
    assert.equal(rec.status, 200)
    const rj = await rec.json()
    assert.ok(rj.world_model.results.some((x) => x.source === 'openaw-grant-law-kb'))
  } finally {
    db.close()
  }
})

test('Streamable HTTP /mcp exposes Vesta, Global Law, ShadowBroker, Auto Ontology & auto-publishes GrantDesk drafts into workspace_docs', async () => {
  const db = createSqliteD1()
  try {
    await seedDb(db)
    const calls = []
    const env = {
      DB: db,
      APP_ORIGIN: ORIGIN,
      API_ORIGIN: 'https://genesis.internal.test',
      __GRANT_FETCH: makeFakeFetch(calls),
      ASSETS: { fetch: () => new Response('not found', { status: 404 }) },
    }
    const mcp = (token, method, params = {}) => worker.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }), env, CTX)

    // 1. tools/list advertises all new Global Law, OSINT, GrantDesk, Ontology & Vesta tools
    const listRes = await mcp(TOK_RO, 'tools/list')
    const listJson = await listRes.json()
    const names = new Set(listJson.result.tools.map((t) => t.name))
    for (const expected of [
      'law_read', 'law_resolve_citations', 'osint_news', 'grant_search_opportunities',
      'grant_verify_nonprofit', 'grant_run_investigation', 'grant_audit_draft',
      'grant_knowledge_search', 'grant_ontology_inspect', 'grant_ontology_query', 'vesta_profile'
    ]) {
      assert.ok(names.has(expected), `missing MCP tool ${expected}`)
    }

    // 2. Read-only token can call vesta_profile & grant_audit_draft, but is refused grant_run_investigation
    const vp = await (await mcp(TOK_RO, 'tools/call', { name: 'vesta_profile', arguments: {} })).json()
    assert.equal(vp.result.structuredContent.agent.id, 'vesta')

    const auditBad = await (await mcp(TOK_RO, 'tools/call', {
      name: 'grant_audit_draft',
      arguments: { draft_markdown: 'ShadowBroker proves disaster; contact bob@example.org 123-45-6789 under 26 U.S.C. § 501(c)(3).' }
    })).json()
    assert.equal(auditBad.result.structuredContent.verdict, 'BLOCKED')
    assert.equal(auditBad.result.structuredContent.pii_clean, false)

    const roWrite = await (await mcp(TOK_RO, 'tools/call', {
      name: 'grant_run_investigation',
      arguments: { org_name: 'Austin Civic Trust', topic: 'flood resilience' }
    })).json()
    assert.equal(roWrite.result.isError, true)

    // 3. Write token runs full edge investigation and auto-publishes proposal draft into workspace_docs!
    const runRes = await (await mcp(TOK_RW, 'tools/call', {
      name: 'grant_run_investigation',
      arguments: {
        org_name: 'Austin Civic Trust',
        ein: '53-0196605',
        topic: 'flood resilience',
        state: 'TX',
        project: 'nonprofit-grants'
      }
    })).json()
    const out = runRes.result.structuredContent
    assert.equal(out.ok, true)
    assert.equal(out.agent, 'vesta')
    assert.ok(out.published_doc && out.published_doc.id, 'expected proposal auto-published into workspace_docs')
    assert.match(out.draft_markdown, /\[LEAD-VERIFY\]/)
    assert.match(out.draft_markdown, /\[NEEDS APPLICANT DATA:/)
  } finally {
    db.close()
  }
})

test('Eligibility code 12 default, Grants.gov relevance scoring & filtering, deadline notice, and 1-box pilot intake', async () => {
  const db = createSqliteD1()
  try {
    await seedDb(db)
    const grantsPayloads = []
    const fakeFetch = async (url, opts = {}) => {
      const u = String(url)
      const jsonResp = (data, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
      if (u.includes('api.grants.gov')) {
        const body = opts && opts.body ? JSON.parse(opts.body) : {}
        grantsPayloads.push(body)
        if (String(body.keyword || '').toLowerCase().includes('food pantry')) {
          return jsonResp({
            data: {
              hitCount: 2,
              oppHits: [
                { id: '901', number: 'NIH-R01-99', title: 'NIH Molecular Genomics Clinical Trial R01', agency: 'National Institutes of Health', oppStatus: 'posted', openDate: '01/01/2027', closeDate: '02/01/2027' },
                { id: '902', number: 'DOD-NAV-88', title: 'Naval Research Submarine Propulsion Systems', agency: 'Office of Naval Research', oppStatus: 'posted', openDate: '01/01/2027', closeDate: '02/15/2027' }
              ]
            }
          })
        }
        return jsonResp({
          data: {
            hitCount: 4,
            oppHits: [
              { id: '501', number: 'DOD-SUB-01', title: 'Submarine Hull Acoustics Research', agency: 'Department of Defense', oppStatus: 'posted', openDate: '01/01/2027', closeDate: '01/10/2027' },
              { id: '502', number: 'ED-YTH-02', title: 'Youth After-School Mentoring Program', agency: 'Department of Education', oppStatus: 'posted', openDate: '01/01/2027', closeDate: '02/01/2027' },
              { id: '503', number: 'ED-LIT-03', title: 'Youth Literacy Initiative Forecast', agency: 'Department of Education', oppStatus: 'forecasted', openDate: '01/01/2027', closeDate: '03/01/2027' },
              { id: '504', number: 'ED-LIT-04', title: 'Youth Literacy and Reading Access Grant', agency: 'Department of Education', oppStatus: 'posted', openDate: '01/01/2027', closeDate: '08/15/2027' }
            ]
          }
        })
      }
      return jsonResp({ error: 'upstream_offline' }, 503)
    }

    const env = {
      DB: db,
      APP_ORIGIN: ORIGIN,
      API_ORIGIN: 'https://genesis.internal.test',
      __GRANT_FETCH: fakeFetch,
      ASSETS: { fetch: () => new Response('not found', { status: 404 }) },
    }
    const call = (m, p, { headers = {}, body } = {}) => worker.fetch(new Request(`${ORIGIN}${p}`, {
      method: m,
      headers: {
        ...headers,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), env, CTX)

    // 1. Default eligibility_code is 12 (not stale 25), relevance beats close_date, unrelated hit filtered out
    const oppRes = await call('GET', '/api/grantdesk/opportunities?q=youth+literacy&limit=10')
    assert.equal(oppRes.status, 200)
    const oppJson = await oppRes.json()
    assert.equal(oppJson.eligibility_code, '12')
    assert.equal(grantsPayloads[0].eligibilities, '12')
    assert.ok(oppJson.checked_at && !Number.isNaN(Date.parse(oppJson.checked_at)))
    assert.match(oppJson.deadline_notice, /Always confirm deadline on the funder's own page/i)

    const opps = oppJson.grants_gov.opportunities
    assert.equal(opps.length, 3, 'Unrelated DoD Submarine Acoustics hit must be filtered out')
    assert.equal(opps.some((o) => o.id === '501'), false, 'Unrelated hit must not appear')
    assert.equal(opps[0].id, '504', 'Exact 2-token posted match must rank #1 ahead of earlier-closing partial/forecasted hits')
    assert.equal(opps[1].id, '503', 'Exact 2-token forecasted match must rank #2 ahead of 1-token partial match')
    assert.equal(opps[2].id, '502', '1-token partial match ranks #3')
    assert.equal(oppJson.grants_gov.filtered_unrelated, 1)

    // 2. When keyword is specific and all hits are unrelated specialized R&D noise, filter them out
    const noiseRes = await call('GET', '/api/grantdesk/opportunities?q=food+pantry&limit=10')
    assert.equal(noiseRes.status, 200)
    const noiseJson = await noiseRes.json()
    assert.equal(noiseJson.grants_gov.opportunities.length, 0)
    assert.equal(noiseJson.grants_gov.filtered_unrelated, 2)

    // 3. Ontology SQL and descriptions use eligibility code 12, never stale 25
    const ontRes = await call('GET', '/api/grantdesk/ontology?export_ossie=true')
    assert.equal(ontRes.status, 200)
    const ontText = await ontRes.text()
    assert.match(ontText, /eligibility code \(12 = 501\(c\)\(3\)\)/)
    assert.match(ontText, /eligibility_code = '12'/)
    assert.doesNotMatch(ontText, /eligibility code \(25 = 501\(c\)\(3\)\)/)
    assert.doesNotMatch(ontText, /eligibility_code = '25'/)

    // 4. MCP grant_search_opportunities advertises and defaults to eligibility_code 12
    const mcpList = await (await call('POST', '/mcp', {
      headers: { authorization: `Bearer ${TOK_RO}` },
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    })).json()
    const searchTool = mcpList.result.tools.find((t) => t.name === 'grant_search_opportunities')
    assert.equal(searchTool.inputSchema.properties.eligibility_code.default, '12')
    assert.doesNotMatch(searchTool.description, /code 25/i)

    // 5. 1-box pilot intake validates input, blocks cross-origin, and persists to D1
    const badIntake = await call('POST', '/api/grantdesk/intake', { body: { brief: 'too short' } })
    assert.equal(badIntake.status, 422)

    const badOrigin = await call('POST', '/api/grantdesk/intake', {
      headers: { origin: 'https://evil.example' },
      body: { brief: 'Youth tutoring charity in Hartford CT, EIN 06-1234567' },
    })
    assert.equal(badOrigin.status, 403)

    const okIntake = await call('POST', '/api/grantdesk/intake', {
      headers: { origin: ORIGIN },
      body: {
        brief: 'After-school reading charity in Hartford, CT. EIN 06-1234567. Seeking $25k program grants.',
        contact_email: 'director@hartfordreads.org',
      },
    })
    assert.equal(okIntake.status, 201)
    const intakeJson = await okIntake.json()
    assert.equal(intakeJson.ok, true)
    assert.equal(intakeJson.pilot_price_usd, 149)
    assert.equal(intakeJson.turnaround, '3 business days')
    assert.match(intakeJson.request_id, /^gd_intake_/)
    const savedRow = await db.prepare('SELECT id, brief, contact_email, status FROM grant_pilot_intakes WHERE id = ?')
      .bind(intakeJson.request_id)
      .first()
    assert.equal(savedRow.contact_email, 'director@hartfordreads.org')
    assert.equal(savedRow.status, 'received')
  } finally {
    db.close()
  }
})

test('GrantDesk charity UI hides broken/confusing tabs, strips internal jargon, uses named code-12 dropdown & Ask-first ordering', () => {
  const html = fs.readFileSync(path.join(PUBLIC_DIR, 'grants.html'), 'utf8')
  const js = fs.readFileSync(path.join(PUBLIC_DIR, 'grants.js'), 'utf8')
  const css = fs.readFileSync(path.join(PUBLIC_DIR, 'grants.css'), 'utf8')

  // 1. Broken/confusing tabs & unfiltered funder lookup & auto-proposal drafting are hidden/removed from charity UI
  for (const removed of [
    'id="panel-law"',
    'id="panel-osint"',
    'id="panel-ontology"',
    'id="panel-kb"',
    'data-tab="law"',
    'data-tab="osint"',
    'data-tab="ontology"',
    'id="form-funders"',
    'id="form-investigation"',
  ]) {
    assert.equal(html.includes(removed), false, `grants.html must not render ${removed}`)
  }

  // 2. Zero internal jargon in charity-facing UI copy (grants.html & grants.js)
  for (const jargon of [
    /\bNOFOs?\b/,
    /ShadowBroker/i,
    /Auto Ontology/i,
    /Apache Ossie/i,
    /Ossie YAML/i,
    /Global Law/i,
    /lexifina/i,
    /\bOSINT\b/,
    /\bVesta\b/,
  ]) {
    assert.doesNotMatch(html, jargon, `grants.html must not contain internal jargon ${jargon}`)
    assert.doesNotMatch(js, jargon, `grants.js must not contain internal jargon ${jargon}`)
  }

  // 3. Plain-English charity UX labels & clean 1-box pilot intake card
  for (const expected of [
    'Find Grants',
    'Verify Charity (EIN)',
    'Check Draft',
    'Search web &amp; foundations with Ask',
    'Get a human-checked 10-grant list — what you do, where you work, EIN if you have one · $149 / 3 business days pilot',
  ]) {
    assert.ok(html.includes(expected), `grants.html missing plain-English copy: ${expected}`)
  }

  // 4. Ask-first ordering: Ask grant finder appears before secondary Grants.gov search
  const askPos = html.indexOf('id="form-ask-grants"')
  const fedPos = html.indexOf('id="form-opps"')
  assert.ok(askPos > 0 && fedPos > askPos, 'Ask web search (#form-ask-grants) must come before federal Grants.gov search (#form-opps)')
  assert.match(js, /Always confirm deadline on the funder's own page/)
  assert.match(js, /checked /)

  // 5. Named <select id="inp-opp-elig"> defaulting to 12 with all required named options
  assert.doesNotMatch(html, /<input[^>]+id="inp-opp-elig"/i, '#inp-opp-elig must not be a raw text input')
  assert.match(html, /<select[^>]+id="inp-opp-elig"/i, '#inp-opp-elig must be a <select> dropdown')
  for (const opt of [
    '<option value="12" selected>501(c)(3) Nonprofits (12)</option>',
    '<option value="13">Nonprofits without 501(c)(3) (13)</option>',
    '<option value="00">State governments (00)</option>',
    '<option value="01">County governments (01)</option>',
    '<option value="02">City/Township (02)</option>',
    '<option value="06">Public Higher Ed (06)</option>',
    '<option value="20">Tribal (20)</option>',
    '<option value="99">Unrestricted (99)</option>',
  ]) {
    assert.ok(html.includes(opt), `grants.html missing eligibility option: ${opt}`)
  }

  // 6. Strict CSP (zero inline scripts or on* handlers) & exact 8-char sha256 asset hashes
  assert.equal(/\son(?:click|change|submit|input|load)\s*=/i.test(html), false, 'grants.html must have zero inline handlers')
  const inlineScripts = [...html.matchAll(/<script\b([^>]*)>/gi)].filter((m) => !/\bsrc=/i.test(m[1]))
  assert.equal(inlineScripts.length, 0, 'grants.html must have zero inline <script> tags')
  assert.match(html, /<script src="\/webmcp\.js" defer><\/script>/)
  const cssHash = createHash('sha256').update(css).digest('hex').slice(0, 8)
  const jsHash = createHash('sha256').update(js).digest('hex').slice(0, 8)
  assert.ok(html.includes(`/grants.css?v=${cssHash}`), `grants.html must reference /grants.css?v=${cssHash}`)
  assert.ok(html.includes(`/grants.js?v=${jsHash}`), `grants.html must reference /grants.js?v=${jsHash}`)
})
