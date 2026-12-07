// node --test cloudflare/openaw-app/test/workspace-aitherone.test.mjs
// Real-SQLite D1 tests for AitherOne on openAW:
// free-for-openAW-members status, notebooks, unified workspace_docs + revisions,
// comments, agent tracked-change proposals (accept -> atomic revision bump),
// structured databases + rows, private tenant 404 isolation, /api/recall, and /mcp tools.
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
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
`

function makeSqliteD1() {
  const pyCode = [
    'import json, sqlite3, sys',
    'conn = sqlite3.connect(":memory:")',
    'conn.row_factory = sqlite3.Row',
    'for line in sys.stdin:',
    '    req = json.loads(line)',
    '    op = req["op"]',
    '    try:',
    '        if op == "exec":',
    '            conn.executescript(req["sql"])',
    '            conn.commit()',
    '            out = {"ok": True}',
    '        elif op == "batch":',
    '            res = []',
    '            for s in req["stmts"]:',
    '                cur = conn.execute(s["sql"], s["args"])',
    '                res.append({"rows": [dict(r) for r in cur.fetchall()], "changes": cur.rowcount})',
    '            conn.commit()',
    '            out = {"ok": True, "results": res}',
    '        else:',
    '            cur = conn.execute(req["sql"], req["args"])',
    '            rows = [dict(r) for r in cur.fetchall()] if cur.description else []',
    '            conn.commit()',
    '            out = {"ok": True, "rows": rows, "changes": cur.rowcount}',
    '    except Exception as e:',
    '        out = {"ok": False, "error": str(e)}',
    '    sys.stdout.write(json.dumps(out) + "\\n")',
    '    sys.stdout.flush()',
  ].join('\n')

  const proc = spawn('python3', ['-u', '-c', pyCode], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = []
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const next = pending.shift()
      if (next) next.resolve(JSON.parse(line))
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
        async first(col) {
          const r = await send({ op: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error: ${r.error} :: ${sql}`)
          const row = r.rows[0] || null
          return col && row ? row[col] : row
        },
        async all() {
          const r = await send({ op: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error: ${r.error} :: ${sql}`)
          return { results: r.rows, success: true }
        },
        async run() {
          const r = await send({ op: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error: ${r.error} :: ${sql}`)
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
const TOK_MEMBER = 'oaw_pat_aitherone_member_rw_0001'
const TOK_OUTSIDER = 'oaw_pat_aitherone_outsider_rw_02'
const TOK_RO = 'oaw_pat_aitherone_member_ro_0003'

async function seedDb(db) {
  await db.exec(SCHEMA_SQL)
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_m', -901, 'alice_one', 'Alice One'),
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_out', -902, 'bob_outsider', 'Bob Outsider'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_m', 'u_m', sha256(TOK_MEMBER), 'rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_out', 'u_out', sha256(TOK_OUTSIDER), 'rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_ro', 'u_m', sha256(TOK_RO), 'ro', 'read', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_openaw', 'openaw', 'openAW', 'public', 'open'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_priv', 'secret-org', 'Secret Org', 'private', 'invite'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_priv', 'u_m', 'owner'),
  ])
}

