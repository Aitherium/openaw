// Tier 5 Adversarial Hardening Regression Suite (GAP-01..GAP-03, GAP-06 live end-to-end)
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { startLocalServer } from "../../src/local/server.js";
import { isForbiddenPublicHost } from "../../src/social/social-api.js";

const ROOT = path.resolve(import.meta.dirname, "../..");

function extractCookie(res, name = "oaw_s") {
  const rawList = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const h of rawList) {
    const m = new RegExp(`^${name}=([^;]+)`).exec(h);
    if (m) return `${name}=${m[1]}`;
  }
  return "";
}

async function registerLocal(inst, login, email, password = "SovereignPassword!2026") {
  const res = await fetch(`${inst.origin}/auth/local/register`, {
    method: "POST",
    headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
    body: JSON.stringify({
      login,
      email: email || `${login}@example.test`,
      password,
      display_name: login,
      age18: true,
      terms: true
    })
  });
  assert.equal(res.status, 201, `Register ${login} failed: ${await res.clone().text()}`);
  const cookie = extractCookie(res);
  assert.ok(cookie, "Expected session cookie");
  const api = (method, urlPath, body, { origin = inst.origin, csrf = "1", secFetchSite, omitOrigin = false } = {}) => {
    const headers = { cookie };
    if (!omitOrigin && origin) headers.origin = origin;
    if (csrf) headers["x-openaw-csrf"] = csrf;
    if (secFetchSite) headers["sec-fetch-site"] = secFetchSite;
    if (body !== undefined) headers["content-type"] = "application/json";
    return fetch(`${inst.origin}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  };
  return { login, email: email || `${login}@example.test`, password, cookie, api };
}

test("GAP-01: Deleted local account cannot resurrect via sidecar and frees username/email for re-registration", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-gap01-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 200, periodSec: 60 } }
  });
  try {
    const admin = await registerLocal(inst, "t5admin");
    inst.env.SITE_ADMIN_LOGINS = "t5admin";
    const victim = await registerLocal(inst, "alice_del", "alice_del@example.test");

    // Confirm victim session is active
    const meBefore = await (await victim.api("GET", "/api/me")).json();
    assert.equal(meBefore.user.login, "alice_del");

    // Fail-closed check: if sidecar delete fails (500), D1 user row MUST NOT be deleted
    const origFetch = inst.env.__SIDECAR_FETCH;
    inst.env.__SIDECAR_FETCH = async () => new Response(JSON.stringify({ detail: "sidecar error" }), { status: 500 });
    const failDelRes = await admin.api("DELETE", "/api/admin/users/alice_del");
    assert.equal(failDelRes.status, 502);
    inst.env.__SIDECAR_FETCH = origFetch;
    const stillAlive = await (await victim.api("GET", "/api/me")).json();
    assert.equal(stillAlive.user.login, "alice_del");

    // Genuine admin delete -> 200
    const delRes = await admin.api("DELETE", "/api/admin/users/alice_del");
    assert.equal(delRes.status, 200);

    // 1. Old cookie returns user: null
    const meAfter = await (await victim.api("GET", "/api/me")).json();
    assert.equal(meAfter.user, null);

    // 2. Victim POST /auth/local/login fails (401/403) and mints zero cookies
    const reloginRes = await fetch(`${inst.origin}/auth/local/login`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({ login: "alice_del", password: victim.password })
    });
    assert.ok(reloginRes.status === 401 || reloginRes.status === 403, `Expected 401/403 on relogin, got ${reloginRes.status}`);
    assert.equal(extractCookie(reloginRes), "", "Deleted account relogin must NOT mint a session cookie");

    // 3. New user can cleanly re-register the freed login & email (201)
    const newUser = await registerLocal(inst, "alice_del", "alice_del@example.test", "BrandNewPassword!2026");
    const newMe = await (await newUser.api("GET", "/api/me")).json();
    assert.equal(newMe.user.login, "alice_del");
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("GAP-02: Live cookie-authenticated Discord POST endpoints enforce assertSameOrigin + x-openaw-csrf", async () => {
  const discordJs = fs.readFileSync(path.join(ROOT, "public/discord.js"), "utf8");
  const csrfMatches = discordJs.match(/'x-openaw-csrf':\s*'1'/g) || [];
  assert.ok(csrfMatches.length >= 4, "public/discord.js must attach x-openaw-csrf: '1' to all POST calls");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-gap02-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 200, periodSec: 60 } }
  });
  try {
    const admin = await registerLocal(inst, "discadmin");
    inst.env.SITE_ADMIN_LOGINS = "discadmin";
    const owner = await registerLocal(inst, "discowner");
    const guildId = "1470279244113510466";

    // Without Origin & without x-openaw-csrf -> 403
    assert.equal(
      (await owner.api("POST", "/api/discord/servers/validate", { guild_id: guildId, server_name: "CSRF Probe" }, { omitOrigin: true, csrf: "" })).status,
      403
    );
    // With Sec-Fetch-Site: cross-site -> 403
    assert.equal(
      (await owner.api("POST", "/api/discord/servers/validate", { guild_id: guildId, server_name: "CSRF Probe" }, { omitOrigin: true, secFetchSite: "cross-site", csrf: "1" })).status,
      403
    );
    // Valid same-origin + x-openaw-csrf: 1 -> 201
    const okVal = await owner.api("POST", "/api/discord/servers/validate", { guild_id: guildId, server_name: "Legit Guild" });
    assert.equal(okVal.status, 201);

    // /install without Origin/CSRF -> 403; with -> 201
    assert.equal(
      (await owner.api("POST", `/api/discord/servers/${guildId}/install`, { agents: ["aither"], inference_mode: "hosted_free" }, { omitOrigin: true, csrf: "" })).status,
      403
    );
    assert.equal(
      (await owner.api("POST", `/api/discord/servers/${guildId}/install`, { agents: ["aither"], inference_mode: "hosted_free" })).status,
      201
    );

    // /approve and /reject without Origin/CSRF -> 403; with -> 200
    assert.equal(
      (await admin.api("POST", `/api/discord/servers/${guildId}/approve`, {}, { omitOrigin: true, csrf: "" })).status,
      403
    );
    assert.equal(
      (await admin.api("POST", `/api/discord/servers/${guildId}/reject`, {}, { omitOrigin: true, secFetchSite: "cross-site", csrf: "1" })).status,
      403
    );
    assert.equal(
      (await admin.api("POST", `/api/discord/servers/${guildId}/approve`, { notes: "Verified" })).status,
      200
    );
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("GAP-03 & GAP-06: Live public Space tagging authorization on opportunities/events and URL sanitizer hardening", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-gap03-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "spadmin",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 200, periodSec: 60 } }
  });
  try {
    const lead = await registerLocal(inst, "splead");
    const member = await registerLocal(inst, "spmember");
    const outsider = await registerLocal(inst, "spoutsider");

    // Lead creates a public Space "pubspace"
    const pRes = await lead.api("POST", "/api/projects", { name: "PubSpace", slug: "pubspace", visibility: "public" });
    assert.equal(pRes.status, 201);

    // Non-member outsider CANNOT tag pubspace in opportunities or events
    assert.equal(
      (await outsider.api("POST", "/api/opportunities", { kind: "bounty", title: "Outsider Tag", project_slug: "pubspace" })).status,
      403
    );
    assert.equal(
      (await outsider.api("POST", "/api/events", { title: "Outsider Event", starts_at: "2027-01-01T10:00:00Z", project_slug: "pubspace" })).status,
      403
    );

    // Member joins -> succeeds; then project-ban member -> rejected 403
    assert.equal((await member.api("POST", "/api/projects/pubspace/join", { coc: true })).status, 201);
    assert.equal(
      (await member.api("POST", "/api/opportunities", { kind: "job", title: "Member Job", project_slug: "pubspace" })).status,
      201
    );
    const pubProj = await inst.db.prepare("SELECT id FROM projects WHERE slug = 'pubspace'").first();
    const memUser = await inst.db.prepare("SELECT id FROM users WHERE login = ?").bind(member.login).first();
    await inst.db.prepare("UPDATE memberships SET banned_at = ? WHERE project_id = ? AND user_id = ?")
      .bind(new Date().toISOString(), pubProj.id, memUser.id).run();
    assert.equal(
      (await member.api("POST", "/api/opportunities", { kind: "bounty", title: "Banned Member Opp", project_slug: "pubspace" })).status,
      403
    );
    assert.equal(
      (await member.api("POST", "/api/events", { title: "Banned Member Event", starts_at: "2027-01-01T10:00:00Z", project_slug: "pubspace" })).status,
      403
    );

    // GAP-06: Backend rejects schemaless https:host, credentialed/empty userinfo, and authority backslash
    for (const badUrl of [
      "https:evil.example/foo",
      "https://user:pass@evil.example/foo",
      "https://@evil.example/foo",
      "https://:@evil.example/foo",
      "https://evil.example\\@good.example/foo"
    ]) {
      assert.equal(
        (await lead.api("POST", "/api/opportunities", { kind: "bounty", title: "Bad URL", external_url: badUrl })).status,
        400
      );
      assert.equal(
        (await lead.api("POST", "/api/feed/posts", { body: "Bad URL", link_url: badUrl })).status,
        400
      );
      assert.equal(
        (await lead.api("PUT", "/api/me/profile", { website_url: badUrl })).status,
        400
      );
    }
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("R2-GAP-01..03,05,06: Live end-to-end adversarial regression coverage against startLocalServer + sidecar", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-r2-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 200, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } }
  });
  try {
    const admin = await registerLocal(inst, "r2admin");
    inst.env.SITE_ADMIN_LOGINS = "r2admin";
    const member = await registerLocal(inst, "r2member");
    const outsider = await registerLocal(inst, "r2outsider");

    // R2-GAP-02: Read-only PATs (normal user + site admin) receive 403 on all Discord mutation endpoints
    const memRoPatRes = await member.api("POST", "/api/tokens", { name: "mem-ro", scopes: "read" });
    assert.equal(memRoPatRes.status, 201);
    const memRoPat = (await memRoPatRes.json()).token;
    const admRoPatRes = await admin.api("POST", "/api/tokens", { name: "adm-ro", scopes: "read" });
    assert.equal(admRoPatRes.status, 201);
    const admRoPat = (await admRoPatRes.json()).token;

    const guildId = "1470279244113510477";
    assert.equal(
      (await member.api("POST", "/api/discord/servers/validate", { guild_id: guildId, server_name: "R2 Guild" })).status,
      201
    );
    for (const roPat of [memRoPat, admRoPat]) {
      for (const ep of [
        ["/api/discord/servers/validate", { guild_id: "1470279244113510488", server_name: "Blocked RO" }],
        [`/api/discord/servers/${guildId}/install`, { agents: ["aither"], inference_mode: "hosted_free" }],
        [`/api/discord/servers/${guildId}/approve`, { notes: "blocked" }],
        [`/api/discord/servers/${guildId}/reject`, { notes: "blocked" }],
      ]) {
        const res = await fetch(`${inst.origin}${ep[0]}`, {
          method: "POST",
          headers: { authorization: `Bearer ${roPat}`, "content-type": "application/json" },
          body: JSON.stringify(ep[1])
        });
        assert.equal(res.status, 403, `Expected 403 for read-only PAT on ${ep[0]}`);
        assert.equal((await res.json()).error.code, "insufficient_scope");
      }
    }

    // R2-GAP-03: POST /api/comments/:id/vote rejects non-members & project-banned members in public contributors Space
    const cProjRes = await admin.api("POST", "/api/projects", {
      name: "R2 Contrib",
      slug: "r2-contrib",
      visibility: "public",
      discussion_policy: "contributors"
    });
    assert.equal(cProjRes.status, 201);
    const cProj = await cProjRes.json();
    const rfcsCh = cProj.channels.find((c) => c.key === "rfcs");
    const thrRes = await admin.api("POST", `/api/channels/${rfcsCh.id}/threads`, {
      title: "R2 Comment Vote Thread",
      body: "Testing comment vote authz",
      tags: ["RFC"]
    });
    assert.equal(thrRes.status, 201);
    const thrId = (await thrRes.json()).thread.id;
    const comRes = await admin.api("POST", `/api/threads/${thrId}/comments`, { body: "Lead comment" });
    assert.equal(comRes.status, 201);
    const comId = (await comRes.json()).comment.id;

    // Non-member outsider -> 403
    assert.equal((await outsider.api("POST", `/api/comments/${comId}/vote`, { dir: 1 })).status, 403);
    // Add r2member as contributor -> votes 200 -> ban r2member from project -> 403
    assert.equal(
      (await admin.api("POST", "/api/projects/r2-contrib/members", { login: "r2member", role: "contributor" })).status,
      201
    );
    assert.equal((await member.api("POST", `/api/comments/${comId}/vote`, { dir: 1 })).status, 200);
    assert.equal((await admin.api("DELETE", "/api/projects/r2-contrib/members/r2member")).status, 200);
    assert.equal((await member.api("POST", `/api/comments/${comId}/vote`, { dir: -1 })).status, 403);

    // R2-GAP-05: SSR /p/:slug/t/:id strips credentialed, @, \@, and %00 Markdown links/images
    const ssrThrRes = await admin.api("POST", `/api/channels/${rfcsCh.id}/threads`, {
      title: "R2 SSR Sanitize",
      body: "[bad1](https://u:p@evil.example/x) [bad2](https://@evil.example/x) [bad3](https://evil.example\\@openaw.org/) ![bad4](https://u:p@evil.example/a.png) [good](https://openaw.org/guide)",
      tags: ["RFC"]
    });
    assert.equal(ssrThrRes.status, 201);
    const ssrThrId = (await ssrThrRes.json()).thread.id;
    const ssrPage = await fetch(`${inst.origin}/p/r2-contrib/t/${ssrThrId}`);
    assert.equal(ssrPage.status, 200);
    const ssrHtml = await ssrPage.text();
    assert.equal(ssrHtml.includes("u:p@evil.example"), false);
    assert.equal(ssrHtml.includes("https://@evil.example"), false);
    assert.equal(ssrHtml.includes("evil.example\\@openaw.org"), false);
    assert.ok(ssrHtml.includes('href="https://openaw.org/guide"'));

    // R2-GAP-06: Project description with https://github.com/../acme yields repo: null and no outbound .. fetch
    const travProjRes = await admin.api("POST", "/api/projects", {
      name: "R2 Trav",
      slug: "r2-trav",
      visibility: "public",
      description: "Mirror of https://github.com/../acme"
    });
    assert.equal(travProjRes.status, 201);
    const docsMeta = await (await admin.api("GET", "/api/projects/r2-trav/docs")).json();
    assert.equal(docsMeta.repo, null);
    const tasksMeta = await (await admin.api("GET", "/api/projects/r2-trav/tasks")).json();
    assert.equal(tasksMeta.repo, null);
    assert.equal((await admin.api("POST", "/api/projects", { name: "BadRepo", repo: "https://github.com/../acme" })).status, 400);

    // R2-GAP-01: OIDC user authenticated via real sidecar PKCE -> delete -> cached opaque Bearer & id_token rejected
    const oidcRes = await fetch(`${inst.sidecarUrl}/internal/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-aither-sidecar-secret": inst.env.AITHER_SIDECAR_INTERNAL_SECRET
      },
      body: JSON.stringify({
        username: "oidc_live_victim",
        email: "oidc_live_victim@example.test",
        password: "SovereignPassword!2026",
        display_name: "OIDC Live Victim",
        issue_session: false
      })
    });
    assert.equal(oidcRes.status, 201);
    const oidcUser = await oidcRes.json();

    // Perform real PKCE S256 authorize + token exchange with sidecar to obtain real access_token & id_token
    const startRes = await fetch(`${inst.origin}/auth/aitherium/start`, {
      method: "POST",
      headers: { origin: inst.origin, "content-type": "application/x-www-form-urlencoded" },
      body: "age18=yes&terms=yes",
      redirect: "manual"
    });
    assert.equal(startRes.status, 303);
    const authUrl = new URL(startRes.headers.get("location"));
    const clientId = authUrl.searchParams.get("client_id");
    const redirectUri = authUrl.searchParams.get("redirect_uri");
    const state = crypto.randomBytes(16).toString("base64url");
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

    const getAuth = await fetch(
      `${inst.sidecarUrl}/oidc/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=openid+profile+email&state=${encodeURIComponent(state)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`
    );
    assert.equal(getAuth.status, 200);
    const csrfCookie = extractCookie(getAuth, "aither_oidc_csrf");
    const authHtml = await getAuth.text();
    const csrfMatch = /name="csrf_token" value="([^"]+)"/.exec(authHtml);
    assert.ok(csrfMatch, "Expected csrf_token in sidecar authorize HTML");

    const postAuth = await fetch(`${inst.sidecarUrl}/oidc/authorize`, {
      method: "POST",
      headers: {
        origin: inst.sidecarUrl,
        cookie: csrfCookie,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        action: "login",
        username: "oidc_live_victim",
        password: "SovereignPassword!2026",
        csrf_token: csrfMatch[1],
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid profile email",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256"
      }).toString(),
      redirect: "manual"
    });
    assert.equal(postAuth.status, 303);
    const code = new URL(postAuth.headers.get("location")).searchParams.get("code");
    assert.ok(code);

    const tokRes = await fetch(`${inst.sidecarUrl}/oidc/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier
      }).toString()
    });
    assert.equal(tokRes.status, 200);
    const tokData = await tokRes.json();
    assert.ok(tokData.access_token && tokData.id_token && oidcUser.user_id);

    // Authenticate with opaque access_token -> populates BEARER_VERIFY_CACHE and provisions D1 row
    const meBefore = await (await fetch(`${inst.origin}/api/me`, {
      headers: { authorization: `Bearer ${tokData.access_token}` }
    })).json();
    assert.equal(meBefore.user.login, "oidc_live_victim");

    // Admin deletes oidc_live_victim -> both opaque access_token & RS256 id_token fail and do NOT resurrect D1 row
    assert.equal((await admin.api("DELETE", "/api/admin/users/oidc_live_victim")).status, 200);
    for (const tok of [tokData.access_token, tokData.id_token]) {
      const meAfter = await (await fetch(`${inst.origin}/api/me`, {
        headers: { authorization: `Bearer ${tok}` }
      })).json();
      assert.equal(meAfter.user, null);
      assert.equal(
        (await fetch(`${inst.origin}/api/me/profile`, { headers: { authorization: `Bearer ${tok}` } })).status,
        401
      );
      assert.equal(await inst.db.prepare("SELECT id FROM users WHERE LOWER(login) = 'oidc_live_victim'").first(), null);
    }
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function rawWsUpgradeStatus(inst, channelId, { cookie = "" } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: inst.host, port: inst.port }, () => {
      const wsKey = crypto.randomBytes(16).toString("base64");
      const cookieHdr = cookie ? `Cookie: ${cookie}\r\n` : "";
      sock.write(
        `GET /ws/channels/${channelId} HTTP/1.1\r\n` +
          `Host: ${inst.host}:${inst.port}\r\n` +
          `Origin: ${inst.origin}\r\n` +
          cookieHdr +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${wsKey}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
      );
    });
    let rx = Buffer.alloc(0);
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error("Timed out waiting for WebSocket handshake response"));
    }, 5000);
    sock.on("data", (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      const idx = rx.indexOf("\r\n\r\n");
      if (idx !== -1) {
        clearTimeout(timer);
        const head = rx.subarray(0, idx).toString("utf8");
        const m = /^HTTP\/1\.[01]\s+(\d{3})/.exec(head);
        sock.destroy();
        resolve(m ? Number(m[1]) : 0);
      }
    });
    sock.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

test("R3-GAP-01..03: Project-banned member blocked on WS & realtime/workspace endpoints, and /api/reports enforces uniform 404 on private IDs", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-r3-123-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 200, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } }
  });
  try {
    const owner = await registerLocal(inst, "r3owner");
    const target = await registerLocal(inst, "r3banned");
    const outsider = await registerLocal(inst, "r3outsider");
    const globalBanned = await registerLocal(inst, "r3globban");

    // Create a public project and join target
    const pubRes = await owner.api("POST", "/api/projects", {
      name: "R3 Public",
      slug: "r3-pub",
      visibility: "public"
    });
    assert.equal(pubRes.status, 201);
    const pubProj = await pubRes.json();
    const pubGen = pubProj.channels.find((c) => c.key === "general");
    assert.equal((await target.api("POST", "/api/projects/r3-pub/join", { coc: true })).status, 201);

    // Before ban: WS upgrades to 101 and realtime endpoints succeed
    assert.equal(await rawWsUpgradeStatus(inst, pubGen.id, { cookie: target.cookie }), 101);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/events")).status, 200);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/stream?once=1")).status, 200);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/presence")).status, 200);
    assert.equal((await target.api("POST", "/api/projects/r3-pub/presence", { channel: "general", typing: true })).status, 200);

    // Non-member outsider cannot publish presence heartbeat on public project (403)
    assert.equal((await outsider.api("POST", "/api/projects/r3-pub/presence", { channel: "general", typing: true })).status, 403);

    // Owner bans target from r3-pub via POST /api/projects/:slug/members/:login/ban
    assert.equal((await owner.api("POST", "/api/projects/r3-pub/members/r3banned/ban", {})).status, 200);

    // R3-GAP-01: Project-banned member gets 403 (not 101) on /ws/channels/:id; globally banned gets 403; active member gets 101
    assert.equal(await rawWsUpgradeStatus(inst, pubGen.id, { cookie: target.cookie }), 403);
    assert.equal(await rawWsUpgradeStatus(inst, pubGen.id, { cookie: owner.cookie }), 101);
    await inst.db.prepare("UPDATE users SET banned_at = ? WHERE login = ?").bind(new Date().toISOString(), globalBanned.login).run();
    assert.equal(await rawWsUpgradeStatus(inst, pubGen.id, { cookie: globalBanned.cookie }), 403);

    // R3-GAP-02: Project-banned member gets 403 across all 4 realtime endpoints & sibling workspace modules
    assert.equal((await target.api("GET", "/api/projects/r3-pub/events")).status, 403);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/stream?once=1")).status, 403);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/presence")).status, 403);
    assert.equal((await target.api("POST", "/api/projects/r3-pub/presence", { channel: "general", typing: true })).status, 403);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/relay")).status, 403);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/docs")).status, 403);
    assert.equal((await target.api("GET", "/api/projects/r3-pub/tasks")).status, 403);
    assert.equal((await target.api("GET", "/api/one/docs?project=r3-pub")).status, 403);

    // R3-GAP-03: POST /api/reports returns uniform 404 to outsiders for private message_id / thread_id
    const privRes = await owner.api("POST", "/api/projects", {
      name: "R3 Private",
      slug: "r3-priv",
      visibility: "private"
    });
    assert.equal(privRes.status, 201);
    const privProj = await privRes.json();
    const privGen = privProj.channels.find((c) => c.key === "general");
    const privRfcs = privProj.channels.find((c) => c.key === "rfcs");

    const privMsgRes = await owner.api("POST", `/api/channels/${privGen.id}/messages`, { body: "Private secret msg" });
    assert.equal(privMsgRes.status, 201);
    const privMsgId = (await privMsgRes.json()).message.id;

    const privThrRes = await owner.api("POST", `/api/channels/${privRfcs.id}/threads`, {
      title: "Private secret RFC",
      body: "Top secret",
      tags: ["RFC"]
    });
    assert.equal(privThrRes.status, 201);
    const privThrId = (await privThrRes.json()).thread.id;

    const pubMsgRes = await owner.api("POST", `/api/channels/${pubGen.id}/messages`, { body: "Public msg" });
    assert.equal(pubMsgRes.status, 201);
    const pubMsgId = (await pubMsgRes.json()).message.id;

    const rPrivMsg = await outsider.api("POST", "/api/reports", { message_id: privMsgId, reason: "oracle probe" });
    const rFakeMsg = await outsider.api("POST", "/api/reports", { message_id: "msg_does_not_exist_999", reason: "oracle probe" });
    assert.equal(rPrivMsg.status, 404);
    assert.equal(rFakeMsg.status, 404);
    assert.deepEqual(await rPrivMsg.json(), await rFakeMsg.json());

    const rPrivThr = await outsider.api("POST", "/api/reports", { thread_id: privThrId, reason: "oracle probe" });
    const rFakeThr = await outsider.api("POST", "/api/reports", { thread_id: "thr_does_not_exist_999", reason: "oracle probe" });
    assert.equal(rPrivThr.status, 404);
    assert.equal(rFakeThr.status, 404);
    assert.deepEqual(await rPrivThr.json(), await rFakeThr.json());

    // Banned member on public project also receives uniform 404 on POST /api/reports
    const rBannedRep = await target.api("POST", "/api/reports", { message_id: pubMsgId, reason: "banned report" });
    assert.equal(rBannedRep.status, 404);

    // Smuggling private thread_id alongside public message_id must not store private thread_id
    const rSmuggle = await outsider.api("POST", "/api/reports", { message_id: pubMsgId, thread_id: privThrId, reason: "smuggle" });
    assert.equal(rSmuggle.status, 201);
    const smuggledRow = await inst.db.prepare("SELECT project_id, message_id, thread_id FROM reports WHERE message_id = ?").bind(pubMsgId).first();
    assert.equal(smuggledRow.thread_id, null);

    // Zero report rows created in private project
    const privProjDb = await inst.db.prepare("SELECT id FROM projects WHERE slug = 'r3-priv'").first();
    const privRepCount = await inst.db.prepare("SELECT COUNT(*) AS n FROM reports WHERE project_id = ?").bind(privProjDb.id).first();
    assert.equal(Number(privRepCount.n), 0);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("R3-GAP-04: OIDC /oidc/revoke immediately invalidates both access_token and sibling id_token (even with warm cache)", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-r3-gap04-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 200, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } }
  });
  try {
    const peer = await registerLocal(inst, "r3dmpeer");
    const regRes = await fetch(`${inst.sidecarUrl}/internal/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-aither-sidecar-secret": inst.env.AITHER_SIDECAR_INTERNAL_SECRET
      },
      body: JSON.stringify({
        username: "r3oidcuser",
        email: "r3oidcuser@example.test",
        password: "SovereignPassword!2026",
        display_name: "R3 OIDC User",
        issue_session: false
      })
    });
    assert.equal(regRes.status, 201);

    const startRes = await fetch(`${inst.origin}/auth/aitherium/start`, {
      method: "POST",
      headers: { origin: inst.origin, "content-type": "application/x-www-form-urlencoded" },
      body: "age18=yes&terms=yes",
      redirect: "manual"
    });
    assert.equal(startRes.status, 303);
    const authUrl = new URL(startRes.headers.get("location"));
    const clientId = authUrl.searchParams.get("client_id");
    const redirectUri = authUrl.searchParams.get("redirect_uri");
    const state = crypto.randomBytes(16).toString("base64url");
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

    // Authorize WITHOUT nonce (matching real client / test_tier2_security_adversarial.py)
    const getAuth = await fetch(
      `${inst.sidecarUrl}/oidc/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent("openid profile email offline_access")}&state=${encodeURIComponent(state)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`
    );
    assert.equal(getAuth.status, 200);
    const csrfCookie = extractCookie(getAuth, "aither_oidc_csrf");
    const csrfMatch = /name="csrf_token" value="([^"]+)"/.exec(await getAuth.text());
    assert.ok(csrfMatch);

    const postAuth = await fetch(`${inst.sidecarUrl}/oidc/authorize`, {
      method: "POST",
      headers: { origin: inst.sidecarUrl, cookie: csrfCookie, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        action: "login",
        username: "r3oidcuser",
        password: "SovereignPassword!2026",
        csrf_token: csrfMatch[1],
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid profile email offline_access",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256"
      }).toString(),
      redirect: "manual"
    });
    assert.equal(postAuth.status, 303);
    const code = new URL(postAuth.headers.get("location")).searchParams.get("code");
    assert.ok(code);

    const tokRes = await fetch(`${inst.sidecarUrl}/oidc/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier
      }).toString()
    });
    assert.equal(tokRes.status, 200);
    const tokData = await tokRes.json();
    assert.ok(tokData.access_token && tokData.id_token && tokData.refresh_token);

    // Before revoke: both access_token and id_token work for read (and warm BEARER_VERIFY_CACHE)
    for (const tok of [tokData.access_token, tokData.id_token]) {
      const meRes = await fetch(`${inst.origin}/api/me`, { headers: { authorization: `Bearer ${tok}` } });
      assert.equal(meRes.status, 200);
      assert.equal((await meRes.json()).user.login, "r3oidcuser");
      const wrRes = await fetch(`${inst.origin}/api/projects`, {
        method: "POST",
        headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" },
        body: JSON.stringify({ name: "Blocked OIDC Write" })
      });
      assert.equal(wrRes.status, 403);
      assert.equal((await wrRes.json()).error.code, "insufficient_scope");
    }

    // Create a private DM conversation with r3oidcuser
    const dmStart = await peer.api("POST", "/api/dms/start", { to_login: "r3oidcuser" });
    assert.equal(dmStart.status, 201);
    const convId = (await dmStart.json()).conversation.id;
    assert.equal((await peer.api("POST", `/api/dms/${convId}/messages`, { body: "Confidential DM" })).status, 201);
    assert.equal(
      (await fetch(`${inst.origin}/api/dms/${convId}/messages`, { headers: { authorization: `Bearer ${tokData.id_token}` } })).status,
      200
    );

    // Revoke access_token via /oidc/revoke
    const revRes = await fetch(`${inst.sidecarUrl}/oidc/revoke`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, token: tokData.access_token }).toString()
    });
    assert.equal(revRes.status, 200);
    assert.equal((await revRes.json()).revoked, true);

    // Both access_token AND sibling id_token MUST be immediately rejected
    for (const tok of [tokData.access_token, tokData.id_token]) {
      const meAfter = await (await fetch(`${inst.origin}/api/me`, {
        headers: { authorization: `Bearer ${tok}` }
      })).json();
      assert.equal(meAfter.user, null);
      const dmAfter = await fetch(`${inst.origin}/api/dms/${convId}/messages`, {
        headers: { authorization: `Bearer ${tok}` }
      });
      assert.equal(dmAfter.status, 401);
    }

    // Sibling refresh_token must also be rejected
    const refAfter = await fetch(`${inst.sidecarUrl}/oidc/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokData.refresh_token,
        client_id: clientId
      }).toString()
    });
    assert.equal(refAfter.status, 400);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("R3-GAP-05 & public/app.js:618: Teredo 2001::/32 & 2001:db8::/32 blocked in isForbiddenPublicHost, and pj.n escaped", () => {
  assert.equal(isForbiddenPublicHost("2001::1"), true);
  assert.equal(isForbiddenPublicHost("2001:0:4136:e378:8000:63bf:3fff:fdd2"), true);
  assert.equal(isForbiddenPublicHost("2001:db8::1"), true);
  assert.equal(isForbiddenPublicHost("2001:0db8:85a3::8a2e:370:7334"), true);
  assert.equal(isForbiddenPublicHost("2606:4700:4700::1111"), false);
  assert.equal(isForbiddenPublicHost("2001:4860:4860::8888"), false);

  const appJs = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  assert.equal(appJs.includes(`data-p="'+esc(pj.n)+'"`), true);
  assert.equal(appJs.includes(`data-p="'+pj.n+'"`), false);
});

