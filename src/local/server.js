// src/local/server.js — Self-hosted Node 22 HTTP + WebSocket server + aither-sidecar orchestration
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import worker from "../worker.js";
import { createLocalAssets } from "./assets.js";
import { loadOrCreateLocalSecrets } from "./crypto-secrets.js";
import { openSqliteD1, runMigrations } from "./d1-sqlite.js";
import { buildLocalEnv, installOfflineFetchGuard } from "./env.js";
import { createLocalMediaStore } from "./media-store.js";
import { createLocalRateLimiters } from "./rate-limit.js";
import { createLocalRooms } from "./rooms-do.js";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..", "..");

function normalizeRemoteIp(addr) {
  const s = String(addr || "127.0.0.1");
  if (s.startsWith("::ffff:")) return s.slice(7);
  if (s === "::1") return "127.0.0.1";
  return s;
}

function findFreePort(host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      const port = addr && typeof addr === "object" ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForSidecarHealth(
  sidecarUrl,
  childProc,
  timeoutMs = 15000,
  { internalSecret = "", bootNonce = "" } = {}
) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  const healthUrl = internalSecret && bootNonce ? `${sidecarUrl}/internal/health` : `${sidecarUrl}/health`;
  const headers = internalSecret && bootNonce ? { "x-aither-sidecar-secret": internalSecret } : {};

  while (Date.now() < deadline) {
    if (childProc && childProc.exitCode !== null) {
      throw new Error(`aither-sidecar exited prematurely with code ${childProc.exitCode}`);
    }
    try {
      const res = await fetch(healthUrl, { headers, signal: AbortSignal.timeout(1000) });
      if (res.ok) {
        const body = await res.json().catch(() => null);
        if (body && body.status === "ok") {
          if (!bootNonce || body.boot_nonce === bootNonce) {
            if (childProc && childProc.exitCode !== null) {
              throw new Error(`aither-sidecar exited prematurely with code ${childProc.exitCode}`);
            }
            return;
          }
          lastErr = new Error("Sidecar health nonce mismatch (port occupied by foreign listener)");
        }
      }
    } catch (err) {
      lastErr = err;
    }
    if (childProc && childProc.exitCode !== null) {
      throw new Error(`aither-sidecar exited prematurely with code ${childProc.exitCode}`);
    }
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (childProc) childProc.removeListener("exit", done);
        resolve();
      };
      const timer = setTimeout(done, 150);
      if (childProc) childProc.once("exit", done);
    });
  }
  throw new Error(`Timed out waiting for aither-sidecar at ${sidecarUrl}: ${lastErr ? lastErr.message : "no response"}`);
}

