import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import worker from '../src/worker.js'
import { renderOgPermalink } from '../src/social/social-api.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP_ROOT = join(HERE, '..')
const PUBLIC_DIR = join(APP_ROOT, 'public')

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

test('GET/OPTIONS /constellation-bar.js serves CORS + cross-origin CORP headers and valid 8+1 pill config', async () => {
  const barText = readFileSync(join(PUBLIC_DIR, 'constellation-bar.js'), 'utf8')
  const env = {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url)
        if (u.pathname === '/constellation-bar.js') {
          return new Response(barText, { status: 200, headers: { 'content-type': 'application/javascript' } })
        }
        return new Response('not found', { status: 404 })
      },
    },
  }

  const optRes = await worker.fetch(new Request(`${ORIGIN}/constellation-bar.js`, { method: 'OPTIONS' }), env, {})
  assert.equal(optRes.status, 204)
  assert.equal(optRes.headers.get('access-control-allow-origin'), '*')
  assert.equal(optRes.headers.get('cross-origin-resource-policy'), 'cross-origin')

  const getRes = await worker.fetch(new Request(`${ORIGIN}/constellation-bar.js`, { method: 'GET' }), env, {})
  assert.equal(getRes.status, 200)
  assert.match(getRes.headers.get('content-type') || '', /application\/javascript/)
  assert.equal(getRes.headers.get('access-control-allow-origin'), '*')
  assert.equal(getRes.headers.get('cross-origin-resource-policy'), 'cross-origin')
  const body = await getRes.text()
  assert.ok(body.includes('SPDX-License-Identifier: Apache-2.0'), 'constellation-bar.js must carry Apache-2.0 SPDX carve-out header')

  const m = body.match(/var CONSTELLATION_BAR = (\{[\s\S]*?\});/)
  assert.ok(m, 'constellation-bar.js must declare parseable CONSTELLATION_BAR JSON')
  const cfg = JSON.parse(m[1])
  assert.equal(cfg.pills.length, 14)
  const byId = Object.fromEntries(cfg.pills.map((p) => [p.id, p.href]))
  assert.deepEqual(byId, {
    home: 'https://aitherium.com/',
    aitheros: 'https://aitherium.io/',
    liveos: 'https://aitherium.com/os/',
    docs: 'https://docs.aitherium.com/',
    developers: 'https://developer.aitherium.com/',
    workspaces: 'https://app.aitherium.com/',
    openaw: 'https://www.openaw.org/',
    enterprise: 'https://www.openaw.org/enterprise',
    opencopilot: 'https://opencopilot.dev/',
    partners: 'https://developer.aitherium.com/partners',
    discord: 'https://www.openaw.org/discord',
    secbench: 'https://agentvs.ai/secbench',
    shadowbroker: 'https://aithernet.aitherium.com/',
    foundation: 'https://aitherium.org/',
  })
  assert.equal(cfg.aionyn.label, 'Aionyn Vault')
  assert.equal(cfg.aionyn.href, 'https://aionyn.com/')
  assert.ok(cfg.registry && cfg.registry.public_bricks > 0)

  for (const bad of ['PTnskaWc', 'aitherium.com/forum', 'aitherium.com/ecosystem', 'eusyra.aitherium.com', 'shop.aitherium.com/packs', 'AitherOS/config']) {
    assert.equal(body.includes(bad), false, `constellation-bar.js must not contain ${bad}`)
  }
})

