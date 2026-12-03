// node --test cloudflare/openaw-app/test/worker-seo-cards.test.mjs
// Exercises /p/:slug and /p/:slug/t/:id/:slug SSR Aitherium Obsidian cards,
// GFM Markdown rendering, structured advisory KPI metadata cards, and XSS safety
// against REAL SQLite (same engine as Cloudflare D1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import test, { after } from 'node:test'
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
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  repo_full_name TEXT,
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public',
  join_policy TEXT NOT NULL DEFAULT 'open',
  discussion_policy TEXT NOT NULL DEFAULT 'members',
  verify_min_merged INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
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
  const exec = async (sql) => {
    const r = await send({ op: 'exec', sql })
    if (!r.ok) throw new Error(r.error)
  }
  const db = {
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
    exec,
    close() { proc.kill() },
  }
  return db
}

const db = createSqliteD1()
after(() => db.close())

const env = {
  DB: db,
  APP_ORIGIN: ORIGIN,
  SESSION_SECRET: 'test-session-secret-seo-cards',
}

const REAL_ADVISORY_BODY = [
  '**Advisory ID:** `AITH-ADV-2026-0124` | **Severity:** **CRITICAL** | **Status:** `published`',
  '**Published:** `2026-11-30T21:03:41.000000Z` | **Source:** AitherThreatFeed (STIX 2.1 / TAXII 2.1)',
  '**CVEs:** `CVE-2026-94567` | **MITRE ATT&CK:** `T1195`',
  '**Affected Surfaces:** `dmz_sensor`',
  '',
  '### Summary',
  'NukeViet CMS: Stored XSS via internal DTD entities in SVG uploads. Packages: composer:nukeviet/nukeviet.',
  '',
  '### <3h Autonomous Patch SLA (MET)',
  '| Stage | Target | Actual | Status | Notes |',
  '| :--- | :---: | ---: | :---: | :--- |',
  '| Detected on DMZ Sensor | T+0m | T+0m | met | High-signal trigger |',
  '| Rule Draft Synthesized | T+15m | T+15m | met | Automated rule synthesis |',
  '| Verified in awnix Sandbox | T+60m | T+55m | met | Replay verified |',
  '| Signed Advisory & Rulepack Published | T+180m | T+95m | met | Published via AitherThreatFeed |',
  '',
  '### Verified Mitigations & Rulepacks',
  '- **Sigma** `SIGMA-AITH-ADV-2026-0124` (DRL-1.1): Detection rule for AITH-ADV-2026-0124 on dmz_sensor (`sha256:d8c504099d699fa4...`)',
  '- **YARA** `YARA-AITH-ADV-2026-0124` (Apache-2.0): Payload signature for AITH-ADV-2026-0124 (`sha256:bf56d6d20a9f517e...`)',
  '',
  '### Indicators of Compromise (STIX 2.1)',
  '- `sha256` `9ee674ab365dbf616beb4ae3aa4f29b796acd2146f83b779a76415ac1bcf382e` - Captured exploit payload SHA-256',
  '',
  '```yaml',
  'title: AITH-ADV-2026-0124 SVG DTD Guard',
  'status: stable',
  '```',
  '',
  '> Replay verified inside isolated awnix sandbox.',
  '',
  '---',
  '',
  '**Canonical Advisory URL:** https://openaw.org/p/aitherium-security/advisories/AITH-ADV-2026-0124',
].join('\n')

const PLAIN_ADVISORY_BODY = [
  'Advisory ID: AITH-ADV-2026-0006 | Severity: HIGH | Status: published',
  'Published: 2026-12-01T10:00:00Z | Source: AitherThreatFeed',
  'CVEs: CVE-2026-136434, CVE-2026-136435 | MITRE ATT&CK: T1190, T1059',
  'Affected Surfaces: edge_gateway, dmz_sensor',
  '',
  '### Summary',
  'Remote boundary check bypass in request parser.',
  '',
  '1. Apply rulepack `AITH-RP-2026-0006`.',
  '2. Verify telemetry on [Security Hub](/p/aitherium-security).',
].join('\n')

const NORMAL_THREAD_BODY = [
  '## Architecture Overview',
  'Normal *editorial* update with **bold** text, ~~old~~, and `snake_case_var` plus plain dmz_sensor.',
  '',
  '1. First step',
  '2. Second step',
  '',
  '- [x] Ship Obsidian SSR cards',
  '- [ ] Celebrate',
  '',
  'See [openAW Docs](/p/openaw) and [GitHub](https://github.com/aitherium).',
].join('\n')

