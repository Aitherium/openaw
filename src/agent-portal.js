// src/agent-portal.js — Personal Agent D1 Persistence, Portable Blueprint API & /docs/agents Docs
// Additive D1 persistence (strictly per-statement prepare().run(), zero destructive DDL) +
// portable awdk/openAW agent blueprint generator + /docs/agents documentation & /create-agent -> chat redirect.

const agentPortalTablesReady = new WeakSet();

const MAX_BODY_BYTES = 32 * 1024;
const MAX_AGENTS_PER_USER = 50;

export const AUTONOMY_TIERS = Object.freeze([
  {
    id: "t2_ask_first",
    code: "T2",
    label: "Ask First",
    badge: "Full Control",
    recommended: false,
    summary: "Your agent prepares every draft, reply, or action and waits for your tap before anything happens.",
    example: "Great when you are just getting started or handling sensitive messages."
  },
  {
    id: "t1_morning_brief",
    code: "T1",
    label: "60-Second Morning Brief",
    badge: "Recommended",
    recommended: true,
    summary: "Your agent organizes your inbox, tasks, and updates overnight into one calm daily brief you approve in 1 click.",
    example: "Best balance of time saved and peace of mind — approve, tweak, or skip in 60 seconds."
  },
  {
    id: "t0_quiet_autopilot",
    code: "T0",
    label: "Quiet Autopilot with Receipts",
    badge: "Hands-Free",
    recommended: false,
    summary: "Routine safe tasks run quietly in the background and leave a timestamped, undoable receipt for everything.",
    example: "High-risk actions still pause automatically for your approval."
  }
]);

const AUTONOMY_SET = new Set(AUTONOMY_TIERS.map((t) => t.id));

export const PORTAL_SUPERPOWERS = Object.freeze([
  {
    id: "morning_brief",
    label: "Morning Brief",
    icon: "⚡",
    plain: "One calm 60-second summary every morning instead of 50 notifications.",
    module: "hydra-ops"
  },
  {
    id: "whisperwell_chat",
    label: "Whisperwell Team Chat",
    icon: "💬",
    plain: "Keep team conversations sorted by topic so nothing gets buried.",
    module: "whisperwell"
  },
  {
    id: "servidora_helpdesk",
    label: "Servidora Help Desk",
    icon: "⛨",
    plain: "Track customer requests, IT tickets, and follow-ups automatically.",
    module: "servidora"
  },
  {
    id: "sophidora_wiki",
    label: "Sophidora Knowledge Base",
    icon: "❖",
    plain: "Turn repeated answers into a searchable team handbook automatically.",
    module: "sophidora"
  },
  {
    id: "serenehr_people",
    label: "SereneHR People",
    icon: "👥",
    plain: "Organize time-off requests, team directory, and onboarding checklists.",
    module: "serenehr"
  },
  {
    id: "web_research",
    label: "Web Research & Summaries",
    icon: "⌕",
    plain: "Read dozens of web sources and hand you clear, cited takeaways.",
    module: "aither-search"
  },
  {
    id: "daily_reminders",
    label: "Daily Reminders",
    icon: "⏰",
    plain: "Gentle nudges for deadlines, follow-ups, and personal routines.",
    module: "workloads"
  }
]);

const SUPERPOWER_SET = new Set(PORTAL_SUPERPOWERS.map((s) => s.id));

