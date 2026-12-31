// node --test cloudflare/openaw-app/test/selfhost-enterprise.test.mjs
// Real live HTTP + raw TCP RFC 6455 WebSocket + persistent SQLite E2E tests for openAW Enterprise:
// 1. Hard OPENAW_PRIVATE_INSTANCE=1 corporate intranet gate (401 JSON for /api/*, 401 sign-in wall or
//    302 ZeroAuthy OIDC redirect for HTML routes, allowlist for /healthz, /robots.txt, /api/enterprise/status,
//    static login assets, and authenticated session/Bearer requests)
// 2. Real two-client RFC 6455 WebSocket broker on /ws/channels/:channelId (SHA-1 accept key, ping/pong,
//    private-Space ACL enforcement, and live message.created fan-out triggered by POST /api/channels/:id/messages)
// 3. Local blob attachment endpoints (/api/enterprise/blobs -> $OPENAW_DATA_DIR/blobs/)
// 4. Safe live SQLite backup via `node src/selfhost-server.mjs --backup <file>` (VACUUM INTO) + restore verification
// 5. Public POST /api/enterprise/inquiries (validation, D1 persistence, audit_log) & GET /api/enterprise/status
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  computeWebSocketAcceptKey,
  decodeWebSocketFrames,
  startSelfHostServer,
} from '../src/selfhost-server.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SELFHOST_ENTRY = path.resolve(__dirname, '..', 'src', 'selfhost-server.mjs')

function encodeMaskedClientFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8')
  const mask = randomBytes(4)
  const len = data.length
  let header
  if (len < 126) {
    header = Buffer.alloc(2)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 0x80 | len
  } else {
    header = Buffer.alloc(4)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 0x80 | 126
    header.writeUInt16BE(len, 2)
  }
  const masked = Buffer.alloc(len)
  for (let i = 0; i < len; i++) masked[i] = data[i] ^ mask[i & 3]
  return Buffer.concat([header, mask, masked])
}

