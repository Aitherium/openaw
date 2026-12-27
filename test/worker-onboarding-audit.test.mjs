import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import worker, { handleCloudCheckoutProxy } from '../src/worker.js'
import { ECOSYSTEM_CATALOG } from '../public/ecosystem-catalog.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const APP_ROOT = join(__dirname, '..')
const PUBLIC_DIR = join(APP_ROOT, 'public')
const SRC_DIR = join(APP_ROOT, 'src')
const MONOREPO_ROOT = join(APP_ROOT, '..', '..')

const BASE_ENV = {
  APP_ORIGIN: 'https://www.openaw.org',
  API_ORIGIN: 'https://api.aitherium.com',
}

// Verified static fallback allowlist of real top-level `adk` subcommands so this
// test also passes standalone inside the mirrored `Aitherium/openaw` repository
// where `../../../awdk/adk/cli.py` is not present.
const STATIC_ADK_COMMANDS = new Set([
  'grid', 'agents', 'start', 'init', 'new', 'run', 'image', 'up', 'publish-preflight',
  'bonsai-local', 'sandbox', 'down', 'reregister', 'stack', 'wizard', 'register',
  'login', 'license', 'pair', 'whoami', 'logout', 'ambient', 'x-session', 'decide',
  'storage', 'family-drive', 'bricks', 'lookout', 'mothership', 'discover', 'catalog',
  'mobile', 'link', 'autoupdate', 'harness', 'fusion', 'claude-model', 'claude-account',
  'claude', 'antigravity', 'agent-prompt', 'connect', 'setup-all', 'setup', 'ui',
  'agent', 'chat', 'invoke', 'aeon', 'create-app', 'deploy', 'ssh', 'ssh-cert',
  'workspace', 'onboard', 'bot', 'enroll', 'rc', 'devices', 'host', 'integrate',
  'index', 'test', 'status', 'publish', 'admin', 'disconnect', 'relay', 'backend',
  'keys', 'secret', 'vault', 'voice', 'approvals', 'join', 'mesh', 'volunteer',
  'intel', 'routing', 'costs', 'tools', 'quickstart', 'quickstart-local', 'backup',
  'ingest', 'doctor', 'gobbonet', 'gateway', 'cron', 'skills', 'addon', 'component',
  'components', 'install', 'packs', 'teleport', 'contribute', 'pack', 'creator',
  'fleet', 'instance', 'desk', 'support', 'explore', 'upgrade', 'soul', 'doc', 'mcp',
  'eval', 'acp', 'shell', 'platform', 'listen', 'sync', 'train', 'jobs', 'briefs',
  'notebook', 'wm', 'graph', 'baseline', 'tui',
  // Dynamically registered in awdk/adk/cli.py via helper modules:
  'byok', 'enterprise', 'forge', 'brain', 'tier', 'awzeal', 'mail', 'gpu', 'inference', 'vs', 'free-cloud', 'solve',
])

const FORBIDDEN_ADK_COMMANDS = new Set(['business', 'partner', 'eject', 'daemon', 'ide', 'search'])

