// Security regression tests for OAW-M3: media upload/XSS/traversal/visibility, CSS/XSS spaces, SSRF, IDOR, CSRF, bans
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";

import { startLocalServer } from "../../src/local/server.js";

const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGPUqLjDAANMDEgANwcASogBhJGNKPIAAAAASUVORK5CYII=",
  "base64"
);
const VALID_GIF = Buffer.from(
  "R0lGODdhBAAEAIEAACh43AAAAAAAAAAAACwAAAAABAAEAAAICQABCBxIsCCAgAA7",
  "base64"
);

function extractCookie(res, name = "oaw_s") {
  const rawList = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const h of rawList) {
    const m = new RegExp(`^${name}=([^;]+)`).exec(h);
    if (m) return `${name}=${m[1]}`;
  }
  return "";
}

async function registerUser(inst, login) {
  const res = await fetch(`${inst.origin}/auth/local/register`, {
    method: "POST",
    headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
    body: JSON.stringify({
      login,
      email: `${login}@example.test`,
      password: "SovereignPassword!2026",
      display_name: login,
      age18: true,
      terms: true
    })
  });
  assert.equal(res.status, 201);
  const cookie = extractCookie(res);
  const api = (method, urlPath, body, extraHeaders = {}) =>
    fetch(`${inst.origin}${urlPath}`, {
      method,
      headers: {
        origin: inst.origin,
        "x-openaw-csrf": "1",
        cookie,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...extraHeaders
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  const upload = (filename, bytes, contentType, fields = {}, extraHeaders = {}) => {
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: contentType }), filename);
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    return fetch(`${inst.origin}/api/media/upload`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", cookie, ...extraHeaders },
      body: fd
    });
  };
  return { login, cookie, api, upload };
}

