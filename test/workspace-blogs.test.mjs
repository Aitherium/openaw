// node --test cloudflare/openaw-app/test/workspace-blogs.test.mjs
// Exercises /blogs, /api/blogs/*, Engineering vs. Journal split, Substack sync
// metadata, per-track RSS 2.0 XML feeds, fail-closed admin gates, live feed
// sync with pinned-track preservation, OpenAPI, and 6 MCP tools against REAL SQLite.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test, { after } from 'node:test'
import worker from '../src/worker.js'
import { resolveBlogTrack, syncLiveBlogs, computeHmacSha256Hex } from '../src/workspace-blogs.js'

const ORIGIN = 'https://openaw-preview.aitherium.com'

const SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  github_id INTEGER UNIQUE,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  gh_created_at TEXT,
  age_attested_at TEXT,
  tos_accepted_at TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT 'read',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT
);
`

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
            out = {"ok": False, "error": "bad op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`

function makeSqliteD1() {
  const child = spawn('python3', ['-u', '-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = ''
  const pending = []
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx)
      buf = buf.slice(idx + 1)
      const fn = pending.shift()
      if (fn) fn(JSON.parse(line))
    }
  })
  const call = (payload) =>
    new Promise((resolve, reject) => {
      pending.push((res) => (res.ok ? resolve(res) : reject(new Error(res.error))))
      child.stdin.write(JSON.stringify(payload) + '\n')
    })

  return {
    async exec(sql) { await call({ op: 'exec', sql }) },
    prepare(sql) {
      let bound = []
      const stmt = {
        bind(...args) { bound = args; return stmt },
        async first() { return (await call({ op: 'query', mode: 'first', sql, args: bound })).result },
        async all() { return { results: (await call({ op: 'query', mode: 'all', sql, args: bound })).results } },
        async run() { return { success: true, meta: { changes: (await call({ op: 'query', mode: 'run', sql, args: bound })).changes } } }
      }
      return stmt
    },
    close() { child.kill() }
  }
}

async function seedUser(db, id, login, token, scopes = 'read write') {
  const tokenHash = createHash('sha256').update(token).digest('hex')
  await db.prepare('INSERT INTO users(id, login, name) VALUES(?,?,?)').bind(id, login, login).run()
  await db.prepare('INSERT INTO api_tokens(id, user_id, name, token_hash, scopes, expires_at) VALUES(?,?,?,?,?,?)')
    .bind(`tok_${id}`, id, 'test', tokenHash, scopes, '2099-01-01T00:00:00.000Z').run()
}

const ADMIN_TOK = 'oaw_pat_admin_blog_token_1234567890'
const USER_TOK = 'oaw_pat_regular_blog_token_12345678'

const db = makeSqliteD1()
after(() => db.close())

const env = {
  DB: db,
  APP_ORIGIN: ORIGIN,
  SITE_ADMIN_LOGINS: 'david'
}

const req = (path, init = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, { waitUntil() {} })

