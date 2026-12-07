// src/workspace-gigs.js — Two-sided openAW.org Member Gigs & App Factory Marketplace
// with transparent Aitherium Foundation fee split (default 10% Foundation / 90% openAW Builder)
// via Stripe Connect + composable aw-app-base / aw* brick delivery + Streamable HTTP MCP tools.

const FOUNDATION_NAME = "Aitherium Foundation";
const DEFAULT_FOUNDATION_FEE_BPS = 1000; // 10.0% to Foundation, 90.0% to openAW.org builder member
const BASE_BRICK_ID = "aw-app-base";
const BASE_BRICK_VERSION = "1.0.0";
const APP_FACTORY_URL = "https://app.aitherium.com/build";

const GIG_TIERS = [
  {
    id: "app_micro_brick",
    name: "Micro-App + GitHub Pages + Brick",
    mode: "one_time",
    budget_cents: 29900,
    turnaround: "48 hours",
    summary: "Interactive web app or internal tool deployed to GitHub Pages with a dedicated aw* brick and awshare bundle."
  },
  {
    id: "app_fullstack_brick",
    name: "Full-Stack App + Custom Agent Brick",
    mode: "one_time",
    budget_cents: 99900,
    turnaround: "5 days",
    summary: "Frontend + API/Worker + persistent DB + custom awpack agent brick + live preview & automated test suite."
  },
  {
    id: "app_brick_updates_monthly",
    name: "Shared-Brick Updates & Maintenance Pass",
    mode: "subscription",
    interval: "month",
    budget_cents: 4900,
    turnaround: "Continuous",
    summary: "Ongoing verified awshare updates and compatibility patches for delivered aw* bricks."
  }
];

function computeSplit(amountCents, feeBps = DEFAULT_FOUNDATION_FEE_BPS) {
  const amt = Math.max(0, Math.round(Number(amountCents) || 0));
  const bps = Math.max(0, Math.min(2500, Math.round(Number(feeBps) || DEFAULT_FOUNDATION_FEE_BPS)));
  const foundationFeeCents = Math.floor((amt * bps + 5000) / 10000);
  const builderPayoutCents = amt - foundationFeeCents;
  return {
    foundation_fee_bps: bps,
    foundation_fee_percent: Number((bps / 100).toFixed(2)),
    builder_share_percent: Number(((10000 - bps) / 100).toFixed(2)),
    foundation_fee_cents: foundationFeeCents,
    foundation_fee_usd: Number((foundationFeeCents / 100).toFixed(2)),
    builder_payout_cents: builderPayoutCents,
    builder_payout_usd: Number((builderPayoutCents / 100).toFixed(2))
  };
}

function slugify(raw, fallback = "custom-app") {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return s || fallback;
}

function randomHex(bytes = 6) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function isValidHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidGitHubUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:" && (u.hostname === "github.com" || u.hostname.endsWith(".github.io"));
  } catch {
    return false;
  }
}

function buildGigSpecYaml({ title, slug, brickId, tierId, budgetCents, split, brief, fulfillmentMode }) {
  return [
    "schema: aither.openaw_gig.spec/v1",
    `title: ${JSON.stringify(title)}`,
    `app_slug: ${slug}`,
    `tier_id: ${tierId}`,
    `budget_usd: ${(budgetCents / 100).toFixed(2)}`,
    `fulfillment_mode: ${fulfillmentMode}`,
    "foundation_split:",
    `  foundation: ${JSON.stringify(FOUNDATION_NAME)}`,
    `  foundation_fee_percent: ${split.foundation_fee_percent}`,
    `  foundation_fee_usd: ${split.foundation_fee_usd.toFixed(2)}`,
    `  builder_payout_usd: ${split.builder_payout_usd.toFixed(2)}`,
    "composable_stack:",
    `  base_brick: ${BASE_BRICK_ID}@${BASE_BRICK_VERSION}`,
    `  app_brick: ${brickId}@1.0.0`,
    "  update_channel: awshare-verified",
    `summary: ${JSON.stringify(brief.slice(0, 600))}`
  ].join("\n");
}

const gigsTableReady = new WeakSet();

