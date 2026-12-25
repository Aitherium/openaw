// node --test cloudflare/openaw-app/test/worker-copilot.test.mjs
// Verifies OpenCopilot (opencopilot.dev + openaw.org/copilot) routing,
// /api/copilot/* endpoints, and MCP get_opencopilot_router_config.
import assert from 'node:assert/strict'
import test from 'node:test'
import worker from '../src/worker.js'

const BASE_ENV = {
  APP_ORIGIN: 'https://www.openaw.org',
  API_ORIGIN: 'https://api.aitherium.com'
}

test('opencopilot.dev root serves OpenCopilot HTML without redirecting to openaw.org', async () => {
  const res = await worker.fetch(new Request('https://opencopilot.dev/'), BASE_ENV, {})
  assert.equal(res.status, 200)
  const html = await res.text()
  assert.match(html, /OpenCopilot/i)
  assert.match(html, /aitherium\.com\/router/i)
  assert.doesNotMatch(html, /occupysaas/i)
})

test('www.opencopilot.dev redirects 301 to canonical https://opencopilot.dev', async () => {
  const res = await worker.fetch(new Request('https://www.opencopilot.dev/copilot?x=1'), BASE_ENV, {})
  assert.equal(res.status, 301)
  assert.equal(res.headers.get('location'), 'https://opencopilot.dev/copilot?x=1')
})

test('www.openaw.org/copilot serves OpenCopilot natively inside openAW', async () => {
  const res = await worker.fetch(new Request('https://www.openaw.org/copilot'), BASE_ENV, {})
  assert.equal(res.status, 200)
  const html = await res.text()
  assert.match(html, /OpenCopilot/i)
})

test('/api/copilot/manifest returns openAW + Aither Router integration & presets', async () => {
  const res = await worker.fetch(new Request('https://opencopilot.dev/api/copilot/manifest'), BASE_ENV, {})
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.product, 'OpenCopilot')
  assert.equal(data.aither_router.landing_url, 'https://aitherium.com/router/')
  assert.equal(data.aither_router.default_local_model, 'aitherzeal-35b')
  assert.equal(data.openaw.hub_url, 'https://www.openaw.org')
  assert.equal(data.license, 'MITNC-1.0')
  assert.equal(data.presets.length, 4)
  assert.equal(data.presets[0].id, 'byok-starter')
  assert.equal(data.spine.length, 5)
  assert.equal(data.dev_pack.awsh_tui, 'adk harness ensure && awsh')
  assert.ok(data.dev_pack.quickstart.some((line) => line.includes('openaw-copilot')))
  assert.ok(!JSON.stringify(data).includes('bonsai2.5-27b-5090'))
  assert.ok(!JSON.stringify(data).includes('RTX 5090'))
  assert.ok(!JSON.stringify(data).includes('DGX Spark'))
})

test('/api/copilot/manifest rejects POST with 405 and /api/copilot/presets exposes byok-starter', async () => {
  const postRes = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/manifest', { method: 'POST' }),
    BASE_ENV,
    {}
  )
  assert.equal(postRes.status, 405)

  const presetsRes = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/presets'),
    BASE_ENV,
    {}
  )
  assert.equal(presetsRes.status, 200)
  const presetsData = await presetsRes.json()
  assert.equal(presetsData.ok, true)
  const ids = presetsData.presets.map((p) => p.id)
  assert.deepEqual(ids, ['byok-starter', 'sovereign', 'balanced', 'max'])
})

test('/api/copilot/config generates client configs for GET and POST including byok-starter', async () => {
  const resGet = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config?client=claude_code&preset=sovereign&router=local'),
    BASE_ENV,
    {}
  )
  assert.equal(resGet.status, 200)
  const dGet = await resGet.json()
  assert.equal(dGet.ok, true)
  assert.match(dGet.snippet, /http:\/\/127\.0\.0\.1:8150/)
  assert.match(dGet.snippet, /aitherzeal-35b/)

  const resByok = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config?client=awdk&preset=byok-starter&router=local'),
    BASE_ENV,
    {}
  )
  assert.equal(resByok.status, 200)
  const dByok = await resByok.json()
  assert.equal(dByok.ok, true)
  assert.equal(dByok.preset, 'byok-starter')
  assert.match(dByok.snippet, /adk fusion run --preset byok-starter/)
  assert.doesNotMatch(dByok.snippet, /adk solve --fusion/)
  assert.match(dByok.snippet, /openaw-copilot/)

  const resPost = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client: 'codex', preset: 'balanced', router: 'aitherium' })
    }),
    BASE_ENV,
    {}
  )
  assert.equal(resPost.status, 200)
  const dPost = await resPost.json()
  assert.equal(dPost.ok, true)
  assert.match(dPost.snippet, /https:\/\/api\.aitherium\.com\/v1/)
  assert.match(dPost.snippet, /aither-fusion-balanced/)
})

