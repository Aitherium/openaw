// Security regression tests for OAW-M1: traversal, auth validation, lockout, reserved accounts, sidecar IPC, WS origin
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createLocalAssets } from "../../src/local/assets.js";
import { openSqliteD1, runMigrations } from "../../src/local/d1-sqlite.js";
import { startLocalServer, toWebRequest } from "../../src/local/server.js";
import worker, { upsertAitheriumUser } from "../../src/worker.js";
import { DatabaseSync } from "node:sqlite";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC_DIR = path.join(REPO_ROOT, "public");

test("local assets adapter rejects path traversal, encoded traversal, null bytes, and /_headers", async () => {
  const assets = createLocalAssets(PUBLIC_DIR);
  for (const p of [
    "/../package.json",
    "/%2e%2e/package.json",
    "/%2e%2e/%2e%2e/etc/passwd",
    "/app.js%00.png",
    "/_headers",
    "/%ZZ"
  ]) {
    const res = await assets.fetch(new Request(`http://127.0.0.1:8787${p}`));
    assert.ok([400, 403, 404].includes(res.status), `Expected 400/403/404 for ${p}, got ${res.status}`);
  }
});

test("live local auth & sidecar IPC security boundaries", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-sec-"));
  const prevSiteAdmins = process.env.SITE_ADMIN_LOGINS;
  process.env.SITE_ADMIN_LOGINS = "opsadmin, SecLead";
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 } }
  });
  try {
    // 1. Unauthenticated sidecar /internal/* fails closed
    const unauthSidecar = await fetch(`${inst.sidecarUrl}/internal/aither/status`);
    assert.equal(unauthSidecar.status, 401);
    const badSecretSidecar = await fetch(`${inst.sidecarUrl}/internal/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-aither-sidecar-secret": "forged-secret"
      },
      body: JSON.stringify({ username: "eve", email: "eve@example.org", password: "SovereignPassword#2026" })
    });
    assert.equal(badSecretSidecar.status, 401);

    // 2. CSRF & cross-origin checks on /auth/local/register
    const noCsrf = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: inst.origin, "content-type": "application/json" },
      body: JSON.stringify({
        login: "bobuser", email: "bob@example.org", password: "SovereignPassword#2026", age18: true, terms: true
      })
    });
    assert.equal(noCsrf.status, 403);

    const crossOrig = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: "https://evil.example", "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({
        login: "bobuser", email: "bob@example.org", password: "SovereignPassword#2026", age18: true, terms: true
      })
    });
    assert.equal(crossOrig.status, 403);

    // 3. Password & attestation validation
    const shortPw = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({
        login: "bobuser", email: "bob@example.org", password: "short", age18: true, terms: true
      })
    });
    assert.equal(shortPw.status, 400);

    const longBytesPw = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({
        login: "bobuser", email: "bob@example.org", password: "😀".repeat(20), age18: true, terms: true
      })
    });
    assert.equal(longBytesPw.status, 400);

    const noAge = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({
        login: "bobuser", email: "bob@example.org", password: "SovereignPassword#2026", age18: false, terms: true
      })
    });
    assert.equal(noAge.status, 400);

    // 4. Register legitimate user & test case-insensitive collision + lockout + banned check
    const okReg = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({
        login: "BobSec", email: "BobSec@example.org", password: "SovereignPassword#2026", age18: true, terms: true
      })
    });
    assert.equal(okReg.status, 201);

    const dupCase = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({
        login: "bobsec", email: "other@example.org", password: "SovereignPassword#2026", age18: true, terms: true
      })
    });
    assert.equal(dupCase.status, 409);

    // Reserved & site-admin accounts rejected on registration (400) and blocked on login (403)
    for (const badReg of ["wizzense", "WIZZENSE", "david", "demo", "OpsAdmin", "seclead"]) {
      const rReg = await fetch(`${inst.origin}/auth/local/register`, {
        method: "POST",
        headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
        body: JSON.stringify({
          login: badReg,
          email: `${badReg.toLowerCase()}@example.org`,
          password: "SovereignPassword#2026",
          age18: true,
          terms: true
        })
      });
      assert.equal(rReg.status, 400, `Expected 400 registering reserved/admin login '${badReg}', got ${rReg.status}`);
    }

    // Locked reserved accounts rejected on login (403)
    for (const reserved of ["demo", "david", "wizzense", "WIZZENSE", "root", "admin"]) {
      const r = await fetch(`${inst.origin}/auth/local/login`, {
        method: "POST",
        headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
        body: JSON.stringify({ login: reserved, password: "SovereignPassword#2026" })
      });
      assert.equal(r.status, 403, `Expected 403 logging in as '${reserved}', got ${r.status}`);
    }

    // Verify localRegister + localLogin do not create orphaned sidecar sessions
    const okLogin = await fetch(`${inst.origin}/auth/local/login`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({ login: "BobSec", password: "SovereignPassword#2026" })
    });
    assert.equal(okLogin.status, 200);

    const sidecarStatus = await (await fetch(`${inst.sidecarUrl}/internal/aither/status`, {
      headers: { "x-aither-sidecar-secret": inst.secrets.AITHER_SIDECAR_INTERNAL_SECRET }
    })).json();
    assert.equal(sidecarStatus.directory.active_sessions, 0);

    const sidecarDb = new DatabaseSync(path.join(tmp, "aither-sidecar", "sidecar.db"), { readOnly: true });
    try {
      const sessRow = sidecarDb.prepare("SELECT COUNT(*) AS n FROM sessions").get();
      assert.equal(Number(sessRow.n), 0);
    } finally {
      sidecarDb.close();
    }

    // 5 bad attempts -> 423 locked
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${inst.origin}/auth/local/login`, {
        method: "POST",
        headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
        body: JSON.stringify({ login: "BobSec", password: "WrongPassword#2026" })
      });
      assert.equal(r.status, 401);
    }
    const lockedRes = await fetch(`${inst.origin}/auth/local/login`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({ login: "BobSec", password: "SovereignPassword#2026" })
    });
    assert.equal(lockedRes.status, 423);

    // Banned D1 user rejected BEFORE calling sidecar (zero sidecar lockout/audit increments)
    const banUserRes = await fetch(`${inst.origin}/auth/local/register`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({
        login: "CharlieBan", email: "charlie@example.org", password: "SovereignPassword#2026", age18: true, terms: true
      })
    });
    assert.equal(banUserRes.status, 201);
    await inst.db.prepare("UPDATE users SET banned_at = '2026-01-01T00:00:00Z' WHERE LOWER(login) = 'charlieban'").run();

    const sidecarDbBefore = new DatabaseSync(path.join(tmp, "aither-sidecar", "sidecar.db"), { readOnly: true });
    const dirDbBefore = new DatabaseSync(path.join(tmp, "aither-sidecar", "directory.db"), { readOnly: true });
    const auditBefore = Number(sidecarDbBefore.prepare("SELECT COUNT(*) AS n FROM audit_log").get().n);
    const attemptsBefore = Number(dirDbBefore.prepare("SELECT COUNT(*) AS n FROM auth_login_attempts WHERE username = 'charlieban'").get().n);
    sidecarDbBefore.close();
    dirDbBefore.close();

    for (let i = 0; i < 6; i++) {
      const bannedLogin = await fetch(`${inst.origin}/auth/local/login`, {
        method: "POST",
        headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
        body: JSON.stringify({ login: "CharlieBan", password: "WrongOrRightPassword#2026" })
      });
      assert.equal(bannedLogin.status, 403);
    }

    const sidecarDbAfter = new DatabaseSync(path.join(tmp, "aither-sidecar", "sidecar.db"), { readOnly: true });
    const dirDbAfter = new DatabaseSync(path.join(tmp, "aither-sidecar", "directory.db"), { readOnly: true });
    const auditAfter = Number(sidecarDbAfter.prepare("SELECT COUNT(*) AS n FROM audit_log").get().n);
    const attemptsAfter = Number(dirDbAfter.prepare("SELECT COUNT(*) AS n FROM auth_login_attempts WHERE username = 'charlieban'").get().n);
    const dirSessAfter = Number(dirDbAfter.prepare("SELECT COUNT(*) AS n FROM auth_sessions").get().n);
    sidecarDbAfter.close();
    dirDbAfter.close();
    assert.equal(auditAfter, auditBefore);
    assert.equal(attemptsAfter, attemptsBefore);
    assert.equal(dirSessAfter, 0);

    // 5. Cross-origin WebSocket upgrade rejected (403)
    const wsStatus = await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: inst.host, port: inst.port }, () => {
        const wsKey = crypto.randomBytes(16).toString("base64");
        sock.write(
          `GET /ws/channels/ch_hub_general HTTP/1.1\r\n` +
            `Host: ${inst.host}:${inst.port}\r\n` +
            `Origin: https://evil.example\r\n` +
            `Upgrade: websocket\r\n` +
            `Connection: Upgrade\r\n` +
            `Sec-WebSocket-Key: ${wsKey}\r\n` +
            `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      let data = "";
      sock.on("data", (c) => {
        data += c.toString("utf8");
        if (data.includes("\r\n")) {
          sock.destroy();
          resolve(Number(data.split(" ")[1]));
        }
      });
      sock.on("error", reject);
    });
    assert.equal(wsStatus, 403);
  } finally {
    if (prevSiteAdmins === undefined) delete process.env.SITE_ADMIN_LOGINS;
    else process.env.SITE_ADMIN_LOGINS = prevSiteAdmins;
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CF-Connecting-IP spoofing cannot bypass RL_AUTH rate limit and multi-slash URLs normalize safely", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-ipspoof-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp
  });
  try {
    // 1. Rotating CF-Connecting-IP headers must still exhaust default RL_AUTH (10/60s) for 127.0.0.1
    const statuses = [];
    for (let i = 1; i <= 12; i++) {
      const res = await fetch(`${inst.origin}/auth/local/login`, {
        method: "POST",
        headers: {
          origin: inst.origin,
          "x-openaw-csrf": "1",
          "content-type": "application/json",
          "cf-connecting-ip": `198.51.100.${i}`
        },
        body: JSON.stringify({ login: `nonexistent${i}`, password: "WrongPassword#2026" })
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
    assert.deepEqual(statuses.slice(10), [429, 429]);

    // 2. Leading multi-slash requests (GET //_headers) collapse to /_headers and return 404 (not external host)
    for (const target of ["//_headers", "///_headers"]) {
      const rawStatus = await new Promise((resolve, reject) => {
        const sock = net.createConnection({ host: inst.host, port: inst.port }, () => {
          sock.write(`GET ${target} HTTP/1.1\r\nHost: ${inst.host}:${inst.port}\r\nConnection: close\r\n\r\n`);
        });
        let raw = "";
        sock.on("data", (c) => {
          raw += c.toString("utf8");
          if (raw.includes("\r\n")) {
            sock.destroy();
            resolve(Number(raw.split(" ")[1]));
          }
        });
        sock.on("error", reject);
      });
      assert.equal(rawStatus, 404, `Expected 404 for ${target}, got ${rawStatus}`);
    }
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("OIDC signup and callback reject punctuation-collapsed reserved logins and SITE_ADMIN_LOGINS", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-oidc-priv-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "opsadmin, SecLead",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 } }
  });
  try {
    // 1. Live OIDC authorize (action=register) against aither-sidecar must block all punctuation & SITE_ADMIN_LOGINS variants
    const startRes = await fetch(`${inst.origin}/auth/aitherium/start`, {
      method: "POST",
      headers: {
        origin: inst.origin,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: "age18=yes&terms=yes&screen_hint=signup",
      redirect: "manual"
    });
    assert.equal(startRes.status, 303);
    const authzUrl = startRes.headers.get("location");
    const stateCookie = (startRes.headers.get("set-cookie") || "").split(";")[0];
    const authzGet = await fetch(authzUrl);
    assert.equal(authzGet.status, 200);
    let authzHtml = await authzGet.text();
    let csrfCookie = (authzGet.headers.get("set-cookie") || "").split(";")[0];
    const qParams = new URL(authzUrl).searchParams;

    const blockedHandles = [
      "wizzense.",
      "david.",
      "wizzense-",
      "david-",
      "wizzense..",
      "opsadmin",
      "opsadmin.",
      "SecLead",
      "SecLead-"
    ];

    for (const badHandle of blockedHandles) {
      const csrfMatch = authzHtml.match(/name="csrf_token" value="([^"]+)"/);
      assert.ok(csrfMatch, `Missing csrf_token before registering ${badHandle}`);
      const postRes = await fetch(`${inst.sidecarUrl}/oidc/authorize`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: csrfCookie
        },
        body: new URLSearchParams({
          action: "register",
          username: badHandle,
          email: `${badHandle.replace(/[^a-z0-9]/gi, "").toLowerCase()}@example.org`,
          display_name: badHandle,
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
      assert.equal(postRes.status, 422, `Expected 422 on /oidc/authorize register for '${badHandle}', got ${postRes.status}`);
      assert.equal(postRes.headers.get("location"), null);
      const nextCookie = postRes.headers.get("set-cookie");
      if (nextCookie) csrfCookie = nextCookie.split(";")[0];
      authzHtml = await postRes.text();
    }

    // Also confirm /api/partners/applications remains inaccessible (401/403, never 200)
    const partnerRes = await fetch(`${inst.origin}/api/partners/applications`);
    assert.notEqual(partnerRes.status, 200);
    assert.ok([401, 403].includes(partnerRes.status));

    // 2. Worker defense-in-depth: even if an upstream OIDC IdP returns a reserved/collapsed username,
    //    /auth/aitherium/callback rejects with 403 reserved_login, creates 0 users, and sets no session cookie.
    const origFetch = globalThis.fetch;
    for (const upstreamHandle of ["wizzense.", "david.", "wizzense-", "david-", "david", "opsadmin", "SecLead", "opsadmin."]) {
      const cbStart = await worker.fetch(
        new Request(`${inst.origin}/auth/aitherium/start`, {
          method: "POST",
          headers: { origin: inst.origin, "content-type": "application/x-www-form-urlencoded" },
          body: "age18=yes&terms=yes"
        }),
        inst.env,
        {}
      );
      assert.equal(cbStart.status, 303);
      const cbLoc = new URL(cbStart.headers.get("location"));
      const cbState = cbLoc.searchParams.get("state");
      const cbCookie = (cbStart.headers.get("set-cookie") || "").split(";")[0];

      globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.endsWith("/oidc/token")) {
          return new Response(JSON.stringify({ access_token: "mock_tok" }), {
            status: 200,
            headers: { "content-type": "application/json" }
          });
        }
        if (u.endsWith("/oidc/userinfo")) {
          return new Response(
            JSON.stringify({
              sub: `sub_${upstreamHandle}`,
              preferred_username: upstreamHandle,
              name: upstreamHandle
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };
      try {
        const cbRes = await worker.fetch(
          new Request(`${inst.origin}/auth/aitherium/callback?code=c1&state=${encodeURIComponent(cbState)}`, {
            headers: { cookie: cbCookie }
          }),
          inst.env,
          {}
        );
        assert.equal(cbRes.status, 403, `Expected 403 for upstream handle '${upstreamHandle}', got ${cbRes.status}`);
        const cbBody = await cbRes.json();
        assert.equal(cbBody.error?.code, "reserved_login");
        const cookies = cbRes.headers.getSetCookie();
        assert.equal(
          cookies.some((c) => c.startsWith("oaw_s=") && !c.startsWith("oaw_s=;")),
          false,
          `Must not mint oaw_s session cookie for '${upstreamHandle}'`
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }

    const userCount = await inst.db.prepare("SELECT COUNT(*) AS n FROM users").first();
    assert.equal(Number(userCount.n), 0);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("upsertAitheriumUser enforces SELF_HOSTED_OFFLINE, punctuation-collapse, and SITE_ADMIN_LOGINS guards", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-upsert-guard-"));
  const db = openSqliteD1(path.join(tmp, "test.sqlite"));
  try {
    await runMigrations(db, path.join(REPO_ROOT, "migrations"));

    // 1. Self-hosted mode blocks david, wizzense, punctuation variants, and SITE_ADMIN_LOGINS
    const selfHostedEnv = {
      DB: db,
      SELF_HOSTED_OFFLINE: "1",
      SITE_ADMIN_LOGINS: "opsadmin, SecLead"
    };
    for (const handle of ["david", "david.", "wizzense", "wizzense.", "wizzense-", "opsadmin", "SecLead", "opsadmin."]) {
      await assert.rejects(
        () => upsertAitheriumUser(selfHostedEnv, { sub: `sh_${handle}`, preferred_username: handle, name: handle }),
        (err) => err && err.status === 403 && err.code === "reserved_login"
      );
    }

    // 2. Non-self-hosted mode (matching worker-search.test.mjs:424) still blocks punctuation-collapsed & env admins,
    //    while allowing exact 'david' when SELF_HOSTED_OFFLINE and SITE_ADMIN_LOGINS are unset.
    const defaultEnv = { DB: db };
    for (const badCollapsed of ["david.", "wizzense.", "wizzense-", "david-"]) {
      await assert.rejects(
        () => upsertAitheriumUser(defaultEnv, { sub: `def_${badCollapsed}`, preferred_username: badCollapsed, name: badCollapsed }),
        (err) => err && err.status === 403 && err.code === "reserved_login"
      );
    }
    const exactDavid = await upsertAitheriumUser(defaultEnv, {
      sub: "usr_aither_42",
      preferred_username: "david",
      name: "David Aither"
    });
    assert.equal(exactDavid.login, "david");
  } finally {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("toWebRequest normalizes absolute-form request targets and CLI starts cleanly via symlink from another cwd", async () => {
  // 1. Direct toWebRequest normalization checks
  const absReq = toWebRequest({ url: "http://evil.com/api/config?x=1", headers: {}, socket: { remoteAddress: "127.0.0.1" } }, "http://127.0.0.1:8787");
  assert.equal(new URL(absReq.url).origin, "http://127.0.0.1:8787");
  assert.equal(new URL(absReq.url).pathname, "/api/config");
  assert.equal(new URL(absReq.url).search, "?x=1");

  const multiSlashAbs = toWebRequest({ url: "https://evil.com//_headers", headers: {}, socket: { remoteAddress: "127.0.0.1" } }, "http://127.0.0.1:8787");
  assert.equal(new URL(multiSlashAbs.url).origin, "http://127.0.0.1:8787");
  assert.equal(new URL(multiSlashAbs.url).pathname, "/_headers");

  assert.throws(
    () => toWebRequest({ url: "javascript:alert(1)", headers: {}, socket: { remoteAddress: "127.0.0.1" } }, "http://127.0.0.1:8787"),
    (err) => err && err.statusCode === 400
  );

  // 2. Live HTTP server rejects/normalizes raw TCP absolute-form target without leaking evil.com origin
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-absurl-"));
  const inst = await startLocalServer({ port: 0, skipSidecar: true, dataDir: tmp });
  try {
    const rawCfgStatus = await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: inst.host, port: inst.port }, () => {
        sock.write(`GET http://evil.com/api/config HTTP/1.1\r\nHost: ${inst.host}:${inst.port}\r\nConnection: close\r\n\r\n`);
      });
      let raw = "";
      sock.on("data", (c) => {
        raw += c.toString("utf8");
        if (raw.includes("\r\n")) {
          sock.destroy();
          resolve(Number(raw.split(" ")[1]));
        }
      });
      sock.on("error", reject);
    });
    assert.equal(rawCfgStatus, 200);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // 3. Symlinked CLI invocation from an unrelated cwd starts and shuts down cleanly on SIGTERM
  const cliTmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-cli-sym-"));
  const linkPath = path.join(cliTmp, "server-link.mjs");
  const cliDataDir = path.join(cliTmp, "data");
  fs.symlinkSync(path.join(REPO_ROOT, "src", "local", "server.js"), linkPath);
  try {
    const proc = spawn(process.execPath, [linkPath], {
      cwd: cliTmp,
      env: {
        ...process.env,
        OPENAW_PORT: "0",
        OPENAW_SKIP_SIDECAR: "1",
        OPENAW_DATA_DIR: cliDataDir
      },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let out = "";
    const ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        proc.kill("SIGKILL");
        reject(new Error(`CLI symlink startup timed out. Output:\n${out}`));
      }, 10000);
      proc.stdout.on("data", (d) => {
        out += d.toString("utf8");
        if (out.includes("openAW local server listening on")) {
          clearTimeout(timer);
          resolve(true);
        }
      });
      proc.stderr.on("data", (d) => {
        out += d.toString("utf8");
      });
      proc.once("exit", (code) => {
        if (!out.includes("openAW local server listening on")) {
          clearTimeout(timer);
          reject(new Error(`CLI exited early (${code}). Output:\n${out}`));
        }
      });
    });
    assert.equal(ready, true);
    const exitCode = await new Promise((resolve) => {
      proc.once("exit", (code) => resolve(code));
      proc.kill("SIGTERM");
    });
    assert.equal(exitCode, 0);
  } finally {
    fs.rmSync(cliTmp, { recursive: true, force: true });
  }
});

