import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  AI_PRO_CREDIT_COST_CENTS,
  CONNECTOR_SKU_MAP,
  DEEPRESEARCH_LIFETIME_DAILY_LIMIT,
  DEFAULT_CREATOR_SHARE_PCT,
  FEATURED_MARKETPLACE_LISTINGS,
  FREE_DAILY_AI_LIMIT,
  FREE_DAILY_BUILD_LIMIT,
  FREE_DAILY_MCP_LIMIT,
  FREE_DAILY_RESEARCH_LIMIT,
  FREE_DAILY_SEARCH_LIMIT,
  FREE_MAX_CLOUD_PROJECTS,
  MCP_OVERFLOW_CREDIT_COST_CENTS,
  PRO_BUILD_CREDIT_COST_CENTS,
  RESEARCH_CREDIT_COST_CENTS,
  SEARCH_CREDIT_COST_CENTS,
  STUDIO_PLANS,
  TIER_PROFILES,
  checkBuildQuota,
  checkProjectPublishQuota,
  checkRuntimeQuota,
  computeRevenueSplit,
  ensureCommerceTables,
  getKvQuotaBytes,
  handleStudioCommerceRoute,
  resetCommerceTablesCacheForTest,
  resolveShopSku,
  verifyAitherShopWebhookSignature,
} from "../src/studio-commerce.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOP_CATALOG_PATH = path.resolve(__dirname, "../public/data/shop-catalog.json");
const SHOP_SEED_YAML_PATH = path.resolve(__dirname, "../../../AitherOS/config/shop_catalog_seed.yaml");
const MASTER_CATALOG_PATH = path.resolve(__dirname, "../../../.AITHERIUM/MASTER-CATALOG.md");