test("OAW-M3 Security: Upload guard rejects SVG/HTML/polyglot/MZ/ELF (415), >10MB (413), >16MB server cap (413), and traversal", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-m3-sec1-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 200, periodSec: 60 } }
  });
  try {
    const alice = await registerUser(inst, "sec_alice");

    // 1. Dangerous / polyglot payloads rejected with 415
    assert.equal(
      (await alice.upload("evil.svg", Buffer.from('<svg onload="alert(1)"><script>alert(1)</script></svg>'), "image/svg+xml")).status,
      415
    );
    assert.equal(
      (await alice.upload("fake.png", Buffer.from("<!doctype html><html><script>alert(1)</script></html>"), "image/png")).status,
      415
    );
    assert.equal(
      (await alice.upload("poly.gif", Buffer.concat([Buffer.from("GIF89a<script>alert(1)</script>"), VALID_GIF.subarray(6)]), "image/gif")).status,
      415
    );
    assert.equal(
      (await alice.upload("evil.exe", Buffer.concat([Buffer.from("MZ\x90\x00"), Buffer.alloc(64)]), "application/octet-stream")).status,
      415
    );
    assert.equal(
      (await alice.upload("bin.elf", Buffer.concat([Buffer.from("\x7fELF"), Buffer.alloc(64)]), "application/octet-stream")).status,
      415
    );

    // 2. >10 MB rejected with 413
    const over10Mb = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n"), Buffer.alloc(10 * 1024 * 1024 + 1024)]);
    assert.equal((await alice.upload("huge.png", over10Mb, "image/png")).status, 413);

    // 3. >16 MB rejected cleanly by local server with 413 (not 500)
    const over16Mb = await fetch(`${inst.origin}/api/media/upload`, {
      method: "POST",
      headers: {
        origin: inst.origin,
        "x-openaw-csrf": "1",
        cookie: alice.cookie,
        "content-type": "multipart/form-data; boundary=----b"
      },
      body: Buffer.alloc(16 * 1024 * 1024 + 512, 0x41)
    });
    assert.equal(over16Mb.status, 413);

    // 4. Existing 64 KB JSON cap & 256 KB MCP cap remain enforced
    const bigJsonRes = await alice.api("POST", "/api/projects", { name: "Big", description: "x".repeat(70000) });
    assert.equal(bigJsonRes.status, 413);

    // 5. Filename traversal sanitized and path traversal blocked
    const travUp = await alice.upload("../../evil.png", VALID_PNG, "image/png");
    assert.equal(travUp.status, 201);
    const travMeta = await travUp.json();
    assert.equal(travMeta.filename.includes(".."), false);
    const travGet = await alice.api("GET", "/api/media/../../etc/passwd");
    assert.ok([400, 403, 404].includes(travGet.status));

    // 6. Missing CSRF blocked on media upload
    const fd = new FormData();
    fd.append("file", new Blob([VALID_PNG], { type: "image/png" }), "nocsrf.png");
    const noCsrf = await fetch(`${inst.origin}/api/media/upload`, {
      method: "POST",
      headers: { origin: inst.origin, cookie: alice.cookie },
      body: fd
    });
    assert.equal(noCsrf.status, 403);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("OAW-M3 Security: Visibility isolation, CSS/XSS space rejection, poster-only review, SSRF URLs, invalid votes/reactions, and bans", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-m3-sec2-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 200, periodSec: 60 } }
  });
  try {
    const admin = await registerUser(inst, "secadmin");
    inst.env.SITE_ADMIN_LOGINS = "secadmin";
    const alice = await registerUser(inst, "sec_a");
    const bob = await registerUser(inst, "sec_b");
    const eve = await registerUser(inst, "sec_e");

    // 1. Private & project-scoped media isolation + non-owner delete blocked
    const privMedia = await (await alice.upload("priv.png", VALID_PNG, "image/png", { visibility: "private" })).json();
    assert.equal((await eve.api("GET", privMedia.url)).status, 404);
    assert.equal((await fetch(`${inst.origin}${privMedia.url}`)).status, 404);
    assert.equal((await eve.api("DELETE", privMedia.url)).status, 403);

    await alice.api("POST", "/api/projects", { name: "Priv Media Proj", slug: "priv-med", visibility: "private" });
    await alice.api("POST", "/api/projects/priv-med/members", { login: bob.login, role: "member" });
    const projMedia = await (await alice.upload("proj.png", VALID_PNG, "image/png", { visibility: "project", project_slug: "priv-med" })).json();
    assert.equal((await bob.api("GET", projMedia.url)).status, 200);
    assert.equal((await eve.api("GET", projMedia.url)).status, 404);

    // 2. CSS/XSS rejection on personal spaces + private space + guestbook ownership
    assert.equal((await alice.api("PUT", "/api/me/space", { accent_color: "red; background:url(//evil)" })).status, 400);
    assert.equal((await alice.api("PUT", "/api/me/space", { bg_color: "#zzzzzz" })).status, 400);
    assert.equal((await alice.api("PUT", "/api/me/space", { title: "<script>alert(1)</script>" })).status, 400);
    assert.equal((await alice.api("PUT", "/api/me/space", { custom_bio_md: "<style>body{display:none}</style>" })).status, 400);
    assert.equal((await alice.api("PUT", "/api/me/space", { featured_media_id: privMedia.id, visibility: "private" })).status, 200);
    assert.equal((await eve.api("GET", `/api/spaces/user/${alice.login}`)).status, 404);
    assert.equal((await eve.api("POST", `/api/spaces/user/${alice.login}/guestbook`, { body: "Hi" })).status, 404);

    await alice.api("PUT", "/api/me/space", { visibility: "public" });
    const gb = await (await eve.api("POST", `/api/spaces/user/${alice.login}/guestbook`, { body: "Public sign" })).json();
    assert.equal((await bob.api("DELETE", `/api/spaces/user/${alice.login}/guestbook/${gb.entry.id}`)).status, 403);

    // 3. Friend/connection boundaries & friends-only post isolation
    assert.equal((await alice.api("POST", "/api/friends/request", { login: alice.login })).status, 400);
    const fr = await (await alice.api("POST", "/api/friends/request", { login: bob.login })).json();
    assert.equal((await eve.api("POST", `/api/friends/requests/${fr.request.id}/accept`, {})).status, 403);
    assert.equal((await bob.api("POST", `/api/friends/requests/${fr.request.id}/cancel`, {})).status, 403);
    assert.equal((await eve.api("POST", `/api/friends/requests/${fr.request.id}/cancel`, {})).status, 403);

    const frPost = await (await alice.api("POST", "/api/feed/posts", { body: "Secret", visibility: "friends" })).json();
    assert.equal((await eve.api("GET", `/api/feed/posts/${frPost.post.id}`)).status, 404);
    assert.equal((await eve.api("PATCH", `/api/feed/posts/${frPost.post.id}`, { body: "Tamper" })).status, 403);
    assert.equal((await eve.api("DELETE", `/api/feed/posts/${frPost.post.id}`)).status, 403);

    // 4. Invalid reaction emojis & votes & SQLi sort probes
    for (const badEmoji of ["<script>", "x".repeat(40), "not_allowed"]) {
      assert.equal((await alice.api("POST", `/api/feed/posts/${frPost.post.id}/react`, { emoji: badEmoji })).status, 400);
    }
    const pubProj = await (await alice.api("POST", "/api/projects", { name: "Sec Forum", slug: "sec-forum", visibility: "public" })).json();
    const rfcCh = pubProj.channels.find((c) => c.key === "rfcs");
    const thrId = (await (await alice.api("POST", `/api/channels/${rfcCh.id}/threads`, { title: "Sec Thread", body: "B", tags: ["RFC"] })).json()).thread.id;
    for (const badDir of [2, -99, "up"]) {
      assert.equal((await alice.api("POST", `/api/threads/${thrId}/vote`, { dir: badDir })).status, 400);
    }
    const sqliSort = await alice.api("GET", `/api/channels/${rfcCh.id}/threads?sort=invalid';DROP%20TABLE%20threads;--`);
    assert.equal(sqliSort.status, 200);

    // 4b. Fail-closed 503 if sidecar URL is unconfigured or unreachable on media upload
    const savedSidecarUrl = inst.env.AITHER_SIDECAR_URL;
    try {
      inst.env.AITHER_SIDECAR_URL = "";
      assert.equal((await alice.upload("failclosed.png", VALID_PNG, "image/png")).status, 503);
    } finally {
      inst.env.AITHER_SIDECAR_URL = savedSidecarUrl;
    }

    // 4c. 256 KB MCP body cap intact alongside 10 MB media uploads
    const tokRes = await (await alice.api("POST", "/api/tokens", { name: "SecTok", scopes: "read write" })).json();
    const bigMcp = await fetch(`${inst.origin}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${tokRes.token}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "x".repeat(270 * 1024) } })
    });
    assert.equal(bigMcp.status, 413);

    // 5. F7: Malformed profile JSON, poster-only applicant review, opportunity SSRF URLs
    assert.equal((await alice.api("PUT", "/api/me/profile", { experience_json: "not-an-array" })).status, 400);
    assert.equal((await alice.api("PUT", "/api/me/profile", { education_json: Array.from({ length: 30 }, () => ({ school: "x".repeat(5000) })) })).status, 400);
    assert.equal((await alice.api("PUT", "/api/me/profile", { experience_json: [{ company: "X", url: "javascript:alert(1)" }] })).status, 400);

    for (const badUrl of [
      "javascript:alert(1)",
      "http://127.0.0.1/admin",
      "https://127.0.0.1/admin",
      "https://localhost/admin",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.1/internal",
      "https://192.168.1.1/router"
    ]) {
      assert.equal((await alice.api("POST", "/api/opportunities", { kind: "job", title: "Bad", external_url: badUrl })).status, 400);
    }

    const opp = await (await alice.api("POST", "/api/opportunities", { kind: "job", title: "Sec Eng", project_slug: "openaw" })).json();
    const app = await (await bob.api("POST", `/api/opportunities/${opp.opportunity.id}/apply`, { note: "Hi" })).json();
    assert.equal((await bob.api("GET", `/api/opportunities/${opp.opportunity.id}/applications`)).status, 403);
    assert.equal((await eve.api("GET", `/api/opportunities/${opp.opportunity.id}/applications`)).status, 403);
    assert.equal((await eve.api("PATCH", `/api/opportunities/${opp.opportunity.id}/applications/${app.application.id}`, { status: "accepted" })).status, 403);
    assert.equal((await alice.api("PATCH", `/api/opportunities/${opp.opportunity.id}`, { status: "closed" })).status, 200);
    assert.equal((await eve.api("POST", `/api/opportunities/${opp.opportunity.id}/apply`, { note: "Late" })).status, 400);

    // 6. Deleted/banned user blocked from M3 endpoints
    assert.equal((await admin.api("DELETE", `/api/admin/users/${eve.login}`)).status, 200);
    assert.equal((await eve.upload("x.png", VALID_PNG, "image/png")).status, 401);
    assert.equal((await eve.api("PUT", "/api/me/space", { title: "Nope" })).status, 401);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function buildLatePngPolyglot(payloadText) {
  const chunkType = Buffer.from("tEXt", "ascii");
  const chunkData = Buffer.concat([Buffer.from("Comment\0", "ascii"), Buffer.alloc(640, 0x41), Buffer.from(payloadText, "ascii")]);
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(chunkData.length, 0);
  const crcVal = zlib.crc32(Buffer.concat([chunkType, chunkData])) >>> 0;
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);
  const textChunk = Buffer.concat([lenBuf, chunkType, chunkData, crcBuf]);
  return Buffer.concat([VALID_PNG.subarray(0, VALID_PNG.length - 12), textChunk, VALID_PNG.subarray(VALID_PNG.length - 12)]);
}

function buildLateGifPolyglot(payloadText) {
  const gif89a = Buffer.concat([Buffer.from("GIF89a", "ascii"), VALID_GIF.subarray(6)]);
  const padBlock = Buffer.concat([Buffer.from([220]), Buffer.alloc(220, 0x41)]);
  const payloadBuf = Buffer.from(payloadText, "ascii");
  const commentExt = Buffer.concat([
    Buffer.from([0x21, 0xfe]),
    padBlock,
    padBlock,
    padBlock,
    Buffer.from([payloadBuf.length]),
    payloadBuf,
    Buffer.from([0x00])
  ]);
  return Buffer.concat([gif89a.subarray(0, gif89a.length - 1), commentExt, Buffer.from(";", "ascii")]);
}

function collectFilesRecursive(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...collectFilesRecursive(full));
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

test("OAW-M3 Security R2: IPv6 SSRF, cross-user private media feed attach, profile SSRF, late polyglots, space XSS, banned media, muted react, and blob cleanup", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-m3-sec-r2-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } }
  });
  try {
    const admin = await registerUser(inst, "r2admin");
    inst.env.SITE_ADMIN_LOGINS = "r2admin";
    const alice = await registerUser(inst, "r2_alice");
    const bob = await registerUser(inst, "r2_bob");
    const charlie = await registerUser(inst, "r2_charlie");

    // 1. IPv6 SSRF bypass regression across opportunities & feed posts (POST & PATCH)
    const oppOk = await (await alice.api("POST", "/api/opportunities", {
      kind: "job",
      title: "Valid Opp",
      external_url: "https://example.org/jobs/valid"
    })).json();
    const feedOk = await (await alice.api("POST", "/api/feed/posts", {
      body: "Valid post",
      link_url: "https://example.org/blog"
    })).json();

    const ipv6SsrfUrls = [
      "https://[::127.0.0.1]/x",
      "https://[::7f00:1]/x",
      "https://[0:0:0:0:0:0:127.0.0.1]/x",
      "https://[100::1]/x",
      "https://[::ffff:169.254.169.254]/x",
      "https://[2002:7f00:1::1]/x",
      "https://[64:ff9b::127.0.0.1]/x",
      "https://[::]/x",
      "https://[::1]/x",
      "https://[fc00::1]/x",
      "https://[fe80::1]/x"
    ];
    for (const badUrl of ipv6SsrfUrls) {
      assert.equal(
        (await alice.api("POST", "/api/opportunities", { kind: "job", title: "SSRF", external_url: badUrl })).status,
        400,
        `POST /api/opportunities must reject ${badUrl}`
      );
      assert.equal(
        (await alice.api("PATCH", `/api/opportunities/${oppOk.opportunity.id}`, { external_url: badUrl })).status,
        400,
        `PATCH /api/opportunities must reject ${badUrl}`
      );
      assert.equal(
        (await alice.api("POST", "/api/feed/posts", { body: "SSRF", link_url: badUrl })).status,
        400,
        `POST /api/feed/posts link_url must reject ${badUrl}`
      );
      assert.equal(
        (await alice.api("POST", "/api/feed/posts", { body: "SSRF", media_url: badUrl })).status,
        400,
        `POST /api/feed/posts media_url must reject ${badUrl}`
      );
      assert.equal(
        (await alice.api("PATCH", `/api/feed/posts/${feedOk.post.id}`, { link_url: badUrl })).status,
        400,
        `PATCH /api/feed/posts link_url must reject ${badUrl}`
      );
      assert.equal(
        (await alice.api("PATCH", `/api/feed/posts/${feedOk.post.id}`, { media_url: badUrl })).status,
        400,
        `PATCH /api/feed/posts media_url must reject ${badUrl}`
      );
    }

    // 2. Cross-user private /api/media/:id attachment in feed posts rejected; owner friends-only & cross-user public allowed
    const bobPrivate = await (await bob.upload("bob-priv.png", VALID_PNG, "image/png", { visibility: "private" })).json();
    const bobFriends = await (await bob.upload("bob-fr.png", VALID_PNG, "image/png", { visibility: "friends" })).json();
    const bobPublic = await (await bob.upload("bob-pub.png", VALID_PNG, "image/png", { visibility: "public" })).json();

    assert.equal(
      (await alice.api("POST", "/api/feed/posts", { body: "Steal priv", media_url: bobPrivate.url })).status,
      403
    );
    assert.equal(
      (await alice.api("POST", "/api/feed/posts", { body: "Steal fr", media_url: bobFriends.url })).status,
      403
    );
    assert.equal(
      (await alice.api("PATCH", `/api/feed/posts/${feedOk.post.id}`, { media_url: bobPrivate.url })).status,
      403
    );
    assert.equal(
      (await alice.api("POST", "/api/feed/posts", { body: "Missing", media_url: "/api/media/med_does_not_exist_1234" })).status,
      400
    );
    // Owner attaching own friends media to own friends post still works (T3-12)
    assert.equal(
      (await bob.api("POST", "/api/feed/posts", { body: "My friends pic", visibility: "friends", media_url: bobFriends.url })).status,
      201
    );
    // Attaching another user's public media works
    assert.equal(
      (await alice.api("POST", "/api/feed/posts", { body: "Share public pic", media_url: bobPublic.url })).status,
      201
    );

    // 3. PUT /api/me/profile SSRF URLs rejected (400) while valid https:// URLs pass (200)
    for (const badProfUrl of [
      "https://127.0.0.1/internal",
      "https://169.254.169.254/latest/meta-data",
      "https://[::127.0.0.1]/x",
      "https://10.0.0.1/admin"
    ]) {
      assert.equal((await alice.api("PUT", "/api/me/profile", { website_url: badProfUrl })).status, 400);
      assert.equal((await alice.api("PUT", "/api/me/profile", { experience_json: [{ title: "Eng", url: badProfUrl }] })).status, 400);
      assert.equal((await alice.api("PUT", "/api/me/profile", { education_json: [{ school: "Uni", url: badProfUrl }] })).status, 400);
      assert.equal((await alice.api("PUT", "/api/me/profile", { certifications_json: [{ name: "Cert", credential_url: badProfUrl }] })).status, 400);
    }
    assert.equal(
      (await alice.api("PUT", "/api/me/profile", {
        website_url: "https://example.org/alice",
        experience_json: [{ company: "Example", url: "https://example.com/team" }]
      })).status,
      200
    );

    // 4. Late-byte (>512B) PNG & GIF <script> polyglots rejected (415)
    assert.equal(
      (await alice.upload("late.png", buildLatePngPolyglot("<script>alert(1)</script>"), "image/png")).status,
      415
    );
    assert.equal(
      (await alice.upload("late.gif", buildLateGifPolyglot("<script>alert(1)</script>"), "image/gif")).status,
      415
    );

    // 5. XSS_SPACE_RE blocks <link>, <base>, <meta>, <form>, <img>, <video>, <audio>, srcdoc=, data:text/html
    for (const badMarkup of [
      '<link rel="stylesheet" href="https://evil.com/x.css">',
      '<base href="https://evil.com/">',
      '<meta http-equiv="refresh" content="0;url=https://evil.com">',
      '<form action="https://evil.com/steal"><input></form>',
      '<img src="https://evil.com/p.png">',
      '<video src="https://evil.com/v.mp4">',
      '<audio src="https://evil.com/a.mp3">',
      '<div srcdoc="x">',
      'data:text/html,<script>alert(1)</script>'
    ]) {
      assert.equal(
        (await alice.api("PUT", "/api/me/space", { custom_bio_md: badMarkup })).status,
        400,
        `PUT /api/me/space must reject ${badMarkup}`
      );
      assert.equal(
        (await bob.api("POST", `/api/spaces/user/${alice.login}/guestbook`, { body: badMarkup })).status,
        400,
        `Guestbook must reject ${badMarkup}`
      );
    }

    // 6. Banned owner's public media returns 404
    const charliePub = await (await charlie.upload("charlie-pub.png", VALID_PNG, "image/png", { visibility: "public" })).json();
    assert.equal((await alice.api("GET", charliePub.url)).status, 200);
    await inst.env.DB
      .prepare("UPDATE users SET banned_at = ? WHERE LOWER(login) = LOWER(?)")
      .bind(new Date().toISOString(), charlie.login)
      .run();
    assert.equal((await alice.api("GET", charliePub.url)).status, 404);
    assert.equal((await fetch(`${inst.origin}${charliePub.url}`)).status, 404);

    // 7. Muted project member cannot react on threads or messages (403)
    const projRes = await (await alice.api("POST", "/api/projects", { name: "Mute React Proj", slug: "mute-react", visibility: "public" })).json();
    const rfcCh = projRes.channels.find((c) => c.key === "rfcs");
    const genCh = projRes.channels.find((c) => c.key === "general");
    assert.equal((await bob.api("POST", "/api/projects/mute-react/join", { coc: true })).status, 201);
    const thrId = (await (await alice.api("POST", `/api/channels/${rfcCh.id}/threads`, { title: "Mute Test", body: "B", tags: ["RFC"] })).json()).thread.id;
    const msgId = (await (await alice.api("POST", `/api/channels/${genCh.id}/messages`, { body: "Hi" })).json()).message.id;
    assert.equal((await bob.api("POST", `/api/threads/${thrId}/react`, { emoji: "like" })).status, 200);
    assert.equal((await bob.api("POST", `/api/messages/${msgId}/react`, { emoji: "like" })).status, 200);
    const bobUser = await inst.env.DB.prepare("SELECT id FROM users WHERE login = ?").bind(bob.login).first();
    const muteProj = await inst.env.DB.prepare("SELECT id FROM projects WHERE slug = ?").bind("mute-react").first();
    await inst.env.DB
      .prepare("UPDATE memberships SET muted_until = ? WHERE project_id = ? AND user_id = ?")
      .bind(new Date(Date.now() + 3600_000).toISOString(), muteProj.id, bobUser.id)
      .run();
    assert.equal((await bob.api("POST", `/api/threads/${thrId}/react`, { emoji: "rocket" })).status, 403);
    assert.equal((await bob.api("POST", `/api/messages/${msgId}/react`, { emoji: "rocket" })).status, 403);

    // 8. DELETE /api/admin/users/:login unlinks physical media blobs from disk
    const tmpU = await registerUser(inst, "r2_blob_user");
    const tmpUp = await (await tmpU.upload("cleanup.png", VALID_PNG, "image/png", { visibility: "public" })).json();
    const mediaDir = path.join(tmp, "media");
    const filesBefore = collectFilesRecursive(mediaDir);
    assert.ok(filesBefore.some((f) => f.includes(tmpUp.id)), "Expected uploaded blob file on disk before user delete");

    assert.equal((await admin.api("DELETE", `/api/admin/users/${tmpU.login}`)).status, 200);
    const filesAfter = collectFilesRecursive(mediaDir);
    const orphanedBlobOnDisk = filesAfter.some((f) => f.includes(tmpUp.id));
    assert.equal(orphanedBlobOnDisk, false, "Expected physical media blob to be unlinked on admin user delete");
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
