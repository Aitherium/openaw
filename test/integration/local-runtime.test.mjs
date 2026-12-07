// Integration tests for OAW-M1: migrations, Node 22 local adapters, live server, OIDC, WS, offline guard
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createLocalAssets } from "../../src/local/assets.js";
import { decryptSecret, encryptSecret, loadOrCreateLocalSecrets } from "../../src/local/crypto-secrets.js";
import { openSqliteD1, runMigrations } from "../../src/local/d1-sqlite.js";
import { createLocalRateLimiters } from "../../src/local/rate-limit.js";
import { createLocalRooms } from "../../src/local/rooms-do.js";
import { startLocalServer } from "../../src/local/server.js";
import { ensureAitherOneTables } from "../../src/workspace-aitherone.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS_DIR = path.join(REPO_ROOT, "migrations");
const PUBLIC_DIR = path.join(REPO_ROOT, "public");

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sendMaskedWsFrame(socket, text) {
  const payload = Buffer.from(text, "utf8");
  const mask = crypto.randomBytes(4);
  const hdr = Buffer.allocUnsafe(2 + 4);
  hdr[0] = 0x81;
  hdr[1] = 0x80 | payload.length;
  mask.copy(hdr, 2);
  const masked = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
  socket.write(Buffer.concat([hdr, masked]));
}

function sendMaskedWsRawFrame(socket, { fin = true, opcode = 0x1, payload }) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload || "");
  const mask = crypto.randomBytes(4);
  let hdr;
  if (data.length < 126) {
    hdr = Buffer.allocUnsafe(2 + 4);
    hdr[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
    hdr[1] = 0x80 | data.length;
    mask.copy(hdr, 2);
  } else {
    hdr = Buffer.allocUnsafe(4 + 4);
    hdr[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
    hdr[1] = 0x80 | 126;
    hdr.writeUInt16BE(data.length, 2);
    mask.copy(hdr, 4);
  }
  const masked = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i % 4];
  socket.write(Buffer.concat([hdr, masked]));
}

function decodeServerWsFrames(buf) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    let len = buf[offset + 1] & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos);
      pos += 2;
    }
    if (pos + len > buf.length) break;
    const raw = buf.subarray(pos, pos + len);
    frames.push({
      opcode,
      raw,
      closeCode: opcode === 0x8 && raw.length >= 2 ? raw.readUInt16BE(0) : null,
      text: raw.toString("utf8")
    });
    offset = pos + len;
  }
  return { frames, rest: buf.subarray(offset) };
}

