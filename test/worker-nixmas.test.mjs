// node --test cloudflare/openaw-app/test/worker-nixmas.test.mjs
// Exercises /nixmas, /nixmas/day/:n, /api/nixmas (time-gating, preview gate, world_events merge),
// /api/events?source=nixmas-2026, and /api/nixmas/calendar.ics against REAL SQLite.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'
import { buildNixmasPayload } from '../src/nixmas-data.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(HERE, '..', 'public')
const ORIGIN = 'https://www.openaw.org'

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
        bind(...a) { args = a.map((v) => (v === undefined ? null : v)); return stmt },
        async first() {
          const r = await send({ op: 'query', mode: 'first', sql, args })
          if (!r.ok) throw new Error(r.error)
          return r.result
        },
        async all() {
          const r = await send({ op: 'query', mode: 'all', sql, args })
          if (!r.ok) throw new Error(r.error)
          return { results: r.results }
        },
        async run() {
          const r = await send({ op: 'query', mode: 'run', sql, args })
          if (!r.ok) throw new Error(r.error)
          return { success: true, meta: { changes: r.changes } }
        },
      }
      return stmt
    },
    async exec(sql) {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(r.error)
    },
    close() { proc.kill() },
  }
}

const d1 = createSqliteD1()
after(() => d1.close())

