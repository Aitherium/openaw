// Plutus Desk Multi-Tenant Control Plane on openAW (https://www.openaw.org/plutus)
// Lane B Hosted Per-Tenant Sandboxes (`https://plutus-<slug>.a30.run`) + Lane A Local BYOK.
//
// Security invariant:
// - ZERO brokerage or Kalshi private keys are EVER stored in Cloudflare D1 or openAW logs.
// - Each invited collaborator claims their OWN isolated `plutus-<slug>.a30.run` tenant
//   (separate SQLite DB, separate 0600 vault, separate HttpOnly session cookie, starts in
//   VIRTUAL_MIRROR until they explicitly upload their own BYOK keys and arm proportional caps).

const _tablesReady = new WeakSet();

const RESERVED_SLUGS = new Set([
  "www", "api", "admin", "receipts", "default", "main", "host", "status", "health", "mail", "smtp"
]);

export const PLUTUS_DEFAULT_SPLIT = {
  kalshi_profit_to_retained_pct: 30,
  kalshi_profit_to_equity_pct: 40,
  kalshi_profit_to_kalshi_pct: 30,
  equity_profit_to_retained_pct: 30,
  equity_profit_to_equity_pct: 40,
  equity_profit_to_kalshi_pct: 30,
  kalshi_bankroll_cap_usd: 5000
};