export const PORTAL_TEMPLATES = Object.freeze([
  {
    id: "morning-ops",
    icon: "⚡",
    name: "Morning Ops Assistant",
    tagline: "Turn overnight chaos into a 60-second plan.",
    description: "Reads your open requests, team messages, and deadlines overnight, then greets you with 3 clear decisions you can approve in one tap.",
    default_agent_name: "Sunny Ops",
    default_goal: "Summarize my overnight updates, flag anything urgent, and draft quick replies for my 60-second morning review.",
    default_tier: "t1_morning_brief",
    default_superpowers: ["morning_brief", "servidora_helpdesk", "whisperwell_chat", "daily_reminders"],
    sample_brief: {
      headline: "3 ready-to-approve items from overnight",
      items: [
        { tag: "Help Desk", title: "Reply to 2 routine support questions with verified handbook steps", tier: "T1" },
        { tag: "Team Chat", title: "Post today's 3 priorities to #daily-sync", tier: "T1" },
        { tag: "Pause & Check", title: "Approve Friday launch announcement before sending", tier: "T2" }
      ]
    }
  },
  {
    id: "personal-research",
    icon: "⌕",
    name: "Personal Research & Writer",
    tagline: "Read the web, verify facts, and draft cleanly.",
    description: "Researches topics across open sources with real citations, saves structured notes to your knowledge base, and drafts emails or briefs in your voice.",
    default_agent_name: "Lyra Briefs",
    default_goal: "Research topics I care about with real sources, organize key notes in my wiki, and prepare crisp 1-page summaries.",
    default_tier: "t1_morning_brief",
    default_superpowers: ["web_research", "sophidora_wiki", "morning_brief"],
    sample_brief: {
      headline: "Your morning reading & draft packet is ready",
      items: [
        { tag: "Research", title: "5-source comparison brief with clickable citations saved to Wiki", tier: "T0" },
        { tag: "Draft", title: "Newsletter intro polished and ready for your review", tier: "T1" },
        { tag: "Publish", title: "Confirm before posting your article publicly", tier: "T2" }
      ]
    }
  },
  {
    id: "small-business",
    icon: "🏪",
    name: "Small Business Helper",
    tagline: "Customer care, team onboarding & zero dropped balls.",
    description: "Keeps customer questions answered, new hires onboarded, and procedures written down — without paying per-seat SaaS fees.",
    default_agent_name: "Shopkeeper AI",
    default_goal: "Keep customer requests moving, organize team time-off and onboarding steps, and turn common questions into reusable guides.",
    default_tier: "t1_morning_brief",
    default_superpowers: ["morning_brief", "servidora_helpdesk", "sophidora_wiki", "serenehr_people"],
    sample_brief: {
      headline: "Customer & team checklist ready for 1-click sign-off",
      items: [
        { tag: "Customers", title: "Drafted friendly follow-up for 2 open support tickets", tier: "T1" },
        { tag: "People", title: "Prepared Day-1 onboarding checklist for your new hire", tier: "T1" },
        { tag: "Handbook", title: "Saved new FAQ answer to Sophidora Knowledge Base", tier: "T0" }
      ]
    }
  },
  {
    id: "life-schedule",
    icon: "🌿",
    name: "Life & Schedule Companion",
    tagline: "Stay calm, remember what matters, zero clutter.",
    description: "Collects household tasks, appointments, travel plans, and gentle reminders into one quiet daily check-in you actually enjoy reading.",
    default_agent_name: "Clover Guide",
    default_goal: "Keep track of my weekly plans, remind me ahead of deadlines, and help me prep for each day without noisy pings.",
    default_tier: "t2_ask_first",
    default_superpowers: ["morning_brief", "daily_reminders", "web_research"],
    sample_brief: {
      headline: "Calm daily check-in for your schedule",
      items: [
        { tag: "Today", title: "2 gentle reminders queued (dentist check-in & weekend trip list)", tier: "T1" },
        { tag: "Prep", title: "Gathered weather & packing checklist for Thursday", tier: "T0" },
        { tag: "Confirm", title: "Check if you want to reschedule Friday's reminder to Saturday", tier: "T2" }
      ]
    }
  },
  {
    id: "creator-media",
    icon: "🎬",
    name: "Creator & Media Partner",
    tagline: "Ideas, scripts, notes & community replies in flow.",
    description: "Tracks audience feedback, researches trends, organizes scripts in your wiki, and lines up community posts for your final approval.",
    default_agent_name: "Studio Muse",
    default_goal: "Organize content ideas, research references with links, and prep weekly community updates for my final approval.",
    default_tier: "t1_morning_brief",
    default_superpowers: ["web_research", "sophidora_wiki", "whisperwell_chat", "morning_brief"],
    sample_brief: {
      headline: "Content pipeline & audience pulse ready",
      items: [
        { tag: "Ideas", title: "3 trending topics researched with source links in your Wiki", tier: "T0" },
        { tag: "Community", title: "Grouped 12 listener questions by topic in Whisperwell", tier: "T1" },
        { tag: "Post", title: "Review & approve this week's announcement draft", tier: "T2" }
      ]
    }
  },
  {
    id: "site-tool-builder",
    icon: "🛠",
    name: "Site & Tool Builder",
    tagline: "Build pages, checklists & mini-apps in plain English.",
    description: "Turns plain-English descriptions into working pages, forms, and lightweight workspace tools — with automatic docs and safety checks.",
    default_agent_name: "Craft Builder",
    default_goal: "Help me turn ideas into simple web pages and helpful workspace tools, document how they work, and double-check changes before going live.",
    default_tier: "t2_ask_first",
    default_superpowers: ["sophidora_wiki", "servidora_helpdesk", "web_research", "morning_brief"],
    sample_brief: {
      headline: "Prototype & safety review ready",
      items: [
        { tag: "Build", title: "Drafted mobile-friendly signup page preview for your review", tier: "T1" },
        { tag: "Docs", title: "Updated plain-English setup guide in Sophidora Wiki", tier: "T0" },
        { tag: "Publish", title: "Waiting for your approval before publishing live", tier: "T2" }
      ]
    }
  }
]);

