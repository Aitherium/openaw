// node --test cloudflare/openaw-app/test/worker-fallback-cache.test.mjs
// Guards against CDN cache-poisoning when static assets are missing, conditional-304 fallback
// regressions on /nixmas/day/:n, and worktree deploys missing required public/ HTML/CSS/JS assets.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(HERE, '..', 'public')
const ORIGIN = 'https://www.openaw.org'

test('Degraded fallback HTML responses are NEVER publicly cached (no-store + x-openaw-fallback)', async () => {
  const missingAssetsEnv = {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch() {
        return new Response('not found', { status: 404 })
      },
    },
  }

  const routes = [
    ['/nixmas', 'nixmas'],
    ['/nixmas/day/1', 'nixmas'],
    ['/discord', 'discord'],
    ['/partners', 'partners'],
    ['/blogs', 'blogs'],
    ['/copilot', 'copilot'],
    ['/gigs', 'gigs'],
  ]

  for (const [path, expectedTag] of routes) {
    const res = await worker.fetch(new Request(`${ORIGIN}${path}`), missingAssetsEnv, {})
    assert.equal(res.status, 200, `${path} fallback should return 200`)
    assert.equal(
      res.headers.get('cache-control'),
      'no-store',
      `${path} fallback must set cache-control: no-store to prevent edge cache poisoning`
    )
    assert.equal(
      res.headers.get('x-openaw-fallback'),
      expectedTag,
      `${path} fallback should expose x-openaw-fallback=${expectedTag}`
    )
  }
})

test('GET /nixmas/day/1 strips conditional headers so ETag 304 never falls back to unstyled stub', async () => {
  const nixmasHtml = readFileSync(join(PUBLIC_DIR, 'nixmas.html'), 'utf8')
  const env = {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch(req) {
        const p = new URL(req.url).pathname
        if (req.headers.get('if-none-match') || req.headers.get('if-modified-since')) {
          return new Response(null, { status: 304 })
        }
        if (p === '/nixmas') {
          return new Response(nixmasHtml, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8', etag: '"nixmas-v1"' },
          })
        }
        return new Response('not found', { status: 404 })
      },
    },
  }

  const req = new Request(`${ORIGIN}/nixmas/day/1`, {
    headers: {
      'if-none-match': '"nixmas-v1"',
      'if-modified-since': 'Mon, 07 Dec 2026 00:00:00 GMT',
    },
  })
  const res = await worker.fetch(req, env, {})
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('x-openaw-fallback'), null)
  const html = await res.text()
  assert.ok(html.includes('/nixmas.css'), 'should return styled nixmas.html, not unstyled fallback')
  assert.ok(html.includes('data-nixmas-day="1"'), 'should inject data-nixmas-day="1"')
})

test('Clean-URL asset handlers fall back cleanly when ASSETS returns 307 redirect on one form', async () => {
  const nixmasHtml = readFileSync(join(PUBLIC_DIR, 'nixmas.html'), 'utf8')
  const copilotHtml = readFileSync(join(PUBLIC_DIR, 'copilot.html'), 'utf8')
  const env = {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch(req) {
        const p = new URL(req.url).pathname
        if (p === '/nixmas') return new Response(null, { status: 307, headers: { location: '/nixmas.html' } })
        if (p === '/nixmas.html') return new Response(nixmasHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        if (p === '/copilot.html') return new Response(null, { status: 307, headers: { location: '/copilot' } })
        if (p === '/copilot') return new Response(copilotHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        return new Response('not found', { status: 404 })
      },
    },
  }

  const nixRes = await worker.fetch(new Request(`${ORIGIN}/nixmas`), env, {})
  assert.equal(nixRes.status, 200)
  assert.equal(nixRes.headers.get('x-openaw-fallback'), null)
  assert.ok((await nixRes.text()).includes('/nixmas.css'))

  const copRes = await worker.fetch(new Request(`${ORIGIN}/copilot`), env, {})
  assert.equal(copRes.status, 200)
  assert.equal(copRes.headers.get('x-openaw-fallback'), null)
  assert.ok((await copRes.text()).includes('/copilot.css'))
})

test('Required public/ static page bundles exist on disk (blocks partial-worktree deploys)', () => {
  const requiredAssets = [
    'index.html',
    'nixmas.html',
    'nixmas.css',
    'nixmas.js',
    'openaw-themes.css',
    'openaw-themes.js',
    'copilot.html',
    'copilot.css',
    'copilot.js',
    'guard.html',
    'blogs.html',
    'blogs.css',
    'blogs.js',
    'discord.html',
    'partners.html',
    'gigs.html',
    'one.html',
    'favicon.svg',
    'logos/openaw.svg',
  ]
  const missing = requiredAssets.filter((rel) => !existsSync(join(PUBLIC_DIR, rel)))
  assert.deepEqual(missing, [], `Missing required public/ assets: ${missing.join(', ')}`)

  const nixmasCss = readFileSync(join(PUBLIC_DIR, 'nixmas.css'), 'utf8')
  assert.match(nixmasCss, /\[hidden\]\s*\{[^}]*display:\s*none\s*!important/i, 'nixmas.css must enforce [hidden] { display: none !important } so .pill cannot leak PREVIEW MODE on prod')

  const indexHtml = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8')
  assert.ok(indexHtml.includes('data-theme="nixmas"'), 'index.html should first-paint in Nixmas holiday theme')
  assert.match(indexHtml, /\/app\.js\?v=202612\d{2}[a-z0-9]*/, 'index.html must cache-bust app.js so returning visitors do not run stale pre-Nixmas theme code')
  assert.match(indexHtml, /\/openaw-themes\.js\?v=202612\d{2}[a-z0-9]*/, 'index.html must load cache-busted openaw-themes.js')
  assert.match(indexHtml, /\/social-ui\.js\?v=202612\d{2}[a-z0-9]*/, 'index.html must load cache-busted social-ui.js')

  const themeJs = readFileSync(join(PUBLIC_DIR, 'openaw-themes.js'), 'utf8')
  assert.ok(themeJs.includes('openaw.theme.season2026'), 'openaw-themes.js must upgrade pre-holiday saved dark/light into nixmas for Nixmas 2026 season')
  assert.ok(themeJs.includes('rescanSnow'), 'openaw-themes.js must expose rescanSnow for dynamic SPA homepage ledges')
  assert.ok(themeJs.includes('spawnSpill'), 'openaw-themes.js must spill snow off rounded ledge edges instead of overhanging')

  const socialJs = readFileSync(join(PUBLIC_DIR, 'social-ui.js'), 'utf8')
  assert.ok(socialJs.includes('feed-expand'), 'social-ui.js must allow expanding truncated feed posts inline')

  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  assert.ok(appJs.includes('Countdown to Nixmas'), 'openaw.org homepage must render Countdown to Nixmas hero')
  assert.ok(appJs.includes('Enter 25 Days of Nixmas'), 'openaw.org homepage must direct visitors directly to /nixmas')
  assert.equal(appJs.includes('class="theme-seg"'), false, 'app.js must not render a duplicate sidebar theme switcher alongside the universal #oaw-theme-dock')
  assert.equal(appJs.includes('el.getAttribute("data-t") === "light" ? "light" : "dark"'), false, 'app.js must not coerce non-light themes to dark')

  const themeCss = readFileSync(join(PUBLIC_DIR, 'openaw-themes.css'), 'utf8')
  assert.ok(themeCss.includes('bottom: calc(var(--aither-cbar-h, 0px) + 12px)'), 'openaw-themes.css must clear the bottom constellation bar on desktop')
})
