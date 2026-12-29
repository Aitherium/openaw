// node --test test/developers-docs.test.mjs
// Verifies /developers, /api-docs, /docs/api routes, strict CSP hygiene,
// live OpenAPI explorer wiring, and docs/DEVELOPERS.md coverage.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = join(__dirname, '..')
const PUBLIC_DIR = join(ROOT_DIR, 'public')
const ORIGIN = 'https://www.openaw.org'

const devHtml = readFileSync(join(PUBLIC_DIR, 'developers.html'), 'utf8')
const devJs = readFileSync(join(PUBLIC_DIR, 'developers.js'), 'utf8')
const devMd = readFileSync(join(ROOT_DIR, 'docs', 'DEVELOPERS.md'), 'utf8')

function makeEnv() {
  return {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname
        if (p === '/developers.html' || p === '/developers') {
          return new Response(devHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        }
        return new Response('Not found', { status: 404 })
      },
    },
  }
}

test('GET /developers, /api-docs, and /docs/api serve strict-CSP developer documentation HTML', async () => {
  const env = makeEnv()
  for (const path of ['/developers', '/api-docs', '/docs/api']) {
    const res = await worker.fetch(new Request(`${ORIGIN}${path}`), env, {})
    assert.equal(res.status, 200, `${path} should return 200`)
    const html = await res.text()
    assert.ok(html.includes('Build Worlds, Spaces, Projects'), `${path} missing hero heading`)
    assert.ok(html.includes('/openaw-themes.css'), `${path} missing theme engine`)
    assert.ok(html.includes('/developers.js'), `${path} missing interactive explorer script`)
    assert.ok(!/<script[^>]*>[^<]+<\/script>/i.test(html), `${path} must not contain inline script bodies`)
    assert.ok(!/\son[a-z]+\s*=/i.test(html), `${path} must not contain inline event handlers`)
  }
})

test('developers.js dynamically loads /api/openapi.json and exposes Worlds/Spaces/Projects + Publish filters', () => {
  assert.ok(devJs.includes('/api/openapi.json'))
  assert.ok(devJs.includes('Worlds & Projects'))
  assert.ok(devJs.includes('Publish & Apps'))
  assert.ok(devJs.includes('x-mcp'))
})

test('docs/DEVELOPERS.md covers Auth, Worlds/Spaces/Projects, Management, Software Publishing, and MCP', () => {
  for (const needle of [
    'oaw_pat_',
    'adk login',
    'entity_kind',
    'parent_slug',
    '/api/projects',
    '/api/studio/projects',
    '/api/wfp/build',
    '/api/store/install',
    'adk pack new',
    'https://www.openaw.org/mcp',
    'https://www.openaw.org/developers',
  ]) {
    assert.ok(devMd.includes(needle), `docs/DEVELOPERS.md missing: ${needle}`)
  }
})
