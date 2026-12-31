// node --test cloudflare/openaw-app/test/worker-social-og.test.mjs
// Verifies social media preview cards (LinkedIn, X/Twitter, Discord, Facebook, iMessage):
//   - Single Cross-Origin-Resource-Policy: cross-origin header on all image assets (never duplicate same-origin)
//   - Complete og:image (+ width/height/type/secure_url) and twitter:card/twitter:image across all HTML pages
//   - Per-day spoiler-safe /nixmas/day/:n OG image selection (sealed vs live) + fallback HTML parity
//   - Existence and valid binary headers of all generated OG PNGs and brand icons
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(HERE, '..', 'public')
const ORIGIN = 'https://www.openaw.org'

test('all generated OG PNGs and PNG/ICO brand icons exist with valid magic bytes', () => {
  const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ICO_SIG = Buffer.from([0x00, 0x00, 0x01, 0x00])

  const requiredPngs = [
    'og.png',
    'icon-192.png',
    'icon-512.png',
    'apple-touch-icon.png',
    'og/nixmas.png',
  ]
  for (let d = 1; d <= 25; d++) {
    const pad = String(d).padStart(2, '0')
    requiredPngs.push(`og/nixmas-day-${pad}-sealed.png`)
    requiredPngs.push(`og/nixmas-day-${pad}-live.png`)
  }
  for (const rel of requiredPngs) {
    const full = join(PUBLIC_DIR, rel)
    const st = statSync(full)
    assert.ok(st.size > 1000, `${rel} should be non-empty (${st.size} bytes)`)
    const head = readFileSync(full).subarray(0, 8)
    assert.ok(head.equals(PNG_SIG), `${rel} must start with PNG magic bytes`)
  }

  const icoPath = join(PUBLIC_DIR, 'favicon.ico')
  const icoHead = readFileSync(icoPath).subarray(0, 4)
  assert.ok(icoHead.equals(ICO_SIG), 'favicon.ico must start with ICO magic bytes')
})

test('public/_headers detaches inherited CORP/CSP/XFO/COOP before setting cross-origin on image routes', () => {
  const raw = readFileSync(join(PUBLIC_DIR, '_headers'), 'utf8')
  const blocks = raw.split(/\n(?=\/)/)
  const expectedCrossOriginRoutes = [
    '/og.png',
    '/og/*',
    '/media/*',
    '/logos/*',
    '/favicon.svg',
    '/favicon.ico',
    '/apple-touch-icon.png',
    '/icon-*.png',
    '/constellation-bar.js',
  ]
  for (const route of expectedCrossOriginRoutes) {
    const block = blocks.find((b) => b.trim().startsWith(`${route}\n`))
    assert.ok(block, `_headers must define rule for ${route}`)
    assert.ok(
      block.includes('! Cross-Origin-Resource-Policy'),
      `${route} must detach inherited Cross-Origin-Resource-Policy to prevent duplicate same-origin header`
    )
    assert.ok(
      block.includes('Cross-Origin-Resource-Policy: cross-origin'),
      `${route} must set Cross-Origin-Resource-Policy: cross-origin`
    )
    assert.ok(
      block.includes('Access-Control-Allow-Origin: *'),
      `${route} must allow cross-origin fetches`
    )
  }
})

test('worker normalizes image asset headers to single cross-origin CORP, ACAO *, and preserves Content-Length', async () => {
  const pngBytes = readFileSync(join(PUBLIC_DIR, 'og.png'))
  const env = {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch(req) {
        const headers = new Headers()
        headers.set('content-type', 'image/png')
        headers.set('content-length', String(pngBytes.length))
        // Simulate the legacy Cloudflare _headers append bug (duplicate same-origin + cross-origin)
        headers.append('cross-origin-resource-policy', 'same-origin')
        headers.append('cross-origin-resource-policy', 'cross-origin')
        headers.set('content-security-policy', "default-src 'self'")
        headers.set('x-frame-options', 'DENY')
        headers.set('cross-origin-opener-policy', 'same-origin')
        return new Response(req.method === 'HEAD' ? null : pngBytes, { status: 200, headers })
      },
    },
  }

  for (const method of ['GET', 'HEAD']) {
    const res = await worker.fetch(new Request(`${ORIGIN}/og/nixmas-day-02-sealed.png`, { method }), env, {})
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'image/png')
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin')
    assert.equal(res.headers.get('access-control-allow-origin'), '*')
    assert.equal(res.headers.get('content-security-policy'), null)
    assert.equal(res.headers.get('x-frame-options'), null)
    assert.equal(res.headers.get('cross-origin-opener-policy'), null)
    assert.equal(res.headers.get('content-length'), String(pngBytes.length))
  }
})