function loadVerifiedAdkCommands() {
  const cliPath = join(MONOREPO_ROOT, 'awdk', 'adk', 'cli.py')
  if (!existsSync(cliPath)) return STATIC_ADK_COMMANDS
  const cliSrc = readFileSync(cliPath, 'utf8')
  const cmds = new Set([
    // Dynamically registered parsers imported into cli.py:
    'byok', 'enterprise', 'forge', 'brain', 'tier', 'awzeal', 'mail', 'gpu', 'inference', 'vs', 'free-cloud', 'solve',
  ])
  for (const m of cliSrc.matchAll(/sub\.add_parser\(\s*["']([a-z0-9][a-z0-9_-]*)["']/g)) {
    cmds.add(m[1])
  }
  for (const m of cliSrc.matchAll(/aliases=\[([^\]]+)\]/g)) {
    for (const a of m[1].matchAll(/["']([a-z0-9][a-z0-9_-]*)["']/g)) {
      cmds.add(a[1])
    }
  }
  return cmds
}

function makeMockElement({ id = '', classes = [], dataset = {}, attrs = {}, hidden = false } = {}) {
  const classSet = new Set(classes)
  const attrMap = new Map(Object.entries(attrs))
  const listeners = new Map()
  return {
    id,
    dataset: { ...dataset },
    hidden,
    checked: false,
    textContent: '',
    tabIndex: 0,
    classList: {
      add: (c) => classSet.add(c),
      remove: (c) => classSet.delete(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) classSet.delete(c)
          else classSet.add(c)
        } else if (force) {
          classSet.add(c)
        } else {
          classSet.delete(c)
        }
      },
      contains: (c) => classSet.has(c),
    },
    setAttribute: (k, v) => attrMap.set(k, String(v)),
    getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, [])
      listeners.get(ev).push(fn)
    },
    dispatch: (ev, payload = {}) => {
      for (const fn of listeners.get(ev) || []) fn(payload)
    },
    querySelectorAll: () => [],
    focus: () => {},
  }
}

