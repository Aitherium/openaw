// src/bot-auth.js — Dedicated Agent / QA Bot User Login for openAW (e.g. jason@aitherium.com automated QA & scraping).
// Allows site admins (david, wizzense, jason / jason@aitherium.com) to mint, rotate, and revoke
// dedicated bot user accounts that sign in cleanly via POST /api/auth/bot-login or GET /bot-login
// with username + secret — zero human passkey / magic-link friction, SHA-256 hashed secrets only.

const BOT_USERNAME_RE = /^[a-z][a-z0-9_-]{2,31}$/;

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text || "")));
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

function timingSafeHexEqual(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

function generateBotSecret() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  return `oaw_bot_${hex}`;
}

function syntheticBotGithubId(username) {
  // Negative deterministic ID outside GitHub positive IDs and Aionyn sub hashes
  let h = 2166136261;
  const s = `bot:${username}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const pos = (h >>> 0) || 1;
  return -900000000 - (pos % 90000000);
}

function escHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeNextPath(raw) {
  const s = String(raw || "/").trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\")) return "/";
  return s.slice(0, 240);
}

export async function ensureBotAccountsTable(env) {
  if (!env || !env.DB) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS bot_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      secret_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'bot_qa',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT
    )`
  ).run();
}

export function renderBotLoginPage(origin, { next = "/", error = "" } = {}) {
  const safeNext = safeNextPath(next);
  const errBanner = error
    ? `<div class="err" role="alert">${escHtml(error)}</div>`
    : "";
  const html = `<!doctype html>
<html lang="en" data-theme="aither" data-surface="obsidian" data-scheme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Agent &amp; QA Bot Login · openAW</title>
<style>
  :root{color-scheme:dark;--bg:#07080B;--card:#0C0E13;--line:rgba(255,255,255,.12);--ink:#EDF1F7;--muted:#94A3B8;--accent:#38BDF8;--err:#F87171}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:14px/1.5 Inter,system-ui,-apple-system,sans-serif;padding:20px}
  .card{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:26px}
  .tag{display:inline-block;font:600 11px/1 "JetBrains Mono",ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase;color:var(--accent);border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.08);padding:4px 9px;border-radius:999px;margin-bottom:12px}
  h1{margin:0 0 8px;font-size:22px;letter-spacing:-.02em}
  p{margin:0 0 18px;color:var(--muted);font-size:13px}
  label{display:block;font-size:12px;font-weight:600;margin:0 0 6px;color:var(--ink)}
  input{width:100%;padding:10px 12px;border-radius:9px;border:1px solid var(--line);background:#07080B;color:var(--ink);font:14px/1.4 "JetBrains Mono",ui-monospace,monospace;margin-bottom:14px}
  input:focus{outline:none;border-color:var(--accent)}
  button{width:100%;padding:11px 14px;border-radius:9px;border:0;background:var(--accent);color:#050608;font-weight:700;font-size:14px;cursor:pointer}
  button:hover{opacity:.92}
  .err{margin:0 0 14px;padding:9px 11px;border-radius:8px;border:1px solid rgba(248,113,113,.45);background:rgba(248,113,113,.1);color:var(--err);font-size:12.5px}
  .foot{margin-top:16px;padding-top:14px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
  .foot code{color:var(--accent);font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11.5px}
  a{color:var(--accent);text-decoration:none}
</style>
</head>
<body>
  <main class="card">
    <span class="tag">openAW · Automated QA &amp; Agent Login</span>
    <h1>Sign in as Bot / QA Agent</h1>
    <p>Dedicated service-user sign-in for automated Playwright QA, agents, and scrapers. Sets a standard HttpOnly <code>__Host-oaw_s</code> session cookie with zero magic-link or passkey prompts.</p>
    ${errBanner}
    <form method="post" action="/api/auth/bot-login" autocomplete="off">
      <input type="hidden" name="next" value="${escHtml(safeNext)}">
      <label for="bot-username">Bot Username</label>
      <input id="bot-username" name="username" type="text" required placeholder="jason-qa-bot" autocomplete="username">
      <label for="bot-secret">Bot Secret</label>
      <input id="bot-secret" name="secret" type="password" required placeholder="oaw_bot_..." autocomplete="current-password">
      <button type="submit">Sign In as Agent / Bot</button>
    </form>
    <div class="foot">
      Programmatic login: <code>POST ${escHtml(origin)}/api/auth/bot-login</code> with JSON <code>{"username","secret"}</code>.<br>
      Admins mint or rotate bot users via <code>POST /api/admin/bot-accounts</code> · <a href="/developers">Developer Docs</a>
    </div>
  </main>
</body>
</html>`;
  return new Response(html, {
    status: error ? 401 : 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

export async function handleBotAuthRoute(req, env, url, deps) {
  const {
    json,
    errorResponse,
    one,
    all,
    run,
    newId,
    nowIso,
    sessionUser,
    tokenUser,
    isSiteAdmin,
    createSession,
    rateLimit,
    clientIp,
    appOrigin,
  } = deps;
  const p = url.pathname;
  const m = req.method;
  const origin = (appOrigin ? appOrigin(env) : "") || url.origin;

  // 1. Public browser/Playwright login page (strict CSP, zero inline scripts)
  if ((p === "/bot-login" || p === "/bot-login/") && (m === "GET" || m === "HEAD")) {
    const next = safeNextPath(url.searchParams.get("next") || "/");
    return renderBotLoginPage(origin, { next });
  }

  // 2. Public bot sign-in endpoint (JSON API or HTML form POST -> sets real openaw_session cookie)
  if (p === "/api/auth/bot-login" && m === "POST") {
    if (rateLimit && env && env.RL_AUTH) {
      await rateLimit(env.RL_AUTH, `botlogin:${clientIp ? clientIp(req) : "ip"}`);
    }
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Database unavailable");
    await ensureBotAccountsTable(env);

    const ct = String(req.headers.get("content-type") || "").toLowerCase();
    const isJson = ct.includes("application/json");
    let username = "";
    let secret = "";
    let next = "/";

    if (isJson) {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return errorResponse(400, "invalid_json", "Expected JSON object with username and secret");
      }
      username = String(body.username || body.login || "").trim().toLowerCase();
      secret = String(body.secret || body.password || body.token || "").trim();
      next = safeNextPath(body.next || "/");
    } else {
      const formText = await req.text().catch(() => "");
      const params = new URLSearchParams(formText);
      username = String(params.get("username") || params.get("login") || "").trim().toLowerCase();
      secret = String(params.get("secret") || params.get("password") || "").trim();
      next = safeNextPath(params.get("next") || "/");
    }

    const failLogin = () => {
      if (isJson) {
        return errorResponse(401, "invalid_bot_credentials", "Invalid or revoked bot credentials");
      }
      return renderBotLoginPage(origin, { next, error: "Invalid or revoked bot credentials." });
    };

    if (!BOT_USERNAME_RE.test(username) || secret.length < 16) return failLogin();

    const row = await one(
      env,
      "SELECT id, user_id, username, display_name, secret_hash, role, revoked_at FROM bot_accounts WHERE username = ?",
      username
    );
    if (!row || row.revoked_at) return failLogin();

    const providedHash = await sha256Hex(secret);
    if (!timingSafeHexEqual(providedHash, row.secret_hash)) return failLogin();

    const userRow = await one(
      env,
      "SELECT id, login, name, banned_at FROM users WHERE id = ?",
      row.user_id
    );
    if (!userRow || userRow.banned_at) return failLogin();

    const cookieHeader = await createSession(env, userRow.id);
    await run(env, "UPDATE bot_accounts SET last_used_at = ? WHERE id = ?", nowIso(), row.id);

    if (isJson) {
      return json(
        {
          ok: true,
          authenticated: true,
          session_cookie_set: true,
          next,
          user: {
            id: userRow.id,
            login: userRow.login,
            name: userRow.name || row.display_name || userRow.login,
            role: row.role,
            is_bot: true,
          },
        },
        200,
        { "set-cookie": cookieHeader, "cache-control": "no-store" }
      );
    }
    return new Response(null, {
      status: 303,
      headers: {
        location: next,
        "set-cookie": cookieHeader,
        "cache-control": "no-store",
      },
    });
  }

  // 3. Site-admin management endpoints for minting, listing, rotating, and revoking QA/Agent bot users
  if (p === "/api/admin/bot-accounts" || p.startsWith("/api/admin/bot-accounts/")) {
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Database unavailable");
    const caller = (await sessionUser(req, env)) || (await tokenUser(req, env));
    if (!caller) return errorResponse(401, "auth_required", "Sign in as a site admin");
    if (!isSiteAdmin(caller, env)) {
      return errorResponse(403, "admin_required", "Site admin role required to manage bot accounts");
    }
    await ensureBotAccountsTable(env);

    // GET /api/admin/bot-accounts — list active & revoked bot accounts (never returns secret_hash)
    if (p === "/api/admin/bot-accounts" && m === "GET") {
      const rows = await all(
        env,
        "SELECT id, user_id, username, display_name, role, notes, created_by, created_at, last_used_at, revoked_at FROM bot_accounts ORDER BY created_at DESC LIMIT 100"
      );
      return json({
        ok: true,
        login_page: `${origin}/bot-login`,
        login_endpoint: `${origin}/api/auth/bot-login`,
        bots: rows || [],
      });
    }

    // POST /api/admin/bot-accounts — mint a new QA / Agent bot user + one-time secret
    if (p === "/api/admin/bot-accounts" && m === "POST") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return errorResponse(400, "invalid_json", "Expected JSON object");
      }
      const username = String(body.username || "").trim().toLowerCase();
      if (!BOT_USERNAME_RE.test(username)) {
        return errorResponse(
          400,
          "invalid_username",
          "Username must be 3-32 lowercase chars (a-z, 0-9, -, _), starting with a letter"
        );
      }
      const existingBot = await one(env, "SELECT id FROM bot_accounts WHERE username = ?", username);
      if (existingBot) {
        return errorResponse(409, "bot_exists", `Bot account '${username}' already exists (use /rotate to reissue secret)`);
      }

      const displayName = String(body.display_name || body.name || `${username} (QA Agent)`).trim().slice(0, 80);
      const notes = String(body.notes || "").trim().slice(0, 240);
      const role = body.role === "bot_scraper" ? "bot_scraper" : "bot_qa";
      const secret = generateBotSecret();
      const secretHash = await sha256Hex(secret);
      const now = nowIso();

      let userRow = await one(env, "SELECT id, login FROM users WHERE lower(login) = ?", username);
      let userId = userRow ? userRow.id : newId();
      if (!userRow) {
        await run(
          env,
          "INSERT INTO users (id, github_id, login, name, avatar_url, created_at) VALUES (?,?,?,?,?,?)",
          userId,
          syntheticBotGithubId(username),
          username,
          displayName,
          null,
          now
        );
      }
      const botId = newId();
      await run(
        env,
        "INSERT INTO bot_accounts (id, user_id, username, display_name, secret_hash, role, notes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        botId,
        userId,
        username,
        displayName,
        secretHash,
        role,
        notes,
        String(caller.login || caller.id),
        now
      );
      return json(
        {
          ok: true,
          bot: {
            id: botId,
            user_id: userId,
            username,
            display_name: displayName,
            role,
            notes,
            created_by: caller.login,
            created_at: now,
          },
          secret,
          secret_warning: "Save this secret now — it is stored only as a SHA-256 hash and will never be shown again.",
          login_page: `${origin}/bot-login`,
          login_endpoint: `${origin}/api/auth/bot-login`,
          curl_example: `curl -c cookies.txt -X POST ${origin}/api/auth/bot-login -H 'Content-Type: application/json' -d '{"username":"${username}","secret":"<BOT_SECRET>"}'`,
        },
        201,
        { "cache-control": "no-store" }
      );
    }

    // POST /api/admin/bot-accounts/:username/rotate — rotate secret & unrevoke
    const rotMatch = p.match(/^\/api\/admin\/bot-accounts\/([a-z][a-z0-9_-]{2,31})\/rotate$/);
    if (rotMatch && m === "POST") {
      const uname = rotMatch[1];
      const existing = await one(env, "SELECT id, user_id, username, display_name, role FROM bot_accounts WHERE username = ?", uname);
      if (!existing) return errorResponse(404, "not_found", "Bot account not found");
      const secret = generateBotSecret();
      const secretHash = await sha256Hex(secret);
      await run(env, "UPDATE bot_accounts SET secret_hash = ?, revoked_at = NULL WHERE id = ?", secretHash, existing.id);
      return json(
        {
          ok: true,
          rotated: true,
          username: uname,
          secret,
          secret_warning: "Previous secret invalidated immediately. Save this new secret now.",
          login_page: `${origin}/bot-login`,
        },
        200,
        { "cache-control": "no-store" }
      );
    }

    // DELETE /api/admin/bot-accounts/:username — revoke bot credentials & active sessions
    const delMatch = p.match(/^\/api\/admin\/bot-accounts\/([a-z][a-z0-9_-]{2,31})$/);
    if (delMatch && m === "DELETE") {
      const uname = delMatch[1];
      const existing = await one(env, "SELECT id, user_id FROM bot_accounts WHERE username = ?", uname);
      if (!existing) return errorResponse(404, "not_found", "Bot account not found");
      await run(env, "UPDATE bot_accounts SET revoked_at = ? WHERE id = ?", nowIso(), existing.id);
      await run(env, "DELETE FROM sessions WHERE user_id = ?", existing.user_id);
      return json({ ok: true, revoked: true, username: uname });
    }

    return errorResponse(405, "method_not_allowed", "Unsupported method for bot accounts");
  }

  return null;
}
