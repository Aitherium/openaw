// src/workspace-search-cache.js — World-Model-Surprise-Driven 3-Tier Cache
// L1: Cloudflare Edge PoP Cache API (<10ms)
// L2: Cloudflare D1 Global Warm Cache + Nightly LoRA Consolidation Corpus
// L3: AitherStrata Cold/Evergreen Archive (R2 binding or Strata HTTP endpoint)
// Surprise score from AitherWorldModel (/surprise) + edge surprisal fallback drives:
//   - Cache TTL & tier placement (volatile high-surprise vs evergreen low-surprise)
//   - Nightly LoRA priority (/api/search/daily-digest sorted by surprise_score DESC, hits DESC)

const BREAKING_RE = /\b(today|tonight|yesterday|latest|breaking|news|now|live|current|price|prices|stock|stocks|weather|forecast|score|scores|election|cuba|war|strike|fed|interest rate|inflation|cve-202\d|zero-day|outage|2026|2027|this week|right now)\b/i;
const EVOLVING_RE = /\b(new|update|updated|release|released|version|v\d+|law|bill|hb\s*\d+|policy|benchmark|compare|vs|roadmap|guidance|tariff|regulation|ohio)\b/i;
const LIVE_NO_CACHE_RE = /\b(?:what\s+time\s+is\s+it|current\s+time|local\s+time|time\s+right\s+now|time\s+in\s+[a-z]|time\s*zone|time\s+difference|today'?s\s+date|what\s+(?:date|day)\s+is\s+(?:it|today)|right\s+now|today\b|tonight\b|this\s+(?:morning|afternoon|evening)|weather\b|forecast\b|temperature\s+in\b|stock\s+price|share\s+price|stock\s+quote|crypto\s+price|bitcoin\s+price|btc\s+price|eth\s+price|ethereum\s+price|gold\s+price|exchange\s+rate|live\s+score|live\s+scores|game\s+score|match\s+score|score\s+(?:of|for)\s+(?:the\s+)?(?:game|match)|current\s+score|breaking\s+news|live\s+updates?)\b/i;
const TZ_CONVERT_RE = /\b(?:utc|gmt|est|edt|cst|cdt|mst|mdt|pst|pdt|jst|cet|cest|ist|aest|bst|kst)\s+(?:to|in)\s+(?:utc|gmt|est|edt|cst|cdt|mst|mdt|pst|pdt|jst|cet|cest|ist|aest|bst|kst)\b/i;

export function isTimeSensitiveLiveQuery(rawQuery) {
  const q = String(rawQuery || "").trim();
  if (!q) return false;
  return LIVE_NO_CACHE_RE.test(q) || TZ_CONVERT_RE.test(q);
}

export const CACHE_TTL_HIGH_SURPRISE_SEC = 10 * 60;      // 10 min (volatile world shock; skip Strata cold archive)
export const CACHE_TTL_MED_SURPRISE_SEC = 2 * 3600;      // 2 hours (evolving topic; L1+L2+L3 Strata warm + high LoRA priority)
export const CACHE_TTL_LOW_SURPRISE_SEC = 12 * 3600;     // 12 hours (evergreen; L1+L2+L3 Strata cold + low LoRA priority)
export const CACHE_TTL_RESEARCH_BONUS = 2;               // Research syntheses live 2x longer in warm/evergreen tiers

export function normalizeCacheQuery(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?!.,;:]+$/g, "")
    .trim();
}

export function classifySurprisePolicy(surpriseScore, kind = "search") {
  const s = Math.max(0, Math.min(1, Number.isFinite(Number(surpriseScore)) ? Number(surpriseScore) : 0.35));
  const mult = kind === "research" ? CACHE_TTL_RESEARCH_BONUS : 1;
  if (s >= 0.65) {
    return {
      surprise_score: Number(s.toFixed(3)),
      surprise_band: "high",
      ttl_sec: CACHE_TTL_HIGH_SURPRISE_SEC,
      cache_tier: "L1-edge+L2-d1",
      archive_to_strata: false,
      lora_priority: "urgent",
    };
  }
  if (s >= 0.25) {
    return {
      surprise_score: Number(s.toFixed(3)),
      surprise_band: "medium",
      ttl_sec: CACHE_TTL_MED_SURPRISE_SEC * mult,
      cache_tier: "L1-edge+L2-d1+L3-strata-warm",
      archive_to_strata: true,
      lora_priority: "high",
    };
  }
  return {
    surprise_score: Number(s.toFixed(3)),
    surprise_band: "low",
    ttl_sec: CACHE_TTL_LOW_SURPRISE_SEC * mult,
    cache_tier: "L1-edge+L2-d1+L3-strata-evergreen",
    archive_to_strata: true,
    lora_priority: "low",
  };
}