test('OAW-01: start.js keeps #task-engineering-stack visible on initial load and across every track switch', () => {
  const startHtml = readFileSync(join(PUBLIC_DIR, 'start.html'), 'utf8')
  const startJs = readFileSync(join(PUBLIC_DIR, 'start.js'), 'utf8')

  assert.ok(startHtml.includes('id="task-engineering-stack"'), 'start.html must contain #task-engineering-stack')
  assert.ok(
    startJs.includes(".track-panel[data-track]"),
    'start.js must select .track-panel[data-track] so untagged panels are not hidden',
  )

  const trackIds = ['zero-code', 'smb', 'partner', 'builder', 'cto']
  const teSection = makeMockElement({
    id: 'task-engineering-stack',
    classes: ['track-panel'],
    hidden: false,
  })
  const trackPanels = trackIds.map((id, i) =>
    makeMockElement({
      id: `panel-${id}`,
      classes: ['track-panel'],
      dataset: { track: id },
      hidden: i !== 0,
    }),
  )
  const trackTabs = trackIds.map((id, i) =>
    makeMockElement({
      id: `tab-${id}`,
      classes: i === 0 ? ['track-tab', 'is-active'] : ['track-tab'],
      dataset: { track: id },
    }),
  )
  const allTrackPanelClass = [teSection, ...trackPanels]
  const toastEl = makeMockElement({ id: 'toast', hidden: true })
  const byId = new Map([
    [teSection.id, teSection],
    [toastEl.id, toastEl],
    ...trackPanels.map((p) => [p.id, p]),
    ...trackTabs.map((t) => [t.id, t]),
  ])

  const mockDocument = {
    querySelectorAll: (sel) => {
      if (sel === '.track-tab') return trackTabs
      if (sel === '.track-panel') return allTrackPanelClass
      if (sel === '.track-panel[data-track]') return trackPanels
      return []
    },
    querySelector: () => null,
    getElementById: (id) => byId.get(id) || null,
    addEventListener: () => {},
  }

  const mockHistory = { replaceState: () => {} }
  const mockLocation = { search: '', hash: '', pathname: '/start' }
  const sandbox = {
    document: mockDocument,
    window: {
      location: mockLocation,
      history: mockHistory,
      addEventListener: () => {},
    },
    history: mockHistory,
    location: mockLocation,
    URLSearchParams,
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { clipboard: { writeText: async () => {} } },
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(startJs, sandbox, { filename: 'public/start.js' })

  // On initial load, #task-engineering-stack MUST remain visible!
  assert.equal(teSection.hidden, false, '#task-engineering-stack must NOT be hidden on load')
  assert.equal(trackPanels[0].hidden, false, 'default zero-code panel should be visible')
  for (const p of trackPanels.slice(1)) {
    assert.equal(p.hidden, true, `non-default panel ${p.id} should start hidden`)
  }

  // Click through every track tab and confirm #task-engineering-stack stays visible
  for (let i = 0; i < trackTabs.length; i++) {
    trackTabs[i].dispatch('click')
    assert.equal(teSection.hidden, false, `#task-engineering-stack must stay visible after switching to ${trackIds[i]}`)
    for (let j = 0; j < trackPanels.length; j++) {
      assert.equal(trackPanels[j].hidden, j !== i, `panel ${trackIds[j]} visibility mismatch when ${trackIds[i]} selected`)
    }
  }
})

test('OAW-02: pro.html has zero inline executable scripts and delegates to external /pro.js with same-origin checkout API', () => {
  const proHtml = readFileSync(join(PUBLIC_DIR, 'pro.html'), 'utf8')
  const proJs = readFileSync(join(PUBLIC_DIR, 'pro.js'), 'utf8')

  const scriptTags = [...proHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  assert.ok(scriptTags.length >= 2, 'pro.html should include constellation-bar.js and pro.js')
  for (const [, attrs, body] of scriptTags) {
    assert.ok(/\bsrc\s*=\s*["']/.test(attrs), `inline <script> forbidden by strict CSP in pro.html: ${attrs}`)
    assert.equal(body.trim(), '', 'external <script> tags in pro.html must have empty bodies')
  }
  assert.ok(proHtml.includes('<script defer src="/pro.js"></script>'), 'pro.html must load /pro.js')
  assert.ok(proJs.includes('"/api/v1/cloud/checkout"'), 'pro.js must post to same-origin /api/v1/cloud/checkout')
  assert.equal(proJs.includes('https://api.aitherium.com/api/v1/cloud/checkout'), false, 'pro.js must not call cross-origin api.aitherium.com directly')
})

test('OAW-02: pro.js allows https:// checkout redirects and rejects javascript: and http: URLs', async () => {
  const proJs = readFileSync(join(PUBLIC_DIR, 'pro.js'), 'utf8')

  async function runProCheckout(checkoutUrl) {
    const emailInput = makeMockElement({ id: 'pro-email' })
    emailInput.value = 'dev@example.org'
    const errBox = makeMockElement({ id: 'pro-error', hidden: true })
    const heroPrice = makeMockElement({ id: 'hero-price' })
    const heroUnit = makeMockElement({ id: 'hero-unit' })
    const heroBtn = makeMockElement({
      id: 'pro-checkout-btn',
      attrs: { 'data-plan': 'openaw_pro' },
    })
    heroBtn.disabled = false
    const billMonth = makeMockElement({ id: 'bill-month' })
    billMonth.style = {}
    const billYear = makeMockElement({ id: 'bill-year' })
    billYear.style = {}
    const addonPlutus = makeMockElement({ id: 'addon-plutus' })
    const addonSB = makeMockElement({ id: 'addon-shadowbroker' })
    const refBanner = makeMockElement({ id: 'ref-banner' })
    refBanner.style = {}

    const byId = new Map([
      ['pro-email', emailInput],
      ['pro-error', errBox],
      ['hero-price', heroPrice],
      ['hero-unit', heroUnit],
      ['pro-checkout-btn', heroBtn],
      ['bill-month', billMonth],
      ['bill-year', billYear],
      ['addon-plutus', addonPlutus],
      ['addon-shadowbroker', addonSB],
      ['ref-banner', refBanner],
    ])

    const mockLocation = { search: '', href: 'https://www.openaw.org/pro' }
    const sandbox = {
      URL,
      URLSearchParams,
      window: { location: mockLocation },
      document: {
        getElementById: (id) => byId.get(id) || null,
        querySelectorAll: (sel) => (sel === '[data-plan]' ? [heroBtn] : []),
      },
      fetch: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ checkout_url: checkoutUrl }),
      }),
    }

    vm.runInNewContext(proJs, sandbox, { filename: 'public/pro.js' })
    heroBtn.dispatch('click')
    // Flush async promise chain inside startCheckout
    await new Promise((resolve) => setImmediate(resolve))
    await new Promise((resolve) => setImmediate(resolve))
    return { href: mockLocation.href, errHidden: errBox.hidden, errText: errBox.textContent, btnDisabled: heroBtn.disabled }
  }

  const good = await runProCheckout('https://checkout.stripe.com/c/pay/cs_test_123')
  assert.equal(good.href, 'https://checkout.stripe.com/c/pay/cs_test_123')
  assert.equal(good.errHidden, true)

  const jsScheme = await runProCheckout('javascript:alert(1)')
  assert.equal(jsScheme.href, 'https://www.openaw.org/pro')
  assert.equal(jsScheme.errHidden, false)
  assert.equal(jsScheme.errText, 'Checkout returned an invalid redirect URL.')
  assert.equal(jsScheme.btnDisabled, false)

  const httpScheme = await runProCheckout('http://evil.example/')
  assert.equal(httpScheme.href, 'https://www.openaw.org/pro')
  assert.equal(httpScheme.errHidden, false)
  assert.equal(httpScheme.errText, 'Checkout returned an invalid redirect URL.')
  assert.equal(httpScheme.btnDisabled, false)
})

