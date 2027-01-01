// node --test cloudflare/openaw-app/test/workspace-mesh.test.mjs
// Exercises /mesh, /mesh/join/:token, /api/mesh/*, fail-closed Headscale ACL compilation,
// cross-user IDOR isolation, grantee-locked share links, cascade revocation, OpenAPI, and MCP tools
// against REAL SQLite (same engine as Cloudflare D1).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test, { after } from 'node:test'
import worker from '../src/worker.js'
import {
  compileOneWayTrustBundle,
  ensureMeshTables,
  normalizeA2aEndpointUrl,
  normalizeRemoteUrl,
  verifyAwbeamSessionTicket
} from '../src/workspace-mesh.js'
import { STORE_APPS_BY_SLUG } from '../src/app-store.js'
import { CATALOG_PRESETS } from '../src/workspace-apps.js'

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
    async exec(sql) {
      await call({ op: 'exec', sql })
    },
    async batch(stmts) {
      const out = []
      for (const s of stmts) out.push(await s.run())
      return out
    },
    prepare(sql) {
      let bound = []
      const stmt = {
        bind(...args) {
          bound = args
          return stmt
        },
        async first() {
          const r = await call({ op: 'query', mode: 'first', sql, args: bound })
          return r.result
        },
        async all() {
          const r = await call({ op: 'query', mode: 'all', sql, args: bound })
          return { results: r.results }
        },
        async run() {
          const r = await call({ op: 'query', mode: 'run', sql, args: bound })
          return { success: true, meta: { changes: r.changes } }
        }
      }
      return stmt
    },
    close() {
      child.kill()
    }
  }
}

async function seedUser(db, id, login, token) {
  const tokenHash = createHash('sha256').update(token).digest('hex')
  await db.prepare('INSERT INTO users(id, login, name) VALUES(?,?,?)').bind(id, login, login).run()
  await db.prepare('INSERT INTO api_tokens(id, user_id, name, token_hash, scopes, expires_at) VALUES(?,?,?,?,?,?)')
    .bind(`tok_${id}`, id, 'test', tokenHash, 'read write', '2099-01-01T00:00:00.000Z').run()
}

const OWNER_TOK = 'oaw_pat_owner_mesh_secret_1234567890'
const JASON_TOK = 'oaw_pat_jmorse_mesh_secret_123456789'
const OTHER_TOK = 'oaw_pat_other_mesh_secret_1234567890'

const db = makeSqliteD1()
const TEST_SIGNING_KEY = 'test_awbeam_edge_signing_key_32bytes_min_len'
const env = { DB: db, APP_ORIGIN: ORIGIN, AWBEAM_EDGE_SIGNING_KEY: TEST_SIGNING_KEY }
const ctx = { waitUntil: () => {} }

async function reqJson(path, { method = 'GET', token = null, body = null } = {}) {
  const headers = { 'user-agent': 'openaw-mesh-test/1.0' }
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== null) headers['content-type'] = 'application/json'
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined
    }),
    env,
    ctx
  )
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, data, headers: res.headers }
}

after(() => db.close())

let desktopId = ''
let laptopId = ''
let otherBoxId = ''
let grantId = ''
let shareToken = ''

test('1. Setup schema + public /mesh page & /api/mesh/config + auth gate', async () => {
  await db.exec(SCHEMA_SQL)
  await seedUser(db, 'u_owner', 'wzns', OWNER_TOK)
  await seedUser(db, 'u_jason', 'jmorse', JASON_TOK)
  await seedUser(db, 'u_other', 'stranger', OTHER_TOK)

  const pageRes = await worker.fetch(new Request(`${ORIGIN}/mesh`), env, ctx)
  assert.equal(pageRes.status, 200)
  const html = await pageRes.text()
  assert.match(html, /openAW Mesh Access/i)

  const cfg = await reqJson('/api/mesh/config')
  assert.equal(cfg.status, 200)
  assert.equal(cfg.data.ok, true)
  assert.equal(cfg.data.headscale_bridge_mode, 'policy_compiler')
  assert.ok(cfg.data.integrations.includes('awbeam'))
  assert.ok(cfg.data.integrations.includes('awtunnel'))
  assert.ok(cfg.data.integrations.includes('aithertunnel'))
  assert.ok(cfg.data.capabilities.some((c) => c.id === 'awbeam'))
  assert.ok(cfg.data.capabilities.some((c) => c.id === 'awtunnel'))
  assert.ok(cfg.data.capabilities.some((c) => c.id === 'remote_desktop'))
  assert.ok(cfg.data.capabilities.some((c) => c.id === 'local_llm'))

  // Unauthenticated access to devices & grants MUST fail closed with 401
  const unauthDev = await reqJson('/api/mesh/devices')
  assert.equal(unauthDev.status, 401)
  const unauthGrt = await reqJson('/api/mesh/grants')
  assert.equal(unauthGrt.status, 401)
})

test('2. Owner enrolls desktop, laptop, and excluded node; cross-user IDOR is blocked', async () => {
  const d1 = await reqJson('/api/mesh/devices', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      hostname: 'garg-desktop',
      display_name: 'Jason Framework Desktop',
      mesh_ip: '100.64.0.10',
      headscale_node_id: '18',
      device_class: 'desktop',
      hardware_summary: 'Ryzen AI Max+ PRO 495 · Radeon 8065S 96 GB Vulkan · 184 GiB RAM'
    }
  })
  assert.equal(d1.status, 201)
  desktopId = d1.data.device.id
  assert.equal(d1.data.device.mesh_ip, '100.64.0.10')

  const d2 = await reqJson('/api/mesh/devices', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      hostname: 'garg-jason',
      display_name: 'Jason Laptop',
      mesh_ip: '100.64.0.6',
      headscale_node_id: '12',
      device_class: 'laptop'
    }
  })
  assert.equal(d2.status, 201)
  laptopId = d2.data.device.id

  const d3 = await reqJson('/api/mesh/devices', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      hostname: 'awnix-garg',
      display_name: 'Other Garg Box',
      mesh_ip: '100.64.0.7',
      device_class: 'appliance'
    }
  })
  assert.equal(d3.status, 201)
  otherBoxId = d3.data.device.id

  // Other user cannot see, delete, or grant owner's devices
  const otherList = await reqJson('/api/mesh/devices', { token: OTHER_TOK })
  assert.equal(otherList.status, 200)
  assert.equal(otherList.data.count, 0)

  const otherDel = await reqJson(`/api/mesh/devices/${desktopId}`, { method: 'DELETE', token: OTHER_TOK })
  assert.equal(otherDel.status, 403)

  const otherGrant = await reqJson('/api/mesh/grants', {
    method: 'POST',
    token: OTHER_TOK,
    body: { label: 'Steal box', device_ids: [desktopId], capabilities: ['ssh'] }
  })
  assert.equal(otherGrant.status, 403)
})

test('3. Granular RBAC grant compiles fail-closed Headscale ACL isolating desktop+laptop only', async () => {
  const res = await reqJson('/api/mesh/grants', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      label: 'Jason Morse — Personal Desktop & Laptop',
      grantee_login: 'jmorse',
      acl_tag: 'tag:user-jmorse',
      role: 'user',
      device_ids: [desktopId, laptopId],
      capabilities: ['remote_desktop', 'local_llm', 'ssh']
    }
  })
  assert.equal(res.status, 201)
  assert.equal(res.data.ok, true)
  grantId = res.data.grant.id
  assert.equal(res.data.grant.acl_tag, 'tag:user-jmorse')

  const acl = res.data.acl
  assert.equal(acl.fail_closed, true)
  assert.equal(acl.excluded_device_count, 1) // awnix-garg excluded!
  assert.ok(acl.policy.tagOwners['tag:user-jmorse'])

  const userAclRule = acl.policy.acls.find((r) => r.src.includes('tag:user-jmorse'))
  assert.ok(userAclRule)
  assert.ok(userAclRule.dst.includes('100.64.0.10:8199'))
  assert.ok(userAclRule.dst.includes('100.64.0.10:5900'))
  assert.ok(userAclRule.dst.includes('100.64.0.6:22'))
  // MUST NOT include excluded device or ungranted strata_raid port 8138
  assert.ok(!userAclRule.dst.some((d) => d.startsWith('100.64.0.7:')))
  assert.ok(!userAclRule.dst.some((d) => d.endsWith(':8138')))

  const denyList = acl.policy.tests[0].deny
  assert.ok(denyList.includes('100.64.0.7:22'), 'Excluded device must be explicitly deny-tested')
  assert.ok(denyList.includes('100.64.0.10:8138'), 'Ungranted port on granted device must be explicitly deny-tested')
  assert.ok(denyList.includes('100.64.0.1:22'), 'Platform hub must be explicitly deny-tested')
  assert.ok(denyList.includes('192.168.1.1:22'), 'RFC1918 LAN must be explicitly deny-tested')

  // Seamless connect guides include awbeam + awtunnel/AitherTunnel + Local LLM + SSH
  assert.ok(acl.integrations.includes('awbeam'))
  assert.ok(acl.integrations.includes('awtunnel'))
  assert.ok(acl.connect_guides.some((g) => g.command.includes('100.64.0.10:8199/v1')))
  assert.ok(acl.connect_guides.some((g) => g.command.includes('awnix-remote connect 100.64.0.10')))
  assert.ok(acl.connect_guides.some((g) => g.command.includes('awtunnel mesh connect 100.64.0.10:8199')))
  assert.ok(acl.connect_guides.some((g) => g.command.includes('adk tunnel connect')))
})

