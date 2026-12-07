// Integration tests for OAW-M3: Four-Pillar Backend Completion & Self-Hosted Media Engine
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { startLocalServer } from "../../src/local/server.js";

const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGPUqLjDAANMDEgANwcASogBhJGNKPIAAAAASUVORK5CYII=",
  "base64"
);
const VALID_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDKooor7g+UP//Z",
  "base64"
);
const VALID_WEBP = Buffer.from(
  "UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoEAAQAAUAmJaACdLoB+AADsAD+645f/YO/nAfnAf0wf/n5l8t++MwA",
  "base64"
);
const VALID_GIF = Buffer.from(
  "R0lGODdhBAAEAIEAACh43AAAAAAAAAAAACwAAAAABAAEAAAICQABCBxIsCCAgAA7",
  "base64"
);

function makeValidMp3(sizeBytes = 512) {
  const header = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10]);
  const frame = Buffer.alloc(Math.max(4, sizeBytes - header.length), 0);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0x00;
  return Buffer.concat([header, frame]);
}

function makeValidMp4() {
  const ftypPayload = Buffer.from("isom\x00\x00\x02\x00isomiso2mp41", "latin1");
  const ftyp = Buffer.alloc(8 + ftypPayload.length);
  ftyp.writeUInt32BE(ftyp.length, 0);
  ftyp.write("ftyp", 4, "ascii");
  ftypPayload.copy(ftyp, 8);
  const free = Buffer.alloc(72);
  free.writeUInt32BE(free.length, 0);
  free.write("free", 4, "ascii");
  return Buffer.concat([ftyp, free]);
}

function extractCookie(res, name = "oaw_s") {
  const rawList = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const h of rawList) {
    const m = new RegExp(`^${name}=([^;]+)`).exec(h);
    if (m) return `${name}=${m[1]}`;
  }
  return "";
}

async function registerUser(inst, login, email) {
  const res = await fetch(`${inst.origin}/auth/local/register`, {
    method: "POST",
    headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
    body: JSON.stringify({
      login,
      email: email || `${login}@example.test`,
      password: "SovereignPassword!2026",
      display_name: login,
      age18: true,
      terms: true
    })
  });
  assert.equal(res.status, 201, `Register ${login} failed: ${await res.clone().text()}`);
  const cookie = extractCookie(res);
  assert.ok(cookie, "Expected oaw_s cookie");
  const api = (method, urlPath, body) =>
    fetch(`${inst.origin}${urlPath}`, {
      method,
      headers: {
        origin: inst.origin,
        "x-openaw-csrf": "1",
        cookie,
        ...(body !== undefined ? { "content-type": "application/json" } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  const upload = (filename, bytes, contentType, fields = {}) => {
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: contentType }), filename);
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    return fetch(`${inst.origin}/api/media/upload`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", cookie },
      body: fd
    });
  };
  return { login, cookie, api, upload };
}

