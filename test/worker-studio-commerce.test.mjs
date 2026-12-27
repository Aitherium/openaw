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
    assert.equal(plan.shop_url, sku.shop_url, `STUDIO_PLANS.${plan.id} shop_url mismatch`);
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
    assert.equal(entry.shop_url, sku.shop_url, `CONNECTOR_SKU_MAP[${key}] shop_url mismatch`);
    assert.equal(entry.price_usd, sku.price_usd, `CONNECTOR_SKU_MAP[${key}] price_usd mismatch`);
    if (entry.alt_sku_id) {
      assert.ok(lookupCanonicalSku(entry.alt_sku_id), `CONNECTOR_SKU_MAP[${key}] alt_sku_id "${entry.alt_sku_id}" missing in catalog`);
    }
  }

  // Verify every first-party featured marketplace listing
  for (const item of FEATURED_MARKETPLACE_LISTINGS) {
    const sku = lookupCanonicalSku(item.shop_sku);
    assert.ok(sku, `FEATURED_MARKETPLACE_LISTINGS.${item.slug} references unknown SKU "${item.shop_sku}"`);
    assert.equal(item.checkout_url, sku.shop_url, `FEATURED_MARKETPLACE_LISTINGS.${item.slug} checkout_url mismatch`);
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

test("GET /api/studio/plans returns canonical plans, connectors, and live user entitlement", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org" };

  // Unauthenticated request still returns public catalog + default free entitlement
  const anonReq = new Request("https://openaw.org/api/studio/plans", { method: "GET" });
  const anonRes = await handleStudioCommerceRoute(anonReq, env, new URL(anonReq.url), {}, makeDeps(db, { user: null }));
  assert.equal(anonRes.status, 200);
  const anonData = await anonRes.json();
  assert.equal(anonData.ok, true);
  assert.equal(anonData.signed_in, false);
  assert.equal(anonData.creator_share_pct, DEFAULT_CREATOR_SHARE_PCT);
  assert.equal(anonData.entitlement.remaining_daily_builds, FREE_DAILY_BUILD_LIMIT);
  assert.ok(anonData.plans.some((p) => p.sku_id === "aither_pass_monthly" && p.shop_url === "https://shop.aitherium.com/shop/aither-pass"));
  assert.equal(anonData.connectors["service:plutus"].sku_id, "agent.plutus");

  // Signed-in user receives live entitlement, remaining builds, and credit balance
  db.entitlements.set("u_pro", {
    user_id: "u_pro",
    plan: "free",
    credits_cents: 2500,
    daily_builds_used: 4,
    daily_builds_date: "2026-12-25",
    entitlements_json: "[]",
    updated_at: "2026-12-25T16:00:00.000Z",
  });
  const authRes = await handleStudioCommerceRoute(
    anonReq,
    env,
    new URL(anonReq.url),
    {},
    makeDeps(db, { user: { id: "u_pro", login: "probuilder" } })
  );
  assert.equal(authRes.status, 200);
  const authData = await authRes.json();
  assert.equal(authData.signed_in, true);
  assert.equal(authData.entitlement.has_pro, true);
  assert.equal(authData.entitlement.credits_cents, 2500);
  assert.equal(authData.entitlement.credits_usd, 25);
  assert.equal(authData.entitlement.remaining_daily_builds, 6);
});