test('/.well-known/mcp.json exposes get_opencopilot_router_config and /mcp accepts opencopilot.dev origin', async () => {
  const disc = await worker.fetch(new Request('https://opencopilot.dev/.well-known/mcp.json'), BASE_ENV, {})
  assert.equal(disc.status, 200)
  const meta = await disc.json()
  const names = (meta.tools || []).map((t) => t.name)
  assert.ok(names.includes('get_opencopilot_router_config'))
  const tool = meta.tools.find((t) => t.name === 'get_opencopilot_router_config')
  assert.ok(tool.inputSchema.properties.preset.enum.includes('byok-starter'))

  const res = await worker.fetch(
    new Request('https://opencopilot.dev/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://opencopilot.dev' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    }),
    BASE_ENV,
    {}
  )
  // Origin is allowed (not 403 bad_origin); unauthenticated /mcp fails closed with 401
  assert.equal(res.status, 401)
})

test('XREPO-COP-03 static surfaces: MITNC-1.0, awcopilot card, zero hardware leaks, clean install commands, and OCP-LIVE docs', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const root = path.resolve(import.meta.dirname, '..')

  const copilotHtml = fs.readFileSync(path.join(root, 'public/copilot.html'), 'utf8')
  const guardHtml = fs.readFileSync(path.join(root, 'public/guard.html'), 'utf8')
  const deckHtml = fs.readFileSync(path.join(root, 'public/deck.html'), 'utf8')
  const appJs = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8')
  const nixmasJs = fs.readFileSync(path.join(root, 'src/nixmas-data.js'), 'utf8')
  const edgeDoc = fs.readFileSync(path.join(root, 'docs/EDGE_INFRA_REMEDIATION.md'), 'utf8')

  assert.ok(copilotHtml.includes('MITNC-1.0'))
  assert.ok(!copilotHtml.includes('Apache-2.0'))
  assert.ok(copilotHtml.includes('Aitherium/awcopilot'))
  assert.ok(copilotHtml.includes('https://chromewebstore.google.com/detail/awcopilot/peeojgjhjficedkncdejbfnacooodbak'))
  assert.ok(copilotHtml.includes('adk awconnect install'))
  assert.ok(copilotHtml.includes('adk harness ensure'))
  assert.ok(!copilotHtml.includes('adk harness up'))
  assert.ok(!copilotHtml.includes('v0.1.0'))
  assert.ok(!copilotHtml.includes('git+https://github.com/Aitherium/opencopilot.git'))

  assert.ok(guardHtml.includes('MITNC-1.0'))
  assert.ok(!/apache-2\.0/i.test(guardHtml))
  assert.ok(guardHtml.includes('pip install openaw-copilot'))
  assert.ok(guardHtml.includes('v0.4.1'))
  assert.ok(!guardHtml.includes('v0.2.0'))

  for (const [name, content] of [['copilot.html', copilotHtml], ['deck.html', deckHtml]]) {
    assert.ok(!/RTX\s*5090/i.test(content), `${name} leaked RTX 5090`)
    assert.ok(!/DGX\s*Spark/i.test(content), `${name} leaked DGX Spark`)
    assert.ok(!content.includes('bonsai2.5-27b-5090'), `${name} leaked bonsai2.5-27b-5090`)
  }

  assert.ok(!appJs.includes('pip install awpack'))
  assert.ok(!appJs.includes('adk pack enable awconnect'))
  assert.ok(!appJs.includes('adk awconnect setup'))
  assert.ok(!nixmasJs.includes('adk pack enable awconnect'))
  assert.ok(nixmasJs.includes('adk awconnect install'))

  for (const id of ['OCP-LIVE-01', 'OCP-LIVE-05', 'OCP-LIVE-10', 'opencopilot.dev', 'a30.sh/opencopilot']) {
    assert.ok(edgeDoc.includes(id), `EDGE_INFRA_REMEDIATION.md missing ${id}`)
  }
})

test('OPENAW-SYNC-01: sync-catalog.py generator matches canonical awconnect install command', async () => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const root = path.resolve(import.meta.dirname, '..')

  const syncCatalog = fs.readFileSync(path.join(root, 'scripts/sync-catalog.py'), 'utf8')
  const ecoCatalog = fs.readFileSync(path.join(root, 'public/ecosystem-catalog.js'), 'utf8')
  const appJs = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8')

  assert.ok(syncCatalog.includes('"adk awconnect install"'), 'scripts/sync-catalog.py must emit "adk awconnect install"')
  assert.ok(!syncCatalog.includes('adk pack enable awconnect'), 'scripts/sync-catalog.py must not contain adk pack enable awconnect')
  assert.ok(!syncCatalog.includes('adk awconnect setup'), 'scripts/sync-catalog.py must not contain adk awconnect setup')

  assert.ok(ecoCatalog.includes('"adk awconnect install"'), 'public/ecosystem-catalog.js must contain "adk awconnect install"')
  assert.ok(!ecoCatalog.includes('adk pack enable awconnect'), 'public/ecosystem-catalog.js must not contain adk pack enable awconnect')
  assert.ok(!ecoCatalog.includes('adk awconnect setup'), 'public/ecosystem-catalog.js must not contain adk awconnect setup')

  assert.ok(!appJs.includes('pip install awpack'), 'public/app.js must not contain pip install awpack')
})