test("symmetric separator-collapsed SITE_ADMIN_LOGINS & reserved handles blocked across local register, OIDC authorize, OIDC callback, and upsertAitheriumUser without leaking is_site_admin", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-sep-admin-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "adm_test, adm.dotted",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 } }
  });
  try {
    const blockedHandles = [
      "adm_test",
      "ADM_TEST",
      "adm.test",
      "adm-test",
      "adm__test",
      "admtest",
      "adm.dotted",
      "adm_dotted",
      "adm-dotted",
      "admdotted",
      "da.vid",
      "da_vid",
      "da-vid",
      "wiz_zense"
    ];

    // 1. Local register rejects every separator-collapsed variant locally with 400 invalid_login
    for (const bad of blockedHandles) {
      const res = await fetch(`${inst.origin}/auth/local/register`, {
        method: "POST",
        headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
        body: JSON.stringify({
          login: bad,
          email: `${bad.replace(/[^a-z0-9]/gi, "").toLowerCase()}_${Math.random().toString(36).slice(2, 6)}@example.org`,
          password: "SovereignPassword#2026",
          age18: true,
          terms: true
        })
      });
      assert.equal(res.status, 400, `Expected 400 invalid_login on /auth/local/register for '${bad}', got ${res.status}`);
      const body = await res.json();
      assert.equal(body.error?.code, "invalid_login");
    }

    // 2. Sidecar /oidc/authorize (action=register) rejects every separator-collapsed variant with 422
    const startRes = await fetch(`${inst.origin}/auth/aitherium/start`, {
      method: "POST",
      headers: { origin: inst.origin, "content-type": "application/x-www-form-urlencoded" },
      body: "age18=yes&terms=yes&screen_hint=signup",
      redirect: "manual"
    });
    assert.equal(startRes.status, 303);
    const authzUrl = startRes.headers.get("location");
    const authzGet = await fetch(authzUrl);
    assert.equal(authzGet.status, 200);
    let authzHtml = await authzGet.text();
    let csrfCookie = (authzGet.headers.get("set-cookie") || "").split(";")[0];
    const qParams = new URL(authzUrl).searchParams;

    for (const bad of blockedHandles) {
      const csrfMatch = authzHtml.match(/name="csrf_token" value="([^"]+)"/);
      assert.ok(csrfMatch, `Missing csrf_token before registering ${bad}`);
      const postRes = await fetch(`${inst.sidecarUrl}/oidc/authorize`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", cookie: csrfCookie },
        body: new URLSearchParams({
          action: "register",
          username: bad,
          email: `${bad.replace(/[^a-z0-9]/gi, "").toLowerCase()}@example.org`,
          display_name: bad,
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
      assert.equal(postRes.status, 422, `Expected 422 on /oidc/authorize register for '${bad}', got ${postRes.status}`);
      assert.equal(postRes.headers.get("location"), null);
      const nextCookie = postRes.headers.get("set-cookie");
      if (nextCookie) csrfCookie = nextCookie.split(";")[0];
      authzHtml = await postRes.text();
    }

    // 3. Worker /auth/aitherium/callback rejects upstream separator-collapsed handles with 403 reserved_login
    const origFetch = globalThis.fetch;
    for (const upstreamHandle of ["adm.test", "adm-test", "admtest", "adm__test", "adm_dotted", "adm-dotted", "da_vid", "da-vid"]) {
      const cbStart = await worker.fetch(
        new Request(`${inst.origin}/auth/aitherium/start`, {
          method: "POST",
          headers: { origin: inst.origin, "content-type": "application/x-www-form-urlencoded" },
          body: "age18=yes&terms=yes"
        }),
        inst.env,
        {}
      );
      assert.equal(cbStart.status, 303);
      const cbState = new URL(cbStart.headers.get("location")).searchParams.get("state");
      const cbCookie = (cbStart.headers.get("set-cookie") || "").split(";")[0];
      globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.endsWith("/oidc/token")) {
          return new Response(JSON.stringify({ access_token: "mock_tok" }), { status: 200, headers: { "content-type": "application/json" } });
        }
        if (u.endsWith("/oidc/userinfo")) {
          return new Response(
            JSON.stringify({ sub: `sub_sep_${upstreamHandle}`, preferred_username: upstreamHandle, name: upstreamHandle }),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };
      try {
        const cbRes = await worker.fetch(
          new Request(`${inst.origin}/auth/aitherium/callback?code=c1&state=${encodeURIComponent(cbState)}`, {
            headers: { cookie: cbCookie }
          }),
          inst.env,
          {}
        );
        assert.equal(cbRes.status, 403, `Expected 403 reserved_login on callback for '${upstreamHandle}', got ${cbRes.status}`);
        const cbBody = await cbRes.json();
        assert.equal(cbBody.error?.code, "reserved_login");
      } finally {
        globalThis.fetch = origFetch;
      }
    }

    // 4. Exact-match invariant: a pre-existing 'adm-test' account does NOT gain is_site_admin when SITE_ADMIN_LOGINS='adm_test'
    await inst.db.prepare(
      "INSERT INTO users (id, github_id, login, name, auth_provider) VALUES ('usr_pre_adm_dash', NULL, 'adm-test', 'Pre Dash', 'local')"
    ).run();
    const rawPat = "oaw_pat_preadmdash_1234567890abcdef";
    const tokHash = crypto.createHash("sha256").update(rawPat, "utf8").digest("hex");
    await inst.db.prepare(
      "INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_pre_dash', 'usr_pre_adm_dash', 'test', ?, 'read write', '2099-01-01T00:00:00Z')"
    ).bind(tokHash).run();
    const meRes = await worker.fetch(
      new Request(`${inst.origin}/api/me`, { headers: { authorization: `Bearer ${rawPat}` } }),
      inst.env,
      {}
    );
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.user.login, "adm-test");
    assert.equal(meBody.user.is_site_admin, false);
    const admGateRes = await worker.fetch(
      new Request(`${inst.origin}/api/partners/applications`, { headers: { authorization: `Bearer ${rawPat}` } }),
      inst.env,
      {}
    );
    assert.equal(admGateRes.status, 403);

    // 5. upsertAitheriumUser in defaultEnv still allows exact 'david' while blocking 'da_vid' / 'da-vid' / 'da.vid'
    const defaultDb = openSqliteD1(path.join(tmp, "default-upsert.sqlite"));
    try {
      await runMigrations(defaultDb, path.join(REPO_ROOT, "migrations"));
      for (const badCollapsed of ["da_vid", "da-vid", "da.vid"]) {
        await assert.rejects(
          () => upsertAitheriumUser({ DB: defaultDb }, { sub: `def_${badCollapsed}`, preferred_username: badCollapsed, name: badCollapsed }),
          (err) => err && err.status === 403 && err.code === "reserved_login"
        );
      }
      const exactDavid = await upsertAitheriumUser({ DB: defaultDb }, { sub: "usr_aither_42", preferred_username: "david", name: "David" });
      assert.equal(exactDavid.login, "david");
    } finally {
      defaultDb.close();
    }
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