test('4. 1-Click Share Link: safe preview, grantee lock, accept unlocks commands, max_uses enforced', async () => {
  const minted = await reqJson('/api/mesh/shares', {
    method: 'POST',
    token: OWNER_TOK,
    body: { grant_id: grantId, max_uses: 1, expires_in_hours: 48 }
  })
  assert.equal(minted.status, 201)
  shareToken = minted.data.token
  assert.ok(shareToken.startsWith('msh_'))
  assert.ok(minted.data.share_url.endsWith(`/mesh/join/${shareToken}`))

  // Unauthenticated preview hides raw mesh IPs
  const prev = await reqJson(`/api/mesh/shares/${shareToken}`)
  assert.equal(prev.status, 200)
  assert.equal(prev.data.devices.length, 2)
  assert.equal(prev.data.devices[0].mesh_ip, undefined)

  // HTML join landing page renders 200 OK
  const joinPage = await worker.fetch(new Request(`${ORIGIN}/mesh/join/${shareToken}`), env, ctx)
  assert.equal(joinPage.status, 200)
  const joinHtml = await joinPage.text()
  assert.match(joinHtml, /tag:user-jmorse/)
  assert.match(joinHtml, /Jason Framework Desktop/)

  // Wrong user is rejected with 403 grantee_mismatch
  const wrongAccept = await reqJson(`/api/mesh/shares/${shareToken}/accept`, {
    method: 'POST',
    token: OTHER_TOK,
    body: {}
  })
  assert.equal(wrongAccept.status, 403)
  assert.equal(wrongAccept.data.error.code, 'grantee_mismatch')

  // Jason accepts -> unlocks IPs & seamless connect commands
  const jasonAccept = await reqJson(`/api/mesh/shares/${shareToken}/accept`, {
    method: 'POST',
    token: JASON_TOK,
    body: {}
  })
  assert.equal(jasonAccept.status, 200)
  assert.equal(jasonAccept.data.accepted, true)
  assert.ok(jasonAccept.data.devices.some((d) => d.mesh_ip === '100.64.0.10'))
  assert.match(jasonAccept.data.client_join_command, /hs\.aitherium\.com/)

  // Second redemption hits max_uses -> 410 exhausted
  const replay = await reqJson(`/api/mesh/shares/${shareToken}/accept`, {
    method: 'POST',
    token: JASON_TOK,
    body: {}
  })
  assert.equal(replay.status, 410)
})

test('5. 1-Click Revoke immediately invalidates grant AND all active share links', async () => {
  const minted2 = await reqJson('/api/mesh/shares', {
    method: 'POST',
    token: OWNER_TOK,
    body: { grant_id: grantId, max_uses: 5, expires_in_hours: 48 }
  })
  assert.equal(minted2.status, 201)
  const tok2 = minted2.data.token

  const rev = await reqJson(`/api/mesh/grants/${grantId}/revoke`, {
    method: 'POST',
    token: OWNER_TOK,
    body: {}
  })
  assert.equal(rev.status, 200)
  assert.equal(rev.data.grant.status, 'revoked')

  // Both API and HTML landing page for tok2 now return 410 revoked
  const deadApi = await reqJson(`/api/mesh/shares/${tok2}`)
  assert.equal(deadApi.status, 410)
  const deadPage = await worker.fetch(new Request(`${ORIGIN}/mesh/join/${tok2}`), env, ctx)
  assert.equal(deadPage.status, 410)
})

test('6. OpenAPI and Streamable HTTP MCP expose mesh RBAC tools', async () => {
  const spec = await reqJson('/api/openapi.json')
  assert.equal(spec.status, 200)
  assert.ok(spec.data.paths['/api/mesh/devices'])
  assert.ok(spec.data.paths['/api/mesh/grants'])
  assert.ok(spec.data.paths['/api/mesh/shares'])

  const mcpList = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
  })
  assert.equal(mcpList.status, 200)
  const toolNames = (mcpList.data.result?.tools || []).map((t) => t.name)
  for (const expected of [
    'mesh_list_devices',
    'mesh_register_device',
    'mesh_create_grant',
    'mesh_preview_acl',
    'mesh_revoke_grant',
    'mesh_create_share_link'
  ]) {
    assert.ok(toolNames.includes(expected), `Missing MCP tool ${expected}`)
  }

  const mcpCall = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'mesh_list_devices', arguments: {} }
    }
  })
  assert.equal(mcpCall.status, 200)
  const parsed = JSON.parse(mcpCall.data.result.content[0].text)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.count, 3)
  assert.ok(parsed.devices.some((d) => d.id === otherBoxId))
})

