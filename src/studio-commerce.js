// src/studio-commerce.js — openAW Studio Honest Monetization, Quotas, Marketplace (80/20), Conversion Funnel & Revenue API
// 100% grounded in public/data/shop-catalog.json and .AITHERIUM/MASTER-CATALOG.md (zero fabricated SKUs or fake checkout forms).

export const FREE_DAILY_BUILD_LIMIT = 10;
export const FREE_DAILY_AI_LIMIT = 25;
export const FREE_DAILY_MCP_LIMIT = 50;
export const FREE_DAILY_SEARCH_LIMIT = 5;
export const FREE_DAILY_RESEARCH_LIMIT = 1;
export const DEEPRESEARCH_LIFETIME_DAILY_LIMIT = 50;
export const FREE_MAX_CLOUD_PROJECTS = 10;
export const DEFAULT_CREATOR_SHARE_PCT = 80;
export const PRO_BUILD_CREDIT_COST_CENTS = 10;
export const OVERFLOW_BUILD_CREDIT_COST_CENTS = 5;
export const AI_PRO_CREDIT_COST_CENTS = 2;
export const AI_OVERFLOW_CREDIT_COST_CENTS = 2;
export const MCP_OVERFLOW_CREDIT_COST_CENTS = 1;
export const SEARCH_CREDIT_COST_CENTS = 3;
export const RESEARCH_CREDIT_COST_CENTS = 50;

export const TIER_PROFILES = Object.freeze({
  free: Object.freeze({
    tier: "free",
    max_cloud_projects: 10,
    kv_quota_bytes: 5 * 1024 * 1024,
    monthly_limits: null,
  }),
  credits: Object.freeze({
    tier: "credits",
    max_cloud_projects: 25,
    kv_quota_bytes: 25 * 1024 * 1024,
    monthly_limits: null,
  }),
  pass: Object.freeze({
    tier: "pass",
    max_cloud_projects: 100,
    kv_quota_bytes: 100 * 1024 * 1024,
    monthly_limits: Object.freeze({
      pro_build_mo: 250,
      ai_mo: 1000,
      mcp_mo: 2500,
      search_mo: 500,
      research_mo: 50,
    }),
  }),
  fusion_pro: Object.freeze({
    tier: "fusion_pro",
    max_cloud_projects: 200,
    kv_quota_bytes: 250 * 1024 * 1024,
    monthly_limits: Object.freeze({
      pro_build_mo: 500,
      ai_mo: 2500,
      mcp_mo: 5000,
      search_mo: 1500,
      research_mo: 150,
    }),
  }),
  company: Object.freeze({
    tier: "company",
    max_cloud_projects: 500,
    kv_quota_bytes: 1024 * 1024 * 1024,
    monthly_limits: Object.freeze({
      pro_build_mo: 2000,
      ai_mo: 10000,
      mcp_mo: 25000,
      search_mo: 5000,
      research_mo: 500,
    }),
  }),
});

export const VALID_WEBHOOK_EVENTS = new Set([
  "checkout.completed",
  "subscription.updated",
  "subscription.canceled",
  "credits.granted",
  "charge.refunded",
]);

const CREDIT_PACK_CENTS_MAP = Object.freeze({
  credits_10: 1000,
  "credits-10": 1000,
  credits_25: 2500,
  "credits-25": 2500,
  credits_50: 5000,
  "credits-50": 5000,
});
export const SELF_HOST_CLI = "pip install awdk && adk onboard --quick";
export const SELF_HOST_NOTE =
  "Zero lock-in: run $0 unlimited builds on your own hardware or BYOK keys with `pip install awdk && adk onboard --quick` (awnode).";
export const DEEP_RESEARCH_FAIR_USE_NOTE =
  "Lifetime license covers unlimited local BYOK runs on your own machine plus a 50/day hosted cloud fair-use cap. For high-volume managed sweeps, upgrade to Deep Research Pro ($29/mo, deepresearch_monthly).";

export const PRO_MODEL_TIERS = new Set(["deepseek-v4", "fusion"]);
export const FREE_MODEL_TIERS = new Set(["auto", "awzeal-edge", "aither-small", "aither-zeal-35b"]);

export const VALID_MARKETPLACE_KINDS = new Set(["app", "agent", "awpack", "skill", "brick"]);
export const VALID_BILLING_MODES = new Set(["free", "one_time", "monthly", "quote"]);
export const VALID_LISTING_STATUSES = new Set(["active", "paused"]);
export const VALID_FUNNEL_EVENTS = new Set([
  "paywall_view",
  "upgrade_open",
  "checkout_click",
  "marketplace_view",
  "listing_publish",
  "remix_click",
  "app_referral",
]);
export const VALID_LEDGER_TYPES = new Set(["grant", "usage", "credit_pack", "creator_payout", "refund"]);

const UNLIMITED_PLANS = new Set([
  "openaw_pro",
  "openaw-pro",
  "sovereign_agent",
  "sovereign-agent",
  "autonomous_ops",
  "autonomous-ops",
  "aither-pass",
  "aither_pass",
  "aither_pass_monthly",
  "aither-fusion-pro",
  "aither_fusion_pro",
  "aither_fusion_pro_monthly",
  "company-subworld",
  "company-subworld-smb",
  "aither_company_subworld_monthly",
  "pro",
  "world-studio-pro",
  "world_studio_pro_monthly",
  "enterprise",
  "enterprise-stack-lite",
  "commerce",
  "commerce_starter_monthly",
]);

const PRO_ENTITLEMENT_TOKENS = new Set([
  "openaw_pro",
  "openaw-pro",
  "sovereign_agent",
  "sovereign-agent",
  "autonomous_ops",
  "autonomous-ops",
  "aither-pass",
  "aither_pass_monthly",
  "aither-fusion-pro",
  "aither_fusion_pro_monthly",
  "fusion",
  "company-subworld",
  "company-subworld-smb",
  "aither_company_subworld_monthly",
  "commerce",
  "commerce_starter_monthly",
  "stripe_connect",
  "pro",
  "world-studio-pro",
  "world_studio_pro_monthly",
  "enterprise",
  "enterprise-stack-lite",
  "sovereign",
  "full_platform",
]);

const COMPANY_TIER_TOKENS = new Set([
  "autonomous_ops",
  "autonomous-ops",
  "company-subworld",
  "company-subworld-smb",
  "aither_company_subworld_monthly",
  "world-studio-pro",
  "world_studio_pro_monthly",
  "enterprise",
  "enterprise-stack-lite",
  "sovereign",
  "full_platform",
]);

const FUSION_PRO_TIER_TOKENS = new Set([
  "sovereign_agent",
  "sovereign-agent",
  "aither-fusion-pro",
  "aither_fusion_pro",
  "aither_fusion_pro_monthly",
  "fusion",
]);

const PASS_TIER_TOKENS = new Set([
  "openaw_pro",
  "openaw-pro",
  "aither-pass",
  "aither_pass",
  "aither_pass_monthly",
  "commerce",
  "commerce_starter_monthly",
  "stripe_connect",
  "pro",
]);

// Canonical plan tiers — every sku_id, price_usd, interval, and shop_url matches public/data/shop-catalog.json verbatim.
export const STUDIO_PLANS = Object.freeze([
  Object.freeze({
    id: "free_edge",
    plan: "free",
    sku_id: "aithershell-free",
    shop_slug: "aithershell-free",
    name: "Free Edge",
    price_usd: 0,
    price_cents: 0,
    interval: "free",
    billing_mode: "free",
    sale: "free",
    badge: "Free",
    featured: false,
    self_hosted: false,
    daily_builds_limit: FREE_DAILY_BUILD_LIMIT,
    unlocks_models: ["auto", "awzeal-edge", "aither-small", "aither-zeal-35b"],
    entitlements: ["platform_free"],
    summary: "10 hosted builds/day on awzeal Edge & Aither Small, sandbox preview, PKA linting, and live /apps/:slug hosting.",
    shop_url: "https://shop.aitherium.com/shop/aithershell-free",
  }),
  Object.freeze({
    id: "local_byok",
    plan: "byok",
    sku_id: "aithershell-free",
    shop_slug: "aithershell-free",
    name: "Local BYOK (awnode / awdk)",
    price_usd: 0,
    price_cents: 0,
    interval: "free",
    billing_mode: "free",
    sale: "free",
    badge: "$0 Self-Host",
    featured: true,
    self_hosted: true,
    daily_builds_limit: null,
    cli_install: SELF_HOST_CLI,
    unlocks_models: ["auto", "awzeal-edge", "aither-small", "aither-zeal-35b", "deepseek-v4", "fusion"],
    entitlements: ["platform_free", "self_hosted"],
    summary: "Run $0 unlimited builds on your own hardware or API keys with local Ollama, vLLM, or awzeal via awnode & awdk.",
    shop_url: "https://shop.aitherium.com/shop/aithershell-free",
  }),
  Object.freeze({
    id: "aither_pass_monthly",
    plan: "aither-pass",
    sku_id: "aither_pass_monthly",
    shop_slug: "aither-pass",
    name: "Aither Pass",
    price_usd: 20,
    price_cents: 2000,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    badge: "Best Value",
    featured: true,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["auto", "awzeal-edge", "aither-small", "aither-zeal-35b", "deepseek-v4", "fusion"],
    entitlements: ["aither-pass", "aither_pass_monthly", "openaw_pro"],
    summary: "Live 3-hour threat & OSINT intel feeds, news wire, AitherSearch (500/mo), Deep Research (50/mo), and 5M tokens/mo API + Hosted MCP Gateway.",
    shop_url: "https://shop.aitherium.com/shop/aither-pass",
  }),
  Object.freeze({
    id: "aither_fusion_pro_monthly",
    plan: "aither-fusion-pro",
    sku_id: "aither_fusion_pro_monthly",
    shop_slug: "aither-fusion-pro",
    aliases: ["aither-fusion-pro-monthly"],
    name: "Aither Pass & Copilot Fusion Pro",
    price_usd: 29,
    price_cents: 2900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    badge: "Fusion Pro",
    featured: true,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["auto", "awzeal-edge", "aither-small", "aither-zeal-35b", "deepseek-v4", "fusion"],
    entitlements: ["aither-fusion-pro", "aither_fusion_pro_monthly", "aither-pass", "fusion"],
    summary: "Managed hybrid Copilot Fusion coding router (local awzeal + cloud burst), encrypted cross-device Strata sync, Deep Research, AitherBrowser, and Fusion delivery/autoscale tools.",
    shop_url: "https://shop.aitherium.com/shop/aither-fusion-pro",
  }),
  Object.freeze({
    id: "credits_10",
    plan: "credits",
    sku_id: "credits_10",
    shop_slug: "credits-10",
    name: "Hosted Credits — $10",
    price_usd: 10,
    price_cents: 1000,
    credits_cents: 1000,
    interval: "one_time",
    billing_mode: "one_time",
    sale: "self_serve",
    badge: "Pay-As-You-Go",
    featured: true,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["deepseek-v4", "fusion"],
    entitlements: ["credits_10"],
    summary: "$10 of pay-as-you-go hosted credits for Pro builds, Iris, and Media Forge GPU jobs. No subscription required.",
    shop_url: "https://shop.aitherium.com/shop/credits-10",
  }),
  Object.freeze({
    id: "credits_25",
    plan: "credits",
    sku_id: "credits_25",
    shop_slug: "credits-25",
    name: "Hosted Credits — $25",
    price_usd: 25,
    price_cents: 2500,
    credits_cents: 2500,
    interval: "one_time",
    billing_mode: "one_time",
    sale: "self_serve",
    badge: "Popular Pack",
    featured: true,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["deepseek-v4", "fusion"],
    entitlements: ["credits_25"],
    summary: "$25 of pay-as-you-go hosted credits for Pro builds, Iris, and Media Forge GPU jobs. No subscription required.",
    shop_url: "https://shop.aitherium.com/shop/credits-25",
  }),
  Object.freeze({
    id: "credits_50",
    plan: "credits",
    sku_id: "credits_50",
    shop_slug: "credits-50",
    name: "Hosted Credits — $50",
    price_usd: 50,
    price_cents: 5000,
    credits_cents: 5000,
    interval: "one_time",
    billing_mode: "one_time",
    sale: "self_serve",
    badge: "Builder Pack",
    featured: false,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["deepseek-v4", "fusion"],
    entitlements: ["credits_50"],
    summary: "$50 of pay-as-you-go hosted credits for heavy Pro builds, Iris, and Media Forge GPU rendering.",
    shop_url: "https://shop.aitherium.com/shop/credits-50",
  }),
  Object.freeze({
    id: "commerce_starter_monthly",
    plan: "commerce",
    sku_id: "commerce_starter_monthly",
    shop_slug: "commerce-starter-monthly",
    name: "Commerce Starter",
    price_usd: 39,
    price_cents: 3900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    badge: "Sell Apps (80/20)",
    featured: true,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["deepseek-v4", "fusion"],
    entitlements: ["commerce", "storefront", "products", "orders", "stripe_connect", "commerce_starter_monthly"],
    summary: "AI storefront with up to 500 products, Stripe Connect payouts (80% creator / 20% platform), and order management.",
    shop_url: "https://shop.aitherium.com/shop/commerce-starter-monthly",
  }),
  Object.freeze({
    id: "deepresearch_lifetime",
    plan: "addon",
    sku_id: "deepresearch_lifetime",
    shop_slug: "deepresearch-lifetime",
    name: "Deep Research Studio — Lifetime",
    price_usd: 39,
    price_cents: 3900,
    interval: "one_time",
    billing_mode: "one_time",
    sale: "self_serve",
    badge: "Lifetime",
    featured: true,
    self_hosted: false,
    daily_builds_limit: FREE_DAILY_BUILD_LIMIT,
    alt_sku_id: "deepresearch_monthly",
    alt_shop_url: "https://shop.aitherium.com/?sku=deepresearch_monthly",
    fair_use_note: DEEP_RESEARCH_FAIR_USE_NOTE,
    entitlements: ["deep-research"],
    summary: "One-time lifetime license for Deep Research Studio: multi-engine sweeps, knowledge graph, and cited Markdown/PDF/DOCX reports.",
    shop_url: "https://shop.aitherium.com/shop/deepresearch-lifetime",
  }),
  Object.freeze({
    id: "iris_pro_monthly",
    plan: "addon",
    sku_id: "iris_pro_monthly",
    shop_slug: "iris-pro-monthly",
    name: "Iris Pro (Eusyra Studio)",
    price_usd: 19,
    price_cents: 1900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    badge: "Creator Studio",
    featured: false,
    self_hosted: false,
    daily_builds_limit: FREE_DAILY_BUILD_LIMIT,
    monthly_credit_allowance: 15000,
    priority_queue: true,
    entitlements: ["iris-pro", "iris_pro_monthly"],
    summary: "Hosted Iris Pro & Eusyra Studio: consistent art, brand systems, and media pipelines.",
    shop_url: "https://shop.aitherium.com/shop/iris-pro-monthly",
  }),
  Object.freeze({
    id: "aither_company_subworld_monthly",
    plan: "company-subworld",
    sku_id: "aither_company_subworld_monthly",
    shop_slug: "company-subworld-smb",
    aliases: ["aither-company-subworld-monthly"],
    name: "Company Sub-World & SMB Suite",
    price_usd: 199,
    price_cents: 19900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    badge: "Team / SMB",
    featured: true,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["auto", "awzeal-edge", "aither-small", "aither-zeal-35b", "deepseek-v4", "fusion"],
    entitlements: ["company-subworld-smb", "aither_company_subworld_monthly", "subworld", "sso_oidc"],
    summary: "Isolated multi-tenant Sub-World with AitherNexus Company Brain, zeroauthy SSO/OIDC, AitherOne & Strata team sync, and all 5 SMB business automation packs.",
    shop_url: "https://shop.aitherium.com/shop/company-subworld-smb",
  }),
  Object.freeze({
    id: "world_studio_pro_monthly",
    plan: "pro",
    sku_id: "world_studio_pro_monthly",
    shop_slug: "world-studio-pro",
    name: "World Studio Pro (BYO-Key API)",
    price_usd: 210,
    price_cents: 21000,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    badge: "Studio API",
    featured: false,
    self_hosted: false,
    daily_builds_limit: null,
    unlocks_models: ["auto", "awzeal-edge", "aither-small", "aither-zeal-35b", "deepseek-v4", "fusion"],
    entitlements: ["world-studio-pro", "world_studio_pro_monthly"],
    summary: "Multi-tenant BYO-key API for autonomous Genie 4 world capture, studio asset turntables, trailer look-dev, and unlimited Studio builds.",
    shop_url: "https://shop.aitherium.com/shop/world-studio-pro",
  }),
  Object.freeze({
    id: "enterprise_self_host",
    plan: "enterprise",
    sku_id: "enterprise-stack-lite",
    shop_slug: "enterprise-stack-lite",
    name: "Enterprise Self-Host (Request Quote)",
    price_usd: 299,
    price_cents: 29900,
    interval: "month",
    billing_mode: "quote",
    sale: "quote",
    badge: "Enterprise",
    featured: true,
    self_hosted: true,
    daily_builds_limit: null,
    entitlements: ["sovereign", "enterprise"],
    summary: "Sovereign Enterprise Stack node (Lite $299/mo to Full GPU Fleet) with licensed private images, Ed25519 per-node license, and mesh enrollment.",
    shop_url: "https://shop.aitherium.com/configure?sku=enterprise-stack-lite",
  }),
]);

