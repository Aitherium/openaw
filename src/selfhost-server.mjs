// src/selfhost-server.mjs — Standalone Self-Hosted openAW Enterprise Runtime
// Runs the full openAW Worker (Slack/Teams chat, Notion/Confluence docs, AitherOne Office,
// Projects/Tasks, Headless GTM, SalesCompel/SignXLine/ZeroAuthy integrations, 127+ MCP tools)
// on a company's own VPC or on-prem server backed by persistent SQLite WAL storage,
// a zero-dependency RFC 6455 WebSocket channel broker, local blob storage, and safe SQLite backups.
//
// Usage:
//   OPENAW_DATA_DIR=/data OPENAW_ORG_NAME="Acme Corp" OPENAW_PRIVATE_INSTANCE=1 \
//   APP_ORIGIN=https://hub.acme.internal node src/selfhost-server.mjs
//
// Safe live backup (VACUUM INTO):
//   OPENAW_DATA_DIR=/data node src/selfhost-server.mjs --backup /backups/openaw-2026-12-26.sqlite
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "./worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");

export const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_FRAME_BYTES = 1024 * 1024; // 1 MiB
const MAX_BLOB_BYTES = 25 * 1024 * 1024; // 25 MiB
const MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB
const BLOB_ID_RE = /^blob_[a-f0-9]{16,40}$/;

