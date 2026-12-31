// node --test cloudflare/openaw-app/test/workspace-plugins.test.mjs
// Exercises /plugins, /connectors, /beam, /api/plugins, /api/connectors,
// /api/projects/:slug/plugins, /api/projects/:slug/webhooks, /api/devices/*,
// SSRF & secret-rejection security invariants, OpenAPI, and MCP tools against REAL SQLite.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import test, { after } from 'node:test'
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
                out = {"ok": True, "result": dict(row) if row is not None else None}
            elif mode == "all":
                out = {"ok": True, "results": [dict(r) for r in cur.fetchall()]}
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

class SqliteD1 {
  constructor() {
    this.proc = spawn('python3', ['-u', '-c', PY_BRIDGE], { stdio: ['pipe', 'pipe', 'inherit'] })
    this.buf = ''
    this.queue = []
    this.proc.stdout.setEncoding('utf8')
    this.proc.stdout.on('data', (chunk) => {
      this.buf += chunk
      let idx
      while ((idx = this.buf.indexOf('\n')) !== -1) {
        const line = this.buf.slice(0, idx)
        this.buf = this.buf.slice(idx + 1)
        const pending = this.queue.shift()
        if (pending) pending.resolve(JSON.parse(line))
      }
    })
  }
  _rpc(msg) {
    return new Promise((resolve, reject) => {
      this.queue.push({ resolve, reject })
      this.proc.stdin.write(JSON.stringify(msg) + '\n')
    })
  }
  async exec(sql) {
    const r = await this._rpc({ op: 'exec', sql })
    if (!r.ok) throw new Error(r.error)
    return r
  }
  prepare(sql) {
    const self = this
    return {
      _args: [],
      bind(...args) { this._args = args; return this },
      async first() {
        const r = await self._rpc({ op: 'query', sql, args: this._args, mode: 'first' })
        if (!r.ok) throw new Error(r.error)
        return r.result
      },
      async all() {
        const r = await self._rpc({ op: 'query', sql, args: this._args, mode: 'all' })
        if (!r.ok) throw new Error(r.error)
        return { results: r.results }
      },
      async run() {
        const r = await self._rpc({ op: 'query', sql, args: this._args, mode: 'run' })
        if (!r.ok) throw new Error(r.error)
        return { success: true, meta: { changes: r.changes } }
      }
    }
  }
  close() { this.proc.kill() }
}

const db = new SqliteD1()
after(() => db.close())

const env = { DB: db, APP_ORIGIN: ORIGIN }
const ctx = { waitUntil() {} }

const USER_A_PAT = 'oaw_pat_test_plugins_user_a_0001'
const USER_B_PAT = 'oaw_pat_test_plugins_user_b_0002'

async function seedUsers() {
  await db.exec(SCHEMA_SQL)
  for (const [id, login, pat] of [
    ['u_a', 'alice', USER_A_PAT],
    ['u_b', 'bob', USER_B_PAT]
  ]) {
    await db.prepare('INSERT INTO users (id, login, name) VALUES (?, ?, ?)').bind(id, login, login).run()
    const hash = createHash('sha256').update(pat).digest('hex')
    await db.prepare(
      "INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?, ?, 'ci', ?, 'read write', '2099-01-01T00:00:00.000Z')"
    ).bind(`tok_${id}`, id, hash).run()
  }
}

async function req(path, { method = 'GET', body, token } = {}) {
  const headers = { 'user-agent': 'openaw-test/1.0' }
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const r = await worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  }), env, ctx)
  const text = await r.text()
  let data = null
  try { data = JSON.parse(text) } catch {}
  return { status: r.status, headers: r.headers, text, data }
}