test('7. Multi-Plane Sovereign Mesh CRUD, CIDR collision 400 rejection, One-Way Trust nftables/Split-DNS, Kill-Switch & Owner Isolation 403', async () => {
  // Unauthenticated requests fail closed with 401
  assert.equal((await reqJson('/api/mesh/planes')).status, 401)
  assert.equal((await reqJson('/api/mesh/trusts')).status, 401)

  // Register operator plane (100.64.0.0/16) and customer sovereign plane (100.65.0.0/16)
  const pOp = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'Aitherium Operator Plane',
      server_url: 'https://hs.aitherium.com',
      cidr: '100.64.0.0/16',
      dns_domain: 'aither.mesh',
      role: 'operator'
    }
  })
  assert.equal(pOp.status, 201)
  const opPlaneId = pOp.data.plane.id
  assert.equal(pOp.data.plane.cidr, '100.64.0.0/16')
  assert.equal(pOp.data.plane.role, 'operator')

  const pCust = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'Alpha Sovereign Plane',
      server_url: 'https://hs.alpha.example',
      cidr: '100.65.0.0/16',
      dns_domain: 'alpha.mesh',
      role: 'sovereign'
    }
  })
  assert.equal(pCust.status, 201)
  const custPlaneId = pCust.data.plane.id

  // CIDR collision rejection (exact overlap & subnet overlap -> 400 cidr_overlap)
  const overlapExact = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'Colliding Exact',
      server_url: 'https://hs.collide.example',
      cidr: '100.65.0.0/16',
      dns_domain: 'collide.mesh',
      role: 'sovereign'
    }
  })
  assert.equal(overlapExact.status, 400)
  assert.equal(overlapExact.data.error.code, 'cidr_overlap')

  const overlapSubnet = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'Colliding Subnet',
      server_url: 'https://hs.collide2.example',
      cidr: '100.64.10.0/24',
      dns_domain: 'collide2.mesh',
      role: 'sovereign'
    }
  })
  assert.equal(overlapSubnet.status, 400)
  assert.equal(overlapSubnet.data.error.code, 'cidr_overlap')

  // Pure compiler also rejects overlapping CIDRs with status=400
  assert.throws(
    () =>
      compileOneWayTrustBundle(
        { id: 'p1', name: 'A', server_url: 'https://a.example', cidr: '100.64.0.0/16', dns_domain: 'a.mesh' },
        { id: 'p2', name: 'B', server_url: 'https://b.example', cidr: '100.64.1.0/24', dns_domain: 'b.mesh' },
        {}
      ),
    (err) => err.status === 400 && err.code === 'cidr_overlap'
  )

  // List planes shows next_suggested_cidr = 100.66.0.0/16 (skipping 100.64 & 100.65!)
  const listed = await reqJson('/api/mesh/planes', { token: OWNER_TOK })
  assert.equal(listed.status, 200)
  assert.equal(listed.data.count, 2)
  assert.equal(listed.data.next_suggested_cidr, '100.66.0.0/16')

  // Owner isolation: OTHER_TOK cannot delete owner's plane or create trust using owner's plane (403)
  const otherDelPlane = await reqJson(`/api/mesh/planes/${custPlaneId}`, { method: 'DELETE', token: OTHER_TOK })
  assert.equal(otherDelPlane.status, 403)

  const otherCreateTrust = await reqJson('/api/mesh/trusts', {
    method: 'POST',
    token: OTHER_TOK,
    body: { source_plane_id: opPlaneId, target_plane_id: custPlaneId }
  })
  assert.equal(otherCreateTrust.status, 403)

  // Owner creates One-Way Trust: Operator (100.64.0.0/16) -> Alpha Sovereign (100.65.0.0/16)
  const trRes = await reqJson('/api/mesh/trusts', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      label: 'Operator -> Alpha Support Trust',
      source_plane_id: opPlaneId,
      target_plane_id: custPlaneId,
      allowed_ports: ['22', '5900', '8199', '9443', '9449', '47984-48010'],
      expires_in_hours: 48
    }
  })
  assert.equal(trRes.status, 201)
  const trustId = trRes.data.trust.id
  assert.equal(trRes.data.trust.direction, 'one_way')
  assert.equal(trRes.data.trust.killswitch_active, false)

  const b = trRes.data.bundle
  assert.equal(b.direction, 'one_way')
  assert.equal(b.cidr_check.non_overlapping, true)
  // Verify stateful nftables forward-only rules
  assert.match(b.nftables, /ip saddr 100\.64\.0\.0\/16 ip daddr 100\.65\.0\.0\/16 ct state new,established,related/)
  assert.match(b.nftables, /ip saddr 100\.65\.0\.0\/16 ip daddr 100\.64\.0\.0\/16 ct state new .*drop/)
  assert.match(b.nftables, /ip saddr 100\.65\.0\.0\/16 ip daddr 100\.64\.0\.0\/16 ct state established,related counter accept/)
  // Verify split-horizon DNS & customer kill-switch command
  assert.equal(b.split_dns.source_forward_domain, 'alpha.mesh')
  assert.equal(b.split_dns.target_blocked_domain, 'aither.mesh')
  assert.match(b.split_dns.snippet, /alpha\.mesh:/)
  assert.match(b.split_dns.snippet, /ZERO split-DNS entries for \*\.aither\.mesh/)
  assert.equal(b.killswitch.command_off, 'awnix-mesh-trust off')

  // Owner isolation on bundle & killswitch (403)
  assert.equal((await reqJson(`/api/mesh/trusts/${trustId}/bundle`, { token: OTHER_TOK })).status, 403)
  assert.equal(
    (await reqJson(`/api/mesh/trusts/${trustId}/killswitch`, { method: 'POST', token: OTHER_TOK, body: {} })).status,
    403
  )

  // GET /api/mesh/trusts/:id/bundle returns compiled bundle
  const bundleGet = await reqJson(`/api/mesh/trusts/${trustId}/bundle`, { token: OWNER_TOK })
  assert.equal(bundleGet.status, 200)
  assert.equal(bundleGet.data.bundle.killswitch_active, false)

  // 1-click Kill-Switch toggle ON -> blocks ALL cross-plane traffic in nftables
  const ksOn = await reqJson(`/api/mesh/trusts/${trustId}/killswitch`, {
    method: 'POST',
    token: OWNER_TOK,
    body: {}
  })
  assert.equal(ksOn.status, 200)
  assert.equal(ksOn.data.killswitch_active, true)
  assert.equal(ksOn.data.trust.status, 'killswitch_engaged')
  assert.match(ksOn.data.bundle.nftables, /killswitch-active-block-forward/)
  assert.match(ksOn.data.bundle.nftables, /killswitch-active-block-reverse/)

  // 1-click Kill-Switch toggle OFF -> restores stateful forward-only rules
  const ksOff = await reqJson(`/api/mesh/trusts/${trustId}/killswitch`, {
    method: 'POST',
    token: OWNER_TOK,
    body: {}
  })
  assert.equal(ksOff.status, 200)
  assert.equal(ksOff.data.killswitch_active, false)
  assert.equal(ksOff.data.trust.status, 'active')
  assert.match(ksOff.data.bundle.nftables, /one-way-source-to-target/)

  // Delete (archive) customer plane engages kill-switch on linked trust fail-closed
  const delCust = await reqJson(`/api/mesh/planes/${custPlaneId}`, { method: 'DELETE', token: OWNER_TOK })
  assert.equal(delCust.status, 200)
  assert.equal(delCust.data.archived, true)
  const trustsAfterDel = await reqJson('/api/mesh/trusts', { token: OWNER_TOK })
  const linkedTrust = trustsAfterDel.data.trusts.find((t) => t.id === trustId)
  assert.equal(linkedTrust.killswitch_active, true)
})

test('8. Repeatable Customer Sovereign Mesh Template (multi-tenant auto-CIDR + One-Way Trust + RBAC + /mesh/join + MCP + OpenAPI)', async () => {
  // Provision Customer 1 ("northstar") -> auto-allocates 100.65.0.0/16 (since Alpha was archived)
  const c1 = await reqJson('/api/mesh/provision-customer', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      customer_slug: 'northstar',
      customer_name: 'Northstar Robotics',
      initial_user_login: 'jmorse'
    }
  })
  assert.equal(c1.status, 201)
  assert.equal(c1.data.repeatable_template, 'sovereign_customer_mesh/v1')
  assert.equal(c1.data.operator_plane.cidr, '100.64.0.0/16')
  assert.equal(c1.data.customer_plane.cidr, '100.65.0.0/16')
  assert.equal(c1.data.customer_plane.dns_domain, 'northstar.mesh')
  assert.equal(c1.data.trust.direction, 'one_way')
  assert.equal(c1.data.bundle.killswitch.command_off, 'awnix-mesh-trust off')
  assert.equal(c1.data.devices.length, 2)
  assert.equal(c1.data.devices[0].mesh_ip, '100.65.0.10')
  assert.equal(c1.data.devices[1].mesh_ip, '100.65.0.6')
  assert.ok(c1.data.share_url.includes('/mesh/join/msh_'))

  // Provision Customer 2 ("helios") via MCP tool -> auto-allocates NEXT free non-overlapping CIDR 100.66.0.0/16!
  const mcpProv = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'mesh_provision_customer',
        arguments: {
          customer_slug: 'helios',
          customer_name: 'Helios BioLabs',
          initial_user_login: 'helios_eng'
        }
      }
    }
  })
  assert.equal(mcpProv.status, 200)
  const c2 = JSON.parse(mcpProv.data.result.content[0].text)
  assert.equal(c2.ok, true)
  assert.equal(c2.customer_plane.cidr, '100.66.0.0/16')
  assert.equal(c2.customer_plane.dns_domain, 'helios.mesh')
  assert.equal(c2.devices[0].mesh_ip, '100.66.0.10')
  assert.match(c2.bundle.nftables, /ip saddr 100\.64\.0\.0\/16 ip daddr 100\.66\.0\.0\/16/)
  assert.match(c2.bundle.nftables, /ip saddr 100\.66\.0\.0\/16 ip daddr 100\.64\.0\.0\/16 ct state new .*drop/)
  assert.ok(c2.share_url.includes('/mesh/join/msh_'))

  // Verify MCP tools for planes & trusts work end-to-end
  const mcpList = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: { jsonrpc: '2.0', id: 11, method: 'tools/list', params: {} }
  })
  const toolNames = (mcpList.data.result?.tools || []).map((t) => t.name)
  for (const expected of [
    'mesh_list_planes',
    'mesh_register_plane',
    'mesh_create_trust',
    'mesh_toggle_trust_killswitch',
    'mesh_provision_customer'
  ]) {
    assert.ok(toolNames.includes(expected), `Missing MCP tool ${expected}`)
  }

  const mcpPlanes = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'mesh_list_planes', arguments: {} } }
  })
  const planesOut = JSON.parse(mcpPlanes.data.result.content[0].text)
  assert.equal(planesOut.ok, true)
  assert.equal(planesOut.next_suggested_cidr, '100.67.0.0/16')

  // Register a 3rd plane via MCP + create trust via MCP + toggle killswitch via MCP
  const mcpReg = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: {
        name: 'mesh_register_plane',
        arguments: {
          name: 'Vanguard Sovereign',
          server_url: 'https://hs.vanguard.example',
          cidr: 'auto',
          dns_domain: 'vanguard.mesh',
          role: 'sovereign'
        }
      }
    }
  })
  const regOut = JSON.parse(mcpReg.data.result.content[0].text)
  assert.equal(regOut.plane.cidr, '100.67.0.0/16')

  const mcpTrust = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: {
        name: 'mesh_create_trust',
        arguments: {
          label: 'Operator -> Vanguard',
          source_plane_id: c1.data.operator_plane.id,
          target_plane_id: regOut.plane.id
        }
      }
    }
  })
  const trustOut = JSON.parse(mcpTrust.data.result.content[0].text)
  assert.equal(trustOut.ok, true)
  assert.equal(trustOut.trust.killswitch_active, false)

  const mcpKs = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/call',
      params: {
        name: 'mesh_toggle_trust_killswitch',
        arguments: { trust_id: trustOut.trust.id }
      }
    }
  })
  const ksOut = JSON.parse(mcpKs.data.result.content[0].text)
  assert.equal(ksOut.killswitch_active, true)

  // Verify OpenAPI exposes all multi-plane & one-way trust paths
  const spec = await reqJson('/api/openapi.json')
  assert.equal(spec.status, 200)
  for (const pathKey of [
    '/api/mesh/planes',
    '/api/mesh/planes/{id}',
    '/api/mesh/trusts',
    '/api/mesh/trusts/{id}/bundle',
    '/api/mesh/trusts/{id}/killswitch',
    '/api/mesh/provision-customer'
  ]) {
    assert.ok(spec.data.paths[pathKey], `Missing OpenAPI path ${pathKey}`)
  }
})

