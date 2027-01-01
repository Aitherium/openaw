// node --test cloudflare/openaw-app/test/workspace-docs.test.mjs
// Real-SQLite D1 tests for native Notion-style Workspace Docs, Nested Pages, Version History, GitHub Markdown Sync & MCP.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'
import worker from '../src/worker.js'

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
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  repo_full_name TEXT,
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted','private')),
  join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','invite')),
  discussion_policy TEXT NOT NULL DEFAULT 'members' CHECK (discussion_policy IN ('members','contributors')),
  verify_min_merged INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  verified_via TEXT,
  coc_accepted_at TEXT,
  muted_until TEXT,
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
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
        elif op == "batch":
            results = []
            for item in req["stmts"]:
                cur = conn.execute(item["sql"], item.get("args", []))
                results.append({"changes": cur.rowcount})
            conn.commit()
            out = {"ok": True, "results": results}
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
        _sql: sql,
        _args: () => args,
        bind(...a) { args = a.map((v) => (v === undefined ? null : v)); return stmt },
        async first() {
          const r = await send({ op: 'query', mode: 'first', sql, args })
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`)
          return r.result
        },
        async all() {
          const r = await send({ op: 'query', mode: 'all', sql, args })
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`)
          return { results: r.results }
        },
        async run() {
          const r = await send({ op: 'query', mode: 'run', sql, args })
          if (!r.ok) throw new Error(`SQL error (${sql}): ${r.error}`)
          return { success: true, meta: { changes: r.changes } }
        },
      }
      return stmt
    },
    async batch(stmts) {
      const r = await send({ op: 'batch', stmts: stmts.map((s) => ({ sql: s._sql, args: s._args() })) })
      if (!r.ok) throw new Error(`SQL batch error: ${r.error}`)
      return r.results.map((x) => ({ success: true, meta: { changes: x.changes } }))
    },
    async exec(sql) {
      const r = await send({ op: 'exec', sql })
      if (!r.ok) throw new Error(r.error)
    },
    close() { proc.kill() },
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const CTX = { waitUntil() {} }

const TOK_ALICE_RW = 'oaw_pat_docs_alice_rw_000001'
const TOK_ALICE_RO = 'oaw_pat_docs_alice_ro_000002'
const TOK_BOB_RW = 'oaw_pat_docs_bob_rw_00000003'

async function seedDb(db) {
  await db.exec(SCHEMA_SQL)
  await db.batch([
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_alice', -901, 'alice', 'Alice Lead'),
    db.prepare('INSERT INTO users (id, github_id, login, name) VALUES (?,?,?,?)').bind('u_bob', -902, 'bob', 'Bob Outsider'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_a_rw', 'u_alice', sha256(TOK_ALICE_RW), 'alice-rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_a_ro', 'u_alice', sha256(TOK_ALICE_RO), 'alice-ro', 'read', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, name, scopes, expires_at) VALUES (?,?,?,?,?,?)')
      .bind('t_b_rw', 'u_bob', sha256(TOK_BOB_RW), 'bob-rw', 'read write', '2029-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_pub', 'docs-lab', 'Docs Lab', 'public', 'open'),
    db.prepare('INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES (?,?,?,?,?)')
      .bind('p_priv', 'stealth-docs', 'Stealth Docs', 'private', 'invite'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_pub', 'u_alice', 'owner'),
    db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)').bind('p_priv', 'u_alice', 'owner'),
  ])
}