test("R4-GAP-01: Non-owner lead cannot demote or unban peer lead or unban banned members via POST /members", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-r4-gap01-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 200, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } }
  });
  try {
    const owner1 = await registerLocal(inst, "r4owner1");
    const lead1 = await registerLocal(inst, "r4lead1");
    const lead2 = await registerLocal(inst, "r4lead2");
    const lead3 = await registerLocal(inst, "r4lead3");
    const mem1 = await registerLocal(inst, "r4mem1");
    const mem2 = await registerLocal(inst, "r4mem2");

    // Owner creates project and promotes lead1, lead2, lead3 + adds mem1
    const projRes = await owner1.api("POST", "/api/projects", {
      name: "R4 Lead Guard",
      slug: "r4-lead-guard",
      visibility: "public"
    });
    assert.equal(projRes.status, 201);
    for (const login of ["r4lead1", "r4lead2", "r4lead3"]) {
      assert.equal(
        (await owner1.api("POST", "/api/projects/r4-lead-guard/members", { login, role: "lead" })).status,
        201
      );
    }
    assert.equal(
      (await owner1.api("POST", "/api/projects/r4-lead-guard/members", { login: "r4mem1", role: "member" })).status,
      201
    );

    // Owner bans lead3 and mem1
    assert.equal((await owner1.api("POST", "/api/projects/r4-lead-guard/members/r4lead3/ban", {})).status, 200);
    assert.equal((await owner1.api("POST", "/api/projects/r4-lead-guard/members/r4mem1/ban", {})).status, 200);
    assert.equal((await lead3.api("GET", "/api/projects/r4-lead-guard/docs")).status, 403);
    assert.equal((await mem1.api("GET", "/api/projects/r4-lead-guard/docs")).status, 403);

    // 1. Non-owner lead1 receives 403 on POST /members targeting active lead2 and owner-banned lead3
    assert.equal(
      (await lead1.api("POST", "/api/projects/r4-lead-guard/members", { login: "r4lead2", role: "member" })).status,
      403
    );
    assert.equal(
      (await lead1.api("POST", "/api/projects/r4-lead-guard/members", { login: "r4lead3", role: "contributor" })).status,
      403
    );
    // Non-owner lead1 also receives 403 trying to unban owner-banned mem1 via POST or DELETE+POST
    assert.equal(
      (await lead1.api("POST", "/api/projects/r4-lead-guard/members", { login: "r4mem1", role: "member" })).status,
      403
    );
    assert.equal(
      (await lead1.api("DELETE", "/api/projects/r4-lead-guard/members/r4mem1")).status,
      403
    );

    // 2. lead2 retains lead role (subsequent lead1 /ban still returns 403) and lead3 + mem1 remain banned (403 on /docs)
    assert.equal(
      (await lead1.api("POST", "/api/projects/r4-lead-guard/members/r4lead2/ban", {})).status,
      403
    );
    assert.equal((await lead3.api("GET", "/api/projects/r4-lead-guard/docs")).status, 403);
    assert.equal((await mem1.api("GET", "/api/projects/r4-lead-guard/docs")).status, 403);

    // Legitimate non-owner lead workflow still works: lead1 can add fresh non-banned user mem2 as contributor
    assert.equal(
      (await lead1.api("POST", "/api/projects/r4-lead-guard/members", { login: "r4mem2", role: "contributor" })).status,
      201
    );
    assert.equal((await mem2.api("GET", "/api/projects/r4-lead-guard/docs")).status, 200);

    // 3. Project owner still succeeds (200/201) when modifying/unbanning a lead
    assert.equal(
      (await owner1.api("POST", "/api/projects/r4-lead-guard/members", { login: "r4lead2", role: "contributor" })).status,
      201
    );
    assert.equal(
      (await owner1.api("POST", "/api/projects/r4-lead-guard/members", { login: "r4lead3", role: "lead" })).status,
      201
    );
    assert.equal((await lead3.api("GET", "/api/projects/r4-lead-guard/docs")).status, 200);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function decodeWsFrames(buf) {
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
    } else if (len === 127) {
      if (pos + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(pos));
      pos += 8;
    }
    if (pos + len > buf.length) break;
    const raw = buf.subarray(pos, pos + len);
    frames.push({
      opcode,
      raw,
      closeCode: opcode === 0x8 && raw.length >= 2 ? raw.readUInt16BE(0) : null,
      text: opcode === 0x1 ? raw.toString("utf8") : ""
    });
    offset = pos + len;
  }
  return { frames, rest: buf.subarray(offset) };
}

