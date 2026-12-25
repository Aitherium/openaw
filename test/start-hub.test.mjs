import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

globalThis.__OPENAW_START_NO_AUTO_INIT__ = true
const { TRACK_IDS, initialTrackFromUrl, initStartHub } = await import('../public/start.js')

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..')
const PUBLIC_DIR = join(REPO_ROOT, 'public')
const SRC_DIR = join(REPO_ROOT, 'src')

function makeElement({ id = '', tag = 'div', classes = [], dataset = {}, hidden = false } = {}) {
  const attrs = new Map()
  const listeners = new Map()
  const classSet = new Set(classes)
  return {
    id,
    tagName: tag.toUpperCase(),
    dataset: { ...dataset },
    hidden,
    checked: false,
    textContent: '',
    tabIndex: 0,
    focused: false,
    classList: {
      add: (c) => classSet.add(c),
      remove: (c) => classSet.delete(c),
      contains: (c) => classSet.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) { classSet.delete(c); return false }
          classSet.add(c); return true
        }
        if (force) classSet.add(c)
        else classSet.delete(c)
        return Boolean(force)
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)) },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    dispatch(type, ev = {}) {
      for (const fn of listeners.get(type) || []) fn(ev)
    },
    focus() { this.focused = true },
    querySelectorAll() { return [] },
  }
}

function makeStartHubDom({ search = '', hash = '', includeNonTrackPanel = false } = {}) {
  const tabs = TRACK_IDS.map((id, i) => makeElement({
    id: `tab-${id}`,
    tag: 'button',
    classes: i === 0 ? ['track-tab', 'is-active'] : ['track-tab'],
    dataset: { track: id },
  }))
  const trackPanels = TRACK_IDS.map((id, i) => makeElement({
    id: `panel-${id}`,
    tag: 'article',
    classes: ['track-panel'],
    dataset: { track: id },
    hidden: i !== 0,
  }))
  const nonTrackPanel = includeNonTrackPanel
    ? makeElement({
        id: 'task-engineering-stack',
        tag: 'section',
        classes: ['track-panel'],
        dataset: {},
        hidden: false,
      })
    : null
  const allPanels = nonTrackPanel ? [nonTrackPanel, ...trackPanels] : trackPanels
  const toast = makeElement({ id: 'toast', hidden: true })
  const byId = new Map([
    ...tabs.map((el) => [el.id, el]),
    ...allPanels.map((el) => [el.id, el]),
    ['toast', toast],
  ])
  const store = new Map()
  const winListeners = new Map()
  const win = {
    location: { search, hash },
    history: {
      replaceState(_s, _t, nextHash) {
        win.location.hash = nextHash
      },
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, [])
      winListeners.get(type).push(fn)
    },
    dispatch(type, ev = {}) {
      for (const fn of winListeners.get(type) || []) fn(ev)
    },
  }
  const doc = {
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel === '.track-tab[data-track]') return tabs.filter((el) => Boolean(el.dataset.track))
      if (sel === '.track-tab') return tabs
      if (sel === '.track-panel[data-track]') return allPanels.filter((el) => Boolean(el.dataset.track))
      if (sel === '.track-panel') return allPanels
      if (sel === 'input[type="checkbox"][data-step]') return []
      if (sel === '.copy-btn[data-copy]') return []
      return []
    },
  }
  return { doc, win, tabs, trackPanels, nonTrackPanel }
}

test('OAW-01: public/start.html declares all 5 [data-track] panels and start.js switches tracks cleanly', () => {
  const startHtml = readFileSync(join(PUBLIC_DIR, 'start.html'), 'utf8')
  const startJs = readFileSync(join(PUBLIC_DIR, 'start.js'), 'utf8')

  // Production selector must be scoped to [data-track], never bare .track-panel
  assert.ok(startJs.includes("querySelectorAll('.track-tab[data-track]')"))
  assert.ok(startJs.includes("querySelectorAll('.track-panel[data-track]')"))
  assert.equal(startJs.includes("querySelectorAll('.track-panel')"), false)

  for (const id of TRACK_IDS) {
    assert.ok(startHtml.includes(`id="panel-${id}"`), `public/start.html missing panel-${id}`)
    assert.ok(startHtml.includes(`data-track="${id}"`), `public/start.html missing data-track="${id}"`)
  }

  // Default load -> zero-code
  const dom1 = makeStartHubDom()
  const hub1 = initStartHub(dom1.doc, dom1.win)
  assert.equal(hub1.activeTrack, 'zero-code')
  assert.equal(dom1.doc.getElementById('panel-zero-code').hidden, false)
  assert.equal(dom1.doc.getElementById('panel-smb').hidden, true)
  assert.equal(dom1.doc.getElementById('tab-zero-code').getAttribute('aria-selected'), 'true')
  assert.equal(dom1.doc.getElementById('tab-smb').getAttribute('aria-selected'), 'false')

  // Hash selection (#track=partner)
  assert.equal(initialTrackFromUrl({ location: { search: '', hash: '#track=partner' } }), 'partner')
  const dom2 = makeStartHubDom({ hash: '#track=partner' })
  const hub2 = initStartHub(dom2.doc, dom2.win)
  assert.equal(hub2.activeTrack, 'partner')
  assert.equal(dom2.doc.getElementById('panel-partner').hidden, false)
  assert.equal(dom2.doc.getElementById('panel-zero-code').hidden, true)
  assert.equal(dom2.doc.getElementById('tab-partner').getAttribute('aria-selected'), 'true')

  // Query selection (?track=builder)
  assert.equal(initialTrackFromUrl({ location: { search: '?track=builder', hash: '' } }), 'builder')
  const dom3 = makeStartHubDom({ search: '?track=builder' })
  const hub3 = initStartHub(dom3.doc, dom3.win)
  assert.equal(hub3.activeTrack, 'builder')
  assert.equal(dom3.doc.getElementById('panel-builder').hidden, false)
  assert.equal(dom3.doc.getElementById('panel-partner').hidden, true)
})