// Premium model, connector, and service SKU mappings — every sku_id and shop_url verified against public/data/shop-catalog.json.
export const CONNECTOR_SKU_MAP = Object.freeze({
  "deepseek-v4": Object.freeze({
    connector_id: "deepseek-v4",
    kind: "model",
    sku_id: "aither_pass_monthly",
    shop_slug: "aither-pass",
    name: "Aither Pass",
    price_usd: 20,
    price_cents: 2000,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "pro",
    alt_sku_id: "credits_10",
    shop_url: "https://shop.aitherium.com/shop/aither-pass",
    summary: "Unlock DeepSeek-V4 architect-tier code & bundle synthesis with Aither Pass ($20/mo), Hosted Credits, or $0 local BYOK.",
  }),
  fusion: Object.freeze({
    connector_id: "fusion",
    kind: "model",
    sku_id: "aither_fusion_pro_monthly",
    shop_slug: "aither-fusion-pro",
    name: "Aither Pass & Copilot Fusion Pro",
    price_usd: 29,
    price_cents: 2900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "pro",
    alt_sku_id: "aither_pass_monthly",
    shop_url: "https://shop.aitherium.com/shop/aither-fusion-pro",
    summary: "Unlock multi-tier Fusion (Neurons + MCTS checkpoints + Copilot Fusion Pro) with Aither Pass & Copilot Fusion Pro ($29/mo) or Aither Pass ($20/mo).",
  }),
  mediaforge: Object.freeze({
    connector_id: "mediaforge",
    kind: "connector",
    sku_id: "mediaforge_monthly",
    shop_slug: "mediaforge-monthly",
    name: "MediaForge Pro",
    price_usd: 19,
    price_cents: 1900,
    interval: "month",
    billing_mode: "quote",
    sale: "quote",
    tier: "addon",
    alt_sku_id: "credits_10",
    shop_url: "https://shop.aitherium.com/configure?sku=mediaforge_monthly",
    summary: "Managed MediaForge rendering pipeline (or use Hosted Credits $10/$25/$50 for pay-per-job GPU renders).",
  }),
  "service:plutus": Object.freeze({
    connector_id: "service:plutus",
    kind: "service",
    sku_id: "agent.plutus",
    shop_slug: "agent-plutus",
    name: "Plutus — CFO Agent",
    price_usd: 29,
    price_cents: 2900,
    one_time_price_usd: 149,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "addon",
    shop_url: "https://shop.aitherium.com/?sku=agent.plutus",
    summary: "Plutus financial tracking, virtual mirror, revenue oversight, and 1099-B lot bridge.",
  }),
  "service:taxdesk": Object.freeze({
    connector_id: "service:taxdesk",
    kind: "service",
    sku_id: "toolpack.taxdesk",
    shop_slug: "toolpack-taxdesk",
    name: "TaxDesk",
    price_usd: 199,
    price_cents: 19900,
    interval: "one_time",
    billing_mode: "one_time",
    sale: "self_serve",
    tier: "addon",
    alt_sku_id: "taxdesk_monthly",
    shop_url: "https://shop.aitherium.com/?sku=toolpack.taxdesk",
    summary: "Privacy-first 1040, Schedule C, W-2/1099-B broker lot reconciliation, and CPA export toolpack.",
  }),
  "service:salescompel": Object.freeze({
    connector_id: "service:salescompel",
    kind: "service",
    sku_id: "mcpserver.secure-crm",
    shop_slug: "mcpserver-secure-crm",
    name: "Secure CRM Connector",
    price_usd: 29,
    price_cents: 2900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "addon",
    alt_sku_id: "agent.prospero",
    shop_url: "https://shop.aitherium.com/?sku=mcpserver.secure-crm",
    summary: "Managed secure CRM tunnel connector for SalesCompel pipelines (SalesCompel itself is free Apache-2.0 self-hosted).",
  }),
  "service:eusyra": Object.freeze({
    connector_id: "service:eusyra",
    kind: "service",
    sku_id: "iris_pro_monthly",
    shop_slug: "iris-pro-monthly",
    name: "Iris Pro",
    price_usd: 19,
    price_cents: 1900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "addon",
    shop_url: "https://shop.aitherium.com/shop/iris-pro-monthly",
    summary: "Eusyra Studio & Iris Pro hosted image, film, brand asset, and sticker pack pipelines.",
  }),
  "service:prometheus": Object.freeze({
    connector_id: "service:prometheus",
    kind: "service",
    sku_id: "agent.prometheus",
    shop_slug: "agent-prometheus",
    name: "Prometheus — Worldbuilder",
    price_usd: 29,
    price_cents: 2900,
    one_time_price_usd: 149,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "addon",
    alt_sku_id: "world_studio_pro_monthly",
    shop_url: "https://shop.aitherium.com/?sku=agent.prometheus",
    summary: "Prometheus world-model simulation, counterfactual rollouts, and procedural generation.",
  }),
  "service:aithercanvas": Object.freeze({
    connector_id: "service:aithercanvas",
    kind: "service",
    sku_id: "canvas_seat_monthly",
    shop_slug: "canvas-seat-monthly",
    name: "Canvas Pro Seat",
    price_usd: 49,
    price_cents: 4900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "addon",
    shop_url: "https://shop.aitherium.com/?sku=canvas_seat_monthly",
    summary: "Managed AitherCanvas spatial workspace — 2,000 images/mo and priority GPU rendering.",
  }),
  deep_research: Object.freeze({
    connector_id: "deep_research",
    kind: "connector",
    sku_id: "deepresearch_lifetime",
    shop_slug: "deepresearch-lifetime",
    name: "Deep Research Studio — Lifetime",
    price_usd: 39,
    price_cents: 3900,
    interval: "one_time",
    billing_mode: "one_time",
    sale: "self_serve",
    tier: "addon",
    alt_sku_id: "deepresearch_monthly",
    alt_shop_url: "https://shop.aitherium.com/?sku=deepresearch_monthly",
    fair_use_note: DEEP_RESEARCH_FAIR_USE_NOTE,
    shop_url: "https://shop.aitherium.com/shop/deepresearch-lifetime",
    summary: "Multi-engine deep research sweeps, knowledge graph, and cited Markdown/PDF/DOCX reports ($39 lifetime).",
  }),
  "service:aithershop": Object.freeze({
    connector_id: "service:aithershop",
    kind: "service",
    sku_id: "commerce_starter_monthly",
    shop_slug: "commerce-starter-monthly",
    name: "Commerce Starter",
    price_usd: 39,
    price_cents: 3900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "commerce",
    shop_url: "https://shop.aitherium.com/shop/commerce-starter-monthly",
    summary: "Sell up to 500 apps, packs, and agents with Stripe Connect payouts and automated fulfillment.",
  }),
  "service:mcp-portal": Object.freeze({
    connector_id: "service:mcp-portal",
    kind: "service",
    sku_id: "secure-mcp-hosting",
    shop_slug: "secure-mcp-hosting",
    name: "Secure MCP Hosting",
    price_usd: 19,
    price_cents: 1900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    tier: "addon",
    shop_url: "https://shop.aitherium.com/?sku=secure-mcp-hosting",
    summary: "Expose local hardware MCP tools to your agents over an encrypted Aitherium tunnel.",
  }),
});