test("Marketplace publish + 80/20 split + pricing guards + filters + install + security checks", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org" };
  const builderDeps = makeDeps(db, { user: { id: "u_creator", login: "alice" } });
  const otherDeps = makeDeps(db, { user: { id: "u_other", login: "bob" } });
  const anonDeps = makeDeps(db, { user: null });

  // 0. Non-commerce studio routes return null for clean passthrough
  const passthrough = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/projects"),
    env,
    new URL("https://openaw.org/api/studio/projects"),
    {},
    builderDeps
  );
  assert.equal(passthrough, null);

  // 1. Cross-origin / missing origin rejected on POST /api/studio/marketplace
  const badOriginReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ title: "Bad", kind: "app", billing_mode: "free" }),
  });
  assert.equal((await handleStudioCommerceRoute(badOriginReq, env, new URL(badOriginReq.url), {}, builderDeps)).status, 403);

  // 2. Unauthenticated publish returns 401
  const unauthReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ title: "Anon App", kind: "app", billing_mode: "free" }),
  });
  assert.equal((await handleStudioCommerceRoute(unauthReq, env, new URL(unauthReq.url), {}, anonDeps)).status, 401);

  // 3. Pricing guardrails: one_time must be $5-$499, monthly $5-$299, no non-AitherShop checkout URLs
  const tooCheapReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ title: "Too Cheap", kind: "app", billing_mode: "one_time", price_usd: 2 }),
  });
  assert.equal((await handleStudioCommerceRoute(tooCheapReq, env, new URL(tooCheapReq.url), {}, builderDeps)).status, 400);

  const tooPriceyMonthlyReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ title: "Too Expensive", kind: "agent", billing_mode: "monthly", price_usd: 350 }),
  });
  assert.equal((await handleStudioCommerceRoute(tooPriceyMonthlyReq, env, new URL(tooPriceyMonthlyReq.url), {}, builderDeps)).status, 400);

  const phishingUrlReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      title: "Fake Checkout",
      kind: "app",
      billing_mode: "monthly",
      price_usd: 29,
      checkout_url: "https://evil-checkout.example/pay",
    }),
  });
  assert.equal((await handleStudioCommerceRoute(phishingUrlReq, env, new URL(phishingUrlReq.url), {}, builderDeps)).status, 400);

  // 3b. Path traversal / dot-segment defense-in-depth on checkout_url and shop_sku
  for (const badUrl of [
    "https://shop.aitherium.com/shop/..",
    "https://shop.aitherium.com/shop/foo..bar",
    "https://shop.aitherium.com/shop/.",
    "https://shop.aitherium.com/shop/.hidden",
    "https://shop.aitherium.com/shop/trailing.",
  ]) {
    const reqBadUrl = new Request("https://openaw.org/api/studio/marketplace", {
      method: "POST",
      headers: { origin: "https://openaw.org", "content-type": "application/json" },
      body: JSON.stringify({ title: "Traversal URL", kind: "app", billing_mode: "monthly", price_usd: 29, checkout_url: badUrl }),
    });
    const resBadUrl = await handleStudioCommerceRoute(reqBadUrl, env, new URL(reqBadUrl.url), {}, builderDeps);
    assert.equal(resBadUrl.status, 400, `Expected 400 for checkout_url="${badUrl}"`);
    assert.equal((await resBadUrl.json()).error.code, "invalid_checkout_url");
  }
  for (const badSku of ["..", "foo..bar", ".hidden", "trailing."]) {
    const reqBadSku = new Request("https://openaw.org/api/studio/marketplace", {
      method: "POST",
      headers: { origin: "https://openaw.org", "content-type": "application/json" },
      body: JSON.stringify({ title: "Traversal SKU", kind: "app", billing_mode: "monthly", price_usd: 29, shop_sku: badSku }),
    });
    const resBadSku = await handleStudioCommerceRoute(reqBadSku, env, new URL(reqBadSku.url), {}, builderDeps);
    assert.equal(resBadSku.status, 400, `Expected 400 for shop_sku="${badSku}"`);
    assert.equal((await resBadSku.json()).error.code, "invalid_shop_sku");
  }

  // 4. Valid monthly creator listing ($29/mo) -> 80% creator ($23.20) / 20% platform ($5.80) + Commerce Starter honest routing
  const pubReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      slug: "fleet-triage-agent",
      title: "Fleet Triage Copilot",
      summary: "Autonomous incident triage awdk agent with GitHub and awrun connectors.",
      kind: "agent",
      billing_mode: "monthly",
      price_usd: 29,
      connectors: ["mcp:github", "brick:awrun"],
    }),
  });
  const pubRes = await handleStudioCommerceRoute(pubReq, env, new URL(pubReq.url), {}, builderDeps);
  assert.equal(pubRes.status, 201);
  const pubData = await pubRes.json();
  assert.equal(pubData.created, true);
  assert.equal(pubData.listing.price_cents, 2900);
  assert.equal(pubData.listing.creator_share_pct, 80);
  assert.equal(pubData.listing.creator_payout_per_sale_cents, 2320);
  assert.equal(pubData.listing.platform_fee_per_sale_cents, 580);
  assert.equal(pubData.listing.shop_sku, "commerce_starter_monthly");
  assert.equal(pubData.listing.checkout_url, "https://shop.aitherium.com/shop/commerce-starter-monthly");
  assert.equal(pubData.revenue_split.projections.buyers_100_creator_usd, 2320);

  // 5. Another creator cannot hijack the same slug (409)
  const hijackReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      slug: "fleet-triage-agent",
      title: "Hijack Attempt",
      kind: "agent",
      billing_mode: "monthly",
      price_usd: 29,
    }),
  });
  const hijackRes = await handleStudioCommerceRoute(hijackReq, env, new URL(hijackReq.url), {}, otherDeps);
  assert.equal(hijackRes.status, 409);

  // 5b. Original owner can update their own listing (200)
  const updateReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      slug: "fleet-triage-agent",
      title: "Fleet Triage Copilot v2",
      summary: "Autonomous incident triage awdk agent with GitHub and awrun connectors.",
      kind: "agent",
      billing_mode: "monthly",
      price_usd: 29,
      connectors: ["mcp:github", "brick:awrun"],
    }),
  });
  const updateRes = await handleStudioCommerceRoute(updateReq, env, new URL(updateReq.url), {}, builderDeps);
  assert.equal(updateRes.status, 200);
  const updateData = await updateRes.json();
  assert.equal(updateData.created, false);
  assert.equal(updateData.listing.title, "Fleet Triage Copilot v2");

  // 6. GET /api/studio/marketplace merges community + official listings and filters by kind, billing, q
  const listAllRes = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/marketplace"),
    env,
    new URL("https://openaw.org/api/studio/marketplace"),
    {},
    anonDeps
  );
  assert.equal(listAllRes.status, 200);
  const listAll = await listAllRes.json();
  assert.equal(listAll.community_count, 1);
  assert.equal(listAll.official_count, FEATURED_MARKETPLACE_LISTINGS.length);
  assert.ok(listAll.listings.some((l) => l.slug === "fleet-triage-agent" && l.official === false));
  assert.ok(listAll.listings.some((l) => l.slug === "plutus-cfo-agent" && l.official === true));

  const filterRes = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/marketplace?kind=agent&billing=monthly&q=triage"),
    env,
    new URL("https://openaw.org/api/studio/marketplace?kind=agent&billing=monthly&q=triage"),
    {},
    anonDeps
  );
  const filtered = await filterRes.json();
  assert.equal(filtered.total, 1);
  assert.equal(filtered.listings[0].slug, "fleet-triage-agent");

  // 7. POST /api/studio/marketplace/:slug/install increments installs and records usage ledger + funnel event
  const instReq = new Request("https://openaw.org/api/studio/marketplace/fleet-triage-agent/install", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ referrer_slug: "ops-hub" }),
  });
  const instRes1 = await handleStudioCommerceRoute(instReq, env, new URL(instReq.url), {}, otherDeps);
  assert.equal(instRes1.status, 200);
  const instData1 = await instRes1.json();
  assert.equal(instData1.installs, 1);

  // Bare POST (no JSON body) also works when Origin is valid
  const instReq2 = new Request("https://openaw.org/api/studio/marketplace/fleet-triage-agent/install", {
    method: "POST",
    headers: { origin: "https://openaw.org" },
  });
  const instRes2 = await handleStudioCommerceRoute(instReq2, env, new URL(instReq2.url), {}, anonDeps);
  assert.equal(instRes2.status, 200);
  assert.equal((await instRes2.json()).installs, 2);
  assert.ok(db.ledger.some((l) => l.app_slug === "fleet-triage-agent" && l.entry_type === "usage"));
});

