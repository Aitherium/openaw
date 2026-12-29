// node --test cloudflare/openaw-app/test/worker-oauth-webmcp.test.mjs
// Verifies RFC 9728 / RFC 8414 OAuth discovery for openaw.org & opencopilot.dev,
// POST /mcp WWW-Authenticate header, /webmcp.js serving & live tool execution
// against real SQLite D1, and the Aither Android v1.9.16 link hygiene fix.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import worker from '../src/worker.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP_ROOT = join(HERE, '..')
const PUBLIC_DIR = join(APP_ROOT, 'public')

const PY_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req["op"]
    try:
        if op == "exec":
            conn.executescript(req["sql"])
            conn.commit()
            out = {"ok": True}
        elif op == "query":
            cur = conn.execute(req["sql"], req.get("args", []))
            mode = req["mode"]
            if mode == "first":
                row = cur.fetchone()
                out = {"ok": True, "result": dict(row) if row else None}
            elif mode == "all":
                rows = [dict(r) for r in cur.fetchall()]
                out = {"ok": True, "results": rows}
            else:
                conn.commit()
                out = {"ok": True, "changes": cur.rowcount}
        else:
            out = {"ok": False, "error": "unknown op"}
    except Exception as e:
        out = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`

function createSqliteD1() {
  const proc = spawn('python3', ['-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = []
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk) => {
    buf += chunk
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const job = pending.shift()
      if (job) job.resolve(JSON.parse(line))
    }
  })
  const send = (payload) => new Promise((resolve, reject) => {
    pending.push({ resolve, reject })
    proc.stdin.write(JSON.stringify(payload) + '\n')
  })
  return {
    prepare(sql) {
      let args = []
      const stmt = {
        bind(...a) { args = a.map((v) => (v === undefined ? null : v)); return stmt },
        async first() {
          const r = await send({ op: 'query', mode: 'first', sql, args })
          if (!r.ok) throw new Error(r.error)
          return r.result
        },
        async all() {
          const r = await send({ op: 'query', mode: 'all', sql, args })
          if (!r.ok) throw new Error(r.error)
          return { results: r.results }
        },
        async run() {
          const r = await send({ op: 'query', mode: 'run', sql, args })
          if (!r.ok) throw new Error(r.error)
          return { success: true, meta: { changes: r.changes } }
        },
      }
      return stmt
    },
    async exec(sql) {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(r.error)
    },
    close() { proc.kill() },
  }
}

const BASE_ENV = {
  APP_ORIGIN: 'https://www.openaw.org',
  API_ORIGIN: 'https://api.aitherium.com',
}

test('RFC 9728 /.well-known/oauth-protected-resource and /mcp serve host-scoped JSON + CORS on openaw.org and opencopilot.dev', async () => {
  const hosts = [
    { origin: 'https://www.openaw.org', name: 'openAW' },
    { origin: 'https://openaw.org', name: 'openAW' },
    { origin: 'https://opencopilot.dev', name: 'OpenCopilot' },
  ]
  for (const { origin, name } of hosts) {
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const res = await worker.fetch(new Request(`${origin}${path}`), BASE_ENV, {})
      assert.equal(res.status, 200, `${origin}${path} expected 200`)
      assert.match(res.headers.get('content-type') || '', /^application\/json/i)
      assert.equal(res.headers.get('access-control-allow-origin'), '*')
      assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin')

      const data = await res.json()
      assert.equal(data.resource, origin)
      assert.equal(data.resource_name, name)
      assert.equal(data.resource_logo_uri, `${origin}/icon-512.png`)
      assert.deepEqual(data.authorization_servers, ['https://idp.aitherium.com/identity'])
      assert.deepEqual(data.bearer_methods_supported, ['header'])
      assert.ok(data.scopes_supported.includes('openid'))
      assert.ok(data.scopes_supported.includes('tools:execute'))

      const opt = await worker.fetch(new Request(`${origin}${path}`, { method: 'OPTIONS' }), BASE_ENV, {})
      assert.equal(opt.status, 204)
      assert.equal(opt.headers.get('access-control-allow-origin'), '*')
    }
  }
})

test('RFC 8414 /.well-known/oauth-authorization-server returns AitherIdentity OIDC metadata + CORS on both hosts', async () => {
  for (const origin of ['https://www.openaw.org', 'https://opencopilot.dev']) {
    const res = await worker.fetch(new Request(`${origin}/.well-known/oauth-authorization-server`), BASE_ENV, {})
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /^application\/json/i)
    assert.equal(res.headers.get('access-control-allow-origin'), '*')
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin')

    const data = await res.json()
    assert.equal(data.issuer, 'https://idp.aitherium.com/identity')
    assert.equal(data.authorization_endpoint, 'https://idp.aitherium.com/identity/oidc/authorize')
    assert.equal(data.token_endpoint, 'https://idp.aitherium.com/identity/oidc/token')
    assert.equal(data.registration_endpoint, 'https://idp.aitherium.com/identity/oidc/register')
    assert.equal(data.jwks_uri, 'https://idp.aitherium.com/identity/.well-known/jwks.json')
    assert.deepEqual(data.response_types_supported, ['code'])
    assert.deepEqual(data.code_challenge_methods_supported, ['S256'])

    const opt = await worker.fetch(
      new Request(`${origin}/.well-known/oauth-authorization-server`, { method: 'OPTIONS' }),
      BASE_ENV,
      {}
    )
    assert.equal(opt.status, 204)
    assert.equal(opt.headers.get('access-control-allow-origin'), '*')
  }
})

test('Unauthenticated POST /mcp returns 401 with RFC 9728 WWW-Authenticate resource_metadata for each host', async () => {
  for (const origin of ['https://www.openaw.org', 'https://opencopilot.dev', 'https://openaw.org']) {
    const res = await worker.fetch(
      new Request(`${origin}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      }),
      BASE_ENV,
      {}
    )
    assert.equal(res.status, 401)
    const wwwAuth = res.headers.get('www-authenticate') || ''
    assert.equal(
      wwwAuth,
      `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
      `unexpected WWW-Authenticate on ${origin}: ${wwwAuth}`
    )

    // Invalid token still advertises resource_metadata + error="invalid_token"
    const origFetch = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith('https://idp.aitherium.com/identity/')) {
        return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 })
      }
      return origFetch(url, init)
    }
    try {
      const badRes = await worker.fetch(
        new Request(`${origin}/mcp`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer invalid_opaque_token_1234567890',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
        }),
        BASE_ENV,
        {}
      )
      assert.equal(badRes.status, 401)
      const badWww = badRes.headers.get('www-authenticate') || ''
      assert.ok(badWww.includes(`resource_metadata="${origin}/.well-known/oauth-protected-resource"`))
      assert.ok(badWww.includes('error="invalid_token"'))
    } finally {
      globalThis.fetch = origFetch
    }
  }

  // /.well-known/mcp.json matches requesting host & advertises OAuth endpoints
  const cpDisc = await worker.fetch(new Request('https://opencopilot.dev/.well-known/mcp.json'), BASE_ENV, {})
  assert.equal(cpDisc.status, 200)
  assert.equal(cpDisc.headers.get('access-control-allow-origin'), '*')
  const cpJson = await cpDisc.json()
  assert.equal(cpJson.endpoint, 'https://opencopilot.dev/mcp')
  assert.equal(cpJson.authentication.oauthProtectedResource, 'https://opencopilot.dev/.well-known/oauth-protected-resource')
  assert.equal(cpJson.authentication.oauthAuthorizationServer, 'https://opencopilot.dev/.well-known/oauth-authorization-server')
})

test('GET/HEAD/OPTIONS /webmcp.js serves application/javascript and main HTML pages load it with defer', async () => {
  const webmcpSrc = readFileSync(join(PUBLIC_DIR, 'webmcp.js'), 'utf8')
  const env = {
    ...BASE_ENV,
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url)
        if (u.pathname === '/webmcp.js') {
          return new Response(webmcpSrc, { status: 200, headers: { 'content-type': 'application/javascript' } })
        }
        return new Response('not found', { status: 404 })
      },
    },
  }
  for (const origin of ['https://www.openaw.org', 'https://opencopilot.dev']) {
    const res = await worker.fetch(new Request(`${origin}/webmcp.js`), env, {})
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /^application\/javascript/i)
    assert.equal(res.headers.get('access-control-allow-origin'), '*')
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin')
    const body = await res.text()
    assert.ok(body.includes('openaw_overview'))
    assert.ok(body.includes('modelcontextready'))

    const head = await worker.fetch(new Request(`${origin}/webmcp.js`, { method: 'HEAD' }), env, {})
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')

    const opt = await worker.fetch(new Request(`${origin}/webmcp.js`, { method: 'OPTIONS' }), env, {})
    assert.equal(opt.status, 204)
  }

  for (const htmlFile of [
    'index.html',
    'copilot.html',
    'guard.html',
    'business.html',
    'start.html',
    'partners.html',
    'discord.html',
    'core.html',
    'grants.html',
    'one.html',
    'blogs.html',
    'gigs.html',
    'nixmas.html',
  ]) {
    const html = readFileSync(join(PUBLIC_DIR, htmlFile), 'utf8')
    assert.match(html, /<script[^>]+src="\/webmcp\.js(?:\?v=[0-9a-zA-Z_-]+)?"[^>]*defer/i, `${htmlFile} must load /webmcp.js with defer`)
  }
})

test('webmcp.js registers 6 safe tools on navigator/document.modelContext & modelcontextready and executes live against real SQLite D1', async () => {
  const db = createSqliteD1()
  try {
    await db.exec(`
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        repo_full_name TEXT,
        is_hub INTEGER NOT NULL DEFAULT 0,
        visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted','private')),
        group_kind TEXT NOT NULL DEFAULT 'community',
        world_link_json TEXT,
        join_policy TEXT NOT NULL DEFAULT 'open',
        discussion_policy TEXT NOT NULL DEFAULT 'members',
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT '2026-12-01T00:00:00Z'
      );
      CREATE TABLE channels (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        key TEXT NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        topic TEXT DEFAULT '',
        guide TEXT DEFAULT '',
        tags TEXT DEFAULT '[]',
        lanes INTEGER NOT NULL DEFAULT 0,
        indexable INTEGER NOT NULL DEFAULT 0,
        slow_mode_s INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE memberships (
        project_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        muted_until TEXT,
        banned_at TEXT,
        PRIMARY KEY (project_id, user_id)
      );
      INSERT INTO projects (id, slug, name, description, repo_full_name, is_hub, visibility, position) VALUES
        ('p_openaw', 'openaw', 'openAW', 'Open Access World hub for projects and MCP.', 'Aitherium/openaw', 1, 'public', 1),
        ('p_aither', 'aitherium', 'Aitherium', 'Sovereign AI platform and tools.', 'Aitherium/aitheros', 0, 'public', 2),
        ('p_secret', 'secret-vault', 'Secret Vault', 'Private internal space oaw_pat_should_never_leak.', NULL, 0, 'private', 3);
      INSERT INTO channels (id, project_id, key, name, type, topic, position) VALUES
        ('c_gen', 'p_openaw', 'general', 'general', 'text', 'General community chat', 1),
        ('c_upd', 'p_openaw', 'updates', 'updates', 'forum', 'Release announcements', 2),
        ('c_priv', 'p_secret', 'vault', 'vault', 'text', 'Private secrets', 1);
    `)

    const env = { ...BASE_ENV, DB: db }
    const webmcpSrc = readFileSync(join(PUBLIC_DIR, 'webmcp.js'), 'utf8')

    function runWebMcp({ origin = 'https://www.openaw.org', attachTarget = 'navigator', deferredReady = false } = {}) {
      const registered = new Map()
      const unregistered = []
      const listeners = new Map()
      let navigatedTo = null
      const mc = {
        registerTool(tool) { registered.set(tool.name, tool) },
        unregisterTool(name) { unregistered.push(name); registered.delete(name) },
      }
      const win = {
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, [])
          listeners.get(type).push(fn)
        },
        dispatchEvent(type) {
          for (const fn of listeners.get(type) || []) fn()
        },
      }
      const nav = attachTarget === 'navigator' && !deferredReady ? { modelContext: mc } : {}
      const doc = attachTarget === 'document' && !deferredReady ? { modelContext: mc } : {}
      const loc = {
        origin,
        hostname: new URL(origin).hostname,
        assign(u) { navigatedTo = u },
      }
      const fetchCalls = []
      const fakeFetch = async (url, init) => {
        fetchCalls.push({ url: String(url), credentials: init && init.credentials })
        return worker.fetch(new Request(String(url), { method: (init && init.method) || 'GET', headers: init && init.headers }), env, {})
      }
      const fn = new Function('window', 'navigator', 'document', 'location', 'fetch', 'AbortController', webmcpSrc)
      fn(win, nav, doc, loc, fakeFetch, AbortController)
      return {
        registered,
        unregistered,
        fetchCalls,
        get navigatedTo() { return navigatedTo },
        triggerReady() {
          nav.modelContext = mc
          win.dispatchEvent('modelcontextready')
        },
        triggerPageHide() {
          win.dispatchEvent('pagehide')
        },
      }
    }

    // 1. No-op when browser has no modelContext
    const noop = runWebMcp({ attachTarget: 'none' })
    assert.equal(noop.registered.size, 0)

    // 2. Registers via document.modelContext
    const viaDoc = runWebMcp({ attachTarget: 'document' })
    assert.deepEqual([...viaDoc.registered.keys()].sort(), [
      'openaw_list_channels',
      'openaw_mcp_connect_info',
      'openaw_navigate',
      'openaw_overview',
      'openaw_search_projects',
      'openaw_task_engineering_quickstart',
    ])

    // 3. Registers on Aither Android WebView 'modelcontextready' event
    const android = runWebMcp({ attachTarget: 'navigator', deferredReady: true })
    assert.equal(android.registered.size, 0)
    android.triggerReady()
    assert.equal(android.registered.size, 6)

    // 4. Execute all 6 tools live on www.openaw.org
    const live = runWebMcp({ origin: 'https://www.openaw.org', attachTarget: 'navigator' })
    assert.equal(live.registered.size, 6)

    const ovRes = await live.registered.get('openaw_overview').execute({})
    const ov = JSON.parse(ovRes.content[0].text)
    assert.equal(ov.site, 'openAW')
    assert.equal(ov.public_projects_count, 2)
    assert.ok(!JSON.stringify(ov).includes('secret-vault'))
    assert.equal(ov.mcp_endpoint, 'https://www.openaw.org/mcp')
    assert.equal(ov.oauth_protected_resource, 'https://www.openaw.org/.well-known/oauth-protected-resource')

    const srRes = await live.registered.get('openaw_search_projects').execute({ query: 'aither' })
    const sr = JSON.parse(srRes.content[0].text)
    assert.equal(sr.total_matched, 2)
    assert.ok(sr.projects.every((p) => p.slug !== 'secret-vault'))

    const chRes = await live.registered.get('openaw_list_channels').execute({ project: 'openaw' })
    const ch = JSON.parse(chRes.content[0].text)
    assert.equal(ch.project.slug, 'openaw')
    assert.deepEqual(ch.channels.map((c) => c.key), ['general', 'updates'])

    const privCh = await live.registered.get('openaw_list_channels').execute({ project: 'secret-vault' })
    assert.equal(privCh.isError, true)

    const navOk = await live.registered.get('openaw_navigate').execute({ path: '/copilot' })
    assert.equal(JSON.parse(navOk.content[0].text).navigated, true)
    assert.equal(live.navigatedTo, 'https://www.openaw.org/copilot')

    const navBad = await live.registered.get('openaw_navigate').execute({ path: 'https://evil.example/phish' })
    assert.equal(navBad.isError, true)
    assert.match(navBad.content[0].text, /same-origin/i)

    const navJs = await live.registered.get('openaw_navigate').execute({ path: 'javascript:alert(1)' })
    assert.equal(navJs.isError, true)

    const infoRes = await live.registered.get('openaw_mcp_connect_info').execute({})
    const info = JSON.parse(infoRes.content[0].text)
    assert.equal(info.mcp_endpoint, 'https://www.openaw.org/mcp')
    assert.deepEqual(info.authorization_servers, ['https://idp.aitherium.com/identity'])
    assert.equal(info.mcp_json_snippet.mcpServers.openaw.url, 'https://www.openaw.org/mcp')
    assert.ok(!JSON.stringify(info).includes('oaw_pat_'))

    const teRes = await live.registered.get('openaw_task_engineering_quickstart').execute({ mode: 'engineering-team' })
    const te = JSON.parse(teRes.content[0].text)
    assert.equal(te.default_zero_gpu_preset, 'byok-starter')
    assert.equal(te.steps.length, 6)
    assert.equal(te.mode_packs.length, 3)
    assert.equal(te.selected_mode.id, 'mode-engineering-team')
    assert.equal(te.mcp_endpoints.opencopilot, 'https://opencopilot.dev/mcp')
    assert.equal(te.mcp_endpoints.aitheros, 'https://mcp.aitherium.com/mcp')
    assert.equal(te.mcp_endpoints.iris_studio, 'https://iris.a30.run/mcp')
    assert.ok(!JSON.stringify(te).includes('oaw_pat_'))

    // Every WebMCP fetch must omit credentials
    assert.ok(live.fetchCalls.length > 0)
    assert.ok(live.fetchCalls.every((c) => c.credentials === 'omit'))

    // 5. Also verify on opencopilot.dev
    const cp = runWebMcp({ origin: 'https://opencopilot.dev', attachTarget: 'navigator' })
    const cpInfo = JSON.parse((await cp.registered.get('openaw_mcp_connect_info').execute({})).content[0].text)
    assert.equal(cpInfo.server_name, 'OpenCopilot')
    assert.equal(cpInfo.mcp_endpoint, 'https://opencopilot.dev/mcp')
    assert.equal(cpInfo.oauth_protected_resource, 'https://opencopilot.dev/.well-known/oauth-protected-resource')
    assert.equal(cpInfo.mcp_json_snippet.mcpServers.opencopilot.url, 'https://opencopilot.dev/mcp')

    // 6. pagehide unregisters tools cleanly
    live.triggerPageHide()
    assert.equal(live.unregistered.length, 6)
    assert.equal(live.registered.size, 0)
  } finally {
    db.close()
  }
})

test('public/app.js uses live https://a30.run/android (v1.9.39) with zero stale v0.5.2 APK links', () => {
  const appJs = readFileSync(join(PUBLIC_DIR, 'app.js'), 'utf8')
  assert.equal(/aither-android-v0\.5\.2|v0\.5\.2/i.test(appJs), false, 'app.js must not reference stale v0.5.2')
  const matches = appJs.match(/https:\/\/a30\.run\/android/g) || []
  assert.ok(matches.length >= 4, `expected at least 4 https://a30.run/android links in app.js, found ${matches.length}`)
  assert.ok(appJs.includes('v1.9.39'), 'app.js must advertise v1.9.39')

  // Guard against missing local scripts referenced by public/index.html
  const indexHtml = readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8')
  for (const scriptFile of ['home-entry.js', 'search-core.js', 'ecosystem-catalog.js', 'app.js', 'webmcp.js']) {
    assert.ok(indexHtml.includes(`/${scriptFile}`), `index.html expected to reference /${scriptFile}`)
    assert.ok(readFileSync(join(PUBLIC_DIR, scriptFile), 'utf8').length > 0, `public/${scriptFile} must exist and be non-empty`)
  }
})