function connectRawWebSocket({ port, path: wsPath, headers = {} }) {
  return new Promise((resolve, reject) => {
    const wsKey = randomBytes(16).toString('base64')
    const expectedAccept = computeWebSocketAcceptKey(wsKey)
    const socket = net.createConnection({ host: '127.0.0.1', port })
    let handshakeDone = false
    let rawBuf = Buffer.alloc(0)
    let rxBuf = Buffer.alloc(0)
    const incomingMessages = []
    const waiters = []

    const pushMessage = (text) => {
      if (waiters.length > 0) {
        waiters.shift().resolve(text)
      } else {
        incomingMessages.push(text)
      }
    }

    const handleFrames = () => {
      const { frames, remainder } = decodeWebSocketFrames(rxBuf)
      rxBuf = remainder
      for (const f of frames) {
        if (f.opcode === 0x1) pushMessage(f.payload.toString('utf8'))
      }
    }

    socket.on('connect', () => {
      const lines = [
        `GET ${wsPath} HTTP/1.1`,
        `Host: 127.0.0.1:${port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${wsKey}`,
        'Sec-WebSocket-Version: 13',
      ]
      for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`)
      socket.write(lines.join('\r\n') + '\r\n\r\n')
    })

    socket.on('data', (chunk) => {
      if (!handshakeDone) {
        rawBuf = Buffer.concat([rawBuf, chunk])
        const idx = rawBuf.indexOf('\r\n\r\n')
        if (idx === -1) return
        handshakeDone = true
        const headText = rawBuf.subarray(0, idx).toString('utf8')
        const rest = rawBuf.subarray(idx + 4)
        const statusLine = headText.split('\r\n')[0] || ''
        const statusMatch = /^HTTP\/1\.1\s+(\d{3})/.exec(statusLine)
        const status = statusMatch ? Number(statusMatch[1]) : 0
        if (status !== 101) {
          socket.destroy()
          resolve({ status, headText, socket: null })
          return
        }
        const acceptMatch = /sec-websocket-accept:\s*([^\r\n]+)/i.exec(headText)
        const actualAccept = acceptMatch ? acceptMatch[1].trim() : ''
        if (actualAccept !== expectedAccept) {
          socket.destroy()
          reject(new Error(`Invalid Sec-WebSocket-Accept: expected ${expectedAccept}, got ${actualAccept}`))
          return
        }
        if (rest.length > 0) {
          rxBuf = Buffer.from(rest)
          handleFrames()
        }
        resolve({
          status: 101,
          headText,
          socket,
          sendText(msg) {
            socket.write(encodeMaskedClientFrame(msg, 0x1))
          },
          nextMessage(timeoutMs = 3000) {
            if (incomingMessages.length > 0) return Promise.resolve(incomingMessages.shift())
            return new Promise((res, rej) => {
              const timer = setTimeout(() => {
                rej(new Error(`Timed out waiting for WebSocket message after ${timeoutMs}ms`))
              }, timeoutMs)
              waiters.push({
                resolve(val) {
                  clearTimeout(timer)
                  res(val)
                },
              })
            })
          },
          close() {
            try {
              socket.end(encodeMaskedClientFrame(Buffer.alloc(0), 0x8))
            } catch {}
            try {
              socket.destroy()
            } catch {}
          },
        })
      } else {
        rxBuf = Buffer.concat([rxBuf, chunk])
        handleFrames()
      }
    })

    socket.on('error', (err) => {
      if (!handshakeDone) reject(err)
    })
  })
}

test('openAW Enterprise self-hosted server: private gate, real 2-client WebSocket broadcast, blobs, persistence & SQLite backup', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'openaw-ent-test-'))
  const restoreDir = mkdtempSync(path.join(os.tmpdir(), 'openaw-ent-restore-'))
  const backupFile = path.join(os.tmpdir(), `openaw-backup-${process.pid}-${Date.now()}.sqlite`)

  const ceoPat = 'oaw_pat_enterprise_ceo_token_999999'
  const engPat = 'oaw_pat_enterprise_eng_token_888888'
  const outsiderPat = 'oaw_pat_enterprise_outsider_777777'
  const sha = (s) => createHash('sha256').update(s).digest('hex')

  let srv1 = null
  let srv2 = null
  let srvZeroAuthy = null
  let srvRestored = null
  let ws1 = null
  let ws2 = null

  try {
    srv1 = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      orgName: 'Acme Sovereign Corp',
      privateInstance: true,
    })

    // 1. Allowlisted health, robots, enterprise status, and static login assets
    const hzRes = await fetch(`${srv1.baseUrl}/healthz`)
    assert.equal(hzRes.status, 200)
    const hz = await hzRes.json()
    assert.equal(hz.ok, true)
    assert.equal(hz.mode, 'enterprise_selfhost')
    assert.equal(hz.private_instance, true)
    assert.equal(hz.org_name, 'Acme Sovereign Corp')

    const robRes = await fetch(`${srv1.baseUrl}/robots.txt`)
    assert.equal(robRes.status, 200)
    assert.match(await robRes.text(), /Disallow:\s*\//)

    const statusRes = await fetch(`${srv1.baseUrl}/api/enterprise/status`)
    assert.equal(statusRes.status, 200)
    const statusJson = await statusRes.json()
    assert.equal(statusJson.ok, true)
    assert.equal(statusJson.mode, 'enterprise_selfhost')
    assert.equal(statusJson.private_instance, true)
    assert.equal(statusJson.org_name, 'Acme Sovereign Corp')
    assert.equal(typeof statusJson.integrations.zeroauthy, 'boolean')
    assert.equal(statusJson.SESSION_SECRET, undefined)

    const assetRes = await fetch(`${srv1.baseUrl}/constellation-bar.js`)
    assert.equal(assetRes.status, 200)

    // 2. Hard OPENAW_PRIVATE_INSTANCE=1 gate blocks anonymous HTML & API routes
    for (const blockedHtml of ['/', '/pro', '/nixmas', '/enterprise']) {
      const r = await fetch(`${srv1.baseUrl}${blockedHtml}`, { redirect: 'manual' })
      assert.equal(r.status, 401, `Anonymous ${blockedHtml} must be blocked on private instance`)
      const htmlText = await r.text()
      assert.ok(htmlText.includes('Acme Sovereign Corp'))
      assert.ok(htmlText.includes('/auth/zeroauthy/start'))
    }

    for (const blockedApi of ['/api/projects', '/api/projects/acme-hq/gtm/overview', '/.well-known/mcp.json']) {
      const r = await fetch(`${srv1.baseUrl}${blockedApi}`)
      assert.equal(r.status, 401, `Anonymous ${blockedApi} must return 401 on private instance`)
      const err = await r.json()
      assert.equal(err.error.code, 'private_instance_auth_required')
    }

    // 3. Seed corporate Space, chat channel, two members + outsider
    await srv1.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_ceo', 'ceo', 'Acme CEO')`).run()
    await srv1.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_eng', 'eng', 'Acme Engineer')`).run()
    await srv1.db.prepare(`INSERT INTO users (id, login, name) VALUES ('u_out', 'outsider', 'External User')`).run()
    await srv1.db.prepare(
      `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_ceo', 'u_ceo', 'ceo-pat', ?, 'read write', '2030-01-01T00:00:00.000Z')`
    ).bind(sha(ceoPat)).run()
    await srv1.db.prepare(
      `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_eng', 'u_eng', 'eng-pat', ?, 'read write', '2030-01-01T00:00:00.000Z')`
    ).bind(sha(engPat)).run()
    await srv1.db.prepare(
      `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_out', 'u_out', 'out-pat', ?, 'read write', '2030-01-01T00:00:00.000Z')`
    ).bind(sha(outsiderPat)).run()
    await srv1.db.prepare(
      `INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('p_hq', 'acme-hq', 'Acme Private HQ', 'private', 'invite')`
    ).run()
    await srv1.db.prepare(
      `INSERT INTO memberships (project_id, user_id, role) VALUES ('p_hq', 'u_ceo', 'owner')`
    ).run()
    await srv1.db.prepare(
      `INSERT INTO memberships (project_id, user_id, role) VALUES ('p_hq', 'u_eng', 'member')`
    ).run()
    await srv1.db.prepare(
      `INSERT INTO channels (id, project_id, key, name, type, topic) VALUES ('ch_hq_gen', 'p_hq', 'general', 'General', 'text', 'Acme HQ live chat')`
    ).run()

    // Authenticated Bearer PAT passes private gate for MCP discovery & GTM API
    const mcpRes = await fetch(`${srv1.baseUrl}/.well-known/mcp.json`, {
      headers: { authorization: `Bearer ${ceoPat}` },
    })
    assert.equal(mcpRes.status, 200)
    const mcp = await mcpRes.json()
    assert.ok(mcp.tools.some((t) => t.name === 'gtm_overview'))

    const createCo = await fetch(`${srv1.baseUrl}/api/projects/acme-hq/gtm/companies`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ceoPat}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Global Freight Inc',
        domain: 'globalfreight.io',
        arr_usd: 120000,
        stage: 'active',
      }),
    })
    assert.equal(createCo.status, 201)
    assert.equal((await createCo.json()).company.arr_usd, 120000)

    // 4. REAL two-client RFC 6455 WebSocket upgrade & live channel broadcast
    const anonWs = await connectRawWebSocket({ port: srv1.port, path: '/ws/channels/ch_hq_gen' })
    assert.equal(anonWs.status, 401, 'Anonymous WebSocket upgrade must be rejected with 401')

    const outsiderWs = await connectRawWebSocket({
      port: srv1.port,
      path: '/ws/channels/ch_hq_gen',
      headers: { Authorization: `Bearer ${outsiderPat}` },
    })
    assert.equal(outsiderWs.status, 404, 'Non-member WebSocket upgrade to private channel must fail closed with 404')

    ws1 = await connectRawWebSocket({
      port: srv1.port,
      path: '/ws/channels/ch_hq_gen',
      headers: { Authorization: `Bearer ${ceoPat}`, Origin: srv1.baseUrl },
    })
    assert.equal(ws1.status, 101)

    ws2 = await connectRawWebSocket({
      port: srv1.port,
      path: '/ws/channels/ch_hq_gen',
      headers: { Authorization: `Bearer ${engPat}`, Origin: srv1.baseUrl },
    })
    assert.equal(ws2.status, 101)

    // Verify ping -> pong keep-alive over RFC 6455 framing
    ws1.sendText('ping')
    assert.equal(await ws1.nextMessage(), 'pong')

    // Post a live chat message via HTTP API -> broadcasts to BOTH WebSocket clients via ROOMS
    const postMsgRes = await fetch(`${srv1.baseUrl}/api/channels/ch_hq_gen/messages`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ceoPat}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ body: 'Live sovereign broadcast to both clients!' }),
    })
    assert.equal(postMsgRes.status, 201)

    const [raw1, raw2] = await Promise.all([ws1.nextMessage(), ws2.nextMessage()])
    const ev1 = JSON.parse(raw1)
    const ev2 = JSON.parse(raw2)
    assert.equal(ev1.type, 'message.created')
    assert.equal(ev1.message.body, 'Live sovereign broadcast to both clients!')
    assert.equal(ev2.type, 'message.created')
    assert.equal(ev2.message.body, 'Live sovereign broadcast to both clients!')

    ws1.close()
    ws2.close()
    ws1 = null
    ws2 = null

    // 5. Local blob attachment endpoints (/api/enterprise/blobs -> $OPENAW_DATA_DIR/blobs/)
    const anonBlob = await fetch(`${srv1.baseUrl}/api/enterprise/blobs`)
    assert.equal(anonBlob.status, 401)

    const samplePayload = Buffer.from('Quarterly sovereign compliance report PDF payload', 'utf8')
    const uploadRes = await fetch(`${srv1.baseUrl}/api/enterprise/blobs`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ceoPat}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        filename: '../soc2-report.txt',
        content_type: 'text/plain; charset=utf-8',
        data_base64: samplePayload.toString('base64'),
      }),
    })
    assert.equal(uploadRes.status, 201)
    const uploaded = await uploadRes.json()
    assert.equal(uploaded.ok, true)
    assert.equal(uploaded.blob.filename, 'soc2-report.txt')
    assert.ok(existsSync(path.join(dataDir, 'blobs', uploaded.blob.id)))

    // BOLA/IDOR guard: outsider not sharing any Space gets 404 on GET/HEAD; engPat (same Space) can download but cannot list or delete
    const outGet = await fetch(`${srv1.baseUrl}${uploaded.blob.url}`, {
      headers: { authorization: `Bearer ${outsiderPat}` },
    })
    assert.equal(outGet.status, 404, 'Outsider sharing no Space with uploader must receive 404 fail-closed')

    const badEnc = await fetch(`${srv1.baseUrl}/api/enterprise/blobs/%E0%A4%A`, {
      headers: { authorization: `Bearer ${ceoPat}` },
    })
    assert.equal(badEnc.status, 400, 'Malformed percent-encoding in blob ID must return 400 (never 500 URIError)')

    const engList = await fetch(`${srv1.baseUrl}/api/enterprise/blobs`, {
      headers: { authorization: `Bearer ${engPat}` },
    })
    assert.equal(engList.status, 200)
    assert.equal((await engList.json()).blobs.length, 0, 'Non-uploader must not enumerate another user’s blobs')

    const ceoList = await fetch(`${srv1.baseUrl}/api/enterprise/blobs`, {
      headers: { authorization: `Bearer ${ceoPat}` },
    })
    assert.equal(ceoList.status, 200)
    assert.equal((await ceoList.json()).blobs.length, 1, 'Uploader must see their own uploaded blob')

    const engDel = await fetch(`${srv1.baseUrl}${uploaded.blob.url}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${engPat}` },
    })
    assert.equal(engDel.status, 403, 'Non-uploader must receive 403 when trying to delete another user’s blob')
    assert.equal((await engDel.json()).error.code, 'forbidden')
    assert.ok(existsSync(path.join(dataDir, 'blobs', uploaded.blob.id)))

    const dlRes = await fetch(`${srv1.baseUrl}${uploaded.blob.url}`, {
      headers: { authorization: `Bearer ${engPat}` },
    })
    assert.equal(dlRes.status, 200)
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff')
    assert.match(dlRes.headers.get('content-disposition') || '', /attachment;\s*filename="soc2-report\.txt"/)
    assert.equal(await dlRes.text(), samplePayload.toString('utf8'))

    // Oversized proxied POST body rejected with 413 too_large (>10 MiB)
    const oversizedRes = await fetch(`${srv1.baseUrl}/api/enterprise/inquiries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ceoPat}` },
      body: 'x'.repeat(10 * 1024 * 1024 + 64),
    })
    assert.equal(oversizedRes.status, 413, 'Proxied request body >10 MiB must return 413 too_large')
    assert.equal((await oversizedRes.json()).error.code, 'too_large')

    const delRes = await fetch(`${srv1.baseUrl}${uploaded.blob.url}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${ceoPat}` },
    })
    assert.equal(delRes.status, 200)
    assert.equal(existsSync(path.join(dataDir, 'blobs', uploaded.blob.id)), false)

    // 6. Safe live SQLite backup via CLI `--backup <file>` (VACUUM INTO)
    const cliOut = execFileSync(process.execPath, [SELFHOST_ENTRY, '--backup', backupFile], {
      env: { ...process.env, OPENAW_DATA_DIR: dataDir },
      encoding: 'utf8',
    })
    const backupMeta = JSON.parse(cliOut.trim())
    assert.equal(backupMeta.ok, true)
    assert.ok(backupMeta.bytes > 0)
    const header = readFileSync(backupFile).subarray(0, 16).toString('utf8')
    assert.equal(header, 'SQLite format 3\0')

    // 7. Restart against SAME dataDir AND boot from the backed-up SQLite copy to prove persistence + backup fidelity
    await srv1.close()
    srv1 = null

    srv2 = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      orgName: 'Acme Sovereign Corp',
      privateInstance: true,
    })
    const ovRes = await fetch(`${srv2.baseUrl}/api/projects/acme-hq/gtm/overview`, {
      headers: { authorization: `Bearer ${ceoPat}` },
    })
    assert.equal(ovRes.status, 200)
    const ov = await ovRes.json()
    assert.equal(ov.counts.companies, 1)
    assert.equal(ov.counts.total_arr_usd, 120000)

    copyFileSync(backupFile, path.join(restoreDir, 'openaw.sqlite'))
    srvRestored = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir: restoreDir,
      orgName: 'Acme Restored DR',
      privateInstance: true,
    })
    const drRes = await fetch(`${srvRestored.baseUrl}/api/projects/acme-hq/gtm/overview`, {
      headers: { authorization: `Bearer ${ceoPat}` },
    })
    assert.equal(drRes.status, 200)
    assert.equal((await drRes.json()).counts.total_arr_usd, 120000)

    // 8. When ZEROAUTHY_OIDC_ISSUER is set on private instance, anonymous HTML routes redirect 302 -> /auth/zeroauthy/start
    srvZeroAuthy = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      orgName: 'Acme SSO Corp',
      privateInstance: true,
      zeroAuthyIssuer: 'https://zeroauthy.acme.internal',
    })
    const ssoRedir = await fetch(`${srvZeroAuthy.baseUrl}/pro`, { redirect: 'manual' })
    assert.equal(ssoRedir.status, 302)
    assert.equal(ssoRedir.headers.get('location'), '/auth/zeroauthy/start')
  } finally {
    if (ws1) ws1.close()
    if (ws2) ws2.close()
    if (srv1) await srv1.close()
    if (srv2) await srv2.close()
    if (srvZeroAuthy) await srvZeroAuthy.close()
    if (srvRestored) await srvRestored.close()
    rmSync(dataDir, { recursive: true, force: true })
    rmSync(restoreDir, { recursive: true, force: true })
    rmSync(backupFile, { force: true })
  }
})

