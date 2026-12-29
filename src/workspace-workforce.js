// src/workspace-workforce.js — Aitherium Workforce & BusinessPilot (Free / Open-Source Tier)
// Strict openAW non-commercial invariants:
//   - ZERO dollar amounts, ZERO prices, ZERO checkout flows, ZERO commercial CTAs.
//   - Canonical 12 workforce/v1 AgentPacks (+ 3 starter templates alice/bob/carol) from github.com/Aitherium/workforce.
//   - Local-first, zero-noise BusinessPilot ops loop (Research -> Drafts -> Decision Card) via awdk / adk.

const WORKFORCE_REPO_URL = "https://github.com/Aitherium/workforce";
const HOSTED_TIER_URL = "https://a30.sh/workforce";

export const WORKFORCE_DEPARTMENTS = Object.freeze([
  Object.freeze({ id: "executive", label: "Executive & Ops" }),
  Object.freeze({ id: "research", label: "Research & Knowledge" }),
  Object.freeze({ id: "growth", label: "Growth & Content" }),
  Object.freeze({ id: "revenue", label: "Finance & Revenue" }),
  Object.freeze({ id: "engineering", label: "Engineering & QA" }),
  Object.freeze({ id: "security", label: "Security & Infra" }),
]);

function makePack(entry) {
  const id = entry.id;
  const isStarter = Boolean(entry.starter);
  return Object.freeze({
    id,
    name: entry.name,
    role: entry.role,
    department: entry.department,
    department_label: entry.department_label,
    principal_class: entry.principal_class || "agent",
    starter: isStarter,
    tier: "free",
    api_version: "workforce/v1",
    kind: "AgentPack",
    description: entry.description,
    skill: entry.skill,
    capabilities: Object.freeze([...entry.capabilities]),
    compilers: Object.freeze(["aither-adk", "claude-sdk", "managed-agents"]),
    safety: Object.freeze({
      default_to_unverified: true,
      case_log_mandatory_for_writes: true,
      policy_anchor_max_chars: 1800,
      decision_card_gated: true,
    }),
    manifest_path: `.INTEGRATIONS/brain-packs/pack/${id}/agent.yaml`,
    brain_pack_path: `.INTEGRATIONS/brain-packs/pack/${id}/brain_pack.yaml`,
    skill_path: `.INTEGRATIONS/brain-packs/pack/${id}/skills/${entry.skill}`,
    github_url: `${WORKFORCE_REPO_URL}/tree/main/.INTEGRATIONS/brain-packs/pack/${id}`,
    install_cmd: `adk pack install github:Aitherium/workforce/.INTEGRATIONS/brain-packs/pack/${id} && adk pack enable ${id}`,
  });
}

