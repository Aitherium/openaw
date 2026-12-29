// src/workspace-rtc.js — Server-side Cloudflare Realtime (Calls) WebRTC SFU Proxy & Room Roster
// Keeps CF_CALLS_API_TOKEN strictly server-side; authenticates every session and track operation.

const CF_CALLS_BASE = "https://rtc.live.cloudflare.com/v1";
const DEFAULT_ICE_SERVERS = Object.freeze([{ urls: "stun:stun.cloudflare.com:3478" }]);
const SESSION_TTL_MS = 90 * 1000;

let _rtcSchemaReady = false;

export async function ensureRtcTables(env, run) {
  if (_rtcSchemaReady || !env || !env.DB) return;
  await run(
    env,
    `CREATE TABLE IF NOT EXISTS rtc_room_sessions (
      session_id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      login TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      tracks_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    )`
  );
  await run(
    env,
    `CREATE INDEX IF NOT EXISTS idx_rtc_room_sessions_room ON rtc_room_sessions(room_id, last_seen_at)`
  );
  _rtcSchemaReady = true;
}

export function resetRtcSchemaCache() {
  _rtcSchemaReady = false;
}

function getCallsCreds(env) {
  const appId = String((env && env.CF_CALLS_APP_ID) || "").trim();
  const apiToken = String((env && env.CF_CALLS_API_TOKEN) || "").trim();
  return { appId, apiToken, enabled: Boolean(appId && apiToken) };
}

function sanitizeRoomId(raw) {
  const s = String(raw || "").trim();
  return /^[A-Za-z0-9_.:-]{2,96}$/.test(s) ? s : "";
}

function sanitizeSessionId(raw) {
  const s = String(raw || "").trim();
  return /^[A-Za-z0-9_.:-]{6,128}$/.test(s) ? s : "";
}

function parseJsonSafe(raw, fallback) {
  try {
    const v = JSON.parse(raw || "");
    return v !== null && v !== undefined ? v : fallback;
  } catch {
    return fallback;
  }
}