const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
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
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_tokens (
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
CREATE TABLE IF NOT EXISTS projects (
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
`

function makeEnv(extra = {}) {
  const nixmasHtml = readFileSync(join(PUBLIC_DIR, 'nixmas.html'), 'utf8')
  return {
    APP_ORIGIN: ORIGIN,
    DB: d1,
    ASSETS: {
      async fetch(req) {
        const p = new URL(req.url).pathname
        if (p === '/nixmas' || p === '/nixmas.html') {
          return new Response(nixmasHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        }
        return new Response('not found', { status: 404 })
      },
    },
    ...extra,
  }
}

test('GET /nixmas serves Nixmas HTML, /nixmas/day/1 injects spoiler-free OG meta, /nixmas/day/99 returns 404', async () => {
  await d1.exec(BASE_SCHEMA)
  const env = makeEnv()

  const pageRes = await worker.fetch(new Request(`${ORIGIN}/nixmas`), env, {})
  assert.equal(pageRes.status, 200)
  const pageHtml = await pageRes.text()
  assert.ok(pageHtml.includes('25 Days of Nixmas'))
  assert.ok(pageHtml.includes('Ada Lovelace Day'))
  assert.ok(pageHtml.includes('data-open-day="4"'))
  assert.ok(pageHtml.includes('/nixmas.js'))
  assert.ok(pageHtml.includes('/constellation-bar.js'))
  assert.ok(pageHtml.includes('/openaw-themes.css'))
  assert.ok(pageHtml.includes('/openaw-themes.js'))
  const themeJs = readFileSync(join(PUBLIC_DIR, 'openaw-themes.js'), 'utf8')
  const themeCss = readFileSync(join(PUBLIC_DIR, 'openaw-themes.css'), 'utf8')
  for (const t of ['nixmas', 'frost', 'hearth', 'dark', 'light']) {
    assert.ok(themeJs.includes(`"${t}"`), `openaw-themes.js should define theme ${t}`)
  }
  assert.ok(themeCss.includes('html[data-theme="nixmas"]'))
  assert.ok(themeCss.includes('.oaw-snow-canvas'))

  const day1Res = await worker.fetch(new Request(`${ORIGIN}/nixmas/day/1`), env, {})
  assert.equal(day1Res.status, 200)
  const day1Html = await day1Res.text()
  assert.ok(day1Html.includes('data-nixmas-day="1"'))
  assert.ok(day1Html.includes('https://www.openaw.org/nixmas/day/1'))
  if (Date.now() < Date.parse('2026-12-07T16:00:00Z')) {
    assert.ok(day1Html.includes('Unlocks Dec 7'))
    assert.equal(day1Html.includes('60s Launch Trailer'), false)
  }

  const badDay = await worker.fetch(new Request(`${ORIGIN}/nixmas/day/99`), env, {})
  assert.equal(badDay.status, 404)
})

test('GET /api/nixmas enforces server-side time-gating and rejects anonymous preview on prod', async () => {
  await d1.exec(BASE_SCHEMA)
  const env = makeEnv()

  const res = await worker.fetch(new Request(`${ORIGIN}/api/nixmas`), env, {})
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.total_days, 25)
  assert.equal(data.days.length, 25)
  assert.equal(data.preview_mode, false)

  if (Date.now() < Date.parse('2026-12-07T16:00:00Z')) {
    assert.equal(data.unlocked_count, 0)
    assert.equal(data.days[0].unlocked, false)
    assert.equal(data.days[0].description, '')
    assert.equal(data.days[0].location_url, '')
  }

  const forbidden = await worker.fetch(new Request(`${ORIGIN}/api/nixmas?preview=1`), env, {})
  assert.equal(forbidden.status, 403)

  const previewEnv = makeEnv({ NOINDEX: '1' })
  const previewRes = await worker.fetch(new Request(`${ORIGIN}/api/nixmas?preview=1`), previewEnv, {})
  assert.equal(previewRes.status, 200)
  const previewData = await previewRes.json()
  assert.equal(previewData.preview_mode, true)
  assert.equal(previewData.days[0].unlocked, true)
  assert.equal(previewData.days[0].time_unlocked, Date.now() >= Date.parse('2026-12-07T16:00:00Z'))
  if (Date.now() < Date.parse('2026-12-31T16:00:00Z')) {
    assert.equal(previewData.days[24].unlocked, true)
    assert.equal(previewData.days[24].time_unlocked, false)
  }
  assert.ok(previewData.days[0].description.length > 10)
  assert.ok(previewData.days[0].location_url.startsWith('https://'))
  assert.ok(previewData.featured_drop && previewData.featured_drop.id === 'aitherzeal-35b-v2')
  assert.equal(previewData.featured_drop.variants.length, 4)
  assert.ok(Array.isArray(previewData.days[0].specs) && previewData.days[0].specs.length >= 3)
  assert.ok(Array.isArray(previewData.days[0].links) && previewData.days[0].links.length >= 4)
})

test('buildNixmasPayload redacts future days and unlocks past days deterministically', () => {
  const midDec = Date.parse('2026-12-10T17:00:00Z')
  const payload = buildNixmasPayload({ nowMs: midDec })
  assert.equal(payload.unlocked_count, 4)
  assert.equal(payload.days[0].unlocked, true)
  assert.ok(payload.days[0].video_url.startsWith('https://receipts.a30.run/media/'))
  assert.ok(payload.days[0].video_vertical_url.startsWith('https://receipts.a30.run/media/'))
  assert.ok(payload.days[0].links.some((l) => l.url.includes('AitherZeal-35B-v2-PTQ1_0-MoTE')))
  assert.equal(payload.days[3].unlocked, true)
  assert.equal(payload.days[3].special, true)
  assert.ok(payload.days[3].special_badge.includes('Ada Lovelace'))
  assert.ok(payload.days[3].title.includes('Ada Lovelace Day'))
  assert.ok(payload.days[3].title.includes("Aither's Birthday"))
  assert.ok(payload.days[3].location_url.length > 0)
  assert.ok(payload.days[3].links.some((l) => l.url.includes('/s/aitherium')))
  // Before Dec 10 unlock, Day 4 keeps special badge & public teaser while redacting sealed body
  const beforeDec10 = buildNixmasPayload({ nowMs: Date.parse('2026-12-09T17:00:00Z') })
  assert.equal(beforeDec10.days[3].unlocked, false)
  assert.equal(beforeDec10.days[3].special, true)
  assert.ok(beforeDec10.days[3].special_badge.includes('Ada Lovelace'))
  assert.equal(beforeDec10.days[3].description, '')
  assert.deepEqual(beforeDec10.days[3].links, [])
  assert.equal(payload.days[4].unlocked, false)
  assert.equal(payload.days[4].description, '')
  assert.equal(payload.days[4].location_url, '')
  assert.deepEqual(payload.days[4].specs, [])
  assert.deepEqual(payload.days[4].links, [])
  assert.equal(payload.days[6].unlocked, false)
  assert.deepEqual(payload.days[6].links, [])
  assert.equal(payload.next_unlock_at, '2026-12-11T16:00:00Z')
})

test('GET /api/nixmas merges seeded world_events & GET /api/events?source=nixmas-2026 filters cleanly', async () => {
  await d1.exec(BASE_SCHEMA)
  const env = makeEnv({ NOINDEX: '1' })
  await d1.prepare(
    `INSERT OR IGNORE INTO users (id, login, name) VALUES (?, ?, ?)`
  ).bind('u-admin', 'admin', 'Admin').run()
  // Ensure social tables exist via /api/events first
  const initRes = await worker.fetch(new Request(`${ORIGIN}/api/events`), env, {})
  assert.equal(initRes.status, 200)

  await d1.prepare(
    `INSERT OR REPLACE INTO world_events
     (id, project_slug, author_id, title, description, starts_at, ends_at, location_url, source, external_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    'ev-nix-01',
    'openaw',
    'u-admin',
    'Day 1 Override',
    'Seeded Day 1 from D1 world_events',
    '2026-12-07T16:00:00Z',
    '2026-12-07T17:00:00Z',
    'https://www.openaw.org/s/openaw',
    'nixmas-2026',
    'day-01'
  ).run()

  const filtered = await worker.fetch(new Request(`${ORIGIN}/api/events?source=nixmas-2026`), env, {})
  assert.equal(filtered.status, 200)
  const filteredJson = await filtered.json()
  assert.equal(filteredJson.events.length, 1)
  assert.equal(filteredJson.events[0].id, 'ev-nix-01')

  const nixRes = await worker.fetch(new Request(`${ORIGIN}/api/nixmas?preview=1`), env, {})
  assert.equal(nixRes.status, 200)
  const nixJson = await nixRes.json()
  assert.equal(nixJson.days[0].event_id, 'ev-nix-01')
  assert.equal(nixJson.days[0].title, 'Day 1 Override')
})