export function estimateEdgeSurprise(query, answer = "", sources = []) {
  const q = String(query || "");
  const a = String(answer || "");
  let score = 0.18;
  if (BREAKING_RE.test(q)) score += 0.56;
  else if (EVOLVING_RE.test(q)) score += 0.26;
  if (BREAKING_RE.test(a.slice(0, 400))) score += 0.12;
  if (/\b202[6-9]\b/.test(q) || /\b202[6-9]\b/.test(a.slice(0, 300))) score += 0.08;
  if (Array.isArray(sources) && sources.length >= 4 && score >= 0.3) score += 0.04;
  return Math.max(0.05, Math.min(0.98, Number(score.toFixed(3))));
}

export async function scoreWorldModelSurprise(query, answer, sources, env, { kind = "search", fetchImpl = fetch } = {}) {
  const wmBase = String((env && (env.WORLD_MODEL_URL || env.AITHER_WORLDMODEL_URL)) || "").trim().replace(/\/+$/, "");
  if (wmBase) {
    try {
      const res = await fetchImpl(`${wmBase}/surprise`, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "openaw-worker/1.0" },
        body: JSON.stringify({
          domain: "openaw_search",
          query: String(query || "").slice(0, 400),
          observation: String(answer || "").slice(0, 1200),
          source_count: Array.isArray(sources) ? sources.length : 0,
        }),
        signal: AbortSignal.timeout(1500),
      });
      if (res && res.ok) {
        const d = await res.json().catch(() => null);
        const raw = d && (d.surprise ?? d.surprise_score ?? d.score ?? d.free_energy);
        if (raw !== undefined && raw !== null && Number.isFinite(Number(raw))) {
          const norm = Number(raw) > 1 ? Math.min(1, Number(raw) / 10) : Math.max(0, Number(raw));
          return {
            ...classifySurprisePolicy(norm, kind),
            surprise_source: "aither-worldmodel",
          };
        }
      }
    } catch {
      // Fall through cleanly to zero-latency edge surprisal estimator
    }
  }
  const est = estimateEdgeSurprise(query, answer, sources);
  return {
    ...classifySurprisePolicy(est, kind),
    surprise_source: "edge-surprisal-heuristic",
  };
}

export function computeCacheTtlSec(query, kind = "search") {
  return classifySurprisePolicy(estimateEdgeSurprise(query), kind).ttl_sec;
}

function edgeCacheUrl(cacheKey) {
  return `https://cache.openaw.internal/v3/search/${encodeURIComponent(String(cacheKey || ""))}`;
}

function strataObjectKey(cacheKey, band = "warm") {
  const tier = band === "low" ? "evergreen" : "warm";
  return `openaw-search-cache/v3/${tier}/${String(cacheKey || "").replace(/[^a-f0-9_-]/gi, "")}.json`;
}

export async function readPopEdgeCache(cacheKey) {
  if (!cacheKey || typeof caches === "undefined" || !caches.default) return null;
  try {
    const match = await caches.default.match(new Request(edgeCacheUrl(cacheKey), { method: "GET" }));
    if (!match || !match.ok) return null;
    const data = await match.json();
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export async function writePopEdgeCache(cacheKey, payloadObj, ttlSec) {
  if (!cacheKey || !payloadObj || typeof caches === "undefined" || !caches.default) return;
  try {
    const safeTtl = Math.max(60, Math.min(86400, Math.round(Number(ttlSec) || CACHE_TTL_MED_SURPRISE_SEC)));
    const res = new Response(JSON.stringify(payloadObj), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `public, max-age=${safeTtl}`,
      },
    });
    await caches.default.put(new Request(edgeCacheUrl(cacheKey), { method: "GET" }), res);
  } catch {
    // Cache API unavailable in unit test runtimes
  }
}