// Featured first-party AitherShop Studio packs, agents, apps, skills, and bricks merged into GET /api/studio/marketplace.
export const FEATURED_MARKETPLACE_LISTINGS = Object.freeze([
  Object.freeze({
    id: "official_aithershell_free",
    slug: "aithershell-free-starter",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "AitherShell — Free Local Agent Starter",
    summary: "Your personal AI agent running on your own hardware with Ollama or vLLM. Zero account or cloud lock-in.",
    kind: "app",
    price_cents: 0,
    price_usd: 0,
    billing_mode: "free",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "aithershell-free",
    checkout_url: "https://shop.aitherium.com/shop/aithershell-free",
    connectors: ["search", "service:awnode", "service:aitheros"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_deepresearch_lifetime",
    slug: "deep-research-studio",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "Deep Research Studio — Lifetime Pack",
    summary: "Multi-engine keyless web research, knowledge graph, and cited Markdown/PDF/DOCX report synthesis.",
    kind: "awpack",
    price_cents: 3900,
    price_usd: 39,
    billing_mode: "one_time",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "deepresearch_lifetime",
    checkout_url: "https://shop.aitherium.com/shop/deepresearch-lifetime",
    connectors: ["search", "deep_research"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_app_builder_pack",
    slug: "aither-app-builder-pack",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "App Builder Toolpack",
    summary: "AppForge app generation, project scaffolding, framework deploys, and Cloudflare integration.",
    kind: "awpack",
    price_cents: 2900,
    price_usd: 29,
    billing_mode: "monthly",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "toolpack.app-builder",
    checkout_url: "https://shop.aitherium.com/?sku=toolpack.app-builder",
    connectors: ["search", "brick:awrun"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_agent_plutus",
    slug: "plutus-cfo-agent",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "Plutus — CFO Agent",
    summary: "Accounting, billing oversight, revenue tracking, payment verification, fraud detection, and financial reporting.",
    kind: "agent",
    price_cents: 2900,
    price_usd: 29,
    one_time_price_usd: 149,
    setup_fee_cents: 14900,
    billing_mode: "monthly",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "agent.plutus",
    checkout_url: "https://shop.aitherium.com/?sku=agent.plutus",
    connectors: ["service:plutus", "brick:awdecide"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_agent_prometheus",
    slug: "prometheus-worldbuilder-agent",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "Prometheus — Worldbuilder Agent",
    summary: "Grand simulation, procedural generation, awpredict rollouts, and NPC modeling.",
    kind: "agent",
    price_cents: 2900,
    price_usd: 29,
    one_time_price_usd: 149,
    setup_fee_cents: 14900,
    billing_mode: "monthly",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "agent.prometheus",
    checkout_url: "https://shop.aitherium.com/?sku=agent.prometheus",
    connectors: ["service:prometheus"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_agent_home_kit",
    slug: "aither-hearth-kit",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "Aither Hearth — Home Agent Kit",
    summary: "Run your own AI agent locally and reach it from Telegram, Discord, Slack, email, or WhatsApp.",
    kind: "app",
    price_cents: 1900,
    price_usd: 19,
    billing_mode: "one_time",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "agent_home_kit",
    checkout_url: "https://shop.aitherium.com/shop/agent-home-kit",
    connectors: ["service:aitheros", "service:awnode"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_skillpack_creative",
    slug: "creative-skills-pack",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "Creative Skills Pack",
    summary: "Portable awskills bundle for visual direction, brand consistency, media pipelines, and asset QA.",
    kind: "skill",
    price_cents: 1500,
    price_usd: 15,
    billing_mode: "monthly",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "skillpack.creative",
    checkout_url: "https://shop.aitherium.com/?sku=skillpack.creative",
    connectors: ["service:eusyra", "mediaforge"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_grid_distributed",
    slug: "grid-distributed-inference",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "Grid Distributed Inference Brick",
    summary: "3-tier effort routing, LAN auto-discovery, and multi-node GPU orchestration across home lab or fleet.",
    kind: "brick",
    price_cents: 4900,
    price_usd: 49,
    billing_mode: "monthly",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "infra.grid-distributed",
    checkout_url: "https://shop.aitherium.com/?sku=infra.grid-distributed",
    connectors: ["service:awnode", "service:aithermesh"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_commerce_starter",
    slug: "commerce-starter-storefront",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "Commerce Starter — Creator Storefront",
    summary: "AI storefront with up to 500 products, Stripe Connect payouts, and automated order management.",
    kind: "app",
    price_cents: 3900,
    price_usd: 39,
    billing_mode: "monthly",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "commerce_starter_monthly",
    checkout_url: "https://shop.aitherium.com/shop/commerce-starter-monthly",
    connectors: ["service:aithershop", "identity"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
  Object.freeze({
    id: "official_taxdesk_pack",
    slug: "taxdesk-1040-pack",
    owner_id: "aitherium",
    owner_login: "aitherium",
    title: "TaxDesk — 1040 & Schedule C Toolpack",
    summary: "Local-first W-2, 1099-B broker lot ingestion, bank statement categorization, and CPA-ready packages.",
    kind: "awpack",
    price_cents: 19900,
    price_usd: 199,
    billing_mode: "one_time",
    creator_share_pct: 100,
    platform_fee_pct: 0,
    shop_sku: "toolpack.taxdesk",
    checkout_url: "https://shop.aitherium.com/?sku=toolpack.taxdesk",
    connectors: ["service:taxdesk", "service:plutus"],
    installs: 0,
    revenue_cents: 0,
    status: "active",
    official: true,
  }),
]);

// Build a fast lookup index across all known canonical SKUs (by id, sku_id, shop_slug, and connector key).
const SKU_INDEX = (() => {
  const m = new Map();
  const add = (key, entry) => {
    const k = String(key || "").trim().toLowerCase();
    if (k && !m.has(k)) m.set(k, entry);
  };
  for (const p of STUDIO_PLANS) {
    const entry = {
      sku_id: p.sku_id,
      shop_slug: p.shop_slug,
      name: p.name,
      price_usd: p.price_usd,
      price_cents: p.price_cents,
      interval: p.interval,
      billing_mode: p.billing_mode,
      sale: p.sale,
      shop_url: p.shop_url,
    };
    add(p.id, entry);
    add(p.sku_id, entry);
    add(p.shop_slug, entry);
    if (Array.isArray(p.aliases)) {
      for (const al of p.aliases) add(al, entry);
    }
  }
  add("deepresearch_monthly", {
    sku_id: "deepresearch_monthly",
    shop_slug: "deepresearch-monthly",
    name: "Deep Research Pro",
    price_usd: 29,
    price_cents: 2900,
    interval: "month",
    billing_mode: "monthly",
    sale: "self_serve",
    shop_url: "https://shop.aitherium.com/?sku=deepresearch_monthly",
  });
  add("deepresearch-monthly", m.get("deepresearch_monthly"));
  for (const [ckey, c] of Object.entries(CONNECTOR_SKU_MAP)) {
    const entry = {
      sku_id: c.sku_id,
      shop_slug: c.shop_slug,
      name: c.name,
      price_usd: c.price_usd,
      price_cents: c.price_cents,
      interval: c.interval,
      billing_mode: c.billing_mode,
      sale: c.sale,
      shop_url: c.shop_url,
    };
    add(ckey, entry);
    add(c.sku_id, entry);
    add(c.shop_slug, entry);
  }
  for (const f of FEATURED_MARKETPLACE_LISTINGS) {
    const slug = String(f.checkout_url || "").split("/shop/")[1] || f.shop_sku;
    const entry = {
      sku_id: f.shop_sku,
      shop_slug: slug,
      name: f.title,
      price_usd: f.price_usd,
      price_cents: f.price_cents,
      interval: f.billing_mode === "monthly" ? "month" : f.billing_mode === "one_time" ? "one_time" : "free",
      billing_mode: f.billing_mode,
      sale: f.billing_mode === "free" ? "free" : "self_serve",
      shop_url: f.checkout_url,
    };
    add(f.shop_sku, entry);
    add(slug, entry);
  }
  return m;
})();

export function resolveShopSku(skuOrSlug) {
  const k = String(skuOrSlug || "").trim().toLowerCase();
  if (!k) return null;
  return SKU_INDEX.get(k) || null;
}

export function computeRevenueSplit(priceCents, creatorSharePct = DEFAULT_CREATOR_SHARE_PCT) {
  const gross = Math.max(0, Math.round(Number(priceCents) || 0));
  const pct = Math.max(0, Math.min(100, Math.round(Number(creatorSharePct) || DEFAULT_CREATOR_SHARE_PCT)));
  const creatorCents = Math.round((gross * pct) / 100);
  const platformCents = gross - creatorCents;
  return {
    price_cents: gross,
    price_usd: Number((gross / 100).toFixed(2)),
    creator_share_pct: pct,
    platform_fee_pct: 100 - pct,
    creator_cents: creatorCents,
    platform_cents: platformCents,
    creator_usd: Number((creatorCents / 100).toFixed(2)),
    platform_usd: Number((platformCents / 100).toFixed(2)),
    projections: {
      buyers_10_creator_cents: creatorCents * 10,
      buyers_100_creator_cents: creatorCents * 100,
      buyers_1000_creator_cents: creatorCents * 1000,
      buyers_100_creator_usd: Number(((creatorCents * 100) / 100).toFixed(2)),
    },
  };
}

let _commerceTablesReadySet = new WeakSet();
let _commerceTablesReadyFallback = false;

function defaultRun(env, sql, ...args) {
  return env.DB.prepare(sql).bind(...args).run();
}
function defaultOne(env, sql, ...args) {
  return env.DB.prepare(sql).bind(...args).first();
}
async function defaultAll(env, sql, ...args) {
  const res = await env.DB.prepare(sql).bind(...args).all();
  return (res && res.results) || [];
}

export async function ensureCommerceTables(env, runFn = defaultRun) {
  if (!env || !env.DB) return false;
  const isObjDb = typeof env.DB === "object" && env.DB !== null;
  if (isObjDb ? _commerceTablesReadySet.has(env.DB) : _commerceTablesReadyFallback) return true;

  await runFn(
    env,
    `CREATE TABLE IF NOT EXISTS studio_entitlements (
      user_id TEXT PRIMARY KEY,
      plan TEXT NOT NULL DEFAULT 'free',
      credits_cents INTEGER NOT NULL DEFAULT 0,
      daily_builds_used INTEGER NOT NULL DEFAULT 0,
      daily_builds_date TEXT NOT NULL DEFAULT '',
      entitlements_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    )`
  );
  await runFn(
    env,
    `CREATE TABLE IF NOT EXISTS studio_marketplace_listings (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      owner_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'app',
      price_cents INTEGER NOT NULL DEFAULT 0,
      billing_mode TEXT NOT NULL DEFAULT 'free' CHECK (billing_mode IN ('free','one_time','monthly','quote')),
      creator_share_pct INTEGER NOT NULL DEFAULT 80,
      shop_sku TEXT NOT NULL DEFAULT '',
      checkout_url TEXT NOT NULL DEFAULT '',
      connectors_json TEXT NOT NULL DEFAULT '[]',
      installs INTEGER NOT NULL DEFAULT 0,
      revenue_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  );
  await runFn(
    env,
    `CREATE TABLE IF NOT EXISTS studio_funnel_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT '',
      session_key TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL CHECK (event_type IN ('paywall_view','upgrade_open','checkout_click','marketplace_view','listing_publish','remix_click','app_referral')),
      sku_id TEXT NOT NULL DEFAULT '',
      app_slug TEXT NOT NULL DEFAULT '',
      meta_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`
  );
  await runFn(
    env,
    `CREATE TABLE IF NOT EXISTS studio_billing_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('grant','usage','credit_pack','creator_payout')),
      amount_cents INTEGER NOT NULL DEFAULT 0,
      sku_id TEXT NOT NULL DEFAULT '',
      app_slug TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`
  );
  await runFn(
    env,
    `CREATE TABLE IF NOT EXISTS studio_runtime_usage (
      user_id TEXT NOT NULL,
      usage_date TEXT NOT NULL,
      op TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, usage_date, op)
    )`
  );
  await runFn(
    env,
    `CREATE TABLE IF NOT EXISTS studio_webhook_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      user_id TEXT NOT NULL,
      sku_id TEXT NOT NULL DEFAULT '',
      amount_cents INTEGER NOT NULL DEFAULT 0,
      processed_at TEXT NOT NULL
    )`
  );

  if (isObjDb) _commerceTablesReadySet.add(env.DB);
  else _commerceTablesReadyFallback = true;
  return true;
}

export function resetCommerceTablesCacheForTest() {
  _commerceTablesReadySet = new WeakSet();
  _commerceTablesReadyFallback = false;
}

function safeJsonParse(raw, fallback) {
  try {
    const v = JSON.parse(String(raw || ""));
    return v === null || v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

function defaultJson(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function defaultErrorResponse(status, code, message) {
  return defaultJson({ error: { code, message: message || code } }, status);
}

function defaultNewId(prefix) {
  const t = Date.now().toString(36).padStart(9, "0");
  const r = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(r, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${t}${hex}`;
}

function defaultNowIso() {
  return new Date().toISOString();
}

function defaultSlugify(s) {
  return (
    String(s || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "studio-item"
  );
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
  if (!ct.startsWith("application/json")) {
    return { err: errorResponse(415, "bad_content_type", "Send Content-Type: application/json") };
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > maxBytes) {
    return { err: errorResponse(413, "too_large", "Request body too large") };
  }
  try {
    const body = JSON.parse(raw || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { err: errorResponse(400, "bad_json", "Body must be a JSON object") };
    }
    return { body };
  } catch {
    return { err: errorResponse(400, "bad_json", "Invalid JSON body") };
  }
}

function resolveUserTierProfile(input) {
  if (!input) return TIER_PROFILES.free;
  let plan = "";
  let creditsCents = 0;
  let entitlements = [];
  if (typeof input === "string") {
    plan = input.trim().toLowerCase();
  } else if (typeof input === "object") {
    plan = String(input.plan || "free").trim().toLowerCase();
    creditsCents = Math.max(0, Math.round(Number(input.credits_cents || 0)));
    if (Array.isArray(input.entitlements)) {
      entitlements = input.entitlements.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean);
    } else if (input.entitlements_json) {
      const parsed = safeJsonParse(input.entitlements_json, []);
      if (Array.isArray(parsed)) {
        entitlements = parsed.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean);
      }
    }
  }
  const allTokens = [plan, ...entitlements].filter(Boolean);
  if (allTokens.some((t) => COMPANY_TIER_TOKENS.has(t))) return TIER_PROFILES.company;
  if (allTokens.some((t) => FUSION_PRO_TIER_TOKENS.has(t))) return TIER_PROFILES.fusion_pro;
  if (allTokens.some((t) => PASS_TIER_TOKENS.has(t))) return TIER_PROFILES.pass;
  if (creditsCents >= PRO_BUILD_CREDIT_COST_CENTS) return TIER_PROFILES.credits;
  return TIER_PROFILES.free;
}

export function getKvQuotaBytes(entitlement) {
  return resolveUserTierProfile(entitlement).kv_quota_bytes;
}

function normalizeEntitlementState(row, today) {
  const plan = String((row && row.plan) || "free").trim().toLowerCase() || "free";
  const creditsCents = Math.max(0, Math.round(Number((row && row.credits_cents) || 0)));
  const parsedEnts = safeJsonParse(row && row.entitlements_json, []);
  const entitlements = Array.isArray(parsedEnts)
    ? parsedEnts.map((e) => String(e || "").trim()).filter(Boolean)
    : [];
  const storedDate = String((row && row.daily_builds_date) || "");
  const dailyBuildsUsed = storedDate === today ? Math.max(0, Math.round(Number((row && row.daily_builds_used) || 0))) : 0;

  const hasUnlimitedPlan =
    UNLIMITED_PLANS.has(plan) ||
    entitlements.some((e) => UNLIMITED_PLANS.has(e.toLowerCase()));
  const hasProEntitlement =
    hasUnlimitedPlan ||
    creditsCents >= PRO_BUILD_CREDIT_COST_CENTS ||
    entitlements.some((e) => PRO_ENTITLEMENT_TOKENS.has(e.toLowerCase()));

  // Match exact sku_id / id / shop_slug BEFORE generic p.plan so credits_* and add-ons never collide.
  const planObj =
    STUDIO_PLANS.find((p) => p.sku_id === plan || p.id === plan || p.shop_slug === plan) ||
    STUDIO_PLANS.find((p) => p.plan === plan) ||
    STUDIO_PLANS[0];

  const tierProfile = resolveUserTierProfile({ plan, credits_cents: creditsCents, entitlements });

  return {
    plan,
    plan_label: planObj ? planObj.name : "Free Edge",
    tier: tierProfile.tier,
    has_unlimited_plan: hasUnlimitedPlan,
    has_pro: hasProEntitlement,
    credits_cents: creditsCents,
    credits_usd: Number((creditsCents / 100).toFixed(2)),
    daily_builds_used: dailyBuildsUsed,
    daily_builds_limit: hasUnlimitedPlan ? null : FREE_DAILY_BUILD_LIMIT,
    remaining_daily_builds: hasUnlimitedPlan ? null : Math.max(0, FREE_DAILY_BUILD_LIMIT - dailyBuildsUsed),
    daily_builds_date: today,
    max_cloud_projects: tierProfile.max_cloud_projects,
    kv_quota_bytes: tierProfile.kv_quota_bytes,
    monthly_limits: tierProfile.monthly_limits,
    entitlements,
    updated_at: (row && row.updated_at) || "",
  };
}

function buildUpgradePayload({
  reason,
  modelTier,
  recommendedSku = "aither_pass_monthly",
  op,
  dailyLimit,
  dailyUsed,
  monthlyOp,
  monthlyLimit,
  monthlyUsed,
}) {
  const resolved = resolveShopSku(recommendedSku) || resolveShopSku("aither_pass_monthly");
  const planIds = [
    "aither_pass_monthly",
    "aither_fusion_pro_monthly",
    "credits_10",
    "credits_25",
    "credits_50",
    "commerce_starter_monthly",
    "aither_company_subworld_monthly",
    "local_byok",
    "enterprise_self_host",
  ];
  if (reason === "research_quota") {
    planIds.splice(2, 0, "deepresearch_lifetime");
  }
  const plans = STUDIO_PLANS.filter((p) => planIds.includes(p.id)).map((p) => ({
    id: p.id,
    sku_id: p.sku_id,
    shop_slug: p.shop_slug,
    name: p.name,
    price_usd: p.price_usd,
    price_cents: p.price_cents,
    interval: p.interval,
    billing_mode: p.billing_mode,
    sale: p.sale,
    badge: p.badge,
    shop_url: p.shop_url,
    cli_install: p.cli_install || undefined,
    fair_use_note: p.fair_use_note || undefined,
  }));

  if (reason === "research_quota") {
    const drPro = resolveShopSku("deepresearch_monthly");
    if (drPro) {
      plans.unshift({
        id: "deepresearch_monthly",
        sku_id: drPro.sku_id,
        shop_slug: drPro.shop_slug,
        name: drPro.name,
        price_usd: drPro.price_usd,
        price_cents: drPro.price_cents,
        interval: drPro.interval,
        billing_mode: drPro.billing_mode,
        sale: drPro.sale,
        badge: "Cloud Research",
        shop_url: drPro.shop_url,
      });
    }
  }

  const out = {
    reason,
    model_tier: modelTier,
    recommended_sku: resolved.sku_id,
    shop_url: resolved.shop_url,
    plans,
    self_host_note: SELF_HOST_NOTE,
    self_host_cli: SELF_HOST_CLI,
  };
  if (op) out.op = op;
  if (dailyLimit !== undefined) out.daily_limit = dailyLimit;
  if (dailyUsed !== undefined) out.daily_used = dailyUsed;
  if (monthlyOp) out.monthly_op = monthlyOp;
  if (monthlyLimit !== undefined) out.monthly_limit = monthlyLimit;
  if (monthlyUsed !== undefined) out.monthly_used = monthlyUsed;
  return out;
}

export async function checkBuildQuota(env, user, modelTier, deps = {}) {
  const opts = typeof modelTier === "object" && modelTier !== null ? modelTier : {};
  const rawModel = typeof modelTier === "string" ? modelTier : (opts.model || "auto");
  const normalizedModel = String(rawModel || "auto").trim().toLowerCase() || "auto";
  const byokRequested = Boolean(deps.byok !== undefined ? deps.byok : opts.byok);
  const hasByokKey = Boolean(deps.hasByokKey !== undefined ? deps.hasByokKey : opts.hasByokKey);
  // Defense-in-depth COGS guard: NEVER waive Aitherium gateway quota unless caller supplied their own BYOK key.
  const verifiedByok = byokRequested && hasByokKey;
  const dryRun = Boolean(deps.dryRun);

  const runFn = deps.run || defaultRun;
  const oneFn = deps.one || defaultOne;
  const jsonFn = deps.json || defaultJson;
  const nowIsoFn = deps.nowIso || defaultNowIso;
  const newIdFn = deps.newId || defaultNewId;

  // Preserve compatibility with offline / mock unit tests without DB or authenticated user.
  if (!env || !env.DB || !user || !user.id) {
    return {
      ok: true,
      allowed: true,
      enforced: false,
      plan: "free",
      credits_cents: 0,
      daily_builds_used: 0,
      daily_builds_limit: FREE_DAILY_BUILD_LIMIT,
      remaining_daily_builds: FREE_DAILY_BUILD_LIMIT,
      model_tier: normalizedModel,
      byok: verifiedByok,
      response: null,
    };
  }

  const now = nowIsoFn();
  const today = String(now).slice(0, 10);
  const monthKey = String(now).slice(0, 7);

  await ensureCommerceTables(env, runFn);
  const row = await oneFn(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id);
  const state = normalizeEntitlementState(row, today);
  const tierProfile = resolveUserTierProfile(state);

  // Unlimited $0 self-hosted / BYOK builds bypass cloud quota ONLY when caller supplies their own external key/endpoint.
  if (verifiedByok) {
    return {
      ok: true,
      allowed: true,
      enforced: true,
      plan: state.plan,
      credits_cents: state.credits_cents,
      daily_builds_used: state.daily_builds_used,
      daily_builds_limit: null,
      remaining_daily_builds: null,
      model_tier: normalizedModel,
      byok: true,
      response: null,
    };
  }

  const isProModel = PRO_MODEL_TIERS.has(normalizedModel);
  let chargedCents = 0;
  let trackMonthlyProBuild = false;
  let monthlyProUsed = 0;
  let monthlyProLimit = null;

  // 1. Pro models (deepseek-v4, fusion): require active subscription (within G1 monthly fair-use cap) OR exact credits (>= 10¢).
  if (isProModel) {
    if (state.has_unlimited_plan && tierProfile.monthly_limits) {
      monthlyProLimit = tierProfile.monthly_limits.pro_build_mo;
      const moRow = await oneFn(
        env,
        "SELECT count FROM studio_runtime_usage WHERE user_id = ? AND usage_date = ? AND op = ?",
        user.id,
        monthKey,
        "pro_build_mo"
      );
      monthlyProUsed = Math.max(0, Math.round(Number((moRow && moRow.count) || 0)));
      if (monthlyProUsed >= monthlyProLimit) {
        if (state.credits_cents >= PRO_BUILD_CREDIT_COST_CENTS) {
          chargedCents = PRO_BUILD_CREDIT_COST_CENTS;
        } else {
          const nextRec = tierProfile.tier === "pass" ? "aither_fusion_pro_monthly" : "credits_25";
          const upgrade = buildUpgradePayload({
            reason: "monthly_fair_use",
            modelTier: normalizedModel,
            recommendedSku: nextRec,
            op: "pro_build_mo",
            monthlyOp: "pro_build_mo",
            monthlyLimit: monthlyProLimit,
            monthlyUsed: monthlyProUsed,
          });
          const message = `You have reached your ${monthlyProLimit}/month fair-use Pro build allowance for ${monthKey}. Top up Hosted Credits (${PRO_BUILD_CREDIT_COST_CENTS}¢/build) or upgrade your plan to continue immediately.`;
          return {
            ok: false,
            allowed: false,
            enforced: true,
            status: 402,
            code: "upgrade_required",
            reason: "monthly_fair_use",
            plan: state.plan,
            credits_cents: state.credits_cents,
            daily_builds_used: state.daily_builds_used,
            daily_builds_limit: state.daily_builds_limit,
            remaining_daily_builds: state.remaining_daily_builds,
            monthly_used: monthlyProUsed,
            monthly_limit: monthlyProLimit,
            model_tier: normalizedModel,
            byok: false,
            upgrade,
            response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
          };
        }
      }
      trackMonthlyProBuild = true;
    } else if (state.credits_cents >= PRO_BUILD_CREDIT_COST_CENTS) {
      chargedCents = PRO_BUILD_CREDIT_COST_CENTS;
    } else {
      const connectorSku = CONNECTOR_SKU_MAP[normalizedModel];
      const recommendedSku = (connectorSku && connectorSku.sku_id) || "aither_pass_monthly";
      const upgrade = buildUpgradePayload({
        reason: "pro_model_required",
        modelTier: normalizedModel,
        recommendedSku,
      });
      const planText =
        normalizedModel === "fusion"
          ? "Aither Pass & Copilot Fusion Pro ($29/mo), Aither Pass ($20/mo), or Hosted Credits (10¢/build)"
          : "Aither Pass ($20/mo) or Hosted Credits (10¢/build)";
      const message = `Model tier "${normalizedModel}" requires ${planText} — or supply your own BYOK key / run $0 locally via awnode.`;
      return {
        ok: false,
        allowed: false,
        enforced: true,
        status: 402,
        code: "upgrade_required",
        reason: "pro_model_required",
        plan: state.plan,
        credits_cents: state.credits_cents,
        daily_builds_used: state.daily_builds_used,
        daily_builds_limit: state.daily_builds_limit,
        remaining_daily_builds: state.remaining_daily_builds,
        model_tier: normalizedModel,
        byok: false,
        upgrade,
        response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
      };
    }
  } else if (!state.has_unlimited_plan && state.daily_builds_used >= FREE_DAILY_BUILD_LIMIT) {
    // 2. Standard models overflow (>10/day): require exact OVERFLOW_BUILD_CREDIT_COST_CENTS (5¢) — zero partial-cent burn.
    if (state.credits_cents >= OVERFLOW_BUILD_CREDIT_COST_CENTS) {
      chargedCents = OVERFLOW_BUILD_CREDIT_COST_CENTS;
    } else {
      const upgrade = buildUpgradePayload({
        reason: "daily_quota_exceeded",
        modelTier: normalizedModel,
        recommendedSku: "aither_pass_monthly",
        dailyLimit: FREE_DAILY_BUILD_LIMIT,
        dailyUsed: state.daily_builds_used,
      });
      const message = `You have used all ${FREE_DAILY_BUILD_LIMIT}/${FREE_DAILY_BUILD_LIMIT} free hosted builds for today (${today}). Upgrade to Aither Pass ($20/mo), add Hosted Credits ($10), or run $0 unlimited locally via awnode.`;
      return {
        ok: false,
        allowed: false,
        enforced: true,
        status: 402,
        code: "upgrade_required",
        reason: "daily_quota_exceeded",
        plan: state.plan,
        credits_cents: state.credits_cents,
        daily_builds_used: state.daily_builds_used,
        daily_builds_limit: FREE_DAILY_BUILD_LIMIT,
        remaining_daily_builds: 0,
        model_tier: normalizedModel,
        byok: false,
        upgrade,
        response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
      };
    }
  }

  // 3. Allowed — meter build count, monthly fair-use counter, and exact credit deduction.
  const nextUsed = state.daily_builds_used + 1;
  const nextCredits = state.credits_cents - chargedCents;

  if (!dryRun) {
    await runFn(
      env,
      `INSERT INTO studio_entitlements (user_id, plan, credits_cents, daily_builds_used, daily_builds_date, entitlements_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         credits_cents = excluded.credits_cents,
         daily_builds_used = excluded.daily_builds_used,
         daily_builds_date = excluded.daily_builds_date,
         updated_at = excluded.updated_at`,
      user.id,
      state.plan,
      nextCredits,
      nextUsed,
      today,
      JSON.stringify(state.entitlements),
      now
    );

    if (trackMonthlyProBuild) {
      await runFn(
        env,
        `INSERT INTO studio_runtime_usage (user_id, usage_date, op, count, updated_at)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(user_id, usage_date, op) DO UPDATE SET
           count = studio_runtime_usage.count + 1,
           updated_at = excluded.updated_at`,
        user.id,
        monthKey,
        "pro_build_mo",
        now
      );
    }

    if (chargedCents > 0) {
      await runFn(
        env,
        `INSERT INTO studio_billing_ledger (id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at)
         VALUES (?, ?, 'usage', ?, ?, '', ?, ?)`,
        newIdFn("ldg"),
        user.id,
        -chargedCents,
        "credits_usage",
        `Studio build (${normalizedModel})`,
        now
      ).catch(() => {});
    }
  }

  return {
    ok: true,
    allowed: true,
    enforced: true,
    plan: state.plan,
    credits_cents: nextCredits,
    charged_cents: chargedCents,
    daily_builds_used: nextUsed,
    daily_builds_limit: state.has_unlimited_plan ? null : FREE_DAILY_BUILD_LIMIT,
    remaining_daily_builds: state.has_unlimited_plan ? null : Math.max(0, FREE_DAILY_BUILD_LIMIT - nextUsed),
    monthly_used: trackMonthlyProBuild ? monthlyProUsed + 1 : undefined,
    monthly_limit: monthlyProLimit,
    model_tier: normalizedModel,
    byok: false,
    response: null,
  };
}

const RUNTIME_OP_CONFIG = Object.freeze({
  ai: Object.freeze({
    dailyLimit: FREE_DAILY_AI_LIMIT,
    creditCost: AI_OVERFLOW_CREDIT_COST_CENTS,
    proCreditCost: AI_PRO_CREDIT_COST_CENTS,
    monthlyOp: "ai_mo",
    reason: "ai_quota",
    label: "Studio AI completions",
    defaultSku: "aither_pass_monthly",
  }),
  mcp: Object.freeze({
    dailyLimit: FREE_DAILY_MCP_LIMIT,
    creditCost: MCP_OVERFLOW_CREDIT_COST_CENTS,
    proCreditCost: MCP_OVERFLOW_CREDIT_COST_CENTS,
    monthlyOp: "mcp_mo",
    reason: "mcp_quota",
    label: "MCP tool calls",
    defaultSku: "aither_pass_monthly",
  }),
  search: Object.freeze({
    dailyLimit: FREE_DAILY_SEARCH_LIMIT,
    creditCost: SEARCH_CREDIT_COST_CENTS,
    proCreditCost: SEARCH_CREDIT_COST_CENTS,
    monthlyOp: "search_mo",
    reason: "search_quota",
    label: "AitherSearch queries",
    defaultSku: "aither_pass_monthly",
  }),
  research: Object.freeze({
    dailyLimit: FREE_DAILY_RESEARCH_LIMIT,
    creditCost: RESEARCH_CREDIT_COST_CENTS,
    proCreditCost: RESEARCH_CREDIT_COST_CENTS,
    monthlyOp: "research_mo",
    reason: "research_quota",
    label: "Deep Research runs",
    defaultSku: "aither_pass_monthly",
  }),
});

const SITE_OWNER_LOGINS = new Set(["david", "wizzense", "jason"]);
function isSiteOwnerUser(user, env) {
  if (!user || user.banned_at) return false;
  if (user.is_site_admin === true || user.is_owner === true) return true;
  const login = String(user.login || "").trim().toLowerCase();
  if (!login) return false;
  if (SITE_OWNER_LOGINS.has(login)) return true;
  const extra = env && env.SITE_ADMIN_LOGINS
    ? String(env.SITE_ADMIN_LOGINS).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    : [];
  return extra.includes(login);
}

export async function checkRuntimeQuota(env, user, op, modelTier = "auto", deps = {}) {
  const rawOp = String(op || "ai").trim().toLowerCase();
  const normalizedOp = Object.prototype.hasOwnProperty.call(RUNTIME_OP_CONFIG, rawOp) ? rawOp : "ai";
  const cfg = RUNTIME_OP_CONFIG[normalizedOp];
  const normalizedModel = String(modelTier || "auto").trim().toLowerCase() || "auto";
  const byokRequested = Boolean(deps.byok);
  const hasByokKey = Boolean(deps.hasByokKey);
  const verifiedByok = byokRequested && hasByokKey;
  const dryRun = Boolean(deps.dryRun);

  if (isSiteOwnerUser(user, env)) {
    return {
      ok: true,
      allowed: true,
      enforced: false,
      op: normalizedOp,
      model_tier: normalizedModel,
      plan: "owner",
      credits_cents: 0,
      daily_used: 0,
      daily_limit: null,
      remaining: null,
      charged_cents: 0,
      byok: verifiedByok,
      owner_bypass: true,
      response: null,
    };
  }

  const runFn = deps.run || defaultRun;
  const oneFn = deps.one || defaultOne;
  const jsonFn = deps.json || defaultJson;
  const nowIsoFn = deps.nowIso || defaultNowIso;
  const newIdFn = deps.newId || defaultNewId;

  // Preserve compatibility with offline / mock unit tests without DB or authenticated user.
  if (!env || !env.DB || !user || !user.id) {
    return {
      ok: true,
      allowed: true,
      enforced: false,
      op: normalizedOp,
      model_tier: normalizedModel,
      plan: "free",
      credits_cents: 0,
      daily_used: 0,
      daily_limit: cfg.dailyLimit,
      remaining: cfg.dailyLimit,
      charged_cents: 0,
      byok: verifiedByok,
      response: null,
    };
  }

  const now = nowIsoFn();
  const today = String(now).slice(0, 10);
  const monthKey = String(now).slice(0, 7);

  await ensureCommerceTables(env, runFn);
  const entRow = await oneFn(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id);
  const state = normalizeEntitlementState(entRow, today);
  const tierProfile = resolveUserTierProfile(state);
  const entLower = state.entitlements.map((e) => e.toLowerCase());

  const usageRow = await oneFn(
    env,
    "SELECT count FROM studio_runtime_usage WHERE user_id = ? AND usage_date = ? AND op = ?",
    user.id,
    today,
    normalizedOp
  );
  const currentUsed = Math.max(0, Math.round(Number((usageRow && usageRow.count) || 0)));

  if (verifiedByok) {
    return {
      ok: true,
      allowed: true,
      enforced: true,
      op: normalizedOp,
      model_tier: normalizedModel,
      plan: state.plan,
      credits_cents: state.credits_cents,
      daily_used: currentUsed,
      daily_limit: null,
      remaining: null,
      charged_cents: 0,
      byok: true,
      response: null,
    };
  }

  const isProAiModel = normalizedOp === "ai" && PRO_MODEL_TIERS.has(normalizedModel);
  const hasDeepResearchPro =
    normalizedOp === "research" &&
    (state.plan === "deepresearch_monthly" || entLower.includes("deepresearch_monthly"));
  const hasDeepResearchLifetime =
    normalizedOp === "research" &&
    !state.has_unlimited_plan &&
    !hasDeepResearchPro &&
    (state.plan === "deepresearch_lifetime" ||
      entLower.includes("deep-research") ||
      entLower.includes("deepresearch_lifetime"));

  const effectiveDailyLimit = hasDeepResearchLifetime ? DEEPRESEARCH_LIFETIME_DAILY_LIMIT : cfg.dailyLimit;
  let chargedCents = 0;
  let trackMonthly = false;
  let monthlyUsed = 0;
  let monthlyLimit = null;

  // 1. Unlimited plans (or Deep Research Pro for research): enforce G1 monthly fair-use ceilings, then draw exact credits on overflow.
  if (state.has_unlimited_plan || hasDeepResearchPro) {
    monthlyLimit = state.has_unlimited_plan && tierProfile.monthly_limits
      ? tierProfile.monthly_limits[cfg.monthlyOp]
      : 500;
    const moRow = await oneFn(
      env,
      "SELECT count FROM studio_runtime_usage WHERE user_id = ? AND usage_date = ? AND op = ?",
      user.id,
      monthKey,
      cfg.monthlyOp
    );
    monthlyUsed = Math.max(0, Math.round(Number((moRow && moRow.count) || 0)));
    trackMonthly = true;

    if (monthlyUsed >= monthlyLimit) {
      const overflowCost = isProAiModel ? cfg.proCreditCost : cfg.creditCost;
      if (state.credits_cents >= overflowCost) {
        chargedCents = overflowCost;
      } else {
        const recSku = normalizedOp === "research" ? "deepresearch_monthly" : "credits_25";
        const upgrade = buildUpgradePayload({
          reason: "monthly_fair_use",
          modelTier: normalizedModel,
          recommendedSku: recSku,
          op: normalizedOp,
          monthlyOp: cfg.monthlyOp,
          monthlyLimit,
          monthlyUsed,
        });
        const message = `You have reached your ${monthlyLimit}/month fair-use allowance for ${cfg.label} (${monthKey}). Top up Hosted Credits (${overflowCost}¢/call) or upgrade your plan to continue immediately.`;
        return {
          ok: false,
          allowed: false,
          enforced: true,
          status: 402,
          code: "upgrade_required",
          reason: "monthly_fair_use",
          op: normalizedOp,
          model_tier: normalizedModel,
          plan: state.plan,
          credits_cents: state.credits_cents,
          daily_used: currentUsed,
          daily_limit: null,
          monthly_used: monthlyUsed,
          monthly_limit: monthlyLimit,
          remaining: 0,
          charged_cents: 0,
          upgrade,
          response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
        };
      }
    }
  } else if (isProAiModel) {
    // 2. Pro runtime AI models (deepseek-v4, fusion) without subscription require exact credits (>= 2¢/call).
    if (state.credits_cents >= cfg.proCreditCost) {
      chargedCents = cfg.proCreditCost;
    } else {
      const recommendedSku = normalizedModel === "fusion" ? "aither_fusion_pro_monthly" : "aither_pass_monthly";
      const upgrade = buildUpgradePayload({
        reason: cfg.reason,
        modelTier: normalizedModel,
        recommendedSku,
        op: normalizedOp,
        dailyLimit: effectiveDailyLimit,
        dailyUsed: currentUsed,
      });
      const message =
        normalizedModel === "fusion"
          ? `Studio AI model "${normalizedModel}" requires Aither Pass & Copilot Fusion Pro ($29/mo), Aither Pass ($20/mo), or Hosted Credits (${cfg.proCreditCost}¢/call).`
          : `Studio AI model "${normalizedModel}" requires Aither Pass ($20/mo) or Hosted Credits (${cfg.proCreditCost}¢/call) — or run $0 locally via awnode BYOK.`;
      return {
        ok: false,
        allowed: false,
        enforced: true,
        status: 402,
        code: "upgrade_required",
        reason: cfg.reason,
        op: normalizedOp,
        model_tier: normalizedModel,
        plan: state.plan,
        credits_cents: state.credits_cents,
        daily_used: currentUsed,
        daily_limit: effectiveDailyLimit,
        remaining: Math.max(0, effectiveDailyLimit - currentUsed),
        charged_cents: 0,
        upgrade,
        response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
      };
    }
  } else if (currentUsed >= effectiveDailyLimit) {
    // 3. Free / Lifetime daily cap overflow: require exact credit cost (zero partial-cent burn).
    if (state.credits_cents >= cfg.creditCost) {
      chargedCents = cfg.creditCost;
    } else {
      const upgrade = buildUpgradePayload({
        reason: cfg.reason,
        modelTier: normalizedModel,
        recommendedSku: cfg.defaultSku,
        op: normalizedOp,
        dailyLimit: effectiveDailyLimit,
        dailyUsed: currentUsed,
      });
      const message = hasDeepResearchLifetime
        ? `You have reached today's ${DEEPRESEARCH_LIFETIME_DAILY_LIMIT}/day hosted cloud fair-use cap for Deep Research Lifetime (${today}). Run unlimited locally via BYOK, top up Hosted Credits (${cfg.creditCost}¢/run), or upgrade at /pro.`
        : normalizedOp === "research"
        ? `You have reached today's free limit of ${effectiveDailyLimit} Deep Research ${effectiveDailyLimit === 1 ? "run" : "runs"} (${today}). Upgrade to openAW Pro ($20/mo — 50 Deep Research runs + 500 AitherSearch/mo at /pro) or add Hosted Credits (${cfg.creditCost}¢/run).`
        : `You have reached today's free limit of ${effectiveDailyLimit} ${cfg.label} (${today}). Upgrade to openAW Pro ($20/mo — 500 AitherSearch + 50 Deep Research/mo at /pro), add Hosted Credits (${cfg.creditCost}¢/call), or run $0 locally via awnode.`;
      return {
        ok: false,
        allowed: false,
        enforced: true,
        status: 402,
        code: "upgrade_required",
        reason: cfg.reason,
        op: normalizedOp,
        model_tier: normalizedModel,
        plan: state.plan,
        credits_cents: state.credits_cents,
        daily_used: currentUsed,
        daily_limit: effectiveDailyLimit,
        remaining: 0,
        charged_cents: 0,
        upgrade,
        response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
      };
    }
  }

  // 4. Allowed — persist daily + monthly usage counters and exact credit deduction.
  const nextUsed = currentUsed + 1;
  const nextCredits = state.credits_cents - chargedCents;

  if (!dryRun) {
    await runFn(
      env,
      `INSERT INTO studio_runtime_usage (user_id, usage_date, op, count, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(user_id, usage_date, op) DO UPDATE SET
         count = studio_runtime_usage.count + 1,
         updated_at = excluded.updated_at`,
      user.id,
      today,
      normalizedOp,
      now
    );

    if (trackMonthly) {
      await runFn(
        env,
        `INSERT INTO studio_runtime_usage (user_id, usage_date, op, count, updated_at)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(user_id, usage_date, op) DO UPDATE SET
           count = studio_runtime_usage.count + 1,
           updated_at = excluded.updated_at`,
        user.id,
        monthKey,
        cfg.monthlyOp,
        now
      );
    }

    if (chargedCents > 0) {
      await runFn(
        env,
        `INSERT INTO studio_entitlements (user_id, plan, credits_cents, daily_builds_used, daily_builds_date, entitlements_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           credits_cents = excluded.credits_cents,
           updated_at = excluded.updated_at`,
        user.id,
        state.plan,
        nextCredits,
        state.daily_builds_used,
        today,
        JSON.stringify(state.entitlements),
        now
      );

      const note =
        normalizedOp === "mcp"
          ? "Studio MCP runtime call"
          : normalizedOp === "search"
          ? "AitherSearch metered query"
          : normalizedOp === "research"
          ? "Deep Research metered run"
          : `Studio AI call (${normalizedModel})`;
      await runFn(
        env,
        `INSERT INTO studio_billing_ledger (id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at)
         VALUES (?, ?, 'usage', ?, ?, '', ?, ?)`,
        newIdFn("ldg"),
        user.id,
        -chargedCents,
        "credits_usage",
        note,
        now
      ).catch(() => {});
    }
  }

  return {
    ok: true,
    allowed: true,
    enforced: true,
    op: normalizedOp,
    model_tier: normalizedModel,
    plan: state.plan,
    credits_cents: nextCredits,
    charged_cents: chargedCents,
    daily_used: nextUsed,
    daily_limit: state.has_unlimited_plan || hasDeepResearchPro ? null : effectiveDailyLimit,
    monthly_used: trackMonthly ? monthlyUsed + 1 : undefined,
    monthly_limit: monthlyLimit,
    remaining: state.has_unlimited_plan || hasDeepResearchPro ? null : Math.max(0, effectiveDailyLimit - nextUsed),
    byok: false,
    response: null,
  };
}

export async function checkProjectPublishQuota(env, user, opts = {}, deps = {}) {
  const visibility = String((opts && opts.visibility) || "private").trim().toLowerCase() === "public" ? "public" : "private";
  const isExisting = Boolean(opts && opts.isExisting);

  const runFn = deps.run || defaultRun;
  const oneFn = deps.one || defaultOne;
  const jsonFn = deps.json || defaultJson;
  const nowIsoFn = deps.nowIso || defaultNowIso;

  // Preserve compatibility with offline / mock unit tests without DB or authenticated user.
  if (!env || !env.DB || !user || !user.id) {
    return {
      ok: true,
      allowed: true,
      enforced: false,
      plan: "free",
      visibility,
      is_existing: isExisting,
      project_limit: FREE_MAX_CLOUD_PROJECTS,
      response: null,
    };
  }

  const today = String(nowIsoFn()).slice(0, 10);
  await ensureCommerceTables(env, runFn);
  const entRow = await oneFn(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id);
  const state = normalizeEntitlementState(entRow, today);
  const tierProfile = resolveUserTierProfile(state);
  const maxProjects = tierProfile.max_cloud_projects;

  // 1. Free users (< 10¢ credits and no active subscription) cannot host private apps on openAW cloud.
  if (visibility === "private" && tierProfile.tier === "free") {
    const upgrade = buildUpgradePayload({
      reason: "private_hosting",
      modelTier: "auto",
      recommendedSku: "aither_pass_monthly",
    });
    upgrade.team_sku = "aither_company_subworld_monthly";
    upgrade.team_shop_url = "https://shop.aitherium.com/shop/company-subworld-smb";
    const message =
      "Private hosted apps require Aither Pass ($20/mo), Hosted Credits, or Company Sub-World ($199/mo for teams). Publish publicly for free, or run $0 privately on your own hardware via awnode.";
    return {
      ok: false,
      allowed: false,
      enforced: true,
      status: 402,
      code: "upgrade_required",
      reason: "private_hosting",
      plan: state.plan,
      tier: tierProfile.tier,
      credits_cents: state.credits_cents,
      visibility,
      project_limit: maxProjects,
      upgrade,
      response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
    };
  }

  // 2. Finite per-tier cloud project caps: 10 free, 25 credits, 100 Pass/Commerce, 200 Fusion Pro, 500 Company/World Pro.
  if (!isExisting) {
    let currentCount = 0;
    try {
      const cntRow = await oneFn(env, "SELECT COUNT(*) AS cnt FROM studio_projects WHERE owner_id = ?", user.id);
      currentCount = Math.max(0, Math.round(Number((cntRow && (cntRow.cnt ?? cntRow["COUNT(*)"])) || 0)));
    } catch {
      currentCount = 0;
    }
    if (currentCount >= maxProjects) {
      const nextSku =
        tierProfile.tier === "free" || tierProfile.tier === "credits"
          ? "aither_pass_monthly"
          : tierProfile.tier === "pass"
          ? "aither_fusion_pro_monthly"
          : tierProfile.tier === "fusion_pro"
          ? "aither_company_subworld_monthly"
          : "enterprise-stack-lite";
      const upgrade = buildUpgradePayload({
        reason: "project_limit",
        modelTier: "auto",
        recommendedSku: nextSku,
        dailyLimit: maxProjects,
        dailyUsed: currentCount,
      });
      upgrade.project_limit = maxProjects;
      upgrade.project_count = currentCount;
      const message = `Your ${state.plan_label} plan supports up to ${maxProjects} hosted cloud projects (${currentCount}/${maxProjects} used). Upgrade for higher cloud project limits, or self-host $0 unlimited via awnode.`;
      return {
        ok: false,
        allowed: false,
        enforced: true,
        status: 402,
        code: "upgrade_required",
        reason: "project_limit",
        plan: state.plan,
        tier: tierProfile.tier,
        credits_cents: state.credits_cents,
        project_count: currentCount,
        project_limit: maxProjects,
        visibility,
        upgrade,
        response: jsonFn({ error: { code: "upgrade_required", message, upgrade } }, 402),
      };
    }
  }

  return {
    ok: true,
    allowed: true,
    enforced: true,
    plan: state.plan,
    tier: tierProfile.tier,
    has_pro: state.has_pro,
    credits_cents: state.credits_cents,
    visibility,
    is_existing: isExisting,
    project_limit: maxProjects,
    response: null,
  };
}

async function computeHmacSha256Bytes(secret, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(rawBody)));
  return new Uint8Array(sig);
}

function hexToBytes(hexStr) {
  const s = String(hexStr || "").trim();
  if (!/^[0-9a-f]{64}$/i.test(s)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function verifyAitherShopWebhookSignature(secret, rawBody, signatureHeader) {
  const sec = String(secret || "").trim();
  const hdr = String(signatureHeader || "").trim();
  if (!sec || !hdr) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(hdr);
  if (!m) return false;
  const providedBytes = hexToBytes(m[1]);
  if (!providedBytes) return false;
  const expectedBytes = await computeHmacSha256Bytes(sec, rawBody);
  return constantTimeEqualBytes(expectedBytes, providedBytes);
}

async function defaultFetchViaVpcOrPublic(env, binding, baseOrigin, reqPath, init, fetchImpl = fetch) {
  if (env && binding && env[binding] && typeof env[binding].fetch === "function") {
    return env[binding].fetch(`${baseOrigin}${reqPath}`, init);
  }
  return fetchImpl(`${baseOrigin}${reqPath}`, init);
}

function serializeListing(row, origin) {
  if (!row) return null;
  const slug = String(row.slug || "");
  const priceCents = Math.max(0, Math.round(Number(row.price_cents || 0)));
  const sharePct = Math.max(0, Math.min(100, Math.round(Number(row.creator_share_pct ?? DEFAULT_CREATOR_SHARE_PCT))));
  const split = computeRevenueSplit(priceCents, sharePct);
  const installs = Math.max(0, Math.round(Number(row.installs || 0)));
  const revenueCents = Math.max(0, Math.round(Number(row.revenue_cents || 0)));
  const revSplit = computeRevenueSplit(revenueCents, sharePct);
  const connectors = Array.isArray(row.connectors)
    ? row.connectors
    : safeJsonParse(row.connectors_json, []);
  const official = Boolean(row.official);

  return {
    id: row.id,
    slug,
    owner_id: row.owner_id,
    owner_login: row.owner_login || "",
    title: row.title,
    summary: row.summary || "",
    kind: row.kind || "app",
    price_cents: priceCents,
    price_usd: split.price_usd,
    one_time_price_usd: row.one_time_price_usd != null ? Number(row.one_time_price_usd) : null,
    setup_fee_cents: Math.max(0, Math.round(Number(row.setup_fee_cents || 0))),
    billing_mode: row.billing_mode || "free",
    creator_share_pct: sharePct,
    platform_fee_pct: 100 - sharePct,
    creator_payout_per_sale_cents: split.creator_cents,
    platform_fee_per_sale_cents: split.platform_cents,
    shop_sku: row.shop_sku || "",
    checkout_url: row.checkout_url || "",
    live_url: official ? row.checkout_url : `${origin}/apps/${encodeURIComponent(slug)}`,
    remix_url: `/#mode=build&remix=${encodeURIComponent(slug)}`,
    connectors: Array.isArray(connectors) ? connectors : [],
    installs,
    revenue_cents: revenueCents,
    creator_revenue_cents: revSplit.creator_cents,
    platform_revenue_cents: revSplit.platform_cents,
    status: row.status === "paused" ? "paused" : "active",
    official,
    created_at: row.created_at || "",
    updated_at: row.updated_at || "",
  };
}

function isValidShopSlugSegment(seg, minLen = 1, maxLen = 96) {
  const s = String(seg || "").trim();
  if (s.length < minLen || s.length > maxLen) return false;
  if (s.includes("..") || s.startsWith(".") || s.endsWith(".")) return false;
  return /^[a-z0-9][a-z0-9._-]*$/i.test(s);
}

function isValidAitherShopUrl(u) {
  const s = String(u || "").trim();
  const shopDirectPrefix = "https://shop.aitherium.com/shop/";
  const shopSkuPrefix = "https://shop.aitherium.com/?sku=";
  const shopCfgPrefix = "https://shop.aitherium.com/configure?sku=";
  if (s.startsWith(shopDirectPrefix)) {
    return isValidShopSlugSegment(s.slice(shopDirectPrefix.length), 1, 96);
  }
  if (s.startsWith(shopSkuPrefix)) {
    return isValidShopSlugSegment(s.slice(shopSkuPrefix.length), 1, 96);
  }
  if (s.startsWith(shopCfgPrefix)) {
    return isValidShopSlugSegment(s.slice(shopCfgPrefix.length), 1, 96);
  }
  return false;
}

function round1(n) {
  return Math.round(Number(n || 0) * 10) / 10;
}

export async function handleStudioCommerceRoute(req, env, url, ctx, deps = {}) {
  const p = url.pathname;

  const isPlans = p === "/api/studio/plans" || p.startsWith("/api/studio/plans/");
  const isMarketplace = p === "/api/studio/marketplace" || p.startsWith("/api/studio/marketplace/");
  const isFunnel = p === "/api/studio/funnel";
  const isRevenue = p === "/api/studio/revenue";
  const isWebhook = p === "/api/studio/webhooks/aithershop" || p.startsWith("/api/studio/webhooks/");
  const isRefresh = p === "/api/studio/entitlements/refresh";
  const isBilling =
    p === "/api/studio/checkout" || p.startsWith("/api/studio/checkout/") ||
    p === "/api/studio/billing" || p.startsWith("/api/studio/billing/") ||
    p === "/api/studio/grants" || p.startsWith("/api/studio/grants/");

  // Pass through any non-commerce route cleanly to handleStudioRoute.
  if (!isPlans && !isMarketplace && !isFunnel && !isRevenue && !isWebhook && !isRefresh && !isBilling) return null;

  const { json = defaultJson } = deps;
  return json(
    {
      ok: false,
      error: {
        code: "moved_to_aitherium",
        message: "Commercial plans, billing, and paid marketplace endpoints have moved off openaw.org to https://shop.aitherium.com/",
        moved_to: "https://shop.aitherium.com/",
      },
    },
    410,
    { "cache-control": "no-store" }
  );
}

export async function _legacyHandleStudioCommerceRoute(req, env, url, ctx, deps = {}) {
  const p = url.pathname;
  const m = req.method;

  const isPlans = p === "/api/studio/plans";
  const isMarketplace = p === "/api/studio/marketplace";
  const installMatch = /^\/api\/studio\/marketplace\/([a-z0-9][a-z0-9-]{0,47})\/install$/.exec(p);
  const isFunnel = p === "/api/studio/funnel";
  const isRevenue = p === "/api/studio/revenue";
  const isWebhook = p === "/api/studio/webhooks/aithershop";
  const isRefresh = p === "/api/studio/entitlements/refresh";

  // Pass through any non-commerce route cleanly to handleStudioRoute.
  if (!isPlans && !isMarketplace && !installMatch && !isFunnel && !isRevenue && !isWebhook && !isRefresh) return null;

  const {
    json = defaultJson,
    errorResponse = defaultErrorResponse,
    run = defaultRun,
    one = defaultOne,
    all = defaultAll,
    sessionUser = async () => null,
    tokenUser = async () => null,
    rateLimit = async () => {},
    clientIp = () => "0.0.0.0",
    newId = defaultNewId,
    nowIso = defaultNowIso,
    slugify = defaultSlugify,
    fetchViaVpcOrPublic = defaultFetchViaVpcOrPublic,
    fetchImpl = fetch,
  } = deps;

  const origin = url.origin;

  const getUser = async () => {
    const s = await sessionUser(req, env);
    if (s) return s;
    return await tokenUser(req, env);
  };

  const requireUser = async (label) => {
    const user = await getUser();
    if (!user) {
      return { err: errorResponse(401, "auth_required", `Sign in with a free openAW account to use ${label}.`) };
    }
    return { user };
  };

  // 1. GET /api/studio/plans
  if (isPlans) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/studio/plans");
    const user = await getUser();
    const today = String(nowIso()).slice(0, 10);
    let row = null;
    if (user && env && env.DB) {
      await ensureCommerceTables(env, run);
      row = await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id);
    }
    const entitlement = normalizeEntitlementState(row, today);
    const upgradeOptions = STUDIO_PLANS.filter((pl) => pl.sale !== "free").map((pl) => ({
      id: pl.id,
      sku_id: pl.sku_id,
      shop_slug: pl.shop_slug,
      name: pl.name,
      price_usd: pl.price_usd,
      price_cents: pl.price_cents,
      interval: pl.interval,
      billing_mode: pl.billing_mode,
      sale: pl.sale,
      badge: pl.badge,
      shop_url: pl.shop_url,
      summary: pl.summary,
      fair_use_note: pl.fair_use_note || undefined,
    }));
    return json({
      ok: true,
      plans: STUDIO_PLANS,
      connectors: CONNECTOR_SKU_MAP,
      connector_sku_map: CONNECTOR_SKU_MAP,
      pro_models: [...PRO_MODEL_TIERS],
      free_models: [...FREE_MODEL_TIERS],
      free_daily_limit: FREE_DAILY_BUILD_LIMIT,
      free_daily_ai_limit: FREE_DAILY_AI_LIMIT,
      free_daily_mcp_limit: FREE_DAILY_MCP_LIMIT,
      free_daily_search_limit: FREE_DAILY_SEARCH_LIMIT,
      free_daily_research_limit: FREE_DAILY_RESEARCH_LIMIT,
      deepresearch_lifetime_daily_limit: DEEPRESEARCH_LIFETIME_DAILY_LIMIT,
      free_max_cloud_projects: FREE_MAX_CLOUD_PROJECTS,
      tier_limits: TIER_PROFILES,
      creator_share_pct: DEFAULT_CREATOR_SHARE_PCT,
      platform_fee_pct: 100 - DEFAULT_CREATOR_SHARE_PCT,
      self_host: {
        price_usd: 0,
        cli: SELF_HOST_CLI,
        shop_url: "https://shop.aitherium.com/shop/aithershell-free",
        note: SELF_HOST_NOTE,
      },
      signed_in: Boolean(user),
      user: user ? { id: user.id, login: user.login || user.id } : null,
      entitlement,
      upgrade_options: upgradeOptions,
    });
  }

  // 2. GET /api/studio/marketplace
  if (isMarketplace && (m === "GET" || m === "HEAD")) {
    const kindFilter = String(url.searchParams.get("kind") || "").trim().toLowerCase();
    const billingFilter = String(url.searchParams.get("billing") || "").trim().toLowerCase();
    const qFilter = String(url.searchParams.get("q") || "").trim().toLowerCase();
    const sourceFilter = String(url.searchParams.get("source") || "all").trim().toLowerCase();
    const mineOnly = url.searchParams.get("mine") === "1";

    let communityListings = [];
    if (env && env.DB) {
      await ensureCommerceTables(env, run);
      if (mineOnly) {
        const { user, err: authErr } = await requireUser("My Marketplace Listings");
        if (authErr) return authErr;
        const rows = await all(
          env,
          "SELECT * FROM studio_marketplace_listings WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100",
          user.id
        );
        communityListings = rows.map((r) => serializeListing(r, origin));
      } else {
        const rows = await all(
          env,
          "SELECT * FROM studio_marketplace_listings WHERE status = 'active' ORDER BY installs DESC, updated_at DESC LIMIT 100"
        );
        communityListings = rows.map((r) => serializeListing(r, origin));
      }
    } else if (mineOnly) {
      const { err: authErr } = await requireUser("My Marketplace Listings");
      if (authErr) return authErr;
    }

    const communitySlugs = new Set(communityListings.map((l) => l.slug));
    const officialListings =
      mineOnly || sourceFilter === "community"
        ? []
        : FEATURED_MARKETPLACE_LISTINGS.filter((f) => !communitySlugs.has(f.slug)).map((f) => serializeListing(f, origin));

    let merged =
      sourceFilter === "official"
        ? officialListings
        : [...communityListings, ...officialListings];

    if (kindFilter) {
      merged = merged.filter((l) => l.kind === kindFilter);
    }
    if (billingFilter) {
      merged = merged.filter((l) => l.billing_mode === billingFilter);
    }
    if (qFilter) {
      merged = merged.filter((l) => {
        const hay = [l.title, l.summary, l.slug, l.owner_login, l.shop_sku, l.kind, ...(l.connectors || [])]
          .join(" ")
          .toLowerCase();
        return hay.includes(qFilter);
      });
    }

    return json({
      ok: true,
      total: merged.length,
      community_count: merged.filter((l) => !l.official).length,
      official_count: merged.filter((l) => l.official).length,
      creator_share_pct: DEFAULT_CREATOR_SHARE_PCT,
      platform_fee_pct: 100 - DEFAULT_CREATOR_SHARE_PCT,
      listings: merged,
    });
  }

  // 3. POST /api/studio/marketplace — Publish or update a creator listing (80/20 split + honest AitherShop checkout)
  if (isMarketplace && m === "POST") {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Studio Marketplace Publish");
    if (authErr) return authErr;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");
    const { body, err } = await readStudioJson(req, 32 * 1024, errorResponse);
    if (err) return err;

    if (env.RL_WRITE) await rateLimit(env.RL_WRITE, `studio_mkt:${user.id}`);

    const title = String(body.title || body.name || "").trim().slice(0, 80);
    if (title.length < 2) return errorResponse(400, "invalid_title", "Listing title must be at least 2 characters");

    const slug = slugify(String(body.slug || title)).slice(0, 48);
    if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(slug)) {
      return errorResponse(400, "invalid_slug", "Listing slug must use lowercase letters, digits, and hyphens");
    }

    const summary = String(body.summary || body.description || "").trim().slice(0, 400);
    const rawKind = String(body.kind || "app").trim().toLowerCase();
    const kind = VALID_MARKETPLACE_KINDS.has(rawKind) ? rawKind : null;
    if (!kind) {
      return errorResponse(400, "invalid_kind", "kind must be one of: app, agent, awpack, skill, brick");
    }

    const rawBilling = String(body.billing_mode || "free").trim().toLowerCase();
    const billingMode = VALID_BILLING_MODES.has(rawBilling) ? rawBilling : null;
    if (!billingMode) {
      return errorResponse(400, "invalid_billing_mode", "billing_mode must be one of: free, one_time, monthly, quote");
    }

    let rawPriceCents = 0;
    if (body.price_cents !== undefined && body.price_cents !== null && body.price_cents !== "") {
      rawPriceCents = Math.round(Number(body.price_cents));
    } else if (body.price_usd !== undefined && body.price_usd !== null && body.price_usd !== "") {
      rawPriceCents = Math.round(Number(body.price_usd) * 100);
    } else if (body.price !== undefined && body.price !== null && body.price !== "") {
      rawPriceCents = Math.round(Number(body.price) * 100);
    }
    if (!Number.isFinite(rawPriceCents) || rawPriceCents < 0) {
      return errorResponse(400, "invalid_price", "Price must be a valid non-negative number");
    }

    let priceCents = 0;
    if (billingMode === "free") {
      priceCents = 0;
    } else if (billingMode === "one_time") {
      if (rawPriceCents < 500 || rawPriceCents > 49900) {
        return errorResponse(400, "invalid_price", "One-time Marketplace price must be between $5 and $499");
      }
      priceCents = rawPriceCents;
    } else if (billingMode === "monthly") {
      if (rawPriceCents < 500 || rawPriceCents > 29900) {
        return errorResponse(400, "invalid_price", "Monthly Marketplace price must be between $5/mo and $299/mo");
      }
      priceCents = rawPriceCents;
    } else if (billingMode === "quote") {
      priceCents = Math.min(10000000, rawPriceCents);
    }

    // Honest checkout routing: resolve real AitherShop SKU or route paid listings through Commerce Starter Stripe Connect onboarding.
    let shopSku = "";
    let checkoutUrl = "";
    const reqSku = String(body.shop_sku || "").trim();
    const reqUrl = String(body.checkout_url || "").trim();

    if (reqSku) {
      const resolved = resolveShopSku(reqSku);
      if (resolved) {
        shopSku = resolved.sku_id;
        checkoutUrl = resolved.shop_url;
      } else if (isValidShopSlugSegment(reqSku, 2, 64)) {
        shopSku = reqSku;
        checkoutUrl = `https://shop.aitherium.com/?sku=${encodeURIComponent(reqSku)}`;
      } else {
        return errorResponse(400, "invalid_shop_sku", "Provide a valid AitherShop SKU identifier");
      }
    }

    if (reqUrl) {
      if (!isValidAitherShopUrl(reqUrl)) {
        return errorResponse(400, "invalid_checkout_url", "Checkout URL must point to a verified https://shop.aitherium.com/... listing");
      }
      checkoutUrl = reqUrl;
    }

    if (!checkoutUrl) {
      if (billingMode === "one_time" || billingMode === "monthly") {
        shopSku = shopSku || "commerce_starter_monthly";
        checkoutUrl = "https://shop.aitherium.com/shop/commerce-starter-monthly";
      } else if (billingMode === "quote") {
        shopSku = shopSku || "enterprise-stack-lite";
        checkoutUrl = "https://shop.aitherium.com/configure?sku=enterprise-stack-lite";
      }
    }

    const connectors = Array.isArray(body.connectors)
      ? body.connectors
          .map((c) => String(c || "").trim())
          .filter((c) => /^[a-z0-9_.:/-]{1,64}$/i.test(c))
          .slice(0, 24)
      : [];

    const rawStatus = String(body.status || "active").trim().toLowerCase();
    const status = VALID_LISTING_STATUSES.has(rawStatus) ? rawStatus : "active";
    const creatorSharePct = DEFAULT_CREATOR_SHARE_PCT;

    await ensureCommerceTables(env, run);
    const existing = await one(env, "SELECT * FROM studio_marketplace_listings WHERE slug = ?", slug);
    if (existing && existing.owner_id !== user.id) {
      return errorResponse(409, "slug_taken", `Marketplace slug "${slug}" is already owned by another creator.`);
    }

    const now = nowIso();
    const listingId = existing ? existing.id : newId("mkt");

    if (existing) {
      await run(
        env,
        `UPDATE studio_marketplace_listings
         SET title = ?, summary = ?, kind = ?, price_cents = ?, billing_mode = ?, creator_share_pct = ?,
             shop_sku = ?, checkout_url = ?, connectors_json = ?, status = ?, updated_at = ?
         WHERE id = ?`,
        title,
        summary,
        kind,
        priceCents,
        billingMode,
        creatorSharePct,
        shopSku,
        checkoutUrl,
        JSON.stringify(connectors),
        status,
        now,
        listingId
      );
    } else {
      await run(
        env,
        `INSERT INTO studio_marketplace_listings
         (id, slug, owner_id, owner_login, title, summary, kind, price_cents, billing_mode, creator_share_pct,
          shop_sku, checkout_url, connectors_json, installs, revenue_cents, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
        listingId,
        slug,
        user.id,
        user.login || user.id,
        title,
        summary,
        kind,
        priceCents,
        billingMode,
        creatorSharePct,
        shopSku,
        checkoutUrl,
        JSON.stringify(connectors),
        status,
        now,
        now
      );
    }

    // Record listing_publish funnel event
    await run(
      env,
      `INSERT INTO studio_funnel_events (id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at)
       VALUES (?, ?, ?, 'listing_publish', ?, ?, ?, ?)`,
      newId("fnl"),
      user.id,
      String(user.id).slice(0, 64),
      shopSku,
      slug,
      JSON.stringify({ kind, billing_mode: billingMode, price_cents: priceCents, updated: Boolean(existing) }),
      now
    ).catch(() => {});

    const saved = await one(env, "SELECT * FROM studio_marketplace_listings WHERE id = ?", listingId);
    const revenueSplit = computeRevenueSplit(priceCents, creatorSharePct);
    return json(
      {
        ok: true,
        created: !existing,
        listing: serializeListing(saved, origin),
        revenue_split: revenueSplit,
      },
      existing ? 200 : 201
    );
  }

  if (isMarketplace) {
    return errorResponse(405, "method_not_allowed", "Use GET or POST /api/studio/marketplace");
  }

  // 4. POST /api/studio/marketplace/:slug/install
  if (installMatch) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/studio/marketplace/:slug/install");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;

    let body = {};
    const ct = (req.headers.get("content-type") || "").toLowerCase();
    if (ct) {
      const parsed = await readStudioJson(req, 8192, errorResponse);
      if (parsed.err) return parsed.err;
      body = parsed.body;
    }

    const slug = installMatch[1];
    const user = await getUser();
    const now = nowIso();
    const referrerSlug = String(body.referrer_slug || body.app_slug || "").trim().slice(0, 48);
    const eventType = body.source === "app_referral" ? "app_referral" : "remix_click";

    if (env && env.RL_WRITE) await rateLimit(env.RL_WRITE, `studio_inst:${(user && user.id) || clientIp(req)}`);

    let row = null;
    if (env && env.DB) {
      await ensureCommerceTables(env, run);
      row = await one(env, "SELECT * FROM studio_marketplace_listings WHERE slug = ? AND status = 'active'", slug);
    }

    if (row) {
      await run(
        env,
        "UPDATE studio_marketplace_listings SET installs = installs + 1, updated_at = ? WHERE id = ?",
        now,
        row.id
      );
      const updated = (await one(env, "SELECT * FROM studio_marketplace_listings WHERE id = ?", row.id)) || {
        ...row,
        installs: Number(row.installs || 0) + 1,
        updated_at: now,
      };
      const actorId = (user && user.id) || row.owner_id;
      await run(
        env,
        `INSERT INTO studio_billing_ledger (id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at)
         VALUES (?, ?, 'usage', 0, ?, ?, ?, ?)`,
        newId("ldg"),
        actorId,
        row.shop_sku || "",
        slug,
        referrerSlug ? `Marketplace install via ${referrerSlug}` : "Marketplace install / remix",
        now
      ).catch(() => {});

      await run(
        env,
        `INSERT INTO studio_funnel_events (id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        newId("fnl"),
        (user && user.id) || "",
        String(body.session_key || (user && user.id) || "anon").slice(0, 64),
        eventType,
        row.shop_sku || "",
        slug,
        JSON.stringify({ referrer_slug: referrerSlug || undefined, installs: Number(updated.installs || 0) }),
        now
      ).catch(() => {});

      return json({
        ok: true,
        slug,
        official: false,
        installs: Number(updated.installs || 0),
        listing: serializeListing(updated, origin),
      });
    }

    // Check first-party featured listings
    const feat = FEATURED_MARKETPLACE_LISTINGS.find((f) => f.slug === slug);
    if (feat) {
      if (env && env.DB) {
        if (user && user.id) {
          await run(
            env,
            `INSERT INTO studio_billing_ledger (id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at)
             VALUES (?, ?, 'usage', 0, ?, ?, ?, ?)`,
            newId("ldg"),
            user.id,
            feat.shop_sku,
            slug,
            "Official AitherShop pack install / remix",
            now
          ).catch(() => {});
        }
        await run(
          env,
          `INSERT INTO studio_funnel_events (id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          newId("fnl"),
          (user && user.id) || "",
          String(body.session_key || (user && user.id) || "anon").slice(0, 64),
          eventType,
          feat.shop_sku,
          slug,
          JSON.stringify({ official: true, referrer_slug: referrerSlug || undefined }),
          now
        ).catch(() => {});
      }
      const serialized = serializeListing({ ...feat, installs: (feat.installs || 0) + 1 }, origin);
      return json({
        ok: true,
        slug,
        official: true,
        installs: serialized.installs,
        listing: serialized,
      });
    }

    return errorResponse(404, "not_found", `Marketplace listing "${slug}" not found`);
  }

  // 5. POST /api/studio/funnel — Conversion funnel tracking (signed-in & anonymous visitors, same-origin enforced)
  if (isFunnel) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/studio/funnel");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { body, err } = await readStudioJson(req, 8192, errorResponse);
    if (err) return err;

    const eventType = String(body.event_type || body.event || "").trim().toLowerCase();
    if (!VALID_FUNNEL_EVENTS.has(eventType)) {
      return errorResponse(
        400,
        "invalid_event_type",
        `event_type must be one of: ${[...VALID_FUNNEL_EVENTS].join(", ")}`
      );
    }

    const user = await getUser();
    const skuId = String(body.sku_id || body.sku || "").trim().slice(0, 64);
    const appSlug = String(body.app_slug || body.slug || "").trim().slice(0, 64);
    const sessionKey = String(body.session_key || (user && user.id) || `anon_${clientIp(req)}`).trim().slice(0, 64);
    const rawMeta = body.meta && typeof body.meta === "object" && !Array.isArray(body.meta) ? body.meta : {};
    let metaJson = "{}";
    try {
      const encoded = JSON.stringify(rawMeta);
      metaJson = encoded.length <= 2048 ? encoded : "{}";
    } catch {
      metaJson = "{}";
    }

    if (env && env.RL_WRITE) await rateLimit(env.RL_WRITE, `studio_fnl:${(user && user.id) || clientIp(req)}`);

    const id = newId("fnl");
    const now = nowIso();
    let persisted = false;
    if (env && env.DB) {
      await ensureCommerceTables(env, run);
      await run(
        env,
        `INSERT INTO studio_funnel_events (id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        (user && user.id) || "",
        sessionKey,
        eventType,
        skuId,
        appSlug,
        metaJson,
        now
      );
      persisted = true;
    }

    return json({
      ok: true,
      id,
      event_type: eventType,
      sku_id: skuId,
      app_slug: appSlug,
      persisted,
      created_at: now,
    });
  }

  // 6. GET /api/studio/revenue — Authenticated Builder/Operator Revenue & Conversion Dashboard API
  if (isRevenue) {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET /api/studio/revenue");
    const { user, err: authErr } = await requireUser("Studio Revenue Dashboard");
    if (authErr) return authErr;
    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");

    await ensureCommerceTables(env, run);
    const today = String(nowIso()).slice(0, 10);

    const entRow = await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id);
    const entitlement = normalizeEntitlementState(entRow, today);

    const listingRows = await all(
      env,
      "SELECT * FROM studio_marketplace_listings WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100",
      user.id
    );
    const listings = listingRows.map((r) => serializeListing(r, origin));
    const ownSlugs = listings.map((l) => l.slug).filter(Boolean);

    // Creator GMV & 80/20 payout rollups
    let totalInstalls = 0;
    let gmvCents = 0;
    let creatorPayoutCents = 0;
    let platformFeeCents = 0;
    let projectedGmvCents = 0;
    let projectedCreatorPayoutCents = 0;
    let projectedPlatformFeeCents = 0;

    for (const l of listings) {
      totalInstalls += l.installs;
      gmvCents += l.revenue_cents;
      creatorPayoutCents += l.creator_revenue_cents;
      platformFeeCents += l.platform_revenue_cents;
      const projGross = l.price_cents * l.installs;
      const projSplit = computeRevenueSplit(projGross, l.creator_share_pct);
      projectedGmvCents += projGross;
      projectedCreatorPayoutCents += projSplit.creator_cents;
      projectedPlatformFeeCents += projSplit.platform_cents;
    }

    // Scope funnel events to this builder's own activity + anonymous referrals on their own app slugs.
    let funnelRows;
    if (ownSlugs.length > 0) {
      const placeholders = ownSlugs.map(() => "?").join(",");
      funnelRows = await all(
        env,
        `SELECT id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at
         FROM studio_funnel_events
         WHERE user_id = ? OR app_slug IN (${placeholders})
         ORDER BY created_at DESC LIMIT 500`,
        user.id,
        ...ownSlugs
      );
    } else {
      funnelRows = await all(
        env,
        `SELECT id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at
         FROM studio_funnel_events
         WHERE user_id = ?
         ORDER BY created_at DESC LIMIT 500`,
        user.id
      );
    }

    const counts = {
      paywall_view: 0,
      upgrade_open: 0,
      checkout_click: 0,
      marketplace_view: 0,
      listing_publish: 0,
      remix_click: 0,
      app_referral: 0,
    };
    const skuMap = new Map();
    const appMap = new Map();

    for (const ev of funnelRows) {
      const et = String(ev.event_type || "");
      if (Object.prototype.hasOwnProperty.call(counts, et)) counts[et] += 1;

      const sid = String(ev.sku_id || "").trim();
      if (sid) {
        const cur = skuMap.get(sid) || { sku_id: sid, checkout_clicks: 0, views: 0, total_events: 0 };
        cur.total_events += 1;
        if (et === "checkout_click") cur.checkout_clicks += 1;
        if (et === "paywall_view" || et === "upgrade_open") cur.views += 1;
        skuMap.set(sid, cur);
      }

      const slug = String(ev.app_slug || "").trim();
      if (slug) {
        const cur = appMap.get(slug) || { app_slug: slug, referrals: 0, remixes: 0, checkout_clicks: 0, total_events: 0 };
        cur.total_events += 1;
        if (et === "app_referral") cur.referrals += 1;
        if (et === "remix_click") cur.remixes += 1;
        if (et === "checkout_click") cur.checkout_clicks += 1;
        appMap.set(slug, cur);
      }
    }

    const conversionRates = {
      paywall_to_upgrade_pct: counts.paywall_view > 0 ? round1((counts.upgrade_open / counts.paywall_view) * 100) : 0,
      upgrade_to_checkout_pct: counts.upgrade_open > 0 ? round1((counts.checkout_click / counts.upgrade_open) * 100) : 0,
      paywall_to_checkout_pct: counts.paywall_view > 0 ? round1((counts.checkout_click / counts.paywall_view) * 100) : 0,
      marketplace_to_remix_pct: counts.marketplace_view > 0 ? round1((counts.remix_click / counts.marketplace_view) * 100) : 0,
    };

    const topSkus = [...skuMap.values()]
      .sort((a, b) => b.checkout_clicks - a.checkout_clicks || b.total_events - a.total_events)
      .slice(0, 10)
      .map((s) => {
        const info = resolveShopSku(s.sku_id);
        return {
          ...s,
          name: (info && info.name) || s.sku_id,
          shop_url: (info && info.shop_url) || "",
          price_usd: info ? info.price_usd : null,
        };
      });

    const topReferralApps = [...appMap.values()]
      .sort((a, b) => b.referrals + b.remixes - (a.referrals + a.remixes) || b.total_events - a.total_events)
      .slice(0, 10);

    const ledgerRows = await all(
      env,
      `SELECT id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at
       FROM studio_billing_ledger
       WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 100`,
      user.id
    );

    const ledgerSummary = {
      grants_cents: 0,
      usage_cents: 0,
      credit_packs_cents: 0,
      creator_payouts_cents: 0,
    };
    for (const r of ledgerRows) {
      const amt = Math.round(Number(r.amount_cents || 0));
      if (r.entry_type === "grant") ledgerSummary.grants_cents += amt;
      else if (r.entry_type === "usage") ledgerSummary.usage_cents += amt;
      else if (r.entry_type === "credit_pack") ledgerSummary.credit_packs_cents += amt;
      else if (r.entry_type === "creator_payout") ledgerSummary.creator_payouts_cents += amt;
    }

    return json({
      ok: true,
      entitlement,
      creator_summary: {
        listings_count: listings.length,
        active_listings_count: listings.filter((l) => l.status === "active").length,
        total_installs: totalInstalls,
        creator_share_pct: DEFAULT_CREATOR_SHARE_PCT,
        platform_fee_pct: 100 - DEFAULT_CREATOR_SHARE_PCT,
        gmv_cents: gmvCents,
        creator_payout_cents: creatorPayoutCents,
        platform_fee_cents: platformFeeCents,
        projected_gmv_cents: projectedGmvCents,
        projected_creator_payout_cents: projectedCreatorPayoutCents,
        projected_platform_fee_cents: projectedPlatformFeeCents,
      },
      listings,
      funnel: {
        counts,
        total_events: funnelRows.length,
        conversion_rates: conversionRates,
        top_skus: topSkus,
        top_referral_apps: topReferralApps,
        recent_events: funnelRows.slice(0, 25).map((e) => ({
          id: e.id,
          event_type: e.event_type,
          sku_id: e.sku_id,
          app_slug: e.app_slug,
          meta: safeJsonParse(e.meta_json, {}),
          created_at: e.created_at,
        })),
      },
      ledger: {
        summary: ledgerSummary,
        entries: ledgerRows,
      },
    });
  }

  // 7. POST /api/studio/webhooks/aithershop — Fail-closed HMAC-SHA256 fulfillment webhook (server-to-server, no same-origin check)
  if (isWebhook) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/studio/webhooks/aithershop");
    const secret = String((env && env.AITHERSHOP_WEBHOOK_SECRET) || "").trim();
    if (!secret) {
      return errorResponse(503, "webhook_unconfigured", "AitherShop fulfillment webhook secret is not configured");
    }

    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).length > 64 * 1024) {
      return errorResponse(413, "too_large", "Webhook payload too large");
    }

    const tsHeader = req.headers.get("x-aithershop-timestamp");
    if (tsHeader !== null && tsHeader !== "") {
      const ts = Number(String(tsHeader).trim());
      const nowSec = Math.floor(Date.now() / 1000);
      if (!Number.isFinite(ts) || Math.floor(ts) !== ts || Math.abs(nowSec - ts) > 300) {
        return errorResponse(401, "replay_expired", "AitherShop webhook timestamp expired (>300s skew)");
      }
    }

    const sigHeader = req.headers.get("x-aithershop-signature") || "";
    const sigOk = await verifyAitherShopWebhookSignature(secret, rawBody, sigHeader);
    if (!sigOk) {
      return errorResponse(401, "invalid_signature", "Invalid AitherShop webhook HMAC-SHA256 signature");
    }

    let body;
    try {
      body = JSON.parse(rawBody || "{}");
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return errorResponse(400, "bad_json", "Webhook body must be a JSON object");
      }
    } catch {
      return errorResponse(400, "bad_json", "Invalid webhook JSON body");
    }

    if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Studio DB unavailable");

    const eventId = String(body.event_id || "").trim().slice(0, 128);
    if (!eventId) return errorResponse(400, "invalid_event_id", "event_id is required");

    const eventType = String(body.event_type || "").trim().toLowerCase();
    if (!VALID_WEBHOOK_EVENTS.has(eventType)) {
      return errorResponse(
        400,
        "invalid_event_type",
        `event_type must be one of: ${[...VALID_WEBHOOK_EVENTS].join(", ")}`
      );
    }

    const targetUserId = String(body.user_id || "").trim().slice(0, 128);
    if (!targetUserId) return errorResponse(400, "invalid_user_id", "user_id is required");

    const rawSkuId = String(body.sku_id || "").trim().slice(0, 64);
    const resolvedSku = rawSkuId ? resolveShopSku(rawSkuId) : null;
    const skuId = (resolvedSku && resolvedSku.sku_id) || rawSkuId;
    const planObj =
      STUDIO_PLANS.find((pl) => pl.sku_id === skuId || pl.id === rawSkuId || pl.shop_slug === rawSkuId) || null;

    const explicitCredits =
      body.credits_cents !== undefined && body.credits_cents !== null && body.credits_cents !== ""
        ? Math.round(Number(body.credits_cents))
        : 0;
    if (!Number.isFinite(explicitCredits) || explicitCredits < 0 || explicitCredits > 100000000) {
      return errorResponse(400, "invalid_credits", "credits_cents must be a valid non-negative integer");
    }

    const extraEntitlements = Array.isArray(body.entitlements)
      ? body.entitlements.map((e) => String(e || "").trim().slice(0, 64)).filter(Boolean).slice(0, 32)
      : [];

    await ensureCommerceTables(env, run);

    // Idempotency guard via studio_webhook_events
    const existingEvent = await one(
      env,
      "SELECT event_id, event_type, user_id, sku_id, amount_cents, processed_at FROM studio_webhook_events WHERE event_id = ?",
      eventId
    );
    if (existingEvent) {
      const curRow = await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", targetUserId);
      const today = String(nowIso()).slice(0, 10);
      return json({
        ok: true,
        duplicate: true,
        idempotent: true,
        event_id: eventId,
        event_type: existingEvent.event_type,
        user_id: targetUserId,
        sku_id: existingEvent.sku_id,
        processed_at: existingEvent.processed_at,
        entitlement: normalizeEntitlementState(curRow, today),
      });
    }

    const now = nowIso();
    const today = String(now).slice(0, 10);
    const curRow = await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", targetUserId);
    const state = normalizeEntitlementState(curRow, today);

    let nextPlan = state.plan;
    let nextCredits = state.credits_cents;
    let nextEntSet = new Set(state.entitlements);
    let addedCredits = 0;
    let ledgerAmount = 0;
    const pendingLedgerEntries = [];

    if (eventType === "charge.refunded") {
      const refundCredits =
        explicitCredits > 0
          ? explicitCredits
          : Number.isFinite(Number(body.amount_cents)) && Number(body.amount_cents) > 0
            ? Math.round(Number(body.amount_cents))
            : CREDIT_PACK_CENTS_MAP[skuId.toLowerCase()] ||
              CREDIT_PACK_CENTS_MAP[rawSkuId.toLowerCase()] ||
              (planObj && (planObj.credits_cents || planObj.price_cents)) ||
              0;
      const isCreditSku = Boolean(
        CREDIT_PACK_CENTS_MAP[skuId.toLowerCase()] ||
          CREDIT_PACK_CENTS_MAP[rawSkuId.toLowerCase()] ||
          explicitCredits > 0 ||
          (planObj && planObj.credits_cents)
      );
      const isSubSku = Boolean(
        (planObj && (UNLIMITED_PLANS.has(planObj.plan) || UNLIMITED_PLANS.has(planObj.sku_id))) ||
          (skuId && UNLIMITED_PLANS.has(skuId.toLowerCase()))
      );
      let clawedBack = 0;
      if (isCreditSku && refundCredits > 0) {
        clawedBack = Math.min(state.credits_cents, refundCredits);
        nextCredits = Math.max(0, state.credits_cents - clawedBack);
        if (nextCredits === 0 && nextPlan === "credits") nextPlan = "free";
      }
      if (isSubSku) {
        nextPlan = "free";
        for (const tok of [...nextEntSet]) {
          const lc = tok.toLowerCase();
          if (UNLIMITED_PLANS.has(lc) || PRO_ENTITLEMENT_TOKENS.has(lc) || (skuId && lc === skuId.toLowerCase())) {
            nextEntSet.delete(tok);
          }
        }
      }
      const reversalAmount = clawedBack > 0 ? -clawedBack : refundCredits > 0 ? -refundCredits : 0;
      ledgerAmount = reversalAmount;
      pendingLedgerEntries.push({
        entry_type: "refund",
        amount_cents: reversalAmount,
        sku_id: skuId || "refund",
        note: `AitherShop charge.refunded (${skuId || state.plan}) [${eventId}]`,
      });
    } else if (eventType === "subscription.canceled") {
      // Downgrade active subscription back to free while preserving paid credits_cents and lifetime add-ons.
      nextPlan = "free";
      for (const tok of [...nextEntSet]) {
        const lc = tok.toLowerCase();
        if (UNLIMITED_PLANS.has(lc) || PRO_ENTITLEMENT_TOKENS.has(lc) || (skuId && lc === skuId.toLowerCase())) {
          nextEntSet.delete(tok);
        }
      }
      pendingLedgerEntries.push({
        entry_type: "grant",
        amount_cents: 0,
        sku_id: skuId,
        note: `AitherShop subscription.canceled (${skuId || state.plan}) [${eventId}]`,
      });
    } else {
      const packCredits =
        explicitCredits > 0
          ? explicitCredits
          : CREDIT_PACK_CENTS_MAP[skuId.toLowerCase()] ||
            CREDIT_PACK_CENTS_MAP[rawSkuId.toLowerCase()] ||
            (planObj && planObj.credits_cents) ||
            0;

      const isCreditEvent = eventType === "credits.granted" || packCredits > 0;
      const isSubscriptionSku =
        Boolean(
          (planObj && (UNLIMITED_PLANS.has(planObj.plan) || UNLIMITED_PLANS.has(planObj.sku_id))) ||
            (skuId && UNLIMITED_PLANS.has(skuId.toLowerCase()))
        );

      if (isCreditEvent && packCredits > 0) {
        addedCredits = packCredits;
        nextCredits = state.credits_cents + addedCredits;
        if (nextPlan === "free") nextPlan = "credits";
        ledgerAmount += addedCredits;
        pendingLedgerEntries.push({
          entry_type: "credit_pack",
          amount_cents: addedCredits,
          sku_id: skuId || "credits_pack",
          note: `AitherShop credit pack (${skuId || "credits"}) [${eventId}]`,
        });
      }

      if (isSubscriptionSku) {
        nextPlan = (planObj && planObj.sku_id) || skuId;
        if (planObj && Array.isArray(planObj.entitlements)) {
          for (const e of planObj.entitlements) nextEntSet.add(e);
        }
        if (skuId) nextEntSet.add(skuId);
        for (const e of extraEntitlements) nextEntSet.add(e);
        const subAmount = (planObj && planObj.price_cents) || (resolvedSku && resolvedSku.price_cents) || 0;
        ledgerAmount += subAmount;
        pendingLedgerEntries.push({
          entry_type: "grant",
          amount_cents: subAmount,
          sku_id: skuId,
          note: `AitherShop ${eventType} (${skuId}) [${eventId}]`,
        });
      } else if (!isCreditEvent || extraEntitlements.length > 0) {
        if (planObj && Array.isArray(planObj.entitlements)) {
          for (const e of planObj.entitlements) nextEntSet.add(e);
        }
        if (skuId) nextEntSet.add(skuId);
        for (const e of extraEntitlements) nextEntSet.add(e);
        if (!isCreditEvent) {
          const grantAmount = (planObj && planObj.price_cents) || (resolvedSku && resolvedSku.price_cents) || 0;
          ledgerAmount += grantAmount;
          pendingLedgerEntries.push({
            entry_type: "grant",
            amount_cents: grantAmount,
            sku_id: skuId,
            note: `AitherShop ${eventType} (${skuId || "entitlement"}) [${eventId}]`,
          });
        }
      }
    }

    // Claim event_id atomically BEFORE mutating entitlements/ledger so concurrent retries cannot double-credit.
    try {
      await run(
        env,
        `INSERT INTO studio_webhook_events (event_id, event_type, user_id, sku_id, amount_cents, processed_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        eventId,
        eventType,
        targetUserId,
        skuId,
        ledgerAmount,
        now
      );
    } catch (err) {
      if (/unique|constraint|primary key/i.test(String((err && err.message) || err || ""))) {
        const latestRow = await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", targetUserId);
        return json({
          ok: true,
          duplicate: true,
          idempotent: true,
          event_id: eventId,
          event_type: eventType,
          user_id: targetUserId,
          sku_id: skuId,
          entitlement: normalizeEntitlementState(latestRow, today),
        });
      }
      throw err;
    }

    const nextEntList = [...nextEntSet];
    await run(
      env,
      `INSERT INTO studio_entitlements (user_id, plan, credits_cents, daily_builds_used, daily_builds_date, entitlements_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         plan = excluded.plan,
         credits_cents = excluded.credits_cents,
         entitlements_json = excluded.entitlements_json,
         updated_at = excluded.updated_at`,
      targetUserId,
      nextPlan,
      nextCredits,
      state.daily_builds_used,
      today,
      JSON.stringify(nextEntList),
      now
    );

    for (const le of pendingLedgerEntries) {
      await run(
        env,
        `INSERT INTO studio_billing_ledger (id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at)
         VALUES (?, ?, ?, ?, ?, '', ?, ?)`,
        newId("ldg"),
        targetUserId,
        le.entry_type,
        le.amount_cents,
        le.sku_id,
        le.note,
        now
      );
    }

    // 80/20 Creator Marketplace payout attribution on checkout.completed with listing_slug
    let creatorPayout = null;
    const rawListingSlug = String(body.listing_slug || "").trim().toLowerCase().slice(0, 64);
    if (eventType === "checkout.completed" && rawListingSlug) {
      const listing = await one(env, "SELECT * FROM studio_marketplace_listings WHERE slug = ?", rawListingSlug).catch(() => null);
      if (listing && listing.owner_id && listing.owner_id !== "platform") {
        const grossCents =
          Number.isFinite(Number(body.amount_cents)) && Number(body.amount_cents) > 0
            ? Math.round(Number(body.amount_cents))
            : Number(listing.price_cents || 0) || Math.max(0, ledgerAmount);
        if (grossCents > 0) {
          const split = computeRevenueSplit(grossCents, listing.creator_share_pct || DEFAULT_CREATOR_SHARE_PCT);
          await run(
            env,
            "UPDATE studio_marketplace_listings SET installs = installs + 1, revenue_cents = revenue_cents + ?, updated_at = ? WHERE slug = ?",
            grossCents,
            now,
            rawListingSlug
          );
          await run(
            env,
            `INSERT INTO studio_billing_ledger (id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at)
             VALUES (?, ?, 'creator_payout', ?, ?, ?, ?, ?)`,
            newId("ldg"),
            listing.owner_id,
            split.creator_cents,
            skuId || listing.shop_sku || "marketplace",
            rawListingSlug,
            `80/20 creator payout for ${rawListingSlug} (gross ${grossCents}¢, platform ${split.platform_cents}¢) [${eventId}]`,
            now
          );
          creatorPayout = {
            listing_slug: rawListingSlug,
            creator_id: listing.owner_id,
            gross_cents: grossCents,
            creator_cents: split.creator_cents,
            platform_cents: split.platform_cents,
          };
        }
      }
    }

    const updatedRow = (await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", targetUserId)) || {
      user_id: targetUserId,
      plan: nextPlan,
      credits_cents: nextCredits,
      daily_builds_used: state.daily_builds_used,
      daily_builds_date: today,
      entitlements_json: JSON.stringify(nextEntList),
      updated_at: now,
    };

    return json({
      ok: true,
      duplicate: false,
      event_id: eventId,
      event_type: eventType,
      user_id: targetUserId,
      sku_id: skuId,
      added_credits_cents: addedCredits,
      ...(creatorPayout ? { creator_payout: creatorPayout } : {}),
      entitlement: normalizeEntitlementState(updatedRow, today),
    });
  }

  // 8. POST /api/studio/entitlements/refresh — Live post-checkout entitlement sync from API_ORIGIN
  if (isRefresh) {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST /api/studio/entitlements/refresh");
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
    const { user, err: authErr } = await requireUser("Studio Entitlement Refresh");
    if (authErr) return authErr;

    if (env && env.RL_WRITE) await rateLimit(env.RL_WRITE, `studio_sync:${user.id}`);

    const now = nowIso();
    const today = String(now).slice(0, 10);
    let curRow = null;
    if (env && env.DB) {
      await ensureCommerceTables(env, run);
      curRow = await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id);
    }
    const localState = normalizeEntitlementState(curRow, today);

    const apiOrigin = String((env && (env.API_ORIGIN || env.AITHER_API_ORIGIN)) || "https://aitherium.com").replace(/\/+$/, "");
    const upHeaders = new Headers({
      accept: "application/json",
      "user-agent": "openaw-studio/2.0",
      "x-openaw-user": String(user.id || ""),
      "x-openaw-login": String(user.login || ""),
      "x-aither-source": "openaw-studio",
    });
    const authHdr = req.headers.get("authorization");
    if (authHdr) upHeaders.set("authorization", authHdr);

    try {
      const up = await fetchViaVpcOrPublic(
        env,
        "AITHER_VEIL",
        apiOrigin,
        "/api/me/entitlements",
        {
          method: "GET",
          headers: upHeaders,
          redirect: "manual",
          signal: AbortSignal.timeout(8e3),
        },
        fetchImpl
      );
      const data = await up.json().catch(() => null);
      if (up.ok && data && data.ok === true) {
        const syncedPlan = String(data.plan || localState.plan || "free").trim().toLowerCase() || "free";
        const syncedCredits =
          data.credits_cents !== undefined && data.credits_cents !== null && Number.isFinite(Number(data.credits_cents))
            ? Math.max(0, Math.round(Number(data.credits_cents)))
            : localState.credits_cents;
        const syncedEnts = Array.isArray(data.entitlements)
          ? [...new Set(data.entitlements.map((e) => String(e || "").trim().slice(0, 64)).filter(Boolean))]
          : localState.entitlements;

        let freshRow = {
          user_id: user.id,
          plan: syncedPlan,
          credits_cents: syncedCredits,
          daily_builds_used: localState.daily_builds_used,
          daily_builds_date: today,
          entitlements_json: JSON.stringify(syncedEnts),
          updated_at: now,
        };
        if (env && env.DB) {
          await run(
            env,
            `INSERT INTO studio_entitlements (user_id, plan, credits_cents, daily_builds_used, daily_builds_date, entitlements_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET
               plan = excluded.plan,
               credits_cents = excluded.credits_cents,
               entitlements_json = excluded.entitlements_json,
               updated_at = excluded.updated_at`,
            user.id,
            syncedPlan,
            syncedCredits,
            localState.daily_builds_used,
            today,
            JSON.stringify(syncedEnts),
            now
          );
          freshRow = (await one(env, "SELECT * FROM studio_entitlements WHERE user_id = ?", user.id)) || freshRow;
        }
        return json({
          ok: true,
          synced: true,
          entitlement: normalizeEntitlementState(freshRow, today),
          note: "Live entitlements synced from AitherShop.",
        });
      }
      return json({
        ok: true,
        synced: false,
        entitlement: localState,
        note: `Using cached Studio entitlements (AitherShop sync returned HTTP ${up.status}).`,
      });
    } catch {
      return json({
        ok: true,
        synced: false,
        entitlement: localState,
        note: "Using cached Studio entitlements (AitherShop sync endpoint currently unreachable).",
      });
    }
  }

  return null;
}