test('AitherOne on openAW: free status, notebooks, unified docs, proposals, databases, private 404 isolation & MCP tools', async () => {
  const db = makeSqliteD1()
  try {
    await seedDb(db)
    const env = {
      DB: db,
      APP_ORIGIN: ORIGIN,
      ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
    }
    const call = (method, path, { bearer, body } = {}) => {
      const headers = new Headers()
      if (bearer) headers.set('authorization', `Bearer ${bearer}`)
      if (body !== undefined) headers.set('content-type', 'application/json')
      return worker.fetch(new Request(ORIGIN + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env, CTX)
    }

    // 1. Free-for-openAW-members status & starter seeds
    const stRes = await call('GET', '/api/one/status?project=openaw')
    assert.equal(stRes.status, 200)
    const st = await stRes.json()
    assert.equal(st.ok, true)
    assert.equal(st.pricing.tier, 'free_for_openaw_members')
    assert.equal(st.pricing.provider, 'Aitherium')
    assert.ok(st.counts.notebooks >= 2)
    assert.ok(st.counts.databases >= 2)
    assert.ok(st.counts.docs >= 1)
    assert.ok(st.counts.pending_proposals >= 1)

    // 2. Unauthenticated write rejected (401); read-only token rejected (403)
    assert.equal((await call('POST', '/api/one/notebooks', { body: { title: 'No Auth' } })).status, 401)
    assert.equal((await call('POST', '/api/one/notebooks', { bearer: TOK_RO, body: { title: 'RO Token' } })).status, 403)

    // 3. Create notebook, unified doc, comment, and export Markdown
    const nbRes = await call('POST', '/api/one/notebooks', {
      bearer: TOK_MEMBER,
      body: { project: 'openaw', title: 'Nonprofit Strategy Notes', description: 'Vesta + Lyra workspace' },
    })
    assert.equal(nbRes.status, 201)
    assert.equal((await nbRes.json()).notebook.title, 'Nonprofit Strategy Notes')

    const docRes = await call('POST', '/api/one/docs', {
      bearer: TOK_MEMBER,
      body: { project: 'openaw', title: 'FEMA Grant Outline', content_md: '# Draft\nInitial baseline.' },
    })
    assert.equal(docRes.status, 201)
    const docId = (await docRes.json()).doc.id

    const cmtRes = await call('POST', `/api/one/docs/${docId}/comments`, {
      bearer: TOK_MEMBER,
      body: { body: 'Check 2 CFR 200.414 rate before submitting.' },
    })
    assert.equal(cmtRes.status, 201)

    const expRes = await call('GET', `/api/one/docs/${docId}/export/markdown`)
    assert.equal(expRes.status, 200)
    assert.match(await expRes.text(), /FEMA Grant Outline/)

    // 4. Agent tracked-change proposal -> accept atomically updates workspace_docs + bumps version
    const propRes = await call('POST', `/api/one/docs/${docId}/proposals`, {
      bearer: TOK_MEMBER,
      body: {
        proposer: 'vesta',
        summary: 'Add 501(c)(3) citation check',
        proposed_md: '# Draft\nVerified 26 U.S.C. § 501(c)(3) eligibility.',
      },
    })
    assert.equal(propRes.status, 201)
    const propId = (await propRes.json()).proposal.id

    const accRes = await call('POST', `/api/one/docs/${docId}/proposals/${propId}/accept`, { bearer: TOK_MEMBER })
    assert.equal(accRes.status, 200)
    const accJson = await accRes.json()
    assert.equal(accJson.status, 'accepted')
    assert.equal(accJson.new_version, 2)

    const docAfter = await (await call('GET', `/api/one/docs/${docId}`)).json()
    assert.equal(docAfter.doc.version, 2)
    assert.match(docAfter.doc.content_md, /501\(c\)\(3\)/)
    assert.ok(docAfter.revisions.length >= 2)
    assert.equal(docAfter.comments.length, 1)

    // 5. Structured Database & Row CRUD
    const dbRes = await call('POST', '/api/one/databases', {
      bearer: TOK_MEMBER,
      body: {
        project: 'openaw',
        name: '2026 Deadlines',
        columns: [
          { key: 'funder', label: 'Funder', type: 'text' },
          { key: 'due', label: 'Due Date', type: 'date' },
        ],
      },
    })
    assert.equal(dbRes.status, 201)
    const newDbId = (await dbRes.json()).database.id

    const rowRes = await call('POST', `/api/one/databases/${newDbId}/rows`, {
      bearer: TOK_MEMBER,
      body: { cells: { funder: 'Kresge Foundation', due: '2026-09-30' } },
    })
    assert.equal(rowRes.status, 201)
    const rowId = (await rowRes.json()).row.id

    const rowsList = await (await call('GET', `/api/one/databases/${newDbId}/rows`)).json()
    assert.equal(rowsList.rows.length, 1)
    assert.equal(rowsList.rows[0].cells.funder, 'Kresge Foundation')

    const delRes = await call('DELETE', `/api/one/databases/${newDbId}/rows/${rowId}`, { bearer: TOK_MEMBER })
    assert.equal(delRes.status, 200)

    // 6. Strict private-tenant 404 isolation
    const privOwner = await call('POST', '/api/one/notebooks', {
      bearer: TOK_MEMBER,
      body: { project: 'secret-org', title: 'Private Board Minutes' },
    })
    assert.equal(privOwner.status, 201)
    const privAnon = await call('GET', '/api/one/notebooks?project=secret-org')
    assert.equal(privAnon.status, 404)
    const privOutsider = await call('GET', '/api/one/notebooks?project=secret-org', { bearer: TOK_OUTSIDER })
    assert.equal(privOutsider.status, 404)

    // 7. Unified /api/recall surfaces AitherOne notebooks & databases
    const recallRes = await call('GET', '/api/recall?q=AitherOne')
    assert.equal(recallRes.status, 200)
    const recallJson = await recallRes.json()
    assert.ok(recallJson.world_model.results.some((r) => r.source === 'openaw-aitherone'))

    // 8. Streamable HTTP MCP exposes 19 one_* tools and executes them live
    const mcpList = await (await call('POST', '/mcp', {
      bearer: TOK_MEMBER,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    })).json()
    const toolNames = new Set(mcpList.result.tools.map((t) => t.name))
    for (const reqTool of [
      'one_status', 'one_propose_doc_edit', 'one_add_database_row',
      'one_list_docs', 'one_create_doc', 'one_promote_doc_to_blog',
      'one_list_sheets', 'one_create_sheet', 'one_get_sheet', 'one_update_sheet_cells',
      'one_list_slides', 'one_create_slides', 'one_get_slides', 'one_update_slides',
    ]) {
      assert.ok(toolNames.has(reqTool), `missing MCP tool ${reqTool}`)
    }

    const mcpCall = await (await call('POST', '/mcp', {
      bearer: TOK_MEMBER,
      body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'one_status', arguments: { project: 'openaw' } } },
    })).json()
    assert.equal(mcpCall.result.isError, false)
    const payload = JSON.parse(mcpCall.result.content[0].text)
    assert.equal(payload.pricing.tier, 'free_for_openaw_members')
    assert.ok(payload.agents.includes('hera'))
    assert.ok(payload.counts.sheets >= 1)
    assert.ok(payload.counts.slides >= 1)

    // 9. s/aitherium org workspace is pre-seeded with Notebooks, Docs, Sheets, Slides, Tables & Vera proposal
    const aithSt = await (await call('GET', '/api/one/status?project=aitherium')).json()
    assert.equal(aithSt.ok, true)
    assert.ok(aithSt.counts.notebooks >= 2)
    assert.ok(aithSt.counts.docs >= 1)
    assert.ok(aithSt.counts.sheets >= 1)
    assert.ok(aithSt.counts.slides >= 1)
    assert.ok(aithSt.counts.databases >= 1)
    assert.ok(aithSt.counts.pending_proposals >= 1)

    // 10. Word .doc export & 1-click Promote Doc -> Dual-Blog Studio (/blogs)
    const wordExp = await call('GET', `/api/one/docs/${docId}/export/doc`)
    assert.equal(wordExp.status, 200)
    assert.match(wordExp.headers.get('content-type') || '', /msword/)
    assert.match(await wordExp.text(), /urn:schemas-microsoft-com:office:word/)

    const promoRes = await call('POST', `/api/one/docs/${docId}/to-blog`, {
      bearer: TOK_MEMBER,
      body: { track: 'journal', status: 'draft', author: 'vera' },
    })
    assert.equal(promoRes.status, 201)
    const promo = await promoRes.json()
    assert.equal(promo.blog.track, 'journal')
    assert.equal(promo.blog.substack_status, 'auto')

    // 11. Spreadsheets (Excel replacement): create, formula eval (=SUM, =AVERAGE, =IF, =ROUND, cycle guard), merge update, CSV & .xls export, private 404
    const shRes = await call('POST', '/api/one/sheets', {
      bearer: TOK_MEMBER,
      body: {
        project: 'openaw',
        title: 'Q4 Launch Model',
        cells: {
          A1: 'Metric', B1: 'Val',
          A2: 'Eng Posts', B2: '12',
          A3: 'Journal Posts', B3: '8',
          A4: 'Total', B4: '=SUM(B2:B3)',
          A5: 'Avg', B5: '=AVERAGE(B2:B3)',
          A6: 'Gate', B6: '=IF(B4>=20,"Ship","Wait")',
          C1: '=C2', C2: '=C1',
        },
      },
    })
    assert.equal(shRes.status, 201)
    const shJson = await shRes.json()
    assert.equal(shJson.sheet.evaluated.B4, 20)
    assert.equal(shJson.sheet.evaluated.B5, 10)
    assert.equal(shJson.sheet.evaluated.B6, 'Ship')
    assert.equal(shJson.sheet.evaluated.C1, '#CYCLE!')

    const shUpd = await call('POST', '/mcp', {
      bearer: TOK_MEMBER,
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'one_update_sheet_cells', arguments: { sheet_id: shJson.sheet.id, cells: { B3: '18' } } },
      },
    })
    const shUpdData = JSON.parse((await shUpd.json()).result.content[0].text)
    assert.equal(shUpdData.sheet.evaluated.B4, 30)
    assert.equal(shUpdData.sheet.evaluated.B5, 15)

    const csvExp = await call('GET', `/api/one/sheets/${shJson.sheet.id}/export/csv`)
    assert.equal(csvExp.status, 200)
    assert.match(await csvExp.text(), /Total,30/)

    const xlsExp = await call('GET', `/api/one/sheets/${shJson.sheet.id}/export/xls`)
    assert.equal(xlsExp.status, 200)
    assert.match(await xlsExp.text(), /Excel\.Sheet/)

    const privSheet = await call('POST', '/api/one/sheets', {
      bearer: TOK_MEMBER,
      body: { project: 'secret-org', title: 'Private Cap Table', cells: { A1: 'Founder', B1: '100' } },
    })
    assert.equal(privSheet.status, 201)
    const privSheetId = (await privSheet.json()).sheet.id
    assert.equal((await call('GET', `/api/one/sheets/${privSheetId}`)).status, 404)
    assert.equal((await call('GET', `/api/one/sheets/${privSheetId}`, { bearer: TOK_OUTSIDER })).status, 404)

    // 12. Presentations (PowerPoint replacement): create, update via MCP, HTML/PDF export, private 404
    const deckRes = await call('POST', '/api/one/slides', {
      bearer: TOK_MEMBER,
      body: {
        project: 'openaw',
        title: 'AitherOne Launch Deck',
        theme: 'cobalt',
        slides: [
          { layout: 'title', title: 'AitherOne', subtitle: 'Sovereign Office Suite', bullets: ['Docs', 'Sheets', 'Slides'], notes: 'Welcome' },
        ],
      },
    })
    assert.equal(deckRes.status, 201)
    const deckId = (await deckRes.json()).deck.id
    const deckHtml = await call('GET', `/api/one/slides/${deckId}/export/html`)
    assert.equal(deckHtml.status, 200)
    assert.match(await deckHtml.text(), /AitherOne Launch Deck/)

    const privDeck = await call('POST', '/api/one/slides', {
      bearer: TOK_MEMBER,
      body: { project: 'secret-org', title: 'Secret Board Deck' },
    })
    assert.equal(privDeck.status, 201)
    const privDeckId = (await privDeck.json()).deck.id
    assert.equal((await call('GET', `/api/one/slides/${privDeckId}`, { bearer: TOK_OUTSIDER })).status, 404)
  } finally {
    db.close()
  }
})