export const WORKFORCE_CORE_PACKS = Object.freeze([
  makePack({
    id: "atlas",
    name: "Atlas",
    role: "Platform Brain & Executive Orchestrator",
    department: "executive",
    department_label: "Executive & Ops",
    principal_class: "supervisor",
    description:
      "Monitors fleet health, routes escalations and Decision Cards to the operator, coordinates cross-agent operations, and governs config and rule changes.",
    skill: "executive-decision-routing.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "NET_HTTP", "ESCALATE_APPROVAL"],
  }),
  makePack({
    id: "lyra",
    name: "Lyra",
    role: "Research & Knowledge Synthesis Lead",
    department: "research",
    department_label: "Research & Knowledge",
    description:
      "Leads research, competitive intelligence, benchmark interpretation, and evidence-grounded knowledge synthesis. Every claim carries a named source, retrieval date, and calibrated confidence score.",
    skill: "evidence-research-brief.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO", "NET_HTTP"],
  }),
  makePack({
    id: "hera",
    name: "Hera",
    role: "Chief Marketing Officer & Growth Strategist",
    department: "growth",
    department_label: "Growth & Content",
    description:
      "Plans go-to-market campaigns, editorial calendars, positioning, funnel design, and attribution analysis while staging all external drafts for operator approval.",
    skill: "campaign-gtm-planning.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "NET_HTTP"],
  }),
  makePack({
    id: "saga",
    name: "Saga",
    role: "Storytelling, Narrative & Content Lead",
    department: "growth",
    department_label: "Growth & Content",
    description:
      "Crafts narratives, editorial threads, case studies, and brand storytelling. Every piece is grounded in verified facts from Lyra and staged as a reviewable draft before publication.",
    skill: "narrative-draft-staging.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE"],
  }),
  makePack({
    id: "iris",
    name: "Iris",
    role: "Visual Artisan & Design Director",
    department: "growth",
    department_label: "Growth & Content",
    description:
      "Directs visual identity systems, asset pipelines, decks, diagrams, and motion storyboards while keeping all brand-level changes approval-gated.",
    skill: "brand-asset-direction.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO"],
  }),
  makePack({
    id: "prospero",
    name: "Prospero",
    role: "VP Sales & Revenue Pipeline",
    department: "revenue",
    department_label: "Finance & Revenue",
    description:
      "Manages inbound lead qualification, deal pipeline tracking, proposal drafting, objection handling, and partnership follow-ups while staging all external outreach for human approval.",
    skill: "deal-pipeline-and-proposals.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "NET_HTTP"],
  }),
  makePack({
    id: "plutus",
    name: "Plutus",
    role: "Chief Finance Officer & Financial Governance",
    department: "revenue",
    department_label: "Finance & Revenue",
    description:
      "Oversees vendor onboarding, invoice three-way matching, AR/AP tracking, tax watchdogs, spend governance, and monthly close with strict operator approval gates.",
    skill: "invoice-and-spend-governance.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "NET_HTTP"],
  }),
  makePack({
    id: "demiurge",
    name: "Demiurge",
    role: "Code Architect & Software Craftsman",
    department: "engineering",
    department_label: "Engineering & QA",
    description:
      "Designs clean APIs and capability contracts, reviews pull requests, refactors brittle modules, improves test coverage, and enforces zero-hardcode standards.",
    skill: "pr-architecture-review.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO", "NET_HTTP"],
  }),
  makePack({
    id: "hydra",
    name: "Hydra",
    role: "QA & Code Review Guardian",
    department: "engineering",
    department_label: "Engineering & QA",
    description:
      "Read-only QA and build-quality guardian. Runs tests, linters, type checks, and pack consistency audits, reporting verifiable pass/fail evidence to the architect without mutating code.",
    skill: "build-qa-verification.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO"],
  }),
  makePack({
    id: "vera",
    name: "Vera",
    role: "Technical Documentation & Release Writer",
    department: "research",
    department_label: "Research & Knowledge",
    description:
      "Owns documentation gardening, API reference accuracy, release changelogs, and technical guides. Every documented endpoint, flag, and behavior is verified directly against repository source.",
    skill: "release-docs-gardening.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO"],
  }),
  makePack({
    id: "athena",
    name: "Athena",
    role: "Security & Compliance Oracle",
    department: "security",
    department_label: "Security & Infra",
    description:
      "Runs security audits, DLP checks, RLS and secrets-hygiene reviews, threat modeling, and compliance verification. Every finding is evidence-backed, severity-graded, and logged to case_log.",
    skill: "security-audit-triage.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO", "NET_HTTP"],
  }),
  makePack({
    id: "prometheus",
    name: "Prometheus",
    role: "Infrastructure & DevOps Titan",
    department: "security",
    department_label: "Security & Infra",
    description:
      "Manages service topology, container orchestration, tunnel and network health, CI/CD pipelines, and provisioning readiness while gating production mutations behind operator approval.",
    skill: "service-health-and-provisioning.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO", "NET_HTTP"],
  }),
]);

export const WORKFORCE_STARTER_PACKS = Object.freeze([
  makePack({
    id: "alice",
    name: "Alice",
    role: "People Operations (Starter Template)",
    department: "starter",
    department_label: "Starter Templates",
    starter: true,
    description:
      "Runs people operations: time-off requests, onboarding checklists, and routine HR questions. Every decision is logged with confidence and a rule citation.",
    skill: "time-off-approval.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "NET_HTTP"],
  }),
  makePack({
    id: "bob",
    name: "Bob",
    role: "Finance Operations (Starter Template)",
    department: "starter",
    department_label: "Starter Templates",
    starter: true,
    description:
      "Handles finance operations: invoice intake, expense checks, and budget questions. Escalates anything above the approval threshold and logs every call.",
    skill: "invoice-intake.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "NET_HTTP"],
  }),
  makePack({
    id: "carol",
    name: "Carol",
    role: "Customer Support (Starter Template)",
    department: "starter",
    department_label: "Starter Templates",
    starter: true,
    description:
      "Front-line customer support: answers questions from the knowledge base, opens tickets, and escalates anything she cannot resolve without inventing promises.",
    skill: "ticket-triage.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "NET_HTTP"],
  }),
]);