// L3 AitherStrata Cold/Evergreen Tier (native R2 binding OR Strata HTTP bridge)
export async function readStrataTierCache(env, cacheKey, { fetchImpl = fetch } = {}) {
  if (!cacheKey || !env) return null;
  const candidateKeys = [strataObjectKey(cacheKey, "low"), strataObjectKey(cacheKey, "medium")];

  // 1. Direct Cloudflare R2 binding if attached (STRATA_CACHE / STRATA_R2)
  const r2 = env.STRATA_CACHE || env.STRATA_R2 || null;
  if (r2 && typeof r2.get === "function") {
    for (const key of candidateKeys) {
      try {
        const obj = await r2.get(key);
        if (!obj) continue;
        const parsed = JSON.parse(await obj.text());
        if (parsed && parsed.payload) {
          return { ...parsed.payload, strata_tier: parsed.strata_tier || "evergreen", strata_key: key };
        }
      } catch {}
    }
  }

  // 2. Optional AitherStrata HTTP bridge (env.STRATA_CACHE_URL)
  const strataUrl = String(env.STRATA_CACHE_URL || "").trim().replace(/\/+$/, "");
  if (strataUrl) {
    try {
      const res = await fetchImpl(`${strataUrl}/v1/cache/${encodeURIComponent(cacheKey)}`, {
        method: "GET",
        headers: {
          accept: "application/json",
          ...(env.STRATA_CACHE_TOKEN ? { authorization: `Bearer ${env.STRATA_CACHE_TOKEN}` } : {}),
        },
        signal: AbortSignal.timeout(1500),
      });
      if (res && res.ok) {
        const parsed = await res.json().catch(() => null);
        if (parsed && parsed.payload) {
          return { ...parsed.payload, strata_tier: parsed.strata_tier || "warm" };
        }
      }
    } catch {}
  }

  return null;
}

export async function writeStrataTierCache(env, cacheKey, payloadObj, policy, { fetchImpl = fetch } = {}) {
  if (!cacheKey || !payloadObj || !env || !policy || !policy.archive_to_strata) return false;
  const key = strataObjectKey(cacheKey, policy.surprise_band);
  const envelope = JSON.stringify({
    cache_key: cacheKey,
    strata_tier: policy.surprise_band === "low" ? "evergreen" : "warm",
    surprise_score: policy.surprise_score,
    surprise_band: policy.surprise_band,
    lora_priority: policy.lora_priority,
    archived_at: new Date().toISOString(),
    payload: payloadObj,
  });

  const r2 = env.STRATA_CACHE || env.STRATA_R2 || null;
  if (r2 && typeof r2.put === "function") {
    try {
      await r2.put(key, envelope, {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
        customMetadata: {
          surprise_band: String(policy.surprise_band || "medium"),
          lora_priority: String(policy.lora_priority || "high"),
        },
      });
      return true;
    } catch {}
  }

  const strataUrl = String(env.STRATA_CACHE_URL || "").trim().replace(/\/+$/, "");
  if (strataUrl) {
    try {
      const res = await fetchImpl(`${strataUrl}/v1/cache/${encodeURIComponent(cacheKey)}`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          ...(env.STRATA_CACHE_TOKEN ? { authorization: `Bearer ${env.STRATA_CACHE_TOKEN}` } : {}),
        },
        body: envelope,
        signal: AbortSignal.timeout(2500),
      });
      return Boolean(res && res.ok);
    } catch {}
  }
  return false;
}