test('sync-catalog.py generator stays in lockstep with committed constellation-bar.js (13 pills + suppression)', () => {
  // Guards against scheduled ecosystem-surfaces.yml regenerations silently dropping pills
  // or the Living OS / app-shell suppression logic from public/constellation-bar.js.
  const gen = readFileSync(join(APP_ROOT, 'scripts', 'sync-catalog.py'), 'utf8')
  const start = gen.indexOf('def build_constellation_bar_payload(')
  const end = gen.indexOf('def render_constellation_bar_js(')
  assert.ok(start > -1 && end > start, 'sync-catalog.py must define build/render constellation bar functions')
  const builder = gen.slice(start, end)
  const barText = readFileSync(join(PUBLIC_DIR, 'constellation-bar.js'), 'utf8')
  const m = barText.match(/var CONSTELLATION_BAR = (\{[\s\S]*?\});/)
  assert.ok(m, 'constellation-bar.js must declare parseable CONSTELLATION_BAR JSON')
  const cfg = JSON.parse(m[1])
  let lastIdx = -1
  for (const pill of cfg.pills) {
    const idIdx = builder.indexOf(`"id": "${pill.id}"`)
    assert.ok(idIdx > -1, `sync-catalog.py must define constellation pill "${pill.id}"`)
    assert.ok(idIdx > lastIdx, `sync-catalog.py pill "${pill.id}" must keep committed order`)
    lastIdx = idIdx
    assert.ok(builder.includes(`"href": "${pill.href}"`), `sync-catalog.py must emit href ${pill.href}`)
  }
  for (const fn of ['function shouldSuppress()', 'function unmount()', 'function reconcile()', 'function installWatchers()', 'function boot()']) {
    assert.ok(barText.includes(`${fn} {`), `constellation-bar.js must include ${fn}`)
    assert.ok(gen.includes(`${fn} {{`), `sync-catalog.py renderer must emit ${fn}`)
  }
})

test('Zero expiring PTnskaWc invites and zero dead aitherium.com/forum/ links across openaw-app', () => {
  const files = [
    'public/app.js',
    'public/ecosystem-catalog.js',
    'public/constellation-bar.js',
    'public/index.html',
    'src/worker.js',
  ]
  for (const rel of files) {
    const text = readFileSync(join(APP_ROOT, rel), 'utf8')
    assert.equal(text.includes('PTnskaWc'), false, `${rel} must not reference expiring Discord invite PTnskaWc`)
  }
  const catalogText = readFileSync(join(PUBLIC_DIR, 'ecosystem-catalog.js'), 'utf8')
  assert.equal(catalogText.includes('aitherium.com/forum'), false, 'ecosystem-catalog.js must not contain dead aitherium.com/forum/')

  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  assert.ok(appJs.includes('const COLLECTIVE_DISCORD_INVITE = "https://aitherium.com/discord/";'))
})

test('Aionyn / Email & Passkey is the single front door; GitHub OAuth is demoted to Settings repo linking', () => {
  const indexHtml = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8')
  assert.ok(indexHtml.includes('action="/auth/aitherium/start"'))
  assert.equal(indexHtml.includes('/auth/github/start'), false, 'index.html must not expose /auth/github/start at signup')
  assert.equal(indexHtml.includes('si-github-btn'), false, 'index.html must not render si-github-btn')

  const termsHtml = readFileSync(join(PUBLIC_DIR, 'terms.html'), 'utf8')
  assert.equal(termsHtml.includes('You sign in with a GitHub account'), false, 'terms.html stale GitHub login copy must be updated')
  assert.ok(termsHtml.includes('Aionyn / AitherIdentity'))

  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  assert.equal(appJs.includes('/auth/github/start'), false, 'app.js must not submit to /auth/github/start')
  assert.equal(appJs.includes('Sign in with a git host'), false, 'app.js legacy git host CTA must be removed')
  assert.ok(appJs.includes('/auth/github/link/start'), 'Settings optional GitHub repo linking must remain available')

  for (const htmlFile of ['index.html', 'start.html', 'partners.html', 'discord.html', 'core.html', 'grants.html', 'one.html', 'terms.html', 'privacy.html']) {
    const html = readFileSync(join(PUBLIC_DIR, htmlFile), 'utf8')
    assert.ok(html.length > 500, `${htmlFile} must exist and be non-empty`)
  }
})

