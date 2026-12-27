// node --test cloudflare/openaw-app/test/worker-business-sync.test.mjs
// Exercises ensureBusinessSyncTables, handleBusinessWorkspaceBootstrap, and
// handleBusinessWorkspaceSync against REAL in-memory SQLite (same engine as Cloudflare D1),
// including per-tenant key derivation, replay/timestamp rejection, concurrent CAS races,
// canonical slug validation, and Python <-> JS HMAC-SHA256 wire compatibility.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, createHmac } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  deriveTenantSyncKey,
  ensureBusinessSyncTables,
  handleBusinessSyncRoute,
  handleBusinessWorkspaceBootstrap,
  handleBusinessWorkspaceSync,
  signSyncEnvelope,
  signSyncGetRequest,
} from '../src/workspace-business-sync.js'

const ORIGIN = 'https://www.openaw.org'
const MASTER_SECRET = 'openaw-business-sync-master-secret-01'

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
    close() { proc.kill() },
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const legacyUntimestampedSig = (secret, body) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`

const db = createSqliteD1()
after(() => db.close())

const BASE_ENV = {
  APP_ORIGIN: ORIGIN,
  DB: db,
  AITHER_BUSINESS_SYNC_SECRET: MASTER_SECRET,
}

async function signedPost(urlPath, payload, { tenantSlug, keyOverride, timestamp, signatureOverride, extraHeaders = {} } = {}) {
  const slug = tenantSlug || payload.tenant_slug || payload.workspace_slug || 'acme-dental'
  const signingKey = keyOverride || await deriveTenantSyncKey(MASTER_SECRET, slug)
  const opts = timestamp !== undefined ? { timestamp } : {}
  const signed = await signSyncEnvelope(payload, signingKey, opts)
  const headers = {
    'content-type': 'application/json',
    [SIGNATURE_HEADER]: signatureOverride !== undefined ? signatureOverride : signed.signature,
    [TIMESTAMP_HEADER]: String(signed.timestamp),
    ...extraHeaders,
  }
  const url = new URL(`${ORIGIN}${urlPath}`)
  const req = new Request(url.toString(), { method: 'POST', headers, body: signed.rawBody })
  return { req, url, rawBody: signed.rawBody, signingKey }
}

async function signedGet(urlPath, { tenantSlug = 'acme-dental', keyOverride, timestamp, signatureOverride } = {}) {
  const url = new URL(`${ORIGIN}${urlPath}`)
  const signingKey = keyOverride || await deriveTenantSyncKey(MASTER_SECRET, tenantSlug)
  const opts = timestamp !== undefined ? { timestamp } : {}
  const signed = await signSyncGetRequest(`${url.pathname}${url.search}`, signingKey, opts)
  const headers = {
    [SIGNATURE_HEADER]: signatureOverride !== undefined ? signatureOverride : signed.signature,
    [TIMESTAMP_HEADER]: String(signed.timestamp),
  }
  const req = new Request(url.toString(), { method: 'GET', headers })
  return { req, url, signingKey }
}

test('ensureBusinessSyncTables creates D1 tables with etag, updated_at, source_plane, sha256 and is idempotent', async () => {
  await ensureBusinessSyncTables(BASE_ENV)
  await ensureBusinessSyncTables(BASE_ENV)

  const wsCols = (await db.prepare('PRAGMA table_info(business_workspaces)').all()).results.map((c) => c.name)
  const docCols = (await db.prepare('PRAGMA table_info(business_sync_docs)').all()).results.map((c) => c.name)

  for (const col of ['slug', 'tenant_slug', 'business_name', 'base_id', 'privacy_mode', 'updated_at']) {
    assert.ok(wsCols.includes(col), `business_workspaces missing ${col}`)
  }
  for (const col of ['tenant_slug', 'doc_id', 'kind', 'etag', 'sha256', 'source_plane', 'updated_at', 'last_synced_at']) {
    assert.ok(docCols.includes(col), `business_sync_docs missing ${col}`)
  }
})

test('POST /api/business/workspaces/bootstrap enforces per-tenant derived keys, replay guard, and canonical slugs', async () => {
  const payload = {
    tenant_slug: 'acme-dental',
    business_name: 'Acme Dental Studio',
    privacy_mode: 'balanced',
    departments: ['executive-ops', 'docs-proposals', 'invoices-orders'],
    manifest: {
      base_id: 'acme-dental_company',
      signing_secret_ref: 'vault:aither-secrets/tenants/acme-dental/business-sync/hmac_key',
      raw_secret: 'must-be-stripped',
    },
    initial_docs: [
      {
        doc_id: 'brain_welcome',
        kind: 'brain_summary',
        title: 'Company Overview',
        content: '# Acme Dental\nWelcome to AitherOne.',
      },
    ],
  }

  // 1. Fail-closed when secret not configured (503)
  {
    const { req, url } = await signedPost('/api/business/workspaces/bootstrap', payload)
    const res = await handleBusinessWorkspaceBootstrap(req, { ...BASE_ENV, AITHER_BUSINESS_SYNC_SECRET: '' }, url)
    assert.equal(res.status, 503)
  }

  // 2. Missing signature (401)
  {
    const url = new URL(`${ORIGIN}/api/business/workspaces/bootstrap`)
    const req = new Request(url.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    assert.equal((await handleBusinessWorkspaceBootstrap(req, BASE_ENV, url)).status, 401)
  }

  // 3. Untimestamped sha256= signature MUST be rejected with 401 timestamp_required
  {
    const kAcme = await deriveTenantSyncKey(MASTER_SECRET, 'acme-dental')
    const raw = JSON.stringify(payload)
    const url = new URL(`${ORIGIN}/api/business/workspaces/bootstrap`)
    const req = new Request(url.toString(), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SIGNATURE_HEADER]: legacyUntimestampedSig(kAcme, raw),
        [TIMESTAMP_HEADER]: String(Math.floor(Date.now() / 1000)),
      },
      body: raw,
    })
    const res = await handleBusinessWorkspaceBootstrap(req, BASE_ENV, url)
    assert.equal(res.status, 401)
    assert.equal((await res.json()).error.code, 'timestamp_required')
  }

  // 4. Expired replay timestamp rejected (401 replay_window_exceeded)
  {
    const staleTs = Math.floor(Date.now() / 1000) - 600
    const { req, url } = await signedPost('/api/business/workspaces/bootstrap', payload, { timestamp: staleTs })
    const res = await handleBusinessWorkspaceBootstrap(req, BASE_ENV, url)
    assert.equal(res.status, 401)
    assert.equal((await res.json()).error.code, 'replay_window_exceeded')
  }

  // 5. Cross-tenant key (globex key signing acme bootstrap) & raw master secret MUST get 401!
  {
    const kGlobex = await deriveTenantSyncKey(MASTER_SECRET, 'globex-corp')
    const { req: crossReq, url: crossUrl } = await signedPost('/api/business/workspaces/bootstrap', payload, {
      keyOverride: kGlobex,
    })
    assert.equal((await handleBusinessWorkspaceBootstrap(crossReq, BASE_ENV, crossUrl)).status, 401)

    const { req: rawMasterReq, url: rawMasterUrl } = await signedPost('/api/business/workspaces/bootstrap', payload, {
      keyOverride: MASTER_SECRET,
    })
    assert.equal((await handleBusinessWorkspaceBootstrap(rawMasterReq, BASE_ENV, rawMasterUrl)).status, 401)
  }

  // 6. Path traversal and underscore slugs rejected (400)
  for (const badSlug of ['../etc/passwd', 'acme_dental', ' acme']) {
    const url = new URL(`${ORIGIN}/api/business/workspaces/bootstrap`)
    const req = new Request(url.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, tenant_slug: badSlug }),
    })
    assert.equal((await handleBusinessWorkspaceBootstrap(req, BASE_ENV, url)).status, 400, `Expected 400 for ${badSlug}`)
  }

  // 7. Wrong method (405) & wrong content-type (415)
  {
    const url = new URL(`${ORIGIN}/api/business/workspaces/bootstrap`)
    assert.equal((await handleBusinessWorkspaceBootstrap(new Request(url.toString(), { method: 'GET' }), BASE_ENV, url)).status, 405)
    assert.equal((await handleBusinessWorkspaceBootstrap(new Request(url.toString(), { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'hi' }), BASE_ENV, url)).status, 415)
  }

  // 8. Valid signed bootstrap with k_acme -> 201 + persisted + raw_secret stripped
  const { req: okReq1, url: okUrl1 } = await signedPost('/api/business/workspaces/bootstrap', payload)
  const res1 = await handleBusinessWorkspaceBootstrap(okReq1, BASE_ENV, okUrl1)
  assert.equal(res1.status, 201)
  const d1 = await res1.json()
  assert.equal(d1.ok, true)
  assert.equal(d1.created, true)
  assert.equal(d1.tenant_slug, 'acme-dental')
  assert.equal(d1.seeded_docs, 1)
  assert.equal(d1.workspace.manifest.raw_secret, undefined)

  // Also bootstrap a second tenant 'globex-corp' with its own key k_globex
  const globexPayload = { tenant_slug: 'globex-corp', business_name: 'Globex Corp', privacy_mode: 'balanced' }
  const { req: gReq, url: gUrl } = await signedPost('/api/business/workspaces/bootstrap', globexPayload, { tenantSlug: 'globex-corp' })
  assert.equal((await handleBusinessWorkspaceBootstrap(gReq, BASE_ENV, gUrl)).status, 201)

  // 9. Re-bootstrap acme-dental is idempotent (200) and preserves created_at & seeded doc
  const { req: okReq2, url: okUrl2 } = await signedPost('/api/business/workspaces/bootstrap', {
    ...payload,
    business_name: 'Acme Dental Studio LLC',
  })
  const res2 = await handleBusinessWorkspaceBootstrap(okReq2, BASE_ENV, okUrl2)
  assert.equal(res2.status, 200)
  const d2 = await res2.json()
  assert.equal(d2.idempotent, true)
  assert.equal(d2.seeded_docs, 0)
  assert.equal(d2.workspace.created_at, d1.workspace.created_at)
})

test('GET and POST /api/business/workspaces/:slug/sync enforce tenant isolation, replay guard, bidirectional push/pull, and 409 conflicts', async () => {
  const kAcme = await deriveTenantSyncKey(MASTER_SECRET, 'acme-dental')

  // 1. Cross-tenant auth: acme's derived key MUST get 401 on globex GET and POST!
  {
    const { req: crossGetReq, url: crossGetUrl } = await signedGet('/api/business/workspaces/globex-corp/sync', {
      keyOverride: kAcme,
    })
    assert.equal((await handleBusinessWorkspaceSync(crossGetReq, BASE_ENV, crossGetUrl)).status, 401)

    const { req: crossPostReq, url: crossPostUrl } = await signedPost(
      '/api/business/workspaces/globex-corp/sync',
      { tenant_slug: 'globex-corp', documents: [{ doc_id: 'hijack', content: 'nope' }] },
      { keyOverride: kAcme }
    )
    assert.equal((await handleBusinessWorkspaceSync(crossPostReq, BASE_ENV, crossPostUrl)).status, 401)
  }

  // 2. Untimestamped sha256= rejected with 401 timestamp_required on BOTH GET and POST!
  {
    const getUrl = new URL(`${ORIGIN}/api/business/workspaces/acme-dental/sync`)
    const getRes = await handleBusinessWorkspaceSync(
      new Request(getUrl.toString(), {
        method: 'GET',
        headers: { [SIGNATURE_HEADER]: legacyUntimestampedSig(kAcme, `GET ${getUrl.pathname}`) },
      }),
      BASE_ENV,
      getUrl
    )
    assert.equal(getRes.status, 401)
    assert.equal((await getRes.json()).error.code, 'timestamp_required')

    const postBody = JSON.stringify({ documents: [] })
    const postRes = await handleBusinessWorkspaceSync(
      new Request(getUrl.toString(), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SIGNATURE_HEADER]: legacyUntimestampedSig(kAcme, postBody),
        },
        body: postBody,
      }),
      BASE_ENV,
      getUrl
    )
    assert.equal(postRes.status, 401)
    assert.equal((await postRes.json()).error.code, 'timestamp_required')
  }

  // 3. Stale GET replay (>300s) rejected with 401 replay_window_exceeded
  {
    const staleTs = Math.floor(Date.now() / 1000) - 400
    const { req, url } = await signedGet('/api/business/workspaces/acme-dental/sync', { timestamp: staleTs })
    const res = await handleBusinessWorkspaceSync(req, BASE_ENV, url)
    assert.equal(res.status, 401)
    assert.equal((await res.json()).error.code, 'replay_window_exceeded')
  }

  // 4. Valid GET returns seeded brain summary
  {
    const { req, url } = await signedGet('/api/business/workspaces/acme-dental/sync')
    const res = await handleBusinessWorkspaceSync(req, BASE_ENV, url)
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.count, 1)
    assert.equal(data.documents[0].doc_id, 'brain_welcome')
  }

  // 5. POST pushes docs, proposals, sheets & returns bidirectional pull
  const push1Body = {
    tenant_slug: 'acme-dental',
    source_plane: 'local_desk',
    documents: [
      { doc_id: 'prop_q3', kind: 'proposal', title: 'Q3 Implant Proposal', content: '# Q3 Proposal\nTotal: $14,500' },
      { doc_id: 'sheet_q3_budget', kind: 'sheet', title: 'Q3 Budget', content: JSON.stringify({ A1: 'Equipment', B1: 14500 }) },
      { doc_id: 'doc_sop_intake', kind: 'doc', title: 'Patient Intake SOP', content: 'Verify insurance card.' },
    ],
  }
  const { req: p1Req, url: p1Url } = await signedPost('/api/business/workspaces/acme-dental/sync', push1Body)
  const p1Res = await handleBusinessWorkspaceSync(p1Req, BASE_ENV, p1Url)
  assert.equal(p1Res.status, 200)
  const p1 = await p1Res.json()
  assert.equal(p1.applied.length, 3)
  assert.ok(p1.pull.some((d) => d.doc_id === 'brain_welcome'))
  const propV1 = p1.applied.find((d) => d.doc_id === 'prop_q3')
  assert.equal(propV1.sha256, sha256('# Q3 Proposal\nTotal: $14,500'))

  // 6. Valid update with matching expected_etag -> version 2
  const { req: updReq, url: updUrl } = await signedPost('/api/business/workspaces/acme-dental/sync', {
    source_plane: 'openaw_d1',
    documents: [
      {
        doc_id: 'prop_q3',
        kind: 'proposal',
        title: 'Q3 Implant Proposal (v2)',
        content: '# Q3 Proposal\nTotal: $15,200',
        expected_etag: propV1.etag,
      },
      {
        doc_id: 'brain_openaw_note',
        kind: 'brain_summary',
        title: 'Board Takeaways',
        content: 'Approved Q3 expansion.',
      },
    ],
  })
  const updRes = await handleBusinessWorkspaceSync(updReq, BASE_ENV, updUrl)
  assert.equal(updRes.status, 200)
  const propV2 = (await updRes.json()).applied.find((d) => d.doc_id === 'prop_q3')
  assert.equal(propV2.version, 2)

  // 7. Stale expected_etag -> 409 without clobbering D1 or committing canary doc
  const { req: confReq, url: confUrl } = await signedPost('/api/business/workspaces/acme-dental/sync', {
    source_plane: 'local_desk',
    documents: [
      {
        doc_id: 'prop_q3',
        kind: 'proposal',
        title: 'Offline Conflict',
        content: '# Q3 Proposal\nTotal: $14,900',
        expected_etag: propV1.etag,
      },
      { doc_id: 'doc_atomic_canary', kind: 'doc', title: 'Canary', content: 'canary' },
    ],
  })
  const confRes = await handleBusinessWorkspaceSync(confReq, BASE_ENV, confUrl)
  assert.equal(confRes.status, 409)
  const conf = await confRes.json()
  assert.equal(conf.applied.length, 0)
  assert.equal(conf.conflicts[0].reason, 'etag_mismatch')
  assert.equal(conf.conflicts[0].remote_etag, propV2.etag)
  assert.equal(
    await db.prepare('SELECT * FROM business_sync_docs WHERE tenant_slug = ? AND doc_id = ?').bind('acme-dental', 'doc_atomic_canary').first(),
    null
  )

  // 8. Missing precondition & stale last_synced_at -> 409
  const { req: noPreReq, url: noPreUrl } = await signedPost('/api/business/workspaces/acme-dental/sync', {
    documents: [{ doc_id: 'prop_q3', kind: 'proposal', content: 'Blind overwrite' }],
  })
  assert.equal((await handleBusinessWorkspaceSync(noPreReq, BASE_ENV, noPreUrl)).status, 409)

  const { req: staleTsReq, url: staleTsUrl } = await signedPost('/api/business/workspaces/acme-dental/sync', {
    documents: [{ doc_id: 'prop_q3', kind: 'proposal', content: 'Stale ts', last_synced_at: '2020-01-01T00:00:00.000Z' }],
  })
  const staleRes = await handleBusinessWorkspaceSync(staleTsReq, BASE_ENV, staleTsUrl)
  assert.equal(staleRes.status, 409)
  assert.equal((await staleRes.json()).conflicts[0].reason, 'concurrent_remote_edit')

  // 9. URL-encoded traversal & underscore slug rejected (400)
  for (const badPath of ['/api/business/workspaces/..%2Fetc/sync', '/api/business/workspaces/acme_bad/sync']) {
    const u = new URL(`${ORIGIN}${badPath}`)
    assert.equal((await handleBusinessWorkspaceSync(new Request(u.toString(), { method: 'GET' }), BASE_ENV, u)).status, 400)
  }

  // 10. GET filter by kind via handleBusinessSyncRoute
  const { req: filterReq, url: filterUrl } = await signedGet('/api/business/workspaces/acme-dental/sync?kind=brain_summary')
  const filterRes = await handleBusinessSyncRoute(filterReq, BASE_ENV, filterUrl)
  assert.equal(filterRes.status, 200)
  assert.equal((await filterRes.json()).count, 2)
})

test('Optimistic CAS prevents silent clobber when two concurrent writers read the same expected_etag', async () => {
  // Fetch current prop_q3 etag (v2)
  const current = await db.prepare('SELECT * FROM business_sync_docs WHERE tenant_slug = ? AND doc_id = ?')
    .bind('acme-dental', 'prop_q3')
    .first()
  assert.equal(current.version, 2)

  // Wrap DB so right after Writer A reads prop_q3 (and before Writer A's CAS UPDATE runs),
  // Writer B commits v3 using the same v2 etag!
  let writerBTriggered = false
  const racingDb = {
    prepare(sql) {
      const inner = db.prepare(sql)
      return {
        _sql: inner._sql,
        _args: inner._args,
        bind(...a) {
          inner.bind(...a)
          return this
        },
        async first() {
          const row = await inner.first()
          if (!writerBTriggered && sql.includes('FROM business_sync_docs WHERE tenant_slug = ? AND doc_id = ?')) {
            writerBTriggered = true
            // Interleave Writer B committing v3 on the real DB!
            const { req: bReq, url: bUrl } = await signedPost('/api/business/workspaces/acme-dental/sync', {
              source_plane: 'openaw_d1',
              documents: [
                {
                  doc_id: 'prop_q3',
                  kind: 'proposal',
                  title: 'Writer B Wins Race',
                  content: '# Q3 Proposal\nWriter B concurrent v3',
                  expected_etag: current.etag,
                },
              ],
            })
            const bRes = await handleBusinessWorkspaceSync(bReq, BASE_ENV, bUrl)
            assert.equal(bRes.status, 200)
          }
          return row
        },
        all: () => inner.all(),
        run: () => inner.run(),
      }
    },
    batch: (stmts) => db.batch(stmts),
  }

  const racingEnv = { ...BASE_ENV, DB: racingDb }
  // Pre-seed table cache for racingDb wrapper
  await ensureBusinessSyncTables(racingEnv)

  const { req: aReq, url: aUrl } = await signedPost('/api/business/workspaces/acme-dental/sync', {
    source_plane: 'local_desk',
    documents: [
      {
        doc_id: 'prop_q3',
        kind: 'proposal',
        title: 'Writer A Loses Race',
        content: '# Q3 Proposal\nWriter A stale v3 attempt',
        expected_etag: current.etag, // Same v2 ETag that Writer B already advanced to v3!
      },
    ],
  })

  const aRes = await handleBusinessWorkspaceSync(aReq, racingEnv, aUrl)
  assert.equal(aRes.status, 409)
  const aJson = await aRes.json()
  assert.equal(aJson.ok, false)
  assert.equal(aJson.error.code, 'sync_conflict')
  assert.equal(aJson.applied.length, 0)
  assert.equal(aJson.conflicts.length, 1)
  assert.equal(aJson.conflicts[0].reason, 'concurrent_cas_conflict')
  assert.ok(aJson.conflicts[0].remote.content.includes('Writer B concurrent v3'))
  assert.ok(aJson.conflicts[0].incoming.content.includes('Writer A stale v3 attempt'))

  // Verify D1 still holds Writer B's v3 un-clobbered!
  const finalRow = await db.prepare('SELECT * FROM business_sync_docs WHERE tenant_slug = ? AND doc_id = ?')
    .bind('acme-dental', 'prop_q3')
    .first()
  assert.equal(finalRow.version, 3)
  assert.ok(finalRow.content.includes('Writer B concurrent v3'))
})

test('Python derive_tenant_sync_key + CometWorkspaceSync.sign_sync_envelope are wire-compatible with Cloudflare Worker', async (t) => {
  const testDir = path.dirname(fileURLToPath(import.meta.url))
  const repoRoot = path.resolve(testDir, '..', '..', '..')
  const pyModule = path.join(repoRoot, 'AitherOS', 'lib', 'knowledge', 'workspace_comet_sync.py')
  if (!existsSync(pyModule)) {
    t.skip('monorepo AitherOS Python module not present in standalone public mirror')
    return
  }
  const pyCode = `