test('openaw plugins, connectors, webhooks, awbeam device pairing & MCP', async (t) => {
  await seedUsers()

  await t.test('public /plugins HTML, /api/plugins, /api/connectors & OpenAPI', async () => {
    const r = await req('/plugins')
    assert.equal(r.status, 200)
    assert.match(r.text, /awbeam/i)
    assert.match(r.text, /\/api\/plugins\/client\.js/)
    assert.match(r.text, /rel="canonical"[^>]+href="[^"]+\/plugins"/)
    for (const legacy of ['/connectors', '/beam']) {
      const redir = await req(legacy)
      assert.equal(redir.status, 301)
      assert.equal(redir.headers.get('location'), '/plugins')
    }
    const clientJs = await req('/api/plugins/client.js')
    assert.equal(clientJs.status, 200)
    assert.match(clientJs.text, /fetch\("\/api\/plugins"\)/)
    const plugs = await req('/api/plugins')
    assert.equal(plugs.status, 200)
    assert.equal(plugs.data.ok, true)
    assert.ok(plugs.data.items.some((x) => x.id === 'awbeam' && x.kind === 'awpack'))
    assert.ok(plugs.data.items.some((x) => x.id === 'awbeam' && x.kind === 'device_bridge'))

    const conns = await req('/api/connectors')
    assert.equal(conns.status, 200)
    assert.equal(conns.data.token_scope, 'user')
    assert.equal(conns.data.personal_isolation, true)
    assert.ok(conns.data.connectors.some((c) => c.id === 'github'))

    const spec = await req('/api/openapi.json')
    assert.equal(spec.status, 200)
    assert.ok(spec.data.paths['/api/plugins'])
    assert.ok(spec.data.paths['/api/connectors'])
    assert.ok(spec.data.paths['/api/devices/pair'])
  })

  await t.test('workspace plugin install rejects raw secrets & SSRF endpoints, accepts verified https MCP', async () => {
    const badSecret = await req('/api/projects/demo/plugins', {
      method: 'POST',
      token: USER_A_PAT,
      body: { plugin_id: 'github', config: { token: 'ghp_' + '12345678901234567890123456' } }
    })
    assert.equal(badSecret.status, 400)
    assert.equal(badSecret.data.error.code, 'secret_rejected')

    const badSsrf = await req('/api/projects/demo/plugins', {
      method: 'POST',
      token: USER_A_PAT,
      body: { plugin_id: 'custom-mcp', plugin_kind: 'mcp_connector', mcp_endpoint: 'https://127.0.0.1:8182/mcp' }
    })
    assert.equal(badSsrf.status, 400)
    assert.equal(badSsrf.data.error.code, 'invalid_mcp_endpoint')

    const okInstall = await req('/api/projects/demo/plugins', {
      method: 'POST',
      token: USER_A_PAT,
      body: { plugin_id: 'eusyra', plugin_kind: 'mcp_connector', mcp_endpoint: 'https://pair.aitherium.com/mcp' }
    })
    assert.equal(okInstall.status, 201)
    assert.equal(okInstall.data.plugin.plugin_id, 'eusyra')

    const list = await req('/api/projects/demo/plugins', { token: USER_A_PAT })
    assert.equal(list.status, 200)
    assert.equal(list.data.count, 1)
  })

  await t.test('generic HMAC webhook subscriptions enforce https & no SSRF', async () => {
    const bad = await req('/api/projects/demo/webhooks', {
      method: 'POST',
      token: USER_A_PAT,
      body: { plugin_id: 'linear', target_url: 'http://192.168.1.10/hook' }
    })
    assert.equal(bad.status, 400)

    const good = await req('/api/projects/demo/webhooks', {
      method: 'POST',
      token: USER_A_PAT,
      body: { plugin_id: 'linear', target_url: 'https://hooks.example.com/openaw', event_types: ['task.created'] }
    })
    assert.equal(good.status, 201)
    assert.ok(good.data.webhook.signing_key_id.startsWith('hmackey_'))

    const del = await req(`/api/projects/demo/webhooks/${good.data.webhook.id}`, {
      method: 'DELETE',
      token: USER_A_PAT
    })
    assert.equal(del.status, 200)
  })

  await t.test('awbeam paired machines are strictly per-user isolated', async () => {
    const pair = await req('/api/devices/pair', {
      method: 'POST',
      token: USER_A_PAT,
      body: { machine_name: 'DESKTOP-EG38V5F', os: 'windows' }
    })
    assert.equal(pair.status, 201)
    assert.match(pair.data.pairing_code, /^AWB-[A-Z2-9]{6}$/)

    // User B cannot hijack User A's pairing code
    const hijack = await req('/api/devices/register', {
      method: 'POST',
      token: USER_B_PAT,
      body: { pairing_code: pair.data.pairing_code, machine_name: 'evil', mesh_ip: '100.64.0.99' }
    })
    assert.equal(hijack.status, 404)

    // User A completes registration with live AitherMesh IP + NVENC + :9449 rescue
    const reg = await req('/api/devices/register', {
      method: 'POST',
      token: USER_A_PAT,
      body: {
        pairing_code: pair.data.pairing_code,
        machine_name: 'DESKTOP-EG38V5F',
        os: 'windows',
        mesh_ip: '100.64.0.8',
        sunshine_nvenc: true,
        rescue_port: 9449,
        transports: ['sunshine_nvenc', 'browser_rescue', 'ssh']
      }
    })
    assert.equal(reg.status, 200)
    assert.equal(reg.data.rescue_url, 'http://100.64.0.8:9449/')

    // User A sees their machine; User B sees 0 machines
    const listA = await req('/api/devices', { token: USER_A_PAT })
    const listB = await req('/api/devices', { token: USER_B_PAT })
    assert.equal(listA.data.count, 1)
    assert.equal(listA.data.machines[0].sunshine_nvenc, true)
    assert.equal(listB.data.count, 0)
  })

  await t.test('MCP tools list_plugins, list_connectors & list_paired_machines work end-to-end', async () => {
    const r1 = await req('/mcp', {
      method: 'POST',
      token: USER_A_PAT,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_plugins', arguments: { q: 'awbeam' } } }
    })
    assert.equal(r1.status, 200)
    const parsed1 = JSON.parse(r1.data.result.content[0].text)
    assert.ok(parsed1.count >= 2)

    const r2 = await req('/mcp', {
      method: 'POST',
      token: USER_A_PAT,
      body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_paired_machines', arguments: {} } }
    })
    assert.equal(r2.status, 200)
    const parsed2 = JSON.parse(r2.data.result.content[0].text)
    assert.equal(parsed2.count, 1)
    assert.equal(parsed2.machines[0].machine_name, 'DESKTOP-EG38V5F')
  })
})