const TEMPLATE_SET = new Set(PORTAL_TEMPLATES.map((t) => t.id).concat(["custom"]));

export const OLD_VS_NEW_STEPS = Object.freeze([
  {
    step: "01",
    old_way: "Juggling 8 tabs, copying & pasting between chat, docs, tickets, and spreadsheets.",
    new_way: "One personal agent you name and own — connected to the exact tools you switch on."
  },
  {
    step: "02",
    old_way: "Drowning in constant pings and manually prompting AI from scratch every morning.",
    new_way: "A calm 60-Second Morning Brief where routine prep is grouped for 1-click approval."
  },
  {
    step: "03",
    old_way: "Locked inside someone else's cloud with black-box actions you can't inspect or take with you.",
    new_way: "Undoable receipts for every action, plus a portable file you can download to your phone or PC anytime."
  }
]);

const AGENT_PORTAL_DDL = [
  `CREATE TABLE IF NOT EXISTS saved_portal_agents (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    space_slug TEXT NOT NULL DEFAULT '',
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    role_template TEXT NOT NULL,
    goal TEXT NOT NULL,
    autonomy_tier TEXT NOT NULL,
    superpowers_json TEXT NOT NULL DEFAULT '[]',
    config_json TEXT NOT NULL DEFAULT '{}',
    downloads_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_saved_portal_agents_user
    ON saved_portal_agents (user_id, updated_at DESC)`
];

export async function ensureAgentPortalTables(env) {
  if (!env || !env.DB) return;
  if (agentPortalTablesReady.has(env.DB)) return;
  for (const stmt of AGENT_PORTAL_DDL) {
    await env.DB.prepare(stmt).run();
  }
  agentPortalTablesReady.add(env.DB);
}

export function sanitizeAgentSlug(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "my-agent";
}

function hasControlChars(str, allowNewlines = false) {
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0 || c === 127) return true;
    if (allowNewlines && (c === 10 || c === 13 || c === 9)) continue;
    if (c < 32) return true;
  }
  return false;
}

export function buildPortableAgentManifest(row, origin = "https://www.openaw.org") {
  const superpowers = Array.isArray(row.superpowers) ? row.superpowers : [];
  const tierInfo = AUTONOMY_TIERS.find((t) => t.id === row.autonomy_tier) || AUTONOMY_TIERS[1];
  const mappedPacks = superpowers
    .map((id) => {
      const sp = PORTAL_SUPERPOWERS.find((p) => p.id === id);
      return sp ? sp.module : null;
    })
    .filter(Boolean);
  return {
    schema: "aither.agent.portable/v1",
    format: "openaw-agent-blueprint",
    exported_at: row.updated_at || new Date().toISOString(),
    agent: {
      id: row.id || null,
      slug: row.slug,
      name: row.name,
      role_template: row.role_template,
      goal: row.goal,
      space_slug: row.space_slug || null,
      autonomy: {
        tier_id: tierInfo.id,
        trust_level: tierInfo.code,
        label: tierInfo.label,
        hard_t2_floor: ["external_send", "delete_data", "security_patch", "billing_write"],
        receipts_required: true,
        rollback_enabled: true
      },
      superpowers,
      awpack_modules: Array.from(new Set(mappedPacks)),
      openaw_origin: origin,
      import_commands: {
        awdk_cli: `pip install awdk && adk agent import ${row.slug}.aither-agent.json`,
        android_release: "https://github.com/Aitherium/awdk/releases/tag/aither-android-v1.9.44",
        desktop_release: "https://github.com/Aitherium/awdesk/releases"
      }
    }
  };
}