test('9. App-Gating for Mesh & Beam (mesh-beam), Terminals (awsh), and AitherOS Online (aitheros-online)', async () => {
  // 1. STORE_APPS includes mesh-beam, awsh, aitheros-online matching CATALOG_PRESETS
  const mb = STORE_APPS_BY_SLUG.get('mesh-beam')
  assert.ok(mb, 'mesh-beam must be registered in STORE_APPS')
  assert.equal(mb.sku_id, 'app.mesh_beam')
  assert.equal(mb.price_cents, 0)
  assert.equal(mb.shop_url, '/store?app=mesh-beam')
  assert.equal(mb.launch_url, '/#c=__mesh__')

  const awsh = STORE_APPS_BY_SLUG.get('awsh')
  assert.ok(awsh && awsh.launch_url === '/#c=__terminals__')
  const aos = STORE_APPS_BY_SLUG.get('aitheros-online')
  assert.ok(aos && aos.launch_url === '/#c=__os__')

  for (const slug of ['mesh-beam', 'awsh', 'aitheros-online']) {
    assert.ok(CATALOG_PRESETS.some((p) => p.slug === slug), `CATALOG_PRESETS missing ${slug}`)
  }

  // 2. Public /api/store/apps exposes mesh-beam, awsh, aitheros-online
  const storeRes = await reqJson('/api/store/apps')
  assert.equal(storeRes.status, 200)
  const storeSlugs = (storeRes.data.apps || []).map((a) => a.slug)
  assert.ok(storeSlugs.includes('mesh-beam'))
  assert.ok(storeSlugs.includes('awsh'))
  assert.ok(storeSlugs.includes('aitheros-online'))

  // 3. AitherOS Online & Apps is always directly accessible on s/<slug> and folds Workspace apps inside the OS shell
  const appJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'app.js'), 'utf8')
  const osJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'os-workstation.js'), 'utf8')
  assert.match(appJs, /space-os-pill/)
  assert.match(appJs, /OS_FOLDED_MAP/)
  assert.match(osJs, /\/api\/store\/installed/)
  assert.match(osJs, /https:\/\/uprize\.aitherium\.com\/\?/)
})