function cleanSlug(raw) {
  const s = String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (!s || RESERVED_SLUGS.has(s)) return "";
  return s;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function containsSecretMaterial(obj) {
  const txt = JSON.stringify(obj || {});
  return /BEGIN\s+(RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY|KALSHI_PRIVATE_KEY|ALPACA_SECRET_KEY|sk-[a-zA-Z0-9]{20,}/i.test(txt);
}

export async function ensurePlutusTables(env) {
  if (!env || !env.DB) return;
  if (_tablesReady.has(env.DB)) return;
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS plutus_workspaces (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      owner_user_id TEXT NOT NULL,
      owner_handle TEXT NOT NULL DEFAULT '',
      project_slug TEXT NOT NULL DEFAULT 'plutus-desk',
      mode TEXT NOT NULL DEFAULT 'hosted_a30',
      sandbox_hostname TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'provisioning',
      profit_split_json TEXT NOT NULL DEFAULT '{}',
      invited_by_user_id TEXT DEFAULT '',
      share_telemetry INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS plutus_workspace_invites (
      token TEXT PRIMARY KEY,
      inviter_workspace_slug TEXT NOT NULL,
      inviter_user_id TEXT NOT NULL,
      inviter_handle TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'hosted_a30',
      note TEXT NOT NULL DEFAULT '',
      max_uses INTEGER NOT NULL DEFAULT 1,
      uses INTEGER NOT NULL DEFAULT 0,
      claimed_by_user_id TEXT DEFAULT '',
      claimed_workspace_slug TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS plutus_telemetry_snapshots (
      id TEXT PRIMARY KEY,
      workspace_slug TEXT NOT NULL,
      owner_handle TEXT NOT NULL DEFAULT '',
      latelock_win_rate_pct REAL,
      latelock_resolved INTEGER DEFAULT 0,
      kalshi_brier_skill REAL,
      equity_alpha_pct REAL,
      active_sleeves_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    )
  `).run();
  _tablesReady.add(env.DB);
}

export function buildPlutusManifest(origin, env) {
  const openawOrigin = (env && env.APP_ORIGIN) || origin || "https://www.openaw.org";
  const botDomain = (env && env.AITHER_BOT_BASE_DOMAIN) || "a30.run";
  return {
    ok: true,
    product: "Plutus Market Mirror Desk",
    version: "0.1.0",
    sku: "agent.plutus",
    custody_model: "non_custodial_isolated_byok",
    isolation_domain: `*.${botDomain}`,
    openaw_url: `${openawOrigin}/plutus`,
    lanes: {
      lane_b_hosted_a30: {
        label: "Hosted Isolated Sandbox (*.a30.run)",
        browser_only: true,
        isolation: "Dedicated SQLite ledger, dedicated 0600 BYOK vault, cookie-isolated *.a30.run hostname, starts hard-locked in VIRTUAL_MIRROR."
      },
      lane_a_local_byok: {
        label: "Sovereign Local Node (adk pack)",
        browser_only: false,
        command: "adk login && adk pack enable plutus.market_mirror --workspace <your-slug>"
      }
    },
    default_profit_router: PLUTUS_DEFAULT_SPLIT,
    proportional_micro_live_caps: {
      max_bet_pct: 4.0,
      max_daily_loss_pct: 10.0,
      max_daily_spend_pct: 40.0,
      cash_reserve_floor_pct: 60.0
    },
    supported_venues: [
      { id: "kalshi", auth: ["Ed25519", "RSA-PSS"], order_type: "limit_ioc" },
      { id: "alpaca", auth: ["API_KEY_SECRET"], modes: ["paper", "live_byok"] }
    ]
  };
}

const PLUTUS_CLIENT_JS = `(() => {
  const qs = new URLSearchParams(location.search);
  const inviteToken = (qs.get("invite") || "").trim();
  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }

  function fmtUsd(v) {
    const n = Number(v || 0);
    return "$" + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function renderCaps() {
    const balEl = $("capBankroll");
    if (!balEl) return;
    const bal = Math.max(25, Number(balEl.value || 250) || 250);
    const maxBet = Math.max(2, Math.min(50, bal * 0.04));
    const maxLoss = Math.max(5, Math.min(250, bal * 0.10));
    const maxSpend = Math.max(10, Math.min(1000, bal * 0.40));
    const floor = bal * 0.60;
    $("capMaxBet").textContent = fmtUsd(maxBet);
    $("capDailyLoss").textContent = fmtUsd(maxLoss);
    $("capDailySpend").textContent = fmtUsd(maxSpend);
    $("capFloor").textContent = fmtUsd(floor);
  }

  function showNotice(elId, msg, isErr) {
    const el = $(elId);
    if (!el) return;
    el.style.display = "block";
    el.className = "pl-notice " + (isErr ? "pl-notice-err" : "pl-notice-ok");
    el.innerHTML = msg;
  }

  async function loadWorkspaces() {
    const listEl = $("wsList");
    const authPill = $("authStatusPill");
    if (!listEl) return;
    try {
      const r = await fetch("/api/plutus/workspaces", { credentials: "include" });
      if (r.status === 401) {
        if (authPill) { authPill.textContent = "Sign in"; authPill.className = "cp-pill"; }
        listEl.innerHTML = '<div class="pl-empty"><span>Sign in with your openAW / Aitherium account to view your isolated <code>*.a30.run</code> workspaces or claim an invite.</span><a href="/auth/login?next=' + encodeURIComponent(location.pathname + location.search) + '" class="cp-btn cp-btn-primary">Sign in with openAW</a></div>';
        return;
      }
      const data = await r.json();
      const rows = data.workspaces || [];
      if (authPill) { authPill.textContent = rows.length + " Active Workspace" + (rows.length === 1 ? "" : "s"); authPill.className = "cp-pill cp-pill-ok"; }
      if (!rows.length) {
        listEl.innerHTML = '<div class="pl-empty"><span>No Plutus workspaces provisioned yet. Create your isolated <code>*.a30.run</code> sandbox below.</span></div>';
        return;
      }
      listEl.innerHTML = rows.map((w) => {
        const split = w.profit_split || {};
        const kRet = split.kalshi_profit_to_retained_pct ?? 30;
        const kEq = split.kalshi_profit_to_equity_pct ?? 40;
        const kKal = split.kalshi_profit_to_kalshi_pct ?? 30;
        return '<div class="cp-code-card pl-ws-card">' +
          '<div class="cp-code-head">' +
            '<span class="cp-mono cp-ok">' + esc(w.slug) + '</span>' +
            '<span class="cp-badge">' + esc(w.mode === "hosted_a30" ? "Hosted *.a30.run" : "Local BYOK") + ' · ' + esc(w.status) + '</span>' +
          '</div>' +
          '<div class="pl-ws-body">' +
            '<div class="pl-ws-host"><a href="' + esc(w.public_url) + '" target="_blank" rel="noopener" class="cp-link cp-mono">' + esc(w.sandbox_hostname) + ' ↗</a></div>' +
            '<div class="cp-muted pl-ws-meta">Flywheel: <strong>' + kRet + '%</strong> Vault · <strong>' + kEq + '%</strong> Core Equity · <strong>' + kKal + '%</strong> Kalshi</div>' +
            '<div class="pl-ws-actions">' +
              (w.mode === "hosted_a30"
                ? '<button type="button" class="cp-btn cp-btn-primary pl-launch-btn" data-slug="' + esc(w.slug) + '">Launch Isolated Floor ↗</button>'
                : '<a href="' + esc(w.public_url) + '" target="_blank" rel="noopener" class="cp-btn cp-btn-primary">Open Sandbox ↗</a>') +
              '<button type="button" class="cp-btn pl-invite-btn" data-slug="' + esc(w.slug) + '">Mint 1-Use Friend Invite</button>' +
            '</div>' +
            '<div class="pl-invite-out" id="inv-out-' + esc(w.slug) + '" style="display:none"></div>' +
          '</div>' +
        '</div>';
      }).join("");

      listEl.querySelectorAll(".pl-launch-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const slug = btn.getAttribute("data-slug");
          const out = $("inv-out-" + slug);
          btn.disabled = true;
          btn.textContent = "Booting Sandbox…";
          try {
            const resp = await fetch("/api/plutus/workspaces/" + encodeURIComponent(slug) + "/launch", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: "{}"
            });
            const d = await resp.json();
            if (resp.ok && d.launch_url) {
              if (out) {
                out.style.display = "block";
                out.innerHTML = '<div class="pl-notice pl-notice-ok">Sandbox live! <a href="' + esc(d.launch_url) + '" target="_blank" rel="noopener" class="cp-link"><strong>Open ' + esc(d.sandbox_hostname || slug) + ' →</strong></a></div>';
              }
              window.open(d.launch_url, "_blank", "noopener");
            } else if (out) {
              out.style.display = "block";
              out.innerHTML = '<div class="pl-notice pl-notice-err">' + esc(d.message || d.error || "Unable to launch sandbox") + '</div>';
            }
          } finally {
            btn.disabled = false;
            btn.textContent = "Launch Isolated Floor ↗";
          }
        });
      });

      listEl.querySelectorAll(".pl-invite-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const slug = btn.getAttribute("data-slug");
          const out = $("inv-out-" + slug);
          btn.disabled = true;
          btn.textContent = "Minting…";
          try {
            const resp = await fetch("/api/plutus/workspaces/" + encodeURIComponent(slug) + "/invite", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ max_uses: 1, expires_in_days: 7, mode: "hosted_a30" })
            });
            const d = await resp.json();
            if (out) {
              out.style.display = "block";
              if (d.ok && d.invite_url) {
                out.innerHTML = '<div class="pl-notice pl-notice-ok">1-use invite ready (isolated sandbox, zero shared keys):<br><code class="pl-copy-url">' + esc(d.invite_url) + '</code></div>';
              } else {
                out.innerHTML = '<div class="pl-notice pl-notice-err">' + esc(d.message || d.error || "Failed to mint invite") + '</div>';
              }
            }
          } finally {
            btn.disabled = false;
            btn.textContent = "Mint 1-Use Friend Invite";
          }
        });
      });
    } catch (e) {
      listEl.innerHTML = '<div class="pl-empty">Unable to reach workspace control plane.</div>';
    }
  }

  async function loadLeaderboard() {
    const tb = $("lbBody");
    if (!tb) return;
    try {
      const r = await fetch("/api/plutus/leaderboard");
      const d = await r.json();
      const rows = d.entries || [];
      if (!rows.length) {
        tb.innerHTML = '<tr><td colspan="5" class="cp-muted" style="text-align:center;padding:22px">No opt-in anonymized telemetry snapshots published yet — strategies report automatically once members opt in.</td></tr>';
        return;
      }
      tb.innerHTML = rows.map((e) => {
        let sleeves = [];
        try { sleeves = JSON.parse(e.active_sleeves_json || "[]"); } catch {}
        return '<tr>' +
          '<td class="cp-mono"><strong>' + esc(e.workspace_slug) + '</strong></td>' +
          '<td>' + esc(e.owner_handle || "member") + '</td>' +
          '<td class="cp-ok"><strong>' + (e.latelock_win_rate_pct != null ? Number(e.latelock_win_rate_pct).toFixed(2) + "%" : "—") + '</strong> <span class="cp-muted">(' + (e.latelock_resolved || 0) + ')</span></td>' +
          '<td>' + (e.equity_alpha_pct != null ? (Number(e.equity_alpha_pct) >= 0 ? "+" : "") + Number(e.equity_alpha_pct).toFixed(2) + "%" : "—") + '</td>' +
          '<td>' + (sleeves.length ? sleeves.map((s) => '<span class="cp-badge">' + esc(s) + '</span>').join(" ") : "—") + '</td>' +
        '</tr>';
      }).join("");
    } catch {}
  }

  document.addEventListener("DOMContentLoaded", () => {
    const balEl = $("capBankroll");
    if (balEl) { balEl.addEventListener("input", renderCaps); renderCaps(); }

    const createForm = $("createWsForm");
    if (createForm) {
      createForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const slug = ($("newSlug")?.value || "").trim();
        const mode = $("newMode")?.value || "hosted_a30";
        const btn = $("createBtn");
        if (btn) { btn.disabled = true; btn.textContent = "Provisioning…"; }
        try {
          const r = await fetch("/api/plutus/workspaces", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ slug, mode })
          });
          const d = await r.json();
          if (r.ok && d.workspace) {
            const openBtn = d.launch_url
              ? ' <a href="' + esc(d.launch_url) + '" target="_blank" rel="noopener" class="cp-btn cp-btn-primary" style="margin-left:10px;height:32px;padding:0 12px">Open Isolated Floor Now ↗</a>'
              : "";
            showNotice("createNotice", "Workspace <strong>" + esc(d.workspace.slug) + "</strong> is " + esc(d.workspace.status || "ready") + " at <code>" + esc(d.workspace.sandbox_hostname) + "</code>." + openBtn, false);
            loadWorkspaces();
          } else {
            showNotice("createNotice", esc(d.message || d.error || "Sign in to openAW first to create a workspace."), true);
          }
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = "Create Isolated Sandbox"; }
        }
      });
    }

    const claimForm = $("claimInviteForm");
    if (claimForm && inviteToken) {
      claimForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const slug = ($("claimSlug")?.value || "").trim();
        const btn = $("claimBtn");
        if (btn) { btn.disabled = true; btn.textContent = "Claiming…"; }
        try {
          const r = await fetch("/api/plutus/invites/" + encodeURIComponent(inviteToken) + "/claim", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ slug })
          });
          const d = await r.json();
          if (r.ok && d.workspace) {
            const openBtn = d.launch_url
              ? ' <a href="' + esc(d.launch_url) + '" target="_blank" rel="noopener" class="cp-btn cp-btn-primary" style="margin-left:10px;height:32px;padding:0 12px">Open Isolated Floor Now ↗</a>'
              : "";
            showNotice("claimNotice", "Claimed! Your isolated sandbox is " + esc(d.workspace.status || "ready") + " at <code>" + esc(d.workspace.sandbox_hostname) + "</code> (starts locked in VIRTUAL_MIRROR until you add your own keys)." + openBtn, false);
            loadWorkspaces();
          } else {
            showNotice("claimNotice", esc(d.message || d.error || "Sign in to openAW first to claim this invite."), true);
          }
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = "Claim My Isolated Sandbox"; }
        }
      });
    }

    loadWorkspaces();
    loadLeaderboard();
  });
})();
`;

function renderPlutusPageHtml(manifest, inviteToken) {
  const invSafe = escapeHtml(inviteToken || "");
  const invSection = invSafe
    ? `<section class="cp-section" id="claim-invite">
        <div class="cp-code-card" style="border-color:rgba(74,222,128,.45)">
          <div class="cp-code-head">
            <span class="cp-mono cp-ok">INVITATION READY · 1-USE ISOLATED TENANT</span>
            <span class="cp-mono">Token ${invSafe.slice(0, 14)}…</span>
          </div>
          <div style="padding:18px 20px">
            <h2 style="margin:0 0 6px;font-size:20px">Claim Your Isolated Plutus Desk</h2>
            <p class="cp-muted" style="margin:0 0 14px">Claiming this invite spins up your own cookie-isolated <code>plutus-&lt;slug&gt;.a30.run</code> sandbox. Your API keys, ledger, and kill switch are 100% isolated — you never share keys or balances with the inviter.</p>
            <form id="claimInviteForm" class="pl-form-row">
              <input id="claimSlug" class="pl-input" placeholder="choose-your-slug (e.g. alex-desk)" required />
              <button id="claimBtn" type="submit" class="cp-btn cp-btn-primary">Claim My Isolated Sandbox</button>
            </form>
            <div id="claimNotice" style="display:none;margin-top:12px"></div>
          </div>
        </div>
      </section>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Plutus Desk · Isolated Multi-Tenant Trading Workspaces · openAW</title>
  <meta name="description" content="Non-custodial isolated Plutus Desk trading workspaces on openAW and *.a30.run: Kalshi IOC Late-Lock, Sovereign Pre-Trade Reasoning Gate, and automated 30/40/30 Kalshi-to-Core-Equity Profit Flywheel.">
  <meta property="og:site_name" content="Plutus Desk · openAW × Aitherium">
  <meta property="og:title" content="Plutus Desk — Isolated Multi-Tenant Kalshi &amp; Core Equity Workspaces">
  <meta property="og:description" content="Kalshi earnings fund your core equities. Isolated *.a30.run sandboxes with 0600 BYOK vaults, proportional micro-live risk caps, and 1-click kill switch.">
  <meta property="og:image" content="https://www.openaw.org/og.png">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/copilot.css?v=20261212a">
  <link rel="stylesheet" href="/openaw-themes.css?v=20261207a">
  <script defer src="/constellation-bar.js?v=20261205a"></script>
  <script defer src="/openaw-themes.js?v=20261207a"></script>
  <script defer src="/api/plutus/client.js"></script>
  <style>
    .pl-form-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
    .pl-input,.pl-select{flex:1;min-width:210px;height:42px;box-sizing:border-box;background:rgba(7,8,11,.85);color:var(--text,#e6edf7);border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;padding:0 13px;font:500 13.5px/1.2 "JetBrains Mono",ui-monospace,monospace}
    .pl-input:focus,.pl-select:focus{outline:none;border-color:#38bdf8;box-shadow:0 0 0 2px rgba(56,189,248,.18)}
    .pl-select{flex:0 1 280px;font-family:Inter,system-ui,sans-serif;white-space:nowrap}
    .pl-form-row .cp-btn{height:42px;display:inline-flex;align-items:center;justify-content:center;padding:0 18px;box-sizing:border-box;white-space:nowrap}
    .pl-notice{padding:11px 14px;border-radius:8px;font-size:13px;line-height:1.5;border:1px solid transparent}
    .pl-notice-ok{background:rgba(34,197,94,.10);border-color:rgba(74,222,128,.35);color:#bbf7d0}
    .pl-notice-err{background:rgba(239,68,68,.10);border-color:rgba(248,113,113,.35);color:#fecaca}
    .pl-empty{padding:22px;border:1px dashed var(--border,rgba(255,255,255,.14));border-radius:10px;color:var(--muted,#94a3b8);font-size:13.5px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
    .pl-ws-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
    .pl-ws-body{padding:16px;display:grid;gap:10px}
    .pl-ws-host{font-size:14px}
    .pl-ws-meta{font-size:12.5px}
    .pl-ws-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}
    .pl-copy-url{display:inline-block;margin-top:6px;word-break:break-all;color:#38bdf8}
    .pl-cap-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin-top:14px}
    .pl-cap-box{background:rgba(255,255,255,.025);border:1px solid var(--border,rgba(255,255,255,.09));border-radius:8px;padding:12px}
    .pl-cap-box span{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted,#94a3b8)}
    .pl-cap-box strong{display:block;margin-top:4px;font:700 18px/1.2 "JetBrains Mono",monospace}
  </style>
</head>
<body>
  <header class="cp-topbar">
    <div class="cp-brand">
      <a href="https://www.openaw.org/" class="cp-home-link">← openAW</a>
      <span class="cp-sep">/</span>
      <span class="cp-title">Plutus Desk</span>
      <span class="cp-badge">BYOK · *.a30.run</span>
      <div class="cp-cross-links">
        <a href="#workspaces" class="cp-cross cp-cross-accent">Workspaces</a>
        <a href="#flywheel" class="cp-cross">Flywheel</a>
        <a href="#risk-calc" class="cp-cross">Caps</a>
        <a href="#leaderboard" class="cp-cross">Leaderboard</a>
        <a href="https://aitherium.com/?app=plutus" class="cp-cross" target="_blank" rel="noopener">Live Floor ↗</a>
      </div>
    </div>
    <nav class="cp-actions" aria-label="Quick actions">
      <span id="authStatusPill" class="cp-pill">Checking…</span>
      <a href="#provision" class="cp-btn cp-btn-primary">Create Sandbox</a>
    </nav>
  </header>

  <main class="cp-shell">
    <section class="cp-hero">
      <div class="cp-hero-copy">
        <div class="cp-eyebrow">PLUTUS CFO &amp; TREASURY DESK × OPENAW · ISOLATED *.A30.RUN SANDBOX · NON-CUSTODIAL</div>
        <h1>Isolated finance &amp; treasury workspaces.<br><span class="cp-ok">Your keys stay in your sandbox.</span></h1>
        <p class="cp-lead">
          Run Plutus as your workspace CFO, cash-flow, budget, and treasury copilot on <strong>openAW</strong> without ever sharing credentials or custody.
          Every member gets an isolated <code>plutus-&lt;slug&gt;.a30.run</code> sandbox with its own SQLite ledger,
          <code>0600</code> BYOK vault, Sovereign Pre-Action Reasoning Gate, proportional risk caps, and a 1-click <strong>Kill Switch</strong>.
          Starts in read-only / paper mode by default.
        </p>
        <div class="cp-hero-ctas">
          <a href="#provision" class="cp-btn cp-btn-primary">Provision Isolated Sandbox</a>
          <a href="#workspaces" class="cp-btn">My Workspaces &amp; Invites</a>
          <a href="#risk-calc" class="cp-btn">Proportional Risk Caps</a>
          <a href="/api/plutus/manifest" class="cp-btn" target="_blank" rel="noopener">JSON Manifest ↗</a>
        </div>
      </div>

      <aside class="cp-hero-metrics" aria-label="Plutus Desk architecture guarantees">
        <div class="cp-metric">
          <span class="cp-metric-label">Execution Mode</span>
          <strong class="cp-ok">Paper Default</strong>
          <span class="cp-metric-sub">Starts read-only / virtual ledger · human approval gates</span>
        </div>
        <div class="cp-metric">
          <span class="cp-metric-label">Audit &amp; Governance</span>
          <strong class="cp-ok">Signed Ledger</strong>
          <span class="cp-metric-sub">Every check, cap &amp; decision logged in your workspace DB</span>
        </div>
        <div class="cp-metric">
          <span class="cp-metric-label">Configurable Allocation Rules</span>
          <strong class="cp-accent">Custom Policy</strong>
          <span class="cp-metric-sub">User-defined treasury splits · 1-click Kill Switch</span>
        </div>
        <div class="cp-metric">
          <span class="cp-metric-label">Tenant Isolation &amp; Custody</span>
          <strong class="cp-ok">0 Shared Keys</strong>
          <span class="cp-metric-sub">Cookie-isolated *.a30.run · non-custodial 0600 BYOK</span>
        </div>
      </aside>
    </section>

    ${invSection}

    <section class="cp-section" id="workspaces">
      <div class="cp-section-head">
        <div>
          <h2>Your Isolated Workspaces &amp; Collaborator Invites</h2>
          <p class="cp-muted">Each invite link provisions a brand-new sandbox for your friend — inviter keys and balances are never shared or visible across tenants.</p>
        </div>
        <span class="cp-pill cp-pill-ok">Non-Custodial BYOK</span>
      </div>
      <div id="wsList" class="pl-ws-grid">
        <div class="pl-empty">Loading workspaces…</div>
      </div>
    </section>

    <section class="cp-section" id="provision">
      <div class="cp-section-head">
        <div>
          <h2>Provision a New Plutus Sandbox</h2>
          <p class="cp-muted">Choose browser-only <strong>Lane B</strong> (hosted <code>plutus-&lt;slug&gt;.a30.run</code>) or <strong>Lane A</strong> (local <code>adk pack</code> on your own machine).</p>
        </div>
      </div>
      <div class="cp-code-card">
        <div class="cp-code-head">
          <span class="cp-mono cp-accent">CREATE WORKSPACE</span>
          <span class="cp-mono">Zero keys accepted on openAW · BYOK uploaded inside sandbox</span>
        </div>
        <div style="padding:18px 20px">
          <form id="createWsForm" class="pl-form-row">
            <input id="newSlug" class="pl-input" placeholder="workspace-slug (e.g. prime-desk)" required />
            <select id="newMode" class="pl-select" aria-label="Deployment lane">
              <option value="hosted_a30">Lane B · Hosted (*.a30.run)</option>
              <option value="local_byok">Lane A · Local Node (adk pack)</option>
            </select>
            <button id="createBtn" type="submit" class="cp-btn cp-btn-primary">Create Isolated Sandbox</button>
          </form>
          <div id="createNotice" style="display:none;margin-top:12px"></div>
        </div>
      </div>
    </section>

    <section class="cp-section" id="flywheel">
      <div class="cp-section-head">
        <div>
          <h2>3-Layer Non-Custodial Profit Flywheel</h2>
          <p class="cp-muted">Realized Kalshi profits automatically fund low-churn Core Equities and an untouchable Retained Profit Vault.</p>
        </div>
      </div>
      <div class="cp-surface-grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
        <div class="cp-code-card">
          <div class="cp-code-head"><span class="cp-mono cp-ok">01 · ISOLATED SANDBOX</span><span class="cp-mono">*.a30.run</span></div>
          <p class="cp-muted" style="padding:14px 16px;margin:0;line-height:1.55">Each collaborator gets a dedicated SQLite ledger, dedicated <code>0600</code> BYOK vault, and <code>HttpOnly</code> session gate. Boots hard-locked in <code>VIRTUAL_MIRROR</code> until you upload your own keys and arm live caps.</p>
        </div>
        <div class="cp-code-card">
          <div class="cp-code-head"><span class="cp-mono cp-accent">02 · KALSHI IOC ENGINE</span><span class="cp-mono">93¢–98¢ IOC</span></div>
          <p class="cp-muted" style="padding:14px 16px;margin:0;line-height:1.55">Runs whitelisted Late-Lock strategies (<code>ultra_late_93_99</code> + <code>conservative_94_98</code>) with <code>immediate_or_cancel</code> limit orders plus Sovereign Pre-Trade Reasoning Gate verification on directional contracts.</p>
        </div>
        <div class="cp-code-card">
          <div class="cp-code-head"><span class="cp-mono">03 · 30 / 40 / 30 ROUTER</span><span class="cp-mono">Core DCA + Vault</span></div>
          <p class="cp-muted" style="padding:14px 16px;margin:0;line-height:1.55">Every settled win splits automatically: <strong>30% Retained Profit Vault</strong>, <strong>40% Core Equity DCA</strong> (<code>SPY</code>/<code>QQQ</code>, exempt from swing churn), and <strong>30% Kalshi compounding</strong> up to your configured bankroll cap.</p>
        </div>
      </div>
    </section>

    <section class="cp-section" id="risk-calc">
      <div class="cp-section-head">
        <div>
          <h2>Proportional Micro-Live Risk Cap Preview</h2>
          <p class="cp-muted">Enter any starting Kalshi bankroll to preview the automatic first-run guardrails enforced before a single live order can fire.</p>
        </div>
      </div>
      <div class="cp-code-card">
        <div class="cp-code-head"><span class="cp-mono cp-ok">BANKROLL GUARDRAIL CALCULATOR</span><span class="cp-mono">4% Bet · 10% Daily Kill · 60% Cash Floor</span></div>
        <div style="padding:18px 20px">
          <div class="pl-form-row">
            <label for="capBankroll" class="cp-muted" style="font-weight:600">Starting Kalshi Cash (USD):</label>
            <input id="capBankroll" class="pl-input" type="number" min="25" step="25" value="250" style="max-width:200px" />
          </div>
          <div class="pl-cap-grid">
            <div class="pl-cap-box"><span>Max Per-Bet (4%)</span><strong id="capMaxBet" class="cp-ok">$10.00</strong></div>
            <div class="pl-cap-box"><span>Daily Loss Kill-Switch (10%)</span><strong id="capDailyLoss" style="color:#f87171">$25.00</strong></div>
            <div class="pl-cap-box"><span>Daily Gross Spend Cap (40%)</span><strong id="capDailySpend" class="cp-accent">$100.00</strong></div>
            <div class="pl-cap-box"><span>Hard Cash Reserve Floor (60%)</span><strong id="capFloor">$150.00</strong></div>
          </div>
        </div>
      </div>
    </section>

    <section class="cp-section" id="leaderboard">
      <div class="cp-section-head">
        <div>
          <h2>Opt-In Strategy Telemetry Leaderboard</h2>
          <p class="cp-muted">Anonymized workspace metrics shared across openAW — zero account balances, zero private keys, zero PII.</p>
        </div>
      </div>
      <div class="cp-table-wrap">
        <table class="cp-table">
          <thead>
            <tr>
              <th>Workspace</th>
              <th>Operator</th>
              <th>Late-Lock WR</th>
              <th>Equity Alpha</th>
              <th>Active Sleeves</th>
            </tr>
          </thead>
          <tbody id="lbBody">
            <tr><td colspan="5" class="cp-muted" style="text-align:center;padding:20px">Loading leaderboard…</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</body>
</html>`;
}

export function handlePlutusPage(req, env, url) {
  const inviteToken = String(url.searchParams.get("invite") || "").trim();
  const manifest = buildPlutusManifest(url.origin, env);
  const html = renderPlutusPageHtml(manifest, inviteToken);
  return new Response(req.method === "HEAD" ? null : html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

async function provisionHostTenant(env, { slug, owner_handle, openaw_user_id, openaw_project_slug = "plutus-desk" }) {
  const token = String((env && env.PLUTUS_PROVISION_TOKEN) || "").trim();
  if (!token) {
    return { ok: false, skipped: true, error: "provision_token_not_configured" };
  }
  const routerOrigin = String((env && env.PLUTUS_TENANT_ROUTER_ORIGIN) || "https://plutus-tenants.a30.services").replace(/\/+$/, "");
  const fetcher = (env && typeof env.__PLUTUS_FETCH === "function") ? env.__PLUTUS_FETCH : fetch;
  try {
    const resp = await fetcher(`${routerOrigin}/api/tenants/provision`, {
      method: "POST",
      headers: {
        "authorization": `Bearer ${token}`,
        "content-type": "application/json",
        "user-agent": "openaw-worker/1.0"
      },
      body: JSON.stringify({
        workspace_slug: slug,
        owner_handle: owner_handle || slug,
        openaw_user_id: String(openaw_user_id || ""),
        openaw_project_slug,
        register_a30_ingress: false,
        start_service: true
      })
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data && data.ok) {
      return {
        ok: true,
        auth_session_url: String(data.auth_session_url || ""),
        tenant: data.tenant || null
      };
    }
    return { ok: false, error: String((data && data.error) || `upstream_http_${resp.status}`) };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err || "provision_network_error") };
  }
}

export async function handlePlutusTenantHostProxy(req, env, url) {
  const botDomain = String((env && env.AITHER_BOT_BASE_DOMAIN) || "a30.run").toLowerCase();
  const host = String(url.hostname || "").toLowerCase();
  const suffix = `.${botDomain}`;
  if (!host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  const m = /^plutus-([a-z0-9][a-z0-9-]{0,31})$/.exec(label);
  if (!m) return null;
  const slug = cleanSlug(m[1]);
  if (!slug) {
    return new Response("Invalid Plutus workspace slug", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  const routerOrigin = String((env && env.PLUTUS_TENANT_ROUTER_ORIGIN) || "https://plutus-tenants.a30.services").replace(/\/+$/, "");
  const fetcher = (env && typeof env.__PLUTUS_FETCH === "function") ? env.__PLUTUS_FETCH : fetch;
  const targetUrl = `${routerOrigin}${url.pathname}${url.search}`;

  const fwdHeaders = new Headers();
  for (const hk of ["cookie", "authorization", "content-type", "accept", "accept-language"]) {
    const hv = req.headers.get(hk);
    if (hv) fwdHeaders.set(hk, hv);
  }
  fwdHeaders.set("x-plutus-tenant-slug", slug);
  fwdHeaders.set("x-forwarded-host", host);
  fwdHeaders.set("user-agent", "openaw-worker/1.0");

  const method = req.method.toUpperCase();
  const bodyBuf = (method === "GET" || method === "HEAD") ? undefined : await req.arrayBuffer();

  const doForward = () => fetcher(targetUrl, {
    method,
    headers: fwdHeaders,
    body: bodyBuf,
    redirect: "manual"
  });

  let upstream = await doForward();
  if (upstream.status === 404 && env && env.DB) {
    const cloneTxt = await upstream.clone().text().catch(() => "");
    if (cloneTxt.includes("tenant_not_provisioned")) {
      await ensurePlutusTables(env);
      const ws = await env.DB.prepare("SELECT slug, owner_user_id, owner_handle, project_slug, mode FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
      if (ws && ws.mode === "hosted_a30") {
        const prov = await provisionHostTenant(env, {
          slug: ws.slug,
          owner_handle: ws.owner_handle,
          openaw_user_id: ws.owner_user_id,
          openaw_project_slug: ws.project_slug || "plutus-desk"
        });
        if (prov.ok) {
          await env.DB.prepare("UPDATE plutus_workspaces SET status = 'ready', updated_at = ? WHERE slug = ?")
            .bind(new Date().toISOString(), slug).run().catch(() => {});
          upstream = await doForward();
        }
      }
    }
  }

  const outHeaders = new Headers(upstream.headers);
  outHeaders.delete("transfer-encoding");
  outHeaders.set("x-plutus-tenant", slug);
  return new Response(method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    headers: outHeaders
  });
}

async function resolveAuthUser(req, env, deps) {
  if (deps && typeof deps.tokenUser === "function") {
    const tu = await deps.tokenUser(req, env);
    if (tu) return tu;
  }
  if (deps && typeof deps.sessionUser === "function") {
    const su = await deps.sessionUser(req, env);
    if (su) return su;
  }
  return null;
}

export async function handlePlutusRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, readJson, appOrigin } = deps;
  const p = url.pathname;
  const m = req.method.toUpperCase();
  const botDomain = (env && env.AITHER_BOT_BASE_DOMAIN) || "a30.run";
  const baseOrigin = (typeof appOrigin === "function" ? appOrigin(env, url) : (env && env.APP_ORIGIN)) || url.origin;

  if (p === "/api/plutus/client.js") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    return new Response(m === "HEAD" ? null : PLUTUS_CLIENT_JS, {
      status: 200,
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "public, max-age=120"
      }
    });
  }

  if (p === "/api/plutus/manifest") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    return json(buildPlutusManifest(baseOrigin, env), 200, { "cache-control": "public, max-age=120" });
  }

  if (p === "/api/plutus/leaderboard") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    if (!env || !env.DB) return json({ ok: true, entries: [] }, 200);
    await ensurePlutusTables(env);
    const res = await env.DB.prepare(
      "SELECT workspace_slug, owner_handle, latelock_win_rate_pct, latelock_resolved, kalshi_brier_skill, equity_alpha_pct, active_sleeves_json, created_at " +
      "FROM plutus_telemetry_snapshots ORDER BY created_at DESC LIMIT 30"
    ).all();
    return json({ ok: true, entries: (res && res.results) || [] }, 200, { "cache-control": "no-store" });
  }

  const user = await resolveAuthUser(req, env, deps);
  if (!user || !user.id) {
    return errorResponse(401, "unauthorized", "Sign in to openAW or pass Authorization: Bearer <OPENAW_PAT>");
  }
  if (!env || !env.DB) {
    return errorResponse(503, "db_unavailable", "D1 database binding unavailable");
  }
  await ensurePlutusTables(env);

  if (p === "/api/plutus/workspaces") {
    if (m === "GET" || m === "HEAD") {
      const res = await env.DB.prepare(
        "SELECT id, slug, owner_user_id, owner_handle, project_slug, mode, sandbox_hostname, status, profit_split_json, share_telemetry, created_at, updated_at " +
        "FROM plutus_workspaces WHERE owner_user_id = ? ORDER BY created_at DESC"
      ).bind(String(user.id)).all();
      const rows = ((res && res.results) || []).map((r) => ({
        ...r,
        public_url: `https://${r.sandbox_hostname}`,
        profit_split: JSON.parse(r.profit_split_json || "{}")
      }));
      return json({ ok: true, workspaces: rows }, 200, { "cache-control": "no-store" });
    }
    if (m === "POST") {
      const body = await readJson(req);
      if (containsSecretMaterial(body)) {
        return errorResponse(400, "secret_rejected", "Never send Kalshi or broker private keys to openAW. Upload keys directly inside your isolated *.a30.run sandbox.");
      }
      const slug = cleanSlug(body.slug || body.workspace_slug || `${user.username || user.handle || "trader"}-desk`);
      if (!slug) return errorResponse(400, "invalid_slug", "Workspace slug must be 1-32 lowercase alphanumeric/hyphen chars and not reserved.");
      const mode = body.mode === "local_byok" ? "local_byok" : "hosted_a30";
      const hostname = `plutus-${slug}.${botDomain}`;
      const existing = await env.DB.prepare("SELECT id, owner_user_id FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
      if (existing) {
        return errorResponse(409, "slug_taken", `Workspace slug '${slug}' is already claimed.`);
      }
      const id = makeId("pws");
      const nowIso = new Date().toISOString();
      const split = { ...PLUTUS_DEFAULT_SPLIT, ...(typeof body.profit_split === "object" && body.profit_split ? body.profit_split : {}) };
      const handle = String(user.username || user.handle || user.display_name || "trader").slice(0, 64);
      const projSlug = cleanSlug(body.project_slug || "plutus-desk") || "plutus-desk";
      await env.DB.prepare(
        "INSERT INTO plutus_workspaces (id, slug, owner_user_id, owner_handle, project_slug, mode, sandbox_hostname, status, profit_split_json, share_telemetry, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        id, slug, String(user.id), handle, projSlug, mode, hostname,
        mode === "hosted_a30" ? "provisioning" : "ready",
        JSON.stringify(split), body.share_telemetry ? 1 : 0, nowIso, nowIso
      ).run();
      let wsStatus = mode === "hosted_a30" ? "provisioning" : "ready";
      let launchUrl = "";
      let provisionNote = "";
      if (mode === "hosted_a30") {
        const prov = await provisionHostTenant(env, {
          slug,
          owner_handle: handle,
          openaw_user_id: String(user.id),
          openaw_project_slug: projSlug
        });
        if (prov.ok) {
          wsStatus = "ready";
          launchUrl = prov.auth_session_url || `https://${hostname}`;
          await env.DB.prepare("UPDATE plutus_workspaces SET status = 'ready', updated_at = ? WHERE id = ?")
            .bind(new Date().toISOString(), id).run();
        } else if (!prov.skipped) {
          provisionNote = prov.error || "host_provision_deferred";
        }
      }
      return json({
        ok: true,
        launch_url: launchUrl || undefined,
        provision_note: provisionNote || undefined,
        workspace: {
          id,
          slug,
          owner_user_id: String(user.id),
          owner_handle: handle,
          mode,
          sandbox_hostname: hostname,
          public_url: `https://${hostname}`,
          status: wsStatus,
          profit_split: split,
          created_at: nowIso
        },
        next_steps: mode === "hosted_a30"
          ? [
              `Open your isolated sandbox at ${launchUrl || `https://${hostname}`} and upload your own Kalshi/Alpaca keys (stored strictly in your tenant 0600 vault).`,
              "Review proportional micro-live risk caps (4% max bet / 10% daily loss kill-switch) and arm when ready."
            ]
          : [
              `adk login && adk pack enable plutus.market_mirror --workspace ${slug}`,
              "adk secret set KALSHI_API_KEY_ID --from-file <path> --delete-source"
            ]
      }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  const launchMatch = /^\/api\/plutus\/workspaces\/([a-z0-9-]+)\/launch$/.exec(p);
  if (launchMatch && m === "POST") {
    const slug = cleanSlug(launchMatch[1]);
    const ws = await env.DB.prepare("SELECT * FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
    if (!ws) return errorResponse(404, "not_found", "Workspace not found");
    if (String(ws.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the workspace owner can launch this sandbox");
    }
    const prov = await provisionHostTenant(env, {
      slug,
      owner_handle: String(ws.owner_handle || slug),
      openaw_user_id: String(user.id),
      openaw_project_slug: String(ws.project_slug || "plutus-desk")
    });
    if (!prov.ok) {
      return errorResponse(502, "sandbox_provision_failed", `Host sandbox router could not boot '${slug}': ${prov.error || "unavailable"}`);
    }
    await env.DB.prepare("UPDATE plutus_workspaces SET status = 'ready', updated_at = ? WHERE slug = ?")
      .bind(new Date().toISOString(), slug).run();
    return json({
      ok: true,
      slug,
      sandbox_hostname: ws.sandbox_hostname,
      public_url: `https://${ws.sandbox_hostname}`,
      launch_url: prov.auth_session_url || `https://${ws.sandbox_hostname}`,
      status: "ready"
    }, 200);
  }

  const inviteMatch = /^\/api\/plutus\/workspaces\/([a-z0-9-]+)\/invite$/.exec(p);
  if (inviteMatch && m === "POST") {
    const slug = cleanSlug(inviteMatch[1]);
    const ws = await env.DB.prepare("SELECT * FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
    if (!ws) return errorResponse(404, "not_found", "Workspace not found");
    if (String(ws.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the workspace owner can mint collaborator invites");
    }
    const body = await readJson(req);
    const maxUses = Math.max(1, Math.min(25, Number(body.max_uses || 1) || 1));
    const expDays = Math.max(1, Math.min(30, Number(body.expires_in_days || 7) || 7));
    const mode = body.mode === "local_byok" ? "local_byok" : "hosted_a30";
    const token = `plinv_${crypto.randomUUID().replace(/-/g, "")}`;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + expDays * 86400_000).toISOString();
    const note = String(body.note || "").slice(0, 200);
    await env.DB.prepare(
      "INSERT INTO plutus_workspace_invites (token, inviter_workspace_slug, inviter_user_id, inviter_handle, mode, note, max_uses, uses, expires_at, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)"
    ).bind(token, slug, String(user.id), String(ws.owner_handle || ""), mode, note, maxUses, expiresAt, nowIso).run();

    return json({
      ok: true,
      invite_token: token,
      invite_url: `${baseOrigin}/plutus?invite=${token}`,
      mode,
      max_uses: maxUses,
      expires_at: expiresAt,
      isolation_guarantee: "Claiming this invite provisions a brand-new isolated sandbox for the guest; inviter keys and balances are never shared."
    }, 201);
  }

  const claimMatch = /^\/api\/plutus\/invites\/([a-zA-Z0-9_-]+)\/claim$/.exec(p);
  if (claimMatch && m === "POST") {
    const token = claimMatch[1];
    const inv = await env.DB.prepare("SELECT * FROM plutus_workspace_invites WHERE token = ?").bind(token).first();
    if (!inv) return errorResponse(404, "invite_not_found", "Invite token not found");
    if (Number(inv.uses || 0) >= Number(inv.max_uses || 1)) {
      return errorResponse(409, "invite_exhausted", "Invite token has already been used");
    }
    if (inv.expires_at && new Date(inv.expires_at).getTime() < Date.now()) {
      return errorResponse(410, "invite_expired", "Invite token has expired");
    }
    const body = await readJson(req);
    if (containsSecretMaterial(body)) {
      return errorResponse(400, "secret_rejected", "Never send API keys in invite claim requests.");
    }
    const baseHandle = String(user.username || user.handle || user.display_name || "guest").slice(0, 20);
    const slug = cleanSlug(body.slug || body.workspace_slug || `${baseHandle}-${crypto.randomUUID().slice(0, 6)}`);
    if (!slug) return errorResponse(400, "invalid_slug", "Invalid workspace slug");
    const dup = await env.DB.prepare("SELECT id FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
    if (dup) return errorResponse(409, "slug_taken", `Workspace slug '${slug}' is already taken`);

    const id = makeId("pws");
    const hostname = `plutus-${slug}.${botDomain}`;
    const nowIso = new Date().toISOString();
    const mode = inv.mode === "local_byok" ? "local_byok" : "hosted_a30";
    await env.DB.prepare(
      "INSERT INTO plutus_workspaces (id, slug, owner_user_id, owner_handle, project_slug, mode, sandbox_hostname, status, profit_split_json, invited_by_user_id, share_telemetry, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, 'plutus-desk', ?, ?, ?, ?, ?, 0, ?, ?)"
    ).bind(
      id, slug, String(user.id), baseHandle, mode, hostname,
      mode === "hosted_a30" ? "provisioning" : "ready",
      JSON.stringify(PLUTUS_DEFAULT_SPLIT), String(inv.inviter_user_id || ""), nowIso, nowIso
    ).run();

    await env.DB.prepare(
      "UPDATE plutus_workspace_invites SET uses = uses + 1, claimed_by_user_id = ?, claimed_workspace_slug = ? WHERE token = ?"
    ).bind(String(user.id), slug, token).run();

    let wsStatus = mode === "hosted_a30" ? "provisioning" : "ready";
    let launchUrl = "";
    if (mode === "hosted_a30") {
      const prov = await provisionHostTenant(env, {
        slug,
        owner_handle: baseHandle,
        openaw_user_id: String(user.id),
        openaw_project_slug: "plutus-desk"
      });
      if (prov.ok) {
        wsStatus = "ready";
        launchUrl = prov.auth_session_url || `https://${hostname}`;
        await env.DB.prepare("UPDATE plutus_workspaces SET status = 'ready', updated_at = ? WHERE id = ?")
          .bind(new Date().toISOString(), id).run();
      }
    }

    return json({
      ok: true,
      claimed: true,
      launch_url: launchUrl || undefined,
      workspace: {
        id,
        slug,
        owner_user_id: String(user.id),
        owner_handle: baseHandle,
        mode,
        sandbox_hostname: hostname,
        public_url: `https://${hostname}`,
        status: wsStatus,
        invited_by: inv.inviter_handle || inv.inviter_user_id
      }
    }, 201);
  }

  const telMatch = /^\/api\/plutus\/workspaces\/([a-z0-9-]+)\/telemetry$/.exec(p);
  if (telMatch && m === "POST") {
    const slug = cleanSlug(telMatch[1]);
    const ws = await env.DB.prepare("SELECT * FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
    if (!ws) return errorResponse(404, "not_found", "Workspace not found");
    if (String(ws.owner_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the workspace owner can publish telemetry");
    }
    const body = await readJson(req);
    if (containsSecretMaterial(body)) {
      return errorResponse(400, "secret_rejected", "Telemetry payload must not contain credentials or private keys");
    }
    const tid = makeId("ptel");
    const nowIso = new Date().toISOString();
    const sleeves = Array.isArray(body.active_sleeves) ? body.active_sleeves.slice(0, 8).map(String) : [];
    await env.DB.prepare(
      "INSERT INTO plutus_telemetry_snapshots (id, workspace_slug, owner_handle, latelock_win_rate_pct, latelock_resolved, kalshi_brier_skill, equity_alpha_pct, active_sleeves_json, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      tid, slug, String(ws.owner_handle || ""),
      body.latelock_win_rate_pct != null ? Number(body.latelock_win_rate_pct) : null,
      Number(body.latelock_resolved || 0) || 0,
      body.kalshi_brier_skill != null ? Number(body.kalshi_brier_skill) : null,
      body.equity_alpha_pct != null ? Number(body.equity_alpha_pct) : null,
      JSON.stringify(sleeves), nowIso
    ).run();
    return json({ ok: true, id: tid, workspace_slug: slug, created_at: nowIso }, 201);
  }

  return null;
}

export const PLUTUS_MCP_TOOLS = [
  {
    name: "plutus_list_workspaces",
    description: "List isolated Plutus Desk trading workspaces owned by the signed-in openAW user.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "plutus_create_workspace",
    description: "Register a new isolated Plutus Desk workspace (Lane B hosted *.a30.run or Lane A local BYOK).",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Workspace slug (e.g. alex-desk)" },
        mode: { type: "string", enum: ["hosted_a30", "local_byok"] }
      },
      required: ["slug"]
    }
  },
  {
    name: "plutus_mint_invite",
    description: "Mint a 1-use openAW invite link so a collaborator can claim their own isolated Plutus *.a30.run sandbox.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string" },
        note: { type: "string" },
        max_uses: { type: "integer" },
        expires_in_days: { type: "integer" }
      },
      required: ["workspace_slug"]
    }
  }
];

export async function handlePlutusMcpTool(name, args, ctxDeps) {
  if (!name || !name.startsWith("plutus_")) return null;
  const { env, user, ToolError, appOrigin } = ctxDeps;
  if (!user || !user.id) throw new ToolError("Authentication required");
  if (!env || !env.DB) throw new ToolError("D1 database unavailable");
  await ensurePlutusTables(env);
  const botDomain = (env && env.AITHER_BOT_BASE_DOMAIN) || "a30.run";
  const baseOrigin = (typeof appOrigin === "function" ? appOrigin(env) : (env && env.APP_ORIGIN)) || "https://www.openaw.org";

  if (name === "plutus_list_workspaces") {
    const res = await env.DB.prepare(
      "SELECT id, slug, mode, sandbox_hostname, status, created_at FROM plutus_workspaces WHERE owner_user_id = ? ORDER BY created_at DESC"
    ).bind(String(user.id)).all();
    return { ok: true, workspaces: (res && res.results) || [] };
  }
  if (name === "plutus_create_workspace") {
    const slug = cleanSlug(args.slug);
    if (!slug) throw new ToolError("Invalid or reserved slug");
    const dup = await env.DB.prepare("SELECT id FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
    if (dup) throw new ToolError(`Workspace slug '${slug}' already exists`);
    const mode = args.mode === "local_byok" ? "local_byok" : "hosted_a30";
    const id = makeId("pws");
    const hostname = `plutus-${slug}.${botDomain}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO plutus_workspaces (id, slug, owner_user_id, owner_handle, project_slug, mode, sandbox_hostname, status, profit_split_json, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, 'plutus-desk', ?, ?, ?, ?, ?, ?)"
    ).bind(
      id, slug, String(user.id), String(user.username || user.handle || "trader"),
      mode, hostname, mode === "hosted_a30" ? "provisioning" : "ready",
      JSON.stringify(PLUTUS_DEFAULT_SPLIT), nowIso, nowIso
    ).run();
    return { ok: true, id, slug, mode, sandbox_hostname: hostname, public_url: `https://${hostname}` };
  }
  if (name === "plutus_mint_invite") {
    const slug = cleanSlug(args.workspace_slug);
    const ws = await env.DB.prepare("SELECT * FROM plutus_workspaces WHERE slug = ?").bind(slug).first();
    if (!ws || String(ws.owner_user_id) !== String(user.id)) throw new ToolError("Workspace not found or not owned by caller");
    const token = `plinv_${crypto.randomUUID().replace(/-/g, "")}`;
    const nowIso = new Date().toISOString();
    const expDays = Math.max(1, Math.min(30, Number(args.expires_in_days || 7) || 7));
    const expiresAt = new Date(Date.now() + expDays * 86400_000).toISOString();
    await env.DB.prepare(
      "INSERT INTO plutus_workspace_invites (token, inviter_workspace_slug, inviter_user_id, inviter_handle, mode, note, max_uses, uses, expires_at, created_at) " +
      "VALUES (?, ?, ?, ?, 'hosted_a30', ?, ?, 0, ?, ?)"
    ).bind(
      token, slug, String(user.id), String(ws.owner_handle || ""),
      String(args.note || "").slice(0, 200),
      Math.max(1, Math.min(25, Number(args.max_uses || 1) || 1)),
      expiresAt, nowIso
    ).run();
    return { ok: true, invite_token: token, invite_url: `${baseOrigin}/plutus?invite=${token}`, expires_at: expiresAt };
  }
  return null;
}

export const PLUTUS_OPENAPI_PATHS = {
  "/api/plutus/manifest": { get: { summary: "Plutus Desk multi-tenant Lane B / Lane A manifest" } },
  "/api/plutus/workspaces": {
    get: { summary: "List caller's isolated Plutus workspaces" },
    post: { summary: "Create an isolated Plutus workspace (plutus-<slug>.a30.run)" }
  },
  "/api/plutus/workspaces/{slug}/invite": { post: { summary: "Mint a 1-use openAW invite for a collaborator's own isolated sandbox" } },
  "/api/plutus/invites/{token}/claim": { post: { summary: "Claim an invite and create your own isolated Plutus workspace" } },
  "/api/plutus/workspaces/{slug}/telemetry": { post: { summary: "Publish opt-in anonymized strategy telemetry (zero keys/balances)" } },
  "/api/plutus/leaderboard": { get: { summary: "Read anonymized Plutus Desk strategy telemetry" } }
};
