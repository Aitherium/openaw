/* openAW Studio Commerce & Monetization Frontend Module
 * Exposes window.__openawStudioCommerce (IIFE, strict CSP safe — zero inline handlers/styles).
 * Grounded 100% in canonical AitherShop SKUs (public/data/shop-catalog.json).
 */
(function () {
  "use strict";

  var SHOP_ORIGIN = "https://shop.aitherium.com/shop/";
  var SELF_HOST_CMD = "pip install awdk && adk onboard --quick";
  var CACHE_TTL_MS = 45000;
  var PRO_BUILD_CREDIT_COST_CENTS = 10;

  // Canonical verified AitherShop SKUs (exact IDs & URLs from public/data/shop-catalog.json & MASTER-CATALOG.md)
  var CANONICAL_SKUS = {
    aither_pass_monthly: {
      id: "aither_pass_monthly",
      name: "Aither Pass",
      badge: "Best Value",
      featured: true,
      price_usd: 20,
      cadence: "/mo",
      interval: "month",
      shop_url: "https://shop.aitherium.com/shop/aither-pass",
      summary: "Unlock AitherZeal 35B v3 & Pro builds, higher daily Studio quota, plus your pick of 3 Aitherium apps (Hearth, Deep Research, Saga). Cancel anytime.",
      perks: [
        "AitherZeal 35B v3 & Pro builds, Private Apps & 100 Cloud Projects",
        "Fair-use runtime AI/MCP + pick 3 Aitherium apps",
        "Priority edge inference & zero lock-in exports",
      ],
      cta: "Get Aither Pass · $20/mo ↗",
    },
    aither_fusion_pro_monthly: {
      id: "aither_fusion_pro_monthly",
      name: "Aither Pass & Copilot Fusion Pro",
      badge: "+$9 Fusion Pro",
      featured: true,
      price_usd: 29,
      cadence: "/mo",
      interval: "month",
      shop_url: "https://shop.aitherium.com/shop/aither-fusion-pro",
      summary: "Everything in Aither Pass plus multi-tier Copilot Fusion builds, high-limit runtime AI/MCP calls, and MCTS checkpoint verification.",
      perks: [
        "Multi-tier Fusion builds & AitherZeal 35B v3 priority",
        "Fair-use unlimited runtime AI & MCP tool calls",
        "Includes Aither Pass picks (Hearth, Research, Saga)",
      ],
      cta: "Upgrade to Fusion Pro · $29/mo ↗",
    },
    credits_10: {
      id: "credits_10",
      name: "Hosted Credits — $10",
      price_usd: 10,
      cadence: "one-time",
      interval: "one_time",
      shop_url: "https://shop.aitherium.com/shop/credits-10",
      summary: "$10 pay-as-you-go hosted GPU & Pro build credits. No subscription, never expire.",
      cta: "Buy $10 Credits ↗",
    },
    credits_25: {
      id: "credits_25",
      name: "Hosted Credits — $25",
      price_usd: 25,
      cadence: "one-time",
      interval: "one_time",
      shop_url: "https://shop.aitherium.com/shop/credits-25",
      summary: "$25 pay-as-you-go hosted GPU & Pro build credits for Studio, Iris, and Media Forge.",
      cta: "Buy $25 Credits ↗",
    },
    credits_50: {
      id: "credits_50",
      name: "Hosted Credits — $50",
      price_usd: 50,
      cadence: "one-time",
      interval: "one_time",
      shop_url: "https://shop.aitherium.com/shop/credits-50",
      summary: "$50 pay-as-you-go hosted GPU & Pro build credits for heavy builders & rendering.",
      cta: "Buy $50 Credits ↗",
    },
    commerce_starter_monthly: {
      id: "commerce_starter_monthly",
      name: "Commerce Starter",
      badge: "Sell Apps",
      price_usd: 39,
      cadence: "/mo",
      interval: "month",
      shop_url: "https://shop.aitherium.com/shop/commerce-starter-monthly",
      summary: "Sell your openAW apps, agents & awpacks with Stripe payments, up to 500 products, order management, and 80% creator revenue share.",
      perks: [
        "Stripe checkout & order management (500 SKUs)",
        "80% Creator / 20% Platform payout split",
        "Automated entitlement & license provisioning",
      ],
      cta: "Start Selling · $39/mo ↗",
    },
    deepresearch_lifetime: {
      id: "deepresearch_lifetime",
      name: "Deep Research Studio",
      badge: "Lifetime",
      price_usd: 39,
      cadence: "one-time",
      interval: "one_time",
      shop_url: "https://shop.aitherium.com/shop/deepresearch-lifetime",
      summary: "Multi-page web research on your own computer with full citations and Markdown/PDF/DOCX export. One payment, yours forever.",
      fair_use_note: "Local BYOK forever + 50/day fair-use cloud sweep cap (unlimited cloud sweeps: Deep Research Pro $29/mo).",
      perks: [
        "One-time $39 license — zero recurring fee",
        "Cited Markdown, PDF & DOCX research reports",
        "Local dr_* awpack works offline or with BYOK",
      ],
      cta: "Own Lifetime · $39 ↗",
    },
    deepresearch_monthly: {
      id: "deepresearch_monthly",
      name: "Deep Research Pro",
      badge: "Cloud Research",
      price_usd: 29,
      cadence: "/mo",
      interval: "month",
      shop_url: "https://shop.aitherium.com/?sku=deepresearch_monthly",
      summary: "High-volume cloud Deep Research sweeps, multi-source synthesis, knowledge graphs, and cited Markdown/PDF/DOCX reports.",
      perks: [
        "High-volume cloud Deep Research sweeps",
        "Multi-source citations & synthesis reports",
        "Pairs cleanly with local dr_* awpack",
      ],
      cta: "Get Deep Research Pro · $29/mo ↗",
    },
    aither_company_subworld_monthly: {
      id: "aither_company_subworld_monthly",
      name: "Company Sub-World & SMB Suite",
      badge: "Team / SMB",
      price_usd: 199,
      cadence: "/mo",
      interval: "month",
      shop_url: "https://shop.aitherium.com/shop/company-subworld-smb",
      summary: "Dedicated Team/SMB Sub-World with OIDC/SSO, shared agent workspaces, team MCP/AI pool, and private internal app publishing.",
      perks: [
        "Bridges solo PLG ($20–$39/mo) & Enterprise ($299+/mo)",
        "Company Sub-World, SSO/OIDC & shared awpermit grants",
        "Private team apps, agents & SMB ops toolpacks",
      ],
      cta: "Launch Company Sub-World · $199/mo ↗",
    },
    "enterprise-stack-lite": {
      id: "enterprise-stack-lite",
      name: "Enterprise Self-Host",
      badge: "Sovereign",
      price_usd: 299,
      cadence: "+/mo · Quote",
      interval: "quote",
      shop_url: "https://shop.aitherium.com/configure?sku=enterprise-stack-lite",
      summary: "Licensed AitherOS sovereign appliance (ISO/VHDX), private container registry, per-node Ed25519 license, and dedicated team mesh.",
      perks: [
        "Air-gapped / sovereign hardware deployment",
        "Per-node Ed25519 signed appliance licenses",
        "CPU Lite ($299/mo) to GPU Pro & Full Fleet",
      ],
      cta: "Request Quote on AitherShop ↗",
    },
    "aithershell-free": {
      id: "aithershell-free",
      name: "AitherShell — Free",
      price_usd: 0,
      cadence: "free",
      interval: "free",
      shop_url: "https://shop.aitherium.com/shop/aithershell-free",
      summary: "Your personal AI agent running on your own hardware with Ollama or vLLM. No account needed.",
      cta: "View Free Local Stack ↗",
    },
    iris_pro_monthly: {
      id: "iris_pro_monthly",
      name: "Iris Pro",
      price_usd: 19,
      cadence: "/mo",
      interval: "month",
      shop_url: "https://shop.aitherium.com/shop/iris-pro-monthly",
      summary: "Creator Pro tier for Eusyra Studio & Iris visual generation pipelines.",
      cta: "Unlock Iris Pro · $19/mo ↗",
    },
    world_studio_pro_monthly: {
      id: "world_studio_pro_monthly",
      name: "World Studio Pro",
      price_usd: 210,
      cadence: "/mo",
      interval: "month",
      shop_url: "https://shop.aitherium.com/shop/world-studio-pro",
      summary: "BYO-Key API studio tier for heavy 3D world capture, look-dev, and production pipelines.",
      cta: "Unlock World Studio Pro ↗",
    },
  };

  var CREDIT_SKU_IDS = ["credits_10", "credits_25", "credits_50"];

  var SKU_DATALIST_OPTIONS = [
    "commerce_starter_monthly",
    "aither_pass_monthly",
    "aither_fusion_pro_monthly",
    "aither_company_subworld_monthly",
    "deepresearch_monthly",
    "deepresearch_lifetime",
    "iris_pro_monthly",
    "credits_10",
    "credits_25",
    "credits_50",
    "enterprise-stack-lite",
    "aithershell-free",
  ];

  var LISTING_KINDS = [
    { id: "app", label: "App" },
    { id: "agent", label: "awdk Agent" },
    { id: "awpack", label: "awpack Toolpack" },
    { id: "skill", label: "Skill" },
    { id: "brick", label: "aw* Brick" },
  ];

  var BILLING_MODES = [
    { id: "free", label: "Free", sub: "$0 · Open Remix" },
    { id: "one_time", label: "One-Time License", sub: "$5 – $499" },
    { id: "monthly", label: "Monthly Sub", sub: "$5 – $299/mo" },
    { id: "quote", label: "Enterprise Quote", sub: "Custom contract" },
  ];

  var S = {
    initialized: false,
    plansLoadedAt: 0,
    plansInFlight: null,
    plans: null,
    connectorSkuMap: {},
    entitlement: {
      signedIn: false,
      plan: "free",
      planLabel: "Free Edge",
      isPro: false,
      dailyBuildsUsed: 0,
      dailyBuildsLimit: 10,
      dailyBuildsRemaining: 10,
      creditsCents: 0,
      entitlements: [],
    },
    marketplaceLoadedAt: 0,
    marketplaceInFlight: null,
    marketplace: [],
    marketplaceQuery: "",
    marketplaceKind: "all",
    marketplaceBilling: "all",
    marketplaceViewTracked: false,
    revenueLoadedAt: 0,
    revenueInFlight: null,
    revenue: null,
    revenueAuthRequired: false,
    syncingEntitlements: false,
    modalOpen: false,
    modalCtx: null,
    selectedCreditSku: "credits_25",
    domBound: false,
    hooks: {},
    form: {
      seededSlug: "",
      slug: "",
      title: "",
      summary: "",
      kind: "app",
      billing_mode: "monthly",
      price_usd: 29,
      buyers_est: 100,
      shop_sku: "",
      publishing: false,
      error: "",
      lastPublished: null,
    },
  };

  function defaultEsc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function getCanonicalSku(id) {
    var k = String(id || "").trim();
    return k && Object.prototype.hasOwnProperty.call(CANONICAL_SKUS, k) ? CANONICAL_SKUS[k] : null;
  }

  function getConnectorSku(id) {
    var k = String(id || "").trim();
    return k && S.connectorSkuMap && Object.prototype.hasOwnProperty.call(S.connectorSkuMap, k)
      ? S.connectorSkuMap[k]
      : null;
  }

  function isValidShopUrl(url) {
    var u = String(url || "").trim();
    if (u.indexOf(SHOP_ORIGIN) !== 0) return false;
    var rawPath = u.slice(SHOP_ORIGIN.length).split(/[?#]/)[0];
    if (!rawPath || rawPath.indexOf("..") >= 0 || rawPath.indexOf("\\") >= 0 || /%2e|%2f|%5c/i.test(rawPath)) return false;
    try {
      var parsed = new URL(u);
      if (parsed.origin !== "https://aitherium.com") return false;
      if (parsed.pathname.indexOf("/shop/") !== 0) return false;
      var segs = parsed.pathname.split("/").filter(Boolean);
      if (segs.length < 2 || segs[0] !== "shop") return false;
      for (var i = 1; i < segs.length; i++) {
        if (segs[i] === "." || segs[i] === "..") return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function safeShopUrl(url, fallbackSku) {
    var u = String(url || "").trim();
    if (isValidShopUrl(u)) return u;
    var fb = getCanonicalSku(fallbackSku);
    if (fb) return fb.shop_url;
    return CANONICAL_SKUS.aither_pass_monthly.shop_url;
  }

  function formatUsd(cents, opts) {
    var n = Number(cents || 0) / 100;
    if (!isFinite(n)) n = 0;
    var showDecimals = opts && opts.alwaysDecimals ? true : Math.abs(n - Math.round(n)) > 0.001;
    try {
      return "$" + n.toLocaleString(undefined, {
        minimumFractionDigits: showDecimals ? 2 : 0,
        maximumFractionDigits: 2,
      });
    } catch (_) {
      return "$" + (showDecimals ? n.toFixed(2) : String(Math.round(n)));
    }
  }

  function formatUsdNumber(usd) {
    var n = Number(usd || 0);
    if (!isFinite(n)) n = 0;
    var showDecimals = Math.abs(n - Math.round(n)) > 0.001;
    try {
      return "$" + n.toLocaleString(undefined, {
        minimumFractionDigits: showDecimals ? 2 : 0,
        maximumFractionDigits: 2,
      });
    } catch (_) {
      return "$" + (showDecimals ? n.toFixed(2) : String(Math.round(n)));
    }
  }

  function formatRelativeTime(ts) {
    if (!ts) return "";
    var ms = typeof ts === "number" ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(String(ts));
    if (!isFinite(ms)) return String(ts).slice(0, 16);
    var diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diff < 60) return "just now";
    if (diff < 3600) return Math.floor(diff / 60) + "m ago";
    if (diff < 86400) return Math.floor(diff / 3600) + "h ago";
    return Math.floor(diff / 86400) + "d ago";
  }

  function toast(msg) {
    if (S.hooks && typeof S.hooks.toast === "function") {
      try {
        S.hooks.toast(String(msg || ""));
        return;
      } catch (_) {}
    }
    var el = document.getElementById("toast");
    if (el) {
      el.textContent = String(msg || "");
      el.classList.add("show");
      clearTimeout(el.__scTimer);
      el.__scTimer = setTimeout(function () {
        el.classList.remove("show");
      }, 2800);
    }
  }

  function isTypingInsideMonetize() {
    var active = document.activeElement;
    if (!active) return false;
    if (!/INPUT|TEXTAREA|SELECT/.test(active.tagName || "")) return false;
    return !!(active.closest && active.closest(".sc-monetize"));
  }

  function safeRerender() {
    updatePlanBadgesInDom();
    if (S.modalOpen) return;
    if (isTypingInsideMonetize()) {
      refreshMonetizeDynamicRegions();
      return;
    }
    if (S.hooks && typeof S.hooks.rerender === "function") {
      try {
        S.hooks.rerender();
      } catch (_) {}
    }
  }

  function copyText(text, okMsg) {
    var val = String(text || "");
    if (!val) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(val).then(
        function () { toast(okMsg || "Copied to clipboard"); },
        function () { fallbackCopy(val, okMsg); }
      );
    } else {
      fallbackCopy(val, okMsg);
    }
  }

  function fallbackCopy(val, okMsg) {
    try {
      var ta = document.createElement("textarea");
      ta.value = val;
      ta.setAttribute("readonly", "");
      ta.className = "sr-only";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      toast(okMsg || "Copied to clipboard");
    } catch (_) {
      toast("Copy failed — select and copy manually");
    }
  }

  // ===== API Normalizers (tolerant of backend shape variations) =====

  function normalizeEntitlement(data) {
    var raw = (data && (data.entitlement || data.account || data.status || data.user_entitlement)) || {};
    var userObj = data && data.user && typeof data.user === "object" ? data.user : null;
    var signedIn = Boolean(
      (data && (data.authenticated === true || data.signed_in === true)) ||
      (userObj && (userObj.id || userObj.login)) ||
      (raw && raw.user_id) ||
      (S.hooks && typeof S.hooks.isSignedIn === "function" && S.hooks.isSignedIn())
    );
    var plan = String(raw.plan || (data && data.plan) || "free").toLowerCase();
    var entitlements = Array.isArray(raw.entitlements)
      ? raw.entitlements
      : Array.isArray(data && data.entitlements)
      ? data.entitlements
      : [];
    var creditsCents = Number(
      raw.credits_cents != null
        ? raw.credits_cents
        : data && data.credits_cents != null
        ? data.credits_cents
        : 0
    );
    if (!isFinite(creditsCents) || creditsCents < 0) creditsCents = 0;

    var limit =
      raw.has_unlimited_plan === true
        ? 0
        : Number(
            raw.daily_builds_limit != null
              ? raw.daily_builds_limit
              : raw.daily_limit != null
              ? raw.daily_limit
              : data && data.free_daily_limit != null
              ? data.free_daily_limit
              : data && data.daily_builds_limit != null
              ? data.daily_builds_limit
              : 10
          );
    if (!isFinite(limit) || limit < 0) limit = 10;

    var used = Number(
      raw.daily_builds_used != null
        ? raw.daily_builds_used
        : data && data.daily_builds_used != null
        ? data.daily_builds_used
        : 0
    );
    if (!isFinite(used) || used < 0) used = 0;

    var remaining =
      raw.remaining_daily_builds != null
        ? Number(raw.remaining_daily_builds)
        : raw.daily_builds_remaining != null
        ? Number(raw.daily_builds_remaining)
        : data && data.daily_builds_remaining != null
        ? Number(data.daily_builds_remaining)
        : Math.max(0, (limit || 10) - used);
    if (!isFinite(remaining) || remaining < 0) remaining = 0;

    var hasProCredits = creditsCents >= PRO_BUILD_CREDIT_COST_CENTS;
    var isPro = Boolean(
      raw.has_unlimited_plan ||
      raw.is_pro ||
      (raw.has_pro && !hasProCredits && creditsCents === 0) ||
      plan === "aither-pass" ||
      plan === "aither_pass" ||
      plan === "aither_pass_monthly" ||
      plan === "aither_fusion_pro_monthly" ||
      plan === "aither-fusion-pro" ||
      plan === "fusion_pro" ||
      plan === "aither_company_subworld_monthly" ||
      plan === "company_subworld" ||
      plan === "pro" ||
      plan === "enterprise" ||
      plan === "enterprise-stack-lite" ||
      plan === "commerce_starter_monthly" ||
      entitlements.indexOf("aither_pass_monthly") >= 0 ||
      entitlements.indexOf("aither-pass") >= 0 ||
      entitlements.indexOf("aither_fusion_pro_monthly") >= 0 ||
      entitlements.indexOf("aither_company_subworld_monthly") >= 0 ||
      entitlements.indexOf("commerce_starter_monthly") >= 0 ||
      entitlements.indexOf("enterprise-stack-lite") >= 0 ||
      entitlements.indexOf("enterprise") >= 0 ||
      entitlements.indexOf("pro") >= 0
    );

    var planLabel = raw.plan_label ? String(raw.plan_label) : "Free Edge";
    if (isPro && (!raw.plan_label || planLabel.toLowerCase().indexOf("free") >= 0)) {
      if (plan.indexOf("company") >= 0 || plan.indexOf("subworld") >= 0) planLabel = "Company Sub-World";
      else if (plan.indexOf("fusion") >= 0) planLabel = "Fusion Pro";
      else if (plan.indexOf("enterprise") >= 0) planLabel = "Enterprise";
      else planLabel = "Aither Pass · Pro";
    } else if (!isPro && hasProCredits) {
      planLabel = "Hosted Credits";
    }

    return {
      signedIn: signedIn,
      plan: plan,
      planLabel: planLabel,
      isPro: isPro,
      hasProCredits: hasProCredits,
      hasUnlimitedPlan: Boolean(raw.has_unlimited_plan || isPro),
      dailyBuildsUsed: used,
      dailyBuildsLimit: limit || 10,
      dailyBuildsRemaining: remaining,
      creditsCents: creditsCents,
      entitlements: entitlements,
    };
  }

  function normalizePlansPayload(data) {
    if (!data || typeof data !== "object") return;
    if (Array.isArray(data.plans)) {
      S.plans = data.plans;
    } else if (data.plans && typeof data.plans === "object") {
      S.plans = Object.keys(data.plans).map(function (k) {
        return Object.assign({ id: k }, data.plans[k]);
      });
    }
    var cmap = data.connector_sku_map || data.connectorSkuMap || data.connectors || null;
    if (cmap && typeof cmap === "object" && !Array.isArray(cmap)) {
      S.connectorSkuMap = cmap;
    }
    S.entitlement = normalizeEntitlement(data);
  }

  function normalizeListing(item) {
    if (!item || typeof item !== "object") return null;
    var slug = String(item.slug || item.id || "").trim();
    if (!slug) return null;
    var billing = String(item.billing_mode || item.billing || "free").toLowerCase();
    if (["free", "one_time", "monthly", "quote"].indexOf(billing) < 0) {
      billing = Number(item.price_cents || 0) > 0 ? "one_time" : "free";
    }
    var priceCents = Number(
      item.price_cents != null
        ? item.price_cents
        : item.price_usd != null
        ? Math.round(Number(item.price_usd) * 100)
        : 0
    );
    if (!isFinite(priceCents) || priceCents < 0) priceCents = 0;
    var setupFeeCents = Number(
      item.setup_fee_cents != null
        ? item.setup_fee_cents
        : item.one_time_price_usd != null && billing === "monthly"
        ? Math.round(Number(item.one_time_price_usd) * 100)
        : 0
    );
    if (!isFinite(setupFeeCents) || setupFeeCents < 0) setupFeeCents = 0;
    var connectors = [];
    if (Array.isArray(item.connectors)) {
      connectors = item.connectors;
    } else if (typeof item.connectors_json === "string" && item.connectors_json.trim()) {
      try {
        var parsed = JSON.parse(item.connectors_json);
        if (Array.isArray(parsed)) connectors = parsed;
      } catch (_) {}
    }
    var sku = String(item.shop_sku || item.sku_id || item.sku || "").trim();
    var rawUrl = String(item.checkout_url || item.shop_url || "").trim();
    var skuEntry = getCanonicalSku(sku);
    var checkoutUrl = isValidShopUrl(rawUrl)
      ? rawUrl
      : skuEntry
      ? skuEntry.shop_url
      : billing === "quote"
      ? CANONICAL_SKUS["enterprise-stack-lite"].shop_url
      : billing === "free"
      ? ""
      : CANONICAL_SKUS.commerce_starter_monthly.shop_url;

    return {
      id: item.id || slug,
      slug: slug,
      owner_login: String(item.owner_login || item.author || (item.featured || item.first_party ? "aitherium" : "community")),
      title: String(item.title || item.name || slug),
      summary: String(item.summary || item.description || ""),
      kind: String(item.kind || "app").toLowerCase(),
      price_cents: priceCents,
      setup_fee_cents: setupFeeCents,
      billing_mode: billing,
      creator_share_pct: Number(item.creator_share_pct || 80),
      shop_sku: sku,
      checkout_url: checkoutUrl,
      connectors: connectors.slice(0, 6),
      installs: Number(item.installs || 0),
      revenue_cents: Number(item.revenue_cents || 0),
      featured: Boolean(item.featured || item.first_party || item.official),
      prompt: String(item.prompt || ""),
    };
  }

  function normalizeMarketplacePayload(data) {
    var rawList = [];
    if (Array.isArray(data)) rawList = data;
    else if (data && Array.isArray(data.listings)) rawList = data.listings;
    else if (data && Array.isArray(data.items)) rawList = data.items;
    var out = [];
    for (var i = 0; i < rawList.length; i++) {
      var norm = normalizeListing(rawList[i]);
      if (norm) out.push(norm);
    }
    S.marketplace = out;
  }

  function normalizeRevenuePayload(data) {
    if (!data || typeof data !== "object") return null;
    if (data.entitlement && typeof data.entitlement === "object") {
      S.entitlement = normalizeEntitlement({ signed_in: true, entitlement: data.entitlement });
    }
    var summary = data.creator_summary || data.summary || data.kpis || data.totals || {};
    var funnelWrap = data.funnel && typeof data.funnel === "object" ? data.funnel : {};
    var funnel = funnelWrap.counts || data.funnel_counts || data.events_by_type || funnelWrap || {};
    var convRates = funnelWrap.conversion_rates || data.conversion_rates || {};
    var listingsArr = Array.isArray(data.listings) ? data.listings : [];
    var totalListings = Number(
      summary.listings_count != null
        ? summary.listings_count
        : summary.total_listings != null
        ? summary.total_listings
        : data.listings_count != null
        ? data.listings_count
        : listingsArr.length
    );
    var totalInstalls = Number(
      summary.total_installs != null
        ? summary.total_installs
        : summary.installs != null
        ? summary.installs
        : data.total_installs != null
        ? data.total_installs
        : listingsArr.reduce(function (a, x) { return a + Number(x.installs || 0); }, 0)
    );
    var gmvCents = Number(
      summary.gmv_cents != null && Number(summary.gmv_cents) > 0
        ? summary.gmv_cents
        : summary.projected_gmv_cents != null
        ? summary.projected_gmv_cents
        : summary.gross_revenue_cents != null
        ? summary.gross_revenue_cents
        : summary.revenue_cents != null
        ? summary.revenue_cents
        : data.gmv_cents != null
        ? data.gmv_cents
        : 0
    );
    var creatorPayoutCents = Number(
      summary.creator_payout_cents != null && Number(summary.creator_payout_cents) > 0
        ? summary.creator_payout_cents
        : summary.projected_creator_payout_cents != null
        ? summary.projected_creator_payout_cents
        : summary.projected_creator_revenue_cents != null
        ? summary.projected_creator_revenue_cents
        : data.creator_payout_cents != null
        ? data.creator_payout_cents
        : Math.round(gmvCents * 0.8)
    );
    var paywallViews = Number(
      funnel.paywall_view != null
        ? funnel.paywall_view
        : funnel.paywall_views != null
        ? funnel.paywall_views
        : summary.paywall_views != null
        ? summary.paywall_views
        : 0
    );
    var upgradeOpens = Number(
      funnel.upgrade_open != null
        ? funnel.upgrade_open
        : funnel.upgrade_opens != null
        ? funnel.upgrade_opens
        : summary.upgrade_opens != null
        ? summary.upgrade_opens
        : 0
    );
    var checkoutClicks = Number(
      funnel.checkout_click != null
        ? funnel.checkout_click
        : funnel.checkout_clicks != null
        ? funnel.checkout_clicks
        : summary.checkout_clicks != null
        ? summary.checkout_clicks
        : 0
    );
    var convRate =
      convRates.upgrade_to_checkout_pct != null && upgradeOpens > 0
        ? Number(convRates.upgrade_to_checkout_pct)
        : convRates.paywall_to_checkout_pct != null && paywallViews > 0
        ? Number(convRates.paywall_to_checkout_pct)
        : summary.conversion_rate_pct != null
        ? Number(summary.conversion_rate_pct)
        : funnel.conversion_rate_pct != null
        ? Number(funnel.conversion_rate_pct)
        : (paywallViews + upgradeOpens) > 0
        ? (checkoutClicks / Math.max(paywallViews, upgradeOpens)) * 100
        : 0;
    if (!isFinite(convRate) || convRate < 0) convRate = 0;

    var ledger = Array.isArray(data.ledger)
      ? data.ledger
      : data.ledger && Array.isArray(data.ledger.entries)
      ? data.ledger.entries
      : Array.isArray(data.billing_ledger)
      ? data.billing_ledger
      : [];
    var recentEvents = Array.isArray(funnelWrap.recent_events)
      ? funnelWrap.recent_events
      : Array.isArray(data.recent_events)
      ? data.recent_events
      : Array.isArray(data.funnel_events)
      ? data.funnel_events
      : [];

    var activity = [];
    for (var i = 0; i < ledger.length; i++) {
      var l = ledger[i];
      activity.push({
        badge: String(l.entry_type || "ledger"),
        text: String(l.note || l.sku_id || l.app_slug || "Billing ledger entry"),
        amount_cents: l.amount_cents != null ? Number(l.amount_cents) : null,
        created_at: l.created_at,
      });
    }
    for (var j = 0; j < recentEvents.length; j++) {
      var ev = recentEvents[j];
      activity.push({
        badge: String(ev.event_type || "event"),
        text: [ev.sku_id, ev.app_slug].filter(Boolean).join(" · ") || "Studio funnel event",
        amount_cents: null,
        created_at: ev.created_at,
      });
    }
    activity.sort(function (a, b) {
      var ta = Date.parse(String(a.created_at || "")) || Number(a.created_at || 0) || 0;
      var tb = Date.parse(String(b.created_at || "")) || Number(b.created_at || 0) || 0;
      return tb - ta;
    });

    return {
      listings: isFinite(totalListings) ? totalListings : 0,
      installs: isFinite(totalInstalls) ? totalInstalls : 0,
      gmvCents: isFinite(gmvCents) ? gmvCents : 0,
      creatorPayoutCents: isFinite(creatorPayoutCents) ? creatorPayoutCents : 0,
      paywallViews: isFinite(paywallViews) ? paywallViews : 0,
      upgradeOpens: isFinite(upgradeOpens) ? upgradeOpens : 0,
      checkoutClicks: isFinite(checkoutClicks) ? checkoutClicks : 0,
      conversionRatePct: Math.min(100, convRate),
      activity: activity.slice(0, 12),
    };
  }

  // ===== 1. init() — Lazy Cached Fetcher =====

  function fetchPlans(force) {
    var now = Date.now();
    if (!force && S.plansLoadedAt && now - S.plansLoadedAt < CACHE_TTL_MS) {
      return Promise.resolve(S.entitlement);
    }
    if (S.plansInFlight) return S.plansInFlight;
    S.plansInFlight = fetch("/api/studio/plans", {
      credentials: "same-origin",
      headers: { accept: "application/json" },
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data) {
          normalizePlansPayload(data);
          S.plansLoadedAt = Date.now();
        }
        return S.entitlement;
      })
      .catch(function () { return S.entitlement; })
      .then(function (res) {
        S.plansInFlight = null;
        return res;
      });
    return S.plansInFlight;
  }

  function fetchMarketplace(force) {
    var now = Date.now();
    if (!force && S.marketplaceLoadedAt && now - S.marketplaceLoadedAt < CACHE_TTL_MS) {
      return Promise.resolve(S.marketplace);
    }
    if (S.marketplaceInFlight) return S.marketplaceInFlight;
    S.marketplaceInFlight = fetch("/api/studio/marketplace", {
      credentials: "same-origin",
      headers: { accept: "application/json" },
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data) {
          normalizeMarketplacePayload(data);
          S.marketplaceLoadedAt = Date.now();
        }
        return S.marketplace;
      })
      .catch(function () { return S.marketplace; })
      .then(function (res) {
        S.marketplaceInFlight = null;
        return res;
      });
    return S.marketplaceInFlight;
  }

  function fetchRevenue(force) {
    var now = Date.now();
    if (!force && S.revenueLoadedAt && now - S.revenueLoadedAt < CACHE_TTL_MS) {
      return Promise.resolve(S.revenue);
    }
    if (!force && S.revenueAuthRequired && !S.entitlement.signedIn) {
      return Promise.resolve(null);
    }
    if (S.revenueInFlight) return S.revenueInFlight;
    S.revenueInFlight = fetch("/api/studio/revenue", {
      credentials: "same-origin",
      headers: { accept: "application/json" },
    })
      .then(function (r) {
        if (r.status === 401 || r.status === 403) {
          S.revenueAuthRequired = true;
          S.revenue = null;
          return null;
        }
        if (!r.ok) return null;
        S.revenueAuthRequired = false;
        return r.json();
      })
      .then(function (data) {
        if (data) {
          S.revenue = normalizeRevenuePayload(data);
          S.revenueLoadedAt = Date.now();
        }
        return S.revenue;
      })
      .catch(function () { return S.revenue; })
      .then(function (res) {
        S.revenueInFlight = null;
        return res;
      });
    return S.revenueInFlight;
  }

  function init(opts) {
    var force = Boolean(opts && opts.force);
    var silent = Boolean(opts && opts.silent);
    S.initialized = true;
    return Promise.all([fetchPlans(force), fetchMarketplace(force)]).then(function () {
      var shouldLoadRev =
        Boolean(opts && opts.signedIn) ||
        Boolean(S.entitlement && S.entitlement.signedIn) ||
        Boolean(S.hooks && typeof S.hooks.isSignedIn === "function" && S.hooks.isSignedIn());
      if (shouldLoadRev) {
        return fetchRevenue(force);
      }
      S.revenueAuthRequired = true;
      return null;
    }).then(function () {
      if (!silent) safeRerender();
      return {
        plans: S.plans,
        entitlement: S.entitlement,
        marketplace: S.marketplace,
        revenue: S.revenue,
      };
    });
  }

  // ===== 2. trackFunnel(eventType, data) =====

  function trackFunnel(eventType, data) {
    var ev = String(eventType || "").trim();
    if (!ev) return Promise.resolve(null);
    var meta = data && typeof data === "object" ? data : {};
    var body = {
      event_type: ev,
      sku_id: meta.sku_id || meta.sku || undefined,
      app_slug: meta.app_slug || meta.slug || undefined,
      meta: meta,
    };
    try {
      return fetch("/api/studio/funnel", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(body),
      }).catch(function () { return null; });
    } catch (_) {
      return Promise.resolve(null);
    }
  }

  // ===== 3. openUpgradeModal(opts) & closeUpgradeModal() =====

  function extractUpgradeContext(rawOpts) {
    var o = rawOpts && typeof rawOpts === "object" ? rawOpts : {};
    var errObj = o.error && typeof o.error === "object" ? o.error : null;
    var up = (errObj && errObj.upgrade) || o.upgrade || null;
    var code = String((errObj && errObj.code) || o.code || "");
    var model = String(o.model || o.model_tier || (up && (up.model || up.model_tier)) || "").toLowerCase();
    var op = String(o.op || (up && up.op) || "").toLowerCase();
    var connector = String(o.connector || (up && up.connector) || "");
    var reason = String(
      o.reason ||
      (up && up.reason) ||
      (op === "ai" ? "ai_quota" : op === "mcp" ? "mcp_quota" : op === "search" ? "search_quota" : op === "research" ? "research_quota" : op === "kv" ? "kv_quota" : "") ||
      code ||
      (model ? "pro_model" : connector ? "pro_connector" : "upgrade")
    );
    var isAiQuota = reason === "ai_quota" || reason.indexOf("ai_quota") >= 0 || reason.indexOf("runtime_ai") >= 0 || op === "ai";
    var isMcpQuota = reason === "mcp_quota" || reason.indexOf("mcp_quota") >= 0 || reason.indexOf("runtime_mcp") >= 0 || op === "mcp";
    var isSearchQuota = reason === "search_quota" || reason.indexOf("search_quota") >= 0 || op === "search";
    var isResearchQuota = reason === "research_quota" || reason.indexOf("research_quota") >= 0 || op === "research";
    var isMonthlyFairUse = reason === "monthly_fair_use" || reason.indexOf("fair_use") >= 0;
    var isKvQuota = reason === "kv_quota" || reason.indexOf("kv_quota") >= 0 || op === "kv";
    var isPrivateHosting = reason === "private_hosting" || reason.indexOf("private_hosting") >= 0 || reason.indexOf("private_app") >= 0;
    var isProjectLimit = reason === "project_limit" || reason.indexOf("project_limit") >= 0 || reason.indexOf("max_projects") >= 0;
    var recSku = String(
      o.recommended_sku ||
      o.recommendedSku ||
      o.sku_id ||
      o.sku ||
      (up && (up.recommended_sku || up.sku_id || up.sku)) ||
      ""
    ).trim();

    var mappedConn = getConnectorSku(connector);
    if (!recSku && mappedConn) {
      recSku = String(mappedConn.sku_id || mappedConn.id || mappedConn.sku || "");
    }
    if (!recSku && isResearchQuota) {
      recSku = "deepresearch_monthly";
    } else if (!recSku && isMonthlyFairUse) {
      recSku = "credits_25";
    } else if (!recSku && model === "fusion") {
      recSku = "aither_fusion_pro_monthly";
    } else if (!recSku && model === "deepseek-v4") {
      recSku = "aither_pass_monthly";
    } else if (!recSku && isAiQuota) {
      recSku = "aither_fusion_pro_monthly";
    } else if (!recSku && (isMcpQuota || isSearchQuota || isKvQuota || isPrivateHosting || isProjectLimit)) {
      recSku = "aither_pass_monthly";
    }
    if (!recSku) recSku = "aither_pass_monthly";

    var title = String(o.title || "").trim();
    if (!title) {
      if (isPrivateHosting) {
        title = "Unlock Private Hosted Apps & Team Sub-Worlds";
      } else if (isProjectLimit) {
        title = "Free Cloud Project Limit Reached (10/10)";
      } else if (isResearchQuota) {
        title = "Cloud Deep Research Limit Reached";
      } else if (isSearchQuota) {
        title = "Daily Free Web Search Limit Reached (25/day)";
      } else if (isMonthlyFairUse) {
        title = "Monthly Fair-Use Allowance Reached";
      } else if (isKvQuota) {
        title = "Studio Cloud KV Storage Limit Reached";
      } else if (isAiQuota) {
        if (model === "fusion") title = "Unlock Copilot Fusion Pro Runtime AI";
        else if (model === "deepseek-v4") title = "Unlock AitherZeal 35B v3 & Pro Runtime AI";
        else title = "Daily Free Runtime AI Limit Reached (25/day)";
      } else if (isMcpQuota) {
        title = "Daily Free MCP Tool Call Limit Reached (50/day)";
      } else if (model === "fusion") {
        title = "Unlock Copilot Fusion Pro ($29/mo) & Multi-Tier Builds";
      } else if (model === "deepseek-v4") {
        title = "Unlock AitherZeal 35B v3 & Fusion Builds";
      } else if (connector) {
        title = "Unlock Media Forge & Pro Connectors";
      } else if (code === "upgrade_required" || reason === "quota" || reason.indexOf("quota") >= 0) {
        title = "Unlock Pro Builds & Hosted Credits";
      } else {
        title = "Honest Pricing, Hosted Credits & $0 Local Self-Host";
      }
    }

    var defaultSub = isPrivateHosting
      ? "Free accounts host public apps. Upgrade to Aither Pass ($20/mo) for Private Apps + 100 Cloud Projects, or Company Sub-World ($199/mo) for private team workspaces & SSO — or self-host $0 locally."
      : isProjectLimit
      ? "Free accounts include up to 10 hosted cloud projects. Upgrade to Aither Pass ($20/mo) for 100 Cloud Projects + Private Apps, or Company Sub-World ($199/mo) for teams — or export $0 locally."
      : isResearchQuota
      ? "Free accounts include 3 Deep Research sweeps/day (Deep Research Lifetime includes 50/day cloud fair-use). Upgrade to Deep Research Pro ($29/mo) or Copilot Fusion Pro ($29/mo) for high-volume cloud sweeps, or run $0 locally with BYOK."
      : isSearchQuota
      ? "Free accounts include 25 AitherSearch queries/day. Unlock higher monthly quotas with Aither Pass ($20/mo), Fusion Pro ($29/mo), or Hosted Credits ($0.01/search)."
      : isMonthlyFairUse
      ? "You reached your plan\u2019s monthly fair-use allowance. Top up pay-as-you-go Hosted Credits ($10/$25/$50) for instant overflow, step up to Fusion Pro ($29/mo) or Company Sub-World ($199/mo), or run $0 locally."
      : isKvQuota
      ? "This app reached its tier\u2019s cloud KV storage cap (5 MB Free · 25 MB Credits · 100 MB Pass · 250 MB Fusion Pro · 1 GB Company Sub-World). Upgrade or add credits to expand storage."
      : isAiQuota
      ? "Free accounts include 25 standard runtime AI calls/day. Unlock fair-use unlimited calls with Aither Pass ($20/mo), Fusion Pro ($29/mo), or Hosted Credits (2¢/call) — or run $0 locally."
      : isMcpQuota
      ? "Free accounts include 50 runtime MCP tool calls/day. Unlock fair-use unlimited calls with Aither Pass ($20/mo), Fusion Pro ($29/mo), Company Sub-World ($199/mo), or Hosted Credits (1¢/call)."
      : "Zero lock-in. Pay only for Aitherium hosted GPUs & Pro cloud models — or export clean HTML + awpack and run $0 forever on your own machine.";

    var subtitle = String(
      o.subtitle ||
      o.message ||
      (errObj && errObj.message) ||
      defaultSub
    ).trim();

    var mappedShopUrl = "";
    var mappedName = "";
    var mappedPrice = "";
    if (mappedConn) {
      if (mappedConn.shop_url && isValidShopUrl(mappedConn.shop_url)) mappedShopUrl = mappedConn.shop_url;
      if (mappedConn.name) mappedName = String(mappedConn.name);
      if (mappedConn.price_usd != null) {
        mappedPrice = formatUsdNumber(mappedConn.price_usd) + (mappedConn.interval === "month" ? "/mo" : mappedConn.interval === "one_time" ? " one-time" : "");
        var connSetupCents = mappedConn.setup_fee_cents != null
          ? Number(mappedConn.setup_fee_cents)
          : mappedConn.one_time_price_usd != null && mappedConn.interval === "month"
          ? Math.round(Number(mappedConn.one_time_price_usd) * 100)
          : 0;
        if (isFinite(connSetupCents) && connSetupCents > 0) {
          mappedPrice += " + " + formatUsd(connSetupCents) + " setup";
        }
      }
    }
    if (!mappedShopUrl && up && up.shop_url && isValidShopUrl(up.shop_url)) {
      mappedShopUrl = up.shop_url;
    }

    return {
      title: title,
      subtitle: subtitle,
      reason: reason,
      code: code,
      model: model,
      op: op,
      connector: connector,
      isResearchQuota: isResearchQuota,
      isMonthlyFairUse: isMonthlyFairUse,
      recommendedSku: recSku,
      mappedShopUrl: mappedShopUrl,
      mappedName: mappedName,
      mappedPrice: mappedPrice,
      appSlug: String(o.app_slug || o.slug || ""),
      paywall: Boolean(o.paywall || code === "upgrade_required" || o.status === 402 || isAiQuota || isMcpQuota || isSearchQuota || isResearchQuota || isMonthlyFairUse || isKvQuota || isPrivateHosting || isProjectLimit || reason.indexOf("quota") >= 0),
      selfHostNote: String(
        o.self_host_note ||
        (up && up.self_host_note) ||
        "Prefer $0 forever? Every Studio creation exports as standalone HTML + awpack YAML and runs locally with Ollama/vLLM or your own API keys."
      ),
    };
  }

  function resolvePlanFairUseNote(skuId, fallbackNote) {
    if (Array.isArray(S.plans)) {
      for (var i = 0; i < S.plans.length; i++) {
        var pl = S.plans[i];
        if (pl && (pl.sku_id === skuId || pl.id === skuId) && pl.fair_use_note) {
          return String(pl.fair_use_note);
        }
      }
    }
    return String(fallbackNote || "");
  }

  function renderUpgradeModalHtml(ctx) {
    var esc = defaultEsc;
    var rec = ctx.recommendedSku || "aither_pass_monthly";
    if (CREDIT_SKU_IDS.indexOf(rec) >= 0) S.selectedCreditSku = rec;
    var activeCredit = getCanonicalSku(S.selectedCreditSku) || CANONICAL_SKUS.credits_25;

    var isStandardCard = Boolean(
      rec === "aither_pass_monthly" ||
      rec === "aither_fusion_pro_monthly" ||
      CREDIT_SKU_IDS.indexOf(rec) >= 0 ||
      rec === "commerce_starter_monthly" ||
      rec === "deepresearch_lifetime" ||
      rec === "aither_company_subworld_monthly" ||
      rec === "enterprise-stack-lite"
    );

    var contextRibbon = "";
    var recCanonical = getCanonicalSku(rec);
    var deepResearchPro = CANONICAL_SKUS.deepresearch_monthly;
    var fusionPro = CANONICAL_SKUS.aither_fusion_pro_monthly;
    if (ctx.isResearchQuota || rec === "deepresearch_monthly") {
      contextRibbon =
        '<div class="sc-context-banner">' +
          '<div class="sc-context-copy">' +
            '<b>Cloud Deep Research: Deep Research Pro ($29/mo) or Copilot Fusion Pro ($29/mo)</b>' +
            '<span>High-volume hosted sweeps (Deep Research Lifetime $39 includes 50/day cloud fair-use + unlimited local BYOK).</span>' +
          '</div>' +
          '<div class="sc-context-actions">' +
            '<a class="btn sm primary" href="' + esc(deepResearchPro.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(deepResearchPro.id) + '" data-slug="' + esc(ctx.appSlug) + '">Deep Research Pro · $29/mo ↗</a>' +
            '<a class="btn sm" href="' + esc(fusionPro.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(fusionPro.id) + '" data-slug="' + esc(ctx.appSlug) + '">Fusion Pro · $29/mo ↗</a>' +
          '</div>' +
        '</div>';
    } else if (!isStandardCard && (ctx.mappedShopUrl || recCanonical)) {
      var directSku = recCanonical || {
        id: rec,
        name: ctx.mappedName || rec,
        shop_url: safeShopUrl(ctx.mappedShopUrl, "aither_pass_monthly"),
        cta: "Unlock on AitherShop ↗",
      };
      var directUrl = safeShopUrl(ctx.mappedShopUrl || directSku.shop_url, rec);
      contextRibbon =
        '<div class="sc-context-banner">' +
          '<div class="sc-context-copy">' +
            '<b>Recommended for this feature: ' + esc(ctx.mappedName || directSku.name) + (ctx.mappedPrice ? ' (' + esc(ctx.mappedPrice) + ')' : '') + '</b>' +
            '<span>Verified AitherShop SKU · activates directly on your Aitherium account.</span>' +
          '</div>' +
          '<a class="btn sm primary" href="' + esc(directUrl) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(rec) + '" data-slug="' + esc(ctx.appSlug) + '">Unlock on AitherShop ↗</a>' +
        '</div>';
    }

    var pass = CANONICAL_SKUS.aither_pass_monthly;
    var commerce = CANONICAL_SKUS.commerce_starter_monthly;
    var research = CANONICAL_SKUS.deepresearch_lifetime;
    var researchFairUse = resolvePlanFairUseNote(research.id, research.fair_use_note);
    var company = CANONICAL_SKUS.aither_company_subworld_monthly;
    var enterprise = CANONICAL_SKUS["enterprise-stack-lite"];
    var freeShell = CANONICAL_SKUS["aithershell-free"];

    return (
      '<div class="sc-modal-wrap">' +
        '<header class="sc-modal-head">' +
          '<div class="sc-modal-head-text">' +
            '<span class="sc-modal-eyebrow">openAW Studio · Honest Pricing</span>' +
            '<h3 class="sc-modal-title" id="scModalTitle">' + esc(ctx.title) + '</h3>' +
            '<p class="sc-modal-sub">' + esc(ctx.subtitle) + '</p>' +
          '</div>' +
          '<button type="button" class="ibtn" data-cact="close-modal" aria-label="Close pricing dialog">✕</button>' +
        '</header>' +
        '<div class="sc-modal-body">' +
          contextRibbon +
          '<div class="sc-tier-grid">' +
            // 1. Aither Pass ($20/mo — Best Value)
            '<article class="sc-tier-card sc-tier-featured' + (rec === pass.id ? " sc-tier-recommended" : "") + '">' +
              '<div class="sc-tier-top">' +
                '<span class="sc-tier-name">' + esc(pass.name) + '</span>' +
                '<span class="sc-tier-badge' + (rec === pass.id ? " sc-badge-solid" : "") + '">Best Value</span>' +
              '</div>' +
              '<div class="sc-tier-price-row">' +
                '<span class="sc-tier-price">$20</span><span class="sc-tier-cadence">/mo · cancel anytime</span>' +
              '</div>' +
              '<p class="sc-tier-desc">' + esc(pass.summary) + '</p>' +
              '<ul class="sc-tier-perks">' +
                pass.perks.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") +
              '</ul>' +
              '<a class="btn sm' + (rec === pass.id ? " primary" : "") + ' sc-tier-cta" href="' + esc(pass.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(pass.id) + '" data-slug="' + esc(ctx.appSlug) + '">' + esc(pass.cta) + '</a>' +
            '</article>' +

            // 2. Aither Pass & Copilot Fusion Pro ($29/mo — +$9 ARPU Fusion tier)
            '<article class="sc-tier-card sc-tier-featured' + (rec === fusionPro.id ? " sc-tier-recommended" : "") + '">' +
              '<div class="sc-tier-top">' +
                '<span class="sc-tier-name">' + esc(fusionPro.name) + '</span>' +
                '<span class="sc-tier-badge' + (rec === fusionPro.id ? " sc-badge-solid" : "") + '">' + esc(fusionPro.badge) + '</span>' +
              '</div>' +
              '<div class="sc-tier-price-row">' +
                '<span class="sc-tier-price">$29</span><span class="sc-tier-cadence">/mo · +$9 over Pass</span>' +
              '</div>' +
              '<p class="sc-tier-desc">' + esc(fusionPro.summary) + '</p>' +
              '<ul class="sc-tier-perks">' +
                fusionPro.perks.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") +
              '</ul>' +
              '<a class="btn sm' + (rec === fusionPro.id ? " primary" : "") + ' sc-tier-cta" href="' + esc(fusionPro.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(fusionPro.id) + '" data-slug="' + esc(ctx.appSlug) + '">' + esc(fusionPro.cta) + '</a>' +
            '</article>' +

            // 3. Hosted Credits ($10 / $25 / $50 one-time)
            '<article class="sc-tier-card' + (CREDIT_SKU_IDS.indexOf(rec) >= 0 ? " sc-tier-recommended" : "") + '">' +
              '<div class="sc-tier-top">' +
                '<span class="sc-tier-name">Hosted Credits</span>' +
                '<span class="sc-tier-badge">Pay-as-you-go</span>' +
              '</div>' +
              '<div class="sc-tier-price-row">' +
                '<span class="sc-tier-price" id="scCreditPrice">' + esc("$" + activeCredit.price_usd) + '</span>' +
                '<span class="sc-tier-cadence">one-time · never expire</span>' +
              '</div>' +
              '<p class="sc-tier-desc">Top up hosted GPU &amp; Pro model credits without a monthly subscription. Covers Studio builds, AI (2¢), MCP (1¢), Iris &amp; Media Forge.</p>' +
              '<div class="sc-credit-pills" role="group" aria-label="Select credit pack">' +
                CREDIT_SKU_IDS.map(function (cid) {
                  var c = CANONICAL_SKUS[cid];
                  var on = cid === activeCredit.id;
                  return '<button type="button" class="sc-credit-pill' + (on ? " on" : "") + '" data-cact="select-credits" data-sku="' + esc(cid) + '">$' + esc(c.price_usd) + '</button>';
                }).join("") +
              '</div>' +
              '<a id="scCreditCta" class="btn sm' + (CREDIT_SKU_IDS.indexOf(rec) >= 0 ? " primary" : "") + ' sc-tier-cta" href="' + esc(activeCredit.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(activeCredit.id) + '" data-slug="' + esc(ctx.appSlug) + '">' + esc(activeCredit.cta) + '</a>' +
            '</article>' +

            // 4. Commerce Starter ($39/mo — Sell Apps w/ Stripe)
            '<article class="sc-tier-card' + (rec === commerce.id ? " sc-tier-recommended" : "") + '">' +
              '<div class="sc-tier-top">' +
                '<span class="sc-tier-name">' + esc(commerce.name) + '</span>' +
                '<span class="sc-tier-badge">Sell Apps w/ Stripe</span>' +
              '</div>' +
              '<div class="sc-tier-price-row">' +
                '<span class="sc-tier-price">$39</span><span class="sc-tier-cadence">/mo</span>' +
              '</div>' +
              '<p class="sc-tier-desc">' + esc(commerce.summary) + '</p>' +
              '<ul class="sc-tier-perks">' +
                commerce.perks.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") +
              '</ul>' +
              '<a class="btn sm' + (rec === commerce.id ? " primary" : "") + ' sc-tier-cta" href="' + esc(commerce.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(commerce.id) + '" data-slug="' + esc(ctx.appSlug) + '">' + esc(commerce.cta) + '</a>' +
            '</article>' +

            // 5. Deep Research Lifetime ($39 + fair-use note)
            '<article class="sc-tier-card' + (rec === research.id ? " sc-tier-recommended" : "") + '">' +
              '<div class="sc-tier-top">' +
                '<span class="sc-tier-name">' + esc(research.name) + '</span>' +
                '<span class="sc-tier-badge">Lifetime</span>' +
              '</div>' +
              '<div class="sc-tier-price-row">' +
                '<span class="sc-tier-price">$39</span><span class="sc-tier-cadence">one-time</span>' +
              '</div>' +
              '<p class="sc-tier-desc">' + esc(research.summary) + '</p>' +
              '<ul class="sc-tier-perks">' +
                research.perks.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") +
              '</ul>' +
              (researchFairUse ? '<p class="sc-fair-use"><b>Fair use:</b> ' + esc(researchFairUse) + '</p>' : '') +
              '<a class="btn sm' + (rec === research.id ? " primary" : "") + ' sc-tier-cta" href="' + esc(research.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(research.id) + '" data-slug="' + esc(ctx.appSlug) + '">' + esc(research.cta) + '</a>' +
            '</article>' +

            // 6. Company Sub-World & SMB Suite ($199/mo — Team/SMB Bridge)
            '<article class="sc-tier-card' + (rec === company.id ? " sc-tier-recommended" : "") + '">' +
              '<div class="sc-tier-top">' +
                '<span class="sc-tier-name">' + esc(company.name) + '</span>' +
                '<span class="sc-tier-badge' + (rec === company.id ? " sc-badge-solid" : "") + '">' + esc(company.badge) + '</span>' +
              '</div>' +
              '<div class="sc-tier-price-row">' +
                '<span class="sc-tier-price">$199</span><span class="sc-tier-cadence">/mo · team</span>' +
              '</div>' +
              '<p class="sc-tier-desc">' + esc(company.summary) + '</p>' +
              '<ul class="sc-tier-perks">' +
                company.perks.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") +
              '</ul>' +
              '<a class="btn sm' + (rec === company.id ? " primary" : "") + ' sc-tier-cta" href="' + esc(company.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(company.id) + '" data-slug="' + esc(ctx.appSlug) + '">' + esc(company.cta) + '</a>' +
            '</article>' +

            // 7. Enterprise Self-Host (Request Quote)
            '<article class="sc-tier-card' + (rec === enterprise.id ? " sc-tier-recommended" : "") + '">' +
              '<div class="sc-tier-top">' +
                '<span class="sc-tier-name">' + esc(enterprise.name) + '</span>' +
                '<span class="sc-tier-badge">Request Quote</span>' +
              '</div>' +
              '<div class="sc-tier-price-row">' +
                '<span class="sc-tier-price">$299+</span><span class="sc-tier-cadence">/mo · appliance</span>' +
              '</div>' +
              '<p class="sc-tier-desc">' + esc(enterprise.summary) + '</p>' +
              '<ul class="sc-tier-perks">' +
                enterprise.perks.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join("") +
              '</ul>' +
              '<a class="btn sm' + (rec === enterprise.id ? " primary" : "") + ' sc-tier-cta" href="' + esc(enterprise.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(enterprise.id) + '" data-slug="' + esc(ctx.appSlug) + '">' + esc(enterprise.cta) + '</a>' +
            '</article>' +
          '</div>' +

          // 6. Prominent Honest $0 Local Self-Host Card
          '<section class="sc-selfhost-card" aria-label="Zero lock-in local self-hosting">' +
            '<div class="sc-selfhost-head">' +
              '<span class="sc-selfhost-title">$0 Local Self-Host via awnode / awdk</span>' +
              '<span class="sc-selfhost-tag">$0 Forever · Zero Lock-In</span>' +
            '</div>' +
            '<p class="sc-selfhost-desc">' + esc(ctx.selfHostNote) + '</p>' +
            '<div class="sc-cmd-row">' +
              '<code class="sc-cmd-code">' + esc(SELF_HOST_CMD) + '</code>' +
              '<button type="button" class="btn sm" data-cact="copy-selfhost">Copy Command</button>' +
            '</div>' +
            '<div class="sc-selfhost-links">' +
              '<span>Includes local Ollama / vLLM &amp; BYOK routing.</span>' +
              '<a href="' + esc(freeShell.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(freeShell.id) + '">AitherShell — Free ($0) ↗</a>' +
            '</div>' +
          '</section>' +
        '</div>' +
        '<footer class="sc-modal-foot">' +
          '<span class="sc-modal-foot-note">Already checked out on AitherShop? Sync your live plan &amp; credits immediately.</span>' +
          '<div class="sc-modal-foot-actions">' +
            '<button type="button" class="btn sm" data-cact="sync-entitlements"' + (S.syncingEntitlements ? " disabled" : "") + '>' + (S.syncingEntitlements ? "Syncing…" : "↻ Sync Purchase / Credits") + '</button>' +
            '<button type="button" class="btn sm" data-cact="close-modal">Close</button>' +
          '</div>' +
        '</footer>' +
      '</div>'
    );
  }

  function openUpgradeModal(opts) {
    var box = document.getElementById("modal");
    var sc = document.getElementById("scrim");
    if (!box || !sc) return false;
    var ctx = extractUpgradeContext(opts);
    S.modalOpen = true;
    S.modalCtx = ctx;

    box.classList.remove("conn-modal");
    box.innerHTML = renderUpgradeModalHtml(ctx);
    box.setAttribute("aria-labelledby", "scModalTitle");
    box.classList.add("show", "sc-modal");
    sc.classList.add("show");

    trackFunnel("upgrade_open", {
      sku_id: ctx.recommendedSku,
      app_slug: ctx.appSlug || undefined,
      reason: ctx.reason,
      model: ctx.model || undefined,
      connector: ctx.connector || undefined,
    });
    if (ctx.paywall) {
      trackFunnel("paywall_view", {
        sku_id: ctx.recommendedSku,
        app_slug: ctx.appSlug || undefined,
        reason: ctx.reason,
        model: ctx.model || undefined,
        connector: ctx.connector || undefined,
      });
    }

    var closeBtn = box.querySelector('[data-cact="close-modal"]');
    if (closeBtn && typeof closeBtn.focus === "function") {
      try { closeBtn.focus(); } catch (_) {}
    }
    return true;
  }

  function closeUpgradeModal() {
    if (!S.modalOpen) return;
    S.modalOpen = false;
    S.modalCtx = null;
    var box = document.getElementById("modal");
    var sc = document.getElementById("scrim");
    if (box) {
      box.classList.remove("show", "sc-modal");
      if (box.querySelector(".sc-modal-wrap")) {
        box.innerHTML = "";
      }
      box.removeAttribute("aria-labelledby");
    }
    if (sc) {
      sc.classList.remove("show");
    }
  }

  // ===== 4. renderMonetizeTab(app, esc) =====

  function syncFormFromApp(app) {
    if (!app || typeof app !== "object") return;
    var slug = String(app.slug || "").trim();
    if (slug && S.form.seededSlug !== slug) {
      S.form.seededSlug = slug;
      S.form.slug = slug;
      S.form.title = String(app.name || app.title || slug);
      S.form.summary = String(app.description || app.summary || app.prompt || "").slice(0, 280);
      var k = String(app.kind || "app").toLowerCase();
      S.form.kind = LISTING_KINDS.some(function (x) { return x.id === k; }) ? k : "app";
      S.form.error = "";
      S.form.lastPublished = null;
    }
  }

  function renderSplitCalcHtml(esc) {
    var mode = S.form.billing_mode || "monthly";
    var price = Math.max(0, Number(S.form.price_usd || 0));
    var buyers = Math.max(1, Number(S.form.buyers_est || 100));
    var cadence = mode === "monthly" ? "/mo" : "";

    if (mode === "free") {
      return (
        '<div class="sc-split-top">' +
          '<span class="sc-split-headline">Free Open Remix · <strong>$0</strong> to buyers · 100% open community reach</span>' +
        '</div>' +
        '<div class="sc-split-meta">' +
          '<span>Great for viral templates, awpacks, and funneling buyers into your paid Pro apps.</span>' +
        '</div>'
      );
    }

    if (mode === "quote") {
      return (
        '<div class="sc-split-top">' +
          '<span class="sc-split-headline">Enterprise Quote · <strong>80% Creator</strong> / 20% Platform split on closed contracts</span>' +
        '</div>' +
        '<div class="sc-split-bar" aria-hidden="true"><span class="sc-split-bar-creator"></span><span class="sc-split-bar-platform"></span></div>' +
        '<div class="sc-split-meta">' +
          '<span>Routes enterprise buyers to verified AitherShop quote fulfillment &amp; Ed25519 appliance licensing.</span>' +
        '</div>'
      );
    }

    var grossTotal = price * buyers;
    var creatorTotal = grossTotal * 0.8;
    var platformTotal = grossTotal * 0.2;
    var creatorPerSale = price * 0.8;
    var platformPerSale = price * 0.2;

    return (
      '<div class="sc-split-top">' +
        '<span class="sc-split-headline">At ' + esc(formatUsdNumber(price) + cadence) + ' × ' + esc(String(buyers)) + ' buyers = <strong>' + esc(formatUsdNumber(creatorTotal) + cadence) + ' to you (80%)</strong></span>' +
        '<div class="sc-buyers-pills" role="group" aria-label="Estimated buyers">' +
          '<span class="sc-buyers-lab">Buyers:</span>' +
          [10, 50, 100, 500].map(function (n) {
            return '<button type="button" class="entry-depth' + (buyers === n ? " on" : "") + '" data-cact="set-buyers" data-n="' + n + '">' + n + '</button>';
          }).join("") +
        '</div>' +
      '</div>' +
      '<div class="sc-split-bar" aria-hidden="true"><span class="sc-split-bar-creator"></span><span class="sc-split-bar-platform"></span></div>' +
      '<div class="sc-split-meta">' +
        '<span>Per buyer: <b>' + esc(formatUsdNumber(creatorPerSale) + cadence) + '</b> to you (80%) · <b>' + esc(formatUsdNumber(platformPerSale) + cadence) + '</b> platform (20%)</span>' +
        '<span>Platform fee at ' + esc(String(buyers)) + ' buyers: ' + esc(formatUsdNumber(platformTotal) + cadence) + '</span>' +
      '</div>'
    );
  }

  function formatListingPricePill(item) {
    if (item.billing_mode === "free" || (item.price_cents === 0 && item.billing_mode !== "quote")) {
      return { text: "Free", cls: "sc-price-free" };
    }
    if (item.billing_mode === "quote") {
      return { text: item.price_cents > 0 ? formatUsd(item.price_cents) + "+ · Quote" : "Quote", cls: "sc-price-quote" };
    }
    if (item.billing_mode === "monthly") {
      var setupSuffix = item.setup_fee_cents > 0 ? " + " + formatUsd(item.setup_fee_cents) + " setup" : "";
      return { text: formatUsd(item.price_cents) + "/mo" + setupSuffix, cls: "" };
    }
    return { text: formatUsd(item.price_cents) + " once", cls: "" };
  }

  function filteredMarketplaceItems() {
    var q = String(S.marketplaceQuery || "").trim().toLowerCase();
    var kind = String(S.marketplaceKind || "all").toLowerCase();
    var billing = String(S.marketplaceBilling || "all").toLowerCase();
    return S.marketplace.filter(function (it) {
      if (kind !== "all" && it.kind !== kind) return false;
      if (billing === "free" && it.billing_mode !== "free") return false;
      if (billing === "paid" && it.billing_mode === "free") return false;
      if (q) {
        var hay = [it.title, it.slug, it.summary, it.kind, it.owner_login, it.shop_sku]
          .concat(it.connectors || [])
          .join(" ")
          .toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function renderMarketplaceGridHtml(esc) {
    var items = filteredMarketplaceItems();
    if (!S.marketplaceLoadedAt && S.marketplaceInFlight) {
      return '<div class="sc-empty">Loading openAW Marketplace listings…</div>';
    }
    if (!items.length) {
      return '<div class="sc-empty">No matching listings found. Adjust filters or publish your current creation above!</div>';
    }
    return items.map(function (it) {
      var pill = formatListingPricePill(it);
      var isPaid = it.billing_mode !== "free";
      var hasShopCheckout = isPaid && it.checkout_url && isValidShopUrl(it.checkout_url);
      var buyLabel = it.billing_mode === "quote" ? "Request Quote ↗" : "Buy via AitherShop ↗";
      return (
        '<article class="sc-listing-card">' +
          '<div class="sc-listing-top">' +
            '<span class="sc-listing-title">' + esc(it.title) + '</span>' +
            '<span class="sc-price-pill ' + esc(pill.cls) + '">' + esc(pill.text) + '</span>' +
          '</div>' +
          '<div class="sc-listing-meta">' +
            '<span class="chip">' + esc(it.kind) + '</span>' +
            (it.featured ? '<span class="chip g">Official</span>' : '') +
            '<span>@' + esc(it.owner_login) + '</span>' +
            '<span>·</span>' +
            '<span data-sc-installs="' + esc(it.slug) + '">' + esc(String(it.installs)) + ' installs</span>' +
          '</div>' +
          (it.summary ? '<p class="sc-listing-desc">' + esc(it.summary) + '</p>' : '') +
          (it.connectors && it.connectors.length
            ? '<div class="sc-listing-tags">' +
                it.connectors.slice(0, 3).map(function (c) {
                  return '<span class="sc-listing-tag">' + esc(c) + '</span>';
                }).join("") +
              '</div>'
            : '') +
          '<div class="sc-listing-foot">' +
            '<div class="sc-listing-actions">' +
              '<button type="button" class="btn sm" data-cact="remix-listing" data-slug="' + esc(it.slug) + '">Remix</button>' +
              (hasShopCheckout
                ? '<a class="btn sm primary" href="' + esc(it.checkout_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(it.shop_sku || "commerce_starter_monthly") + '" data-slug="' + esc(it.slug) + '">' + esc(buyLabel) + '</a>'
                : '<button type="button" class="btn sm primary" data-cact="install-listing" data-slug="' + esc(it.slug) + '">Install Free</button>') +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }).join("");
  }

  function renderRevenueDashboardHtml(esc) {
    if (S.revenueAuthRequired && !S.revenue) {
      return (
        '<div class="sc-auth-prompt">' +
          '<span>Sign in to view your live Marketplace revenue, 80% creator payouts, paywall views, and checkout conversion funnel.</span>' +
          '<button type="button" class="btn sm primary" data-cact="open-upgrade" data-reason="revenue_dashboard">Explore Plans ↗</button>' +
        '</div>'
      );
    }
    if (!S.revenue && S.revenueInFlight) {
      return '<div class="sc-empty">Loading live revenue &amp; conversion funnel metrics…</div>';
    }
    var rev = S.revenue || {
      listings: 0,
      installs: 0,
      gmvCents: 0,
      creatorPayoutCents: 0,
      paywallViews: 0,
      upgradeOpens: 0,
      checkoutClicks: 0,
      conversionRatePct: 0,
      activity: [],
    };
    return (
      '<div class="sc-kpi-grid">' +
        '<div class="sc-kpi">' +
          '<span class="sc-kpi-lab">Listings</span>' +
          '<span class="sc-kpi-val">' + esc(String(rev.listings)) + '</span>' +
          '<span class="sc-kpi-sub">Active in store</span>' +
        '</div>' +
        '<div class="sc-kpi">' +
          '<span class="sc-kpi-lab">Installs</span>' +
          '<span class="sc-kpi-val">' + esc(String(rev.installs)) + '</span>' +
          '<span class="sc-kpi-sub">Remixes &amp; runs</span>' +
        '</div>' +
        '<div class="sc-kpi">' +
          '<span class="sc-kpi-lab">Creator Revenue (80%)</span>' +
          '<span class="sc-kpi-val sc-kpi-accent">' + esc(formatUsd(rev.creatorPayoutCents, { alwaysDecimals: false })) + '</span>' +
          '<span class="sc-kpi-sub">GMV ' + esc(formatUsd(rev.gmvCents)) + '</span>' +
        '</div>' +
        '<div class="sc-kpi">' +
          '<span class="sc-kpi-lab">Paywall Views</span>' +
          '<span class="sc-kpi-val">' + esc(String(rev.paywallViews)) + '</span>' +
          '<span class="sc-kpi-sub">' + esc(String(rev.upgradeOpens)) + ' modal opens</span>' +
        '</div>' +
        '<div class="sc-kpi">' +
          '<span class="sc-kpi-lab">Checkout Clicks</span>' +
          '<span class="sc-kpi-val">' + esc(String(rev.checkoutClicks)) + '</span>' +
          '<span class="sc-kpi-sub">AitherShop CTAs</span>' +
        '</div>' +
        '<div class="sc-kpi">' +
          '<span class="sc-kpi-lab">Conversion Rate</span>' +
          '<span class="sc-kpi-val">' + esc(rev.conversionRatePct.toFixed(1)) + '%</span>' +
          '<span class="sc-kpi-sub">Click-through</span>' +
        '</div>' +
      '</div>' +
      '<div class="sc-activity-list">' +
        (rev.activity && rev.activity.length
          ? rev.activity.map(function (a) {
              return (
                '<div class="sc-activity-row">' +
                  '<div class="sc-activity-left">' +
                    '<span class="sc-activity-badge">' + esc(a.badge) + '</span>' +
                    '<span class="sc-activity-note">' + esc(a.text) + '</span>' +
                  '</div>' +
                  '<div class="sc-activity-right">' +
                    (a.amount_cents != null ? '<b>' + esc(formatUsd(a.amount_cents, { alwaysDecimals: true })) + '</b>' : '') +
                    '<span>' + esc(formatRelativeTime(a.created_at)) + '</span>' +
                  '</div>' +
                '</div>'
              );
            }).join("")
          : '<div class="sc-empty">No billing or funnel activity yet. Publish a listing or explore upgrade tiers to see live conversion events here.</div>') +
      '</div>'
    );
  }

  function renderMonetizeTab(app, escFn) {
    var esc = typeof escFn === "function" ? escFn : defaultEsc;
    syncFormFromApp(app);

    // Lazy background hydrate on first open
    if (!S.initialized) {
      init({ silent: false });
    } else if (!S.marketplaceLoadedAt && !S.marketplaceInFlight) {
      fetchMarketplace(false).then(safeRerender);
    }
    if (!S.marketplaceViewTracked) {
      S.marketplaceViewTracked = true;
      trackFunnel("marketplace_view", { app_slug: (app && app.slug) || undefined });
    }

    var ent = S.entitlement;
    var used = Math.min(ent.dailyBuildsLimit, ent.dailyBuildsUsed);
    var mode = S.form.billing_mode || "monthly";
    var isPriced = mode === "one_time" || mode === "monthly";
    var maxPrice = mode === "monthly" ? 299 : 499;
    var commerceSku = CANONICAL_SKUS.commerce_starter_monthly;
    var fusionSku = CANONICAL_SKUS.aither_fusion_pro_monthly;
    var companySku = CANONICAL_SKUS.aither_company_subworld_monthly;

    return (
      '<div class="sc-monetize" id="scMonetizeRoot">' +
        // A. Plan & Quota Status Bar
        '<section class="sc-status-bar" aria-label="Plan and quota status">' +
          '<div class="sc-status-left">' +
            '<span class="sc-status-pill' + (ent.isPro ? " sc-pro" : "") + '">' + esc(ent.planLabel) + '</span>' +
            '<div class="sc-quota-block">' +
              '<span class="sc-quota-label">' +
                (ent.isPro
                  ? 'Pro builds unlocked · ' + esc(String(ent.dailyBuildsUsed)) + ' builds today'
                  : esc(String(ent.dailyBuildsRemaining)) + ' / ' + esc(String(ent.dailyBuildsLimit)) + ' free builds remaining today') +
              '</span>' +
              (!ent.isPro
                ? '<progress class="sc-quota-meter" value="' + esc(String(used)) + '" max="' + esc(String(ent.dailyBuildsLimit)) + '"></progress>'
                : '') +
            '</div>' +
            '<span class="sc-credits-chip">Credits: ' + esc(formatUsd(ent.creditsCents, { alwaysDecimals: true })) + '</span>' +
          '</div>' +
          '<div class="sc-status-actions">' +
            '<button type="button" class="btn sm primary" data-cact="open-upgrade" data-reason="status_bar">Upgrade / Top Up Credits</button>' +
            '<button type="button" class="btn sm" data-cact="sync-entitlements"' + (S.syncingEntitlements ? " disabled" : "") + ' title="Pull latest AitherShop plan &amp; credits into openAW Studio">' + (S.syncingEntitlements ? "Syncing…" : "↻ Sync Purchase / Credits") + '</button>' +
            '<button type="button" class="btn sm" data-cact="refresh-commerce" title="Refresh plan, marketplace &amp; revenue">↻ Refresh</button>' +
          '</div>' +
        '</section>' +

        // B. Publish & Price Your Creation Form
        '<section class="sc-card" aria-label="Publish and price your creation">' +
          '<div class="sc-card-head">' +
            '<span class="sc-card-title">Publish &amp; Price Your Creation' + (S.form.slug ? ' <span class="chip">' + esc(S.form.slug) + '</span>' : '') + '</span>' +
            '<span class="sc-card-sub">80% Creator / 20% Platform · Honest AitherShop Checkout</span>' +
          '</div>' +
          '<form class="sc-card-body" data-cact="publish-listing-form" novalidate>' +
            (S.form.error ? '<div class="sc-alert-err" role="alert">' + esc(S.form.error) + '</div>' : '') +
            (S.form.lastPublished
              ? '<div class="sc-alert-ok" role="status">' +
                  '<span>Listed <b>' + esc(S.form.lastPublished.title) + '</b> (<code>' + esc(S.form.lastPublished.slug) + '</code>) on openAW Marketplace!</span>' +
                  '<div class="row">' +
                    (S.form.lastPublished.checkout_url && isValidShopUrl(S.form.lastPublished.checkout_url)
                      ? '<a class="btn sm" href="' + esc(S.form.lastPublished.checkout_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(S.form.lastPublished.shop_sku || "commerce_starter_monthly") + '" data-slug="' + esc(S.form.lastPublished.slug) + '">Checkout Link ↗</a>'
                      : '') +
                    '<button type="button" class="btn sm" data-cact="copy-listing-url" data-url="' + esc(S.form.lastPublished.checkout_url || (location.origin + "/apps/" + S.form.lastPublished.slug)) + '">Copy Link</button>' +
                  '</div>' +
                '</div>'
              : '') +
            '<div class="sc-form-grid">' +
              '<div class="sc-field">' +
                '<label for="scFormTitle">Listing Title</label>' +
                '<input id="scFormTitle" class="sc-input" type="text" maxlength="80" required value="' + esc(S.form.title) + '" placeholder="e.g. Invoice Copilot Pro, Lead Qualifier Agent…" data-cact="form-title">' +
              '</div>' +
              '<div class="sc-field">' +
                '<label for="scFormKind">Creation Type</label>' +
                '<select id="scFormKind" class="sc-select" data-cact="form-kind">' +
                  LISTING_KINDS.map(function (k) {
                    return '<option value="' + esc(k.id) + '"' + (S.form.kind === k.id ? " selected" : "") + '>' + esc(k.label) + '</option>';
                  }).join("") +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="sc-field">' +
              '<label for="scFormSummary">Short Pitch (shown on Marketplace card)</label>' +
              '<textarea id="scFormSummary" class="sc-textarea" maxlength="280" placeholder="What problem does this solve, what connectors/bricks does it use, and why should someone install or buy it?" data-cact="form-summary">' + esc(S.form.summary) + '</textarea>' +
            '</div>' +
            '<div class="sc-field">' +
              '<label>Billing Model</label>' +
              '<div class="sc-billing-modes" role="radiogroup" aria-label="Billing model">' +
                BILLING_MODES.map(function (bm) {
                  var on = mode === bm.id;
                  return (
                    '<button type="button" class="sc-mode-btn' + (on ? " on" : "") + '" role="radio" aria-checked="' + (on ? "true" : "false") + '" data-cact="set-billing" data-mode="' + esc(bm.id) + '">' +
                      '<b>' + esc(bm.label) + '</b>' +
                      '<span>' + esc(bm.sub) + '</span>' +
                    '</button>'
                  );
                }).join("") +
              '</div>' +
            '</div>' +
            '<div class="sc-price-row">' +
              '<div class="sc-field">' +
                '<label for="scFormPrice">Price (USD)</label>' +
                (isPriced
                  ? '<div class="sc-price-input-wrap">' +
                      '<span class="sc-price-prefix">$</span>' +
                      '<input id="scFormPrice" class="sc-price-input" type="number" min="5" max="' + maxPrice + '" step="1" value="' + esc(String(S.form.price_usd)) + '" data-cact="form-price">' +
                      '<span class="sc-price-suffix">' + (mode === "monthly" ? "/mo" : "once") + '</span>' +
                    '</div>'
                  : '<div class="sc-price-disabled">' + (mode === "free" ? "$0 · Free Open Remix" : "Enterprise Quote · Custom pricing") + '</div>') +
              '</div>' +
              '<div class="sc-field">' +
                '<label for="scFormSku">Optional AitherShop SKU ID</label>' +
                '<input id="scFormSku" class="sc-input" type="text" list="scVerifiedSkuList" value="' + esc(S.form.shop_sku) + '" placeholder="Leave blank for Commerce Starter checkout" data-cact="form-sku">' +
                '<datalist id="scVerifiedSkuList">' +
                  SKU_DATALIST_OPTIONS.map(function (sid) {
                    return '<option value="' + esc(sid) + '"></option>';
                  }).join("") +
                '</datalist>' +
              '</div>' +
            '</div>' +
            '<div class="sc-split-box" id="scSplitCalc">' +
              renderSplitCalcHtml(esc) +
            '</div>' +
            '<div class="sc-form-foot">' +
              '<span class="sc-form-note">Scale up: <a href="' + esc(fusionSku.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(fusionSku.id) + '">Fusion Pro ($29/mo) ↗</a> · <a href="' + esc(commerceSku.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(commerceSku.id) + '">Commerce Starter ($39/mo) ↗</a> · <a href="' + esc(companySku.shop_url) + '" target="_blank" rel="noopener noreferrer" data-cact="checkout" data-sku="' + esc(companySku.id) + '">Company Sub-World ($199/mo) ↗</a></span>' +
              '<button type="submit" class="btn primary"' + (S.form.publishing ? " disabled" : "") + '>' + (S.form.publishing ? "Publishing Listing…" : "🚀 List on openAW Marketplace") + '</button>' +
            '</div>' +
          '</form>' +
        '</section>' +

        // C. Live Marketplace Showcase
        '<section class="sc-card" aria-label="openAW Marketplace showcase">' +
          '<div class="sc-card-head">' +
            '<span class="sc-card-title">Live Marketplace Showcase <span class="chip" id="scMktCount">' + esc(String(S.marketplace.length)) + '</span></span>' +
            '<span class="sc-card-sub">Apps, awdk Agents, awpack Toolpacks, Skills &amp; aw* Bricks</span>' +
          '</div>' +
          '<div class="sc-card-body">' +
            '<div class="sc-mkt-controls">' +
              '<div class="sc-mkt-search-row">' +
                '<input class="sc-mkt-search" type="search" value="' + esc(S.marketplaceQuery) + '" placeholder="Search Marketplace apps, agents, awpacks, skills, bricks…" data-cact="mkt-search">' +
              '</div>' +
              '<div class="sc-mkt-filters">' +
                '<div class="sc-filter-group" role="group" aria-label="Filter by type">' +
                  [{ id: "all", label: "All" }].concat(LISTING_KINDS).map(function (k) {
                    return '<button type="button" class="entry-depth' + (S.marketplaceKind === k.id ? " on" : "") + '" data-cact="mkt-kind" data-kind="' + esc(k.id) + '">' + esc(k.label) + '</button>';
                  }).join("") +
                '</div>' +
                '<div class="sc-filter-group" role="group" aria-label="Filter by price">' +
                  [
                    { id: "all", label: "All Prices" },
                    { id: "free", label: "Free" },
                    { id: "paid", label: "Paid" },
                  ].map(function (b) {
                    return '<button type="button" class="entry-depth' + (S.marketplaceBilling === b.id ? " on" : "") + '" data-cact="mkt-billing" data-billing="' + esc(b.id) + '">' + esc(b.label) + '</button>';
                  }).join("") +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="sc-mkt-grid" id="scMktGrid">' +
              renderMarketplaceGridHtml(esc) +
            '</div>' +
          '</div>' +
        '</section>' +

        // D. 90/10 Gigs & App Factory Bridge
        '<section class="sc-gigs-bridge" aria-label="openAW Gigs and App Factory turnkey builds">' +
          '<div class="sc-gigs-copy">' +
            '<div class="sc-gigs-head">' +
              '<span>Need a turnkey custom build?</span>' +
              '<span class="chip g">90% Builder / 10% Foundation</span>' +
            '</div>' +
            '<p class="sc-gigs-desc">Launch on openAW Gigs &amp; App Factory — $299–$999 fixed-scope custom apps, agents &amp; awpacks shipped with zero vendor lock-in.</p>' +
          '</div>' +
          '<a class="btn sm sc-gigs-cta" href="https://app.aitherium.com/build" target="_blank" rel="noopener noreferrer">Explore App Factory ↗</a>' +
        '</section>' +

        // E. Revenue & Conversion Funnel Dashboard
        '<section class="sc-card" aria-label="Revenue and conversion funnel dashboard">' +
          '<div class="sc-card-head">' +
            '<span class="sc-card-title">Revenue &amp; Conversion Funnel Dashboard</span>' +
            '<span class="sc-card-sub">Live D1 telemetry &amp; billing ledger</span>' +
          '</div>' +
          '<div class="sc-card-body" id="scRevSlot">' +
            renderRevenueDashboardHtml(esc) +
          '</div>' +
        '</section>' +
      '</div>'
    );
  }

  // ===== 5. getPlanBadgeHtml(esc) =====

  function renderPlanBadgeInner(esc) {
    var ent = S.entitlement;
    if (ent.isPro) {
      var extra = ent.creditsCents >= PRO_BUILD_CREDIT_COST_CENTS ? " · " + formatUsd(ent.creditsCents) : "";
      return '<span class="sc-plan-dot" aria-hidden="true"></span><span>' + esc(ent.planLabel + extra) + '</span>';
    }
    if (ent.creditsCents >= PRO_BUILD_CREDIT_COST_CENTS) {
      return '<span class="sc-plan-dot" aria-hidden="true"></span><span>Credits · ' + esc(formatUsd(ent.creditsCents)) + ' · Top up ↗</span>';
    }
    var quotaTxt = S.plansLoadedAt
      ? ent.dailyBuildsRemaining + "/" + ent.dailyBuildsLimit + " builds left"
      : ent.dailyBuildsLimit + " builds/day";
    return '<span class="sc-plan-dot" aria-hidden="true"></span><span>Free · ' + esc(quotaTxt) + ' · Upgrade ↗</span>';
  }

  function getPlanBadgeClass() {
    var ent = S.entitlement;
    if (ent.isPro) return "sc-plan-badge sc-is-pro";
    if (S.plansLoadedAt && ent.dailyBuildsRemaining <= 2 && ent.creditsCents < PRO_BUILD_CREDIT_COST_CENTS) {
      return "sc-plan-badge sc-is-low";
    }
    return "sc-plan-badge";
  }

  function getPlanBadgeHtml(escFn) {
    var esc = typeof escFn === "function" ? escFn : defaultEsc;
    if (!S.initialized) {
      // Trigger lazy background fetch so badge updates with real quota/credits
      setTimeout(function () {
        if (!S.plansLoadedAt && !S.plansInFlight) {
          fetchPlans(false).then(updatePlanBadgesInDom);
        }
      }, 0);
    }
    return (
      '<button type="button" class="' + getPlanBadgeClass() + '" data-sc-plan-badge="1" data-cact="open-upgrade" data-reason="header_badge" title="View openAW Studio plans, hosted credits, and $0 local self-host">' +
        renderPlanBadgeInner(esc) +
      '</button>'
    );
  }

  function updatePlanBadgesInDom() {
    var nodes = document.querySelectorAll('[data-sc-plan-badge="1"]');
    if (!nodes.length) return;
    var cls = getPlanBadgeClass();
    var inner = renderPlanBadgeInner(defaultEsc);
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].className = cls;
      nodes[i].innerHTML = inner;
    }
  }

  function refreshMonetizeDynamicRegions() {
    var grid = document.getElementById("scMktGrid");
    if (grid) grid.innerHTML = renderMarketplaceGridHtml(defaultEsc);
    var cnt = document.getElementById("scMktCount");
    if (cnt) cnt.textContent = String(S.marketplace.length);
    var revSlot = document.getElementById("scRevSlot");
    if (revSlot) revSlot.innerHTML = renderRevenueDashboardHtml(defaultEsc);
    var split = document.getElementById("scSplitCalc");
    if (split) split.innerHTML = renderSplitCalcHtml(defaultEsc);
  }

  // ===== Actions =====

  function handlePublishSubmit(formEl) {
    if (S.form.publishing) return;
    var built = S.hooks && typeof S.hooks.getBuiltApp === "function" ? S.hooks.getBuiltApp() : null;
    var title = String(S.form.title || (built && built.name) || "").trim();
    var summary = String(S.form.summary || (built && (built.description || built.prompt)) || "").trim();
    var kind = String(S.form.kind || (built && built.kind) || "app").toLowerCase();
    var billing = String(S.form.billing_mode || "monthly").toLowerCase();
    var sku = String(S.form.shop_sku || "").trim();

    if (!title) {
      S.form.error = "Please enter a title for your listing.";
      safeRerender();
      return;
    }

    var priceUsd = 0;
    if (billing === "one_time" || billing === "monthly") {
      priceUsd = Math.round(Number(S.form.price_usd || 0));
      var maxAllowed = billing === "monthly" ? 299 : 499;
      if (!isFinite(priceUsd) || priceUsd < 5 || priceUsd > maxAllowed) {
        S.form.error = "Price must be between $5 and $" + maxAllowed + (billing === "monthly" ? "/mo" : "") + ".";
        safeRerender();
        return;
      }
    }

    var slug = String(S.form.slug || (built && built.slug) || title)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    if (!slug) slug = "studio-app-" + String(Date.now()).slice(-5);

    var connectors = built && Array.isArray(built.connectors) ? built.connectors : [];

    S.form.publishing = true;
    S.form.error = "";
    S.form.lastPublished = null;
    if (formEl) {
      var btn = formEl.querySelector('button[type="submit"]');
      if (btn) { btn.disabled = true; btn.textContent = "Publishing Listing…"; }
    }

    fetch("/api/studio/marketplace", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        slug: slug,
        title: title,
        summary: summary,
        kind: kind,
        billing_mode: billing,
        price_cents: priceUsd * 100,
        price_usd: priceUsd,
        shop_sku: sku || undefined,
        connectors: connectors,
      }),
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          return { ok: r.ok, status: r.status, body: body };
        });
      })
      .then(function (res) {
        S.form.publishing = false;
        if (res.status === 401 || res.status === 403) {
          S.form.error = "Sign in (free) to publish listings to openAW Marketplace.";
          if (S.hooks && typeof S.hooks.requireSignIn === "function") {
            S.hooks.requireSignIn("Marketplace Publishing");
          } else {
            toast("Sign in (free) to publish to openAW Marketplace");
          }
          safeRerender();
          return;
        }
        if (!res.ok) {
          var errMsg =
            (res.body && res.body.error && (res.body.error.message || res.body.error)) ||
            (res.body && res.body.message) ||
            "Could not publish listing (" + res.status + ").";
          S.form.error = String(errMsg);
          toast(S.form.error);
          safeRerender();
          return;
        }
        var listed = normalizeListing((res.body && (res.body.listing || res.body)) || {
          slug: slug,
          title: title,
          summary: summary,
          kind: kind,
          billing_mode: billing,
          price_cents: priceUsd * 100,
          shop_sku: sku,
        });
        S.form.lastPublished = listed;
        S.form.slug = listed ? listed.slug : slug;
        trackFunnel("listing_publish", {
          app_slug: S.form.slug,
          sku_id: (listed && listed.shop_sku) || sku || undefined,
          billing_mode: billing,
          price_cents: priceUsd * 100,
        });
        toast("Published “" + title + "” to openAW Marketplace!");
        return Promise.all([fetchMarketplace(true), fetchRevenue(true)]).then(function () {
          safeRerender();
        });
      })
      .catch(function () {
        S.form.publishing = false;
        S.form.error = "Network error while publishing listing.";
        toast(S.form.error);
        safeRerender();
      });
  }

  function setSyncButtonsBusy(busy) {
    var btns = document.querySelectorAll('[data-cact="sync-entitlements"]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].disabled = Boolean(busy);
      btns[i].textContent = busy ? "Syncing…" : "↻ Sync Purchase / Credits";
    }
  }

  function syncEntitlements() {
    if (S.syncingEntitlements) return Promise.resolve(null);
    S.syncingEntitlements = true;
    setSyncButtonsBusy(true);
    return fetch("/api/studio/entitlements/refresh", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: "{}",
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          return { ok: r.ok, status: r.status, body: body };
        });
      })
      .then(function (res) {
        if (res.status === 401 || res.status === 403) {
          if (S.hooks && typeof S.hooks.requireSignIn === "function") {
            S.hooks.requireSignIn("AitherShop Purchase Sync");
          } else {
            toast("Sign in to sync your AitherShop purchases & credits");
          }
          return null;
        }
        if (!res.ok) {
          var errMsg =
            (res.body && res.body.error && (res.body.error.message || res.body.error)) ||
            (res.body && res.body.message) ||
            "Could not sync purchases (" + res.status + ").";
          toast(String(errMsg));
          return null;
        }
        if (res.body && res.body.entitlement) {
          S.entitlement = normalizeEntitlement({ signed_in: true, entitlement: res.body.entitlement });
        }
        return fetchPlans(true).then(function () {
          updatePlanBadgesInDom();
          var ent = S.entitlement;
          var creditsTxt = ent.creditsCents > 0 ? " · Credits: " + formatUsd(ent.creditsCents, { alwaysDecimals: true }) : "";
          if (res.body && res.body.synced === true) {
            toast("Synced! Plan: " + ent.planLabel + creditsTxt);
          } else if (res.body && res.body.note) {
            toast(String(res.body.note));
          } else {
            toast("Entitlements checked · " + ent.planLabel + creditsTxt);
          }
          if (ent.signedIn) {
            fetchRevenue(true).then(safeRerender);
          } else {
            safeRerender();
          }
          return res.body;
        });
      })
      .catch(function () {
        toast("Network error while syncing AitherShop entitlements.");
        return null;
      })
      .then(function (out) {
        S.syncingEntitlements = false;
        setSyncButtonsBusy(false);
        return out;
      });
  }

  function recordMarketplaceInstall(slug) {
    if (!slug) return Promise.resolve(null);
    return fetch("/api/studio/marketplace/" + encodeURIComponent(slug) + "/install", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ slug: slug }),
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var found = S.marketplace.find(function (x) { return x.slug === slug; });
        if (found) {
          found.installs = data && typeof data.installs === "number" ? data.installs : (found.installs + 1);
          var escSlug = (typeof CSS !== "undefined" && CSS && typeof CSS.escape === "function")
            ? CSS.escape(slug)
            : String(slug).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
          var el = document.querySelector('[data-sc-installs="' + escSlug + '"]');
          if (el) el.textContent = found.installs + " installs";
        }
        return data;
      })
      .catch(function () { return null; });
  }

  // ===== 6. bindDomEvents(hooks) =====

  function bindDomEvents(hooks) {
    if (hooks && typeof hooks === "object") {
      S.hooks = Object.assign({}, S.hooks, hooks);
    }
    if (S.domBound) return;
    S.domBound = true;

    // Capture-phase scrim click so closing Upgrade Modal never collides with app.js scrim handler
    document.addEventListener(
      "click",
      function (e) {
        if (S.modalOpen && e.target && e.target.id === "scrim") {
          e.preventDefault();
          e.stopImmediatePropagation();
          closeUpgradeModal();
        }
      },
      true
    );

    // Delegated clicks for data-cact
    document.addEventListener("click", function (e) {
      var el = e.target && e.target.closest ? e.target.closest("[data-cact]") : null;
      if (!el) return;
      var act = el.getAttribute("data-cact");
      if (!act) return;

      if (act === "open-upgrade") {
        e.preventDefault();
        openUpgradeModal({
          reason: el.getAttribute("data-reason") || "button",
          recommended_sku: el.getAttribute("data-sku") || "",
          title: el.getAttribute("data-title") || "",
          model: el.getAttribute("data-model") || "",
          connector: el.getAttribute("data-connector") || "",
          app_slug: el.getAttribute("data-slug") || "",
        });
        return;
      }

      if (act === "close-modal") {
        e.preventDefault();
        closeUpgradeModal();
        return;
      }

      if (act === "select-credits") {
        e.preventDefault();
        var skuId = el.getAttribute("data-sku");
        var pack = getCanonicalSku(skuId);
        if (skuId && pack && CREDIT_SKU_IDS.indexOf(skuId) >= 0) {
          S.selectedCreditSku = skuId;
          var modal = document.getElementById("modal");
          if (modal) {
            modal.querySelectorAll('[data-cact="select-credits"]').forEach(function (b) {
              b.classList.toggle("on", b.getAttribute("data-sku") === skuId);
            });
            var priceEl = modal.querySelector("#scCreditPrice");
            if (priceEl) priceEl.textContent = "$" + pack.price_usd;
            var ctaEl = modal.querySelector("#scCreditCta");
            if (ctaEl) {
              ctaEl.setAttribute("href", pack.shop_url);
              ctaEl.setAttribute("data-sku", pack.id);
              ctaEl.textContent = pack.cta;
            }
          }
        }
        return;
      }

      if (act === "checkout") {
        var sku = el.getAttribute("data-sku") || "";
        var slug = el.getAttribute("data-slug") || (S.modalCtx && S.modalCtx.appSlug) || "";
        trackFunnel("checkout_click", {
          sku_id: sku || undefined,
          app_slug: slug || undefined,
          reason: (S.modalCtx && S.modalCtx.reason) || "direct",
        });
        // If triggered from a <button> instead of <a>, open verified AitherShop URL safely
        if (el.tagName !== "A") {
          e.preventDefault();
          var targetUrl = safeShopUrl(el.getAttribute("data-url"), sku);
          window.open(targetUrl, "_blank", "noopener,noreferrer");
        }
        return;
      }

      if (act === "copy-selfhost") {
        e.preventDefault();
        copyText(SELF_HOST_CMD, "Copied: " + SELF_HOST_CMD);
        return;
      }

      if (act === "copy-listing-url") {
        e.preventDefault();
        copyText(el.getAttribute("data-url") || "", "Listing link copied");
        return;
      }

      if (act === "refresh-commerce") {
        e.preventDefault();
        toast("Refreshing plans, marketplace & revenue…");
        init({ force: true });
        return;
      }

      if (act === "sync-entitlements") {
        e.preventDefault();
        syncEntitlements();
        return;
      }

      if (act === "set-billing") {
        e.preventDefault();
        var nextMode = el.getAttribute("data-mode");
        if (["free", "one_time", "monthly", "quote"].indexOf(nextMode) >= 0) {
          S.form.billing_mode = nextMode;
          if (nextMode === "monthly" && S.form.price_usd > 299) S.form.price_usd = 29;
          if ((nextMode === "one_time" || nextMode === "monthly") && S.form.price_usd < 5) S.form.price_usd = 29;
          S.form.error = "";
          if (S.hooks && typeof S.hooks.rerender === "function") {
            S.hooks.rerender();
          } else {
            refreshMonetizeDynamicRegions();
          }
        }
        return;
      }

      if (act === "set-buyers") {
        e.preventDefault();
        var n = Number(el.getAttribute("data-n") || 100);
        if (isFinite(n) && n > 0) {
          S.form.buyers_est = n;
          var splitEl = document.getElementById("scSplitCalc");
          if (splitEl) splitEl.innerHTML = renderSplitCalcHtml(defaultEsc);
        }
        return;
      }

      if (act === "mkt-kind") {
        e.preventDefault();
        S.marketplaceKind = el.getAttribute("data-kind") || "all";
        var root = document.getElementById("scMonetizeRoot");
        if (root) {
          root.querySelectorAll('[data-cact="mkt-kind"]').forEach(function (b) {
            b.classList.toggle("on", b.getAttribute("data-kind") === S.marketplaceKind);
          });
        }
        var grid = document.getElementById("scMktGrid");
        if (grid) grid.innerHTML = renderMarketplaceGridHtml(defaultEsc);
        return;
      }

      if (act === "mkt-billing") {
        e.preventDefault();
        S.marketplaceBilling = el.getAttribute("data-billing") || "all";
        var root2 = document.getElementById("scMonetizeRoot");
        if (root2) {
          root2.querySelectorAll('[data-cact="mkt-billing"]').forEach(function (b) {
            b.classList.toggle("on", b.getAttribute("data-billing") === S.marketplaceBilling);
          });
        }
        var grid2 = document.getElementById("scMktGrid");
        if (grid2) grid2.innerHTML = renderMarketplaceGridHtml(defaultEsc);
        return;
      }

      if (act === "remix-listing") {
        e.preventDefault();
        var rSlug = el.getAttribute("data-slug") || "";
        var listing = S.marketplace.find(function (x) { return x.slug === rSlug; }) || null;
        trackFunnel("remix_click", {
          app_slug: rSlug || undefined,
          sku_id: (listing && listing.shop_sku) || undefined,
        });
        recordMarketplaceInstall(rSlug);
        if (S.hooks && typeof S.hooks.onRemixSlug === "function") {
          S.hooks.onRemixSlug(rSlug, listing);
        } else {
          toast("Opening remix for " + rSlug + "…");
        }
        return;
      }

      if (act === "install-listing") {
        e.preventDefault();
        var iSlug = el.getAttribute("data-slug") || "";
        var iItem = S.marketplace.find(function (x) { return x.slug === iSlug; }) || null;
        recordMarketplaceInstall(iSlug).then(function () {
          toast("Installed " + ((iItem && iItem.title) || iSlug) + "!");
          if (S.hooks && typeof S.hooks.onRemixSlug === "function" && iItem && !iItem.featured) {
            S.hooks.onRemixSlug(iSlug, iItem);
          }
        });
        return;
      }
    });

    // Delegated input/change handlers (never lose input focus!)
    function onFieldUpdate(e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      var act = el.getAttribute("data-cact");
      if (!act) return;

      if (act === "form-title") {
        S.form.title = el.value;
      } else if (act === "form-summary") {
        S.form.summary = el.value;
      } else if (act === "form-kind") {
        S.form.kind = el.value;
      } else if (act === "form-sku") {
        S.form.shop_sku = el.value;
      } else if (act === "form-price") {
        var parsed = Number(el.value);
        S.form.price_usd = isFinite(parsed) && parsed >= 0 ? parsed : 0;
        var splitEl = document.getElementById("scSplitCalc");
        if (splitEl) splitEl.innerHTML = renderSplitCalcHtml(defaultEsc);
      } else if (act === "mkt-search") {
        S.marketplaceQuery = el.value;
        var grid = document.getElementById("scMktGrid");
        if (grid) grid.innerHTML = renderMarketplaceGridHtml(defaultEsc);
      }
    }

    document.addEventListener("input", onFieldUpdate);
    document.addEventListener("change", onFieldUpdate);

    // Delegated form submit
    document.addEventListener("submit", function (e) {
      var form = e.target;
      if (!form || !form.getAttribute) return;
      if (form.getAttribute("data-cact") === "publish-listing-form") {
        e.preventDefault();
        handlePublishSubmit(form);
      }
    });

    // Escape key closes Upgrade Modal cleanly
    document.addEventListener(
      "keydown",
      function (e) {
        if (e.key === "Escape" && S.modalOpen) {
          e.preventDefault();
          e.stopPropagation();
          closeUpgradeModal();
        }
      },
      true
    );
  }

  // Expose public API contract on window.__openawStudioCommerce
  window.__openawStudioCommerce = {
    init: init,
    trackFunnel: trackFunnel,
    openUpgradeModal: openUpgradeModal,
    closeUpgradeModal: closeUpgradeModal,
    renderMonetizeTab: renderMonetizeTab,
    getPlanBadgeHtml: getPlanBadgeHtml,
    bindDomEvents: bindDomEvents,
    syncEntitlements: syncEntitlements,
    // Read-only helpers for integrator convenience
    isModalOpen: function () { return S.modalOpen; },
    getState: function () {
      return {
        entitlement: Object.assign({}, S.entitlement),
        marketplaceCount: S.marketplace.length,
        hasRevenue: Boolean(S.revenue),
        modalOpen: S.modalOpen,
      };
    },
    getShopUrlForSku: function (skuId) {
      var id = String(skuId || "").trim();
      var canonical = getCanonicalSku(id);
      if (canonical) return canonical.shop_url;
      var conn = getConnectorSku(id);
      if (conn && conn.shop_url) {
        return safeShopUrl(conn.shop_url, "aither_pass_monthly");
      }
      return CANONICAL_SKUS.aither_pass_monthly.shop_url;
    },
  };
})();
