// node --test cloudflare/openaw-app/test/worker-search.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import worker, {
  MAX_SEARCH_BODY,
  extractHtmlDocument,
  forwardSearchHeaders,
  forwardTaxdeskHeaders,
  handleAppBuild,
  handleBricksCatalog,
  handleMcpCatalog,
  handleMcpDiscover,
  handleNetworkGraph,
  handlePublicResearch,
  handlePublicSearch,
  handleShopCatalog,
  handleTaxdeskProxy,
  makeAppPackYaml,
} from '../src/worker.js'
import { ECOSYSTEM_CATALOG } from '../public/ecosystem-catalog.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DATA_DIR = join(__dirname, '..', 'public', 'data')

const ENV = {
  APP_ORIGIN: 'https://openaw-preview.aitherium.com',
  API_ORIGIN: 'https://api.aitherium.com',
  NOINDEX: '1',
  RL_WRITE: { async limit() { return { success: true } } },
}

test('forwardSearchHeaders forwards only safe allowlist and drops x-* headers', () => {
  const h = new Headers({
    accept: 'application/json',
    'content-type': 'application/json',
    authorization: 'Bearer tok',
    cookie: 'a=1',
    'x-user-id': 'admin',
    'x-internal-key': 'secret',
    'x-caller-type': 'platform',
  })
  const out = forwardSearchHeaders(h)
  assert.equal(out.get('accept'), 'application/json')
  assert.equal(out.get('content-type'), 'application/json')
  assert.equal(out.get('authorization'), 'Bearer tok')
  assert.equal(out.get('cookie'), 'a=1')
  assert.equal(out.get('x-user-id'), null)
  assert.equal(out.get('x-internal-key'), null)
  assert.equal(out.get('x-caller-type'), null)
})

test('POST /api/search rejects cross-origin requests with 403', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/api/search', {
    method: 'POST',
    headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'openaw' }),
  })
  const res = await handlePublicSearch(req, ENV, new URL(req.url), async () => {
    throw new Error('must not call upstream')
  })
  assert.equal(res.status, 403)
  const body = await res.json()
  assert.equal(body.error.code, 'bad_origin')
})

test('POST /api/search rejects non-JSON content type with 415', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/api/search', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'text/plain' },
    body: 'hello',
  })
  const res = await handlePublicSearch(req, ENV, new URL(req.url))
  assert.equal(res.status, 415)
})

test('POST /api/search rejects oversized bodies with 413', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/api/search', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'x'.repeat(MAX_SEARCH_BODY + 10) }),
  })
  const res = await handlePublicSearch(req, ENV, new URL(req.url))
  assert.equal(res.status, 413)
})

test('POST /api/search proxies same-origin JSON to /api/search/query without widening CORS', async () => {
  let calledUrl = ''
  let calledInit = null
  const mockFetch = async (url, init) => {
    calledUrl = url
    calledInit = init
    return new Response(
      JSON.stringify({ answer: 'openAW is a community hub', results: [], tier: 'synthesized', provider: 'nexus' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
  const payload = JSON.stringify({ query: 'what is openAW', mode: 'synthesized', synthesize: true })
  const req = new Request('https://openaw-preview.aitherium.com/api/search', {
    method: 'POST',
    headers: {
      origin: 'https://openaw-preview.aitherium.com',
      'content-type': 'application/json',
      'x-user-id': 'spoofed',
    },
    body: payload,
  })
  const res = await handlePublicSearch(req, ENV, new URL(req.url), mockFetch)
  assert.equal(res.status, 200)
  assert.equal(calledUrl, 'https://api.aitherium.com/api/search/query')
  assert.equal(calledInit.method, 'POST')
  assert.equal(calledInit.body, payload)
  assert.equal(calledInit.headers.get('x-user-id'), null)
  assert.equal(res.headers.get('access-control-allow-origin'), null)
  const data = await res.json()
  assert.equal(data.answer, 'openAW is a community hub')
})

test('POST /api/search returns 502 if upstream answers non-JSON', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/api/search', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'openaw' }),
  })
  const res = await handlePublicSearch(req, ENV, new URL(req.url), async () =>
    new Response('<html>error</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  )
  assert.equal(res.status, 502)
})

test('NOINDEX=1 sets X-Robots-Tag and disallows crawling in robots.txt', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/robots.txt')
  const res = await worker.fetch(req, ENV, {})
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow')
  const txt = await res.text()
  assert.match(txt, /Disallow: \//)
})

test('POST /api/research rejects cross-origin requests with 403', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/api/research', {
    method: 'POST',
    headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'Model Context Protocol', depth: 'quick' }),
  })
  const res = await handlePublicResearch(req, ENV, new URL(req.url), async () => {
    throw new Error('must not call upstream')
  })
  assert.equal(res.status, 403)
  const body = await res.json()
  assert.equal(body.error.code, 'bad_origin')
})