test('dual-blog studio: classifier, CRUD, fail-closed auth, track flip, RSS feeds, sync, OpenAPI & MCP', async () => {
  await db.exec(SCHEMA_SQL)
  await seedUser(db, 'u_admin', 'david', ADMIN_TOK)
  await seedUser(db, 'u_user', 'alice', USER_TOK)

  // 1. Deterministic Engineering vs Journal classification
  assert.equal(resolveBlogTrack({ tags: ['awzeal', 'quantization'], title: 'Sub-1-Bit Qwen4' }), 'engineering')
  assert.equal(resolveBlogTrack({ tags: ['occupysaas', 'open-source'], title: 'Breaking the Double Lock-In' }), 'journal')
  assert.equal(resolveBlogTrack({ track: 'journal', tags: ['cuda'], title: 'CUDA story' }), 'journal')

  // 2. /blogs page renders
  const pageRes = await req('/blogs')
  assert.equal(pageRes.status, 200)
  assert.match(await pageRes.text(), /Dual-Blog Studio|Blog Studio/)

  // 3. Fail-closed auth on writes (anon 401, non-admin 403)
  const anonPost = await req('/api/blogs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Should Fail' })
  })
  assert.equal(anonPost.status, 401)

  const userPost = await req('/api/blogs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({ title: 'Should Fail Non-Admin' })
  })
  assert.equal(userPost.status, 403)

  // 4. Admin creates an engineering post (draft) and a journal post (published)
  const createEng = await req('/api/blogs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOK}` },
    body: JSON.stringify({
      title: 'AitherZeal 35B CUDA Kernel Benchmarks',
      slug: 'aitherzeal-cuda-benchmarks',
      tags: ['awzeal', 'cuda'],
      status: 'draft',
      excerpt: 'Measured tok/s on RTX 5090.',
      content_md: '# Benchmarks\n\nFast.'
    })
  })
  assert.equal(createEng.status, 201)
  const engData = await createEng.json()
  assert.equal(engData.post.track, 'engineering')
  assert.equal(engData.post.substack_sync, 'skip')

  const createJrn = await req('/api/blogs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOK}` },
    body: JSON.stringify({
      title: 'Why We Built OccupySaaS in the Open',
      slug: 'why-occupysaas-open',
      tags: ['occupysaas', 'founder'],
      status: 'published',
      excerpt: 'Sovereign software for builders.',
      content_md: '# Open\n\nNo lock-in.'
    })
  })
  assert.equal(createJrn.status, 201)
  const jrnData = await createJrn.json()
  assert.equal(jrnData.post.track, 'journal')
  assert.equal(jrnData.post.substack_sync, 'auto')

  // 5. Public GET hides drafts; admin GET sees both
  const pubList = await (await req('/api/blogs')).json()
  assert.equal(pubList.can_manage, false)
  assert.equal(pubList.posts.length, 1)
  assert.equal(pubList.posts[0].slug, 'why-occupysaas-open')

  const draftBlocked = await req('/api/blogs/aitherzeal-cuda-benchmarks')
  assert.equal(draftBlocked.status, 403)

  const adminList = await (await req('/api/blogs', { headers: { authorization: `Bearer ${ADMIN_TOK}` } })).json()
  assert.equal(adminList.can_manage, true)
  assert.equal(adminList.posts.length, 2)
  assert.equal(adminList.counts.engineering, 1)
  assert.equal(adminList.counts.journal, 1)

  // 6. 1-click track flip + publish automatically flips substack_sync
  const flipRes = await req('/api/blogs/aitherzeal-cuda-benchmarks', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOK}` },
    body: JSON.stringify({ track: 'journal', status: 'published' })
  })
  assert.equal(flipRes.status, 200)
  const flipped = await flipRes.json()
  assert.equal(flipped.post.track, 'journal')
  assert.equal(flipped.post.track_pinned, true)
  assert.equal(flipped.post.substack_sync, 'auto')

  // Flip back to engineering -> substack_sync goes back to skip
  const flipBack = await req('/api/blogs/aitherzeal-cuda-benchmarks', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOK}` },
    body: JSON.stringify({ track: 'engineering' })
  })
  assert.equal((await flipBack.json()).post.substack_sync, 'skip')

  // 7. Per-track RSS 2.0 feeds only include published posts from their track
  const engRss = await req('/api/blogs/rss/engineering.xml')
  assert.equal(engRss.status, 200)
  const engXml = await engRss.text()
  assert.match(engXml, /AitherZeal 35B CUDA Kernel Benchmarks/)
  assert.doesNotMatch(engXml, /Why We Built OccupySaaS/)

  const jrnRss = await req('/api/blogs/rss/journal.xml')
  assert.equal(jrnRss.status, 200)
  const jrnXml = await jrnRss.text()
  assert.match(jrnXml, /Why We Built OccupySaaS/)
  assert.doesNotMatch(jrnXml, /AitherZeal 35B CUDA Kernel Benchmarks/)

  // 8. Live feed sync preserves track_pinned overrides & matches Substack archive
  const mockXml = `<?xml version="1.0"?><rss version="2.0"><channel>
    <item>
      <title>AitherZeal 35B CUDA Kernel Benchmarks</title>
      <link>https://aitherium.com/blog/aitherzeal-cuda-benchmarks</link>
      <description>Updated excerpt</description>
      <category>founder</category>
    </item>
    <item>
      <title>Raise Them Right</title>
      <link>https://aitherium.com/blog/raise-them-right</link>
      <description>Founder essay</description>
      <category>philosophy</category>
    </item>
  </channel></rss>`
  const mockSubstack = {
    posts: [{ title: 'Raise Them Right', canonical_url: 'https://aitherium.substack.com/p/raise-them-right', audience: 'everyone' }]
  }
  const syncOut = await syncLiveBlogs(env, 'david', {
    fetcher: async (u) => {
      if (String(u).includes('rss.xml')) return new Response(mockXml, { status: 200 })
      return new Response(JSON.stringify(mockSubstack), { status: 200 })
    }
  })
  assert.equal(syncOut.ok, true)
  assert.equal(syncOut.veil_count, 2)
  assert.equal(syncOut.substack_matched, 1)

  // Pinned engineering post stayed engineering even though mock RSS had 'founder' tag!
  const pinnedCheck = await (await req('/api/blogs/aitherzeal-cuda-benchmarks')).json()
  assert.equal(pinnedCheck.post.track, 'engineering')

  // Synced journal post matched Substack URL and marked synced!
  const subCheck = await (await req('/api/blogs/raise-them-right')).json()
  assert.equal(subCheck.post.track, 'journal')
  assert.equal(subCheck.post.substack_sync, 'synced')
  assert.equal(subCheck.post.substack_url, 'https://aitherium.substack.com/p/raise-them-right')

  // 9. OpenAPI + MCP tools registered & working
  const openapi = await (await req('/api/openapi.json')).json()
  assert.ok(openapi.paths['/api/blogs'])
  assert.ok(openapi.paths['/api/blogs/sync'])

  const mcpList = await (await req('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOK}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'blog_list', arguments: { track: 'journal' } } })
  })).json()
  const mcpText = mcpList.result.content[0].text
  assert.match(mcpText, /raise-them-right/)

  const mcpFlip = await (await req('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOK}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'blog_set_track', arguments: { slug: 'raise-them-right', track: 'engineering' } } })
  })).json()
  assert.equal(JSON.parse(mcpFlip.result.content[0].text).track, 'engineering')

  // 10. Multi-tenant self-serve publications: non-admin Alice creates her own blog, connects Substack & own website!
  await seedUser(db, 'u_bob', 'bob', 'oaw_pat_bob_outsider_token_9999999')
  const BOB_TOK = 'oaw_pat_bob_outsider_token_9999999'

  // SSRF guard: private / localhost webhook rejected (400)
  const badHook = await req('/api/blogs/sites', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({ name: 'Alice Lab', slug: 'alice-lab', publish_webhook_url: 'https://127.0.0.1/hook' })
  })
  assert.equal(badHook.status, 400)

  // Alice creates her own hybrid publication with Substack + external website
  const createSite = await req('/api/blogs/sites', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({
      name: 'Alice Systems & Notes',
      slug: 'alice-lab',
      description: 'Independent compiler engineering + personal newsletter.',
      hosting_mode: 'hybrid',
      website_url: 'https://alice.dev',
      substack_url: 'https://alicelab.substack.com',
      substack_track: 'journal',
      eng_label: 'Systems',
      journal_label: 'Letters'
    })
  })
  assert.equal(createSite.status, 201)
  const siteData = (await createSite.json()).site
  assert.equal(siteData.slug, 'alice-lab')
  assert.equal(siteData.urls.hosted_blog, `${ORIGIN}/b/alice-lab`)
  assert.equal(siteData.urls.substack_import_rss, `${ORIGIN}/api/blogs/sites/alice-lab/rss/journal.xml`)
  assert.equal(siteData.urls.json_feed, `${ORIGIN}/api/blogs/sites/alice-lab/feed.json`)

  // Bob (outsider) CANNOT write to Alice's publication (403)
  const bobBlocked = await req('/api/blogs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BOB_TOK}` },
    body: JSON.stringify({ site: 'alice-lab', title: 'Hijack Attempt' })
  })
  assert.equal(bobBlocked.status, 403)

  // Alice publishes a post in her own publication (same slug 'why-occupysaas-open' does NOT collide with aitherium!)
  const alicePub = await req('/api/blogs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({
      site: 'alice-lab',
      slug: 'why-occupysaas-open',
      title: 'Alice First Letter',
      track: 'journal',
      status: 'published',
      excerpt: 'Hello from Alice own publication.',
      content_md: '# Hello Readers\n\nHosted on openAW and syndicated to **alice.dev** and Substack.'
    })
  })
  assert.equal(alicePub.status, 201)
  const alicePost = (await alicePub.json()).post
  assert.equal(alicePost.site_slug, 'alice-lab')
  assert.equal(alicePost.hosted_url, `${ORIGIN}/b/alice-lab/why-occupysaas-open`)
  assert.equal(alicePost.canonical_url, 'https://alice.dev/blog/why-occupysaas-open')

  // Public hosted blog reader /b, /b/alice-lab, /b/alice-lab/why-occupysaas-open
  const dirPage = await req('/b')
  assert.equal(dirPage.status, 200)
  assert.match(await dirPage.text(), /Alice Systems/)

  const pubIdx = await req('/b/alice-lab')
  assert.equal(pubIdx.status, 200)
  const pubIdxHtml = await pubIdx.text()
  assert.match(pubIdxHtml, /Alice First Letter/)
  assert.match(pubIdxHtml, /Letters/)

  const artPage = await req('/b/alice-lab/why-occupysaas-open')
  assert.equal(artPage.status, 200)
  const artHtml = await artPage.text()
  assert.match(artHtml, /Hello Readers/)
  assert.match(artHtml, /rel="canonical" href="https:\/\/alice\.dev\/blog\/why-occupysaas-open"/)

  // Per-site RSS (for Alice's Substack importer), JSON Feed 1.1 (for alice.dev), and Markdown download
  const aliceRss = await req('/api/blogs/sites/alice-lab/rss/journal.xml')
  assert.equal(aliceRss.status, 200)
  assert.match(await aliceRss.text(), /Alice First Letter/)

  const aliceJsonFeed = await req('/api/blogs/sites/alice-lab/feed.json')
  assert.equal(aliceJsonFeed.status, 200)
  assert.equal(aliceJsonFeed.headers.get('access-control-allow-origin'), '*')
  const jf = await aliceJsonFeed.json()
  assert.equal(jf.version, 'https://jsonfeed.org/version/1.1')
  assert.equal(jf.items.length, 1)
  assert.equal(jf.items[0].title, 'Alice First Letter')

  const aliceMd = await req('/api/blogs/sites/alice-lab/posts/why-occupysaas-open.md')
  assert.equal(aliceMd.status, 200)
  assert.match(await aliceMd.text(), /site: "alice-lab"/)

  // Aitherium feed still isolated (does NOT leak Alice's posts!)
  const aithRssCheck = await (await req('/api/blogs/rss/journal.xml')).text()
  assert.doesNotMatch(aithRssCheck, /Alice First Letter/)
})

