// Aitherium Wallet & Credits integration for openAW (/wallet, /api/wallet, /api/wallet/ledger, MCP openaw_wallet_status)
// Proxies authenticated AitherIdentity Bearer requests to `${env.WALLET_GATEWAY_ORIGIN || "https://gateway.aitherium.com"}/v1/wallet*`.
//
// Security invariants:
// - Fail-closed: /api/wallet and /api/wallet/ledger require an authenticated openAW user (401 JSON otherwise).
// - Zero token custody in D1 or cookies: Bearer tokens are read transiently from the Authorization header,
//   forwarded only to the configured WALLET_GATEWAY_ORIGIN over HTTPS, and NEVER echoed, stored, or logged.
// - GitHub-only or cookie-only sessions without an Aitherium Bearer token return a clean structured
//   `linked: false` state instead of crashing or leaking upstream errors.

const DEFAULT_WALLET_GATEWAY_ORIGIN = "https://gateway.aitherium.com";
const DEFAULT_CREDITS_PER_USD = 1000;
const AITHERSHOP_CREDITS_URL = "https://shop.aitherium.com/?category=credits";
const AITHERIUM_WALLET_WEB_URL = "https://aitherium.com/aionyn";
const LAZORKIT_DEVNET_PROGRAM_ID = "4h3XoNReAgEcHVxcZ8sw2aufi9MTr7BbvYYjzjWDyDxS";
const LAZORKIT_MAINNET_PROGRAM_ID = "LazorjRFNavitUaBu5m3WaNPjU1maipvSW2rZfAFAKi";
const BASE58_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const SENSITIVE_DETAIL_KEYS = new Set([
  "api_key", "key", "email", "secret", "token", "access_token",
  "refresh_token", "authorization", "password", "private_key"
]);

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function walletGatewayOrigin(env) {
  const raw = String((env && env.WALLET_GATEWAY_ORIGIN) || DEFAULT_WALLET_GATEWAY_ORIGIN).trim();
  return (raw || DEFAULT_WALLET_GATEWAY_ORIGIN).replace(/\/+$/, "");
}

export function extractAitheriumBearer(req) {
  if (!req || !req.headers) return null;
  const h = req.headers.get("authorization") || "";
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4096})$/.exec(h);
  if (!m) return null;
  if (m[1].startsWith("oaw_pat_")) return null;
  return m[1];
}

function defaultBuyLinks(gwOrigin) {
  return {
    card: AITHERSHOP_CREDITS_URL,
    x402_quote: `${gwOrigin}/v1/billing/x402/quote`,
    x402_topup: `${gwOrigin}/v1/billing/x402/topup`
  };
}

function sanitizeDetails(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SENSITIVE_DETAIL_KEYS.has(String(k).toLowerCase())) continue;
    if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      out[k] = v;
    }
  }
  return out;
}

function publicWalletUser(user) {
  if (!user) return null;
  return {
    id: String(user.id || ""),
    login: String(user.login || ""),
    name: String(user.name || user.login || "")
  };
}

function cleanPubkey(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return BASE58_PUBKEY_RE.test(s) ? s : null;
}

export function normalizeSmartWallet(rawSw) {
  if (!rawSw || typeof rawSw !== "object" || Array.isArray(rawSw)) return null;
  const walletPda = cleanPubkey(rawSw.wallet_pda);
  const vaultPda = cleanPubkey(rawSw.vault_pda);
  // Security & custody invariant: deposits ALWAYS go to vault_pda, NEVER wallet_pda.
  if (!walletPda || !vaultPda || vaultPda === walletPda) return null;

  const rawCluster = String(rawSw.cluster || "devnet").toLowerCase();
  const cluster = rawCluster === "mainnet" ? "mainnet" : "devnet";
  const defaultProgramId = cluster === "mainnet" ? LAZORKIT_MAINNET_PROGRAM_ID : LAZORKIT_DEVNET_PROGRAM_ID;
  const programId = cleanPubkey(rawSw.program_id) || defaultProgramId;

  const rawSessions = Array.isArray(rawSw.active_sessions) ? rawSw.active_sessions : [];
  const activeSessions = [];
  let totalCapUsdc = 0;
  for (const s of rawSessions) {
    if (!s || typeof s !== "object" || Array.isArray(s)) continue;
    const sessionPda = cleanPubkey(s.session_pda);
    const sessionPubkey = cleanPubkey(s.session_pubkey);
    if (!sessionPda || !sessionPubkey) continue;
    const maxUsdc = Number(s.max_usdc ?? 0);
    const safeMaxUsdc = Number.isFinite(maxUsdc) && maxUsdc > 0 ? Number(maxUsdc.toFixed(6)) : 0;
    const status = String(s.status || "active");
    if (status === "active") totalCapUsdc += safeMaxUsdc;
    const allowedPrograms = Array.isArray(s.allowed_programs)
      ? s.allowed_programs.map(cleanPubkey).filter(Boolean).slice(0, 16)
      : [];
    activeSessions.push({
      session_pda: sessionPda,
      session_pubkey: sessionPubkey,
      wallet_pda: cleanPubkey(s.wallet_pda) || walletPda,
      cluster: String(s.cluster || cluster).toLowerCase() === "mainnet" ? "mainnet" : "devnet",
      expires_at: typeof s.expires_at === "string" ? s.expires_at.slice(0, 64) : "",
      max_usdc: safeMaxUsdc,
      mint: typeof s.mint === "string" && s.mint.trim() ? s.mint.trim().slice(0, 16) : "USDC",
      label: typeof s.label === "string" ? s.label.slice(0, 80) : "",
      allowed_programs: allowedPrograms,
      status,
      created_at: typeof s.created_at === "string" ? s.created_at.slice(0, 64) : "",
      revoked_at: typeof s.revoked_at === "string" ? s.revoked_at.slice(0, 64) : null
    });
  }

  return {
    provider: String(rawSw.provider || "lazorkit_v1"),
    cluster,
    program_id: programId,
    wallet_pda: walletPda,
    vault_pda: vaultPda,
    authority_id_hash: typeof rawSw.authority_id_hash === "string" ? rawSw.authority_id_hash.slice(0, 128) : "",
    label: typeof rawSw.label === "string" ? rawSw.label.slice(0, 80) : "Primary Passkey Wallet",
    linked_at: typeof rawSw.linked_at === "string" ? rawSw.linked_at.slice(0, 64) : "",
    updated_at: typeof rawSw.updated_at === "string" ? rawSw.updated_at.slice(0, 64) : "",
    active_sessions: activeSessions,
    active_sessions_count: activeSessions.length,
    active_sessions_total_cap_usdc: Number(totalCapUsdc.toFixed(6)),
    manage_url: AITHERIUM_WALLET_WEB_URL
  };
}