function formatAgentRow(row, origin) {
  let superpowers = [];
  let config = {};
  try { superpowers = JSON.parse(row.superpowers_json || "[]"); } catch { superpowers = []; }
  try { config = JSON.parse(row.config_json || "{}"); } catch { config = {}; }
  if (!Array.isArray(superpowers)) superpowers = [];
  const item = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    role_template: row.role_template,
    goal: row.goal,
    space_slug: row.space_slug || "",
    autonomy_tier: row.autonomy_tier,
    superpowers,
    config,
    downloads_count: Number(row.downloads_count || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
    download_url: `/api/agent-portal/agents/${encodeURIComponent(row.id)}/download`
  };
  item.manifest = buildPortableAgentManifest(item, origin);
  return item;
}

async function readBoundedJson(req, fail) {
  const lenHdr = req.headers.get("content-length");
  if (lenHdr && Number(lenHdr) > MAX_BODY_BYTES) {
    fail(413, "payload_too_large", "Request body exceeds 32 KiB limit.");
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    fail(413, "payload_too_large", "Request body exceeds 32 KiB limit.");
  }
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      fail(400, "invalid_json", "Expected a JSON object.");
    }
    return parsed;
  } catch (e) {
    if (e && e.status) throw e;
    fail(400, "invalid_json", "Malformed JSON body.");
  }
}

