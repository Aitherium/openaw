// Canonical production Aitherium apps & services catalog and idempotent
// w/aitherium workspace RBAC + invite automation dogfood seeder for openAW D1.
// Grounded strictly in live production manifests (MASTER-CATALOG.md,
// AitherOS/config/tunnel-routes.yaml, AitherOS/config/services.yaml).
// Never includes retired services (e.g., aitheros-mediaforge:8200,
// deepseek-v4-flash-pool, chelle.aitherium.com, gobbonet.aitherium.com).

export const AITHERIUM_WORKSPACE_SLUG = "aitherium";

export const AITHERIUM_RETIRED_SERVICES = Object.freeze([
  "aitheros-mediaforge",
  "mediaforge.aitherium.com",
  "deepseek-v4-flash-pool",
  "chelle.aitherium.com",
  "gobbonet.aitherium.com",
  "portal.aitherium.com",
  "forge.aitherium.com",
  "jgames-api.aitherium.com",
]);

export const AITHERIUM_APP_CATEGORIES = Object.freeze([
  {
    slug: "core-os",
    name: "Core OS & Search",
    description: "Sovereign local-first operating systems, search, copilot, mesh, and compute.",
  },
  {
    slug: "identity-security",
    name: "Identity, Directory, Mail & Security",
    description: "Aionyn SSO, AitherDirectory RBAC, sovereign mail, MicroSec Threat Intel, and AgentVS benchmarks.",
  },
  {
    slug: "creative-commerce",
    name: "Creative, Commerce & Engine",
    description: "Iris / Eusyra Creator Studio, AitherShop commerce, Plutus markets, and DarkMatter 3D Engine.",
  },
  {
    slug: "occupysaas-hydra",
    name: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    description: "Apache-2.0 clean-room enterprise SaaS replacements federated with Aionyn and ZeroAuthy.",
  },
]);