test('P0 homepage focus & Blog Studio UI controls', async () => {
  const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  assert.match(indexHtml, /<a href="\/one">/)
  // Homepage stays focused on center Ask/Search with zero premature Blog or off-site links
  assert.doesNotMatch(indexHtml, /<a[^>]+href="https?:\/\//i)

  const blogsHtml = readFileSync(new URL('../public/blogs.html', import.meta.url), 'utf8')
  assert.match(blogsHtml, /id="fUploadCoverBtn"/)
  assert.match(blogsHtml, /id="fInsertImgBtn"/)
  assert.match(blogsHtml, /id="smTestWebhookBtn"/)
  assert.match(blogsHtml, /id="smWebhookSecret"/)
  assert.match(blogsHtml, /id="smCnameGuide"/)
  assert.match(blogsHtml, /id="smExportCsvBtn"/)
})

test('P1/P2 signed publish webhooks (HMAC-SHA256), delivery log, test ping, SSRF guard & GitHub writeback', async () => {
  // Verify Alice's site has an auto-generated webhook_secret visible ONLY to Alice (never public/Bob)
  const BOB_TOK = 'oaw_pat_bob_outsider_token_9999999'

  const publicSiteRes = await (await req('/api/blogs/sites/alice-lab')).json()
  assert.equal(publicSiteRes.site.webhook_secret, undefined)
  assert.equal(publicSiteRes.site.webhook_secret_configured, true)

  const bobSiteRes = await (await req('/api/blogs/sites/alice-lab', {
    headers: { authorization: `Bearer ${BOB_TOK}` }
  })).json()
  assert.equal(bobSiteRes.site.webhook_secret, undefined)

  const ownerSiteRes = await (await req('/api/blogs/sites/alice-lab', {
    headers: { authorization: `Bearer ${USER_TOK}` }
  })).json()
  assert.match(ownerSiteRes.site.webhook_secret, /^whsec_[0-9a-f]{48}$/)

  // SSRF & domain validation on PATCH
  const badSocial = await req('/api/blogs/sites/alice-lab', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({ social_webhook_url: 'https://10.0.0.5/hook' })
  })
  assert.equal(badSocial.status, 400)

  const badDomain = await req('/api/blogs/sites/alice-lab', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({ custom_domain: 'localhost' })
  })
  assert.equal(badDomain.status, 400)

  // Configure publish webhook, social webhook, custom_domain, and github_repo
  const patchRes = await req('/api/blogs/sites/alice-lab', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({
      publish_webhook_url: 'https://hooks.alice.dev/openaw-blog',
      social_webhook_url: 'https://social.alice.dev/ship-share',
      custom_domain: 'notes.alice.dev',
      github_repo: 'alice/alice-blog'
    })
  })
  assert.equal(patchRes.status, 200)
  const patchedSite = (await patchRes.json()).site
  assert.equal(patchedSite.custom_domain, 'notes.alice.dev')
  assert.equal(patchedSite.social_webhook_url, 'https://social.alice.dev/ship-share')
  const secret = patchedSite.webhook_secret
  assert.ok(secret && secret.startsWith('whsec_'))

  // Fail-closed auth on webhook delivery & test endpoints
  assert.equal((await req('/api/blogs/sites/alice-lab/webhooks/deliveries')).status, 401)
  assert.equal((await req('/api/blogs/sites/alice-lab/webhooks/deliveries', {
    headers: { authorization: `Bearer ${BOB_TOK}` }
  })).status, 403)
  assert.equal((await req('/api/blogs/sites/alice-lab/webhooks/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BOB_TOK}` },
    body: JSON.stringify({})
  })).status, 403)

  // SSRF guard on /webhooks/test override target_url
  const ssrfTest = await req('/api/blogs/sites/alice-lab/webhooks/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({ target_url: 'https://169.254.169.254/latest/meta-data/' })
  })
  assert.equal(ssrfTest.status, 400)

  // Mock fetch to capture signed webhook calls AND GitHub Contents API writeback
  const captured = []
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const headers = Object.fromEntries(new Headers(init.headers || {}).entries())
    captured.push({ url: u, method: init.method || 'GET', headers, body: init.body || '' })
    if (u.startsWith('https://api.github.com/repos/alice/alice-blog/contents/')) {
      if ((init.method || 'GET') === 'GET') {
        return new Response(JSON.stringify({ sha: 'oldsha123' }), { status: 200 })
      }
      return new Response(JSON.stringify({ commit: { sha: 'newsha456' } }), { status: 200 })
    }
    return new Response(JSON.stringify({ received: true }), { status: 202 })
  }

  try {
    // 1. Send Test Webhook -> hits both publish_webhook_url and social_webhook_url with valid HMAC
    const testPing = await req('/api/blogs/sites/alice-lab/webhooks/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
      body: JSON.stringify({ target: 'all' })
    })
    assert.equal(testPing.status, 200)
    const testPingJson = await testPing.json()
    assert.equal(testPingJson.ok, true)
    assert.equal(testPingJson.deliveries.length, 2)
    assert.equal(captured.length, 2)

    for (const hit of captured) {
      assert.equal(hit.headers['x-openaw-event'], 'post.published')
      assert.ok(hit.headers['x-openaw-delivery'] && hit.headers['x-openaw-delivery'].startsWith('whd_'))
      const expectedSig = 'sha256=' + createHmac('sha256', secret).update(hit.body).digest('hex')
      assert.equal(hit.headers['x-openaw-signature'], expectedSig)
      const helperHex = await computeHmacSha256Hex(secret, hit.body)
      assert.equal(hit.headers['x-openaw-signature'], `sha256=${helperHex}`)
      const payload = JSON.parse(hit.body)
      assert.equal(payload.test, true)
      assert.equal(payload.event, 'post.published')
      assert.equal(payload.github_repo, 'alice/alice-blog')
      assert.match(payload.markdown_full, /^---\n[\s\S]+---\n\n# Webhook Test/)
    }

    // 2. Publish a real post with GITHUB_BLOG_WRITEBACK_TOKEN enabled -> fires both webhooks + GitHub PUT
    captured.length = 0
    const ghEnv = { ...env, GITHUB_BLOG_WRITEBACK_TOKEN: 'ghp_test_writeback_token' }
    const pubRes = await worker.fetch(new Request(`${ORIGIN}/api/blogs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
      body: JSON.stringify({
        site: 'alice-lab',
        slug: 'signed-webhook-post',
        title: 'Zero-Copy Signed Webhooks',
        track: 'engineering',
        status: 'published',
        tags: ['webhooks', 'security'],
        excerpt: 'HMAC signed publish fanout.',
        content_md: '# Signed\n\nVerified end to end.'
      })
    }), ghEnv, { waitUntil() {} })
    assert.equal(pubRes.status, 201)
    const pubJson = await pubRes.json()
    assert.equal(pubJson.webhook_deliveries.length, 3)

    const hookHits = captured.filter((c) => c.url.includes('alice.dev'))
    assert.equal(hookHits.length, 2)
    for (const hit of hookHits) {
      const expectedSig = 'sha256=' + createHmac('sha256', secret).update(hit.body).digest('hex')
      assert.equal(hit.headers['x-openaw-signature'], expectedSig)
      const payload = JSON.parse(hit.body)
      assert.equal(payload.test, false)
      assert.equal(payload.post_slug, 'signed-webhook-post')
      assert.equal(payload.track, 'engineering')
      assert.equal(payload.canonical_url, 'https://alice.dev/blog/signed-webhook-post')
      assert.equal(payload.substack_sync, 'skip')
      assert.equal(payload.github_repo, 'alice/alice-blog')
      assert.match(payload.markdown_full, /title: "Zero-Copy Signed Webhooks"/)
      assert.match(payload.markdown_full, /Verified end to end\./)
    }

    const ghPut = captured.find((c) => c.url.includes('api.github.com') && c.method === 'PUT')
    assert.ok(ghPut)
    assert.equal(ghPut.url, 'https://api.github.com/repos/alice/alice-blog/contents/content/blog/signed-webhook-post.md')
    const ghPayload = JSON.parse(ghPut.body)
    assert.equal(ghPayload.sha, 'oldsha123')
    const decodedMd = Buffer.from(ghPayload.content, 'base64').toString('utf8')
    assert.match(decodedMd, /Zero-Copy Signed Webhooks/)

    // 3. Delivery log endpoint returns all recorded deliveries (2 test + 2 publish + 1 github.writeback = 5)
    const delivRes = await req('/api/blogs/sites/alice-lab/webhooks/deliveries', {
      headers: { authorization: `Bearer ${USER_TOK}` }
    })
    assert.equal(delivRes.status, 200)
    const delivData = await delivRes.json()
    assert.equal(delivData.deliveries.length, 5)
    assert.ok(delivData.deliveries.some((d) => d.event === 'post.published' && d.status_code === 202 && d.ok === true))
    assert.ok(delivData.deliveries.some((d) => d.event === 'github.writeback' && d.status_code === 200 && d.ok === true))

    // 4. Secret rotation generates a fresh secret
    const rotRes = await req('/api/blogs/sites/alice-lab', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
      body: JSON.stringify({ rotate_webhook_secret: true })
    })
    assert.equal(rotRes.status, 200)
    const rotated = (await rotRes.json()).site.webhook_secret
    assert.notEqual(rotated, secret)
    assert.match(rotated, /^whsec_[0-9a-f]{48}$/)

    // Clear mock webhook URLs so subsequent tests stay 100% offline-deterministic
    await req('/api/blogs/sites/alice-lab', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
      body: JSON.stringify({ publish_webhook_url: '', social_webhook_url: '' })
    })
  } finally {
    globalThis.fetch = origFetch
  }
})

test('P2 native newsletter subscribers: reader card, JSON/form subscribe, idempotency, CSV export, unsubscribe & delete', async () => {
  const BOB_TOK = 'oaw_pat_bob_outsider_token_9999999'

  // 1. Subscribe card rendered on BOTH /b/:site and /b/:site/:postSlug with zero inline scripts (CSP-safe)
  const idxHtml = await (await req('/b/alice-lab')).text()
  assert.match(idxHtml, /action="\/api\/blogs\/sites\/alice-lab\/subscribe"/)
  assert.match(idxHtml, /Subscribe to Alice Systems &amp; Notes/)
  assert.doesNotMatch(idxHtml, /<script\b/i)

  const postHtml = await (await req('/b/alice-lab/why-occupysaas-open')).text()
  assert.match(postHtml, /action="\/api\/blogs\/sites\/alice-lab\/subscribe"/)
  assert.doesNotMatch(postHtml, /<script\b/i)

  // 2. Invalid email rejected (400)
  const badEmail = await req('/api/blogs/sites/alice-lab/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email' })
  })
  assert.equal(badEmail.status, 400)

  // 3. Valid JSON subscribe (201) + idempotent duplicate (200)
  const sub1 = await req('/api/blogs/sites/alice-lab/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'Reader1@Example.COM', source: 'site_index' })
  })
  assert.equal(sub1.status, 201)
  const sub1Data = await sub1.json()
  assert.equal(sub1Data.subscribed, true)
  assert.equal(sub1Data.already_subscribed, false)
  assert.equal(sub1Data.subscriber.email, 'reader1@example.com')

  const sub1Dup = await req('/api/blogs/sites/alice-lab/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'reader1@example.com' })
  })
  assert.equal(sub1Dup.status, 200)
  assert.equal((await sub1Dup.json()).already_subscribed, true)

  // 4. HTML form submission returns Obsidian confirmation page
  const formSub = await req('/api/blogs/sites/alice-lab/subscribe', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'text/html'
    },
    body: 'email=reader2%40example.com&source=post%3Awhy-occupysaas-open&return_to=%2Fb%2Falice-lab'
  })
  assert.equal(formSub.status, 200)
  assert.match(formSub.headers.get('content-type') || '', /text\/html/)
  assert.match(await formSub.text(), /Subscribed to Alice Systems/)

  // 5. Owner-only subscribers JSON & CSV export (fail-closed 401/403)
  assert.equal((await req('/api/blogs/sites/alice-lab/subscribers')).status, 401)
  assert.equal((await req('/api/blogs/sites/alice-lab/subscribers', {
    headers: { authorization: `Bearer ${BOB_TOK}` }
  })).status, 403)

  const listRes = await req('/api/blogs/sites/alice-lab/subscribers', {
    headers: { authorization: `Bearer ${USER_TOK}` }
  })
  assert.equal(listRes.status, 200)
  const listData = await listRes.json()
  assert.equal(listData.active_count, 2)
  assert.equal(listData.subscribers.length, 2)
  const r1 = listData.subscribers.find((s) => s.email === 'reader1@example.com')
  const r2 = listData.subscribers.find((s) => s.email === 'reader2@example.com')
  assert.ok(r1 && r1.unsubscribe_token && r2)

  const csvRes = await req('/api/blogs/sites/alice-lab/subscribers?format=csv', {
    headers: { authorization: `Bearer ${USER_TOK}` }
  })
  assert.equal(csvRes.status, 200)
  assert.match(csvRes.headers.get('content-type') || '', /text\/csv/)
  assert.match(csvRes.headers.get('content-disposition') || '', /alice-lab-subscribers\.csv/)
  const csvText = await csvRes.text()
  assert.match(csvText, /^email,status,source,created_at\n/)
  assert.match(csvText, /reader1@example\.com,active,site_index,/)
  assert.match(csvText, /reader2@example\.com,active,post:why-occupysaas-open,/)

  // 6. Unsubscribe invalid token -> 404 HTML; valid token -> 200 HTML and removed from active CSV
  const badUnsub = await req('/api/blogs/sites/alice-lab/unsubscribe?token=bogus_token')
  assert.equal(badUnsub.status, 404)

  const okUnsub = await req(`/api/blogs/sites/alice-lab/unsubscribe?token=${encodeURIComponent(r1.unsubscribe_token)}`)
  assert.equal(okUnsub.status, 200)
  assert.match(await okUnsub.text(), /Unsubscribed from Alice Systems/)

  const csvAfterUnsub = await (await req('/api/blogs/sites/alice-lab/subscribers?format=csv', {
    headers: { authorization: `Bearer ${USER_TOK}` }
  })).text()
  assert.doesNotMatch(csvAfterUnsub, /reader1@example\.com/)
  assert.match(csvAfterUnsub, /reader2@example\.com/)

  // 7. Re-subscribing an unsubscribed user reactivates cleanly
  const resub = await req('/api/blogs/sites/alice-lab/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'reader1@example.com' })
  })
  assert.equal(resub.status, 200)
  assert.equal((await resub.json()).resubscribed, true)

  // 8. Owner DELETE removes subscriber permanently (outsider 403)
  assert.equal((await req(`/api/blogs/sites/alice-lab/subscribers/${r2.id}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${BOB_TOK}` }
  })).status, 403)

  const delRes = await req(`/api/blogs/sites/alice-lab/subscribers/${r2.id}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${USER_TOK}` }
  })
  assert.equal(delRes.status, 200)

  const finalList = await (await req('/api/blogs/sites/alice-lab/subscribers', {
    headers: { authorization: `Bearer ${USER_TOK}` }
  })).json()
  assert.equal(finalList.active_count, 1)
  assert.equal(finalList.subscribers.length, 1)
})

test('P2 built-in image/cover media upload, immutable serve, >750KB & non-image rejection, and post rendering', async () => {
  const BOB_TOK = 'oaw_pat_bob_outsider_token_9999999'

  // 1x1 transparent PNG bytes
  const PNG_1X1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const PNG_BYTES = Buffer.from(PNG_1X1_B64, 'base64')

  // 1. Fail-closed auth on upload
  assert.equal((await req('/api/blogs/sites/alice-lab/media', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename: 'x.png', content_type: 'image/png', data_b64: PNG_1X1_B64 })
  })).status, 401)

  assert.equal((await req('/api/blogs/sites/alice-lab/media', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BOB_TOK}` },
    body: JSON.stringify({ filename: 'x.png', content_type: 'image/png', data_b64: PNG_1X1_B64 })
  })).status, 403)

  // 2. Reject non-image / unsafe MIME types (SVG, HTML, JS)
  for (const badMime of ['image/svg+xml', 'text/html', 'application/javascript']) {
    const badRes = await req('/api/blogs/sites/alice-lab/media', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
      body: JSON.stringify({
        filename: 'evil.svg',
        content_type: badMime,
        data_b64: Buffer.from('<svg onload=alert(1)></svg>').toString('base64')
      })
    })
    assert.equal(badRes.status, 400, `Expected 400 for ${badMime}`)
  }

  // 3. Reject > 750 KB raw bytes on BOTH JSON base64 and raw binary upload
  const oversizeBuf = Buffer.alloc(750 * 1024 + 1, 0x41)
  const overJson = await req('/api/blogs/sites/alice-lab/media', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({
      filename: 'huge.png',
      content_type: 'image/png',
      data_b64: oversizeBuf.toString('base64')
    })
  })
  assert.equal(overJson.status, 413)

  const overRaw = await req('/api/blogs/sites/alice-lab/media?filename=huge.webp', {
    method: 'POST',
    headers: { 'content-type': 'image/webp', authorization: `Bearer ${USER_TOK}` },
    body: oversizeBuf
  })
  assert.equal(overRaw.status, 413)

  // 4. Valid JSON base64 PNG upload -> 201 + immutable GET serves exact bytes
  const upJson = await req('/api/blogs/sites/alice-lab/media', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({
      filename: 'cover-hero.png',
      content_type: 'image/png',
      data_b64: `data:image/png;base64,${PNG_1X1_B64}`
    })
  })
  assert.equal(upJson.status, 201)
  const coverMedia = await upJson.json()
  assert.match(coverMedia.url, /^\/api\/blogs\/sites\/alice-lab\/media\/med_[a-z0-9_]+$/)
  assert.equal(coverMedia.byte_size, PNG_BYTES.length)

  const getCover = await req(coverMedia.url)
  assert.equal(getCover.status, 200)
  assert.equal(getCover.headers.get('content-type'), 'image/png')
  assert.equal(getCover.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  assert.equal(getCover.headers.get('x-content-type-options'), 'nosniff')
  const servedBytes = Buffer.from(await getCover.arrayBuffer())
  assert.deepEqual(servedBytes, PNG_BYTES)

  // 5. Valid raw binary > 64KB (120 KB WebP) proves worker.js 64KB readJson cap does not block media
  const mediumBuf = Buffer.alloc(120 * 1024, 0x52)
  const upRaw = await req('/api/blogs/sites/alice-lab/media?filename=diagram.webp', {
    method: 'POST',
    headers: { 'content-type': 'image/webp', authorization: `Bearer ${USER_TOK}` },
    body: mediumBuf
  })
  assert.equal(upRaw.status, 201)
  const inlineMedia = await upRaw.json()
  assert.equal(inlineMedia.byte_size, mediumBuf.length)

  const getInline = await req(inlineMedia.url)
  assert.equal(getInline.status, 200)
  assert.equal(getInline.headers.get('content-type'), 'image/webp')
  assert.deepEqual(Buffer.from(await getInline.arrayBuffer()), mediumBuf)

  // 6. Post with cover_image + inline Markdown image renders cleanly on /b/:site/:post, .md, and feed.json
  const createMediaPost = await req('/api/blogs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${USER_TOK}` },
    body: JSON.stringify({
      site: 'alice-lab',
      slug: 'post-with-media',
      title: 'Post With Cover And Inline Media',
      track: 'engineering',
      status: 'published',
      cover_image: coverMedia.url,
      excerpt: 'Testing uploaded cover and inline diagram.',
      content_md: `# Architecture\n\n![System Diagram](${inlineMedia.url})\n\nAll local D1 media.`
    })
  })
  assert.equal(createMediaPost.status, 201)

  const mediaPostHtml = await (await req('/b/alice-lab/post-with-media')).text()
  assert.ok(mediaPostHtml.includes(`<img class="cover-img" src="${coverMedia.url}"`))
  assert.ok(mediaPostHtml.includes(`<img class="art-img" src="${inlineMedia.url}" alt="System Diagram"`))
  assert.ok(mediaPostHtml.includes(`property="og:image" content="${ORIGIN}${coverMedia.url}"`))

  const mediaMd = await (await req('/api/blogs/sites/alice-lab/posts/post-with-media.md')).text()
  assert.ok(mediaMd.includes(`cover_image: "${coverMedia.url}"`))

  const mediaFeed = await (await req('/api/blogs/sites/alice-lab/feed.json')).json()
  const feedItem = mediaFeed.items.find((i) => i._openaw.slug === 'post-with-media')
  assert.equal(feedItem.image, `${ORIGIN}${coverMedia.url}`)

  // 7. Media list endpoint returns uploaded assets for owner
  const mediaList = await (await req('/api/blogs/sites/alice-lab/media', {
    headers: { authorization: `Bearer ${USER_TOK}` }
  })).json()
  assert.equal(mediaList.media.length, 2)
})