test('Public POST /api/enterprise/inquiries validation, D1 persistence, audit_log & GET /api/enterprise/status', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'openaw-ent-inq-'))
  let srv = null
  try {
    srv = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      orgName: 'openAW Cloud',
      privateInstance: false,
      salescompelUrl: 'https://crm.acme.internal',
    })

    const stRes = await fetch(`${srv.baseUrl}/api/enterprise/status`)
    assert.equal(stRes.status, 200)
    const st = await stRes.json()
    assert.equal(st.ok, true)
    assert.equal(st.private_instance, false)
    assert.equal(st.org_name, 'openAW Cloud')
    assert.equal(st.integrations.salescompel, true)
    assert.equal(st.integrations.zeroauthy, false)

    // Invalid payload rejected with 400
    const badRes = await fetch(`${srv.baseUrl}/api/enterprise/inquiries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ company: 'Acme', email: 'not-an-email', team_size: '50', products: [] }),
    })
    assert.equal(badRes.status, 400)

    // Valid inquiry persisted to D1 enterprise_inquiries + audit_log
    const okRes = await fetch(`${srv.baseUrl}/api/enterprise/inquiries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        company: 'Northstar Logistics',
        email: 'cto@northstar.example',
        team_size: '51-250',
        products: ['openaw', 'zeroauthy', 'salescompel', 'gidora'],
        deployment_mode: 'vpc',
        notes: 'Migrating off Slack, Confluence, and Salesforce to sovereign VPC.',
      }),
    })
    assert.equal(okRes.status, 201)
    const created = await okRes.json()
    assert.equal(created.ok, true)
    assert.match(created.inquiry_id, /^ei_/)
    assert.equal(created.status, 'received')

    const row = await srv.db
      .prepare(`SELECT * FROM enterprise_inquiries WHERE id = ?`)
      .bind(created.inquiry_id)
      .first()
    assert.equal(row.company, 'Northstar Logistics')
    assert.equal(row.email, 'cto@northstar.example')
    assert.equal(row.team_size, '51-250')
    assert.equal(row.deployment_mode, 'vpc')
    assert.deepEqual(JSON.parse(row.products_json), ['openaw', 'zeroauthy', 'salescompel', 'gidora'])

    const aud = await srv.db
      .prepare(`SELECT action, target, detail FROM audit_log WHERE action = 'enterprise.inquiry.received' AND target = ?`)
      .bind(created.inquiry_id)
      .first()
    assert.ok(aud, 'enterprise inquiry must be recorded in audit_log')
    assert.equal(aud.target, created.inquiry_id)
    assert.equal(JSON.parse(aud.detail).company, 'Northstar Logistics')
  } finally {
    if (srv) await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('Self-hosted runtime forwards enterprise env vars, respects X-Forwarded-Proto, and packaging templates stay Day-1 clean', async () => {
  const root = path.resolve(__dirname, '..')
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'openaw-ent-contract-'))
  let srv = null
  try {
    srv = await startSelfHostServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      privateInstance: false,
      siteAdminLogins: 'opsadmin',
      signxWebhookSecret: 'test-signx-secret',
      gidoraWebhookSecret: 'test-gidora-secret',
      aitherModelLane: 'aitherzeal-35b',
      aitherNexusUrl: 'http://aitheros-nexus:8014',
      aitherAutoOntologyUrl: 'http://auto-ontology:3400',
      exaApiKey: 'test-exa-key-1234',
    })
    assert.equal(srv.env.SITE_ADMIN_LOGINS, 'opsadmin')
    assert.equal(srv.env.SIGNX_WEBHOOK_SECRET, 'test-signx-secret')
    assert.equal(srv.env.GIDORA_WEBHOOK_SECRET, 'test-gidora-secret')
    assert.equal(srv.env.AITHER_MODEL_LANE, 'aitherzeal-35b')
    assert.equal(srv.env.AITHER_NEXUS_URL, 'http://aitheros-nexus:8014')
    assert.equal(srv.env.AITHER_AUTO_ONTOLOGY_URL, 'http://auto-ontology:3400')
    assert.equal(srv.env.EXA_API_KEY, 'test-exa-key-1234')

    // Behind Caddy reverse proxy with X-Forwarded-Proto: https
    const fwdRes = await fetch(`${srv.baseUrl}/api/enterprise/status`, {
      headers: { 'x-forwarded-proto': 'https', host: 'hub.enterprise.localhost' },
    })
    assert.equal(fwdRes.status, 200)
    assert.equal((await fwdRes.json()).ok, true)

    // Packaging & onboarding contracts
    const dockerfile = readFileSync(path.join(root, 'Dockerfile.enterprise'), 'utf8')
    assert.ok(dockerfile.includes('package-lock.json'), 'Dockerfile.enterprise must copy package-lock.json')
    assert.ok(dockerfile.includes('npm ci --omit=dev'), 'Dockerfile.enterprise must install production npm deps (exa-js)')
    assert.ok(dockerfile.includes('USER openaw'), 'Dockerfile.enterprise must drop root privileges')

    const envExample = readFileSync(path.join(root, '.env.enterprise.example'), 'utf8')
    assert.ok(envExample.includes('/auth/zeroauthy/callback'), '.env.enterprise.example must document canonical /auth/zeroauthy/callback')
    assert.equal(envExample.includes('/auth/oidc/callback'), false, '.env.enterprise.example must not document broken /auth/oidc/callback')
    assert.ok(envExample.includes('SITE_ADMIN_LOGINS='), '.env.enterprise.example must document SITE_ADMIN_LOGINS')

    const compose = readFileSync(path.join(root, 'docker-compose.enterprise.yml'), 'utf8')
    assert.equal(compose.includes('@postgres:5432/postgres?sslmode=disable'), false, 'company-brain services must honor POSTGRES_HOST/PORT/SSLMODE for external Postgres')
    assert.ok(compose.includes('SITE_ADMIN_LOGINS:'), 'docker-compose.enterprise.yml must forward SITE_ADMIN_LOGINS')

    const caddy = readFileSync(path.join(root, 'Caddyfile.enterprise'), 'utf8')
    assert.ok(caddy.includes('flush_interval -1'), 'Caddyfile.enterprise must disable buffering for SSE streams')

    const gitignore = readFileSync(path.join(root, '.gitignore'), 'utf8')
    for (const pat of ['wrangler.toml', '.dev.vars', '.env.enterprise', '*.sqlite']) {
      assert.ok(gitignore.includes(pat), `.gitignore must exclude ${pat}`)
    }

    // Zero retired local model references in user-facing runtime & catalog files
    for (const rel of [
      'src/workspace-business.js',
      'src/workspace-chat-service.js',
      'public/core.html',
      'public/workspace-3pane.js',
      'public/data/shop-catalog.json',
      'public/data/bricks-catalog.json',
    ]) {
      const content = readFileSync(path.join(root, rel), 'utf8')
      assert.equal(/deepseek-v4-flash|aitherapex-284b|AitherApex 284B|AitherApex-284B|AitherZeal 35B v2\.2/i.test(content), false, `${rel} must not advertise retired local models`)
    }
  } finally {
    if (srv) await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