async function ensureGigsTables(db) {
  if (!db || gigsTableReady.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS openaw_gigs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      app_slug TEXT NOT NULL,
      brief TEXT NOT NULL,
      spec_yaml TEXT NOT NULL DEFAULT '',
      tier_id TEXT NOT NULL DEFAULT 'app_micro_brick',
      budget_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'usd',
      foundation_fee_bps INTEGER NOT NULL DEFAULT 1000,
      foundation_fee_cents INTEGER NOT NULL DEFAULT 0,
      builder_payout_cents INTEGER NOT NULL DEFAULT 0,
      fulfillment_mode TEXT NOT NULL DEFAULT 'openaw_members',
      brick_id TEXT NOT NULL,
      base_brick_version TEXT NOT NULL DEFAULT '1.0.0',
      status TEXT NOT NULL DEFAULT 'open',
      posted_by_user_id TEXT NOT NULL DEFAULT '',
      posted_by_login TEXT NOT NULL DEFAULT 'guest',
      claimed_by_user_id TEXT NOT NULL DEFAULT '',
      claimed_by_login TEXT NOT NULL DEFAULT '',
      stripe_connect_account_id TEXT NOT NULL DEFAULT '',
      commerce_order_id TEXT NOT NULL DEFAULT '',
      checkout_url TEXT NOT NULL DEFAULT '',
      repo_url TEXT NOT NULL DEFAULT '',
      pages_url TEXT NOT NULL DEFAULT '',
      bundle_sha256 TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_gigs_status ON openaw_gigs(status, created_at)`,
    `CREATE TABLE IF NOT EXISTS openaw_gig_submissions (
      id TEXT PRIMARY KEY,
      gig_id TEXT NOT NULL,
      builder_user_id TEXT NOT NULL,
      builder_login TEXT NOT NULL,
      repo_url TEXT NOT NULL,
      pages_url TEXT NOT NULL DEFAULT '',
      brick_id TEXT NOT NULL,
      bundle_sha256 TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'submitted',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_openaw_gig_subs_gig ON openaw_gig_submissions(gig_id)`,
    `CREATE TABLE IF NOT EXISTS openaw_builder_profiles (
      user_id TEXT PRIMARY KEY,
      login TEXT NOT NULL,
      headline TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      github_handle TEXT NOT NULL DEFAULT '',
      stripe_connect_account_id TEXT NOT NULL DEFAULT '',
      payouts_enabled INTEGER NOT NULL DEFAULT 0,
      completed_gigs INTEGER NOT NULL DEFAULT 0,
      total_earned_cents INTEGER NOT NULL DEFAULT 0,
      foundation_contributed_cents INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`
  ];
  for (const sql of stmts) {
    await db.prepare(sql).run();
  }
  gigsTableReady.add(db);
}

function formatGigRow(row) {
  if (!row) return null;
  const budgetCents = Number(row.budget_cents || 0);
  const feeBps = Number(row.foundation_fee_bps ?? DEFAULT_FOUNDATION_FEE_BPS);
  const feeCents = Number(row.foundation_fee_cents || 0);
  const payoutCents = Number(row.builder_payout_cents || Math.max(0, budgetCents - feeCents));
  return {
    id: row.id,
    title: row.title,
    app_slug: row.app_slug,
    brief: row.brief,
    spec_yaml: row.spec_yaml || "",
    tier_id: row.tier_id,
    budget_cents: budgetCents,
    budget_usd: Number((budgetCents / 100).toFixed(2)),
    currency: row.currency || "usd",
    foundation_fee_bps: feeBps,
    foundation_fee_percent: Number((feeBps / 100).toFixed(2)),
    foundation_fee_cents: feeCents,
    foundation_fee_usd: Number((feeCents / 100).toFixed(2)),
    builder_payout_cents: payoutCents,
    builder_payout_usd: Number((payoutCents / 100).toFixed(2)),
    fulfillment_mode: row.fulfillment_mode || "openaw_members",
    brick_id: row.brick_id,
    base_brick_version: row.base_brick_version || BASE_BRICK_VERSION,
    status: row.status,
    posted_by_login: row.posted_by_login || "guest",
    claimed_by_login: row.claimed_by_login || "",
    commerce_order_id: row.commerce_order_id || "",
    checkout_url: row.checkout_url || `${APP_FACTORY_URL}?gig=${encodeURIComponent(row.id)}`,
    repo_url: row.repo_url || "",
    pages_url: row.pages_url || "",
    bundle_sha256: row.bundle_sha256 || "",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function resolveUser(req, env, deps) {
  if (deps.sessionUser) {
    const su = await deps.sessionUser(req, env);
    if (su) return su;
  }
  if (deps.tokenUser) {
    const tu = await deps.tokenUser(req, env);
    if (tu) return tu;
  }
  return null;
}

async function getTreasuryStats(db) {
  const row = await db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_gigs,
      SUM(CASE WHEN status IN ('claimed', 'in_review') THEN 1 ELSE 0 END) AS active_gigs,
      SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_gigs,
      COALESCE(SUM(CASE WHEN status = 'delivered' THEN builder_payout_cents ELSE 0 END), 0) AS total_builder_payout_cents,
      COALESCE(SUM(CASE WHEN status = 'delivered' THEN foundation_fee_cents ELSE 0 END), 0) AS total_foundation_fee_cents
    FROM openaw_gigs
  `).first();
  const buildersRow = await db.prepare("SELECT COUNT(*) AS n FROM openaw_builder_profiles").first();
  return {
    open_gigs: Number(row?.open_gigs || 0),
    active_gigs: Number(row?.active_gigs || 0),
    delivered_gigs: Number(row?.delivered_gigs || 0),
    registered_builders: Number(buildersRow?.n || 0),
    total_builder_payout_usd: Number((Number(row?.total_builder_payout_cents || 0) / 100).toFixed(2)),
    total_foundation_fee_usd: Number((Number(row?.total_foundation_fee_cents || 0) / 100).toFixed(2))
  };
}

const GIGS_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>openAW Gigs &amp; App Factory — 90% to Builders · 10% to Aitherium Foundation</title>
  <link rel="stylesheet" href="/gigs.css" />
</head>
<body>
  <main class="gigs-shell">
    <h1>openAW Gigs &amp; App Factory</h1>
    <p>Facilitate fixed-scope app builds to openAW.org members with composable aw* bricks — 90% paid to builders via Stripe Connect, 10% to the Aitherium Foundation.</p>
    <p><a href="https://aitherium.com/build">Open App Factory Checkout</a> · <a href="/api/gigs/config">View Config JSON</a></p>
  </main>
</body>
</html>`;

async function handleGigsPage(req, env, url) {
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=180, stale-while-revalidate=600"
  };
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    try {
      const cleanUrl = new URL("/gigs", url.origin);
      let res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method }));
      if (!res || (!res.ok && res.status !== 304)) {
        const assetUrl = new URL("/gigs.html", url.origin);
        res = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: req.method }));
      }
      if (res && res.ok) {
        const out = new Response(req.method === "HEAD" ? null : res.body, res);
        for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
        return out;
      }
      if (res && res.status === 304) return res;
    } catch {
      // Fall through to inline HTML fallback
    }
  }
  return new Response(req.method === "HEAD" ? null : GIGS_FALLBACK_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "gigs"
    }
  });
}

async function handleGigsRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, readJson, isSiteAdmin } = deps;
  const p = url.pathname.replace(/\/+$/, "");
  const m = req.method;

  if (!env || !env.DB) return errorResponse(503, "db_unavailable", "Gigs database unavailable");
  await ensureGigsTables(env.DB);

  // GET /api/gigs/config — public pricing, 90/10 Foundation split, live treasury stats
  if (p === "/api/gigs/config") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const stats = await getTreasuryStats(env.DB);
    return json({
      ok: true,
      marketplace: "openAW Gigs & App Factory",
      app_factory_url: APP_FACTORY_URL,
      base_brick: { id: BASE_BRICK_ID, version: BASE_BRICK_VERSION },
      foundation_split: {
        foundation_name: FOUNDATION_NAME,
        foundation_fee_bps: DEFAULT_FOUNDATION_FEE_BPS,
        foundation_fee_percent: 10.0,
        builder_share_percent: 90.0,
        payout_rail: "stripe_connect",
        note: "openAW.org member builders keep 90% via Stripe Connect; 10% sustains the Aitherium Foundation and shared aw-app-base updates."
      },
      tiers: GIG_TIERS.map((t) => ({
        ...t,
        budget_usd: Number((t.budget_cents / 100).toFixed(2)),
        ...computeSplit(t.budget_cents, DEFAULT_FOUNDATION_FEE_BPS)
      })),
      stats
    });
  }

  // GET /api/gigs — browse gigs (?status=open|claimed|in_review|delivered&tier=...)
  if (p === "/api/gigs" && (m === "GET" || m === "HEAD")) {
    const statusFilter = (url.searchParams.get("status") || "").trim().toLowerCase();
    const tierFilter = (url.searchParams.get("tier") || "").trim();
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 40)));
    const where = [];
    const args = [];
    if (statusFilter && ["open", "claimed", "in_review", "delivered", "cancelled"].includes(statusFilter)) {
      where.push("status = ?");
      args.push(statusFilter);
    }
    if (tierFilter) {
      where.push("tier_id = ?");
      args.push(tierFilter);
    }
    const sql = `SELECT * FROM openaw_gigs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`;
    args.push(limit);
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    const stats = await getTreasuryStats(env.DB);
    return json({
      ok: true,
      gigs: (results || []).map(formatGigRow),
      count: (results || []).length,
      foundation_fee_percent: 10.0,
      builder_share_percent: 90.0,
      stats
    });
  }

  // POST /api/gigs — post a new gig (authenticated openAW member required so spam stays out)
  if (p === "/api/gigs" && m === "POST") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to openaw.org to post a gig");
    const body = await readJson(req);
    const title = String(body?.title || "").trim().slice(0, 100);
    const brief = String(body?.brief || "").trim().slice(0, 6000);
    if (title.length < 3 || brief.length < 15) {
      return errorResponse(400, "invalid", "Provide a title (3+ chars) and brief (15+ chars)");
    }
    const tierSpec = GIG_TIERS.find((t) => t.id === body?.tier_id) || null;
    const tierId = tierSpec ? tierSpec.id : (body?.tier_id === "custom" ? "custom" : "app_micro_brick");
    let budgetCents = tierSpec ? tierSpec.budget_cents : Math.round(Number(body?.budget_usd || 299) * 100);
    if (!Number.isFinite(budgetCents) || budgetCents < 4900 || budgetCents > 2500000) {
      return errorResponse(400, "invalid_budget", "Budget must be between $49 and $25,000");
    }
    const fulfillmentMode = body?.fulfillment_mode === "factory_direct" ? "factory_direct" : "openaw_members";
    const feeBps = fulfillmentMode === "openaw_members" ? DEFAULT_FOUNDATION_FEE_BPS : 0;
    const split = computeSplit(budgetCents, feeBps);
    const appSlug = slugify(title);
    const brickId = `aw-${appSlug}`.slice(0, 48);
    const gigId = `gig_${randomHex(6)}`;
    const specYaml = buildGigSpecYaml({
      title,
      slug: appSlug,
      brickId,
      tierId,
      budgetCents,
      split,
      brief,
      fulfillmentMode
    });
    const checkoutUrl = `${APP_FACTORY_URL}?gig=${encodeURIComponent(gigId)}&tier=${encodeURIComponent(tierId)}`;
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO openaw_gigs (
        id, title, app_slug, brief, spec_yaml, tier_id, budget_cents, currency,
        foundation_fee_bps, foundation_fee_cents, builder_payout_cents,
        fulfillment_mode, brick_id, base_brick_version, status,
        posted_by_user_id, posted_by_login, checkout_url, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).bind(
      gigId, title, appSlug, brief, specYaml, tierId, budgetCents, "usd",
      split.foundation_fee_bps, split.foundation_fee_cents, split.builder_payout_cents,
      fulfillmentMode, brickId, BASE_BRICK_VERSION, "open",
      String(user.id), String(user.login || "member"), checkoutUrl, nowIso, nowIso
    ).run();

    const row = await env.DB.prepare("SELECT * FROM openaw_gigs WHERE id = ?").bind(gigId).first();
    return json({ ok: true, gig: formatGigRow(row) }, 201);
  }

  // GET|POST /api/gigs/builder/profile — openAW member builder profile & Stripe Connect payout ID
  if (p === "/api/gigs/builder/profile") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to manage your openAW builder profile");
    if (m === "GET" || m === "HEAD") {
      const prof = await env.DB.prepare("SELECT * FROM openaw_builder_profiles WHERE user_id = ?").bind(String(user.id)).first();
      return json({
        ok: true,
        profile: prof
          ? {
              user_id: prof.user_id,
              login: prof.login,
              headline: prof.headline,
              skills: JSON.parse(prof.skills_json || "[]"),
              github_handle: prof.github_handle,
              stripe_connect_account_id: prof.stripe_connect_account_id,
              payouts_enabled: Boolean(prof.payouts_enabled),
              completed_gigs: Number(prof.completed_gigs || 0),
              total_earned_usd: Number((Number(prof.total_earned_cents || 0) / 100).toFixed(2)),
              foundation_contributed_usd: Number((Number(prof.foundation_contributed_cents || 0) / 100).toFixed(2))
            }
          : null
      });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const headline = String(body?.headline || "").trim().slice(0, 160);
      const githubHandle = String(body?.github_handle || user.login || "").trim().slice(0, 64);
      const skills = Array.isArray(body?.skills)
        ? body.skills.map((s) => String(s || "").trim().slice(0, 32)).filter(Boolean).slice(0, 12)
        : [];
      const connectAcct = String(body?.stripe_connect_account_id || "").trim();
      if (connectAcct && !/^acct_[A-Za-z0-9]{6,64}$/.test(connectAcct)) {
        return errorResponse(400, "invalid_stripe_account", "Stripe Connect account must look like acct_...");
      }
      const nowIso = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO openaw_builder_profiles (
          user_id, login, headline, skills_json, github_handle, stripe_connect_account_id, payouts_enabled, updated_at
        ) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET
          login = excluded.login,
          headline = excluded.headline,
          skills_json = excluded.skills_json,
          github_handle = excluded.github_handle,
          stripe_connect_account_id = excluded.stripe_connect_account_id,
          payouts_enabled = excluded.payouts_enabled,
          updated_at = excluded.updated_at
      `).bind(
        String(user.id), String(user.login || "member"), headline, JSON.stringify(skills),
        githubHandle, connectAcct, connectAcct ? 1 : 0, nowIso
      ).run();
      const prof = await env.DB.prepare("SELECT * FROM openaw_builder_profiles WHERE user_id = ?").bind(String(user.id)).first();
      return json({
        ok: true,
        profile: {
          user_id: prof.user_id,
          login: prof.login,
          headline: prof.headline,
          skills: JSON.parse(prof.skills_json || "[]"),
          github_handle: prof.github_handle,
          stripe_connect_account_id: prof.stripe_connect_account_id,
          payouts_enabled: Boolean(prof.payouts_enabled),
          completed_gigs: Number(prof.completed_gigs || 0),
          total_earned_usd: Number((Number(prof.total_earned_cents || 0) / 100).toFixed(2)),
          foundation_contributed_usd: Number((Number(prof.foundation_contributed_cents || 0) / 100).toFixed(2))
        }
      });
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // Gig item routes: /api/gigs/:id, /claim, /submit, /approve
  const gigActionMatch = /^\/api\/gigs\/(gig_[0-9a-f]{12})(?:\/(claim|submit|approve))?$/.exec(p);
  if (!gigActionMatch) return null;
  const gigId = gigActionMatch[1];
  const action = gigActionMatch[2] || "";

  const existing = await env.DB.prepare("SELECT * FROM openaw_gigs WHERE id = ?").bind(gigId).first();
  if (!existing) return errorResponse(404, "not_found", "Gig not found");

  // GET /api/gigs/:id
  if (!action && (m === "GET" || m === "HEAD")) {
    const { results: subs } = await env.DB.prepare(
      "SELECT * FROM openaw_gig_submissions WHERE gig_id = ? ORDER BY created_at DESC"
    ).bind(gigId).all();
    return json({ ok: true, gig: formatGigRow(existing), submissions: subs || [] });
  }

  // POST /api/gigs/:id/claim — atomic claim by signed-in openAW member
  if (action === "claim" && m === "POST") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to claim an openAW gig");
    const body = await readJson(req).catch(() => ({}));
    let connectAcct = String(body?.stripe_connect_account_id || "").trim();
    if (!connectAcct) {
      const prof = await env.DB.prepare("SELECT stripe_connect_account_id FROM openaw_builder_profiles WHERE user_id = ?")
        .bind(String(user.id)).first();
      connectAcct = String(prof?.stripe_connect_account_id || "");
    }
    if (connectAcct && !/^acct_[A-Za-z0-9]{6,64}$/.test(connectAcct)) {
      return errorResponse(400, "invalid_stripe_account", "Invalid Stripe Connect account id");
    }
    if (existing.status !== "open") {
      return errorResponse(409, "already_claimed", `Gig is already ${existing.status}`);
    }
    const nowIso = new Date().toISOString();
    const res = await env.DB.prepare(`
      UPDATE openaw_gigs
      SET status = 'claimed', claimed_by_user_id = ?, claimed_by_login = ?,
          stripe_connect_account_id = ?, updated_at = ?
      WHERE id = ? AND status = 'open'
    `).bind(String(user.id), String(user.login || "member"), connectAcct, nowIso, gigId).run();
    const changed = Number(res?.meta?.changes ?? 1);
    if (changed === 0) return errorResponse(409, "already_claimed", "Gig was just claimed by another builder");

    // Ensure builder profile row exists
    await env.DB.prepare(`
      INSERT OR IGNORE INTO openaw_builder_profiles (user_id, login, github_handle, stripe_connect_account_id, payouts_enabled, updated_at)
      VALUES (?,?,?,?,?,?)
    `).bind(String(user.id), String(user.login || "member"), String(user.login || ""), connectAcct, connectAcct ? 1 : 0, nowIso).run();

    const updated = await env.DB.prepare("SELECT * FROM openaw_gigs WHERE id = ?").bind(gigId).first();
    return json({ ok: true, gig: formatGigRow(updated) });
  }

  // POST /api/gigs/:id/submit — assigned builder submits repo + GitHub Pages + aw* brick + awshare SHA-256
  if (action === "submit" && m === "POST") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to submit deliverables");
    if (String(existing.claimed_by_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the assigned openAW builder may submit deliverables");
    }
    if (!["claimed", "in_review"].includes(existing.status)) {
      return errorResponse(409, "invalid_state", `Cannot submit while gig is ${existing.status}`);
    }
    const body = await readJson(req);
    const repoUrl = String(body?.repo_url || "").trim();
    const pagesUrl = String(body?.pages_url || "").trim();
    const bundleSha = String(body?.bundle_sha256 || "").trim().toLowerCase();
    const notes = String(body?.notes || "").trim().slice(0, 2000);
    if (!isValidGitHubUrl(repoUrl)) {
      return errorResponse(400, "invalid_repo_url", "Provide a valid https://github.com/... repository URL");
    }
    if (pagesUrl && !isValidHttpsUrl(pagesUrl)) {
      return errorResponse(400, "invalid_pages_url", "Live preview / Pages URL must be https://");
    }
    if (bundleSha && !/^[0-9a-f]{64}$/.test(bundleSha)) {
      return errorResponse(400, "invalid_sha256", "bundle_sha256 must be a 64-char hex SHA-256 digest");
    }
    const subId = `sub_${randomHex(6)}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO openaw_gig_submissions (
        id, gig_id, builder_user_id, builder_login, repo_url, pages_url, brick_id, bundle_sha256, notes, status, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
    `).bind(
      subId, gigId, String(user.id), String(user.login || "member"),
      repoUrl, pagesUrl, existing.brick_id, bundleSha, notes, "submitted", nowIso
    ).run();

    await env.DB.prepare(`
      UPDATE openaw_gigs
      SET status = 'in_review', repo_url = ?, pages_url = ?, bundle_sha256 = ?, updated_at = ?
      WHERE id = ?
    `).bind(repoUrl, pagesUrl, bundleSha, nowIso, gigId).run();

    const updated = await env.DB.prepare("SELECT * FROM openaw_gigs WHERE id = ?").bind(gigId).first();
    return json({ ok: true, submission_id: subId, gig: formatGigRow(updated) });
  }

  // POST /api/gigs/:id/approve — poster or site admin approves delivery, crediting builder 90% & Foundation 10%
  if (action === "approve" && m === "POST") {
    const user = await resolveUser(req, env, deps);
    if (!user) return errorResponse(401, "auth_required", "Sign in to approve gig delivery");
    const admin = typeof isSiteAdmin === "function" ? Boolean(isSiteAdmin(user, env)) : false;
    if (!admin && String(existing.posted_by_user_id) !== String(user.id)) {
      return errorResponse(403, "forbidden", "Only the gig poster or a platform admin may approve delivery");
    }
    if (existing.status !== "in_review") {
      return errorResponse(409, "invalid_state", `Gig must be in_review to approve (currently ${existing.status})`);
    }
    const nowIso = new Date().toISOString();
    await env.DB.prepare("UPDATE openaw_gigs SET status = 'delivered', updated_at = ? WHERE id = ?")
      .bind(nowIso, gigId).run();
    await env.DB.prepare("UPDATE openaw_gig_submissions SET status = 'approved' WHERE gig_id = ?")
      .bind(gigId).run();

    if (existing.claimed_by_user_id) {
      await env.DB.prepare(`
        UPDATE openaw_builder_profiles
        SET completed_gigs = completed_gigs + 1,
            total_earned_cents = total_earned_cents + ?,
            foundation_contributed_cents = foundation_contributed_cents + ?,
            updated_at = ?
        WHERE user_id = ?
      `).bind(
        Number(existing.builder_payout_cents || 0),
        Number(existing.foundation_fee_cents || 0),
        nowIso,
        String(existing.claimed_by_user_id)
      ).run();
    }

    const updated = await env.DB.prepare("SELECT * FROM openaw_gigs WHERE id = ?").bind(gigId).first();
    const builderProf = existing.claimed_by_user_id
      ? await env.DB.prepare("SELECT completed_gigs, total_earned_cents, foundation_contributed_cents FROM openaw_builder_profiles WHERE user_id = ?")
          .bind(String(existing.claimed_by_user_id)).first()
      : null;

    return json({
      ok: true,
      gig: formatGigRow(updated),
      payout_split: {
        builder_login: existing.claimed_by_login,
        builder_payout_cents: Number(existing.builder_payout_cents || 0),
        foundation_fee_cents: Number(existing.foundation_fee_cents || 0),
        foundation_name: FOUNDATION_NAME,
        builder_totals: builderProf || null
      }
    });
  }

  return errorResponse(405, "method_not_allowed", "Method not allowed");
}

