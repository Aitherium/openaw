// src/workspace-wfp.js — Cloudflare Workers for Platforms (openaw-apps Dispatch Namespace)
// Lets workspace members deploy isolated V8 user Workers (apps, MCP servers, microsites)
// and dispatches them live at /wfp/<scriptName>/... with per-tenant CPU limits & cookie stripping.

const WFP_NAMESPACE = "openaw-apps";
const MAX_SCRIPT_BYTES = 256 * 1024;
const VALID_KINDS = new Set(["app", "mcp", "microsite", "api"]);

let _wfpSchemaReady = false;

export async function ensureWfpTables(env, run) {
  if (_wfpSchemaReady || !env || !env.DB) return;
  await run(
    env,
    `CREATE TABLE IF NOT EXISTS workspace_wfp_workers (
      script_name TEXT PRIMARY KEY,
      workspace_slug TEXT NOT NULL,
      name TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'app',
      namespace TEXT NOT NULL DEFAULT 'openaw-apps',
      prompt TEXT NOT NULL DEFAULT '',
      source_code TEXT NOT NULL DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  );
  // Safe additive migration for pre-existing tables created before prompt/source_code/is_public columns
  try { await run(env, `ALTER TABLE workspace_wfp_workers ADD COLUMN prompt TEXT NOT NULL DEFAULT ''`); } catch {}
  try { await run(env, `ALTER TABLE workspace_wfp_workers ADD COLUMN source_code TEXT NOT NULL DEFAULT ''`); } catch {}
  try { await run(env, `ALTER TABLE workspace_wfp_workers ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0`); } catch {}
  await run(
    env,
    `CREATE INDEX IF NOT EXISTS idx_wfp_workers_ws ON workspace_wfp_workers(workspace_slug, updated_at DESC)`
  );
  _wfpSchemaReady = true;
}

export function resetWfpSchemaCache() {
  _wfpSchemaReady = false;
}

function slugPart(raw, maxLen = 24) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen);
}

export function buildWfpScriptName(wsSlug, rawName) {
  const ws = slugPart(wsSlug, 24);
  const nm = slugPart(rawName, 28);
  if (!ws || !nm) return "";
  return `oaw-${ws}-${nm}`.slice(0, 62);
}

export function isWfpPath(pathname) {
  return (
    pathname === "/api/wfp/status" ||
    pathname === "/api/wfp/build" ||
    pathname === "/wfp" ||
    pathname.startsWith("/wfp/") ||
    /^\/api\/workspaces\/[^/]+\/workers(?:\/|$)/.test(pathname)
  );
}

const OBSIDIAN_APP_BASE_CSS = `<style data-openaw-base="1">
:root{color-scheme:dark;--bg:#07080B;--card:#0C0E13;--card2:#11151E;--ink:#F1F5F9;--muted:#94A3B8;--accent:#38BDF8;--accent2:#818CF8;--ok:#22C55E;--warn:#F59E0B;--line:#1E293B}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--bg);color:var(--ink);font:14px/1.55 Inter,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
h1,h2,h3{margin:0 0 8px;color:#F8FAFC;letter-spacing:-.01em}
input,textarea,select{background:#090C12;color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 11px;font:inherit;outline:none;transition:border-color .15s}
input:focus,textarea:focus,select:focus{border-color:var(--accent);box-shadow:0 0 0 2px rgba(56,189,248,.16)}
input::placeholder,textarea::placeholder{color:#64748B}
button{background:#162032;color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 13px;font:600 13px/1.2 Inter,system-ui,sans-serif;cursor:pointer;transition:all .14s}
button:hover{border-color:var(--accent);color:#fff}
button.primary,button.pri,.btn-primary{background:var(--accent);border-color:var(--accent);color:#041019}
button.primary:hover,button.pri:hover,.btn-primary:hover{filter:brightness(1.08)}
svg{display:block;user-select:none}
::-webkit-scrollbar{width:8px;height:8px}
::-webkit-scrollbar-track{background:#07080B}
::-webkit-scrollbar-thumb{background:#1E293B;border-radius:999px}
::-webkit-scrollbar-thumb:hover{background:#334155}
</style>`;

export function wrapHtmlAsWfpWorker(htmlDoc, title = "openAW Live App") {
  let cleanHtml = String(htmlDoc || "").trim();
  if (cleanHtml && !cleanHtml.includes('data-openaw-base="1"')) {
    if (/<head\b[^>]*>/i.test(cleanHtml)) {
      cleanHtml = cleanHtml.replace(/<head\b[^>]*>/i, (m) => `${m}\n${OBSIDIAN_APP_BASE_CSS}`);
    } else if (/<html\b[^>]*>/i.test(cleanHtml)) {
      cleanHtml = cleanHtml.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>${OBSIDIAN_APP_BASE_CSS}</head>`);
    }
  }
  const htmlLiteral = JSON.stringify(cleanHtml);
  const titleLiteral = JSON.stringify(String(title || "openAW Live App").slice(0, 80));
  return `// Auto-built by openAW Live App Builder (Workers for Platforms)
const HTML = ${htmlLiteral};
export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, title: ${titleLiteral}, runtime: "openaw-wfp" });
    }
    return new Response(HTML, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  },
};
`;
}

function extractGeneratedHtml(rawText) {
  const txt = String(rawText || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  const fenced = /```(?:html)?\s*([\s\S]*?)```/i.exec(txt);
  const candidate = fenced ? fenced[1].trim() : txt;
  const idx = candidate.search(/<!doctype\s+html|<html\b/i);
  if (idx === -1) return "";
  let doc = candidate.slice(idx).trim();
  // Repair LLM mistakes where </body></html> is emitted prematurely right before <script>
  doc = doc.replace(/<\/body>\s*(?:<\/html>)?\s*(?=<script\b)/gi, "\n");
  // Reject CSS-only truncated outputs that never reached <body>
  if (!/<body\b/i.test(doc)) return "";
  if (!/<\/html>/i.test(doc)) {
    if (/<\/script>/i.test(doc) || /<\/body>/i.test(doc)) {
      if (!/<\/body>/i.test(doc)) doc += "\n</body>";
      doc += "\n</html>";
    } else {
      return "";
    }
  }
  return doc;
}

function isFallbackTemplateHtml(src) {
  return String(src || "").includes("Live isolated app deployed on openAW Workers for Platforms");
}

function computeHtmlDiff(prevHtml, nextHtml) {
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const a = norm(prevHtml);
  const b = norm(nextHtml);
  if (a === b) return { unchanged: true, changedChars: 0, changedLines: 0 };
  const aLines = new Set(String(prevHtml || "").split("\n").map((l) => l.trim()).filter(Boolean));
  const bLines = String(nextHtml || "").split("\n").map((l) => l.trim()).filter(Boolean);
  let added = 0;
  for (const l of bLines) if (!aLines.has(l)) added++;
  const bSet = new Set(bLines);
  let removed = 0;
  for (const l of aLines) if (!bSet.has(l)) removed++;
  return {
    unchanged: false,
    changedChars: Math.abs(b.length - a.length) + (added + removed) * 12,
    changedLines: added + removed,
  };
}

function buildFallbackInteractiveHtml(prompt, title) {
  const safeTitle = String(title || "Interactive Workspace App").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
  const safePrompt = String(prompt || "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title>
<style>
  :root{--bg:#07080B;--card:#0C0E13;--ink:#F3F4F6;--muted:#9CA3AF;--accent:#38BDF8;--line:#1F2937}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 Inter,system-ui,sans-serif;padding:24px}
  .wrap{max-width:780px;margin:0 auto;display:grid;gap:16px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px}
  h1{margin:0 0 6px;font-size:22px}
  p{margin:0;color:var(--muted)}
  .row{display:flex;gap:8px;margin-top:12px}
  input{flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--line);background:#090B10;color:var(--ink);font:inherit}
  button{padding:10px 16px;border-radius:8px;border:0;background:var(--accent);color:#041019;font-weight:700;cursor:pointer}
  ul{list-style:none;padding:0;margin:12px 0 0;display:grid;gap:8px}
  li{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:8px;background:#090B10;border:1px solid var(--line)}
</style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>${safeTitle}</h1>
      <p>Live isolated app deployed on openAW Workers for Platforms. Prompt: ${safePrompt}</p>
    </div>
    <div class="card">
      <strong>Interactive Notes &amp; Checklist</strong>
      <div class="row"><input id="inp" placeholder="Add an item or lesson step..."><button id="add">Add</button></div>
      <ul id="list"></ul>
    </div>
  </div>
<script>
  var items = ["Review core concept", "Try interactive example", "Complete check-for-understanding"];
  var list = document.getElementById("list");
  var inp = document.getElementById("inp");
  function draw(){
    list.innerHTML = "";
    items.forEach(function(it, i){
      var li = document.createElement("li");
      li.textContent = it;
      var btn = document.createElement("button");
      btn.textContent = "Remove";
      btn.onclick = function(){ items.splice(i,1); draw(); };
      li.appendChild(btn);
      list.appendChild(li);
    });
  }
  document.getElementById("add").onclick = function(){
    if(!inp.value.trim()) return;
    items.push(inp.value.trim());
    inp.value = "";
    draw();
  };
  draw();
</script>
</body>
</html>`;
}

export async function handleWfpRoute(req, env, ctx, url, deps = {}) {
  const p = url.pathname;
  if (!isWfpPath(p)) return null;

  const {
    json,
    errorResponse,
    run,
    one,
    all,
    sessionUser,
    tokenUser,
    isSiteAdmin = () => false,
    nowIso = () => new Date().toISOString(),
    fetchImpl = fetch,
    generateAppHtml = null,
    runPublicSearch = null,
  } = deps;

  const m = req.method;
  const nsName = String((env && env.WFP_NAMESPACE) || WFP_NAMESPACE).trim();
  const hasBinding = Boolean(env && env.USER_WORKERS && typeof env.USER_WORKERS.get === "function");
  const cfAccountId = String((env && env.CF_ACCOUNT_ID) || "").trim();
  const cfApiToken = String((env && env.CF_WFP_API_TOKEN) || "").trim();

  // 1. GET /api/wfp/status — Public platform capability summary
  if (p === "/api/wfp/status") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/wfp/status");
    return json(
      {
        ok: true,
        provider: "cloudflare-workers-for-platforms",
        namespace: nsName,
        dispatch_enabled: hasBinding,
        deploy_api_configured: Boolean(cfAccountId && cfApiToken),
        dispatch_prefix: "/wfp/",
        limits: { cpu_ms: 50, max_script_bytes: MAX_SCRIPT_BYTES },
      },
      200,
      { "cache-control": "public, max-age=60" }
    );
  }

  // 2. LIVE DISPATCH: /wfp/:scriptName and /wfp/:scriptName/*
  const mDispatch = /^\/wfp\/([a-z0-9][a-z0-9-]{2,61})(\/.*)?$/.exec(p);
  if (mDispatch) {
    const subPathCheck = mDispatch[2] || "/";
    // Built-in live data bridge for WFP apps: /wfp/:scriptName/_openaw/search?q=... & /_openaw/feed?q=...
    if (subPathCheck === "/_openaw/search" || subPathCheck === "/_openaw/feed") {
      if (m === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, OPTIONS",
            "access-control-allow-headers": "content-type",
          },
        });
      }
      const qParam = String(url.searchParams.get("q") || "").trim().slice(0, 300);
      if (!qParam) {
        return json({ ok: false, error: "missing q query param" }, 400, { "access-control-allow-origin": "*" });
      }
      if (typeof runPublicSearch !== "function") {
        return json({ ok: false, error: "live search bridge unavailable" }, 503, { "access-control-allow-origin": "*" });
      }
      try {
        const res = await runPublicSearch(qParam, { max_results: 8, synthesize: true });
        return json(
          {
            ok: Boolean(res && res.ok !== false),
            query: qParam,
            answer: (res && (res.answer || res.synthesis || res.summary)) || "",
            results: Array.isArray(res && res.results) ? res.results.slice(0, 8) : [],
            fetched_at: nowIso(),
          },
          200,
          {
            "access-control-allow-origin": "*",
            "cross-origin-resource-policy": "cross-origin",
            "cache-control": "no-store",
          }
        );
      } catch (err) {
        return json({ ok: false, error: String((err && err.message) || err) }, 502, { "access-control-allow-origin": "*" });
      }
    }
    if (!hasBinding) {
      return errorResponse(503, "wfp_unconfigured", "Workers for Platforms dispatch namespace binding is not enabled on this worker.");
    }
    const scriptName = mDispatch[1];
    const subPath = mDispatch[2] || "/";

    // Fail-closed privacy gate: apps built inside private workspaces (e.g. Homes h/*) or
    // not explicitly published require signed-in workspace membership BEFORE dispatch.
    if (env && env.DB && one) {
      try {
        await ensureWfpTables(env, run);
        const wRow = await one(
          env,
          `SELECT w.script_name, w.workspace_slug, w.created_by, COALESCE(w.is_public, 0) AS is_public,
                  p.id AS project_id, COALESCE(p.visibility, 'public') AS project_visibility
             FROM workspace_wfp_workers w
             LEFT JOIN projects p ON LOWER(p.slug) = LOWER(w.workspace_slug)
            WHERE w.script_name = ? LIMIT 1`,
          scriptName
        );
        if (wRow) {
          const wsVis = String(wRow.project_visibility || "public").toLowerCase();
          const openlyPublic = wsVis === "public" && Number(wRow.is_public || 0) === 1;
          if (!openlyPublic) {
            const caller =
              (sessionUser ? await sessionUser(req, env) : null) ||
              (tokenUser ? await tokenUser(req, env) : null);
            let allowed = Boolean(caller && isSiteAdmin(caller, env));
            if (caller && !allowed) {
              if (
                String(wRow.created_by || "").toLowerCase() === String(caller.login || "").toLowerCase() ||
                String(wRow.created_by || "") === String(caller.id || "")
              ) {
                allowed = true;
              } else if (wsVis !== "public" && wRow.project_id) {
                // Only members of a private workspace/Home inherit access to private apps built there.
                // In public/shared community workspaces (e.g. w/openaw), unpublished apps remain creator-only.
                const mem = await one(
                  env,
                  `SELECT role FROM memberships WHERE project_id = ? AND user_id = ? AND banned_at IS NULL`,
                  wRow.project_id,
                  caller.id
                ).catch(() => null);
                if (mem) allowed = true;
              }
            }
            if (!allowed) {
              const deniedMsg = wsVis === "public"
                ? "This app is private. Only its creator can open it until published."
                : "This app is private. Sign in as a workspace member to open it.";
              return errorResponse(404, "wfp_worker_not_found", deniedMsg);
            }
          }
        }
      } catch {}
    }

    try {
      const userWorker = env.USER_WORKERS.get(scriptName, {}, { limits: { cpuMs: 50 } });
      const fwdUrl = new URL(subPath + url.search, url.origin);
      const fwdHeaders = new Headers(req.headers);
      // Fail-closed security boundary: NEVER leak openaw.org session cookies or internal headers to user Workers
      fwdHeaders.delete("cookie");
      fwdHeaders.delete("cf-connecting-ip");
      fwdHeaders.set("x-openaw-wfp-script", scriptName);
      fwdHeaders.set("x-openaw-wfp-base", `/wfp/${scriptName}`);

      const hasBody = m !== "GET" && m !== "HEAD";
      const fwdReq = new Request(fwdUrl.toString(), {
        method: m,
        headers: fwdHeaders,
        body: hasBody ? req.body : undefined,
        redirect: "manual",
      });
      const res = await userWorker.fetch(fwdReq);
      const outHeaders = new Headers(res.headers);
      outHeaders.set("x-openaw-wfp-worker", scriptName);
      outHeaders.set("x-content-type-options", "nosniff");
      // Prevent user workers from setting cookies on openaw.org apex/www
      outHeaders.delete("set-cookie");
      // Allow same-origin sandboxed preview inside openaw.org Build App cards & inline JS/CSS inside isolated user Workers.
      // COEP: credentialless + CORP: cross-origin are required so Chromium permits embedding inside
      // openaw.org's COEP: credentialless parent document (awnix SharedArrayBuffer isolation).
      outHeaders.delete("x-frame-options");
      outHeaders.set("cross-origin-embedder-policy", "credentialless");
      outHeaders.set("cross-origin-resource-policy", "cross-origin");
      outHeaders.set("cache-control", "no-store");
      // HARD ISOLATION (always enforced — user worker cannot override):
      // `sandbox allow-scripts allow-forms allow-downloads allow-popups` WITHOUT `allow-same-origin`
      // forces an opaque `null` origin so built apps can NEVER use the visitor's openAW session,
      // call /api/*, read/write openAW localStorage/IndexedDB, or exfiltrate to arbitrary https: hosts.
      outHeaders.set(
        "content-security-policy",
        `sandbox allow-scripts allow-forms allow-downloads allow-popups; default-src 'none'; script-src 'unsafe-inline' blob: data:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; connect-src https://www.openaw.org/wfp/${scriptName}/ https://openaw.org/wfp/${scriptName}/; frame-ancestors 'self' https://www.openaw.org https://openaw.org`
      );
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers: outHeaders,
      });
    } catch (err) {
      const msg = String((err && err.message) || err || "");
      if (/not found|does not exist|no such/i.test(msg)) {
        return errorResponse(404, "wfp_worker_not_found", `Deployed worker '${scriptName}' was not found in namespace '${nsName}'.`);
      }
      return errorResponse(502, "wfp_dispatch_error", `User worker '${scriptName}' failed: ${msg.slice(0, 240)}`);
    }
  }

  if (p === "/wfp" || p === "/wfp/") {
    return json({
      ok: true,
      namespace: nsName,
      dispatch_enabled: hasBinding,
      usage: "Deploy a Worker via POST /api/workspaces/<slug>/workers and invoke it at /wfp/<scriptName>/",
    });
  }

  // 2b. POST /api/wfp/build — Zero-copy-paste "Ask -> Live App" & iterative natural-language edit
  if (p === "/api/wfp/build") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/wfp/build");
    if (!cfAccountId || !cfApiToken) {
      return errorResponse(503, "wfp_deploy_unconfigured", "Workers for Platforms deploy credentials are not configured.");
    }
    const buildUser = (sessionUser ? await sessionUser(req, env) : null) || (tokenUser ? await tokenUser(req, env) : null);
    if (!buildUser) {
      return errorResponse(401, "auth_required", "Sign in with a free openAW account to build and deploy live apps.");
    }
    let body;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "bad_json", "Invalid JSON body");
    }
    const prompt = String((body && body.prompt) || "").trim().slice(0, 4000);
    if (prompt.length < 4) {
      return errorResponse(400, "missing_prompt", "Describe the app you want to build or edit.");
    }

    const wsSlug = slugPart((body && body.workspace_slug) || "openaw", 24) || "openaw";
    if (env && env.DB) await ensureWfpTables(env, run);

    let existingRow = null;
    const reqScriptName = slugPart((body && body.script_name) || "", 62);
    if (reqScriptName && env && env.DB) {
      existingRow = await one(env, `SELECT * FROM workspace_wfp_workers WHERE script_name = ?`, reqScriptName).catch(() => null);
      if (existingRow && !isSiteAdmin(buildUser, env) && String(existingRow.created_by) !== String(buildUser.login || buildUser.id)) {
        return errorResponse(403, "worker_edit_forbidden", "Only the creator or workspace admin can update this deployed app.");
      }
    }

    const derivedSlug = slugPart((body && body.name) || prompt.split(/\s+/).slice(0, 4).join("-"), 22) || `app-${Date.now().toString(36).slice(-5)}`;
    const scriptName = (existingRow && existingRow.script_name) || buildWfpScriptName(wsSlug, `${derivedSlug}-${Date.now().toString(36).slice(-4)}`);
    const appTitle = String((body && body.title) || (existingRow && existingRow.title) || prompt.slice(0, 64)).trim();

    let generatedHtml = "";
    let usedEngine = "fallback-template";
    const hasRealExisting = Boolean(existingRow && existingRow.source_code && !isFallbackTemplateHtml(existingRow.source_code));
    let diffStats = null;
    if (typeof generateAppHtml === "function") {
      const qualitySpec =
        " DESIGN & QUALITY REQUIREMENTS: (1) A dark Obsidian base stylesheet (dark inputs/textareas/selects, cards #0C0E13, accent #38BDF8, custom scrollbars) is ALREADY injected into <head> — build a crisp 2-column or topbar+workspace layout using flexbox/grid with clean padding, rounded cards, subtle borders, and zero unstyled raw browser controls. (2) Pre-seed 4-6 realistic sample items/nodes/records on first load (saved to localStorage) so the app looks rich and immediately usable on initial render — NEVER render an empty blank canvas. (3) For any graph/mindmap/network/diagram app, use an interactive full-size <svg> with draggable circular/pill nodes, curved edges with labels, click-to-inspect side panel, add-node & link-nodes controls, and search/filter. (4) Put all <script> inside <body> BEFORE </body></html> and never reuse the same variable name for both a DOM element and data array.";
      const liveApiHint =
        " Every openAW app has a live built-in JSON endpoint at `./_openaw/search?q=<url-encoded query>` that returns `{ ok, answer, results: [{ title, url, snippet }], fetched_at }` with live web news, OSINT, AitherNet, and ShadowBroker search results. Whenever the user asks for live data, news, alerts, AitherNet, ShadowBroker, or auto-refresh, wire real `fetch('./_openaw/search?q=...')` calls with a live Refresh button and auto-refresh toggle — never fake static-only arrays when live data is requested." + qualitySpec;
      const sysPrompt = hasRealExisting
        ? "You are an expert web app builder performing a CONCRETE CODE ITERATION on an existing live HTML5 app. Return ONLY the complete updated HTML5 document (<!doctype html>...</html>) with compact inline CSS (<=35 lines) and complete working inline vanilla JS that VISIBLY implements the user's requested change (new UI controls, live fetch wiring, updated behavior, and a brief version/status indicator). Do NOT return the unchanged source. Zero external CDNs, zero emojis, Obsidian dark UI (#07080B/#0C0E13/#38BDF8)." + liveApiHint
        : "You are an expert web app builder. Return ONLY a complete, self-contained HTML5 document (<!doctype html>...</html>) with compact inline CSS (<=35 lines) and complete working inline vanilla JS fulfilling the user's request. Zero external CDNs, zero emojis, Obsidian dark UI (#07080B/#0C0E13/#38BDF8), real interactivity." + liveApiHint;
      const userPrompt = hasRealExisting
        ? `Existing app title: ${appTitle}\nUser's requested change / feature to add NOW: ${prompt}\n\nExisting HTML source (REWRITE to concretely implement the requested change — do not copy unchanged):\n${String(existingRow.source_code).slice(0, 22000)}\n\nReturn the full updated <!doctype html>...</html> document.`
        : existingRow && existingRow.prompt
          ? `Build a polished, self-contained interactive web app combining these requirements:\nInitial idea: ${existingRow.prompt}\nUpdated requirement: ${prompt}\nKeep CSS compact (<=35 lines) so the entire HTML, CSS, and working interactive <script> finish cleanly and end with </html>.`
          : `Build a polished, self-contained interactive web app for: ${prompt}\nKeep CSS compact (<=35 lines) so the entire HTML, CSS, and working interactive <script> finish cleanly and end with </html>.`;

      const tryGenerate = async (uPrompt, opts = {}) => {
        try {
          const gen = await generateAppHtml(sysPrompt, uPrompt, opts);
          const genRaw = gen && (gen.text || gen.answer || "");
          if (!genRaw) return null;
          const parsedHtml = extractGeneratedHtml(genRaw);
          if (!parsedHtml || parsedHtml.length < 120) return null;
          return { html: parsedHtml, engine: gen.engine || "sovereign:aitherzeal-35b" };
        } catch {
          return null;
        }
      };

      const first = await tryGenerate(userPrompt, { forceAlternate: false });
      if (first) {
        if (hasRealExisting) {
          const d1 = computeHtmlDiff(existingRow.source_code, first.html);
          if (!d1.unchanged && d1.changedChars >= 80) {
            generatedHtml = first.html;
            usedEngine = first.engine;
            diffStats = { prev_bytes: existingRow.source_code.length, next_bytes: first.html.length, changed_lines: d1.changedLines };
          }
        } else {
          generatedHtml = first.html;
          usedEngine = first.engine;
        }
      }

      // Honest retry on alternate coder tier if an iterative edit produced unchanged or invalid HTML
      if (!generatedHtml && hasRealExisting) {
        const retryPrompt =
          `CRITICAL: The previous attempt failed to modify the existing app. You MUST rewrite the app HTML and JS to implement: "${prompt}".\n` +
          `Add visible new UI controls/panels and real working JS (including fetch('./_openaw/search?q=...') if live feeds/news/AitherNet/ShadowBroker were asked for).\n\n` +
          `Existing app title: ${appTitle}\nExisting source:\n${String(existingRow.source_code).slice(0, 18000)}\n\nReturn ONLY the complete rewritten <!doctype html>...</html> document.`;
        const second = await tryGenerate(retryPrompt, { forceAlternate: true });
        if (second) {
          const d2 = computeHtmlDiff(existingRow.source_code, second.html);
          if (!d2.unchanged && d2.changedChars >= 80) {
            generatedHtml = second.html;
            usedEngine = second.engine;
            diffStats = { prev_bytes: existingRow.source_code.length, next_bytes: second.html.length, changed_lines: d2.changedLines };
          }
        }
      }
    }

    if (!generatedHtml) {
      if (hasRealExisting) {
        return errorResponse(
          422,
          "edit_not_applied",
          "Could not apply that change cleanly — the model returned unchanged or incomplete code, so your existing live app was kept untouched. Try specifying the exact section or live feed behavior to add."
        );
      }
      generatedHtml = buildFallbackInteractiveHtml(prompt, appTitle);
    }

    const workerScript = wrapHtmlAsWfpWorker(generatedHtml, appTitle);
    if (new TextEncoder().encode(workerScript).length > MAX_SCRIPT_BYTES) {
      return errorResponse(413, "script_too_large", "Generated app exceeded 256 KB worker limit.");
    }

    const form = new FormData();
    form.append(
      "metadata",
      new Blob(
        [
          JSON.stringify({
            main_module: "worker.mjs",
            compatibility_date: "2026-11-01",
            tags: [`ws:${wsSlug}`, "kind:app", "via:ask-builder"],
          }),
        ],
        { type: "application/json" }
      ),
      "metadata.json"
    );
    form.append("worker.mjs", new Blob([workerScript], { type: "application/javascript+module" }), "worker.mjs");

    const uploadUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfAccountId)}/workers/dispatch/namespaces/${encodeURIComponent(nsName)}/scripts/${encodeURIComponent(scriptName)}`;
    let upRes;
    try {
      upRes = await fetchImpl(uploadUrl, {
        method: "PUT",
        headers: { authorization: `Bearer ${cfApiToken}` },
        body: form,
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      return errorResponse(502, "wfp_upload_unreachable", `Cloudflare API unreachable: ${String((err && err.message) || err)}`);
    }

    const upJson = await upRes.json().catch(() => null);
    if (!upRes.ok || (upJson && upJson.success === false)) {
      const cfMsg =
        (upJson && Array.isArray(upJson.errors) && upJson.errors[0] && upJson.errors[0].message) ||
        `Cloudflare API returned HTTP ${upRes.status}`;
      return errorResponse(502, "wfp_upload_failed", String(cfMsg));
    }

    const now = nowIso();
    const actor = String(buildUser.login || buildUser.id).slice(0, 64);
    let isPublicApp = 0;
    if (env && env.DB) {
      const wsProj = await one(
        env,
        "SELECT id, COALESCE(visibility, 'private') AS visibility, COALESCE(tenant_id, '') AS tenant_id FROM projects WHERE LOWER(slug) = LOWER(?) LIMIT 1",
        wsSlug
      ).catch(() => null);
      const wsIsPublic = Boolean(wsProj && String(wsProj.visibility || "").toLowerCase() === "public");
      isPublicApp = wsIsPublic && Boolean(body && (body.publish_public === true || body.is_public === true)) ? 1 : 0;
      await run(
        env,
        `INSERT INTO workspace_wfp_workers
         (script_name, workspace_slug, name, title, description, kind, namespace, prompt, source_code, created_by, created_at, updated_at, is_public)
         VALUES (?, ?, ?, ?, ?, 'app', ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(script_name) DO UPDATE SET
           title = excluded.title,
           description = excluded.description,
           prompt = excluded.prompt,
           source_code = excluded.source_code,
           is_public = CASE WHEN excluded.is_public = 1 THEN 1 ELSE workspace_wfp_workers.is_public END,
           updated_at = excluded.updated_at`,
        scriptName,
        wsSlug,
        derivedSlug,
        appTitle,
        prompt.slice(0, 280),
        nsName,
        prompt,
        generatedHtml,
        actor,
        now,
        now,
        isPublicApp
      );
      // Best-effort sync into Space App Registry (project_apps) when schema is present.
      // Never list a creator-private draft app on a public/shared community space's shared app shelf.
      if (isPublicApp === 1 || !wsIsPublic) try {
        const proj = wsProj || await env.DB.prepare(
          "SELECT id, COALESCE(tenant_id, '') AS tenant_id FROM projects WHERE LOWER(slug) = LOWER(?) LIMIT 1"
        ).bind(wsSlug).first();
        if (proj && proj.id) {
          const existingApp = await env.DB.prepare(
            "SELECT id FROM project_apps WHERE project_id = ? AND slug = ? LIMIT 1"
          ).bind(proj.id, scriptName).first();
          const launchUrl = `/wfp/${scriptName}/`;
          const icon = String(appTitle || scriptName).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "AP";
          const cfg = JSON.stringify({ engine: usedEngine, tier: "projects", namespace: nsName, workspace_slug: wsSlug });
          if (existingApp && existingApp.id) {
            await env.DB.prepare(
              "UPDATE project_apps SET name = ?, description = ?, url = ?, badge = 'Project', icon = ?, config_json = ?, updated_at = ? WHERE id = ?"
            ).bind(appTitle, prompt.slice(0, 280), launchUrl, icon, cfg, now, existingApp.id).run();
          } else {
            const appRowId = `app_wfp_${scriptName}`.slice(0, 64);
            await env.DB.prepare(
              `INSERT INTO project_apps
               (id, project_id, kind, slug, name, description, url, badge, icon, scope, subproject_slug, tenant_id, workspace_slug, owner_user_id, config_json, pinned, position, created_at, updated_at)
               VALUES (?, ?, 'app', ?, ?, ?, ?, 'Project', ?, 'world', '', ?, ?, ?, ?, 1, 20, ?, ?)`
            ).bind(
              appRowId,
              proj.id,
              scriptName,
              appTitle,
              prompt.slice(0, 280),
              launchUrl,
              icon,
              proj.tenant_id || "",
              wsSlug,
              String(buildUser.id || actor),
              cfg,
              now,
              now
            ).run();
          }
        }
      } catch {}
    }

    const baseOrigin = String((env && env.APP_ORIGIN) || url.origin).replace(/\/+$/, "");
    const launchFullUrl = `${baseOrigin}/wfp/${scriptName}/`;
    return json(
      {
        ok: true,
        iterative_edit: Boolean(existingRow),
        engine: usedEngine,
        diff: diffStats,
        catalog_entry: {
          tier: "projects",
          slug: scriptName,
          name: appTitle,
          launch_url: launchFullUrl,
          deploy_to_os_supported: true,
        },
        worker: {
          script_name: scriptName,
          workspace_slug: wsSlug,
          title: appTitle,
          description: prompt.slice(0, 280),
          kind: "app",
          namespace: nsName,
          created_by: actor,
          updated_at: now,
          url: launchFullUrl,
        },
      },
      existingRow ? 200 : 201
    );
  }

  // 3. Workspace Workers CRUD: /api/workspaces/:slug/workers[/:name]
  const mWsList = /^\/api\/workspaces\/([^/]+)\/workers$/.exec(p);
  const mWsOne = /^\/api\/workspaces\/([^/]+)\/workers\/([a-z0-9][a-z0-9-]{1,61})$/.exec(p);
  if (!mWsList && !mWsOne) return null;

  const wsSlug = slugPart(decodeURIComponent((mWsList || mWsOne)[1]), 48);
  if (!wsSlug) return errorResponse(400, "invalid_workspace", "Invalid workspace slug");

  if (env && env.DB) {
    await ensureWfpTables(env, run);
  }

  const getUser = async () => {
    const su = sessionUser ? await sessionUser(req, env) : null;
    if (su) return su;
    const tu = tokenUser ? await tokenUser(req, env) : null;
    return tu || null;
  };

  // GET /api/workspaces/:slug/workers — List deployed workers for this workspace (gated on private workspaces & creator-private drafts)
  if (mWsList && (m === "GET" || m === "HEAD")) {
    let caller = null;
    let wsVis = "public";
    if (env && env.DB && one) {
      const proj = await one(env, `SELECT id, COALESCE(visibility, 'public') AS visibility FROM projects WHERE LOWER(slug) = LOWER(?)`, wsSlug).catch(() => null);
      wsVis = proj ? String(proj.visibility || "public").toLowerCase() : "public";
      caller = await getUser();
      if (proj && wsVis !== "public") {
        let canRead = Boolean(caller && isSiteAdmin(caller, env));
        if (caller && !canRead) {
          const mem = await one(
            env,
            `SELECT role FROM memberships WHERE project_id = ? AND user_id = ? AND banned_at IS NULL`,
            proj.id,
            caller.id
          ).catch(() => null);
          if (mem) canRead = true;
        }
        if (!canRead) {
          return errorResponse(404, "workspace_not_found", "Workspace not found");
        }
      }
    }
    const rows = env && env.DB
      ? await all(
          env,
          `SELECT script_name, workspace_slug, name, title, description, kind, namespace, COALESCE(is_public, 0) AS is_public, created_by, created_at, updated_at
           FROM workspace_wfp_workers
           WHERE workspace_slug = ?
           ORDER BY updated_at DESC
           LIMIT 50`,
          wsSlug
        )
      : [];
    const callerAdmin = Boolean(caller && isSiteAdmin(caller, env));
    const callerLoginLower = String((caller && caller.login) || "").toLowerCase();
    const callerIdStr = String((caller && caller.id) || "");
    const visibleRows = (rows || []).filter((r) => {
      if (wsVis !== "public") return true;
      if (Number(r.is_public || 0) === 1) return true;
      if (!caller) return false;
      if (callerAdmin) return true;
      const owner = String(r.created_by || "");
      return (callerLoginLower && owner.toLowerCase() === callerLoginLower) || (callerIdStr && owner === callerIdStr);
    });
    const baseOrigin = String((env && env.APP_ORIGIN) || url.origin).replace(/\/+$/, "");
    return json({
      ok: true,
      workspace_slug: wsSlug,
      namespace: nsName,
      dispatch_enabled: hasBinding,
      deploy_api_configured: Boolean(cfAccountId && cfApiToken),
      workers: visibleRows.map((r) => ({
        ...r,
        is_public: Boolean(Number(r.is_public || 0)),
        url: `${baseOrigin}/wfp/${r.script_name}/`,
      })),
    });
  }

  // Mutations require signed-in user + workspace membership (or site admin)
  const user = await getUser();
  if (!user) {
    return errorResponse(401, "auth_required", "Sign in to deploy or manage Workspace Workers.");
  }

  // Verify workspace membership when DB has projects/memberships tables
  let canManage = Boolean(isSiteAdmin(user, env));
  if (!canManage && env && env.DB) {
    const proj = await one(env, `SELECT id, visibility FROM projects WHERE LOWER(slug) = LOWER(?)`, wsSlug).catch(() => null);
    if (proj) {
      const mem = await one(
        env,
        `SELECT role FROM memberships WHERE project_id = ? AND user_id = ?`,
        proj.id,
        user.id
      ).catch(() => null);
      if (mem) canManage = true;
    }
  }
  if (!canManage) {
    return errorResponse(403, "workspace_forbidden", `Join workspace s/${wsSlug} before deploying Workers into it.`);
  }

  // POST /api/workspaces/:slug/workers — Upload user Worker to openaw-apps Dispatch Namespace
  if (mWsList && m === "POST") {
    if (!cfAccountId || !cfApiToken) {
      return errorResponse(503, "wfp_deploy_unconfigured", "Workers for Platforms deploy credentials are not configured on this worker.");
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "bad_json", "Invalid JSON body");
    }

    const rawName = String((body && body.name) || "").trim();
    const rawHtml = String((body && body.html) || "").trim();
    const title = String((body && body.title) || rawName).trim().slice(0, 80);
    const script = String((body && body.script) || "").trim()
      ? String(body.script)
      : rawHtml
        ? wrapHtmlAsWfpWorker(rawHtml, title || "openAW Sandbox App")
        : "";
    const description = String((body && body.description) || "").trim().slice(0, 300);
    const rawKind = String((body && body.kind) || "app").trim().toLowerCase();
    const kind = VALID_KINDS.has(rawKind) ? rawKind : "app";

    const scriptName = buildWfpScriptName(wsSlug, rawName);
    if (!scriptName || scriptName.length < 6) {
      return errorResponse(400, "invalid_worker_name", "Provide a lowercase name (letters, digits, hyphens, e.g. 'hello-mcp').");
    }
    if (!script.trim() || !/export\s+default\b/.test(script)) {
      return errorResponse(400, "invalid_script", "Worker script must be an ES module with 'export default { fetch(req) { ... } }'.");
    }
    if (new TextEncoder().encode(script).length > MAX_SCRIPT_BYTES) {
      return errorResponse(413, "script_too_large", `Worker script exceeds ${MAX_SCRIPT_BYTES} bytes.`);
    }

    const form = new FormData();
    form.append(
      "metadata",
      new Blob(
        [
          JSON.stringify({
            main_module: "worker.mjs",
            compatibility_date: "2026-11-01",
            tags: [`ws:${wsSlug}`, `kind:${kind}`],
          }),
        ],
        { type: "application/json" }
      ),
      "metadata.json"
    );
    form.append(
      "worker.mjs",
      new Blob([script], { type: "application/javascript+module" }),
      "worker.mjs"
    );

    const uploadUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfAccountId)}/workers/dispatch/namespaces/${encodeURIComponent(nsName)}/scripts/${encodeURIComponent(scriptName)}`;
    let upRes;
    try {
      upRes = await fetchImpl(uploadUrl, {
        method: "PUT",
        headers: { authorization: `Bearer ${cfApiToken}` },
        body: form,
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      return errorResponse(502, "wfp_upload_unreachable", `Cloudflare API unreachable: ${String((err && err.message) || err)}`);
    }

    const upJson = await upRes.json().catch(() => null);
    if (!upRes.ok || (upJson && upJson.success === false)) {
      const cfMsg =
        (upJson && Array.isArray(upJson.errors) && upJson.errors[0] && upJson.errors[0].message) ||
        `Cloudflare API returned HTTP ${upRes.status}`;
      return errorResponse(502, "wfp_upload_failed", String(cfMsg));
    }

    const now = nowIso();
    const actor = String(user.login || user.id).slice(0, 64);
    let isPublicWorker = 0;
    if (env && env.DB) {
      const wsProj = await one(env, `SELECT COALESCE(visibility, 'private') AS visibility FROM projects WHERE LOWER(slug) = LOWER(?)`, wsSlug).catch(() => null);
      const wsIsPublic = Boolean(wsProj && String(wsProj.visibility || "").toLowerCase() === "public");
      isPublicWorker = wsIsPublic && Boolean(body && (body.publish_public === true || body.is_public === true)) ? 1 : 0;
      await run(
        env,
        `INSERT INTO workspace_wfp_workers
         (script_name, workspace_slug, name, title, description, kind, namespace, is_public, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(script_name) DO UPDATE SET
           title = excluded.title,
           description = excluded.description,
           kind = excluded.kind,
           is_public = CASE WHEN excluded.is_public = 1 THEN 1 ELSE workspace_wfp_workers.is_public END,
           updated_at = excluded.updated_at`,
        scriptName,
        wsSlug,
        slugPart(rawName, 28),
        title,
        description,
        kind,
        nsName,
        isPublicWorker,
        actor,
        now,
        now
      );
    }

    const baseOrigin = String((env && env.APP_ORIGIN) || url.origin).replace(/\/+$/, "");
    return json(
      {
        ok: true,
        worker: {
          script_name: scriptName,
          workspace_slug: wsSlug,
          name: slugPart(rawName, 28),
          title,
          description,
          kind,
          namespace: nsName,
          is_public: Boolean(isPublicWorker),
          created_by: actor,
          updated_at: now,
          url: `${baseOrigin}/wfp/${scriptName}/`,
        },
      },
      201
    );
  }

  // POST /api/workspaces/:slug/workers/:name/publish — Explicit opt-in to list a public-workspace app publicly
  const mWsPublish = /^\/api\/workspaces\/([^/]+)\/workers\/([a-z0-9][a-z0-9-]{1,61})\/publish$/.exec(p);
  if (mWsPublish && m === "POST") {
    const rawTarget = mWsPublish[2];
    const scriptName = rawTarget.startsWith(`oaw-${wsSlug}-`) ? rawTarget : buildWfpScriptName(wsSlug, rawTarget);
    if (!scriptName) return errorResponse(400, "invalid_worker_name", "Invalid worker name");
    const wsProj = env && env.DB
      ? await one(env, `SELECT id, COALESCE(visibility, 'private') AS visibility FROM projects WHERE LOWER(slug) = LOWER(?)`, wsSlug).catch(() => null)
      : null;
    if (wsProj && String(wsProj.visibility || "").toLowerCase() !== "public") {
      return errorResponse(403, "private_workspace", "Apps inside a private workspace or Home cannot be published publicly.");
    }
    if (env && env.DB && one && !isSiteAdmin(user, env)) {
      const existingW = await one(env, `SELECT created_by FROM workspace_wfp_workers WHERE script_name = ? AND workspace_slug = ?`, scriptName, wsSlug).catch(() => null);
      if (existingW && existingW.created_by) {
        const isCreator = String(existingW.created_by).toLowerCase() === String(user.login || "").toLowerCase() || String(existingW.created_by) === String(user.id || "");
        const memRole = wsProj && wsProj.id
          ? await one(env, `SELECT role FROM memberships WHERE project_id = ? AND user_id = ? AND banned_at IS NULL`, wsProj.id, user.id).catch(() => null)
          : null;
        const isWsLead = Boolean(memRole && ["owner", "lead", "admin"].includes(String(memRole.role || "").toLowerCase()));
        if (!isCreator && !isWsLead) {
          return errorResponse(403, "app_owner_required", "Only the app creator or workspace lead can change visibility on this app.");
        }
      }
    }
    const pubBody = await req.json().catch(() => ({}));
    const nextPub = pubBody && pubBody.is_public === false ? 0 : 1;
    if (env && env.DB) {
      await run(
        env,
        `UPDATE workspace_wfp_workers SET is_public = ?, updated_at = ? WHERE script_name = ? AND workspace_slug = ?`,
        nextPub,
        nowIso(),
        scriptName,
        wsSlug
      );
    }
    return json({ ok: true, script_name: scriptName, workspace_slug: wsSlug, is_public: Boolean(nextPub) });
  }

  // DELETE /api/workspaces/:slug/workers/:name — Delete deployed Worker from namespace & D1
  if (mWsOne && m === "DELETE") {
    if (!cfAccountId || !cfApiToken) {
      return errorResponse(503, "wfp_deploy_unconfigured", "Workers for Platforms deploy credentials are not configured.");
    }
    const rawTarget = mWsOne[2];
    const scriptName = rawTarget.startsWith(`oaw-${wsSlug}-`) ? rawTarget : buildWfpScriptName(wsSlug, rawTarget);
    if (!scriptName) return errorResponse(400, "invalid_worker_name", "Invalid worker name");

    if (env && env.DB && one && !isSiteAdmin(user, env)) {
      const existingW = await one(env, `SELECT created_by FROM workspace_wfp_workers WHERE script_name = ? AND workspace_slug = ?`, scriptName, wsSlug).catch(() => null);
      if (existingW && existingW.created_by) {
        const isCreator = String(existingW.created_by).toLowerCase() === String(user.login || "").toLowerCase() || String(existingW.created_by) === String(user.id || "");
        const wsProj = await one(env, `SELECT id, COALESCE(visibility, 'public') AS visibility FROM projects WHERE LOWER(slug) = LOWER(?)`, wsSlug).catch(() => null);
        const memRole = wsProj && wsProj.id
          ? await one(env, `SELECT role FROM memberships WHERE project_id = ? AND user_id = ? AND banned_at IS NULL`, wsProj.id, user.id).catch(() => null)
          : null;
        const isWsLead = Boolean(memRole && ["owner", "lead", "admin"].includes(String(memRole.role || "").toLowerCase()));
        if (wsProj && String(wsProj.visibility || "public").toLowerCase() === "public" && !isCreator && !isWsLead) {
          return errorResponse(403, "app_owner_required", "Only the app creator or workspace lead can delete this app.");
        }
      }
    }

    const delUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfAccountId)}/workers/dispatch/namespaces/${encodeURIComponent(nsName)}/scripts/${encodeURIComponent(scriptName)}`;
    const delRes = await fetchImpl(delUrl, {
      method: "DELETE",
      headers: { authorization: `Bearer ${cfApiToken}` },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);

    if (delRes && !delRes.ok && delRes.status !== 404) {
      return errorResponse(502, "wfp_delete_failed", `Cloudflare API returned HTTP ${delRes.status}`);
    }

    if (env && env.DB) {
      await run(env, `DELETE FROM workspace_wfp_workers WHERE script_name = ? AND workspace_slug = ?`, scriptName, wsSlug);
    }
    return json({ ok: true, deleted: true, script_name: scriptName, workspace_slug: wsSlug });
  }

  return errorResponse(405, "method_not_allowed", "Method not allowed");
}