test('GET /api/onboarding/task-engineering and public/start.html + copilot.html expose Task Engineering (2027) 6-step stack', async () => {
  const res = await worker.fetch(new Request('https://www.openaw.org/api/onboarding/task-engineering'), BASE_ENV, {})
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('access-control-allow-origin'), '*')
  const data = await res.json()
  assert.equal(data.ok, true)
  assert.equal(data.default_zero_gpu_preset, 'byok-starter')
  assert.equal(data.steps.length, 6)
  assert.deepEqual(
    data.mode_packs.map((m) => m.id),
    ['mode-business-desk', 'mode-iris-eusyra-studio', 'mode-engineering-team']
  )

  const startHtml = readFileSync(join(PUBLIC_DIR, 'start.html'), 'utf8')
  for (const needle of [
    'id="task-engineering-stack"',
    'adk mcp deploy',
    'https://a30.run/android',
    'v1.9.39',
    'peeojgjhjficedkncdejbfnacooodbak',
    'mode-business-desk',
    'mode-iris-eusyra-studio',
    'mode-engineering-team',
  ]) {
    assert.ok(startHtml.includes(needle), `start.html missing ${needle}`)
  }

  const copilotHtml = readFileSync(join(PUBLIC_DIR, 'copilot.html'), 'utf8')
  for (const needle of [
    'id="task-engineering"',
    'byok-starter',
    'adk quickstart --cloud',
    'adk byok status',
    'awsh mode use engineering-team',
    'https://opencopilot.dev/mcp',
    'https://mcp.aitherium.com/mcp',
    'https://iris.a30.run/mcp',
  ]) {
    assert.ok(copilotHtml.includes(needle), `copilot.html missing ${needle}`)
  }
})