test('OAW-02: handleCloudCheckoutProxy enforces origin/content-type/size/header-stripping and cleanly proxies checkout', async () => {
  const url = new URL('https://www.openaw.org/api/v1/cloud/checkout')
  let rlHits = 0
  const env = {
    ...BASE_ENV,
    RL_WRITE: {
      limit: async ({ key }) => {
        rlHits += 1
        assert.ok(key.startsWith('checkout:'), `expected checkout rate-limit key, got ${key}`)
        return { success: true }
      },
    },
  }

  // 1. Cross-origin refused (403)
  const crossRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    env,
    url,
    async () => {
      throw new Error('should not call upstream')
    },
  )
  assert.equal(crossRes.status, 403)

  // 2. Missing origin & sec-fetch-site refused (403)
  const noOriginRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    env,
    url,
    async () => {
      throw new Error('should not call upstream')
    },
  )
  assert.equal(noOriginRes.status, 403)

  // 3. Non-JSON content-type refused (415)
  const badCtRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'text/plain' },
      body: 'plan_id=openaw_pro',
    }),
    env,
    url,
  )
  assert.equal(badCtRes.status, 415)

  // 4. Invalid JSON body refused (400)
  const badJsonRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json' },
      body: '{not-json',
    }),
    env,
    url,
  )
  assert.equal(badJsonRes.status, 400)

  // 5. Same-origin 200 passthrough + spoofable header stripping
  let capturedUrl = ''
  let capturedHeaders = null
  const okRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: {
        origin: 'https://www.openaw.org',
        'content-type': 'application/json',
        cookie: '__Host-oaw_session=secret-session',
        authorization: 'Bearer secret-token',
        'x-user-id': 'spoof-admin',
        'x-tenant-id': 'spoof-tenant',
        'x-user-scope-badges': 'admin',
      },
      body: JSON.stringify({ plan_id: 'openaw_pro', billing_interval: 'month' }),
    }),
    env,
    url,
    async (target, init) => {
      capturedUrl = String(target)
      capturedHeaders = new Headers(init.headers)
      return new Response(JSON.stringify({ checkout_url: 'https://checkout.stripe.com/c/pay/cs_test_123' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  )
  assert.equal(okRes.status, 200)
  assert.equal(okRes.headers.get('cache-control'), 'no-store')
  assert.equal(capturedUrl, 'https://api.aitherium.com/api/v1/cloud/checkout')
  assert.equal(capturedHeaders.get('cookie'), null)
  assert.equal(capturedHeaders.get('authorization'), null)
  assert.equal(capturedHeaders.get('x-user-id'), null)
  assert.equal(capturedHeaders.get('x-tenant-id'), null)
  assert.equal(capturedHeaders.get('x-user-scope-badges'), null)
  assert.equal(rlHits, 1)
  const okData = await okRes.json()
  assert.equal(okData.checkout_url, 'https://checkout.stripe.com/c/pay/cs_test_123')

  // 6. Upstream network failure -> clean 502 JSON
  const netErrRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    env,
    url,
    async () => {
      throw new Error('ECONNREFUSED')
    },
  )
  assert.equal(netErrRes.status, 502)
  assert.equal((await netErrRes.json()).error.code, 'upstream_unreachable')

  // 7. Upstream non-JSON HTML -> clean 502 JSON (no HTML leak)
  const htmlErrRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    env,
    url,
    async () => new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }),
  )
  assert.equal(htmlErrRes.status, 502)
  assert.equal((await htmlErrRes.json()).error.code, 'upstream_not_json')

  // 8. Upstream 422 JSON -> forwards status + error JSON cleanly
  const fourXxRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: 'unknown_plan' }),
    }),
    env,
    url,
    async () =>
      new Response(JSON.stringify({ error: 'invalid_plan', detail: 'Unknown plan_id' }), {
        status: 422,
        headers: { 'content-type': 'application/json' },
      }),
  )
  assert.equal(fourXxRes.status, 422)
  assert.equal((await fourXxRes.json()).error, 'invalid_plan')

  // 9. Worker router exposes POST /api/v1/cloud/checkout without requiring login
  const routedBadOrigin = await worker.fetch(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    BASE_ENV,
    {},
  )
  assert.equal(routedBadOrigin.status, 403)
  assert.equal((await routedBadOrigin.json()).error.code, 'bad_origin')

  // 10. Non-POST methods on /api/v1/cloud/checkout return 405 with Allow: POST
  const getRes = await worker.fetch(new Request(url, { method: 'GET' }), BASE_ENV, {})
  assert.equal(getRes.status, 405)
  assert.equal(getRes.headers.get('allow'), 'POST')
  assert.deepEqual(await getRes.json(), { error: 'method_not_allowed', detail: 'Use POST.' })

  // 11. Upstream 204, 304, and 307 redirects return 502 upstream_unexpected_status (never 500 crash or raw 3xx)
  for (const badStatus of [204, 205, 304, 307]) {
    const badRes = await handleCloudCheckoutProxy(
      new Request(url, {
        method: 'POST',
        headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json' },
        body: JSON.stringify({ plan_id: 'openaw_pro' }),
      }),
      env,
      url,
      async () => ({
        status: badStatus,
        headers: new Headers({
          'content-type': 'application/json',
          ...(badStatus === 307 ? { location: 'https://api.aitherium.com/login' } : {}),
        }),
        text: async () => (badStatus === 307 ? '{"redirect":true}' : ''),
      }),
    )
    assert.equal(badRes.status, 502, `upstream ${badStatus} must map to 502`)
    assert.equal((await badRes.json()).error.code, 'upstream_unexpected_status')
  }

  // 12. Content-Type prefix spoofing (application/json-evil) rejected with 415; charset parameter still accepted
  const spoofCtRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json-evil' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    env,
    url,
    async () => {
      throw new Error('should not call upstream on spoofed content-type')
    },
  )
  assert.equal(spoofCtRes.status, 415)
  assert.equal((await spoofCtRes.json()).error.code, 'bad_content_type')

  const charsetCtRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    env,
    url,
    async () =>
      new Response(JSON.stringify({ checkout_url: 'https://checkout.stripe.com/c/pay/cs_charset' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  )
  assert.equal(charsetCtRes.status, 200)

  // 13. Mid-stream upstream.text() timeout / TCP reset returns clean 502 JSON instead of unhandled 500
  const bodyTimeoutRes = await handleCloudCheckoutProxy(
    new Request(url, {
      method: 'POST',
      headers: { origin: 'https://www.openaw.org', 'content-type': 'application/json' },
      body: JSON.stringify({ plan_id: 'openaw_pro' }),
    }),
    env,
    url,
    async () => ({
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => {
        throw new DOMException('The operation timed out', 'TimeoutError')
      },
    }),
  )
  assert.equal(bodyTimeoutRes.status, 502)
  assert.equal((await bodyTimeoutRes.json()).error.code, 'upstream_unreachable')
})

