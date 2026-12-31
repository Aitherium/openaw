// node --test cloudflare/openaw-app/test/worker-copilot.test.mjs
// Verifies OpenCopilot (opencopilot.dev + openaw.org/copilot) routing,
// /api/copilot/* endpoints, and MCP get_opencopilot_router_config.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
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

test('public/copilot.html surfaces Fireworks, Subconscious & Crusoe prefix-cache comparisons and live receipts', async () => {
  const html = await readFile(new URL('../public/copilot.html', import.meta.url), 'utf8')
  assert.match(html, /id="compare-providers"/)
  assert.match(html, /Fireworks AI/)
  assert.match(html, /Subconscious/)
  assert.match(html, /Crusoe Cloud/)
  assert.match(html, /aitherium\.com\/router\//)
  assert.match(html, /shop\.aitherium\.com\/pass/)
  assert.doesNotMatch(html, /aitherium\.com\/compare\//)
  assert.match(html, /\$0\.0826/)
  assert.doesNotMatch(html, /\bAether/i)
})

test('opencopilot.dev /pricing, /buy, and /pro redirect 301 off openaw.org to shop.aitherium.com/pass', async () => {
  for (const p of ['/pricing', '/buy', '/pro']) {
    const r = await worker.fetch(new Request(`https://opencopilot.dev${p}`), BASE_ENV, {})
    assert.equal(r.status, 301)
    assert.equal(r.headers.get('location'), 'https://shop.aitherium.com/pass')
  }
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
  assert.equal(data.version, '0.4.2')
  assert.equal(data.license, 'MITNC-1.0')
  assert.equal(data.dev_pack.version, '0.4.2')
  assert.equal(data.dev_pack.awpack, 'opencopilot-dev')
  assert.equal(data.dev_pack.unified_installer_sh, 'curl -fsSL https://a30.sh/opencopilot | sh')
  assert.equal(data.dev_pack.unified_installer_ps, 'irm https://a30.run/opencopilot | iex')
  assert.equal(data.dev_pack.npm_launcher, 'npx @aitherium/awsh')
  assert.equal(data.stack_versions['openaw-copilot'], '0.4.2')
  assert.equal(data.stack_versions['awsh-tui'], '4.6.7')
  assert.equal(data.stack_versions['@aitherium/awsh'], '4.6.7')
  assert.equal(data.stack_versions.awdk, '4.2.9')
  assert.equal(data.stack_versions.awrouter, '0.3.2')
  assert.doesNotMatch(JSON.stringify(data), /bonsai2\.5-27b-5090|RTX 5090|DGX Spark/)
  assert.equal(data.aither_router.landing_url, 'https://aitherium.com/router/')
  assert.equal(data.aither_router.default_local_model, 'aitherzeal-35b')
  assert.equal(data.aither_router.local_v1_url, 'http://127.0.0.1:8150/v1')
  assert.equal(data.aither_router.local_tls_v1_url, 'https://127.0.0.1:8150/v1')
  assert.equal(data.aither_router.local_anthropic_url, 'http://127.0.0.1:8150')
  assert.deepEqual(data.aither_router.local_schemes, ['https', 'http'])
  assert.equal(data.openaw.hub_url, 'https://www.openaw.org')
  assert.equal(data.aitheros_url, 'https://aitherium.io/')
  assert.equal(data.fairies_hpc_url, 'https://fairies.space/')
  assert.match(data.os_formula, /awnix × awsh × awdk \+ Aitherium/i)
  assert.equal(data.presets.length, 7)
  const presetIds = data.presets.map((p) => p.id)
  assert.ok(presetIds.includes('byok-starter'))
  assert.ok(presetIds.includes('hybrid-deepseek'))
  assert.ok(presetIds.includes('hybrid-neon'))
  assert.ok(presetIds.includes('hybrid-deepseek-neon'))
  const byokPreset = data.presets.find((p) => p.id === 'byok-starter')
  assert.equal(byokPreset.require_local_gpu, false)
  assert.equal(byokPreset.requires_byok, true)
  assert.equal(byokPreset.tier1_provider, 'byok')
  assert.equal(data.task_engineering.default_zero_gpu_preset, 'byok-starter')
  assert.equal(data.task_engineering.mode_packs.length, 3)
  assert.equal(data.task_engineering.mcp_servers.opencopilot, 'https://opencopilot.dev/mcp')
  assert.equal(data.task_engineering.mcp_servers.aitheros, 'https://mcp.aitherium.com/mcp')
  assert.equal(data.task_engineering.mcp_servers.iris_studio, 'https://iris.a30.run/mcp')
  assert.equal(data.spine.length, 5)
})

test('/api/copilot/config generates client configs for GET and POST (including awsh & local_tls)', async () => {
  const resGet = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config?client=claude_code&preset=sovereign&router=local'),
    BASE_ENV,
    {}
  )
  assert.equal(resGet.status, 200)
  const dGet = await resGet.json()
  assert.equal(dGet.ok, true)
  assert.equal(dGet.endpoint, 'http://127.0.0.1:8150/v1')
  assert.match(dGet.snippet, /http:\/\/127\.0\.0\.1:8150/)
  assert.match(dGet.snippet, /aitherzeal-35b/)

  const resAwshTls = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config?client=awsh&preset=sovereign&router=local_tls'),
    BASE_ENV,
    {}
  )
  assert.equal(resAwshTls.status, 200)
  const dAwshTls = await resAwshTls.json()
  assert.equal(dAwshTls.ok, true)
  assert.equal(dAwshTls.client, 'awsh')
  assert.equal(dAwshTls.endpoint, 'https://127.0.0.1:8150/v1')
  assert.match(dAwshTls.snippet, /export AWROUTER_URL="https:\/\/127\.0\.0\.1:8150"/)
  assert.match(dAwshTls.snippet, /export AITHER_ROUTER_URL="https:\/\/127\.0\.0\.1:8150"/)
  assert.doesNotMatch(dAwshTls.snippet, /export (?:AWROUTER_URL|AITHER_ROUTER_URL)="[^"]*\/v1"/)
  assert.match(dAwshTls.snippet, /opencopilot guard/)
  assert.match(dAwshTls.snippet, /opencopilot shield/)
  assert.match(dAwshTls.snippet, /awsh router/)
  assert.match(dAwshTls.snippet, /awsh fusion/)
  assert.match(dAwshTls.snippet, /awsh bricks/)
  assert.match(dAwshTls.snippet, /awsh solve/)

  const resHybridDs = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config?preset=hybrid-deepseek'),
    BASE_ENV,
    {}
  )
  assert.equal(resHybridDs.status, 200)
  const dHybridDs = await resHybridDs.json()
  assert.equal(dHybridDs.preset, 'hybrid-deepseek')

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
  assert.equal(dPost.endpoint, 'https://api.aitherium.com/v1')
  assert.match(dPost.snippet, /https:\/\/api\.aitherium\.com\/v1/)
  assert.match(dPost.snippet, /aither-fusion-balanced/)

  const resByok = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config?client=awsh&preset=byok-starter&router=local'),
    BASE_ENV,
    {}
  )
  assert.equal(resByok.status, 200)
  const dByok = await resByok.json()
  assert.equal(dByok.preset, 'byok-starter')
  assert.match(dByok.snippet, /uv tool install awsh-tui/)
  assert.match(dByok.snippet, /adk quickstart --cloud/)
  assert.match(dByok.snippet, /adk byok status/)
  assert.match(dByok.snippet, /awsh mode use engineering-team/)

  const resMcp = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/config?client=openaw_mcp&preset=byok-starter&router=local'),
    BASE_ENV,
    {}
  )
  assert.equal(resMcp.status, 200)
  const dMcp = await resMcp.json()
  assert.match(dMcp.snippet, /https:\/\/opencopilot\.dev\/mcp/)
  assert.match(dMcp.snippet, /https:\/\/mcp\.aitherium\.com\/mcp/)
  assert.match(dMcp.snippet, /https:\/\/iris\.a30\.run\/mcp/)
  assert.match(dMcp.snippet, /Bearer \$\{AITHER_TOKEN\}/)

  // /api/health, /llms.txt, /spec/fusion-policy.schema.json, /robots.txt, /sitemap.xml on opencopilot.dev
  const resHealth = await worker.fetch(new Request('https://opencopilot.dev/api/health'), BASE_ENV, {})
  assert.equal(resHealth.status, 200)
  assert.equal((await resHealth.json()).ok, true)

  const resLlms = await worker.fetch(new Request('https://opencopilot.dev/llms.txt'), BASE_ENV, {})
  assert.equal(resLlms.status, 200)
  assert.match(await resLlms.text(), /https:\/\/opencopilot\.dev/)

  const resSchema = await worker.fetch(new Request('https://opencopilot.dev/spec/fusion-policy.schema.json'), BASE_ENV, {})
  assert.equal(resSchema.status, 200)
  assert.match(await resSchema.text(), /fusion-policy\.schema\.json/)

  const resRobots = await worker.fetch(new Request('https://opencopilot.dev/robots.txt'), BASE_ENV, {})
  assert.equal(resRobots.status, 200)
  assert.match(await resRobots.text(), /Sitemap: https:\/\/opencopilot\.dev\/sitemap\.xml/)

  const resSitemap = await worker.fetch(new Request('https://opencopilot.dev/sitemap.xml'), BASE_ENV, {})
  assert.equal(resSitemap.status, 200)
  const smText = await resSitemap.text()
  assert.match(smText, /https:\/\/opencopilot\.dev\//)
  assert.doesNotMatch(smText, /https:\/\/www\.openaw\.org\//)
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

test('wrangler.toml keeps all production custom domains (openaw.org, a30.report; opencopilot.dev on standalone island)', async (t) => {
  const wranglerUrl = new URL('../wrangler.toml', import.meta.url)
  if (!existsSync(wranglerUrl)) {
    t.skip('private wrangler.toml excluded from standalone public mirror')
    return
  }
  const toml = await readFile(wranglerUrl, 'utf8')
  for (const host of [
    'openaw.org',
    'www.openaw.org',
    'a30.report',
    'www.a30.report'
  ]) {
    assert.match(
      toml,
      new RegExp(`pattern\\s*=\\s*"${host.replace(/\./g, '\\.')}"\\s*,\\s*custom_domain\\s*=\\s*true`),
      `wrangler.toml missing custom_domain route for ${host} — deploying openaw without it deletes DNS & TLS`
    )
  }
  const copilotWranglerUrl = new URL('../../opencopilot-dev/wrangler.toml', import.meta.url)
  if (existsSync(copilotWranglerUrl)) {
    const copilotToml = await readFile(copilotWranglerUrl, 'utf8')
    for (const host of ['opencopilot.dev', 'www.opencopilot.dev']) {
      assert.match(
        copilotToml,
        new RegExp(`pattern\\s*=\\s*"${host.replace(/\./g, '\\.')}"\\s*,\\s*custom_domain\\s*=\\s*true`),
        `opencopilot-dev/wrangler.toml missing custom_domain route for ${host}`
      )
    }
  }
})

test('copilot.html and guard.html stay aligned with openaw-copilot v0.4.1, single-command front door, unified awsh CLI, and awzeal receipts', async () => {
  const copilotHtml = await readFile(new URL('../public/copilot.html', import.meta.url), 'utf8')
  const guardHtml = await readFile(new URL('../public/guard.html', import.meta.url), 'utf8')
  assert.match(copilotHtml, /curl -fsSL https:\/\/a30\.sh\/opencopilot \| sh/)
  assert.match(copilotHtml, /irm https:\/\/a30\.run\/opencopilot \| iex/)
  assert.match(copilotHtml, /uv tool install --upgrade openaw-copilot/)
  assert.match(copilotHtml, /pip install openaw-copilot awdk awsh-tui awrouter/)
  assert.match(copilotHtml, /npx @aitherium\/awsh/)
  assert.match(copilotHtml, /v0\.4\.2/)
  assert.match(copilotHtml, /MITNC-1\.0/)
  assert.match(copilotHtml, /uv tool install awsh-tui/)
  assert.match(copilotHtml, /adk pack install mode-engineering-team && adk pack enable mode-engineering-team|adk pack install mode-engineering-team &amp;&amp; adk pack enable mode-engineering-team/)
  assert.match(copilotHtml, /awsh guard/)
  assert.match(copilotHtml, /awsh shield/)
  assert.match(copilotHtml, /awsh router/)
  assert.match(copilotHtml, /awsh fusion/)
  assert.match(copilotHtml, /awsh solve/)
  assert.match(copilotHtml, /awsh bricks/)
  assert.match(copilotHtml, /data-client="awsh"/)
  assert.match(copilotHtml, /data-router="local_tls"/)
  assert.match(copilotHtml, /href="\/guard"/)
  assert.match(copilotHtml, /174\.37 tok\/s/)
  assert.match(copilotHtml, /https:\/\/a30\.sh\/awzeal/)
  assert.match(copilotHtml, /id="github-services"/)
  assert.match(copilotHtml, /\/api\/copilot\/github\/webhook/)
  assert.doesNotMatch(copilotHtml, /v0\.1\.0/)
  assert.doesNotMatch(copilotHtml, new RegExp('0\\.3\\.0'))
  assert.doesNotMatch(copilotHtml, new RegExp('aither' + '-adk'))
  assert.doesNotMatch(copilotHtml, new RegExp(':81' + '51'))
  assert.doesNotMatch(copilotHtml, /OpenRouter BYOK/)
  assert.match(guardHtml, /Aitherium\/opencopilot@v0\.4\.2/)
  assert.match(guardHtml, /MITNC-1\.0/)
  assert.match(guardHtml, /curl -fsSL https:\/\/a30\.sh\/opencopilot \| sh/)
  assert.match(guardHtml, /awsh guard/)
  assert.match(guardHtml, /awsh shield/)
  assert.match(guardHtml, /pip install openaw-copilot/)
  assert.doesNotMatch(guardHtml, new RegExp('0\\.3\\.0'))
  assert.doesNotMatch(guardHtml, new RegExp('aither' + '-adk'))
  assert.doesNotMatch(guardHtml, new RegExp(':81' + '51'))
})

async function signGitHubPayload(secret, body) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const buf = await crypto.subtle.sign('HMAC', key, enc.encode(body))
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
  return `sha256=${hex}`
}

test('POST /api/copilot/github/webhook fails closed without secret or valid HMAC and queues PR review & @opencopilot fix jobs', async () => {
  // 1. Unconfigured secret -> 503
  const r503 = await worker.fetch(
    new Request('https://www.openaw.org/api/copilot/github/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-github-event': 'ping' },
      body: '{}'
    }),
    BASE_ENV,
    {}
  )
  assert.equal(r503.status, 503)

  const SECRET = 'whsec_test_opencopilot_123'
  const envWithSecret = { ...BASE_ENV, GITHUB_WEBHOOK_SECRET: SECRET }

  // 2. Bad signature -> 401
  const r401 = await worker.fetch(
    new Request('https://www.openaw.org/api/copilot/github/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': 'sha256=' + '0'.repeat(64)
      },
      body: '{"action":"opened"}'
    }),
    envWithSecret,
    {}
  )
  assert.equal(r401.status, 401)

  // 3. Valid pull_request opened -> 202 queued auto_pr_review
  const prBody = JSON.stringify({
    action: 'opened',
    repository: { full_name: 'Aitherium/opencopilot', private: false },
    pull_request: { number: 42, title: 'Fix router timeout', head: { sha: 'abc1234' } },
    sender: { login: 'alice', type: 'User' },
    installation: { id: 999 }
  })
  const prSig = await signGitHubPayload(SECRET, prBody)
  const rPr = await worker.fetch(
    new Request('https://www.openaw.org/api/copilot/github/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'pull_request',
        'x-github-delivery': 'deliv-pr-42',
        'x-hub-signature-256': prSig
      },
      body: prBody
    }),
    envWithSecret,
    {}
  )
  assert.equal(rPr.status, 202)
  const prJson = await rPr.json()
  assert.equal(prJson.ok, true)
  assert.equal(prJson.queued, true)
  assert.equal(prJson.job_kind, 'auto_pr_review')
  assert.equal(prJson.repo, 'Aitherium/opencopilot')
  assert.equal(prJson.pr_number, 42)

  // 4. Valid issue_comment with @opencopilot fix -> 202 queued issue_fix
  const fixBody = JSON.stringify({
    action: 'created',
    repository: { full_name: 'Aitherium/opencopilot', private: false },
    issue: { number: 77, title: 'Broken CI on Linux' },
    comment: { body: 'Hey @opencopilot fix this flaky test please' },
    sender: { login: 'bob', type: 'User' }
  })
  const fixSig = await signGitHubPayload(SECRET, fixBody)
  const rFix = await worker.fetch(
    new Request('https://opencopilot.dev/api/copilot/github/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'issue_comment',
        'x-github-delivery': 'deliv-fix-77',
        'x-hub-signature-256': fixSig
      },
      body: fixBody
    }),
    envWithSecret,
    {}
  )
  assert.equal(rFix.status, 202)
  const fixJson = await rFix.json()
  assert.equal(fixJson.job_kind, 'issue_fix')
  assert.equal(fixJson.pr_number, 77)

  // 5. Bot comment ignored cleanly (prevents infinite loops)
  const botBody = JSON.stringify({
    action: 'created',
    repository: { full_name: 'Aitherium/opencopilot', private: false },
    issue: { number: 77, title: 'Broken CI on Linux' },
    comment: { body: '@opencopilot fix' },
    sender: { login: 'opencopilot[bot]', type: 'Bot' }
  })
  const botSig = await signGitHubPayload(SECRET, botBody)
  const rBot = await worker.fetch(
    new Request('https://www.openaw.org/api/copilot/github/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'issue_comment',
        'x-github-delivery': 'deliv-bot-77',
        'x-hub-signature-256': botSig
      },
      body: botBody
    }),
    envWithSecret,
    {}
  )
  assert.equal(rBot.status, 200)
  const botJson = await rBot.json()
  assert.equal(botJson.ignored, true)
  assert.equal(botJson.reason, 'bot_comment')

  // 6. Manifest advertises github_services on both opencopilot.dev and openaw.org
  const rMan = await worker.fetch(new Request('https://opencopilot.dev/api/copilot/manifest'), BASE_ENV, {})
  assert.equal(rMan.status, 200)
  const man = await rMan.json()
  assert.equal(man.github_services.enabled, true)
  assert.equal(man.github_services.openaw_webhook_url, 'https://www.openaw.org/api/copilot/github/webhook')
  assert.equal(man.github_services.services.length, 3)
})