export const ALL_WORKFORCE_PACKS = Object.freeze([
  ...WORKFORCE_CORE_PACKS,
  ...WORKFORCE_STARTER_PACKS,
]);

const WORKFORCE_PACKS_BY_ID = new Map(ALL_WORKFORCE_PACKS.map((p) => [p.id, p]));

export const BUSINESS_PILOT_FREE = Object.freeze({
  id: "business-pilot-open",
  name: "BusinessPilot (Open Local-First Loop)",
  tier: "free",
  non_commercial: true,
  execution_mode: "local-first",
  runtime_stack: Object.freeze(["awdk", "adk", "awdecide", "awrise"]),
  zero_noise_prechecks: true,
  decision_card_gated: true,
  summary:
    "Open-source, local-first autonomous operations loop that turns daily research into staged drafts and raises a human-gated Decision Card only when verifiable action items exist.",
  loop_stages: Object.freeze([
    Object.freeze({
      step: 1,
      id: "research",
      title: "Research",
      lead_agents: Object.freeze(["lyra"]),
      mode: "read-only",
      summary:
        "Lyra scouts open web, release notes, and market hooks, compiling evidence-grounded briefs with source links and confidence scores.",
    }),
    Object.freeze({
      step: 2,
      id: "drafts",
      title: "Drafts",
      lead_agents: Object.freeze(["hera", "saga", "vera", "prospero"]),
      mode: "staged-local",
      summary:
        "Specialist personas turn verified briefs into reviewable blog drafts, social threads, release docs, and CRM follow-ups stored locally with zero unapproved external sends.",
    }),
    Object.freeze({
      step: 3,
      id: "decision_card",
      title: "Decision Card",
      lead_agents: Object.freeze(["atlas", "athena", "plutus"]),
      mode: "human-gated",
      summary:
        "Zero-noise prechecks skip empty ticks automatically. BusinessPilot queues an awdecide Decision Card only when one or more concrete items await explicit human sign-off.",
    }),
  ]),
  engines: Object.freeze([
    Object.freeze({
      id: "marketing",
      name: "Marketing & Editorial",
      owner_agents: Object.freeze(["hera", "saga", "iris"]),
      precheck: "Checks local editorial queue and scheduled content briefs; skips when zero ready drafts exist.",
      gated_actions: Object.freeze(["notify_newsletter_subscribers"]),
      approval_gate: "Decision Card required before any outbound newsletter or campaign send.",
    }),
    Object.freeze({
      id: "sales",
      name: "Sales & Lead Pipeline",
      owner_agents: Object.freeze(["prospero"]),
      precheck: "Verifies open unwelcomed leads and active deal follow-ups before queuing outreach.",
      gated_actions: Object.freeze(["send_lead_welcome", "send_drip_emails", "check_trial_expirations"]),
      approval_gate: "Decision Card required before any external email or customer outreach.",
    }),
    Object.freeze({
      id: "social",
      name: "Social Publishing",
      owner_agents: Object.freeze(["hera", "saga"]),
      precheck: "Scans staged social drafts; mints zero cards when draft queue is empty.",
      gated_actions: Object.freeze(["post_update", "publish_x_drafts"]),
      approval_gate: "Decision Card required before publishing any post to external channels.",
    }),
    Object.freeze({
      id: "support",
      name: "Support & Triage",
      owner_agents: Object.freeze(["carol", "atlas"]),
      precheck: "Reads open tickets and knowledge-base matches locally before escalating urgent items.",
      gated_actions: Object.freeze(["escalate_urgent", "check_github_issues"]),
      approval_gate: "Decision Card required for public issue replies or urgent customer escalations.",
    }),
    Object.freeze({
      id: "billing",
      name: "Finance & Ledger Watchdog",
      owner_agents: Object.freeze(["plutus", "bob"]),
      precheck: "Audits open invoices, overdue accounts, and plan expirations; silent on healthy books.",
      gated_actions: Object.freeze(["generate_invoices", "check_failed_payments", "sweep_expired_plans", "send_usage_alerts"]),
      approval_gate: "Strict human Decision Card required before any invoice, dunning, or ledger write.",
    }),
    Object.freeze({
      id: "docs",
      name: "Docs & Changelog Gardening",
      owner_agents: Object.freeze(["vera", "demiurge"]),
      precheck: "Diffs recent commits against docs and OpenAPI specs; stages clean Markdown patches.",
      gated_actions: Object.freeze(["apply_pack"]),
      approval_gate: "Pull request or Decision Card review required before merging doc or pack changes.",
    }),
    Object.freeze({
      id: "analytics",
      name: "Operations & Health Digest",
      owner_agents: Object.freeze(["lyra", "atlas"]),
      precheck: "Summarizes run history, latency, and error anomalies locally with zero telemetry egress.",
      gated_actions: Object.freeze([]),
      approval_gate: "Read-only local digest posted to your workspace channel.",
    }),
    Object.freeze({
      id: "launch",
      name: "Release & Launch Readiness",
      owner_agents: Object.freeze(["prometheus", "hydra", "athena"]),
      precheck: "Checks release blockers and test gates; skips when zero blockers need resolution.",
      gated_actions: Object.freeze(["deploy_swarm_build"]),
      approval_gate: "Decision Card required before any production deploy or swarm rollout.",
    }),
    Object.freeze({
      id: "autonomy",
      name: "Nightly Self-Review",
      owner_agents: Object.freeze(["atlas", "hydra", "athena"]),
      precheck: "Audits recent agent runs and proposes playbook diffs only when recurring failures appear.",
      gated_actions: Object.freeze(["apply_pack"]),
      approval_gate: "All skill.md and rule.md edits remain human-approved via git PR or Decision Card.",
    }),
  ]),
  cli_quickstart: Object.freeze([
    Object.freeze({
      step: 1,
      label: "Install awdk CLI & clone Workforce packs",
      cmd: "pip install awdk && git clone https://github.com/Aitherium/workforce.git",
    }),
    Object.freeze({
      step: 2,
      label: "Verify all 12 workforce/v1 packs locally",
      cmd: "cd workforce/.DAO-COMPANY-BRAIN && python3 -m pytest runtime/test_fleet_packs.py",
    }),
    Object.freeze({
      step: 3,
      label: "Run local fleet & inspect Decision Cards",
      cmd: "adk quickstart --local && awdecide list",
    }),
  ]),
  hosted_option: Object.freeze({
    label: "Optional Hosted & Managed Execution (a30.sh)",
    url: HOSTED_TIER_URL,
    note: "Run the open-source 12-pack Workforce and local BusinessPilot loop free on your own hardware via openAW, or explore isolated Aionyn-gated hosted execution on a30.sh.",
  }),
});