const XSS_BODY = [
  '### Security Probe',
  '<script>alert("xss1")</script>',
  '<img src=x onerror=alert("xss2")>',
  '<svg onload=alert("xss3")></svg>',
  '[evil js](javascript:alert(1))',
  '[evil entity](&#106;avascript:alert(1))',
  '[evil data](data:text/html,<script>alert(1)</script>)',
  '![bad img](javascript:alert(1))',
  '![http img](http://insecure.example/a.png)',
  '![good img](https://avatars.githubusercontent.com/u/1?v=4)',
  '[safe relative](/p/aitherium-security) and [safe https](https://openaw.org)',
].join('\n')

async function seedDatabase() {
  await db.exec(SCHEMA_SQL)
  await db.prepare(
    `INSERT INTO users (id, github_id, login, name) VALUES (?, ?, ?, ?)`
  ).bind('usr_1', 101, 'david', 'David').run()

  await db.prepare(
    `INSERT INTO projects (id, slug, name, description, repo_full_name, visibility, position)
     VALUES (?, ?, ?, ?, ?, 'public', 1)`
  ).bind(
    'prj_sec',
    'aitherium-security',
    'Aitherium Security',
    'Public hub for AitherCore Base Security Appliance (Layer 1+2, AI-optional), live awnix vs. common-host honeypot telemetry, and <3-hour verified advisories.',
    'aitherium/security'
  ).run()

  await db.prepare(
    `INSERT INTO projects (id, slug, name, description, is_hub, visibility, position)
     VALUES (?, ?, ?, ?, 1, 'public', 2)`
  ).bind('prj_hub', 'openaw', 'openAW', 'The hub for open-source projects.', ).run()

  await db.prepare(
    `INSERT INTO projects (id, slug, name, visibility, position)
     VALUES ('prj_priv', 'secret-space', 'Secret Space', 'private', 3)`
  ).run()

  await db.prepare(
    `INSERT INTO channels (id, project_id, key, name, type, topic, indexable, position)
     VALUES ('ch_sec_upd', 'prj_sec', 'updates', 'updates', 'updates', 'Verified advisories and <3h autonomous patch SLAs.', 1, 1)`
  ).run()

  await db.prepare(
    `INSERT INTO channels (id, project_id, key, name, type, topic, indexable, position)
     VALUES ('ch_hub_rfc', 'prj_hub', 'rfcs', 'RFCs', 'rfcs', 'Architecture proposals and specs.', 1, 1)`
  ).run()

  await db.prepare(
    `INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id, tags, reply_count, created_at, updated_at, last_activity_at)
     VALUES (?, 'ch_sec_upd', 'prj_sec', 'post', ?, ?, 'usr_1', '["Update"]', 1, '2026-12-01T23:21:30.083Z', '2026-12-01T23:21:30.083Z', '2026-12-01T23:21:30.083Z')`
  ).bind(
    'thr_adv_124',
    '[CRITICAL] AITH-ADV-2026-0124 - GHSA-cp55-wmv6-wxpp: NukeViet CMS: Stored XSS via internal DTD entities in SVG uploads',
    REAL_ADVISORY_BODY
  ).run()

  await db.prepare(
    `INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id, tags, reply_count, created_at, updated_at, last_activity_at)
     VALUES (?, 'ch_sec_upd', 'prj_sec', 'post', ?, ?, 'usr_1', '[]', 0, '2026-12-01T12:00:00.000Z', '2026-12-01T12:00:00.000Z', '2026-12-01T12:00:00.000Z')`
  ).bind(
    'thr_adv_006',
    '[HIGH] AITH-ADV-2026-0006 - CVE-2026-136434 (CVSS 9.8)',
    PLAIN_ADVISORY_BODY
  ).run()

  await db.prepare(
    `INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id, tags, lane, reply_count, created_at, updated_at, last_activity_at)
     VALUES (?, 'ch_hub_rfc', 'prj_hub', 'post', ?, ?, 'usr_1', '["RFC"]', 'shipped', 1, '2026-12-02T09:00:00.000Z', '2026-12-02T09:00:00.000Z', '2026-12-02T09:00:00.000Z')`
  ).bind(
    'thr_rfc_1',
    'RFC: Obsidian SSR Permalink Cards',
    NORMAL_THREAD_BODY
  ).run()

  await db.prepare(
    `INSERT INTO threads (id, channel_id, project_id, kind, title, body, author_id, tags, reply_count, created_at, updated_at, last_activity_at)
     VALUES (?, 'ch_sec_upd', 'prj_sec', 'post', ?, ?, 'usr_1', '[]', 0, '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:00.000Z')`
  ).bind(
    'thr_xss_1',
    'XSS <script>alert(0)</script> Defense Check',
    XSS_BODY
  ).run()

  await db.prepare(
    `INSERT INTO messages (id, channel_id, thread_id, author_id, body, created_at)
     VALUES ('msg_1', 'ch_sec_upd', 'thr_adv_124', 'usr_1', 'Confirmed rulepack ` + '`SIGMA-AITH-ADV-2026-0124`' + ` active on **dmz_sensor**.', '2026-12-02T01:00:00.000Z')`
  ).run()

  await db.prepare(
    `INSERT INTO messages (id, channel_id, thread_id, author_id, body, created_at)
     VALUES ('msg_2', 'ch_hub_rfc', 'thr_rfc_1', 'usr_1', '- Verified **GFM** reply rendering\n- Clean [link](/p/openaw)', '2026-12-02T10:30:00.000Z')`
  ).run()
}

