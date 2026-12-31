// node --test test/openaw-themes-surface-accent.test.mjs
// Verifies decoupled 4-surface neutral backgrounds (obsidian, grey, papyrus, white)
// + 6 complementary accent augments (aither, gold, frost, hearth, nixmas, platinum)
// and backward compatibility with legacy ?theme=... / OpenAWThemes API.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(__dirname, '..', 'public')

const themeCss = readFileSync(join(PUBLIC_DIR, 'openaw-themes.css'), 'utf8')
const themeJs = readFileSync(join(PUBLIC_DIR, 'openaw-themes.js'), 'utf8')
const indexHtml = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8')
const paneJs = readFileSync(join(PUBLIC_DIR, 'workspace-3pane.js'), 'utf8')

test('openaw-themes.css defines all 4 neutral surfaces and 6 dark+light calibrated accent augments', () => {
  for (const s of ['obsidian', 'grey', 'papyrus', 'white']) {
    assert.ok(themeCss.includes(`html[data-surface="${s}"]`), `missing surface selector: ${s}`)
  }
  for (const a of ['aither', 'platinum', 'gold', 'hearth', 'frost', 'nixmas']) {
    assert.ok(themeCss.includes(`html[data-accent="${a}"]`), `missing accent selector: ${a}`)
    assert.ok(
      themeCss.includes(`html[data-scheme="light"][data-accent="${a}"]`),
      `missing light-calibrated accent selector: ${a}`
    )
  }
  // Default accent must be Electric Blue (#38BDF8 dark / #0284C7 light) — zero teal
  assert.ok(themeCss.includes('#38BDF8'), 'Electric Blue #38BDF8 should be the default dark accent')
  assert.ok(themeCss.includes('#0284C7'), 'Electric Blue #0284C7 should be the default light accent')
  assert.ok(!themeCss.includes('#4FD8DC'), 'teal #4FD8DC should be removed')
  assert.ok(!themeCss.includes('#5EC9CC'), 'teal #5EC9CC should be removed')
  assert.ok(!themeCss.includes('#0B7A83'), 'teal #0B7A83 should be removed')
  // Obsidian dark glass must stay pitch-neutral (no muddy #11151E / #192030 / #1F2739 blue wash)
  assert.ok(!themeCss.includes('#11151E'), 'muddy blue #11151E should be removed')
  assert.ok(!themeCss.includes('#192030'), 'muddy blue #192030 should be removed')
  assert.ok(!themeCss.includes('#1F2739'), 'muddy blue #1F2739 should be removed')
  // No purple vertical pane stripe
  assert.ok(!themeCss.includes('border-left: 2px solid rgba(167, 139, 250'), 'purple pane divider should be removed')
  // Dark glass blur & specular rim tokens present
  assert.ok(themeCss.includes('--glass-bg:'), 'missing --glass-bg token')
  assert.ok(themeCss.includes('--glass-rim:'), 'missing --glass-rim token')
  assert.ok(themeCss.includes('backdrop-filter: blur('), 'missing dark-glass backdrop blur')
  // Preserve Nixmas test contract
  assert.ok(themeCss.includes('html[data-theme="nixmas"]'))
  assert.ok(themeCss.includes('.oaw-snow-canvas'))
})

test('index.html initializes Aitherium Engineering Dark Glass + Aither Electric Blue defaults for zero-flash first paint', () => {
  assert.match(indexHtml, /data-surface="obsidian"/)
  assert.match(indexHtml, /data-accent="aither"/)
  assert.match(indexHtml, /data-scheme="dark"/)
})

test('workspace-3pane.js uses semantic CSS tokens and observes data-surface & data-accent', () => {
  assert.ok(paneJs.includes('"data-surface"'), 'workspace-3pane.js should observe data-surface')
  assert.ok(paneJs.includes('"data-accent"'), 'workspace-3pane.js should observe data-accent')
  assert.ok(!paneJs.includes('.oaw3-hood{margin:0 0 12px;background:#07080B'), 'hood should use semantic CSS vars')
  assert.ok(!paneJs.includes('.oaw3-h3{margin:14px 0 6px;font-size:13.5px;font-weight:750;letter-spacing:.02em;color:#F8FAFC'), 'h3 should use var(--ink)')
})

test('openaw-themes.js supports independent Surface + Accent switching and legacy setTheme()', () => {
  const attrs = {}
  const storage = new Map()
  const events = []
  const sandbox = {
    window: {
      location: { search: '', pathname: '/' },
      matchMedia: () => ({ matches: false }),
      dispatchEvent: (ev) => events.push(ev),
      addEventListener: () => {},
      removeEventListener: () => {},
      innerWidth: 1440,
      innerHeight: 900,
      devicePixelRatio: 1,
    },
    document: {
      readyState: 'loading',
      documentElement: {
        setAttribute: (k, v) => { attrs[k] = v },
        getAttribute: (k) => attrs[k] || null,
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      createElement: () => ({ setAttribute: () => {}, classList: { add: () => {}, remove: () => {} }, getContext: () => null }),
      body: { appendChild: () => {} },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    URLSearchParams,
    CustomEvent: class CustomEvent {
      constructor(type, init) { this.type = type; this.detail = init && init.detail }
    },
  }
  sandbox.window.window = sandbox.window
  sandbox.window.document = sandbox.document
  vm.runInNewContext(themeJs, sandbox)

  const api = sandbox.window.OpenAWThemes
  assert.ok(api, 'window.OpenAWThemes should be exposed')
  assert.equal(api.getSurface(), 'obsidian')
  assert.equal(api.getAccent(), 'aither')
  assert.equal(attrs['data-surface'], 'obsidian')
  assert.equal(attrs['data-accent'], 'aither')
  assert.equal(attrs['data-scheme'], 'dark')

  // Switch surface to papyrus while keeping aither accent
  api.setSurface('papyrus')
  assert.equal(api.getSurface(), 'papyrus')
  assert.equal(api.getAccent(), 'aither')
  assert.equal(attrs['data-scheme'], 'light')
  assert.equal(attrs['data-surface'], 'papyrus')
  assert.equal(attrs['data-accent'], 'aither')

  // Switch accent to hearth without altering papyrus surface
  api.setAccent('hearth')
  assert.equal(api.getSurface(), 'papyrus')
  assert.equal(api.getAccent(), 'hearth')
  assert.equal(attrs['data-surface'], 'papyrus')
  assert.equal(attrs['data-accent'], 'hearth')
  assert.equal(attrs['data-scheme'], 'light')

  // Switch surface to white and grey
  api.setSurface('white')
  assert.equal(attrs['data-surface'], 'white')
  assert.equal(attrs['data-scheme'], 'light')
  api.setSurface('grey')
  assert.equal(attrs['data-surface'], 'grey')
  assert.equal(attrs['data-scheme'], 'dark')

  // Legacy setTheme('frost') preserves current surface while switching accent
  api.setTheme('frost')
  assert.equal(api.getSurface(), 'grey')
  assert.equal(api.getAccent(), 'frost')
  assert.equal(attrs['data-theme'], 'frost')

  assert.ok(events.length >= 4, 'openaw:themechange events should fire on surface/accent changes')
})