test("POST /api/studio/funnel and GET /api/studio/revenue track conversions, GMV/80-20 payouts, top SKUs, referral apps, and billing ledger", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org" };
  const owner = { id: "u_alice", login: "alice" };
  const ownerDeps = makeDeps(db, { user: owner });
  const anonDeps = makeDeps(db, { user: null });

  // 1. GET /api/studio/revenue requires authentication (401)
  const unauthRev = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/revenue"),
    env,
    new URL("https://openaw.org/api/studio/revenue"),
    {},
    anonDeps
  );
  assert.equal(unauthRev.status, 401);

  // 2. Publish a listing and seed realized revenue + billing ledger entries
  const pubReq = new Request("https://openaw.org/api/studio/marketplace", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({
      slug: "invoice-wizard",
      title: "Invoice Wizard",
      kind: "app",
      billing_mode: "one_time",
      price_usd: 49,
      shop_sku: "commerce_starter_monthly",
    }),
  });
  assert.equal((await handleStudioCommerceRoute(pubReq, env, new URL(pubReq.url), {}, ownerDeps)).status, 201);
  // Simulate 5 installs and $147 realized GMV (3 completed sales at $49)
  const listingRow = db.listings.get("invoice-wizard");
  listingRow.installs = 5;
  listingRow.revenue_cents = 14700;

  db.ledger.push(
    {
      id: "ldg_pack",
      user_id: "u_alice",
      entry_type: "credit_pack",
      amount_cents: 2500,
      sku_id: "credits_25",
      app_slug: "",
      note: "Hosted Credits $25",
      created_at: "2026-12-25T15:00:00.000Z",
    },
    {
      id: "ldg_payout",
      user_id: "u_alice",
      entry_type: "creator_payout",
      amount_cents: 11760,
      sku_id: "commerce_starter_monthly",
      app_slug: "invoice-wizard",
      note: "80% creator payout (3 sales)",
      created_at: "2026-12-25T16:00:00.000Z",
    }
  );

  // 3. Funnel validation & same-origin check
  const badFunnelOrigin = new Request("https://openaw.org/api/studio/funnel", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ event_type: "paywall_view" }),
  });
  assert.equal((await handleStudioCommerceRoute(badFunnelOrigin, env, new URL(badFunnelOrigin.url), {}, anonDeps)).status, 403);

  const badEventType = new Request("https://openaw.org/api/studio/funnel", {
    method: "POST",
    headers: { origin: "https://openaw.org", "content-type": "application/json" },
    body: JSON.stringify({ event_type: "bogus_event" }),
  });
  assert.equal((await handleStudioCommerceRoute(badEventType, env, new URL(badEventType.url), {}, anonDeps)).status, 400);

  // 4. Record funnel events (both signed-in and anonymous visitor app_referral on alice's app)
  const postFunnel = async (body, depsToUse) => {
    const req = new Request("https://openaw.org/api/studio/funnel", {
      method: "POST",
      headers: { origin: "https://openaw.org", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const res = await handleStudioCommerceRoute(req, env, new URL(req.url), {}, depsToUse);
    assert.equal(res.status, 200);
    return res.json();
  };

  await postFunnel({ event_type: "paywall_view", sku_id: "aither_pass_monthly", app_slug: "invoice-wizard" }, ownerDeps);
  await postFunnel({ event_type: "paywall_view", sku_id: "aither_pass_monthly", app_slug: "invoice-wizard" }, ownerDeps);
  await postFunnel({ event_type: "upgrade_open", sku_id: "aither_pass_monthly", app_slug: "invoice-wizard" }, ownerDeps);
  await postFunnel({ event_type: "checkout_click", sku_id: "aither_pass_monthly", app_slug: "invoice-wizard" }, ownerDeps);
  await postFunnel({ event_type: "app_referral", app_slug: "invoice-wizard", meta: { via: "hosted_bar" } }, anonDeps);
  await postFunnel({ event_type: "remix_click", app_slug: "invoice-wizard" }, anonDeps);

  // 5. GET /api/studio/revenue rolls up GMV, 80/20 split, funnel conversion rates, top SKUs, referral apps & ledger
  const revReq = new Request("https://openaw.org/api/studio/revenue", { method: "GET" });
  const revRes = await handleStudioCommerceRoute(revReq, env, new URL(revReq.url), {}, ownerDeps);
  assert.equal(revRes.status, 200);
  const rev = await revRes.json();

  assert.equal(rev.ok, true);
  assert.equal(rev.creator_summary.listings_count, 1);
  assert.equal(rev.creator_summary.total_installs, 5);
  assert.equal(rev.creator_summary.gmv_cents, 14700);
  assert.equal(rev.creator_summary.creator_payout_cents, 11760); // 80% of 14700
  assert.equal(rev.creator_summary.platform_fee_cents, 2940); // 20% of 14700
  assert.equal(rev.creator_summary.projected_gmv_cents, 24500); // 5 * 4900
  assert.equal(rev.creator_summary.projected_creator_payout_cents, 19600); // 80% of 24500
  assert.equal(rev.creator_summary.projected_platform_fee_cents, 4900); // 20% of 24500

  assert.equal(rev.funnel.counts.paywall_view, 2);
  assert.equal(rev.funnel.counts.upgrade_open, 1);
  assert.equal(rev.funnel.counts.checkout_click, 1);
  assert.equal(rev.funnel.counts.listing_publish, 1);
  assert.equal(rev.funnel.counts.app_referral, 1);
  assert.equal(rev.funnel.counts.remix_click, 1);
  assert.equal(rev.funnel.conversion_rates.paywall_to_upgrade_pct, 50);
  assert.equal(rev.funnel.conversion_rates.upgrade_to_checkout_pct, 100);
  assert.equal(rev.funnel.conversion_rates.paywall_to_checkout_pct, 50);

  assert.equal(rev.funnel.top_skus[0].sku_id, "aither_pass_monthly");
  assert.equal(rev.funnel.top_skus[0].checkout_clicks, 1);
  assert.equal(rev.funnel.top_skus[0].shop_url, "https://shop.aitherium.com/shop/aither-pass");

  assert.equal(rev.funnel.top_referral_apps[0].app_slug, "invoice-wizard");
  assert.equal(rev.funnel.top_referral_apps[0].referrals, 1);
  assert.equal(rev.funnel.top_referral_apps[0].remixes, 1);

  assert.equal(rev.ledger.summary.credit_packs_cents, 2500);
  assert.equal(rev.ledger.summary.creator_payouts_cents, 11760);
  assert.equal(rev.ledger.entries.length, 2);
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

test("POST /api/studio/webhooks/aithershop fails closed on missing secret (503) & bad HMAC (401), fulfills credits_25 & aither_fusion_pro_monthly idempotently, and handles subscription.canceled preserving credits", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const secret = "whsec_test_aithershop_secret_2026";
  const deps = makeDeps(db, { user: null });

  const sendHook = async (envObj, payloadObj, sigOverride) => {
    const raw = JSON.stringify(payloadObj);
    const sig = sigOverride !== undefined ? sigOverride : await signWebhook(secret, raw);
    const headers = { "content-type": "application/json" };
    if (sig !== null) headers["x-aithershop-signature"] = sig;
    // Intentionally omit Origin header: webhooks are server-to-server.
    const req = new Request("https://openaw.org/api/studio/webhooks/aithershop", {
      method: "POST",
      headers,
      body: raw,
    });
    return handleStudioCommerceRoute(req, envObj, new URL(req.url), {}, deps);
  };

  // 1. Fail closed: 503 when AITHERSHOP_WEBHOOK_SECRET is unset
  const uncfgRes = await sendHook({ DB: {} }, { event_id: "evt_0", event_type: "checkout.completed", user_id: "u_buyer", sku_id: "credits_25" });
  assert.equal(uncfgRes.status, 503);
  assert.equal((await uncfgRes.json()).error.code, "webhook_unconfigured");

  const env = { DB: {}, AITHERSHOP_WEBHOOK_SECRET: secret };

  // 2. Fail closed: 401 on missing, malformed, or wrong HMAC signature
  assert.equal((await sendHook(env, { event_id: "evt_1", event_type: "checkout.completed", user_id: "u_buyer", sku_id: "credits_25" }, null)).status, 401);
  assert.equal((await sendHook(env, { event_id: "evt_1", event_type: "checkout.completed", user_id: "u_buyer", sku_id: "credits_25" }, "sha256=not-hex")).status, 401);
  assert.equal((await sendHook(env, { event_id: "evt_1", event_type: "checkout.completed", user_id: "u_buyer", sku_id: "credits_25" }, "sha256=" + "0".repeat(64))).status, 401);
  assert.equal(await verifyAitherShopWebhookSignature(secret, "hello", await signWebhook(secret, "hello")), true);
  assert.equal(await verifyAitherShopWebhookSignature(secret, "hello", await signWebhook("wrong", "hello")), false);

  // 3. Before payment: u_buyer is blocked on deepseek-v4 (402)
  assert.equal((await checkBuildQuota(env, { id: "u_buyer", login: "buyer" }, "deepseek-v4", makeDeps(db))).status, 402);

  // 4. Valid HMAC fulfillment for credits_25 (+2500c + credit_pack ledger + immediately unlocks Pro builds!)
  const credPayload = { event_id: "evt_cred_25", event_type: "checkout.completed", user_id: "u_buyer", sku_id: "credits_25" };
  const credRes = await sendHook(env, credPayload);
  assert.equal(credRes.status, 200);
  const credData = await credRes.json();
  assert.equal(credData.ok, true);
  assert.equal(credData.duplicate, false);
  assert.equal(credData.added_credits_cents, 2500);
  assert.equal(credData.entitlement.credits_cents, 2500);
  assert.equal(credData.entitlement.has_pro, true);
  assert.ok(db.ledger.some((l) => l.user_id === "u_buyer" && l.entry_type === "credit_pack" && l.amount_cents === 2500));

  // Idempotent replay of evt_cred_25 must NOT double-credit!
  const dupRes = await sendHook(env, credPayload);
  assert.equal(dupRes.status, 200);
  const dupData = await dupRes.json();
  assert.equal(dupData.duplicate, true);
  assert.equal(dupData.idempotent, true);
  assert.equal(dupData.entitlement.credits_cents, 2500);

  // DeepSeek-V4 is now unlocked immediately via credits
  const postCredBuild = await checkBuildQuota(env, { id: "u_buyer", login: "buyer" }, "deepseek-v4", makeDeps(db));
  assert.equal(postCredBuild.ok, true);
  assert.equal(postCredBuild.credits_cents, 2500 - PRO_BUILD_CREDIT_COST_CENTS);

  // 5. Valid HMAC fulfillment for aither_fusion_pro_monthly + lifetime deep-research entitlement
  const subRes = await sendHook(env, {
    event_id: "evt_fusion_sub",
    event_type: "subscription.updated",
    user_id: "u_buyer",
    sku_id: "aither_fusion_pro_monthly",
    entitlements: ["deep-research"],
  });
  assert.equal(subRes.status, 200);
  const subData = await subRes.json();
  assert.equal(subData.entitlement.plan, "aither_fusion_pro_monthly");
  assert.equal(subData.entitlement.has_unlimited_plan, true);
  assert.ok(subData.entitlement.entitlements.includes("aither_fusion_pro_monthly"));
  assert.ok(subData.entitlement.entitlements.includes("deep-research"));
  assert.ok(db.ledger.some((l) => l.user_id === "u_buyer" && l.entry_type === "grant" && l.sku_id === "aither_fusion_pro_monthly"));

  // Fusion build succeeds with 0 credit deduction under active Fusion Pro subscription
  const postSubBuild = await checkBuildQuota(env, { id: "u_buyer", login: "buyer" }, "fusion", makeDeps(db));
  assert.equal(postSubBuild.ok, true);
  assert.equal(postSubBuild.charged_cents, 0);

  // 6. subscription.canceled downgrades plan to free while preserving remaining credits_cents & lifetime add-ons
  const cancelRes = await sendHook(env, {
    event_id: "evt_fusion_cancel",
    event_type: "subscription.canceled",
    user_id: "u_buyer",
    sku_id: "aither_fusion_pro_monthly",
  });
  assert.equal(cancelRes.status, 200);
  const cancelData = await cancelRes.json();
  assert.equal(cancelData.entitlement.plan, "free");
  assert.equal(cancelData.entitlement.has_unlimited_plan, false);
  assert.equal(cancelData.entitlement.credits_cents, 2500 - PRO_BUILD_CREDIT_COST_CENTS);
  assert.ok(cancelData.entitlement.entitlements.includes("deep-research"));
  assert.ok(!cancelData.entitlement.entitlements.includes("aither_fusion_pro_monthly"));
});

test("POST /api/studio/entitlements/refresh enforces same-origin & auth, syncs upstream entitlements into D1, and degrades gracefully when unreachable", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org", API_ORIGIN: "https://aitherium.com" };
  const user = { id: "u_sync", login: "syncer" };

  // 1. Rejects missing/bad origin (403) and unauthenticated user (401)
  const badOrigin = new Request("https://openaw.org/api/studio/entitlements/refresh", { method: "POST" });
  assert.equal((await handleStudioCommerceRoute(badOrigin, env, new URL(badOrigin.url), {}, makeDeps(db, { user }))).status, 403);

  const unauthReq = new Request("https://openaw.org/api/studio/entitlements/refresh", {
    method: "POST",
    headers: { origin: "https://openaw.org" },
  });
  assert.equal((await handleStudioCommerceRoute(unauthReq, env, new URL(unauthReq.url), {}, makeDeps(db, { user: null }))).status, 401);

  // 2. Successful upstream sync updates D1 studio_entitlements
  let calledBinding = "";
  let calledPath = "";
  let forwardedUser = "";
  const okDeps = {
    ...makeDeps(db, { user }),
    fetchViaVpcOrPublic: async (_e, binding, _origin, p, init) => {
      calledBinding = binding;
      calledPath = p;
      forwardedUser = init.headers.get("x-openaw-user");
      return new Response(
        JSON.stringify({
          ok: true,
          plan: "aither_pass_monthly",
          credits_cents: 1500,
          entitlements: ["aither-pass", "aither_pass_monthly"],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  };
  const syncRes = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/entitlements/refresh", {
      method: "POST",
      headers: { origin: "https://openaw.org", authorization: "Bearer tok_123" },
    }),
    env,
    new URL("https://openaw.org/api/studio/entitlements/refresh"),
    {},
    okDeps
  );
  assert.equal(syncRes.status, 200);
  const syncData = await syncRes.json();
  assert.equal(syncData.ok, true);
  assert.equal(syncData.synced, true);
  assert.equal(calledBinding, "AITHER_VEIL");
  assert.equal(calledPath, "/api/me/entitlements");
  assert.equal(forwardedUser, "u_sync");
  assert.equal(syncData.entitlement.plan, "aither_pass_monthly");
  assert.equal(syncData.entitlement.credits_cents, 1500);
  assert.equal(syncData.entitlement.has_unlimited_plan, true);
  assert.equal(db.entitlements.get("u_sync").plan, "aither_pass_monthly");

  // 3. Unreachable upstream degrades gracefully (200 synced: false, returns cached entitlement)
  const failDeps = {
    ...makeDeps(db, { user }),
    fetchViaVpcOrPublic: async () => {
      throw new Error("upstream down");
    },
  };
  const fallbackRes = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/entitlements/refresh", {
      method: "POST",
      headers: { origin: "https://openaw.org" },
    }),
    env,
    new URL("https://openaw.org/api/studio/entitlements/refresh"),
    {},
    failDeps
  );
  assert.equal(fallbackRes.status, 200);
  const fallbackData = await fallbackRes.json();
  assert.equal(fallbackData.ok, true);
  assert.equal(fallbackData.synced, false);
  assert.equal(fallbackData.entitlement.plan, "aither_pass_monthly");
  assert.ok(fallbackData.note);
});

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

