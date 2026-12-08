// node --test test/linkedin-import.test.mjs
// Verifies LinkedIn Save-to-PDF (.pdf), Data Export (.zip), CSV, and multipart
// uploads against src/linkedin-import.js and the real-SQLite openAW Worker.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
import { deflateRawSync, deflateSync } from 'node:zlib'
import { canonicalLinkedInUrl, extractPdfText, extractZipCsvs, parseLinkedInFile } from '../src/linkedin-import.js'
import worker from '../src/worker.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'

function buildCrc32Table() {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    t[i] = c >>> 0
  }
  return t
}
const CRC_TABLE = buildCrc32Table()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function makeZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0
  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf8')
    const rawBuf = Buffer.from(content, 'utf8')
    const compBuf = deflateRawSync(rawBuf)
    const crc = crc32(rawBuf)

    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt16LE(0, 6)
    lh.writeUInt16LE(8, 8) // DEFLATE
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(compBuf.length, 18)
    lh.writeUInt32LE(rawBuf.length, 22)
    lh.writeUInt16LE(nameBuf.length, 26)
    lh.writeUInt16LE(0, 28)
    localParts.push(lh, nameBuf, compBuf)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0, 8)
    cd.writeUInt16LE(8, 10)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(compBuf.length, 20)
    cd.writeUInt32LE(rawBuf.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt32LE(offset, 42)
    centralParts.push(cd, nameBuf)

    offset += lh.length + nameBuf.length + compBuf.length
  }
  const cdBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(Object.keys(entries).length, 8)
  eocd.writeUInt16LE(Object.keys(entries).length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]))
}

// Build a real FlateDecode + Type0 /ToUnicode CMap PDF mimicking LinkedIn's Apache FOP Save-to-PDF.
function makeLinkedInType0Pdf(lines) {
  const uniqueChars = [...new Set(lines.join(''))]
  const charToCid = new Map()
  const bfcharLines = []
  let cid = 0x0010
  for (const ch of uniqueChars) {
    const srcHex = cid.toString(16).toUpperCase().padStart(4, '0')
    const dstHex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')
    charToCid.set(ch, srcHex)
    bfcharLines.push(`<${srcHex}> <${dstHex}>`)
    cid++
  }
  const cmapText = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin begincmap',
    `${bfcharLines.length} beginbfchar`,
    ...bfcharLines,
    'endbfchar',
    'endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n')
  const cmapComp = deflateSync(Buffer.from(cmapText, 'latin1'))

  const contentLines = ['BT', '/F1 12 Tf', '72 720 Td']
  for (let i = 0; i < lines.length; i++) {
    const hex = [...lines[i]].map((c) => charToCid.get(c)).join('')
    if (i > 0) contentLines.push('0 -16 Td')
    contentLines.push(`[<${hex}>] TJ`)
  }
  contentLines.push('ET')
  const contentComp = deflateSync(Buffer.from(contentLines.join('\n'), 'latin1'))

  const parts = [Buffer.from('%PDF-1.4\n', 'latin1')]
  const addObj = (num, dict, stream) => {
    parts.push(Buffer.from(`${num} 0 obj\n${dict}\n`, 'latin1'))
    if (stream) {
      parts.push(Buffer.from('stream\n', 'latin1'))
      parts.push(stream)
      parts.push(Buffer.from('\nendstream\n', 'latin1'))
    }
    parts.push(Buffer.from('endobj\n', 'latin1'))
  }
  addObj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  addObj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  addObj(3, '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>')
  addObj(4, '<< /Type /Font /Subtype /Type0 /BaseFont /LinkedInSans /ToUnicode 5 0 R >>')
  addObj(5, `<< /Length ${cmapComp.length} /Filter /FlateDecode >>`, cmapComp)
  addObj(6, `<< /Length ${contentComp.length} /Filter /FlateDecode >>`, contentComp)
  parts.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'))
  return new Uint8Array(Buffer.concat(parts))
}

function makeEncryptedPdf() {
  return new Uint8Array(Buffer.from('%PDF-1.6\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt 2 0 R >>\n%%EOF\n', 'latin1'))
}