test('OAW-03, OAW-08, OAW-10: zero get.aitherium.com, zero dead shadowbroker.aitherium.com, zero scraped CF scripts', () => {
  const publicFiles = readdirSync(PUBLIC_DIR).filter((f) => /\.(html|js)$/.test(f))
  for (const file of publicFiles) {
    const text = readFileSync(join(PUBLIC_DIR, file), 'utf8')
    assert.equal(text.includes('get.aitherium.com'), false, `public/${file} must not reference get.aitherium.com`)
    assert.equal(text.includes('shadowbroker.aitherium.com'), false, `public/${file} must not reference dead shadowbroker.aitherium.com`)
    assert.equal(text.includes('cloudflareinsights'), false, `public/${file} must not include scraped cloudflareinsights beacon`)
    assert.equal(text.includes('__CF$cv$params'), false, `public/${file} must not include scraped CF challenge script`)
  }

  for (const legalFile of ['terms.html', 'privacy.html']) {
    const html = readFileSync(join(PUBLIC_DIR, legalFile), 'utf8')
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    for (const [, attrs, body] of scripts) {
      assert.ok(/\bsrc\s*=\s*["']/.test(attrs), `${legalFile} must not contain inline <script>`)
      assert.equal(body.trim(), '', `${legalFile} external <script> must be empty`)
    }
  }

  // Also verify src/ has zero dead shadowbroker.aitherium.com links
  const scanDir = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name)
      if (ent.isDirectory()) scanDir(full)
      else if (ent.name.endsWith('.js')) {
        const text = readFileSync(full, 'utf8')
        assert.equal(text.includes('shadowbroker.aitherium.com'), false, `${full} must not reference dead shadowbroker.aitherium.com`)
      }
    }
  }
  scanDir(SRC_DIR)

  // Verify legacy cloudflare/openaw/public/start.html when running in monorepo
  const legacyStart = join(MONOREPO_ROOT, 'cloudflare', 'openaw', 'public', 'start.html')
  if (existsSync(legacyStart)) {
    const legacyText = readFileSync(legacyStart, 'utf8')
    assert.equal(legacyText.includes('get.aitherium.com'), false, 'legacy cloudflare/openaw/public/start.html must not reference get.aitherium.com')
  }
})