async function getHtml(path) {
  const res = await worker.fetch(new Request(`${ORIGIN}${path}`), env, { waitUntil() {} })
  return { status: res.status, headers: res.headers, html: await res.text() }
}

test('setup sqlite database for SSR permalink tests', async () => {
  await seedDatabase()
})

test('GET /p/aitherium-security renders Obsidian hero + .thread-card cards with severity pills, chips, clean titles, and snippets', async () => {
  const { status, html } = await getHtml('/p/aitherium-security')
  assert.equal(status, 200)
  assert.ok(html.includes('/seo.css?v=20261202a'), 'expected cache-busted seo.css')
  assert.ok(html.includes('content="#07080b"'), 'expected obsidian theme-color')
  assert.ok(html.includes('class="space-hero"'), 'expected .space-hero card')
  assert.ok(html.includes('class="thread-grid"'), 'expected .thread-grid container')
  assert.ok(html.includes('class="thread-card thread-card--critical"'), 'expected critical Obsidian card')
  assert.ok(html.includes('class="thread-card thread-card--high"'), 'expected high Obsidian card')

  // Severity pills and monospace chips
  assert.ok(html.includes('<span class="sev-pill sev-critical">CRITICAL</span>'))
  assert.ok(html.includes('<span class="sev-pill sev-high">HIGH</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-adv">AITH-ADV-2026-0124</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-ghsa">GHSA-cp55-wmv6-wxpp</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-cve">CVE-2026-94567</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-cve">CVE-2026-136434</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-cvss">CVSS 9.8</span>'))
  assert.ok(html.includes('<span class="chan-pill">UPDATES</span>'))

  // Clean headline without duplicate [CRITICAL] bracket inside .card-title
  assert.ok(
    html.includes('<h3 class="card-title"><a href="/p/aitherium-security/t/thr_adv_124/'),
    'expected card-title link'
  )
  assert.ok(
    html.includes('>NukeViet CMS: Stored XSS via internal DTD entities in SVG uploads</a></h3>'),
    'expected clean readable headline without duplicate [CRITICAL] or ID prefix'
  )
  assert.ok(!html.includes('<h3 class="card-title"><a href="/p/aitherium-security/t/thr_adv_124/critical-aith-adv-2026-0124-ghsa-cp55-wmv6-wxpp-nukeviet-cms">[CRITICAL]'))

  // Clean plain-text summary snippet without raw markdown
  assert.ok(html.includes('class="card-excerpt"'))
  assert.ok(html.includes('NukeViet CMS: Stored XSS via internal DTD entities in SVG uploads. Packages:'))
  assert.ok(!html.includes('### Summary'), 'snippet must not leak raw ### Summary')
  assert.ok(!html.includes('| :--- |'), 'snippet must not leak raw table separators')
  assert.ok(html.includes('Read advisory \u2192'))
})