test('10. In-Browser Remote Desktop & PTY: remote_url SSRF validation, migration, HMAC ticket mint/verify, RBAC 403/revoke, CSP & MCP', async () => {
  // 1. SSRF-safe remote_url validator unit assertions
  assert.equal(normalizeRemoteUrl('https://beam-garg-desktop.a30.link'), 'https://beam-garg-desktop.a30.link')
  assert.equal(normalizeRemoteUrl('https://beam-garg-desktop.a30.link/'), 'https://beam-garg-desktop.a30.link')
  assert.equal(normalizeRemoteUrl('https://garg.aitherium.com'), 'https://garg.aitherium.com')
  assert.equal(normalizeRemoteUrl(''), '')
  for (const bad of [
    'http://beam-garg-desktop.a30.link',
    'https://a30.link',
    'https://127.0.0.1',
    'https://169.254.169.254',
    'https://evil.example.com',
    'https://a30.link.evil.com',
    'https://user:pass@beam.a30.link',
    'https://beam.a30.link:8443',
    'https://beam.a30.link/api/frame',
    'https://beam.a30.link?x=1'
  ]) {
    assert.equal(normalizeRemoteUrl(bad), null, `Expected SSRF URL to be rejected: ${bad}`)
  }

  // 2. Graceful ALTER TABLE migration on legacy DB missing remote_url column
  const legacyDb = makeSqliteD1()
  try {
    await legacyDb.exec(`
      CREATE TABLE openaw_mesh_devices (
        id TEXT PRIMARY KEY,
        owner_user_id TEXT NOT NULL,
        owner_login TEXT NOT NULL DEFAULT '',
        hostname TEXT NOT NULL,
        display_name TEXT NOT NULL DEFAULT '',
        mesh_ip TEXT NOT NULL DEFAULT '',
        headscale_node_id TEXT NOT NULL DEFAULT '',
        mesh_server TEXT NOT NULL DEFAULT 'https://hs.aitherium.com',
        device_class TEXT NOT NULL DEFAULT 'desktop',
        hardware_summary TEXT NOT NULL DEFAULT '',
        tenant_tag TEXT NOT NULL DEFAULT '',
        capabilities_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'online',
        created_at TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT '',
        UNIQUE(owner_user_id, hostname)
      );
      INSERT INTO openaw_mesh_devices (id, owner_user_id, owner_login, hostname)
      VALUES ('dev_legacy1', 'u_owner', 'wzns', 'legacy-box');
    `)
    await ensureMeshTables(legacyDb)
    const row = await legacyDb.prepare("SELECT id, remote_url FROM openaw_mesh_devices WHERE id = 'dev_legacy1'").first()
    assert.equal(row.id, 'dev_legacy1')
    assert.equal(row.remote_url, '')
  } finally {
    legacyDb.close()
  }

  // 3. Reject invalid remote_url via POST /api/mesh/devices & PATCH /api/mesh/devices/:id
  const badUrlRes = await reqJson(`/api/mesh/devices/${desktopId}`, {
    method: 'PATCH',
    token: OWNER_TOK,
    body: { remote_url: 'http://169.254.169.254' }
  })
  assert.equal(badUrlRes.status, 400)
  assert.equal(badUrlRes.data.error.code, 'invalid_remote_url')

  // Device without remote_url returns 400 remote_url_not_configured on session mint
  const noUrlSess = await reqJson(`/api/mesh/devices/${desktopId}/session`, {
    method: 'POST',
    token: OWNER_TOK,
    body: {}
  })
  assert.equal(noUrlSess.status, 400)
  assert.equal(noUrlSess.data.error.code, 'remote_url_not_configured')

  // Owner configures valid https://beam-garg-desktop.a30.link via PATCH
  const setUrl = await reqJson(`/api/mesh/devices/${desktopId}`, {
    method: 'PATCH',
    token: OWNER_TOK,
    body: { remote_url: 'https://beam-garg-desktop.a30.link' }
  })
  assert.equal(setUrl.status, 200)
  assert.equal(setUrl.data.device.remote_url, 'https://beam-garg-desktop.a30.link')

  // 4. Auth checks: 401 unauth, 403 unauthorized stranger
  assert.equal((await reqJson(`/api/mesh/devices/${desktopId}/session`, { method: 'POST', body: {} })).status, 401)
  assert.equal(
    (await reqJson(`/api/mesh/devices/${desktopId}/session`, { method: 'POST', token: OTHER_TOK, body: {} })).status,
    403
  )
  // Jason has no active grant right now (previous grant in test 5 was revoked!) -> MUST fail closed 403!
  assert.equal(
    (await reqJson(`/api/mesh/devices/${desktopId}/session`, { method: 'POST', token: JASON_TOK, body: {} })).status,
    403
  )

  // 5. Owner mints HMAC-SHA256 signed session ticket + cryptographic verification
  const ownerSess = await reqJson(`/api/mesh/devices/${desktopId}/session`, {
    method: 'POST',
    token: OWNER_TOK,
    body: {}
  })
  assert.equal(ownerSess.status, 200)
  assert.equal(ownerSess.data.ok, true)
  assert.equal(ownerSess.data.remote_url, 'https://beam-garg-desktop.a30.link')
  assert.equal(ownerSess.data.frame_url, 'https://beam-garg-desktop.a30.link/api/frame')
  assert.equal(ownerSess.data.input_url, 'https://beam-garg-desktop.a30.link/api/input')
  assert.equal(ownerSess.data.pty_ws_url, 'wss://beam-garg-desktop.a30.link/api/pty/ws')
  assert.equal(ownerSess.data.role, 'operator')
  assert.ok(ownerSess.data.ticket.startsWith('v1.'))

  const verifiedOwner = await verifyAwbeamSessionTicket(ownerSess.data.ticket, TEST_SIGNING_KEY)
  assert.equal(verifiedOwner.ok, true)
  assert.equal(verifiedOwner.payload.host, 'garg-desktop')
  assert.equal(verifiedOwner.payload.device_id, desktopId)
  assert.equal(verifiedOwner.payload.sub, 'u_owner')
  assert.equal(verifiedOwner.payload.login, 'wzns')
  assert.equal(verifiedOwner.payload.role, 'operator')
  assert.ok(Array.isArray(verifiedOwner.payload.caps))
  assert.ok(verifiedOwner.payload.exp > Math.floor(Date.now() / 1000) + 800)

  // Tampered ticket, wrong secret, and expired check MUST fail closed
  const badSig = await verifyAwbeamSessionTicket(ownerSess.data.ticket + 'x', TEST_SIGNING_KEY)
  assert.equal(badSig.ok, false)
  const wrongKey = await verifyAwbeamSessionTicket(ownerSess.data.ticket, 'wrong_secret_key')
  assert.equal(wrongKey.ok, false)
  const expiredCheck = await verifyAwbeamSessionTicket(ownerSess.data.ticket, TEST_SIGNING_KEY, verifiedOwner.payload.exp + 1)
  assert.equal(expiredCheck.ok, false)
  assert.equal(expiredCheck.error, 'expired')

  // 6. Active Grantee (Jason) with desktop grant mints ticket; excluded device still 403; revoke -> 403!
  const activeGrant = await reqJson('/api/mesh/grants', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      label: 'Jason Live In-Browser Desktop',
      grantee_login: 'jmorse',
      role: 'user',
      device_ids: [desktopId],
      capabilities: ['awbeam', 'awtunnel', 'ssh']
    }
  })
  assert.equal(activeGrant.status, 201)
  const activeGrantId = activeGrant.data.grant.id

  // Jason sees garg-desktop in shared_devices (while owned count stays 0)
  const jasonDevs = await reqJson('/api/mesh/devices', { token: JASON_TOK })
  assert.equal(jasonDevs.status, 200)
  assert.equal(jasonDevs.data.count, 0)
  assert.ok(jasonDevs.data.shared_devices.some((d) => d.id === desktopId && d.remote_url === 'https://beam-garg-desktop.a30.link'))

  // Jason mints valid session ticket for garg-desktop
  const jasonSess = await reqJson(`/api/mesh/devices/${desktopId}/session`, {
    method: 'POST',
    token: JASON_TOK,
    body: {}
  })
  assert.equal(jasonSess.status, 200)
  assert.equal(jasonSess.data.role, 'user')
  const verifiedJason = await verifyAwbeamSessionTicket(jasonSess.data.ticket, TEST_SIGNING_KEY)
  assert.equal(verifiedJason.ok, true)
  assert.equal(verifiedJason.payload.login, 'jmorse')
  assert.equal(verifiedJason.payload.role, 'user')

  // Jason can downgrade himself to read-only viewer, never escalate to operator
  const jasonViewer = await reqJson(`/api/mesh/devices/${desktopId}/session`, {
    method: 'POST',
    token: JASON_TOK,
    body: { role: 'viewer' }
  })
  assert.equal(jasonViewer.status, 200)
  assert.equal(jasonViewer.data.role, 'viewer')
  const jasonEscalate = await reqJson(`/api/mesh/devices/${desktopId}/session`, {
    method: 'POST',
    token: JASON_TOK,
    body: { role: 'operator' }
  })
  assert.equal(jasonEscalate.status, 200)
  assert.equal(jasonEscalate.data.role, 'user', 'Grantee MUST NOT escalate role to operator')

  // Jason CANNOT mint session for excluded device (otherBoxId) -> 403
  await reqJson(`/api/mesh/devices/${otherBoxId}`, {
    method: 'PATCH',
    token: OWNER_TOK,
    body: { remote_url: 'https://other-box.a30.link' }
  })
  assert.equal(
    (await reqJson(`/api/mesh/devices/${otherBoxId}/session`, { method: 'POST', token: JASON_TOK, body: {} })).status,
    403
  )

  // Revoking grant IMMEDIATELY blocks Jason with 403
  const revActive = await reqJson(`/api/mesh/grants/${activeGrantId}/revoke`, {
    method: 'POST',
    token: OWNER_TOK,
    body: {}
  })
  assert.equal(revActive.status, 200)
  assert.equal(
    (await reqJson(`/api/mesh/devices/${desktopId}/session`, { method: 'POST', token: JASON_TOK, body: {} })).status,
    403
  )

  // 7. MCP tool mesh_mint_remote_session & OpenAPI path
  const spec = await reqJson('/api/openapi.json')
  assert.ok(spec.data.paths['/api/mesh/devices/{id}/session']?.post)
  const mcpList = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: { jsonrpc: '2.0', id: 20, method: 'tools/list', params: {} }
  })
  const toolNames = (mcpList.data.result?.tools || []).map((t) => t.name)
  assert.ok(toolNames.includes('mesh_mint_remote_session'))

  const mcpSess = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: { name: 'mesh_mint_remote_session', arguments: { device_id: desktopId } }
    }
  })
  assert.equal(mcpSess.status, 200)
  const mcpData = JSON.parse(mcpSess.data.result.content[0].text)
  assert.equal(mcpData.ok, true)
  assert.equal(mcpData.remote_url, 'https://beam-garg-desktop.a30.link')
  assert.equal((await verifyAwbeamSessionTicket(mcpData.ticket, TEST_SIGNING_KEY)).ok, true)

  // 8. Strict CSP check (allows *.a30.link HTTPS + WSS, ZERO 'unsafe-inline' scripts!)
  const pageRes = await worker.fetch(new Request(`${ORIGIN}/mesh`), env, ctx)
  const csp = pageRes.headers.get('content-security-policy') || ''
  assert.match(csp, /connect-src[^;]*https:\/\/\*\.a30\.link/)
  assert.match(csp, /connect-src[^;]*wss:\/\/\*\.a30\.link/)
  assert.match(csp, /img-src[^;]*https:\/\/\*\.a30\.link/)
  const scriptSrc = (csp.match(/script-src[^;]*/) || [''])[0]
  assert.ok(scriptSrc && !scriptSrc.includes('unsafe-inline'), `script-src must not allow unsafe-inline: ${scriptSrc}`)

  // 9. Frontend hygiene: 0 hardcoded hex colors in dev-panel.js & os-workstation.js
  const devJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'dev-panel.js'), 'utf8')
  const osJs = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'os-workstation.js'), 'utf8')
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(devJs), false, 'dev-panel.js must have 0 hardcoded hex colors')
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(osJs), false, 'os-workstation.js must have 0 hardcoded hex colors')
  assert.match(devJs, /Launch Live Desktop/)
  assert.match(osJs, /Connect Live Shell/)
  assert.match(osJs, /OpenAWRemoteBridge/)
})