export function createAgentPortalRoutes(deps) {
  const { one, all, run, json, fail, newId, nowIso, appOrigin } = deps;

  return [
    ["GET", /^\/api\/agent-portal\/templates$/, async ({ env }) => {
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
      return json({
        ok: true,
        portal_url: `${origin}/?create-agent=1`,
        docs_url: `${origin}/docs/agents`,
        old_vs_new: OLD_VS_NEW_STEPS,
        autonomy_tiers: AUTONOMY_TIERS,
        superpowers: PORTAL_SUPERPOWERS,
        templates: PORTAL_TEMPLATES,
        downloads: {
          android_url: "https://github.com/Aitherium/awdk/releases/tag/aither-android-v1.9.44",
          android_version: "v1.9.44",
          desktop_url: "https://github.com/Aitherium/awdesk/releases",
          pwa_supported: true
        }
      });
    }],

    ["GET", /^\/api\/agent-portal\/mine$/, async ({ env, user }) => {
      if (!user || !user.id) fail(401, "auth_required", "Sign in to view your saved agents.");
      await ensureAgentPortalTables(env);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
      const rows = await all(
        env,
        `SELECT id, user_id, space_slug, slug, name, role_template, goal, autonomy_tier,
                superpowers_json, config_json, downloads_count, created_at, updated_at
           FROM saved_portal_agents
          WHERE user_id = ?
          ORDER BY updated_at DESC
          LIMIT 50`,
        user.id
      );
      return json({
        ok: true,
        agents: (rows || []).map((r) => formatAgentRow(r, origin))
      });
    }],

    ["POST", /^\/api\/agent-portal\/agents$/, async ({ req, env, user }) => {
      if (!user || !user.id) fail(401, "auth_required", "Sign in to save your agent.");
      await ensureAgentPortalTables(env);
      const body = await readBoundedJson(req, fail);

      const rawName = String(body.name || "").trim();
      if (rawName.length < 2 || rawName.length > 80) {
        fail(400, "invalid_name", "Agent name must be between 2 and 80 characters.");
      }
      if (hasControlChars(rawName, false)) {
        fail(400, "invalid_name", "Agent name cannot contain control characters or newlines.");
      }

      const rawGoal = String(body.goal || "").trim();
      if (rawGoal.length < 4 || rawGoal.length > 600) {
        fail(400, "invalid_goal", "Agent goal must be between 4 and 600 characters.");
      }
      if (hasControlChars(rawGoal, true)) {
        fail(400, "invalid_goal", "Agent goal contains invalid control characters.");
      }

      const roleTemplate = String(body.role_template || "morning-ops").trim().toLowerCase();
      if (!TEMPLATE_SET.has(roleTemplate)) {
        fail(400, "invalid_template", "Unknown starter template.");
      }

      const autonomyTier = String(body.autonomy_tier || "t1_morning_brief").trim().toLowerCase();
      if (!AUTONOMY_SET.has(autonomyTier)) {
        fail(400, "invalid_autonomy_tier", "Autonomy tier must be t2_ask_first, t1_morning_brief, or t0_quiet_autopilot.");
      }

      const rawSpace = String(body.space_slug || "").trim().toLowerCase();
      if (rawSpace && !/^[a-z0-9][a-z0-9-]{0,48}$/.test(rawSpace)) {
        fail(400, "invalid_space_slug", "Workspace slug must be lowercase letters, digits, or hyphens.");
      }

      const rawSuperpowers = Array.isArray(body.superpowers) ? body.superpowers : ["morning_brief"];
      const superpowers = [];
      for (const item of rawSuperpowers) {
        const key = String(item || "").trim().toLowerCase();
        if (!SUPERPOWER_SET.has(key)) {
          fail(400, "invalid_superpower", `Unknown superpower: ${key}`);
        }
        if (!superpowers.includes(key)) superpowers.push(key);
        if (superpowers.length >= 10) break;
      }
      if (!superpowers.length) superpowers.push("morning_brief");

      const rawSlug = body.slug ? String(body.slug).trim() : rawName;
      if (body.slug && hasControlChars(String(body.slug), false)) {
        fail(400, "invalid_slug", "Agent slug contains invalid characters.");
      }
      const safeSlug = sanitizeAgentSlug(rawSlug);

      const safeConfig = {};
      if (body.config && typeof body.config === "object" && !Array.isArray(body.config)) {
        if (typeof body.config.brief_time === "string" && /^\d{2}:\d{2}$/.test(body.config.brief_time)) {
          safeConfig.brief_time = body.config.brief_time;
        }
        if (typeof body.config.tone === "string" && ["calm", "concise", "friendly", "formal"].includes(body.config.tone)) {
          safeConfig.tone = body.config.tone;
        }
      }

      const countRow = await one(env, "SELECT COUNT(*) AS ct FROM saved_portal_agents WHERE user_id = ?", user.id);
      if (Number((countRow && countRow.ct) || 0) >= MAX_AGENTS_PER_USER) {
        fail(409, "agent_limit_reached", `You can save up to ${MAX_AGENTS_PER_USER} agents in your portal.`);
      }

      const id = newId("agt");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO saved_portal_agents
          (id, user_id, space_slug, slug, name, role_template, goal, autonomy_tier,
           superpowers_json, config_json, downloads_count, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?)`,
        id,
        user.id,
        rawSpace,
        safeSlug,
        rawName,
        roleTemplate,
        rawGoal,
        autonomyTier,
        JSON.stringify(superpowers),
        JSON.stringify(safeConfig),
        now,
        now
      );

      const saved = await one(env, "SELECT * FROM saved_portal_agents WHERE id = ? AND user_id = ?", id, user.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
      const formatted = formatAgentRow(saved, origin);
      return json({ ok: true, agent: formatted, manifest: formatted.manifest }, 201);
    }],

    ["DELETE", /^\/api\/agent-portal\/agents\/([A-Za-z0-9_-]{4,64})$/, async ({ env, user }, id) => {
      if (!user || !user.id) fail(401, "auth_required", "Sign in to manage your saved agents.");
      await ensureAgentPortalTables(env);
      const existing = await one(env, "SELECT id FROM saved_portal_agents WHERE id = ? AND user_id = ?", id, user.id);
      if (!existing) fail(404, "not_found", "Saved agent not found.");
      await run(env, "DELETE FROM saved_portal_agents WHERE id = ? AND user_id = ?", id, user.id);
      return json({ ok: true, deleted: true, id });
    }],

    ["GET", /^\/api\/agent-portal\/agents\/([A-Za-z0-9_-]{4,64})\/download$/, async ({ env, user }, id) => {
      if (!user || !user.id) fail(401, "auth_required", "Sign in to download your saved agent.");
      await ensureAgentPortalTables(env);
      const existing = await one(env, "SELECT * FROM saved_portal_agents WHERE id = ? AND user_id = ?", id, user.id);
      if (!existing) fail(404, "not_found", "Saved agent not found.");

      const now = nowIso();
      await run(
        env,
        "UPDATE saved_portal_agents SET downloads_count = downloads_count + 1, updated_at = ? WHERE id = ? AND user_id = ?",
        now,
        id,
        user.id
      );
      const updated = await one(env, "SELECT * FROM saved_portal_agents WHERE id = ? AND user_id = ?", id, user.id);
      const origin = typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org";
      const formatted = formatAgentRow(updated || existing, origin);
      const safeFileSlug = sanitizeAgentSlug(formatted.slug);
      return new Response(JSON.stringify(formatted.manifest, null, 2), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${safeFileSlug}.aither-agent.json"`,
          "x-content-type-options": "nosniff",
          "cache-control": "no-store"
        }
      });
    }]
  ];
}

