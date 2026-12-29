// node --test cloudflare/openaw-app/test/os-workstation-ui.test.mjs
// Static contract checks for the AitherOS Online Personal Workstation, AitherBrowser panel,
// and the gated __browser__ Space tab (runtime behaviour is covered by the Playwright harness).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const pub = (f) => fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', f), 'utf8')
const src = (f) => fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', f), 'utf8')
const osJs = pub('os-workstation.js')
const appJs = pub('app.js')
const indexHtml = pub('index.html')

test('Workstation + AitherBrowser use theme variables only (0 hardcoded hex colors)', () => {
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(osJs), false)
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(pub('dev-panel.js')), false)
})

test('All frontend mutations send X-OpenAW-CSRF: 1 and no inline handlers are emitted', () => {
  assert.match(osJs, /hdrs\["X-OpenAW-CSRF"\] = "1"/)
  assert.equal(/\son[a-z]+="/i.test(osJs), false, 'no inline on*="" handlers (strict CSP)')
  assert.equal(/innerHTML\s*=\s*[^"';]*\+/.test(osJs.replace(/md\.innerHTML = mdApi\.render\([^)]*\)/, '')), false, 'no string-concatenated innerHTML in os-workstation.js')
})

test('Personal Workstation exposes the daily windows + Company Space windows and a real WM', () => {
  for (const k of ['browser', 'nexus', 'sense', 'aeon', 'beam', 'term', 'notes', 'ai', 'vault']) assert.match(osJs, new RegExp(`WS_PERSONAL_KINDS = \\[[^\\]]*"${k}"`))
  for (const k of ['room', 'repos', 'tunnels', 'tasks', 'docs']) assert.match(osJs, new RegExp(`WS_COMPANY_KINDS = \\[[^\\]]*"${k}"`))
  for (const needle of ['function minimize(', 'function toggleMax(', 'function closeWindow(', 'function setLayout(', '"1up", "split", "grid"', 'oaw-os-wm-v1:', 'oaw-wm-dock']) {
    assert.ok(osJs.includes(needle), `missing WM piece ${needle}`)
  }
  assert.match(osJs, /Personal Workstation · Private/)
  assert.match(osJs, /COMPANY_ONLY_APPS = \{[^}]*room: 1[^}]*\}/)
  assert.match(osJs, /var scope = mode === "personal" \? "personal" : "space:" \+ slug/)
  assert.ok(osJs.includes('window.OpenAWWorkstation = {'))
})

test('Windows call the scoped backend APIs (notes / chat / vault / browser) with honest edge failure handling', () => {
  for (const p of ['/api/os/notes', '/api/os/chat/threads', '/api/os/vault', '/api/browser/config', '/api/browser/session', '/api/browser/bookmarks']) {
    assert.ok(osJs.includes(p), `missing ${p}`)
  }
  assert.match(osJs, /no reply was generated/)
  assert.match(osJs, /session_expired/)
  assert.ok(osJs.includes('window.OpenAWMarkdown'), 'notes preview uses the XSS-safe markdown core')
})

test('AitherBrowser UI only emits whitelisted actions with 160ms keystroke coalescing', () => {
  const used = [...osJs.matchAll(/action: "([a-z]+)"/g)].map((m) => m[1])
  const allowed = new Set(['goto', 'back', 'forward', 'reload', 'click', 'dblclick', 'scroll', 'type', 'press', 'wait'])
  assert.ok(used.length >= 8)
  for (const a of used) assert.ok(allowed.has(a), `non-whitelisted action ${a}`)
  assert.match(osJs, /setTimeout\(flushTyping, 160\)/)
  assert.ok(src('workspace-browser.js').includes('dblclick'), 'server whitelist present')
})

test('Space __browser__, __nexus__, __sense__, __chat__, __aeon__ tabs are install-gated and __os__ opens the Workstation', () => {
  assert.match(appJs, /function browserAppInstalled\(slug\)/)
  assert.match(appJs, /browserAppInstalled\(slug\) \|\| state\.channel === "__browser__" \? \{ id: "__browser__"/)
  assert.match(appJs, /data-act="installbrowserapp"/)
  assert.match(appJs, /app_slug: "aitherbrowser"/)
  assert.match(appJs, /OpenAWBrowserPanel\.mount\(bMount, \{ scope: "space:" \+ bSlug/)
  assert.match(appJs, /OpenAWSensePanel\.mount\(sMount, \{ scope: "space:" \+ sSlug/)
  assert.match(appJs, /OpenAWChatPanel\.mount\(cMount, \{ scope: "space:" \+ cSlug/)
  assert.match(appJs, /OpenAWAeonPanel\.mount\(aMount, \{ scope: "space:" \+ aSlug/)
  assert.match(appJs, /__os__: "workstation"/)
  assert.match(appJs, /reqC === "browser" \|\| reqC === "__browser__"/)
  assert.match(appJs, /state\.channel === "__os__" \|\| state\.channel === "__browser__" \|\| state\.channel === "__nexus__" \|\| state\.channel === "__sense__" \|\| state\.channel === "__chat__" \|\| state\.channel === "__aeon__"/)
  assert.match(indexHtml, /os-workstation\.js\?v=20261228am/)
})