export function buildUnlinkedWalletState(user, env) {
  const gwOrigin = walletGatewayOrigin(env);
  const buy = defaultBuyLinks(gwOrigin);
  const isAitheriumAccount = user && Number(user.github_id) < 0;
  const isPat = Boolean(user && user.token_id && !String(user.token_id).startsWith("aitherium:"));
  const authProvider = isPat
    ? "openaw_pat"
    : isAitheriumAccount
      ? "aitherium_session"
      : "github_only";
  const reason = isPat
    ? "openaw_pat_not_aitherium_bearer"
    : isAitheriumAccount
      ? "aitherium_bearer_required"
      : "github_session_not_linked";

  const summary = isPat
    ? "You authenticated with an openAW PAT (oaw_pat_*). Pass your AitherIdentity Bearer token (`adk login`) to query live ACTA wallet balances."
    : isAitheriumAccount
      ? "openAW never stores upstream Aitherium OAuth tokens in browser cookies. Open your full Aitherium Wallet on aitherium.com, or run `adk login && adk wallet` locally."
      : "Your openAW session is signed in with GitHub only. Sign in with Aitherium / Aionyn or run `adk login` to link your ACTA credit wallet.";

  return {
    ok: true,
    linked: false,
    source: "openaw_session",
    auth_provider: authProvider,
    reason,
    user: publicWalletUser(user),
    wallet_user_id: null,
    balance: null,
    balance_usd: null,
    credits_per_usd: DEFAULT_CREDITS_PER_USD,
    plan: null,
    bought: 0,
    earned: 0,
    granted: 0,
    spent: 0,
    other: 0,
    unreconciled: 0,
    ledger_rows: 0,
    breakdown: { bought: 0, earned: 0, granted: 0, spent: 0, other: 0, unreconciled: 0 },
    buy,
    x402: {
      enabled: true,
      asset: "USDC",
      network: "Base",
      quote_url: buy.x402_quote,
      topup_url: buy.x402_topup
    },
    pool: null,
    smart_wallet: null,
    link_instructions: {
      web_sso_url: "/auth/aitherium/start",
      aitherium_wallet_url: AITHERIUM_WALLET_WEB_URL,
      cli_login: "adk login",
      cli_wallet: "adk wallet",
      summary
    }
  };
}

export function buildUnlinkedLedgerState(user, env) {
  const base = buildUnlinkedWalletState(user, env);
  return {
    ok: true,
    linked: false,
    auth_provider: base.auth_provider,
    reason: base.reason,
    user: base.user,
    events: [],
    next: null,
    link_instructions: base.link_instructions
  };
}

export function normalizeWalletSummary(raw, { user, env }) {
  const gwOrigin = walletGatewayOrigin(env);
  const defaults = defaultBuyLinks(gwOrigin);
  const creditsPerUsd = Math.max(1, Number(raw && raw.credits_per_usd) || DEFAULT_CREDITS_PER_USD);
  const balance = Number((raw && (raw.balance ?? raw.tokens)) ?? 0) || 0;
  const bought = Number((raw && raw.bought) ?? 0) || 0;
  const earned = Number((raw && raw.earned) ?? 0) || 0;
  const granted = Number((raw && raw.granted) ?? 0) || 0;
  const spent = Number((raw && raw.spent) ?? 0) || 0;
  const other = Number((raw && raw.other) ?? 0) || 0;
  const unreconciled = Number((raw && raw.unreconciled) ?? 0) || 0;
  const ledgerRows = Number((raw && raw.ledger_rows) ?? 0) || 0;

  const rawBuy = (raw && raw.buy && typeof raw.buy === "object") ? raw.buy : {};
  const buy = {
    card: typeof rawBuy.card === "string" && rawBuy.card.startsWith("https://") ? rawBuy.card : defaults.card,
    x402_quote: typeof rawBuy.x402_quote === "string" && rawBuy.x402_quote.startsWith("https://") ? rawBuy.x402_quote : defaults.x402_quote,
    x402_topup: typeof rawBuy.x402_topup === "string" && rawBuy.x402_topup.startsWith("https://") ? rawBuy.x402_topup : defaults.x402_topup
  };

  const rawPool = (raw && raw.pool && typeof raw.pool === "object") ? raw.pool : null;
  const pool = rawPool
    ? {
        org_id: String(rawPool.org_id || ""),
        balance: Number(rawPool.balance || 0) || 0,
        member_cap: rawPool.member_cap == null ? null : Number(rawPool.member_cap),
        member_spent: Number(rawPool.member_spent || 0) || 0,
        member_remaining: rawPool.member_remaining == null ? null : Number(rawPool.member_remaining),
        org_cap: rawPool.org_cap == null ? null : Number(rawPool.org_cap),
        org_spent: Number(rawPool.org_spent || 0) || 0
      }
    : null;

  return {
    ok: true,
    linked: true,
    source: "aitherium_gateway",
    auth_provider: "aitherium_bearer",
    user: publicWalletUser(user),
    wallet_user_id: raw && raw.user_id ? String(raw.user_id) : null,
    balance,
    balance_usd: Number((balance / creditsPerUsd).toFixed(4)),
    credits_per_usd: creditsPerUsd,
    plan: String((raw && raw.plan) || "free"),
    bought,
    earned,
    granted,
    spent,
    other,
    unreconciled,
    ledger_rows: ledgerRows,
    breakdown: { bought, earned, granted, spent, other, unreconciled },
    buy,
    x402: {
      enabled: true,
      asset: "USDC",
      network: "Base",
      quote_url: buy.x402_quote,
      topup_url: buy.x402_topup
    },
    pool,
    smart_wallet: normalizeSmartWallet(raw && raw.smart_wallet)
  };
}

export function normalizeWalletLedger(raw, { user }) {
  const rawEvents = Array.isArray(raw && raw.events) ? raw.events : [];
  const events = rawEvents.map((ev) => ({
    id: ev && ev.id != null ? String(ev.id) : "",
    at: ev && ev.at ? String(ev.at) : "",
    type: ev && ev.type ? String(ev.type) : "other",
    bucket: ev && ev.bucket ? String(ev.bucket) : "other",
    delta: Number((ev && ev.delta) ?? 0) || 0,
    balance_after: Number((ev && ev.balance_after) ?? 0) || 0,
    usd: Number((ev && ev.usd) ?? 0) || 0,
    method: ev && ev.method ? String(ev.method) : "",
    details: sanitizeDetails(ev && ev.details)
  }));
  return {
    ok: true,
    linked: true,
    source: "aitherium_gateway",
    user: publicWalletUser(user),
    wallet_user_id: raw && raw.user_id ? String(raw.user_id) : null,
    events,
    next: raw && raw.next ? String(raw.next) : null
  };
}