function extractDigestEntry(row) {
  let parsed = null;
  try {
    parsed = JSON.parse(row.response_json || "{}");
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const query = String(row.query || parsed.query || "").trim();
  const answer = String(parsed.synthesis || parsed.answer || "").trim();
  const rawSources = Array.isArray(parsed.sources)
    ? parsed.sources
    : (Array.isArray(parsed.results) ? parsed.results : (Array.isArray(parsed.citations) ? parsed.citations : []));

  const sources = rawSources
    .map((s) => {
      if (typeof s === "string") return { title: s, url: s };
      if (!s || typeof s !== "object") return null;
      const u = String(s.url || s.href || "").trim();
      const t = String(s.title || s.name || u).trim().slice(0, 180);
      return u ? { title: t, url: u } : null;
    })
    .filter(Boolean)
    .slice(0, 6);

  if (!query || answer.length < 40 || !sources.length) return null;

  const wm = parsed.world_model_cache || classifySurprisePolicy(estimateEdgeSurprise(query, answer, sources), row.kind || "search");
  return {
    cache_key: row.cache_key,
    kind: row.kind || "search",
    query,
    answer,
    sources,
    hits: Number(row.hit_count || 0),
    surprise_score: Number(wm.surprise_score ?? 0.35),
    surprise_band: String(wm.surprise_band || "medium"),
    lora_priority: String(wm.lora_priority || "high"),
    cache_tier: String(wm.cache_tier || "L1-edge+L2-d1"),
    updated_at: row.updated_at,
  };
}

export function isSearchCacheApiPath(pathname) {
  return pathname === "/api/search/daily-digest" || pathname === "/api/search/cache-stats";
}

export async function handleSearchCacheApiRoute(req, env, url, deps = {}) {
  const p = url.pathname;
  if (!isSearchCacheApiPath(p)) return null;

  const { json, errorResponse, all, one, ensureSearchCacheTable, nowIso = () => new Date().toISOString() } = deps;
  const m = req.method;
  if (m !== "GET" && m !== "HEAD") {
    return errorResponse(405, "method_not_allowed", `Use GET ${p}`);
  }
  if (!env || !env.DB) {
    return errorResponse(503, "db_unavailable", "Search cache database unavailable");
  }

  await ensureSearchCacheTable(env);

  // 1. GET /api/search/cache-stats — Public zero-PII 3-tier cache health & surprise policy
  if (p === "/api/search/cache-stats") {
    const cutoff24h = new Date(Date.parse(nowIso()) - 86400 * 1000).toISOString();
    const agg = (await one(
      env,
      `SELECT COUNT(*) AS total_entries, COALESCE(SUM(hit_count), 0) AS total_hits FROM search_cache`
    )) || { total_entries: 0, total_hits: 0 };
    const recent = (await one(
      env,
      `SELECT COUNT(*) AS recent_entries FROM search_cache WHERE updated_at >= ?`,
      cutoff24h
    )) || { recent_entries: 0 };
    const topRows = (await all(
      env,
      `SELECT kind, query, hit_count, updated_at FROM search_cache ORDER BY hit_count DESC, updated_at DESC LIMIT 12`
    )) || [];

    const hasStrata = Boolean(env.STRATA_CACHE || env.STRATA_R2 || env.STRATA_CACHE_URL);
    const hasWm = Boolean(env.WORLD_MODEL_URL || env.AITHER_WORLDMODEL_URL);

    return json(
      {
        ok: true,
        cache_layers: ["L1:cloudflare-edge-pop", "L2:openaw-d1", hasStrata ? "L3:aither-strata-active" : "L3:aither-strata-ready"],
        world_model_surprise: {
          mode: hasWm ? "aither-worldmodel" : "edge-surprisal-heuristic",
          policy: {
            high_surprise_gte_065: { ttl_sec: CACHE_TTL_HIGH_SURPRISE_SEC, tier: "L1+L2", strata_archive: false, lora_priority: "urgent" },
            med_surprise_025_to_065: { ttl_sec: CACHE_TTL_MED_SURPRISE_SEC, tier: "L1+L2+L3-Strata-Warm", strata_archive: true, lora_priority: "high" },
            low_surprise_lt_025: { ttl_sec: CACHE_TTL_LOW_SURPRISE_SEC, tier: "L1+L2+L3-Strata-Evergreen", strata_archive: true, lora_priority: "low" },
          },
        },
        total_entries: Number(agg.total_entries || 0),
        total_hits: Number(agg.total_hits || 0),
        last_24h_entries: Number(recent.recent_entries || 0),
        top_queries: topRows.map((r) => ({
          kind: r.kind,
          query: r.query,
          hits: Number(r.hit_count || 0),
          surprise_score: estimateEdgeSurprise(r.query),
          updated_at: r.updated_at,
        })),
      },
      200,
      { "cache-control": "public, max-age=60" }
    );
  }

  // 2. GET /api/search/daily-digest — Surprise-Prioritized Nightly LoRA Consolidation Feed
  const dateParam = String(url.searchParams.get("date") || "").trim();
  const daysRaw = Number(url.searchParams.get("days") || 1);
  const windowDays = Math.min(14, Math.max(1, Number.isFinite(daysRaw) ? Math.round(daysRaw) : 1));
  const limitRaw = Number(url.searchParams.get("limit") || 200);
  const limit = Math.min(500, Math.max(1, Number.isFinite(limitRaw) ? Math.round(limitRaw) : 200));
  const minHitsRaw = Number(url.searchParams.get("min_hits") || 0);
  const minHits = Math.max(0, Number.isFinite(minHitsRaw) ? Math.round(minHitsRaw) : 0);
  const minSurpriseRaw = Number(url.searchParams.get("min_surprise") || 0);
  const minSurprise = Math.max(0, Math.min(1, Number.isFinite(minSurpriseRaw) ? minSurpriseRaw : 0));
  const format = String(url.searchParams.get("format") || "json").trim().toLowerCase();

  let rows = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    const startIso = `${dateParam}T00:00:00.000Z`;
    const endIso = `${dateParam}T23:59:59.999Z`;
    rows = (await all(
      env,
      `SELECT cache_key, kind, query, response_json, hit_count, updated_at
       FROM search_cache
       WHERE updated_at >= ? AND updated_at <= ? AND hit_count >= ?
       ORDER BY hit_count DESC, updated_at DESC
       LIMIT ?`,
      startIso,
      endIso,
      minHits,
      limit * 2
    )) || [];
  } else {
    const cutoffIso = new Date(Date.parse(nowIso()) - windowDays * 86400 * 1000).toISOString();
    rows = (await all(
      env,
      `SELECT cache_key, kind, query, response_json, hit_count, updated_at
       FROM search_cache
       WHERE updated_at >= ? AND hit_count >= ?
       ORDER BY hit_count DESC, updated_at DESC
       LIMIT ?`,
      cutoffIso,
      minHits,
      limit * 2
    )) || [];
  }

  const items = [];
  const seenNorm = new Set();
  for (const r of rows) {
    const entry = extractDigestEntry(r);
    if (!entry || entry.surprise_score < minSurprise) continue;
    const norm = normalizeCacheQuery(entry.query);
    if (seenNorm.has(norm)) continue;
    seenNorm.add(norm);
    items.push(entry);
  }
  // Sort by World Model surprise DESC, then popularity (hits DESC) — highest-signal world deltas train first!
  items.sort((a, b) => (b.surprise_score - a.surprise_score) || (b.hits - a.hits));
  const sliced = items.slice(0, limit);

  if (format === "jsonl") {
    const lines = sliced.map((it) => {
      const citationBlock = it.sources.map((s, idx) => `[${idx + 1}] ${s.title} (${s.url})`).join("\n");
      const assistantContent = `${it.answer}\n\nSources:\n${citationBlock}`;
      return JSON.stringify({
        messages: [
          {
            role: "system",
            content: `You are Aither, an up-to-date grounded assistant. Answer concisely using verified facts as of ${String(it.updated_at || nowIso()).slice(0, 10)}.`,
          },
          { role: "user", content: it.query },
          { role: "assistant", content: assistantContent },
        ],
        meta: {
          source: "openaw-daily-digest",
          kind: it.kind,
          hits: it.hits,
          surprise_score: it.surprise_score,
          surprise_band: it.surprise_band,
          lora_priority: it.lora_priority,
          cache_tier: it.cache_tier,
          updated_at: it.updated_at,
          sources: it.sources,
        },
      });
    });
    return new Response(m === "HEAD" ? null : (lines.join("\n") + (lines.length ? "\n" : "")), {
      status: 200,
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-openaw-digest-count": String(sliced.length),
      },
    });
  }

  return json(
    {
      ok: true,
      generated_at: nowIso(),
      date: dateParam || null,
      window_days: dateParam ? 1 : windowDays,
      min_surprise: minSurprise,
      count: sliced.length,
      ranking: "world_model_surprise_desc_then_hits_desc",
      lora_guidance: "Train high/urgent-surprise verified deltas as a replaceable 7-14d rolling adapter on top of the frozen base + tool-grounding LoRA; archive low-surprise evergreen answers in L3 AitherStrata.",
      jsonl_url: `${url.origin}/api/search/daily-digest?days=${windowDays}&min_surprise=${minSurprise}&format=jsonl&limit=${limit}`,
      items: sliced,
    },
    200,
    { "cache-control": "public, max-age=300" }
  );
}