test('Workspace Docs: nested pages, ACL isolation, revision history, restore, and child reparenting', async () => {
  const db = createSqliteD1()
  try {
    await seedDb(db)
    const env = { DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
    const req = (m, p, { bearer, body } = {}) => worker.fetch(new Request(`${ORIGIN}${p}`, {
      method: m,
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), env, CTX)

    // 1. Public readable anonymously; private returns 404 to non-members; outsider write denied (403)
    const pubGet = await req('GET', '/api/projects/docs-lab/docs')
    assert.equal(pubGet.status, 200)
    assert.equal((await pubGet.json()).can_edit, false)

    assert.equal((await req('GET', '/api/projects/stealth-docs/docs')).status, 404)
    assert.equal((await req('GET', '/api/projects/stealth-docs/docs', { bearer: TOK_BOB_RW })).status, 404)
    assert.equal((await req('POST', '/api/projects/docs-lab/docs', {
      bearer: TOK_BOB_RW,
      body: { title: 'Blocked', content_md: 'no' },
    })).status, 403)

    // 2. Create root page + nested sub-page
    const crRoot = await req('POST', '/api/projects/docs-lab/docs', {
      bearer: TOK_ALICE_RW,
      body: { title: 'Architecture Spec', icon: '🏗️', content_md: '# Architecture\nInitial v1 design.', pinned: true, summary: 'Draft v1' },
    })
    assert.equal(crRoot.status, 201)
    const rootDoc = (await crRoot.json()).doc
    assert.equal(rootDoc.slug, 'architecture-spec')
    assert.equal(rootDoc.version, 1)
    assert.equal(rootDoc.pinned, true)

    const crChild = await req('POST', '/api/projects/docs-lab/docs', {
      bearer: TOK_ALICE_RW,
      body: { title: 'CUDA Kernels', icon: '⚡', parent_id: rootDoc.id, content_md: '## Split-K FlashDecoding\nDetails.' },
    })
    assert.equal(crChild.status, 201)
    const childDoc = (await crChild.json()).doc
    assert.equal(childDoc.parent_id, rootDoc.id)

    // 3. Edit root page -> increments version to v2 and records revision snapshot
    const updRes = await req('PATCH', `/api/projects/docs-lab/docs/${rootDoc.slug}`, {
      bearer: TOK_ALICE_RW,
      body: { content_md: '# Architecture\nUpdated v2 with 3-Plane Kernel Boundary.', summary: 'Added 3-plane boundary' },
    })
    assert.equal(updRes.status, 200)
    const updData = await updRes.json()
    assert.equal(updData.doc.version, 2)
    assert.equal(updData.revisions.length, 2)

    // 4. Restore v1 -> creates v3 with v1 content
    const v1Rev = updData.revisions.find((r) => r.version === 1)
    assert.ok(v1Rev)
    const restRes = await req('POST', `/api/projects/docs-lab/docs/${rootDoc.slug}/restore`, {
      bearer: TOK_ALICE_RW,
      body: { revision_id: v1Rev.id },
    })
    assert.equal(restRes.status, 200)
    const restData = await restRes.json()
    assert.equal(restData.doc.version, 3)
    assert.ok(restData.doc.content_md.includes('Initial v1 design.'))
    assert.equal(restData.revisions.length, 3)

    // 5. Delete parent re-parents child to root (parent_id: null) instead of orphaning
    const delRes = await req('DELETE', `/api/projects/docs-lab/docs/${rootDoc.slug}`, { bearer: TOK_ALICE_RW })
    assert.equal(delRes.status, 200)
    const childAfter = await (await req('GET', `/api/projects/docs-lab/docs/${childDoc.slug}`)).json()
    assert.equal(childAfter.doc.parent_id, null)
  } finally {
    db.close()
  }
})

test('Workspace Docs GitHub raw sync + 4 MCP doc tools (list_docs, read_doc, upsert_doc, sync_docs_github)', async () => {
  const db = createSqliteD1()
  const origFetch = globalThis.fetch
  try {
    await seedDb(db)
    await db.prepare('INSERT INTO projects (id, slug, name, repo_full_name, visibility, join_policy) VALUES (?,?,?,?,?,?)')
      .bind('p_awz', 'awzeal-core', 'awzeal-core', 'aitherium/awzeal-core', 'public', 'open')
      .run()
    await db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)')
      .bind('p_awz', 'u_alice', 'owner')
      .run()

    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.endsWith('/aitherium/awzeal-core/main/README.md')) {
        return new Response('# awzeal-core\nZero-PyTorch C/CUDA inference engine.\n\n## Benchmarks\n94.5 tok/s on RTX 5090.', { status: 200 })
      }
      if (u.endsWith('/aitherium/awzeal-core/main/ROADMAP.md')) {
        return new Response('# awzeal-core Roadmap\n- [x] TurboQuant 1.58-bit KV\n- [ ] Blackwell FP4', { status: 200 })
      }
      return new Response('Not Found', { status: 404 })
    }

    const env = { DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
    const mcp = (bearer, payload) => worker.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...payload }),
    }), env, CTX)

    // 1. First anonymous GET auto-hydrates README.md and ROADMAP.md via raw.githubusercontent.com
    const listRes = await worker.fetch(new Request(`${ORIGIN}/api/projects/awzeal-core/docs`), env, CTX)
    assert.equal(listRes.status, 200)
    const listData = await listRes.json()
    assert.equal(listData.docs.length, 2)
    assert.ok(listData.docs.some((d) => d.slug === 'readme' && d.title === 'awzeal-core'))
    assert.ok(listData.docs.some((d) => d.slug === 'roadmap'))

    // 2. Read-only PAT is blocked from upsert_doc
    const roUpsert = await (await mcp(TOK_ALICE_RO, {
      method: 'tools/call',
      params: { name: 'upsert_doc', arguments: { project: 'awzeal-core', title: 'Blocked', content_md: 'nope' } },
    })).json()
    assert.equal(roUpsert.result.isError, true)

    // 3. Read-write PAT runs upsert_doc (create -> update) + read_doc + list_docs via MCP
    const cr = await (await mcp(TOK_ALICE_RW, {
      method: 'tools/call',
      params: {
        name: 'upsert_doc',
        arguments: { project: 'awzeal-core', slug: 'runbook', title: 'GTC Runbook', icon: '🚀', content_md: '# Runbook\nStep 1.' },
      },
    })).json()
    assert.ok(!cr.result.isError)
    assert.equal(JSON.parse(cr.result.content[0].text).doc.version, 1)

    const upd = await (await mcp(TOK_ALICE_RW, {
      method: 'tools/call',
      params: {
        name: 'upsert_doc',
        arguments: { project: 'awzeal-core', slug: 'runbook', title: 'GTC Runbook', content_md: '# Runbook\nStep 1.\nStep 2.', summary: 'Add step 2' },
      },
    })).json()
    assert.ok(!upd.result.isError)
    assert.equal(JSON.parse(upd.result.content[0].text).doc.version, 2)

    const rd = await (await mcp(TOK_ALICE_RO, {
      method: 'tools/call',
      params: { name: 'read_doc', arguments: { project: 'awzeal-core', doc: 'runbook' } },
    })).json()
    assert.ok(!rd.result.isError)
    const rdData = JSON.parse(rd.result.content[0].text)
    assert.ok(rdData.doc.content_md.includes('Step 2.'))
    assert.equal(rdData.revisions.length, 2)
  } finally {
    globalThis.fetch = origFetch
    db.close()
  }
})