test('GET /api/nixmas/calendar.ics emits valid VCALENDAR with 26 VEVENTs (25 days + Jan 1 launch)', async () => {
  const env = makeEnv()
  const res = await worker.fetch(new Request(`${ORIGIN}/api/nixmas/calendar.ics`), env, {})
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type') || '', /text\/calendar/)
  const ics = await res.text()
  assert.ok(ics.includes('BEGIN:VCALENDAR'))
  assert.ok(ics.includes('END:VCALENDAR'))
  assert.ok(ics.includes('Ada Lovelace Day'))
  const count = (ics.match(/BEGIN:VEVENT/g) || []).length
  assert.equal(count, 26)
})

test('nixmas.html leads with the Advent Calendar before trailer, model drop, and special-day banner', () => {
  const html = readFileSync(join(PUBLIC_DIR, 'nixmas.html'), 'utf8')
  const gridSectionIdx = html.indexOf('id="advent-grid-section"')
  const gridIdx = html.indexOf('id="advent-grid"')
  const specialIdx = html.indexOf('class="special-day-banner"')
  const trailerIdx = html.indexOf('id="launch-trailer"')
  const dropIdx = html.indexOf('id="aitherzeal-drop"')
  assert.ok(gridSectionIdx > 0 && gridIdx > gridSectionIdx)
  assert.ok(gridIdx < specialIdx, 'Advent grid should precede the special-day banner')
  assert.ok(gridSectionIdx < trailerIdx, 'Advent calendar section should lead before #launch-trailer')
  assert.ok(trailerIdx < dropIdx, 'Launch trailer should appear before #aitherzeal-drop')
  assert.ok(html.includes('Hearth Base Desktop'), 'nixmas.html should feature Hearth Base Desktop')
  assert.equal(/Aither[Oo][Ss]\s+(WS|Home)/i.test(html), false, 'nixmas.html must not contain legacy Aitheros WS / Home label')
  assert.ok(html.includes('id="swarm-bonus-drops"'), 'nixmas.html should expose the Swarm10K Bonus Drop & planned Swarm100K banner')
  assert.ok(html.includes('https://swarm10k.agentvs.ai/'), 'nixmas.html should link to live swarm10k visualizer')
  assert.ok(html.includes('UPCOMING / PLANNED'), 'nixmas.html must explicitly mark Swarm100K as UPCOMING / PLANNED')
})