async function seedHubIfEmpty(db) {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM projects").first();
  if (row && Number(row.n) > 0) return;

  const hubId = "prj_hub_openaw";
  const now = new Date().toISOString();
  const channels = [
    ["ch_hub_welcome", "welcome", "welcome", "info", "Overview of the project and roadmap.", "Project leads maintain the overview here.", "[]", 0, 0, 1],
    ["ch_hub_rules", "rules", "rules", "info", "Community rules and Code of Conduct.", "Community guidelines for this project.", "[]", 0, 0, 2],
    ["ch_hub_updates", "updates", "updates", "forum", "History of updates, active work, and verified contributors.", "Contributors and leads post updates here.", '["Update","Release","Milestone"]', 0, 1, 3],
    ["ch_hub_general", "general", "general", "text", "General communication.", "Keep discussions focused and constructive.", "[]", 0, 0, 4],
    ["ch_hub_help", "help", "help", "text", "General communication and support.", "Ask questions and help other members.", "[]", 0, 0, 5],
    ["ch_hub_dev", "dev", "dev", "text", "Contributor development chat and RFCs.", "Collaborate on implementation, reviews, and technical proposals.", "[]", 0, 0, 6],
    ["ch_hub_roadmap", "roadmap", "roadmap", "forum", "Now, Next, and Later plans (shown in Welcome).", "Track active priorities and upcoming work.", '["Roadmap"]', 1, 1, 7],
    ["ch_hub_rfcs", "rfcs", "rfcs", "forum", "Design proposals and architectural decisions (shown in Dev).", "Propose changes and record decisions.", '["RFC","Architecture","Design"]', 0, 1, 8]
  ];

  const stmts = [
    db
      .prepare(
        `INSERT OR IGNORE INTO projects (id, slug, name, description, repo_full_name, is_hub, visibility, join_policy, discussion_policy, verify_min_merged, position, created_at)
         VALUES (?, 'openaw', 'openAW', 'Open Agent Workspace & Sovereign Unified Social Hub', NULL, 1, 'public', 'open', 'members', 1, 0, ?)`
      )
      .bind(hubId, now),
    ...channels.map(([id, key, name, type, topic, guide, tags, lanes, indexable, pos]) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO channels (id, project_id, key, name, type, topic, guide, tags, lanes, indexable, slow_mode_s, position)
           VALUES (?,?,?,?,?,?,?,?,?,?,0,?)`
        )
        .bind(id, hubId, key, name, type, topic, guide, tags, lanes, indexable, pos)
    )
  ];
  await db.batch(stmts);
}

export function toWebRequest(nodeReq, baseOrigin, bodyBuf = null) {
  let rawUrl = String(nodeReq.url || "/");
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl)) {
    let abs;
    try {
      abs = new URL(rawUrl);
    } catch {
      const err = new Error("Malformed request target");
      err.statusCode = 400;
      throw err;
    }
    if (abs.protocol !== "http:" && abs.protocol !== "https:") {
      const err = new Error("Unsupported request target protocol");
      err.statusCode = 400;
      throw err;
    }
    rawUrl = `${abs.pathname || "/"}${abs.search || ""}`;
  }
  const safeUrl = rawUrl.replace(/^[/\\]+/, "/");
  const expectedOrigin = new URL(baseOrigin).origin;
  const reqUrl = new URL(safeUrl.startsWith("/") ? safeUrl : `/${safeUrl}`, expectedOrigin);
  if (reqUrl.origin !== expectedOrigin) {
    const err = new Error("Request target origin mismatch");
    err.statusCode = 400;
    throw err;
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(nodeReq.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else {
      headers.set(k, String(v));
    }
  }
  headers.set("cf-connecting-ip", normalizeRemoteIp(nodeReq.socket && nodeReq.socket.remoteAddress));
  const method = (nodeReq.method || "GET").toUpperCase();
  const init = { method, headers };
  if (method !== "GET" && method !== "HEAD" && bodyBuf && bodyBuf.length > 0) {
    init.body = bodyBuf;
  }
  return new Request(reqUrl.toString(), init);
}

function readNodeRequestBody(nodeReq, maxBytes = 16 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const failTooLarge = () => {
      const err = new Error("Request body too large");
      err.statusCode = 413;
      err.code = "too_large";
      // Drain remaining incoming bytes cleanly without destroying the socket before 413 flushes
      nodeReq.resume();
      reject(err);
    };
    const contentLen = Number(nodeReq.headers["content-length"]);
    if (Number.isFinite(contentLen) && contentLen > maxBytes) {
      failTooLarge();
      return;
    }
    const chunks = [];
    let total = 0;
    let settled = false;
    nodeReq.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        chunks.length = 0;
        failTooLarge();
        return;
      }
      chunks.push(chunk);
    });
    nodeReq.on("end", () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });
    nodeReq.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function writeWebResponse(nodeRes, webRes, method) {
  nodeRes.statusCode = webRes.status || 200;
  const setCookies = typeof webRes.headers.getSetCookie === "function" ? webRes.headers.getSetCookie() : [];
  for (const [k, v] of webRes.headers.entries()) {
    if (k.toLowerCase() === "set-cookie") continue;
    nodeRes.setHeader(k, v);
  }
  if (setCookies.length > 0) {
    nodeRes.setHeader("set-cookie", setCookies);
  }
  if (method === "HEAD" || !webRes.body) {
    nodeRes.end();
    return;
  }
  const buf = Buffer.from(await webRes.arrayBuffer());
  nodeRes.end(buf);
}

export async function startLocalServer(options = {}) {
  const host = options.host || process.env.OPENAW_HOST || "127.0.0.1";
  const requestedPort = options.port !== undefined ? Number(options.port) : Number(process.env.OPENAW_PORT || 8787);

  const dataDir = path.resolve(options.dataDir || process.env.OPENAW_DATA_DIR || path.join(REPO_ROOT, ".openaw-data"));
  const dbPath = options.dbPath || process.env.OPENAW_DB_PATH || path.join(dataDir, "openaw.sqlite");
  const publicDir = path.resolve(options.publicDir || path.join(REPO_ROOT, "public"));
  const migrationsDir = path.resolve(options.migrationsDir || path.join(REPO_ROOT, "migrations"));
  const sidecarDir = path.resolve(options.sidecarDir || path.join(REPO_ROOT, "aither-sidecar"));

  const { secrets } = loadOrCreateLocalSecrets(dataDir, process.env);
  const mediaDir = process.env.MEDIA_DIR || path.join(dataDir, "media");
  const mediaStore = createLocalMediaStore(mediaDir);

  const db = openSqliteD1(dbPath);
  try {
    await runMigrations(db, migrationsDir);
    await seedHubIfEmpty(db);
  } catch (err) {
    db.close();
    throw err;
  }

  const assets = createLocalAssets(publicDir);
  const rooms = createLocalRooms();
  const limiters = createLocalRateLimiters(options.rateLimits);

  const ctx = {
    waitUntil(promise) {
      Promise.resolve(promise).catch((err) => {
        console.error("[waitUntil]", err && err.stack ? err.stack : err);
      });
    },
    passThroughOnException() {}
  };

  let runtimeReady = null;
  const server = http.createServer(async (nodeReq, nodeRes) => {
    if (!runtimeReady) {
      nodeRes.statusCode = 503;
      nodeRes.setHeader("retry-after", "1");
      nodeRes.setHeader("content-type", "application/json; charset=utf-8");
      nodeRes.end(JSON.stringify({ error: { code: "starting", message: "Server starting" } }));
      return;
    }
    try {
      const method = (nodeReq.method || "GET").toUpperCase();
      const bodyBuf = method !== "GET" && method !== "HEAD" ? await readNodeRequestBody(nodeReq) : null;
      const webReq = toWebRequest(nodeReq, runtimeReady.appOrigin, bodyBuf);
      const webRes = await worker.fetch(webReq, runtimeReady.env, ctx);
      await writeWebResponse(nodeRes, webRes, method);
    } catch (err) {
      const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 500;
      if (status >= 500) console.error("[local-server]", err && err.stack ? err.stack : err);
      if (!nodeRes.headersSent) {
        nodeRes.statusCode = status;
        nodeRes.setHeader("content-type", "application/json; charset=utf-8");
        if (status === 413) nodeRes.setHeader("connection", "close");
      }
      nodeRes.end(
        JSON.stringify({
          error: {
            code: err && err.code ? err.code : status === 413 ? "too_large" : status === 400 ? "bad_request" : "internal",
            message: status === 413 ? "Request body too large" : status === 400 ? err.message || "Bad request" : "Local server error"
          }
        })
      );
    }
  });

  server.on("upgrade", async (nodeReq, socket, head) => {
    if (!runtimeReady) {
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    try {
      const webReq = toWebRequest(nodeReq, runtimeReady.appOrigin);
      const webRes = await worker.fetch(webReq, runtimeReady.env, ctx);
      if (webRes && webRes.status === 101 && webRes.webSocket && typeof webRes.webSocket.accept === "function") {
        webRes.webSocket.accept(nodeReq, socket, head);
        return;
      }
      const status = (webRes && webRes.status) || 403;
      socket.write(`HTTP/1.1 ${status} Upgrade Rejected\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    } catch (err) {
      console.error("[local-ws-upgrade]", err && err.stack ? err.stack : err);
      try {
        socket.write("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n");
      } catch {
      }
      socket.destroy();
    }
  });

  // Bind the HTTP server atomically first so ephemeral port 0 has zero TOCTOU race
  // and listen errors fail before spawning any sidecar child process.
  try {
    await new Promise((resolve, reject) => {
      const onErr = (err) => reject(err);
      server.once("error", onErr);
      server.listen(requestedPort, host, () => {
        server.removeListener("error", onErr);
        resolve();
      });
    });
  } catch (err) {
    rooms.closeAll();
    db.close();
    throw err;
  }

  const addr = server.address();
  const actualPort = addr && typeof addr === "object" ? addr.port : requestedPort;
  const appOrigin = options.appOrigin || process.env.APP_ORIGIN || `http://${host}:${actualPort}`;
  const skipSidecar = options.skipSidecar ?? process.env.OPENAW_SKIP_SIDECAR === "1";
  const siteAdminLogins = String(
    options.siteAdminLogins ?? (options.env && options.env.SITE_ADMIN_LOGINS) ?? process.env.SITE_ADMIN_LOGINS ?? ""
  );

  let sidecarProc = null;
  let sidecarUrl = options.sidecarUrl || process.env.AITHER_SIDECAR_URL || "";
  let fetchGuard = null;

  try {
    if (!skipSidecar && !sidecarUrl) {
      const reqSidecarPort =
        options.sidecarPort !== undefined ? Number(options.sidecarPort) : Number(process.env.AITHER_SIDECAR_PORT || 8788);
      const sidecarPython =
        options.sidecarPython ||
        process.env.AITHER_SIDECAR_PYTHON ||
        path.join(sidecarDir, ".venv", "bin", "python");
      const sidecarDataDir = path.join(dataDir, "aither-sidecar");
      fs.mkdirSync(sidecarDataDir, { recursive: true, mode: 0o700 });

      const maxAttempts = reqSidecarPort === 0 ? 3 : 1;
      let lastStartErr = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const sidecarPort = reqSidecarPort === 0 ? await findFreePort(host) : reqSidecarPort;
        sidecarUrl = `http://${host}:${sidecarPort}`;
        const bootNonce = crypto.randomBytes(16).toString("hex");

        const sidecarEnv = {
          ...process.env,
          AITHER_DEPLOYMENT_MODE: "sovereign",
          AITHER_STANDALONE: "true",
          AITHER_PHONEHOME_ENABLED: "false",
          AITHER_AIR_GAP: "strict",
          AITHER_RBAC_BACKEND: "sqlite",
          AITHER_DIRECTORY_BACKEND: "sqlite",
          AITHER_LICENSE_STRICT: "true",
          AITHER_INTERNAL_SECRET: secrets.AITHER_SIDECAR_INTERNAL_SECRET,
          AITHER_BOOT_NONCE: bootNonce,
          AITHER_SIDECAR_HOST: host,
          AITHER_SIDECAR_PORT: String(sidecarPort),
          AITHER_SIDECAR_DATA_DIR: sidecarDataDir,
          OPENAW_APP_ORIGIN: appOrigin,
          AITHER_OIDC_REDIRECT_ORIGINS: `${appOrigin},http://127.0.0.1:${actualPort},http://localhost:${actualPort}`,
          SITE_ADMIN_LOGINS: siteAdminLogins,
          PYTHONDONTWRITEBYTECODE: "1"
        };
        delete sidecarEnv.AITHER_ADMIN_OVERRIDE;

        const proc = spawn(
          sidecarPython,
          [
            "-m",
            "sidecar.app",
            "--host",
            host,
            "--port",
            String(sidecarPort),
            "--data-dir",
            sidecarDataDir,
            "--openaw-origin",
            appOrigin
          ],
          {
            cwd: sidecarDir,
            env: sidecarEnv,
            stdio: ["ignore", "pipe", "pipe"]
          }
        );

        let sidecarLogs = "";
        proc.stdout?.on("data", (d) => {
          sidecarLogs = (sidecarLogs + d.toString()).slice(-4000);
        });
        proc.stderr?.on("data", (d) => {
          sidecarLogs = (sidecarLogs + d.toString()).slice(-4000);
        });

        try {
          await waitForSidecarHealth(sidecarUrl, proc, options.sidecarTimeoutMs || 15000, {
            internalSecret: secrets.AITHER_SIDECAR_INTERNAL_SECRET,
            bootNonce
          });
          sidecarProc = proc;
          lastStartErr = null;
          break;
        } catch (err) {
          try {
            proc.kill("SIGTERM");
          } catch {
          }
          lastStartErr = new Error(`${err.message}\nSidecar output:\n${sidecarLogs}`);
          if (attempt === maxAttempts) {
            throw lastStartErr;
          }
        }
      }
      if (lastStartErr) throw lastStartErr;
    } else if (!sidecarUrl) {
      sidecarUrl = `http://${host}:8788`;
    }

    if (options.installFetchGuard !== false && process.env.SELF_HOSTED_OFFLINE !== "0") {
      fetchGuard = installOfflineFetchGuard();
    }

    const env = buildLocalEnv({
      db,
      assets,
      rooms,
      limiters,
      secrets,
      dataDir,
      appOrigin,
      sidecarUrl,
      siteAdminLogins,
      mediaStore
    });
    runtimeReady = { env, appOrigin };
  } catch (err) {
    if (fetchGuard) fetchGuard.uninstall();
    if (sidecarProc && sidecarProc.exitCode === null) {
      try {
        sidecarProc.kill("SIGTERM");
      } catch {
      }
    }
    rooms.closeAll();
    await new Promise((resolve) => server.close(() => resolve()));
    db.close();
    throw err;
  }

  const { env } = runtimeReady;

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    rooms.closeAll();
    await new Promise((resolve) => server.close(() => resolve()));
    if (fetchGuard) fetchGuard.uninstall();
    if (sidecarProc && sidecarProc.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            sidecarProc.kill("SIGKILL");
          } catch {
          }
          resolve();
        }, 3000);
        sidecarProc.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          sidecarProc.kill("SIGTERM");
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    }
    db.close();
  }

  return {
    host,
    port: actualPort,
    origin: appOrigin,
    sidecarUrl,
    dataDir,
    db,
    env,
    rooms,
    secrets,
    server,
    sidecarProc,
    close
  };
}

function isCliEntrypoint() {
  if (typeof process.argv[1] !== "string" || !process.argv[1]) return false;
  try {
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
    const argReal = fs.realpathSync(path.resolve(process.argv[1]));
    return selfReal === argReal;
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  }
}

const isCli = isCliEntrypoint();

if (isCli) {
  startLocalServer()
    .then((inst) => {
      console.log(`openAW local server listening on ${inst.origin} (sidecar: ${inst.sidecarUrl}, dataDir: ${inst.dataDir})`);
      const shutdown = async () => {
        await inst.close();
        process.exit(0);
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    })
    .catch((err) => {
      console.error("Failed to start openAW local server:", err && err.stack ? err.stack : err);
      process.exit(1);
    });
}