function getWalletFetcher(env) {
  return (env && typeof env.__WALLET_FETCH === "function") ? env.__WALLET_FETCH : fetch;
}

export async function fetchWalletSummary({ env, user, bearerToken }) {
  if (!bearerToken) {
    return { ok: true, status: 200, data: buildUnlinkedWalletState(user, env) };
  }
  const gwOrigin = walletGatewayOrigin(env);
  const fetcher = getWalletFetcher(env);
  let resp;
  try {
    resp = await fetcher(`${gwOrigin}/v1/wallet`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${bearerToken}`,
        accept: "application/json",
        "user-agent": "openaw-worker/1.0"
      },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return {
      ok: false,
      status: 502,
      error: "wallet_gateway_unreachable",
      message: "Aitherium Wallet gateway is temporarily unreachable."
    };
  }
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        status: 502,
        error: "wallet_upstream_unauthorized",
        message: "Aitherium Wallet gateway rejected the supplied credentials."
      };
    }
    return {
      ok: false,
      status: 502,
      error: "wallet_gateway_error",
      message: `Aitherium Wallet gateway returned HTTP ${resp.status}.`
    };
  }
  let raw;
  try {
    raw = await resp.json();
  } catch {
    return {
      ok: false,
      status: 502,
      error: "wallet_invalid_payload",
      message: "Aitherium Wallet gateway returned an invalid JSON payload."
    };
  }
  return {
    ok: true,
    status: 200,
    data: normalizeWalletSummary(raw, { user, env })
  };
}

export async function fetchWalletLedger({ env, user, bearerToken, limit = 25, before = "" }) {
  if (!bearerToken) {
    return { ok: true, status: 200, data: buildUnlinkedLedgerState(user, env) };
  }
  const gwOrigin = walletGatewayOrigin(env);
  const fetcher = getWalletFetcher(env);
  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 25)));
  const cleanBefore = typeof before === "string" && before.trim() && before.trim().length <= 64 && !/[\r\n\0]/.test(before)
    ? before.trim()
    : "";
  const qs = new URLSearchParams({ limit: String(safeLimit) });
  if (cleanBefore) qs.set("before", cleanBefore);

  let resp;
  try {
    resp = await fetcher(`${gwOrigin}/v1/wallet/ledger?${qs.toString()}`, {
      method: "GET",
      headers: {
        authorization: `Bearer ${bearerToken}`,
        accept: "application/json",
        "user-agent": "openaw-worker/1.0"
      },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return {
      ok: false,
      status: 502,
      error: "wallet_gateway_unreachable",
      message: "Aitherium Wallet ledger gateway is temporarily unreachable."
    };
  }
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        status: 502,
        error: "wallet_upstream_unauthorized",
        message: "Aitherium Wallet gateway rejected the supplied credentials."
      };
    }
    return {
      ok: false,
      status: 502,
      error: "wallet_gateway_error",
      message: `Aitherium Wallet ledger gateway returned HTTP ${resp.status}.`
    };
  }
  let raw;
  try {
    raw = await resp.json();
  } catch {
    return {
      ok: false,
      status: 502,
      error: "wallet_invalid_payload",
      message: "Aitherium Wallet ledger gateway returned an invalid JSON payload."
    };
  }
  return {
    ok: true,
    status: 200,
    data: normalizeWalletLedger(raw, { user })
  };
}

const WALLET_CLIENT_JS = `(() => {
  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtInt(n) {
    const v = Number(n || 0);
    return Number.isFinite(v) ? v.toLocaleString() : "0";
  }

  function fmtUsd(n) {
    const v = Number(n || 0);
    if (!Number.isFinite(v)) return "$0.00";
    return "$" + v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function bucketBadge(bucket) {
    const b = String(bucket || "other").toLowerCase();
    const cls = b === "bought" ? "wl-pill-ok"
      : b === "earned" ? "wl-pill-accent"
      : b === "granted" ? "wl-pill-warn"
      : b === "spent" ? "wl-pill-bad"
      : "wl-pill-muted";
    return '<span class="wl-pill ' + cls + '">' + esc(b) + '</span>';
  }

  let ledgerNextCursor = null;

  function renderBanner(kind, html) {
    const el = $("walletStateBanner");
    if (!el) return;
    el.style.display = "block";
    el.className = "wl-banner wl-banner-" + kind;
    el.innerHTML = html;
  }

  function hideBanner() {
    const el = $("walletStateBanner");
    if (el) el.style.display = "none";
  }

  function setStatusPill(text, cls) {
    const el = $("walletAuthPill");
    if (!el) return;
    el.textContent = text;
    el.className = "cp-pill " + (cls || "");
  }

  function shortKey(k) {
    const s = String(k || "");
    if (s.length <= 16) return s;
    return s.slice(0, 6) + "…" + s.slice(-6);
  }

  function renderSmartWallet(sw, linked) {
    const host = $("smartWalletBody");
    const badge = $("smartWalletClusterBadge");
    if (!host) return;
    if (!linked) {
      if (badge) { badge.textContent = "Aionyn RP · Read-Only"; badge.className = "cp-pill"; }
      host.innerHTML =
        '<div class="wl-sw-empty">' +
          '<div><strong>Passkey Smart Wallet &amp; Agent Session Keys live on Aionyn.</strong>' +
          '<div class="cp-muted" style="margin-top:4px">WebAuthn passkeys are anchored strictly on Aionyn (never minted on openaw.org). Sign in with an AitherIdentity Bearer token to view your Vault PDA &amp; active session caps here, or manage them externally on Aionyn.</div></div>' +
          '<a href="https://aionyn.com/" target="_blank" rel="noopener noreferrer" class="cp-btn">Manage Passkey Wallet on Aionyn (External) ↗</a>' +
        '</div>';
      return;
    }
    if (!sw || !sw.vault_pda) {
      if (badge) { badge.textContent = "Not Linked"; badge.className = "cp-pill"; }
      host.innerHTML =
        '<div class="wl-sw-empty">' +
          '<div><strong>No LazorKit v1 Passkey Smart Wallet linked yet.</strong>' +
          '<div class="cp-muted" style="margin-top:4px">Create your hardware-backed Solana Passkey Smart Wallet and scoped Agent Session Keys on Aionyn; your Vault PDA and session caps will appear here automatically.</div></div>' +
          '<a href="https://aionyn.com/" target="_blank" rel="noopener noreferrer" class="cp-btn">Manage Passkey Wallet on Aionyn (External) ↗</a>' +
        '</div>';
      return;
    }

    const clusterUpper = String(sw.cluster || "devnet").toUpperCase();
    const isMainnet = clusterUpper === "MAINNET";
    if (badge) {
      badge.textContent = "LazorKit v1 · " + clusterUpper;
      badge.className = "cp-pill " + (isMainnet ? "cp-pill-ok" : "");
    }
    const sessions = Array.isArray(sw.active_sessions) ? sw.active_sessions : [];
    const totalCap = Number(sw.active_sessions_total_cap_usdc || 0);
    const manageUrl = (sw.manage_url && /^https:\/\/aionyn\.com(\/|$)/i.test(sw.manage_url)) ? sw.manage_url : "https://aionyn.com/";

    const sessionsHtml = sessions.length
      ? '<div class="cp-table-wrap" style="margin-top:14px"><table class="cp-table">' +
          '<thead><tr><th>Label</th><th>Session PDA</th><th>Spend Cap</th><th>Expires (UTC)</th><th>Status</th></tr></thead>' +
          '<tbody>' +
            sessions.map((s) =>
              '<tr>' +
                '<td><strong>' + esc(s.label || "Agent Session") + '</strong></td>' +
                '<td class="cp-mono" title="' + esc(s.session_pda) + '">' + esc(shortKey(s.session_pda)) + '</td>' +
                '<td class="cp-mono cp-ok">' + esc(fmtUsd(s.max_usdc)) + ' ' + esc(s.mint || "USDC") + '</td>' +
                '<td class="cp-mono">' + esc(s.expires_at || "—") + '</td>' +
                '<td><span class="wl-pill wl-pill-ok">' + esc(s.status || "active") + '</span></td>' +
              '</tr>'
            ).join("") +
          '</tbody></table></div>'
      : '<p class="cp-muted" style="margin:12px 0 0;font-size:13px">No active Agent Session Keys. Mint scoped, time-capped session keys from Aionyn.</p>';

    host.innerHTML =
      '<div class="wl-sw-top">' +
        '<div class="wl-sw-vault">' +
          '<div class="wl-sw-label-row">' +
            '<span class="wl-kpi-label">Vault PDA · Deposit SOL / USDC Here</span>' +
            '<span class="wl-pill ' + (isMainnet ? "wl-pill-ok" : "wl-pill-warn") + '">' + esc(clusterUpper) + '</span>' +
            '<span class="wl-pill wl-pill-accent">' + esc(sw.label || "Passkey Wallet") + '</span>' +
          '</div>' +
          '<div class="wl-sw-addr-row">' +
            '<code id="wlVaultPdaCode" class="wl-sw-addr">' + esc(sw.vault_pda) + '</code>' +
            '<button id="copyVaultPdaBtn" type="button" class="cp-btn">Copy Vault PDA</button>' +
          '</div>' +
          '<details class="wl-sw-details">' +
            '<summary class="cp-muted">Smart Wallet Identity PDA (do not send funds directly here)</summary>' +
            '<div class="cp-mono" style="margin-top:6px;font-size:11.5px;color:#939DB3;word-break:break-all">' +
              'Wallet PDA: ' + esc(sw.wallet_pda) + '<br>Program ID: ' + esc(sw.program_id || "") +
            '</div>' +
          '</details>' +
        '</div>' +
        '<div class="wl-sw-stats">' +
          '<div class="wl-kpi">' +
            '<span class="wl-kpi-label">Active Session Keys</span>' +
            '<strong class="wl-kpi-val cp-accent">' + esc(fmtInt(sessions.length)) + '</strong>' +
            '<span class="wl-kpi-sub">Total cap: ' + esc(fmtUsd(totalCap)) + ' USDC</span>' +
          '</div>' +
          '<a href="' + esc(manageUrl) + '" target="_blank" rel="noopener noreferrer" class="cp-btn" style="width:100%;justify-content:center">Manage Passkey Wallet on Aionyn (External) ↗</a>' +
        '</div>' +
      '</div>' +
      sessionsHtml;

    const copyVaultBtn = $("copyVaultPdaBtn");
    if (copyVaultBtn) {
      copyVaultBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(sw.vault_pda);
          copyVaultBtn.textContent = "Copied Vault PDA ✓";
          setTimeout(() => { copyVaultBtn.textContent = "Copy Vault PDA"; }, 1800);
        } catch {
          copyVaultBtn.textContent = "Copy failed";
        }
      });
    }
  }

  async function loadWallet() {
    try {
      const r = await fetch("/api/wallet", { credentials: "include", headers: { accept: "application/json" } });
      if (r.status === 401) {
        setStatusPill("Sign in to see your balance", "");
        if ($("wlBalance")) $("wlBalance").textContent = "Sign in";
        if ($("wlUsd")) $("wlUsd").textContent = "Sign in to see your balance";
        if ($("wlPlan")) $("wlPlan").textContent = "Signed out";
        renderBanner("info",
          '<div class="wl-banner-row">' +
            '<div><strong>Sign in to inspect your Aitherium Wallet &amp; ACTA credits.</strong><div class="cp-muted" style="margin-top:4px">Use Aitherium / Aionyn SSO for one-click web access, or run <code>adk login &amp;&amp; adk wallet</code> from your terminal.</div></div>' +
            '<div class="wl-banner-actions">' +
              '<a href="/auth/aitherium/start?next=%2Fwallet" class="cp-btn cp-btn-primary">Sign in with Aionyn</a>' +
              '<a href="/store" class="cp-btn">openAW Store</a>' +
              '<a href="https://aionyn.com/" target="_blank" rel="noopener noreferrer" class="cp-btn">Aionyn Vault (External) ↗</a>' +
            '</div>' +
          '</div>'
        );
        const tb = $("ledgerBody");
        if (tb) tb.innerHTML = '<tr><td colspan="6" class="cp-muted" style="text-align:center;padding:24px">Sign in with openAW or query <code>/api/wallet/ledger</code> with your AitherIdentity Bearer token to view ledger history.</td></tr>';
        renderSmartWallet(null, false);
        return;
      }

      const d = await r.json().catch(() => null);
      if (!r.ok || !d) {
        setStatusPill("Gateway Degraded", "");
        renderBanner("warn", '<strong>Wallet gateway temporarily unavailable.</strong> <span class="cp-muted">' + esc((d && d.error && d.error.message) || (d && d.message) || ("HTTP " + r.status)) + '</span>');
        return;
      }

      if (!d.linked) {
        const who = (d.user && d.user.login) ? ("@" + d.user.login) : "Signed in";
        setStatusPill(who + " · Unlinked", "");
        const info = d.link_instructions || {};
        renderBanner("info",
          '<div class="wl-banner-row">' +
            '<div>' +
              '<strong>Signed in as ' + esc(who) + ' — Aitherium Bearer token not linked in this browser session.</strong>' +
              '<div class="cp-muted" style="margin-top:4px">' + esc(info.summary || "Link via Aitherium SSO or run adk login to query live ACTA credit balances.") + '</div>' +
            '</div>' +
            '<div class="wl-banner-actions">' +
              '<a href="' + esc(info.web_sso_url || "/auth/aitherium/start?next=%2Fwallet") + '" class="cp-btn cp-btn-primary">Sign in with Aionyn</a>' +
              '<a href="/store" class="cp-btn">openAW Store</a>' +
              '<a href="https://aionyn.com/" target="_blank" rel="noopener noreferrer" class="cp-btn">Aionyn Vault (External) ↗</a>' +
            '</div>' +
          '</div>'
        );
        $("wlBalance").textContent = "—";
        $("wlUsd").textContent = "Link Aitherium or run adk wallet";
        $("wlPlan").textContent = d.auth_provider === "github_only" ? "GitHub Session" : "Session Only";
        const tb = $("ledgerBody");
        if (tb) tb.innerHTML = '<tr><td colspan="6" class="cp-muted" style="text-align:center;padding:24px">Live ledger rows appear once authenticated with an AitherIdentity Bearer token (<code>adk login &amp;&amp; adk wallet</code>) or externally on <a href="https://aionyn.com/" target="_blank" rel="noopener noreferrer">aionyn.com (External) ↗</a>.</td></tr>';
        renderSmartWallet(null, false);
        return;
      }

      hideBanner();
      const who = (d.user && d.user.login) ? ("@" + d.user.login) : "Linked";
      setStatusPill(who + " · " + String(d.plan || "free").toUpperCase(), "cp-pill-ok");

      $("wlBalance").textContent = fmtInt(d.balance) + " ACTA";
      $("wlUsd").textContent = fmtUsd(d.balance_usd) + " USD eq. (" + fmtInt(d.credits_per_usd) + " credits / $1)";
      $("wlPlan").textContent = String(d.plan || "free").toUpperCase();
      $("wlBought").textContent = fmtInt(d.bought);
      $("wlEarned").textContent = fmtInt(d.earned);
      $("wlGranted").textContent = fmtInt(d.granted);
      $("wlSpent").textContent = fmtInt(d.spent);

      if (d.pool && $("wlPoolWrap")) {
        $("wlPoolWrap").style.display = "block";
        $("wlPoolOrg").textContent = d.pool.org_id || "Org Pool";
        $("wlPoolBal").textContent = fmtInt(d.pool.balance) + " ACTA";
        $("wlPoolCap").textContent = d.pool.member_cap == null
          ? "No per-member monthly cap"
          : ("Spent " + fmtInt(d.pool.member_spent) + " / " + fmtInt(d.pool.member_cap) + " cap");
      }

      renderSmartWallet(d.smart_wallet || null, true);

      await loadLedger(false);
    } catch {
      setStatusPill("Offline", "");
      renderBanner("warn", "<strong>Unable to reach /api/wallet.</strong> Check your connection and try refreshing.");
    }
  }

  async function loadLedger(append) {
    const tb = $("ledgerBody");
    const moreBtn = $("ledgerMoreBtn");
    if (!tb) return;
    const qs = new URLSearchParams({ limit: "25" });
    if (append && ledgerNextCursor) qs.set("before", ledgerNextCursor);
    try {
      const r = await fetch("/api/wallet/ledger?" + qs.toString(), { credentials: "include", headers: { accept: "application/json" } });
      if (!r.ok) return;
      const d = await r.json().catch(() => null);
      if (!d || !d.linked) return;
      const events = Array.isArray(d.events) ? d.events : [];
      ledgerNextCursor = d.next || null;
      if (moreBtn) moreBtn.style.display = ledgerNextCursor ? "inline-flex" : "none";

      if (!events.length && !append) {
        tb.innerHTML = '<tr><td colspan="6" class="cp-muted" style="text-align:center;padding:24px">No ledger entries recorded yet.</td></tr>';
        return;
      }
      const rowsHtml = events.map((ev) => {
        const deltaNum = Number(ev.delta || 0);
        const deltaStr = (deltaNum > 0 ? "+" : "") + fmtInt(deltaNum);
        const deltaCls = deltaNum > 0 ? "cp-ok" : (deltaNum < 0 ? "wl-neg" : "cp-muted");
        const usdStr = ev.usd ? fmtUsd(ev.usd) : "—";
        const methodStr = ev.method ? esc(ev.method) : "—";
        return '<tr>' +
          '<td class="cp-mono">' + esc(ev.at || "—") + '</td>' +
          '<td class="cp-mono">' + esc(ev.type || "other") + '</td>' +
          '<td>' + bucketBadge(ev.bucket) + '</td>' +
          '<td class="cp-mono ' + deltaCls + '"><strong>' + esc(deltaStr) + '</strong></td>' +
          '<td class="cp-mono">' + esc(fmtInt(ev.balance_after)) + '</td>' +
          '<td class="cp-muted">' + methodStr + (ev.usd ? (' · ' + esc(usdStr)) : '') + '</td>' +
        '</tr>';
      }).join("");
      if (append) tb.insertAdjacentHTML("beforeend", rowsHtml);
      else tb.innerHTML = rowsHtml;
    } catch {
      // ignore transient ledger fetch errors
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const moreBtn = $("ledgerMoreBtn");
    if (moreBtn) moreBtn.addEventListener("click", () => loadLedger(true));

    const copyBtn = $("copyCliBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const pre = $("cliSnippet");
        if (!pre) return;
        try {
          await navigator.clipboard.writeText(pre.textContent || "");
          copyBtn.textContent = "Copied ✓";
          setTimeout(() => { copyBtn.textContent = "Copy CLI"; }, 1800);
        } catch {
          copyBtn.textContent = "Copy failed";
        }
      });
    }

    loadWallet();
  });
})();
`;

function renderWalletPageHtml(env, origin) {
  const gwOrigin = walletGatewayOrigin(env);
  const openawOrigin = String((env && env.APP_ORIGIN) || origin || "https://www.openaw.org").replace(/\/+$/, "");
  return `<!doctype html>