test('GET /p/aitherium-security/t/:id/:slug renders structured .advisory-meta KPI card + full GFM Markdown (headings, md-table, SLA pills, lists, code, quote, hr)', async () => {
  const { html: indexHtml } = await getHtml('/p/aitherium-security')
  const linkM = indexHtml.match(/href="(\/p\/aitherium-security\/t\/thr_adv_124\/[^"]+)"/)
  assert.ok(linkM, 'expected advisory permalink in index')

  const { status, html } = await getHtml(linkM[1])
  assert.equal(status, 200)
  assert.ok(html.includes('/seo.css?v=20261202a'))
  assert.ok(html.includes('<article class="article-card">'))

  // Structured Advisory Metadata KPI Grid Card
  assert.ok(html.includes('<section class="advisory-meta" aria-label="Advisory metadata">'))
  assert.ok(html.includes('<span class="advisory-id-code">AITH-ADV-2026-0124</span>'))
  assert.ok(html.includes('<span class="sev-pill sev-critical">CRITICAL</span>'))
  assert.ok(html.includes('<span class="status-pill">published</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-cve">CVE-2026-94567</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-mitre">T1195</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-surface">dmz_sensor</span>'))
  assert.ok(html.includes('AitherThreatFeed (STIX 2.1 / TAXII 2.1)'))

  // GFM Headings, Table, Alignment, and Emerald SLA Pills
  assert.ok(html.includes('<h3>Summary</h3>'))
  assert.ok(html.includes('<h3>&lt;3h Autonomous Patch SLA (MET)</h3>'))
  assert.ok(html.includes('<h3>Verified Mitigations &amp; Rulepacks</h3>'))
  assert.ok(html.includes('<h3>Indicators of Compromise (STIX 2.1)</h3>'))
  assert.ok(html.includes('<div class="table-wrap"><table class="md-table"><thead><tr>'))
  assert.ok(html.includes('<th class="md-align-left">Stage</th>'))
  assert.ok(html.includes('<th class="md-align-center">Target</th>'))
  assert.ok(html.includes('<th class="md-align-right">Actual</th>'))
  assert.ok(html.includes('<td class="md-align-center"><span class="sla-pill sla-met">met</span></td>'))

  // Lists, inline code, fenced code, blockquote, hr, autolink, and snake_case preservation
  assert.ok(html.includes('<ul><li><strong>Sigma</strong> <code>SIGMA-AITH-ADV-2026-0124</code>'))
  assert.ok(html.includes('on dmz_sensor (<code>sha256:d8c504099d699fa4...</code>)'))
  assert.ok(!html.includes('dmz<em>sensor</em>'), 'snake_case must not become <em>')
  assert.ok(html.includes('<div class="code-block"><div class="code-lang">yaml</div><pre><code class="language-yaml">'))
  assert.ok(html.includes('<blockquote><p>Replay verified inside isolated awnix sandbox.</p></blockquote>'))
  assert.ok(html.includes('<hr>'))
  assert.ok(html.includes('<a href="https://openaw.org/p/aitherium-security/advisories/AITH-ADV-2026-0124"'))

  // ZERO raw unformatted markdown markers in rendered body
  assert.ok(!html.includes('### Summary'), 'raw ### Summary must not appear')
  assert.ok(!html.includes('| :--- |'), 'raw pipe table separator must not appear')
  assert.ok(!html.includes('**Advisory ID:**'), 'parsed metadata block must not duplicate as raw prose')

  // Reply rendered inside .discussion-card with inline markdown
  assert.ok(html.includes('<section class="discussion-card"'))
  assert.ok(html.includes('<code>SIGMA-AITH-ADV-2026-0124</code> active on <strong>dmz_sensor</strong>'))
})

test('plain unformatted advisory metadata header parses into .advisory-meta with multiple CVE/MITRE/surface chips and ordered list', async () => {
  const { html: indexHtml } = await getHtml('/p/aitherium-security')
  const linkM = indexHtml.match(/href="(\/p\/aitherium-security\/t\/thr_adv_006\/[^"]+)"/)
  assert.ok(linkM)
  const { status, html } = await getHtml(linkM[1])
  assert.equal(status, 200)
  assert.ok(html.includes('<section class="advisory-meta"'))
  assert.ok(html.includes('<span class="sev-pill sev-high">HIGH</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-cve">CVE-2026-136434</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-cve">CVE-2026-136435</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-mitre">T1190</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-mitre">T1059</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-surface">edge_gateway</span>'))
  assert.ok(html.includes('<span class="meta-chip chip-surface">dmz_sensor</span>'))
  assert.ok(html.includes('<ol><li>Apply rulepack <code>AITH-RP-2026-0006</code>.</li>'))
  assert.ok(html.includes('<a href="/p/aitherium-security">Security Hub</a>'))
})

