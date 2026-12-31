// src/app-store.js — openAW Unified App Store (Phases 1–5)
// One store. One button ("Get this app"). One Workspace.
// D1 tables: app_orders, app_entitlements, app_installs, app_access_grants, app_store_webhook_events,
//            app_access_audit_log, app_purchase_requests, store_seller_submissions, store_payout_ledger.
// Server-side ownership verification on every launch, idempotent Stripe webhook fulfillment,
// least-privilege per-file & per-agent access enforcement + audit log, ask-before-spending guard,
// and third-party seller marketplace with review queue & 80/20 Stripe Connect payout ledger.

const appStoreTablesReady = new WeakSet();

export function resetAppStoreTablesCacheForTest() {
  // WeakSet cannot be cleared globally; tests using fresh DB objects automatically initialize,
  // and this helper stays exported for symmetry with studio-commerce.
}

export const STORE_DATA_SCOPES = Object.freeze([
  Object.freeze({
    id: "web_public",
    label: "The web",
    description: "Read public web pages",
    default_mode: "read",
  }),
  Object.freeze({
    id: "workspace_notes",
    label: "Workspace notes & docs",
    description: "Read or edit notes and files you pick in this Workspace",
    default_mode: "read",
  }),
  Object.freeze({
    id: "workspace_files",
    label: "Uploaded files & receipts",
    description: "Read documents, spreadsheets, and receipts you pick",
    default_mode: "read",
  }),
  Object.freeze({
    id: "workspace_profile",
    label: "Workspace profile & contacts",
    description: "Read your saved Workspace profile and business info",
    default_mode: "read",
  }),
]);

export const STORE_AGENTS = Object.freeze([
  Object.freeze({ id: "lyra", name: "Lyra", role: "Research agent" }),
  Object.freeze({ id: "lyrawiki", name: "LyraWiki", role: "Living wiki & knowledge agent" }),
  Object.freeze({ id: "aither", name: "Aither", role: "Prime orchestrator" }),
  Object.freeze({ id: "atlas", name: "Atlas", role: "Operations agent" }),
  Object.freeze({ id: "demiurge", name: "Demiurge", role: "Code architect" }),
  Object.freeze({ id: "plutus", name: "Plutus", role: "Finance agent" }),
  Object.freeze({ id: "vesta", name: "Vesta", role: "Grants & compliance agent" }),
]);

const VALID_DATA_SCOPE_IDS = new Set(STORE_DATA_SCOPES.map((s) => s.id));
const VALID_AGENT_IDS = new Set(STORE_AGENTS.map((a) => a.id));
const VALID_GRANT_MODES = new Set(["read", "write"]);
const VALID_AUTHZ_ACTIONS = new Set(["read", "write", "execute"]);
const DEFAULT_STORE_ADMIN_LOGINS = new Set(["david", "wizzense", "jason"]);
const RESERVED_SELLER_SLUGS = new Set([
  "apps", "store", "mine", "sell", "sellers", "admin", "api", "auth",
  "checkout", "install", "installs", "orders", "webhooks", "workspaces",
  "purchase-requests", "payouts", "submissions",
]);

export function computeStoreRevShare(grossCents, sellerPct = 80) {
  const gross = Math.max(0, Math.round(Number(grossCents) || 0));
  const pct = Math.min(100, Math.max(0, Math.round(Number(sellerPct) || 80)));
  const seller_cents = Math.round((gross * pct) / 100);
  const platform_cents = gross - seller_cents;
  return { gross_cents: gross, seller_cents, platform_cents };
}

function isValidCustomDataScope(scope) {
  const s = String(scope || "").trim();
  if (!s || s.length > 190 || s.includes("..")) return false;
  return /^(file|folder|dataset):[a-zA-Z0-9._/@ -]{1,180}$/.test(s);
}

function isStoreAdmin(user, env, deps) {
  if (!user || user.banned_at) return false;
  if (deps && typeof deps.isSiteAdmin === "function") {
    return Boolean(deps.isSiteAdmin(user, env));
  }
  const login = String(user.login || "").trim().toLowerCase();
  if (!login) return false;
  const extra = env && env.SITE_ADMIN_LOGINS
    ? String(env.SITE_ADMIN_LOGINS).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    : [];
  return DEFAULT_STORE_ADMIN_LOGINS.has(login) || extra.includes(login);
}

function detectAgentInitiated(req, body, user) {
  const hdrAgent = String(req.headers.get("x-agent-id") || "").trim().toLowerCase();
  if (hdrAgent) return { isAgent: true, agentId: hdrAgent, via: "header_x_agent_id" };
  if (body && body.initiated_by_agent === true) {
    return {
      isAgent: true,
      agentId: String(body.agent_id || "agent").trim().toLowerCase() || "agent",
      via: "body_initiated_by_agent",
    };
  }
  const hdrToken = String(req.headers.get("x-agent-token") || "").trim();
  const authHeader = String(req.headers.get("authorization") || "").trim();
  const scopes = Array.isArray(user && user.scopes) ? user.scopes.map((s) => String(s).toLowerCase()) : [];
  if ((user && user.is_agent) || scopes.includes("agent") || hdrToken || /^Bearer\s+oaw_agt_/i.test(authHeader)) {
    return {
      isAgent: true,
      agentId: String((user && user.agent_id) || (body && body.agent_id) || "agent_token").trim().toLowerCase(),
      via: "agent_token",
    };
  }
  return { isAgent: false, agentId: "", via: "" };
}

function formatPriceLabel(priceCents, billingInterval) {
  const cents = Math.max(0, Math.round(Number(priceCents) || 0));
  if (cents === 0 || billingInterval === "free") return "Free";
  const dollars = cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
  return billingInterval === "monthly" ? `$${dollars}/mo` : `$${dollars} once`;
}

function submissionRowToStoreApp(row) {
  if (!row) return null;
  const name = String(row.name || row.slug || "Community App").trim();
  const initials = name
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "AP";
  const priceCents = Math.max(0, Math.round(Number(row.price_cents) || 0));
  const billingMode = priceCents === 0 ? "free" : (row.billing_interval === "monthly" ? "monthly" : "one_time");
  const descLines = String(row.description || "")
    .split(/\r?\n+/)
    .map((s) => s.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);
  const does = descLines.length >= 1 ? descLines.slice(0, 5) : [String(row.tagline || name)];
  const rawPerms = parseJsonSafe(row.requested_permissions_json, []);
  const availableScopes = Array.isArray(rawPerms)
    ? rawPerms.filter((s) => VALID_DATA_SCOPE_IDS.has(s) || isValidCustomDataScope(s))
    : [];
  const finalScopes = availableScopes.length ? availableScopes : ["web_public", "workspace_notes", "workspace_files"];

  return {
    slug: row.slug,
    icon: initials,
    name,
    tagline: String(row.tagline || ""),
    description: String(row.description || ""),
    does,
    price_cents: priceCents,
    price_usd: Number((priceCents / 100).toFixed(2)),
    price_label: formatPriceLabel(priceCents, billingMode),
    billing_mode: billingMode,
    interval: billingMode === "monthly" ? "month" : billingMode,
    sku_id: `seller.${row.slug}`,
    shop_url: `https://shop.aitherium.com/store?app=${encodeURIComponent(row.slug)}`,
    launch_url: String(row.launch_url || `/store?view=use&app=${encodeURIComponent(row.slug)}`),
    category: String(row.category || "Community"),
    version: "1.0.0",
    available_scopes: finalScopes,
    recommended_agents: ["lyra", "aither", "atlas"],
    is_third_party: true,
    seller: {
      submission_id: row.id,
      seller_user_id: row.seller_user_id,
      seller_name: row.seller_name || "Third-party seller",
      stripe_connect_account_id: row.stripe_connect_account_id || "",
      rev_share_seller_pct: Number(row.rev_share_seller_pct ?? 80),
      rev_share_platform_pct: Number(row.rev_share_platform_pct ?? 20),
    },
  };
}

async function resolveStoreApp(env, one, slug) {
  const builtin = getStoreApp(slug);
  if (builtin) return builtin;
  if (!env || !env.DB || !one) return null;
  const s = String(slug || "").trim().toLowerCase();
  if (!s) return null;
  await ensureAppStoreTables(env);
  const row = await one(
    env,
    `SELECT * FROM store_seller_submissions WHERE slug = ? AND status = 'approved'`,
    s
  );
  return row ? submissionRowToStoreApp(row) : null;
}

async function listAllStoreApps(env, all) {
  const apps = STORE_APPS.filter((a) => Number(a.price_cents || 0) === 0).map((a) => ({
    ...a,
    tier: "completed_apps",
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    shop_url: a.launch_url || "/#c=__apps__",
  }));
  if (!env || !env.DB || !all) return apps;
  await ensureAppStoreTables(env);
  const rows = await all(
    env,
    `SELECT * FROM store_seller_submissions WHERE status = 'approved' AND COALESCE(price_cents, 0) = 0 ORDER BY created_at DESC`
  );
  for (const r of rows || []) {
    if (!STORE_APPS_BY_SLUG.has(r.slug) && Number(r.price_cents || 0) === 0) {
      apps.push({
        ...submissionRowToStoreApp(r),
        tier: "completed_apps",
        price_cents: 0,
        price_usd: 0,
        price_label: "Free",
        billing_mode: "free",
        interval: "free",
      });
    }
  }
  return apps;
}