test('TIER5 §2 #7: awsh and awdk router URLs normalize trailing /v1 to root origin across all router modes', async () => {
  const { normalizeRouterRootUrl } = await import('../src/workspace-copilot.js')
  assert.equal(typeof normalizeRouterRootUrl, 'function')
  assert.equal(normalizeRouterRootUrl('http://127.0.0.1:8150/v1'), 'http://127.0.0.1:8150')
  assert.equal(normalizeRouterRootUrl('https://127.0.0.1:8150/v1/'), 'https://127.0.0.1:8150')
  assert.equal(normalizeRouterRootUrl('https://api.aitherium.com/V1///'), 'https://api.aitherium.com')
  assert.equal(normalizeRouterRootUrl('http://127.0.0.1:8150/'), 'http://127.0.0.1:8150')

  const cases = [
    ['local', 'http://127.0.0.1:8150', 'http://127.0.0.1:8150/v1'],
    ['local_tls', 'https://127.0.0.1:8150', 'https://127.0.0.1:8150/v1'],
    ['aitherium', 'https://api.aitherium.com', 'https://api.aitherium.com/v1']
  ]
  for (const client of ['awsh', 'awdk']) {
    for (const [router, expectedRoot, expectedEndpoint] of cases) {
      const res = await worker.fetch(
        new Request(`https://opencopilot.dev/api/copilot/config?client=${client}&preset=sovereign&router=${router}`),
        BASE_ENV,
        {}
      )
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.equal(data.endpoint, expectedEndpoint, `${client}/${router} endpoint keeps /v1`)
      assert.ok(
        data.snippet.includes(`export AWROUTER_URL="${expectedRoot}"`),
        `${client}/${router} AWROUTER_URL must be root URL ${expectedRoot}`
      )
      assert.ok(
        data.snippet.includes(`export AITHER_ROUTER_URL="${expectedRoot}"`),
        `${client}/${router} AITHER_ROUTER_URL must be root URL ${expectedRoot}`
      )
      assert.doesNotMatch(
        data.snippet,
        /export (?:AWROUTER_URL|AITHER_ROUTER_URL)="[^"]*\/v1\/?"/,
        `${client}/${router} must not export /v1 suffix`
      )
    }
  }
})