test('non-advisory thread renders clean Obsidian .article-card without .advisory-meta', async () => {
  const { html: indexHtml } = await getHtml('/p/openaw')
  assert.ok(indexHtml.includes('Read thread \u2192'))
  const linkM = indexHtml.match(/href="(\/p\/openaw\/t\/thr_rfc_1\/[^"]+)"/)
  assert.ok(linkM)
  const { status, html } = await getHtml(linkM[1])
  assert.equal(status, 200)
  assert.ok(html.includes('<article class="article-card">'))
  assert.ok(!html.includes('class="advisory-meta"'), 'normal thread must not render advisory-meta card')
  assert.ok(html.includes('<span class="chan-pill">RFCS</span>'))
  assert.ok(html.includes('<h2>Architecture Overview</h2>'))
  assert.ok(html.includes('<em>editorial</em>'))
  assert.ok(html.includes('<strong>bold</strong>'))
  assert.ok(html.includes('<del>old</del>'))
  assert.ok(html.includes('<code>snake_case_var</code>'))
  assert.ok(html.includes('md-task-done'))
  assert.ok(html.includes('<a href="/p/openaw">openAW Docs</a>'))
  assert.ok(html.includes('<a href="https://github.com/aitherium"'))
  assert.ok(html.includes('<ul><li>Verified <strong>GFM</strong> reply rendering</li>'))
})

test('XSS payloads in titles and markdown bodies are strictly escaped and unsafe URL schemes are neutralized', async () => {
  const { html: indexHtml } = await getHtml('/p/aitherium-security')
  const linkM = indexHtml.match(/href="(\/p\/aitherium-security\/t\/thr_xss_1\/[^"]+)"/)
  assert.ok(linkM)
  const { status, html } = await getHtml(linkM[1])
  assert.equal(status, 200)

  // Zero executable HTML injection in rendered body
  assert.ok(!html.includes('<script>alert('), 'raw <script> must be escaped')
  assert.ok(!html.includes('<img src=x'), 'raw <img> tag must be escaped')
  assert.ok(!html.includes('<svg onload='), 'raw <svg> tag must be escaped')
  assert.ok(!html.includes('href="javascript:'), 'javascript: href must be blocked')
  assert.ok(!html.includes('href="data:'), 'data: href must be blocked')
  assert.ok(!html.includes('src="javascript:'), 'javascript: img src must be blocked')
  assert.ok(!html.includes('src="http://insecure.example'), 'non-https img src must be blocked')

  // Safe links and https images still render cleanly
  assert.ok(html.includes('<img class="md-img" src="https://avatars.githubusercontent.com/u/1?v=4" alt="good img" loading="lazy">'))
  assert.ok(html.includes('<a href="/p/aitherium-security">safe relative</a>'))
  assert.ok(html.includes('<a href="https://openaw.org" rel="nofollow ugc noopener noreferrer" target="_blank">safe https</a>'))
})

test('canonical slug redirect (301) and private space 404 still work', async () => {
  const redir = await getHtml('/p/aitherium-security/t/thr_adv_124/wrong-slug')
  assert.equal(redir.status, 301)
  assert.ok(redir.headers.get('location').startsWith('/p/aitherium-security/t/thr_adv_124/'))

  const priv = await getHtml('/p/secret-space')
  assert.equal(priv.status, 404)
  assert.ok(priv.html.includes('class="not-found-card"'))
})

test('canonical /p/:slug/advisories/:advisoryId resolves cleanly to its thread permalink', async () => {
  const byAdv = await getHtml('/p/aitherium-security/advisories/AITH-ADV-2026-0124')
  assert.equal(byAdv.status, 302)
  assert.ok(byAdv.headers.get('location').startsWith('/p/aitherium-security/t/thr_adv_124/'))

  const byCve = await getHtml('/p/aitherium-security/advisories/cve-2026-94567')
  assert.equal(byCve.status, 302)
  assert.ok(byCve.headers.get('location').startsWith('/p/aitherium-security/t/thr_adv_124/'))

  const indexRedir = await getHtml('/p/aitherium-security/advisories')
  assert.equal(indexRedir.status, 302)
  assert.equal(indexRedir.headers.get('location'), '/p/aitherium-security')

  const missing = await getHtml('/p/aitherium-security/advisories/AITH-ADV-9999-9999')
  assert.equal(missing.status, 404)
})