test('11. Google A2A Agent Card & Federated Mesh Trust CRUD: discovery, SSRF guard, kill-switch fail-closed, JSON-RPC tasks, MCP & OpenAPI', async () => {
  // 1. SSRF validation for A2A endpoint_url
  assert.equal(normalizeA2aEndpointUrl(''), '')
  assert.equal(normalizeA2aEndpointUrl('https://agents.aitherium.com/a2a/rpc'), 'https://agents.aitherium.com/a2a/rpc')
  assert.equal(normalizeA2aEndpointUrl('http://100.64.0.2:8790/rpc'), 'http://100.64.0.2:8790/rpc')
  for (const bad of [
    'http://169.254.169.254/latest/meta-data',
    'http://127.0.0.1:8150/rpc',
    'http://localhost:8182/rpc',
    'http://192.168.1.5:8790/rpc',
    'https://user:pass@agents.aitherium.com/rpc',
    'ftp://agents.aitherium.com/rpc'
  ]) {
    assert.equal(normalizeA2aEndpointUrl(bad), null, `Expected unsafe A2A endpoint_url to be rejected: ${bad}`)
  }

  // 2. Root /.well-known/agent.json discovery works publicly
  const rootCard = await reqJson('/.well-known/agent.json')
  assert.equal(rootCard.status, 200)
  assert.equal(rootCard.data.name, 'openAW Sovereign Mesh A2A Directory')
  assert.ok(Array.isArray(rootCard.data.skills) && rootCard.data.skills.length >= 1)

  // 3. Provision a partner sovereign mesh + trust for collaborator (jasonlogin acts as federated peer)
  const prov = await reqJson('/api/mesh/provision-customer', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      customer_slug: 'tendril-partner',
      customer_name: 'Tendril Partner Sovereign Mesh',
      initial_user_login: 'jason'
    }
  })
  assert.equal(prov.status, 201)
  const trustId = prov.data.trust.id
  const planeId = prov.data.customer_plane.id

  // 4. Register a trust-scoped Google A2A Agent Card bound to that plane + trust
  const badReg = await reqJson('/api/mesh/a2a/agents', {
    method: 'POST',
    token: OWNER_TOK,
    body: { slug: 'bad-agent', name: 'Bad', endpoint_url: 'http://169.254.169.254/latest' }
  })
  assert.equal(badReg.status, 400)
  assert.equal(badReg.data.error.code, 'invalid_endpoint_url')

  const reg = await reqJson('/api/mesh/a2a/agents', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      slug: 'aither-tendril',
      name: 'Aither Tendril Architect',
      description: 'Cross-mesh research and bipolar LoRA eclipse analysis.',
      plane_id: planeId,
      trust_id: trustId,
      endpoint_url: 'http://100.64.0.2:8790/rpc',
      visibility: 'trust',
      allowed_logins: ['jason'],
      skills: [
        { id: 'eclipse-audit', name: 'Bipolar Eclipse Audit', tags: ['lora', 'research'] }
      ]
    }
  })
  assert.equal(reg.status, 201)
  const agentId = reg.data.agent.id
  assert.equal(reg.data.agent_card.name, 'Aither Tendril Architect')
  assert.equal(reg.data.agent_card['x-openaw'].trust_id, trustId)
  assert.equal(reg.data.agent_card['x-openaw'].mesh_endpoint_url, 'http://100.64.0.2:8790/rpc')

  // 5. Fail-closed discovery: unauth -> 401, stranger (OTHER_TOK) -> 403, trusted peer (JASON_TOK) -> 200
  const cardPath = `/.well-known/a2a/wzns/aither-tendril/agent.json`
  assert.equal((await reqJson(cardPath)).status, 401)
  assert.equal((await reqJson(cardPath, { token: OTHER_TOK })).status, 403)
  const peerCard = await reqJson(cardPath, { token: JASON_TOK })
  assert.equal(peerCard.status, 200)
  assert.equal(peerCard.data.url, `${ORIGIN}/api/mesh/a2a/agents/${agentId}/rpc`)

  // Trust-scoped directory exposes the card to trusted peer
  const dirRes = await reqJson(`/api/mesh/a2a/trusts/${trustId}/directory`, { token: JASON_TOK })
  assert.equal(dirRes.status, 200)
  assert.equal(dirRes.data.protocol, 'google-a2a/0.2')
  assert.equal(dirRes.data.count, 1)

  // 6. Full Google A2A JSON-RPC 2.0 task lifecycle (peer sends -> owner completes with artifact -> peer reads)
  const rpcSend = await reqJson(`/api/mesh/a2a/agents/${agentId}/rpc`, {
    method: 'POST',
    token: JASON_TOK,
    body: {
      jsonrpc: '2.0',
      id: 'rpc-1',
      method: 'tasks/send',
      params: {
        message: { role: 'user', parts: [{ type: 'text', text: 'Run eclipse operator E_12 on our LoRA spec' }] },
        metadata: { caller_agent_slug: 'oxa-hydra' }
      }
    }
  })
  assert.equal(rpcSend.status, 200)
  assert.equal(rpcSend.data.jsonrpc, '2.0')
  const taskId = rpcSend.data.result.id
  assert.equal(rpcSend.data.result.status.state, 'submitted')

  // Stranger cannot inspect or modify the task
  assert.equal((await reqJson(`/api/mesh/a2a/tasks/${taskId}`, { token: OTHER_TOK })).status, 403)
  // Caller cannot forge completed state (owner-only transition)
  assert.equal(
    (await reqJson(`/api/mesh/a2a/tasks/${taskId}`, { method: 'PATCH', token: JASON_TOK, body: { state: 'completed' } })).status,
    403
  )

  // Owner polls inbox, completes task with artifact
  const inbox = await reqJson(`/api/mesh/a2a/tasks?role=inbox&agent_id=${agentId}`, { token: OWNER_TOK })
  assert.equal(inbox.status, 200)
  assert.ok(inbox.data.tasks.some((t) => t.id === taskId))

  const complete = await reqJson(`/api/mesh/a2a/tasks/${taskId}`, {
    method: 'PATCH',
    token: OWNER_TOK,
    body: {
      state: 'completed',
      message: { role: 'agent', parts: [{ type: 'text', text: 'Eclipse surface computed: 3 blind spots isolated.' }] },
      artifacts: [{ name: 'eclipse-report.json', parts: [{ type: 'data', data: { intersections: 3 } }] }]
    }
  })
  assert.equal(complete.status, 200)
  assert.equal(complete.data.task.status.state, 'completed')
  assert.equal(complete.data.task.artifacts.length, 1)

  // Peer reads completed task via A2A JSON-RPC tasks/get
  const rpcGet = await reqJson(`/api/mesh/a2a/agents/${agentId}/rpc`, {
    method: 'POST',
    token: JASON_TOK,
    body: { jsonrpc: '2.0', id: 'rpc-2', method: 'tasks/get', params: { id: taskId } }
  })
  assert.equal(rpcGet.status, 200)
  assert.equal(rpcGet.data.result.status.state, 'completed')
  assert.equal(rpcGet.data.result.history.length, 2)

  // 7. Kill-switch fail-closed: engaging trust kill-switch immediately blocks peer from card, directory, AND RPC
  const ksOn = await reqJson(`/api/mesh/trusts/${trustId}/killswitch`, {
    method: 'POST',
    token: OWNER_TOK,
    body: { active: true }
  })
  assert.equal(ksOn.status, 200)
  const blockedCard = await reqJson(cardPath, { token: JASON_TOK })
  assert.equal(blockedCard.status, 403)
  assert.equal(blockedCard.data.error.code, 'trust_killswitched')
  const blockedDir = await reqJson(`/api/mesh/a2a/trusts/${trustId}/directory`, { token: JASON_TOK })
  assert.equal(blockedDir.status, 403)
  const blockedRpc = await reqJson(`/api/mesh/a2a/agents/${agentId}/rpc`, {
    method: 'POST',
    token: JASON_TOK,
    body: { jsonrpc: '2.0', id: 'rpc-3', method: 'tasks/get', params: { id: taskId } }
  })
  assert.equal(blockedRpc.status, 403)
  assert.equal(blockedRpc.data.error.code, 'trust_killswitched')

  // 8. MCP tools & OpenAPI paths registered
  const mcpList = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: { jsonrpc: '2.0', id: 30, method: 'tools/list', params: {} }
  })
  const names = (mcpList.data.result.tools || []).map((t) => t.name)
  for (const tName of [
    'mesh_list_a2a_agents',
    'mesh_register_a2a_agent',
    'mesh_get_a2a_card',
    'mesh_send_a2a_task',
    'mesh_list_a2a_tasks',
    'mesh_update_a2a_task'
  ]) {
    assert.ok(names.includes(tName), `Missing MCP tool ${tName}`)
  }

  const spec = await reqJson('/api/openapi.json')
  for (const pathKey of [
    '/api/mesh/a2a/agents',
    '/api/mesh/a2a/agents/{id}',
    '/api/mesh/a2a/agents/{id}/card',
    '/api/mesh/a2a/agents/{id}/rpc',
    '/api/mesh/a2a/trusts/{trust_id}/directory',
    '/api/mesh/a2a/tasks',
    '/api/mesh/a2a/tasks/{id}'
  ]) {
    assert.ok(spec.data.paths[pathKey], `Missing OpenAPI path ${pathKey}`)
  }
})