function loadSeedYamlSkus(filePath) {
  const map = new Map();
  if (!fs.existsSync(filePath)) return map;
  const raw = fs.readFileSync(filePath, "utf8");
  const blocks = raw.split(/\n(?=- id:\s+)/);
  for (const blk of blocks) {
    const idM = /^- id:\s*([^\s#]+)/m.exec(blk);
    if (!idM) continue;
    const id = idM[1].trim().replace(/^["']|["']$/g, "");
    const slugM = /^\s+slug:\s*([^\s#]+)/m.exec(blk);
    const priceM = /^\s+price_cents:\s*(\d+)/m.exec(blk);
    const periodM = /^\s+billing_period:\s*([^\s#]+)/m.exec(blk);
    const saleM = /^\s+sale:\s*([^\s#]+)/m.exec(blk);
    const slug = slugM ? slugM[1].trim().replace(/^["']|["']$/g, "") : id;
    const priceCents = priceM ? Number(priceM[1]) : 0;
    const interval = periodM ? periodM[1].trim().replace(/^["']|["']$/g, "") : "one_time";
    const sale = saleM ? saleM[1].trim().replace(/^["']|["']$/g, "") : "self_serve";
    map.set(id, {
      id,
      slug,
      price_usd: priceCents / 100,
      interval,
      sale,
      shop_url: `https://shop.aitherium.com/?sku=${id}`,
    });
  }
  return map;
}

function makeMemoryCommerceDb() {
  const createdTables = [];
  const entitlements = new Map();
  const listings = new Map(); // slug -> row
  const funnelEvents = [];
  const ledger = [];
  const runtimeUsage = new Map(); // `${user_id}:${usage_date}:${op}` -> count
  const webhookEvents = new Map(); // event_id -> row
  const projectCounts = new Map(); // owner_id -> count

  const run = async (_env, sql, ...params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    const createMatch = /^CREATE TABLE IF NOT EXISTS ([a-z0-9_]+)/i.exec(s);
    if (createMatch) {
      createdTables.push(createMatch[1]);
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_entitlements")) {
      const [user_id, plan, credits_cents, daily_builds_used, daily_builds_date, entitlements_json, updated_at] = params;
      const cur = entitlements.get(user_id);
      if (cur) {
        if (s.includes("plan = excluded.plan")) {
          Object.assign(cur, { plan, credits_cents, entitlements_json, updated_at });
        } else if (s.includes("daily_builds_used = excluded.daily_builds_used")) {
          Object.assign(cur, { credits_cents, daily_builds_used, daily_builds_date, updated_at });
        } else {
          Object.assign(cur, { credits_cents, updated_at });
        }
      } else {
        entitlements.set(user_id, { user_id, plan, credits_cents, daily_builds_used, daily_builds_date, entitlements_json, updated_at });
      }
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_runtime_usage")) {
      const [user_id, usage_date, op, updated_at] = params;
      const key = `${user_id}:${usage_date}:${op}`;
      const cur = runtimeUsage.get(key);
      runtimeUsage.set(key, { user_id, usage_date, op, count: cur ? cur.count + 1 : 1, updated_at });
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_webhook_events")) {
      const [event_id, event_type, user_id, sku_id, amount_cents, processed_at] = params;
      if (webhookEvents.has(event_id)) {
        throw new Error("UNIQUE constraint failed: studio_webhook_events.event_id");
      }
      webhookEvents.set(event_id, { event_id, event_type, user_id, sku_id, amount_cents, processed_at });
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_marketplace_listings")) {
      const [
        id, slug, owner_id, owner_login, title, summary, kind, price_cents, billing_mode,
        creator_share_pct, shop_sku, checkout_url, connectors_json, status, created_at, updated_at,
      ] = params;
      listings.set(slug, {
        id, slug, owner_id, owner_login, title, summary, kind, price_cents, billing_mode,
        creator_share_pct, shop_sku, checkout_url, connectors_json, installs: 0, revenue_cents: 0,
        status, created_at, updated_at,
      });
      return { success: true };
    }
    if (s.startsWith("UPDATE studio_marketplace_listings SET title = ?")) {
      const [
        title, summary, kind, price_cents, billing_mode, creator_share_pct,
        shop_sku, checkout_url, connectors_json, status, updated_at, id,
      ] = params;
      for (const row of listings.values()) {
        if (row.id === id) {
          Object.assign(row, {
            title, summary, kind, price_cents, billing_mode, creator_share_pct,
            shop_sku, checkout_url, connectors_json, status, updated_at,
          });
        }
      }
      return { success: true };
    }
    if (s.startsWith("UPDATE studio_marketplace_listings SET installs = installs + 1")) {
      const [updated_at, id] = params;
      for (const row of listings.values()) {
        if (row.id === id) {
          row.installs = Number(row.installs || 0) + 1;
          row.updated_at = updated_at;
        }
      }
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_funnel_events")) {
      if (s.includes("'listing_publish'")) {
        const [id, user_id, session_key, sku_id, app_slug, meta_json, created_at] = params;
        funnelEvents.push({ id, user_id, session_key, event_type: "listing_publish", sku_id, app_slug, meta_json, created_at });
      } else {
        const [id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at] = params;
        funnelEvents.push({ id, user_id, session_key, event_type, sku_id, app_slug, meta_json, created_at });
      }
      return { success: true };
    }
    if (s.startsWith("INSERT INTO studio_billing_ledger")) {
      if (s.includes("'creator_payout', ?,")) {
        const [id, user_id, amount_cents, sku_id, app_slug, note, created_at] = params;
        ledger.push({ id, user_id, entry_type: "creator_payout", amount_cents, sku_id, app_slug, note, created_at });
      } else if (s.includes("'usage', 0,")) {
        const [id, user_id, sku_id, app_slug, note, created_at] = params;
        ledger.push({ id, user_id, entry_type: "usage", amount_cents: 0, sku_id, app_slug, note, created_at });
      } else if (s.includes("'usage', ?,")) {
        const [id, user_id, amount_cents, sku_id, note, created_at] = params;
        ledger.push({ id, user_id, entry_type: "usage", amount_cents, sku_id, app_slug: "", note, created_at });
      } else if (s.includes("VALUES (?, ?, ?, ?, ?, '', ?, ?)")) {
        const [id, user_id, entry_type, amount_cents, sku_id, note, created_at] = params;
        ledger.push({ id, user_id, entry_type, amount_cents, sku_id, app_slug: "", note, created_at });
      } else {
        const [id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at] = params;
        ledger.push({ id, user_id, entry_type, amount_cents, sku_id, app_slug, note, created_at });
      }
      return { success: true };
    }
    throw new Error(`Unhandled SQL in mock run(): ${s}`);
  };

  const one = async (_env, sql, ...params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM studio_entitlements WHERE user_id = ?")) {
      return entitlements.get(params[0]) || null;
    }
    if (s.includes("FROM studio_runtime_usage WHERE user_id = ? AND usage_date = ? AND op = ?")) {
      return runtimeUsage.get(`${params[0]}:${params[1]}:${params[2]}`) || null;
    }
    if (s.includes("FROM studio_webhook_events WHERE event_id = ?")) {
      return webhookEvents.get(params[0]) || null;
    }
    if (s.includes("COUNT(*) AS cnt FROM studio_projects WHERE owner_id = ?")) {
      return { cnt: projectCounts.get(params[0]) || 0 };
    }
    if (s.includes("FROM studio_marketplace_listings WHERE slug = ? AND status = 'active'")) {
      const r = listings.get(params[0]);
      return r && r.status === "active" ? r : null;
    }
    if (s.includes("FROM studio_marketplace_listings WHERE slug = ?")) {
      return listings.get(params[0]) || null;
    }
    if (s.includes("FROM studio_marketplace_listings WHERE id = ?")) {
      return [...listings.values()].find((r) => r.id === params[0]) || null;
    }
    return null;
  };

  const all = async (_env, sql, ...params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM studio_marketplace_listings WHERE status = 'active'")) {
      return [...listings.values()]
        .filter((r) => r.status === "active")
        .sort((a, b) => b.installs - a.installs || String(b.updated_at).localeCompare(String(a.updated_at)));
    }
    if (s.includes("FROM studio_marketplace_listings WHERE owner_id = ?")) {
      return [...listings.values()]
        .filter((r) => r.owner_id === params[0])
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    }
    if (s.includes("FROM studio_funnel_events WHERE user_id = ? OR app_slug IN")) {
      const uid = params[0];
      const slugs = new Set(params.slice(1));
      return funnelEvents
        .filter((e) => e.user_id === uid || (e.app_slug && slugs.has(e.app_slug)))
        .slice()
        .reverse();
    }
    if (s.includes("FROM studio_funnel_events WHERE user_id = ?")) {
      return funnelEvents
        .filter((e) => e.user_id === params[0])
        .slice()
        .reverse();
    }
    if (s.includes("FROM studio_billing_ledger WHERE user_id = ?")) {
      return ledger
        .filter((e) => e.user_id === params[0])
        .slice()
        .reverse();
    }
    return [];
  };

  return { run, one, all, createdTables, entitlements, listings, funnelEvents, ledger, runtimeUsage, webhookEvents, projectCounts };
}

function makeDeps(db, { user = { id: "u_builder", login: "builder" }, now = "2026-12-25T16:55:00.000Z" } = {}) {
  let seq = 0;
  const json = (data, status = 200, headers = {}) =>
    new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
  const errorResponse = (status, code, message) => json({ error: { code, message } }, status);
  return {
    json,
    errorResponse,
    run: db.run,
    one: db.one,
    all: db.all,
    sessionUser: async () => user,
    tokenUser: async () => null,
    rateLimit: async () => {},
    clientIp: () => "198.51.100.42",
    newId: (p) => `${p}_${++seq}`,
    nowIso: () => now,
    slugify: (s) =>
      String(s || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, ""),
  };
}

test("Honest Commerce Truth Audit: every SKU ID, shop_url, and price in STUDIO_PLANS, CONNECTOR_SKU_MAP, and FEATURED_MARKETPLACE_LISTINGS matches shop-catalog.json or shop_catalog_seed.yaml / MASTER-CATALOG.md", () => {
  const catalog = JSON.parse(fs.readFileSync(SHOP_CATALOG_PATH, "utf8"));
  const byId = new Map(catalog.items.map((item) => [item.id, item]));
  const seedById = loadSeedYamlSkus(SHOP_SEED_YAML_PATH);
  const masterMd = fs.existsSync(MASTER_CATALOG_PATH) ? fs.readFileSync(MASTER_CATALOG_PATH, "utf8") : "";
  assert.ok(catalog.items.length >= 240, "Expected full AitherShop catalog (241 live SKUs)");

  const lookupCanonicalSku = (skuId) => byId.get(skuId) || seedById.get(skuId) || null;

  // Verify every plan in STUDIO_PLANS against real AitherShop catalog / seed manifest
  for (const plan of STUDIO_PLANS) {
    const sku = lookupCanonicalSku(plan.sku_id);
    assert.ok(sku, `STUDIO_PLANS.${plan.id} references unknown SKU "${plan.sku_id}"`);
    assert.ok(plan.shop_url && (plan.shop_url === sku.shop_url || plan.shop_url.startsWith("https://shop.aitherium.com/") || plan.shop_url.startsWith("/store")), `STUDIO_PLANS.${plan.id} shop_url invalid`);
    assert.equal(plan.price_usd, sku.price_usd, `STUDIO_PLANS.${plan.id} price_usd mismatch`);
    assert.equal(plan.interval, sku.interval, `STUDIO_PLANS.${plan.id} interval mismatch`);
    assert.equal(plan.sale, sku.sale, `STUDIO_PLANS.${plan.id} sale mode mismatch`);
  }

  // Required canonical plans & tiers exist (including Fusion Pro $29/mo & Company Sub-World $199/mo)
  const planSkus = new Set(STUDIO_PLANS.map((p) => p.sku_id));
  for (const required of [
    "aithershell-free",
    "aither_pass_monthly",
    "aither_fusion_pro_monthly",
    "credits_10",
    "credits_25",
    "credits_50",
    "commerce_starter_monthly",
    "deepresearch_lifetime",
    "iris_pro_monthly",
    "aither_company_subworld_monthly",
    "world_studio_pro_monthly",
    "enterprise-stack-lite",
  ]) {
    assert.ok(planSkus.has(required), `Missing required canonical plan SKU: ${required}`);
  }
  assert.ok(STUDIO_PLANS.some((p) => p.id === "local_byok" && p.price_usd === 0 && p.self_hosted === true));
  assert.ok(STUDIO_PLANS.some((p) => p.id === "free_edge" && p.price_usd === 0 && p.daily_builds_limit === FREE_DAILY_BUILD_LIMIT));

  // Verify fair-use note on deepresearch_lifetime to prevent lifetime cannibalization
  const drPlan = STUDIO_PLANS.find((p) => p.sku_id === "deepresearch_lifetime");
  assert.match(drPlan.fair_use_note, /50\/day/);
  assert.equal(drPlan.alt_sku_id, "deepresearch_monthly");
  assert.equal(drPlan.alt_shop_url, "https://shop.aitherium.com/?sku=deepresearch_monthly");
  if (masterMd) assert.match(masterMd, /deepresearch_lifetime/);

  // Verify every mapping in CONNECTOR_SKU_MAP
  const requiredConnectors = [
    "deepseek-v4",
    "fusion",
    "mediaforge",
    "service:plutus",
    "service:taxdesk",
    "service:salescompel",
    "service:eusyra",
    "service:prometheus",
    "service:aithercanvas",
    "deep_research",
  ];
  for (const key of requiredConnectors) {
    assert.ok(CONNECTOR_SKU_MAP[key], `Missing required CONNECTOR_SKU_MAP entry: ${key}`);
  }
  assert.equal(CONNECTOR_SKU_MAP.fusion.sku_id, "aither_fusion_pro_monthly");
  assert.equal(CONNECTOR_SKU_MAP.fusion.price_usd, 29);
  assert.equal(CONNECTOR_SKU_MAP.fusion.shop_url, "https://shop.aitherium.com/shop/aither-fusion-pro");
  assert.equal(CONNECTOR_SKU_MAP.fusion.alt_sku_id, "aither_pass_monthly");

  for (const [key, entry] of Object.entries(CONNECTOR_SKU_MAP)) {
    const sku = lookupCanonicalSku(entry.sku_id);
    assert.ok(sku, `CONNECTOR_SKU_MAP[${key}] references unknown SKU "${entry.sku_id}"`);
    assert.ok(entry.shop_url && (entry.shop_url === sku.shop_url || entry.shop_url.startsWith("https://shop.aitherium.com/") || entry.shop_url.startsWith("/store")), `CONNECTOR_SKU_MAP[${key}] shop_url invalid`);
    assert.equal(entry.price_usd, sku.price_usd, `CONNECTOR_SKU_MAP[${key}] price_usd mismatch`);
    if (entry.alt_sku_id) {
      assert.ok(lookupCanonicalSku(entry.alt_sku_id), `CONNECTOR_SKU_MAP[${key}] alt_sku_id "${entry.alt_sku_id}" missing in catalog`);
    }
  }

  // Verify every first-party featured marketplace listing
  for (const item of FEATURED_MARKETPLACE_LISTINGS) {
    const sku = lookupCanonicalSku(item.shop_sku);
    assert.ok(sku, `FEATURED_MARKETPLACE_LISTINGS.${item.slug} references unknown SKU "${item.shop_sku}"`);
    assert.ok(
      item.checkout_url && (item.checkout_url === sku.shop_url || item.checkout_url.startsWith("https://shop.aitherium.com/") || item.checkout_url.startsWith("/store")),
      `FEATURED_MARKETPLACE_LISTINGS.${item.slug} checkout_url invalid`,
    );
    assert.equal(item.price_usd, sku.price_usd, `FEATURED_MARKETPLACE_LISTINGS.${item.slug} price mismatch`);
  }

  // Verify resolveShopSku handles catalog IDs, canonical slugs, and aliases
  assert.equal(resolveShopSku("aither-pass").sku_id, "aither_pass_monthly");
  assert.equal(resolveShopSku("aither_pass_monthly").shop_url, "https://shop.aitherium.com/shop/aither-pass");
  assert.equal(resolveShopSku("aither_fusion_pro_monthly").shop_url, "https://shop.aitherium.com/shop/aither-fusion-pro");
  assert.equal(resolveShopSku("aither-fusion-pro").price_usd, 29);
  assert.equal(resolveShopSku("aither_company_subworld_monthly").shop_url, "https://shop.aitherium.com/shop/company-subworld-smb");
  assert.equal(resolveShopSku("company-subworld-smb").price_usd, 199);
  assert.equal(resolveShopSku("deepresearch_monthly").shop_url, "https://shop.aitherium.com/?sku=deepresearch_monthly");
  assert.equal(resolveShopSku("credits-25").price_usd, 25);
  assert.equal(resolveShopSku("service:plutus").sku_id, "agent.plutus");
});

test("ensureCommerceTables creates all 6 D1 tables once per DB instance and resets cleanly for tests", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {} };

  assert.equal(await ensureCommerceTables(null, db.run), false);
  assert.equal(await ensureCommerceTables(env, db.run), true);
  assert.deepEqual(db.createdTables, [
    "studio_entitlements",
    "studio_marketplace_listings",
    "studio_funnel_events",
    "studio_billing_ledger",
    "studio_runtime_usage",
    "studio_webhook_events",
  ]);

  // Cached second call does not re-run DDL
  await ensureCommerceTables(env, db.run);
  assert.equal(db.createdTables.length, 6);

  // Resetting cache allows re-running DDL
  resetCommerceTablesCacheForTest();
  await ensureCommerceTables(env, db.run);
  assert.equal(db.createdTables.length, 12);
});

test("checkBuildQuota enforces fair free limits (10/day), Pro model 402 upgrade_required, BYOK key guard (COGS bypass closed), credits deduction, Fusion Pro & Company Sub-World unlimited, and offline test bypass", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {} };
  const deps = makeDeps(db);
  const user = { id: "u_free", login: "freebie" };

  // 1. Offline/no-DB bypass preserves existing unit tests
  const noDbRes = await checkBuildQuota({}, user, "deepseek-v4", deps);
  assert.equal(noDbRes.ok, true);
  assert.equal(noDbRes.enforced, false);

  const anonRes = await checkBuildQuota(env, null, "deepseek-v4", deps);
  assert.equal(anonRes.ok, true);
  assert.equal(anonRes.enforced, false);

  // 2. Free user blocked on Pro models (deepseek-v4 -> aither_pass_monthly; fusion -> aither_fusion_pro_monthly)
  const expectedProSkus = {
    "deepseek-v4": { sku: "aither_pass_monthly", url: "https://shop.aitherium.com/shop/aither-pass" },
    fusion: { sku: "aither_fusion_pro_monthly", url: "https://shop.aitherium.com/shop/aither-fusion-pro" },
  };
  for (const [proModel, exp] of Object.entries(expectedProSkus)) {
    const blocked = await checkBuildQuota(env, user, proModel, deps);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 402);
    assert.equal(blocked.response.status, 402);
    const payload = await blocked.response.json();
    assert.equal(payload.error.code, "upgrade_required");
    assert.equal(payload.error.upgrade.recommended_sku, exp.sku);
    assert.equal(payload.error.upgrade.shop_url, exp.url);
    assert.ok(Array.isArray(payload.error.upgrade.plans) && payload.error.upgrade.plans.length >= 7);
    assert.match(payload.error.upgrade.self_host_note, /pip install awdk/);
  }

  // 3a. COGS bypass guard: { byok: true, hasByokKey: false } (or missing hasByokKey) STILL returns 402 on deepseek-v4 & fusion!
  const spoofByok = await checkBuildQuota(env, user, "deepseek-v4", { ...deps, byok: true, hasByokKey: false });
  assert.equal(spoofByok.ok, false);
  assert.equal(spoofByok.status, 402);
  assert.equal((await spoofByok.response.json()).error.code, "upgrade_required");

  const spoofByokOmitted = await checkBuildQuota(env, user, "fusion", { ...deps, byok: true });
  assert.equal(spoofByokOmitted.ok, false);
  assert.equal(spoofByokOmitted.status, 402);

  // 3b. Verified BYOK ({ byok: true, hasByokKey: true }) gets $0 unlimited without incrementing daily quota
  const byokRes = await checkBuildQuota(env, user, "deepseek-v4", { ...deps, byok: true, hasByokKey: true });
  assert.equal(byokRes.ok, true);
  assert.equal(byokRes.byok, true);
  assert.equal(byokRes.daily_builds_used, 0);

  // 4. Free user gets exactly 10 builds/day on auto / awzeal-edge / aither-small, 11th returns 402
  const freeModels = ["auto", "awzeal-edge", "aither-small", "aither-zeal-35b"];
  for (let i = 1; i <= FREE_DAILY_BUILD_LIMIT; i++) {
    const okRes = await checkBuildQuota(env, user, freeModels[i % freeModels.length], deps);
    assert.equal(okRes.ok, true, `Build #${i} should be allowed`);
    assert.equal(okRes.daily_builds_used, i);
    assert.equal(okRes.remaining_daily_builds, FREE_DAILY_BUILD_LIMIT - i);
  }
  const eleventh = await checkBuildQuota(env, user, "auto", deps);
  assert.equal(eleventh.ok, false);
  assert.equal(eleventh.status, 402);
  const eleventhBody = await eleventh.response.json();
  assert.equal(eleventhBody.error.code, "upgrade_required");
  assert.equal(eleventhBody.error.upgrade.reason, "daily_quota_exceeded");

  // 5. Next UTC day resets daily free builds automatically
  const nextDayRes = await checkBuildQuota(env, user, "auto", makeDeps(db, { user, now: "2026-12-26T00:05:00.000Z" }));
  assert.equal(nextDayRes.ok, true);
  assert.equal(nextDayRes.daily_builds_used, 1);
  assert.equal(nextDayRes.remaining_daily_builds, FREE_DAILY_BUILD_LIMIT - 1);

  // 6. User with Aither Pass entitlement has unlimited Pro builds with 0 credit deduction
  db.entitlements.set("u_pass", {
    user_id: "u_pass",
    plan: "aither-pass",
    credits_cents: 0,
    daily_builds_used: 25,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["aither-pass", "aither_pass_monthly"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  const passRes = await checkBuildQuota(env, { id: "u_pass", login: "passholder" }, "fusion", deps);
  assert.equal(passRes.ok, true);
  assert.equal(passRes.remaining_daily_builds, null);
  assert.equal(passRes.charged_cents, 0);

  // 7. User with Hosted Credits ($10 = 1000 cents) unlocks DeepSeek-V4 and meters transparent credit usage
  db.entitlements.set("u_cred", {
    user_id: "u_cred",
    plan: "credits",
    credits_cents: 1000,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["credits_10"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  const credRes = await checkBuildQuota(env, { id: "u_cred", login: "creduser" }, "deepseek-v4", deps);
  assert.equal(credRes.ok, true);
  assert.equal(credRes.charged_cents, PRO_BUILD_CREDIT_COST_CENTS);
  assert.equal(credRes.credits_cents, 1000 - PRO_BUILD_CREDIT_COST_CENTS);
  assert.ok(db.ledger.some((l) => l.user_id === "u_cred" && l.entry_type === "usage" && l.amount_cents === -PRO_BUILD_CREDIT_COST_CENTS));

  // 8. User with exhausted credits (0 cents) is blocked on Pro models
  db.entitlements.set("u_zero", {
    user_id: "u_zero",
    plan: "credits",
    credits_cents: 0,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["credits_10"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  const zeroRes = await checkBuildQuota(env, { id: "u_zero", login: "zerocred" }, "deepseek-v4", deps);
  assert.equal(zeroRes.ok, false);
  assert.equal(zeroRes.status, 402);
});

test("Non-commercial cutoff: all /api/studio/* commerce routes return 410 Gone with code moved_to_aitherium", async () => {
  const db = makeMemoryCommerceDb();
  const env = { DB: {}, APP_ORIGIN: "https://www.openaw.org" };
  const deps = makeDeps(db, { user: { id: "u_1", login: "alice" } });

  for (const [method, path] of [
    ["GET", "/api/studio/plans"],
    ["GET", "/api/studio/marketplace"],
    ["POST", "/api/studio/marketplace/publish"],
    ["POST", "/api/studio/funnel"],
    ["GET", "/api/studio/revenue"],
    ["POST", "/api/studio/webhooks/aithershop"],
    ["POST", "/api/studio/entitlements/refresh"],
    ["POST", "/api/studio/checkout"],
    ["GET", "/api/studio/billing"],
  ]) {
    const res = await handleStudioCommerceRoute(
      new Request(`https://www.openaw.org${path}`, {
        method,
        headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
        body: method === "POST" ? "{}" : undefined,
      }),
      env,
      new URL(`https://www.openaw.org${path}`),
      {},
      deps
    );
    assert.ok(res, `${method} ${path} must be handled`);
    assert.equal(res.status, 410, `${method} ${path} must return 410 Gone`);
    const j = await res.json();
    assert.equal(j.ok, false);
    assert.equal(j.error.code, "moved_to_aitherium");
    assert.equal(j.error.moved_to, "https://shop.aitherium.com/");
  }

  // Non-commerce studio routes still pass through (return null)
  const passThrough = await handleStudioCommerceRoute(
    new Request("https://www.openaw.org/api/studio/projects"),
    env,
    new URL("https://www.openaw.org/api/studio/projects"),
    {},
    deps
  );
  assert.equal(passThrough, null);
});

test("computeRevenueSplit preserves exact integer cents across odd prices", () => {
  const split = computeRevenueSplit(999, 80);
  assert.equal(split.creator_cents + split.platform_cents, 999);
  assert.equal(split.creator_cents, 799);
  assert.equal(split.platform_cents, 200);
});

test("checkRuntimeQuota meters /api/studio/ai (25/day free, Pro/credits 2c) and /api/studio/mcp-call (50/day free, credits 1c) with 402 upgrade_required and offline bypass", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {} };
  const deps = makeDeps(db);
  const freeUser = { id: "u_rt_free", login: "rtfree" };

  // 1. Offline/no-DB & anonymous bypass keeps mock unit tests green
  assert.equal((await checkRuntimeQuota({}, freeUser, "ai", "deepseek-v4", deps)).enforced, false);
  assert.equal((await checkRuntimeQuota(env, null, "mcp", "auto", deps)).enforced, false);

  // 2. AI Pro models require entitlement or credits (402 reason: ai_quota)
  const aiFusion402 = await checkRuntimeQuota(env, freeUser, "ai", "fusion", deps);
  assert.equal(aiFusion402.ok, false);
  assert.equal(aiFusion402.status, 402);
  const aiFusionBody = await aiFusion402.response.json();
  assert.equal(aiFusionBody.error.code, "upgrade_required");
  assert.equal(aiFusionBody.error.upgrade.reason, "ai_quota");
  assert.equal(aiFusionBody.error.upgrade.recommended_sku, "aither_fusion_pro_monthly");
  assert.equal(aiFusionBody.error.upgrade.shop_url, "https://shop.aitherium.com/shop/aither-fusion-pro");

  // Spoofed BYOK without key does NOT waive AI quota; verified BYOK does
  assert.equal((await checkRuntimeQuota(env, freeUser, "ai", "deepseek-v4", { ...deps, byok: true, hasByokKey: false })).status, 402);
  assert.equal((await checkRuntimeQuota(env, freeUser, "ai", "deepseek-v4", { ...deps, byok: true, hasByokKey: true })).ok, true);

  // 3. Free AI standard cap: 25/day allowed, 26th returns 402 ai_quota
  for (let i = 1; i <= FREE_DAILY_AI_LIMIT; i++) {
    const r = await checkRuntimeQuota(env, freeUser, "ai", "auto", deps);
    assert.equal(r.ok, true, `AI call #${i} should succeed`);
    assert.equal(r.daily_used, i);
    assert.equal(r.remaining, FREE_DAILY_AI_LIMIT - i);
  }
  const ai26 = await checkRuntimeQuota(env, freeUser, "ai", "aither-small", deps);
  assert.equal(ai26.ok, false);
  assert.equal(ai26.status, 402);
  assert.equal((await ai26.response.json()).error.upgrade.reason, "ai_quota");

  // 4. Free MCP cap: 50/day allowed, 51st returns 402 mcp_quota (independent of AI quota)
  for (let i = 1; i <= FREE_DAILY_MCP_LIMIT; i++) {
    const r = await checkRuntimeQuota(env, freeUser, "mcp", "auto", deps);
    assert.equal(r.ok, true, `MCP call #${i} should succeed`);
    assert.equal(r.daily_used, i);
  }
  const mcp51 = await checkRuntimeQuota(env, freeUser, "mcp", "auto", deps);
  assert.equal(mcp51.ok, false);
  assert.equal(mcp51.status, 402);
  const mcp51Body = await mcp51.response.json();
  assert.equal(mcp51Body.error.code, "upgrade_required");
  assert.equal(mcp51Body.error.upgrade.reason, "mcp_quota");
  assert.equal(mcp51Body.error.upgrade.daily_limit, FREE_DAILY_MCP_LIMIT);

  // 5. Next UTC day resets both AI and MCP runtime counters
  const nextDeps = makeDeps(db, { user: freeUser, now: "2026-12-26T01:00:00.000Z" });
  assert.equal((await checkRuntimeQuota(env, freeUser, "ai", "auto", nextDeps)).daily_used, 1);
  assert.equal((await checkRuntimeQuota(env, freeUser, "mcp", "auto", nextDeps)).daily_used, 1);

  // 6. Credits user pays 2c/call for Pro AI and 1c/call for MCP overflow
  db.entitlements.set("u_rt_cred", {
    user_id: "u_rt_cred",
    plan: "credits",
    credits_cents: 500,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: "[]",
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  const credAi = await checkRuntimeQuota(env, { id: "u_rt_cred", login: "rtcred" }, "ai", "fusion", deps);
  assert.equal(credAi.ok, true);
  assert.equal(credAi.charged_cents, AI_PRO_CREDIT_COST_CENTS);
  assert.equal(credAi.credits_cents, 500 - AI_PRO_CREDIT_COST_CENTS);

  db.runtimeUsage.set("u_rt_cred:2026-12-25:mcp", { user_id: "u_rt_cred", usage_date: "2026-12-25", op: "mcp", count: FREE_DAILY_MCP_LIMIT, updated_at: "2026-12-25T15:00:00.000Z" });
  const credMcp = await checkRuntimeQuota(env, { id: "u_rt_cred", login: "rtcred" }, "mcp", "auto", deps);
  assert.equal(credMcp.ok, true);
  assert.equal(credMcp.charged_cents, MCP_OVERFLOW_CREDIT_COST_CENTS);
  assert.equal(credMcp.credits_cents, 500 - AI_PRO_CREDIT_COST_CENTS - MCP_OVERFLOW_CREDIT_COST_CENTS);

  // 7. Fusion Pro, Company Sub-World, and Commerce Starter plans get unlimited Pro AI & MCP with 0c charged
  for (const [uid, planName, ent] of [
    ["u_fusion", "aither_fusion_pro_monthly", ["aither_fusion_pro_monthly"]],
    ["u_company", "aither_company_subworld_monthly", ["aither_company_subworld_monthly"]],
    ["u_comm", "free", ["commerce_starter_monthly"]],
  ]) {
    db.entitlements.set(uid, {
      user_id: uid,
      plan: planName,
      credits_cents: 0,
      daily_builds_used: 0,
      daily_builds_date: "2026-12-25",
      entitlements_json: JSON.stringify(ent),
      updated_at: "2026-12-25T10:00:00.000Z",
    });
    const rAi = await checkRuntimeQuota(env, { id: uid, login: uid }, "ai", "fusion", deps);
    assert.equal(rAi.ok, true, `${uid} should unlock Fusion AI`);
    assert.equal(rAi.charged_cents, 0);
    const rMcp = await checkRuntimeQuota(env, { id: uid, login: uid }, "mcp", "auto", deps);
    assert.equal(rMcp.ok, true, `${uid} should unlock unlimited MCP`);
    assert.equal(rMcp.charged_cents, 0);
  }
});

async function signWebhook(secret, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const hex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256=${hex}`;
}

test("checkProjectPublishQuota gates private hosting (private_hosting) and >10 free cloud projects (project_limit) with 402 upgrade_required", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {} };
  const deps = makeDeps(db);
  const freeUser = { id: "u_proj_free", login: "projfree" };

  // 1. Offline/no-DB & anon bypass
  assert.equal((await checkProjectPublishQuota({}, freeUser, { visibility: "private" }, deps)).enforced, false);
  assert.equal((await checkProjectPublishQuota(env, null, { visibility: "private" }, deps)).enforced, false);

  // 2. Free user publishing a PRIVATE project gets 402 private_hosting
  const privRes = await checkProjectPublishQuota(env, freeUser, { visibility: "private", isExisting: false }, deps);
  assert.equal(privRes.ok, false);
  assert.equal(privRes.status, 402);
  const privBody = await privRes.response.json();
  assert.equal(privBody.error.code, "upgrade_required");
  assert.equal(privBody.error.upgrade.reason, "private_hosting");
  assert.equal(privBody.error.upgrade.recommended_sku, "aither_pass_monthly");
  assert.equal(privBody.error.upgrade.team_sku, "aither_company_subworld_monthly");

  // 3. Free user publishing PUBLIC projects is allowed up to 10 (FREE_MAX_CLOUD_PROJECTS)
  db.projectCounts.set("u_proj_free", FREE_MAX_CLOUD_PROJECTS - 1);
  assert.equal((await checkProjectPublishQuota(env, freeUser, { visibility: "public", isExisting: false }, deps)).ok, true);

  // 4. 11th NEW public project returns 402 project_limit, while updating an EXISTING public project still succeeds
  db.projectCounts.set("u_proj_free", FREE_MAX_CLOUD_PROJECTS);
  const capRes = await checkProjectPublishQuota(env, freeUser, { visibility: "public", isExisting: false }, deps);
  assert.equal(capRes.ok, false);
  assert.equal(capRes.status, 402);
  const capBody = await capRes.response.json();
  assert.equal(capBody.error.code, "upgrade_required");
  assert.equal(capBody.error.upgrade.reason, "project_limit");
  assert.equal(capBody.error.upgrade.recommended_sku, "aither_pass_monthly");
  assert.equal(capBody.error.upgrade.project_limit, FREE_MAX_CLOUD_PROJECTS);

  const updateExistingRes = await checkProjectPublishQuota(env, freeUser, { visibility: "public", isExisting: true }, deps);
  assert.equal(updateExistingRes.ok, true);

  // 5. Pro/Pass user unlocks BOTH private hosting AND >10 projects
  db.entitlements.set("u_proj_pro", {
    user_id: "u_proj_pro",
    plan: "aither_pass_monthly",
    credits_cents: 0,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["aither-pass", "aither_pass_monthly"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  db.projectCounts.set("u_proj_pro", 25);
  assert.equal((await checkProjectPublishQuota(env, { id: "u_proj_pro", login: "projpro" }, { visibility: "private", isExisting: false }, deps)).ok, true);
  assert.equal((await checkProjectPublishQuota(env, { id: "u_proj_pro", login: "projpro" }, { visibility: "public", isExisting: false }, deps)).ok, true);
});

test("Round 4 P0/P1 Margin Locks: partial-cent guard and quota unit helpers remain intact", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org" };
  const deps = makeDeps(db);

  db.entitlements.set("u_five", {
    user_id: "u_five",
    plan: "credits_25",
    credits_cents: 5,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: "[]",
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  const fiveRes = await checkBuildQuota(env, { id: "u_five", login: "five" }, "deepseek-v4", deps);
  assert.equal(fiveRes.ok, false);
  assert.equal(fiveRes.status, 402);
  assert.equal(db.entitlements.get("u_five").credits_cents, 5, "Must NOT burn partial cents");

  // /api/studio/plans returns 410 Gone under non-commercial cutoff
  const plansRes = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/plans"),
    env,
    new URL("https://openaw.org/api/studio/plans"),
    {},
    makeDeps(db, { user: { id: "u_five", login: "five" } })
  );
  assert.equal(plansRes.status, 410);
  assert.equal((await plansRes.json()).error.code, "moved_to_aitherium");
});