const AGENT_PORTAL_FALLBACK_HTML = `<!doctype html>
<html lang="en" data-theme="aither" data-surface="obsidian" data-scheme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Personal Agents Guide &amp; Portable Blueprint Docs · openAW</title>
<link rel="canonical" href="https://www.openaw.org/docs/agents">
</head>
<body>
<main>
  <h1>Personal Agents Guide &amp; Portable Blueprint Docs</h1>
  <p>Create your personal AI agent interactively right inside the openAW chat, with T0/T1/T2 autonomy tiers, undoable receipts, and portable <code>.aither-agent.json</code> blueprints.</p>
  <p><a href="/?create-agent=1">Create Your Agent in Chat →</a></p>
</main>
</body>
</html>`;

export function handleCreateAgentRedirect(req, url) {
  const target = new URL("/", url.origin);
  target.searchParams.set("create-agent", "1");
  const rawFrom = String(url.searchParams.get("from") || url.searchParams.get("space") || "").trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9-]{0,48}$/.test(rawFrom)) {
    target.searchParams.set("from", rawFrom);
  }
  const rawTpl = String(url.searchParams.get("template") || "").trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9-]{0,48}$/.test(rawTpl)) {
    target.searchParams.set("template", rawTpl);
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: target.pathname + target.search,
      "cache-control": "no-store"
    }
  });
}

export async function handleAgentPortalPage(req, env, url) {
  const cacheControl = "public, max-age=300, stale-while-revalidate=86400";
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    const cleanUrl = new URL("/agent-portal.html", url.origin);
    const res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method, headers: req.headers }));
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      if (!headers.has("cache-control")) headers.set("cache-control", cacheControl);
      return new Response(req.method === "HEAD" ? null : res.body, { status: res.status, headers });
    }
    if (res.status === 304) return res;
  }
  return new Response(req.method === "HEAD" ? null : AGENT_PORTAL_FALLBACK_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "agent-portal"
    }
  });
}

export const AGENT_PORTAL_OPENAPI_PATHS = Object.freeze({
  "/api/agent-portal/templates": {
    get: { summary: "Casual-user starter agent blueprints, autonomy tiers, and Old Way vs New Way guide", tags: ["AgentPortal"] }
  },
  "/api/agent-portal/mine": {
    get: { summary: "List signed-in user's saved portal agents (user-scoped)", tags: ["AgentPortal"] }
  },
  "/api/agent-portal/agents": {
    post: { summary: "Create and persist a personalized portable agent blueprint", tags: ["AgentPortal"] }
  },
  "/api/agent-portal/agents/{id}": {
    delete: { summary: "Delete a saved portal agent owned by the signed-in user", tags: ["AgentPortal"] }
  },
  "/api/agent-portal/agents/{id}/download": {
    get: { summary: "Download a saved portal agent as a portable .aither-agent.json file", tags: ["AgentPortal"] }
  }
});