async function callCloudflareCalls(fetchImpl, appId, apiToken, subpath, method, bodyObj) {
  const url = `${CF_CALLS_BASE}/apps/${encodeURIComponent(appId)}${subpath}`;
  const init = {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiToken}`,
    },
    signal: AbortSignal.timeout(12000),
  };
  if (bodyObj !== undefined && bodyObj !== null && method !== "GET" && method !== "HEAD") {
    init.body = JSON.stringify(bodyObj);
  }
  const res = await fetchImpl(url, init);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  return { ok: res.ok, status: res.status, data };
}

export function isRtcPath(pathname) {
  return pathname === "/api/rtc/config" || pathname.startsWith("/api/rtc/");
}

export async function handleRtcRoute(req, env, ctx, url, deps = {}) {
  const p = url.pathname;
  if (!isRtcPath(p)) return null;

  const {
    json,
    errorResponse,
    run,
    one,
    all,
    sessionUser,
    tokenUser,
    nowIso = () => new Date().toISOString(),
    fetchImpl = fetch,
  } = deps;

  const m = req.method;
  const creds = getCallsCreds(env);

  // 1. GET /api/rtc/config — Public capability & STUN config (never exposes secrets)
  if (p === "/api/rtc/config") {
    if (m !== "GET" && m !== "HEAD") {
      return errorResponse(405, "method_not_allowed", "Use GET /api/rtc/config");
    }
    return json(
      {
        ok: true,
        provider: "cloudflare-calls",
        enabled: creds.enabled,
        iceServers: DEFAULT_ICE_SERVERS,
        bundlePolicy: "max-bundle",
      },
      200,
      { "cache-control": "public, max-age=60" }
    );
  }

  // All mutating / room RTC endpoints require authentication (signed-in user)
  const getUser = async () => {
    const su = sessionUser ? await sessionUser(req, env) : null;
    if (su) return su;
    const tu = tokenUser ? await tokenUser(req, env) : null;
    return tu || null;
  };

  const user = await getUser();
  if (!user) {
    return errorResponse(401, "auth_required", "Sign in to join live Realtime audio/video rooms.");
  }

  if (!creds.enabled) {
    return errorResponse(503, "rtc_unconfigured", "Cloudflare Realtime (Calls) credentials are not configured on this worker.");
  }

  if (env && env.DB) {
    await ensureRtcTables(env, run);
  }

  const readBody = async () => {
    try {
      const txt = await req.text();
      if (!txt || !txt.trim()) return {};
      return JSON.parse(txt);
    } catch {
      return null;
    }
  };

  // 2. POST /api/rtc/rooms/:roomId/sessions/new — Create CF Calls SFU session & register in room
  const mNewSess = /^\/api\/rtc\/rooms\/([^/]+)\/sessions\/new$/.exec(p);
  if (mNewSess) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const roomId = sanitizeRoomId(decodeURIComponent(mNewSess[1]));
    if (!roomId) return errorResponse(400, "invalid_room_id", "Invalid room identifier");

    const body = await readBody();
    if (!body) return errorResponse(400, "bad_json", "Invalid JSON body");
    const sdpObj = body.sessionDescription;
    if (!sdpObj || typeof sdpObj.sdp !== "string" || !sdpObj.sdp.trim()) {
      return errorResponse(400, "missing_sdp", "sessionDescription.sdp is required");
    }

    let upstream;
    try {
      upstream = await callCloudflareCalls(fetchImpl, creds.appId, creds.apiToken, "/sessions/new", "POST", {
        sessionDescription: {
          type: String(sdpObj.type || "offer"),
          sdp: sdpObj.sdp,
        },
      });
    } catch (err) {
      return errorResponse(502, "rtc_upstream_unreachable", `Cloudflare Realtime unreachable: ${String((err && err.message) || err)}`);
    }

    if (!upstream.ok || !upstream.data || !upstream.data.sessionId) {
      const msg = (upstream.data && (upstream.data.errorDescription || upstream.data.errorCode)) || `Cloudflare Realtime HTTP ${upstream.status}`;
      return errorResponse(502, "rtc_session_failed", String(msg));
    }

    const sessionId = String(upstream.data.sessionId);
    const now = nowIso();
    const login = String(user.login || user.id || "member").slice(0, 64);
    const displayName = String(user.name || user.display_name || login).slice(0, 80);

    if (env && env.DB) {
      await run(
        env,
        `INSERT OR REPLACE INTO rtc_room_sessions
         (session_id, room_id, user_id, login, display_name, tracks_json, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, '[]', ?, ?)`,
        sessionId,
        roomId,
        String(user.id),
        login,
        displayName,
        now,
        now
      );
    }

    return json(
      {
        ok: true,
        provider: "cloudflare-calls",
        room_id: roomId,
        sessionId,
        sessionDescription: upstream.data.sessionDescription,
        iceServers: DEFAULT_ICE_SERVERS,
      },
      201
    );
  }

  // 3. POST /api/rtc/rooms/:roomId/sessions/:sessionId/tracks/new — Publish local tracks or subscribe to remote tracks
  const mTracksNew = /^\/api\/rtc\/rooms\/([^/]+)\/sessions\/([^/]+)\/tracks\/new$/.exec(p);
  if (mTracksNew) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const roomId = sanitizeRoomId(decodeURIComponent(mTracksNew[1]));
    const sessionId = sanitizeSessionId(decodeURIComponent(mTracksNew[2]));
    if (!roomId || !sessionId) return errorResponse(400, "invalid_params", "Invalid roomId or sessionId");

    if (env && env.DB) {
      const row = await one(env, `SELECT * FROM rtc_room_sessions WHERE session_id = ? AND room_id = ?`, sessionId, roomId);
      if (!row) return errorResponse(404, "rtc_session_not_found", "Realtime session not found in this room");
      if (String(row.user_id) !== String(user.id)) {
        return errorResponse(403, "rtc_session_forbidden", "You do not own this Realtime session");
      }
    }

    const body = await readBody();
    if (!body || !Array.isArray(body.tracks) || !body.tracks.length) {
      return errorResponse(400, "missing_tracks", "tracks array is required");
    }

    const cleanTracks = body.tracks.slice(0, 16).map((t) => {
      const loc = String((t && t.location) || "local") === "remote" ? "remote" : "local";
      const out = {
        location: loc,
        trackName: String((t && t.trackName) || "").slice(0, 128),
      };
      if (loc === "local" && t && t.mid !== undefined && t.mid !== null) {
        out.mid = String(t.mid).slice(0, 32);
      }
      if (loc === "remote" && t && t.sessionId) {
        out.sessionId = sanitizeSessionId(t.sessionId);
      }
      return out;
    });

    const payload = { tracks: cleanTracks };
    if (body.sessionDescription && typeof body.sessionDescription.sdp === "string") {
      payload.sessionDescription = {
        type: String(body.sessionDescription.type || "offer"),
        sdp: body.sessionDescription.sdp,
      };
    }

    let upstream;
    try {
      upstream = await callCloudflareCalls(
        fetchImpl,
        creds.appId,
        creds.apiToken,
        `/sessions/${encodeURIComponent(sessionId)}/tracks/new`,
        "POST",
        payload
      );
    } catch (err) {
      return errorResponse(502, "rtc_upstream_unreachable", `Cloudflare Realtime unreachable: ${String((err && err.message) || err)}`);
    }

    if (!upstream.ok || !upstream.data || upstream.data.errorCode) {
      const msg = (upstream.data && (upstream.data.errorDescription || upstream.data.errorCode)) || `Cloudflare Realtime HTTP ${upstream.status}`;
      return errorResponse(502, "rtc_tracks_failed", String(msg));
    }

    // Update locally published tracks in D1 roster so peers can subscribe
    if (env && env.DB) {
      const now = nowIso();
      const localPublished = cleanTracks.filter((t) => t.location === "local" && t.trackName);
      if (localPublished.length) {
        const curRow = await one(env, `SELECT tracks_json FROM rtc_room_sessions WHERE session_id = ?`, sessionId);
        const existing = parseJsonSafe(curRow && curRow.tracks_json, []);
        const byName = new Map((Array.isArray(existing) ? existing : []).map((t) => [t.trackName, t]));
        const metaHints = Array.isArray(body.trackMeta) ? body.trackMeta : [];
        localPublished.forEach((t, idx) => {
          const hint = metaHints.find((hm) => hm && hm.trackName === t.trackName) || metaHints[idx] || {};
          byName.set(t.trackName, {
            trackName: t.trackName,
            mid: t.mid || "",
            kind: String(hint.kind || "video").slice(0, 16),
            source: String(hint.source || "camera").slice(0, 16),
          });
        });
        await run(
          env,
          `UPDATE rtc_room_sessions SET tracks_json = ?, last_seen_at = ? WHERE session_id = ?`,
          JSON.stringify([...byName.values()]),
          now,
          sessionId
        );
      } else {
        await run(env, `UPDATE rtc_room_sessions SET last_seen_at = ? WHERE session_id = ?`, now, sessionId);
      }
    }

    return json({ ok: true, ...upstream.data });
  }

  // 4. PUT /api/rtc/rooms/:roomId/sessions/:sessionId/renegotiate — Send answer SDP after remote track subscribe
  const mReneg = /^\/api\/rtc\/rooms\/([^/]+)\/sessions\/([^/]+)\/renegotiate$/.exec(p);
  if (mReneg) {
    if (m !== "PUT" && m !== "POST") return errorResponse(405, "method_not_allowed", "Use PUT");
    const roomId = sanitizeRoomId(decodeURIComponent(mReneg[1]));
    const sessionId = sanitizeSessionId(decodeURIComponent(mReneg[2]));
    if (!roomId || !sessionId) return errorResponse(400, "invalid_params", "Invalid roomId or sessionId");

    if (env && env.DB) {
      const row = await one(env, `SELECT user_id FROM rtc_room_sessions WHERE session_id = ? AND room_id = ?`, sessionId, roomId);
      if (!row) return errorResponse(404, "rtc_session_not_found", "Realtime session not found");
      if (String(row.user_id) !== String(user.id)) return errorResponse(403, "rtc_session_forbidden", "You do not own this session");
    }

    const body = await readBody();
    if (!body || !body.sessionDescription || typeof body.sessionDescription.sdp !== "string") {
      return errorResponse(400, "missing_sdp", "sessionDescription.sdp is required");
    }

    let upstream;
    try {
      upstream = await callCloudflareCalls(
        fetchImpl,
        creds.appId,
        creds.apiToken,
        `/sessions/${encodeURIComponent(sessionId)}/renegotiate`,
        "PUT",
        {
          sessionDescription: {
            type: String(body.sessionDescription.type || "answer"),
            sdp: body.sessionDescription.sdp,
          },
        }
      );
    } catch (err) {
      return errorResponse(502, "rtc_upstream_unreachable", `Cloudflare Realtime unreachable: ${String((err && err.message) || err)}`);
    }

    if (!upstream.ok || (upstream.data && upstream.data.errorCode)) {
      const msg = (upstream.data && (upstream.data.errorDescription || upstream.data.errorCode)) || `Cloudflare Realtime HTTP ${upstream.status}`;
      return errorResponse(502, "rtc_renegotiate_failed", String(msg));
    }

    if (env && env.DB) {
      await run(env, `UPDATE rtc_room_sessions SET last_seen_at = ? WHERE session_id = ?`, nowIso(), sessionId);
    }

    return json({ ok: true, ...(upstream.data || {}) });
  }

  // 5. PUT /api/rtc/rooms/:roomId/sessions/:sessionId/tracks/close — Unpublish tracks cleanly
  const mClose = /^\/api\/rtc\/rooms\/([^/]+)\/sessions\/([^/]+)\/tracks\/close$/.exec(p);
  if (mClose) {
    if (m !== "PUT" && m !== "POST") return errorResponse(405, "method_not_allowed", "Use PUT");
    const roomId = sanitizeRoomId(decodeURIComponent(mClose[1]));
    const sessionId = sanitizeSessionId(decodeURIComponent(mClose[2]));
    if (!roomId || !sessionId) return errorResponse(400, "invalid_params", "Invalid roomId or sessionId");

    if (env && env.DB) {
      const row = await one(env, `SELECT * FROM rtc_room_sessions WHERE session_id = ? AND room_id = ?`, sessionId, roomId);
      if (!row) return errorResponse(404, "rtc_session_not_found", "Realtime session not found");
      if (String(row.user_id) !== String(user.id)) return errorResponse(403, "rtc_session_forbidden", "You do not own this session");
    }

    const body = await readBody();
    if (!body || !Array.isArray(body.tracks) || !body.tracks.length) {
      return errorResponse(400, "missing_tracks", "tracks array is required");
    }

    const closePayload = {
      tracks: body.tracks.slice(0, 16).map((t) => ({ mid: String((t && t.mid) || "").slice(0, 32) })).filter((t) => t.mid),
      force: Boolean(body.force),
    };
    if (body.sessionDescription && typeof body.sessionDescription.sdp === "string") {
      closePayload.sessionDescription = {
        type: String(body.sessionDescription.type || "offer"),
        sdp: body.sessionDescription.sdp,
      };
    }

    let upstream;
    try {
      upstream = await callCloudflareCalls(
        fetchImpl,
        creds.appId,
        creds.apiToken,
        `/sessions/${encodeURIComponent(sessionId)}/tracks/close`,
        "PUT",
        closePayload
      );
    } catch (err) {
      return errorResponse(502, "rtc_upstream_unreachable", `Cloudflare Realtime unreachable: ${String((err && err.message) || err)}`);
    }

    if (env && env.DB) {
      const closedMids = new Set(closePayload.tracks.map((t) => t.mid));
      const curRow = await one(env, `SELECT tracks_json FROM rtc_room_sessions WHERE session_id = ?`, sessionId);
      const existing = parseJsonSafe(curRow && curRow.tracks_json, []);
      const kept = (Array.isArray(existing) ? existing : []).filter((t) => !closedMids.has(String(t.mid || "")));
      await run(
        env,
        `UPDATE rtc_room_sessions SET tracks_json = ?, last_seen_at = ? WHERE session_id = ?`,
        JSON.stringify(kept),
        nowIso(),
        sessionId
      );
    }

    return json({ ok: upstream.ok, ...(upstream.data || {}) }, upstream.ok ? 200 : 502);
  }

  // 6. GET /api/rtc/rooms/:roomId/peers — Active peer sessions & published tracks in room
  const mPeers = /^\/api\/rtc\/rooms\/([^/]+)\/peers$/.exec(p);
  if (mPeers) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const roomId = sanitizeRoomId(decodeURIComponent(mPeers[1]));
    if (!roomId) return errorResponse(400, "invalid_room_id", "Invalid roomId");

    let peers = [];
    if (env && env.DB) {
      const cutoffIso = new Date(Date.parse(nowIso()) - SESSION_TTL_MS).toISOString();
      await run(env, `DELETE FROM rtc_room_sessions WHERE room_id = ? AND last_seen_at < ?`, roomId, cutoffIso).catch(() => {});
      const rows = await all(
        env,
        `SELECT session_id, user_id, login, display_name, tracks_json, last_seen_at
         FROM rtc_room_sessions
         WHERE room_id = ? AND last_seen_at >= ?
         ORDER BY created_at ASC`,
        roomId,
        cutoffIso
      );
      peers = (rows || []).map((r) => ({
        sessionId: r.session_id,
        userId: r.user_id,
        login: r.login,
        displayName: r.display_name || r.login,
        tracks: parseJsonSafe(r.tracks_json, []),
        lastSeenAt: r.last_seen_at,
      }));
    }

    return json({ ok: true, provider: "cloudflare-calls", room_id: roomId, peers });
  }

  // 7. POST /api/rtc/rooms/:roomId/sessions/:sessionId/heartbeat & DELETE /api/rtc/rooms/:roomId/sessions/:sessionId
  const mHb = /^\/api\/rtc\/rooms\/([^/]+)\/sessions\/([^/]+)\/heartbeat$/.exec(p);
  if (mHb && m === "POST") {
    const roomId = sanitizeRoomId(decodeURIComponent(mHb[1]));
    const sessionId = sanitizeSessionId(decodeURIComponent(mHb[2]));
    if (!roomId || !sessionId) return errorResponse(400, "invalid_params", "Invalid params");
    if (env && env.DB) {
      await run(
        env,
        `UPDATE rtc_room_sessions SET last_seen_at = ? WHERE session_id = ? AND room_id = ? AND user_id = ?`,
        nowIso(),
        sessionId,
        roomId,
        String(user.id)
      );
    }
    return json({ ok: true, sessionId, room_id: roomId });
  }

  const mLeave = /^\/api\/rtc\/rooms\/([^/]+)\/sessions\/([^/]+)$/.exec(p);
  if (mLeave && m === "DELETE") {
    const roomId = sanitizeRoomId(decodeURIComponent(mLeave[1]));
    const sessionId = sanitizeSessionId(decodeURIComponent(mLeave[2]));
    if (!roomId || !sessionId) return errorResponse(400, "invalid_params", "Invalid params");
    if (env && env.DB) {
      await run(
        env,
        `DELETE FROM rtc_room_sessions WHERE session_id = ? AND room_id = ? AND user_id = ?`,
        sessionId,
        roomId,
        String(user.id)
      );
    }
    return json({ ok: true, left: true, sessionId, room_id: roomId });
  }

  return errorResponse(404, "rtc_not_found", "Unknown Realtime RTC route");
}
