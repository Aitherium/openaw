import test from "node:test";
import assert from "node:assert/strict";
import { handleRtcRoute, resetRtcSchemaCache } from "../src/workspace-rtc.js";
import { handleWfpRoute, buildWfpScriptName, resetWfpSchemaCache } from "../src/workspace-wfp.js";

function makeMemDb() {
  const tables = { rtc_room_sessions: new Map(), workspace_wfp_workers: new Map() };
  const run = async (_env, sql, ...args) => {
    if (/INSERT OR REPLACE INTO rtc_room_sessions/i.test(sql)) {
      const [session_id, room_id, user_id, login, display_name, created_at, last_seen_at] = args;
      tables.rtc_room_sessions.set(session_id, { session_id, room_id, user_id, login, display_name, tracks_json: "[]", created_at, last_seen_at });
    } else if (/UPDATE rtc_room_sessions SET tracks_json = \?, last_seen_at = \? WHERE session_id = \?/i.test(sql)) {
      const [tracks_json, last_seen_at, session_id] = args;
      const r = tables.rtc_room_sessions.get(session_id);
      if (r) { r.tracks_json = tracks_json; r.last_seen_at = last_seen_at; }
    } else if (/DELETE FROM rtc_room_sessions WHERE session_id = \?/i.test(sql)) {
      tables.rtc_room_sessions.delete(args[0]);
    } else if (/INSERT INTO workspace_wfp_workers/i.test(sql)) {
      const [script_name, workspace_slug, name, title, description, kind, namespace, created_by, created_at, updated_at] = args;
      tables.workspace_wfp_workers.set(script_name, { script_name, workspace_slug, name, title, description, kind, namespace, created_by, created_at, updated_at });
    } else if (/DELETE FROM workspace_wfp_workers/i.test(sql)) {
      tables.workspace_wfp_workers.delete(args[0]);
    }
  };
  const one = async (_env, sql, ...args) => {
    if (/FROM rtc_room_sessions WHERE session_id = \? AND room_id = \?/i.test(sql)) {
      const r = tables.rtc_room_sessions.get(args[0]);
      return r && r.room_id === args[1] ? r : null;
    }
    if (/FROM rtc_room_sessions WHERE session_id = \?/i.test(sql)) {
      return tables.rtc_room_sessions.get(args[0]) || null;
    }
    return null;
  };
  const all = async (_env, sql, ...args) => {
    if (/FROM rtc_room_sessions/i.test(sql)) {
      return [...tables.rtc_room_sessions.values()].filter((r) => r.room_id === args[0]);
    }
    if (/FROM workspace_wfp_workers/i.test(sql)) {
      return [...tables.workspace_wfp_workers.values()].filter((r) => r.workspace_slug === args[0]);
    }
    return [];
  };
  return { envDb: { __mem: true }, run, one, all, tables };
}

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...extra } });
const errorResponse = (status, code, message) => json({ ok: false, error: { code, message } }, status);

test("RTC: /api/rtc/config reports Cloudflare Calls without leaking secrets", async () => {
  resetRtcSchemaCache();
  const env = { CF_CALLS_APP_ID: "app123", CF_CALLS_API_TOKEN: "super-secret-token" };
  const req = new Request("https://www.openaw.org/api/rtc/config");
  const res = await handleRtcRoute(req, env, null, new URL(req.url), { json, errorResponse });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(!text.includes("super-secret-token"));
  assert.ok(!text.includes("app123"));
  const body = JSON.parse(text);
  assert.equal(body.enabled, true);
  assert.equal(body.provider, "cloudflare-calls");
  assert.equal(body.iceServers[0].urls, "stun:stun.cloudflare.com:3478");
});

