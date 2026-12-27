// src/studio-platform.js — openAW Studio P0+P1 Runtime, Cloud Registry, MCP Gateway Proxy, PKA Linter & Hosted /apps/:slug

export const STUDIO_THEMES = {
  wesyn: {
    id: "wesyn",
    label: "Wesyn Paper",
    promptHint: "Warm parchment editorial theme (#f7f3ea background, #ffffff cards, #1b1916 ink, #7c4d03 amber accent, hairline borders).",
    vars: "--bg:#f7f3ea;--card:#fff;--ink:#1b1916;--mut:#645c4f;--ln:#dfd6c5;--ac:#7c4d03;--ac2:#f4e6cf",
  },
  darkglass: {
    id: "darkglass",
    label: "DarkGlass",
    promptHint: "Sleek obsidian glassmorphic dark UI (#0b0e14 background, #131924 translucent cards, #e8eef7 ink, #38bdf8 cyan-amber accents, subtle borders).",
    vars: "--bg:#0b0e14;--card:#131924;--ink:#e8eef7;--mut:#94a3b8;--ln:#243044;--ac:#38bdf8;--ac2:#122a3a",
  },
  terminal: {
    id: "terminal",
    label: "Aither Terminal",
    promptHint: "High-contrast developer console theme (#0c0f0d background, #121814 panels, #d9f99d/#4ade80 phosphor accents, crisp monospace headers).",
    vars: "--bg:#0c0f0d;--card:#131a15;--ink:#e5f5ea;--mut:#8aa693;--ln:#233529;--ac:#22c55e;--ac2:#11291b",
  },
  enterprise: {
    id: "enterprise",
    label: "Enterprise SaaS",
    promptHint: "Clean modern SaaS workspace (#f8fafc background, #ffffff cards, #0f172a slate ink, #2563eb indigo accent, crisp tables & KPI cards).",
    vars: "--bg:#f8fafc;--card:#fff;--ink:#0f172a;--mut:#64748b;--ln:#e2e8f0;--ac:#2563eb;--ac2:#eff6ff",
  },
  editorial: {
    id: "editorial",
    label: "Editorial Mono",
    promptHint: "Minimalist Swiss editorial layout (#fafaf9 background, bold serif/sans hierarchy, #18181b ink, #b91c1c crimson accent, generous whitespace).",
    vars: "--bg:#fafaf9;--card:#fff;--ink:#18181b;--mut:#52525b;--ln:#e4e4e7;--ac:#b91c1c;--ac2:#fef2f2",
  },
};

export const STUDIO_MODELS = {
  auto: { id: "auto", label: "Auto (Router)", model: "aither-small", tier: "auto" },
  "awzeal-edge": { id: "awzeal-edge", label: "awzeal Edge ($0)", model: "awzeal-tiny", tier: "edge" },
  "aither-small": { id: "aither-small", label: "Aither Small", model: "aither-small", tier: "fast" },
  "aither-zeal-35b": { id: "aither-zeal-35b", label: "AitherZeal-35B", model: "aither-zeal-35b", tier: "local" },
  "deepseek-v4": { id: "deepseek-v4", label: "DeepSeek-V4", model: "deepseek-v4", tier: "architect" },
  fusion: { id: "fusion", label: "Fusion (Multi-Tier)", model: "aither-fusion", tier: "fusion" },
};

const RESERVED_NAMESPACES = new Set([
  "aither", "aitheros", "aitherium", "system", "root", "core", "admin", "internal", "awos", "awcore",
]);