test('OAW-01: non-track .track-panel (#task-engineering-stack without data-track) stays visible across all track switches', () => {
  const dom = makeStartHubDom({ includeNonTrackPanel: true })
  const hub = initStartHub(dom.doc, dom.win)

  assert.equal(dom.nonTrackPanel.hidden, false, '#task-engineering-stack must stay visible on initial load')

  for (const id of ['smb', 'partner', 'builder', 'cto', 'zero-code']) {
    hub.selectTrack(id)
    assert.equal(dom.nonTrackPanel.hidden, false, `#task-engineering-stack must stay visible after switching to ${id}`)
    assert.equal(dom.doc.getElementById(`panel-${id}`).hidden, false)
    for (const other of TRACK_IDS.filter((t) => t !== id)) {
      assert.equal(dom.doc.getElementById(`panel-${other}`).hidden, true)
    }
  }
  // OAW-01 defense-in-depth: stray empty data-track="" tab must not enter arrow-key navigation
  const strayTab = makeElement({ id: 'tab-stray', tag: 'button', classes: ['track-tab'], dataset: { track: '' } })
  const domWithStray = makeStartHubDom({ includeNonTrackPanel: true })
  const origQsa = domWithStray.doc.querySelectorAll
  domWithStray.doc.querySelectorAll = (sel) => {
    const res = origQsa(sel)
    if (sel === '.track-tab[data-track]') return [...res, strayTab]
    return res
  }
  const hubWithStray = initStartHub(domWithStray.doc, domWithStray.win)
  assert.equal(hubWithStray.tabs.length, TRACK_IDS.length, 'stray empty data-track tab must be excluded from tabs')
  domWithStray.tabs[0].dispatch('keydown', { key: 'ArrowLeft', preventDefault() {} })
  assert.equal(domWithStray.doc.getElementById('panel-cto').hidden, false, 'ArrowLeft from zero-code must activate panel-cto, skipping empty data-track tab')
  assert.equal(domWithStray.doc.getElementById('tab-cto').getAttribute('aria-selected'), 'true')
  assert.equal(domWithStray.doc.getElementById('tab-cto').focused, true)
  assert.equal(domWithStray.win.location.hash, '#track=cto')
})