test('POST /api/research proxies same-origin JSON to /api/research and strips x-* headers', async () => {
  let calledUrl = ''
  let calledInit = null
  const mockFetch = async (url, init) => {
    calledUrl = url
    calledInit = init
    return new Response(
      JSON.stringify({
        query: 'Model Context Protocol',
        depth: 'quick',
        synthesis: 'MCP standardizes tool connections [Source 1].',
        sources: [{ url: 'https://modelcontextprotocol.io', title: 'MCP', snippet: 'Open protocol' }],
        cached: false,
        research_time_ms: 8200,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
  const payload = JSON.stringify({ query: 'Model Context Protocol', depth: 'quick' })
  const req = new Request('https://openaw-preview.aitherium.com/api/research', {
    method: 'POST',
    headers: {
      origin: 'https://openaw-preview.aitherium.com',
      'content-type': 'application/json',
      'x-user-id': 'spoofed',
      'x-tenant-id': 'spoofed',
    },
    body: payload,
  })
  const res = await handlePublicResearch(req, ENV, new URL(req.url), mockFetch)
  assert.equal(res.status, 200)
  assert.equal(calledUrl, 'https://api.aitherium.com/api/research')
  assert.equal(calledInit.method, 'POST')
  assert.equal(calledInit.body, payload)
  assert.equal(calledInit.headers.get('x-user-id'), null)
  assert.equal(calledInit.headers.get('x-tenant-id'), null)
  assert.equal(res.headers.get('access-control-allow-origin'), null)
  const data = await res.json()
  assert.equal(data.depth, 'quick')
  assert.equal(data.sources.length, 1)
})

test('ECOSYSTEM_CATALOG contains deep-research awpack and live ecosystem doors with no blog.aitherium.com links', () => {
  const ids = new Set(ECOSYSTEM_CATALOG.ecosystem.map((e) => e.id))
  for (const required of ['deep-research', 'awpack', 'eusyra', 'media-forge', 'wesyn', 'aionyn']) {
    assert.ok(ids.has(required), `missing ecosystem entry: ${required}`)
  }
  const dr = ECOSYSTEM_CATALOG.packs.find((p) => p.id === 'deep-research')
  assert.ok(dr, 'missing deep-research pack in awpack catalog')
  assert.ok(dr.tools.includes('dr_deep_research'), 'deep-research pack must advertise dr_deep_research')
  assert.ok(dr.tools.includes('dr_generate_markdown'), 'deep-research pack must advertise dr_generate_markdown')
  assert.ok(ECOSYSTEM_CATALOG.packs.length >= 13, 'expected all 13 awpack entries')
  assert.ok(!JSON.stringify(ECOSYSTEM_CATALOG).includes('blog.aitherium.com'), 'must not link to blog.aitherium.com')
  // Live-verified URLs must not point at Hostinger parked domains
  const eusyra = ECOSYSTEM_CATALOG.ecosystem.find((e) => e.id === 'eusyra')
  const aionyn = ECOSYSTEM_CATALOG.ecosystem.find((e) => e.id === 'aionyn')
  assert.equal(eusyra.url, 'https://eusyra.com/')
  assert.equal(aionyn.url, 'https://aionyn.aitherium.com/')
  assert.ok(Array.isArray(ECOSYSTEM_CATALOG.constellationDiscord) && ECOSYSTEM_CATALOG.constellationDiscord.length === 5, 'expected 5 Constellation Discord communities')
  // Strictly 3 top-level communities (openaw, aitherium, wesyn) + explicit tier & clean appCategory
  const validCommunities = new Set(['openaw', 'aitherium', 'wesyn'])
  for (const item of ECOSYSTEM_CATALOG.ecosystem) {
    assert.ok(validCommunities.has(item.community), `unexpected community ${item.community} on ${item.id}`)
    assert.ok(item.tier === 'application' || item.tier === 'project', `missing tier on ${item.id}`)
    assert.ok(item.appCategory && item.appCategory.length > 0, `missing appCategory on ${item.id}`)
  }
  assert.equal(eusyra.community, 'openaw')
  assert.equal(aionyn.community, 'openaw')
  const devs = ECOSYSTEM_CATALOG.ecosystem.find((e) => e.id === 'developers')
  assert.equal(devs.community, 'aitherium')
})

test('GET /.well-known/assetlinks.json serves Digital Asset Links for org.openaw.app', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/.well-known/assetlinks.json')
  const res = await worker.fetch(req, ENV, {})
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.ok(Array.isArray(data) && data.length === 1)
  assert.equal(data[0].target.package_name, 'org.openaw.app')
  assert.ok(data[0].relation.includes('delegate_permission/common.handle_all_urls'))
  assert.ok(data[0].relation.includes('delegate_permission/common.get_login_creds'))
  assert.equal(
    data[0].target.sha256_cert_fingerprints[0],
    'A5:5F:DD:95:F1:4C:FA:BE:19:4C:AA:78:A2:98:76:95:61:DC:4A:C5:FE:5E:8D:BB:9E:73:47:27:74:E8:1D:56',
  )
})

test('POST /api/app-build rejects cross-origin requests with 403', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/api/app-build', {
    method: 'POST',
    headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: 'Pomodoro timer' }),
  })
  const res = await handleAppBuild(req, ENV, new URL(req.url), async () => {
    throw new Error('must not call gateway')
  })
  assert.equal(res.status, 403)
})