const SECRET_PATTERNS = [
  { name: "OpenAI/Anthropic key", re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: "GitHub PAT", re: /\b(?:ghp_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { name: "AWS Access Key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Slack Token", re: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/ },
  { name: "Private Key PEM", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

export function lintStudioBundle({ slug = "", kind = "app", html = "", packYaml = "", files = [], connectors = [] } = {}) {
  const checks = [];
  const add = (code, status, message) => checks.push({ code, status, message });

  const s = String(slug || "").trim();
  if (/^[a-z0-9][a-z0-9-]{0,47}$/.test(s)) add("PKA001", "pass", `Valid slug "${s}"`);
  else add("PKA001", "error", "Invalid slug (use lowercase a-z, 0-9, hyphens, max 48 chars)");

  const firstSeg = s.split("-")[0];
  if (!RESERVED_NAMESPACES.has(s) && !RESERVED_NAMESPACES.has(firstSeg)) {
    add("PKA002", "pass", "Namespace is community-safe (non-reserved)");
  } else {
    add("PKA002", "warn", `Slug prefix "${firstSeg}" overlaps a reserved AitherOS namespace`);
  }

  const py = String(packYaml || "");
  if (/^id:\s*\S+/m.test(py) && /^version:\s*\S+/m.test(py) && /^summary:\s*\S+/m.test(py)) {
    add("PKA003", "pass", "pack.yaml declares id, version, and summary");
  } else {
    add("PKA003", "warn", "pack.yaml missing required id/version/summary fields");
  }

  const h = String(html || "");
  if (/<html[\s>]/i.test(h) && /<\/html>/i.test(h)) add("PKA004", "pass", "Complete HTML5 document");
  else add("PKA004", "warn", "HTML document is missing <html> or closing </html> tag");

  if (!/<script[^>]+src\s*=\s*["']https?:\/\//i.test(h)) {
    add("PKA005", "pass", "Zero external <script src> dependencies (sandbox-clean)");
  } else {
    add("PKA005", "error", "External <script src> blocked by openAW sandbox CSP");
  }

  const allText = [h, py, ...(Array.isArray(files) ? files.map((f) => String((f && f.content) || "")) : [])].join("\n");
  const leaked = SECRET_PATTERNS.find((p) => p.re.test(allText));
  if (!leaked) add("PKA006", "pass", "Zero secret tokens or private keys detected");
  else add("PKA006", "error", `Potential secret leak detected (${leaked.name}) — use Server Secrets Vault instead`);

  const fileList = Array.isArray(files) ? files : [];
  const hasFile = (re) => fileList.some((f) => re.test(String((f && f.path) || "")));
  if (kind === "agent") {
    if (hasFile(/agent\.yaml$/) && hasFile(/agent\.py$/)) add("PKA007", "pass", "awdk Agent bundle includes agent.yaml + agent.py");
    else add("PKA007", "warn", "awdk Agent bundle should include agent.yaml and agent.py");
  } else if (kind === "awpack") {
    if (hasFile(/\.toolpack\.yaml$/) && hasFile(/tools\.py$/)) add("PKA007", "pass", "awpack bundle includes .toolpack.yaml + tools.py");
    else add("PKA007", "warn", "awpack bundle should include .toolpack.yaml and tools.py");
  } else if (kind === "skill") {
    const sk = fileList.find((f) => /SKILL\.md$/i.test(String((f && f.path) || "")));
    if (sk && /^---\n[\s\S]*?\n---/m.test(String(sk.content || ""))) add("PKA007", "pass", "SKILL.md contains valid YAML frontmatter");
    else add("PKA007", "warn", "SKILL.md missing YAML frontmatter (--- name/description ---)");
  } else if (kind === "brick") {
    if (hasFile(/brick\.yaml$/) && hasFile(/awflow\.py$/)) add("PKA007", "pass", "aw* Brick bundle includes brick.yaml + awflow.py");
    else add("PKA007", "warn", "aw* Brick bundle should include brick.yaml and awflow.py");
  } else {
    add("PKA007", "pass", `Manifest checks clean for ${kind}`);
  }

  const badConn = (Array.isArray(connectors) ? connectors : []).filter((c) => !/^[a-z0-9_.:/-]{1,64}$/i.test(String(c || "")));
  if (badConn.length === 0) add("PKA008", "pass", `All ${(connectors || []).length} awpermit connectors valid`);
  else add("PKA008", "error", `Invalid connector IDs: ${badConn.slice(0, 3).join(", ")}`);

  const totalBytes = new TextEncoder().encode(allText).length;
  if (totalBytes <= 300 * 1024) add("PKA009", "pass", `Bundle size ${(totalBytes / 1024).toFixed(1)} KB (within 300 KB budget)`);
  else add("PKA009", "error", `Bundle size ${(totalBytes / 1024).toFixed(1)} KB exceeds 300 KB limit`);

  const errors = checks.filter((c) => c.status === "error").length;
  const warnings = checks.filter((c) => c.status === "warn").length;
  const passed = checks.filter((c) => c.status === "pass").length;
  return { ok: errors === 0, passed, warnings, errors, checks };
}

export function parseLlmFileBlocks(rawText, fallbackFiles = []) {
  const src = String(rawText || "");
  const re = /<!--\s*STUDIO_FILE:\s*([a-zA-Z0-9._/-]{1,96})\s*-->\s*([\s\S]*?)\s*<!--\s*END_STUDIO_FILE\s*-->/g;
  const found = new Map();
  let m;
  while ((m = re.exec(src)) !== null) {
    const filePath = m[1].replace(/^\/+/, "").replace(/\.\./g, "");
    const content = m[2].replace(/^\s*\n/, "").replace(/\n\s*$/, "") + "\n";
    if (filePath && content.trim()) found.set(filePath, content);
  }
  if (!found.size) return { htmlSource: src, files: fallbackFiles };

  const cleanedHtml = src.replace(re, "").trim();
  const merged = (Array.isArray(fallbackFiles) ? fallbackFiles : []).map((f) => {
    const baseName = String(f.path || "").split("/").pop();
    if (found.has(f.path)) {
      const content = found.get(f.path);
      found.delete(f.path);
      return { ...f, content };
    }
    if (baseName && found.has(baseName)) {
      const content = found.get(baseName);
      found.delete(baseName);
      return { ...f, content };
    }
    return f;
  });
  for (const [p, content] of found.entries()) {
    const ext = p.split(".").pop().toLowerCase();
    const lang = ext === "py" ? "python" : ext === "yaml" || ext === "yml" ? "yaml" : ext === "md" ? "markdown" : ext === "json" ? "json" : "text";
    merged.push({ path: p, lang, content });
  }
  return { htmlSource: cleanedHtml, files: merged };
}

let _studioTablesReady = false;
export async function ensureStudioTables(env, runFn) {
  if (!env || !env.DB) return false;
  if (_studioTablesReady) return true;
  await runFn(env, `CREATE TABLE IF NOT EXISTS studio_projects (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL,
    owner_login TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'app',
    theme TEXT NOT NULL DEFAULT 'wesyn',
    model TEXT NOT NULL DEFAULT 'auto',
    prompt TEXT NOT NULL DEFAULT '',
    connectors_json TEXT NOT NULL DEFAULT '[]',
    html TEXT NOT NULL,
    pack_yaml TEXT NOT NULL DEFAULT '',
    files_json TEXT NOT NULL DEFAULT '[]',
    cli_json TEXT NOT NULL DEFAULT '[]',
    visibility TEXT NOT NULL DEFAULT 'private',
    version INTEGER NOT NULL DEFAULT 1,
    served_by TEXT NOT NULL DEFAULT 'aitherium',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  await runFn(env, `CREATE TABLE IF NOT EXISTS studio_versions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    html TEXT NOT NULL,
    files_json TEXT NOT NULL DEFAULT '[]',
    pack_yaml TEXT NOT NULL DEFAULT '',
    connectors_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  )`);
  await runFn(env, `CREATE TABLE IF NOT EXISTS studio_grants (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    app_slug TEXT NOT NULL,
    connector_id TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'allow',
    use_count INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(user_id, app_slug, connector_id)
  )`);
  await runFn(env, `CREATE TABLE IF NOT EXISTS studio_kv (
    app_slug TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    k TEXT NOT NULL,
    v TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (app_slug, owner_id, k)
  )`);
  _studioTablesReady = true;
  return true;
}

export function resetStudioTablesCacheForTest() {
  _studioTablesReady = false;
}

function safeJsonParse(raw, fallback) {
  try {
    const v = JSON.parse(String(raw || ""));
    return v === null || v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

function serializeProject(row, origin, includePayload = false) {
  if (!row) return null;
  const slug = String(row.slug || "");
  const out = {
    id: row.id,
    slug,
    owner_id: row.owner_id,
    owner_login: row.owner_login || "",
    name: row.name,
    kind: row.kind || "app",
    theme: row.theme || "wesyn",
    model: row.model || "auto",
    prompt: row.prompt || "",
    connectors: safeJsonParse(row.connectors_json, []),
    visibility: row.visibility === "public" ? "public" : "private",
    version: Number(row.version || 1),
    served_by: row.served_by || "aitherium",
    live_url: `${origin}/apps/${encodeURIComponent(slug)}`,
    a30_run_url: `https://${slug}.a30.run/`,
    manifest_url: `/apps/${encodeURIComponent(slug)}/manifest.webmanifest?name=${encodeURIComponent(row.name || slug)}`,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (includePayload) {
    out.html = row.html || "";
    out.pack_yaml = row.pack_yaml || "";
    out.files = safeJsonParse(row.files_json, []);
    out.cli_commands = safeJsonParse(row.cli_json, []);
  }
  return out;
}

function checkSameOrigin(req, env, url, errorResponse) {
  const origin = req.headers.get("origin");
  const expected = env && env.APP_ORIGIN ? String(env.APP_ORIGIN).replace(/\/+$/, "") : "";
  const site = req.headers.get("sec-fetch-site");
  if (origin) {
    if (origin !== url.origin && (!expected || origin !== expected)) {
      return errorResponse(403, "bad_origin", "Cross-site Studio requests are refused");
    }
  } else if (site && site !== "same-origin") {
    return errorResponse(403, "bad_origin", "Cross-site Studio requests are refused");
  } else if (!site) {
    return errorResponse(403, "bad_origin", "Missing Origin header");
  }
  return null;
}

async function readStudioJson(req, maxBytes, errorResponse) {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (!ct.startsWith("application/json")) return { err: errorResponse(415, "bad_content_type", "Send Content-Type: application/json") };
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > maxBytes) return { err: errorResponse(413, "too_large", "Request body too large") };
  try {
    const body = JSON.parse(raw || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) return { err: errorResponse(400, "bad_json", "Body must be a JSON object") };
    return { body };
  } catch {
    return { err: errorResponse(400, "bad_json", "Invalid JSON body") };
  }
}

function renderHostedAppShell(project, origin, escHtml) {
  const slug = String(project.slug || "openaw-app");
  const name = String(project.name || slug);
  const payload = JSON.stringify({
    slug,
    name,
    kind: project.kind || "app",
    connectors: project.connectors || [],
    html: project.html || "",
    version: project.version || 1,
  }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(name)} — openAW Studio App</title>
<link rel="manifest" href="/apps/${encodeURIComponent(slug)}/manifest.webmanifest?name=${encodeURIComponent(name)}">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;font-family:system-ui,-apple-system,sans-serif;background:#f7f3ea;color:#1b1916;display:flex;flex-direction:column}
  header{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;padding:8px 14px;border-bottom:1px solid #dfd6c5;background:#fff;font-size:13px}
  .brand{font-weight:700;display:flex;align-items:center;gap:6px}
  .meta{font:11px ui-monospace,monospace;color:#645c4f}
  .sp{flex:1}
  .growth{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;border:1px solid #dfd6c5;background:#faf6ee;font-size:11.5px;color:#645c4f}
  .growth a{color:#1b1916;text-decoration:none;font-weight:600}
  .growth a:hover{text-decoration:underline}
  .growth a.g-pro{color:#7c4d03}
  .growth .g-sep{opacity:.5}
  .btn{cursor:pointer;border:1px solid #d5ccb8;background:#fff;color:#1b1916;border-radius:999px;padding:4px 11px;font-size:12px;text-decoration:none}
  .btn.pri{background:#7c4d03;border-color:#7c4d03;color:#fff;font-weight:600}
  #consent{display:none;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:#fef3c7;border-bottom:1px solid #f59e0b;font-size:12.5px}
  #consent.show{display:flex}
  iframe{flex:1;width:100%;border:0;background:#fff}
</style>
</head>
<body>
<header>
  <span class="brand">${escHtml(name)}</span>
  <span class="meta">v${Number(project.version || 1)} · ${escHtml(project.kind || "app")} · by @${escHtml(project.owner_login || "builder")}</span>
  <span class="sp"></span>
  <span class="growth" aria-label="Built with openAW">
    <a id="builtWithBtn" href="/#mode=build" title="Build your own app free in openAW Studio">Built with openAW</a>
    <span class="g-sep" aria-hidden="true">·</span>
    <a id="remixFreeBtn" href="/#mode=build&amp;remix=${encodeURIComponent(slug)}" title="Remix in openAW">Remix Free</a>
    <span class="g-sep" aria-hidden="true">·</span>
    <a class="g-pro" id="upgradeProBtn" href="https://shop.aitherium.com/shop/aither-pass" target="_blank" rel="noopener noreferrer" title="Upgrade Pro with Aither Pass ($20/mo)">Upgrade Pro ↗</a>
  </span>
  <button class="btn" id="shareBtn" type="button">Copy Link</button>
  <a class="btn pri" id="remixBtn" href="/#mode=build&amp;remix=${encodeURIComponent(slug)}">Remix in openAW</a>
</header>
<div id="consent"><span id="consentTxt"></span><span><button class="btn pri" id="cAllow" type="button">Allow</button> <button class="btn" id="cDeny" type="button">Deny</button></span></div>
<iframe id="frame" sandbox="allow-scripts allow-forms allow-downloads" title="${escHtml(name)}" src="/app-sandbox.html?v=${encodeURIComponent(slug + "-v" + (project.version || 1))}"></iframe>
<script>
(function(){
  var APP=${payload};
  var SHOP_FALLBACK="https://shop.aitherium.com/shop/aither-pass";
  var plansCache=null;
  var frame=document.getElementById("frame");
  var cBar=document.getElementById("consent"), cTxt=document.getElementById("consentTxt");
  var consentQueue=[], activeConsent=null;
  function hasDeclaredConn(candidates){
    var decl=Array.isArray(APP.connectors)?APP.connectors:[];
    for(var i=0;i<candidates.length;i++){if(decl.indexOf(candidates[i])>=0)return true;}
    return false;
  }
  function matchMcpConn(toolName){
    var decl=Array.isArray(APP.connectors)?APP.connectors:[];
    var tl=String(toolName||"").toLowerCase();
    var prefix=tl.split(/[_:./-]/)[0];
    for(var i=0;i<decl.length;i++){
      var lc=String(decl[i]||"").toLowerCase();
      if(lc==="mcp:*"||lc==="mcp"||lc===tl||lc==="mcp:"+prefix||lc==="service:"+prefix||lc==="brick:"+prefix||lc.endsWith(":"+tl))return decl[i];
    }
    return "";
  }
  function nextConsent(){
    if(activeConsent||!consentQueue.length)return;
    activeConsent=consentQueue.shift();
    cTxt.textContent="awpermit: Allow "+APP.name+" to access "+activeConsent.c+"?";
    cBar.classList.add("show");
  }
  function resolveConsent(allowed){
    if(!activeConsent)return;
    var p=activeConsent; activeConsent=null; cBar.classList.remove("show");
    if(allowed){
      try{var g=JSON.parse(localStorage.getItem("openaw.grants.v1")||"{}");g[APP.slug]=Array.isArray(g[APP.slug])?g[APP.slug]:[];if(!g[APP.slug].includes(p.c))g[APP.slug].push(p.c);localStorage.setItem("openaw.grants.v1",JSON.stringify(g));}catch(_){}
      fetch("/api/studio/grants",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({app_slug:APP.slug,connector_id:p.c,scope:"allow"})}).catch(function(){});
    }
    p.res(allowed);
    nextConsent();
  }
  function trackFunnel(evType,skuId,extra){
    try{
      return fetch("/api/studio/funnel",{
        method:"POST",
        credentials:"same-origin",
        keepalive:true,
        headers:{"content-type":"application/json"},
        body:JSON.stringify({event_type:evType,sku_id:skuId||"",app_slug:APP.slug,meta:Object.assign({source:"hosted_app_shell"},extra||{})})
      }).catch(function(){return null;});
    }catch(_){return Promise.resolve(null);}
  }
  async function loadPlans(){
    if(plansCache)return plansCache;
    var r=await fetch("/api/studio/plans",{credentials:"same-origin",headers:{accept:"application/json"}});
    var j=await r.json().catch(function(){return null;});
    if(r.ok&&j){plansCache=j;return j;}
    throw new Error("plans_http_"+r.status);
  }
  async function resolveCheckoutUrl(sku){
    var key=String(sku||"").trim().toLowerCase();
    if(!key)return{sku:"aither_pass_monthly",shop_url:SHOP_FALLBACK};
    try{
      var p=await loadPlans();
      var plans=Array.isArray(p&&p.plans)?p.plans:[];
      for(var i=0;i<plans.length;i++){
        var pl=plans[i];
        if(pl&&(String(pl.id||"").toLowerCase()===key||String(pl.sku_id||"").toLowerCase()===key||String(pl.shop_slug||"").toLowerCase()===key)){
          if(typeof pl.shop_url==="string"&&pl.shop_url.indexOf("https://shop.aitherium.com/")===0){
            return{sku:pl.sku_id||pl.id,shop_url:pl.shop_url};
          }
        }
      }
      var cmap=(p&&(p.connector_sku_map||p.connectors))||{};
      var cKeys=Object.keys(cmap);
      for(var j=0;j<cKeys.length;j++){
        var c=cmap[cKeys[j]];
        if(c&&(cKeys[j].toLowerCase()===key||String(c.sku_id||"").toLowerCase()===key||String(c.shop_slug||"").toLowerCase()===key)){
          if(typeof c.shop_url==="string"&&c.shop_url.indexOf("https://shop.aitherium.com/")===0){
            return{sku:c.sku_id||key,shop_url:c.shop_url};
          }
        }
      }
    }catch(_){}
    return{sku:"aither_pass_monthly",shop_url:SHOP_FALLBACK};
  }
  var bw=document.getElementById("builtWithBtn");
  if(bw)bw.addEventListener("click",function(){trackFunnel("app_referral","",{cta:"built_with"});});
  var rf=document.getElementById("remixFreeBtn");
  if(rf)rf.addEventListener("click",function(){trackFunnel("app_referral","",{cta:"remix_free"});trackFunnel("remix_click","",{cta:"remix_free"});});
  var rb=document.getElementById("remixBtn");
  if(rb)rb.addEventListener("click",function(){trackFunnel("app_referral","",{cta:"remix_btn"});trackFunnel("remix_click","",{cta:"remix_btn"});});
  var up=document.getElementById("upgradeProBtn");
  if(up)up.addEventListener("click",function(){trackFunnel("app_referral","aither_pass_monthly",{cta:"upgrade_pro"});trackFunnel("checkout_click","aither_pass_monthly",{cta:"upgrade_pro"});});
  document.getElementById("shareBtn").onclick=function(){
    if(navigator.clipboard) navigator.clipboard.writeText(location.href).catch(function(){});
  };
  document.getElementById("cAllow").onclick=function(){resolveConsent(true);};
  document.getElementById("cDeny").onclick=function(){resolveConsent(false);};
  function askConsent(cid){
    try{var g=JSON.parse(localStorage.getItem("openaw.grants.v1")||"{}");if(Array.isArray(g[APP.slug])&&g[APP.slug].includes(cid))return Promise.resolve(true);}catch(_){}
    return new Promise(function(res){consentQueue.push({c:cid,res:res});nextConsent();});
  }
  window.addEventListener("message",async function(e){
    var d=e&&e.data;
    if(!d||e.source!==frame.contentWindow)return;
    if(d.__openaw_sandbox_ready===1){
      var saved={}; try{saved=JSON.parse(localStorage.getItem("openaw.appstore."+APP.slug)||"{}")||{};}catch(_){}
      frame.contentWindow.postMessage({__openaw_render:1,slug:APP.slug,html:APP.html,storage:saved},"*");
      return;
    }
    if(d.__openaw_rpc!==1||!d.id||!d.method)return;
    var reply=function(p){try{frame.contentWindow.postMessage(Object.assign({__openaw_res:1,id:d.id},p),"*");}catch(_){}};
    try{
      if(d.method==="storage.sync"){
        var raw=JSON.stringify((d.args&&d.args.data)||{});
        if(raw.length<=262144)localStorage.setItem("openaw.appstore."+APP.slug,raw);
        return reply({result:true});
      }
      if(d.method==="kv.get"){var v=localStorage.getItem("openaw.appkv."+APP.slug+"."+(d.args&&d.args.key||""));return reply({result:v===null?null:JSON.parse(v)});}
      if(d.method==="kv.set"){localStorage.setItem("openaw.appkv."+APP.slug+"."+(d.args&&d.args.key||""),JSON.stringify(d.args?d.args.value:null));return reply({result:true});}
      if(d.method==="kv.del"){localStorage.removeItem("openaw.appkv."+APP.slug+"."+(d.args&&d.args.key||""));return reply({result:true});}
      if(d.method==="notify"){return reply({result:true});}
      if(d.method==="commerce.plans"){
        var pRes=await loadPlans();
        return reply({result:pRes});
      }
      if(d.method==="commerce.track"){
        var evType=String((d.args&&(d.args.event_type||d.args.event))||"app_referral");
        var metaObj=(d.args&&d.args.meta&&typeof d.args.meta==="object")?d.args.meta:{};
        var rT=await fetch("/api/studio/funnel",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({event_type:evType,sku_id:String(metaObj.sku_id||metaObj.sku||""),app_slug:APP.slug,meta:metaObj})});
        var jT=await rT.json().catch(function(){return null;});
        return rT.ok?reply({result:jT}):reply({error:(jT&&jT.error&&jT.error.message)||("funnel_http_"+rT.status)});
      }
      if(d.method==="commerce.checkout"){
        var reqSku=String((d.args&&(d.args.sku||d.args.sku_id))||"");
        var resolved=await resolveCheckoutUrl(reqSku);
        trackFunnel("checkout_click",resolved.sku,{via:"openaw_sdk"});
        try{window.open(resolved.shop_url,"_blank","noopener,noreferrer");}catch(_){}
        return reply({result:{ok:true,sku:resolved.sku,shop_url:resolved.shop_url}});
      }
      if(d.method.startsWith("db.")){
        var r=await fetch("/api/studio/db",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({app_slug:APP.slug,op:d.method.slice(3),key:d.args&&d.args.key,value:d.args&&d.args.value})});
        var j=await r.json().catch(function(){return null;});
        return r.ok?reply({result:j&&j.result!==undefined?j.result:j}):reply({error:(j&&j.error&&j.error.message)||("db_http_"+r.status)});
      }
      if(d.method==="ai.ask"){
        var okAi=await askConsent("ai"); if(!okAi)return reply({error:"awpermit_denied"});
        var rAi=await fetch("/api/studio/ai",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({app_slug:APP.slug,prompt:d.args&&d.args.prompt,system:d.args&&d.args.system,model:d.args&&d.args.model})});
        var jAi=await rAi.json().catch(function(){return null;});
        return rAi.ok?reply({result:jAi}):reply({error:(jAi&&jAi.error&&jAi.error.message)||("ai_http_"+rAi.status)});
      }
      if(d.method==="mcp.discover"){
        var hasMcp=Array.isArray(APP.connectors)&&APP.connectors.some(function(c){return c==="mcp"||c==="mcp:*"||String(c).indexOf("mcp:")===0||String(c).indexOf("service:")===0||String(c).indexOf("brick:")===0;});
        if(!hasMcp)return reply({error:"awpermit_denied: app did not declare any MCP/service connector"});
        var okMD=await askConsent("mcp:discover"); if(!okMD)return reply({error:"awpermit_denied"});
        var rD=await fetch("/api/mcp-discover",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({query:d.args&&d.args.query||"",limit:d.args&&d.args.limit||20})});
        var jD=await rD.json().catch(function(){return null;});
        return rD.ok?reply({result:jD}):reply({error:"mcp_discover_http_"+rD.status});
      }
      if(d.method==="mcp.call"){
        var tool=String(d.args&&d.args.tool||"").trim();
        if(!tool)return reply({error:"invalid_tool_name"});
        var matched=matchMcpConn(tool);
        if(!matched)return reply({error:"awpermit_denied: app did not declare a connector for "+tool});
        var okM=await askConsent(matched); if(!okM)return reply({error:"awpermit_denied"});
        var rM=await fetch("/api/studio/mcp-call",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({app_slug:APP.slug,connector:matched,tool:tool,arguments:d.args&&d.args.arguments||{}})});
        var jM=await rM.json().catch(function(){return null;});
        return rM.ok?reply({result:jM&&jM.result!==undefined?jM.result:jM}):reply({error:(jM&&jM.error&&jM.error.message)||("mcp_http_"+rM.status)});
      }
      if(d.method==="search"){
        if(!hasDeclaredConn(["search","aithersearch"]))return reply({error:"awpermit_denied: app did not declare connector search"});
        var okS=await askConsent("search"); if(!okS)return reply({error:"awpermit_denied"});
        var rS=await fetch("/api/search",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({query:d.args&&d.args.query||"",mode:"quick",synthesize:true})});
        var jS=await rS.json().catch(function(){return null;});
        return rS.ok?reply({result:jS}):reply({error:(jS&&jS.error&&jS.error.message)||("search_http_"+rS.status)});
      }
      if(d.method==="research"){
        if(!hasDeclaredConn(["deep_research","deep-research"]))return reply({error:"awpermit_denied: app did not declare connector deep_research"});
        var okR=await askConsent("deep_research"); if(!okR)return reply({error:"awpermit_denied"});
        var rR=await fetch("/api/research",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({query:d.args&&d.args.query||"",depth:d.args&&d.args.depth||"quick"})});
        var jR=await rR.json().catch(function(){return null;});
        return rR.ok?reply({result:jR}):reply({error:(jR&&jR.error&&jR.error.message)||("research_http_"+rR.status)});
      }
      if(d.method==="me"){
        if(!hasDeclaredConn(["identity","aitherium-id"]))return reply({error:"awpermit_denied: app did not declare connector identity"});
        var okMe=await askConsent("identity"); if(!okMe)return reply({error:"awpermit_denied"});
        var rMe=await fetch("/api/me",{credentials:"same-origin"});
        var jMe=await rMe.json().catch(function(){return null;});
        return reply({result:jMe&&jMe.user?{signedIn:true,login:jMe.user.login,name:jMe.user.name||jMe.user.login}:{signedIn:false}});
      }
      return reply({error:"unknown_method"});
    }catch(err){reply({error:String(err&&err.message||err||"rpc_error")});}
  });
})();
</script>
</body>
</html>`;
}

let _mcpCatalogDomainCache = null;
function buildToolAuthTierMap(catalog) {
  const byTool = new Map();
  const byDomain = new Map();
  const domains = catalog && Array.isArray(catalog.domains) ? catalog.domains : [];
  for (const d of domains) {
    const tier = String((d && d.auth_tier) || "").toLowerCase();
    if (!tier) continue;
    if (d.id) byDomain.set(String(d.id).toLowerCase(), tier);
    if (d.module) byDomain.set(String(d.module).toLowerCase(), tier);
    for (const t of (Array.isArray(d.tools) ? d.tools : [])) {
      if (t && t.name) byTool.set(String(t.name).toLowerCase(), tier);
    }
  }
  return { byTool, byDomain };
}

export async function handleStudioRoute(req, env, url, ctx, deps) {
  const {
    json, html, errorResponse, run, one, all,
    sessionUser, tokenUser, rateLimit, clientIp, newId, nowIso, slugify, esc,
    fetchViaVpcOrPublic, localTools = [], callLocalTool, injectOpenawSdk, makeAppPackYaml,
    checkRuntimeQuota, checkProjectPublishQuota, getKvQuotaBytes, ensureCommerceTables,
    loadStaticCatalogAsset,
    fetchImpl = fetch,
  } = deps;

  const p = url.pathname;
  const m = req.method;
  const origin = url.origin;

  // Hosted App URL: GET /apps/:slug (excludes /apps/:slug/manifest.webmanifest handled upstream)
  const hostedMatch = /^\/apps\/([a-z0-9][a-z0-9-]{0,47})\/?$/.exec(p);
  if (hostedMatch && (m === "GET" || m === "HEAD")) {
    const slug = hostedMatch[1];
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio storage unavailable");
    await ensureStudioTables(env, run);
    const row = await one(env, "SELECT * FROM studio_projects WHERE slug = ?", slug);
    if (!row) return errorResponse(404, "not_found", `No hosted openAW Studio app found at /apps/${slug}`);
    if (row.visibility !== "public") {
      const user = (await sessionUser(req, env)) || (await tokenUser(req, env));
      if (!user || user.id !== row.owner_id) {
        return errorResponse(403, "private_app", "This app is private — sign in as its owner or make it public in Studio.");
      }
    }
    const proj = serializeProject(row, origin, true);
    return html(renderHostedAppShell(proj, origin, esc), 200, {
      "cache-control": row.visibility === "public" ? "public, max-age=30" : "no-store",
      "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'",
    });
  }

  if (!p.startsWith("/api/studio/")) return null;

  // POST /api/studio/lint — static PKA001-PKA009 verifier (available without mutating state)
  if (p === "/api/studio/lint" && m === "POST") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { body, err } = await readStudioJson(req, 384 * 1024, errorResponse);
    if (err) return err;
    const report = lintStudioBundle({
      slug: body.slug,
      kind: body.kind,
      html: body.html,
      packYaml: body.pack_yaml,
      files: body.files,
      connectors: body.connectors,
    });
    return json({ ok: true, lint: report });
  }

  // Helper: resolve signed-in user (cookie OR Bearer token)
  const requireUser = async (label) => {
    const user = (await sessionUser(req, env)) || (await tokenUser(req, env));
    if (!user) return { err: errorResponse(401, "auth_required", `Sign in with a free openAW account to use ${label}.`) };
    return { user };
  };

  // POST /api/studio/mcp-call — Session-authenticated bridge to local TOOLS + mcp.aitherium.com (2,749+ tools)
  if (p === "/api/studio/mcp-call" && m === "POST") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Studio MCP Bridge");
    if (authErr) return authErr;
    const { body, err } = await readStudioJson(req, 64 * 1024, errorResponse);
    if (err) return err;

    const toolName = String(body.tool || "").trim();
    if (!toolName || !/^[a-z0-9_.:/-]{1,96}$/i.test(toolName)) {
      return errorResponse(400, "invalid_tool", "Provide a valid MCP tool name");
    }
    const toolArgs = (body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments)) ? body.arguments : {};
    const appSlug = String(body.app_slug || "studio").trim().slice(0, 48);
    const connectorId = String(body.connector || `mcp:${toolName.split(/[_:./-]/)[0].toLowerCase()}`).trim().slice(0, 64);

    if (env && env.RL_MCP) await rateLimit(env.RL_MCP, `studio_mcp:${user.id}`);

    // P1-SP-4: Server-side awpermit enforcement when app_slug corresponds to a saved project in D1
    if (env && env.DB && appSlug && appSlug !== "studio") {
      await ensureStudioTables(env, run);
      const projRow = await one(env, "SELECT connectors_json FROM studio_projects WHERE slug = ?", appSlug);
      if (projRow) {
        const declared = safeJsonParse(projRow.connectors_json, []);
        const prefix = toolName.split(/[_:./-]/)[0].toLowerCase();
        const tl = toolName.toLowerCase();
        const allowed = Array.isArray(declared) && declared.some((c) => {
          const lc = String(c || "").toLowerCase();
          return lc === "mcp:*" || lc === "mcp" || lc === tl || lc === `mcp:${prefix}` || lc === `service:${prefix}` || lc === `brick:${prefix}` || lc.endsWith(`:${tl}`);
        });
        if (!allowed) {
          return errorResponse(403, "awpermit_denied", `Project "${appSlug}" did not declare an awpermit connector for "${toolName}".`);
        }
      }
    }

    // P0-SP-1: Enforce operator auth tier for high-privilege MCP tools
    if (typeof loadStaticCatalogAsset === "function" || (env && env.ASSETS && typeof env.ASSETS.fetch === "function")) {
      let tierMap = _mcpCatalogDomainCache;
      if (!tierMap && typeof loadStaticCatalogAsset === "function") {
        try {
          const cat = await loadStaticCatalogAsset(env, url, "/data/mcp-catalog.json");
          if (cat) {
            tierMap = buildToolAuthTierMap(cat);
            _mcpCatalogDomainCache = tierMap;
          }
        } catch {}
      }
      if (tierMap) {
        const tl = toolName.toLowerCase();
        const domKey = tl.split(/[_:./-]/)[0];
        const authTier = tierMap.byTool.get(tl) || tierMap.byDomain.get(domKey) || "";
        if (authTier === "operator") {
          let isOperator = false;
          if (user && (user.role === "admin" || user.is_admin === true || user.is_admin === 1)) {
            isOperator = true;
          } else if (env && env.DB && user && user.id) {
            if (typeof ensureCommerceTables === "function") await ensureCommerceTables(env, run);
            const entRow = await one(env, "SELECT plan, entitlements_json FROM studio_entitlements WHERE user_id = ?", user.id).catch(() => null);
            if (entRow) {
              const planLc = String(entRow.plan || "").toLowerCase();
              const ents = safeJsonParse(entRow.entitlements_json, []);
              if (
                planLc.includes("enterprise") ||
                planLc === "operator" ||
                (Array.isArray(ents) && ents.some((t) => {
                  const s = String(t || "").toLowerCase();
                  return s === "operator" || s === "enterprise" || s === "enterprise-stack-lite";
                }))
              ) {
                isOperator = true;
              }
            }
          }
          if (!isOperator) {
            return errorResponse(403, "operator_required", `MCP tool "${toolName}" requires an operator or Enterprise entitlement.`);
          }
        }
      }
    }

    if (typeof checkRuntimeQuota === "function") {
      const rq = await checkRuntimeQuota(env, user, "mcp", "auto", { run, one, json, nowIso, newId });
      if (!rq.ok && rq.response) return rq.response;
    }

    // Audit grant usage in D1 when DB is available
    if (env && env.DB) {
      await ensureStudioTables(env, run);
      const now = nowIso();
      await run(
        env,
        `INSERT INTO studio_grants (id, user_id, app_slug, connector_id, scope, use_count, last_used_at, created_at)
         VALUES (?, ?, ?, ?, 'allow', 1, ?, ?)
         ON CONFLICT(user_id, app_slug, connector_id) DO UPDATE SET
           use_count = studio_grants.use_count + 1,
           last_used_at = excluded.last_used_at`,
        newId("gr"), user.id, appSlug, connectorId, now, now
      ).catch(() => {});
    }

    // 1. Check local openAW tools first
    const localTool = Array.isArray(localTools) ? localTools.find((t) => t && t.name === toolName) : null;
    if (localTool && typeof callLocalTool === "function") {
      try {
        const data = await callLocalTool(toolName, toolArgs, { env, ctx, user });
        return json({ ok: true, route: "openaw-local", tool: toolName, result: data });
      } catch (e) {
        return errorResponse(400, "tool_error", String((e && e.message) || "Local MCP tool failed"));
      }
    }

    // 2. Proxy to Aitherium MCP Gateway (358 modules / 2,749 tools)
    const gwOrigin = String((env && env.GATEWAY_ORIGIN) || "https://mcp.aitherium.com").replace(/\/+$/, "");
    const gwHeaders = new Headers({
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": "openaw-studio/2.0",
      "x-openaw-user": String(user.id || ""),
      "x-openaw-login": String(user.login || ""),
      "x-aither-source": "openaw-studio",
    });
    const authHdr = req.headers.get("authorization");
    if (authHdr) gwHeaders.set("authorization", authHdr);

    try {
      const up = await fetchViaVpcOrPublic(
        env,
        "AITHER_GATEWAY",
        gwOrigin,
        "/mcp",
        {
          method: "POST",
          headers: gwHeaders,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: newId("mcp"),
            method: "tools/call",
            params: { name: toolName, arguments: toolArgs },
          }),
          redirect: "manual",
          signal: AbortSignal.timeout(20e3),
        },
        fetchImpl
      );
      const data = await up.json().catch(() => null);
      if (!up.ok) {
        return errorResponse(up.status === 401 || up.status === 403 ? up.status : 502, "gateway_mcp_error", (data && data.error && data.error.message) || `Aitherium MCP Gateway returned HTTP ${up.status}`);
      }
      if (data && data.error) {
        return errorResponse(400, "mcp_tool_error", String(data.error.message || data.error.code || "Gateway tool error"));
      }
      return json({
        ok: true,
        route: "aitherium-mcp-gateway",
        tool: toolName,
        result: data && data.result !== undefined ? data.result : data,
      });
    } catch {
      return errorResponse(502, "gateway_unreachable", "Aitherium MCP Gateway did not answer");
    }
  }

  // POST /api/studio/db — Scoped Cloud D1 persistence for built apps (window.openaw.db.*)
  if (p === "/api/studio/db" && m === "POST") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Studio Cloud DB");
    if (authErr) return authErr;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    const { body, err } = await readStudioJson(req, 64 * 1024, errorResponse);
    if (err) return err;

    await ensureStudioTables(env, run);
    const appSlug = String(body.app_slug || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 48);
    const op = String(body.op || "").trim().toLowerCase();
    const key = String(body.key || "").trim().slice(0, 128);
    if (!appSlug) return errorResponse(400, "invalid", "app_slug is required");

    if (op === "list") {
      const rows = await all(env, "SELECT k, v, updated_at FROM studio_kv WHERE app_slug = ? AND owner_id = ? ORDER BY updated_at DESC LIMIT 200", appSlug, user.id);
      return json({ ok: true, result: rows.map((r) => ({ key: r.k, value: safeJsonParse(r.v, r.v), updated_at: r.updated_at })) });
    }
    if (!key) return errorResponse(400, "invalid", "key is required");
    if (op === "get") {
      const row = await one(env, "SELECT v FROM studio_kv WHERE app_slug = ? AND owner_id = ? AND k = ?", appSlug, user.id, key);
      return json({ ok: true, result: row ? safeJsonParse(row.v, row.v) : null });
    }
    if (op === "set") {
      if (env && env.RL_WRITE) await rateLimit(env.RL_WRITE, `studio_db:${user.id}`);
      const encoded = JSON.stringify(body.value === undefined ? null : body.value);
      const newBytes = new TextEncoder().encode(encoded).length;
      if (newBytes > 32768) return errorResponse(413, "too_large", "Value exceeds 32 KB per key");
      if (typeof getKvQuotaBytes === "function") {
        let entRow = null;
        try {
          if (typeof ensureCommerceTables === "function") await ensureCommerceTables(env, run);
          entRow = await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id);
        } catch {}
        const limitBytes = Number(getKvQuotaBytes(entRow) || 0);
        if (limitBytes > 0) {
          const sumRow = await one(
            env,
            "SELECT COALESCE(SUM(LENGTH(CAST(v AS BLOB))), 0) AS total_bytes FROM studio_kv WHERE app_slug = ? AND owner_id = ? AND k != ?",
            appSlug,
            user.id,
            key
          ).catch(() => null);
          const usedBytes = Number((sumRow && sumRow.total_bytes) || 0);
          if (usedBytes + newBytes > limitBytes) {
            const limitMb = Math.max(1, Math.round(limitBytes / (1024 * 1024)));
            return json(
              {
                error: {
                  code: "upgrade_required",
                  message: `Cloud KV storage cap (${limitMb} MB) reached for "${appSlug}". Upgrade to Aither Pass ($20/mo) for 100 MB per app or Fusion Pro ($29/mo) for 250 MB.`,
                  upgrade: {
                    reason: "kv_quota",
                    recommended_sku: "aither_pass_monthly",
                    shop_url: "https://shop.aitherium.com/shop/aither-pass",
                    used_bytes: usedBytes,
                    new_bytes: newBytes,
                    limit_bytes: limitBytes,
                  },
                },
              },
              402
            );
          }
        }
      }
      await run(
        env,
        `INSERT INTO studio_kv (app_slug, owner_id, k, v, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(app_slug, owner_id, k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`,
        appSlug, user.id, key, encoded, nowIso()
      );
      return json({ ok: true, result: true });
    }
    if (op === "del") {
      await run(env, "DELETE FROM studio_kv WHERE app_slug = ? AND owner_id = ? AND k = ?", appSlug, user.id, key);
      return json({ ok: true, result: true });
    }
    return errorResponse(400, "invalid_op", "op must be get, set, del, or list");
  }

  // POST /api/studio/ai — Scoped AI completions for built apps (window.openaw.ai.ask)
  if (p === "/api/studio/ai" && m === "POST") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Studio AI SDK");
    if (authErr) return authErr;
    const { body, err } = await readStudioJson(req, 32 * 1024, errorResponse);
    if (err) return err;

    const prompt = String(body.prompt || "").trim().slice(0, 4000);
    if (!prompt) return errorResponse(400, "invalid", "prompt is required");
    const system = String(body.system || "You are a helpful AI assistant inside an openAW Studio app.").trim().slice(0, 1200);
    const modelCfg = STUDIO_MODELS[String(body.model || "auto")] || STUDIO_MODELS.auto;
    if (env && env.RL_WRITE) await rateLimit(env.RL_WRITE, `studio_ai:${user.id || clientIp(req)}`);

    if (typeof checkRuntimeQuota === "function") {
      const rq = await checkRuntimeQuota(env, user, "ai", modelCfg.id, { run, one, json, nowIso, newId });
      if (!rq.ok && rq.response) return rq.response;
    }

    const gwOrigin = String((env && env.GATEWAY_ORIGIN) || "https://mcp.aitherium.com").replace(/\/+$/, "");
    try {
      const up = await fetchViaVpcOrPublic(
        env,
        "AITHER_GATEWAY",
        gwOrigin,
        "/v1/chat/completions",
        {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json", "x-openaw-user": String(user.id || "") },
          body: JSON.stringify({
            model: modelCfg.model,
            messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
            temperature: 0.4,
            max_tokens: 900,
          }),
          redirect: "manual",
          signal: AbortSignal.timeout(18e3),
        },
        fetchImpl
      );
      const data = await up.json().catch(() => null);
      if (!up.ok) return errorResponse(502, "ai_upstream_error", `Router returned HTTP ${up.status}`);
      const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || "";
      return json({ ok: true, text, model: (data && data.model) || modelCfg.model });
    } catch {
      return errorResponse(502, "ai_unreachable", "Aitherium AI router did not answer");
    }
  }

  // GET /api/studio/projects — List user's cloud projects (or ?public=1 community showcase)
  if (p === "/api/studio/projects" && m === "GET") {
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    await ensureStudioTables(env, run);
    const wantPublic = url.searchParams.get("public") === "1";
    if (wantPublic) {
      const rows = await all(env, "SELECT * FROM studio_projects WHERE visibility = 'public' ORDER BY updated_at DESC LIMIT 60");
      return json({ ok: true, projects: rows.map((r) => serializeProject(r, origin, false)) });
    }
    const { user, err: authErr } = await requireUser("Studio Cloud Projects");
    if (authErr) return authErr;
    const rows = await all(env, "SELECT * FROM studio_projects WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100", user.id);
    return json({ ok: true, projects: rows.map((r) => serializeProject(r, origin, false)) });
  }

  // POST /api/studio/projects — Save / publish a Studio project + create immutable version snapshot
  if (p === "/api/studio/projects" && m === "POST") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Studio Cloud Save");
    if (authErr) return authErr;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    const { body, err } = await readStudioJson(req, 384 * 1024, errorResponse);
    if (err) return err;

    if (env && env.RL_WRITE) await rateLimit(env.RL_WRITE, `studio_proj:${user.id}`);

    await ensureStudioTables(env, run);
    const rawName = String(body.name || "openAW Studio App").trim().slice(0, 64) || "openAW Studio App";
    const slug = slugify(String(body.slug || rawName)).slice(0, 48) || "openaw-app";
    const kind = String(body.kind || "app").trim().toLowerCase().slice(0, 24);
    const theme = STUDIO_THEMES[String(body.theme || "wesyn")] ? String(body.theme) : "wesyn";
    const model = STUDIO_MODELS[String(body.model || "auto")] ? String(body.model) : "auto";
    const prompt = String(body.prompt || "").trim().slice(0, 2000);
    const visibility = body.visibility === "public" ? "public" : "private";
    const connectors = Array.isArray(body.connectors)
      ? body.connectors.map((c) => String(c || "").trim()).filter((c) => /^[a-z0-9_.:/-]{1,64}$/i.test(c)).slice(0, 24)
      : [];
    const files = Array.isArray(body.files)
      ? body.files.slice(0, 16).map((f) => ({
          path: String((f && f.path) || "file.txt").slice(0, 96),
          lang: String((f && f.lang) || "text").slice(0, 24),
          content: String((f && f.content) || "").slice(0, 65536),
        }))
      : [];
    const cliCommands = Array.isArray(body.cli_commands) ? body.cli_commands.slice(0, 12).map((c) => String(c).slice(0, 240)) : [];
    const rawHtml = String(body.html || "").trim();
    if (!rawHtml) return errorResponse(400, "invalid", "html content is required");
    const htmlDoc = typeof injectOpenawSdk === "function"
      ? injectOpenawSdk(rawHtml, { slug, name: rawName, kind, connectors })
      : rawHtml;
    const packYaml = String(body.pack_yaml || (typeof makeAppPackYaml === "function" ? makeAppPackYaml(slug, rawName, prompt, connectors) : ""));

    const lint = lintStudioBundle({ slug, kind, html: htmlDoc, packYaml, files, connectors });
    if (lint.checks.some((c) => c.code === "PKA006" && c.status === "error")) {
      return errorResponse(400, "secret_leak_blocked", "Blocked save: potential API key or private key detected in code (PKA006).");
    }

    const existing = await one(env, "SELECT * FROM studio_projects WHERE slug = ?", slug);
    if (existing && existing.owner_id !== user.id) {
      return errorResponse(409, "slug_taken", `App slug "${slug}" is already owned by another builder — pick another slug.`);
    }

    if (typeof checkProjectPublishQuota === "function") {
      const pq = await checkProjectPublishQuota(
        env,
        user,
        { visibility, isExisting: Boolean(existing) },
        { run, one, json, nowIso }
      );
      if (!pq.ok && pq.response) return pq.response;
    }

    const now = nowIso();
    const projectId = existing ? existing.id : newId("stp");
    const nextVersion = existing ? Number(existing.version || 1) + 1 : 1;

    if (existing) {
      await run(
        env,
        `UPDATE studio_projects SET name=?, kind=?, theme=?, model=?, prompt=?, connectors_json=?, html=?, pack_yaml=?, files_json=?, cli_json=?, visibility=?, version=?, served_by=?, updated_at=? WHERE id=?`,
        rawName, kind, theme, model, prompt, JSON.stringify(connectors), htmlDoc, packYaml, JSON.stringify(files), JSON.stringify(cliCommands), visibility, nextVersion, String(body.served_by || existing.served_by || "aitherium"), now, projectId
      );
    } else {
      await run(
        env,
        `INSERT INTO studio_projects (id, slug, owner_id, owner_login, name, kind, theme, model, prompt, connectors_json, html, pack_yaml, files_json, cli_json, visibility, version, served_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        projectId, slug, user.id, user.login || user.id, rawName, kind, theme, model, prompt, JSON.stringify(connectors), htmlDoc, packYaml, JSON.stringify(files), JSON.stringify(cliCommands), visibility, 1, String(body.served_by || "aitherium"), now, now
      );
    }
    await run(
      env,
      `INSERT INTO studio_versions (id, project_id, version, prompt, html, files_json, pack_yaml, connectors_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("stv"), projectId, nextVersion, prompt, htmlDoc, JSON.stringify(files), packYaml, JSON.stringify(connectors), now
    );

    const saved = await one(env, "SELECT * FROM studio_projects WHERE id = ?", projectId);
    return json({ ok: true, project: serializeProject(saved, origin, true), lint }, existing ? 200 : 201);
  }

  // GET /api/studio/projects/:slug — Load single cloud project (for Edit / Remix)
  const projDetailMatch = /^\/api\/studio\/projects\/([a-z0-9][a-z0-9-]{0,47})$/.exec(p);
  if (projDetailMatch && m === "GET") {
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    await ensureStudioTables(env, run);
    const row = await one(env, "SELECT * FROM studio_projects WHERE slug = ?", projDetailMatch[1]);
    if (!row) return errorResponse(404, "not_found", "Studio project not found");
    if (row.visibility !== "public") {
      const { user, err: authErr } = await requireUser("Studio Project");
      if (authErr) return authErr;
      if (row.owner_id !== user.id) return errorResponse(403, "forbidden", "Private Studio project");
    }
    return json({ ok: true, project: serializeProject(row, origin, true) });
  }

  // DELETE /api/studio/projects/:slug
  if (projDetailMatch && m === "DELETE") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Delete Studio Project");
    if (authErr) return authErr;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    await ensureStudioTables(env, run);
    const row = await one(env, "SELECT id, owner_id FROM studio_projects WHERE slug = ?", projDetailMatch[1]);
    if (!row) return errorResponse(404, "not_found", "Studio project not found");
    if (row.owner_id !== user.id) return errorResponse(403, "forbidden", "Owner only");
    await run(env, "DELETE FROM studio_versions WHERE project_id = ?", row.id);
    await run(env, "DELETE FROM studio_projects WHERE id = ?", row.id);
    return json({ ok: true, deleted: projDetailMatch[1] });
  }

  // GET /api/studio/projects/:slug/versions
  const versionsMatch = /^\/api\/studio\/projects\/([a-z0-9][a-z0-9-]{0,47})\/versions$/.exec(p);
  if (versionsMatch && m === "GET") {
    const { user, err: authErr } = await requireUser("Studio Versions");
    if (authErr) return authErr;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    await ensureStudioTables(env, run);
    const proj = await one(env, "SELECT id, owner_id, visibility FROM studio_projects WHERE slug = ?", versionsMatch[1]);
    if (!proj) return errorResponse(404, "not_found", "Studio project not found");
    if (proj.visibility !== "public" && proj.owner_id !== user.id) return errorResponse(403, "forbidden", "Private project");
    const rows = await all(env, "SELECT id, version, prompt, created_at FROM studio_versions WHERE project_id = ? ORDER BY version DESC LIMIT 30", proj.id);
    return json({ ok: true, versions: rows });
  }

  // POST /api/studio/projects/:slug/rollback
  const rollbackMatch = /^\/api\/studio\/projects\/([a-z0-9][a-z0-9-]{0,47})\/rollback$/.exec(p);
  if (rollbackMatch && m === "POST") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Studio Rollback");
    if (authErr) return authErr;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    const { body, err } = await readStudioJson(req, 8192, errorResponse);
    if (err) return err;

    await ensureStudioTables(env, run);
    const proj = await one(env, "SELECT * FROM studio_projects WHERE slug = ?", rollbackMatch[1]);
    if (!proj) return errorResponse(404, "not_found", "Studio project not found");
    if (proj.owner_id !== user.id) return errorResponse(403, "forbidden", "Owner only");

    const targetVer = Number(body.version || 0);
    const snap = await one(env, "SELECT * FROM studio_versions WHERE project_id = ? AND version = ?", proj.id, targetVer);
    if (!snap) return errorResponse(404, "version_not_found", `Version v${targetVer} not found`);

    const now = nowIso();
    const nextVer = Number(proj.version || 1) + 1;
    await run(
      env,
      `UPDATE studio_projects SET html=?, files_json=?, pack_yaml=?, connectors_json=?, version=?, updated_at=? WHERE id=?`,
      snap.html, snap.files_json, snap.pack_yaml, snap.connectors_json, nextVer, now, proj.id
    );
    await run(
      env,
      `INSERT INTO studio_versions (id, project_id, version, prompt, html, files_json, pack_yaml, connectors_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId("stv"), proj.id, nextVer, `Rollback to v${targetVer}`, snap.html, snap.files_json, snap.pack_yaml, snap.connectors_json, now
    );
    const updated = await one(env, "SELECT * FROM studio_projects WHERE id = ?", proj.id);
    return json({ ok: true, rolled_back_to: targetVer, project: serializeProject(updated, origin, true) });
  }

  // GET / POST / DELETE /api/studio/grants — Server-side awpermit Governance & Audit Log
  if (p === "/api/studio/grants") {
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    await ensureStudioTables(env, run);
    if (m === "GET") {
      const { user, err: authErr } = await requireUser("awpermit Grants");
      if (authErr) return authErr;
      const rows = await all(env, "SELECT id, app_slug, connector_id, scope, use_count, last_used_at, created_at FROM studio_grants WHERE user_id = ? ORDER BY updated_at DESC, created_at DESC LIMIT 200".replace("updated_at DESC, ", "last_used_at DESC, "), user.id);
      return json({ ok: true, grants: rows });
    }
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("awpermit Grants");
    if (authErr) return authErr;
    const { body, err } = await readStudioJson(req, 8192, errorResponse);
    if (err) return err;
    const appSlug = String(body.app_slug || "").trim().slice(0, 48);
    const connectorId = String(body.connector_id || "").trim().slice(0, 64);
    if (!appSlug || !connectorId) return errorResponse(400, "invalid", "app_slug and connector_id required");
    if (m === "POST") {
      const scope = body.scope === "read" ? "read" : "allow";
      const now = nowIso();
      await run(
        env,
        `INSERT INTO studio_grants (id, user_id, app_slug, connector_id, scope, use_count, last_used_at, created_at)
         VALUES (?, ?, ?, ?, ?, 0, '', ?)
         ON CONFLICT(user_id, app_slug, connector_id) DO UPDATE SET scope = excluded.scope`,
        newId("gr"), user.id, appSlug, connectorId, scope, now
      );
      return json({ ok: true, app_slug: appSlug, connector_id: connectorId, scope });
    }
    if (m === "DELETE") {
      await run(env, "DELETE FROM studio_grants WHERE user_id = ? AND app_slug = ? AND connector_id = ?", user.id, appSlug, connectorId);
      return json({ ok: true, revoked: { app_slug: appSlug, connector_id: connectorId } });
    }
  }

  return errorResponse(404, "not_found", "Unknown studio endpoint");
}