test('12. Owner-checked DELETE /api/mesh/trusts/:id & full Planes/Trusts/Kill-Switch lifecycle (real SQLite D1)', async () => {
  // 1. HTTPS-only validation on POST /api/mesh/planes
  const badPlane = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'insecure-plane',
      server_url: 'http://mesh.example.com',
      dns_domain: 'insecure.mesh',
      role: 'sovereign'
    }
  })
  assert.equal(badPlane.status, 400)
  assert.equal(badPlane.data.error.code, 'invalid_server_url')

  // 2. Register two control planes with auto-allocated non-overlapping /16 CIDRs
  const pHome = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'home-mesh',
      server_url: 'https://mesh.example.com',
      dns_domain: 'home.mesh',
      role: 'sovereign',
      cidr: 'auto'
    }
  })
  assert.equal(pHome.status, 201)
  const homePlaneId = pHome.data.plane.id
  assert.match(homePlaneId, /^pln_/)
  assert.match(pHome.data.plane.cidr, /^100\.\d+\.0\.0\/16$/)

  const pLab = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'lab-mesh',
      server_url: 'https://lab.example.com',
      dns_domain: 'lab.mesh',
      role: 'sovereign',
      cidr: 'auto'
    }
  })
  assert.equal(pLab.status, 201)
  const labPlaneId = pLab.data.plane.id
  assert.notEqual(pHome.data.plane.cidr, pLab.data.plane.cidr)

  // Upsert existing plane by name updates in place
  const pHomeUpd = await reqJson('/api/mesh/planes', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      name: 'home-mesh',
      server_url: 'https://mesh2.example.com',
      dns_domain: 'home.mesh',
      role: 'sovereign',
      cidr: pHome.data.plane.cidr
    }
  })
  assert.equal(pHomeUpd.status, 200)
  assert.equal(pHomeUpd.data.updated, true)
  assert.equal(pHomeUpd.data.plane.server_url, 'https://mesh2.example.com')

  // 3. Create one-way trust with explicit allowed_ports
  const trCreate = await reqJson('/api/mesh/trusts', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      label: 'Home -> Lab Scoped Trust',
      source_plane_id: homePlaneId,
      target_plane_id: labPlaneId,
      direction: 'one_way',
      allowed_ports: ['22', '8199'],
      expires_in_hours: 24
    }
  })
  assert.equal(trCreate.status, 201)
  const trId = trCreate.data.trust.id
  assert.match(trId, /^trs_/)
  assert.deepEqual(trCreate.data.trust.allowed_ports, ['22', '8199'])
  assert.equal(trCreate.data.trust.killswitch_active, false)
  assert.equal(trCreate.data.trust.status, 'active')

  // Bundle inspection returns forward-only nftables scoped to 22, 8199
  const bundleRes = await reqJson(`/api/mesh/trusts/${trId}/bundle`, { token: OWNER_TOK })
  assert.equal(bundleRes.status, 200)
  assert.match(bundleRes.data.bundle.nftables, /th dport \{ 22, 8199 \}/)
  assert.match(bundleRes.data.bundle.nftables, /drop-target-to-source-new/)

  // Kill-switch explicit ON then explicit OFF
  const ksEngage = await reqJson(`/api/mesh/trusts/${trId}/killswitch`, {
    method: 'POST',
    token: OWNER_TOK,
    body: { active: true }
  })
  assert.equal(ksEngage.status, 200)
  assert.equal(ksEngage.data.killswitch_active, true)
  assert.equal(ksEngage.data.trust.status, 'killswitch_engaged')
  assert.match(ksEngage.data.bundle.nftables, /killswitch-active-block-forward/)

  const ksRelease = await reqJson(`/api/mesh/trusts/${trId}/killswitch`, {
    method: 'POST',
    token: OWNER_TOK,
    body: { active: false }
  })
  assert.equal(ksRelease.status, 200)
  assert.equal(ksRelease.data.killswitch_active, false)
  assert.equal(ksRelease.data.trust.status, 'active')

  // Bind an A2A Agent Card to this trust so we can verify fail-closed behavior on DELETE
  const a2aBind = await reqJson('/api/mesh/a2a/agents', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      slug: 'trust-bound-agent',
      name: 'Trust Bound Agent',
      trust_id: trId,
      visibility: 'trust',
      allowed_logins: ['jmorse']
    }
  })
  assert.equal(a2aBind.status, 201)
  assert.equal((await reqJson('/.well-known/a2a/wzns/trust-bound-agent/agent.json', { token: JASON_TOK })).status, 200)

  // 4. Fail-closed authorization checks on DELETE /api/mesh/trusts/:id
  assert.equal((await reqJson(`/api/mesh/trusts/${trId}`, { method: 'DELETE' })).status, 401)
  assert.equal((await reqJson(`/api/mesh/trusts/${trId}`, { method: 'DELETE', token: OTHER_TOK })).status, 403)
  assert.equal((await reqJson('/api/mesh/trusts/trs_nonexistent999', { method: 'DELETE', token: OWNER_TOK })).status, 404)

  // Cross-owner DELETE must not have removed the trust
  assert.equal((await reqJson(`/api/mesh/trusts/${trId}`, { token: OWNER_TOK })).status, 200)

  // Owner DELETE succeeds and returns { ok: true, deleted: true, id }
  const delTrust = await reqJson(`/api/mesh/trusts/${trId}`, { method: 'DELETE', token: OWNER_TOK })
  assert.equal(delTrust.status, 200)
  assert.deepEqual(delTrust.data, { ok: true, deleted: true, id: trId })

  // Trust is gone on subsequent GET & list, and bound A2A card immediately fails closed (403 trust_missing)
  assert.equal((await reqJson(`/api/mesh/trusts/${trId}`, { token: OWNER_TOK })).status, 404)
  const listAfterDel = await reqJson('/api/mesh/trusts', { token: OWNER_TOK })
  assert.equal(listAfterDel.data.trusts.some((t) => t.id === trId), false)
  const cardAfterDel = await reqJson('/.well-known/a2a/wzns/trust-bound-agent/agent.json', { token: JASON_TOK })
  assert.equal(cardAfterDel.status, 403)
  assert.equal(cardAfterDel.data.error.code, 'trust_missing')

  // 5. MCP tool mesh_delete_trust + OpenAPI DELETE /api/mesh/trusts/{id}
  const spec = await reqJson('/api/openapi.json')
  assert.ok(spec.data.paths['/api/mesh/trusts/{id}']?.delete, 'OpenAPI must document DELETE /api/mesh/trusts/{id}')
  assert.ok(spec.data.paths['/api/mesh/planes/{id}']?.delete, 'OpenAPI must document DELETE /api/mesh/planes/{id}')

  const tr2 = await reqJson('/api/mesh/trusts', {
    method: 'POST',
    token: OWNER_TOK,
    body: { source_plane_id: homePlaneId, target_plane_id: labPlaneId, allowed_ports: ['22'] }
  })
  assert.equal(tr2.status, 201)
  const tr2Id = tr2.data.trust.id

  const mcpDel = await reqJson('/mcp', {
    method: 'POST',
    token: OWNER_TOK,
    body: {
      jsonrpc: '2.0',
      id: 40,
      method: 'tools/call',
      params: { name: 'mesh_delete_trust', arguments: { trust_id: tr2Id } }
    }
  })
  assert.equal(mcpDel.status, 200)
  const mcpDelOut = JSON.parse(mcpDel.data.result.content[0].text)
  assert.deepEqual(mcpDelOut, { ok: true, deleted: true, id: tr2Id })

  // 6. Owner-checked DELETE /api/mesh/planes/:id auth matrix
  assert.equal((await reqJson(`/api/mesh/planes/${homePlaneId}`, { method: 'DELETE' })).status, 401)
  assert.equal((await reqJson(`/api/mesh/planes/${homePlaneId}`, { method: 'DELETE', token: OTHER_TOK })).status, 403)
  assert.equal((await reqJson('/api/mesh/planes/pln_nonexistent999', { method: 'DELETE', token: OWNER_TOK })).status, 404)
  const delHome = await reqJson(`/api/mesh/planes/${homePlaneId}`, { method: 'DELETE', token: OWNER_TOK })
  assert.equal(delHome.status, 200)
  assert.equal(delHome.data.ok, true)
  assert.equal(delHome.data.archived, true)
  assert.equal(delHome.data.id, homePlaneId)
})