test('every public/*.html page includes complete OpenGraph image, Twitter Card, and PNG/ICO icons', () => {
  const htmlFiles = readdirSync(PUBLIC_DIR).filter((f) => f.endsWith('.html'))
  assert.ok(htmlFiles.length >= 12)
  for (const file of htmlFiles) {
    const content = readFileSync(join(PUBLIC_DIR, file), 'utf8')
    assert.match(content, /property="og:image"\s+content="https:\/\/www\.openaw\.org\/[^"]+\.png"/i, `${file} missing og:image`)
    assert.match(content, /property="og:image:secure_url"\s+content="https:\/\/www\.openaw\.org\/[^"]+\.png"/i, `${file} missing og:image:secure_url`)
    assert.match(content, /property="og:image:type"\s+content="image\/png"/i, `${file} missing og:image:type`)
    assert.match(content, /property="og:image:width"\s+content="1200"/i, `${file} missing og:image:width`)
    assert.match(content, /property="og:image:height"\s+content="630"/i, `${file} missing og:image:height`)
    assert.match(content, /name="twitter:card"\s+content="summary_large_image"/i, `${file} missing twitter:card`)
    assert.match(content, /name="twitter:image"\s+content="https:\/\/www\.openaw\.org\/[^"]+\.png"/i, `${file} missing twitter:image`)
    assert.match(content, /rel="icon"\s+href="\/favicon\.ico"/i, `${file} missing favicon.ico`)
    assert.match(content, /rel="apple-touch-icon"\s+href="\/apple-touch-icon\.png"/i, `${file} missing apple-touch-icon.png`)
  }
})

test('GET /nixmas and /nixmas/day/:n emit complete OG + Twitter cards (including fallback HTML)', async () => {
  const nixmasHtml = readFileSync(join(PUBLIC_DIR, 'nixmas.html'), 'utf8')
  const assetEnv = {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch() {
        return new Response(nixmasHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
      },
    },
  }

  // Hub /nixmas uses /og/nixmas.png
  const hubRes = await worker.fetch(new Request(`${ORIGIN}/nixmas`), assetEnv, {})
  assert.equal(hubRes.status, 200)
  const hubHtml = await hubRes.text()
  assert.ok(hubHtml.includes('property="og:image" content="https://www.openaw.org/og/nixmas.png"'))
  assert.ok(hubHtml.includes('name="twitter:card" content="summary_large_image"'))
  assert.ok(hubHtml.includes('name="twitter:image" content="https://www.openaw.org/og/nixmas.png"'))

  // Day 1 (unlocked Dec 7 16:00 UTC) uses /og/nixmas-day-01-live.png (after unlock)
  const day1Res = await worker.fetch(new Request(`${ORIGIN}/nixmas/day/1`), assetEnv, {})
  const day1Html = await day1Res.text()
  const day1State = Date.now() >= Date.parse('2026-12-07T16:00:00Z') ? 'live' : 'sealed'
  assert.ok(day1Html.includes(`property="og:image" content="https://www.openaw.org/og/nixmas-day-01-${day1State}.png"`))
  assert.ok(day1Html.includes(`property="og:image:secure_url" content="https://www.openaw.org/og/nixmas-day-01-${day1State}.png"`))
  assert.ok(day1Html.includes(`name="twitter:image" content="https://www.openaw.org/og/nixmas-day-01-${day1State}.png"`))
  assert.ok(day1Html.includes('property="og:image:width" content="1200"'))
  assert.ok(day1Html.includes('property="og:image:height" content="630"'))

  // Day 25 (sealed until Dec 31 16:00 UTC) uses -sealed.png and still has full OG/Twitter even on fallback HTML
  const fallbackEnv = { APP_ORIGIN: ORIGIN }
  const day25Res = await worker.fetch(new Request(`${ORIGIN}/nixmas/day/25`), fallbackEnv, {})
  assert.equal(day25Res.status, 200)
  const day25Html = await day25Res.text()
  const day25State = Date.now() >= Date.parse('2026-12-31T16:00:00Z') ? 'live' : 'sealed'
  assert.ok(day25Html.includes(`property="og:image" content="https://www.openaw.org/og/nixmas-day-25-${day25State}.png"`))
  assert.ok(day25Html.includes(`name="twitter:image" content="https://www.openaw.org/og/nixmas-day-25-${day25State}.png"`))
  assert.ok(day25Html.includes('name="twitter:card" content="summary_large_image"'))
})

test('tools/build-og-assets.py renders HomeOS ($0 Free) and supports post-Jan-1 launched hub OG card', () => {
  const ogPy = readFileSync(join(HERE, '..', 'tools', 'build-og-assets.py'), 'utf8')
  assert.equal(ogPy.includes('Hearth ($0 Free)'), false, 'build-og-assets.py must not contain stale Hearth ($0 Free)')
  assert.equal(ogPy.includes('HEARTH · $0 FREE'), false, 'build-og-assets.py must not contain stale HEARTH badge')
  assert.ok(ogPy.includes('HomeOS ($0 Free)'), 'build-og-assets.py must advertise HomeOS ($0 Free)')
  assert.ok(ogPy.includes('HOMEOS · $0 FREE'), 'build-og-assets.py must render HOMEOS · $0 FREE badge')
  assert.ok(ogPy.includes('ALL 25 DROPS LIVE · HOMEOS LAUNCHED'), 'build-og-assets.py must support launched Jan 1 hub OG state')
  assert.ok(ogPy.includes('LAUNCH_UTC = datetime(2027, 1, 1, 16, 0, 0'), 'build-og-assets.py must align launch clock to Jan 1 16:00 UTC')
})