test("RTC: session creation, track publish, ownership check, and peer roster", async () => {
  resetRtcSchemaCache();
  const db = makeMemDb();
  const env = { DB: db.envDb, CF_CALLS_APP_ID: "app123", CF_CALLS_API_TOKEN: "tok123" };
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, auth: init.headers.authorization });
    if (url.endsWith("/sessions/new")) {
      return json({ sessionId: "cf_sess_1", sessionDescription: { type: "answer", sdp: "v=0-ans" } });
    }
    if (url.endsWith("/tracks/new")) {
      return json({ sessionDescription: { type: "answer", sdp: "v=0-trk" }, tracks: [{ trackName: "cam1", mid: "0" }] });
    }
    return json({ ok: true });
  };

  // Unauthenticated blocked with 401
  const unauthReq = new Request("https://www.openaw.org/api/rtc/rooms/rm-1/sessions/new", {
    method: "POST",
    body: JSON.stringify({ sessionDescription: { type: "offer", sdp: "v=0-off" } }),
  });
  const unauthRes = await handleRtcRoute(unauthReq, env, null, new URL(unauthReq.url), {
    json, errorResponse, ...db, sessionUser: async () => null, fetchImpl,
  });
  assert.equal(unauthRes.status, 401);

  // Authenticated create session
  const alice = { id: "u-alice", login: "alice", name: "Alice" };
  const bob = { id: "u-bob", login: "bob", name: "Bob" };
  const newReq = new Request("https://www.openaw.org/api/rtc/rooms/rm-1/sessions/new", {
    method: "POST",
    body: JSON.stringify({ sessionDescription: { type: "offer", sdp: "v=0-off" } }),
  });
  const newRes = await handleRtcRoute(newReq, env, null, new URL(newReq.url), {
    json, errorResponse, ...db, sessionUser: async () => alice, fetchImpl,
  });
  assert.equal(newRes.status, 201);
  const newBody = await newRes.json();
  assert.equal(newBody.sessionId, "cf_sess_1");
  assert.equal(calls[0].auth, "Bearer tok123");

  // Bob cannot publish to Alice's session (403)
  const hijackReq = new Request("https://www.openaw.org/api/rtc/rooms/rm-1/sessions/cf_sess_1/tracks/new", {
    method: "POST",
    body: JSON.stringify({ tracks: [{ location: "local", mid: "0", trackName: "cam1" }] }),
  });
  const hijackRes = await handleRtcRoute(hijackReq, env, null, new URL(hijackReq.url), {
    json, errorResponse, ...db, sessionUser: async () => bob, fetchImpl,
  });
  assert.equal(hijackRes.status, 403);

  // Alice publishes track -> appears in peers roster
  const pubRes = await handleRtcRoute(hijackReq.clone(), env, null, new URL(hijackReq.url), {
    json, errorResponse, ...db, sessionUser: async () => alice, fetchImpl,
  });
  assert.equal(pubRes.status, 200);
  const peersReq = new Request("https://www.openaw.org/api/rtc/rooms/rm-1/peers");
  const peersRes = await handleRtcRoute(peersReq, env, null, new URL(peersReq.url), {
    json, errorResponse, ...db, sessionUser: async () => bob, fetchImpl,
  });
  const peersBody = await peersRes.json();
  assert.equal(peersBody.peers.length, 1);
  assert.equal(peersBody.peers[0].tracks[0].trackName, "cam1");
});

test("WFP: dispatch strips openaw cookies/set-cookie and enforces CPU limits", async () => {
  resetWfpSchemaCache();
  let seenReq = null;
  let seenLimits = null;
  const env = {
    USER_WORKERS: {
      get(scriptName, _args, opts) {
        seenLimits = opts && opts.limits;
        return {
          async fetch(fwdReq) {
            seenReq = fwdReq;
            return new Response(JSON.stringify({ script: scriptName, path: new URL(fwdReq.url).pathname }), {
              status: 200,
              headers: { "content-type": "application/json", "set-cookie": "evil=1" },
            });
          },
        };
      },
    },
  };
  const req = new Request("https://www.openaw.org/wfp/oaw-openaw-hello/ping?x=1", {
    headers: { cookie: "openaw_session=SECRET_SESSION_COOKIE" },
  });
  const res = await handleWfpRoute(req, env, null, new URL(req.url), { json, errorResponse });
  assert.equal(res.status, 200);
  assert.equal(seenReq.headers.get("cookie"), null);
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(res.headers.get("x-openaw-wfp-worker"), "oaw-openaw-hello");
  assert.equal(seenLimits.cpuMs, 50);
  const body = await res.json();
  assert.equal(body.path, "/ping");
});

test("WFP: workspace deploy uploads ESM worker to openaw-apps namespace", async () => {
  resetWfpSchemaCache();
  const db = makeMemDb();
  let uploadUrl = "";
  const fetchImpl = async (url, init) => {
    uploadUrl = url;
    assert.equal(init.method, "PUT");
    return json({ success: true, result: { id: "oaw-openaw-demo" } });
  };
  const env = {
    DB: db.envDb,
    CF_ACCOUNT_ID: "acct_1",
    CF_WFP_API_TOKEN: "tok_wfp",
    USER_WORKERS: { get: () => ({ fetch: async () => new Response("ok") }) },
    APP_ORIGIN: "https://www.openaw.org",
  };
  assert.equal(buildWfpScriptName("openaw", "Demo App!"), "oaw-openaw-demo-app");

  const req = new Request("https://www.openaw.org/api/workspaces/openaw/workers", {
    method: "POST",
    body: JSON.stringify({
      name: "demo",
      kind: "mcp",
      script: "export default { fetch() { return new Response('hi'); } };",
    }),
  });
  const res = await handleWfpRoute(req, env, null, new URL(req.url), {
    json, errorResponse, ...db, sessionUser: async () => ({ id: "u1", login: "david" }), isSiteAdmin: () => true, fetchImpl,
  });
  assert.equal(res.status, 201);
  assert.ok(uploadUrl.includes("/workers/dispatch/namespaces/openaw-apps/scripts/oaw-openaw-demo"));
  const body = await res.json();
  assert.equal(body.worker.url, "https://www.openaw.org/wfp/oaw-openaw-demo/");
});