import json
from lib.knowledge.workspace_comet_sync import CometWorkspaceSync, derive_tenant_sync_key
k = derive_tenant_sync_key("${MASTER_SECRET}", "wire-compat-co")
payload = {
    "tenant_slug": "wire-compat-co",
    "business_name": "Wire Compat Co",
    "privacy_mode": "balanced",
    "departments": ["executive-ops"],
}
env = CometWorkspaceSync.sign_sync_envelope(payload, k)
print(json.dumps({"key": k, "env": env}))
`
  const stdout = execFileSync('python3', ['-c', pyCode], {
    env: {
      ...process.env,
      PYTHONPATH: `${repoRoot}/awdk:${repoRoot}/AitherOS:${repoRoot}/AitherOS/apps`,
    },
    encoding: 'utf8',
  })
  const parsed = JSON.parse(stdout)
  assert.equal(parsed.key, await deriveTenantSyncKey(MASTER_SECRET, 'wire-compat-co'))

  const url = new URL(`${ORIGIN}/api/business/workspaces/bootstrap`)
  const req = new Request(url.toString(), {
    method: 'POST',
    headers: parsed.env.headers,
    body: parsed.env.raw_body,
  })
  const res = await handleBusinessSyncRoute(req, BASE_ENV, url)
  assert.equal(res.status, 201)
  const data = await res.json()
  assert.equal(data.ok, true)
  assert.equal(data.tenant_slug, 'wire-compat-co')

  // Verify wire-compat-co key cannot access acme-dental (401)
  const acmeUrl = new URL(`${ORIGIN}/api/business/workspaces/acme-dental/sync`)
  const { req: crossReq } = await signedGet('/api/business/workspaces/acme-dental/sync', { keyOverride: parsed.key })
  assert.equal((await handleBusinessWorkspaceSync(crossReq, BASE_ENV, acmeUrl)).status, 401)
})