test("Round 4 P0/P1 Margin Locks: partial-cent guard, G1 monthly fair-use ceilings, search/research quotas, finite project caps, getKvQuotaBytes, plan fixes & $149 setup fees", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const env = { DB: {}, APP_ORIGIN: "https://openaw.org" };
  const deps = makeDeps(db);

  // 1. P0-SC-1: phantom "studio-pro" rejected; "enterprise" & "enterprise-stack-lite" unlock Pro
  db.entitlements.set("u_phantom", {
    user_id: "u_phantom",
    plan: "studio-pro",
    credits_cents: 0,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["studio-pro"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  assert.equal((await checkBuildQuota(env, { id: "u_phantom", login: "ph" }, "deepseek-v4", deps)).status, 402);

  db.entitlements.set("u_ent", {
    user_id: "u_ent",
    plan: "free",
    credits_cents: 0,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["enterprise-stack-lite"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  assert.equal((await checkBuildQuota(env, { id: "u_ent", login: "ent" }, "deepseek-v4", deps)).ok, true);

  // 2. P0-SC-2: credits_cents < 10 (e.g., 5c) blocked on 10c Pro build with ZERO partial-cent burn + exact plan label match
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

  // Also blocked on private hosting with only 5c
  assert.equal((await checkProjectPublishQuota(env, { id: "u_five", login: "five" }, { visibility: "private" }, deps)).status, 402);

  // Exact plan matching: credits_25 resolves to "Hosted Credits — $25" (not credits_10)
  const plansRes = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/plans"),
    env,
    new URL("https://openaw.org/api/studio/plans"),
    {},
    makeDeps(db, { user: { id: "u_five", login: "five" } })
  );
  const plansData = await plansRes.json();
  assert.equal(plansData.entitlement.plan_label, "Hosted Credits — $25");
  assert.equal(plansData.entitlement.has_pro, false);
  assert.equal(plansData.free_daily_search_limit, FREE_DAILY_SEARCH_LIMIT);
  assert.equal(plansData.free_daily_research_limit, FREE_DAILY_RESEARCH_LIMIT);
  assert.equal(plansData.deepresearch_lifetime_daily_limit, DEEPRESEARCH_LIFETIME_DAILY_LIMIT);

  // Exact 10c deduction logs sku_id: "credits_usage"
  db.entitlements.get("u_five").credits_cents = 10;
  const tenRes = await checkBuildQuota(env, { id: "u_five", login: "five" }, "deepseek-v4", deps);
  assert.equal(tenRes.ok, true);
  assert.equal(tenRes.charged_cents, PRO_BUILD_CREDIT_COST_CENTS);
  assert.equal(tenRes.credits_cents, 0);
  assert.ok(db.ledger.some((l) => l.user_id === "u_five" && l.sku_id === "credits_usage" && l.amount_cents === -10));

  // 3. P0-SC-3 & P1-SC-6: plan metadata, TaxDesk alt SKU, and $149 setup fees on Plutus & Prometheus
  const drPlan = STUDIO_PLANS.find((p) => p.sku_id === "deepresearch_lifetime");
  const irisPlan = STUDIO_PLANS.find((p) => p.sku_id === "iris_pro_monthly");
  assert.equal(drPlan.daily_builds_limit, 10);
  assert.equal(irisPlan.daily_builds_limit, 10);
  assert.equal(irisPlan.monthly_credit_allowance, 15000);
  assert.equal(irisPlan.priority_queue, true);
  assert.equal(CONNECTOR_SKU_MAP["service:taxdesk"].alt_sku_id, "taxdesk_monthly");

  const mktRes = await handleStudioCommerceRoute(
    new Request("https://openaw.org/api/studio/marketplace?kind=agent"),
    env,
    new URL("https://openaw.org/api/studio/marketplace?kind=agent"),
    {},
    makeDeps(db, { user: null })
  );
  const mktData = await mktRes.json();
  const plutus = mktData.listings.find((l) => l.slug === "plutus-cfo-agent");
  const prom = mktData.listings.find((l) => l.slug === "prometheus-worldbuilder-agent");
  assert.equal(plutus.one_time_price_usd, 149);
  assert.equal(plutus.setup_fee_cents, 14900);
  assert.equal(prom.one_time_price_usd, 149);
  assert.equal(prom.setup_fee_cents, 14900);

  // 4. P0-SC-4: G1 monthly fair-use ceilings on Pass (250), Fusion Pro (500), Company (2000) + credit overflow
  db.entitlements.set("u_pass_mo", {
    user_id: "u_pass_mo",
    plan: "aither_pass_monthly",
    credits_cents: 0,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["aither_pass_monthly"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  db.runtimeUsage.set("u_pass_mo:2026-12:pro_build_mo", {
    user_id: "u_pass_mo",
    usage_date: "2026-12",
    op: "pro_build_mo",
    count: 250,
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  const moBlocked = await checkBuildQuota(env, { id: "u_pass_mo", login: "pm" }, "deepseek-v4", deps);
  assert.equal(moBlocked.ok, false);
  assert.equal(moBlocked.status, 402);
  const moBody = await moBlocked.response.json();
  assert.equal(moBody.error.upgrade.reason, "monthly_fair_use");
  assert.equal(moBody.error.upgrade.monthly_limit, 250);

  // Adding 25c credits allows overflow above monthly fair-use ceiling with exact 10c deduction
  db.entitlements.get("u_pass_mo").credits_cents = 25;
  const moOverflowOk = await checkBuildQuota(env, { id: "u_pass_mo", login: "pm" }, "deepseek-v4", deps);
  assert.equal(moOverflowOk.ok, true);
  assert.equal(moOverflowOk.charged_cents, 10);
  assert.equal(moOverflowOk.credits_cents, 15);

  // Fusion Pro monthly ceiling = 500; Company Sub-World = 2000
  db.entitlements.set("u_fp_mo", {
    user_id: "u_fp_mo",
    plan: "aither_fusion_pro_monthly",
    credits_cents: 0,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["aither_fusion_pro_monthly"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  db.runtimeUsage.set("u_fp_mo:2026-12:pro_build_mo", { user_id: "u_fp_mo", usage_date: "2026-12", op: "pro_build_mo", count: 499, updated_at: "2026-12-25T10:00:00.000Z" });
  assert.equal((await checkBuildQuota(env, { id: "u_fp_mo", login: "fp" }, "fusion", deps)).ok, true);
  assert.equal((await checkBuildQuota(env, { id: "u_fp_mo", login: "fp" }, "fusion", deps)).status, 402);

  // 5. P0-SC-5: Search (25/day free, 1c) & Research (3/day free, 50/day lifetime G2/G5, 5c)
  const sUser = { id: "u_sr", login: "sr" };
  for (let i = 1; i <= FREE_DAILY_SEARCH_LIMIT; i++) {
    assert.equal((await checkRuntimeQuota(env, sUser, "search", "auto", deps)).ok, true);
  }
  const s26 = await checkRuntimeQuota(env, sUser, "search", "auto", deps);
  assert.equal(s26.status, 402);
  assert.equal((await s26.response.json()).error.upgrade.reason, "search_quota");

  for (let i = 1; i <= FREE_DAILY_RESEARCH_LIMIT; i++) {
    assert.equal((await checkRuntimeQuota(env, sUser, "research", "auto", deps)).ok, true);
  }
  const r4 = await checkRuntimeQuota(env, sUser, "research", "auto", deps);
  assert.equal(r4.status, 402);
  const r4Body = await r4.response.json();
  assert.equal(r4Body.error.upgrade.reason, "research_quota");
  assert.equal(r4Body.error.upgrade.recommended_sku, "deepresearch_monthly");
  assert.equal(r4Body.error.upgrade.shop_url, "https://shop.aitherium.com/?sku=deepresearch_monthly");

  // deepresearch_lifetime gets 50/day cap (G2/G5); 51st returns 402 research_quota, or draws 5c (rejects 4c!)
  db.entitlements.set("u_dr_life", {
    user_id: "u_dr_life",
    plan: "deepresearch_lifetime",
    credits_cents: 4,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: JSON.stringify(["deep-research"]),
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  db.runtimeUsage.set("u_dr_life:2026-12-25:research", { user_id: "u_dr_life", usage_date: "2026-12-25", op: "research", count: 49, updated_at: "2026-12-25T10:00:00.000Z" });
  assert.equal((await checkRuntimeQuota(env, { id: "u_dr_life", login: "drl" }, "research", "auto", deps)).ok, true);
  const dr51Blocked = await checkRuntimeQuota(env, { id: "u_dr_life", login: "drl" }, "research", "auto", deps);
  assert.equal(dr51Blocked.status, 402);
  assert.equal(db.entitlements.get("u_dr_life").credits_cents, 4, "Must NOT burn 4c on a 5c research run");

  db.entitlements.get("u_dr_life").credits_cents = 5;
  const dr51Paid = await checkRuntimeQuota(env, { id: "u_dr_life", login: "drl" }, "research", "auto", deps);
  assert.equal(dr51Paid.ok, true);
  assert.equal(dr51Paid.charged_cents, RESEARCH_CREDIT_COST_CENTS);
  assert.equal(dr51Paid.credits_cents, 0);

  // Credits user pays 1c for search overflow
  db.entitlements.set("u_s_cred", {
    user_id: "u_s_cred",
    plan: "credits",
    credits_cents: 10,
    daily_builds_used: 0,
    daily_builds_date: "2026-12-25",
    entitlements_json: "[]",
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  db.runtimeUsage.set("u_s_cred:2026-12-25:search", { user_id: "u_s_cred", usage_date: "2026-12-25", op: "search", count: 25, updated_at: "2026-12-25T10:00:00.000Z" });
  const sCred = await checkRuntimeQuota(env, { id: "u_s_cred", login: "sc" }, "search", "auto", deps);
  assert.equal(sCred.ok, true);
  assert.equal(sCred.charged_cents, SEARCH_CREDIT_COST_CENTS);
  assert.equal(sCred.credits_cents, 9);

  // 6. P0-SC-5: Finite per-tier cloud project caps (10/25/100/200/500) & getKvQuotaBytes (5MB/25MB/100MB/250MB/1GB)
  const tierCases = [
    { id: "u_t_cred", plan: "credits", credits_cents: 100, ents: [], cap: 25, kv: 25 * 1024 * 1024 },
    { id: "u_t_pass", plan: "aither_pass_monthly", credits_cents: 0, ents: ["aither_pass_monthly"], cap: 100, kv: 100 * 1024 * 1024 },
    { id: "u_t_fp", plan: "aither_fusion_pro_monthly", credits_cents: 0, ents: ["aither_fusion_pro_monthly"], cap: 200, kv: 250 * 1024 * 1024 },
    { id: "u_t_co", plan: "aither_company_subworld_monthly", credits_cents: 0, ents: ["aither_company_subworld_monthly"], cap: 500, kv: 1024 * 1024 * 1024 },
  ];
  assert.equal(getKvQuotaBytes(null), 5 * 1024 * 1024);
  assert.equal(getKvQuotaBytes({ plan: "free", credits_cents: 5 }), 5 * 1024 * 1024);
  assert.equal(getKvQuotaBytes("enterprise-stack-lite"), 1024 * 1024 * 1024);
  for (const tc of tierCases) {
    const row = {
      user_id: tc.id,
      plan: tc.plan,
      credits_cents: tc.credits_cents,
      daily_builds_used: 0,
      daily_builds_date: "2026-12-25",
      entitlements_json: JSON.stringify(tc.ents),
      updated_at: "2026-12-25T10:00:00.000Z",
    };
    db.entitlements.set(tc.id, row);
    assert.equal(getKvQuotaBytes(row), tc.kv, `KV quota mismatch for ${tc.plan}`);
    db.projectCounts.set(tc.id, tc.cap - 1);
    assert.equal((await checkProjectPublishQuota(env, { id: tc.id, login: tc.id }, { visibility: "private", isExisting: false }, deps)).ok, true);
    db.projectCounts.set(tc.id, tc.cap);
    const hitCap = await checkProjectPublishQuota(env, { id: tc.id, login: tc.id }, { visibility: "private", isExisting: false }, deps);
    assert.equal(hitCap.status, 402);
    assert.equal((await hitCap.response.json()).error.upgrade.project_limit, tc.cap);
  }
  assert.equal(TIER_PROFILES.pass.monthly_limits.pro_build_mo, 250);
  assert.equal(TIER_PROFILES.fusion_pro.monthly_limits.pro_build_mo, 500);
  assert.equal(TIER_PROFILES.company.monthly_limits.pro_build_mo, 2000);
});

test("Webhook P0-WK-3A: 300s replay rejection, charge.refunded clawback, and 80/20 creator_payout attribution", async () => {
  resetCommerceTablesCacheForTest();
  const db = makeMemoryCommerceDb();
  const secret = "whsec_round5_test_secret_1234567890";
  const env = { DB: {}, AITHERSHOP_WEBHOOK_SECRET: secret };
  const deps = makeDeps(db);
  const nowSec = Math.floor(Date.now() / 1000);

  const signAndSend = async (bodyObj, tsOverride) => {
    const raw = JSON.stringify(bodyObj);
    const sig = await signWebhook(secret, raw);
    const headers = {
      "content-type": "application/json",
      "x-aithershop-signature": sig,
    };
    if (tsOverride !== undefined) headers["x-aithershop-timestamp"] = String(tsOverride);
    const req = new Request("https://www.openaw.org/api/studio/webhooks/aithershop", {
      method: "POST",
      headers,
      body: raw,
    });
    return handleStudioCommerceRoute(req, env, new URL(req.url), {}, deps);
  };

  // 1. Stale timestamp (>300s) rejected with 401 replay_expired
  const staleRes = await signAndSend(
    { event_id: "evt_stale_1", event_type: "credits.granted", user_id: "u_buyer", sku_id: "credits_25" },
    nowSec - 600
  );
  assert.equal(staleRes.status, 401);
  assert.equal((await staleRes.json()).error.code, "replay_expired");

  // 2. Seed creator marketplace listing and verify 80/20 payout on checkout.completed
  db.listings.set("pro-ops-pack", {
    id: "lst_pro_ops",
    slug: "pro-ops-pack",
    owner_id: "u_creator",
    owner_login: "creator",
    title: "Pro Ops Pack",
    summary: "Ops",
    kind: "awpack",
    price_cents: 2500,
    billing_mode: "one_time",
    creator_share_pct: 80,
    shop_sku: "credits_25",
    checkout_url: "https://shop.aitherium.com/shop/credits-25",
    connectors_json: "[]",
    installs: 0,
    revenue_cents: 0,
    status: "active",
    created_at: "2026-12-25T10:00:00.000Z",
    updated_at: "2026-12-25T10:00:00.000Z",
  });
  const buyRes = await signAndSend(
    {
      event_id: "evt_buy_1",
      event_type: "checkout.completed",
      user_id: "u_buyer",
      sku_id: "credits_25",
      amount_cents: 2500,
      listing_slug: "pro-ops-pack",
    },
    nowSec
  );
  assert.equal(buyRes.status, 200);
  const buyData = await buyRes.json();
  assert.equal(buyData.entitlement.credits_cents, 2500);
  assert.equal(buyData.creator_payout.creator_cents, 2000);
  assert.equal(buyData.creator_payout.platform_cents, 500);
  assert.ok(db.ledger.some((l) => l.entry_type === "creator_payout" && l.user_id === "u_creator" && l.amount_cents === 2000));

  // 3. charge.refunded claws back credits and writes negative refund ledger entry
  const refRes = await signAndSend(
    {
      event_id: "evt_refund_1",
      event_type: "charge.refunded",
      user_id: "u_buyer",
      sku_id: "credits_25",
      amount_cents: 1000,
    },
    nowSec
  );
  assert.equal(refRes.status, 200);
  const refData = await refRes.json();
  assert.equal(refData.entitlement.credits_cents, 1500);
  assert.ok(db.ledger.some((l) => l.entry_type === "refund" && l.amount_cents === -1000));
});
