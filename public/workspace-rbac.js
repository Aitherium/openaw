/* openAW Workspace Apps, AitherRBAC, Invite Automation & Paid App Access ($2.99) UI
 * Strict CSP: ZERO inline scripts, ZERO inline event handlers, ZERO raw HTML injection,
 * ZERO hardcoded hex colors — pure DOM createElement/textContent + Aitherium Obsidian tokens.
 * Responsive <1024px & <720px. Exposes window.OpenAWWorkspaceRBAC.
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-wsrbac-styles";
  var ALL_PERMISSIONS = [
    { id: "apps:use", label: "Use Apps" },
    { id: "apps:manage", label: "Manage Apps & Pricing" },
    { id: "members:invite", label: "Invite Members" },
    { id: "roles:manage", label: "Manage Roles" },
    { id: "billing:manage", label: "Manage Billing" },
    { id: "directory:sync", label: "AitherDirectory Sync" },
  ];
  var BUILTIN_ROLES = { owner: true, admin: true, member: true, guest: true };
  var CATEGORY_ORDER = [
    "All",
    "Core OS & Search",
    "Identity, Directory, Mail & Security",
    "Creative, Commerce & Engine",
    "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    "Workspace Custom",
  ];

  // Canonical w/aitherium production manifest (mirrors src/aitherium-dogfood-catalog.js)
  // used for 1-click "Sync Production Aitherium Catalog" fallback when seed route is absent.
  var AITHERIUM_PRODUCTION_MANIFEST = {
    apps: [
      { slug: "homeos", name: "HomeOS", kind: "app", category: "Core OS & Search", url: "https://home.aitherium.com", access_mode: "public", allowed_roles: [], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Free $0 · Core OS", icon: "HM", status: "live", description: "Local-first personal AI HomeOS (Hearth) — always $0 free, sovereign desktop and home assistant." },
      { slug: "aitheros", name: "AitherOS", kind: "app", category: "Core OS & Search", url: "https://aither.aitherium.com", access_mode: "members", allowed_roles: ["owner", "core-eng", "operator", "partner", "beta-tester"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Living OS", icon: "AO", status: "live", description: "Sovereign multi-agent operating system, Living Desktop, encrypted Relay, and persistent team workspace." },
      { slug: "a30-search", name: "a30.sh Search", kind: "service", category: "Core OS & Search", url: "https://a30.sh", access_mode: "public", allowed_roles: [], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Search", icon: "30", status: "live", description: "Sovereign AI web search, 12-specialist A2A deep research, and one-line installer registry." },
      { slug: "opencopilot", name: "OpenCopilot", kind: "app", category: "Core OS & Search", url: "https://opencopilot.dev", access_mode: "public", allowed_roles: [], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Dev Copilot", icon: "OC", status: "live", description: "Open-source sovereign coding copilot and dev environment pack powered by local AitherZeal-35B and Fusion." },
      { slug: "openaw", name: "openAW", kind: "app", category: "Core OS & Search", url: "https://www.openaw.org", access_mode: "public", allowed_roles: [], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Hub", icon: "AW", status: "live", description: "Open Access World — search, Deep Research, workspaces, installable apps, and open communities." },
      { slug: "aithermesh", name: "AitherMesh", kind: "service", category: "Core OS & Search", url: "https://www.openaw.org/mesh", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Sovereign Mesh", icon: "AM", status: "live", description: "Multi-plane WireGuard overlay, Headscale per-device RBAC, one-way trusts, and instant kill-switch control plane." },
      { slug: "fairies", name: "FAIRIES", kind: "service", category: "Core OS & Search", url: "https://fairies.space", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator", "partner"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · HPC Cluster", icon: "FR", status: "live", description: "FAIRIES distributed sovereign HPC compute cluster and multi-node AI inference fabric." },
      { slug: "aionyn", name: "Aionyn / AitherIdentity", kind: "service", category: "Identity, Directory, Mail & Security", url: "https://aionyn.com", access_mode: "public", allowed_roles: [], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · OIDC SSO", icon: "AI", status: "live", description: "Unified Aitherium OIDC/PKCE SSO, passkeys, Lockbox vault, and cross-property identity claims." },
      { slug: "aitherdirectory", name: "AitherDirectory", kind: "service", category: "Identity, Directory, Mail & Security", url: "https://idp.aitherium.com/identity", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Directory RBAC", icon: "AD", status: "live", description: "Sovereign identity directory (LDAP/HTTP) syncing canonical workspace roles, member bindings, and app entitlements." },
      { slug: "aithermail", name: "AitherMail", kind: "app", category: "Identity, Directory, Mail & Security", url: "https://mail.aitherium.com", access_mode: "members", allowed_roles: ["owner", "core-eng", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Sovereign Mail", icon: "ML", status: "live", description: "Zero-config sovereign workspace email and MailCore SMTP gateway with Decision-Card outbound gates." },
      { slug: "aithersecurity", name: "AitherSecurity / Threat Intel", kind: "service", category: "Identity, Directory, Mail & Security", url: "https://app.aitherium.com/microsec", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · MicroSec SOC", icon: "MS", status: "live", description: "Zero-libc Awzeal MicroSec runtime, Threat Intel classifier, Autonomous SOC, and Ed25519 awseal verification." },
      { slug: "aitherbench", name: "AitherBench", kind: "service", category: "Identity, Directory, Mail & Security", url: "https://agentvs.ai", access_mode: "public", allowed_roles: [], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Benchmarks", icon: "AB", status: "live", description: "Reproducible Harbor coding-agent and SecBench security-agent benchmark leaderboard on AgentVS.AI." },
      { slug: "eusyra-studio", name: "Iris / Eusyra Studio", kind: "app", category: "Creative, Commerce & Engine", url: "https://eusyra.com", access_mode: "paid", allowed_roles: ["owner", "core-eng", "beta-tester", "app-customer"], price_cents: 299, currency: "USD", billing_interval: "monthly", auto_role_id: "app-customer", badge: "Creator Tier · $2.99/mo", icon: "ES", status: "live", description: "Unified Iris and Eusyra Creator Studio for art, film, music, and $2.99 creator packs (engine built into aitheros-iris)." },
      { slug: "aithershop", name: "AitherShop", kind: "app", category: "Creative, Commerce & Engine", url: "https://shop.aitherium.com", access_mode: "public", allowed_roles: [], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · Storefront", icon: "SH", status: "live", description: "Canonical Stripe storefront, Aither Pass, license issuance, and self-serve SKU provisioning." },
      { slug: "plutus", name: "Plutus", kind: "app", category: "Creative, Commerce & Engine", url: "https://plutus.aitherium.com", access_mode: "roles", allowed_roles: ["owner", "core-eng", "beta-tester"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Preview · Markets", icon: "PL", status: "preview", description: "Sovereign markets intelligence, news catalysts, world-model forecasting, and co-pilot Decision Cards." },
      { slug: "darkmatter-engine", name: "DarkMatter Engine", kind: "service", category: "Creative, Commerce & Engine", url: "https://darkmatter-core.agentvs.ai/nyc", access_mode: "roles", allowed_roles: ["owner", "core-eng", "partner", "beta-tester"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · 3D Engine", icon: "DM", status: "live", description: "Clean-room 3D engineering physics, procedural OSM Earth worlds, and embodied VRM simulation engine." },
      { slug: "salescompel", name: "SalesCompel", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://crm.aitherium.com", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator", "partner"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · OccupySaaS CRM", icon: "SC", status: "live", description: "Apache-2.0 clean-room Salesforce CRM replacement for deals, accounts, SOQL, and GTM pipelines." },
      { slug: "servidora", name: "Servidora", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://servidora.aitherium.com", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · OccupySaaS ITSM", icon: "SV", status: "live", description: "Apache-2.0 clean-room ServiceNow-compatible ITSM and Help Desk with SLAs, flows, and AI triage." },
      { slug: "sophidora", name: "Sophidora", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://sophidora.aitherium.com", access_mode: "members", allowed_roles: ["owner", "core-eng", "operator", "partner", "beta-tester"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · OccupySaaS Wiki", icon: "SP", status: "live", description: "Apache-2.0 clean-room Confluence-compatible Team Wiki and Knowledge Base with SHA-256 revision history." },
      { slug: "gidora", name: "Gidora", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://www.openaw.org/#c=__tasks__", access_mode: "members", allowed_roles: ["owner", "core-eng", "operator", "beta-tester"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Preview · OccupySaaS Issues", icon: "GD", status: "preview", description: "Apache-2.0 clean-room Jira-compatible issue tracker, sprint boards, and JQL automation (UprizeOS Preview)." },
      { slug: "zeroauthy", name: "ZeroAuthy", kind: "service", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://zeroauthy.aitherium.com/admin/", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Live · OccupySaaS IdP", icon: "ZA", status: "live", description: "Apache-2.0 clean-room Auth0 OIDC, SAML, and MFA identity provider with openAW Space RBAC sync." },
      { slug: "serenehr", name: "SereneHR", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://www.openaw.org/#c=__serenehr__", access_mode: "roles", allowed_roles: ["owner", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Preview · OccupySaaS HR", icon: "HR", status: "preview", description: "Apache-2.0 clean-room BambooHR-compatible directory, org chart, PTO approvals, and onboarding (Preview)." },
      { slug: "datawell", name: "Datawell", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://www.openaw.org/#c=__datawell__", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Preview · OccupySaaS Lakehouse", icon: "DW", status: "preview", description: "Apache-2.0 clean-room Databricks-compatible Unity Catalog, read-only SQL sandbox, and notebooks (Preview)." },
      { slug: "whisperwell", name: "Whisperwell", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://www.openaw.org/#c=__whisperwell__", access_mode: "members", allowed_roles: ["owner", "core-eng", "operator", "partner", "beta-tester"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Preview · OccupySaaS Chat", icon: "WW", status: "preview", description: "Apache-2.0 clean-room Zulip-compatible topic-threaded team chat and AitherRelay federation (Preview)." },
      { slug: "greetwell", name: "Greetwell", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://www.openaw.org/#c=__greetwell__", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator", "partner"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Preview · OccupySaaS Support", icon: "GW", status: "preview", description: "Apache-2.0 clean-room Intercom-compatible customer support inbox, contacts, and Help Center (Preview)." },
      { slug: "signxline", name: "SignXLine", kind: "app", category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)", url: "https://www.openaw.org/#c=__docs__", access_mode: "roles", allowed_roles: ["owner", "operator", "partner"], price_cents: 0, currency: "USD", billing_interval: "one_time", auto_role_id: "", badge: "Preview · OccupySaaS eSign", icon: "SX", status: "preview", description: "Apache-2.0 clean-room DocuSign-compatible e-signature envelopes and sealed PDF audit trails (Preview)." },
    ],
    roles: [
      { slug: "core-eng", name: "Core Engineering", priority: 85, color: "accent", description: "Core AitherOS and OccupySaaS engineers.", permissions: ["apps:use", "apps:manage", "members:invite"], app_grants: { homeos: ["view", "use", "admin"], aitheros: ["view", "use", "admin"], aithermesh: ["view", "use", "admin"], aitherdirectory: ["view", "use", "admin"], aithersecurity: ["view", "use", "admin"], "eusyra-studio": ["view", "use", "admin"], plutus: ["view", "use", "admin"], "darkmatter-engine": ["view", "use", "admin"], servidora: ["view", "use", "admin"], sophidora: ["view", "use", "admin"], zeroauthy: ["view", "use", "admin"], datawell: ["view", "use", "admin"] } },
      { slug: "operator", name: "Operator", priority: 75, color: "violet", description: "Fleet, identity, ITSM, HR, and support operators.", permissions: ["apps:use", "members:invite"], app_grants: { homeos: ["view", "use"], aitheros: ["view", "use"], aithermesh: ["view", "use", "admin"], aitherdirectory: ["view", "use", "admin"], aithermail: ["view", "use", "admin"], aithersecurity: ["view", "use", "admin"], servidora: ["view", "use", "admin"], zeroauthy: ["view", "use", "admin"], serenehr: ["view", "use", "admin"], greetwell: ["view", "use", "admin"], signxline: ["view", "use", "admin"] } },
      { slug: "partner", name: "Partner", priority: 50, color: "info", description: "Verified field partners and publishers.", permissions: ["apps:use"], app_grants: { homeos: ["view", "use"], aitheros: ["view", "use"], fairies: ["view", "use"], "darkmatter-engine": ["view", "use"], salescompel: ["view", "use"], sophidora: ["view", "use"], whisperwell: ["view", "use"], greetwell: ["view", "use"], signxline: ["view", "use"] } },
      { slug: "beta-tester", name: "Beta Tester", priority: 40, color: "ok", description: "Early-access testers dogfooding preview apps.", permissions: ["apps:use"], app_grants: { homeos: ["view", "use"], aitheros: ["view", "use"], "eusyra-studio": ["view", "use"], plutus: ["view", "use"], "darkmatter-engine": ["view", "use"], sophidora: ["view", "use"], gidora: ["view", "use"], whisperwell: ["view", "use"] } },
      { slug: "app-customer", name: "App Customer", priority: 30, color: "amber", description: "Auto-assigned role for $2.99 creator-tier subscribers.", permissions: ["apps:use"], app_grants: { homeos: ["view", "use"], "a30-search": ["view", "use"], opencopilot: ["view", "use"], openaw: ["view", "use"], aionyn: ["view", "use"], aitherbench: ["view", "use"], aithershop: ["view", "use"], "eusyra-studio": ["view", "use"] } },
    ],
    invite_rules: [
      { name: "Aitherium Staff Email Auto-Role", trigger_kind: "email_domain", match_value: "aitherium.com", assign_role_ids: ["core-eng"], grant_app_slugs: ["aitheros", "aithermesh", "aitherdirectory", "aithersecurity", "servidora", "sophidora"], enabled: true },
      { name: "Aionyn Operators Group Sync", trigger_kind: "aionyn_group", match_value: "aitherium:operators", assign_role_ids: ["operator"], grant_app_slugs: ["aithermesh", "aithermail", "aithersecurity", "servidora", "zeroauthy"], enabled: true },
      { name: "Aionyn Field Partners Group", trigger_kind: "aionyn_group", match_value: "aitherium:partners", assign_role_ids: ["partner"], grant_app_slugs: ["aitheros", "salescompel", "sophidora", "signxline"], enabled: true },
      { name: "Community Beta Preview Join", trigger_kind: "any_join", match_value: "*", assign_role_ids: ["beta-tester"], grant_app_slugs: ["homeos", "openaw", "a30-search", "opencopilot", "aitherbench", "sophidora", "gidora", "whisperwell"], enabled: true },
    ],
    resources: [
      { kind: "mesh", slug: "aithermesh-primary", name: "AitherMesh Sovereign Control Plane", ref_id: "pln_aitherium_primary", endpoint_url: "https://www.openaw.org/mesh", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], required_permission: "connect", metadata: { dns_domain: "aither.mesh", onboarding_cmd: "adk mesh join" } },
      { kind: "mesh", slug: "aithermesh-discovery", name: "AitherMesh Endpoint Discovery", ref_id: "pln_aitherium_discovery", endpoint_url: "https://mesh.aitherium.com/mesh/headscale-endpoint.json", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator", "partner"], required_permission: "view", metadata: { role: "discovery" } },
      { kind: "agent", slug: "aither", name: "Aither (Core Sovereign Orchestrator)", ref_id: "agent:aither", endpoint_url: "https://mcp.aitherium.com/mcp", access_mode: "members", allowed_roles: ["owner", "core-eng", "operator", "partner", "beta-tester"], required_permission: "invoke", metadata: { division: "core" } },
      { kind: "agent", slug: "demiurge", name: "Demiurge (Code Forge & Engineering Agent)", ref_id: "agent:demiurge", endpoint_url: "https://mcp.aitherium.com/mcp", access_mode: "roles", allowed_roles: ["owner", "core-eng"], required_permission: "invoke", metadata: { division: "core" } },
      { kind: "agent", slug: "atlas", name: "Atlas (Infrastructure & Fleet Ops Agent)", ref_id: "agent:atlas", endpoint_url: "https://mcp.aitherium.com/mcp", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], required_permission: "invoke", metadata: { division: "core" } },
      { kind: "agent", slug: "iris", name: "Iris (Creative & Eusyra Studio Agent)", ref_id: "agent:iris", endpoint_url: "https://eusyra.com", access_mode: "paid", allowed_roles: ["owner", "core-eng", "beta-tester", "app-customer"], required_permission: "invoke", metadata: { division: "specialists" } },
      { kind: "agent", slug: "lyra", name: "Lyra (Deep Research & Verification Agent)", ref_id: "agent:lyra", endpoint_url: "https://a30.sh", access_mode: "members", allowed_roles: ["owner", "core-eng", "operator", "partner", "beta-tester"], required_permission: "invoke", metadata: { division: "specialists" } },
      { kind: "agent", slug: "athena", name: "Athena (MicroSec & Threat Intel Agent)", ref_id: "agent:athena", endpoint_url: "https://app.aitherium.com/microsec", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], required_permission: "invoke", metadata: { division: "specialists" } },
      { kind: "device", slug: "awnix-appliance-fleet", name: "awnix Sovereign Appliance Fleet", ref_id: "device:awnix-fleet", endpoint_url: "https://www.openaw.org/mesh", access_mode: "roles", allowed_roles: ["owner", "core-eng", "operator"], required_permission: "connect", metadata: { os: "awnix-bootc" } },
    ],
  };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === "className") node.className = String(v);
        else if (k === "text") node.textContent = String(v);
        else if (k === "value") node.value = String(v);
        else if (k === "checked") node.checked = Boolean(v);
        else if (k === "disabled") node.disabled = Boolean(v);
        else if (k === "selected") node.selected = Boolean(v);
        else if (k.indexOf("on") === 0 && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, v === true ? "" : String(v));
        }
      }
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c === undefined || c === null || c === false) continue;
        node.appendChild(
          typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c
        );
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function safeHref(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    if (s.indexOf("/") === 0 && s.indexOf("//") !== 0) return s;
    if (/^https:\/\//i.test(s)) return s;
    return "";
  }

  function formatPriceCents(cents, currency, interval) {
    var n = Number(cents || 0);
    if (!Number.isFinite(n) || n <= 0) return "$0 Free";
    var cur = String(currency || "USD").toUpperCase();
    var sym = cur === "USD" ? "$" : (cur + " ");
    var amt = (n / 100).toFixed(2);
    var suffix = interval === "monthly" ? "/mo" : "";
    return sym + amt + suffix;
  }

  function formatAccessBadge(app) {
    var mode = String((app && app.access_mode) || "members").toLowerCase();
    var cents = Number((app && app.price_cents) || 0);
    var interval = String((app && app.billing_interval) || "one_time").toLowerCase();
    if (mode === "paid" && cents > 0) {
      return {
        label: "Paid " + formatPriceCents(cents, app.currency, interval),
        tone: "gold",
      };
    }
    if (mode === "public") return { label: "Public", tone: "ok" };
    if (mode === "roles") return { label: "Role-Gated", tone: "violet" };
    return { label: "Members", tone: "info" };
  }

  function ensureStyles() {
    if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
    var css = [
      ".wrb{padding:16px 18px 28px;max-width:1160px;margin:0 auto;color:var(--ink);box-sizing:border-box}",
      ".wrb.compact{padding:10px 0 8px}",
      ".wrb *{box-sizing:border-box}",
      ".wrb-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:14px 16px;border-radius:14px;background:var(--paper);border:1px solid var(--line);margin-bottom:14px}",
      ".wrb-title{margin:0;font-size:17px;font-weight:800;letter-spacing:-.02em;color:var(--ink)}",
      ".wrb-sub{margin:4px 0 0;font-size:12.5px;line-height:1.45;color:var(--muted);max-width:68ch}",
      ".wrb-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--line)}",
      ".wrb-tab{border:1px solid var(--line);background:var(--sheet);color:var(--muted);border-radius:10px;padding:7px 12px;font-size:12.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px}",
      ".wrb-tab:hover{color:var(--ink);border-color:var(--accent)}",
      ".wrb-tab.on{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}",
      ".wrb-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}",
      ".wrb-chip-btn{border:1px solid var(--line);background:var(--sheet);color:var(--muted);border-radius:999px;padding:5px 10px;font-size:11.5px;font-weight:600;cursor:pointer}",
      ".wrb-chip-btn.on,.wrb-chip-btn:hover{border-color:var(--accent);color:var(--ink);background:var(--surface-2)}",
      ".wrb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px}",
      ".wrb-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}",
      ".wrb-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}",
      ".wrb-card{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0}",
      ".wrb-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap}",
      ".wrb-card h4{margin:0;font-size:14px;font-weight:750;color:var(--ink)}",
      ".wrb-icon{width:30px;height:30px;border-radius:8px;background:var(--sheet);border:1px solid var(--line);display:grid;place-items:center;font:700 11px var(--mono);color:var(--accent);flex:none}",
      ".wrb-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}",
      ".wrb-row-end{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end}",
      ".wrb-mb8{margin-bottom:8px}",
      ".wrb-col{display:flex;flex-direction:column;gap:6px;min-width:0}",
      ".wrb-sec{margin-bottom:16px}",
      ".wrb-sec-title{margin:0 0 8px;font:700 11.5px var(--mono);text-transform:uppercase;letter-spacing:.09em;color:var(--muted)}",
      ".wrb-badge{font:600 11px var(--mono);padding:2px 8px;border-radius:999px;border:1px solid var(--line);background:var(--sheet);color:var(--muted);white-space:nowrap}",
      ".wrb-badge.ok{color:var(--ok);border-color:var(--emerald-line,var(--line-strong));background:var(--ok-soft)}",
      ".wrb-badge.info{color:var(--info);border-color:var(--line-strong);background:var(--info-soft)}",
      ".wrb-badge.violet{color:var(--violet);border-color:var(--violet-line,var(--line-strong));background:var(--violet-soft)}",
      ".wrb-badge.gold{color:var(--gold);border-color:var(--gold-line,var(--line-strong));background:var(--gold-soft)}",
      ".wrb-badge.err{color:var(--err);border-color:var(--berry-line,var(--line-strong));background:var(--danger-soft)}",
      ".wrb-btn{background:var(--accent);color:var(--on-accent);border:1px solid var(--accent);border-radius:9px;padding:7px 12px;font-size:12px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}",
      ".wrb-btn:disabled{opacity:.5;cursor:not-allowed}",
      ".wrb-btn-gold{background:var(--gold-soft);color:var(--gold);border:1px solid var(--gold-line,var(--line-strong));border-radius:9px;padding:7px 12px;font-size:12px;font-weight:750;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}",
      ".wrb-btn-sec{background:var(--sheet);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}",
      ".wrb-btn-sec:hover{border-color:var(--accent)}",
      ".wrb-btn-danger{background:var(--danger-soft);color:var(--err);border:1px solid var(--berry-line,var(--line-strong));border-radius:9px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer}",
      ".wrb-input,.wrb-select,.wrb-textarea{background:var(--sheet);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:7px 10px;font-size:12.5px;min-width:0;width:100%}",
      ".wrb-textarea{min-height:60px;resize:vertical;font-family:inherit}",
      ".wrb-label{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--muted);min-width:0}",
      ".wrb-check{display:inline-flex;align-items:center;gap:6px;padding:5px 9px;border-radius:8px;border:1px solid var(--line);background:var(--sheet);font-size:12px;color:var(--ink);cursor:pointer}",
      ".wrb-notice{padding:10px 12px;border-radius:10px;margin-bottom:12px;font-size:12.5px;background:var(--sheet);border:1px solid var(--accent);color:var(--ink);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}",
      ".wrb-notice.err{border-color:var(--err);background:var(--danger-soft);color:var(--err)}",
      ".wrb-table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:var(--paper)}",
      ".wrb-table{width:100%;border-collapse:collapse;font-size:12px;min-width:520px}",
      ".wrb-table th,.wrb-table td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}",
      ".wrb-table th{font:600 10.5px var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--muted);background:var(--sheet)}",
      ".wrb-code{font:11.5px/1.4 var(--mono);background:var(--code-bg,var(--sheet));border:1px solid var(--line);border-radius:8px;padding:7px 10px;color:var(--ink-2,var(--ink));word-break:break-all}",
      ".wrb-fine{margin:0;font-size:12px;line-height:1.45;color:var(--muted)}",
      ".wrb-empty{padding:16px;border-radius:10px;border:1px dashed var(--line);color:var(--muted);font-size:12.5px;text-align:center}",
      "@media(max-width:1024px){.wrb-grid-3{grid-template-columns:repeat(2,minmax(0,1fr))}.wrb-grid-2{grid-template-columns:1fr}}",
      "@media(max-width:720px){.wrb{padding:12px 10px 24px}.wrb-grid,.wrb-grid-3{grid-template-columns:minmax(0,1fr)}.wrb-tabs{flex-wrap:nowrap;overflow-x:auto;max-width:100%}.wrb-tab{flex:0 0 auto;min-height:40px}.wrb-input,.wrb-select,.wrb-textarea{font-size:16px;min-height:42px}}",
    ].join("\n");
    document.head.appendChild(el("style", { id: STYLE_ID, text: css }));
  }

  async function apiReq(method, path, body) {
    var opt = {
      method: method,
      credentials: "same-origin",
      headers: { accept: "application/json" },
    };
    if (method !== "GET" && method !== "HEAD") {
      opt.headers["x-openaw-csrf"] = "1";
      if (body !== undefined) {
        opt.headers["content-type"] = "application/json";
        opt.body = JSON.stringify(body);
      }
    }
    var res = await fetch(path, opt);
    var data = null;
    try { data = await res.json(); } catch (_) { data = {}; }
    return { ok: res.ok, status: res.status, data: data || {} };
  }

  async function apiJson(method, path, body) {
    var r = await apiReq(method, path, body);
    if (!r.ok) {
      var msg = (r.data && r.data.error && r.data.error.message) || ("HTTP " + r.status);
      var err = new Error(msg);
      err.status = r.status;
      err.payload = r.data;
      throw err;
    }
    return r.data;
  }

  function copyToClipboard(text, notify) {
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { notify("Copied to clipboard.", false); },
        function () { notify("Copy failed — copy the link manually.", true); }
      );
    } else {
      notify("Copy the invite URL from the box above.", false);
    }
  }

  function slugifyLocal(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  }

  function categoryOfApp(app) {
    var cfg = (app && app.config && typeof app.config === "object") ? app.config : {};
    if (cfg.category) return String(cfg.category);
    return "Workspace Custom";
  }

  function isPreviewApp(app) {
    var cfg = (app && app.config && typeof app.config === "object") ? app.config : {};
    if (String(cfg.status || "").toLowerCase() === "preview") return true;
    return /preview/i.test(String((app && app.badge) || ""));
  }

  function mountWorkspaceRbac(container, opts) {
    if (!container || !opts || !opts.slug) return;
    ensureStyles();

    var slug = String(opts.slug).toLowerCase();
    var wsEnc = encodeURIComponent(slug);
    var projectName = String(opts.projectName || slug);
    var isLead = Boolean(opts.isLead);
    var signedIn = Boolean(opts.signedIn);
    var compact = Boolean(opts.compact);

    var st = {
      tab: opts.initialTab || "apps", // apps | roles | invites
      loading: true,
      busy: false,
      notice: "",
      noticeErr: false,
      category: "All",
      apps: [],
      canManageWorld: isLead,
      roles: [],
      members: [],
      invites: [],
      inviteRules: [],
      resources: [],
      resourceFilter: "all",
      resourceAccessChecks: Object.create(null),
      showResourceForm: false,
      editingResourceId: "",
      resourceForm: {
        kind: "device",
        name: "",
        slug: "",
        ref_id: "",
        endpoint_url: "",
        access_mode: "roles",
        required_permission: "connect",
        allowed_roles: [],
      },
      // Workspace security freeze & audit log (#35 #5)
      externalFrozen: false,
      freezeReason: "",
      freezeReasonInput: "",
      auditEvents: [],
      // View As Role / Member Simulator (#35 #3)
      simMode: "role", // role | login
      simRole: "",
      simLogin: "",
      simResult: null,
      directorySync: null,
      accessChecks: Object.create(null),
      checkoutResult: null,
      entitlementsApp: "",
      entitlementsList: [],
      entCompLogin: "",
      // Add / Edit App Form state
      showAppForm: false,
      editingAppId: "",
      appForm: {
        name: "",
        slug: "",
        kind: "app",
        category: "Workspace Custom",
        url: "",
        description: "",
        access_mode: "members",
        allowed_roles: [],
        price_usd: "0.00",
        billing_interval: "monthly",
        auto_role_id: "",
      },
      // Create / Edit Role Form state
      editingRoleId: "",
      roleForm: {
        name: "",
        slug: "",
        description: "",
        priority: "50",
        permissions: ["apps:use"],
        app_grants: Object.create(null),
      },
      // Member role assignment state
      selectedMember: "",
      memberRoleInfo: null,
      memberSelectedRoles: [],
      // Invite creation state
      invBaseRole: "contributor",
      invMaxUses: "5",
      invExpiresDays: "7",
      invAutoRoles: [],
      invAutoApps: [],
      freshInviteUrl: "",
      // Invite rule builder state
      ruleForm: {
        name: "",
        trigger_kind: "email_domain",
        match_value: "",
        assign_role_ids: [],
        grant_app_slugs: [],
      },
    };

    function notify(msg, isErr) {
      st.notice = msg || "";
      st.noticeErr = Boolean(isErr);
      render();
    }

    function resetAppForm() {
      st.editingAppId = "";
      st.appForm = {
        name: "",
        slug: "",
        kind: "app",
        category: "Workspace Custom",
        url: "",
        description: "",
        access_mode: "members",
        allowed_roles: [],
        price_usd: "0.00",
        billing_interval: "monthly",
        auto_role_id: "",
      };
    }

    function resetRoleForm() {
      st.editingRoleId = "";
      st.roleForm = {
        name: "",
        slug: "",
        description: "",
        priority: "50",
        permissions: ["apps:use"],
        app_grants: Object.create(null),
      };
    }

    function resetResourceForm() {
      st.editingResourceId = "";
      st.resourceForm = {
        kind: "device",
        name: "",
        slug: "",
        ref_id: "",
        endpoint_url: "",
        access_mode: "roles",
        required_permission: "connect",
        allowed_roles: [],
      };
    }

    async function loadAll() {
      st.loading = true;
      render();
      try {
        var reqs = [
          apiReq("GET", "/api/projects/" + wsEnc + "/apps"),
          apiReq("GET", "/api/workspaces/" + wsEnc + "/roles"),
          apiReq("GET", "/api/workspaces/" + wsEnc + "/resources"),
        ];
        if (signedIn && isLead) {
          reqs.push(apiReq("GET", "/api/workspaces/" + wsEnc + "/invite-rules"));
          reqs.push(apiReq("GET", "/api/projects/" + wsEnc + "/invites"));
          reqs.push(apiReq("GET", "/api/projects/" + wsEnc + "/members"));
          reqs.push(apiReq("GET", "/api/workspaces/" + wsEnc + "/directory-sync"));
          reqs.push(apiReq("GET", "/api/workspaces/" + wsEnc + "/rbac-audit?limit=50"));
        }
        var res = await Promise.all(reqs);
        if (res[0] && res[0].ok) {
          st.apps = Array.isArray(res[0].data.apps) ? res[0].data.apps : [];
          if (res[0].data.can_manage_world !== undefined) {
            st.canManageWorld = Boolean(res[0].data.can_manage_world);
          }
        }
        if (res[1] && res[1].ok) {
          st.roles = Array.isArray(res[1].data.roles) ? res[1].data.roles : [];
          if (res[1].data.external_frozen !== undefined) {
            st.externalFrozen = Boolean(res[1].data.external_frozen);
          }
        }
        if (res[2] && res[2].ok) {
          st.resources = Array.isArray(res[2].data.resources) ? res[2].data.resources : [];
        }
        if (res[3] && res[3].ok) {
          st.inviteRules = Array.isArray(res[3].data.rules) ? res[3].data.rules : [];
        }
        if (res[4] && res[4].ok) {
          st.invites = Array.isArray(res[4].data.invites) ? res[4].data.invites : [];
        }
        if (res[5] && res[5].ok) {
          st.members = Array.isArray(res[5].data.members) ? res[5].data.members : [];
        }
        if (res[6] && res[6].ok) {
          st.directorySync = res[6].data;
        }
        if (res[7] && res[7].ok) {
          var ad = res[7].data || {};
          st.auditEvents = Array.isArray(ad.events) ? ad.events
            : (Array.isArray(ad.audit) ? ad.audit : (Array.isArray(ad.entries) ? ad.entries : []));
          if (ad.external_frozen !== undefined) {
            st.externalFrozen = Boolean(ad.external_frozen);
          }
          if (ad.freeze_reason || ad.reason) {
            st.freezeReason = String(ad.freeze_reason || ad.reason || "");
          }
        }
      } catch (err) {
        st.notice = (err && err.message) || "Failed to load Workspace RBAC data.";
        st.noticeErr = true;
      } finally {
        st.loading = false;
        render();
      }
    }

    async function checkAppAccess(appSlug) {
      try {
        var r = await apiReq("GET", "/api/workspaces/" + wsEnc + "/apps/" + encodeURIComponent(appSlug) + "/access");
        st.accessChecks[appSlug] = r.data || { allowed: r.ok, reason: r.ok ? "allowed" : ("http_" + r.status) };
        render();
      } catch (err) {
        notify((err && err.message) || "Access check failed.", true);
      }
    }

    async function startCheckout(app) {
      if (!signedIn) {
        if (typeof opts.onSignIn === "function") { opts.onSignIn(); return; }
        window.location.href = "/auth/aitherium/start?next=" + encodeURIComponent(window.location.pathname + window.location.hash);
        return;
      }
      st.busy = true;
      render();
      try {
        var data = await apiJson(
          "POST",
          "/api/workspaces/" + wsEnc + "/apps/" + encodeURIComponent(app.slug) + "/checkout",
          { provider: "aionyn" }
        );
        st.checkoutResult = Object.assign({ app_name: app.name, app_slug: app.slug }, data);
        notify("Checkout session created for " + app.name + " (" + formatPriceCents(app.price_cents, app.currency, app.billing_interval) + "). Access unlocks automatically after verified payment.", false);
      } catch (err) {
        notify((err && err.message) || "Checkout session could not be created.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function openEntitlements(appSlug) {
      st.entitlementsApp = appSlug;
      st.entitlementsList = [];
      st.entCompLogin = "";
      render();
      try {
        var data = await apiJson("GET", "/api/workspaces/" + wsEnc + "/apps/" + encodeURIComponent(appSlug) + "/entitlements");
        st.entitlementsList = Array.isArray(data.entitlements) ? data.entitlements : [];
        render();
      } catch (err) {
        notify((err && err.message) || "Could not load app entitlements.", true);
      }
    }

    async function grantCompEntitlement(appSlug) {
      var login = String(st.entCompLogin || "").trim().replace(/^@+/, "");
      if (!login) { notify("Enter a member handle to grant access.", true); return; }
      st.busy = true;
      render();
      try {
        await apiJson("POST", "/api/workspaces/" + wsEnc + "/apps/" + encodeURIComponent(appSlug) + "/entitlements", {
          member_login: login,
          source: "owner_grant",
        });
        st.entCompLogin = "";
        notify("Granted entitlement for @" + login + " on " + appSlug + ".", false);
        await openEntitlements(appSlug);
      } catch (err) {
        notify((err && err.message) || "Could not grant entitlement.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function revokeEntitlement(appSlug, login) {
      st.busy = true;
      render();
      try {
        await apiJson("DELETE", "/api/workspaces/" + wsEnc + "/apps/" + encodeURIComponent(appSlug) + "/entitlements/" + encodeURIComponent(login));
        notify("Revoked entitlement for @" + login + " on " + appSlug + ".", false);
        await openEntitlements(appSlug);
      } catch (err) {
        notify((err && err.message) || "Could not revoke entitlement.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function saveAppForm(ev) {
      ev.preventDefault();
      var f = st.appForm;
      var name = String(f.name || "").trim();
      var appSlug = slugifyLocal(f.slug || name);
      var urlVal = safeHref(f.url);
      if (name.length < 2) { notify("App name must be at least 2 characters.", true); return; }
      if (f.url && !urlVal) { notify("App URL must start with https:// or /.", true); return; }
      var parsedUsd = Number(f.price_usd || "0");
      var priceCents = f.access_mode === "paid" && Number.isFinite(parsedUsd) && parsedUsd > 0
        ? Math.round(parsedUsd * 100)
        : 0;
      if (f.access_mode === "paid" && priceCents <= 0) {
        notify("Set a price greater than $0.00 (for example $2.99) for Paid mode.", true);
        return;
      }
      var payload = {
        name: name,
        slug: appSlug,
        kind: f.kind || "app",
        url: urlVal,
        description: String(f.description || "").trim(),
        scope: "world",
        access_mode: f.access_mode || "members",
        allowed_roles: Array.isArray(f.allowed_roles) ? f.allowed_roles.slice() : [],
        price_cents: priceCents,
        currency: "USD",
        billing_interval: f.billing_interval || "monthly",
        auto_role_id: String(f.auto_role_id || "").trim(),
        config: { category: f.category || "Workspace Custom", status: "live" },
      };
      st.busy = true;
      render();
      try {
        if (st.editingAppId) {
          await apiJson("PATCH", "/api/projects/" + wsEnc + "/apps/" + encodeURIComponent(st.editingAppId), payload);
          notify("Updated access and pricing for " + name + ".", false);
        } else {
          await apiJson("POST", "/api/projects/" + wsEnc + "/apps", payload);
          notify("Added " + name + " to w/" + slug + ".", false);
        }
        st.showAppForm = false;
        resetAppForm();
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not save app.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function syncAitheriumCatalog() {
      if (!st.canManageWorld) { notify("Only workspace owners/leads can sync the production catalog.", true); return; }
      st.busy = true;
      render();
      try {
        var direct = await apiReq("POST", "/api/workspaces/" + wsEnc + "/seed-aitherium", {});
        if (direct.ok) {
          var d = direct.data || {};
          var s = (d.seeded && typeof d.seeded === "object") ? d.seeded : d;
          notify(
            "Synced Aitherium Production Catalog (" + (s.apps_total || AITHERIUM_PRODUCTION_MANIFEST.apps.length) + " apps, " +
            (s.roles_total || 6) + " roles, " + (s.invite_rules_total || 4) + " invite rules, " +
            (s.resources_total || AITHERIUM_PRODUCTION_MANIFEST.resources.length) + " resources).",
            false
          );
          await loadAll();
          return;
        }
        if (direct.status !== 404 && direct.status !== 405) {
          throw new Error((direct.data && direct.data.error && direct.data.error.message) || ("Sync failed (" + direct.status + ")"));
        }
        // Fallback: idempotently upsert missing items through the canonical REST routes.
        var existingApps = Object.create(null);
        st.apps.forEach(function (a) { existingApps[String(a.slug || "").toLowerCase()] = true; });
        var existingRoles = Object.create(null);
        st.roles.forEach(function (r) { existingRoles[String(r.slug || "").toLowerCase()] = true; });
        var existingRules = Object.create(null);
        st.inviteRules.forEach(function (r) {
          existingRules[String(r.trigger_kind || "").toLowerCase() + ":" + String(r.match_value || "").toLowerCase()] = true;
        });
        var existingResources = Object.create(null);
        st.resources.forEach(function (r) {
          existingResources[String(r.kind || "").toLowerCase() + ":" + String(r.slug || "").toLowerCase()] = true;
        });

        var addedRoles = 0;
        var addedApps = 0;
        var addedRules = 0;
        var addedResources = 0;

        for (var rIdx = 0; rIdx < AITHERIUM_PRODUCTION_MANIFEST.roles.length; rIdx++) {
          var role = AITHERIUM_PRODUCTION_MANIFEST.roles[rIdx];
          if (existingRoles[role.slug]) continue;
          var rRes = await apiReq("POST", "/api/workspaces/" + wsEnc + "/roles", role);
          if (rRes.ok) addedRoles += 1;
        }
        for (var aIdx = 0; aIdx < AITHERIUM_PRODUCTION_MANIFEST.apps.length; aIdx++) {
          var app = AITHERIUM_PRODUCTION_MANIFEST.apps[aIdx];
          if (existingApps[app.slug]) continue;
          var aRes = await apiReq("POST", "/api/projects/" + wsEnc + "/apps", {
            slug: app.slug,
            name: app.name,
            kind: app.kind,
            url: app.url,
            badge: app.badge,
            icon: app.icon,
            description: app.description,
            scope: "world",
            access_mode: app.access_mode,
            allowed_roles: app.allowed_roles,
            price_cents: app.price_cents,
            currency: app.currency,
            billing_interval: app.billing_interval,
            auto_role_id: app.auto_role_id,
            config: { category: app.category, status: app.status, dogfood_catalog: "aitherium-production-v1" },
          });
          if (aRes.ok) addedApps += 1;
        }
        for (var iIdx = 0; iIdx < AITHERIUM_PRODUCTION_MANIFEST.invite_rules.length; iIdx++) {
          var rule = AITHERIUM_PRODUCTION_MANIFEST.invite_rules[iIdx];
          var rk = rule.trigger_kind + ":" + rule.match_value.toLowerCase();
          if (existingRules[rk]) continue;
          var iRes = await apiReq("POST", "/api/workspaces/" + wsEnc + "/invite-rules", rule);
          if (iRes.ok) addedRules += 1;
        }
        for (var mIdx = 0; mIdx < AITHERIUM_PRODUCTION_MANIFEST.resources.length; mIdx++) {
          var resItem = AITHERIUM_PRODUCTION_MANIFEST.resources[mIdx];
          var resKey = resItem.kind + ":" + resItem.slug;
          if (existingResources[resKey]) continue;
          var mRes = await apiReq("POST", "/api/workspaces/" + wsEnc + "/resources", resItem);
          if (mRes.ok) addedResources += 1;
        }
        notify("Synced w/" + slug + ": +" + addedApps + " apps, +" + addedRoles + " roles, +" + addedRules + " invite rules, +" + addedResources + " resources.", false);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Production catalog sync failed.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function saveRoleForm(ev) {
      ev.preventDefault();
      var f = st.roleForm;
      var name = String(f.name || "").trim();
      var roleSlug = slugifyLocal(f.slug || name);
      if (name.length < 2) { notify("Role name must be at least 2 characters.", true); return; }
      var grantsClean = {};
      var resGrantsClean = {};
      Object.keys(f.app_grants || {}).forEach(function (appSlug) {
        var list = (f.app_grants[appSlug] || []).filter(Boolean);
        if (!list.length) return;
        grantsClean[appSlug] = list;
        if (appSlug.indexOf("device:") === 0 || appSlug.indexOf("agent:") === 0 || appSlug.indexOf("mesh:") === 0) {
          resGrantsClean[appSlug] = list;
        }
      });
      var payload = {
        name: name,
        slug: roleSlug,
        description: String(f.description || "").trim(),
        priority: Number(f.priority || 50) || 50,
        permissions: Array.isArray(f.permissions) ? f.permissions.slice() : [],
        app_grants: grantsClean,
        resource_grants: resGrantsClean,
      };
      st.busy = true;
      render();
      try {
        if (st.editingRoleId) {
          await apiJson("PATCH", "/api/workspaces/" + wsEnc + "/roles/" + encodeURIComponent(st.editingRoleId), payload);
          notify("Updated role " + name + ".", false);
        } else {
          await apiJson("POST", "/api/workspaces/" + wsEnc + "/roles", payload);
          notify("Created custom role " + name + ".", false);
        }
        resetRoleForm();
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not save role.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function deleteRole(role) {
      if (BUILTIN_ROLES[role.slug] || role.is_builtin) return;
      st.busy = true;
      render();
      try {
        await apiJson("DELETE", "/api/workspaces/" + wsEnc + "/roles/" + encodeURIComponent(role.id || role.slug));
        notify("Deleted role " + role.name + ".", false);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not delete role.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function loadMemberRoles(login) {
      var clean = String(login || "").trim().replace(/^@+/, "");
      st.selectedMember = clean;
      if (!clean) { st.memberRoleInfo = null; st.memberSelectedRoles = []; render(); return; }
      try {
        var data = await apiJson("GET", "/api/workspaces/" + wsEnc + "/members/" + encodeURIComponent(clean) + "/roles");
        st.memberRoleInfo = data;
        st.memberSelectedRoles = (data.assigned_roles || []).map(function (r) {
          return typeof r === "string" ? r : (r.slug || r.role_id || r.id);
        }).filter(Boolean);
        render();
      } catch (err) {
        notify((err && err.message) || "Could not load roles for @" + clean + ".", true);
      }
    }

    async function saveMemberRoles() {
      var clean = String(st.selectedMember || "").trim().replace(/^@+/, "");
      if (!clean) { notify("Select or enter a member handle first.", true); return; }
      st.busy = true;
      render();
      try {
        var data = await apiJson("PUT", "/api/workspaces/" + wsEnc + "/members/" + encodeURIComponent(clean) + "/roles", {
          role_ids: st.memberSelectedRoles.slice(),
        });
        st.memberRoleInfo = data;
        notify("Updated roles for @" + clean + ".", false);
      } catch (err) {
        notify((err && err.message) || "Could not update member roles.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function createInviteLink(ev) {
      ev.preventDefault();
      st.busy = true;
      render();
      try {
        var maxUses = st.invMaxUses === "unlimited" ? null : (Number(st.invMaxUses || 5) || 5);
        var data = await apiJson("POST", "/api/projects/" + wsEnc + "/invites", {
          role: st.invBaseRole || "contributor",
          max_uses: maxUses,
          expires_in_days: Number(st.invExpiresDays || 7) || 7,
          auto_role_ids: st.invAutoRoles.slice(),
          auto_app_slugs: st.invAutoApps.slice(),
        });
        var tok = (data && data.invite && data.invite.token) || (data && data.token) || "";
        var url = (data && (data.invite_url || data.url)) || (tok ? ("https://www.openaw.org/invite/" + encodeURIComponent(tok)) : "");
        st.freshInviteUrl = url;
        notify("Created invite link with auto-role automation.", false);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not create invite link.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function revokeInvite(invId) {
      st.busy = true;
      render();
      try {
        await apiJson("DELETE", "/api/projects/" + wsEnc + "/invites/" + encodeURIComponent(invId));
        notify("Revoked invite link.", false);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not revoke invite.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function createInviteRule(ev) {
      ev.preventDefault();
      var f = st.ruleForm;
      var matchVal = String(f.match_value || "").trim();
      if (f.trigger_kind !== "any_join" && !matchVal) {
        notify("Provide a match value (e.g. invite token, example.org domain, or Aionyn group).", true);
        return;
      }
      if (!f.assign_role_ids.length && !f.grant_app_slugs.length) {
        notify("Select at least one role or app to auto-assign.", true);
        return;
      }
      st.busy = true;
      render();
      try {
        await apiJson("POST", "/api/workspaces/" + wsEnc + "/invite-rules", {
          name: String(f.name || "").trim() || ("Auto-role on " + f.trigger_kind),
          trigger_kind: f.trigger_kind,
          match_value: f.trigger_kind === "any_join" ? (matchVal || "*") : matchVal,
          assign_role_ids: f.assign_role_ids.slice(),
          grant_app_slugs: f.grant_app_slugs.slice(),
          enabled: true,
        });
        st.ruleForm = { name: "", trigger_kind: "email_domain", match_value: "", assign_role_ids: [], grant_app_slugs: [] };
        notify("Created invite auto-role rule.", false);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not create invite rule.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function deleteInviteRule(ruleId) {
      st.busy = true;
      render();
      try {
        await apiJson("DELETE", "/api/workspaces/" + wsEnc + "/invite-rules/" + encodeURIComponent(ruleId));
        notify("Deleted invite rule.", false);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not delete invite rule.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function saveResourceForm(ev) {
      ev.preventDefault();
      var f = st.resourceForm;
      var name = String(f.name || "").trim();
      var resSlug = slugifyLocal(f.slug || name);
      if (name.length < 2) { notify("Resource name must be at least 2 characters.", true); return; }
      var ep = String(f.endpoint_url || "").trim();
      if (ep && !/^https:\/\//i.test(ep)) {
        notify("Endpoint URL must be a valid https:// URL.", true);
        return;
      }
      var payload = {
        kind: f.kind || "device",
        name: name,
        slug: resSlug,
        ref_id: String(f.ref_id || "").trim(),
        endpoint_url: ep,
        access_mode: f.access_mode || "roles",
        required_permission: f.required_permission || (f.kind === "agent" ? "invoke" : "connect"),
        allowed_roles: Array.isArray(f.allowed_roles) ? f.allowed_roles.slice() : [],
      };
      st.busy = true;
      render();
      try {
        if (st.editingResourceId) {
          await apiJson("PATCH", "/api/workspaces/" + wsEnc + "/resources/" + encodeURIComponent(st.editingResourceId), payload);
          notify("Updated " + f.kind + " resource " + name + ".", false);
        } else {
          await apiJson("POST", "/api/workspaces/" + wsEnc + "/resources", payload);
          notify("Registered " + f.kind + " " + name + " into w/" + slug + ".", false);
        }
        st.showResourceForm = false;
        resetResourceForm();
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not save workspace resource.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function toggleResourceKillswitch(item) {
      var nextState = !Boolean(item.killswitch_active);
      st.busy = true;
      render();
      try {
        await apiJson("POST", "/api/workspaces/" + wsEnc + "/resources/" + encodeURIComponent(item.id) + "/killswitch", {
          active: nextState,
        });
        notify((nextState ? "Kill-switch ENGAGED (fail-closed) on " : "Resumed ") + item.name + ".", nextState);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not toggle kill-switch.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function checkResourceAccess(item) {
      try {
        var action = encodeURIComponent(item.required_permission || "view");
        var r = await apiReq("GET", "/api/workspaces/" + wsEnc + "/resources/" + encodeURIComponent(item.id) + "/access?action=" + action);
        st.resourceAccessChecks[item.id] = r.data || { allowed: r.ok, reason: r.ok ? "allowed" : ("http_" + r.status) };
        render();
      } catch (err) {
        notify((err && err.message) || "Resource access check failed.", true);
      }
    }

    async function deleteResource(item) {
      st.busy = true;
      render();
      try {
        await apiJson("DELETE", "/api/workspaces/" + wsEnc + "/resources/" + encodeURIComponent(item.id));
        notify("Removed " + item.kind + " " + item.name + ".", false);
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not remove resource.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function runAccessMatrixSimulation(ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      var qs = "";
      if (st.simMode === "login") {
        var loginClean = String(st.simLogin || "").trim().replace(/^@+/, "");
        if (!loginClean) { notify("Select or enter a member handle to simulate.", true); return; }
        qs = "as_login=" + encodeURIComponent(loginClean);
      } else {
        var roleClean = String(st.simRole || (st.roles[0] && st.roles[0].slug) || "").trim();
        if (!roleClean) { notify("Select a role to simulate.", true); return; }
        st.simRole = roleClean;
        qs = "as_role=" + encodeURIComponent(roleClean);
      }
      st.busy = true;
      render();
      try {
        var data = await apiJson("GET", "/api/workspaces/" + wsEnc + "/access-matrix?" + qs);
        st.simResult = data;
        if (data && data.external_frozen !== undefined) {
          st.externalFrozen = Boolean(data.external_frozen);
        }
        notify("Simulated effective access for " + (data.subject_label || qs) + ".", false);
      } catch (err) {
        notify((err && err.message) || "Could not simulate access matrix.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function toggleExternalFreeze() {
      var nextFrozen = !Boolean(st.externalFrozen);
      st.busy = true;
      render();
      try {
        var data = await apiJson("POST", "/api/workspaces/" + wsEnc + "/freeze-external", {
          frozen: nextFrozen,
          reason: String(st.freezeReasonInput || "").trim() || (nextFrozen ? "Emergency freeze engaged by workspace admin" : "External access resumed"),
        });
        st.externalFrozen = data && data.external_frozen !== undefined ? Boolean(data.external_frozen) : nextFrozen;
        st.freezeReason = String((data && (data.reason || data.freeze_reason)) || st.freezeReasonInput || "");
        st.freezeReasonInput = "";
        notify(
          st.externalFrozen
            ? "Emergency Freeze ENGAGED — non-admin and external access is now blocked fail-closed (403)."
            : "External access OPEN — normal workspace RBAC restored.",
          st.externalFrozen
        );
        await loadAll();
      } catch (err) {
        notify((err && err.message) || "Could not toggle external access freeze.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function refreshAuditLog() {
      st.busy = true;
      render();
      try {
        var data = await apiJson("GET", "/api/workspaces/" + wsEnc + "/rbac-audit?limit=50");
        st.auditEvents = Array.isArray(data.events) ? data.events
          : (Array.isArray(data.audit) ? data.audit : (Array.isArray(data.entries) ? data.entries : []));
        if (data.external_frozen !== undefined) {
          st.externalFrozen = Boolean(data.external_frozen);
        }
        notify("Refreshed immutable RBAC audit log (" + st.auditEvents.length + " events).", false);
      } catch (err) {
        notify((err && err.message) || "Could not refresh audit log.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    function toggleInArray(arr, value) {
      var idx = arr.indexOf(value);
      if (idx >= 0) arr.splice(idx, 1);
      else arr.push(value);
    }

    function renderAppsTab(root) {
      // Action bar
      var bar = el("div", { className: "wrb-row wrb-sec" });
      if (st.canManageWorld) {
        bar.appendChild(el("button", {
          type: "button",
          className: "wrb-btn",
          disabled: st.busy,
          text: st.showAppForm ? "Close App Form" : "+ Add App / Set Access & Price ($2.99)",
          onClick: function () {
            if (st.showAppForm) { st.showAppForm = false; resetAppForm(); }
            else { resetAppForm(); st.showAppForm = true; }
            render();
          },
        }));
      }
      if (slug === "aitherium" && st.canManageWorld) {
        bar.appendChild(el("button", {
          type: "button",
          className: "wrb-btn-gold",
          "data-wsrbac-sync-aitherium": "1",
          disabled: st.busy,
          text: st.busy ? "Syncing…" : "Sync Production Aitherium Catalog",
          onClick: syncAitheriumCatalog,
        }));
      }
      bar.appendChild(el("button", {
        type: "button",
        className: "wrb-btn-sec",
        disabled: st.loading,
        text: "↻ Refresh",
        onClick: loadAll,
      }));
      root.appendChild(bar);

      // Pending honest checkout banner (never fakes paid entitlement)
      if (st.checkoutResult) {
        var co = st.checkoutResult;
        var coUrl = safeHref(co.checkout_url);
        var coBox = el("div", { className: "wrb-card wrb-sec", "data-wsrbac-checkout": "1" }, [
          el("div", { className: "wrb-card-head" }, [
            el("h4", { text: "Aionyn Checkout Ready · " + (co.app_name || co.app_slug) }),
            el("span", { className: "wrb-badge gold", text: "Status: " + (co.status || "pending") + " · " + (co.creator_share_pct || 80) + "/" + (co.platform_fee_pct || 20) + " Creator Split" }),
          ]),
          el("p", {
            className: "wrb-fine",
            text: "Checkout ID: " + (co.checkout_id || "pending") + " · Entitlement activates automatically after verified Aionyn/Stripe payment confirmation (never pre-granted).",
          }),
          el("div", { className: "wrb-row" }, [
            coUrl ? el("a", { className: "wrb-btn", href: coUrl, target: "_blank", rel: "noopener noreferrer", text: "Complete Payment ↗" }) : null,
            el("button", { type: "button", className: "wrb-btn-sec", text: "Dismiss", onClick: function () { st.checkoutResult = null; render(); } }),
          ]),
        ]);
        root.appendChild(coBox);
      }

      // Add / Edit App Access & Price Form
      if (st.canManageWorld && st.showAppForm) {
        var f = st.appForm;
        var form = el("form", { className: "wrb-card wrb-sec", onSubmit: saveAppForm });
        form.appendChild(el("div", { className: "wrb-card-head" }, [
          el("h4", { text: st.editingAppId ? "Edit App Access & Monetization" : "Add App / Configure Access & $2.99 Pricing" }),
          el("span", { className: "wrb-badge ok", text: "80% Creator · 20% Platform" }),
        ]));

        form.appendChild(el("div", { className: "wrb-grid-3" }, [
          el("label", { className: "wrb-label", text: "App / Service Name" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: f.name,
              placeholder: "e.g. Studio Pack",
              required: true,
              onInput: function (e) { f.name = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Slug" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: f.slug,
              placeholder: "auto-from-name",
              onInput: function (e) { f.slug = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Kind" }, [
            el("select", {
              className: "wrb-select",
              onChange: function (e) { f.kind = e.target.value; },
            }, ["app", "service", "plugin", "pack", "link"].map(function (k) {
              return el("option", { value: k, selected: f.kind === k, text: k });
            })),
          ]),
        ]));

        form.appendChild(el("div", { className: "wrb-grid-2" }, [
          el("label", { className: "wrb-label", text: "HTTPS URL or /route" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: f.url,
              placeholder: "https://app.example.com",
              onInput: function (e) { f.url = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Category" }, [
            el("select", {
              className: "wrb-select",
              onChange: function (e) { f.category = e.target.value; },
            }, CATEGORY_ORDER.slice(1).map(function (c) {
              return el("option", { value: c, selected: f.category === c, text: c });
            })),
          ]),
        ]));

        form.appendChild(el("label", { className: "wrb-label", text: "Description" }, [
          el("input", {
            type: "text",
            className: "wrb-input",
            value: f.description,
            placeholder: "What this app or service provides for workspace members",
            onInput: function (e) { f.description = e.target.value; },
          }),
        ]));

        form.appendChild(el("div", { className: "wrb-grid-3" }, [
          el("label", { className: "wrb-label", text: "Access Mode" }, [
            el("select", {
              className: "wrb-select",
              onChange: function (e) {
                f.access_mode = e.target.value;
                if (f.access_mode === "paid" && (!Number(f.price_usd) || Number(f.price_usd) <= 0)) {
                  f.price_usd = "2.99";
                }
                render();
              },
            }, [
              el("option", { value: "public", selected: f.access_mode === "public", text: "Public ($0 Everyone)" }),
              el("option", { value: "members", selected: f.access_mode === "members", text: "Members Only" }),
              el("option", { value: "roles", selected: f.access_mode === "roles", text: "Role-Gated (AitherRBAC)" }),
              el("option", { value: "paid", selected: f.access_mode === "paid", text: "Paid App Access ($2.99+)" }),
            ]),
          ]),
          el("label", { className: "wrb-label", text: "Price (USD)" }, [
            el("input", {
              type: "number",
              step: "0.01",
              min: "0",
              className: "wrb-input",
              value: f.price_usd,
              disabled: f.access_mode !== "paid",
              onInput: function (e) { f.price_usd = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Billing Interval" }, [
            el("select", {
              className: "wrb-select",
              disabled: f.access_mode !== "paid",
              onChange: function (e) { f.billing_interval = e.target.value; },
            }, [
              el("option", { value: "monthly", selected: f.billing_interval === "monthly", text: "Monthly (/mo)" }),
              el("option", { value: "one_time", selected: f.billing_interval === "one_time", text: "One-Time Unlock" }),
            ]),
          ]),
        ]));

        if (f.access_mode === "paid") {
          form.appendChild(el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-fine", text: "Quick presets:" }),
            el("button", { type: "button", className: "wrb-chip-btn", text: "$2.99 Creator", onClick: function () { f.price_usd = "2.99"; render(); } }),
            el("button", { type: "button", className: "wrb-chip-btn", text: "$9.99 Pro", onClick: function () { f.price_usd = "9.99"; render(); } }),
            el("label", { className: "wrb-label", text: "Auto-Assign Role on Unlock" }, [
              el("select", {
                className: "wrb-select",
                onChange: function (e) { f.auto_role_id = e.target.value; },
              }, [el("option", { value: "", selected: !f.auto_role_id, text: "None" })].concat(
                st.roles.map(function (r) {
                  return el("option", { value: r.slug, selected: f.auto_role_id === r.slug, text: r.name + " (" + r.slug + ")" });
                })
              )),
            ]),
          ]));
        }

        if (f.access_mode === "roles" || f.access_mode === "paid") {
          var roleBoxes = el("div", { className: "wrb-row" }, st.roles.map(function (r) {
            return el("label", { className: "wrb-check" }, [
              el("input", {
                type: "checkbox",
                checked: f.allowed_roles.indexOf(r.slug) >= 0,
                onChange: function () { toggleInArray(f.allowed_roles, r.slug); },
              }),
              el("span", { text: r.name }),
            ]);
          }));
          form.appendChild(el("div", { className: "wrb-col" }, [
            el("span", { className: "wrb-fine", text: "Allowed Roles (included without extra checkout):" }),
            roleBoxes,
          ]));
        }

        form.appendChild(el("div", { className: "wrb-row" }, [
          el("button", { type: "submit", className: "wrb-btn", disabled: st.busy, text: st.editingAppId ? "Save App Access" : "Add App to Workspace" }),
          el("button", { type: "button", className: "wrb-btn-sec", text: "Cancel", onClick: function () { st.showAppForm = false; resetAppForm(); render(); } }),
        ]));
        root.appendChild(form);
      }

      // Entitlements drawer for an app (owner/lead)
      if (st.entitlementsApp && st.canManageWorld) {
        var eCard = el("div", { className: "wrb-card wrb-sec" });
        eCard.appendChild(el("div", { className: "wrb-card-head" }, [
          el("h4", { text: "App Entitlements · " + st.entitlementsApp }),
          el("button", { type: "button", className: "wrb-btn-sec", text: "Close", onClick: function () { st.entitlementsApp = ""; render(); } }),
        ]));
        eCard.appendChild(el("div", { className: "wrb-row" }, [
          el("input", {
            type: "text",
            className: "wrb-input",
            value: st.entCompLogin,
            placeholder: "member_handle (grant owner comp)",
            onInput: function (e) { st.entCompLogin = e.target.value; },
          }),
          el("button", {
            type: "button",
            className: "wrb-btn",
            disabled: st.busy,
            text: "Grant Access",
            onClick: function () { grantCompEntitlement(st.entitlementsApp); },
          }),
        ]));
        if (!st.entitlementsList.length) {
          eCard.appendChild(el("p", { className: "wrb-fine", text: "No active entitlements recorded for this app yet." }));
        } else {
          st.entitlementsList.forEach(function (ent) {
            var entLogin = ent.member_login || ent.login || ent.subject || "";
            eCard.appendChild(el("div", { className: "wrb-row" }, [
              el("strong", { text: "@" + entLogin }),
              el("span", { className: "wrb-badge " + (ent.status === "active" ? "ok" : "err"), text: ent.status + " · " + (ent.source || "entitlement") }),
              ent.status === "active" && entLogin
                ? el("button", {
                    type: "button",
                    className: "wrb-btn-danger",
                    text: "Revoke",
                    onClick: function () { revokeEntitlement(st.entitlementsApp, entLogin); },
                  })
                : null,
            ]));
          });
        }
        root.appendChild(eCard);
      }

      // Category Filter Bar
      var catBar = el("div", { className: "wrb-chips" });
      CATEGORY_ORDER.forEach(function (cat) {
        var count = cat === "All"
          ? st.apps.length
          : st.apps.filter(function (a) { return categoryOfApp(a) === cat; }).length;
        if (cat !== "All" && count === 0) return;
        catBar.appendChild(el("button", {
          type: "button",
          className: "wrb-chip-btn" + (st.category === cat ? " on" : ""),
          text: cat + " (" + count + ")",
          onClick: function () { st.category = cat; render(); },
        }));
      });
      root.appendChild(catBar);

      // Apps Grid
      var visible = st.category === "All"
        ? st.apps
        : st.apps.filter(function (a) { return categoryOfApp(a) === st.category; });

      if (!visible.length) {
        root.appendChild(el("div", {
          className: "wrb-empty",
          text: slug === "aitherium" && st.canManageWorld
            ? "No apps synced in w/aitherium yet. Click 'Sync Production Aitherium Catalog' above to populate all 26 live production apps, roles, and invite rules."
            : "No workspace apps assigned yet.",
        }));
        return;
      }

      var grid = el("div", { className: "wrb-grid" });
      visible.forEach(function (app) {
        var badge = formatAccessBadge(app);
        var preview = isPreviewApp(app);
        var accessObj = st.accessChecks[app.slug] || app.access || null;
        var hasAccess = accessObj ? Boolean(accessObj.allowed) : (app.access_mode === "public" || st.canManageWorld);
        var isPaidLocked = app.access_mode === "paid" && Number(app.price_cents || 0) > 0 && !hasAccess;
        var launchHref = safeHref(app.url);
        var allowedRoles = Array.isArray(app.allowed_roles) ? app.allowed_roles : [];

        var card = el("article", { className: "wrb-card", "data-app-slug": app.slug });
        card.appendChild(el("div", { className: "wrb-card-head" }, [
          el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-icon", text: app.icon || (app.name || "AP").slice(0, 2).toUpperCase() }),
            el("div", { className: "wrb-col" }, [
              el("h4", { text: app.name }),
              el("span", { className: "wrb-fine", text: categoryOfApp(app) }),
            ]),
          ]),
          el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-badge " + badge.tone, text: badge.label }),
            preview ? el("span", { className: "wrb-badge violet", text: "Preview" }) : null,
          ]),
        ]));

        if (app.description) {
          card.appendChild(el("p", { className: "wrb-fine", text: app.description }));
        }

        if (allowedRoles.length) {
          card.appendChild(el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-fine", text: "Roles:" }),
          ].concat(allowedRoles.slice(0, 5).map(function (r) {
            return el("span", { className: "wrb-badge", text: r });
          }))));
        }

        if (accessObj) {
          card.appendChild(el("div", { className: "wrb-row" }, [
            el("span", {
              className: "wrb-badge " + (accessObj.allowed ? "ok" : "err"),
              text: accessObj.allowed ? ("Access Verified: " + (accessObj.reason || "allowed")) : ("Locked: " + (accessObj.reason || "denied")),
            }),
          ]));
        }

        var actions = el("div", { className: "wrb-row" });
        if (isPaidLocked) {
          actions.appendChild(el("button", {
            type: "button",
            className: "wrb-btn-gold",
            "data-wsrbac-unlock": app.slug,
            disabled: st.busy,
            text: "Unlock for " + formatPriceCents(app.price_cents, app.currency, "").replace(/ Free$/, "") + " (Aionyn)",
            onClick: function () { startCheckout(app); },
          }));
        } else if (launchHref) {
          actions.appendChild(el("a", {
            className: "wrb-btn",
            href: launchHref,
            target: /^https:\/\//i.test(launchHref) ? "_blank" : undefined,
            rel: /^https:\/\//i.test(launchHref) ? "noopener noreferrer" : undefined,
            text: /^https:\/\//i.test(launchHref) ? "Open App ↗" : "Launch",
          }));
        }
        actions.appendChild(el("button", {
          type: "button",
          className: "wrb-btn-sec",
          text: "Check Access",
          onClick: function () { checkAppAccess(app.slug); },
        }));
        if (st.canManageWorld) {
          actions.appendChild(el("button", {
            type: "button",
            className: "wrb-btn-sec",
            text: "Edit Access",
            onClick: function () {
              st.editingAppId = app.id;
              st.showAppForm = true;
              st.appForm = {
                name: app.name || "",
                slug: app.slug || "",
                kind: app.kind || "app",
                category: categoryOfApp(app),
                url: app.url || "",
                description: app.description || "",
                access_mode: app.access_mode || "members",
                allowed_roles: Array.isArray(app.allowed_roles) ? app.allowed_roles.slice() : [],
                price_usd: ((Number(app.price_cents || 0)) / 100).toFixed(2),
                billing_interval: app.billing_interval || "monthly",
                auto_role_id: app.auto_role_id || "",
              };
              render();
            },
          }));
          if (app.access_mode === "paid" || app.access_mode === "roles") {
            actions.appendChild(el("button", {
              type: "button",
              className: "wrb-btn-sec",
              text: "Entitlements",
              onClick: function () { openEntitlements(app.slug); },
            }));
          }
        }
        card.appendChild(actions);
        grid.appendChild(card);
      });
      root.appendChild(grid);
    }

    function renderAuditTab(root) {
      if (!st.canManageWorld) {
        root.appendChild(el("div", { className: "wrb-empty", text: "Only workspace leads and owners can view the immutable RBAC audit log or toggle Emergency Freeze." }));
        return;
      }

      // 1. Emergency Freeze External Access Card
      var freezeCard = el("div", { className: "wrb-card wrb-sec", "data-wsrbac-freeze": "1" }, [
        el("div", { className: "wrb-card-head" }, [
          el("div", { className: "wrb-col" }, [
            el("h4", { text: "Emergency Kill-Switch · Freeze External Access" }),
            el("p", {
              className: "wrb-fine",
              text: st.externalFrozen
                ? ("FROZEN: All non-owner/non-admin members and external guests receive fail-closed 403 (external_access_frozen)." + (st.freezeReason ? (" Reason: " + st.freezeReason) : ""))
                : "OPEN: Workspace apps, devices, agents, and meshes evaluate normal AitherRBAC roles and paid entitlements.",
            }),
          ]),
          el("span", {
            className: "wrb-badge " + (st.externalFrozen ? "err" : "ok"),
            text: st.externalFrozen ? "FROZEN (FAIL-CLOSED)" : "OPEN",
          }),
        ]),
        el("div", { className: "wrb-row" }, [
          el("input", {
            type: "text",
            className: "wrb-input",
            value: st.freezeReasonInput,
            placeholder: "Optional audit reason (e.g. Incident containment or key rotation)",
            onInput: function (e) { st.freezeReasonInput = e.target.value; },
          }),
          el("button", {
            type: "button",
            className: st.externalFrozen ? "wrb-btn" : "wrb-btn-danger",
            "data-wsrbac-freeze-btn": "1",
            disabled: st.busy,
            text: st.externalFrozen ? "Unfreeze External Access" : "Freeze External Access",
            onClick: toggleExternalFreeze,
          }),
        ]),
      ]);
      root.appendChild(freezeCard);

      // 2. View As Simulator shortcut right inside Audit & Freeze too
      renderSimulatorBar(root);

      // 3. Immutable RBAC Audit Log (last 50 events)
      var auditSec = el("section", { className: "wrb-sec" });
      auditSec.appendChild(el("div", { className: "wrb-card-head wrb-mb8" }, [
        el("h4", { className: "wrb-sec-title", text: "Immutable RBAC Audit Log · Last " + Math.min(50, st.auditEvents.length) + " Events" }),
        el("button", { type: "button", className: "wrb-btn-sec", disabled: st.busy, text: "↻ Refresh Audit Log", onClick: refreshAuditLog }),
      ]));

      if (!st.auditEvents.length) {
        auditSec.appendChild(el("div", { className: "wrb-empty", text: "No RBAC audit events recorded yet for w/" + slug + "." }));
      } else {
        var tbl = el("table", { className: "wrb-table" });
        tbl.appendChild(el("thead", null, [
          el("tr", null, [
            el("th", { text: "Timestamp" }),
            el("th", { text: "Actor" }),
            el("th", { text: "Action" }),
            el("th", { text: "Target" }),
            el("th", { text: "Detail" }),
          ]),
        ]));
        var tbody = el("tbody");
        st.auditEvents.slice(0, 50).forEach(function (ev) {
          var detailStr = "";
          if (ev.detail && typeof ev.detail === "object") {
            try { detailStr = JSON.stringify(ev.detail).slice(0, 180); } catch (_) { detailStr = ""; }
          } else if (ev.detail_json) {
            detailStr = String(ev.detail_json).slice(0, 180);
          }
          tbody.appendChild(el("tr", null, [
            el("td", { text: String(ev.created_at || "").replace("T", " ").slice(0, 19) }),
            el("td", { text: ev.actor_login ? ("@" + ev.actor_login) : (ev.actor_id || "system") }),
            el("td", null, [el("span", { className: "wrb-badge info", text: ev.action || "event" })]),
            el("td", { text: ev.target || "-" }),
            el("td", { text: detailStr || "-" }),
          ]));
        });
        tbl.appendChild(tbody);
        auditSec.appendChild(el("div", { className: "wrb-table-wrap" }, [tbl]));
      }
      root.appendChild(auditSec);
    }

    function renderSimulatorBar(root) {
      if (!st.canManageWorld) return;
      var simCard = el("form", {
        className: "wrb-card wrb-sec",
        "data-wsrbac-simulator": "1",
        onSubmit: runAccessMatrixSimulation,
      });
      simCard.appendChild(el("div", { className: "wrb-card-head" }, [
        el("div", { className: "wrb-col" }, [
          el("h4", { text: "View As Role or Member · Effective Access Simulator" }),
          el("p", {
            className: "wrb-fine",
            text: "Preview exact ALLOWED / DENIED access and reason codes across every workspace app, device, agent, and mesh before sharing.",
          }),
        ]),
        el("span", {
          className: "wrb-badge " + (st.externalFrozen ? "err" : "ok"),
          text: st.externalFrozen ? "External Access: FROZEN" : "External Access: OPEN",
        }),
      ]));

      var controls = el("div", { className: "wrb-grid-3" }, [
        el("label", { className: "wrb-label", text: "Simulate By" }, [
          el("select", {
            className: "wrb-select",
            onChange: function (e) { st.simMode = e.target.value; render(); },
          }, [
            el("option", { value: "role", selected: st.simMode !== "login", text: "View As Role" }),
            el("option", { value: "login", selected: st.simMode === "login", text: "View As Member" }),
          ]),
        ]),
        st.simMode === "login"
          ? el("label", { className: "wrb-label", text: "Member Handle" }, [
              st.members.length
                ? el("select", {
                    className: "wrb-select",
                    onChange: function (e) { st.simLogin = e.target.value; },
                  }, [el("option", { value: "", selected: !st.simLogin, text: "Choose member…" })].concat(
                    st.members.map(function (m) {
                      return el("option", { value: m.login, selected: st.simLogin === m.login, text: "@" + m.login });
                    })
                  ))
                : el("input", {
                    type: "text",
                    className: "wrb-input",
                    value: st.simLogin,
                    placeholder: "member_handle",
                    onInput: function (e) { st.simLogin = e.target.value; },
                  }),
            ])
          : el("label", { className: "wrb-label", text: "Workspace Role" }, [
              el("select", {
                className: "wrb-select",
                onChange: function (e) { st.simRole = e.target.value; },
              }, st.roles.map(function (r) {
                var activeSlug = st.simRole || (st.roles[0] && st.roles[0].slug) || "";
                return el("option", { value: r.slug, selected: activeSlug === r.slug, text: r.name + " (" + r.slug + ")" });
              })),
            ]),
        el("div", { className: "wrb-row-end" }, [
          el("button", { type: "submit", className: "wrb-btn", disabled: st.busy, text: "Simulate Access" }),
          st.simResult
            ? el("button", { type: "button", className: "wrb-btn-sec", text: "Clear", onClick: function () { st.simResult = null; render(); } })
            : null,
        ]),
      ]);
      simCard.appendChild(controls);

      if (st.simMode === "login" && st.members.length) {
        simCard.appendChild(el("input", {
          type: "text",
          className: "wrb-input",
          value: st.simLogin,
          placeholder: "or type any @member_handle to simulate",
          onInput: function (e) { st.simLogin = e.target.value; },
        }));
      }

      if (st.simResult) {
        var sr = st.simResult;
        var simApps = Array.isArray(sr.apps) ? sr.apps : [];
        var simRes = Array.isArray(sr.resources) ? sr.resources : [];
        var allowedApps = simApps.filter(function (a) { return a.allowed; }).length;
        var allowedRes = simRes.filter(function (r) { return r.allowed; }).length;

        simCard.appendChild(el("div", { className: "wrb-row" }, [
          el("strong", { text: "Viewing As: " + (sr.subject_label || "simulated") }),
          el("span", { className: "wrb-badge ok", text: allowedApps + "/" + simApps.length + " Apps Allowed" }),
          el("span", { className: "wrb-badge info", text: allowedRes + "/" + simRes.length + " Resources Allowed" }),
          sr.external_frozen ? el("span", { className: "wrb-badge err", text: "EXTERNAL FROZEN" }) : null,
        ]));

        if (simApps.length) {
          var appTbl = el("table", { className: "wrb-table" });
          appTbl.appendChild(el("thead", null, [
            el("tr", null, [
              el("th", { text: "App / Service" }),
              el("th", { text: "Mode & Price" }),
              el("th", { text: "Verdict" }),
              el("th", { text: "Reason" }),
            ]),
          ]));
          var appBody = el("tbody");
          simApps.forEach(function (a) {
            appBody.appendChild(el("tr", null, [
              el("td", { text: (a.name || a.slug) + " (" + a.slug + ")" }),
              el("td", { text: (a.access_mode || "members") + (Number(a.price_cents || 0) > 0 ? (" · " + formatPriceCents(a.price_cents, "USD", "")) : "") }),
              el("td", null, [
                el("span", { className: "wrb-badge " + (a.allowed ? "ok" : "err"), text: a.allowed ? "ALLOWED" : "DENIED" }),
              ]),
              el("td", { text: a.reason || (a.allowed ? "allowed" : "denied") }),
            ]));
          });
          appTbl.appendChild(appBody);
          simCard.appendChild(el("div", { className: "wrb-table-wrap" }, [appTbl]));
        }

        if (simRes.length) {
          var resTbl = el("table", { className: "wrb-table" });
          resTbl.appendChild(el("thead", null, [
            el("tr", null, [
              el("th", { text: "Device / Agent / Mesh" }),
              el("th", { text: "Kill-Switch" }),
              el("th", { text: "Verdict" }),
              el("th", { text: "Reason" }),
            ]),
          ]));
          var resBody = el("tbody");
          simRes.forEach(function (r) {
            resBody.appendChild(el("tr", null, [
              el("td", { text: "[" + r.kind + "] " + (r.name || r.slug) }),
              el("td", null, [
                el("span", { className: "wrb-badge " + (r.killswitch_active ? "err" : "ok"), text: r.killswitch_active ? "KILLED" : "ACTIVE" }),
              ]),
              el("td", null, [
                el("span", { className: "wrb-badge " + (r.allowed ? "ok" : "err"), text: r.allowed ? "ALLOWED" : "DENIED" }),
              ]),
              el("td", { text: r.reason || (r.allowed ? "allowed" : "denied") }),
            ]));
          });
          resTbl.appendChild(resBody);
          simCard.appendChild(el("div", { className: "wrb-table-wrap" }, [resTbl]));
        }
      }
      root.appendChild(simCard);
    }

    function renderRolesTab(root) {
      renderSimulatorBar(root);
      // Aionyn + AitherDirectory Sync Status Card
      var ds = st.directorySync;
      var syncCard = el("div", { className: "wrb-card wrb-sec" }, [
        el("div", { className: "wrb-card-head" }, [
          el("div", { className: "wrb-col" }, [
            el("h4", { text: "Aionyn Identity + AitherDirectory RBAC Federation" }),
            el("p", {
              className: "wrb-fine",
              text: ds
                ? ("Synced snapshot · " + ((ds.roles && ds.roles.length) || st.roles.length) + " roles · " + ((ds.entitlements && ds.entitlements.length) || 0) + " active app entitlements · HMAC-SHA256 verified channel.")
                : "Workspace roles resolve across openAW D1 bindings and live Aionyn / AitherDirectory OIDC claims.",
            }),
          ]),
          el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-badge ok", text: "Aionyn + AitherDirectory" }),
            st.canManageWorld
              ? el("button", { type: "button", className: "wrb-btn-sec", text: "↻ Refresh Snapshot", onClick: loadAll })
              : null,
          ]),
        ]),
      ]);
      root.appendChild(syncCard);

      // Existing Roles List
      var rolesSec = el("section", { className: "wrb-sec" });
      rolesSec.appendChild(el("h4", { className: "wrb-sec-title", text: "Workspace Roles (" + st.roles.length + ")" }));
      if (!st.roles.length) {
        rolesSec.appendChild(el("div", { className: "wrb-empty", text: "No workspace roles loaded." }));
      } else {
        var rGrid = el("div", { className: "wrb-grid" });
        st.roles.forEach(function (role) {
          var isBuiltIn = Boolean(role.is_builtin || BUILTIN_ROLES[role.slug]);
          var perms = Array.isArray(role.permissions) ? role.permissions : [];
          var grants = (role.app_grants && typeof role.app_grants === "object") ? role.app_grants : {};
          var resGrants = (role.resource_grants && typeof role.resource_grants === "object") ? role.resource_grants : {};
          var mergedGrants = Object.assign({}, grants, resGrants);
          var grantCount = Object.keys(mergedGrants).length;
          var rCard = el("div", { className: "wrb-card" }, [
            el("div", { className: "wrb-card-head" }, [
              el("div", { className: "wrb-col" }, [
                el("h4", { text: role.name }),
                el("span", { className: "wrb-fine", text: role.slug + " · priority " + (role.priority || 50) }),
              ]),
              el("span", { className: "wrb-badge " + (isBuiltIn ? "gold" : "info"), text: isBuiltIn ? "Built-in" : "Custom" }),
            ]),
            role.description ? el("p", { className: "wrb-fine", text: role.description }) : null,
            el("div", { className: "wrb-row" }, perms.map(function (p) {
              return el("span", { className: "wrb-badge", text: p });
            })),
            el("p", { className: "wrb-fine", text: grantCount + " per-app & resource permission grant(s)" }),
          ]);
          if (st.canManageWorld) {
            rCard.appendChild(el("div", { className: "wrb-row" }, [
              el("button", {
                type: "button",
                className: "wrb-btn-sec",
                text: "Edit Permissions",
                onClick: function () {
                  st.editingRoleId = role.id || role.slug;
                  var copiedGrants = Object.create(null);
                  Object.keys(mergedGrants).forEach(function (k) {
                    copiedGrants[k] = Array.isArray(mergedGrants[k]) ? mergedGrants[k].slice() : [];
                  });
                  st.roleForm = {
                    name: role.name || "",
                    slug: role.slug || "",
                    description: role.description || "",
                    priority: String(role.priority || 50),
                    permissions: perms.slice(),
                    app_grants: copiedGrants,
                  };
                  render();
                },
              }),
              !isBuiltIn
                ? el("button", {
                    type: "button",
                    className: "wrb-btn-danger",
                    disabled: st.busy,
                    text: "Delete",
                    onClick: function () { deleteRole(role); },
                  })
                : null,
            ]));
          }
          rGrid.appendChild(rCard);
        });
        rolesSec.appendChild(rGrid);
      }
      root.appendChild(rolesSec);

      // Create / Edit Role & Per-App View / Use / Admin Matrix
      if (st.canManageWorld) {
        var rf = st.roleForm;
        var roleForm = el("form", { className: "wrb-card wrb-sec", onSubmit: saveRoleForm });
        roleForm.appendChild(el("div", { className: "wrb-card-head" }, [
          el("h4", { text: st.editingRoleId ? ("Edit Role · " + rf.name) : "Create Custom Role & Per-App Matrix" }),
          st.editingRoleId
            ? el("button", { type: "button", className: "wrb-btn-sec", text: "New Role", onClick: function () { resetRoleForm(); render(); } })
            : null,
        ]));
        roleForm.appendChild(el("div", { className: "wrb-grid-3" }, [
          el("label", { className: "wrb-label", text: "Role Name" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: rf.name,
              placeholder: "e.g. Core Engineering",
              required: true,
              onInput: function (e) { rf.name = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Role Slug" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: rf.slug,
              placeholder: "core-eng",
              onInput: function (e) { rf.slug = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Priority (1-100)" }, [
            el("input", {
              type: "number",
              min: "1",
              max: "100",
              className: "wrb-input",
              value: rf.priority,
              onInput: function (e) { rf.priority = e.target.value; },
            }),
          ]),
        ]));
        roleForm.appendChild(el("label", { className: "wrb-label", text: "Description" }, [
          el("input", {
            type: "text",
            className: "wrb-input",
            value: rf.description,
            placeholder: "What this role grants across the workspace",
            onInput: function (e) { rf.description = e.target.value; },
          }),
        ]));

        roleForm.appendChild(el("div", { className: "wrb-col" }, [
          el("span", { className: "wrb-fine", text: "Workspace Permissions:" }),
          el("div", { className: "wrb-row" }, ALL_PERMISSIONS.map(function (perm) {
            return el("label", { className: "wrb-check" }, [
              el("input", {
                type: "checkbox",
                checked: rf.permissions.indexOf(perm.id) >= 0,
                onChange: function () { toggleInArray(rf.permissions, perm.id); },
              }),
              el("span", { text: perm.label }),
            ]);
          })),
        ]));

        // Per-App & Resource View / Use / Connect / Invoke / Admin Checkboxes
        if (st.apps.length || st.resources.length) {
          var tbl = el("table", { className: "wrb-table" });
          tbl.appendChild(el("thead", null, [
            el("tr", null, [
              el("th", { text: "App / Resource" }),
              el("th", { text: "View" }),
              el("th", { text: "Use / Connect" }),
              el("th", { text: "Admin" }),
            ]),
          ]));
          var tbody = el("tbody");
          st.apps.forEach(function (app) {
            var cur = Array.isArray(rf.app_grants[app.slug]) ? rf.app_grants[app.slug] : [];
            var makeCell = function (level) {
              return el("td", null, [
                el("input", {
                  type: "checkbox",
                  "aria-label": app.name + " " + level,
                  checked: cur.indexOf(level) >= 0,
                  onChange: function (e) {
                    var list = Array.isArray(rf.app_grants[app.slug]) ? rf.app_grants[app.slug].slice() : [];
                    if (e.target.checked) {
                      if (list.indexOf(level) < 0) list.push(level);
                    } else {
                      list = list.filter(function (x) { return x !== level; });
                    }
                    rf.app_grants[app.slug] = list;
                  },
                }),
              ]);
            };
            tbody.appendChild(el("tr", null, [
              el("td", { text: app.name + " (" + app.slug + ")" }),
              makeCell("view"),
              makeCell("use"),
              makeCell("admin"),
            ]));
          });
          st.resources.forEach(function (resItem) {
            var resKey = resItem.kind + ":" + resItem.slug;
            var curR = Array.isArray(rf.app_grants[resKey]) ? rf.app_grants[resKey] : [];
            var actionLevel = resItem.kind === "agent" ? "invoke" : "connect";
            var makeResCell = function (level) {
              return el("td", null, [
                el("input", {
                  type: "checkbox",
                  "aria-label": resItem.name + " " + level,
                  checked: curR.indexOf(level) >= 0,
                  onChange: function (e) {
                    var list = Array.isArray(rf.app_grants[resKey]) ? rf.app_grants[resKey].slice() : [];
                    if (e.target.checked) {
                      if (list.indexOf(level) < 0) list.push(level);
                    } else {
                      list = list.filter(function (x) { return x !== level; });
                    }
                    rf.app_grants[resKey] = list;
                  },
                }),
              ]);
            };
            tbody.appendChild(el("tr", null, [
              el("td", { text: "[" + resItem.kind + "] " + resItem.name + " (" + resKey + ")" }),
              makeResCell("view"),
              makeResCell(actionLevel),
              makeResCell("admin"),
            ]));
          });
          tbl.appendChild(tbody);
          roleForm.appendChild(el("div", { className: "wrb-col" }, [
            el("span", { className: "wrb-fine", text: "Per-App & Resource Permissions Matrix (View / Use / Connect / Invoke / Admin):" }),
            el("div", { className: "wrb-table-wrap" }, [tbl]),
          ]));
        }

        roleForm.appendChild(el("div", { className: "wrb-row" }, [
          el("button", { type: "submit", className: "wrb-btn", disabled: st.busy, text: st.editingRoleId ? "Save Role Changes" : "Create Custom Role" }),
        ]));
        root.appendChild(roleForm);

        // Assign Roles to Workspace Members
        var memCard = el("div", { className: "wrb-card wrb-sec" });
        memCard.appendChild(el("h4", { text: "Assign Custom Roles to Workspace Members" }));
        var memPickerRow = el("div", { className: "wrb-row" });
        if (st.members.length) {
          memPickerRow.appendChild(el("select", {
            className: "wrb-select",
            onChange: function (e) { loadMemberRoles(e.target.value); },
          }, [el("option", { value: "", selected: !st.selectedMember, text: "Select workspace member…" })].concat(
            st.members.map(function (m) {
              return el("option", {
                value: m.login,
                selected: st.selectedMember === m.login,
                text: "@" + m.login + " (" + (m.role || "member") + ")",
              });
            })
          )));
        }
        memPickerRow.appendChild(el("input", {
          type: "text",
          className: "wrb-input",
          value: st.selectedMember,
          placeholder: "or type @member_handle",
          onInput: function (e) { st.selectedMember = e.target.value; },
        }));
        memPickerRow.appendChild(el("button", {
          type: "button",
          className: "wrb-btn-sec",
          text: "Inspect Roles",
          onClick: function () { loadMemberRoles(st.selectedMember); },
        }));
        memCard.appendChild(memPickerRow);

        if (st.selectedMember) {
          var info = st.memberRoleInfo;
          if (info && Array.isArray(info.aionyn_claim_roles) && info.aionyn_claim_roles.length) {
            memCard.appendChild(el("div", { className: "wrb-row" }, [
              el("span", { className: "wrb-fine", text: "Aionyn Token Claims:" }),
            ].concat(info.aionyn_claim_roles.map(function (r) {
              return el("span", { className: "wrb-badge ok", text: r });
            }))));
          }
          memCard.appendChild(el("div", { className: "wrb-row" }, st.roles.map(function (role) {
            return el("label", { className: "wrb-check" }, [
              el("input", {
                type: "checkbox",
                checked: st.memberSelectedRoles.indexOf(role.slug) >= 0,
                onChange: function () { toggleInArray(st.memberSelectedRoles, role.slug); },
              }),
              el("span", { text: role.name }),
            ]);
          })));
          memCard.appendChild(el("div", { className: "wrb-row" }, [
            el("button", { type: "button", className: "wrb-btn", disabled: st.busy, text: "Save Member Roles", onClick: saveMemberRoles }),
          ]));
        }
        root.appendChild(memCard);
      }
    }

    function renderInvitesTab(root) {
      if (!st.canManageWorld) {
        root.appendChild(el("div", { className: "wrb-empty", text: "Only workspace leads and owners can manage invite links and auto-role automation rules." }));
        return;
      }

      // 1. Create Invite Link with Auto-Roles
      var invForm = el("form", { className: "wrb-card wrb-sec", onSubmit: createInviteLink });
      invForm.appendChild(el("div", { className: "wrb-card-head" }, [
        el("h4", { text: "Create Invite Link + Auto-Role Assignment" }),
        el("span", { className: "wrb-badge info", text: "openaw.org/invite/<token>" }),
      ]));
      invForm.appendChild(el("div", { className: "wrb-grid-3" }, [
        el("label", { className: "wrb-label", text: "Base Space Role" }, [
          el("select", {
            className: "wrb-select",
            onChange: function (e) { st.invBaseRole = e.target.value; },
          }, [
            el("option", { value: "member", selected: st.invBaseRole === "member", text: "Member" }),
            el("option", { value: "contributor", selected: st.invBaseRole === "contributor", text: "Contributor" }),
            el("option", { value: "lead", selected: st.invBaseRole === "lead", text: "Lead" }),
          ]),
        ]),
        el("label", { className: "wrb-label", text: "Max Uses" }, [
          el("select", {
            className: "wrb-select",
            onChange: function (e) { st.invMaxUses = e.target.value; },
          }, [
            el("option", { value: "1", selected: st.invMaxUses === "1", text: "1 use (one-time)" }),
            el("option", { value: "5", selected: st.invMaxUses === "5", text: "5 uses" }),
            el("option", { value: "25", selected: st.invMaxUses === "25", text: "25 uses" }),
            el("option", { value: "unlimited", selected: st.invMaxUses === "unlimited", text: "Unlimited" }),
          ]),
        ]),
        el("label", { className: "wrb-label", text: "Expires In" }, [
          el("select", {
            className: "wrb-select",
            onChange: function (e) { st.invExpiresDays = e.target.value; },
          }, [
            el("option", { value: "7", selected: st.invExpiresDays === "7", text: "7 days" }),
            el("option", { value: "30", selected: st.invExpiresDays === "30", text: "30 days" }),
          ]),
        ]),
      ]));

      if (st.roles.length) {
        invForm.appendChild(el("div", { className: "wrb-col" }, [
          el("span", { className: "wrb-fine", text: "Auto-Assign Custom Roles on Accept:" }),
          el("div", { className: "wrb-row" }, st.roles.map(function (r) {
            return el("label", { className: "wrb-check" }, [
              el("input", {
                type: "checkbox",
                checked: st.invAutoRoles.indexOf(r.slug) >= 0,
                onChange: function () { toggleInArray(st.invAutoRoles, r.slug); },
              }),
              el("span", { text: r.name }),
            ]);
          })),
        ]));
      }

      invForm.appendChild(el("div", { className: "wrb-row" }, [
        el("button", { type: "submit", className: "wrb-btn", disabled: st.busy, text: "Generate Invite Link" }),
      ]));

      if (st.freshInviteUrl) {
        invForm.appendChild(el("div", { className: "wrb-row" }, [
          el("div", { className: "wrb-code", text: st.freshInviteUrl }),
          el("button", {
            type: "button",
            className: "wrb-btn-sec",
            text: "Copy Invite URL",
            onClick: function () { copyToClipboard(st.freshInviteUrl, notify); },
          }),
        ]));
      }
      root.appendChild(invForm);

      // Active Invite Links
      if (st.invites.length) {
        var invList = el("div", { className: "wrb-card wrb-sec" });
        invList.appendChild(el("h4", { text: "Active Invite Links (" + st.invites.length + ")" }));
        st.invites.slice(0, 12).forEach(function (inv) {
          var invUrl = inv.invite_url || inv.url || (inv.token ? ("https://www.openaw.org/invite/" + encodeURIComponent(inv.token)) : "");
          var useCount = inv.use_count != null ? inv.use_count : (inv.uses || 0);
          invList.appendChild(el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-badge info", text: inv.role || "member" }),
            el("span", { className: "wrb-fine", text: "Uses: " + useCount + "/" + (inv.max_uses || "∞") }),
            invUrl
              ? el("button", {
                  type: "button",
                  className: "wrb-btn-sec",
                  text: "Copy URL",
                  onClick: function () { copyToClipboard(invUrl, notify); },
                })
              : null,
            inv.id
              ? el("button", {
                  type: "button",
                  className: "wrb-btn-danger",
                  disabled: st.busy,
                  text: "Revoke",
                  onClick: function () { revokeInvite(inv.id); },
                })
              : null,
          ]));
        });
        root.appendChild(invList);
      }

      // 2. Auto-Role Automation Rules Builder
      var rf = st.ruleForm;
      var ruleForm = el("form", { className: "wrb-card wrb-sec", onSubmit: createInviteRule });
      ruleForm.appendChild(el("div", { className: "wrb-card-head" }, [
        el("h4", { text: "Invite Auto-Role Automation Rules" }),
        el("span", { className: "wrb-badge violet", text: "Trigger -> Auto-Assign Role + App" }),
      ]));
      ruleForm.appendChild(el("p", {
        className: "wrb-fine",
        text: "When someone joins via an invite link, verified email domain, or Aionyn group, automatically assign workspace roles and app access.",
      }));
      ruleForm.appendChild(el("div", { className: "wrb-grid-3" }, [
        el("label", { className: "wrb-label", text: "Rule Name" }, [
          el("input", {
            type: "text",
            className: "wrb-input",
            value: rf.name,
            placeholder: "e.g. Partner Domain Rule",
            onInput: function (e) { rf.name = e.target.value; },
          }),
        ]),
        el("label", { className: "wrb-label", text: "When someone joins via" }, [
          el("select", {
            className: "wrb-select",
            onChange: function (e) { rf.trigger_kind = e.target.value; render(); },
          }, [
            el("option", { value: "email_domain", selected: rf.trigger_kind === "email_domain", text: "Email Domain" }),
            el("option", { value: "aionyn_group", selected: rf.trigger_kind === "aionyn_group", text: "Aionyn Group" }),
            el("option", { value: "invite_token", selected: rf.trigger_kind === "invite_token", text: "Specific Invite Token" }),
            el("option", { value: "any_join", selected: rf.trigger_kind === "any_join", text: "Any Workspace Join (*)" }),
          ]),
        ]),
        el("label", { className: "wrb-label", text: "Match Value" }, [
          el("input", {
            type: "text",
            className: "wrb-input",
            value: rf.match_value,
            placeholder: rf.trigger_kind === "email_domain" ? "example.org" : rf.trigger_kind === "aionyn_group" ? "team:operators" : rf.trigger_kind === "invite_token" ? "inv_token" : "*",
            onInput: function (e) { rf.match_value = e.target.value; },
          }),
        ]),
      ]));

      if (st.roles.length) {
        ruleForm.appendChild(el("div", { className: "wrb-col" }, [
          el("span", { className: "wrb-fine", text: "Auto-Assign Roles:" }),
          el("div", { className: "wrb-row" }, st.roles.map(function (r) {
            return el("label", { className: "wrb-check" }, [
              el("input", {
                type: "checkbox",
                checked: rf.assign_role_ids.indexOf(r.slug) >= 0,
                onChange: function () { toggleInArray(rf.assign_role_ids, r.slug); },
              }),
              el("span", { text: r.name }),
            ]);
          })),
        ]));
      }

      if (st.apps.length) {
        ruleForm.appendChild(el("div", { className: "wrb-col" }, [
          el("span", { className: "wrb-fine", text: "Auto-Grant Apps:" }),
          el("div", { className: "wrb-row" }, st.apps.slice(0, 16).map(function (a) {
            return el("label", { className: "wrb-check" }, [
              el("input", {
                type: "checkbox",
                checked: rf.grant_app_slugs.indexOf(a.slug) >= 0,
                onChange: function () { toggleInArray(rf.grant_app_slugs, a.slug); },
              }),
              el("span", { text: a.name }),
            ]);
          })),
        ]));
      }

      ruleForm.appendChild(el("div", { className: "wrb-row" }, [
        el("button", { type: "submit", className: "wrb-btn", disabled: st.busy, text: "Add Invite Automation Rule" }),
      ]));
      root.appendChild(ruleForm);

      // Existing Invite Rules List
      var rulesList = el("div", { className: "wrb-sec" });
      rulesList.appendChild(el("h4", { className: "wrb-sec-title", text: "Active Auto-Role Rules (" + st.inviteRules.length + ")" }));
      if (!st.inviteRules.length) {
        rulesList.appendChild(el("div", { className: "wrb-empty", text: "No invite automation rules configured yet." }));
      } else {
        var grid = el("div", { className: "wrb-grid" });
        st.inviteRules.forEach(function (rule) {
          var rolesArr = Array.isArray(rule.assign_role_ids) ? rule.assign_role_ids : [];
          var appsArr = Array.isArray(rule.grant_app_slugs) ? rule.grant_app_slugs : [];
          grid.appendChild(el("div", { className: "wrb-card" }, [
            el("div", { className: "wrb-card-head" }, [
              el("h4", { text: rule.name || rule.trigger_kind }),
              el("span", { className: "wrb-badge violet", text: rule.trigger_kind + ": " + rule.match_value }),
            ]),
            el("div", { className: "wrb-row" }, [
              el("span", { className: "wrb-fine", text: "Roles:" }),
            ].concat(rolesArr.map(function (r) { return el("span", { className: "wrb-badge ok", text: r }); }))),
            appsArr.length
              ? el("div", { className: "wrb-row" }, [
                  el("span", { className: "wrb-fine", text: "Apps:" }),
                ].concat(appsArr.slice(0, 6).map(function (a) { return el("span", { className: "wrb-badge", text: a }); })))
              : null,
            el("div", { className: "wrb-row" }, [
              el("button", {
                type: "button",
                className: "wrb-btn-danger",
                disabled: st.busy,
                text: "Delete Rule",
                onClick: function () { deleteInviteRule(rule.id); },
              }),
            ]),
          ]));
        });
        rulesList.appendChild(grid);
      }
      root.appendChild(rulesList);
    }

    function renderResourcesTab(root) {
      // Quick CLI Onboarding Commands Card
      var joinCmd = "adk mesh join";
      var initCmd = "adk mesh init";
      var tunnelCmd = "pip install awtunnel && awtunnel mesh init";
      var onboardCard = el("div", { className: "wrb-card wrb-sec" }, [
        el("div", { className: "wrb-card-head" }, [
          el("h4", { text: "Onboard Devices, Agents & Self-Hosted Meshes into w/" + slug }),
          el("span", { className: "wrb-badge ok", text: "Fail-Closed RBAC + Kill-Switch" }),
        ]),
        el("p", {
          className: "wrb-fine",
          text: "Enroll your workstation, appliance, autonomous agent, or Sovereign Headscale Mesh directly into this workspace, gate access by AitherRBAC role, and kill access instantaneously if needed.",
        }),
        el("div", { className: "wrb-grid-3" }, [
          el("div", { className: "wrb-col" }, [
            el("span", { className: "wrb-fine", text: "Join Workspace Mesh" }),
            el("div", { className: "wrb-code", text: joinCmd }),
            el("button", { type: "button", className: "wrb-btn-sec", text: "Copy adk mesh join", onClick: function () { copyToClipboard(joinCmd, notify); } }),
          ]),
          el("div", { className: "wrb-col" }, [
            el("span", { className: "wrb-fine", text: "Bootstrap Self-Hosted Mesh" }),
            el("div", { className: "wrb-code", text: initCmd }),
            el("button", { type: "button", className: "wrb-btn-sec", text: "Copy adk mesh init", onClick: function () { copyToClipboard(initCmd, notify); } }),
          ]),
          el("div", { className: "wrb-col" }, [
            el("span", { className: "wrb-fine", text: "Standalone Headscale Host" }),
            el("div", { className: "wrb-code", text: tunnelCmd }),
            el("button", { type: "button", className: "wrb-btn-sec", text: "Copy awtunnel init", onClick: function () { copyToClipboard(tunnelCmd, notify); } }),
          ]),
        ]),
      ]);
      root.appendChild(onboardCard);

      // Action Bar + Kind Filters
      var bar = el("div", { className: "wrb-row wrb-sec" });
      if (st.canManageWorld) {
        bar.appendChild(el("button", {
          type: "button",
          className: "wrb-btn",
          disabled: st.busy,
          text: st.showResourceForm ? "Close Onboarding Form" : "+ Register Device, Agent or Mesh",
          onClick: function () {
            if (st.showResourceForm) { st.showResourceForm = false; resetResourceForm(); }
            else { resetResourceForm(); st.showResourceForm = true; }
            render();
          },
        }));
      }
      ["all", "device", "agent", "mesh"].forEach(function (k) {
        var count = k === "all"
          ? st.resources.length
          : st.resources.filter(function (r) { return r.kind === k; }).length;
        var label = k === "all" ? "All" : (k === "device" ? "Devices" : k === "agent" ? "Agents" : "Meshes");
        bar.appendChild(el("button", {
          type: "button",
          className: "wrb-chip-btn" + (st.resourceFilter === k ? " on" : ""),
          text: label + " (" + count + ")",
          onClick: function () { st.resourceFilter = k; render(); },
        }));
      });
      root.appendChild(bar);

      // Register / Edit Resource Form
      if (st.canManageWorld && st.showResourceForm) {
        var f = st.resourceForm;
        var rForm = el("form", { className: "wrb-card wrb-sec", onSubmit: saveResourceForm });
        rForm.appendChild(el("h4", { text: st.editingResourceId ? "Edit Workspace Resource RBAC" : "Register Device, Agent or Mesh into w/" + slug }));
        rForm.appendChild(el("div", { className: "wrb-grid-3" }, [
          el("label", { className: "wrb-label", text: "Resource Kind" }, [
            el("select", {
              className: "wrb-select",
              onChange: function (e) {
                f.kind = e.target.value;
                f.required_permission = f.kind === "agent" ? "invoke" : "connect";
                render();
              },
            }, [
              el("option", { value: "device", selected: f.kind === "device", text: "Device (Workstation / Appliance)" }),
              el("option", { value: "agent", selected: f.kind === "agent", text: "Agent (MCP / A2A Agent)" }),
              el("option", { value: "mesh", selected: f.kind === "mesh", text: "Mesh (Control Plane pln_...)" }),
            ]),
          ]),
          el("label", { className: "wrb-label", text: "Name" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: f.name,
              placeholder: f.kind === "mesh" ? "e.g. Home Sovereign Mesh" : f.kind === "agent" ? "e.g. Code Review Agent" : "e.g. Build Node 01",
              required: true,
              onInput: function (e) { f.name = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Slug" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: f.slug,
              placeholder: "auto-from-name",
              onInput: function (e) { f.slug = e.target.value; },
            }),
          ]),
        ]));
        rForm.appendChild(el("div", { className: "wrb-grid-3" }, [
          el("label", { className: "wrb-label", text: "Reference ID (pln_... / device / agent)" }, [
            el("input", {
              type: "text",
              className: "wrb-input",
              value: f.ref_id,
              placeholder: f.kind === "mesh" ? "pln_home_mesh" : f.kind === "agent" ? "agent:reviewer" : "device:node-01",
              onInput: function (e) { f.ref_id = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "HTTPS Endpoint URL (optional)" }, [
            el("input", {
              type: "url",
              className: "wrb-input",
              value: f.endpoint_url,
              placeholder: "https://mesh.example.com",
              onInput: function (e) { f.endpoint_url = e.target.value; },
            }),
          ]),
          el("label", { className: "wrb-label", text: "Access Mode" }, [
            el("select", {
              className: "wrb-select",
              onChange: function (e) { f.access_mode = e.target.value; render(); },
            }, [
              el("option", { value: "members", selected: f.access_mode === "members", text: "Workspace Members" }),
              el("option", { value: "roles", selected: f.access_mode === "roles", text: "Role-Gated (AitherRBAC)" }),
              el("option", { value: "paid", selected: f.access_mode === "paid", text: "Paid Tier Entitled" }),
            ]),
          ]),
        ]));
        rForm.appendChild(el("div", { className: "wrb-grid-2" }, [
          el("label", { className: "wrb-label", text: "Required Permission" }, [
            el("select", {
              className: "wrb-select",
              onChange: function (e) { f.required_permission = e.target.value; },
            }, ["view", "connect", "invoke", "admin"].map(function (p) {
              return el("option", { value: p, selected: f.required_permission === p, text: p });
            })),
          ]),
          el("div", { className: "wrb-col" }, [
            el("span", { className: "wrb-fine", text: "Allowed Roles:" }),
            el("div", { className: "wrb-row" }, st.roles.map(function (r) {
              return el("label", { className: "wrb-check" }, [
                el("input", {
                  type: "checkbox",
                  checked: f.allowed_roles.indexOf(r.slug) >= 0,
                  onChange: function () { toggleInArray(f.allowed_roles, r.slug); },
                }),
                el("span", { text: r.name }),
              ]);
            })),
          ]),
        ]));
        rForm.appendChild(el("div", { className: "wrb-row" }, [
          el("button", { type: "submit", className: "wrb-btn", disabled: st.busy, text: st.editingResourceId ? "Save Resource RBAC" : "Register Resource" }),
          el("button", { type: "button", className: "wrb-btn-sec", text: "Cancel", onClick: function () { st.showResourceForm = false; resetResourceForm(); render(); } }),
        ]));
        root.appendChild(rForm);
      }

      // Resources Grid
      var list = st.resourceFilter === "all"
        ? st.resources
        : st.resources.filter(function (r) { return r.kind === st.resourceFilter; });
      if (!list.length) {
        root.appendChild(el("div", {
          className: "wrb-empty",
          text: "No devices, agents, or meshes registered in w/" + slug + " yet.",
        }));
        return;
      }

      var grid = el("div", { className: "wrb-grid" });
      list.forEach(function (item) {
        var killed = Boolean(item.killswitch_active);
        var allowedRoles = Array.isArray(item.allowed_roles) ? item.allowed_roles : [];
        var checkObj = st.resourceAccessChecks[item.id] || null;
        var epHref = safeHref(item.endpoint_url);
        var card = el("article", { className: "wrb-card", "data-resource-id": item.id });
        card.appendChild(el("div", { className: "wrb-card-head" }, [
          el("div", { className: "wrb-col" }, [
            el("h4", { text: item.name }),
            el("span", { className: "wrb-fine", text: item.kind + ":" + item.slug + (item.ref_id ? (" · " + item.ref_id) : "") }),
          ]),
          el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-badge " + (killed ? "err" : "ok"), text: killed ? "KILLED (FAIL-CLOSED)" : "ACTIVE" }),
            el("span", { className: "wrb-badge violet", text: (item.access_mode || "roles") + " · " + (item.required_permission || "view") }),
          ]),
        ]));
        if (allowedRoles.length) {
          card.appendChild(el("div", { className: "wrb-row" }, [
            el("span", { className: "wrb-fine", text: "Roles:" }),
          ].concat(allowedRoles.map(function (r) { return el("span", { className: "wrb-badge", text: r }); }))));
        }
        if (checkObj) {
          card.appendChild(el("div", { className: "wrb-row" }, [
            el("span", {
              className: "wrb-badge " + (checkObj.allowed ? "ok" : "err"),
              text: checkObj.allowed ? ("Access Verified: " + (checkObj.reason || "allowed")) : ("Blocked: " + (checkObj.reason || "denied")),
            }),
          ]));
        }
        var actions = el("div", { className: "wrb-row" });
        if (epHref && !killed) {
          actions.appendChild(el("a", {
            className: "wrb-btn-sec",
            href: epHref,
            target: /^https:\/\//i.test(epHref) ? "_blank" : undefined,
            rel: /^https:\/\//i.test(epHref) ? "noopener noreferrer" : undefined,
            text: "Endpoint ↗",
          }));
        }
        actions.appendChild(el("button", {
          type: "button",
          className: "wrb-btn-sec",
          text: "Check Access",
          onClick: function () { checkResourceAccess(item); },
        }));
        if (st.canManageWorld) {
          actions.appendChild(el("button", {
            type: "button",
            className: killed ? "wrb-btn" : "wrb-btn-danger",
            "data-wsrbac-killswitch": item.id,
            disabled: st.busy,
            text: killed ? "Resume Resource" : "Kill-Switch",
            onClick: function () { toggleResourceKillswitch(item); },
          }));
          actions.appendChild(el("button", {
            type: "button",
            className: "wrb-btn-sec",
            text: "Edit",
            onClick: function () {
              st.editingResourceId = item.id;
              st.showResourceForm = true;
              st.resourceForm = {
                kind: item.kind || "device",
                name: item.name || "",
                slug: item.slug || "",
                ref_id: item.ref_id || "",
                endpoint_url: item.endpoint_url || "",
                access_mode: item.access_mode || "roles",
                required_permission: item.required_permission || "connect",
                allowed_roles: allowedRoles.slice(),
              };
              render();
            },
          }));
          actions.appendChild(el("button", {
            type: "button",
            className: "wrb-btn-danger",
            disabled: st.busy,
            text: "Remove",
            onClick: function () { deleteResource(item); },
          }));
        }
        card.appendChild(actions);
        grid.appendChild(card);
      });
      root.appendChild(grid);
    }

    function renderAuditTab(root) {
      if (!st.canManageWorld) {
        root.appendChild(el("div", { className: "wrb-empty", text: "Only workspace leads and owners can view the immutable RBAC audit log or toggle Emergency Freeze." }));
        return;
      }

      // 1. Emergency Freeze External Access Card
      var freezeCard = el("div", { className: "wrb-card wrb-sec", "data-wsrbac-freeze": "1" }, [
        el("div", { className: "wrb-card-head" }, [
          el("div", { className: "wrb-col" }, [
            el("h4", { text: "Emergency Kill-Switch · Freeze External Access" }),
            el("p", {
              className: "wrb-fine",
              text: st.externalFrozen
                ? ("FROZEN: All non-owner/non-admin members and external guests receive fail-closed 403 (external_access_frozen)." + (st.freezeReason ? (" Reason: " + st.freezeReason) : ""))
                : "OPEN: Workspace apps, devices, agents, and meshes evaluate normal AitherRBAC roles and paid entitlements.",
            }),
          ]),
          el("span", {
            className: "wrb-badge " + (st.externalFrozen ? "err" : "ok"),
            text: st.externalFrozen ? "FROZEN (FAIL-CLOSED)" : "OPEN",
          }),
        ]),
        el("div", { className: "wrb-row" }, [
          el("input", {
            type: "text",
            className: "wrb-input",
            value: st.freezeReasonInput,
            placeholder: "Optional audit reason (e.g. Incident containment or key rotation)",
            onInput: function (e) { st.freezeReasonInput = e.target.value; },
          }),
          el("button", {
            type: "button",
            className: st.externalFrozen ? "wrb-btn" : "wrb-btn-danger",
            "data-wsrbac-freeze-btn": "1",
            disabled: st.busy,
            text: st.externalFrozen ? "Unfreeze External Access" : "Freeze External Access",
            onClick: toggleExternalFreeze,
          }),
        ]),
      ]);
      root.appendChild(freezeCard);

      // 2. View As Simulator shortcut right inside Audit & Freeze too
      renderSimulatorBar(root);

      // 3. Immutable RBAC Audit Log (last 50 events)
      var auditSec = el("section", { className: "wrb-sec" });
      auditSec.appendChild(el("div", { className: "wrb-card-head wrb-mb8" }, [
        el("h4", { className: "wrb-sec-title", text: "Immutable RBAC Audit Log · Last " + Math.min(50, st.auditEvents.length) + " Events" }),
        el("button", { type: "button", className: "wrb-btn-sec", disabled: st.busy, text: "↻ Refresh Audit Log", onClick: refreshAuditLog }),
      ]));

      if (!st.auditEvents.length) {
        auditSec.appendChild(el("div", { className: "wrb-empty", text: "No RBAC audit events recorded yet for w/" + slug + "." }));
      } else {
        var tbl = el("table", { className: "wrb-table" });
        tbl.appendChild(el("thead", null, [
          el("tr", null, [
            el("th", { text: "Timestamp" }),
            el("th", { text: "Actor" }),
            el("th", { text: "Action" }),
            el("th", { text: "Target" }),
            el("th", { text: "Detail" }),
          ]),
        ]));
        var tbody = el("tbody");
        st.auditEvents.slice(0, 50).forEach(function (ev) {
          var detailStr = "";
          if (ev.detail && typeof ev.detail === "object") {
            try { detailStr = JSON.stringify(ev.detail).slice(0, 180); } catch (_) { detailStr = ""; }
          } else if (ev.detail_json) {
            detailStr = String(ev.detail_json).slice(0, 180);
          }
          tbody.appendChild(el("tr", null, [
            el("td", { text: String(ev.created_at || "").replace("T", " ").slice(0, 19) }),
            el("td", { text: ev.actor_login ? ("@" + ev.actor_login) : (ev.actor_id || "system") }),
            el("td", null, [el("span", { className: "wrb-badge info", text: ev.action || "event" })]),
            el("td", { text: ev.target || "-" }),
            el("td", { text: detailStr || "-" }),
          ]));
        });
        tbl.appendChild(tbody);
        auditSec.appendChild(el("div", { className: "wrb-table-wrap" }, [tbl]));
      }
      root.appendChild(auditSec);
    }

    function render() {
      clearNode(container);
      var root = el("section", {
        className: "wrb" + (compact ? " compact" : ""),
        "data-workspace-rbac": slug,
        "aria-label": "Workspace Apps, AitherRBAC and Paid Access",
      });

      root.appendChild(el("div", { className: "wrb-head" }, [
        el("div", { className: "wrb-col" }, [
          el("h3", { className: "wrb-title", text: projectName + " · Apps, AitherRBAC & Paid Access" }),
          el("p", {
            className: "wrb-sub",
            text: "Manage live apps & services, custom per-app View/Use/Admin permissions via Aionyn + AitherDirectory, invite auto-role rules, devices/agents/meshes kill-switch, and $2.99 paid creator app access.",
          }),
        ]),
        el("div", { className: "wrb-row" }, [
          el("span", { className: "wrb-badge ok", text: "Aionyn + AitherDirectory" }),
          el("span", { className: "wrb-badge", text: "w/" + slug }),
        ]),
      ]));

      if (st.externalFrozen) {
        root.appendChild(el("div", { className: "wrb-notice err", role: "alert", "data-wsrbac-frozen-banner": "1" }, [
          el("span", {
            text: "EMERGENCY FREEZE ACTIVE — External and non-admin access to w/" + slug + " is frozen (fail-closed 403)." + (st.freezeReason ? (" Reason: " + st.freezeReason) : ""),
          }),
          st.canManageWorld
            ? el("button", { type: "button", className: "wrb-btn-sec", text: "Manage Freeze", onClick: function () { st.tab = "audit"; render(); } })
            : null,
        ]));
      }

      if (st.notice) {
        root.appendChild(el("div", { className: "wrb-notice" + (st.noticeErr ? " err" : ""), role: "status" }, [
          el("span", { text: st.notice }),
          el("button", { type: "button", className: "wrb-btn-sec", text: "Dismiss", onClick: function () { notify("", false); } }),
        ]));
      }

      // 5-Tab Navigation Bar
      var tablist = el("div", { className: "wrb-tabs", role: "tablist" }, [
        el("button", {
          type: "button",
          role: "tab",
          "aria-selected": st.tab === "apps" ? "true" : "false",
          className: "wrb-tab" + (st.tab === "apps" ? " on" : ""),
          text: "Apps & Services Catalog (" + st.apps.length + ")",
          onClick: function () { st.tab = "apps"; render(); },
        }),
        el("button", {
          type: "button",
          role: "tab",
          "aria-selected": st.tab === "roles" ? "true" : "false",
          className: "wrb-tab" + (st.tab === "roles" ? " on" : ""),
          text: "Roles & Permissions (" + st.roles.length + ")",
          onClick: function () { st.tab = "roles"; render(); },
        }),
        el("button", {
          type: "button",
          role: "tab",
          "aria-selected": st.tab === "invites" ? "true" : "false",
          className: "wrb-tab" + (st.tab === "invites" ? " on" : ""),
          text: "Invite Automation (" + st.inviteRules.length + ")",
          onClick: function () { st.tab = "invites"; render(); },
        }),
        el("button", {
          type: "button",
          role: "tab",
          "aria-selected": st.tab === "resources" ? "true" : "false",
          className: "wrb-tab" + (st.tab === "resources" ? " on" : ""),
          text: "Devices, Agents & Meshes (" + st.resources.length + ")",
          onClick: function () { st.tab = "resources"; render(); },
        }),
        el("button", {
          type: "button",
          role: "tab",
          "aria-selected": st.tab === "audit" ? "true" : "false",
          className: "wrb-tab" + (st.tab === "audit" ? " on" : ""),
          text: "Audit & Freeze" + (st.externalFrozen ? " [FROZEN]" : " (" + st.auditEvents.length + ")"),
          onClick: function () { st.tab = "audit"; render(); },
        }),
      ]);
      root.appendChild(tablist);

      if (st.loading && !st.apps.length && !st.roles.length && !st.resources.length) {
        root.appendChild(el("div", { className: "wrb-empty", text: "Loading Workspace Apps & AitherRBAC…" }));
      } else if (st.tab === "roles") {
        renderRolesTab(root);
      } else if (st.tab === "invites") {
        renderInvitesTab(root);
      } else if (st.tab === "resources") {
        renderResourcesTab(root);
      } else if (st.tab === "audit") {
        renderAuditTab(root);
      } else {
        renderAppsTab(root);
      }

      container.appendChild(root);
    }

    loadAll();
  }

  if (typeof window !== "undefined") {
    window.OpenAWWorkspaceRBAC = {
      mount: mountWorkspaceRbac,
      formatPriceCents: formatPriceCents,
      formatAccessBadge: formatAccessBadge,
      safeHref: safeHref,
      AITHERIUM_PRODUCTION_MANIFEST: AITHERIUM_PRODUCTION_MANIFEST,
      VERSION: "1.0.0",
    };
  }
})();