// Minimal real-SQLite D1 adapter matching worker-projects.test.mjs
function createSqliteD1() {
  const py = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
conn.executescript("""
CREATE TABLE users (id TEXT PRIMARY KEY, github_id INTEGER UNIQUE, login TEXT UNIQUE NOT NULL, name TEXT, avatar_url TEXT, gh_created_at TEXT, age_attested_at TEXT, tos_accepted_at TEXT, banned_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE api_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL DEFAULT 'read', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), last_used_at TEXT, expires_at TEXT, revoked_at TEXT);
CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor_id TEXT, project_id TEXT, action TEXT NOT NULL, target TEXT, detail TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE rate_limits (key TEXT NOT NULL, bucket INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (key, bucket));
""")
for line in sys.stdin:
  req = json.loads(line)
  try:
    cur = conn.execute(req["sql"], req.get("params", []))
    if req["mode"] == "first":
      r = cur.fetchone()
      res = dict(r) if r else None
    elif req["mode"] == "all":
      res = {"results": [dict(r) for r in cur.fetchall()]}
    else:
      conn.commit()
      res = {"meta": {"changes": cur.rowcount}}
    sys.stdout.write(json.dumps({"ok": True, "res": res}) + "\\n")
  except Exception as e:
    sys.stdout.write(json.dumps({"ok": False, "err": str(e)}) + "\\n")
  sys.stdout.flush()
`
  const proc = spawn('python3', ['-c', py], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buf = ''
  const pending = []
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk) => {
    buf += chunk
    let idx
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const p = pending.shift()
      if (!p) continue
      const msg = JSON.parse(line)
      if (msg.ok) p.resolve(msg.res)
      else p.reject(new Error(msg.err))
    }
  })
  const exec = (mode, sql, params) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject })
    proc.stdin.write(JSON.stringify({ mode, sql, params }) + '\n')
  })
  return {
    close: () => { try { proc.stdin.end(); proc.kill() } catch {} },
    prepare(sql) {
      let params = []
      const stmt = {
        bind(...p) { params = p; return stmt },
        first: () => exec('first', sql, params),
        all: () => exec('all', sql, params),
        run: () => exec('run', sql, params),
      }
      return stmt
    },
  }
}

const shaHex = (s) => createHash('sha256').update(s).digest('hex')

test('canonicalLinkedInUrl extracts and normalizes profile URLs', () => {
  assert.equal(canonicalLinkedInUrl('www.linkedin.com/in/david-parkhurst'), 'https://www.linkedin.com/in/david-parkhurst')
  assert.equal(canonicalLinkedInUrl('Check out https://linkedin.com/in/alice_dev/ right now.'), 'https://linkedin.com/in/alice_dev')
  assert.equal(canonicalLinkedInUrl('in/bob-builder'), 'https://www.linkedin.com/in/bob-builder')
  assert.equal(canonicalLinkedInUrl('https://example.com/nope'), '')
})

test('extractPdfText decodes FlateDecode + Type0 /ToUnicode CMap LinkedIn PDF and rejects encrypted PDFs', async () => {
  const pdf = makeLinkedInType0Pdf([
    'David Parkhurst',
    'Principal Systems Architect & Open-Source Founder',
    'Seattle, Washington, United States',
    'Contact',
    'www.linkedin.com/in/david-parkhurst',
    '(LinkedIn)',
    'Top Skills',
    'Rust',
    'Distributed Systems',
    'Product Management',
    'Languages',
    'English (Native or Bilingual)',
    'Summary',
    'Building sovereign local-first AI agents and zero-trust infrastructure.',
    'Page 1 of 1',
  ])
  const out = await extractPdfText(pdf)
  assert.equal(out.encrypted, false)
  assert.match(out.text, /David Parkhurst/)
  assert.match(out.text, /Principal Systems Architect/)
  assert.match(out.text, /www\.linkedin\.com\/in\/david-parkhurst/)
  assert.match(out.text, /Distributed Systems/)

  const enc = await extractPdfText(makeEncryptedPdf())
  assert.equal(enc.encrypted, true)
  const res = await parseLinkedInFile({ filename: 'locked.pdf', bytes: makeEncryptedPdf() })
  assert.equal(res.ok, false)
  assert.match(res.error, /encrypted/i)
})

test('extractZipCsvs reads Profile/Skills/Positions/Languages CSVs from DEFLATE ZIP', async () => {
  const zipBytes = makeZip({
    'Basic_LinkedInDataExport/Profile.csv': 'First Name,Last Name,Headline,Summary,Geo Location\nAda,Lovelace,Principal Distributed Systems Engineer,Building open sovereign compute,London United Kingdom\n',
    'Basic_LinkedInDataExport/Skills.csv': 'Name\nRust\nKubernetes\nTechnical Writing\n',
    'Basic_LinkedInDataExport/Positions.csv': 'Company Name,Title,Description\nAitherium,Staff Engineer,Designed OIDC and Cloudflare Workers edge\n',
    'Basic_LinkedInDataExport/Languages.csv': 'Name,Proficiency\nEnglish,NATIVE_OR_BILINGUAL\nFrench,PROFESSIONAL_WORKING\n',
  })
  const entries = await extractZipCsvs(zipBytes)
  assert.ok(entries.has('profile.csv'))
  assert.ok(entries.has('skills.csv'))
  assert.ok(entries.has('positions.csv'))
  assert.ok(entries.has('languages.csv'))
})

test('Worker POST /api/me/profile/import-linkedin supports multipart PDF, multipart ZIP, base64 PDF, encrypted 400, and non-destructive merge', async () => {
  const db = createSqliteD1()
  after(() => db.close())
  const now = new Date(Date.now() + 3600_000).toISOString()
  await db.prepare('INSERT INTO users (id, login, name, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?)')
    .bind('u_li', 'li_user', 'LI User', now, now).run()
  await db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?,?,?)')
    .bind(shaHex('s_li'), 'u_li', now).run()

  const env = { APP_ORIGIN: ORIGIN, DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
  const send = (path, init = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: {
      origin: ORIGIN,
      cookie: '__Host-oaw_s=s_li',
      'x-openaw-csrf': '1',
      ...(init.headers || {}),
    },
  }), env)

  // 1. Multipart LinkedIn Save-to-PDF upload
  const pdfBytes = makeLinkedInType0Pdf([
    'David Parkhurst',
    'Founder & Distributed Systems Architect',
    'Seattle, Washington, United States',
    'Contact',
    'www.linkedin.com/in/david-parkhurst',
    '(LinkedIn)',
    'Top Skills',
    'Rust',
    'TypeScript',
    'Product Management',
    'Languages',
    'English (Native)',
    'Summary',
    'Building sovereign AI infrastructure and open-source developer tools.',
    'Page 1 of 1',
  ])
  const fdPdf = new FormData()
  fdPdf.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'Profile.pdf')
  const rPdf = await send('/api/me/profile/import-linkedin', { method: 'POST', body: fdPdf })
  assert.equal(rPdf.status, 200, await rPdf.clone().text())
  const bPdf = await rPdf.json()
  assert.equal(bPdf.source, 'linkedin_pdf')
  assert.equal(bPdf.profile.headline, 'Founder & Distributed Systems Architect')
  assert.match(bPdf.profile.bio, /sovereign AI infrastructure/i)
  assert.equal(bPdf.profile.location, 'Seattle, Washington, United States')
  assert.equal(bPdf.profile.linkedin_url, 'https://www.linkedin.com/in/david-parkhurst')
  assert.ok(bPdf.profile.skills.includes('Rust'))
  assert.ok(bPdf.profile.skills.includes('TypeScript'))
  assert.ok(bPdf.profile.non_tech_skills.includes('Product Management'))
  assert.ok(bPdf.profile.languages.includes('English'))

  // 2. Non-destructive ZIP merge: keeps existing headline/bio, merges new skills/languages
  const zipBytes = makeZip({
    'Profile.csv': 'First Name,Last Name,Headline,Summary,Geo Location\nDavid,P,New Headline Ignored Unless Overwrite,New Bio Ignored,Austin TX\n',
    'Skills.csv': 'Name\nKubernetes\nCommunity Management\n',
    'Languages.csv': 'Name\nSpanish\n',
  })
  const fdZip = new FormData()
  fdZip.append('file', new Blob([zipBytes], { type: 'application/zip' }), 'LinkedInDataExport.zip')
  const rZip = await send('/api/me/profile/import-linkedin', { method: 'POST', body: fdZip })
  assert.equal(rZip.status, 200, await rZip.clone().text())
  const bZip = await rZip.json()
  assert.equal(bZip.source, 'linkedin_zip')
  assert.equal(bZip.profile.headline, 'Founder & Distributed Systems Architect') // preserved!
  assert.ok(bZip.profile.skills.includes('Rust'))
  assert.ok(bZip.profile.skills.includes('Kubernetes'))
  assert.ok(bZip.profile.non_tech_skills.includes('Community Management'))
  assert.ok(bZip.profile.languages.includes('Spanish'))

  // 3. Overwrite=true via multipart ZIP replaces headline & location
  const fdOver = new FormData()
  fdOver.append('file', new Blob([zipBytes], { type: 'application/zip' }), 'LinkedInDataExport.zip')
  fdOver.append('overwrite', 'true')
  const rOver = await send('/api/me/profile/import-linkedin', { method: 'POST', body: fdOver })
  assert.equal(rOver.status, 200)
  const bOver = await rOver.json()
  assert.equal(bOver.profile.headline, 'New Headline Ignored Unless Overwrite')
  assert.equal(bOver.profile.location, 'Austin TX')

  // 4. JSON file_base64 PDF upload works too
  const rB64 = await send('/api/me/profile/import-linkedin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      file_name: 'Profile.pdf',
      file_base64: Buffer.from(pdfBytes).toString('base64'),
      overwrite: true,
    }),
  })
  assert.equal(rB64.status, 200, await rB64.clone().text())
  const bB64 = await rB64.json()
  assert.equal(bB64.source, 'linkedin_pdf')
  assert.equal(bB64.profile.headline, 'Founder & Distributed Systems Architect')

  // 5. Encrypted PDF returns clean HTTP 400
  const fdEnc = new FormData()
  fdEnc.append('file', new Blob([makeEncryptedPdf()], { type: 'application/pdf' }), 'locked.pdf')
  const rEnc = await send('/api/me/profile/import-linkedin', { method: 'POST', body: fdEnc })
  assert.equal(rEnc.status, 400)
  const bEnc = await rEnc.json()
  assert.match(bEnc.error.message, /encrypted/i)
})