test('OAW-02/05/06/07/08/09 & Contracts §§3-5: static portal, Turnstile wiring, command, release, deploy-preview, and case-insensitive §5 hygiene', () => {
  const startHtml = readFileSync(join(PUBLIC_DIR, 'start.html'), 'utf8')
  const partnersHtml = readFileSync(join(PUBLIC_DIR, 'partners.html'), 'utf8')
  const copilotHtml = readFileSync(join(PUBLIC_DIR, 'copilot.html'), 'utf8')
  const copilotJs = readFileSync(join(SRC_DIR, 'workspace-copilot.js'), 'utf8')
  const blogsJs = readFileSync(join(SRC_DIR, 'workspace-blogs.js'), 'utf8')
  const grantdeskJs = readFileSync(join(SRC_DIR, 'workspace-grantdesk.js'), 'utf8')
  const mcpCatalog = readFileSync(join(PUBLIC_DIR, 'data', 'mcp-catalog.json'), 'utf8')
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  const deployPreview = readFileSync(join(REPO_ROOT, 'scripts', 'deploy-preview.sh'), 'utf8')
  const workerJs = readFileSync(join(SRC_DIR, 'worker.js'), 'utf8')
  const ecoCatalog = readFileSync(join(PUBLIC_DIR, 'ecosystem-catalog.js'), 'utf8')
  const pkgJson = readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')

  // OAW-02: No login-walled get.aitherium.com scripts and no `aitherium.com/install.sh | sh`
  for (const [name, content] of [
    ['public/start.html', startHtml],
    ['public/app.js', appJs],
    ['src/worker.js', workerJs],
  ]) {
    assert.equal(content.includes('get.aitherium.com/start.sh'), false, `${name} must not link get.aitherium.com/start.sh`)
    assert.equal(content.includes('get.aitherium.com/awnix.ps1'), false, `${name} must not link get.aitherium.com/awnix.ps1`)
    assert.equal(content.includes('aitherium.com/install.sh | sh'), false, `${name} must pipe install.sh to bash, not sh`)
  }
  assert.ok(startHtml.includes('irm https://a30.run/goodbye | iex'))
  assert.ok(startHtml.includes('irm https://a30.run/awsh | iex'))
  assert.ok(startHtml.includes('curl -fsSL https://aitherium.com/install.sh | bash'))
  assert.ok(startHtml.includes('curl -fsSL https://a30.sh/awsh | bash'))

  // OAW-05: No phantom adk partner room init, no nonexistent awwall --policy client.yaml, canonical opencopilot-dev slug
  assert.equal(startHtml.includes('adk partner room init'), false)
  assert.equal(startHtml.includes('awwall check --policy client.yaml'), false)
  assert.equal(partnersHtml.includes('awwall check --policy client.yaml'), false)
  assert.ok(copilotJs.includes('awpack: "opencopilot-dev"'))
  assert.ok(copilotJs.includes('adk pack install opencopilot-dev && adk pack enable opencopilot-dev'))
  assert.equal(copilotJs.includes('pip install aither-adk'), false)
  assert.ok(copilotHtml.includes('adk pack install opencopilot-dev &amp;&amp; adk pack enable opencopilot-dev'))
  assert.equal(copilotHtml.includes('pip install aither-adk'), false)

  // OAW-06: public/app.js must genuinely implement mountTurnstileIfVisible (never an empty stub),
  //         unhide #turnstile, pass turnstile_action, and check cf-turnstile-response on #si-form submit
  assert.equal(/function\s+mountTurnstileIfVisible\s*\(\s*\)\s*\{\s*\}/.test(appJs), false, 'mountTurnstileIfVisible must not be an empty stub')
  assert.ok(appJs.includes('window.turnstile.render('), 'public/app.js must call window.turnstile.render')
  assert.ok(appJs.includes('box.hidden = false'), 'public/app.js must unhide #turnstile when site key is configured')
  assert.ok(appJs.includes('API.cfg.turnstile_action'), 'public/app.js must pass API.cfg.turnstile_action to turnstile.render')
  assert.ok(appJs.includes('[name="cf-turnstile-response"]'), 'public/app.js must check cf-turnstile-response before submitting #si-form')

  // OAW-07: No mock permalink toast, no hardcoded production openaw.org GitHub guard
  assert.equal(appJs.includes('Permalink copied (mock URL)'), false)
  assert.equal(appJs.includes('bound to production <b>openaw.org</b>'), false)

  // OAW-08: deploy-preview.sh has no private monorepo secret helper, uses --env preview on --dry-run, rejects empty token; python3 in package.json
  assert.equal(deployPreview.includes('AitherOS/dev/tools/aither_secret.py'), false)
  assert.ok(deployPreview.includes('deploy --env preview --dry-run'))
  assert.ok(deployPreview.includes('if [ -z "$CLOUDFLARE_API_TOKEN" ]'))
  assert.equal(pkgJson.includes('python3.11'), false)

  // OAW-09 & survey_1 #12: No Aitherium/awdesk/releases and no stale aither-android-v0.5.2
  for (const [name, content] of [
    ['public/app.js', appJs],
    ['src/worker.js', workerJs],
    ['public/ecosystem-catalog.js', ecoCatalog],
  ]) {
    assert.equal(content.includes('Aitherium/awdesk/releases'), false, `${name} must use Aitherium/aitheros-ui/releases`)
  }
  assert.equal(appJs.includes('aither-android-v0.5.2'), false)

  // Contract §5: case-insensitive forbidden owner-infrastructure token sweep across key runtime/data files
  const forbiddenOwnerPatterns = [
    /optiplex/i,
    /\bwzns\b/i,
    /\bgarg0\b/i,
    /tnt_garg/i,
    /\bawnix0\b/i,
    /spark\.local/i,
    /desktop-wsl/i,
    /aitheros-fresh/i,
    /aither_secret\.py/i,
    /192\.168\.0\.33/,
    /192\.168\.1\.112/,
    /192\.168\.1\.121/,
    /100\.64\.0\.(1|2|8|31)\b/,
    /dgx-spark/i,
    /tenant=\\"garg\\"/i,
    /5090 pc/i,
  ]
  for (const [name, content] of [
    ['public/data/mcp-catalog.json', mcpCatalog],
    ['src/workspace-blogs.js', blogsJs],
    ['src/workspace-grantdesk.js', grantdeskJs],
    ['src/worker.js', workerJs],
    ['public/app.js', appJs],
    ['public/start.html', startHtml],
    ['public/partners.html', partnersHtml],
    ['scripts/deploy-preview.sh', deployPreview],
  ]) {
    for (const pat of forbiddenOwnerPatterns) {
      assert.equal(pat.test(content), false, `${name} matched forbidden §5 pattern ${pat}`)
    }
  }

  // Zero malformed `&gt` entities (missing trailing semicolon) across all public/*.html
  for (const file of readdirSync(PUBLIC_DIR).filter((f) => f.endsWith('.html'))) {
    const html = readFileSync(join(PUBLIC_DIR, file), 'utf8')
    assert.equal(/&gt(?![;a-zA-Z0-9#])/.test(html), false, `public/${file} contains malformed &gt entity`)
  }
})

test('T1-OAW-04 regression: public/ awpack pack commands always include git clone prerequisite and Tier 1 portal hygiene holds', async () => {
  const publicFiles = readdirSync(PUBLIC_DIR)
    .filter((f) => f.endsWith('.html') || f.endsWith('.js'))
    .sort()

  for (const file of publicFiles) {
    const content = readFileSync(join(PUBLIC_DIR, file), 'utf8')
    const lines = content.split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (line.includes('./awpack/packs/')) {
        assert.match(
          line,
          /git\s+clone\b[^\n]*awpack/i,
          `public/${file}:${i + 1} references ./awpack/packs/ without git clone prerequisite`,
        )
      }
    }
  }

  const { ECOSYSTEM_CATALOG } = await import('../public/ecosystem-catalog.js')
  assert.ok(Array.isArray(ECOSYSTEM_CATALOG.packs) && ECOSYSTEM_CATALOG.packs.length > 0)

  const packsById = new Map(ECOSYSTEM_CATALOG.packs.map((pack) => [pack.id, pack]))
  for (const pack of ECOSYSTEM_CATALOG.packs) {
    const install = String(pack.install || '')
    if (!install.includes('./awpack/packs/')) continue
    const cloneMatch = install.match(/git\s+clone\b[^\n]*Aitherium\/awpack/i)
    assert.ok(cloneMatch, `pack ${pack.id} references ./awpack/packs/ without cloning Aitherium/awpack`)
    assert.ok(
      cloneMatch.index < install.indexOf('./awpack/packs/'),
      `pack ${pack.id} must clone Aitherium/awpack before referencing ./awpack/packs/`,
    )
  }

  for (const id of ['bead-space', 'openaw', 'ps5-bridge']) {
    const pack = packsById.get(id)
    assert.ok(pack, `expected pack ${id} in ECOSYSTEM_CATALOG.packs`)
    assert.ok(
      pack.install.includes('git clone --depth 1 https://github.com/Aitherium/awpack.git'),
      `pack ${id} must include shallow Aitherium/awpack clone`,
    )
    assert.ok(
      pack.install.includes(`adk pack enable ./awpack/packs/${id}`),
      `pack ${id} must use canonical adk pack enable ./awpack/packs/${id}`,
    )
    assert.equal(
      pack.install.includes(`adk pack install ./awpack/packs/${id}`),
      false,
      `pack ${id} must not use broken bare adk pack install ./awpack/packs/${id}`,
    )
  }

  const portalFiles = [
    ...readdirSync(PUBLIC_DIR)
      .filter((f) => f.endsWith('.html'))
      .sort(),
    'ecosystem-catalog.js',
  ]
  for (const file of portalFiles) {
    const content = readFileSync(join(PUBLIC_DIR, file), 'utf8')
    assert.equal(/\badk\s+partner\b/.test(content), false, `public/${file} must not advertise phantom adk partner`)
    assert.equal(content.includes('get.aitherium.com/start.sh'), false, `public/${file} must not reference get.aitherium.com/start.sh`)
    assert.equal(content.includes('get.aitherium.com/awnix.ps1'), false, `public/${file} must not reference get.aitherium.com/awnix.ps1`)
    assert.equal(content.includes('Aitherium/awdesk/releases'), false, `public/${file} must not reference Aitherium/awdesk/releases`)
    assert.equal(content.includes('v1.9.16'), false, `public/${file} must not reference stale v1.9.16`)
  }
})