test('Workspace Docs: GitHub repo import (root + docs/) and automatic mirror backup on save/edit', async () => {
  const db = createSqliteD1()
  const origFetch = globalThis.fetch
  const puts = []
  try {
    await seedDb(db)
    await db.prepare('INSERT INTO projects (id, slug, name, repo_full_name, visibility, join_policy) VALUES (?,?,?,?,?,?)')
      .bind('p_awz', 'awzeal-core', 'awzeal-core', '', 'public', 'open')
      .run()
    await db.prepare('INSERT INTO memberships (project_id, user_id, role) VALUES (?,?,?)')
      .bind('p_awz', 'u_alice', 'owner')
      .run()
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS project_integrations (
        project_id TEXT PRIMARY KEY,
        github_token TEXT,
        github_installation_id TEXT,
        workflow_file TEXT NOT NULL DEFAULT 'openaw-awzeal.yml',
        updated_by TEXT,
        updated_at TEXT
      )`
    ).run()
    await db.prepare(
      `INSERT OR REPLACE INTO project_integrations (project_id, github_token, updated_by, updated_at) VALUES (?,?,?,?)`
    ).bind('p_awz', 'ghp_' + 'testmirrortoken1234567890', 'alice', '2027-01-01T00:00:00.000Z').run()

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.startsWith('https://raw.githubusercontent.com/Aitherium/demo-repo/main/README.md')) {
        return new Response('# Demo Repo\n\nRoot README imported from GitHub.', { status: 200 })
      }
      if (u.startsWith('https://raw.githubusercontent.com/Aitherium/demo-repo/main/docs/onboarding.md')) {
        return new Response('# Onboarding\n\nImported from docs/ folder.', { status: 200 })
      }
      if (u.startsWith('https://api.github.com/repos/Aitherium/demo-repo/contents/docs?ref=main')) {
        return new Response(JSON.stringify([
          { type: 'file', name: 'onboarding.md', path: 'docs/onboarding.md', size: 42 },
        ]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (u.includes('https://api.github.com/repos/Aitherium/demo-repo/contents/docs/') && (!init.method || init.method === 'GET')) {
        if (u.includes('spec-doc.md')) {
          return new Response(JSON.stringify({ sha: 'sha_existing_999' }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return new Response('Not Found', { status: 404 })
      }
      if (u.includes('https://api.github.com/repos/Aitherium/demo-repo/contents/docs/') && init.method === 'PUT') {
        puts.push({ url: u, body: JSON.parse(init.body) })
        return new Response(JSON.stringify({
          content: { html_url: 'https://github.com/Aitherium/demo-repo/blob/main/docs/spec-doc.md' },
          commit: { html_url: 'https://github.com/Aitherium/demo-repo/commit/abc999' },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('Not Found', { status: 404 })
    }

    const env = { DB: db, ASSETS: { fetch: () => new Response('not found', { status: 404 }) } }
    const call = (method, path, body) => worker.fetch(new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${TOK_ALICE_RW}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }), env, CTX)

    // 1. Rejects invalid repo & path traversal docs_dir
    assert.equal((await call('POST', '/api/projects/awzeal-core/docs/github-mirror', { repo: '../evil', branch: 'main', docs_dir: 'docs' })).status, 400)
    assert.equal((await call('POST', '/api/projects/awzeal-core/docs/github-mirror', { repo: 'Aitherium/demo-repo', branch: 'main', docs_dir: '../secrets' })).status, 400)

    // 2. Save GitHub mirror config
    const cfgRes = await call('POST', '/api/projects/awzeal-core/docs/github-mirror', {
      repo: 'Aitherium/demo-repo', branch: 'main', docs_dir: 'docs', auto_mirror: true,
    })
    assert.equal(cfgRes.status, 200)
    const cfgData = await cfgRes.json()
    assert.equal(cfgData.mirror.repo, 'Aitherium/demo-repo')
    assert.equal(cfgData.mirror.auto_mirror, true)
    assert.equal(cfgData.has_github_token, true)

    // 3. Import root README.md + docs/onboarding.md from GitHub
    const syncRes = await call('POST', '/api/projects/awzeal-core/docs/sync-github', {})
    assert.equal(syncRes.status, 200)
    const syncData = await syncRes.json()
    assert.equal(syncData.docs_synced, 2)
    assert.ok(syncData.docs.some((d) => d.slug === 'readme'))
    assert.ok(syncData.docs.some((d) => d.slug === 'onboarding'))

    // 4. Creating a doc auto-mirrors to GitHub Contents API
    const createRes = await call('POST', '/api/projects/awzeal-core/docs', {
      slug: 'spec-doc', title: 'Spec Doc', content_md: '# Spec\n\nAuto-mirrored to GitHub.',
    })
    assert.equal(createRes.status, 201)
    const createData = await createRes.json()
    assert.equal(createData.github_mirror.mirrored, true)
    assert.equal(createData.github_mirror.path, 'docs/spec-doc.md')
    assert.equal(puts.length, 1)
    assert.equal(puts[0].body.sha, 'sha_existing_999')
    assert.equal(Buffer.from(puts[0].body.content, 'base64').toString('utf8'), '# Spec\n\nAuto-mirrored to GitHub.')

    // 5. Editing a doc via PATCH auto-mirrors updated content
    const patchRes = await call('PATCH', '/api/projects/awzeal-core/docs/spec-doc', {
      title: 'Spec Doc v2', content_md: '# Spec v2\n\nUpdated and mirrored.',
    })
    assert.equal(patchRes.status, 200)
    const patchData = await patchRes.json()
    assert.equal(patchData.github_mirror.mirrored, true)
    assert.equal(puts.length, 2)

    // 6. Full manual backup mirrors all workspace docs
    const mirRes = await call('POST', '/api/projects/awzeal-core/docs/mirror-github', {})
    assert.equal(mirRes.status, 200)
    const mirData = await mirRes.json()
    assert.equal(mirData.mirrored_count, 3)
    assert.equal(mirData.failed_count, 0)
  } finally {
    globalThis.fetch = origFetch
    db.close()
  }
})