const GIGS_MCP_TOOLS = [
  {
    name: "gigs_list",
    description: "List open or active openAW.org App Factory gigs with transparent 90% builder / 10% Aitherium Foundation payout split.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "claimed", "in_review", "delivered"] },
        limit: { type: "integer", minimum: 1, maximum: 100 }
      }
    }
  },
  {
    name: "gigs_post",
    description: "Post a new fixed-scope app build gig on openaw.org for verified member builders (90% builder / 10% Foundation).",
    inputSchema: {
      type: "object",
      required: ["title", "brief"],
      properties: {
        title: { type: "string" },
        brief: { type: "string" },
        tier_id: { type: "string", enum: ["app_micro_brick", "app_fullstack_brick", "app_brick_updates_monthly", "custom"] },
        budget_usd: { type: "number" }
      }
    }
  },
  {
    name: "gigs_claim",
    description: "Claim an open openaw.org gig as the authenticated member builder (90% payout via Stripe Connect).",
    inputSchema: {
      type: "object",
      required: ["gig_id"],
      properties: {
        gig_id: { type: "string" },
        stripe_connect_account_id: { type: "string" }
      }
    }
  },
  {
    name: "gigs_submit",
    description: "Submit GitHub repo, live GitHub Pages URL, and verified awshare bundle SHA-256 for a claimed openaw.org gig.",
    inputSchema: {
      type: "object",
      required: ["gig_id", "repo_url"],
      properties: {
        gig_id: { type: "string" },
        repo_url: { type: "string" },
        pages_url: { type: "string" },
        bundle_sha256: { type: "string" },
        notes: { type: "string" }
      }
    }
  }
];