test("migrations 001..004 run cleanly with WAL + foreign_keys=ON, are idempotent, and support cascade + COLLATE NOCASE", async () => {
  const tmp = makeTmpDir("openaw-mig-");
  const dbPath = path.join(tmp, "test.sqlite");
  const db = openSqliteD1(dbPath);
  try {
    const first = await runMigrations(db, MIGRATIONS_DIR);
    assert.deepEqual(first, [
      "001_core.sql",
      "002_workspaces.sql",
      "003_social.sql",
      "004_unified_pillars.sql"
    ]);
    const second = await runMigrations(db, MIGRATIONS_DIR);
    assert.deepEqual(second, []);

    const journal = await db.prepare("PRAGMA journal_mode").first();
    assert.equal(journal.journal_mode, "wal");
    const fk = await db.prepare("PRAGMA foreign_keys").first();
    assert.equal(fk.foreign_keys, 1);

    // Check expected core + workspace + social + unified-pillar tables exist
    const tbls = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map((r) => r.name);
    for (const expected of [
      "users", "sessions", "api_tokens", "projects", "memberships", "channels", "threads", "messages",
      "contribution_cards", "webhook_deliveries", "workspace_docs", "workspace_tasks", "aitherone_notebooks",
      "feed_posts", "opportunities", "friend_requests", "friendships", "connections", "feed_post_comments",
      "feed_post_reactions", "thread_votes", "user_spaces", "space_guestbook", "media_assets"
    ]) {
      assert.ok(tbls.includes(expected), `Missing table: ${expected}`);
    }

    // COLLATE NOCASE + generated login_lower
    await db.prepare("INSERT INTO users (id, login, email, name) VALUES (?,?,?,?)")
      .bind("u1", "Alice", "Alice@Example.ORG", "Alice").run();
    const u1 = await db.prepare("SELECT login, login_lower FROM users WHERE login = ?").bind("alice").first();
    assert.equal(u1.login, "Alice");
    assert.equal(u1.login_lower, "alice");
    await assert.rejects(
      () => db.prepare("INSERT INTO users (id, login, email) VALUES (?,?,?)").bind("u2", "ALICE", "b@e.org").run(),
      /UNIQUE constraint failed/
    );

    // AitherOne starter seed succeeds under PRAGMA foreign_keys = ON
    await ensureAitherOneTables({ DB: db });
    const nbs = await db.prepare("SELECT COUNT(*) AS n FROM aitherone_notebooks").first();
    assert.ok(nbs.n >= 1);

    // Cascade delete on projects(id) with foreign_keys = ON
    await db.prepare("INSERT INTO projects (id, slug, name) VALUES ('p1', 'proj-one', 'Proj One')").run();
    await db.prepare("INSERT INTO contribution_cards (id, project_id, user_id, skills) VALUES ('c1', 'p1', 'u1', 'rust')").run();
    await db.prepare("INSERT INTO workspace_docs (id, project_id, slug, title, created_by, updated_by, created_at, updated_at) VALUES ('d1', 'p1', 'intro', 'Intro', 'Alice', 'Alice', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')").run();
    await db.prepare("DELETE FROM projects WHERE id = 'p1'").run();
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM contribution_cards WHERE project_id = 'p1'").first()).n, 0);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM workspace_docs WHERE project_id = 'p1'").first()).n, 0);
  } finally {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Node 22 local adapters: rate-limit, assets, rooms-do, and crypto-secrets", async () => {
  const tmp = makeTmpDir("openaw-adapters-");
  try {
    // crypto-secrets
    const { secretsPath, secrets } = loadOrCreateLocalSecrets(tmp);
    assert.equal(fs.statSync(tmp).mode & 0o777, 0o700);
    assert.equal(fs.statSync(secretsPath).mode & 0o777, 0o600);
    assert.ok(secrets.SESSION_SECRET.length >= 32);
    const enc = encryptSecret("ghp_super_secret_token_123", secrets.TOKEN_ENCRYPTION_KEY);
    assert.ok(!enc.includes("ghp_super_secret_token_123"));
    assert.equal(decryptSecret(enc, secrets.TOKEN_ENCRYPTION_KEY), "ghp_super_secret_token_123");
    assert.throws(() => decryptSecret(enc, "wrong-master-key-123456"), /Unsupported|unable to authenticate/i);

    // rate-limit
    const limiters = createLocalRateLimiters({ RL_AUTH: { limit: 2, periodSec: 60 } });
    assert.equal((await limiters.RL_AUTH.limit({ key: "k1" })).success, true);
    assert.equal((await limiters.RL_AUTH.limit({ key: "k1" })).success, true);
    assert.equal((await limiters.RL_AUTH.limit({ key: "k1" })).success, false);

    // assets
    const assets = createLocalAssets(PUBLIC_DIR);
    const rootRes = await assets.fetch(new Request("http://127.0.0.1:8787/"));
    assert.equal(rootRes.status, 200);
    assert.equal(rootRes.headers.has("content-security-policy"), false);
    assert.equal(rootRes.headers.has("strict-transport-security"), false);
    const oneRes = await assets.fetch(new Request("http://127.0.0.1:8787/one"));
    assert.equal(oneRes.status, 200);
    const hdrRes = await assets.fetch(new Request("http://127.0.0.1:8787/_headers"));
    assert.equal(hdrRes.status, 404);

    // rooms-do descriptor (no Node 22 status=101 RangeError)
    const rooms = createLocalRooms();
    const stub = rooms.get(rooms.idFromName("ch_1"));
    const wsRes = await stub.fetch(new Request("http://127.0.0.1/ws/channels/ch_1", { headers: { upgrade: "websocket" } }));
    assert.equal(wsRes.status, 101);
    assert.equal(typeof wsRes.webSocket.accept, "function");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("live local server + real aither-sidecar: local auth, OIDC S256 PKCE, WS ping/pong + broadcast, and zero-egress", async () => {
  const tmp = makeTmpDir("openaw-live-");
  const inst = await startLocalServer({ port: 0, sidecarPort: 0, dataDir: tmp });
  try {
    // 1. /api/config + strict offline HTTP headers (no HSTS, no upgrade-insecure-requests, no ; Secure)
    const cfgRes = await fetch(`${inst.origin}/api/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    assert.equal(cfg.local_auth, true);
    assert.equal(cfg.self_hosted, true);

    const idxRes = await fetch(`${inst.origin}/`);
    assert.equal(idxRes.status, 200);
    assert.equal(idxRes.headers.get("strict-transport-security"), null);
    const csp = idxRes.headers.get("content-security-policy") || "";
    assert.ok(!csp.includes("upgrade-insecure-requests"));
    assert.ok(!csp.includes("challenges.cloudflare.com"));
    assert.ok(csp.includes(`form-action 'self' ${inst.sidecarUrl}`));

    // 2. Local registration -> oaw_s cookie -> /api/me -> logout -> login
    const regRes = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: {
        origin: inst.origin,
        "x-openaw-csrf": "1",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        login: "LiveUser1",
        email: "LiveUser1@example.org",
        password: "SovereignPassword#2026",
        display_name: "Live User",
        age18: true,
        terms: true
      })
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.ok, true);
    assert.equal(regBody.user.login, "LiveUser1");
    assert.equal(regBody.user.provider, "local");
    const regCookieHdr = regRes.headers.get("set-cookie") || "";
    assert.match(regCookieHdr, /^oaw_s=/);
    assert.ok(!/;\s*Secure\b/i.test(regCookieHdr));
    const oawCookie = regCookieHdr.split(";")[0];

    const meRes = await fetch(`${inst.origin}/api/me`, { headers: { cookie: oawCookie } });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.user.login, "LiveUser1");

    const logoutRes = await fetch(`${inst.origin}/auth/logout`, {
      method: "POST",
      headers: { origin: inst.origin, cookie: oawCookie },
      redirect: "manual"
    });
    assert.equal(logoutRes.status, 303);

    const meAfterLogout = await fetch(`${inst.origin}/api/me`, { headers: { cookie: oawCookie } });
    assert.equal((await meAfterLogout.json()).user, null);

    const loginRes = await fetch(`${inst.origin}/auth/local/login`, {
      method: "POST",
      headers: {
        origin: inst.origin,
        "x-openaw-csrf": "1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ login: "liveuser1", password: "SovereignPassword#2026" })
    });
    assert.equal(loginRes.status, 200);
    const loginCookie = (loginRes.headers.get("set-cookie") || "").split(";")[0];
    assert.match(loginCookie, /^oaw_s=/);

    // 3. Full OIDC S256 PKCE flow through openaw -> aither-sidecar -> openaw callback
    const startRes = await fetch(`${inst.origin}/auth/aitherium/start`, {
      method: "POST",
      headers: {
        origin: inst.origin,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: "age18=yes&terms=yes",
      redirect: "manual"
    });
    assert.equal(startRes.status, 303);
    const authzUrl = startRes.headers.get("location");
    const stateCookie = (startRes.headers.get("set-cookie") || "").split(";")[0];
    assert.match(stateCookie, /^oaw_oauth=/);
    assert.ok(authzUrl.startsWith(`${inst.sidecarUrl}/oidc/authorize?`));

    const authzGet = await fetch(authzUrl);
    assert.equal(authzGet.status, 200);
    const authzHtml = await authzGet.text();
    const csrfCookie = (authzGet.headers.get("set-cookie") || "").split(";")[0];
    const csrfMatch = authzHtml.match(/name="csrf_token" value="([^"]+)"/);
    assert.ok(csrfMatch);

    const qParams = new URL(authzUrl).searchParams;
    const authzPost = await fetch(`${inst.sidecarUrl}/oidc/authorize`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: csrfCookie
      },
      body: new URLSearchParams({
        action: "login",
        username: "LiveUser1",
        password: "SovereignPassword#2026",
        response_type: "code",
        client_id: qParams.get("client_id"),
        redirect_uri: qParams.get("redirect_uri"),
        scope: qParams.get("scope"),
        state: qParams.get("state"),
        code_challenge: qParams.get("code_challenge"),
        code_challenge_method: "S256",
        csrf_token: csrfMatch[1]
      }).toString(),
      redirect: "manual"
    });
    assert.equal(authzPost.status, 303);
    const callbackUrl = authzPost.headers.get("location");
    assert.ok(callbackUrl.startsWith(`${inst.origin}/auth/aitherium/callback?`));

    const cbRes = await fetch(callbackUrl, {
      headers: { cookie: stateCookie },
      redirect: "manual"
    });
    assert.equal(cbRes.status, 303);
    const oidcCookies = cbRes.headers.getSetCookie();
    const oidcSession = oidcCookies.find((c) => c.startsWith("oaw_s=") && !c.startsWith("oaw_s=;"));
    assert.ok(oidcSession);
    const oidcMe = await fetch(`${inst.origin}/api/me`, { headers: { cookie: oidcSession.split(";")[0] } });
    const oidcMeBody = await oidcMe.json();
    assert.equal(oidcMeBody.user.login, "LiveUser1");

    // 3b. Fresh OIDC signup via sidecar register -> creates new Aionyn user (provider: "aionyn")
    const startRes2 = await fetch(`${inst.origin}/auth/aitherium/start`, {
      method: "POST",
      headers: {
        origin: inst.origin,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: "age18=yes&terms=yes&screen_hint=signup",
      redirect: "manual"
    });
    assert.equal(startRes2.status, 303);
    const authzUrl2 = startRes2.headers.get("location");
    const stateCookie2 = (startRes2.headers.get("set-cookie") || "").split(";")[0];
    const authzGet2 = await fetch(authzUrl2);
    const authzHtml2 = await authzGet2.text();
    const csrfCookie2 = (authzGet2.headers.get("set-cookie") || "").split(";")[0];
    const csrfMatch2 = authzHtml2.match(/name="csrf_token" value="([^"]+)"/);
    const qParams2 = new URL(authzUrl2).searchParams;
    const authzPost2 = await fetch(`${inst.sidecarUrl}/oidc/authorize`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: csrfCookie2 },
      body: new URLSearchParams({
        action: "register",
        username: "OidcFreshUser",
        email: "oidcfresh@example.org",
        display_name: "OIDC Fresh",
        password: "SovereignPassword#2026",
        response_type: "code",
        client_id: qParams2.get("client_id"),
        redirect_uri: qParams2.get("redirect_uri"),
        scope: qParams2.get("scope"),
        state: qParams2.get("state"),
        code_challenge: qParams2.get("code_challenge"),
        code_challenge_method: "S256",
        csrf_token: csrfMatch2[1]
      }).toString(),
      redirect: "manual"
    });
    assert.equal(authzPost2.status, 303);
    const cbRes2 = await fetch(authzPost2.headers.get("location"), {
      headers: { cookie: stateCookie2 },
      redirect: "manual"
    });
    assert.equal(cbRes2.status, 303);
    const oidcSession2 = cbRes2.headers.getSetCookie().find((c) => c.startsWith("oaw_s=") && !c.startsWith("oaw_s=;"));
    const oidcMe2 = await (await fetch(`${inst.origin}/api/me`, { headers: { cookie: oidcSession2.split(";")[0] } })).json();
    assert.equal(oidcMe2.user.provider, "aionyn");
    assert.equal(oidcMe2.user.login, "oidcfreshuser");

    // 4. RFC 6455 WebSocket upgrade + ping/pong + room broadcast
    await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: inst.host, port: inst.port }, () => {
        const wsKey = crypto.randomBytes(16).toString("base64");
        sock.write(
          `GET /ws/channels/ch_hub_general HTTP/1.1\r\n` +
            `Host: ${inst.host}:${inst.port}\r\n` +
            `Origin: ${inst.origin}\r\n` +
            `Upgrade: websocket\r\n` +
            `Connection: Upgrade\r\n` +
            `Sec-WebSocket-Key: ${wsKey}\r\n` +
            `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      let handshakeDone = false;
      let rx = Buffer.alloc(0);
      const received = [];
      sock.on("data", async (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        if (!handshakeDone) {
          const endIdx = rx.indexOf("\r\n\r\n");
          if (endIdx === -1) return;
          const headStr = rx.subarray(0, endIdx).toString("utf8");
          assert.match(headStr, /^HTTP\/1\.1 101 Switching Protocols/);
          handshakeDone = true;
          rx = rx.subarray(endIdx + 4);
          sendMaskedWsFrame(sock, "ping");
        }
        if (handshakeDone && rx.length > 0) {
          const parsed = decodeServerWsFrames(rx);
          rx = parsed.rest;
          for (const f of parsed.frames) {
            if (f.opcode === 0x1) received.push(f.text);
          }
          if (received.includes("pong") && !received.some((m) => m.includes("hello-ws"))) {
            const roomStub = inst.env.ROOMS.get(inst.env.ROOMS.idFromName("ch_hub_general"));
            await roomStub.fetch("https://room/broadcast", { method: "POST", body: JSON.stringify({ type: "hello-ws" }) });
          }
          if (received.includes("pong") && received.some((m) => m.includes("hello-ws"))) {
            sock.destroy();
            resolve();
          }
        }
      });
      sock.on("error", reject);
      setTimeout(() => {
        sock.destroy();
        reject(new Error(`WS timeout, received=${JSON.stringify(received)}`));
      }, 5000);
    });

    // 5. SELF_HOSTED_OFFLINE=1 zero-egress enforcement & graceful local fallbacks
    const healthRes = await fetch(`${inst.origin}/api/universe/health`);
    assert.equal((await healthRes.json()).reason, "offline_self_hosted");
    const discRes = await fetch(`${inst.origin}/api/discord-widget`);
    assert.equal((await discRes.json()).offline, true);
    const buildRes = await fetch(`${inst.origin}/api/app-build`, {
      method: "POST",
      headers: {
        origin: inst.origin,
        cookie: loginCookie,
        "x-openaw-csrf": "1",
        "content-type": "application/json"
      },
      body: JSON.stringify({ prompt: "Make a pomodoro timer", kind: "app" })
    });
    assert.equal(buildRes.status, 200);
    assert.equal((await buildRes.json()).ok, true);

    await assert.rejects(
      () => fetch("https://api.aitherium.com/health"),
      /SELF_HOSTED_OFFLINE: blocked outbound fetch/
    );
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("ChannelRoom WebSocket closes with 1009 when fragmented continuation frames exceed MAX_INBOUND_FRAME_BYTES", async () => {
  const tmp = makeTmpDir("openaw-ws-frag-");
  const inst = await startLocalServer({ port: 0, skipSidecar: true, dataDir: tmp });
  try {
    const closeCode = await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: inst.host, port: inst.port }, () => {
        const wsKey = crypto.randomBytes(16).toString("base64");
        sock.write(
          `GET /ws/channels/ch_hub_general HTTP/1.1\r\n` +
            `Host: ${inst.host}:${inst.port}\r\n` +
            `Origin: ${inst.origin}\r\n` +
            `Upgrade: websocket\r\n` +
            `Connection: Upgrade\r\n` +
            `Sec-WebSocket-Key: ${wsKey}\r\n` +
            `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      let handshakeDone = false;
      let rx = Buffer.alloc(0);
      sock.on("data", (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        if (!handshakeDone) {
          const endIdx = rx.indexOf("\r\n\r\n");
          if (endIdx === -1) return;
          handshakeDone = true;
          rx = rx.subarray(endIdx + 4);
          // 40 KB + 30 KB continuation = 70 KB > 64 KB MAX_INBOUND_FRAME_BYTES
          sendMaskedWsRawFrame(sock, { fin: false, opcode: 0x1, payload: Buffer.alloc(40 * 1024, 0x61) });
          sendMaskedWsRawFrame(sock, { fin: false, opcode: 0x0, payload: Buffer.alloc(30 * 1024, 0x62) });
        }
        if (handshakeDone && rx.length > 0) {
          const parsed = decodeServerWsFrames(rx);
          rx = parsed.rest;
          const closeFrame = parsed.frames.find((f) => f.opcode === 0x8);
          if (closeFrame) {
            sock.destroy();
            resolve(closeFrame.closeCode);
          }
        }
      });
      sock.on("error", reject);
      setTimeout(() => {
        sock.destroy();
        reject(new Error("Timed out waiting for WebSocket 1009 close frame"));
      }, 5000);
    });
    assert.equal(closeCode, 1009);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("GAP-09: startLocalServer rejects and cleans up when sidecarPort is occupied by a foreign /health responder", async () => {
  const tmp = makeTmpDir("openaw-sidecar-collision-");
  const mockHealth = http.createServer((req, res) => {
    res.statusCode = 200;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ status: "ok" }));
  });
  await new Promise((resolve) => mockHealth.listen(0, "127.0.0.1", resolve));
  const occupiedPort = mockHealth.address().port;

  try {
    await assert.rejects(
      () => startLocalServer({ port: 0, sidecarPort: occupiedPort, dataDir: tmp, sidecarTimeoutMs: 5000 }),
      /exited prematurely|Timed out waiting for aither-sidecar|nonce mismatch/i
    );
  } finally {
    await new Promise((resolve) => mockHealth.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
