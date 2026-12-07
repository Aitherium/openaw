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
  assert.equal(data.presets.length, 3)
  assert.equal(data.spine.length, 5)
})

test('/api/copilot/config generates client configs for GET and POST', async () => {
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