async function handleGigsMcpTool(name, args, ctxObj) {
  if (!["gigs_list", "gigs_post", "gigs_claim", "gigs_submit"].includes(name)) return null;
  const { env, user, ToolError } = ctxObj;
  if (!env || !env.DB) throw new ToolError("Gigs database unavailable");
  await ensureGigsTables(env.DB);

  const syntheticDeps = {
    json: (data, status = 200) => ({ _status: status, data }),
    errorResponse: (status, code, message) => ({ _status: status, error: { code, message } }),
    readJson: async () => args || {},
    sessionUser: async () => user || null,
    tokenUser: async () => user || null,
    isSiteAdmin: ctxObj.isSiteAdmin
  };

  let method = "GET";
  let path = "/api/gigs";
  if (name === "gigs_list") {
    const q = new URLSearchParams();
    if (args?.status) q.set("status", String(args.status));
    if (args?.limit) q.set("limit", String(args.limit));
    path = `/api/gigs${q.toString() ? "?" + q.toString() : ""}`;
  } else if (name === "gigs_post") {
    method = "POST";
    path = "/api/gigs";
  } else if (name === "gigs_claim") {
    method = "POST";
    path = `/api/gigs/${encodeURIComponent(String(args?.gig_id || ""))}/claim`;
  } else if (name === "gigs_submit") {
    method = "POST";
    path = `/api/gigs/${encodeURIComponent(String(args?.gig_id || ""))}/submit`;
  }

  const reqUrl = new URL(`https://www.openaw.org${path}`);
  const out = await handleGigsRoute(new Request(reqUrl.toString(), { method }), env, ctxObj.ctx, reqUrl, syntheticDeps);
  if (!out || out.error) {
    throw new ToolError(out?.error?.message || "Gig operation failed");
  }
  return out.data;
}