test('Additive D1 migration upgrades pre-existing legacy blog_sites & blog_posts tables cleanly', async () => {
  const legacyDb = makeSqliteD1()
  try {
    await legacyDb.exec(SCHEMA_SQL)
    await seedUser(legacyDb, 'u_admin', 'david', ADMIN_TOK)
    await legacyDb.exec(`
      CREATE TABLE blog_sites (
        slug TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL DEFAULT 'system',
        owner_login TEXT NOT NULL DEFAULT 'david',
        project_slug TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        hosting_mode TEXT NOT NULL DEFAULT 'openaw_hosted',
        website_url TEXT NOT NULL DEFAULT '',
        import_rss_url TEXT NOT NULL DEFAULT '',
        substack_url TEXT NOT NULL DEFAULT '',
        substack_track TEXT NOT NULL DEFAULT 'journal',
        eng_label TEXT NOT NULL DEFAULT 'Engineering',
        journal_label TEXT NOT NULL DEFAULT 'Journal',
        publish_webhook_url TEXT NOT NULL DEFAULT '',
        github_repo TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO blog_sites (slug, name, created_at, updated_at)
      VALUES ('aitherium', 'Aitherium', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      CREATE TABLE blog_posts (
        slug TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        excerpt TEXT NOT NULL DEFAULT '',
        content_md TEXT NOT NULL DEFAULT '',
        track TEXT NOT NULL DEFAULT 'engineering',
        track_pinned INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'published',
        published_at TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        author TEXT NOT NULL DEFAULT 'David',
        canonical_url TEXT NOT NULL DEFAULT '',
        substack_sync TEXT NOT NULL DEFAULT 'skip',
        substack_url TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'openaw',
        created_by TEXT NOT NULL DEFAULT 'system',
        updated_by TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO blog_posts (slug, title, status, created_at, updated_at)
      VALUES ('legacy-post', 'Legacy Post', 'published', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    `)
    const legacyEnv = { ...env, DB: legacyDb }
    const lreq = (path, init = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), legacyEnv, { waitUntil() {} })

    const siteRes = await lreq('/api/blogs/sites/aitherium', { headers: { authorization: `Bearer ${ADMIN_TOK}` } })
    assert.equal(siteRes.status, 200)
    const siteJson = await siteRes.json()
    assert.match(siteJson.site.webhook_secret, /^whsec_[0-9a-f]{48}$/)

    const subRes = await lreq('/api/blogs/sites/aitherium/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'legacy@example.com' })
    })
    assert.equal(subRes.status, 201)

    const delivRes = await lreq('/api/blogs/sites/aitherium/webhooks/deliveries', {
      headers: { authorization: `Bearer ${ADMIN_TOK}` }
    })
    assert.equal(delivRes.status, 200)
    assert.deepEqual((await delivRes.json()).deliveries, [])
  } finally {
    legacyDb.close()
  }
})