test('13. /mesh UI HTML/JS/CSS contracts: Planes & Trusts panels, A2A trust dropdown, strict CSP, zero PII', async () => {
  const publicDir = path.resolve(import.meta.dirname, '..', 'public')
  const meshHtml = fs.readFileSync(path.join(publicDir, 'mesh.html'), 'utf8')
  const meshJs = fs.readFileSync(path.join(publicDir, 'mesh.js'), 'utf8')
  const meshCss = fs.readFileSync(path.join(publicDir, 'mesh.css'), 'utf8')
  const meshWorkerSrc = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'workspace-mesh.js'), 'utf8')

  // 1. Live /mesh route serves public/mesh.html with strict CSP header when ASSETS is wired
  const assetEnv = {
    ...env,
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url)
        if (u.pathname === '/mesh' || u.pathname === '/mesh.html') {
          return new Response(meshHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        }
        return new Response('', { status: 404 })
      }
    }
  }
  const served = await worker.fetch(new Request(`${ORIGIN}/mesh`), assetEnv, ctx)
  assert.equal(served.status, 200)
  const servedHtml = await served.text()
  assert.match(servedHtml, /id="planes-section"/)
  assert.match(servedHtml, /id="trusts-section"/)
  const csp = served.headers.get('content-security-policy') || ''
  const scriptSrc = (csp.match(/script-src[^;]*/) || [''])[0]
  assert.ok(scriptSrc && !scriptSrc.includes('unsafe-inline'), `script-src must disallow unsafe-inline: ${scriptSrc}`)

  // 2. Strict CSP in mesh.html & mesh.js: ZERO inline <script>, ZERO inline event handlers (onclick=, etc.)
  const scriptTags = [...meshHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  assert.ok(scriptTags.length >= 2, 'Expected external script tags in mesh.html')
  for (const [, attrs, body] of scriptTags) {
    assert.match(attrs, /\bsrc\s*=/i, `Inline <script> without src is forbidden by strict CSP: <script${attrs}>`)
    assert.equal(body.trim(), '', 'External <script> tags must have empty inline body')
  }
  assert.doesNotMatch(meshHtml, /\bon[a-z]+\s*=/i, 'mesh.html must contain ZERO inline event handlers')
  assert.doesNotMatch(meshJs, /\bon[a-z]+\s*=/i, 'mesh.js must contain ZERO inline event handlers')

  // 3. Cache-buster query ?v= on /mesh.js bumped and consistent with /mesh/join
  const htmlJsMatch = /src="\/mesh\.js\?v=([a-f0-9]+)"/.exec(meshHtml)
  assert.ok(htmlJsMatch, 'mesh.html must include cache-busted /mesh.js?v=<hash>')
  assert.notEqual(htmlJsMatch[1], '4fe10c14', '/mesh.js cache-buster must be bumped')
  assert.ok(
    meshWorkerSrc.includes(`/mesh.js?v=${htmlJsMatch[1]}`),
    'workspace-mesh.js /mesh/join page must reference the same /mesh.js cache-buster'
  )

  // 4. All existing mesh.html IDs remain intact
  for (const existingId of [
    'nav-auth-btn',
    'main-content',
    'st-devices',
    'st-grants',
    'st-shares',
    'st-bridge',
    'auth-banner',
    'devices-heading',
    'btn-prefill-example',
    'device-form',
    'device-status',
    'devices-list',
    'grant-heading',
    'grant-form',
    'grant-device-checks',
    'grant-cap-checks',
    'grant-status',
    'grants-list-heading',
    'btn-refresh-mesh',
    'grants-list',
    'acl-drawer',
    'acl-drawer-heading',
    'acl-drawer-sub',
    'btn-copy-acl',
    'btn-close-acl',
    'acl-json-out',
    'acl-cmds-out',
    'a2a-heading',
    'a2a-form',
    'a2a-status',
    'a2a-agents-list',
    'toast'
  ]) {
    assert.ok(meshHtml.includes(`id="${existingId}"`), `Existing mesh.html element id="${existingId}" must remain intact`)
  }

  // 5. Section 0 (Mesh Control Planes + Self-Hosted Headscale Quickstart) hooks
  for (const planeId of [
    'st-planes',
    'st-trusts',
    'planes-section',
    'planes-heading',
    'plane-next-cidr',
    'plane-form',
    'plane-name',
    'plane-role',
    'plane-server-url',
    'plane-dns-domain',
    'plane-cidr',
    'btn-plane-use-suggested',
    'plane-status',
    'planes-list',
    'quickstart-selfhost-card'
  ]) {
    assert.ok(meshHtml.includes(`id="${planeId}"`), `Missing Section 0 element id="${planeId}"`)
  }
  assert.match(meshHtml, /pip install awtunnel &amp;&amp; awtunnel mesh init &amp;&amp; awtunnel mesh invite/)
  assert.match(meshHtml, /adk mesh init/)
  assert.match(meshHtml, /adk mesh join/)

  // 6. Section 3.5 (Sovereign Mesh Trusts & Kill-Switch) hooks appear BEFORE Section 4 A2A
  const idxTrusts = meshHtml.indexOf('id="trusts-section"')
  const idxA2a = meshHtml.indexOf('id="a2a-heading"')
  assert.ok(idxTrusts > 0 && idxA2a > idxTrusts, 'Section 3.5 Trusts must appear before Section 4 A2A')
  for (const trustElId of [
    'trusts-heading',
    'trust-form',
    'trust-source-plane',
    'trust-target-plane',
    'trust-label',
    'trust-expires-hours',
    'trust-allowed-ports',
    'trust-status',
    'trusts-list',
    'trust-bundle-drawer',
    'trust-bundle-sub',
    'trust-nft-out',
    'trust-dns-out',
    'btn-copy-trust-nft',
    'btn-copy-trust-dns',
    'btn-copy-trust-json',
    'btn-close-trust-bundle'
  ]) {
    assert.ok(meshHtml.includes(`id="${trustElId}"`), `Missing Section 3.5 element id="${trustElId}"`)
  }

  // 7. Section 4 A2A trust_id upgraded to <select> dropdown + optional manual override
  assert.match(meshHtml, /<select[^>]*name="trust_id"[^>]*id="a2a-trust-select"/)
  assert.match(meshHtml, /id="a2a-trust-manual"/)

  // 8. mesh.js API wiring, safe DOM rendering, CSRF & zero hardcoded hex colors
  assert.match(meshJs, /\/api\/mesh\/planes/)
  assert.match(meshJs, /\/api\/mesh\/trusts/)
  assert.match(meshJs, /\/bundle/)
  assert.match(meshJs, /\/killswitch/)
  assert.match(meshJs, /allowed_ports/)
  assert.doesNotMatch(meshJs, /allowed_scopes/, 'Must use backend schema field allowed_ports (not allowed_scopes)')
  assert.match(meshJs, /renderPlanes/)
  assert.match(meshJs, /renderTrusts/)
  assert.match(meshJs, /renderA2aTrustSelect/)
  assert.match(meshJs, /X-OpenAW-CSRF/)
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(meshJs), false, 'mesh.js must have 0 hardcoded hex colors')
  assert.doesNotMatch(meshCss, /rgba\(12,\s*14,\s*19|rgba\(17,\s*21,\s*30/i, 'mesh.css must use theme tokens')

  // 9. Zero real-person PII or example usernames in placeholders/markup
  assert.match(meshHtml, /placeholder="home-mesh"/)
  assert.match(meshHtml, /placeholder="https:\/\/mesh\.example\.com"/)
  assert.match(meshHtml, /placeholder="home\.mesh"/)
  for (const forbidden of [
    /Jason\s+Morse/i,
    /Jason\s+Framework/i,
    /\bjmorse\b/i,
    /\bgarg-desktop\b/i,
    /8065S/i,
    /184\s*GiB/i,
    /\barthur\b/i,
    /\bwzns\b/i,
    /\bdavid\b/i
  ]) {
    assert.doesNotMatch(meshHtml, forbidden, `mesh.html must not contain PII/username ${forbidden}`)
    assert.doesNotMatch(meshJs, forbidden, `mesh.js must not contain PII/username ${forbidden}`)
  }
})

test("A2A live coordination: POST /api/mesh/a2a/tasks/:id/respond + agent_name enrichment + UI launch contracts", async () => {
  const agRes = await reqJson("/api/mesh/a2a/agents", {
    method: "POST",
    token: OWNER_TOK,
    body: {
      slug: "aither-tendril-architect",
      name: "Aither Tendril Architect",
      description: "Joint Tendril Room 01 reasoning peer.",
      skills: [{ id: "room-01", name: "Room 01 Analysis" }]
    }
  })
  assert.equal(agRes.status, 201)
  const agId = agRes.data.agent.id

  const sendRes = await reqJson(`/api/mesh/a2a/agents/${agId}/rpc`, {
    method: "POST",
    token: OWNER_TOK,
    body: {
      jsonrpc: "2.0",
      id: "coord-1",
      method: "tasks/send",
      params: {
        message: { role: "user", parts: [{ type: "text", text: "@Compass Room 01 sanity test" }] },
        metadata: { auto_respond: false }
      }
    }
  })
  assert.equal(sendRes.status, 200)
  const tid = sendRes.data.result.id
  assert.equal(sendRes.data.result.agent_name, "Aither Tendril Architect")

  const unauthResp = await reqJson(`/api/mesh/a2a/tasks/${tid}/respond`, { method: "POST", token: OTHER_TOK, body: {} })
  assert.equal(unauthResp.status, 403)

  const listRes = await reqJson("/api/mesh/a2a/tasks?role=all", { token: OWNER_TOK })
  assert.equal(listRes.status, 200)
  const found = listRes.data.tasks.find((t) => t.id === tid)
  assert.ok(found)
  assert.equal(found.agent_name, "Aither Tendril Architect")

  const fs = await import("node:fs")
  const path = await import("node:path")
  const pub = path.resolve(import.meta.dirname, "..", "public")
  const socJs = fs.readFileSync(path.join(pub, "social-ui.js"), "utf8")
  const wbJs = fs.readFileSync(path.join(pub, "workbench.js"), "utf8")
  const appCss = fs.readFileSync(path.join(pub, "app.css"), "utf8")
  assert.match(socJs, /data-mact="a2a-run"/, "Messenger A2A pane must expose Run Agent button")
  assert.match(socJs, /data-mact="a2a-new-toggle"/, "Messenger A2A rail must expose + Task dispatcher")
  assert.match(wbJs, /Open Space →/, "Workspaces cards must expose explicit Open Space CTA")
  assert.match(appCss, /\.modal\{[^}]*z-index:250/, "Modals must sit above left sidebar z-index")
  assert.match(appCss, /body\.oaw-wb-ready \.oaw-dock-wrap/, "Legacy floating Messaging popup must stay hidden when Workbench is active")
})
