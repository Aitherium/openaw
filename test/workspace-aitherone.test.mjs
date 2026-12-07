// node --test cloudflare/openaw-app/test/workspace-aitherone.test.mjs
// Real-SQLite D1 tests for AitherOne on openAW:
// free-for-openAW-members status, notebooks, unified workspace_docs + revisions,
// comments, agent tracked-change proposals (accept -> atomic revision bump),
// structured databases + rows, private tenant 404 isolation, /api/recall, and /mcp tools.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import test from 'node:test'
import worker from '../src/worker.js'
import { evaluateSheetCells, zipRead } from '../src/workspace-aitherone.js'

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

// Helper: build a real Deflate-compressed (method=8) ZIP in Node to verify DecompressionStream('deflate-raw')
function makeDeflatedZip(entries) {
  const crcTbl = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    crcTbl[i] = c >>> 0
  }
  const crc32 = (u8) => {
    let c = 0xffffffff
    for (let i = 0; i < u8.length; i++) c = crcTbl[(c ^ u8[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const parts = []
  const cd = []
  let offset = 0
  for (const { name, data } of entries) {
    const nb = Buffer.from(name, 'utf8')
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8')
    const comp = deflateRawSync(raw)
    const crc = crc32(raw)
    const lfh = Buffer.alloc(30 + nb.length)
    lfh.writeUInt32LE(0x04034b50, 0)
    lfh.writeUInt16LE(20, 4)
    lfh.writeUInt16LE(0x0800, 6)
    lfh.writeUInt16LE(8, 8) // Deflate!
    lfh.writeUInt32LE(crc, 14)
    lfh.writeUInt32LE(comp.length, 18)
    lfh.writeUInt32LE(raw.length, 22)
    lfh.writeUInt16LE(nb.length, 26)
    nb.copy(lfh, 30)
    parts.push(lfh, comp)

    const cdh = Buffer.alloc(46 + nb.length)
    cdh.writeUInt32LE(0x02014b50, 0)
    cdh.writeUInt16LE(20, 4)
    cdh.writeUInt16LE(20, 6)
    cdh.writeUInt16LE(0x0800, 8)
    cdh.writeUInt16LE(8, 10)
    cdh.writeUInt32LE(crc, 16)
    cdh.writeUInt32LE(comp.length, 20)
    cdh.writeUInt32LE(raw.length, 24)
    cdh.writeUInt16LE(nb.length, 28)
    cdh.writeUInt32LE(offset, 42)
    nb.copy(cdh, 46)
    cd.push(cdh)
    offset += lfh.length + comp.length
  }
  const cdBuf = Buffer.concat(cd)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(cd.length, 8)
  eocd.writeUInt16LE(cd.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...parts, cdBuf, eocd]))
}

test('AitherOne Sheets: expanded 30-function deterministic formula engine (zero eval)', () => {
  const evaluated = evaluateSheetCells({
    A1: 'Item', B1: 'Category', C1: 'Cost', D1: 'Active',
    A2: 'RTX 5090', B2: 'Hardware', C2: '3400', D2: 'TRUE',
    A3: 'DGX Spark', B3: 'Hardware', C3: '4000', D3: 'TRUE',
    A4: 'Cloud D1', B4: 'Cloud', C4: '300', D4: 'TRUE',
    A5: 'Workshops', B5: 'Program', C5: '1200', D5: 'FALSE',
    A6: 'Audit', B6: 'Compliance', C6: '2400', D6: 'TRUE',
    // Aggregations + conditional ranges
    E1: '=SUMIF(B2:B6,"Hardware",C2:C6)',
    E2: '=COUNTIF(B2:B6,"Hardware")',
    E3: '=COUNTIF(C2:C6,">=2000")',
    E4: '=MEDIAN(C2:C6)',
    E5: '=COUNTA(A2:A6)',
    E6: '=PRODUCT(2,3,4)',
    E7: '=POWER(2,8)',
    E8: '=SQRT(144)',
    // Lookup + Index/Match + IFERROR
    F1: '=VLOOKUP("Cloud D1",A2:C6,3,FALSE)',
    F2: '=IFERROR(VLOOKUP("Missing",A2:C6,3,FALSE),"Fallback")',
    F3: '=MATCH("Workshops",A2:A6,0)',
    F4: '=INDEX(C2:C6,MATCH("Audit",A2:A6,0))',
    F5: '=IFERROR(10/0,"SafeDiv")',
    F6: '=10/0',
    // Logical + Text + Date
    G1: '=AND(C2>3000,C3>3000)',
    G2: '=OR(C4>500,C6>2000)',
    G3: '=NOT(FALSE)',
    G4: '=CONCAT(UPPER(LEFT(A2,3)),"-",LOWER(RIGHT(B2,4)),"-",LEN(TRIM("  hello   world  ")))',
    G5: '=TODAY()',
    G6: '=IF(AND(E1>7000,E2=2),"OK","NO")',
  })

  assert.equal(evaluated.E1, 7400)
  assert.equal(evaluated.E2, 2)
  assert.equal(evaluated.E3, 3)
  assert.equal(evaluated.E4, 2400)
  assert.equal(evaluated.E5, 5)
  assert.equal(evaluated.E6, 24)
  assert.equal(evaluated.E7, 256)
  assert.equal(evaluated.E8, 12)
  assert.equal(evaluated.F1, 300)
  assert.equal(evaluated.F2, 'Fallback')
  assert.equal(evaluated.F3, 4)
  assert.equal(evaluated.F4, 2400)
  assert.equal(evaluated.F5, 'SafeDiv')
  assert.equal(evaluated.F6, '#DIV/0!')
  assert.equal(evaluated.G1, true)
  assert.equal(evaluated.G2, true)
  assert.equal(evaluated.G3, true)
  assert.equal(evaluated.G4, 'RTX-ware-11')
  assert.match(String(evaluated.G5), /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(evaluated.G6, 'OK')
})

test('AitherOne Office Parity: /api/one/media, multi-tab sheets, .docx/.xlsx/.pptx export & round-trip import', async () => {
  const db = makeSqliteD1()
  try {
    await seedDb(db)
    const env = {
      DB: db,
      APP_ORIGIN: ORIGIN,
      ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
    }
    const call = (method, path, { bearer, body, rawBody, contentType } = {}) => {
      const headers = new Headers()
      if (bearer) headers.set('authorization', `Bearer ${bearer}`)
      if (contentType) headers.set('content-type', contentType)
      else if (body !== undefined) headers.set('content-type', 'application/json')
      const reqBody = rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined
      return worker.fetch(new Request(ORIGIN + path, { method, headers, body: reqBody }), env, CTX)
    }

    // ── 1. /api/one/media upload, immutable fetch, private isolation, bad-MIME & oversize rejection ──
    const png1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    )
    const medRes = await call('POST', '/api/one/media?project=openaw&filename=pixel.png', {
      bearer: TOK_MEMBER,
      rawBody: png1x1,
      contentType: 'image/png',
    })
    assert.equal(medRes.status, 201)
    const medJson = await medRes.json()
    assert.equal(medJson.ok, true)
    assert.equal(medJson.media.content_type, 'image/png')
    assert.equal(medJson.media.byte_size, png1x1.length)
    assert.match(medJson.media.url, /^\/api\/one\/media\/med_/)

    const medFetch = await call('GET', medJson.media.url)
    assert.equal(medFetch.status, 200)
    assert.equal(medFetch.headers.get('content-type'), 'image/png')
    assert.match(medFetch.headers.get('cache-control') || '', /immutable/)
    assert.equal(medFetch.headers.get('x-content-type-options'), 'nosniff')
    const fetchedBytes = Buffer.from(await medFetch.arrayBuffer())
    assert.deepEqual(fetchedBytes, png1x1)

    // Private tenant media 404 isolation
    const privMed = await call('POST', '/api/one/media?project=secret-org&filename=secret.png', {
      bearer: TOK_MEMBER,
      rawBody: png1x1,
      contentType: 'image/png',
    })
    assert.equal(privMed.status, 201)
    const privMedUrl = (await privMed.json()).media.url
    assert.equal((await call('GET', privMedUrl)).status, 404)
    assert.equal((await call('GET', privMedUrl, { bearer: TOK_OUTSIDER })).status, 404)
    assert.equal((await call('GET', privMedUrl, { bearer: TOK_MEMBER })).status, 200)

    // Bad MIME rejection (SVG / HTML) and HTML polyglot disguised as PNG
    const badSvg = await call('POST', '/api/one/media?project=openaw', {
      bearer: TOK_MEMBER,
      rawBody: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      contentType: 'image/svg+xml',
    })
    assert.equal(badSvg.status, 415)

    const badPolyglot = await call('POST', '/api/one/media?project=openaw', {
      bearer: TOK_MEMBER,
      rawBody: Buffer.from('<html><script>alert(1)</script></html>'),
      contentType: 'image/png',
    })
    assert.equal(badPolyglot.status, 415)

    // Oversize rejection (> 750 KB)
    const hugePng = Buffer.alloc(751 * 1024, 0x42)
    const overRes = await call('POST', '/api/one/media?project=openaw', {
      bearer: TOK_MEMBER,
      rawBody: hugePng,
      contentType: 'image/png',
    })
    assert.equal(overRes.status, 413)

    // ── 2. Native .docx export (PK\x03\x04 + word/document.xml) & round-trip import (Stored + Deflate) ──
    const docCreate = await call('POST', '/api/one/docs', {
      bearer: TOK_MEMBER,
      body: {
        project: 'openaw',
        title: 'Sovereign Office Spec',
        content_md: [
          '# Sovereign Office Spec',
          '',
          'This document validates **bold**, *italic*, and `inline code`.',
          '',
          '## Key Features',
          '- Native OOXML Word export',
          '- [x] Round-trip .docx import',
          '',
          '> Built strictly to the Aitherium Obsidian standard.',
          '',
          '| App | Format |',
          '| --- | --- |',
          '| Docs | .docx |',
          '| Sheets | .xlsx |',
        ].join('\n'),
      },
    })
    assert.equal(docCreate.status, 201)
    const docId = (await docCreate.json()).doc.id

    // Verify revision content_md is included for side-by-side Diff Viewer
    const docDetail = await (await call('GET', `/api/one/docs/${docId}`)).json()
    assert.ok(docDetail.revisions.length >= 1)
    assert.match(docDetail.revisions[0].content_md, /Sovereign Office Spec/)

    const docxExp = await call('GET', `/api/one/docs/${docId}/export/docx`)
    assert.equal(docxExp.status, 200)
    assert.equal(
      docxExp.headers.get('content-type'),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
    const docxBytes = new Uint8Array(await docxExp.arrayBuffer())
    assert.equal(docxBytes[0], 0x50) // P
    assert.equal(docxBytes[1], 0x4b) // K
    assert.equal(docxBytes[2], 0x03)
    assert.equal(docxBytes[3], 0x04)

    const docxEntries = await zipRead(docxBytes)
    assert.ok(docxEntries.has('[Content_Types].xml'))
    assert.ok(docxEntries.has('_rels/.rels'))
    assert.ok(docxEntries.has('word/document.xml'))
    assert.ok(docxEntries.has('word/styles.xml'))

    // Validate all XML entries parse cleanly with Python stdlib zipfile + ElementTree
    const pyValidateZip = (u8) => {
      const out = execFileSync(
        'python3',
        [
          '-c',
          'import io, sys, zipfile, xml.etree.ElementTree as ET; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; [ET.fromstring(z.read(n)) for n in z.namelist() if n.endswith(".xml") or n.endswith(".rels")]; print("OK", len(z.namelist()))',
        ],
        { input: Buffer.from(u8) }
      ).toString('utf8')
      assert.match(out, /^OK \d+/)
    }
    pyValidateZip(docxBytes)

    // Round-trip import of exported (Stored) .docx
    const docxImp = await call('POST', '/api/one/docs/import/docx?project=openaw', {
      bearer: TOK_MEMBER,
      rawBody: docxBytes,
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    })
    assert.equal(docxImp.status, 201)
    const docxImpJson = await docxImp.json()
    assert.equal(docxImpJson.imported_from, 'docx')
    assert.equal(docxImpJson.doc.title, 'Sovereign Office Spec')
    assert.match(docxImpJson.doc.content_md, /# Sovereign Office Spec/)
    assert.match(docxImpJson.doc.content_md, /## Key Features/)
    assert.match(docxImpJson.doc.content_md, /- Native OOXML Word export/)
    assert.match(docxImpJson.doc.content_md, /\| Docs \| \.docx \|/)

    // Round-trip import of Deflate-compressed (method=8) .docx via DecompressionStream('deflate-raw')
    const deflatedDocx = makeDeflatedZip(
      [...docxEntries.entries()].map(([name, data]) => ({ name, data: Buffer.from(data) }))
    )
    const docxDefImp = await call('POST', '/api/one/docs/import/docx?project=openaw&title=Deflated%20Word%20Doc', {
      bearer: TOK_MEMBER,
      rawBody: deflatedDocx,
      contentType: 'application/octet-stream',
    })
    assert.equal(docxDefImp.status, 201)
    const docxDefJson = await docxDefImp.json()
    assert.equal(docxDefJson.doc.title, 'Deflated Word Doc')
    assert.match(docxDefJson.doc.content_md, /Aitherium Obsidian/)

    // ── 3. Multi-tab Sheets + backward compatibility + .xlsx export & round-trip import ──
    const mtRes = await call('POST', '/api/one/sheets', {
      bearer: TOK_MEMBER,
      body: {
        project: 'openaw',
        title: 'Multi-Tab Finance Workbook',
        tabs: [
          {
            id: 'tab_summary',
            name: 'Summary',
            rows: 12,
            cols: 6,
            cells: {
              A1: 'Category', B1: 'Amount',
              A2: 'Hardware', B2: '=SUMIF(Details!B2:B4,"Hardware",Details!C2:C4)',
              A3: 'Cloud', B3: '=SUMIF(Details!B2:B4,"Cloud",Details!C2:C4)',
              A4: 'Total', B4: '=SUM(B2:B3)',
              A5: 'Lookup', B5: '=VLOOKUP("Spark",Details!A2:C4,3,FALSE)',
              A6: 'SafeErr', B6: '=IFERROR(10/0,"Protected")',
            },
            styles: {
              A1: { bold: true, bg: 'muted' },
              B4: { bold: true, fmt: 'currency', align: 'right' },
            },
          },
          {
            id: 'tab_details',
            name: 'Details',
            rows: 10,
            cols: 5,
            cells: {
              A1: 'Item', B1: 'Group', C1: 'Cost',
              A2: 'RTX 5090', B2: 'Hardware', C2: '3400',
              A3: 'Spark', B3: 'Hardware', C3: '4000',
              A4: 'D1 Edge', B4: 'Cloud', C4: '300',
            },
            styles: {},
          },
        ],
      },
    })
    assert.equal(mtRes.status, 201)
    const mtSheet = (await mtRes.json()).sheet
    // Backward compatibility: top-level cells & evaluated mirror tab 0
    assert.equal(mtSheet.tab_count, 2)
    assert.equal(mtSheet.tabs.length, 2)
    assert.equal(mtSheet.evaluated.B2, 7400)
    assert.equal(mtSheet.evaluated.B3, 300)
    assert.equal(mtSheet.evaluated.B4, 7700)
    assert.equal(mtSheet.evaluated.B5, 4000)
    assert.equal(mtSheet.evaluated.B6, 'Protected')
    assert.equal(mtSheet.styles.B4.fmt, 'currency')

    // Legacy single-tab sheet (no tabs field) still works identically & synthesizes 1 tab
    const legacySh = await call('POST', '/api/one/sheets', {
      bearer: TOK_MEMBER,
      body: { project: 'openaw', title: 'Legacy Flat Sheet', cells: { A1: '10', A2: '20', A3: '=MEDIAN(A1:A2)' } },
    })
    assert.equal(legacySh.status, 201)
    const legacyJson = (await legacySh.json()).sheet
    assert.equal(legacyJson.evaluated.A3, 15)
    assert.equal(legacyJson.tabs.length, 1)

    // Export multi-tab .xlsx -> check PK\x03\x04, xl/workbook.xml, sheet1 & sheet2, sharedStrings, formulas
    const xlsxExp = await call('GET', `/api/one/sheets/${mtSheet.id}/export/xlsx`)
    assert.equal(xlsxExp.status, 200)
    assert.equal(
      xlsxExp.headers.get('content-type'),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    const xlsxBytes = new Uint8Array(await xlsxExp.arrayBuffer())
    assert.equal(xlsxBytes[0], 0x50)
    assert.equal(xlsxBytes[1], 0x4b)
    assert.equal(xlsxBytes[2], 0x03)
    assert.equal(xlsxBytes[3], 0x04)

    const xlsxEntries = await zipRead(xlsxBytes)
    assert.ok(xlsxEntries.has('xl/workbook.xml'))
    assert.ok(xlsxEntries.has('xl/sharedStrings.xml'))
    assert.ok(xlsxEntries.has('xl/worksheets/sheet1.xml'))
    assert.ok(xlsxEntries.has('xl/worksheets/sheet2.xml'))
    const sheet1Xml = new TextDecoder().decode(xlsxEntries.get('xl/worksheets/sheet1.xml'))
    assert.match(sheet1Xml, /<f>SUM\(B2:B3\)<\/f><v>7700<\/v>/)
    pyValidateZip(xlsxBytes)

    // Round-trip import of Deflate-compressed .xlsx preserves tabs AND formulas!
    const deflatedXlsx = makeDeflatedZip(
      [...xlsxEntries.entries()].map(([name, data]) => ({ name, data: Buffer.from(data) }))
    )
    const xlsxImp = await call('POST', '/api/one/sheets/import/xlsx?project=openaw&title=Imported%20Finance', {
      bearer: TOK_MEMBER,
      rawBody: deflatedXlsx,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    assert.equal(xlsxImp.status, 201)
    const xlsxImpJson = await xlsxImp.json()
    assert.equal(xlsxImpJson.imported_from, 'xlsx')
    assert.equal(xlsxImpJson.tab_count, 2)
    assert.equal(xlsxImpJson.sheet.tabs[0].name, 'Summary')
    assert.equal(xlsxImpJson.sheet.tabs[1].name, 'Details')
    assert.equal(xlsxImpJson.sheet.cells.B4, '=SUM(B2:B3)')
    assert.equal(xlsxImpJson.sheet.evaluated.B4, 7700)
    assert.equal(xlsxImpJson.sheet.evaluated.B5, 4000)

    // ── 4. Slides 6 layouts + media embedding + Native .pptx export (PK\x03\x04 + ppt/presentation.xml + slide1.xml) ──
    const deckRes = await call('POST', '/api/one/slides', {
      bearer: TOK_MEMBER,
      body: {
        project: 'openaw',
        title: 'AitherOne 6-Layout Deck',
        theme: 'obsidian',
        slides: [
          { layout: 'title', title: 'AitherOne Suite', subtitle: 'Native Office Parity', bullets: ['Obsidian Edition'], notes: 'Welcome remarks' },
          { layout: 'bullets', title: 'Core Pillars', bullets: ['Docs', 'Sheets', 'Slides'], notes: 'Walk through apps' },
          { layout: 'two-column', title: 'Cloud vs Local', bullets: ['Cloudflare D1 Edge', 'Local SQLite :8224'], notes: '' },
          { layout: 'metrics', title: 'Benchmarks', bullets: ['30 | Formulas', '0 | External Deps', '100% | Offline Ready'], notes: '' },
          { layout: 'image-right', title: 'Media Pipeline', bullets: ['Immutable D1 Media', 'Embedded in .pptx'], image_url: medJson.media.url, notes: '' },
          { layout: 'code', title: 'Zero-Eval Formula AST', code: 'const out = evaluateSheetCells({ A1: "=SUM(1,2,3)" });', notes: 'Show parser' },
        ],
      },
    })
    assert.equal(deckRes.status, 201)
    const deckObj = (await deckRes.json()).deck
    assert.equal(deckObj.slides.length, 6)
    assert.equal(deckObj.slides[4].image_url, medJson.media.url)

    const pptxExp = await call('GET', `/api/one/slides/${deckObj.id}/export/pptx`)
    assert.equal(pptxExp.status, 200)
    assert.equal(
      pptxExp.headers.get('content-type'),
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    )
    const pptxBytes = new Uint8Array(await pptxExp.arrayBuffer())
    assert.equal(pptxBytes[0], 0x50)
    assert.equal(pptxBytes[1], 0x4b)
    assert.equal(pptxBytes[2], 0x03)
    assert.equal(pptxBytes[3], 0x04)

    const pptxEntries = await zipRead(pptxBytes)
    assert.ok(pptxEntries.has('ppt/presentation.xml'))
    assert.ok(pptxEntries.has('ppt/slides/slide1.xml'))
    assert.ok(pptxEntries.has('ppt/slides/slide6.xml'))
    assert.ok(pptxEntries.has('ppt/slideLayouts/slideLayout1.xml'))
    assert.ok(pptxEntries.has('ppt/slideMasters/slideMaster1.xml'))
    assert.ok(pptxEntries.has('ppt/notesSlides/notesSlide1.xml'))
    assert.ok(pptxEntries.has('ppt/media/image1.png'))
    pyValidateZip(pptxBytes)
  } finally {
    db.close()
  }
})