test("OAW-M3 Integration: Full 4-pillar backend lifecycle + live sidecar media engine + Range 206 + admin local delete", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-m3-int-"));
  const inst = await startLocalServer({
    port: 0,
    sidecarPort: 0,
    dataDir: tmp,
    siteAdminLogins: "",
    rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 200, periodSec: 60 } }
  });

  try {
    const admin = await registerUser(inst, "m3admin");
    inst.env.SITE_ADMIN_LOGINS = "m3admin";
    const alice = await registerUser(inst, "m3alice");
    const bob = await registerUser(inst, "m3bob");
    const eve = await registerUser(inst, "m3eve");
    const tempUser = await registerUser(inst, "m3temp");

    // 1. Self-Hosted Media Engine across PNG, JPEG, WebP, GIF, MP3, MP4 + Range 206 + Delete
    const mp3Bytes = makeValidMp3(512);
    const mediaCases = [
      ["pic.png", VALID_PNG, "image/png"],
      ["pic.jpg", VALID_JPEG, "image/jpeg"],
      ["pic.webp", VALID_WEBP, "image/webp"],
      ["pic.gif", VALID_GIF, "image/gif"],
      ["song.mp3", mp3Bytes, "audio/mpeg"],
      ["clip.mp4", makeValidMp4(), "video/mp4"]
    ];
    const uploadedIds = {};
    for (const [fname, bytes, mime] of mediaCases) {
      const upRes = await alice.upload(fname, bytes, mime, { visibility: "public" });
      assert.equal(upRes.status, 201, `Upload ${fname} failed`);
      const meta = await upRes.json();
      assert.equal(meta.mime_type, mime);
      assert.equal(meta.size_bytes, bytes.byteLength);
      assert.ok(meta.url.startsWith("/api/media/"));
      uploadedIds[fname] = meta;

      const getRes = await bob.api("GET", meta.url);
      assert.equal(getRes.status, 200);
      assert.equal(getRes.headers.get("x-content-type-options"), "nosniff");
      assert.equal(getRes.headers.get("content-security-policy"), "default-src 'none'");
      assert.equal(getRes.headers.get("cross-origin-resource-policy"), "same-origin");
      const gotBytes = Buffer.from(await getRes.arrayBuffer());
      assert.deepEqual(gotBytes, bytes);
    }

    // Range 206 & 416 on MP3
    const mp3Meta = uploadedIds["song.mp3"];
    const rngRes = await fetch(`${inst.origin}${mp3Meta.url}`, { headers: { Range: "bytes=0-15" } });
    assert.equal(rngRes.status, 206);
    assert.equal(rngRes.headers.get("content-range"), `bytes 0-15/${mp3Bytes.length}`);
    assert.deepEqual(Buffer.from(await rngRes.arrayBuffer()), mp3Bytes.subarray(0, 16));

    const badRngRes = await fetch(`${inst.origin}${mp3Meta.url}`, { headers: { Range: "bytes=99999-100000" } });
    assert.equal(badRngRes.status, 416);

    // Delete disposable PNG
    const delPng = await alice.upload("del.png", VALID_PNG, "image/png", { visibility: "public" });
    const delMeta = await delPng.json();
    assert.equal((await alice.api("DELETE", delMeta.url)).status, 200);
    assert.equal((await alice.api("GET", delMeta.url)).status, 404);

    // 2. F6 — Bidirectional Friends, Friends-Only Feed + /api/media, Comments, Multi-Reactions
    const frReqRes = await alice.api("POST", "/api/friends/request", { login: bob.login });
    assert.equal(frReqRes.status, 201);
    const frReqId = (await frReqRes.json()).request.id;

    const bobFriendsBefore = await (await bob.api("GET", "/api/friends")).json();
    assert.ok(bobFriendsBefore.incoming.some((r) => r.id === frReqId));
    assert.equal((await bob.api("POST", `/api/friends/requests/${frReqId}/accept`, {})).status, 200);

    // Decline & cancel paths
    const decReq = await (await alice.api("POST", "/api/friends/request", { login: eve.login })).json();
    assert.equal((await eve.api("POST", `/api/friends/requests/${decReq.request.id}/decline`, {})).status, 200);
    const canReq = await (await alice.api("POST", "/api/friends/request", { login: eve.login })).json();
    assert.equal((await alice.api("POST", `/api/friends/requests/${canReq.request.id}/cancel`, {})).status, 200);

    const frMedia = await (await alice.upload("friends.png", VALID_PNG, "image/png", { visibility: "friends" })).json();
    const postRes = await alice.api("POST", "/api/feed/posts", {
      body: "Friends-only milestone photo",
      visibility: "friends",
      media_url: frMedia.url
    });
    assert.equal(postRes.status, 201);
    const postId = (await postRes.json()).post.id;

    const bobFeed = await (await bob.api("GET", "/api/feed")).json();
    assert.ok(bobFeed.posts.some((p) => p.id === postId));
    assert.ok(bobFeed.items.some((p) => p.id === postId));
    assert.equal((await bob.api("GET", frMedia.url)).status, 200);
    assert.equal((await eve.api("GET", frMedia.url)).status, 404);

    // Patch post, comments tree, multi-emoji reactions
    const patchPost = await alice.api("PATCH", `/api/feed/posts/${postId}`, { body: "Edited friends milestone" });
    assert.equal(patchPost.status, 200);
    assert.ok((await patchPost.json()).post.edited_at);

    // Cross-user public /api/media/:id attachment works in feed post
    const bobPubPost = await bob.api("POST", "/api/feed/posts", {
      body: "Sharing Alice's public PNG",
      visibility: "public",
      media_url: uploadedIds["pic.png"].url
    });
    assert.equal(bobPubPost.status, 201);

    const c1 = await (await bob.api("POST", `/api/feed/posts/${postId}/comments`, { body: "Root comment" })).json();
    const c2 = await (await alice.api("POST", `/api/feed/posts/${postId}/comments`, { body: "Child reply", parent_id: c1.comment.id })).json();
    assert.equal(c2.comment.parent_id, c1.comment.id);
    const tree = await (await bob.api("GET", `/api/feed/posts/${postId}/comments`)).json();
    assert.equal(tree.comments[0].children[0].id, c2.comment.id);

    const reactAdd = await (await bob.api("POST", `/api/feed/posts/${postId}/react`, { emoji: "rocket" })).json();
    assert.equal(reactAdd.reactions.rocket, 1);
    assert.equal(reactAdd.active, true);
    const reactOff = await (await bob.api("POST", `/api/feed/posts/${postId}/react`, { emoji: "rocket" })).json();
    assert.equal(reactOff.reactions.rocket || 0, 0);

    // Channel message multi-emoji + legacy default '+1'
    const msgId = (await (await alice.api("POST", "/api/channels/ch_hub_general/messages", { body: "React check" })).json()).message.id;
    const msgReact = await (await bob.api("POST", `/api/messages/${msgId}/react`, { emoji: "laugh" })).json();
    assert.equal(msgReact.reactions.laugh, 1);
    assert.equal(msgReact.reactions["+1"], 0);
    assert.equal(msgReact.reacted, false);
    const msgLegacy = await (await bob.api("POST", `/api/messages/${msgId}/react`, {})).json();
    assert.equal(msgLegacy.reactions["+1"], 1);
    assert.equal(msgLegacy.reacted, true);

    // 3. F7 — Pro Profiles, Connections, Opportunities & Poster-Only Applicant Review
    const profPut = await alice.api("PUT", "/api/me/profile", {
      headline: "Kernel Architect",
      company: "Aitherium",
      title: "Principal Engineer",
      open_to_work: true,
      experience_json: [{ company: "Aitherium", role: "Architect", years: "2024-2026" }],
      education_json: [{ school: "MIT", degree: "MS CS" }],
      certifications_json: [{ name: "OSCP", issuer: "OffSec" }]
    });
    assert.equal(profPut.status, 200);
    const profGet = await (await bob.api("GET", `/api/profiles/${alice.login}`)).json();
    assert.equal(profGet.profile.company, "Aitherium");
    assert.equal(profGet.profile.open_to_work, true);
    assert.equal(profGet.profile.experience_json.length, 1);
    const expRes = await alice.api("GET", "/api/me/profile/export?format=json");
    assert.equal(expRes.status, 200);
    const expJson = await expRes.json();
    assert.equal(expJson.profile.title, "Principal Engineer");

    const connReq = await (await alice.api("POST", "/api/connections/request", { login: bob.login, note: "Work together" })).json();
    assert.equal((await bob.api("POST", `/api/connections/requests/${connReq.connection.id}/accept`, {})).status, 200);
    const aliceConns = await (await alice.api("GET", "/api/connections")).json();
    assert.ok(aliceConns.connections.some((c) => c.login === bob.login && c.peer.login === bob.login));

    const opp = await (await alice.api("POST", "/api/opportunities", {
      kind: "job",
      title: "Zero-Cloud Systems Eng",
      body: "Build local infra",
      project_slug: "openaw",
      external_url: "https://example.org/jobs/1"
    })).json();
    const app = await (await bob.api("POST", `/api/opportunities/${opp.opportunity.id}/apply`, { note: "Ready" })).json();
    const appsList = await (await alice.api("GET", `/api/opportunities/${opp.opportunity.id}/applications`)).json();
    assert.equal(appsList.applications.length, 1);
    assert.equal(appsList.applications[0].id, app.application.id);

    const revRes = await alice.api("PATCH", `/api/opportunities/${opp.opportunity.id}/applications/${app.application.id}`, {
      status: "accepted",
      reviewer_note: "Welcome aboard"
    });
    assert.equal(revRes.status, 200);
    const bobApps = await (await bob.api("GET", "/api/me/applications")).json();
    assert.equal(bobApps.applications[0].status, "accepted");
    assert.equal(bobApps.applications[0].reviewer_note, "Welcome aboard");

    // 4. F8 — Personal Spaces & Guestbook & /u/:login OG
    const spPut = await alice.api("PUT", "/api/me/space", {
      title: "Alice Retro Studio",
      tagline: "Zero-cloud cybernetics",
      theme_preset: "cyberamber",
      accent_color: "#ff9900",
      bg_color: "#111118",
      surface_color: "#1b1b26",
      font_family: "mono",
      layout_mode: "two_col",
      custom_bio_md: "Building **openAW**.",
      featured_media_id: uploadedIds["pic.png"].id,
      profile_song_media_id: mp3Meta.id,
      profile_song_title: "Local Synth",
      top_friends_json: [bob.login],
      visibility: "public"
    });
    assert.equal(spPut.status, 200);
    const spGet = await (await bob.api("GET", `/api/spaces/user/${alice.login}`)).json();
    assert.equal(spGet.space.title, "Alice Retro Studio");
    assert.equal(spGet.space.featured_media_id, uploadedIds["pic.png"].id);
    assert.equal(spGet.space.profile_song_media_id, mp3Meta.id);
    assert.equal(spGet.top_friends[0].login, bob.login);

    const ogUserRes = await fetch(`${inst.origin}/u/${alice.login}`);
    assert.equal(ogUserRes.status, 200);
    const ogHtml = await ogUserRes.text();
    assert.ok(ogHtml.includes("Alice Retro Studio"));

    const gbPost = await (await bob.api("POST", `/api/spaces/user/${alice.login}/guestbook`, { body: "Awesome space!" })).json();
    const gbList = await (await alice.api("GET", `/api/spaces/user/${alice.login}/guestbook`)).json();
    assert.ok(gbList.entries.some((e) => e.id === gbPost.entry.id));
    assert.equal((await alice.api("DELETE", `/api/spaces/user/${alice.login}/guestbook/${gbPost.entry.id}`)).status, 200);

    // 5. F9 — Reddit Thread Voting (+1/-1/0 for member+) & Channel Sorting & Thread React
    const projRes = await (await alice.api("POST", "/api/projects", {
      name: "M3 Forum",
      slug: "m3-forum",
      visibility: "public",
      discussion_policy: "members"
    })).json();
    const rfcCh = projRes.channels.find((c) => c.key === "rfcs");
    assert.equal((await bob.api("POST", "/api/projects/m3-forum/join", { coc: true })).status, 201);

    const t1 = (await (await alice.api("POST", `/api/channels/${rfcCh.id}/threads`, { title: "Thread One", body: "First", tags: ["RFC"] })).json()).thread.id;
    const t2 = (await (await alice.api("POST", `/api/channels/${rfcCh.id}/threads`, { title: "Thread Two", body: "Second", tags: ["RFC"] })).json()).thread.id;

    const vUp = await (await bob.api("POST", `/api/threads/${t2}/vote`, { dir: 1 })).json();
    assert.equal(vUp.vote_count, 1);
    assert.equal(vUp.my_vote, 1);
    const vDown = await (await bob.api("POST", `/api/threads/${t1}/vote`, { dir: -1 })).json();
    assert.equal(vDown.vote_count, -1);
    assert.equal(vDown.my_vote, -1);

    const thrReact = await (await bob.api("POST", `/api/threads/${t2}/react`, { emoji: "insightful" })).json();
    assert.equal(thrReact.reactions.insightful, 1);

    const topSorted = await (await bob.api("GET", `/api/channels/${rfcCh.id}/threads?sort=top`)).json();
    assert.equal(topSorted.threads[0].id, t2);
    assert.equal(topSorted.threads[1].id, t1);
    for (const s of ["hot", "new", "best"]) {
      assert.equal((await bob.api("GET", `/api/channels/${rfcCh.id}/threads?sort=${s}`)).status, 200);
    }

    // Unfriend revokes friends-only space/media
    assert.equal((await alice.api("PUT", "/api/me/space", { visibility: "friends" })).status, 200);
    assert.equal((await bob.api("GET", `/api/spaces/user/${alice.login}`)).status, 200);
    assert.equal((await alice.api("DELETE", `/api/friends/${bob.login}`)).status, 200);
    assert.equal((await bob.api("GET", `/api/spaces/user/${alice.login}`)).status, 404);
    assert.equal((await bob.api("GET", frMedia.url)).status, 404);

    // 6. Admin delete locally registered user (github_id = NULL)
    const delUserRes = await admin.api("DELETE", `/api/admin/users/${tempUser.login}`);
    assert.equal(delUserRes.status, 200, `Expected 200 deleting local user, got ${await delUserRes.clone().text()}`);
  } finally {
    await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("OAW-M3 Integration: startLocalServer fails cleanly without leaking sidecar on port collision (EADDRINUSE)", async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const occupiedPort = blocker.address().port;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-eaddr-"));
  try {
    await assert.rejects(
      () => startLocalServer({ port: occupiedPort, sidecarPort: 0, dataDir: tmp }),
      /EADDRINUSE/
    );
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
