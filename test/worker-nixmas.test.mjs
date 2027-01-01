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
  assert.equal(pageHtml.includes('/constellation-bar.js'), false)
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
  assert.ok(previewData.featured_drop && previewData.featured_drop.id === 'aitherzeal-35b-v3')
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
  assert.equal(payload.days[3].location_url, 'https://blog.aitherium.com/blog/ada-lovelace-day-and-aithers-birthday')
  assert.ok(payload.days[3].links.some((l) => l.url === 'https://blog.aitherium.com/blog/ada-lovelace-day-and-aithers-birthday'))
  assert.ok(payload.days[3].links.some((l) => l.url === 'https://aitherium.com/router/'))
  assert.ok(payload.days[3].links.some((l) => l.url === 'https://blog.aitherium.com/blog/six-pillars-thinkgate-aitherzeal-35b-sovereign-router'))
  assert.ok(payload.days[3].links.some((l) => l.url.includes('/s/aitherium')))
  // Before Dec 10 unlock, Day 4 keeps special badge & public teaser while redacting sealed body
  const beforeDec10 = buildNixmasPayload({ nowMs: Date.parse('2026-12-09T17:00:00Z') })
  assert.equal(beforeDec10.days[3].unlocked, false)
  assert.equal(beforeDec10.days[3].special, true)
  assert.ok(beforeDec10.days[3].special_badge.includes('Ada Lovelace'))
  assert.equal(beforeDec10.days[3].description, '')
  assert.equal(beforeDec10.days[3].location_url, '')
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
  assert.ok(html.includes('HomeOS Base Desktop'), 'nixmas.html should feature HomeOS Base Desktop')
  assert.ok(html.includes('HomeOS ($0 Free)'), 'nixmas.html should feature HomeOS ($0 Free)')
  assert.equal(html.includes('Hearth ($0 Free)'), false, 'nixmas.html must not contain legacy Hearth ($0 Free) label')
  assert.equal(html.includes('PREVIEW MODE'), false, 'nixmas.html must not embed PREVIEW MODE text in SSR HTML')
  assert.equal(html.includes('0 / 25 unlocked'), false, 'nixmas.html must not flash hardcoded 0 / 25 unlocked before hydration')
  assert.equal(/Aither[Oo][Ss]\s+(WS|Home)/i.test(html), false, 'nixmas.html must not contain legacy Aitheros WS / Home label')
  assert.ok(html.includes('id="swarm-bonus-drops"'), 'nixmas.html should expose the Swarm10K & Swarm100K Bonus Drops banner')
  assert.ok(html.includes('https://swarm10k.agentvs.ai/'), 'nixmas.html should link to live swarm10k visualizer')
  assert.ok(html.includes('https://huggingface.co/Aitherium/awzeal-microsec'), 'nixmas.html should link to Hugging Face awzeal-microsec runtime')
  assert.ok(html.includes('https://swarm10k.a30.run/'), 'nixmas.html should link to swarm10k.a30.run receipts')
  assert.ok(html.includes('DEC 18 BONUS DROP · DAY 12'), 'nixmas.html Day 12 card must stay synced with nixmas-data.js bonus drop')
  assert.equal(html.includes('UPCOMING / PLANNED'), false, 'nixmas.html must not contradict verified Day 12 Swarm100K bonus drop with stale UPCOMING / PLANNED badge')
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
  assert.equal(day2Live.quick_cmd, 'irm a30.run/goodbye | iex')
  assert.ok(day2Live.bonus_drop && day2Live.bonus_drop.status === 'bonus')
  assert.equal(day2Live.bonus_drop.url, 'https://swarm10k.agentvs.ai/')
  const day2BonusText = [day2Live.bonus_drop.title, day2Live.bonus_drop.summary, ...(day2Live.bonus_drop.highlights || [])].join('\n')
  assert.ok(day2BonusText.includes('11,068'))
  assert.ok(day2BonusText.includes('10.04s'))
  assert.ok(day2BonusText.includes('awpatch'))
  assert.equal(day2Live.description.includes('garg-jason'), false, 'public Day 2 prose must not leak internal tenant hostnames')
  assert.ok(day2Live.links.some((l) => l.url === 'https://swarm10k.agentvs.ai/'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://aithernet.aitherium.com/'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://live.agentvs.ai/?stage=swarm'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://swarm10k.agentvs.ai/blog'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://github.com/Aitherium/awrun/actions/runs/47960898340'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://huggingface.co/Aitherium/awzeal-microsec'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://huggingface.co/datasets/Aitherium/awzeal-microsec-11068-receipts'))
  assert.ok(day2Live.links.some((l) => l.url === 'https://swarm10k.a30.run/'))
  assert.ok(day2Live.links.some((l) => l.url.includes('/blog/11068-zero-libc-security-agents-23-seconds-zero-dollars')))
  // Top 6 links rendered by nixmas-daily-discord carry primary awnix + all 5 full-stack Swarm10K links
  assert.equal(day2Live.location_url, 'https://aitherium.github.io/awnix/')
  assert.equal(day2Live.links.some((l) => l.url === 'https://aitherium.com/'), false)
  assert.ok(day2Live.links.some((l) => l.url === 'https://github.com/Aitherium/awnix'))
  const top6Urls = day2Live.links.slice(0, 6).map((l) => l.url)
  assert.ok(top6Urls.includes('https://aitherium.github.io/awnix/'))
  assert.ok(top6Urls.includes('https://swarm10k.agentvs.ai/'))
  assert.ok(top6Urls.includes('https://blog.aitherium.com/blog/from-11068-zero-libc-agents-to-autonomous-soc-and-shadowbroker'))
  assert.ok(top6Urls.includes('https://aithernet.aitherium.com/'))
  assert.ok(top6Urls.includes('https://live.agentvs.ai/?stage=swarm'))
  assert.ok(top6Urls.includes('https://github.com/Aitherium/awrun/actions/runs/47960898340'))

  // Day 12 (Dec 18) sealed before Dec 18, and carries VERIFIED Swarm100K Math Bonus Drop when unlocked
  const day12Sealed = afterDec8.days[11]
  assert.equal(day12Sealed.day, 12)
  assert.equal(day12Sealed.date_label, 'Dec 18')
  assert.equal(day12Sealed.unlocked, false)
  assert.equal(day12Sealed.bonus_status, 'bonus')
  assert.equal(day12Sealed.bonus_drop, null)
  assert.deepEqual(day12Sealed.highlights, [])
  assert.equal(day12Sealed.quick_cmd, '')

  const afterDec18 = buildNixmasPayload({ nowMs: Date.parse('2026-12-18T16:05:00Z') })
  const day12Live = afterDec18.days[11]
  assert.equal(day12Live.unlocked, true)
  assert.equal(day12Live.title, 'Defeating Prompt Injection Without Deleting the Transformer')
  assert.ok(day12Live.bonus_drop && day12Live.bonus_drop.status === 'bonus')
  assert.ok(/Swarm100K/i.test(day12Live.bonus_drop.title))
  assert.ok(/Lean 4\.36\.0/i.test(day12Live.bonus_drop.summary))
  assert.ok(day12Live.links.some((l) => l.url === 'https://huggingface.co/Aitherium/awzeal-microsec'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://huggingface.co/datasets/Aitherium/awzeal-microsec-11068-receipts'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://swarm10k.a30.run/'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://aithernet.aitherium.com/'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://live.agentvs.ai/?stage=swarm'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://swarm100k.agentvs.ai/'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://github.com/Aitherium/awrun/actions/runs/49527253768'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://agentvs.ai/secbench'))
  assert.ok(day12Live.links.some((l) => l.url.includes('AitherZeal-35B-v2-128E-PTQ1_0-MoTE.gguf')))
  assert.ok(day12Live.links.some((l) => l.url === 'https://github.com/Aitherium/awpack'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://github.com/Aitherium/awnix/actions/runs/49527733426'))
  assert.ok(day12Live.links.some((l) => l.url === 'https://a30.sh/microsec'))
})

test('Anti-wall-of-text readability gate across all 25 Nixmas drops and modal UI', () => {
  const allUnlocked = buildNixmasPayload({ nowMs: Date.parse('2027-01-02T00:00:00Z') })
  for (const d of allUnlocked.days) {
    assert.ok(d.title.length <= 68, `Day ${d.day} title too long (${d.title.length} > 68)`)
    assert.ok(d.teaser.length <= 110, `Day ${d.day} teaser too long (${d.teaser.length} > 110)`)
    assert.ok(d.description.length <= 220, `Day ${d.day} description wall of text (${d.description.length} > 220)`)
    assert.ok(d.deliverable.length <= 72, `Day ${d.day} deliverable too long (${d.deliverable.length} > 72)`)
    for (const s of d.specs || []) {
      assert.ok(s.length <= 38, `Day ${d.day} spec chip too long (${s.length} > 38): ${s}`)
    }
    for (const hl of d.highlights || []) {
      assert.ok(hl.length <= 95, `Day ${d.day} highlight too long (${hl.length} > 95): ${hl}`)
    }
    if (d.bonus_drop) {
      assert.ok(d.bonus_drop.title.length <= 72, `Day ${d.day} bonus title too long (${d.bonus_drop.title.length})`)
      assert.ok(d.bonus_drop.summary.length <= 185, `Day ${d.day} bonus summary wall of text (${d.bonus_drop.summary.length} > 185)`)
      for (const bhl of d.bonus_drop.highlights || []) {
        assert.ok(bhl.length <= 95, `Day ${d.day} bonus highlight too long (${bhl.length} > 95): ${bhl}`)
      }
    }
  }
  const nixmasJs = readFileSync(join(PUBLIC_DIR, 'nixmas.js'), 'utf8')
  assert.ok(nixmasJs.includes('modal-highlights'), 'nixmas.js should render structured highlight bullets')
  assert.ok(nixmasJs.includes('modal-cmd-bar'), 'nixmas.js should render copyable quick_cmd bar')
  assert.ok(nixmasJs.includes('modal-links-more'), 'nixmas.js should collapse secondary links past top 4')
  assert.ok(nixmasJs.includes('modal-preview-wrap'), 'nixmas.js should render clickable pack preview image')
  assert.ok(nixmasJs.includes('modal-primary-cta-row'), 'nixmas.js should surface primary drop CTA above secondary links')
})

test('Every Nixmas day (1-25) exposes direct functional drop links and Content Packs link to shop.aitherium.com', () => {
  const allUnlocked = buildNixmasPayload({ nowMs: Date.parse('2027-01-02T00:00:00Z') })
  for (const d of allUnlocked.days) {
    assert.ok(
      typeof d.location_url === 'string' && d.location_url.startsWith('https://'),
      `Day ${d.day} must have an https location_url (got ${d.location_url})`
    )
    assert.ok(
      Array.isArray(d.links) && d.links.length >= 2,
      `Day ${d.day} must have at least 2 direct links (got ${(d.links || []).length})`
    )
    for (const l of d.links) {
      assert.ok(l.label && l.url && l.url.startsWith('https://'), `Day ${d.day} has invalid link: ${JSON.stringify(l)}`)
    }
  }
  const packExpectations = [
    [5, 'https://shop.aitherium.com/shop/aither-holiday-mini-pack', 'https://aitherium.com/packs/holiday-mini/sheet.png'],
    [10, 'https://shop.aitherium.com/shop/silly-discord-dev-reactions', 'https://aitherium.com/packs/silly-dev-reactions/sheet.png'],
    [15, 'https://shop.aitherium.com/shop/aither-and-the-fairies-pack', 'https://aitherium.com/packs/aither-and-the-fairies/sheet.png'],
    [20, 'https://shop.aitherium.com/shop/aither-social-media-pack', 'https://aitherium.com/packs/social/sheet.png'],
  ]
  for (const [dayNum, expectedShopUrl, expectedPreview] of packExpectations) {
    const d = allUnlocked.days[dayNum - 1]
    assert.equal(d.location_url, expectedShopUrl, `Day ${dayNum} location_url should point directly to shop`)
    assert.equal(d.preview_image, expectedPreview, `Day ${dayNum} should expose its preview sheet`)
    assert.ok(d.links.some((l) => l.url === expectedShopUrl), `Day ${dayNum} links should include ${expectedShopUrl}`)
    assert.ok(d.links.some((l) => l.url === 'https://shop.aitherium.com/packs'), `Day ${dayNum} links should include /packs`)
  }
  const staleDb = new Map([['day-05', { id: 'ev-5', location_url: 'https://www.openaw.org/s/eusyra' }]])
  const dec11 = buildNixmasPayload({ nowMs: Date.parse('2026-12-11T17:00:00Z'), dbByExternalId: staleDb })
  assert.equal(dec11.days[4].location_url, 'https://shop.aitherium.com/shop/aither-holiday-mini-pack')
  assert.ok(dec11.days[4].links.some((l) => l.url === 'https://shop.aitherium.com/shop/nixmas-content-pack-1'))
})

test('GET /nixmas SSR injects live unlocked count and HomeOS ($0 Free) copy with zero PREVIEW MODE / 0 / 25 flash', async () => {
  await d1.exec(BASE_SCHEMA)
  const env = makeEnv()
  const expected = buildNixmasPayload({ nowMs: Date.now() })
  const expectedPct = Math.min(100, Math.round((expected.unlocked_count / expected.total_days) * 100))

  const res = await worker.fetch(new Request(`${ORIGIN}/nixmas`), env, {})
  assert.equal(res.status, 200)
  const html = await res.text()

  assert.ok(html.includes('HomeOS ($0 Free)'), 'SSR HTML must advertise HomeOS ($0 Free)')
  assert.equal(html.includes('Hearth ($0 Free)'), false, 'SSR HTML must not render legacy Hearth ($0 Free)')
  assert.equal(html.includes('PREVIEW MODE'), false, 'SSR HTML must not contain PREVIEW MODE pre-hydration flash')
  assert.ok(
    html.includes(`${expected.unlocked_count} / ${expected.total_days} unlocked`),
    `SSR HTML must render live unlock count (${expected.unlocked_count} / ${expected.total_days} unlocked)`
  )
  assert.ok(html.includes(`aria-valuenow="${expected.unlocked_count}"`), 'SSR progressbar aria-valuenow must match live unlock count')
  assert.ok(html.includes(`style="width:${expectedPct}%"`), 'SSR progress-fill width must match live unlock percentage')
  if (expected.unlocked_count > 0) {
    assert.equal(html.includes('0 / 25 unlocked'), false, 'SSR HTML must not flash 0 / 25 unlocked when doors are unlocked')
  }

  // Fallback HTML must also advertise HomeOS ($0 Free) with zero Hearth / PREVIEW MODE
  const fallbackRes = await worker.fetch(new Request(`${ORIGIN}/nixmas`), { APP_ORIGIN: ORIGIN }, {})
  assert.equal(fallbackRes.status, 200)
  const fallbackHtml = await fallbackRes.text()
  assert.ok(fallbackHtml.includes('HomeOS ($0 Free)'))
  assert.equal(fallbackHtml.includes('Hearth'), false)
  assert.equal(fallbackHtml.includes('PREVIEW MODE'), false)

  // API launch + Day 25 payload must also use HomeOS ($0 Free)
  const allUnlocked = buildNixmasPayload({ nowMs: Date.parse('2027-01-02T00:00:00Z') })
  assert.ok(allUnlocked.launch.title.includes('HomeOS ($0 Free)'))
  assert.ok(allUnlocked.days[24].title.includes('HomeOS ($0 Free)'))
  assert.equal(JSON.stringify(allUnlocked).includes('Hearth'), false, 'Nixmas API payload should have zero stale Hearth references')
})

test('Deterministic Dec 31 -> Jan 1 (UTC & PST) clock-boundary rollover renders cleanly with zero negative countdowns or stale copy', async () => {
  const {
    formatCountdown,
    formatUtcLabel,
    computeNixmasPhase,
    applyNixmasPhaseToDom,
  } = await import('../public/nixmas.js')

  // Guard against negative countdowns across past, exact boundary, and invalid timestamps
  assert.equal(formatCountdown('2027-01-01T16:00:00Z', Date.parse('2027-01-01T15:59:59Z')), '00d : 00h : 00m : 01s')
  assert.equal(formatCountdown('2027-01-01T16:00:00Z', Date.parse('2027-01-01T16:00:00Z')), '00d : 00h : 00m : 00s')
  assert.equal(formatCountdown('2027-01-01T16:00:00Z', Date.parse('2027-01-02T05:30:00Z')), '00d : 00h : 00m : 00s')
  assert.equal(formatCountdown('not-a-date', Date.parse('2027-01-01T00:00:00Z')), '--d : --h : --m : --s')
  assert.equal(formatUtcLabel('2027-01-01T00:00:00Z'), 'Jan 1 · 00:00 UTC')
  assert.equal(formatUtcLabel('2027-01-01T16:00:00Z'), 'Jan 1 · 16:00 UTC')

  const makeMockEl = () => {
    const attrs = new Map()
    const classes = new Set()
    return {
      textContent: '',
      hidden: false,
      style: {},
      attrs,
      classes,
      setAttribute(k, v) { attrs.set(k, String(v)) },
      removeAttribute(k) { attrs.delete(k) },
      classList: {
        toggle(cls, force) {
          if (force) classes.add(cls)
          else classes.delete(cls)
        },
      },
    }
  }
  const makeMockDoc = () => {
    const ids = [
      'hero-eyebrow', 'hero-lede', 'launch-hero-cta', 'preview-badge',
      'progress-label', 'progress-bar-wrap', 'progress-fill',
      'next-unlock-kicker', 'next-unlock-date', 'next-unlock-timer', 'next-unlock-sub',
      'launch-card', 'launch-kicker', 'launch-date', 'launch-timer', 'launch-sub',
      'launch-section-eyebrow', 'launch-section-cta',
    ]
    const map = new Map(ids.map((id) => [id, makeMockEl()]))
    return { map, getElementById: (id) => map.get(id) || null }
  }

  // 1. Dec 31 15:59:59 UTC (1s before Day 25 unlocks)
  const dec31PreDay25Ms = Date.parse('2026-12-31T15:59:59Z')
  const dec31PrePayload = buildNixmasPayload({ nowMs: dec31PreDay25Ms })
  assert.equal(dec31PrePayload.unlocked_count, 24)
  assert.equal(dec31PrePayload.days[24].unlocked, false)
  const p1 = computeNixmasPhase(dec31PrePayload, dec31PreDay25Ms)
  assert.equal(p1.phase, 'advent')
  assert.equal(p1.nextUnlockTimer, '00d : 00h : 00m : 01s')
  assert.equal(p1.launchTimerText, '01d : 00h : 00m : 01s')
  assert.equal(p1.needsBoundaryRefresh, false)

  // Live tab crosses Dec 31 16:00:00 UTC with stale payload -> triggers one-shot refresh
  const pCrossDay25 = computeNixmasPhase(dec31PrePayload, Date.parse('2026-12-31T16:00:00Z'))
  assert.equal(pCrossDay25.needsBoundaryRefresh, true)
  assert.equal(pCrossDay25.allDoorsOpen, true)
  assert.equal(pCrossDay25.nextUnlockTimer, 'ALL 25 DOORS OPEN')

  // 2. Dec 31 23:59:59 UTC (1s before Jan 1 00:00 UTC)
  const dec31LateMs = Date.parse('2026-12-31T23:59:59Z')
  const dec31LatePayload = buildNixmasPayload({ nowMs: dec31LateMs })
  assert.equal(dec31LatePayload.unlocked_count, 25)
  assert.equal(dec31LatePayload.launch.launched, false)
  const docPreJan1 = makeMockDoc()
  const p2 = applyNixmasPhaseToDom(docPreJan1, dec31LatePayload, dec31LateMs)
  assert.equal(p2.phase, 'all-unlocked-pre-jan1')
  assert.equal(docPreJan1.getElementById('next-unlock-kicker').textContent, 'ADVENT CALENDAR')
  assert.equal(docPreJan1.getElementById('next-unlock-timer').textContent, 'ALL 25 DOORS OPEN')
  assert.equal(docPreJan1.getElementById('launch-timer').textContent, '00d : 16h : 00m : 01s')
  assert.doesNotMatch(docPreJan1.getElementById('launch-timer').textContent, /-/)

  // 3. Jan 1, 2027 00:00:00 UTC (New Year midnight UTC)
  const jan1UtcMs = Date.parse('2027-01-01T00:00:00Z')
  const jan1UtcPayload = buildNixmasPayload({ nowMs: jan1UtcMs })
  assert.equal(jan1UtcPayload.unlocked_count, 25)
  assert.equal(jan1UtcPayload.launch.launched, false)
  const docJan1Utc = makeMockDoc()
  const p3 = applyNixmasPhaseToDom(docJan1Utc, jan1UtcPayload, jan1UtcMs)
  assert.equal(p3.phase, 'launch-day-countdown')
  assert.equal(docJan1Utc.getElementById('hero-eyebrow').textContent, 'LAUNCH DAY · JAN 1, 2027 · ALL 25 DROPS OPEN')
  assert.equal(docJan1Utc.getElementById('launch-kicker').textContent, 'LAUNCHING TODAY · JAN 1')
  assert.equal(docJan1Utc.getElementById('launch-timer').textContent, '00d : 16h : 00m : 00s')
  assert.equal(docJan1Utc.getElementById('launch-section-cta').attrs.get('href'), '/start')
  assert.equal(docJan1Utc.getElementById('launch-section-cta').attrs.has('download'), false)
  assert.ok(docJan1Utc.getElementById('launch-card').classes.has('is-launch-day'))

  // 4. Jan 1, 2027 00:00:00 PST (2027-01-01T08:00:00Z — New Year midnight Pacific)
  const jan1PstMs = Date.parse('2027-01-01T08:00:00Z')
  const jan1PstPayload = buildNixmasPayload({ nowMs: jan1PstMs })
  const p4 = computeNixmasPhase(jan1PstPayload, jan1PstMs)
  assert.equal(p4.phase, 'launch-day-countdown')
  assert.equal(p4.launchTimerText, '00d : 08h : 00m : 00s')
  assert.doesNotMatch(p4.launchTimerText, /-/)

  // 5. Jan 1, 2027 16:00:00 UTC (Official launch flips live) & Jan 2, 2027
  for (const iso of ['2027-01-01T16:00:00Z', '2027-01-02T12:00:00Z']) {
    const ms = Date.parse(iso)
    const payload = buildNixmasPayload({ nowMs: ms })
    assert.equal(payload.unlocked_count, 25)
    assert.equal(payload.launch.launched, true)
    assert.equal(payload.next_unlock_at, null)
    const docLive = makeMockDoc()
    const pLive = applyNixmasPhaseToDom(docLive, payload, ms)
    assert.equal(pLive.phase, 'launched')
    assert.equal(docLive.getElementById('next-unlock-timer').textContent, 'ALL 25 DOORS OPEN')
    assert.equal(docLive.getElementById('launch-timer').textContent, 'LAUNCHED · LIVE NOW')
    assert.equal(docLive.getElementById('launch-kicker').textContent, 'OFFICIAL LAUNCH · LIVE NOW')
    assert.equal(docLive.getElementById('hero-eyebrow').textContent, 'LIVE NOW · LAUNCHED JAN 1, 2027 · ALL 25 DROPS OPEN')
    assert.equal(docLive.getElementById('launch-section-cta').attrs.get('href'), '/start')
    assert.equal(docLive.getElementById('launch-section-cta').textContent, 'Install HomeOS ($0 Free) →')
    assert.ok(docLive.getElementById('launch-card').classes.has('is-launched'))
    assert.equal(docLive.getElementById('launch-card').classes.has('is-launch-day'), false)
    assert.doesNotMatch(docLive.getElementById('next-unlock-sub').textContent, /up next/i)
    assert.doesNotMatch(docLive.getElementById('hero-lede').textContent, /counting down/i)
  }
})

test('nixmas.html embeds valid EventSeries JSON-LD and zero commercial pricing copy on openaw.org', () => {
  const html = readFileSync(join(PUBLIC_DIR, 'nixmas.html'), 'utf8')
  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i)
  assert.ok(ldMatch, 'nixmas.html must embed Schema.org JSON-LD')
  const ld = JSON.parse(ldMatch[1])
  assert.equal(ld['@type'], 'EventSeries')
  assert.equal(ld.url, 'https://www.openaw.org/nixmas')
  assert.equal(ld.isAccessibleForFree, true)
  assert.doesNotMatch(html, /\$19\b|\$20\/mo/i, 'nixmas.html must not carry commercial $19 or $20/mo pricing copy on non-commercial openaw.org')
  assert.equal(html.includes('Dec 7 · 16:00 UTC'), false, 'nixmas.html static fallback must not hardcode Dec 7 date')
})