export function buildWorkforceManifest(origin = "https://www.openaw.org") {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  return {
    ok: true,
    service: "openaw-workforce",
    tier: "free",
    non_commercial: true,
    schema_version: "workforce/v1",
    page_url: `${base}/workforce`,
    repo_url: WORKFORCE_REPO_URL,
    total_core_packs: WORKFORCE_CORE_PACKS.length,
    total_starter_packs: WORKFORCE_STARTER_PACKS.length,
    departments: WORKFORCE_DEPARTMENTS,
    packs: WORKFORCE_CORE_PACKS,
    starter_packs: WORKFORCE_STARTER_PACKS,
    business_pilot: BUSINESS_PILOT_FREE,
    hosted_option: BUSINESS_PILOT_FREE.hosted_option,
  };
}

export function filterWorkforcePacks({ department = "", includeStarters = false, q = "" } = {}) {
  const dept = String(department || "").trim().toLowerCase();
  const query = String(q || "").trim().toLowerCase();
  let list = includeStarters ? [...ALL_WORKFORCE_PACKS] : [...WORKFORCE_CORE_PACKS];
  if (dept && dept !== "all") {
    list = list.filter((p) => p.department === dept);
  }
  if (query) {
    list = list.filter((p) => {
      const hay = `${p.id} ${p.name} ${p.role} ${p.department_label} ${p.description} ${p.skill}`.toLowerCase();
      return hay.includes(query);
    });
  }
  return list;
}