// Curated 8-app openAW Store catalog — plain English, explicit price on every card,
// verified live shop.aitherium.com fallback URLs, and in-openAW Workspace launch targets.
export const STORE_APPS = Object.freeze([
  Object.freeze({
    slug: "deep-research-pro",
    icon: "DR",
    name: "Deep Research Pro",
    tagline: "Ask a question, get a report where every claim links to its source.",
    does: [
      "Searches the web and reads the actual pages",
      "Exports cited reports to Markdown, PDF, or Word",
      "Remembers past research in your Workspace so follow-ups are faster",
    ],
    price_cents: 2900,
    price_usd: 29,
    price_label: "$29/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "deepresearch_monthly",
    shop_url: "/store?app=deep-research-pro",
    launch_url: "/store?view=use&app=deep-research-pro",
    category: "Research",
    version: "1.4.0",
    available_scopes: ["web_public", "workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["lyra", "atlas"],
  }),
  Object.freeze({
    slug: "plutus",
    icon: "PL",
    name: "Plutus, CFO Agent",
    tagline: "An agent that watches the money side of your business.",
    does: [
      "Reads only the financial files and ledgers you choose",
      "Answers cash flow, margin, and budget questions in plain words",
      "Works right next to your other Workspace agents",
    ],
    price_cents: 2900,
    price_usd: 29,
    price_label: "$29/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "agent.plutus",
    shop_url: "/store?app=plutus",
    launch_url: "/plutus",
    category: "Finance",
    version: "1.2.0",
    available_scopes: ["workspace_files", "workspace_notes", "workspace_profile"],
    recommended_agents: ["plutus", "atlas"],
  }),
  Object.freeze({
    slug: "taxdesk",
    icon: "TX",
    name: "TaxDesk Toolpack",
    tagline: "1040 and Schedule C prep with files ready for your CPA.",
    does: [
      "Scans receipts and categorizes deductible expenses",
      "Reconciles W-2 and 1099-B broker lots accurately",
      "Exports a clean CPA-ready DOCX and XLSX package",
    ],
    price_cents: 19900,
    price_usd: 199,
    price_label: "$199 once",
    billing_mode: "one_time",
    interval: "one_time",
    sku_id: "toolpack.taxdesk",
    shop_url: "/store?app=taxdesk",
    launch_url: "/#app=taxdesk",
    category: "Finance",
    version: "1.1.0",
    available_scopes: ["workspace_files", "workspace_notes"],
    recommended_agents: ["plutus"],
  }),
  Object.freeze({
    slug: "commerce-starter",
    icon: "CS",
    name: "Commerce Starter",
    tagline: "An online storefront with Stripe payments and order management.",
    does: [
      "Lists up to 500 products or digital packs",
      "Takes Stripe payments directly with automated receipts",
      "Tracks orders, refunds, and entitlements inside your Workspace",
    ],
    price_cents: 3900,
    price_usd: 39,
    price_label: "$39/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "commerce_starter_monthly",
    shop_url: "/store?app=commerce-starter",
    launch_url: "/store?view=use&app=commerce-starter",
    category: "Commerce",
    version: "1.0.0",
    available_scopes: ["web_public", "workspace_files", "workspace_profile"],
    recommended_agents: ["atlas", "plutus"],
  }),
  Object.freeze({
    slug: "aither-pass",
    icon: "AP",
    name: "Aither Pass",
    tagline: "DeepSeek-V4 & Fusion builds plus your pick of 3 core apps.",
    does: [
      "Unlocks architect-tier models for your Workspace apps",
      "Includes monthly hosted AI, search, and research capacity",
      "Works across openAW, Copilot, and your local awdk CLI",
    ],
    price_cents: 2000,
    price_usd: 20,
    price_label: "$20/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "aither_pass_monthly",
    shop_url: "/store?app=aither-pass",
    launch_url: "/copilot",
    category: "Platform",
    version: "2.0.0",
    available_scopes: ["web_public", "workspace_notes", "workspace_files"],
    recommended_agents: ["demiurge", "lyra", "atlas"],
  }),
  Object.freeze({
    slug: "aitherone",
    icon: "A1",
    name: "AitherOne",
    tagline: "Docs, notebooks, and databases your agents can edit with you.",
    does: [
      "Shared Markdown documents and structured notebooks",
      "Simple databases for tasks, clients, and inventory",
      "Agents propose tracked edits and you approve every change",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "aithershell-free",
    shop_url: "/store?app=aitherone",
    launch_url: "/one",
    category: "Productivity",
    version: "1.3.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["lyra", "atlas", "demiurge"],
  }),
  Object.freeze({
    slug: "grantdesk",
    icon: "GD",
    name: "GrantDesk",
    tagline: "Finds grants for nonprofits and checks eligibility automatically.",
    does: [
      "Searches Grants.gov and the Federal Register",
      "Checks IRS 501(c)(3) status and 990-PF funder history",
      "Drafts compliant proposals with citation verification",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "aithershell-free",
    shop_url: "/store?app=grantdesk",
    launch_url: "/grants",
    category: "Nonprofit",
    version: "1.2.0",
    available_scopes: ["web_public", "workspace_notes", "workspace_files"],
    recommended_agents: ["vesta", "lyra"],
  }),
  Object.freeze({
    slug: "business-desk",
    icon: "BD",
    name: "Aither Workspace Desk",
    tagline: "Open-source AI staff and office tools running in your Workspace.",
    does: [
      "Runs free local AI models or connects your own API keys",
      "Brings docs, team tasks, and managed agent twins into one desk",
      "Imports existing projects without losing context",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "aithershell-free",
    shop_url: "/#c=__apps__",
    launch_url: "/#c=__os__",
    category: "Operations",
    version: "1.1.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["atlas", "demiurge"],
  }),
  Object.freeze({
    slug: "company-rooms",
    icon: "CR",
    name: "Company Rooms & Calendar",
    tagline: "Live team video meetings, Messenger invites, and Workspace Calendar sync.",
    does: [
      "Starts instant or scheduled video rooms inside your Workspace and Messenger",
      "Pings invited teammates in Messenger with one-click .ics calendar invites",
      "Seals meeting decisions and minutes directly into your Company Brain",
    ],
    price_cents: 1500,
    price_usd: 15,
    price_label: "$15/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "app.company_rooms",
    shop_url: "/store?app=company-rooms",
    launch_url: "/#c=__room__",
    category: "Collaboration",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_profile"],
    recommended_agents: ["aither", "atlas"],
  }),
  Object.freeze({
    slug: "xr-whiteboard",
    icon: "WB",
    name: "Screen Share & XR Whiteboard",
    tagline: "Stream your desktop onto a shared multiplayer whiteboard with awbeam.",
    does: [
      "Shares any browser window or native desktop into a live room whiteboard",
      "Pins spatial notes, code callouts, and Company Brain cards side-by-side",
      "Exports byte-verified meeting bundles with a complete tamper-evident audit trail",
    ],
    price_cents: 1200,
    price_usd: 12,
    price_label: "$12/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "app.xr_whiteboard",
    shop_url: "/store?app=xr-whiteboard",
    launch_url: "/#c=__room__",
    category: "Collaboration",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files"],
    recommended_agents: ["aither", "demiurge"],
  }),
  Object.freeze({
    slug: "virtual-stage",
    icon: "VS",
    name: "Virtual 3D Meeting Room",
    tagline: "3D avatar meeting stages where humans and AI Digital Twins collaborate live.",
    does: [
      "Brings teammates and mirrored AI Digital Twins together in one spatial room",
      "Controls access with members-only gates and single-use revocable guest passes",
      "Links room notes and outcomes back into your Workspace tasks and docs",
    ],
    price_cents: 2900,
    price_usd: 29,
    price_label: "$29/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "app.virtual_stage",
    shop_url: "/store?app=virtual-stage",
    launch_url: "/#c=__room__",
    category: "Collaboration",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_profile"],
    recommended_agents: ["aither", "lyra", "atlas"],
  }),
  Object.freeze({
    slug: "auto-ontology",
    icon: "AO",
    name: "Auto Ontology (Graph & Nexus)",
    tagline: "Automatically maps your Workspace docs, tasks, and apps into AitherNexus & AitherGraph.",
    does: [
      "Extracts entities, concepts, and schemas from your Workspace docs, threads, and tasks",
      "Populates AitherNexus memories and typed AitherGraph edges automatically in one click",
      "Grounds every connected coding agent and query in verified Company Brain ontology truth",
    ],
    price_cents: 1900,
    price_usd: 19,
    price_label: "$19/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "app.auto_ontology",
    shop_url: "/store?app=auto-ontology",
    launch_url: "/#c=__swarms__",
    category: "Intelligence",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["lyra", "aither", "demiurge"],
  }),
  Object.freeze({
    slug: "lyrawiki",
    icon: "LW",
    name: "LyraWiki (Living Knowledge & Wiki)",
    tagline: "Turns Workspace chats, docs, and citations into a living evidence-backed wiki.",
    does: [
      "Compiles threads, docs, and research dossiers into linked Workspace wiki articles",
      "Pins every claim to its source and flags stale or contradicted pages automatically",
      "Syncs verified wiki knowledge directly into AitherNexus and AitherGraph for every agent",
    ],
    price_cents: 1900,
    price_usd: 19,
    price_label: "$19/mo",
    billing_mode: "monthly",
    interval: "month",
    sku_id: "app.lyrawiki",
    shop_url: "/store?app=lyrawiki",
    launch_url: "/#c=__wiki__",
    category: "Research",
    version: "1.0.0",
    available_scopes: ["web_public", "workspace_notes", "workspace_files"],
    recommended_agents: ["lyrawiki", "lyra", "aither"],
  }),
  Object.freeze({
    slug: "mesh-beam",
    icon: "MB",
    name: "Mesh & Beam — AitherMesh, awbeam & awtunnel",
    tagline: "Multi-plane Sovereign Mesh, One-Way Trusts, granular per-device Headscale RBAC, awbeam 4K remote desktop & awtunnel forwards.",
    does: [
      "Manage Sovereign Mesh control planes, stateful One-Way Trusts, Split-Horizon DNS & 1-click customer kill-switches",
      "Enforce fail-closed per-device Headscale RBAC and mint expiring /mesh/join/<token> onboarding links",
      "Pair awbeam 4K remote desktop machines and zero-exposure awtunnel / AitherTunnel (a30.link) routes",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.mesh_beam",
    shop_url: "/store?app=mesh-beam",
    launch_url: "/#c=__mesh__",
    category: "Operations",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["atlas", "aither", "demiurge"],
  }),
  Object.freeze({
    slug: "aitherbrowser",
    icon: "AB",
    name: "AitherBrowser",
    tagline: "A sandboxed remote browser that runs on the sovereign AitherOS edge, so pages never touch your device.",
    does: [
      "Browse any public website in a Playwright sandbox on the os-edge and see live screenshots in your Living Desktop",
      "Blocks private networks, localhost, file: and javascript: URLs, and allows only safe actions (no script eval)",
      "Keeps bookmarks and sessions private to you, or shared with a Space you belong to",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aitherbrowser",
    shop_url: "/store?app=aitherbrowser",
    launch_url: "/#c=__browser__",
    category: "Productivity",
    version: "1.0.0",
    available_scopes: ["web_public", "workspace_notes"],
    recommended_agents: ["aither", "lyra", "atlas"],
  }),
  Object.freeze({
    slug: "aithernexus",
    icon: "NX",
    name: "AitherNexus — Sovereign Knowledge & RAG",
    tagline: "Multi-tenant semantic search, RAG grounding, and self-serve scoped API keys & MCP over your sovereign AitherNexus engine.",
    does: [
      "Ingest Markdown, notes, vault items, and docs into strictly tenant-isolated collections",
      "Ground AitherOS Online AI Chat with live cited RAG context (free)",
      "Mint and revoke scoped awnx_* API keys for Streamable HTTP MCP (/api/nexus/mcp) in Claude Code, Cursor, or agents",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aithernexus",
    shop_url: "/store?app=aithernexus",
    launch_url: "/#c=__nexus__",
    category: "Research",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files"],
    recommended_agents: ["lyra", "aither", "atlas"],
  }),
  Object.freeze({
    slug: "aithersense",
    icon: "SN",
    name: "AitherSense — Affect, Pain & Circuit Breakers",
    tagline: "Tenant-isolated agent affect/mood telemetry, structured pain signals, circuit breakers, and scoped awns_* API keys & MCP.",
    does: [
      "Track live affect/mood presets and render structured Sense prompt blocks for AitherChat & AitherAeon",
      "Emit and resolve structured pain signals plus automatic component circuit breakers (closed/open/half-open)",
      "Mint and revoke scoped awns_* API keys for Streamable HTTP MCP (/api/sense/mcp) with zero cross-tenant bleed",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aithersense",
    shop_url: "/store?app=aithersense",
    launch_url: "/#c=__sense__",
    category: "Intelligence",
    version: "1.0.0",
    available_scopes: ["workspace_notes"],
    recommended_agents: ["aither", "atlas"],
  }),
  Object.freeze({
    slug: "aitherchat",
    icon: "AC",
    name: "AitherChat — Sovereign AI Chat & OpenAI API",
    tagline: "Sovereign local-GPU chat with model switching, AitherNexus RAG citations, AitherSense grounding, SSE streaming, and awch_* OpenAI-compatible API keys.",
    does: [
      "Chat live on sovereign local GPUs (AitherZeal-35B) with per-thread Personal vs. Space isolation",
      "Toggle live AitherNexus RAG citations and AitherSense affect/pain context right from the chat bar",
      "Mint scoped awch_* API keys for drop-in OpenAI SDK compatibility (/api/chat/v1/chat/completions) and MCP",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aitherchat",
    shop_url: "/store?app=aitherchat",
    launch_url: "/#c=__chat__",
    category: "Intelligence",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files"],
    recommended_agents: ["aither", "lyra"],
  }),
  Object.freeze({
    slug: "aitheraeon",
    icon: "AE",
    name: "AitherAeon — Custom Agent Runtime & Council",
    tagline: "Build your own tenant personas, run steerable multi-agent council sessions, and automate routines over sovereign GPUs with awae_* API keys & MCP.",
    does: [
      "Create custom tenant personas (or start from Architect, Reviewer, and Researcher templates) with per-agent RAG & Sense toggles",
      "Run multi-agent council sessions with live mid-flight operator steering, pause/resume, and cited transcripts",
      "Define and execute autonomous routines/wills and expose your council runtime via scoped awae_* API keys & MCP (/api/aeon/mcp)",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aitheraeon",
    shop_url: "/store?app=aitheraeon",
    launch_url: "/#c=__aeon__",
    category: "Intelligence",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files"],
    recommended_agents: ["aither", "atlas"],
  }),
  Object.freeze({
    slug: "awsh",
    icon: "SH",
    name: "awsh Terminals",
    tagline: "Multi-tab terminal & coding harness multiplexer across your AitherMesh & awtunnel devices.",
    does: [
      "Connects bash, aither, awdk, Claude, Codex, and Gemini harnesses strictly to authorized Mesh devices",
      "Routes privately over awtunnel WireGuard forwards and scoped AitherTunnel (a30.link / a30.run) lanes",
      "Enforces Space Tabs & RBAC plus per-device Mesh grant permissions (read-only vs interactive)",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.awsh_terminals",
    shop_url: "/store?app=awsh",
    launch_url: "/#c=__terminals__",
    category: "Developer",
    version: "1.0.0",
    available_scopes: ["workspace_files", "workspace_profile"],
    recommended_agents: ["demiurge", "aither", "atlas"],
  }),
  Object.freeze({
    slug: "aitheros-online",
    icon: "OS",
    name: "AitherOS Online (Living Desktop)",
    tagline: "Transform seamlessly between your Company Workspace and your Personal Workstation in an aitherium.com/os-style desktop.",
    does: [
      "Flip in one click between Company Space (Repos, Tunnels, Team) and Personal Workstation (Your Mesh & awbeam)",
      "Run native windowed awsh Terminals, awbeam 4K Desktop, awtunnel routes, and Mesh RBAC side-by-side",
      "Zero context bleed between company projects and personal hardware, with instant pop-out to aitherium.com/os",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aitheros_online",
    shop_url: "/store?app=aitheros-online",
    launch_url: "/#c=__os__",
    category: "Operations",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["aither", "demiurge", "atlas"],
  }),
  Object.freeze({
    slug: "aither-strata",
    icon: "ST",
    name: "AitherStrata (Files, Vault & Lockbox)",
    tagline: "Sovereign file ledger, encrypted Lockbox secrets, AitherOne notebooks, and per-file agent access toggles.",
    does: [
      "Unified Strata Files ledger across every Workspace with per-file Agent Access toggles",
      "Encrypted My Lockbox secret & scoped PAT management (zero plaintext leaks)",
      "AitherOne docs, notebooks, Share Vault links, and live Agent Brain sync inside AitherOS Online",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aither_strata",
    shop_url: "/store?app=aither-strata",
    launch_url: "/#c=__os__&osapp=strata",
    category: "Storage",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["aither", "lyra", "atlas"],
  }),
  Object.freeze({
    slug: "aither-studio",
    icon: "AS",
    name: "AitherStudio (studio.aitherium.com)",
    tagline: "Full interactive creative, app-building, and developer studio — live media, apps, MCP endpoints, and local awsh.",
    does: [
      "Embedded live Aitherium Studio workspace scoped directly to your openAW Space",
      "Build standalone apps, media productions, and agent workflows in your browser",
      "One-click Streamable HTTP MCP config, scoped PAT keys, and local PC awsh pairing",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aither_studio",
    shop_url: "/store?app=aither-studio",
    launch_url: "/#c=__os__&osapp=studio",
    category: "Developer",
    version: "1.0.0",
    available_scopes: ["web_public", "workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["demiurge", "aither", "atlas"],
  }),
  Object.freeze({
    slug: "aither-mail",
    icon: "ML",
    name: "AitherMail (Workspace & Sovereign Mail)",
    tagline: "Shared Workspace mailboxes (<slug>@openaw.org), fail-closed awdecide agent triage, and sovereign personal Proton Bridge sync.",
    does: [
      "Shared Workspace inbox (<slug>@openaw.org or custom domain) via Cloudflare Email Routing & Space RBAC",
      "Fail-closed awdecide human approval gate before any agent-drafted reply can send externally",
      "1-click email to Workspace Task or Swarm Gist plus zero-cloud-storage personal AitherMail Bridge (:8205)",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aither_mail",
    shop_url: "/store?app=aither-mail",
    launch_url: "/#c=__os__&osapp=mail",
    category: "Collaboration",
    version: "1.0.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["aither", "atlas", "plutus"],
  }),
  Object.freeze({
    slug: "zeroauthy",
    icon: "ZA",
    name: "ZeroAuthy IdP (OccupySaaS)",
    tagline: "Apache-2.0 clean-room Auth0 drop-in replacement — OpenID Certified OP, MFA, passkeys, SAML, SCIM & Space RBAC sync.",
    does: [
      "1:1 Auth0 SDK & Management API compatibility with zero per-seat tax (occupysaas/zeroauthy v1.0.0 Stable)",
      "Bind directly to any openAW Workspace via /integrations/zeroauthy for group-to-role Space RBAC sync",
      "Self-hostable in one container or connect to live AitherOS ZeroAuthy IdP (zeroauthy.aitherium.com)",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_zeroauthy",
    shop_url: "/store?app=zeroauthy",
    launch_url: "https://zeroauthy.aitherium.com/admin/",
    category: "OccupySaaS",
    version: "1.0.0",
    available_scopes: ["workspace_profile"],
    recommended_agents: ["aither", "atlas", "demiurge"],
  }),
  Object.freeze({
    slug: "salescompel",
    icon: "SC",
    name: "SalesCompel CRM (OccupySaaS)",
    tagline: "Apache-2.0 clean-room Salesforce CRM drop-in replacement — leads, accounts, deals, SOQL, Bulk 2.0 & openAW GTM sync.",
    does: [
      "1:1 Salesforce REST/SOQL/OAuth compatibility with JSforce & simple-salesforce (occupysaas/salescompel v0.1.1 Beta)",
      "Native openAW Workspace CRM deals & HMAC webhook bridge (/integrations/salescompel & /crm/deals)",
      "Connect to live SalesCompel CRM (crm.aitherium.com) or your own self-hosted PostgreSQL instance",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_salescompel",
    shop_url: "/store?app=salescompel",
    launch_url: "https://crm.aitherium.com/",
    category: "OccupySaaS",
    version: "0.1.1",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["aither", "plutus", "atlas"],
  }),
  Object.freeze({
    slug: "gidora",
    icon: "GD",
    name: "Gidora Issue Tracker (OccupySaaS)",
    tagline: "Apache-2.0 clean-room Jira Cloud REST API drop-in replacement — projects, issues, boards, sprints, JQL & OIDC SSO.",
    does: [
      "Clean-room Jira Cloud REST API compatibility tested with unmodified jira-cli (occupysaas/gidora v0.2.0-rc.1)",
      "Native openAW Workspace issue tracking & Gidora webhook sync (/gidora/issues & /integrations/gidora)",
      "Single sign-on with ZeroAuthy OIDC and zero per-seat licensing for any team or OSS project",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_gidora",
    shop_url: "/store?app=gidora",
    launch_url: "/#c=__tasks__",
    category: "OccupySaaS",
    version: "0.2.0-rc.1",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["demiurge", "aither", "atlas"],
  }),
  Object.freeze({
    slug: "servidora",
    icon: "SV",
    name: "Servidora ITSM (OccupySaaS)",
    tagline: "Apache-2.0 clean-room ServiceNow-compatible ITSM, Help Desk, Service Catalog, SLAs, W1 Flows, Self-Service Portal & Aither AI triage.",
    does: [
      "Full ITIL incidents, problems, service catalog requests, SLAs, declarative flows & /api/now/table/* compatibility",
      "Run sovereign D1 workspace mode out of the box or bridge cleanly to your live self-hosted Servidora instance",
      "Cross-link SalesCompel CRM deals to onboarding incidents, escalate bugs to Gidora, and auto-match Sophidora KB articles",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_servidora",
    shop_url: "/store?app=servidora",
    launch_url: "/#c=__servidora__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["atlas", "aither", "demiurge"],
  }),
  Object.freeze({
    slug: "sophidora",
    icon: "SP",
    name: "Sophidora Knowledge (OccupySaaS)",
    tagline: "Apache-2.0 clean-room Team Wiki & Knowledge Base with spaces, SHA-256 revision history, ranked full-text search, Servidora S6 linking & AI drafts.",
    does: [
      "Organize runbooks, SOPs, and known-error docs across KB spaces with immutable revision history and one-click restore",
      "Bidirectional Servidora S6 incident-to-KB linking plus one-click AI runbook drafts directly from live incidents",
      "Run sovereign D1 mode inside openAW or bridge directly to your live self-hosted Sophidora instance",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_sophidora",
    shop_url: "/store?app=sophidora",
    launch_url: "/#c=__sophidora__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["lyra", "lyrawiki", "aither"],
  }),
  Object.freeze({
    slug: "whisperwell",
    icon: "WW",
    name: "Whisperwell Chat (OccupySaaS)",
    tagline: "Apache-2.0 clean-room Zulip-compatible topic-threaded team chat with Hydra cross-app linkifiers & AitherRelay federation.",
    does: [
      "Organize engineering, ops, and business conversations into topic-threaded channels with Zulip REST API compatibility",
      "Auto-link Servidora incidents, Gidora issues, Sophidora articles, SalesCompel deals, and SereneHR tickets inline",
      "Run sovereign D1 mode inside openAW or bridge directly to your self-hosted Whisperwell / AitherRelay instance",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_whisperwell",
    shop_url: "/store?app=whisperwell",
    launch_url: "/#c=__whisperwell__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_profile"],
    recommended_agents: ["aither", "atlas", "hera"],
  }),
  Object.freeze({
    slug: "serenehr",
    icon: "SH",
    name: "SereneHR People (OccupySaaS)",
    tagline: "Apache-2.0 clean-room BambooHR-compatible employee directory, org chart, PTO approvals, Who's Out & onboarding checklists.",
    does: [
      "Manage your employee directory, org hierarchy, PTO balances, and lead-approved time-off requests in one sovereign desk",
      "Run onboarding and offboarding checklists linked directly to SignXLine offer letters and Servidora IT provisioning tickets",
      "Operate in sovereign D1 workspace mode or proxy securely to your self-hosted SereneHR instance",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_serenehr",
    shop_url: "/store?app=serenehr",
    launch_url: "/#c=__serenehr__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["atlas", "aither", "plutus"],
  }),
  Object.freeze({
    slug: "hydra-ops",
    icon: "HA",
    name: "Ops Autopilot & Morning Brief",
    tagline: "One-inbox 60-second Morning Brief across every Occupy Hydra head with graduated T0/T1/T2 trust tiers and tamper-evident receipts.",
    does: [
      "Approve overnight T1 batches in one click while keeping high-risk T2 actions strictly fail-closed behind individual Decision Cards",
      "Track Earned Autonomy acceptance rates per playbook with hard non-downgradeable T2 safety floors on terminations and CVE patches",
      "Inspect SHA-256 tamper-evident receipts and trigger one-click rollback across CRM, HR, ITSM, Wiki, Chat, and Issues",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.hydra_ops_autopilot",
    shop_url: "/store?app=hydra-ops",
    launch_url: "/#c=__hydra_ops__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["aither", "atlas", "lyra", "demiurge"],
  }),
  Object.freeze({
    slug: "uprize-roles",
    icon: "UR",
    name: "UprizeOS Sovereign Roles",
    tagline: "Four deployable sovereign enterprise roles: AI Governance, Secure Networking, Secure Storage & Secure Secrets (Plane 2).",
    does: [
      "Enable and audit AI Governance, Secure Networking, Secure Storage, and Plane 2 Secure Secrets per Workspace",
      "Enforce strict Plane 2 secrets isolation and zero hardcoded credential validation before deployment",
      "Export hardened loopback-bound Podman Quadlet and systemd bundles ready for bare-metal or sovereign VPC hosts",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.uprizeos_sovereign_roles",
    shop_url: "/store?app=uprize-roles",
    launch_url: "/#c=__uprize_roles__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_profile"],
    recommended_agents: ["atlas", "aither", "demiurge"],
  }),
  Object.freeze({
    slug: "greetwell",
    icon: "GW",
    name: "Greetwell Support (OccupySaaS)",
    tagline: "Apache-2.0 clean-room Intercom-compatible customer support inbox, contacts, embeddable website widget & Help Center.",
    does: [
      "Manage live customer support conversations, internal agent notes, tags, and contact profiles in one sovereign inbox",
      "Publish a searchable Help Center and embeddable support widget with strict HTTPS origin allowlists",
      "Escalate customer conversations directly to Servidora incidents and Gidora engineering issues",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_greetwell",
    shop_url: "/store?app=greetwell",
    launch_url: "/#c=__greetwell__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_profile"],
    recommended_agents: ["aither", "hera", "atlas"],
  }),
  Object.freeze({
    slug: "datawell",
    icon: "DW",
    name: "Datawell Lakehouse (OccupySaaS)",
    tagline: "Apache-2.0 clean-room Databricks-compatible Unity Catalog, strictly read-only SQL sandbox, notebooks & scheduled jobs.",
    does: [
      "Browse Unity Catalog catalogs, schemas, managed tables, and lineage metadata inside your openAW workspace",
      "Run strictly read-only SELECT, SHOW, DESCRIBE, and EXPLAIN queries with full query history audit trails",
      "Organize collaborative SQL/Python notebooks and trigger scheduled lakehouse jobs with live run telemetry",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_datawell",
    shop_url: "/store?app=datawell",
    launch_url: "/#c=__datawell__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["lyra", "atlas", "demiurge"],
  }),
  Object.freeze({
    slug: "signxline",
    icon: "SX",
    name: "SignXLine eSign (OccupySaaS)",
    tagline: "Apache-2.0 clean-room DocuSign eSignature REST API v2.1 drop-in replacement — sealed PDFs, envelopes & Connect webhooks.",
    does: [
      "Wire-compatible with official DocuSign Node, Python, Java & C# SDKs (occupysaas/signxline v0.1.0-rc.2, Rust + TS)",
      "Native openAW envelope tracking, HMAC-verified receipts & SalesCompel CRM auto-advance (/signx/envelopes)",
      "Self-hostable on SQLite or PostgreSQL with zero per-envelope fees",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_signxline",
    shop_url: "/store?app=signxline",
    launch_url: "/#c=__docs__",
    category: "OccupySaaS",
    version: "0.1.0-rc.2",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["aither", "plutus", "atlas"],
  }),
  Object.freeze({
    slug: "greetwell",
    icon: "GW",
    name: "Greetwell Scheduling (OccupySaaS)",
    tagline: "Apache-2.0 Calendly-compatible scheduling, availability rules, booking links & CRM calendar sync.",
    does: [
      "Self-hosted booking links with timezone normalization and round-robin team availability",
      "Triggers SalesCompel CRM deal creation and Whisperwell confirmation notices on booked calls",
      "Zero external tracker scripts — installs cleanly inside any Workspace or OS dock",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_greetwell",
    shop_url: "/store?app=greetwell",
    launch_url: "/#c=__hydra_ops__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_profile"],
    recommended_agents: ["aither", "atlas"],
  }),
  Object.freeze({
    slug: "datawell",
    icon: "DW",
    name: "DataWell Forms & BI (OccupySaaS)",
    tagline: "Apache-2.0 Typeform & Airtable-compatible structured tables, intake forms & live metric views.",
    does: [
      "Build structured databases, intake forms, and Kanban views backed by sovereign D1/SQLite",
      "Feeds HydraOpsOrchestrator KPI playbooks and SalesCompel lead ingestion automatically",
      "Fine-grained per-table and per-agent read/write capability grants",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.occupysaas_datawell",
    shop_url: "/store?app=datawell",
    launch_url: "/#c=__hydra_ops__",
    category: "OccupySaaS",
    version: "0.1.0",
    available_scopes: ["workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["aither", "plutus", "lyra"],
  }),
  Object.freeze({
    slug: "aitherium-workforce",
    icon: "WF",
    name: "Aitherium Workforce (12 AgentPacks)",
    tagline: "Free open-source 12-persona workforce/v1 AgentPack shelf (Atlas, Lyra, Hera, Demiurge, Athena, Plutus, Prospero, Prometheus, Hydra, Iris, Saga, Vera) plus Alice, Bob & Carol starters.",
    does: [
      "Portable workforce/v1 YAML manifests and Markdown playbooks from github.com/Aitherium/workforce",
      "Compiles cleanly to local aither-adk, Claude SDK, and Managed Agents targets with mandatory case_log auditing",
      "Every external write stays fail-closed behind human-approved Decision Cards (awdecide)",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.aitherium_workforce",
    shop_url: "/store?app=aitherium-workforce",
    launch_url: "/workforce",
    category: "Operations",
    version: "1.0.0",
    available_scopes: ["web_public", "workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["atlas", "lyra", "demiurge", "plutus"],
  }),
  Object.freeze({
    slug: "business-pilot",
    icon: "BP",
    name: "BusinessPilot (Local Ops Loop)",
    tagline: "Free local-first zero-noise autonomous operations loop (Research -> Drafts -> Decision Card) powered by awdk and adk.",
    does: [
      "Runs daily Research -> Drafts -> Decision Card cycles locally with zero-noise read-only prechecks",
      "Suppresses empty ticks automatically so Decision Cards only appear when real work awaits sign-off",
      "Gates outbound emails, publishing, billing, and deploys fail-closed behind awdecide human approvals",
    ],
    price_cents: 0,
    price_usd: 0,
    price_label: "Free",
    billing_mode: "free",
    interval: "free",
    sku_id: "app.business_pilot",
    shop_url: "/store?app=business-pilot",
    launch_url: "/workforce#business-pilot",
    category: "Operations",
    version: "1.0.0",
    available_scopes: ["web_public", "workspace_notes", "workspace_files", "workspace_profile"],
    recommended_agents: ["atlas", "lyra", "plutus"],
  }),
]);

export const STORE_APPS_BY_SLUG = new Map(STORE_APPS.map((a) => [a.slug, a]));

export function getStoreApp(slug) {
  const s = String(slug || "").trim().toLowerCase();
  return STORE_APPS_BY_SLUG.get(s) || null;
}

export const STORE_COMPLETED_SOLUTIONS = Object.freeze([
  Object.freeze({
    slug: "occupysaas-sovereign-business-suite",
    tier: "completed_solutions",
    icon: "OB",
    name: "OccupySaaS Sovereign Business Suite",
    tagline: "Turnkey 10-app business operating stack with HydraOpsOrchestrator Morning Brief & UprizeOS Sovereign Roles.",
    category: "Turnkey Solution",
    version: "1.0.0",
    price_cents: 0,
    price_label: "Free",
    billing_mode: "free",
    app_slugs: ["hydra-ops", "salescompel", "gidora", "servidora", "sophidora", "whisperwell", "serenehr", "signxline", "zeroauthy", "uprize-roles"],
    orchestrator: "HydraOpsOrchestrator (T0/T1/T2 Morning Brief)",
    sovereign_roles: ["ai-governance", "secure-networking", "secure-storage", "secure-secrets"],
    launch_url: "/#c=__hydra_ops__",
    does: [
      "Installs SalesCompel CRM, Gidora Issues, Servidora ITSM, Sophidora Wiki, Whisperwell Chat, SereneHR, SignXLine, and ZeroAuthy together",
      "Enables HydraOpsOrchestrator 60-second Morning Brief with T0/T1/T2 graduated trust & SHA-256 receipts",
      "Applies all 4 UprizeOS Sovereign Roles (AI Governance, Secure Networking, Secure Storage, Secure Secrets)",
    ],
  }),
  Object.freeze({
    slug: "sovereign-dev-studio",
    tier: "completed_solutions",
    icon: "SD",
    name: "Sovereign Dev Studio",
    tagline: "Full-stack engineering, multi-agent coding, knowledge graph & isolated V8 deploy workstation.",
    category: "Turnkey Solution",
    version: "1.0.0",
    price_cents: 0,
    price_label: "Free",
    billing_mode: "free",
    app_slugs: ["aither-studio", "gidora", "sophidora", "awsh", "aitherbrowser", "aither-strata", "hydra-ops", "uprize-roles"],
    orchestrator: "HydraOpsOrchestrator + Agent Coding Swarm",
    sovereign_roles: ["ai-governance", "secure-secrets"],
    launch_url: "/#c=__projects__",
    does: [
      "Bundles Aither Studio IDE, Gidora issue tracking, Sophidora engineering wiki, awsh terminal harness, and AitherStrata",
      "Activates Demiurge + Lyra code review & sandboxed browser verification workflows",
      "Enforces Plane 2 Secure Secrets & AI Governance across local/cloud execution",
    ],
  }),
  Object.freeze({
    slug: "homeos-personal-suite",
    tier: "completed_solutions",
    icon: "HO",
    name: "HomeOS Personal Suite",
    tagline: "Private personal AI home base with Sovereign Mail, scheduling, structured notes & local daily ops.",
    category: "Turnkey Solution",
    version: "1.0.0",
    price_cents: 0,
    price_label: "Free",
    billing_mode: "free",
    app_slugs: ["aitherone", "aitherchat", "aither-mail", "business-pilot", "greetwell", "datawell", "uprize-roles"],
    orchestrator: "HydraOpsOrchestrator + BusinessPilot Daily Loop",
    sovereign_roles: ["secure-networking", "secure-storage", "secure-secrets"],
    launch_url: "/#c=__apps__",
    does: [
      "Combines AitherOne, AitherChat, AitherMail, Greetwell scheduling, DataWell tables, and BusinessPilot",
      "Runs daily local-first Research -> Drafts -> Decision Card workflows with zero external telemetry",
      "Protects personal data via UprizeOS Secure Networking, Secure Storage, and Plane 2 Secure Secrets",
    ],
  }),
]);

export async function listWorkspaceProjectsTier(env, all, workspaceSlugs = []) {
  if (!env || !env.DB || !all) return [];
  try {
    const cleanSlugs = Array.isArray(workspaceSlugs)
      ? workspaceSlugs.map((s) => String(s || "").trim().toLowerCase()).filter(Boolean)
      : [];
    // Fail-closed privacy boundary:
    // - Signed-out callers ONLY see apps explicitly published (is_public = 1) inside public workspaces.
    //   Apps created inside private workspaces / Homes (h/*) are NEVER listed publicly.
    // - Signed-in callers see apps inside their own member workspaces.
    let rows = [];
    if (cleanSlugs.length) {
      rows = await all(
        env,
        `SELECT script_name, workspace_slug, name, title, description, kind, updated_at
           FROM workspace_wfp_workers
          WHERE LOWER(workspace_slug) IN (${cleanSlugs.map(() => "?").join(",")})
          ORDER BY updated_at DESC LIMIT 60`,
        ...cleanSlugs
      );
    } else {
      rows = await all(
        env,
        `SELECT w.script_name, w.workspace_slug, w.name, w.title, w.description, w.kind, w.updated_at
           FROM workspace_wfp_workers w
           JOIN projects p ON LOWER(p.slug) = LOWER(w.workspace_slug)
          WHERE COALESCE(p.visibility, 'public') = 'public'
            AND COALESCE(w.is_public, 0) = 1
          ORDER BY w.updated_at DESC LIMIT 60`
      );
    }
    return (rows || []).map((r) => ({
      slug: r.script_name,
      tier: "projects",
      icon: String(r.title || r.name || r.script_name || "PJ").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "PJ",
      name: r.title || r.name || r.script_name,
      tagline: r.description || `Workspace ${r.kind || "app"} prototype in s/${r.workspace_slug}`,
      category: "Workspace Project",
      workspace_slug: r.workspace_slug,
      kind: r.kind || "app",
      price_cents: 0,
      price_label: "Free",
      billing_mode: "free",
      launch_url: `/wfp/${r.script_name}/`,
      deploy_to_os_supported: true,
      updated_at: r.updated_at || null,
      does: [
        `In-progress Build App prototype deployed at /wfp/${r.script_name}/`,
        "Iterates live via Ask / Build App with diff validation",
        "1-click Deploy to OS / Desktop graduates directly into your Workspace OS dock",
      ],
    }));
  } catch {
    return [];
  }
}

export async function ensureAppStoreTables(env) {
  if (!env || !env.DB) return;
  if (appStoreTablesReady.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_orders (
      id                    TEXT PRIMARY KEY,
      user_id               TEXT NOT NULL,
      app_slug              TEXT NOT NULL,
      workspace_id          TEXT NOT NULL,
      amount_cents          INTEGER NOT NULL DEFAULT 0,
      currency              TEXT NOT NULL DEFAULT 'usd',
      billing_mode          TEXT NOT NULL DEFAULT 'free' CHECK (billing_mode IN ('free','monthly','one_time')),
      stripe_session_id     TEXT UNIQUE,
      stripe_sub_id         TEXT NOT NULL DEFAULT '',
      stripe_charge_id      TEXT NOT NULL DEFAULT '',
      status                TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded','canceled')),
      requested_grants_json TEXT NOT NULL DEFAULT '{}',
      created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_app_orders_user ON app_orders(user_id, created_at DESC)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_app_orders_ws_app ON app_orders(workspace_id, app_slug)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_entitlements (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL,
      workspace_id    TEXT NOT NULL,
      app_slug        TEXT NOT NULL,
      order_id        TEXT NOT NULL DEFAULT '',
      stripe_sub_id   TEXT NOT NULL DEFAULT '',
      status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked','canceled','refunded','expired')),
      active_until    TEXT,
      created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, app_slug)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_app_entitlements_ws ON app_entitlements(workspace_id, status)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_installs (
      id              TEXT PRIMARY KEY,
      app_slug        TEXT NOT NULL,
      workspace_id    TEXT NOT NULL,
      installed_by    TEXT NOT NULL,
      entitlement_id  TEXT NOT NULL DEFAULT '',
      version         TEXT NOT NULL DEFAULT '1.0.0',
      status          TEXT NOT NULL DEFAULT 'installed' CHECK (status IN ('installing','installed','locked','removed')),
      installed_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, app_slug)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_app_installs_ws ON app_installs(workspace_id, status)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_access_grants (
      id          TEXT PRIMARY KEY,
      install_id  TEXT NOT NULL REFERENCES app_installs(id) ON DELETE CASCADE,
      data_scope  TEXT NOT NULL DEFAULT '',
      agent_id    TEXT NOT NULL DEFAULT '',
      mode        TEXT NOT NULL DEFAULT 'read' CHECK (mode IN ('read','write')),
      granted_by  TEXT NOT NULL,
      granted_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      revoked_at  TEXT
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_app_access_grants_install ON app_access_grants(install_id, revoked_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_store_webhook_events (
      event_id      TEXT PRIMARY KEY,
      event_type    TEXT NOT NULL,
      order_id      TEXT NOT NULL DEFAULT '',
      workspace_id  TEXT NOT NULL DEFAULT '',
      app_slug      TEXT NOT NULL DEFAULT '',
      processed_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_access_audit_log (
      id            TEXT PRIMARY KEY,
      install_id    TEXT NOT NULL,
      workspace_id  TEXT NOT NULL,
      app_slug      TEXT NOT NULL,
      agent_id      TEXT NOT NULL,
      data_scope    TEXT NOT NULL,
      action        TEXT NOT NULL DEFAULT 'read' CHECK (action IN ('read','write','execute')),
      decision      TEXT NOT NULL CHECK (decision IN ('allow','deny')),
      reason        TEXT NOT NULL DEFAULT '',
      actor_user_id TEXT NOT NULL DEFAULT '',
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_app_access_audit_install ON app_access_audit_log(install_id, created_at ASC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_purchase_requests (
      id                    TEXT PRIMARY KEY,
      workspace_id          TEXT NOT NULL,
      app_slug              TEXT NOT NULL,
      requested_by_user_id  TEXT NOT NULL,
      requested_by_agent_id TEXT NOT NULL DEFAULT '',
      amount_cents          INTEGER NOT NULL DEFAULT 0,
      billing_mode          TEXT NOT NULL DEFAULT 'one_time',
      reason                TEXT NOT NULL DEFAULT '',
      requested_grants_json TEXT NOT NULL DEFAULT '{}',
      status                TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      decided_by_user_id    TEXT NOT NULL DEFAULT '',
      decision_notes        TEXT NOT NULL DEFAULT '',
      order_id              TEXT NOT NULL DEFAULT '',
      created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      decided_at            TEXT
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_app_purchase_requests_ws ON app_purchase_requests(workspace_id, status, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS store_seller_submissions (
      id                        TEXT PRIMARY KEY,
      seller_user_id            TEXT NOT NULL,
      seller_name               TEXT NOT NULL DEFAULT '',
      slug                      TEXT UNIQUE NOT NULL,
      name                      TEXT NOT NULL,
      tagline                   TEXT NOT NULL,
      description               TEXT NOT NULL DEFAULT '',
      category                  TEXT NOT NULL DEFAULT 'Community',
      price_cents               INTEGER NOT NULL DEFAULT 0,
      billing_interval          TEXT NOT NULL DEFAULT 'free' CHECK (billing_interval IN ('free','monthly','one_time')),
      launch_url                TEXT NOT NULL,
      requested_permissions_json TEXT NOT NULL DEFAULT '[]',
      stripe_connect_account_id TEXT NOT NULL DEFAULT '',
      rev_share_seller_pct      INTEGER NOT NULL DEFAULT 80,
      rev_share_platform_pct    INTEGER NOT NULL DEFAULT 20,
      status                    TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review','approved','rejected','suspended')),
      review_notes              TEXT NOT NULL DEFAULT '',
      reviewed_by               TEXT NOT NULL DEFAULT '',
      reviewed_at               TEXT,
      created_at                TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at                TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_seller_sub_status ON store_seller_submissions(status, created_at DESC)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_seller_sub_user ON store_seller_submissions(seller_user_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS store_payout_ledger (
      id                        TEXT PRIMARY KEY,
      order_id                  TEXT UNIQUE NOT NULL,
      submission_id             TEXT NOT NULL,
      app_slug                  TEXT NOT NULL,
      seller_user_id            TEXT NOT NULL,
      stripe_connect_account_id TEXT NOT NULL DEFAULT '',
      gross_cents               INTEGER NOT NULL DEFAULT 0,
      seller_cents              INTEGER NOT NULL DEFAULT 0,
      platform_cents            INTEGER NOT NULL DEFAULT 0,
      currency                  TEXT NOT NULL DEFAULT 'usd',
      stripe_transfer_id        TEXT NOT NULL DEFAULT '',
      status                    TEXT NOT NULL DEFAULT 'pending_transfer' CHECK (status IN ('pending_transfer','transferred','reversed')),
      created_at                TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_payout_ledger_seller ON store_payout_ledger(seller_user_id, created_at DESC)`),
  ]);
  appStoreTablesReady.add(env.DB);
}

// ----- Stripe Webhook HMAC-SHA256 verification (official `t=...,v1=...` header format) -----
async function hmacSha256Hex(secret, payload) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(payload || "")));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualHex(a, b) {
  const sa = String(a || "").toLowerCase();
  const sb = String(b || "").toLowerCase();
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

export async function signStripeWebhookPayload(secret, rawBody, tsSec = Math.floor(Date.now() / 1000)) {
  const ts = Math.floor(Number(tsSec));
  const v1 = await hmacSha256Hex(secret, `${ts}.${rawBody}`);
  return `t=${ts},v1=${v1}`;
}

export async function verifyStripeWebhookSignature(secret, rawBody, sigHeader, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret || !sigHeader) return { ok: false, reason: "missing_signature" };
  const parts = String(sigHeader)
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  let ts = null;
  const v1Sigs = [];
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === "t" && /^\d+$/.test(v)) ts = Number(v);
    else if (k === "v1" && /^[0-9a-f]{64}$/i.test(v)) v1Sigs.push(v);
  }
  if (!ts || !v1Sigs.length) return { ok: false, reason: "malformed_signature" };
  if (Math.abs(nowSec - ts) > 300) return { ok: false, reason: "timestamp_expired" };
  const expected = await hmacSha256Hex(secret, `${ts}.${rawBody}`);
  const matched = v1Sigs.some((cand) => timingSafeEqualHex(cand, expected));
  return matched ? { ok: true, timestamp: ts } : { ok: false, reason: "signature_mismatch" };
}

function defaultWorkspaceIdForUser(user) {
  return `ws_${String((user && user.id) || "anon").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}`;
}

function normalizeGrantsInput(raw, app) {
  const allowedScopes = new Set((app && app.available_scopes) || [...VALID_DATA_SCOPE_IDS]);
  const dataScopes = [];
  const agents = [];
  const paired = [];
  const seenScopes = new Set();
  const seenAgents = new Set();
  const seenPaired = new Set();

  const isAllowedScope = (scope) =>
    scope === "*" || allowedScopes.has(scope) || isValidCustomDataScope(scope);
  const isAllowedAgent = (agentId) =>
    agentId === "*" || VALID_AGENT_IDS.has(agentId) || /^[a-z0-9][a-z0-9._-]{1,47}$/.test(agentId);

  const rawScopes = Array.isArray(raw && raw.data_scopes) ? raw.data_scopes : [];
  for (const item of rawScopes) {
    const scope = typeof item === "string" ? item.trim() : String((item && (item.data_scope || item.scope || item.id)) || "").trim();
    const explicitAgent = typeof item === "object" && item && item.agent_id ? String(item.agent_id).trim().toLowerCase() : "";
    const mode = typeof item === "object" && item && VALID_GRANT_MODES.has(String(item.mode || "").toLowerCase())
      ? String(item.mode).toLowerCase()
      : "read";
    if (!scope || !isAllowedScope(scope)) continue;
    if (explicitAgent && isAllowedAgent(explicitAgent)) {
      const key = `${explicitAgent}::${scope}`;
      if (!seenPaired.has(key)) {
        seenPaired.add(key);
        paired.push({ agent_id: explicitAgent, data_scope: scope, mode });
      }
    } else if (!seenScopes.has(scope)) {
      seenScopes.add(scope);
      dataScopes.push({ data_scope: scope, mode });
    }
  }

  const rawAgents = Array.isArray(raw && raw.agents) ? raw.agents : [];
  for (const item of rawAgents) {
    const agentId = typeof item === "string" ? item.trim().toLowerCase() : String((item && (item.agent_id || item.id)) || "").trim().toLowerCase();
    const mode = typeof item === "object" && item && VALID_GRANT_MODES.has(String(item.mode || "").toLowerCase())
      ? String(item.mode).toLowerCase()
      : "read";
    if (agentId && isAllowedAgent(agentId) && !seenAgents.has(agentId)) {
      seenAgents.add(agentId);
      agents.push({ agent_id: agentId, mode });
    }
  }

  const rawPaired = Array.isArray(raw && (raw.grants || raw.rules)) ? (raw.grants || raw.rules) : [];
  for (const item of rawPaired) {
    if (!item || typeof item !== "object") continue;
    const scope = String(item.data_scope || item.scope || "").trim();
    const agentId = String(item.agent_id || "").trim().toLowerCase();
    const mode = VALID_GRANT_MODES.has(String(item.mode || "").toLowerCase())
      ? String(item.mode).toLowerCase()
      : "read";
    if (scope && agentId && isAllowedScope(scope) && isAllowedAgent(agentId)) {
      const key = `${agentId}::${scope}`;
      if (!seenPaired.has(key)) {
        seenPaired.add(key);
        paired.push({ agent_id: agentId, data_scope: scope, mode });
      }
    } else if (scope && !agentId && isAllowedScope(scope) && !seenScopes.has(scope)) {
      seenScopes.add(scope);
      dataScopes.push({ data_scope: scope, mode });
    } else if (agentId && !scope && isAllowedAgent(agentId) && !seenAgents.has(agentId)) {
      seenAgents.add(agentId);
      agents.push({ agent_id: agentId, mode });
    }
  }

  return { data_scopes: dataScopes, agents, paired };
}

function grantModeSatisfiesAction(grantMode, action) {
  const m = String(grantMode || "read").toLowerCase();
  const a = String(action || "read").toLowerCase();
  if (a === "read") return m === "read" || m === "write";
  if (a === "write" || a === "execute") return m === "write";
  return false;
}

function evaluateRuntimeAccessGrants(activeGrants, agentId, dataScope, action) {
  const grants = Array.isArray(activeGrants) ? activeGrants : [];
  if (!grants.length) {
    return { allowed: false, reason: "no_grants_configured", matched_grant_ids: [] };
  }

  // 1. Check explicit paired (agent_id + data_scope) grants first
  let pairedMatchedScopeAndAgent = false;
  for (const g of grants) {
    if (!g.agent_id || !g.data_scope) continue;
    const agentMatch = g.agent_id === agentId || g.agent_id === "*";
    const scopeMatch = g.data_scope === dataScope || g.data_scope === "*";
    if (agentMatch && scopeMatch) {
      pairedMatchedScopeAndAgent = true;
      if (grantModeSatisfiesAction(g.mode, action)) {
        return { allowed: true, reason: "explicit_paired_grant", matched_grant_ids: [g.id] };
      }
    }
  }

  // 2. Check combined explicit agent-only grant AND explicit scope-only grant
  const matchingAgentGrants = grants.filter(
    (g) => g.agent_id && !g.data_scope && (g.agent_id === agentId || g.agent_id === "*")
  );
  const matchingScopeGrants = grants.filter(
    (g) => g.data_scope && !g.agent_id && (g.data_scope === dataScope || g.data_scope === "*")
  );

  if (matchingAgentGrants.length && matchingScopeGrants.length) {
    const validAgent = matchingAgentGrants.find((g) => grantModeSatisfiesAction(g.mode, action));
    const validScope = matchingScopeGrants.find((g) => grantModeSatisfiesAction(g.mode, action));
    if (validAgent && validScope) {
      return {
        allowed: true,
        reason: "explicit_grant_matched",
        matched_grant_ids: [validAgent.id, validScope.id],
      };
    }
    return { allowed: false, reason: "insufficient_mode", matched_grant_ids: [] };
  }

  if (pairedMatchedScopeAndAgent) {
    return { allowed: false, reason: "insufficient_mode", matched_grant_ids: [] };
  }

  // Determine precise denial reason
  const anyAgentMatch =
    matchingAgentGrants.length > 0 ||
    grants.some((g) => g.agent_id && (g.agent_id === agentId || g.agent_id === "*"));
  const anyScopeMatch =
    matchingScopeGrants.length > 0 ||
    grants.some((g) => g.data_scope && (g.data_scope === dataScope || g.data_scope === "*"));

  if (!anyAgentMatch) return { allowed: false, reason: "agent_not_granted", matched_grant_ids: [] };
  if (!anyScopeMatch) return { allowed: false, reason: "scope_not_granted", matched_grant_ids: [] };
  return { allowed: false, reason: "scope_not_granted_for_agent", matched_grant_ids: [] };
}

function parseJsonSafe(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch {
    return fallback;
  }
}

function addDaysIso(isoStr, days) {
  const d = new Date(isoStr || Date.now());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function isEntitlementActive(ent, nowIsoStr) {
  if (!ent || ent.status !== "active") return false;
  if (ent.active_until) {
    const exp = Date.parse(ent.active_until);
    const now = Date.parse(nowIsoStr || new Date().toISOString());
    if (Number.isFinite(exp) && Number.isFinite(now) && exp < now) return false;
  }
  return true;
}

function checkSameOrigin(req, env, url, errorResponse) {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  const allowed = new Set([url.origin]);
  if (env && env.APP_ORIGIN) {
    try { allowed.add(new URL(env.APP_ORIGIN).origin); } catch {}
  }
  if (!allowed.has(origin)) {
    return errorResponse(403, "bad_origin", "Cross-origin state-changing request rejected");
  }
  return null;
}

export async function listUserWorkspaces(env, all, user, { isAdmin = false } = {}) {
  const personalId = defaultWorkspaceIdForUser(user);
  const workspaces = [
    {
      id: personalId,
      name: "My Workspace",
      role: "owner",
      personal: true,
      description: "Private, only you",
    },
  ];
  if (!env || !env.DB || !user || !user.id) return workspaces;
  try {
    let rows;
    try {
      rows = await all(
        env,
        `SELECT p.id, p.slug, p.name, m.role
         FROM memberships m
         JOIN projects p ON p.id = m.project_id
         WHERE m.user_id = ? AND m.banned_at IS NULL
         ORDER BY p.name ASC LIMIT 50`,
        user.id
      );
    } catch {
      rows = await all(
        env,
        `SELECT p.id, p.slug, p.name, m.role
         FROM memberships m
         JOIN projects p ON p.id = m.project_id
         WHERE m.user_id = ? AND m.status = 'active'
         ORDER BY p.name ASC LIMIT 50`,
        user.id
      );
    }
    for (const r of rows || []) {
      const wsId = `ws_proj_${r.id}`;
      if (wsId === personalId) continue;
      const effRole = isAdmin ? "owner" : (r.role || "member");
      workspaces.push({
        id: wsId,
        project_id: r.id,
        slug: r.slug,
        name: r.name || r.slug,
        role: effRole,
        personal: false,
        description: `Shared Workspace (${effRole})`,
      });
    }
  } catch {
    // Minimal test DBs without projects/memberships tables safely keep the personal Workspace.
  }
  return workspaces;
}

export async function resolveAuthorizedWorkspace(env, all, user, requestedWorkspaceId, { requireOwner = false, isAdmin = false } = {}) {
  const workspaces = await listUserWorkspaces(env, all, user, { isAdmin });
  const reqId = String(requestedWorkspaceId || "").trim();
  let ws = reqId
    ? workspaces.find((w) => w.id === reqId || (w.slug && w.slug.toLowerCase() === reqId.toLowerCase()))
    : workspaces[0];
  if (!ws && isAdmin && reqId && env && env.DB) {
    try {
      const bareId = reqId.startsWith("ws_proj_") ? reqId.slice("ws_proj_".length) : reqId;
      const projRows = await all(
        env,
        "SELECT id, slug, name FROM projects WHERE LOWER(slug) = LOWER(?) OR id = ? LIMIT 1",
        bareId,
        bareId
      );
      const proj = projRows && projRows[0];
      if (proj) {
        ws = {
          id: `ws_proj_${proj.id}`,
          project_id: proj.id,
          slug: proj.slug,
          name: proj.name || proj.slug,
          role: "owner",
          personal: false,
          description: "Shared Workspace (site admin)",
        };
        workspaces.push(ws);
      }
    } catch {
      /* ignore */
    }
  }
  if (!ws) return { error: { status: 403, code: "workspace_forbidden", message: "You do not have access to this Workspace" } };
  if (requireOwner && !isAdmin && !ws.personal && !["owner", "lead", "admin", "maintainer"].includes(String(ws.role || "").toLowerCase())) {
    return { error: { status: 403, code: "workspace_owner_required", message: "Only Workspace owners can buy or install apps in a shared Workspace" } };
  }
  return { workspace: ws, workspaces };
}

async function loadActiveGrantsForInstall(env, all, installId) {
  const rows = await all(
    env,
    `SELECT id, install_id, data_scope, agent_id, mode, granted_by, granted_at
     FROM app_access_grants
     WHERE install_id = ? AND revoked_at IS NULL
     ORDER BY granted_at ASC`,
    installId
  );
  return (rows || []).map((r) => ({
    id: r.id,
    install_id: r.install_id,
    data_scope: r.data_scope || "",
    agent_id: r.agent_id || "",
    mode: r.mode || "read",
    granted_by: r.granted_by,
    granted_at: r.granted_at,
  }));
}

async function replaceAccessGrants(env, run, newId, now, installId, grantedBy, normalizedGrants) {
  // Revoke any existing active grants for this install cleanly (audit-preserving)
  await run(
    env,
    `UPDATE app_access_grants SET revoked_at = ? WHERE install_id = ? AND revoked_at IS NULL`,
    now,
    installId
  );
  const inserted = [];
  for (const ds of normalizedGrants.data_scopes || []) {
    const id = newId("grt");
    await run(
      env,
      `INSERT INTO app_access_grants (id, install_id, data_scope, agent_id, mode, granted_by, granted_at, revoked_at)
       VALUES (?, ?, ?, '', ?, ?, ?, NULL)`,
      id,
      installId,
      ds.data_scope,
      ds.mode,
      grantedBy,
      now
    );
    inserted.push({ id, install_id: installId, data_scope: ds.data_scope, agent_id: "", mode: ds.mode, granted_by: grantedBy, granted_at: now });
  }
  for (const ag of normalizedGrants.agents || []) {
    const id = newId("grt");
    await run(
      env,
      `INSERT INTO app_access_grants (id, install_id, data_scope, agent_id, mode, granted_by, granted_at, revoked_at)
       VALUES (?, ?, '', ?, ?, ?, ?, NULL)`,
      id,
      installId,
      ag.agent_id,
      ag.mode,
      grantedBy,
      now
    );
    inserted.push({ id, install_id: installId, data_scope: "", agent_id: ag.agent_id, mode: ag.mode, granted_by: grantedBy, granted_at: now });
  }
  for (const pr of normalizedGrants.paired || []) {
    const id = newId("grt");
    await run(
      env,
      `INSERT INTO app_access_grants (id, install_id, data_scope, agent_id, mode, granted_by, granted_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      id,
      installId,
      pr.data_scope,
      pr.agent_id,
      pr.mode,
      grantedBy,
      now
    );
    inserted.push({ id, install_id: installId, data_scope: pr.data_scope, agent_id: pr.agent_id, mode: pr.mode, granted_by: grantedBy, granted_at: now });
  }
  return inserted;
}

async function fulfillInstallInD1(env, { one, run, newId, now }, { userId, workspaceId, app, orderId, stripeSubId = "", grants = null, activeUntil = null }) {
  const existingEnt = await one(
    env,
    `SELECT * FROM app_entitlements WHERE workspace_id = ? AND app_slug = ?`,
    workspaceId,
    app.slug
  );
  const entId = existingEnt ? existingEnt.id : newId("ent");
  const computedUntil = activeUntil !== undefined && activeUntil !== null
    ? activeUntil
    : app.billing_mode === "monthly"
      ? addDaysIso(now, 31)
      : null;

  await run(
    env,
    `INSERT INTO app_entitlements (id, user_id, workspace_id, app_slug, order_id, stripe_sub_id, status, active_until, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
     ON CONFLICT(workspace_id, app_slug) DO UPDATE SET
       user_id = excluded.user_id,
       order_id = CASE WHEN excluded.order_id != '' THEN excluded.order_id ELSE app_entitlements.order_id END,
       stripe_sub_id = CASE WHEN excluded.stripe_sub_id != '' THEN excluded.stripe_sub_id ELSE app_entitlements.stripe_sub_id END,
       status = 'active',
       active_until = excluded.active_until,
       updated_at = excluded.updated_at`,
    entId,
    userId,
    workspaceId,
    app.slug,
    orderId || "",
    stripeSubId || "",
    computedUntil,
    now,
    now
  );

  const existingInstall = await one(
    env,
    `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ?`,
    workspaceId,
    app.slug
  );
  const installId = existingInstall ? existingInstall.id : newId("ins");

  await run(
    env,
    `INSERT INTO app_installs (id, app_slug, workspace_id, installed_by, entitlement_id, version, status, installed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'installed', ?, ?)
     ON CONFLICT(workspace_id, app_slug) DO UPDATE SET
       installed_by = excluded.installed_by,
       entitlement_id = excluded.entitlement_id,
       version = excluded.version,
       status = 'installed',
       updated_at = excluded.updated_at`,
    installId,
    app.slug,
    workspaceId,
    userId,
    entId,
    app.version || "1.0.0",
    now,
    now
  );

  let accessGrants = [];
  if (grants) {
    accessGrants = await replaceAccessGrants(env, run, newId, now, installId, userId, grants);
  }

  const entRow = await one(env, `SELECT * FROM app_entitlements WHERE id = ?`, entId);
  const instRow = await one(env, `SELECT * FROM app_installs WHERE id = ?`, installId);
  return { entitlement: entRow, install: instRow, access_grants: accessGrants };
}

export async function handleAppStoreRoute(req, env, url, ctx, deps = {}) {
  const p = url.pathname;
  const m = req.method;
  if (!p.startsWith("/api/store/")) return null;

  const {
    json,
    errorResponse,
    run,
    one,
    all,
    sessionUser,
    tokenUser,
    rateLimit,
    newId,
    nowIso,
    fetchImpl = fetch,
  } = deps;

  const storeErr = (status, code, message, extra = null) =>
    extra && typeof extra === "object"
      ? json({ ok: false, error: { code, message: message || code, ...extra } }, status)
      : errorResponse(status, code, message);

  const storeMoved = (label = "Commercial Store & Checkout") =>
    json(
      {
        ok: false,
        error: {
          code: "moved_to_aitherium",
          message: `${label} has moved off openaw.org to https://shop.aitherium.com/store`,
          moved_to: "https://shop.aitherium.com/store",
        },
      },
      410,
      { "cache-control": "no-store" }
    );

  // Hard non-commercial cutoff: all paid checkout, order, Stripe webhook, purchase-request, and seller payout routes are 410 Gone.
  if (
    p === "/api/store/checkout" || p.startsWith("/api/store/checkout/") ||
    p === "/api/store/orders" || p.startsWith("/api/store/orders/") ||
    p === "/api/store/webhooks/stripe" || p.startsWith("/api/store/webhooks/") ||
    p === "/api/store/purchase-requests" || p.startsWith("/api/store/purchase-requests/") ||
    p === "/api/store/sellers" || p.startsWith("/api/store/sellers/") ||
    p === "/api/store/payouts" || p.startsWith("/api/store/payouts/") ||
    p === "/api/store/buy" || p.startsWith("/api/store/buy/") ||
    p === "/api/store/subscribe" || p.startsWith("/api/store/subscribe/")
  ) {
    return storeMoved("Store Checkout & Billing");
  }

  const getUser = async () => {
    const su = sessionUser ? await sessionUser(req, env) : null;
    if (su) return su;
    const tu = tokenUser ? await tokenUser(req, env) : null;
    return tu || null;
  };

  const requireUser = async () => {
    const user = await getUser();
    if (!user) {
      return {
        user: null,
        err: storeErr(401, "auth_required", "Sign in to manage Workspace apps", {
          login_url: `/auth/aitherium/start?next=${encodeURIComponent("/")}`,
        }),
      };
    }
    return { user, err: null };
  };

  const resolveWs = (user, reqWsId, opts = {}) =>
    resolveAuthorizedWorkspace(env, all, user, reqWsId, {
      ...opts,
      isAdmin: Boolean(user && deps && typeof deps.isSiteAdmin === "function" && deps.isSiteAdmin(user, env)),
    });

  // 1. GET /api/store/apps — Unified Store catalog (first-party + approved third-party seller apps)
  if (p === "/api/store/apps") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/apps");
    const user = await getUser();
    let workspaces = [];
    let activeWorkspace = null;
    const installedBySlug = {};

    const catalogApps = await listAllStoreApps(env, all);

    if (user && env && env.DB) {
      await ensureAppStoreTables(env);
      const reqWs = url.searchParams.get("workspace_id") || "";
      const resolved = await resolveWs(user, reqWs);
      if (!resolved.error) {
        workspaces = resolved.workspaces;
        activeWorkspace = resolved.workspace;
        const rows = await all(
          env,
          `SELECT i.id, i.app_slug, i.status AS install_status, i.version, i.installed_at,
                  e.status AS entitlement_status, e.active_until
           FROM app_installs i
           LEFT JOIN app_entitlements e ON e.workspace_id = i.workspace_id AND e.app_slug = i.app_slug
           WHERE i.workspace_id = ? AND i.status != 'removed'`,
          activeWorkspace.id
        );
        for (const r of rows || []) {
          installedBySlug[r.app_slug] = {
            install_id: r.id,
            status: r.install_status,
            entitlement_status: r.entitlement_status || "active",
            active_until: r.active_until || null,
            version: r.version,
            installed_at: r.installed_at,
          };
        }
      }
    }

    const wsSlugs = workspaces.map((w) => w.slug).filter(Boolean);
    const [completedApps, projectsTier] = await Promise.all([
      Promise.resolve(catalogApps.map((a) => ({
        ...a,
        tier: "completed_apps",
        install: installedBySlug[a.slug] || null,
      }))),
      listWorkspaceProjectsTier(env, all, wsSlugs),
    ]);
    const completedSolutions = STORE_COMPLETED_SOLUTIONS.map((sol) => ({
      ...sol,
      tier: "completed_solutions",
      installed_count: (sol.app_slugs || []).filter((slug) => Boolean(installedBySlug[slug])).length,
      total_apps: (sol.app_slugs || []).length,
    }));

    return json({
      ok: true,
      signed_in: Boolean(user),
      user: user ? { id: user.id, login: user.login, name: user.name || user.login, is_admin: isStoreAdmin(user, env, deps) } : null,
      active_workspace: activeWorkspace,
      workspaces,
      data_scopes: STORE_DATA_SCOPES,
      agents: STORE_AGENTS,
      apps: completedApps,
      projects: projectsTier,
      completed_apps: completedApps,
      completed_solutions: completedSolutions,
      tiers: {
        projects: projectsTier,
        completed_apps: completedApps,
        completed_solutions: completedSolutions,
      },
    });
  }

  // 2. GET /api/store/workspaces — Signed-in user's Workspaces
  if (p === "/api/store/workspaces") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/workspaces");
    const { user, err } = await requireUser();
    if (err) return err;
    const workspaces = await listUserWorkspaces(env, all, user);
    return json({ ok: true, workspaces, active_workspace: workspaces[0] || null });
  }

  // 3. GET /api/store/apps/:slug — App detail page data (free open-source workspace apps only)
  const detailMatch = /^\/api\/store\/apps\/([a-z0-9][a-z0-9-]{0,63})$/.exec(p);
  if (detailMatch) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/apps/:slug");
    const app = await resolveStoreApp(env, one, detailMatch[1]);
    if (!app) return errorResponse(404, "app_not_found", "App not found in openAW catalog");
    if (Number(app.price_cents || 0) > 0) return storeMoved(`${app.name} (paid app)`);

    const user = await getUser();
    let install = null;
    let entitlement = null;
    let accessGrants = [];
    let activeWorkspace = null;

    if (user && env && env.DB) {
      await ensureAppStoreTables(env);
      const resolved = await resolveWs(user, url.searchParams.get("workspace_id") || "");
      if (!resolved.error) {
        activeWorkspace = resolved.workspace;
        install = await one(
          env,
          `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ? AND status != 'removed'`,
          activeWorkspace.id,
          app.slug
        );
        entitlement = await one(
          env,
          `SELECT * FROM app_entitlements WHERE workspace_id = ? AND app_slug = ?`,
          activeWorkspace.id,
          app.slug
        );
        if (install) {
          accessGrants = await loadActiveGrantsForInstall(env, all, install.id);
        }
      }
    }

    return json({
      ok: true,
      app,
      permissions_note: "Nothing is shared by default. This app sees only the Workspace data you choose, and agents cannot use it until you allow them.",
      available_data_scopes: STORE_DATA_SCOPES.filter((s) => app.available_scopes.includes(s.id)),
      available_agents: STORE_AGENTS,
      workspace: activeWorkspace,
      install,
      entitlement,
      access_grants: accessGrants,
    });
  }

  // 4. GET /api/store/apps/:slug/launch — Server-side ownership & entitlement verification on EVERY app open
  const launchMatch = /^\/api\/store\/apps\/([a-z0-9][a-z0-9-]{0,63})\/launch$/.exec(p);
  if (launchMatch) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/apps/:slug/launch");
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    const app = await resolveStoreApp(env, one, launchMatch[1]);
    if (!app) return errorResponse(404, "app_not_found", "App not found in openAW Store");

    await ensureAppStoreTables(env);
    const resolved = await resolveWs(user, url.searchParams.get("workspace_id") || "");
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);
    const ws = resolved.workspace;

    const install = await one(
      env,
      `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ?`,
      ws.id,
      app.slug
    );
    if (!install || install.status === "removed") {
      return storeErr(403, "not_installed", `${app.name} is not installed in ${ws.name}. Get it from the App Store first.`, {
        app_slug: app.slug,
        workspace_id: ws.id,
      });
    }

    const entitlement = await one(
      env,
      `SELECT * FROM app_entitlements WHERE workspace_id = ? AND app_slug = ?`,
      ws.id,
      app.slug
    );
    const now = nowIso();
    if (install.status === "locked" || !isEntitlementActive(entitlement, now)) {
      return storeErr(
        403,
        "entitlement_locked",
        `${app.name} is locked because its subscription ended or was refunded. Your saved Workspace files and data are still intact.`,
        {
          app_slug: app.slug,
          workspace_id: ws.id,
          entitlement_status: (entitlement && entitlement.status) || "locked",
          data_preserved: true,
        }
      );
    }

    const accessGrants = await loadActiveGrantsForInstall(env, all, install.id);
    return json({
      ok: true,
      authorized: true,
      verified_at: now,
      workspace: ws,
      app,
      install,
      entitlement,
      access_grants: accessGrants,
      launch_url: app.launch_url,
    });
  }

  // 5. GET /api/store/my-apps & GET /api/store/installed — Installed free Workspace apps
  if (p === "/api/store/my-apps" || p === "/api/store/installed") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", `Use GET ${p}`);
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App catalog database unavailable");

    await ensureAppStoreTables(env);
    const resolved = await resolveWs(user, url.searchParams.get("workspace_id") || "");
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);
    const ws = resolved.workspace;

    const rows = await all(
      env,
      `SELECT i.id AS install_id, i.app_slug, i.workspace_id, i.installed_by, i.version, i.status AS install_status, i.installed_at, i.updated_at,
              e.id AS entitlement_id, e.status AS entitlement_status, e.active_until, e.order_id
       FROM app_installs i
       LEFT JOIN app_entitlements e ON e.workspace_id = i.workspace_id AND e.app_slug = i.app_slug
       WHERE i.workspace_id = ? AND i.status != 'removed'
       ORDER BY i.installed_at DESC`,
      ws.id
    );

    const now = nowIso();
    const myApps = [];
    for (const r of rows || []) {
      const app = await resolveStoreApp(env, one, r.app_slug);
      if (!app || Number(app.price_cents || 0) > 0) continue;
      const grants = await loadActiveGrantsForInstall(env, all, r.install_id);
      const entActive = isEntitlementActive({ status: r.entitlement_status, active_until: r.active_until }, now);
      myApps.push({
        install_id: r.install_id,
        app_slug: r.app_slug,
        workspace_id: r.workspace_id,
        name: app.name,
        icon: app.icon,
        tagline: app.tagline,
        price_cents: 0,
        price_usd: 0,
        price_label: "Free",
        billing_mode: "free",
        version: r.version,
        status: r.install_status === "installed" && entActive ? "installed" : "locked",
        entitlement_status: r.entitlement_status || "active",
        active_until: r.active_until || null,
        installed_at: r.installed_at,
        launch_url: app.launch_url,
        is_third_party: Boolean(app.is_third_party),
        seller: app.seller || null,
        access_grants: grants,
        data_scopes: grants.filter((g) => g.data_scope).map((g) => ({ data_scope: g.data_scope, agent_id: g.agent_id || "", mode: g.mode })),
        agents: grants.filter((g) => g.agent_id).map((g) => ({ agent_id: g.agent_id, data_scope: g.data_scope || "", mode: g.mode })),
      });
    }

    return json({
      ok: true,
      workspace: ws,
      workspaces: resolved.workspaces,
      apps: myApps,
      installs: myApps,
      data_scopes: STORE_DATA_SCOPES,
      agents: STORE_AGENTS,
    });
  }

  // 5b. DELETE /api/store/installed/:slug — Remove free app by slug for workspace
  const rmBySlugMatch = /^\/api\/store\/installed\/([a-z0-9][a-z0-9-]{0,63})$/.exec(p);
  if (rmBySlugMatch) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE /api/store/installed/:slug");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App catalog database unavailable");
    await ensureAppStoreTables(env);
    const resolved = await resolveWs(user, url.searchParams.get("workspace_id") || "", { requireOwner: true });
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);
    const install = await one(
      env,
      `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ? AND status != 'removed'`,
      resolved.workspace.id,
      rmBySlugMatch[1]
    );
    if (!install) return errorResponse(404, "install_not_found", "Installed app not found");
    const now = nowIso();
    await run(env, `UPDATE app_access_grants SET revoked_at = ? WHERE install_id = ? AND revoked_at IS NULL`, now, install.id);
    await run(env, `UPDATE app_installs SET status = 'removed', updated_at = ? WHERE id = ?`, now, install.id);
    return json({ ok: true, removed: true, install_id: install.id, app_slug: install.app_slug, workspace_id: install.workspace_id });
  }

  // 6. POST /api/store/install — Free-app one-click workspace install (or re-install if already entitled)
  if (p === "/api/store/install") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/store/install");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");
    if (env.RL_WRITE && rateLimit) await rateLimit(env.RL_WRITE, `store_install:${user.id}`);

    let body;
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }

    const requestedSlug = body && (body.app_slug || body.slug || body.app_id);
    const app = await resolveStoreApp(env, one, requestedSlug);
    if (!app) return errorResponse(404, "app_not_found", "App not found in openAW Store");

    await ensureAppStoreTables(env);
    const resolved = await resolveWs(user, body && body.workspace_id, { requireOwner: true });
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);
    const ws = resolved.workspace;

    const now = nowIso();
    // Non-commercial openaw.org only installs free open-source apps; paid apps live on shop.aitherium.com
    if (Number(app.price_cents || 0) > 0) {
      return storeMoved(`${app.name} (paid app)`);
    }

    const grants = normalizeGrantsInput(body || {}, app);
    const orderId = newId("ord");
    if (app.price_cents === 0) {
      await run(
        env,
        `INSERT INTO app_orders (id, user_id, app_slug, workspace_id, amount_cents, currency, billing_mode, stripe_session_id, status, requested_grants_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, 'usd', 'free', NULL, 'paid', ?, ?, ?)`,
        orderId,
        user.id,
        app.slug,
        ws.id,
        JSON.stringify(grants),
        now,
        now
      );
    }

    const result = await fulfillInstallInD1(
      env,
      { one, run, newId, now },
      {
        userId: user.id,
        workspaceId: ws.id,
        app,
        orderId: app.price_cents === 0 ? orderId : "",
        grants,
      }
    );

    return json({
      ok: true,
      workspace: ws,
      app,
      order_id: app.price_cents === 0 ? orderId : result.entitlement.order_id,
      entitlement: result.entitlement,
      install: result.install,
      access_grants: result.access_grants,
      launch_url: app.launch_url,
    }, 201);
  }

  // Shared helper for creating a paid order & Stripe Checkout session (used by /checkout and /purchase-requests/:id/approve)
  async function createPaidOrderAndCheckout({ user, ws, app, grants }) {
    const now = nowIso();
    const orderId = newId("ord");
    const stripeKey = String((env && env.STRIPE_SECRET_KEY) || "").trim();
    const appOrigin = String((env && env.APP_ORIGIN) || url.origin).replace(/\/+$/, "");
    const successUrl = `${appOrigin}/store?checkout=success&order_id=${encodeURIComponent(orderId)}&app=${encodeURIComponent(app.slug)}&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${appOrigin}/store?checkout=canceled&order_id=${encodeURIComponent(orderId)}&app=${encodeURIComponent(app.slug)}`;

    let stripeSessionId = `cs_pending_${orderId}`;
    let checkoutUrl = app.shop_url;
    let checkoutMode = "hosted_shop_fallback";
    let stripeConfigured = false;

    if (stripeKey) {
      stripeConfigured = true;
      const form = new URLSearchParams();
      form.set("mode", app.billing_mode === "monthly" ? "subscription" : "payment");
      form.set("success_url", successUrl);
      form.set("cancel_url", cancelUrl);
      form.set("client_reference_id", orderId);
      if (user.email) form.set("customer_email", user.email);
      form.set("line_items[0][quantity]", "1");
      form.set("line_items[0][price_data][currency]", "usd");
      form.set("line_items[0][price_data][unit_amount]", String(app.price_cents));
      form.set("line_items[0][price_data][product_data][name]", app.name);
      form.set("line_items[0][price_data][product_data][description]", app.tagline);
      if (app.billing_mode === "monthly") {
        form.set("line_items[0][price_data][recurring][interval]", "month");
      }
      form.set("metadata[order_id]", orderId);
      form.set("metadata[app_slug]", app.slug);
      form.set("metadata[workspace_id]", ws.id);
      form.set("metadata[user_id]", user.id);
      form.set("metadata[sku_id]", app.sku_id);
      if (app.seller && app.seller.submission_id) {
        form.set("metadata[submission_id]", app.seller.submission_id);
        form.set("metadata[seller_user_id]", app.seller.seller_user_id);
      }

      try {
        const stripeRes = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
          method: "POST",
          headers: {
            authorization: `Bearer ${stripeKey}`,
            "content-type": "application/x-www-form-urlencoded",
            "idempotency-key": `openaw_${orderId}`,
          },
          body: form.toString(),
          signal: AbortSignal.timeout(10000),
        });
        const stripeJson = await stripeRes.json().catch(() => null);
        if (!stripeRes.ok || !stripeJson || !stripeJson.id || !stripeJson.url) {
          const msg = (stripeJson && stripeJson.error && stripeJson.error.message) || `Stripe returned HTTP ${stripeRes.status}`;
          return { err: errorResponse(502, "stripe_checkout_failed", `Could not start Stripe checkout: ${msg}`) };
        }
        stripeSessionId = String(stripeJson.id);
        checkoutUrl = String(stripeJson.url);
        checkoutMode = "stripe_checkout";
      } catch (e) {
        return { err: errorResponse(502, "stripe_unreachable", `Could not reach Stripe checkout: ${String((e && e.message) || e)}`) };
      }
    }

    await run(
      env,
      `INSERT INTO app_orders (id, user_id, app_slug, workspace_id, amount_cents, currency, billing_mode, stripe_session_id, status, requested_grants_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'usd', ?, ?, 'pending', ?, ?, ?)`,
      orderId,
      user.id,
      app.slug,
      ws.id,
      app.price_cents,
      app.billing_mode,
      stripeSessionId,
      JSON.stringify(grants),
      now,
      now
    );

    const order = await one(env, `SELECT * FROM app_orders WHERE id = ?`, orderId);
    return { order, stripeSessionId, checkoutUrl, checkoutMode, stripeConfigured };
  }

  // 7. POST /api/store/checkout — Create order + Stripe Checkout Session for paid apps
  if (p === "/api/store/checkout") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/store/checkout");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");
    if (env.RL_WRITE && rateLimit) await rateLimit(env.RL_WRITE, `store_checkout:${user.id}`);

    let body;
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }

    // Phase 4: Ask-Before-Spending Policy (Agent Purchase Guard)
    const agentCheck = detectAgentInitiated(req, body, user);
    if (agentCheck.isAgent) {
      return storeErr(
        403,
        "owner_approval_required",
        "Agents cannot spend money directly. Submit a purchase request via POST /api/store/purchase-requests for Workspace owner approval.",
        {
          agent_id: agentCheck.agentId,
          detected_via: agentCheck.via,
          purchase_request_endpoint: "/api/store/purchase-requests",
        }
      );
    }

    const requestedSlug = body && (body.app_slug || body.slug || body.app_id);
    const app = await resolveStoreApp(env, one, requestedSlug);
    if (!app) return errorResponse(404, "app_not_found", "App not found in openAW Store");
    if (app.price_cents <= 0) {
      return errorResponse(400, "free_app", `${app.name} is free — use POST /api/store/install directly.`);
    }

    await ensureAppStoreTables(env);
    const resolved = await resolveWs(user, body && body.workspace_id, { requireOwner: true });
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);
    const ws = resolved.workspace;

    const grants = normalizeGrantsInput(body || {}, app);
    const staged = await createPaidOrderAndCheckout({ user, ws, app, grants });
    if (staged.err) return staged.err;

    return json({
      ok: true,
      order: staged.order,
      workspace: ws,
      app,
      stripe_session_id: staged.stripeSessionId,
      checkout_url: staged.checkoutUrl,
      checkout_mode: staged.checkoutMode,
      stripe_configured: staged.stripeConfigured,
    }, 201);
  }

  // 8. GET /api/store/orders/:orderId — Poll checkout fulfillment status (order -> entitlement -> install)
  const orderMatch = /^\/api\/store\/orders\/([a-zA-Z0-9_-]{4,64})$/.exec(p);
  if (orderMatch) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/orders/:orderId");
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    await ensureAppStoreTables(env);
    const order = await one(env, `SELECT * FROM app_orders WHERE id = ? AND user_id = ?`, orderMatch[1], user.id);
    if (!order) return errorResponse(404, "order_not_found", "Order not found");

    const entitlement = await one(
      env,
      `SELECT * FROM app_entitlements WHERE workspace_id = ? AND app_slug = ?`,
      order.workspace_id,
      order.app_slug
    );
    const install = await one(
      env,
      `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ?`,
      order.workspace_id,
      order.app_slug
    );
    return json({ ok: true, order, entitlement, install });
  }

  // 9. POST /api/store/webhooks/stripe — Fail-closed, idempotent Stripe webhook fulfillment
  if (p === "/api/store/webhooks/stripe") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/store/webhooks/stripe");
    const secret = String((env && env.STRIPE_WEBHOOK_SECRET) || "").trim();
    if (!secret) {
      return errorResponse(503, "stripe_webhook_unconfigured", "STRIPE_WEBHOOK_SECRET is not configured");
    }
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).length > 128 * 1024) {
      return errorResponse(413, "too_large", "Stripe webhook payload too large");
    }

    const sigHeader = req.headers.get("stripe-signature") || "";
    const sigCheck = await verifyStripeWebhookSignature(secret, rawBody, sigHeader);
    if (!sigCheck.ok) {
      return errorResponse(401, "invalid_stripe_signature", `Invalid Stripe webhook signature (${sigCheck.reason})`);
    }

    let event;
    try {
      event = JSON.parse(rawBody || "{}");
    } catch {
      return errorResponse(400, "bad_json", "Invalid Stripe webhook JSON");
    }

    const eventId = String((event && event.id) || "").trim().slice(0, 128);
    const eventType = String((event && event.type) || "").trim();
    const obj = (event && event.data && event.data.object) || {};
    if (!eventId || !eventType) {
      return errorResponse(400, "invalid_stripe_event", "Stripe event id and type are required");
    }

    await ensureAppStoreTables(env);

    // Idempotency check BEFORE any state mutation
    const already = await one(
      env,
      `SELECT * FROM app_store_webhook_events WHERE event_id = ?`,
      eventId
    );
    if (already) {
      const inst = already.workspace_id && already.app_slug
        ? await one(env, `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ?`, already.workspace_id, already.app_slug)
        : null;
      const ent = already.workspace_id && already.app_slug
        ? await one(env, `SELECT * FROM app_entitlements WHERE workspace_id = ? AND app_slug = ?`, already.workspace_id, already.app_slug)
        : null;
      return json({
        ok: true,
        duplicate: true,
        idempotent: true,
        event_id: eventId,
        event_type: eventType,
        install: inst,
        entitlement: ent,
      });
    }

    const now = nowIso();
    const meta = (obj && obj.metadata) || {};

    // Resolve order / workspace / app context depending on Stripe event type
    let order = null;
    if (obj.id && eventType === "checkout.session.completed") {
      order = await one(env, `SELECT * FROM app_orders WHERE stripe_session_id = ?`, String(obj.id));
    }
    if (!order && (meta.order_id || obj.client_reference_id)) {
      order = await one(env, `SELECT * FROM app_orders WHERE id = ?`, String(meta.order_id || obj.client_reference_id));
    }
    if (!order && obj.subscription) {
      order = await one(env, `SELECT * FROM app_orders WHERE stripe_sub_id = ?`, String(obj.subscription));
    }
    if (!order && eventType === "customer.subscription.deleted" && obj.id) {
      order = await one(env, `SELECT * FROM app_orders WHERE stripe_sub_id = ?`, String(obj.id));
    }
    if (!order && eventType === "charge.refunded" && obj.id) {
      order = await one(env, `SELECT * FROM app_orders WHERE stripe_charge_id = ?`, String(obj.id));
    }

    let workspaceId = String((order && order.workspace_id) || meta.workspace_id || "").trim();
    let appSlug = String((order && order.app_slug) || meta.app_slug || "").trim().toLowerCase();
    let userId = String((order && order.user_id) || meta.user_id || "").trim();

    if ((!workspaceId || !appSlug) && (obj.subscription || (eventType === "customer.subscription.deleted" && obj.id))) {
      const subIdLookup = String(eventType === "customer.subscription.deleted" ? obj.id : obj.subscription);
      const entBySub = await one(env, `SELECT * FROM app_entitlements WHERE stripe_sub_id = ?`, subIdLookup);
      if (entBySub) {
        workspaceId = workspaceId || entBySub.workspace_id;
        appSlug = appSlug || entBySub.app_slug;
        userId = userId || entBySub.user_id;
      }
    }

    // Claim idempotency row atomically BEFORE mutating orders/entitlements/installs
    try {
      await run(
        env,
        `INSERT INTO app_store_webhook_events (event_id, event_type, order_id, workspace_id, app_slug, processed_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        eventId,
        eventType,
        (order && order.id) || String(meta.order_id || ""),
        workspaceId,
        appSlug,
        now
      );
    } catch (err) {
      if (/unique|constraint|primary key/i.test(String((err && err.message) || err || ""))) {
        return json({ ok: true, duplicate: true, idempotent: true, event_id: eventId, event_type: eventType });
      }
      throw err;
    }

    // Helper: record idempotent 80/20 payout split for approved third-party seller apps
    const recordSellerPayout = async ({ appObj, payoutOrderId, grossCents, currency = "usd" }) => {
      if (!appObj || !appObj.seller || !appObj.seller.submission_id) return null;
      const gross = Math.max(0, Math.round(Number(grossCents) || 0));
      if (gross <= 0 || !payoutOrderId) return null;
      const split = computeStoreRevShare(gross, appObj.seller.rev_share_seller_pct);
      const payId = newId("pay");
      await run(
        env,
        `INSERT INTO store_payout_ledger
         (id, order_id, submission_id, app_slug, seller_user_id, stripe_connect_account_id, gross_cents, seller_cents, platform_cents, currency, stripe_transfer_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'pending_transfer', ?)
         ON CONFLICT(order_id) DO NOTHING`,
        payId,
        payoutOrderId,
        appObj.seller.submission_id,
        appObj.slug,
        appObj.seller.seller_user_id,
        appObj.seller.stripe_connect_account_id || "",
        split.gross_cents,
        split.seller_cents,
        split.platform_cents,
        String(currency || "usd").toLowerCase(),
        now
      );
      return await one(env, `SELECT * FROM store_payout_ledger WHERE order_id = ?`, payoutOrderId);
    };

    if (eventType === "checkout.session.completed") {
      const app = await resolveStoreApp(env, one, appSlug);
      if (!app || !workspaceId || !userId) {
        return json({ ok: true, ignored: true, reason: "missing_app_or_workspace_metadata", event_id: eventId });
      }
      const subId = String(obj.subscription || "");
      const chargeId = String(obj.payment_intent || obj.charge || "");
      const amountCents = Number.isFinite(Number(obj.amount_total)) ? Math.round(Number(obj.amount_total)) : app.price_cents;
      const grants = normalizeGrantsInput(
        order ? parseJsonSafe(order.requested_grants_json, {}) : {},
        app
      );

      let orderId = order ? order.id : newId("ord");
      if (order) {
        await run(
          env,
          `UPDATE app_orders
           SET status = 'paid',
               amount_cents = ?,
               stripe_session_id = COALESCE(?, stripe_session_id),
               stripe_sub_id = CASE WHEN ? != '' THEN ? ELSE stripe_sub_id END,
               stripe_charge_id = CASE WHEN ? != '' THEN ? ELSE stripe_charge_id END,
               updated_at = ?
           WHERE id = ?`,
          amountCents,
          obj.id ? String(obj.id) : null,
          subId,
          subId,
          chargeId,
          chargeId,
          now,
          orderId
        );
      } else {
        await run(
          env,
          `INSERT INTO app_orders (id, user_id, app_slug, workspace_id, amount_cents, currency, billing_mode, stripe_session_id, stripe_sub_id, stripe_charge_id, status, requested_grants_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'usd', ?, ?, ?, ?, 'paid', ?, ?, ?)`,
          orderId,
          userId,
          app.slug,
          workspaceId,
          amountCents,
          app.billing_mode,
          obj.id ? String(obj.id) : null,
          subId,
          chargeId,
          JSON.stringify(grants),
          now,
          now
        );
      }

      const result = await fulfillInstallInD1(
        env,
        { one, run, newId, now },
        {
          userId,
          workspaceId,
          app,
          orderId,
          stripeSubId: subId,
          grants,
        }
      );

      const payout = await recordSellerPayout({
        appObj: app,
        payoutOrderId: orderId,
        grossCents: amountCents,
        currency: obj.currency || "usd",
      });

      return json({
        ok: true,
        duplicate: false,
        event_id: eventId,
        event_type: eventType,
        order_id: orderId,
        entitlement: result.entitlement,
        install: result.install,
        access_grants: result.access_grants,
        payout,
      });
    }

    if (eventType === "invoice.paid") {
      const app = await resolveStoreApp(env, one, appSlug);
      if (!app || !workspaceId) {
        return json({ ok: true, ignored: true, reason: "no_matching_subscription", event_id: eventId });
      }
      const subId = String(obj.subscription || "");
      const periodEnd = obj.period_end && Number.isFinite(Number(obj.period_end))
        ? new Date(Number(obj.period_end) * 1000).toISOString()
        : addDaysIso(now, 31);
      const result = await fulfillInstallInD1(
        env,
        { one, run, newId, now },
        {
          userId: userId || "stripe_billing",
          workspaceId,
          app,
          orderId: (order && order.id) || "",
          stripeSubId: subId,
          activeUntil: periodEnd,
        }
      );

      let payout = null;
      const invoiceAmount = Number.isFinite(Number(obj.amount_paid))
        ? Math.round(Number(obj.amount_paid))
        : (Number.isFinite(Number(obj.amount_total)) ? Math.round(Number(obj.amount_total)) : app.price_cents);
      if (app.seller && invoiceAmount > 0) {
        const isInitialSubInvoice = String(obj.billing_reason || "") === "subscription_create";
        const existingInitial = order && order.id
          ? await one(env, `SELECT * FROM store_payout_ledger WHERE order_id = ?`, order.id)
          : null;
        if (isInitialSubInvoice && existingInitial) {
          payout = existingInitial;
        } else {
          const payoutKey = !existingInitial && order && order.id
            ? order.id
            : (obj.id ? `inv_${String(obj.id)}` : `evt_${eventId}`);
          payout = await recordSellerPayout({
            appObj: app,
            payoutOrderId: payoutKey,
            grossCents: invoiceAmount,
            currency: obj.currency || "usd",
          });
        }
      }

      return json({
        ok: true,
        duplicate: false,
        event_id: eventId,
        event_type: eventType,
        entitlement: result.entitlement,
        install: result.install,
        payout,
      });
    }

    if (eventType === "charge.refunded" || eventType === "customer.subscription.deleted") {
      const nextStatus = eventType === "charge.refunded" ? "refunded" : "canceled";
      if (order) {
        await run(
          env,
          `UPDATE app_orders SET status = ?, updated_at = ? WHERE id = ?`,
          nextStatus,
          now,
          order.id
        );
      }
      if (workspaceId && appSlug) {
        await run(
          env,
          `UPDATE app_entitlements SET status = ?, updated_at = ? WHERE workspace_id = ? AND app_slug = ?`,
          nextStatus,
          now,
          workspaceId,
          appSlug
        );
        const inst = await one(
          env,
          `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ?`,
          workspaceId,
          appSlug
        );
        if (inst) {
          await run(
            env,
            `UPDATE app_installs SET status = 'locked', updated_at = ? WHERE id = ?`,
            now,
            inst.id
          );
          await run(
            env,
            `UPDATE app_access_grants SET revoked_at = ? WHERE install_id = ? AND revoked_at IS NULL`,
            now,
            inst.id
          );
        }
      }

      let reversedPayout = null;
      if (eventType === "charge.refunded") {
        const payoutOrderId = (order && order.id) || String(meta.order_id || "").trim();
        if (payoutOrderId) {
          await run(
            env,
            `UPDATE store_payout_ledger SET status = 'reversed' WHERE order_id = ? AND status != 'reversed'`,
            payoutOrderId
          );
          reversedPayout = await one(env, `SELECT * FROM store_payout_ledger WHERE order_id = ?`, payoutOrderId);
        } else if (appSlug) {
          const latestPayout = await one(
            env,
            `SELECT * FROM store_payout_ledger WHERE app_slug = ? AND status != 'reversed' ORDER BY created_at DESC LIMIT 1`,
            appSlug
          );
          if (latestPayout) {
            await run(env, `UPDATE store_payout_ledger SET status = 'reversed' WHERE id = ?`, latestPayout.id);
            reversedPayout = await one(env, `SELECT * FROM store_payout_ledger WHERE id = ?`, latestPayout.id);
          }
        }
      }

      const lockedEnt = workspaceId && appSlug
        ? await one(env, `SELECT * FROM app_entitlements WHERE workspace_id = ? AND app_slug = ?`, workspaceId, appSlug)
        : null;
      const lockedInst = workspaceId && appSlug
        ? await one(env, `SELECT * FROM app_installs WHERE workspace_id = ? AND app_slug = ?`, workspaceId, appSlug)
        : null;
      return json({
        ok: true,
        duplicate: false,
        event_id: eventId,
        event_type: eventType,
        status: nextStatus,
        data_preserved: true,
        entitlement: lockedEnt,
        install: lockedInst,
        payout: reversedPayout,
        payout_reversed: Boolean(reversedPayout && reversedPayout.status === "reversed"),
      });
    }

    return json({ ok: true, ignored: true, event_id: eventId, event_type: eventType });
  }

  // 10. PUT /api/store/installs/:installId/grants — Update data scopes & agent permissions
  const grantsMatch = /^\/api\/store\/installs\/([a-zA-Z0-9_-]{4,64})\/grants$/.exec(p);
  if (grantsMatch) {
    if (m !== "PUT" && m !== "POST") return errorResponse(405, "method_not_allowed", "Use PUT /api/store/installs/:installId/grants");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    let body;
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }

    await ensureAppStoreTables(env);
    const install = await one(env, `SELECT * FROM app_installs WHERE id = ?`, grantsMatch[1]);
    if (!install || install.status === "removed") {
      return errorResponse(404, "install_not_found", "Installed app not found");
    }

    const resolved = await resolveWs(user, install.workspace_id, { requireOwner: true });
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);

    const app = await resolveStoreApp(env, one, install.app_slug);
    const normalized = normalizeGrantsInput(body || {}, app);
    const now = nowIso();
    const updatedGrants = await replaceAccessGrants(env, run, newId, now, install.id, user.id, normalized);

    return json({
      ok: true,
      install_id: install.id,
      workspace_id: install.workspace_id,
      app_slug: install.app_slug,
      access_grants: updatedGrants,
    });
  }

  // 11. POST /api/store/installs/:installId/authorize — Phase 4 fail-closed runtime agent & data scope enforcement + audit log
  const authzMatch = /^\/api\/store\/installs\/([a-zA-Z0-9_-]{4,64})\/authorize$/.exec(p);
  if (authzMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/store/installs/:installId/authorize");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    let body;
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }

    const agentId = String((body && body.agent_id) || "").trim().toLowerCase();
    const dataScope = String((body && body.data_scope) || "").trim();
    const action = String((body && body.action) || "read").trim().toLowerCase();

    if (!agentId) return errorResponse(400, "missing_agent_id", "agent_id is required");
    if (!dataScope) return errorResponse(400, "missing_data_scope", "data_scope is required");
    if (!VALID_AUTHZ_ACTIONS.has(action)) {
      return errorResponse(400, "invalid_action", "action must be one of: read, write, execute");
    }

    await ensureAppStoreTables(env);
    const install = await one(env, `SELECT * FROM app_installs WHERE id = ?`, authzMatch[1]);
    if (!install) return errorResponse(404, "install_not_found", "Installed app not found");

    const resolved = await resolveWs(user, install.workspace_id);
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);

    const now = nowIso();
    const auditId = newId("aud");

    const writeAudit = async (decision, reason) => {
      await run(
        env,
        `INSERT INTO app_access_audit_log
         (id, install_id, workspace_id, app_slug, agent_id, data_scope, action, decision, reason, actor_user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        auditId,
        install.id,
        install.workspace_id,
        install.app_slug,
        agentId,
        dataScope,
        action,
        decision,
        reason,
        user.id,
        now
      );
    };

    // Check (a): install exists and status === "installed"
    if (install.status === "removed") {
      await writeAudit("deny", "install_removed");
      return storeErr(403, "install_removed", "This app has been removed from the Workspace.", {
        allowed: false,
        decision: "deny",
        reason: "install_removed",
        audit_id: auditId,
      });
    }

    // Check (b): active entitlement exists (paid app refunded/canceled -> 403 entitlement_locked)
    const entitlement = await one(
      env,
      `SELECT * FROM app_entitlements WHERE workspace_id = ? AND app_slug = ?`,
      install.workspace_id,
      install.app_slug
    );
    if (install.status !== "installed" || !isEntitlementActive(entitlement, now)) {
      await writeAudit("deny", "entitlement_locked");
      return storeErr(403, "entitlement_locked", "App access is locked because the entitlement is not active.", {
        allowed: false,
        decision: "deny",
        reason: "entitlement_locked",
        audit_id: auditId,
      });
    }

    // Check (c): explicit app_access_grants match for BOTH agent_id AND data_scope AND action mode
    const activeGrants = await loadActiveGrantsForInstall(env, all, install.id);
    const evalRes = evaluateRuntimeAccessGrants(activeGrants, agentId, dataScope, action);

    if (!evalRes.allowed) {
      await writeAudit("deny", evalRes.reason);
      return storeErr(
        403,
        "access_denied",
        `Access denied for agent "${agentId}" (${action}) on "${dataScope}" (${evalRes.reason}).`,
        {
          allowed: false,
          decision: "deny",
          reason: evalRes.reason,
          install_id: install.id,
          agent_id: agentId,
          data_scope: dataScope,
          action,
          audit_id: auditId,
          created_at: now,
        }
      );
    }

    await writeAudit("allow", evalRes.reason);
    return json({
      ok: true,
      allowed: true,
      decision: "allow",
      reason: evalRes.reason,
      install_id: install.id,
      workspace_id: install.workspace_id,
      app_slug: install.app_slug,
      agent_id: agentId,
      data_scope: dataScope,
      action,
      matched_grant_ids: evalRes.matched_grant_ids,
      audit_id: auditId,
      created_at: now,
    });
  }

  // 12. GET /api/store/installs/:installId/activity — Phase 4 chronological access audit log
  const activityMatch = /^\/api\/store\/installs\/([a-zA-Z0-9_-]{4,64})\/activity$/.exec(p);
  if (activityMatch) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/installs/:installId/activity");
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    await ensureAppStoreTables(env);
    const install = await one(env, `SELECT * FROM app_installs WHERE id = ?`, activityMatch[1]);
    if (!install) return errorResponse(404, "install_not_found", "Installed app not found");

    const resolved = await resolveWs(user, install.workspace_id);
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);

    const limitParam = Number(url.searchParams.get("limit") || 100);
    const limit = Math.min(200, Math.max(1, Number.isFinite(limitParam) ? Math.round(limitParam) : 100));
    const entries = await all(
      env,
      `SELECT id, install_id, workspace_id, app_slug, agent_id, data_scope, action, decision, reason, actor_user_id, created_at
       FROM app_access_audit_log
       WHERE install_id = ?
       ORDER BY created_at ASC, rowid ASC
       LIMIT ?`,
      install.id,
      limit
    );

    return json({
      ok: true,
      install_id: install.id,
      workspace_id: install.workspace_id,
      app_slug: install.app_slug,
      entries: entries || [],
      activity: entries || [],
    });
  }

  // 13. DELETE /api/store/installs/:installId — Remove app from Workspace (revokes grants & cancels subscription, keeps user data)
  const removeMatch = /^\/api\/store\/installs\/([a-zA-Z0-9_-]{4,64})$/.exec(p);
  if (removeMatch) {
    if (m !== "DELETE") return errorResponse(405, "method_not_allowed", "Use DELETE /api/store/installs/:installId");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    await ensureAppStoreTables(env);
    const install = await one(env, `SELECT * FROM app_installs WHERE id = ?`, removeMatch[1]);
    if (!install) return errorResponse(404, "install_not_found", "Installed app not found");

    const resolved = await resolveWs(user, install.workspace_id, { requireOwner: true });
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);

    const now = nowIso();
    await run(
      env,
      `UPDATE app_access_grants SET revoked_at = ? WHERE install_id = ? AND revoked_at IS NULL`,
      now,
      install.id
    );
    await run(
      env,
      `UPDATE app_installs SET status = 'removed', updated_at = ? WHERE id = ?`,
      now,
      install.id
    );
    const app = await resolveStoreApp(env, one, install.app_slug);
    if (app && app.billing_mode === "monthly") {
      await run(
        env,
        `UPDATE app_entitlements SET status = 'canceled', updated_at = ? WHERE workspace_id = ? AND app_slug = ? AND status = 'active'`,
        now,
        install.workspace_id,
        install.app_slug
      );
    }

    return json({
      ok: true,
      removed: true,
      install_id: install.id,
      app_slug: install.app_slug,
      workspace_id: install.workspace_id,
      subscription_canceled: Boolean(app && app.billing_mode === "monthly"),
      data_preserved: true,
      message: `${app ? app.name : install.app_slug} was removed from ${resolved.workspace.name}. Its access to your files and agents stopped right away, and your saved work remains intact.`,
    });
  }

  // 14. POST / GET /api/store/purchase-requests — Phase 4 Ask-Before-Spending owner approval workflow
  if (p === "/api/store/purchase-requests") {
    if (m === "GET" || m === "HEAD") {
      const { user, err } = await requireUser();
      if (err) return err;
      if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");
      await ensureAppStoreTables(env);
      const resolved = await resolveWs(user, url.searchParams.get("workspace_id") || "");
      if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);
      const rows = await all(
        env,
        `SELECT * FROM app_purchase_requests WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100`,
        resolved.workspace.id
      );
      return json({ ok: true, workspace: resolved.workspace, requests: rows || [] });
    }
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use GET or POST /api/store/purchase-requests");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    let body;
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }

    const requestedSlug = body && (body.app_slug || body.slug || body.app_id);
    const app = await resolveStoreApp(env, one, requestedSlug);
    if (!app) return errorResponse(404, "app_not_found", "App not found in openAW Store");

    await ensureAppStoreTables(env);
    const resolved = await resolveWs(user, body && body.workspace_id);
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);
    const ws = resolved.workspace;

    const agentId = String(req.headers.get("x-agent-id") || (body && body.agent_id) || "").trim().toLowerCase().slice(0, 64);
    const reason = String((body && body.reason) || "").trim().slice(0, 500);
    const grants = normalizeGrantsInput(body || {}, app);
    const prId = newId("preq");
    const now = nowIso();

    await run(
      env,
      `INSERT INTO app_purchase_requests
       (id, workspace_id, app_slug, requested_by_user_id, requested_by_agent_id, amount_cents, billing_mode, reason, requested_grants_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      prId,
      ws.id,
      app.slug,
      user.id,
      agentId,
      app.price_cents,
      app.billing_mode,
      reason,
      JSON.stringify(grants),
      now
    );

    const requestRow = await one(env, `SELECT * FROM app_purchase_requests WHERE id = ?`, prId);
    return json({ ok: true, request: requestRow, workspace: ws, app }, 201);
  }

  // 15. POST /api/store/purchase-requests/:id/approve (or /reject) — Owner-only approval of agent/member purchase requests
  const prDecisionMatch = /^\/api\/store\/purchase-requests\/([a-zA-Z0-9_-]{4,64})\/(approve|reject)$/.exec(p);
  if (prDecisionMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/store/purchase-requests/:id/approve");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    let body = {};
    try {
      const txt = await req.text();
      if (txt && txt.trim()) body = JSON.parse(txt);
    } catch {
      return errorResponse(400, "bad_json", "Invalid JSON body");
    }

    // Agents can NEVER approve their own purchase requests
    const agentCheck = detectAgentInitiated(req, body, user);
    if (agentCheck.isAgent) {
      return storeErr(403, "owner_approval_required", "Agents cannot approve purchase requests; a Workspace owner must approve.", {
        agent_id: agentCheck.agentId,
      });
    }

    await ensureAppStoreTables(env);
    const pr = await one(env, `SELECT * FROM app_purchase_requests WHERE id = ?`, prDecisionMatch[1]);
    if (!pr) return errorResponse(404, "purchase_request_not_found", "Purchase request not found");

    const resolved = await resolveWs(user, pr.workspace_id, { requireOwner: true });
    if (resolved.error) return errorResponse(resolved.error.status, resolved.error.code, resolved.error.message);

    if (pr.status !== "pending") {
      return errorResponse(409, "already_decided", `Purchase request is already ${pr.status}`);
    }

    const action = prDecisionMatch[2];
    const now = nowIso();
    const notes = String((body && body.notes) || "").trim().slice(0, 500);

    if (action === "reject") {
      await run(
        env,
        `UPDATE app_purchase_requests
         SET status = 'rejected', decided_by_user_id = ?, decision_notes = ?, decided_at = ?
         WHERE id = ?`,
        user.id,
        notes,
        now,
        pr.id
      );
      const updated = await one(env, `SELECT * FROM app_purchase_requests WHERE id = ?`, pr.id);
      return json({ ok: true, request: updated });
    }

    const app = await resolveStoreApp(env, one, pr.app_slug);
    if (!app) return errorResponse(404, "app_not_found", "App no longer available in openAW Store");

    const grants = normalizeGrantsInput(parseJsonSafe(pr.requested_grants_json, {}), app);
    let order = null;
    let checkoutUrl = null;
    let checkoutMode = null;
    let stripeSessionId = null;
    let install = null;
    let entitlement = null;

    if (app.price_cents > 0) {
      const staged = await createPaidOrderAndCheckout({ user, ws: resolved.workspace, app, grants });
      if (staged.err) return staged.err;
      order = staged.order;
      checkoutUrl = staged.checkoutUrl;
      checkoutMode = staged.checkoutMode;
      stripeSessionId = staged.stripeSessionId;
    } else {
      const freeRes = await fulfillInstallInD1(
        env,
        { one, run, newId, now },
        { userId: user.id, workspaceId: resolved.workspace.id, app, orderId: "", grants }
      );
      install = freeRes.install;
      entitlement = freeRes.entitlement;
    }

    await run(
      env,
      `UPDATE app_purchase_requests
       SET status = 'approved', decided_by_user_id = ?, decision_notes = ?, order_id = ?, decided_at = ?
       WHERE id = ?`,
      user.id,
      notes,
      (order && order.id) || "",
      now,
      pr.id
    );
    const updated = await one(env, `SELECT * FROM app_purchase_requests WHERE id = ?`, pr.id);

    return json({
      ok: true,
      request: updated,
      order,
      checkout_url: checkoutUrl,
      checkout_mode: checkoutMode,
      stripe_session_id: stripeSessionId,
      install,
      entitlement,
    });
  }

  // 16. POST /api/store/sellers/submit — Phase 5 external seller app submission (starts pending_review)
  if (p === "/api/store/sellers/submit") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/store/sellers/submit");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");
    if (env.RL_WRITE && rateLimit) await rateLimit(env.RL_WRITE, `store_seller_submit:${user.id}`);

    let body;
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }

    const slug = String((body && body.slug) || "").trim().toLowerCase();
    const name = String((body && body.name) || "").trim();
    const tagline = String((body && body.tagline) || "").trim();
    const description = String((body && body.description) || "").trim().slice(0, 2000);
    const category = String((body && body.category) || "Community").trim().slice(0, 40) || "Community";
    const sellerName = String((body && body.seller_name) || user.name || user.login || "Seller").trim().slice(0, 80);
    const launchUrlRaw = String((body && body.launch_url) || "").trim();
    const connectAcct = String((body && body.stripe_connect_account_id) || "").trim();

    if (!/^[a-z0-9][a-z0-9-]{2,48}$/.test(slug)) {
      return errorResponse(400, "invalid_slug", "Slug must be 3–49 lowercase letters, numbers, or hyphens");
    }
    if (STORE_APPS_BY_SLUG.has(slug) || RESERVED_SELLER_SLUGS.has(slug)) {
      return errorResponse(409, "slug_reserved", `Slug "${slug}" is reserved or already taken`);
    }
    if (name.length < 2 || name.length > 80) {
      return errorResponse(400, "invalid_name", "App name must be 2–80 characters");
    }
    if (tagline.length < 5 || tagline.length > 160) {
      return errorResponse(400, "invalid_tagline", "Tagline must be 5–160 characters");
    }

    let parsedLaunch;
    try {
      parsedLaunch = new URL(launchUrlRaw);
    } catch {
      return errorResponse(400, "invalid_launch_url", "launch_url must be a valid HTTPS URL");
    }
    if (parsedLaunch.protocol !== "https:" || !parsedLaunch.hostname) {
      return errorResponse(400, "invalid_launch_url", "launch_url must use https:// with a valid host");
    }

    const priceCentsRaw = Number(body && body.price_cents !== undefined ? body.price_cents : 0);
    if (!Number.isFinite(priceCentsRaw) || !Number.isInteger(priceCentsRaw) || priceCentsRaw < 0 || priceCentsRaw > 1000000) {
      return errorResponse(400, "invalid_price", "price_cents must be a non-negative integer (0 to 1000000)");
    }
    let billingInterval = String((body && body.billing_interval) || (priceCentsRaw === 0 ? "free" : "monthly")).trim().toLowerCase();
    if (!["free", "monthly", "one_time"].includes(billingInterval)) {
      return errorResponse(400, "invalid_billing_interval", "billing_interval must be free, monthly, or one_time");
    }
    if (priceCentsRaw === 0) billingInterval = "free";
    else if (billingInterval === "free") {
      return errorResponse(400, "invalid_billing_interval", "Paid apps must use monthly or one_time billing_interval");
    }

    if (connectAcct && !/^acct_[A-Za-z0-9]{6,64}$/.test(connectAcct)) {
      return errorResponse(400, "invalid_stripe_connect_account", "stripe_connect_account_id must look like acct_...");
    }

    const rawPerms = Array.isArray(body && body.requested_permissions) ? body.requested_permissions : [];
    const cleanedPerms = [...new Set(
      rawPerms
        .map((s) => String(s || "").trim())
        .filter((s) => VALID_DATA_SCOPE_IDS.has(s) || isValidCustomDataScope(s))
    )];

    await ensureAppStoreTables(env);
    const existing = await one(env, `SELECT id FROM store_seller_submissions WHERE slug = ?`, slug);
    if (existing) {
      return errorResponse(409, "slug_taken", `An app with slug "${slug}" has already been submitted`);
    }

    const subId = newId("subm");
    const now = nowIso();
    await run(
      env,
      `INSERT INTO store_seller_submissions
       (id, seller_user_id, seller_name, slug, name, tagline, description, category, price_cents, billing_interval, launch_url, requested_permissions_json, stripe_connect_account_id, rev_share_seller_pct, rev_share_platform_pct, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 80, 20, 'pending_review', ?, ?)`,
      subId,
      user.id,
      sellerName,
      slug,
      name,
      tagline,
      description,
      category,
      priceCentsRaw,
      billingInterval,
      parsedLaunch.toString(),
      JSON.stringify(cleanedPerms),
      connectAcct,
      now,
      now
    );

    const submission = await one(env, `SELECT * FROM store_seller_submissions WHERE id = ?`, subId);
    return json({ ok: true, submission }, 201);
  }

  // 17. GET /api/store/sellers/submissions — Seller's own submissions (or all submissions including pending queue for admin)
  if (p === "/api/store/sellers/submissions") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/sellers/submissions");
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    await ensureAppStoreTables(env);
    const admin = isStoreAdmin(user, env, deps);
    const mineOnly = url.searchParams.get("mine") === "1";
    const statusFilter = String(url.searchParams.get("status") || "").trim().toLowerCase();
    const validStatuses = new Set(["pending_review", "approved", "rejected", "suspended"]);

    let rows;
    if (admin && !mineOnly) {
      if (statusFilter && validStatuses.has(statusFilter)) {
        rows = await all(
          env,
          `SELECT * FROM store_seller_submissions WHERE status = ? ORDER BY created_at DESC LIMIT 200`,
          statusFilter
        );
      } else {
        rows = await all(env, `SELECT * FROM store_seller_submissions ORDER BY created_at DESC LIMIT 200`);
      }
    } else if (statusFilter && validStatuses.has(statusFilter)) {
      rows = await all(
        env,
        `SELECT * FROM store_seller_submissions WHERE seller_user_id = ? AND status = ? ORDER BY created_at DESC LIMIT 100`,
        user.id,
        statusFilter
      );
    } else {
      rows = await all(
        env,
        `SELECT * FROM store_seller_submissions WHERE seller_user_id = ? ORDER BY created_at DESC LIMIT 100`,
        user.id
      );
    }

    return json({ ok: true, is_admin: admin, submissions: rows || [] });
  }

  // 18. POST /api/store/sellers/submissions/:id/review — Admin-gated review queue (approve | reject | suspend)
  const reviewMatch = /^\/api\/store\/sellers\/submissions\/([a-zA-Z0-9_-]{4,64})\/review$/.exec(p);
  if (reviewMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/store/sellers/submissions/:id/review");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    if (!isStoreAdmin(user, env, deps)) {
      return errorResponse(403, "admin_required", "Only openAW Store admins can review seller submissions");
    }

    let body;
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }

    const decision = String((body && body.decision) || "").trim().toLowerCase();
    const statusMap = { approve: "approved", reject: "rejected", suspend: "suspended" };
    const nextStatus = statusMap[decision];
    if (!nextStatus) {
      return errorResponse(400, "invalid_decision", "decision must be one of: approve, reject, suspend");
    }
    const notes = String((body && body.notes) || "").trim().slice(0, 1000);

    await ensureAppStoreTables(env);
    const sub = await one(env, `SELECT * FROM store_seller_submissions WHERE id = ?`, reviewMatch[1]);
    if (!sub) return errorResponse(404, "submission_not_found", "Seller submission not found");

    const now = nowIso();
    await run(
      env,
      `UPDATE store_seller_submissions
       SET status = ?, review_notes = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
       WHERE id = ?`,
      nextStatus,
      notes,
      user.login || user.id,
      now,
      now,
      sub.id
    );

    const updated = await one(env, `SELECT * FROM store_seller_submissions WHERE id = ?`, sub.id);
    return json({
      ok: true,
      submission: updated,
      published_app: updated && updated.status === "approved" ? submissionRowToStoreApp(updated) : null,
    });
  }

  // 19. GET /api/store/sellers/payouts — Seller 80/20 earnings ledger & payout status
  if (p === "/api/store/sellers/payouts") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/store/sellers/payouts");
    const { user, err } = await requireUser();
    if (err) return err;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "App Store database unavailable");

    await ensureAppStoreTables(env);
    const admin = isStoreAdmin(user, env, deps);
    const showAll = admin && url.searchParams.get("all") === "1";

    const payouts = showAll
      ? await all(env, `SELECT * FROM store_payout_ledger ORDER BY created_at DESC LIMIT 200`)
      : await all(
          env,
          `SELECT * FROM store_payout_ledger WHERE seller_user_id = ? ORDER BY created_at DESC LIMIT 200`,
          user.id
        );

    let totalGross = 0;
    let totalSeller = 0;
    let totalPlatform = 0;
    let reversedCents = 0;
    for (const row of payouts || []) {
      if (row.status === "reversed") {
        reversedCents += Number(row.gross_cents || 0);
      } else {
        totalGross += Number(row.gross_cents || 0);
        totalSeller += Number(row.seller_cents || 0);
        totalPlatform += Number(row.platform_cents || 0);
      }
    }

    return json({
      ok: true,
      is_admin: admin,
      rev_share: { seller_pct: 80, platform_pct: 20 },
      summary: {
        payout_count: (payouts || []).length,
        total_gross_cents: totalGross,
        total_seller_cents: totalSeller,
        total_platform_cents: totalPlatform,
        reversed_cents: reversedCents,
      },
      payouts: payouts || [],
    });
  }

  return null;
}