export const AITHERIUM_PRODUCTION_APPS = Object.freeze([
  // ── Core OS & Search ────────────────────────────────────────────────────
  Object.freeze({
    slug: "homeos",
    name: "HomeOS",
    kind: "app",
    category: "Core OS & Search",
    category_slug: "core-os",
    url: "https://home.aitherium.com",
    access_mode: "public",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze([]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Free $0 · Core OS",
    icon: "HM",
    description: "Local-first personal AI HomeOS (Hearth) — always $0 free, sovereign desktop and home assistant.",
    status: "live",
    pinned: true,
    position: 10,
  }),
  Object.freeze({
    slug: "aitheros",
    name: "AitherOS",
    kind: "app",
    category: "Core OS & Search",
    category_slug: "core-os",
    url: "https://aither.aitherium.com",
    access_mode: "members",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Living OS",
    icon: "AO",
    description: "Sovereign multi-agent operating system, Living Desktop, encrypted Relay, and persistent team workspace.",
    status: "live",
    pinned: true,
    position: 20,
  }),
  Object.freeze({
    slug: "a30-search",
    name: "a30.sh Search",
    kind: "service",
    category: "Core OS & Search",
    category_slug: "core-os",
    url: "https://a30.sh",
    access_mode: "public",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze([]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Search",
    icon: "30",
    description: "Sovereign AI web search, 12-specialist A2A deep research, and one-line installer registry.",
    status: "live",
    pinned: true,
    position: 30,
  }),
  Object.freeze({
    slug: "opencopilot",
    name: "OpenCopilot",
    kind: "app",
    category: "Core OS & Search",
    category_slug: "core-os",
    url: "https://opencopilot.dev",
    access_mode: "public",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze([]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Dev Copilot",
    icon: "OC",
    description: "Open-source sovereign coding copilot and dev environment pack powered by local AitherZeal-35B and Fusion.",
    status: "live",
    pinned: true,
    position: 40,
  }),
  Object.freeze({
    slug: "openaw",
    name: "openAW",
    kind: "app",
    category: "Core OS & Search",
    category_slug: "core-os",
    url: "https://www.openaw.org",
    access_mode: "public",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze([]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Hub",
    icon: "AW",
    description: "Open Access World — search, Deep Research, workspaces, installable apps, and open communities.",
    status: "live",
    pinned: true,
    position: 50,
  }),
  Object.freeze({
    slug: "aithermesh",
    name: "AitherMesh",
    kind: "service",
    category: "Core OS & Search",
    category_slug: "core-os",
    url: "https://www.openaw.org/mesh",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Sovereign Mesh",
    icon: "AM",
    description: "Multi-plane WireGuard overlay, Headscale per-device RBAC, one-way trusts, and instant kill-switch control plane.",
    status: "live",
    pinned: true,
    position: 60,
  }),
  Object.freeze({
    slug: "fairies",
    name: "FAIRIES",
    kind: "service",
    category: "Core OS & Search",
    category_slug: "core-os",
    url: "https://fairies.space",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · HPC Cluster",
    icon: "FR",
    description: "FAIRIES distributed sovereign HPC compute cluster and multi-node AI inference fabric.",
    status: "live",
    pinned: false,
    position: 70,
  }),

  // ── Identity, Directory, Mail & Security ────────────────────────────────
  Object.freeze({
    slug: "aionyn",
    name: "Aionyn / AitherIdentity",
    kind: "service",
    category: "Identity, Directory, Mail & Security",
    category_slug: "identity-security",
    url: "https://aionyn.com",
    access_mode: "public",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze([]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · OIDC SSO",
    icon: "AI",
    description: "Unified Aitherium OIDC/PKCE SSO, passkeys, Lockbox vault, and cross-property identity claims.",
    status: "live",
    pinned: true,
    position: 110,
  }),
  Object.freeze({
    slug: "aitherdirectory",
    name: "AitherDirectory",
    kind: "service",
    category: "Identity, Directory, Mail & Security",
    category_slug: "identity-security",
    url: "https://idp.aitherium.com/identity",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Directory RBAC",
    icon: "AD",
    description: "Sovereign identity directory (LDAP/HTTP) syncing canonical workspace roles, member bindings, and app entitlements.",
    status: "live",
    pinned: false,
    position: 120,
  }),
  Object.freeze({
    slug: "aithermail",
    name: "AitherMail",
    kind: "app",
    category: "Identity, Directory, Mail & Security",
    category_slug: "identity-security",
    url: "https://mail.aitherium.com",
    access_mode: "members",
    default_roles: Object.freeze(["owner", "core-eng", "operator"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Sovereign Mail",
    icon: "ML",
    description: "Zero-config sovereign workspace email and MailCore SMTP gateway with Decision-Card outbound gates.",
    status: "live",
    pinned: false,
    position: 130,
  }),
  Object.freeze({
    slug: "aithersecurity",
    name: "AitherSecurity / Threat Intel",
    kind: "service",
    category: "Identity, Directory, Mail & Security",
    category_slug: "identity-security",
    url: "https://app.aitherium.com/microsec",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · MicroSec SOC",
    icon: "MS",
    description: "Zero-libc Awzeal MicroSec runtime, Threat Intel classifier, Autonomous SOC, and Ed25519 awseal verification.",
    status: "live",
    pinned: false,
    position: 140,
  }),
  Object.freeze({
    slug: "aitherbench",
    name: "AitherBench",
    kind: "service",
    category: "Identity, Directory, Mail & Security",
    category_slug: "identity-security",
    url: "https://agentvs.ai",
    access_mode: "public",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze([]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Benchmarks",
    icon: "AB",
    description: "Reproducible Harbor coding-agent and SecBench security-agent benchmark leaderboard on AgentVS.AI.",
    status: "live",
    pinned: false,
    position: 150,
  }),

  // ── Creative, Commerce & Engine ─────────────────────────────────────────
  Object.freeze({
    slug: "eusyra-studio",
    name: "Iris / Eusyra Studio",
    kind: "app",
    category: "Creative, Commerce & Engine",
    category_slug: "creative-commerce",
    url: "https://eusyra.com",
    access_mode: "paid",
    default_roles: Object.freeze(["owner", "core-eng", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "beta-tester", "app-customer"]),
    price_cents: 299,
    currency: "USD",
    billing_interval: "monthly",
    auto_role_id: "app-customer",
    badge: "Creator Tier · $2.99/mo",
    icon: "ES",
    description: "Unified Iris and Eusyra Creator Studio for art, film, music, and $2.99 creator packs (engine built into aitheros-iris).",
    status: "live",
    pinned: true,
    position: 210,
  }),
  Object.freeze({
    slug: "aithershop",
    name: "AitherShop",
    kind: "app",
    category: "Creative, Commerce & Engine",
    category_slug: "creative-commerce",
    url: "https://shop.aitherium.com",
    access_mode: "public",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]),
    allowed_roles: Object.freeze([]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · Storefront",
    icon: "SH",
    description: "Canonical Stripe storefront, Aither Pass, license issuance, and self-serve SKU provisioning.",
    status: "live",
    pinned: false,
    position: 220,
  }),
  Object.freeze({
    slug: "plutus",
    name: "Plutus",
    kind: "app",
    category: "Creative, Commerce & Engine",
    category_slug: "creative-commerce",
    url: "https://plutus.aitherium.com",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "beta-tester"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "beta-tester"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Preview · Markets",
    icon: "PL",
    description: "Sovereign markets intelligence, news catalysts, world-model forecasting, and co-pilot Decision Cards.",
    status: "preview",
    pinned: false,
    position: 230,
  }),
  Object.freeze({
    slug: "darkmatter-engine",
    name: "DarkMatter Engine",
    kind: "service",
    category: "Creative, Commerce & Engine",
    category_slug: "creative-commerce",
    url: "https://darkmatter-core.agentvs.ai/nyc",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "partner", "beta-tester"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "partner", "beta-tester"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · 3D Engine",
    icon: "DM",
    description: "Clean-room 3D engineering physics, procedural OSM Earth worlds, and embodied VRM simulation engine.",
    status: "live",
    pinned: false,
    position: 240,
  }),

  // ── OccupySaaS 10-Headed Hydra (UprizeOS Preview) ───────────────────────
  Object.freeze({
    slug: "salescompel",
    name: "SalesCompel",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://crm.aitherium.com",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · OccupySaaS CRM",
    icon: "SC",
    description: "Apache-2.0 clean-room Salesforce CRM replacement for deals, accounts, SOQL, and GTM pipelines.",
    status: "live",
    pinned: false,
    position: 310,
  }),
  Object.freeze({
    slug: "servidora",
    name: "Servidora",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://servidora.aitherium.com",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · OccupySaaS ITSM",
    icon: "SV",
    description: "Apache-2.0 clean-room ServiceNow-compatible ITSM and Help Desk with SLAs, flows, and AI triage.",
    status: "live",
    pinned: false,
    position: 320,
  }),
  Object.freeze({
    slug: "sophidora",
    name: "Sophidora",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://sophidora.aitherium.com",
    access_mode: "members",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · OccupySaaS Wiki",
    icon: "SP",
    description: "Apache-2.0 clean-room Confluence-compatible Team Wiki and Knowledge Base with SHA-256 revision history.",
    status: "live",
    pinned: false,
    position: 330,
  }),
  Object.freeze({
    slug: "gidora",
    name: "Gidora",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://www.openaw.org/#c=__tasks__",
    access_mode: "members",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "beta-tester"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "beta-tester"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Preview · OccupySaaS Issues",
    icon: "GD",
    description: "Apache-2.0 clean-room Jira-compatible issue tracker, sprint boards, and JQL automation (UprizeOS Preview).",
    status: "preview",
    pinned: false,
    position: 340,
  }),
  Object.freeze({
    slug: "zeroauthy",
    name: "ZeroAuthy",
    kind: "service",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://zeroauthy.aitherium.com/admin/",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Live · OccupySaaS IdP",
    icon: "ZA",
    description: "Apache-2.0 clean-room Auth0 OIDC, SAML, and MFA identity provider with openAW Space RBAC sync.",
    status: "live",
    pinned: false,
    position: 350,
  }),
  Object.freeze({
    slug: "serenehr",
    name: "SereneHR",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://www.openaw.org/#c=__serenehr__",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "operator"]),
    allowed_roles: Object.freeze(["owner", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Preview · OccupySaaS HR",
    icon: "HR",
    description: "Apache-2.0 clean-room BambooHR-compatible directory, org chart, PTO approvals, and onboarding (Preview).",
    status: "preview",
    pinned: false,
    position: 360,
  }),
  Object.freeze({
    slug: "datawell",
    name: "Datawell",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://www.openaw.org/#c=__datawell__",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Preview · OccupySaaS Lakehouse",
    icon: "DW",
    description: "Apache-2.0 clean-room Databricks-compatible Unity Catalog, read-only SQL sandbox, and notebooks (Preview).",
    status: "preview",
    pinned: false,
    position: 370,
  }),
  Object.freeze({
    slug: "whisperwell",
    name: "Whisperwell",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://www.openaw.org/#c=__whisperwell__",
    access_mode: "members",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Preview · OccupySaaS Chat",
    icon: "WW",
    description: "Apache-2.0 clean-room Zulip-compatible topic-threaded team chat and AitherRelay federation (Preview).",
    status: "preview",
    pinned: false,
    position: 380,
  }),
  Object.freeze({
    slug: "greetwell",
    name: "Greetwell",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://www.openaw.org/#c=__greetwell__",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "core-eng", "operator", "partner"]),
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Preview · OccupySaaS Support",
    icon: "GW",
    description: "Apache-2.0 clean-room Intercom-compatible customer support inbox, contacts, and Help Center (Preview).",
    status: "preview",
    pinned: false,
    position: 390,
  }),
  Object.freeze({
    slug: "signxline",
    name: "SignXLine",
    kind: "app",
    category: "OccupySaaS 10-Headed Hydra (UprizeOS Preview)",
    category_slug: "occupysaas-hydra",
    url: "https://www.openaw.org/#c=__docs__",
    access_mode: "roles",
    default_roles: Object.freeze(["owner", "operator", "partner"]),
    allowed_roles: Object.freeze(["owner", "operator", "partner"]),
    price_cents: 0,
    currency: "USD",
    billing_interval: "one_time",
    auto_role_id: "",
    badge: "Preview · OccupySaaS eSign",
    icon: "SX",
    description: "Apache-2.0 clean-room DocuSign-compatible e-signature envelopes and sealed PDF audit trails (Preview).",
    status: "preview",
    pinned: false,
    position: 400,
  }),
]);

export const AITHERIUM_DEFAULT_RESOURCES = Object.freeze([
  // ── Meshes ──────────────────────────────────────────────────────────────
  Object.freeze({
    kind: "mesh",
    slug: "aithermesh-primary",
    name: "AitherMesh Sovereign Control Plane",
    ref_id: "pln_aitherium_primary",
    endpoint_url: "https://www.openaw.org/mesh",
    access_mode: "roles",
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    required_permission: "connect",
    killswitch_active: false,
    metadata: Object.freeze({
      dns_domain: "aither.mesh",
      onboarding_cmd: "adk mesh join",
      self_host_cmd: "adk mesh init",
      category: "Sovereign Mesh",
    }),
  }),
  Object.freeze({
    kind: "mesh",
    slug: "aithermesh-discovery",
    name: "AitherMesh Endpoint Discovery",
    ref_id: "pln_aitherium_discovery",
    endpoint_url: "https://mesh.aitherium.com/mesh/headscale-endpoint.json",
    access_mode: "roles",
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner"]),
    required_permission: "view",
    killswitch_active: false,
    metadata: Object.freeze({
      role: "discovery",
      onboarding_cmd: "adk mesh join",
      category: "Sovereign Mesh",
    }),
  }),
  // ── Canonical Production Agents (Forge Fleet) ───────────────────────────
  Object.freeze({
    kind: "agent",
    slug: "aither",
    name: "Aither (Core Sovereign Orchestrator)",
    ref_id: "agent:aither",
    endpoint_url: "https://mcp.aitherium.com/mcp",
    access_mode: "members",
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    required_permission: "invoke",
    killswitch_active: false,
    metadata: Object.freeze({ division: "core", protocol: "mcp" }),
  }),
  Object.freeze({
    kind: "agent",
    slug: "demiurge",
    name: "Demiurge (Code Forge & Engineering Agent)",
    ref_id: "agent:demiurge",
    endpoint_url: "https://mcp.aitherium.com/mcp",
    access_mode: "roles",
    allowed_roles: Object.freeze(["owner", "core-eng"]),
    required_permission: "invoke",
    killswitch_active: false,
    metadata: Object.freeze({ division: "core", protocol: "mcp" }),
  }),
  Object.freeze({
    kind: "agent",
    slug: "atlas",
    name: "Atlas (Infrastructure & Fleet Ops Agent)",
    ref_id: "agent:atlas",
    endpoint_url: "https://mcp.aitherium.com/mcp",
    access_mode: "roles",
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    required_permission: "invoke",
    killswitch_active: false,
    metadata: Object.freeze({ division: "core", protocol: "mcp" }),
  }),
  Object.freeze({
    kind: "agent",
    slug: "iris",
    name: "Iris (Creative & Eusyra Studio Agent)",
    ref_id: "agent:iris",
    endpoint_url: "https://eusyra.com",
    access_mode: "paid",
    allowed_roles: Object.freeze(["owner", "core-eng", "beta-tester", "app-customer"]),
    required_permission: "invoke",
    killswitch_active: false,
    metadata: Object.freeze({ division: "specialists", app_slug: "eusyra-studio" }),
  }),
  Object.freeze({
    kind: "agent",
    slug: "lyra",
    name: "Lyra (Deep Research & Verification Agent)",
    ref_id: "agent:lyra",
    endpoint_url: "https://a30.sh",
    access_mode: "members",
    allowed_roles: Object.freeze(["owner", "core-eng", "operator", "partner", "beta-tester"]),
    required_permission: "invoke",
    killswitch_active: false,
    metadata: Object.freeze({ division: "specialists", protocol: "a2a" }),
  }),
  Object.freeze({
    kind: "agent",
    slug: "athena",
    name: "Athena (MicroSec & Threat Intel Agent)",
    ref_id: "agent:athena",
    endpoint_url: "https://app.aitherium.com/microsec",
    access_mode: "roles",
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    required_permission: "invoke",
    killswitch_active: false,
    metadata: Object.freeze({ division: "specialists", protocol: "mcp" }),
  }),
  // ── Sovereign Fleet Device Template (Zero Private IPs / Zero PII) ───────
  Object.freeze({
    kind: "device",
    slug: "awnix-appliance-fleet",
    name: "awnix Sovereign Appliance Fleet",
    ref_id: "device:awnix-fleet",
    endpoint_url: "https://www.openaw.org/mesh",
    access_mode: "roles",
    allowed_roles: Object.freeze(["owner", "core-eng", "operator"]),
    required_permission: "connect",
    killswitch_active: false,
    metadata: Object.freeze({
      onboarding_cmd: "adk mesh join",
      self_host_cmd: "adk mesh init",
      os: "awnix-bootc",
    }),
  }),
]);

function buildAllAppGrants(level) {
  const out = {};
  for (const app of AITHERIUM_PRODUCTION_APPS) {
    out[app.slug] = Object.freeze([...level]);
  }
  for (const res of AITHERIUM_DEFAULT_RESOURCES) {
    out[`${res.kind}:${res.slug}`] = Object.freeze(["view", "connect", "invoke", "admin"]);
  }
  return Object.freeze(out);
}

export const AITHERIUM_DEFAULT_ROLES = Object.freeze([
  Object.freeze({
    slug: "owner",
    name: "Owner",
    description: "Full sovereign control across w/aitherium apps, RBAC roles, invite automation, billing, and AitherDirectory sync.",
    color: "gold",
    is_builtin: true,
    priority: 100,
    permissions: Object.freeze([
      "apps:use",
      "apps:manage",
      "members:invite",
      "roles:manage",
      "billing:manage",
      "directory:sync",
    ]),
    app_grants: buildAllAppGrants(["view", "use", "admin"]),
  }),
  Object.freeze({
    slug: "core-eng",
    name: "Core Engineering",
    description: "Core AitherOS and OccupySaaS engineers with build/admin access across platform, mesh, security, and engineering apps.",
    color: "accent",
    is_builtin: false,
    priority: 85,
    permissions: Object.freeze(["apps:use", "apps:manage", "members:invite"]),
    app_grants: Object.freeze({
      homeos: Object.freeze(["view", "use", "admin"]),
      aitheros: Object.freeze(["view", "use", "admin"]),
      "a30-search": Object.freeze(["view", "use", "admin"]),
      opencopilot: Object.freeze(["view", "use", "admin"]),
      openaw: Object.freeze(["view", "use", "admin"]),
      aithermesh: Object.freeze(["view", "use", "admin"]),
      fairies: Object.freeze(["view", "use", "admin"]),
      aionyn: Object.freeze(["view", "use"]),
      aitherdirectory: Object.freeze(["view", "use", "admin"]),
      aithermail: Object.freeze(["view", "use"]),
      aithersecurity: Object.freeze(["view", "use", "admin"]),
      aitherbench: Object.freeze(["view", "use", "admin"]),
      "eusyra-studio": Object.freeze(["view", "use", "admin"]),
      aithershop: Object.freeze(["view", "use"]),
      plutus: Object.freeze(["view", "use", "admin"]),
      "darkmatter-engine": Object.freeze(["view", "use", "admin"]),
      salescompel: Object.freeze(["view", "use"]),
      servidora: Object.freeze(["view", "use", "admin"]),
      sophidora: Object.freeze(["view", "use", "admin"]),
      gidora: Object.freeze(["view", "use", "admin"]),
      zeroauthy: Object.freeze(["view", "use", "admin"]),
      datawell: Object.freeze(["view", "use", "admin"]),
      whisperwell: Object.freeze(["view", "use"]),
      greetwell: Object.freeze(["view", "use"]),
      "mesh:aithermesh-primary": Object.freeze(["view", "connect", "admin"]),
      "mesh:aithermesh-discovery": Object.freeze(["view", "connect"]),
      "agent:aither": Object.freeze(["view", "invoke", "admin"]),
      "agent:demiurge": Object.freeze(["view", "invoke", "admin"]),
      "agent:atlas": Object.freeze(["view", "invoke", "admin"]),
      "agent:iris": Object.freeze(["view", "invoke", "admin"]),
      "agent:lyra": Object.freeze(["view", "invoke", "admin"]),
      "agent:athena": Object.freeze(["view", "invoke", "admin"]),
      "device:awnix-appliance-fleet": Object.freeze(["view", "connect", "admin"]),
    }),
  }),
  Object.freeze({
    slug: "operator",
    name: "Operator",
    description: "Fleet, identity, ITSM, HR, and support operators running day-to-day sovereign infrastructure and customer workflows.",
    color: "violet",
    is_builtin: false,
    priority: 75,
    permissions: Object.freeze(["apps:use", "members:invite"]),
    app_grants: Object.freeze({
      homeos: Object.freeze(["view", "use"]),
      aitheros: Object.freeze(["view", "use"]),
      "a30-search": Object.freeze(["view", "use"]),
      opencopilot: Object.freeze(["view", "use"]),
      openaw: Object.freeze(["view", "use"]),
      aithermesh: Object.freeze(["view", "use", "admin"]),
      fairies: Object.freeze(["view", "use"]),
      aionyn: Object.freeze(["view", "use"]),
      aitherdirectory: Object.freeze(["view", "use", "admin"]),
      aithermail: Object.freeze(["view", "use", "admin"]),
      aithersecurity: Object.freeze(["view", "use", "admin"]),
      aitherbench: Object.freeze(["view", "use"]),
      aithershop: Object.freeze(["view", "use"]),
      salescompel: Object.freeze(["view", "use"]),
      servidora: Object.freeze(["view", "use", "admin"]),
      sophidora: Object.freeze(["view", "use"]),
      gidora: Object.freeze(["view", "use"]),
      zeroauthy: Object.freeze(["view", "use", "admin"]),
      serenehr: Object.freeze(["view", "use", "admin"]),
      datawell: Object.freeze(["view", "use"]),
      whisperwell: Object.freeze(["view", "use"]),
      greetwell: Object.freeze(["view", "use", "admin"]),
      signxline: Object.freeze(["view", "use", "admin"]),
      "mesh:aithermesh-primary": Object.freeze(["view", "connect", "admin"]),
      "mesh:aithermesh-discovery": Object.freeze(["view", "connect"]),
      "agent:aither": Object.freeze(["view", "invoke"]),
      "agent:atlas": Object.freeze(["view", "invoke", "admin"]),
      "agent:lyra": Object.freeze(["view", "invoke"]),
      "agent:athena": Object.freeze(["view", "invoke", "admin"]),
      "device:awnix-appliance-fleet": Object.freeze(["view", "connect", "admin"]),
    }),
  }),
  Object.freeze({
    slug: "partner",
    name: "Partner",
    description: "Verified field partners and publishers collaborating on deployments, CRM pipelines, docs, and e-signatures.",
    color: "info",
    is_builtin: false,
    priority: 50,
    permissions: Object.freeze(["apps:use"]),
    app_grants: Object.freeze({
      homeos: Object.freeze(["view", "use"]),
      aitheros: Object.freeze(["view", "use"]),
      "a30-search": Object.freeze(["view", "use"]),
      opencopilot: Object.freeze(["view", "use"]),
      openaw: Object.freeze(["view", "use"]),
      fairies: Object.freeze(["view", "use"]),
      aionyn: Object.freeze(["view", "use"]),
      aitherbench: Object.freeze(["view", "use"]),
      aithershop: Object.freeze(["view", "use"]),
      "darkmatter-engine": Object.freeze(["view", "use"]),
      salescompel: Object.freeze(["view", "use"]),
      sophidora: Object.freeze(["view", "use"]),
      whisperwell: Object.freeze(["view", "use"]),
      greetwell: Object.freeze(["view", "use"]),
      signxline: Object.freeze(["view", "use"]),
      "mesh:aithermesh-discovery": Object.freeze(["view"]),
      "agent:aither": Object.freeze(["view", "invoke"]),
      "agent:lyra": Object.freeze(["view", "invoke"]),
    }),
  }),
  Object.freeze({
    slug: "beta-tester",
    name: "Beta Tester",
    description: "Early-access testers dogfooding AitherOS, Plutus, DarkMatter Engine, and UprizeOS Hydra Preview apps.",
    color: "ok",
    is_builtin: false,
    priority: 40,
    permissions: Object.freeze(["apps:use"]),
    app_grants: Object.freeze({
      homeos: Object.freeze(["view", "use"]),
      aitheros: Object.freeze(["view", "use"]),
      "a30-search": Object.freeze(["view", "use"]),
      opencopilot: Object.freeze(["view", "use"]),
      openaw: Object.freeze(["view", "use"]),
      aionyn: Object.freeze(["view", "use"]),
      aitherbench: Object.freeze(["view", "use"]),
      "eusyra-studio": Object.freeze(["view", "use"]),
      aithershop: Object.freeze(["view", "use"]),
      plutus: Object.freeze(["view", "use"]),
      "darkmatter-engine": Object.freeze(["view", "use"]),
      sophidora: Object.freeze(["view", "use"]),
      gidora: Object.freeze(["view", "use"]),
      whisperwell: Object.freeze(["view", "use"]),
      "agent:aither": Object.freeze(["view", "invoke"]),
      "agent:iris": Object.freeze(["view", "invoke"]),
      "agent:lyra": Object.freeze(["view", "invoke"]),
    }),
  }),
  Object.freeze({
    slug: "app-customer",
    name: "App Customer",
    description: "Auto-assigned role for paying $2.99 creator-tier subscribers unlocking Iris / Eusyra Studio plus all $0 free apps.",
    color: "amber",
    is_builtin: false,
    priority: 30,
    permissions: Object.freeze(["apps:use"]),
    app_grants: Object.freeze({
      homeos: Object.freeze(["view", "use"]),
      "a30-search": Object.freeze(["view", "use"]),
      opencopilot: Object.freeze(["view", "use"]),
      openaw: Object.freeze(["view", "use"]),
      aionyn: Object.freeze(["view", "use"]),
      aitherbench: Object.freeze(["view", "use"]),
      aithershop: Object.freeze(["view", "use"]),
      "eusyra-studio": Object.freeze(["view", "use"]),
      "agent:iris": Object.freeze(["view", "invoke"]),
    }),
  }),
]);

export const AITHERIUM_DEFAULT_INVITE_RULES = Object.freeze([
  Object.freeze({
    id_suffix: "core_domain",
    name: "Aitherium Staff Email Auto-Role",
    trigger_kind: "email_domain",
    match_value: "aitherium.com",
    assign_role_ids: Object.freeze(["core-eng"]),
    grant_app_slugs: Object.freeze([
      "aitheros",
      "aithermesh",
      "aitherdirectory",
      "aithersecurity",
      "servidora",
      "sophidora",
    ]),
    enabled: true,
  }),
  Object.freeze({
    id_suffix: "aionyn_operators",
    name: "Aionyn Operators Group Sync",
    trigger_kind: "aionyn_group",
    match_value: "aitherium:operators",
    assign_role_ids: Object.freeze(["operator"]),
    grant_app_slugs: Object.freeze([
      "aithermesh",
      "aithermail",
      "aithersecurity",
      "servidora",
      "zeroauthy",
    ]),
    enabled: true,
  }),
  Object.freeze({
    id_suffix: "aionyn_partners",
    name: "Aionyn Field Partners Group",
    trigger_kind: "aionyn_group",
    match_value: "aitherium:partners",
    assign_role_ids: Object.freeze(["partner"]),
    grant_app_slugs: Object.freeze([
      "aitheros",
      "salescompel",
      "sophidora",
      "signxline",
    ]),
    enabled: true,
  }),
  Object.freeze({
    id_suffix: "community_beta",
    name: "Community Beta Preview Join",
    trigger_kind: "any_join",
    match_value: "*",
    assign_role_ids: Object.freeze(["beta-tester"]),
    grant_app_slugs: Object.freeze([
      "homeos",
      "openaw",
      "a30-search",
      "opencopilot",
      "aitherbench",
      "sophidora",
      "gidora",
      "whisperwell",
    ]),
    enabled: true,
  }),
]);

function resolveDb(dbOrEnv) {
  if (!dbOrEnv) return null;
  if (typeof dbOrEnv.prepare === "function") return dbOrEnv;
  if (dbOrEnv.DB && typeof dbOrEnv.DB.prepare === "function") return dbOrEnv.DB;
  return null;
}

function safeIdSegment(val, maxLen = 40) {
  return String(val || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLen) || "default";
}

async function ensureColumn(db, tableName, columnName, alterSql) {
  try {
    const info = await db.prepare(`PRAGMA table_info(${tableName})`).all();
    const cols = new Set(((info && info.results) || []).map((r) => String(r.name || "").toLowerCase()));
    if (cols.has(columnName.toLowerCase())) return;
  } catch {
    // Fallback to guarded ALTER TABLE below for mock D1 harnesses that don't implement PRAGMA.
  }
  try {
    await db.prepare(alterSql).run();
  } catch (err) {
    const msg = String((err && err.message) || "").toLowerCase();
    if (!msg.includes("duplicate column")) throw err;
  }
}

export async function ensureAitheriumDogfoodSchema(dbOrEnv) {
  const db = resolveDb(dbOrEnv);
  if (!db) throw new Error("Aitherium dogfood seeder requires a D1 database handle");

  const stmts = [
    db.prepare(`CREATE TABLE IF NOT EXISTS project_apps (
      id                 TEXT PRIMARY KEY,
      project_id         TEXT NOT NULL,
      kind               TEXT NOT NULL DEFAULT 'app' CHECK (kind IN ('app','service','plugin','pack','link')),
      slug               TEXT NOT NULL,
      name               TEXT NOT NULL,
      description        TEXT NOT NULL DEFAULT '',
      url                TEXT NOT NULL DEFAULT '',
      badge              TEXT NOT NULL DEFAULT '',
      icon               TEXT NOT NULL DEFAULT '',
      scope              TEXT NOT NULL DEFAULT 'world' CHECK (scope IN ('world','project','member')),
      subproject_slug    TEXT NOT NULL DEFAULT '',
      tenant_id          TEXT NOT NULL DEFAULT '',
      workspace_slug     TEXT NOT NULL DEFAULT '',
      owner_user_id      TEXT NOT NULL DEFAULT '',
      config_json        TEXT NOT NULL DEFAULT '{}',
      pinned             INTEGER NOT NULL DEFAULT 0,
      position           INTEGER NOT NULL DEFAULT 100,
      access_mode        TEXT NOT NULL DEFAULT 'members',
      allowed_roles_json TEXT NOT NULL DEFAULT '[]',
      price_cents        INTEGER NOT NULL DEFAULT 0,
      currency           TEXT NOT NULL DEFAULT 'USD',
      billing_interval   TEXT NOT NULL DEFAULT 'one_time',
      auto_role_id       TEXT NOT NULL DEFAULT '',
      created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_project_apps_proj ON project_apps(project_id, scope, position)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS workspace_roles (
      id               TEXT PRIMARY KEY,
      project_id       TEXT NOT NULL,
      slug             TEXT NOT NULL,
      name             TEXT NOT NULL,
      description      TEXT NOT NULL DEFAULT '',
      color            TEXT NOT NULL DEFAULT '',
      is_builtin       INTEGER NOT NULL DEFAULT 0,
      priority         INTEGER NOT NULL DEFAULT 50,
      permissions_json TEXT NOT NULL DEFAULT '[]',
      app_grants_json  TEXT NOT NULL DEFAULT '{}',
      resource_grants_json TEXT NOT NULL DEFAULT '{}',
      created_by       TEXT NOT NULL DEFAULT '',
      created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(project_id, slug)
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_roles_proj ON workspace_roles(project_id, priority DESC)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS workspace_invite_rules (
      id                   TEXT PRIMARY KEY,
      project_id           TEXT NOT NULL,
      name                 TEXT NOT NULL DEFAULT '',
      trigger_kind         TEXT NOT NULL CHECK (trigger_kind IN ('invite_token','email_domain','aionyn_group','any_join')),
      match_value          TEXT NOT NULL DEFAULT '',
      assign_role_ids_json TEXT NOT NULL DEFAULT '[]',
      grant_app_slugs_json TEXT NOT NULL DEFAULT '[]',
      enabled              INTEGER NOT NULL DEFAULT 1,
      created_by           TEXT NOT NULL DEFAULT '',
      created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_inv_rules_proj ON workspace_invite_rules(project_id, enabled)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS workspace_resources (
      id                  TEXT PRIMARY KEY,
      project_id          TEXT NOT NULL,
      kind                TEXT NOT NULL CHECK (kind IN ('device','agent','mesh')),
      slug                TEXT NOT NULL,
      name                TEXT NOT NULL,
      ref_id              TEXT NOT NULL DEFAULT '',
      endpoint_url        TEXT NOT NULL DEFAULT '',
      access_mode         TEXT NOT NULL DEFAULT 'members' CHECK (access_mode IN ('members','roles','paid')),
      allowed_roles_json  TEXT NOT NULL DEFAULT '[]',
      required_permission TEXT NOT NULL DEFAULT 'view',
      killswitch_active   INTEGER NOT NULL DEFAULT 0,
      metadata_json       TEXT NOT NULL DEFAULT '{}',
      registered_by       TEXT NOT NULL DEFAULT '',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(project_id, kind, slug)
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_resources_proj ON workspace_resources(project_id, kind)`),
  ];

  if (typeof db.batch === "function") {
    await db.batch(stmts);
  } else {
    for (const s of stmts) await s.run();
  }

  // Upgrade legacy project_apps tables idempotently (matches workspace-rbac.js columns 1:1).
  await ensureColumn(db, "project_apps", "access_mode", "ALTER TABLE project_apps ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'members'");
  await ensureColumn(db, "project_apps", "allowed_roles_json", "ALTER TABLE project_apps ADD COLUMN allowed_roles_json TEXT NOT NULL DEFAULT '[]'");
  await ensureColumn(db, "project_apps", "price_cents", "ALTER TABLE project_apps ADD COLUMN price_cents INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "project_apps", "currency", "ALTER TABLE project_apps ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD'");
  await ensureColumn(db, "project_apps", "billing_interval", "ALTER TABLE project_apps ADD COLUMN billing_interval TEXT NOT NULL DEFAULT 'one_time'");
  await ensureColumn(db, "project_apps", "auto_role_id", "ALTER TABLE project_apps ADD COLUMN auto_role_id TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "workspace_roles", "resource_grants_json", "ALTER TABLE workspace_roles ADD COLUMN resource_grants_json TEXT NOT NULL DEFAULT '{}'");
}

/**
 * Idempotently seeds w/aitherium with ALL real live production Aitherium apps & services,
 * canonical RBAC roles (owner, core-eng, operator, partner, beta-tester, app-customer),
 * and default invite auto-role automation rules.
 */
export async function seedAitheriumWorkspace(dbOrEnv, projectId, opts = {}) {
  const db = resolveDb(dbOrEnv);
  if (!db) throw new Error("seedAitheriumWorkspace requires a D1 database or env.DB");
  const pid = String(projectId || "").trim();
  if (!pid) throw new Error("seedAitheriumWorkspace requires a non-empty projectId");

  await ensureAitheriumDogfoodSchema(db);

  const now = String(opts.now || new Date().toISOString());
  const actor = String(opts.actor || "system:aitherium-dogfood");
  const workspaceSlug = String(opts.workspaceSlug || AITHERIUM_WORKSPACE_SLUG);
  const tenantId = String(opts.tenantId || "tnt_aitherium");
  const pSeg = safeIdSegment(pid, 24);

  let appsInserted = 0;
  let appsExisting = 0;
  let rolesInserted = 0;
  let rolesExisting = 0;
  let rulesInserted = 0;
  let rulesExisting = 0;
  let resourcesInserted = 0;
  let resourcesExisting = 0;

  // 1. Seed project_apps (deduped by (project_id, slug) + deterministic primary key)
  const existingAppsRes = await db
    .prepare("SELECT slug FROM project_apps WHERE project_id = ?")
    .bind(pid)
    .all();
  const existingAppSlugs = new Set(
    ((existingAppsRes && existingAppsRes.results) || []).map((r) => String(r.slug || "").toLowerCase())
  );

  for (const app of AITHERIUM_PRODUCTION_APPS) {
    if (existingAppSlugs.has(app.slug.toLowerCase())) {
      appsExisting += 1;
      continue;
    }
    const appId = `app_aith_${pSeg}_${safeIdSegment(app.slug, 32)}`;
    const configJson = JSON.stringify({
      category: app.category,
      category_slug: app.category_slug,
      status: app.status,
      default_roles: app.default_roles,
      dogfood_catalog: "aitherium-production-v1",
    });
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO project_apps
          (id, project_id, kind, slug, name, description, url, badge, icon, scope, subproject_slug,
           tenant_id, workspace_slug, owner_user_id, config_json, pinned, position,
           access_mode, allowed_roles_json, price_cents, currency, billing_interval, auto_role_id,
           created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        appId,
        pid,
        app.kind,
        app.slug,
        app.name,
        app.description,
        app.url,
        app.badge,
        app.icon,
        "world",
        "",
        tenantId,
        workspaceSlug,
        actor,
        configJson,
        app.pinned ? 1 : 0,
        app.position,
        app.access_mode,
        JSON.stringify(app.allowed_roles || []),
        Number(app.price_cents || 0),
        app.currency || "USD",
        app.billing_interval || "one_time",
        app.auto_role_id || "",
        now,
        now
      )
      .run();
    const changed = Number((res && res.meta && res.meta.changes) || 0);
    if (changed > 0) appsInserted += 1;
    else appsExisting += 1;
  }

  // 2. Seed workspace_roles (UNIQUE(project_id, slug))
  const existingRolesRes = await db
    .prepare("SELECT id, slug, app_grants_json, resource_grants_json FROM workspace_roles WHERE project_id = ?")
    .bind(pid)
    .all();
  const existingRolesBySlug = new Map(
    ((existingRolesRes && existingRolesRes.results) || []).map((r) => [String(r.slug || "").toLowerCase(), r])
  );

  for (const role of AITHERIUM_DEFAULT_ROLES) {
    const resourceGrants = {};
    for (const [k, v] of Object.entries(role.app_grants || {})) {
      if (k.startsWith("device:") || k.startsWith("agent:") || k.startsWith("mesh:")) {
        resourceGrants[k] = v;
      }
    }
    const existing = existingRolesBySlug.get(role.slug.toLowerCase());
    if (existing) {
      // If built-in owner role was pre-created with empty app_grants, enrich it cleanly.
      const grantsEmpty = !existing.app_grants_json || existing.app_grants_json.trim() === "{}";
      const resEmpty = !existing.resource_grants_json || existing.resource_grants_json.trim() === "{}";
      if (role.slug === "owner" && (grantsEmpty || resEmpty)) {
        await db
          .prepare("UPDATE workspace_roles SET app_grants_json = ?, resource_grants_json = ?, updated_at = ? WHERE id = ?")
          .bind(JSON.stringify(role.app_grants), JSON.stringify(resourceGrants), now, existing.id)
          .run();
      }
      rolesExisting += 1;
      continue;
    }
    const roleId = `role_aith_${pSeg}_${safeIdSegment(role.slug, 24)}`;
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO workspace_roles
          (id, project_id, slug, name, description, color, is_builtin, priority,
           permissions_json, app_grants_json, resource_grants_json, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        roleId,
        pid,
        role.slug,
        role.name,
        role.description,
        role.color || "",
        role.is_builtin ? 1 : 0,
        Number(role.priority || 50),
        JSON.stringify(role.permissions || []),
        JSON.stringify(role.app_grants || {}),
        JSON.stringify(resourceGrants),
        actor,
        now,
        now
      )
      .run();
    const changed = Number((res && res.meta && res.meta.changes) || 0);
    if (changed > 0) rolesInserted += 1;
    else rolesExisting += 1;
  }

  // 3. Seed workspace_invite_rules (deduped by (project_id, trigger_kind, match_value))
  const existingRulesRes = await db
    .prepare("SELECT trigger_kind, match_value FROM workspace_invite_rules WHERE project_id = ?")
    .bind(pid)
    .all();
  const existingRuleKeys = new Set(
    ((existingRulesRes && existingRulesRes.results) || []).map(
      (r) => `${String(r.trigger_kind || "").toLowerCase()}:${String(r.match_value || "").toLowerCase()}`
    )
  );

  for (const rule of AITHERIUM_DEFAULT_INVITE_RULES) {
    const key = `${rule.trigger_kind.toLowerCase()}:${rule.match_value.toLowerCase()}`;
    if (existingRuleKeys.has(key)) {
      rulesExisting += 1;
      continue;
    }
    const ruleId = `invr_aith_${pSeg}_${safeIdSegment(rule.id_suffix, 24)}`;
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO workspace_invite_rules
          (id, project_id, name, trigger_kind, match_value,
           assign_role_ids_json, grant_app_slugs_json, enabled, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        ruleId,
        pid,
        rule.name,
        rule.trigger_kind,
        rule.match_value,
        JSON.stringify(rule.assign_role_ids || []),
        JSON.stringify(rule.grant_app_slugs || []),
        rule.enabled ? 1 : 0,
        actor,
        now,
        now
      )
      .run();
    const changed = Number((res && res.meta && res.meta.changes) || 0);
    if (changed > 0) rulesInserted += 1;
    else rulesExisting += 1;
  }

  // 4. Seed workspace_resources (devices, agents, meshes — UNIQUE(project_id, kind, slug))
  const existingResRows = await db
    .prepare("SELECT kind, slug FROM workspace_resources WHERE project_id = ?")
    .bind(pid)
    .all();
  const existingResKeys = new Set(
    ((existingResRows && existingResRows.results) || []).map(
      (r) => `${String(r.kind || "").toLowerCase()}:${String(r.slug || "").toLowerCase()}`
    )
  );

  for (const item of AITHERIUM_DEFAULT_RESOURCES) {
    const rKey = `${item.kind.toLowerCase()}:${item.slug.toLowerCase()}`;
    if (existingResKeys.has(rKey)) {
      resourcesExisting += 1;
      continue;
    }
    const resId = `res_aith_${pSeg}_${safeIdSegment(item.kind + "_" + item.slug, 28)}`;
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO workspace_resources
          (id, project_id, kind, slug, name, ref_id, endpoint_url, access_mode,
           allowed_roles_json, required_permission, killswitch_active, metadata_json,
           registered_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        resId,
        pid,
        item.kind,
        item.slug,
        item.name,
        item.ref_id || "",
        item.endpoint_url || "",
        item.access_mode || "roles",
        JSON.stringify(item.allowed_roles || []),
        item.required_permission || "view",
        item.killswitch_active ? 1 : 0,
        JSON.stringify(item.metadata || {}),
        actor,
        now,
        now
      )
      .run();
    const changed = Number((res && res.meta && res.meta.changes) || 0);
    if (changed > 0) resourcesInserted += 1;
    else resourcesExisting += 1;
  }

  return {
    ok: true,
    workspace_slug: workspaceSlug,
    project_id: pid,
    apps_total: AITHERIUM_PRODUCTION_APPS.length,
    apps_inserted: appsInserted,
    apps_existing: appsExisting,
    roles_total: AITHERIUM_DEFAULT_ROLES.length,
    roles_inserted: rolesInserted,
    roles_existing: rolesExisting,
    invite_rules_total: AITHERIUM_DEFAULT_INVITE_RULES.length,
    invite_rules_inserted: rulesInserted,
    invite_rules_existing: rulesExisting,
    resources_total: AITHERIUM_DEFAULT_RESOURCES.length,
    resources_inserted: resourcesInserted,
    resources_existing: resourcesExisting,
  };
}

/**
 * Convenience alias accepting (env, projectId, opts) or (db, projectId, opts)
 * for direct worker.js / workspace-rbac.js integration.
 */
export async function seedAitheriumWorkspaceCatalog(envOrDb, projectId, opts = {}) {
  return seedAitheriumWorkspace(envOrDb, projectId, opts);
}