export function getWorkforcePack(id) {
  const key = String(id || "").trim().toLowerCase();
  return WORKFORCE_PACKS_BY_ID.get(key) || null;
}

export const WORKFORCE_OPENAPI_PATHS = Object.freeze({
  "/api/workforce": {
    get: {
      summary: "Free open-source Aitherium Workforce 12-persona pack shelf (workforce/v1) and local-first BusinessPilot ops loop manifest",
      security: [],
    },
  },
  "/api/workforce/packs": {
    get: {
      summary: "List and filter free open-source workforce/v1 AgentPacks (supports department, include_starters, and q query parameters)",
      security: [],
    },
  },
  "/api/workforce/packs/{id}": {
    get: {
      summary: "Fetch a single open-source workforce/v1 AgentPack manifest by persona id (e.g. atlas, lyra, demiurge, hera)",
      security: [],
    },
  },
  "/api/business-pilot": {
    get: {
      summary: "Open-source local-first BusinessPilot Research -> Drafts -> Decision Card loop, zero-noise prechecks, and engine gates",
      security: [],
    },
  },
});

export const WORKFORCE_MCP_TOOLS = Object.freeze([
  Object.freeze({
    name: "get_workforce_catalog",
    title: "Get openAW Free Workforce Packs & BusinessPilot Loop",
    description:
      "Return the free open-source Aitherium Workforce 12-persona AgentPack shelf (workforce/v1 from github.com/Aitherium/workforce) plus the local-first zero-noise BusinessPilot Research -> Drafts -> Decision Card loop.",
    inputSchema: {
      type: "object",
      properties: {
        pack_id: {
          type: "string",
          description: "Optional persona pack id (e.g. atlas, lyra, hera, demiurge, athena, prospero, plutus, prometheus, hydra, iris, saga, vera, alice, bob, carol)",
        },
        department: {
          type: "string",
          enum: ["executive", "research", "growth", "revenue", "engineering", "security", "starter"],
          description: "Optional department filter",
        },
        include_starters: {
          type: "boolean",
          description: "Include starter template packs (alice, bob, carol)",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }),
]);

export function handleWorkforceMcpTool(name, args, { env, appOrigin, ToolError }) {
  if (name !== "get_workforce_catalog") return null;
  const base = (typeof appOrigin === "function" ? appOrigin(env) : "") || "https://www.openaw.org";
  const manifest = buildWorkforceManifest(base);
  const pid = typeof args?.pack_id === "string" ? args.pack_id.trim().toLowerCase() : "";
  if (pid) {
    const pack = getWorkforcePack(pid);
    if (!pack) throw new ToolError(`Unknown workforce pack_id: ${pid}`);
    return {
      ok: true,
      tier: "free",
      non_commercial: true,
      schema_version: "workforce/v1",
      pack,
      business_pilot: manifest.business_pilot,
    };
  }
  const dept = typeof args?.department === "string" ? args.department.trim().toLowerCase() : "";
  const includeStarters = args?.include_starters === true || dept === "starter";
  const packs = filterWorkforcePacks({ department: dept, includeStarters });
  return {
    ...manifest,
    packs,
    filtered_count: packs.length,
  };
}

const PUBLIC_CACHE_HEADERS = Object.freeze({
  "cache-control": "public, max-age=300, stale-while-revalidate=86400",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "Content-Type, Accept",
});

export function isWorkforceApiPath(pathname) {
  return (
    pathname === "/api/workforce" ||
    pathname === "/api/workforce/" ||
    pathname === "/api/workforce/packs" ||
    pathname === "/api/workforce/packs/" ||
    /^\/api\/workforce\/packs\/[a-z0-9_-]+\/?$/i.test(pathname) ||
    pathname === "/api/workforce/business-pilot" ||
    pathname === "/api/workforce/business-pilot/" ||
    pathname === "/api/business-pilot" ||
    pathname === "/api/business-pilot/"
  );
}

export function handleWorkforceApiRoute(req, env, url, { json, errorResponse, appOrigin }) {
  const p = url.pathname.replace(/\/+$/, "") || "/";
  const m = req.method.toUpperCase();
  if (m === "OPTIONS") {
    return new Response(null, { status: 204, headers: PUBLIC_CACHE_HEADERS });
  }
  if (m !== "GET" && m !== "HEAD") {
    return errorResponse(405, "method_not_allowed", "Workforce catalog endpoints are read-only (GET/HEAD).");
  }
  const base = (typeof appOrigin === "function" ? appOrigin(env) : "") || url.origin;
  const send = (payload, status = 200) => {
    const res = json(payload, status, PUBLIC_CACHE_HEADERS);
    return m === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
  };

  if (p === "/api/workforce") {
    return send(buildWorkforceManifest(base));
  }
  if (p === "/api/workforce/packs") {
    const department = url.searchParams.get("department") || "";
    const includeStarters =
      url.searchParams.get("include_starters") === "1" ||
      url.searchParams.get("include_starters") === "true" ||
      department.toLowerCase() === "starter";
    const q = url.searchParams.get("q") || "";
    const packs = filterWorkforcePacks({ department, includeStarters, q });
    return send({
      ok: true,
      tier: "free",
      non_commercial: true,
      schema_version: "workforce/v1",
      repo_url: WORKFORCE_REPO_URL,
      total: packs.length,
      departments: WORKFORCE_DEPARTMENTS,
      packs,
    });
  }
  const packMatch = /^\/api\/workforce\/packs\/([a-z0-9_-]+)$/i.exec(p);
  if (packMatch) {
    const pack = getWorkforcePack(packMatch[1]);
    if (!pack) {
      return errorResponse(404, "not_found", `Unknown workforce/v1 AgentPack: ${packMatch[1]}`);
    }
    return send({
      ok: true,
      tier: "free",
      non_commercial: true,
      schema_version: "workforce/v1",
      repo_url: WORKFORCE_REPO_URL,
      pack,
    });
  }
  if (p === "/api/business-pilot" || p === "/api/workforce/business-pilot") {
    return send({
      ok: true,
      tier: "free",
      non_commercial: true,
      page_url: `${String(base).replace(/\/+$/, "")}/workforce#business-pilot`,
      repo_url: WORKFORCE_REPO_URL,
      business_pilot: BUSINESS_PILOT_FREE,
    });
  }
  return null;
}

const WORKFORCE_FALLBACK_HTML = `<!doctype html>
<html lang="en" data-theme="aither">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Aitherium Workforce &amp; BusinessPilot — Free Open-Source Tier · openAW</title>
  <meta name="description" content="Free open-source Aitherium Workforce 12-persona AgentPack shelf (workforce/v1) and local-first BusinessPilot Research -> Drafts -> Decision Card operations loop.">
  <link rel="canonical" href="https://www.openaw.org/workforce">
  <link rel="stylesheet" href="/openaw-themes.css?v=20261227p">
  <script defer src="/openaw-themes.js?v=20261227p"></script>
</head>
<body>
  <main>
    <h1>Aitherium Workforce &amp; BusinessPilot (Free Open-Source Tier)</h1>
    <p>12 portable workforce/v1 AgentPacks (athena, atlas, demiurge, hera, hydra, iris, lyra, plutus, prometheus, prospero, saga, vera) plus local-first zero-noise BusinessPilot ops loop with human-gated Decision Cards.</p>
    <p><a href="/api/workforce">Workforce JSON Manifest</a> · <a href="/api/business-pilot">BusinessPilot JSON Manifest</a> · <a href="https://github.com/Aitherium/workforce" target="_blank" rel="noopener noreferrer">GitHub Source</a></p>
  </main>
</body>
</html>`;

export async function handleWorkforcePage(req, env, url) {
  const cacheControl = "public, max-age=300, stale-while-revalidate=86400";
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    const cleanUrl = new URL("/workforce.html", url.origin);
    const res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method, headers: req.headers }));
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      if (!headers.has("cache-control")) headers.set("cache-control", cacheControl);
      return new Response(req.method === "HEAD" ? null : res.body, { status: res.status, headers });
    }
    if (res.status === 304) return res;
  }
  return new Response(req.method === "HEAD" ? null : WORKFORCE_FALLBACK_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "workforce",
    },
  });
}
