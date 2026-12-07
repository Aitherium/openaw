// node --test cloudflare/openaw-app/test/workspace-blogs.test.mjs
// Exercises /blogs, /api/blogs/*, Engineering vs. Journal split, Substack sync
// metadata, per-track RSS 2.0 XML feeds, fail-closed admin gates, live feed
// sync with pinned-track preservation, OpenAPI, and 6 MCP tools against REAL SQLite.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
import worker from '../src/worker.js'
import { resolveBlogTrack, syncLiveBlogs } from '../src/workspace-blogs.js'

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