const GIGS_OPENAPI_PATHS = {
  "/api/gigs/config": {
    get: { summary: "openAW Gigs & App Factory pricing tiers, 90/10 Foundation split, and live treasury metrics" }
  },
  "/api/gigs": {
    get: { summary: "Browse open/active/delivered openAW member gigs with builder payout and Foundation fee breakdown" },
    post: { summary: "Post a fixed-scope composable app gig for openAW.org builders (90% builder / 10% Aitherium Foundation)" }
  },
  "/api/gigs/{id}": {
    get: { summary: "Inspect a gig's Spec YAML, deliverables, and submissions" }
  },
  "/api/gigs/{id}/claim": {
    post: { summary: "Atomically claim an open gig as an authenticated openAW.org member" }
  },
  "/api/gigs/{id}/submit": {
    post: { summary: "Submit GitHub repo, GitHub Pages URL, and verified awshare SHA-256 for a claimed gig" }
  },
  "/api/gigs/{id}/approve": {
    post: { summary: "Approve gig delivery, recording 90% builder payout and 10% Aitherium Foundation contribution" }
  },
  "/api/gigs/builder/profile": {
    get: { summary: "Get your openAW builder profile, earnings, and Foundation contribution totals" },
    post: { summary: "Register or update your openAW builder profile and Stripe Connect payout account" }
  }
};

export {
  FOUNDATION_NAME,
  DEFAULT_FOUNDATION_FEE_BPS,
  GIG_TIERS,
  computeSplit,
  ensureGigsTables,
  handleGigsPage,
  handleGigsRoute,
  GIGS_MCP_TOOLS,
  handleGigsMcpTool,
  GIGS_OPENAPI_PATHS
};