test('SSR /s/occupysaas and /p/aitherium-security mount constellation-bar.js and direct ecosystem cross-links', async () => {
  const db = createSqliteD1()
  try {
    await db.exec(`
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        repo_full_name TEXT DEFAULT '',
        visibility TEXT DEFAULT 'public',
        is_hub INTEGER DEFAULT 0,
        position INTEGER DEFAULT 0,
        created_at TEXT DEFAULT '2026-12-01T00:00:00Z'
      );
      CREATE TABLE channels (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        key TEXT NOT NULL,
        name TEXT NOT NULL,
        topic TEXT DEFAULT '',
        indexable INTEGER DEFAULT 1,
        position INTEGER DEFAULT 0
      );
      CREATE TABLE threads (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        author_id TEXT,
        kind TEXT DEFAULT 'post',
        title TEXT NOT NULL,
        body TEXT DEFAULT '',
        lane TEXT,
        status TEXT,
        tags TEXT DEFAULT '[]',
        reply_count INTEGER DEFAULT 0,
        vote_count INTEGER DEFAULT 0,
        created_at TEXT DEFAULT '2026-12-01T00:00:00Z',
        updated_at TEXT DEFAULT '2026-12-01T00:00:00Z',
        last_activity_at TEXT DEFAULT '2026-12-01T00:00:00Z',
        deleted_at TEXT
      );
      INSERT INTO projects (id, slug, name, description, visibility) VALUES
        ('p_occ', 'occupysaas', 'OccupySaaS', 'Open-source alternatives to predatory SaaS.', 'public'),
        ('p_sec', 'aitherium-security', 'Aitherium Security', 'Live AitherThreatFeed advisories and RFCs.', 'public');
    `)

    const env = { APP_ORIGIN: ORIGIN, DB: db }
    const requiredLinks = [
      '/constellation-bar.js',
      'https://developer.aitherium.com/partners',
      'https://aionyn.com/',
      'https://aitherium.org/',
      'https://aithernet.aitherium.com/',
      'https://www.openaw.org/discord',
    ]

    const occRes = await renderOgPermalink(env, new URL(`${ORIGIN}/s/occupysaas`))
    assert.equal(occRes.status, 200)
    const occHtml = await occRes.text()
    for (const needle of [...requiredLinks, 'https://github.com/occupysaas/salescompel', 'https://github.com/occupysaas/zeroauthy']) {
      assert.ok(occHtml.includes(needle), `/s/occupysaas missing ${needle}`)
    }

    const secRes = await worker.fetch(new Request(`${ORIGIN}/p/aitherium-security`), env, {})
    assert.equal(secRes.status, 200)
    const secHtml = await secRes.text()
    for (const needle of ['href="/"', 'href="/?create-agent=1"', 'href="/docs/agents"', 'href="/one"', 'href="/grants"', 'href="/mesh"']) {
      assert.ok(secHtml.includes(needle), `/p/aitherium-security missing ${needle}`)
    }
    assert.equal(secHtml.includes('External Aitherium Ecosystem'), false, '/p/aitherium-security must keep visitors on openaw.org')
    const indexHtml = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8')
    assert.equal(/<a[^>]+href="https?:\/\//i.test(indexHtml), false, 'index.html must keep visitors inside openaw.org')

    const discordHtml = readFileSync(join(PUBLIC_DIR, 'discord.html'), 'utf8')
    for (const needle of [
      'Constellation Discord Network',
      'https://discord.gg/xMv9hHKkkh',
      'https://discord.gg/jQBzFWsbPG',
      'https://discord.gg/yqrNGtm2jG',
      'https://discord.gg/3SWYFzzBz4',
      'https://discord.gg/GMbqjgtGh7',
      '1470279244113510466',
      '1572092290275614751',
      '1572098096093995028',
      '1572094533145985105',
      '1572106292145950720',
      '/s/openaw',
      '/s/aionyn',
      '/s/wesyn',
      '/s/eusyra',
    ]) {
      assert.ok(discordHtml.includes(needle), `discord.html missing Constellation Discord reference: ${needle}`)
    }
    assert.equal(/<a[^>]+href="https?:\/\//i.test(indexHtml), false, 'index.html must keep visitors inside openaw.org with zero external <a> links')
  } finally {
    db.close()
  }
})

test('Strict CSP hygiene, clean HTML includes, mobile offsets & 1-tap Aitherium apps', () => {
  for (const htmlFile of ['index.html', 'start.html', 'partners.html', 'discord.html', 'core.html', 'grants.html', 'one.html']) {
    const html = readFileSync(join(PUBLIC_DIR, htmlFile), 'utf8')
    assert.equal(/\son(?:click|change|submit|input|load)\s*=/i.test(html), false, `${htmlFile} must not use inline on* event handlers`)
    const inlineScripts = [...html.matchAll(/<script\b([^>]*)>/gi)].filter((m) => !/\bsrc=/i.test(m[1]) && !/application\/ld\+json/i.test(m[1]))
    assert.equal(inlineScripts.length, 0, `${htmlFile} must not contain inline executable <script> tags`)
  }
  const appCss = readFileSync(join(PUBLIC_DIR, 'app.css'), 'utf8')
  assert.ok(appCss.includes('calc(100dvh - var(--banner) - var(--tabbar) - var(--aither-cbar-h, 0px))'), 'mobile .app height must subtract --aither-cbar-h')
  assert.ok(appCss.includes('calc(var(--banner) + var(--aither-cbar-h, 0px))'), 'mobile .drawer/.members top must include --aither-cbar-h')
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  for (const needle of ['href="/one"', 'href="/grants"', 'href="/grants#law"', 'href="/grants#ontology"']) {
    assert.ok(appJs.includes(needle), `app.js must provide direct access to ${needle}`)
  }
})

test('worldProjectsFor deduplicates live D1 Spaces against static ecosystem catalog entries', async () => {
  const { ECOSYSTEM_CATALOG } = await import('../public/ecosystem-catalog.js')
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  const start = appJs.indexOf('function normProjectKey(')
  const end = appJs.indexOf('function worldAppsFor(')
  assert.ok(start > 0 && end > start, 'worldProjectsFor helper block must exist in public/app.js')
  const snippet = appJs.slice(start, end)
  const sampleSpaces = [
    { n: 'openAW', slug: 'openaw', visibility: 'public' },
    { n: 'Aitherium', slug: 'aitherium', visibility: 'public' },
    { n: 'Wesyn', slug: 'wesyn', visibility: 'public' },
    { n: 'OccupySaaS', slug: 'occupysaas', visibility: 'public' },
    { n: 'Eusyra', slug: 'eusyra', ab: 'EU', blurb: 'Creator studio', visibility: 'public' },
    { n: 'Aionyn', slug: 'aionyn', ab: 'AI', blurb: 'Open network', visibility: 'public' },
    { n: 'Authrizer', slug: 'authrizer', ab: 'AU', blurb: 'Community workspace', visibility: 'private' },
    { n: 'Plutus Market Mirror', slug: 'plutus-market-mirror', ab: 'PL', blurb: 'Private hub', visibility: 'private' },
    { n: 'Aitherium Security', slug: 'aitherium-security', ab: 'AS', blurb: 'Security', visibility: 'public' },
  ]
  const topSlugs = ['openaw', 'aitherium', 'wesyn', 'occupysaas']
  const nonComm = () => sampleSpaces.filter((p) => !topSlugs.includes(p.slug))
  const commChildren = (c) => (c === 'aitherium' ? nonComm().filter((x) => x.slug.includes('aither')) : [])
  const standalone = () => nonComm().filter((x) => !x.slug.includes('aither'))
  const factory = new Function(
    'homeEco', 'PROJECTS', 'nonCommunityProjects', 'communityChildren', 'standaloneSpaces', 'esc',
    `${snippet}\nreturn { normProjectKey, worldProjectsFor };`,
  )
  const { normProjectKey, worldProjectsFor } = factory(
    () => ECOSYSTEM_CATALOG,
    sampleSpaces,
    nonComm,
    commChildren,
    standalone,
    (s) => String(s || ''),
  )
  const openawItems = worldProjectsFor('openaw')
  const openawKeys = openawItems.map((it) => normProjectKey(it.id))
  assert.equal(new Set(openawKeys).size, openawKeys.length, `openAW Projects must not duplicate items: ${openawKeys.join(', ')}`)
  assert.equal(openawItems.length, 5, 'openAW Projects should contain 5 unique cards (Eusyra, Aionyn, AitherOS, Authrizer, Plutus Market Mirror)')
  assert.equal(openawItems.find((it) => normProjectKey(it.id) === 'eusyra')?.badge, 's/eusyra')
  assert.equal(openawItems.find((it) => normProjectKey(it.id) === 'aionyn')?.badge, 's/aionyn')
  assert.equal(openawItems.find((it) => normProjectKey(it.id) === 'aitheros')?.badge, 'beta')

  const aitherItems = worldProjectsFor('aitherium')
  const aitherKeys = aitherItems.map((it) => normProjectKey(it.id))
  assert.equal(new Set(aitherKeys).size, aitherKeys.length, `Aitherium Projects must not duplicate items: ${aitherKeys.join(', ')}`)
  assert.equal(aitherItems.find((it) => normProjectKey(it.id) === 'eusyra')?.badge, 's/eusyra')
  assert.equal(aitherItems.find((it) => normProjectKey(it.id) === 'aionyn')?.badge, 's/aionyn')
  assert.ok(appJs.includes('const usedSpaceKeys = new Set()'), 'constellation directory must deduplicate spaceProjects against eco catalog')
})

test('constellation-bar.js suppresses itself in Living OS, phone app shell, Android WebView, iframes, and SPA transitions', () => {
  const barSrc = readFileSync(join(PUBLIC_DIR, 'constellation-bar.js'), 'utf8')

  function runInFakeDom({
    hostname = 'aitherium.com',
    pathname = '/',
    search = '',
    innerWidth = 1280,
    framed = false,
    userAgent = 'Mozilla/5.0',
    standalone = false,
    docAttrs = [],
    docClasses = [],
    selectors = [],
  } = {}) {
    const attrs = new Set(docAttrs)
    const classes = new Set(docClasses)
    const cssProps = {}
    const children = []
    let mountedEl = null
    let mutationCb = null
    const listeners = {}

    const makeEl = (tag) => {
      const elAttrs = {}
      const el = {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        textContent: '',
        href: '',
        style: { cssText: '' },
        parentNode: null,
        children: [],
        classList: { add() {}, contains: () => false },
        setAttribute(k, v) { elAttrs[k] = String(v) },
        getAttribute(k) { return k in elAttrs ? elAttrs[k] : null },
        hasAttribute(k) { return k in elAttrs },
        appendChild(child) {
          child.parentNode = el
          el.children.push(child)
          return child
        },
        removeChild(child) {
          const i = el.children.indexOf(child)
          if (i >= 0) el.children.splice(i, 1)
          child.parentNode = null
          if (child === mountedEl) mountedEl = null
        },
        attachShadow() { return makeEl('shadow-root') },
      }
      return el
    }

    const body = makeEl('body')
    const origAppend = body.appendChild.bind(body)
    body.appendChild = (child) => {
      origAppend(child)
      if (child.id === 'aither-constellation-bar') mountedEl = child
      children.push(child)
      return child
    }

    const docEl = {
      hasAttribute: (k) => attrs.has(k),
      setAttribute: (k) => { attrs.add(k) },
      classList: { contains: (c) => classes.has(c) },
      style: { setProperty: (k, v) => { cssProps[k] = v } },
    }

    const selectorSet = new Set(selectors)
    const doc = {
      readyState: 'complete',
      documentElement: docEl,
      body,
      getElementById: (id) => (mountedEl && mountedEl.id === id ? mountedEl : null),
      querySelector: (sel) => {
        for (const part of String(sel).split(',')) {
          if (selectorSet.has(part.trim())) return makeEl('div')
        }
        return null
      },
      createElement: (tag) => makeEl(tag),
      addEventListener() {},
    }

    const loc = { hostname, pathname, search }
    const win = {
      location: loc,
      innerWidth,
      navigator: { userAgent, standalone: false },
      matchMedia: (q) => ({ matches: standalone && q.includes('display-mode: standalone') }),
      addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn) },
      history: {
        pushState(_state, _title, url) {
          if (typeof url === 'string') loc.pathname = url
        },
        replaceState(_state, _title, url) {
          if (typeof url === 'string') loc.pathname = url
        },
      },
    }
    win.self = win
    win.top = framed ? {} : win

    class FakeMutationObserver {
      constructor(cb) { mutationCb = cb }
      observe() {}
    }

    const timers = []
    const fakeSetTimeout = (fn) => { timers.push(fn); return timers.length }

    const run = new Function('window', 'document', 'MutationObserver', 'setTimeout', barSrc)
    run(win, doc, FakeMutationObserver, fakeSetTimeout)
    return {
      isMounted: () => !!doc.getElementById('aither-constellation-bar'),
      cssProps,
      win,
      attrs,
      selectorSet,
      triggerMutation: () => { if (mutationCb) mutationCb() },
      flushTimers: () => { while (timers.length) timers.shift()() },
    }
  }

  // Public marketing & openAW desktop pages still mount cleanly
  const marketing = runInFakeDom({ hostname: 'aitherium.com', pathname: '/', innerWidth: 1280 })
  assert.equal(marketing.isMounted(), true, 'aitherium.com desktop landing must mount constellation bar')
  assert.equal(marketing.cssProps['--aither-cbar-h'], '0px')

  const openawApp = runInFakeDom({ hostname: 'www.openaw.org', pathname: '/', innerWidth: 1280, selectors: ['.app'] })
  assert.equal(openawApp.isMounted(), false, 'openaw.org desktop .app must keep users inside openAW')
  assert.equal(openawApp.cssProps['--aither-cbar-h'], '0px')

  // Screenshot 1: mobile PhoneHome on app.aitherium.com/ (both DOM marker and mobile viewport)
  const phoneHomeDom = runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/', innerWidth: 1280, selectors: ['[data-os-phone-home]'] })
  assert.equal(phoneHomeDom.isMounted(), false, 'PhoneHome ([data-os-phone-home]) must suppress constellation bar')
  assert.equal(phoneHomeDom.cssProps['--aither-cbar-h'], '0px')

  const mobileAppHost = runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/', innerWidth: 390 })
  assert.equal(mobileAppHost.isMounted(), false, 'app.aitherium.com on mobile viewport (<900px) must suppress constellation bar')

  // Screenshot 2: /decide inside Living OS INBOX iframe AND direct /decide
  const framedDecide = runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/decide', innerWidth: 390, framed: true })
  assert.equal(framedDecide.isMounted(), false, 'framed /decide iframe must suppress constellation bar')

  const directDecide = runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/decide', innerWidth: 1280 })
  assert.equal(directDecide.isMounted(), false, '/decide route must suppress constellation bar')

  // Native Android app, standalone PWA, html[data-app-shell], Living OS [data-aither-os], /os/
  assert.equal(runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/', userAgent: 'Mozilla/5.0 AitherAndroid/0.5.7 AitherOS' }).isMounted(), false)
  assert.equal(runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/', docAttrs: ['data-host'] }).isMounted(), false)
  assert.equal(runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/', docAttrs: ['data-app-shell'] }).isMounted(), false)
  assert.equal(runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/', standalone: true }).isMounted(), false)
  assert.equal(runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/', selectors: ['[data-aither-os]'] }).isMounted(), false)
  assert.equal(runInFakeDom({ hostname: 'aitherium.com', pathname: '/os/' }).isMounted(), false)

  // SPA navigation from desktop /login -> /os unmounts previously mounted bar
  const spa = runInFakeDom({ hostname: 'app.aitherium.com', pathname: '/login', innerWidth: 1280 })
  assert.equal(spa.isMounted(), true, 'desktop /login initially mounts bar')
  spa.win.history.pushState({}, '', '/os')
  spa.flushTimers()
  assert.equal(spa.isMounted(), false, 'SPA navigation to /os must unmount constellation bar')
  assert.equal(spa.cssProps['--aither-cbar-h'], '0px')

  // Hydration flipping html[data-app-shell] unmounts previously mounted bar
  const hydrated = runInFakeDom({ hostname: 'aitherium.com', pathname: '/', innerWidth: 1280 })
  assert.equal(hydrated.isMounted(), true)
  hydrated.attrs.add('data-app-shell')
  hydrated.triggerMutation()
  assert.equal(hydrated.isMounted(), false, 'adding data-app-shell after mount must unmount constellation bar')
})