const CORE_SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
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
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_tokens (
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
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  repo_full_name TEXT,
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','unlisted','private')),
  join_policy TEXT NOT NULL DEFAULT 'invite' CHECK (join_policy IN ('open','invite')),
  discussion_policy TEXT NOT NULL DEFAULT 'members' CHECK (discussion_policy IN ('members','contributors')),
  verify_min_merged INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  verified_via TEXT,
  coc_accepted_at TEXT,
  muted_until TEXT,
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  topic TEXT DEFAULT '',
  guide TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  lanes INTEGER NOT NULL DEFAULT 0,
  indexable INTEGER NOT NULL DEFAULT 0,
  slow_mode_s INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'post',
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  author_id TEXT,
  tags TEXT DEFAULT '[]',
  status TEXT,
  lane TEXT,
  transcript TEXT,
  external_kind TEXT,
  external_number INTEGER,
  external_url TEXT,
  external_state TEXT,
  meta TEXT,
  reply_count INTEGER NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  thread_id TEXT,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reply_to TEXT,
  embed TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  edited_at TEXT,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE TABLE IF NOT EXISTS votes (
  thread_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (thread_id, user_id)
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS enterprise_blobs (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  byte_size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  uploader_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

const MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

// --- RFC 6455 WebSocket Framing Helpers (zero external npm deps) ---

export function computeWebSocketAcceptKey(secWebSocketKey) {
  return createHash("sha1")
    .update(String(secWebSocketKey || "").trim() + WS_MAGIC_GUID)
    .digest("base64");
}

export function encodeWebSocketFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload)
    ? payload
    : payload instanceof Uint8Array
      ? Buffer.from(payload)
      : Buffer.from(String(payload ?? ""), "utf8");
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

export function decodeWebSocketFrames(buffer, maxFrameBytes = MAX_WS_FRAME_BYTES) {
  const frames = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let cursor = offset + 2;

    if (payloadLen === 126) {
      if (cursor + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (payloadLen === 127) {
      if (cursor + 8 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(cursor);
      if (bigLen > BigInt(maxFrameBytes)) {
        return { frames, remainder: Buffer.alloc(0), error: "frame_too_large" };
      }
      payloadLen = Number(bigLen);
      cursor += 8;
    }

    if (payloadLen > maxFrameBytes) {
      return { frames, remainder: Buffer.alloc(0), error: "frame_too_large" };
    }

    const maskLen = masked ? 4 : 0;
    if (cursor + maskLen + payloadLen > buffer.length) break;

    let payload;
    if (masked) {
      const mask = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
      payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer[cursor + i] ^ mask[i & 3];
      }
    } else {
      payload = Buffer.from(buffer.subarray(cursor, cursor + payloadLen));
    }

    cursor += payloadLen;
    offset = cursor;
    frames.push({ fin, opcode, masked, payload });
  }

  return {
    frames,
    remainder: offset < buffer.length ? Buffer.from(buffer.subarray(offset)) : Buffer.alloc(0),
    error: null,
  };
}

// --- Persistent SQLite D1 Adapter + Safe VACUUM INTO Backup ---

async function openPersistentSqliteD1(dbPath) {
  mkdirSync(path.dirname(dbPath), { recursive: true });

  // Prefer built-in node:sqlite (Node 22.5+ — used in Dockerfile.enterprise)
  try {
    const nodeSqlite = await import("node:sqlite");
    if (nodeSqlite && typeof nodeSqlite.DatabaseSync === "function") {
      const db = new nodeSqlite.DatabaseSync(dbPath);
      db.exec(CORE_SCHEMA_SQL);
      return {
        driver: "node:sqlite",
        dbPath,
        prepare(sql) {
          let bound = [];
          const stmt = {
            bind(...params) {
              bound = params.map((p) => (p === undefined ? null : p));
              return stmt;
            },
            async first() {
              const row = db.prepare(sql).get(...bound);
              return row === undefined ? null : { ...row };
            },
            async all() {
              const rows = db.prepare(sql).all(...bound);
              return { results: rows.map((r) => ({ ...r })) };
            },
            async run() {
              const r = db.prepare(sql).run(...bound);
              return { success: true, meta: { changes: Number(r.changes || 0) } };
            },
          };
          return stmt;
        },
        async batch(stmts) {
          const out = [];
          for (const s of stmts) out.push(await s.run());
          return out;
        },
        async backup(destFile) {
          const destPath = path.resolve(String(destFile || ""));
          mkdirSync(path.dirname(destPath), { recursive: true });
          const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}`;
          try {
            if (existsSync(tmpPath)) unlinkSync(tmpPath);
            db.prepare("VACUUM INTO ?").run(tmpPath);
            renameSync(tmpPath, destPath);
            const st = statSync(destPath);
            return { source: dbPath, destination: destPath, bytes: st.size, driver: "node:sqlite" };
          } catch (err) {
            try {
              if (existsSync(tmpPath)) unlinkSync(tmpPath);
            } catch {}
            throw err;
          }
        },
        close() {
          db.close();
        },
      };
    }
  } catch {
    // Fall back to persistent Python sqlite3 worker on Node 20
  }

  const pyScript = `
import json, sqlite3, sys
conn = sqlite3.connect(${JSON.stringify(dbPath)}, isolation_level=None)
conn.row_factory = sqlite3.Row
conn.executescript(${JSON.stringify(CORE_SCHEMA_SQL)})
for line in sys.stdin:
    req = json.loads(line)
    op = req["op"]
    sql = req["sql"]
    params = req.get("params", [])
    try:
        cur = conn.execute(sql, params)
        if op == "first":
            row = cur.fetchone()
            out = {"ok": True, "row": dict(row) if row is not None else None}
        elif op == "all":
            rows = [dict(r) for r in cur.fetchall()]
            out = {"ok": True, "results": rows}
        else:
            out = {"ok": True, "changes": cur.rowcount}
    except Exception as exc:
        out = {"ok": False, "error": str(exc)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;
  const proc = spawn("python3", ["-c", pyScript], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = [];
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const waiter = pending.shift();
      if (waiter) waiter.resolve(JSON.parse(line));
    }
  });
  proc.on("exit", () => {
    while (pending.length) {
      pending.shift().reject(new Error("sqlite worker exited unexpectedly"));
    }
  });

  function rpc(op, sql, params) {
    return new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
      proc.stdin.write(JSON.stringify({ op, sql, params }) + "\n");
    });
  }

  return {
    driver: "python3-sqlite3",
    dbPath,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...params) {
          bound = params.map((p) => (p === undefined ? null : p));
          return stmt;
        },
        async first() {
          const r = await rpc("first", sql, bound);
          if (!r.ok) throw new Error(r.error);
          return r.row;
        },
        async all() {
          const r = await rpc("all", sql, bound);
          if (!r.ok) throw new Error(r.error);
          return { results: r.results };
        },
        async run() {
          const r = await rpc("run", sql, bound);
          if (!r.ok) throw new Error(r.error);
          return { success: true, meta: { changes: r.changes } };
        },
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    async backup(destFile) {
      const destPath = path.resolve(String(destFile || ""));
      mkdirSync(path.dirname(destPath), { recursive: true });
      const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}`;
      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath);
        const r = await rpc("run", "VACUUM INTO ?", [tmpPath]);
        if (!r.ok) throw new Error(r.error);
        renameSync(tmpPath, destPath);
        const st = statSync(destPath);
        return { source: dbPath, destination: destPath, bytes: st.size, driver: "python3-sqlite3" };
      } catch (err) {
        try {
          if (existsSync(tmpPath)) unlinkSync(tmpPath);
        } catch {}
        throw err;
      }
    },
    close() {
      try {
        proc.stdin.end();
      } catch {}
      try {
        proc.kill();
      } catch {}
    },
  };
}

export async function backupSqliteDatabase(dbPath, destFile) {
  const resolvedSource = path.resolve(String(dbPath || ""));
  if (!existsSync(resolvedSource)) {
    throw new Error(`Source SQLite database not found: ${resolvedSource}`);
  }
  const db = await openPersistentSqliteD1(resolvedSource);
  try {
    return await db.backup(destFile);
  } finally {
    db.close();
  }
}

function createLocalAssetsFetcher(publicDir = PUBLIC_DIR) {
  return {
    async fetch(input) {
      const req = input instanceof Request ? input : new Request(input);
      const url = new URL(req.url);
      let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      if (!rel || rel.endsWith("/")) rel += "index.html";

      const candidates = [rel];
      if (!path.extname(rel)) candidates.push(`${rel}.html`);

      for (const cand of candidates) {
        const resolved = path.resolve(publicDir, cand);
        if (!resolved.startsWith(publicDir + path.sep) && resolved !== publicDir) continue;
        try {
          const st = statSync(resolved);
          if (!st.isFile()) continue;
          const bytes = readFileSync(resolved);
          const ext = path.extname(resolved).toLowerCase();
          return new Response(req.method === "HEAD" ? null : bytes, {
            status: 200,
            headers: {
              "content-type": MIME_BY_EXT[ext] || "application/octet-stream",
              "content-length": String(bytes.byteLength),
            },
          });
        } catch {
          // Try next candidate
        }
      }
      return new Response("Not Found", { status: 404 });
    },
  };
}

function createMemoryRateLimiter(maxPerMin = 120) {
  const buckets = new Map();
  return {
    async limit({ key }) {
      const now = Date.now();
      const slot = Math.floor(now / 60_000);
      const k = `${key}:${slot}`;
      const count = (buckets.get(k) || 0) + 1;
      buckets.set(k, count);
      if (buckets.size > 5000) buckets.clear();
      return { success: count <= maxPerMin };
    },
  };
}

// --- In-Memory WebSocket Channel Broker + Local Durable Object ROOMS Namespace ---

function createChannelBroker() {
  const channelClients = new Map(); // channelId -> Set<net.Socket>
  const allSockets = new Set();

  function addClient(channelId, socket) {
    let set = channelClients.get(channelId);
    if (!set) {
      set = new Set();
      channelClients.set(channelId, set);
    }
    set.add(socket);
    allSockets.add(socket);
  }

  function removeClient(channelId, socket) {
    const set = channelClients.get(channelId);
    if (set) {
      set.delete(socket);
      if (set.size === 0) channelClients.delete(channelId);
    }
    allSockets.delete(socket);
  }

  function broadcast(channelId, messageText) {
    const set = channelClients.get(channelId);
    if (!set || set.size === 0) return 0;
    const frame = encodeWebSocketFrame(messageText, 0x1);
    let delivered = 0;
    for (const sock of [...set]) {
      if (sock.destroyed || !sock.writable) {
        removeClient(channelId, sock);
        continue;
      }
      try {
        sock.write(frame);
        delivered += 1;
      } catch {
        removeClient(channelId, sock);
        try {
          sock.destroy();
        } catch {}
      }
    }
    return delivered;
  }

  function clientCount(channelId) {
    if (channelId !== undefined) {
      const set = channelClients.get(channelId);
      return set ? set.size : 0;
    }
    return allSockets.size;
  }

  function closeAll() {
    for (const sock of [...allSockets]) {
      try {
        sock.end(encodeWebSocketFrame(Buffer.alloc(0), 0x8));
      } catch {}
      try {
        sock.destroy();
      } catch {}
    }
    channelClients.clear();
    allSockets.clear();
  }

  return { addClient, removeClient, broadcast, clientCount, closeAll };
}

function createLocalRoomsNamespace(broker) {
  return {
    idFromName(name) {
      return { name: String(name) };
    },
    get(id) {
      const channelId = typeof id === "object" && id && id.name ? String(id.name) : String(id || "");
      return {
        async fetch(input, init) {
          const req = input instanceof Request ? input : new Request(input, init);
          const url = new URL(req.url);
          if (url.pathname === "/broadcast" && req.method === "POST") {
            const payload = await req.text();
            const delivered = broker.broadcast(channelId, payload);
            return new Response(
              JSON.stringify({ ok: true, mode: "selfhost-local", channel: channelId, delivered }),
              {
                status: 200,
                headers: { "content-type": "application/json" },
              }
            );
          }
          return new Response(
            JSON.stringify({
              ok: true,
              mode: "selfhost-local",
              channel: channelId,
              connected_clients: broker.clientCount(channelId),
            }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            }
          );
        },
      };
    },
  };
}

// --- Self-Host Request Auth Helper (Session Cookie or Scoped Bearer PAT) ---

function parseCookieHeader(cookieHeader) {
  const out = {};
  for (const part of String(cookieHeader || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
      }
    }
  }
  return out;
}

function sha256HexSync(value) {
  return createHash("sha256").update(String(value || "")).digest("hex");
}

async function resolveSelfHostUser(headers, db, queryToken = "") {
  const nowIso = new Date().toISOString();
  const cookies = parseCookieHeader(headers.cookie);
  const rawSession = cookies["__Host-oaw_s"];
  if (rawSession && rawSession.length <= 100) {
    const row = await db
      .prepare(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ? AND s.expires_at > ?`
      )
      .bind(sha256HexSync(rawSession), nowIso)
      .first();
    if (row) return { ...row, viaToken: false, scopes: ["read", "write"] };
  }

  let rawBearer = "";
  const authHeader = String(headers.authorization || "");
  if (/^bearer\s+/i.test(authHeader)) {
    rawBearer = authHeader.replace(/^bearer\s+/i, "").trim();
  } else if (queryToken) {
    rawBearer = String(queryToken).trim();
  }
  if (rawBearer && rawBearer.length <= 200) {
    const row = await db
      .prepare(
        `SELECT u.*, t.id AS token_id, t.scopes AS token_scopes
         FROM api_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > ?)`
      )
      .bind(sha256HexSync(rawBearer), nowIso)
      .first();
    if (row) {
      const scopes = String(row.token_scopes || "read")
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return { ...row, viaToken: true, scopes };
    }
  }
  return null;
}

function sanitizeFilename(raw) {
  const base = path.basename(String(raw || "attachment.bin")).replace(/[\r\n\0"\\/:*?<>|]+/g, "_").trim();
  return (base || "attachment.bin").slice(0, 180);
}

function writeJsonResponse(nodeRes, status, data) {
  const body = JSON.stringify(data);
  nodeRes.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  nodeRes.end(body);
}

function rejectUpgrade(socket, statusCode, reason) {
  try {
    socket.end(
      `HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${reason.length}\r\n\r\n${reason}`
    );
  } catch {}
  try {
    socket.destroy();
  } catch {}
}

function isSelfHostSiteAdmin(user, env) {
  if (!user || user.banned_at || !user.login) return false;
  const configured = env && env.SITE_ADMIN_LOGINS != null ? String(env.SITE_ADMIN_LOGINS).trim() : "";
  if (!configured) return false;
  const login = String(user.login).toLowerCase();
  return configured
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(login);
}

function resolveForwardedProto(headers, fallback = "http") {
  const raw = String((headers && headers["x-forwarded-proto"]) || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return raw === "https" || raw === "http" ? raw : fallback;
}

// --- Local Blob Attachment Handler (/api/enterprise/blobs) ---

async function handleEnterpriseBlobsRequest(nodeReq, nodeRes, parsed, db, blobsDir, env = {}) {
  const method = (nodeReq.method || "GET").toUpperCase();
  const user = await resolveSelfHostUser(nodeReq.headers, db);
  if (!user) {
    writeJsonResponse(nodeRes, 401, {
      error: {
        code: "auth_required",
        message: "Sign in or send Authorization: Bearer token to access enterprise blobs",
      },
    });
    return;
  }
  if (user.banned_at) {
    writeJsonResponse(nodeRes, 403, { error: { code: "banned", message: "This account is suspended" } });
    return;
  }

  const pathname = parsed.pathname.replace(/\/+$/, "");

  // GET /api/enterprise/blobs — list uploaded blobs (scoped to caller unless site admin)
  if (pathname === "/api/enterprise/blobs" && (method === "GET" || method === "HEAD")) {
    const isAdmin = isSelfHostSiteAdmin(user, env);
    const res = isAdmin
      ? await db
          .prepare(
            `SELECT id, filename, content_type, byte_size, sha256, uploader_id, created_at
             FROM enterprise_blobs ORDER BY created_at DESC LIMIT 100`
          )
          .all()
      : await db
          .prepare(
            `SELECT id, filename, content_type, byte_size, sha256, uploader_id, created_at
             FROM enterprise_blobs WHERE uploader_id = ? ORDER BY created_at DESC LIMIT 100`
          )
          .bind(user.id)
          .all();
    const blobs = (res.results || []).map((row) => ({
      ...row,
      url: `/api/enterprise/blobs/${row.id}`,
    }));
    if (method === "HEAD") {
      nodeRes.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      nodeRes.end();
      return;
    }
    writeJsonResponse(nodeRes, 200, { ok: true, blobs });
    return;
  }

  // POST /api/enterprise/blobs — upload local blob to $OPENAW_DATA_DIR/blobs/
  if (pathname === "/api/enterprise/blobs" && method === "POST") {
    if (user.viaToken && !user.scopes.includes("write")) {
      writeJsonResponse(nodeRes, 403, {
        error: { code: "insufficient_scope", message: "Write scope required to upload blobs" },
      });
      return;
    }

    const chunks = [];
    let total = 0;
    for await (const chunk of nodeReq) {
      total += chunk.length;
      if (total > MAX_BLOB_BYTES + 1024 * 1024) {
        writeJsonResponse(nodeRes, 413, {
          error: { code: "too_large", message: `Blob exceeds ${MAX_BLOB_BYTES} byte limit` },
        });
        return;
      }
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks);
    const reqCt = String(nodeReq.headers["content-type"] || "").toLowerCase();

    let filename = sanitizeFilename(nodeReq.headers["x-filename"] || "attachment.bin");
    let contentType = "application/octet-stream";
    let fileBytes;

    if (reqCt.startsWith("application/json")) {
      let parsedBody;
      try {
        parsedBody = JSON.parse(rawBody.toString("utf8") || "{}");
      } catch {
        writeJsonResponse(nodeRes, 400, { error: { code: "bad_json", message: "Body must be valid JSON" } });
        return;
      }
      if (!parsedBody || typeof parsedBody !== "object") {
        writeJsonResponse(nodeRes, 400, { error: { code: "bad_json", message: "Body must be a JSON object" } });
        return;
      }
      if (parsedBody.filename) filename = sanitizeFilename(parsedBody.filename);
      if (parsedBody.content_type && typeof parsedBody.content_type === "string") {
        contentType = parsedBody.content_type.replace(/[\r\n]/g, "").trim().slice(0, 120) || contentType;
      }
      if (typeof parsedBody.data_base64 === "string") {
        fileBytes = Buffer.from(parsedBody.data_base64, "base64");
      } else if (typeof parsedBody.content === "string") {
        fileBytes = Buffer.from(parsedBody.content, "utf8");
        if (!parsedBody.content_type) contentType = "text/plain; charset=utf-8";
      } else {
        writeJsonResponse(nodeRes, 400, {
          error: { code: "invalid", message: "Provide data_base64 or content in JSON payload" },
        });
        return;
      }
    } else {
      fileBytes = rawBody;
      if (reqCt) contentType = reqCt.split(";")[0].trim().slice(0, 120) || contentType;
    }

    if (!fileBytes || fileBytes.length === 0) {
      writeJsonResponse(nodeRes, 400, { error: { code: "invalid", message: "Blob payload must not be empty" } });
      return;
    }
    if (fileBytes.length > MAX_BLOB_BYTES) {
      writeJsonResponse(nodeRes, 413, {
        error: { code: "too_large", message: `Blob exceeds ${MAX_BLOB_BYTES} byte limit` },
      });
      return;
    }

    mkdirSync(blobsDir, { recursive: true });
    const blobId = `blob_${randomBytes(12).toString("hex")}`;
    const targetPath = path.resolve(blobsDir, blobId);
    if (!targetPath.startsWith(blobsDir + path.sep)) {
      writeJsonResponse(nodeRes, 400, { error: { code: "invalid", message: "Invalid blob path" } });
      return;
    }

    const sha256 = createHash("sha256").update(fileBytes).digest("hex");
    const createdAt = new Date().toISOString();
    writeFileSync(targetPath, fileBytes);
    await db
      .prepare(
        `INSERT INTO enterprise_blobs (id, filename, content_type, byte_size, sha256, uploader_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(blobId, filename, contentType, fileBytes.length, sha256, user.id, createdAt)
      .run();

    writeJsonResponse(nodeRes, 201, {
      ok: true,
      blob: {
        id: blobId,
        filename,
        content_type: contentType,
        byte_size: fileBytes.length,
        sha256,
        uploader_id: user.id,
        url: `/api/enterprise/blobs/${blobId}`,
        created_at: createdAt,
      },
    });
    return;
  }

  // GET / HEAD / DELETE /api/enterprise/blobs/:blobId
  const blobMatch = /^\/api\/enterprise\/blobs\/([^/]+)$/.exec(pathname);
  if (blobMatch) {
    let blobId;
    try {
      blobId = decodeURIComponent(blobMatch[1]);
    } catch {
      writeJsonResponse(nodeRes, 400, { error: { code: "invalid", message: "Invalid blob ID encoding" } });
      return;
    }
    if (!BLOB_ID_RE.test(blobId)) {
      writeJsonResponse(nodeRes, 400, { error: { code: "invalid", message: "Invalid blob ID" } });
      return;
    }
    const targetPath = path.resolve(blobsDir, blobId);
    if (!targetPath.startsWith(blobsDir + path.sep)) {
      writeJsonResponse(nodeRes, 400, { error: { code: "invalid", message: "Invalid blob path" } });
      return;
    }
    const row = await db.prepare(`SELECT * FROM enterprise_blobs WHERE id = ?`).bind(blobId).first();
    if (!row || !existsSync(targetPath)) {
      writeJsonResponse(nodeRes, 404, { error: { code: "not_found", message: "Blob not found" } });
      return;
    }

    if (method === "GET" || method === "HEAD") {
      const canRead =
        row.uploader_id === user.id ||
        isSelfHostSiteAdmin(user, env) ||
        Boolean(
          row.uploader_id &&
            (await db
              .prepare(
                `SELECT 1 AS ok
                 FROM memberships m1
                 JOIN memberships m2 ON m1.project_id = m2.project_id
                 WHERE m1.user_id = ? AND m2.user_id = ?
                   AND m1.banned_at IS NULL AND m2.banned_at IS NULL
                 LIMIT 1`
              )
              .bind(user.id, row.uploader_id)
              .first())
        );
      if (!canRead) {
        writeJsonResponse(nodeRes, 404, { error: { code: "not_found", message: "Blob not found" } });
        return;
      }
      const bytes = readFileSync(targetPath);
      const safeName = sanitizeFilename(row.filename);
      nodeRes.writeHead(200, {
        "content-type": row.content_type || "application/octet-stream",
        "content-length": String(bytes.byteLength),
        "content-disposition": `attachment; filename="${safeName}"`,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
        etag: `"${row.sha256}"`,
      });
      nodeRes.end(method === "HEAD" ? undefined : bytes);
      return;
    }

    if (method === "DELETE") {
      if (user.viaToken && !user.scopes.includes("write")) {
        writeJsonResponse(nodeRes, 403, {
          error: { code: "insufficient_scope", message: "Write scope required to delete blobs" },
        });
        return;
      }
      if (row.uploader_id !== user.id && !isSelfHostSiteAdmin(user, env)) {
        writeJsonResponse(nodeRes, 403, {
          error: { code: "forbidden", message: "Only the uploader or a site administrator can delete this blob" },
        });
        return;
      }
      try {
        unlinkSync(targetPath);
      } catch {}
      await db.prepare(`DELETE FROM enterprise_blobs WHERE id = ?`).bind(blobId).run();
      writeJsonResponse(nodeRes, 200, { ok: true, deleted: blobId });
      return;
    }
  }

  writeJsonResponse(nodeRes, 405, { error: { code: "method_not_allowed", message: "Method not allowed" } });
}

// --- Self-Hosted Enterprise Server ---

export async function startSelfHostServer(opts = {}) {
  const host = opts.host || process.env.HOST || "0.0.0.0";
  const port = Number(opts.port ?? process.env.PORT ?? 8787);
  const dataDir = path.resolve(opts.dataDir || process.env.OPENAW_DATA_DIR || "/tmp/openaw-enterprise-data");
  const dbPath = path.join(dataDir, "openaw.sqlite");
  const blobsDir = path.join(dataDir, "blobs");
  mkdirSync(blobsDir, { recursive: true });

  const rawPriv = opts.privateInstance ?? process.env.OPENAW_PRIVATE_INSTANCE ?? "1";
  const privateInstance =
    rawPriv === true ||
    rawPriv === 1 ||
    String(rawPriv).trim().toLowerCase() === "1" ||
    String(rawPriv).trim().toLowerCase() === "true";
  const orgName = String(opts.orgName || process.env.OPENAW_ORG_NAME || "Private Enterprise Workspace").trim();

  const db = await openPersistentSqliteD1(dbPath);
  const assets = createLocalAssetsFetcher(opts.publicDir || PUBLIC_DIR);
  const broker = createChannelBroker();

  const env = {
    DB: db,
    A30LINK_DB: db,
    ASSETS: assets,
    ROOMS: createLocalRoomsNamespace(broker),
    RL_WRITE: createMemoryRateLimiter(Number(process.env.OPENAW_RL_WRITE || 120)),
    RL_AUTH: createMemoryRateLimiter(Number(process.env.OPENAW_RL_AUTH || 60)),
    RL_MCP: createMemoryRateLimiter(Number(process.env.OPENAW_RL_MCP || 300)),
    APP_ORIGIN: opts.appOrigin || process.env.APP_ORIGIN || `http://127.0.0.1:${port}`,
    APP_VERSION: process.env.APP_VERSION || "enterprise-selfhost-1.0",
    OPENAW_PRIVATE_INSTANCE: privateInstance ? "1" : "0",
    OPENAW_ORG_NAME: orgName,
    NOINDEX: privateInstance ? "1" : String(process.env.NOINDEX || "0"),
    SITE_ADMIN_LOGINS: opts.siteAdminLogins ?? process.env.SITE_ADMIN_LOGINS ?? "",
    ZEROAUTHY_OIDC_ISSUER: opts.zeroAuthyIssuer ?? process.env.ZEROAUTHY_OIDC_ISSUER ?? "",
    ZEROAUTHY_OIDC_CLIENT_ID: process.env.ZEROAUTHY_OIDC_CLIENT_ID || "openaw",
    ZEROAUTHY_OIDC_CLIENT_SECRET: process.env.ZEROAUTHY_OIDC_CLIENT_SECRET || "",
    AITHERIUM_OIDC_CLIENT_SECRET: process.env.AITHERIUM_OIDC_CLIENT_SECRET || "",
    SESSION_SECRET: process.env.SESSION_SECRET || "",
    GTM_WEBHOOK_SEAL_KEY: process.env.GTM_WEBHOOK_SEAL_KEY || "",
    CRM_WEBHOOK_SEAL_KEY: process.env.CRM_WEBHOOK_SEAL_KEY || "",
    SALESCOMPEL_URL: opts.salescompelUrl ?? process.env.SALESCOMPEL_URL ?? "",
    SIGNXLINE_URL: opts.signxlineUrl ?? process.env.SIGNXLINE_URL ?? "",
    GIDORA_URL: opts.gidoraUrl ?? process.env.GIDORA_URL ?? "",
    SIGNX_WEBHOOK_SECRET: opts.signxWebhookSecret ?? process.env.SIGNX_WEBHOOK_SECRET ?? "",
    GIDORA_WEBHOOK_SECRET: opts.gidoraWebhookSecret ?? process.env.GIDORA_WEBHOOK_SECRET ?? "",
    GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID || "",
    GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET || "",
    GITHUB_WEBHOOK_SECRET: opts.githubWebhookSecret ?? process.env.GITHUB_WEBHOOK_SECRET ?? "",
    MIN_GITHUB_ACCOUNT_DAYS: process.env.MIN_GITHUB_ACCOUNT_DAYS || "7",
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY || "",
    TURNSTILE_SECRET: process.env.TURNSTILE_SECRET || "",
    EXA_API_KEY: opts.exaApiKey ?? process.env.EXA_API_KEY ?? "",
    EXA_BYOK_MASTER_KEY: process.env.EXA_BYOK_MASTER_KEY || "",
    AITHER_MODEL_LANE: opts.aitherModelLane ?? process.env.AITHER_MODEL_LANE ?? "aitherzeal-35b",
    AITHER_NEXUS_URL: opts.aitherNexusUrl ?? process.env.AITHER_NEXUS_URL ?? "",
    AITHER_AUTO_ONTOLOGY_URL: opts.aitherAutoOntologyUrl ?? process.env.AITHER_AUTO_ONTOLOGY_URL ?? "",
    A30_SH_ORIGIN: process.env.A30_SH_ORIGIN || "",
    API_ORIGIN: process.env.API_ORIGIN || "",
    GATEWAY_ORIGIN: process.env.GATEWAY_ORIGIN || "",
    WEIGHTS_ORIGIN: process.env.WEIGHTS_ORIGIN || "",
    HEADSCALE_API_URL: process.env.HEADSCALE_API_URL || "",
    AITHER_BROWSER_EDGE_URL: process.env.AITHER_BROWSER_EDGE_URL || "",
    PLUTUS_TENANT_ROUTER_ORIGIN: process.env.PLUTUS_TENANT_ROUTER_ORIGIN || "",
    GENESIS_URL: opts.genesisUrl ?? process.env.GENESIS_URL ?? "",
    GENESIS_INTERNAL_TOKEN: opts.genesisInternalToken ?? process.env.GENESIS_INTERNAL_TOKEN ?? "",
    ...(opts.extraEnv && typeof opts.extraEnv === "object" ? opts.extraEnv : {}),
  };

  const ctx = {
    waitUntil(promise) {
      Promise.resolve(promise).catch(() => {});
    },
    passThroughOnException() {},
  };

  const server = http.createServer(async (nodeReq, nodeRes) => {
    try {
      const reqHost = nodeReq.headers.host || `127.0.0.1:${port}`;
      const reqProto = resolveForwardedProto(nodeReq.headers, "http");
      const fullUrl = `${reqProto}://${reqHost}${nodeReq.url || "/"}`;
      const parsed = new URL(fullUrl);

      if (parsed.pathname === "/healthz" && (nodeReq.method === "GET" || nodeReq.method === "HEAD")) {
        const body = JSON.stringify({
          ok: true,
          mode: "enterprise_selfhost",
          private_instance: privateInstance,
          org_name: orgName,
          sqlite_driver: db.driver,
          ws_clients: broker.clientCount(),
          integrations: {
            zeroauthy: Boolean(env.ZEROAUTHY_OIDC_ISSUER),
            salescompel: Boolean(env.SALESCOMPEL_URL),
            signxline: Boolean(env.SIGNXLINE_URL),
            gidora: Boolean(env.GIDORA_URL),
          },
        });
        nodeRes.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        nodeRes.end(nodeReq.method === "HEAD" ? undefined : body);
        return;
      }

      if (parsed.pathname === "/api/enterprise/blobs" || parsed.pathname.startsWith("/api/enterprise/blobs/")) {
        await handleEnterpriseBlobsRequest(nodeReq, nodeRes, parsed, db, blobsDir, env);
        return;
      }

      const chunks = [];
      if (nodeReq.method !== "GET" && nodeReq.method !== "HEAD") {
        let totalBytes = 0;
        for await (const chunk of nodeReq) {
          totalBytes += chunk.length;
          if (totalBytes > MAX_REQUEST_BODY_BYTES) {
            writeJsonResponse(nodeRes, 413, {
              error: { code: "too_large", message: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} byte limit` },
            });
            return;
          }
          chunks.push(chunk);
        }
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(nodeReq.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : String(v));
      }
      const webReq = new Request(fullUrl, {
        method: nodeReq.method || "GET",
        headers,
        body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
      });

      const webRes = await worker.fetch(webReq, env, ctx);
      const outHeaders = {};
      webRes.headers.forEach((v, k) => {
        if (k.toLowerCase() !== "set-cookie") outHeaders[k] = v;
      });
      const setCookies = typeof webRes.headers.getSetCookie === "function"
        ? webRes.headers.getSetCookie()
        : (webRes.headers.get("set-cookie") ? [webRes.headers.get("set-cookie")] : []);
      if (setCookies.length === 1) {
        outHeaders["set-cookie"] = setCookies[0];
      } else if (setCookies.length > 1) {
        outHeaders["set-cookie"] = setCookies;
      }

      nodeRes.writeHead(webRes.status, outHeaders);
      if (nodeReq.method === "HEAD" || !webRes.body) {
        nodeRes.end();
      } else {
        const resCt = String(webRes.headers.get("content-type") || "").toLowerCase();
        if (resCt.includes("text/event-stream")) {
          if (typeof nodeRes.flushHeaders === "function") nodeRes.flushHeaders();
          const reader = webRes.body.getReader();
          const onAbort = () => {
            reader.cancel().catch(() => {});
          };
          nodeReq.on("close", onAbort);
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (nodeRes.destroyed || nodeRes.writableEnded) break;
              nodeRes.write(Buffer.from(value));
            }
          } finally {
            nodeReq.off("close", onAbort);
            if (!nodeRes.writableEnded) nodeRes.end();
          }
        } else {
          const ab = await webRes.arrayBuffer();
          nodeRes.end(Buffer.from(ab));
        }
      }
    } catch (err) {
      if (!nodeRes.headersSent) {
        nodeRes.writeHead(500, { "content-type": "application/json" });
        nodeRes.end(JSON.stringify({ ok: false, error: "internal_error", message: String((err && err.message) || err) }));
      } else if (!nodeRes.writableEnded) {
        nodeRes.end();
      }
    }
  });

  // Real RFC 6455 WebSocket upgrade handler for /ws/channels/:channelId
  server.on("upgrade", async (nodeReq, socket, head) => {
    try {
      const reqHost = nodeReq.headers.host || `127.0.0.1:${port}`;
      const reqProto = resolveForwardedProto(nodeReq.headers, "http");
      const parsed = new URL(`${reqProto}://${reqHost}${nodeReq.url || "/"}`);
      const match = /^\/ws\/channels\/([^/]+)\/?$/.exec(parsed.pathname);
      if (!match) {
        rejectUpgrade(socket, 404, "Not Found");
        return;
      }

      const upgradeHdr = String(nodeReq.headers.upgrade || "").toLowerCase();
      const wsKey = String(nodeReq.headers["sec-websocket-key"] || "").trim();
      if (upgradeHdr !== "websocket" || !wsKey) {
        rejectUpgrade(socket, 400, "Bad Request");
        return;
      }

      const reqOrigin = nodeReq.headers.origin;
      if (reqOrigin) {
        const allowedOrigins = new Set([
          String(env.APP_ORIGIN || "").replace(/\/+$/, ""),
          `http://${reqHost}`,
          `https://${reqHost}`,
        ]);
        if (!allowedOrigins.has(String(reqOrigin).replace(/\/+$/, ""))) {
          rejectUpgrade(socket, 403, "Forbidden");
          return;
        }
      }

      let channelId;
      try {
        channelId = decodeURIComponent(match[1]);
      } catch {
        rejectUpgrade(socket, 400, "Bad Request");
        return;
      }
      const channel = await db
        .prepare(`SELECT id, project_id FROM channels WHERE id = ?`)
        .bind(channelId)
        .first();
      if (!channel) {
        rejectUpgrade(socket, 404, "Not Found");
        return;
      }

      const project = await db
        .prepare(`SELECT id, visibility FROM projects WHERE id = ?`)
        .bind(channel.project_id)
        .first();
      if (!project) {
        rejectUpgrade(socket, 404, "Not Found");
        return;
      }

      const user = await resolveSelfHostUser(nodeReq.headers, db, parsed.searchParams.get("token") || "");
      if (user && user.banned_at) {
        rejectUpgrade(socket, 403, "Forbidden");
        return;
      }
      if (privateInstance && !user) {
        rejectUpgrade(socket, 401, "Unauthorized");
        return;
      }
      if (project.visibility === "private") {
        if (!user) {
          rejectUpgrade(socket, 404, "Not Found");
          return;
        }
        const membership = await db
          .prepare(`SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ?`)
          .bind(project.id, user.id)
          .first();
        if (!membership || membership.banned_at) {
          rejectUpgrade(socket, 404, "Not Found");
          return;
        }
      }

      const acceptKey = computeWebSocketAcceptKey(wsKey);
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${acceptKey}\r\n` +
          "\r\n"
      );
      socket.setNoDelay(true);
      broker.addClient(channel.id, socket);

      let rxBuf = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);

      const processIncoming = () => {
        if (rxBuf.length === 0) return;
        const { frames, remainder, error } = decodeWebSocketFrames(rxBuf);
        rxBuf = remainder;
        if (error) {
          try {
            const closePayload = Buffer.alloc(2);
            closePayload.writeUInt16BE(1009, 0);
            socket.end(encodeWebSocketFrame(closePayload, 0x8));
          } catch {}
          broker.removeClient(channel.id, socket);
          socket.destroy();
          return;
        }
        for (const frame of frames) {
          if (frame.opcode === 0x8) {
            // Close frame
            try {
              socket.end(encodeWebSocketFrame(frame.payload.subarray(0, 2), 0x8));
            } catch {}
            broker.removeClient(channel.id, socket);
            socket.destroy();
            return;
          }
          if (frame.opcode === 0x9) {
            // Ping -> Pong
            try {
              socket.write(encodeWebSocketFrame(frame.payload, 0xa));
            } catch {}
          } else if (frame.opcode === 0x1) {
            // Text message (match ChannelRoom: keep-alive "ping" -> "pong")
            const txt = frame.payload.toString("utf8").trim();
            if (txt === "ping") {
              try {
                socket.write(encodeWebSocketFrame("pong", 0x1));
              } catch {}
            }
          }
        }
      };

      socket.on("data", (chunk) => {
        rxBuf = rxBuf.length > 0 ? Buffer.concat([rxBuf, chunk]) : Buffer.from(chunk);
        processIncoming();
      });

      const cleanup = () => {
        broker.removeClient(channel.id, socket);
      };
      socket.on("close", cleanup);
      socket.on("end", cleanup);
      socket.on("error", cleanup);

      if (rxBuf.length > 0) processIncoming();
    } catch {
      rejectUpgrade(socket, 500, "Internal Server Error");
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  env.APP_ORIGIN = opts.appOrigin || process.env.APP_ORIGIN || `http://127.0.0.1:${actualPort}`;

  return {
    server,
    db,
    env,
    broker,
    dbPath,
    blobsDir,
    port: actualPort,
    baseUrl: `http://127.0.0.1:${actualPort}`,
    wsUrl: `ws://127.0.0.1:${actualPort}`,
    async backup(destFile) {
      return db.backup(destFile);
    },
    async close() {
      broker.closeAll();
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const backupIdx = process.argv.indexOf("--backup");
  if (backupIdx !== -1) {
    const targetFile = process.argv[backupIdx + 1];
    if (!targetFile || targetFile.startsWith("--")) {
      console.error("Usage: node src/selfhost-server.mjs --backup <output-file.sqlite>");
      process.exit(1);
    }
    const dataDir = path.resolve(process.env.OPENAW_DATA_DIR || "/tmp/openaw-enterprise-data");
    const dbPath = path.join(dataDir, "openaw.sqlite");
    backupSqliteDatabase(dbPath, targetFile)
      .then((info) => {
        console.log(JSON.stringify({ ok: true, ...info }));
        process.exit(0);
      })
      .catch((err) => {
        console.error(JSON.stringify({ ok: false, error: String((err && err.message) || err) }));
        process.exit(1);
      });
  } else {
    startSelfHostServer().then((instance) => {
      const { port, env } = instance;
      console.log(
        `[openAW Enterprise] listening on :${port} (org="${env.OPENAW_ORG_NAME}", private=${env.OPENAW_PRIVATE_INSTANCE}, origin=${env.APP_ORIGIN})`
      );
      let shuttingDown = false;
      const shutdown = (sig) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`[openAW Enterprise] received ${sig}, closing SQLite WAL and connections...`);
        instance.close().then(
          () => process.exit(0),
          () => process.exit(1)
        );
      };
      process.on("SIGTERM", () => shutdown("SIGTERM"));
      process.on("SIGINT", () => shutdown("SIGINT"));
    });
  }
}