test('POST /api/app-build returns sanitized HTML and valid awpack manifest', async () => {
  const mockFetch = async (url, init) => {
    assert.equal(url, 'https://mcp.aitherium.com/v1/chat/completions')
    assert.equal(init.method, 'POST')
    return new Response(
      JSON.stringify({
        model: 'aither-small',
        aither_route: { served_by: 'bonsai-4b-5090' },
        choices: [{ message: { content: '```html\n<!doctype html><html><body><h1>Timer</h1></body></html>\n```' } }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
  const req = new Request('https://openaw-preview.aitherium.com/api/app-build', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: 'Pomodoro focus timer', connectors: ['search'] }),
  })
  const res = await handleAppBuild(req, ENV, new URL(req.url), mockFetch)
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.match(data.html, /^<!doctype html>/)
  assert.match(data.html, /data-openaw-sdk="1"/)
  assert.match(data.html, /window\.openaw=/)
  assert.match(data.pack_yaml, /^id: pomodoro-focus-timer/m)
  assert.match(data.pack_yaml, /runtime: awdk>=3\.8\.0/)
  assert.equal(data.manifest_url, '/apps/pomodoro-focus-timer/manifest.webmanifest?name=Pomodoro%20focus%20timer')
  assert.equal(data.served_by, 'bonsai-4b-5090')
  assert.equal(extractHtmlDocument('hello').startsWith('<!doctype html>'), true)
  assert.match(makeAppPackYaml('my-app', 'My App', 'Test', ['search']), /status: preview/)
})

test('POST /api/app-build supports Office artifact kinds and iterative existing_html editing', async () => {
  let sentBody = null
  const mockFetch = async (_url, init) => {
    sentBody = JSON.parse(init.body)
    return new Response(
      JSON.stringify({
        model: 'aither-small',
        aither_route: { served_by: 'bonsai-4b-5090' },
        choices: [{ message: { content: '<!doctype html><html><head></head><body><table><tr><td>Updated</td></tr></table></body></html>' } }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
  const req = new Request('https://openaw-preview.aitherium.com/api/app-build', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/json' },
    body: JSON.stringify({
      prompt: 'Add a CSV export button',
      name: 'Budget Grid',
      kind: 'sheet',
      connectors: ['aithersearch'],
      existing_html: '<!doctype html><html><head><script data-openaw-sdk="1">old()</script></head><body><table></table></body></html>',
    }),
  })
  const res = await handleAppBuild(req, ENV, new URL(req.url), mockFetch)
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.kind, 'sheet')
  assert.equal(data.edited, true)
  assert.match(data.html, /data-openaw-sdk="1"/)
  // Existing SDK script must be stripped before sending back to the model
  assert.equal(sentBody.messages[1].content.includes('data-openaw-sdk'), false)
})

test('GET /apps/:slug/manifest.webmanifest serves dynamic per-app Desktop PWA manifest', async () => {
  const req = new Request('https://openaw-preview.aitherium.com/apps/focus-pulse/manifest.webmanifest?name=Focus%20Pulse')
  const res = await worker.fetch(req, ENV, {})
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type') || '', /application\/manifest\+json/)
  const m = await res.json()
  assert.equal(m.start_url, '/#app=focus-pulse')
  assert.equal(m.display, 'standalone')
  assert.equal(m.name, 'Focus Pulse — openAW')
  const bad = await worker.fetch(new Request('https://openaw-preview.aitherium.com/apps/BAD_SLUG!/manifest.webmanifest'), ENV, {})
  assert.equal(bad.status, 400)
})

test('GET /app-sandbox.html serves isolated iframe CSP allowing generated app CSS/JS while blocking external egress', async () => {
  const res = await worker.fetch(new Request('https://openaw-preview.aitherium.com/app-sandbox.html'), ENV, {})
  assert.equal(res.status, 200)
  const csp = res.headers.get('content-security-policy') || ''
  assert.match(csp, /script-src 'unsafe-inline'/)
  assert.match(csp, /style-src 'unsafe-inline'/)
  assert.match(csp, /connect-src 'none'/)
  assert.match(csp, /frame-ancestors 'self'/)
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN')
  const body = await res.text()
  assert.match(body, /__openaw_sandbox_ready/)
  assert.match(body, /__OPENAW_INIT_STORE__/)
  assert.match(body, /storage\.sync/)
  // extractHtmlDocument strips stray trailing markdown fences after </html>
  assert.equal(extractHtmlDocument('<!doctype html><html><body>hi</body></html>\n```'), '<!doctype html><html><body>hi</body></html>')
})

test('Aionyn / Aitherium OIDC start + PKCE callback + activate-required handling', async () => {
  // 1. /api/config advertises aitherium: true, aionyn_url, and turnstile_action
  const cfgRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/api/config'), ENV, {})
  assert.equal(cfgRes.status, 200)
  const cfg = await cfgRes.json()
  assert.equal(cfg.aitherium, true)
  assert.equal(cfg.aionyn_url, 'https://aionyn.aitherium.com/')
  assert.equal(cfg.turnstile_action, null)

  const cfgTsRes = await worker.fetch(
    new Request('https://openaw-preview.aitherium.com/api/config'),
    { ...ENV, TURNSTILE_SITE_KEY: 'test-site-key', TURNSTILE_ACTION: 'openaw_auth' },
    {},
  )
  assert.equal(cfgTsRes.status, 200)
  const cfgTs = await cfgTsRes.json()
  assert.equal(cfgTs.turnstile_site_key, 'test-site-key')
  assert.equal(cfgTs.turnstile_action, 'openaw_auth')

  // 2a. GET and HEAD /auth/aitherium/start MUST redirect to the attestation modal without minting state cookies
  const getStartRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/aitherium/start'), ENV, {})
  assert.equal(getStartRes.status, 303)
  assert.equal(getStartRes.headers.get('location'), '/#signin=1')
  assert.equal(getStartRes.headers.get('set-cookie'), null)

  const getSignupRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/aitherium/start?screen_hint=signup&next=/discord'), ENV, {})
  assert.equal(getSignupRes.status, 303)
  assert.equal(getSignupRes.headers.get('location'), '/#signup=1&next=%2Fdiscord')
  assert.equal(getSignupRes.headers.get('set-cookie'), null)

  for (const evilNext of ['/%5cevil.example/phish', '/\\evil.example/phish', '//evil.example/phish', '/foo%0d%0aevil']) {
    const evilRes = await worker.fetch(
      new Request(`https://openaw-preview.aitherium.com/auth/aitherium/start?next=${evilNext}`),
      ENV,
      {},
    )
    assert.equal(evilRes.status, 303, `evil next=${evilNext} must return 303`)
    assert.equal(evilRes.headers.get('location'), '/#signin=1', `evil next=${evilNext} must be stripped from Location`)
    assert.equal(evilRes.headers.get('set-cookie'), null, `evil next=${evilNext} must not set cookies`)
  }

  const headStartRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/aitherium/start', { method: 'HEAD' }), ENV, {})
  assert.equal(headStartRes.status, 303)
  assert.equal(headStartRes.headers.get('location'), '/#signin=1')
  assert.equal(await headStartRes.text(), '')

  // 2b. POST /auth/aitherium/start with Turnstile configured rejects missing cf-turnstile-response fail-closed,
  //     accepts valid siteverify response matching action, and rejects action mismatch
  const tsEnv = {
    ...ENV,
    TURNSTILE_SECRET: 'test-turnstile-secret',
    TURNSTILE_SITE_KEY: 'test-site-key',
    TURNSTILE_ACTION: 'openaw_auth',
  }
  const tsFailRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/aitherium/start', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/x-www-form-urlencoded' },
    body: 'age18=yes&terms=yes',
  }), tsEnv, {})
  assert.equal(tsFailRes.status, 303)
  assert.equal(tsFailRes.headers.get('location'), '/?signin_error=bot_check_failed')
  assert.equal(tsFailRes.headers.get('set-cookie'), null)

  const origFetchForTs = globalThis.fetch
  let mockTsAction = 'openaw_auth'
  try {
    globalThis.fetch = async (url) => {
      if (String(url) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        return new Response(JSON.stringify({
          success: true,
          hostname: 'openaw-preview.aitherium.com',
          action: mockTsAction,
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return origFetchForTs(url)
    }

    const tsOkRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/aitherium/start', {
      method: 'POST',
      headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/x-www-form-urlencoded' },
      body: 'age18=yes&terms=yes&cf-turnstile-response=valid-turnstile-token-123456',
    }), tsEnv, {})
    assert.equal(tsOkRes.status, 303)
    const tsOkLoc = new URL(tsOkRes.headers.get('location') || '')
    assert.equal(tsOkLoc.origin + tsOkLoc.pathname, 'https://idp.aitherium.com/identity/oidc/authorize')
    assert.match(tsOkRes.headers.get('set-cookie') || '', /^__Host-oaw_oauth=/)

    mockTsAction = 'wrong_action'
    const tsBadActRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/aitherium/start', {
      method: 'POST',
      headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/x-www-form-urlencoded' },
      body: 'age18=yes&terms=yes&cf-turnstile-response=valid-turnstile-token-123456',
    }), tsEnv, {})
    assert.equal(tsBadActRes.status, 303)
    assert.equal(tsBadActRes.headers.get('location'), '/?signin_error=bot_check_failed')
    assert.equal(tsBadActRes.headers.get('set-cookie'), null)
  } finally {
    globalThis.fetch = origFetchForTs
  }

  // 2c. POST /auth/github/start self-host consistency: Turnstile-free works when both client ID + secret set,
  //     fails closed when Turnstile configured without token, and returns not_configured if secret missing
  const ghEnv = { ...ENV, GITHUB_CLIENT_ID: 'gh-test-id', GITHUB_CLIENT_SECRET: 'gh-test-secret' }
  const ghOkRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/github/start', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/x-www-form-urlencoded' },
    body: 'age18=yes&terms=yes',
  }), ghEnv, {})
  assert.equal(ghOkRes.status, 303)
  const ghLoc = new URL(ghOkRes.headers.get('location') || '')
  assert.equal(ghLoc.origin + ghLoc.pathname, 'https://github.com/login/oauth/authorize')
  assert.match(ghOkRes.headers.get('set-cookie') || '', /^__Host-oaw_oauth=/)

  const ghTsFailRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/github/start', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/x-www-form-urlencoded' },
    body: 'age18=yes&terms=yes',
  }), { ...ghEnv, TURNSTILE_SITE_KEY: 'test-site-key' }, {})
  assert.equal(ghTsFailRes.status, 303)
  assert.equal(ghTsFailRes.headers.get('location'), '/?signin_error=bot_check_failed')
  assert.equal(ghTsFailRes.headers.get('set-cookie'), null)

  const ghNoSecRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/github/start', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/x-www-form-urlencoded' },
    body: 'age18=yes&terms=yes',
  }), { ...ENV, GITHUB_CLIENT_ID: 'gh-test-id' }, {})
  assert.equal(ghNoSecRes.status, 303)
  assert.equal(ghNoSecRes.headers.get('location'), '/?signin_error=not_configured')
  assert.equal(ghNoSecRes.headers.get('set-cookie'), null)

  // 2d. POST /auth/aitherium/start with age18=yes&terms=yes redirects to idp.aitherium.com with PKCE S256 & exact callback
  const startRes = await worker.fetch(new Request('https://openaw-preview.aitherium.com/auth/aitherium/start', {
    method: 'POST',
    headers: { origin: 'https://openaw-preview.aitherium.com', 'content-type': 'application/x-www-form-urlencoded' },
    body: 'age18=yes&terms=yes',
  }), ENV, {})
  assert.equal(startRes.status, 303)
  const loc = new URL(startRes.headers.get('location') || '')
  assert.equal(loc.origin + loc.pathname, 'https://idp.aitherium.com/identity/oidc/authorize')
  assert.equal(loc.searchParams.get('client_id'), 'aionyn-openaw')
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://openaw-preview.aitherium.com/auth/aitherium/callback')
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256')
  const state = loc.searchParams.get('state')
  assert.ok(state && state.length >= 20)
  const rawCookie = startRes.headers.get('set-cookie') || ''
  const stateCookie = rawCookie.split(';')[0]
  assert.match(stateCookie, /^__Host-oaw_oauth=/)

  // 3. Callback with missing Aionyn grant redirects cleanly to aionyn_activate
  const actRes = await worker.fetch(
    new Request(`https://openaw-preview.aitherium.com/auth/aitherium/callback?error=access_denied&error_description=grant+required+in+aionyn&state=${encodeURIComponent(state)}`, {
      headers: { cookie: stateCookie },
    }),
    ENV,
    {},
  )
  assert.equal(actRes.status, 303)
  assert.equal(actRes.headers.get('location'), '/?signin_error=aionyn_activate')

  // 4. Full PKCE token exchange + userinfo + D1 upsert + session cookie
  const users = []
  const sessions = []
  const fakeDb = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('FROM users WHERE github_id = ?')) return users.find((u) => u.github_id === args[0]) || null
              if (sql.includes('FROM users WHERE id = ?')) return users.find((u) => u.id === args[0]) || null
              if (sql.includes('FROM users WHERE login = ?')) return users.find((u) => u.login === args[0]) || null
              if (sql.includes('FROM projects WHERE is_hub = 1')) return { id: 'prj_hub' }
              return null
            },
            async run() {
              if (sql.includes('INSERT INTO users')) {
                users.push({ id: args[0], github_id: args[1], login: args[2], name: args[3], avatar_url: args[4], banned_at: null })
              } else if (sql.includes('INSERT INTO sessions')) {
                sessions.push({ id: args[0], user_id: args[1] })
              }
              return { success: true }
            },
            async all() { return { results: [] } },
          }
        },
      }
    },
  }
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    if (u.endsWith('/oidc/token')) {
      assert.equal(init.method, 'POST')
      assert.match(String(init.body), /client_id=aionyn-openaw/)
      assert.match(String(init.body), /code_verifier=/)
      return new Response(JSON.stringify({ access_token: 'tok_test_aionyn' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.endsWith('/oidc/userinfo')) {
      assert.equal(init.headers.authorization, 'Bearer tok_test_aionyn')
      return new Response(JSON.stringify({ sub: 'usr_aither_42', preferred_username: 'david', name: 'David Aither' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    throw new Error('unexpected fetch: ' + u)
  }
  try {
    const cbRes = await worker.fetch(
      new Request(`https://openaw-preview.aitherium.com/auth/aitherium/callback?code=authcode_123&state=${encodeURIComponent(state)}`, {
        headers: { cookie: stateCookie },
      }),
      { ...ENV, DB: fakeDb },
      {},
    )
    assert.equal(cbRes.status, 303)
    assert.equal(cbRes.headers.get('location'), '/')
    assert.equal(users.length, 1)
    assert.ok(users[0].github_id < 0, 'Aionyn user uses negative synthetic github_id')
    assert.equal(users[0].login, 'david')
    assert.equal(sessions.length, 1)
  } finally {
    globalThis.fetch = origFetch
  }
})

test('ECOSYSTEM_CATALOG includes full Aitherium Constellation with Coming Soon plutus/taxdesk and bidirectional crossLinks', () => {
  const byId = new Map(ECOSYSTEM_CATALOG.ecosystem.map((e) => [e.id, e]))
  const requiredIds = [
    'plutus',
    'taxdesk',
    'eusyra',
    'media-forge',
    'aitherbrowser',
    'awdesk',
    'aitheros',
    'awnix',
    'awnode',
    'awconnect',
    'aionyn',
    'wesyn',
    'aithersearch',
    'deep-research',
    'awpack',
  ]
  for (const id of requiredIds) {
    assert.ok(byId.has(id), `missing constellation surface: ${id}`)
  }

  for (const csId of ['plutus', 'taxdesk']) {
    const entry = byId.get(csId)
    assert.equal(entry.status, 'Coming Soon', `${csId} must have status "Coming Soon"`)
    assert.equal(entry.comingSoon, true, `${csId} must have comingSoon === true`)
    assert.ok(Array.isArray(entry.crossLinks) && entry.crossLinks.length >= 3, `${csId} must have crossLinks`)
    for (const target of ['aithersearch', 'deep-research', 'aionyn']) {
      assert.ok(entry.crossLinks.includes(target), `${csId} must cross-link ${target}`)
    }
  }
  assert.ok(byId.get('plutus').crossLinks.includes('taxdesk'))
  assert.ok(byId.get('taxdesk').crossLinks.includes('plutus'))

  // Every crossLink edge between constellation surfaces must be bidirectional
  for (const [id, entry] of byId.entries()) {
    for (const peerId of entry.crossLinks || []) {
      const peer = byId.get(peerId)
      if (!peer) continue
      assert.ok(
        (peer.crossLinks || []).includes(id),
        `non-bidirectional crossLink: ${id} -> ${peerId} missing reverse edge`,
      )
    }
  }
})

test('GET /api/network returns 200 JSON with the full Aitherium Constellation graph', async () => {
  const res = await worker.fetch(new Request('https://openaw-preview.aitherium.com/api/network'), ENV, {})
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.ok(data && typeof data === 'object')
  const nodeList = Array.isArray(data.nodes) ? data.nodes : Object.values(data.nodes || {})
  const nodeIds = new Set(nodeList.map((n) => n.id))
  for (const id of [
    'openaw',
    'aithersearch',
    'deep-research',
    'plutus',
    'taxdesk',
    'eusyra',
    'media-forge',
    'aitherbrowser',
    'awdesk',
    'aitheros',
    'awnix',
    'awnode',
    'awconnect',
    'aionyn',
    'wesyn',
    'awpack',
  ]) {
    assert.ok(nodeIds.has(id), `/api/network missing node: ${id}`)
  }
  // Direct helper export sanity check
  const direct = handleNetworkGraph(ENV)
  assert.equal(direct.status, 200)
})

test('GET /apps/:slug/manifest.webmanifest serves valid PWA manifests for constellation apps', async () => {
  for (const slug of ['plutus', 'taxdesk', 'eusyra', 'aitherbrowser', 'awdesk', 'awnix']) {
    const res = await worker.fetch(
      new Request(`https://openaw-preview.aitherium.com/apps/${slug}/manifest.webmanifest`),
      ENV,
      {},
    )
    assert.equal(res.status, 200, `manifest for ${slug} must return 200`)
    assert.match(res.headers.get('content-type') || '', /application\/manifest\+json/)
    const m = await res.json()
    assert.equal(m.start_url, `/#app=${slug}`)
    assert.equal(m.display, 'standalone')
    assert.ok(m.name && m.name.length > 0)
  }
})

test('handleTaxdeskProxy rejects cross-origin 403, strips tenant/user headers, and passes binary XLSX intact', async () => {
  // 1. Cross-origin rejected with 403
  const badReq = new Request('https://openaw-preview.aitherium.com/api/taxdesk/health', {
    method: 'GET',
    headers: { origin: 'https://evil.example' },
  })
  const badRes = await handleTaxdeskProxy(badReq, ENV, new URL(badReq.url), async () => {
    throw new Error('must not call upstream on cross-origin')
  })
  assert.equal(badRes.status, 403)
  const badJson = await badRes.json()
  assert.equal(badJson.error.code, 'bad_origin')

  // 2. Header allowlist check
  const fwd = forwardTaxdeskHeaders(new Headers({
    authorization: 'Bearer user-jwt',
    accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-type': 'application/json',
    'x-tenant-id': 'spoof-tenant',
    'x-tenant-slug': 'spoof-slug',
    'x-workspace-id': 'spoof-ws',
    'x-user-id': 'spoof-user',
    'x-internal-key': 'spoof-key',
    'x-caller-type': 'platform',
    cookie: 'session=leak',
  }))
  assert.equal(fwd.get('authorization'), 'Bearer user-jwt')
  assert.equal(fwd.get('accept'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(fwd.get('content-type'), 'application/json')
  for (const stripped of ['x-tenant-id', 'x-tenant-slug', 'x-workspace-id', 'x-user-id', 'x-internal-key', 'x-caller-type', 'cookie']) {
    assert.equal(fwd.get(stripped), null, `header ${stripped} must be stripped`)
  }

  // 3. Same-origin binary XLSX download passes through untouched + strips spoofed headers
  const xlsxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00, 0xde, 0xad, 0xbe, 0xef])
  let seenUrl = ''
  let seenHeaders = null
  const mockFetch = async (url, init) => {
    seenUrl = String(url)
    seenHeaders = init.headers
    return new Response(xlsxBytes, {
      status: 200,
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': 'attachment; filename="taxdesk-1040.xlsx"',
      },
    })
  }
  const okReq = new Request('https://openaw-preview.aitherium.com/api/taxdesk/export/xlsx?year=2026', {
    method: 'GET',
    headers: {
      origin: 'https://openaw-preview.aitherium.com',
      authorization: 'Bearer real-tok',
      'x-tenant-id': 'evil',
      'x-workspace-id': 'evil',
      'x-user-id': 'evil',
      'x-internal-key': 'evil',
    },
  })
  const okRes = await handleTaxdeskProxy(okReq, ENV, new URL(okReq.url), mockFetch)
  assert.equal(okRes.status, 200)
  assert.equal(seenUrl, 'https://api.aitherium.com/taxdesk/export/xlsx?year=2026')
  assert.equal(seenHeaders.get('authorization'), 'Bearer real-tok')
  assert.equal(seenHeaders.get('x-tenant-id'), null)
  assert.equal(seenHeaders.get('x-workspace-id'), null)
  assert.equal(seenHeaders.get('x-user-id'), null)
  assert.equal(seenHeaders.get('x-internal-key'), null)
  assert.match(okRes.headers.get('content-type') || '', /spreadsheetml\.sheet/)
  const gotBytes = new Uint8Array(await okRes.arrayBuffer())
  assert.deepEqual(Array.from(gotBytes), Array.from(xlsxBytes))
})

test('Generated universe JSON catalogs (MCP, AitherShop, Bricks/Guides/Skills/Agents) and 23-surface ECOSYSTEM_CATALOG are valid', () => {
  const mcp = JSON.parse(readFileSync(join(PUBLIC_DATA_DIR, 'mcp-catalog.json'), 'utf8'))
  assert.ok(mcp.module_count >= 300, `expected >= 300 MCP modules, got ${mcp.module_count}`)
  assert.ok(mcp.tool_count >= 1500, `expected >= 1500 MCP tools, got ${mcp.tool_count}`)
  assert.ok(Array.isArray(mcp.domains) && mcp.domains.length === mcp.module_count)
  assert.ok(mcp.domains.every((d) => ['public', 'aionyn_oidc', 'operator'].includes(d.auth_tier)))

  const shop = JSON.parse(readFileSync(join(PUBLIC_DATA_DIR, 'shop-catalog.json'), 'utf8'))
  assert.ok(shop.total_active > 0 && Array.isArray(shop.items) && shop.items.length === shop.total_active)
  const shopById = new Map(shop.items.map((it) => [it.id, it]))
  assert.ok(shopById.has('agent.plutus'), 'missing agent.plutus in shop-catalog.json')
  assert.ok(
    shopById.has('toolpack.taxdesk') || shopById.has('taxdesk_monthly'),
    'missing taxdesk SKU in shop-catalog.json',
  )
  const validSales = new Set(['free', 'self_serve', 'quote'])
  for (const it of shop.items) {
    assert.ok(validSales.has(it.sale), `invalid sale mode ${it.sale} on ${it.id}`)
  }
  assert.ok((shop.counts_by_sale?.quote || 0) > 0, 'quote SKUs must remain quote and never be promoted to self_serve')
  assert.equal(
    shop.items.filter((it) => it.sale === 'quote').length,
    shop.counts_by_sale.quote,
    'counts_by_sale.quote must match actual quote items',
  )

  const bricks = JSON.parse(readFileSync(join(PUBLIC_DATA_DIR, 'bricks-catalog.json'), 'utf8'))
  assert.ok(bricks.counts.bricks >= 95 && bricks.bricks.length >= 95, `expected >= 95 bricks, got ${bricks.counts.bricks}`)
  assert.ok(bricks.counts.guides >= 12 && bricks.guides.length >= 12, `expected >= 12 guides, got ${bricks.counts.guides}`)
  assert.ok(bricks.counts.skills >= 120 && bricks.skills.length >= 120, `expected >= 120 skills, got ${bricks.counts.skills}`)
  assert.ok(bricks.counts.agents >= 60 && bricks.agents.length >= 60, `expected >= 60 agents, got ${bricks.counts.agents}`)

  // Flagship surfaces >= 22 (23 total) + accurate counts
  assert.ok(ECOSYSTEM_CATALOG.ecosystem.length >= 22, `expected >= 22 flagship surfaces, got ${ECOSYSTEM_CATALOG.ecosystem.length}`)
  const surfIds = new Set(ECOSYSTEM_CATALOG.ecosystem.map((e) => e.id))
  for (const reqId of ['aithershop', 'mcp-portal', 'bricks', 'aithercanvas', 'forge-ide', 'prometheus', 'aitherzero', 'aithermesh']) {
    assert.ok(surfIds.has(reqId), `missing flagship surface ${reqId}`)
  }
  assert.equal(ECOSYSTEM_CATALOG.counts.mcp_modules, mcp.module_count)
  assert.equal(ECOSYSTEM_CATALOG.counts.mcp_tools, mcp.tool_count)
  assert.equal(ECOSYSTEM_CATALOG.counts.shop_items, shop.total_active)
  assert.equal(ECOSYSTEM_CATALOG.counts.bricks, bricks.counts.bricks)
  assert.equal(ECOSYSTEM_CATALOG.counts.guides, bricks.counts.guides)
  assert.equal(ECOSYSTEM_CATALOG.counts.skills, bricks.counts.skills)
  assert.equal(ECOSYSTEM_CATALOG.counts.agents, bricks.counts.agents)
})

test('Universe API handlers (/api/network, /api/mcp-catalog, /api/shop-catalog, /api/bricks, /api/mcp-discover) work cleanly', async () => {
  const loadAsset = async (assetPath) => {
    const fileName = assetPath.replace(/^\/data\//, '')
    const raw = readFileSync(join(PUBLIC_DATA_DIR, fileName), 'utf8')
    return new Response(raw, { status: 200, headers: { 'content-type': 'application/json' } })
  }

  // 1. /api/network has all 24 nodes
  const netRes = handleNetworkGraph(ENV)
  assert.equal(netRes.status, 200)
  const net = await netRes.json()
  const nodes = Array.isArray(net.nodes) ? net.nodes : Object.values(net.nodes || {})
  assert.ok(nodes.length >= 23, `expected >= 23 network nodes, got ${nodes.length}`)
  const netIds = new Set(nodes.map((n) => n.id))
  for (const id of ['openaw', 'aithershop', 'mcp-portal', 'bricks', 'plutus', 'taxdesk', 'aithercanvas', 'forge-ide', 'prometheus', 'aitherzero', 'aithermesh']) {
    assert.ok(netIds.has(id), `missing node ${id} in /api/network`)
  }

  // 2. GET /api/mcp-catalog?q=search
  const mcpUrl = new URL('https://openaw-preview.aitherium.com/api/mcp-catalog?q=search')
  const mcpRes = await handleMcpCatalog(new Request(mcpUrl), ENV, mcpUrl, loadAsset)
  assert.equal(mcpRes.status, 200)
  const mcpData = await mcpRes.json()
  assert.equal(mcpData.ok, true)
  assert.ok(mcpData.module_count >= 300 && mcpData.tool_count >= 1500)
  assert.ok(mcpData.matched_domains > 0 && mcpData.matched_tools > 0)

  // 3. GET /api/shop-catalog?q=taxdesk
  const shopUrl = new URL('https://openaw-preview.aitherium.com/api/shop-catalog?q=taxdesk')
  const shopRes = await handleShopCatalog(new Request(shopUrl), ENV, shopUrl, loadAsset)
  assert.equal(shopRes.status, 200)
  const shopData = await shopRes.json()
  assert.equal(shopData.ok, true)
  assert.ok(shopData.matched >= 1 && shopData.items.some((i) => i.id.includes('taxdesk')))

  // 4. GET /api/bricks?kind=bricks&q=awpredict
  const brUrl = new URL('https://openaw-preview.aitherium.com/api/bricks?kind=bricks&q=awpredict')
  const brRes = await handleBricksCatalog(new Request(brUrl), ENV, brUrl, loadAsset)
  assert.equal(brRes.status, 200)
  const brData = await brRes.json()
  assert.equal(brData.ok, true)
  assert.ok(brData.bricks.some((b) => b.id === 'awpredict'))

  // 5. POST /api/mcp-discover: rejects cross-origin 403, strips x-* headers, forwards authorization
  const badDisc = await handleMcpDiscover(
    new Request('https://openaw-preview.aitherium.com/api/mcp-discover', {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'search', limit: 5 }),
    }),
    ENV,
    new URL('https://openaw-preview.aitherium.com/api/mcp-discover'),
    async () => { throw new Error('must not call upstream') },
  )
  assert.equal(badDisc.status, 403)

  let discHeaders = null
  const okDisc = await handleMcpDiscover(
    new Request('https://openaw-preview.aitherium.com/api/mcp-discover', {
      method: 'POST',
      headers: {
        origin: 'https://openaw-preview.aitherium.com',
        'content-type': 'application/json',
        authorization: 'Bearer user-tok',
        'x-tenant-id': 'evil',
        'x-user-id': 'evil',
        'x-internal-key': 'evil',
        cookie: 'sid=leak',
      },
      body: JSON.stringify({ query: 'kalshi markets', limit: 5 }),
    }),
    ENV,
    new URL('https://openaw-preview.aitherium.com/api/mcp-discover'),
    async (_url, init) => {
      discHeaders = init.headers
      return new Response(JSON.stringify({ ok: true, tools: [{ name: 'mirror_kalshi_scan' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  )
  assert.equal(okDisc.status, 200)
  assert.equal(discHeaders.get('authorization'), 'Bearer user-tok')
  assert.equal(discHeaders.get('x-tenant-id'), null)
  assert.equal(discHeaders.get('x-user-id'), null)
  assert.equal(discHeaders.get('x-internal-key'), null)
  assert.equal(discHeaders.get('cookie'), null)
})