test('Day 2 (Dec 8) carries Swarm10K Bonus Drop without breaking awnix primary, and Day 12 (Dec 18) marks Swarm100K PLANNED', () => {
  // Before Dec 8 16:00 UTC: Day 2 stays sealed, bonus_drop is redacted server-side
  const beforeDec8 = buildNixmasPayload({ nowMs: Date.parse('2026-12-08T02:00:00Z') })
  const day2Sealed = beforeDec8.days[1]
  assert.equal(day2Sealed.day, 2)
  assert.equal(day2Sealed.date_label, 'Dec 8')
  assert.equal(day2Sealed.unlocked, false)
  assert.equal(day2Sealed.bonus_badge, 'BONUS DROP · SWARM10K')
  assert.equal(day2Sealed.bonus_drop, null)
  assert.equal(day2Sealed.description, '')
  assert.deepEqual(day2Sealed.links, [])

  // After Dec 8 16:00 UTC: Day 2 unlocks primary awnix + Swarm10K Bonus Drop
  const afterDec8 = buildNixmasPayload({ nowMs: Date.parse('2026-12-08T16:05:00Z') })
  const day2Live = afterDec8.days[1]
  assert.equal(day2Live.unlocked, true)
  assert.equal(day2Live.title, 'Goodbye Windows, Hello awnix')
  assert.ok(day2Live.description.includes('Windows Goodbye'))
  assert.ok(day2Live.description.includes('11,068'))
  assert.ok(day2Live.description.includes('10.04s'))
  assert.ok(day2Live.bonus_drop && day2Live.bonus_drop.status === 'bonus')
  assert.equal(day2Live.bonus_drop.url, 'https://swarm10k.agentvs.ai/')
  assert.ok(day2Live.links.some((l) => l.url === 'https://swarm10k.agentvs.ai/'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://shadowbroker.aitherium.com/'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://live.agentvs.ai/?stage=swarm'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://swarm10k.agentvs.ai/blog'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://github.com/Aitherium/awrun/actions/runs/47960898340'))
  assert.ok(day2Live.links.some((l) => l.url.includes('/blog/11068-zero-libc-security-agents-23-seconds-zero-dollars')))
  // Top 6 links rendered by nixmas-daily-discord carry primary awnix + all 5 full-stack Swarm10K links
  assert.equal(day2Live.location_url, 'https://aitherium.github.io/awnix/')
  assert.equal(day2Live.links.some((l) => l.url === 'https://aitherium.com/'), false)
  assert.ok(day2Live.links.some((l) => l.url === 'https://github.com/Aitherium/awnix'))
  const top6Urls = day2Live.links.slice(0, 6).map((l) => l.url)
  assert.ok(top6Urls.includes('https://aitherium.github.io/awnix/'))
  assert.ok(top6Urls.includes('https://swarm10k.agentvs.ai/'))
  assert.ok(top6Urls.includes('https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker'))
  assert.ok(top6Urls.includes('https://shadowbroker.aitherium.com/'))
  assert.ok(top6Urls.includes('https://live.agentvs.ai/?stage=swarm'))
  assert.ok(top6Urls.includes('https://github.com/Aitherium/awrun/actions/runs/47960898340'))
  assert.ok(day2Live.description.includes('awpatch'))
  assert.ok(day2Live.description.includes('garg-jason'))

  // Day 12 (Dec 18) sealed before Dec 18, and carries VERIFIED Swarm100K Math Bonus Drop when unlocked
  const day12Sealed = afterDec8.days[11]
  assert.equal(day12Sealed.day, 12)
  assert.equal(day12Sealed.date_label, 'Dec 18')
  assert.equal(day12Sealed.unlocked, false)
  assert.equal(day12Sealed.bonus_status, 'bonus')
  assert.equal(day12Sealed.bonus_drop, null)

  const afterDec18 = buildNixmasPayload({ nowMs: Date.parse('2026-12-18T16:05:00Z') })
  const day12Live = afterDec18.days[11]
  assert.equal(day12Live.unlocked, true)
  assert.equal(day12Live.title, 'Defeating Prompt Injection Without Deleting the Transformer')
  assert.ok(day12Live.bonus_drop && day12Live.bonus_drop.status === 'bonus')
  assert.ok(/Swarm100K/i.test(day12Live.bonus_drop.title))
  assert.ok(/Lean 4\.36\.0/i.test(day12Live.bonus_drop.summary))
})
