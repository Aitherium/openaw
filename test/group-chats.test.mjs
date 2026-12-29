// node --test test/group-chats.test.mjs
// Real SQLite D1 tests for Messenger multi-person group chats (POST /api/dms/groups,
// GET /api/dms, GET/POST /api/dms/:id/messages with 3-user is_me accuracy & non-member 403 isolation)
// and Cross-Workspace Company Rooms list (GET /api/my/rooms).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startSelfHostServer } from "../src/selfhost-server.mjs";

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

test("Wave 2: Multi-person Group Chats (3-user messaging + 403 isolation) and GET /api/my/rooms", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-group-chat-test-"));
  const alicePat = "oaw_pat_grp_alice_token_11111111aaaa";
  const bobPat = "oaw_pat_grp_bob_token_22222222bbbb";
  const carolPat = "oaw_pat_grp_carol_token_33333333cccc";
  const evePat = "oaw_pat_grp_eve_token_44444444dddd";
  let srv = null;

  try {
    srv = await startSelfHostServer({
      host: "127.0.0.1",
      port: 0,
      dataDir,
      privateInstance: false,
    });
    const base = srv.baseUrl;

    // Seed 4 real users + PATs
    const users = [
      ["usr_alice", "alice", "Alice Chen", alicePat, "tok_a"],
      ["usr_bob", "bob", "Bob Rivera", bobPat, "tok_b"],
      ["usr_carol", "carol", "Carol Park", carolPat, "tok_c"],
      ["usr_eve", "eve", "Eve Outsider", evePat, "tok_e"],
    ];
    for (const [id, login, name, pat, tokId] of users) {
      await srv.db.prepare("INSERT INTO users (id, login, name) VALUES (?,?,?)").bind(id, login, name).run();
      await srv.db
        .prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?, 'read write', '2030-01-01T00:00:00.000Z')")
        .bind(tokId, id, "pat", sha256(pat))
        .run();
    }

    const hdr = (pat) => ({
      authorization: `Bearer ${pat}`,
      origin: base,
      "x-openaw-csrf": "1",
      "content-type": "application/json",
    });

    // 1. Validation: creating a group chat with <2 teammates fails 400
    const tooSmallRes = await fetch(`${base}/api/dms/groups`, {
      method: "POST",
      headers: hdr(alicePat),
      body: JSON.stringify({ title: "Too Small", member_logins: ["bob"] }),
    });
    assert.equal(tooSmallRes.status, 400, "group chat with <2 teammates must return 400");

    // 2. Alice creates a 3-person group chat with @bob and @carol
    const createRes = await fetch(`${base}/api/dms/groups`, {
      method: "POST",
      headers: hdr(alicePat),
      body: JSON.stringify({ title: "Launch Crew", member_logins: ["@bob", "carol", "alice"] }),
    });
    const createBody = await createRes.json();
    assert.equal(createRes.status, 201, `POST /api/dms/groups failed: ${JSON.stringify(createBody)}`);
    assert.ok(createBody.conversation && createBody.conversation.id);
    assert.equal(createBody.conversation.is_group, true);
    assert.equal(createBody.conversation.title, "Launch Crew");
    assert.equal(createBody.conversation.members.length, 3);
    const groupId = createBody.conversation.id;

    // 2b. Alice can also create a second group chat (no UNIQUE(user_a, user_b) collision!)
    const createRes2 = await fetch(`${base}/api/dms/groups`, {
      method: "POST",
      headers: hdr(alicePat),
      body: JSON.stringify({ title: "Design Review", member_logins: ["bob", "carol"] }),
    });
    assert.equal(createRes2.status, 201, "creating a second group chat must not collide on UNIQUE(user_a, user_b)");

    // 2c. Start a 1:1 DM between Alice and Bob to ensure coexistence in GET /api/dms
    const dmRes = await fetch(`${base}/api/dms/start`, {
      method: "POST",
      headers: hdr(alicePat),
      body: JSON.stringify({ to_login: "bob" }),
    });
    assert.equal(dmRes.status, 201);

    // 3. 3-user messaging inside the group chat
    const m1 = await fetch(`${base}/api/dms/${encodeURIComponent(groupId)}/messages`, {
      method: "POST",
      headers: hdr(alicePat),
      body: JSON.stringify({ body: "Welcome to Launch Crew!" }),
    });
    assert.equal(m1.status, 201);
    const m1Json = await m1.json();
    assert.equal(m1Json.message.sender_login, "alice");
    assert.equal(m1Json.message.is_me, true);

    const m2 = await fetch(`${base}/api/dms/${encodeURIComponent(groupId)}/messages`, {
      method: "POST",
      headers: hdr(bobPat),
      body: JSON.stringify({ body: "Ready to ship Wave 2!" }),
    });
    assert.equal(m2.status, 201);

    const m3 = await fetch(`${base}/api/dms/${encodeURIComponent(groupId)}/messages`, {
      method: "POST",
      headers: hdr(carolPat),
      body: JSON.stringify({ body: "QA checks are green." }),
    });
    assert.equal(m3.status, 201);

    // 4. Verify GET /api/dms/:id/messages returns accurate sender_login, sender_name, and is_me for each member
    const bobRead = await (await fetch(`${base}/api/dms/${encodeURIComponent(groupId)}/messages`, { headers: hdr(bobPat) })).json();
    assert.equal(bobRead.is_group, true);
    assert.equal(bobRead.title, "Launch Crew");
    assert.equal(bobRead.members.length, 3);
    assert.equal(bobRead.messages.length, 3);
    assert.deepEqual(
      bobRead.messages.map((m) => [m.sender_login, m.sender_name, m.is_me]),
      [
        ["alice", "Alice Chen", false],
        ["bob", "Bob Rivera", true],
        ["carol", "Carol Park", false],
      ]
    );

    const carolRead = await (await fetch(`${base}/api/dms/${encodeURIComponent(groupId)}/messages`, { headers: hdr(carolPat) })).json();
    assert.deepEqual(
      carolRead.messages.map((m) => [m.sender_login, m.is_me]),
      [
        ["alice", false],
        ["bob", false],
        ["carol", true],
      ]
    );

    // 5. Verify GET /api/dms lists group chats alongside 1:1 DMs for members and hides them from non-members
    const aliceList = await (await fetch(`${base}/api/dms`, { headers: hdr(alicePat) })).json();
    const grpEntry = aliceList.conversations.find((c) => c.id === groupId);
    assert.ok(grpEntry, "group chat must appear in GET /api/dms for creator");
    assert.equal(grpEntry.is_group, true);
    assert.equal(grpEntry.title, "Launch Crew");
    assert.equal(grpEntry.members.length, 3);
    assert.equal(grpEntry.last_message, "QA checks are green.");
    assert.ok(aliceList.conversations.some((c) => c.is_group === false && c.peer && c.peer.login === "bob"), "1:1 DM must coexist alongside group chats");

    const eveList = await (await fetch(`${base}/api/dms`, { headers: hdr(evePat) })).json();
    assert.equal(eveList.conversations.some((c) => c.id === groupId), false, "non-member must not see group chat in GET /api/dms");

    // 6. Strict non-member 403 isolation on GET and POST /api/dms/:id/messages
    const eveRead = await fetch(`${base}/api/dms/${encodeURIComponent(groupId)}/messages`, { headers: hdr(evePat) });
    assert.equal(eveRead.status, 403, "non-member GET /api/dms/:id/messages must return 403");

    const eveSend = await fetch(`${base}/api/dms/${encodeURIComponent(groupId)}/messages`, {
      method: "POST",
      headers: hdr(evePat),
      body: JSON.stringify({ body: "Sneaking in" }),
    });
    assert.equal(eveSend.status, 403, "non-member POST /api/dms/:id/messages must return 403");

    // 7. Cross-Workspace Company Rooms: GET /api/my/rooms
    const unauthRooms = await fetch(`${base}/api/my/rooms`);
    assert.equal(unauthRooms.status, 401, "unauthenticated GET /api/my/rooms must return 401");

    await srv.db.prepare("INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('p_alpha', 'alpha-hq', 'Alpha HQ', 'private', 'invite')").run();
    await srv.db.prepare("INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('p_beta', 'beta-lab', 'Beta Lab', 'private', 'invite')").run();
    await srv.db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_alpha', 'usr_alice', 'owner')").run();
    await srv.db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_beta', 'usr_eve', 'owner')").run();

    // Create a live Virtual Meeting Room in Alpha HQ (Alice's workspace) and one in Beta Lab (Eve's workspace)
    const alphaRoomRes = await fetch(`${base}/api/workspaces/alpha-hq/rooms`, {
      method: "POST",
      headers: hdr(alicePat),
      body: JSON.stringify({ title: "Alpha Daily Standup", scene_id: "darkmatter-nyc", stage_mode: "avatar_webcam" }),
    });
    assert.equal(alphaRoomRes.status, 201, `creating alpha room failed: ${await alphaRoomRes.clone().text()}`);
    const alphaRoom = (await alphaRoomRes.json()).room;

    const betaRoomRes = await fetch(`${base}/api/workspaces/beta-lab/rooms`, {
      method: "POST",
      headers: hdr(evePat),
      body: JSON.stringify({ title: "Secret Beta War Room", scene_id: "darkmatter-nyc" }),
    });
    assert.equal(betaRoomRes.status, 201, `creating beta room failed: ${await betaRoomRes.clone().text()}`);

    // Alice sees Alpha HQ room & workspace, NEVER Beta Lab's room!
    const aliceRoomsRes = await fetch(`${base}/api/my/rooms`, { headers: hdr(alicePat) });
    assert.equal(aliceRoomsRes.status, 200);
    const aliceRooms = await aliceRoomsRes.json();
    assert.equal(aliceRooms.ok, true);
    assert.equal(aliceRooms.rooms.length, 1);
    assert.equal(aliceRooms.rooms[0].id, alphaRoom.id);
    assert.equal(aliceRooms.rooms[0].title, "Alpha Daily Standup");
    assert.equal(aliceRooms.rooms[0].workspace_slug, "alpha-hq");
    assert.equal(aliceRooms.rooms[0].workspace_name, "Alpha HQ");
    assert.match(aliceRooms.rooms[0].launch_hash, /^\/#p=alpha-hq&c=__room__&room=/);
    assert.equal(aliceRooms.workspaces.length, 1);
    assert.equal(aliceRooms.workspaces[0].slug, "alpha-hq");
    assert.equal(aliceRooms.workspaces[0].launch_hash, "/#p=alpha-hq&c=__room__");

    // Eve sees Beta Lab room & workspace, NEVER Alpha HQ's room!
    const eveRooms = await (await fetch(`${base}/api/my/rooms`, { headers: hdr(evePat) })).json();
    assert.equal(eveRooms.rooms.length, 1);
    assert.equal(eveRooms.rooms[0].title, "Secret Beta War Room");
    assert.equal(eveRooms.rooms[0].workspace_slug, "beta-lab");
  } finally {
    if (srv) await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