function connectRawWs(inst, channelId, { cookie = "", extraHeaders = {} } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: inst.host, port: inst.port }, () => {
      const wsKey = crypto.randomBytes(16).toString("base64");
      let hdrs =
        `GET /ws/channels/${channelId} HTTP/1.1\r\n` +
        `Host: ${inst.host}:${inst.port}\r\n` +
        `Origin: ${inst.origin}\r\n`;
      if (cookie) hdrs += `Cookie: ${cookie}\r\n`;
      for (const [k, v] of Object.entries(extraHeaders)) {
        hdrs += `${k}: ${v}\r\n`;
      }
      hdrs +=
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${wsKey}\r\n` +
        `Sec-WebSocket-Version: 13\r\n\r\n`;
      sock.write(hdrs);
    });
    let handshakeDone = false;
    let rx = Buffer.alloc(0);
    const messages = [];
    const closeCodes = [];
    let closed = false;
    const closedWaiters = [];
    const msgWaiters = [];

    const client = {
      messages,
      closeCodes,
      get closed() {
        return closed;
      },
      waitForMessage(substr, timeoutMs = 3000) {
        if (messages.some((m) => m.includes(substr))) return Promise.resolve(true);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error(`Timed out waiting for WS message ${substr}; got=${JSON.stringify(messages)}`)), timeoutMs);
          msgWaiters.push({ substr, res, timer });
        });
      },
      waitForClose(timeoutMs = 3000) {
        if (closed) return Promise.resolve({ closed: true, closeCodes });
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error("Timed out waiting for WS close")), timeoutMs);
          closedWaiters.push({ res, timer });
        });
      },
      destroy() {
        sock.destroy();
      }
    };

    const markClosed = () => {
      if (closed) return;
      closed = true;
      for (const w of closedWaiters.splice(0)) {
        clearTimeout(w.timer);
        w.res({ closed: true, closeCodes });
      }
    };

    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error("Timed out waiting for WS 101 handshake"));
    }, 5000);

    sock.on("data", (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      if (!handshakeDone) {
        const idx = rx.indexOf("\r\n\r\n");
        if (idx === -1) return;
        clearTimeout(timer);
        const head = rx.subarray(0, idx).toString("utf8");
        const m = /^HTTP\/1\.[01]\s+(\d{3})/.exec(head);
        const status = m ? Number(m[1]) : 0;
        if (status !== 101) {
          sock.destroy();
          reject(new Error(`Expected 101 Switching Protocols, got ${status}`));
          return;
        }
        handshakeDone = true;
        rx = rx.subarray(idx + 4);
        resolve(client);
      }
      if (handshakeDone && rx.length > 0) {
        const parsed = decodeWsFrames(rx);
        rx = parsed.rest;
        for (const f of parsed.frames) {
          if (f.opcode === 0x1) {
            messages.push(f.text);
            for (let i = msgWaiters.length - 1; i >= 0; i--) {
              if (f.text.includes(msgWaiters[i].substr)) {
                const w = msgWaiters.splice(i, 1)[0];
                clearTimeout(w.timer);
                w.res(true);
              }
            }
          } else if (f.opcode === 0x8) {
            if (f.closeCode !== null) closeCodes.push(f.closeCode);
            markClosed();
          }
        }
      }
    });
    sock.on("end", markClosed);
    sock.on("close", markClosed);
    sock.on("error", (err) => {
      clearTimeout(timer);
      if (!handshakeDone) reject(err);
      markClosed();
    });
  });
}

test("R5-GAP-01: Active WebSocket & SSE connections are immediately evicted on ban, removal, private transition, and admin delete", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-r5-gap01-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 200, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } }
  });
  try {
    const admin = await registerLocal(inst, "r5admin");
    inst.env.SITE_ADMIN_LOGINS = "r5admin";
    const alice = await registerLocal(inst, "r5alice");
    const charlie = await registerLocal(inst, "r5charlie");
    const dave = await registerLocal(inst, "r5dave");
    const eve = await registerLocal(inst, "r5eve");

    // Alice creates a public open project
    const projRes = await alice.api("POST", "/api/projects", {
      name: "R5 WS Room",
      slug: "r5-ws-room",
      visibility: "public"
    });
    assert.equal(projRes.status, 201);
    const projData = await projRes.json();
    const genCh = projData.channels.find((c) => c.key === "general");

    // Charlie joins and connects WS (attempting to spoof x-openaw-user-id as alice's login/id, which MUST be stripped)
    assert.equal((await charlie.api("POST", "/api/projects/r5-ws-room/join", { coc: true })).status, 201);
    const aliceWs = await connectRawWs(inst, genCh.id, { cookie: alice.cookie });
    const charlieWs = await connectRawWs(inst, genCh.id, {
      cookie: charlie.cookie,
      extraHeaders: { "x-openaw-user-id": "spoofed_other_user" }
    });
    // Dave is an authenticated non-member viewer on the public project; anonymous socket also connects
    const daveWs = await connectRawWs(inst, genCh.id, { cookie: dave.cookie });
    const anonWs = await connectRawWs(inst, genCh.id);

    // 1. Before ban: everyone receives HELLO_BEFORE_BAN
    assert.equal(
      (await alice.api("POST", `/api/channels/${genCh.id}/messages`, { body: "HELLO_BEFORE_BAN" })).status,
      201
    );
    await Promise.all([
      aliceWs.waitForMessage("HELLO_BEFORE_BAN"),
      charlieWs.waitForMessage("HELLO_BEFORE_BAN"),
      daveWs.waitForMessage("HELLO_BEFORE_BAN"),
      anonWs.waitForMessage("HELLO_BEFORE_BAN")
    ]);

    // 2. Ban charlie -> charlie's WS closes immediately with 4003 & NEVER receives SECRET_AFTER_BAN
    assert.equal((await alice.api("POST", "/api/projects/r5-ws-room/members/r5charlie/ban", {})).status, 200);
    await charlieWs.waitForClose();
    assert.ok(charlieWs.closeCodes.includes(4003), `Expected close code 4003 for banned charlie, got ${JSON.stringify(charlieWs.closeCodes)}`);

    assert.equal(
      (await alice.api("POST", `/api/channels/${genCh.id}/messages`, { body: "SECRET_AFTER_BAN" })).status,
      201
    );
    await aliceWs.waitForMessage("SECRET_AFTER_BAN");
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(charlieWs.messages.some((m) => m.includes("SECRET_AFTER_BAN")), false);

    // 3. Eve joins -> receives broadcast -> Alice removes Eve -> Eve's WS closes immediately
    assert.equal((await eve.api("POST", "/api/projects/r5-ws-room/join", { coc: true })).status, 201);
    const eveWs = await connectRawWs(inst, genCh.id, { cookie: eve.cookie });
    assert.equal((await alice.api("POST", `/api/channels/${genCh.id}/messages`, { body: "HELLO_EVE" })).status, 201);
    await eveWs.waitForMessage("HELLO_EVE");
    assert.equal((await alice.api("DELETE", "/api/projects/r5-ws-room/members/r5eve")).status, 200);
    await eveWs.waitForClose();
    assert.ok(eveWs.closeCodes.includes(4003));
    assert.equal((await alice.api("POST", `/api/channels/${genCh.id}/messages`, { body: "SECRET_AFTER_REMOVE" })).status, 201);
    await aliceWs.waitForMessage("SECRET_AFTER_REMOVE");
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(eveWs.messages.some((m) => m.includes("SECRET_AFTER_REMOVE")), false);

    // 4. Alice switches project to private -> non-member daveWs and anonWs close immediately; owner aliceWs stays open!
    assert.equal((await alice.api("PATCH", "/api/projects/r5-ws-room", { visibility: "private" })).status, 200);
    await Promise.all([daveWs.waitForClose(), anonWs.waitForClose()]);
    assert.ok(daveWs.closeCodes.includes(4003));
    assert.ok(anonWs.closeCodes.includes(4003));
    assert.equal(aliceWs.closed, false);

    assert.equal(
      (await alice.api("POST", `/api/channels/${genCh.id}/messages`, { body: "SECRET_AFTER_BAN_AND_PRIVATE" })).status,
      201
    );
    await aliceWs.waitForMessage("SECRET_AFTER_BAN_AND_PRIVATE");
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(charlieWs.messages.some((m) => m.includes("SECRET_AFTER_BAN_AND_PRIVATE")), false);
    assert.equal(daveWs.messages.some((m) => m.includes("SECRET_AFTER_BAN_AND_PRIVATE")), false);
    assert.equal(anonWs.messages.some((m) => m.includes("SECRET_AFTER_BAN_AND_PRIVATE")), false);

    // 5. Admin deletes Eve while Eve has an active WS on another public project -> Eve's WS closes immediately
    const pub2Res = await alice.api("POST", "/api/projects", {
      name: "R5 Pub2",
      slug: "r5-pub2",
      visibility: "public"
    });
    assert.equal(pub2Res.status, 201);
    const pub2Gen = (await pub2Res.json()).channels.find((c) => c.key === "general");
    const eveWs2 = await connectRawWs(inst, pub2Gen.id, { cookie: eve.cookie });
    assert.equal((await admin.api("DELETE", "/api/admin/users/r5eve")).status, 200);
    await eveWs2.waitForClose();
    assert.ok(eveWs2.closeCodes.includes(4003));
    assert.equal(
      (await alice.api("POST", `/api/channels/${pub2Gen.id}/messages`, { body: "SECRET_AFTER_USER_DELETE" })).status,
      201
    );
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(eveWs2.messages.some((m) => m.includes("SECRET_AFTER_USER_DELETE")), false);

    // 6. Open SSE /stream closes with event: revoked if member is banned mid-wait
    assert.equal((await dave.api("POST", "/api/projects/r5-pub2/join", { coc: true })).status, 201);
    const ssePromise = dave.api("GET", "/api/projects/r5-pub2/stream?since=999999&wait_ms=4000");
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await alice.api("POST", "/api/projects/r5-pub2/members/r5dave/ban", {})).status, 200);
    await alice.api("POST", "/api/projects/r5-pub2/tasks", { title: "Secret Task During SSE" });
    const sseRes = await ssePromise;
    assert.equal(sseRes.status, 200);
    const sseText = await sseRes.text();
    assert.match(sseText, /event: revoked/);
    assert.equal(sseText.includes("Secret Task During SSE"), false);

    aliceWs.destroy();
    charlieWs.destroy();
    daveWs.destroy();
    anonWs.destroy();
    eveWs.destroy();
    eveWs2.destroy();
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("R5-GAP-02: Dotted logins (e.g. john.doe) succeed on POST /api/projects/:slug/members/:login/verify", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-t5-r5-gap02-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 200, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } }
  });
  try {
    const owner = await registerLocal(inst, "r5dotowner");
    const dotted = await registerLocal(inst, "john.doe", "john.doe@example.test");

    const projRes = await owner.api("POST", "/api/projects", {
      name: "R5 Dotted Verify",
      slug: "r5-dotted-verify",
      visibility: "private"
    });
    assert.equal(projRes.status, 201);

    assert.equal(
      (await owner.api("POST", "/api/projects/r5-dotted-verify/members", { login: dotted.login, role: "member" })).status,
      201
    );

    const verRes = await owner.api("POST", "/api/projects/r5-dotted-verify/members/john.doe/verify", {});
    assert.equal(verRes.status, 200, await verRes.clone().text());
    assert.equal((await verRes.json()).ok, true);

    const mems = await (await owner.api("GET", "/api/projects/r5-dotted-verify/members")).json();
    const jd = mems.members.find((m) => m.login === "john.doe");
    assert.ok(jd);
    assert.equal(jd.role, "contributor");
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