test('OAW-04 & OAW-05: every adk CLI snippet in public/*.html, app.js, and ecosystem-catalog.js is a real awdk command with zero local awpack/packs/ or client.yaml paths', async () => {
  const validAdk = loadVerifiedAdkCommands()
  const htmlFiles = readdirSync(PUBLIC_DIR).filter((f) => f.endsWith('.html'))

  function assertValidAdkCommands(sourceLabel, snippet) {
    for (const rawLine of String(snippet || '').split('\n')) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      for (const m of line.matchAll(/(?:^|[\s"'`;&|])adk\s+([a-z][a-z0-9_-]*)\b/g)) {
        const cmd = m[1]
        assert.equal(FORBIDDEN_ADK_COMMANDS.has(cmd), false, `${sourceLabel} uses nonexistent command: adk ${cmd}`)
        assert.ok(validAdk.has(cmd), `${sourceLabel} uses unverified command: adk ${cmd}`)
      }
    }
  }

  for (const file of htmlFiles) {
    const text = readFileSync(join(PUBLIC_DIR, file), 'utf8')
    assert.equal(text.includes('./awpack/packs/'), false, `public/${file} must not reference local ./awpack/packs/`)
    assert.equal(/(?:^|[\s"'`])awpack\/packs\//.test(text), false, `public/${file} must not reference local awpack/packs/ path`)
    assert.equal(text.includes('client.yaml'), false, `public/${file} must not reference nonexistent client.yaml`)

    // Inspect code tags and data-copy attributes for `adk <subcommand>`
    const snippets = [
      ...[...text.matchAll(/<code[^>]*>([\s\S]*?)<\/code>/gi)].map((m) => m[1]),
      ...[...text.matchAll(/data-copy=["']([^"']+)["']/gi)].map((m) => m[1]),
    ]
    for (const snippet of snippets) {
      assertValidAdkCommands(`public/${file}`, snippet)
    }
  }

  for (const jsFile of ['partners.js', 'core.js', 'ecosystem-catalog.js', 'app.js']) {
    const text = readFileSync(join(PUBLIC_DIR, jsFile), 'utf8')
    assert.equal(text.includes('./awpack/packs/'), false, `public/${jsFile} must not reference local ./awpack/packs/`)
    assert.equal(text.includes('awpack/packs/'), false, `public/${jsFile} must not reference local awpack/packs/`)
    assert.equal(text.includes('client.yaml'), false, `public/${jsFile} must not reference nonexistent client.yaml`)
    assert.equal(/(?:^|[\s"'`;&|])adk\s+(?:business|partner|eject|daemon|ide|search)\b/.test(text), false, `public/${jsFile} must not reference nonexistent adk commands`)
  }

  // Validate all installCmd entries in public/app.js against verified adk subcommands
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  for (const m of appJs.matchAll(/installCmd\s*:\s*["'`]([^"'`]+)["'`]/g)) {
    assertValidAdkCommands('public/app.js installCmd', m[1])
  }

  // Validate all ecosystem installCmd and pack install snippets in public/ecosystem-catalog.js
  for (const item of ECOSYSTEM_CATALOG.ecosystem || []) {
    if (item.installCmd) assertValidAdkCommands(`ecosystem-catalog.js ecosystem[${item.id}]`, item.installCmd)
  }
  for (const pack of ECOSYSTEM_CATALOG.packs || []) {
    if (pack.install) assertValidAdkCommands(`ecosystem-catalog.js packs[${pack.id}]`, pack.install)
  }

  // Verify live GET /api/partners/kit JSON contains zero local awpack/packs/ paths
  const kitRes = await worker.fetch(new Request('https://www.openaw.org/api/partners/kit'), BASE_ENV, {})
  assert.equal(kitRes.status, 200)
  const kitText = await kitRes.text()
  assert.equal(kitText.includes('awpack/packs/'), false, '/api/partners/kit JSON must not contain local awpack/packs/ paths')
})

test('OAW-09: wrangler.example.toml, _headers, package.json, and quarantined legacy wrangler.toml are clean', () => {
  const exampleToml = readFileSync(join(APP_ROOT, 'wrangler.example.toml'), 'utf8')
  for (const key of [
    'A30LINK_DB',
    'PLUTUS_TENANT_ROUTER_ORIGIN',
    'ZEROAUTHY_OIDC_ISSUER',
    'ZEROAUTHY_OIDC_CLIENT_ID',
  ]) {
    assert.ok(exampleToml.includes(key), `wrangler.example.toml missing ${key}`)
  }

  const headersFile = readFileSync(join(PUBLIC_DIR, '_headers'), 'utf8')
  assert.ok(
    /form-action[^;\n]*https:\/\/zeroauthy\.aitherium\.com/.test(headersFile),
    'public/_headers CSP form-action must include https://zeroauthy.aitherium.com',
  )

  const pkgJson = readFileSync(join(APP_ROOT, 'package.json'), 'utf8')
  assert.equal(pkgJson.includes('python3.11'), false, 'package.json must not hardcode python3.11')
  assert.ok(pkgJson.includes('python3 '), 'package.json build:og must invoke portable python3')

  const legacyWrangler = join(MONOREPO_ROOT, 'cloudflare', 'openaw', 'wrangler.toml')
  if (existsSync(legacyWrangler)) {
    const legacyText = readFileSync(legacyWrangler, 'utf8')
    assert.ok(/DEPRECATED|QUARANTINED/i.test(legacyText), 'legacy cloudflare/openaw/wrangler.toml must carry deprecation header')
    assert.equal(/^\s*routes\s*=/m.test(legacyText), false, 'legacy cloudflare/openaw/wrangler.toml must not declare active routes')
  }
})

test('OAW-11: /llms.txt works, pro.html pack counts match catalog truth, start.html has awnix handoff & pip install awsh warning', async () => {
  for (const path of ['/llms.txt', '/llms-full.txt']) {
    const res = await worker.fetch(new Request(`https://www.openaw.org${path}`), BASE_ENV, {})
    assert.equal(res.status, 200, `GET ${path} should return 200`)
    const body = await res.text()
    assert.ok(body.includes('openAW'), `${path} must mention openAW`)
    assert.ok(body.includes('https://www.openaw.org/start'), `${path} must link /start`)
    assert.ok(body.includes('https://aitherium.com/awnix.ps1'), `${path} must include awnix.ps1`)
    assert.ok(body.includes('awsh-tui'), `${path} must document awsh-tui`)
  }

  const proHtml = readFileSync(join(PUBLIC_DIR, 'pro.html'), 'utf8')
  const packCount = ECOSYSTEM_CATALOG.counts.packs
  assert.ok(packCount >= 24, `expected real catalog pack count, got ${packCount}`)
  assert.ok(proHtml.includes(`${packCount} awpacks`), `pro.html must match catalog pack count (${packCount} awpacks)`)
  assert.ok(proHtml.includes(`${packCount} First-Party`), `pro.html section heading must match catalog pack count (${packCount})`)
  assert.equal(proHtml.includes('12 awpacks'), false, 'pro.html must not contain stale 12 awpacks count')
  assert.equal(proHtml.includes('17 First-Party'), false, 'pro.html must not contain stale 17 First-Party count')
  assert.equal(proHtml.includes('18 + 112'), false, 'pro.html must not contain stale 18 + 112 count')

  const startHtml = readFileSync(join(PUBLIC_DIR, 'start.html'), 'utf8')
  assert.ok(startHtml.includes('https://aitherium.com/awnix.ps1'), 'start.html must link https://aitherium.com/awnix.ps1')
  assert.ok(startHtml.includes('https://a30.run/goodbye'), 'start.html must link https://a30.run/goodbye for awnix provisioning')
  assert.ok(startHtml.includes('pip install awsh') && startHtml.includes('uv tool install awsh-tui'), 'start.html must warn against pip install awsh and recommend uv tool install awsh-tui')
  assert.ok(startHtml.includes('/detail/awcopilot/peeojgjhjficedkncdejbfnacooodbak'), 'start.html must use canonical awcopilot Chrome Web Store URL')

  const copilotHtml = readFileSync(join(PUBLIC_DIR, 'copilot.html'), 'utf8')
  assert.ok(copilotHtml.includes('pip install awsh') && copilotHtml.includes('awsh-tui'), 'copilot.html must warn against pip install awsh')

  // Guard against stale Android v1.9.16 and OpenCopilot v0.4.0 version drift
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  assert.equal(appJs.includes('v1.9.16'), false, 'public/app.js must not contain stale v1.9.16 Android version')
  assert.ok(appJs.includes('v1.9.39'), 'public/app.js must display current v1.9.39 Android version')
  assert.equal(appJs.includes('name: "awconnect"'), false, 'public/app.js must display awcopilot instead of awconnect')

  const copilotSrc = readFileSync(join(SRC_DIR, 'workspace-copilot.js'), 'utf8')
  assert.equal(copilotSrc.includes('v0.4.0'), false, 'src/workspace-copilot.js must not contain stale v0.4.0 OpenCopilot version')
  assert.ok(copilotSrc.includes('v0.4.1'), 'src/workspace-copilot.js must display current v0.4.1 OpenCopilot version')

  const workerSrc = readFileSync(join(SRC_DIR, 'worker.js'), 'utf8')
  assert.equal(workerSrc.includes('name: "awconnect"'), false, 'src/worker.js must display awcopilot instead of awconnect')
})