<html lang="en" data-theme="aither">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Aitherium Wallet &amp; Credits · openAW</title>
  <meta name="description" content="Inspect your Aitherium ACTA credit balance, bought/earned/granted/spent breakdown, live ledger history, openAW Store top-ups, x402 Base USDC settlement, and adk wallet CLI.">
  <meta property="og:site_name" content="openAW × Aitherium">
  <meta property="og:title" content="Aitherium Wallet &amp; Credits — openAW">
  <meta property="og:description" content="ACTA credit balance, transparent ledger breakdown, openAW Store top-ups, and autonomous x402 USDC rails.">
  <meta property="og:image" content="${escapeHtml(openawOrigin)}/og.png">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/copilot.css?v=20261212a">
  <link rel="stylesheet" href="/openaw-themes.css?v=20261227p">
  <script defer src="/openaw-themes.js?v=20261227p"></script>
  <script defer src="/api/wallet/client.js"></script>
  <style>
    .wl-banner{padding:16px 18px;border-radius:8px;border:1px solid var(--border,#202532);background:var(--surface,#0C0E13);margin-bottom:20px}
    .wl-banner-info{border-color:#274469;background:rgba(12,24,41,.75)}
    .wl-banner-warn{border-color:rgba(240,180,76,.45);background:rgba(240,180,76,.08)}
    .wl-banner-row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
    .wl-banner-actions{display:flex;gap:8px;flex-wrap:wrap}
    .wl-kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:16px}
    .wl-kpi{background:var(--surface,#0C0E13);border:1px solid var(--border,#202532);border-radius:8px;padding:16px}
    .wl-kpi-label{display:block;font-family:var(--mono);font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted,#939DB3)}
    .wl-kpi-val{display:block;margin-top:6px;font-family:var(--mono);font-size:22px;font-weight:700;color:var(--text,#E6EAF2)}
    .wl-kpi-sub{display:block;margin-top:4px;font-size:12px;color:var(--muted,#939DB3)}
    .wl-cards-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px}
    .wl-pill{display:inline-flex;align-items:center;padding:2px 8px;border-radius:4px;font-family:var(--mono);font-size:11px;border:1px solid var(--border,#202532)}
    .wl-pill-ok{color:#38D39F;border-color:#1F513F;background:#0B1F18}
    .wl-pill-accent{color:#5FA8FF;border-color:#274469;background:#0C1829}
    .wl-pill-warn{color:#F0B44C;border-color:rgba(240,180,76,.35);background:rgba(240,180,76,.08)}
    .wl-pill-bad{color:#F26D6D;border-color:rgba(242,109,109,.35);background:rgba(242,109,109,.08)}
    .wl-pill-muted{color:#939DB3;background:rgba(255,255,255,.03)}
    .wl-neg{color:#F26D6D}
    .wl-pre{margin:0;padding:16px 18px;font-family:var(--mono);font-size:12.5px;line-height:1.6;overflow-x:auto;color:#E6EAF2;background:#07080B}
    .wl-card-body{padding:16px 18px;display:grid;gap:10px}
    .wl-card-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}
    .wl-pool-card{margin-top:14px;padding:14px 16px;border-radius:8px;border:1px solid #274469;background:#0C1829;display:none}
    .wl-table-foot{display:flex;justify-content:center;padding:12px 0 0}
    .wl-sw-empty{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:18px 20px;border-radius:8px;border:1px solid var(--border,#202532);background:var(--surface,#0C0E13)}
    .wl-sw-top{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(240px,1fr);gap:14px;align-items:stretch}
    @media (max-width:780px){.wl-sw-top{grid-template-columns:1fr}}
    .wl-sw-vault{background:var(--surface,#0C0E13);border:1px solid var(--border,#202532);border-radius:8px;padding:16px 18px;display:grid;gap:10px}
    .wl-sw-label-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .wl-sw-addr-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .wl-sw-addr{flex:1;min-width:200px;padding:8px 10px;border-radius:6px;background:#07080B;border:1px solid var(--border,#202532);font-family:var(--mono);font-size:12.5px;word-break:break-all;color:#38D39F}
    .wl-sw-details{font-size:12px}
    .wl-sw-details summary{cursor:pointer}
    .wl-sw-stats{display:grid;gap:10px;align-content:space-between}
  </style>
</head>
<body>
  <header class="cp-topbar">
    <div class="cp-brand">
      <a href="/" class="cp-home-link">← openAW</a>
      <span class="cp-sep">/</span>
      <span class="cp-title">Wallet &amp; Credits</span>
      <span class="cp-badge">ACTA · x402 USDC</span>
      <div class="cp-cross-links">
        <a href="#overview" class="cp-cross cp-cross-accent">Balance</a>
        <a href="#smart-wallet" class="cp-cross">Passkey Wallet</a>
        <a href="#ledger" class="cp-cross">Ledger</a>
        <a href="#topup" class="cp-cross">Top Up</a>
        <a href="#cli" class="cp-cross">CLI &amp; MCP</a>
        <a href="/store" class="cp-cross">openAW Store</a>
        <a href="/pro" class="cp-cross">openAW Pro</a>
        <a href="https://aionyn.com/" class="cp-cross" target="_blank" rel="noopener noreferrer">Aionyn Vault (External) ↗</a>
      </div>
    </div>
    <nav class="cp-actions" aria-label="Wallet actions">
      <span id="walletAuthPill" class="cp-pill">Sign in to see your balance</span>
      <a id="shopTopupLink" href="/store" class="cp-btn cp-btn-primary">Store &amp; Credits</a>
    </nav>
  </header>

  <main class="cp-shell">
    <section class="cp-hero" id="overview">
      <div class="cp-hero-copy">
        <div class="cp-eyebrow">AITHERIUM WALLET × OPENAW · ACTA ACCOUNTING LEDGER · ZERO TOKEN CUSTODY</div>
        <h1>One sovereign credit wallet.<br><span class="cp-ok">Transparent down to every row.</span></h1>
        <p class="cp-lead">
          Track your <strong>ACTA credit balance</strong>, lifetime bought, community-earned, granted, and spent totals,
          plus live ledger history across <strong>openAW</strong>, <strong>AitherRouter</strong>, <strong>openAW Store</strong>,
          and autonomous <strong>x402 Base USDC</strong> rails. openAW never stores upstream wallet keys or tokens in D1.
        </p>
        <div class="cp-hero-ctas">
          <a href="/pro" class="cp-btn cp-btn-primary">openAW Pro &amp; Credits</a>
          <a href="/store" class="cp-btn">openAW Store</a>
          <a href="#ledger" class="cp-btn">Recent Ledger</a>
          <a href="#cli" class="cp-btn">adk wallet CLI</a>
          <a href="/api/wallet" class="cp-btn">JSON API</a>
        </div>
      </div>

      <aside class="cp-hero-metrics" aria-label="Current wallet summary">
        <div class="cp-metric">
          <span class="cp-metric-label">Current Balance</span>
          <strong id="wlBalance" class="cp-ok">—</strong>
          <span id="wlUsd" class="cp-metric-sub">1,000 credits = $1.00 USD</span>
        </div>
        <div class="cp-metric">
          <span class="cp-metric-label">Active Plan</span>
          <strong id="wlPlan" class="cp-accent">—</strong>
          <span class="cp-metric-sub">Shared across Aitherium &amp; openAW</span>
        </div>
        <div class="cp-metric">
          <span class="cp-metric-label">x402 Autonomous Rail</span>
          <strong class="cp-ok">USDC · Base</strong>
          <span class="cp-metric-sub">Instant machine-to-machine top-up</span>
        </div>
        <div class="cp-metric">
          <span class="cp-metric-label">Gateway Origin</span>
          <strong class="cp-mono" style="font-size:13px">${escapeHtml(gwOrigin.replace(/^https?:\/\//, ""))}</strong>
          <span class="cp-metric-sub">Backed by ACTA immutable ledger</span>
        </div>
      </aside>
    </section>

    <div id="walletStateBanner" class="wl-banner wl-banner-info" style="display:none" role="status"></div>

    <div id="wlPoolWrap" class="wl-pool-card">
      <div class="wl-banner-row">
        <div>
          <span class="wl-kpi-label">Organization Inference Pool</span>
          <strong id="wlPoolOrg" class="cp-mono">Org Pool</strong>
          <span class="cp-muted" style="margin-left:10px" id="wlPoolCap"></span>
        </div>
        <strong id="wlPoolBal" class="cp-mono cp-ok">0 ACTA</strong>
      </div>
    </div>

    <section class="cp-section" id="breakdown">
      <div class="cp-section-head">
        <div>
          <h2>Lifetime Credit Breakdown</h2>
          <p class="cp-muted">Reconciled directly from your ACTA accounting ledger buckets.</p>
        </div>
        <span class="cp-pill cp-pill-ok">1,000 ACTA = $1.00</span>
      </div>
      <div class="wl-kpi-grid">
        <div class="wl-kpi">
          <span class="wl-kpi-label">Bought</span>
          <strong id="wlBought" class="wl-kpi-val cp-ok">—</strong>
          <span class="wl-kpi-sub">AitherShop card &amp; x402 USDC top-ups</span>
        </div>
        <div class="wl-kpi">
          <span class="wl-kpi-label">Earned</span>
          <strong id="wlEarned" class="wl-kpi-val cp-accent">—</strong>
          <span class="wl-kpi-sub">Node contributions, Elysium &amp; rewards</span>
        </div>
        <div class="wl-kpi">
          <span class="wl-kpi-label">Granted</span>
          <strong id="wlGranted" class="wl-kpi-val" style="color:var(--warn,#F0B44C)">—</strong>
          <span class="wl-kpi-sub">Plan allotments &amp; platform credits</span>
        </div>
        <div class="wl-kpi">
          <span class="wl-kpi-label">Spent</span>
          <strong id="wlSpent" class="wl-kpi-val">—</strong>
          <span class="wl-kpi-sub">Cloud inference, packs &amp; tool usage</span>
        </div>
      </div>
    </section>

    <section class="cp-section" id="smart-wallet">
      <div class="cp-section-head">
        <div>
          <h2>Passkey Smart Wallet &amp; Agent Session Keys</h2>
          <p class="cp-muted">Read-only mirror of your LazorKit v1 Solana Vault PDA and scoped Agent Session Keys. WebAuthn passkeys stay strictly anchored on Aionyn.</p>
        </div>
        <span id="smartWalletClusterBadge" class="cp-pill">LazorKit v1 · Read-Only</span>
      </div>
      <div id="smartWalletBody">
        <div class="wl-sw-empty">
          <div>
            <strong>Passkey Smart Wallet &amp; Agent Session Keys live on Aionyn.</strong>
            <div class="cp-muted" style="margin-top:4px">Create your hardware-backed Vault PDA and manage scoped USDC agent session caps directly on Aionyn.</div>
          </div>
          <a href="https://aionyn.com/" target="_blank" rel="noopener noreferrer" class="cp-btn">Manage Passkey Wallet on Aionyn (External) ↗</a>
        </div>
      </div>
    </section>

    <section class="cp-section" id="ledger">
      <div class="cp-section-head">
        <div>
          <h2>Recent Accounting Ledger</h2>
          <p class="cp-muted">Newest-first credit movements proxied from <code>/api/wallet/ledger</code>.</p>
        </div>
      </div>
      <div class="cp-table-wrap">
        <table class="cp-table">
          <thead>
            <tr>
              <th>Timestamp (UTC)</th>
              <th>Event</th>
              <th>Bucket</th>
              <th>Delta</th>
              <th>Balance After</th>
              <th>Method / USD</th>
            </tr>
          </thead>
          <tbody id="ledgerBody">
            <tr><td colspan="6" class="cp-muted" style="text-align:center;padding:24px">Sign in to see your balance and ledger history.</td></tr>
          </tbody>
        </table>
      </div>
      <div class="wl-table-foot">
        <button id="ledgerMoreBtn" type="button" class="cp-btn" style="display:none">Load older entries</button>
      </div>
    </section>

    <section class="cp-section" id="topup">
      <div class="cp-section-head">
        <div>
          <h2>Top Up Credits &amp; Payment Rails</h2>
          <p class="cp-muted">Fund cloud inference or paid agent packs via card checkout or autonomous USDC settlement — local AitherZeal inference stays $0.</p>
        </div>
      </div>
      <div class="wl-cards-2">
        <div class="cp-code-card">
          <div class="cp-code-head">
            <span class="cp-mono cp-ok">OPENAW STORE &amp; PRO</span>
            <span class="cp-mono">Card · Instant Credit</span>
          </div>
          <div class="wl-card-body">
            <p class="cp-muted" style="margin:0">Upgrade to openAW Pro or install workspace apps directly in the openAW Store. Credits settle into your Aitherium Wallet immediately and never require storing keys on openAW.</p>
            <div class="wl-card-actions">
              <a href="/store" class="cp-btn cp-btn-primary">Browse openAW Store</a>
              <a href="/pro" class="cp-btn">openAW Pro ($20/mo)</a>
              <a href="https://aionyn.com/" target="_blank" rel="noopener noreferrer" class="cp-btn">Aionyn Vault (External) ↗</a>
            </div>
          </div>
        </div>

        <div class="cp-code-card">
          <div class="cp-code-head">
            <span class="cp-mono cp-accent">X402 AUTONOMOUS USDC</span>
            <span class="cp-mono">Base · HTTP 402</span>
          </div>
          <div class="wl-card-body">
            <p class="cp-muted" style="margin:0">Agents and headless workers can request a live quote and settle USDC on Base directly against the Aitherium Gateway with zero human checkout clicks.</p>
            <div class="cp-mono" style="font-size:11.5px;color:#939DB3;word-break:break-all">
              Quote: ${escapeHtml(gwOrigin)}/v1/billing/x402/quote<br>
              Top-up: ${escapeHtml(gwOrigin)}/v1/billing/x402/topup
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="cp-section" id="cli">
      <div class="cp-section-head">
        <div>
          <h2>CLI &amp; MCP Tool Access</h2>
          <p class="cp-muted">Check balances from your terminal with <code>adk wallet</code> or from any MCP client via <code>openaw_wallet_status</code>.</p>
        </div>
        <button id="copyCliBtn" type="button" class="cp-btn">Copy CLI</button>
      </div>
      <div class="wl-cards-2">
        <div class="cp-code-card">
          <div class="cp-code-head">
            <span class="cp-mono cp-ok">ADK WALLET CLI</span>
            <span class="cp-mono">AitherIdentity Device Flow</span>
          </div>
          <pre id="cliSnippet" class="wl-pre"># 1. Sign in with AitherIdentity (stores token in ~/.aither/auth.json)
adk login

# 2. Show live ACTA balance, breakdown &amp; org pool
adk wallet

# 3. Inspect recent ledger entries
adk wallet ledger --limit 20</pre>
        </div>

        <div class="cp-code-card">
          <div class="cp-code-head">
            <span class="cp-mono cp-accent">OPENAW MCP TOOL</span>
            <span class="cp-mono">POST ${escapeHtml(openawOrigin)}/mcp</span>
          </div>
          <pre class="wl-pre">{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "openaw_wallet_status",
    "arguments": {
      "include_ledger": true,
      "ledger_limit": 10
    }
  }
}</pre>
        </div>
      </div>
    </section>
  </main>
</body>
</html>`;
}

export function handleWalletPage(req, env, url) {
  const html = renderWalletPageHtml(env, url && url.origin);
  return new Response(req.method === "HEAD" ? null : html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

export async function handleWalletRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, sessionUser, tokenUser } = deps;
  const p = url.pathname.replace(/\/+$/, "") || "/";
  const m = req.method.toUpperCase();

  if (p === "/api/wallet/client.js" && (m === "GET" || m === "HEAD")) {
    return new Response(m === "HEAD" ? null : WALLET_CLIENT_JS, {
      status: 200,
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "public, max-age=300"
      }
    });
  }

  if (p !== "/api/wallet" && p !== "/api/wallet/ledger") return null;
  if (m !== "GET" && m !== "HEAD") {
    return errorResponse(405, "method_not_allowed", "Use GET");
  }

  let user = await sessionUser(req, env);
  if (!user) user = await tokenUser(req, env);
  if (!user || user.banned_at) {
    return errorResponse(401, "unauthorized", "Sign in to openAW or send an Aitherium Bearer token to access your wallet.");
  }

  const bearerToken = extractAitheriumBearer(req);

  if (p === "/api/wallet") {
    const out = await fetchWalletSummary({ env, user, bearerToken });
    if (!out.ok) {
      return errorResponse(out.status || 502, out.error || "wallet_gateway_error", out.message || "Wallet gateway unavailable.");
    }
    return json(out.data, 200);
  }

  if (p === "/api/wallet/ledger") {
    const limit = url.searchParams.get("limit") || "25";
    const before = url.searchParams.get("before") || "";
    const out = await fetchWalletLedger({ env, user, bearerToken, limit, before });
    if (!out.ok) {
      return errorResponse(out.status || 502, out.error || "wallet_gateway_error", out.message || "Wallet ledger unavailable.");
    }
    return json(out.data, 200);
  }

  return null;
}

export const WALLET_MCP_TOOLS = [
  {
    name: "openaw_wallet_status",
    title: "Aitherium Wallet Status",
    description: "Fetch the authenticated caller's Aitherium ACTA credit balance, plan, bought/earned/granted/spent breakdown, org pool, top-up links, and optional recent ledger rows.",
    inputSchema: {
      type: "object",
      properties: {
        include_ledger: {
          type: "boolean",
          description: "If true, also include recent ledger entries from /v1/wallet/ledger."
        },
        ledger_limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          description: "Number of recent ledger rows to include when include_ledger is true (default 10)."
        }
      },
      additionalProperties: false
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  }
];

export async function handleWalletMcpTool(name, args, ctxDeps) {
  if (name !== "openaw_wallet_status") return null;
  const { env, user, bearerToken, ToolError } = ctxDeps || {};
  if (!user || !user.id) throw new ToolError("Authentication required");

  const summary = await fetchWalletSummary({ env, user, bearerToken: bearerToken || null });
  if (!summary.ok) {
    throw new ToolError(summary.message || "Wallet gateway unavailable");
  }

  const out = { ...summary.data };
  if (args && args.include_ledger === true) {
    const rawLimit = Number(args.ledger_limit || 10) || 10;
    const limit = Math.max(1, Math.min(100, Math.floor(rawLimit)));
    const ledger = await fetchWalletLedger({ env, user, bearerToken: bearerToken || null, limit });
    if (ledger.ok && ledger.data) {
      out.ledger = Array.isArray(ledger.data.events) ? ledger.data.events : [];
      out.ledger_next = ledger.data.next || null;
    } else {
      out.ledger = [];
      out.ledger_next = null;
      out.ledger_error = ledger.error || "wallet_ledger_unavailable";
    }
  }
  return out;
}

export const WALLET_OPENAPI_PATHS = {
  "/api/wallet": {
    get: {
      summary: "Get the signed-in caller's Aitherium ACTA credit wallet balance, lifetime breakdown, org pool, and top-up links (401 unauthenticated; linked:false when session lacks an Aitherium Bearer token)"
    }
  },
  "/api/wallet/ledger": {
    get: {
      summary: "List the signed-in caller's Aitherium Wallet ledger entries with cursor pagination (?limit=&before=)"
    }
  }
};
