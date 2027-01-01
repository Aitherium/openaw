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

function agyUrlForPack(id, isStarter) {
  if (id === "iris") return "https://eusyra.com/";
  if (id === "athena") return "https://app.aitherium.com/microsec";
  if (id === "vesta") return "https://www.openaw.org/grants";
  if (isStarter) return "https://app.aitherium.com/agy";
  return `https://app.aitherium.com/${id}`;
}

function mcpUrlForPack(id) {
  if (id === "iris") return "https://eusyra.com/mcp";
  return "https://www.openaw.org/mcp";
}

export const WORKFORCE_EXECUTION_MODES = Object.freeze([
  "local_twin",
  "managed_cloud_twin",
  "hybrid_burst",
]);

export const WORKFORCE_HOSTING_MODES = Object.freeze([
  Object.freeze({
    id: "local_twin",
    label: "Self-Host / Local",
    hosting: "self_hosted",
    entitlement_required: false,
    description: "Open-source workforce/v1 AgentPack running on your own hardware or BYOK runtime via adk hire.",
  }),
  Object.freeze({
    id: "managed_cloud_twin",
    label: "Managed Cloud Twin",
    hosting: "managed_plan",
    entitlement_required: true,
    activate_url: "https://a30.sh/workforce",
    description: "Hosted cloud twin managed on AitherOS infrastructure. Requires an active Managed Plan entitlement.",
  }),
  Object.freeze({
    id: "hybrid_burst",
    label: "Hybrid Burst",
    hosting: "managed_plan",
    entitlement_required: true,
    activate_url: "https://a30.sh/workforce",
    description: "Local-first twin with managed cloud burst capacity. Requires an active Managed Plan entitlement.",
  }),
]);

function makePack(entry) {
  const id = entry.id;
  const isStarter = Boolean(entry.starter);
  const visibility = entry.visibility || (id === "plutus" ? "private" : "public");
  return Object.freeze({
    id,
    name: entry.name,
    role: entry.role,
    department: entry.department,
    department_label: entry.department_label,
    principal_class: entry.principal_class || "agent",
    starter: isStarter,
    tier: "free",
    visibility,
    api_version: "workforce/v1",
    kind: "AgentPack",
    description: entry.description,
    skill: entry.skill,
    capabilities: Object.freeze([...entry.capabilities]),
    execution_modes: WORKFORCE_EXECUTION_MODES,
    compilers: Object.freeze(["aither-adk", "claude-sdk", "managed-agents"]),
    agy_url: agyUrlForPack(id, isStarter),
    mcp_url: mcpUrlForPack(id),
    a2a_card_url: `https://www.openaw.org/.well-known/a2a/aitherium/${id}/agent.json`,
    safety: Object.freeze({
      default_to_unverified: true,
      case_log_mandatory_for_writes: true,
      policy_anchor_max_chars: 1800,
      decision_card_gated: true,
    }),
    manifest_path: `.INTEGRATIONS/brain-packs/pack/${id}/agent.yaml`,
    brain_pack_path: `.INTEGRATIONS/brain-packs/pack/${id}/brain_pack.yaml`,
    skill_path: `.INTEGRATIONS/brain-packs/pack/${id}/skills/${entry.skill}`,
    source_ref: `github:Aitherium/workforce/.INTEGRATIONS/brain-packs/pack/${id}`,
    github_url: `${WORKFORCE_REPO_URL}/tree/main/.INTEGRATIONS/brain-packs/pack/${id}`,
    install_cmd: `adk hire ${id}`,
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

export const WORKFORCE_SPECIALIST_PACKS = Object.freeze([
  makePack({
    id: "vesta",
    name: "Vesta",
    role: "Grants & Nonprofit Compliance Specialist",
    department: "revenue",
    department_label: "Finance & Revenue",
    visibility: "public",
    description:
      "Discovers federal, state, and foundation grants, drafts compliant narratives and budget tables, and tracks post-award compliance deadlines via GrantDesk.",
    skill: "grant-compliance-desk.md",
    capabilities: ["LLM_INFERENCE", "MEMORY_READ", "MEMORY_WRITE", "DB_WRITE", "FILE_IO", "NET_HTTP"],
  }),
]);

export const ALL_WORKFORCE_PACKS = Object.freeze([
  ...WORKFORCE_CORE_PACKS,
  ...WORKFORCE_STARTER_PACKS,
]);

const WORKFORCE_PACKS_BY_ID = new Map(
  [...ALL_WORKFORCE_PACKS, ...WORKFORCE_SPECIALIST_PACKS].map((p) => [p.id, p])
);

export const WORKFORCE_PRESETS = Object.freeze([
  Object.freeze({
    id: "all_12",
    label: "Full 12-Agent Workforce",
    description: "All 12 core workforce/v1 personas across Executive, Research, Growth, Revenue, Engineering, and Security.",
    pack_ids: Object.freeze(WORKFORCE_CORE_PACKS.map((p) => p.id)),
  }),
  Object.freeze({
    id: "starter_3",
    label: "Starter 3 Templates",
    description: "Alice (People Ops), Bob (Finance Ops), and Carol (Customer Support) starter templates.",
    pack_ids: Object.freeze(["alice", "bob", "carol"]),
  }),
  Object.freeze({
    id: "executive_ops",
    label: "Executive & Research Ops",
    description: "Atlas (Executive Orchestrator), Lyra (Evidence Research), and Vera (Specs & Release Docs).",
    pack_ids: Object.freeze(["atlas", "lyra", "vera"]),
  }),
  Object.freeze({
    id: "engineering_team",
    label: "Engineering & Security Team",
    description: "Demiurge (Code Architect), Hydra (QA Guardian), Prometheus (Infra/DevOps), and Athena (Security).",
    pack_ids: Object.freeze(["demiurge", "hydra", "prometheus", "athena"]),
  }),
  Object.freeze({
    id: "growth_studio",
    label: "Growth & Creative Studio",
    description: "Hera (GTM & Newsroom), Saga (Storytelling), Iris (Eusyra Creative Studio), and Lyra (Research).",
    pack_ids: Object.freeze(["hera", "saga", "iris", "lyra"]),
  }),
  Object.freeze({
    id: "revenue_desk",
    label: "Revenue & Finance Desk",
    description: "Prospero (Sales Pipeline), Plutus (Owner-Gated CFO Governance), and Atlas (Decision Routing).",
    pack_ids: Object.freeze(["prospero", "plutus", "atlas"]),
  }),
  Object.freeze({
    id: "security_infra",
    label: "Security & Infrastructure",
    description: "Athena (MicroSec SOC Oracle), Prometheus (DevOps Titan), and Hydra (Verification Guardian).",
    pack_ids: Object.freeze(["athena", "prometheus", "hydra"]),
  }),
]);

const WORKFORCE_PRESETS_BY_ID = new Map(WORKFORCE_PRESETS.map((pr) => [pr.id, pr]));

export function hydratePackWithOrigin(pack, origin = "https://www.openaw.org") {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  return {
    ...pack,
    a2a_card_url: `${base}/.well-known/a2a/aitherium/${pack.id}/agent.json`,
    mcp_url: pack.id === "iris" ? "https://eusyra.com/mcp" : `${base}/mcp`,
  };
}

export function getWorkforcePreset(id) {
  const key = String(id || "").trim().toLowerCase();
  return WORKFORCE_PRESETS_BY_ID.get(key) || null;
}

export function normalizeExecutionMode(raw) {
  const m = String(raw || "local_twin").trim().toLowerCase();
  return WORKFORCE_EXECUTION_MODES.includes(m) ? m : "local_twin";
}

export function executionModeToTwinConfig(mode) {
  const norm = normalizeExecutionMode(mode);
  if (norm === "managed_cloud_twin") {
    return { execution_mode: norm, source_runtime: "managed_cloud_twin", mirror_mode: "managed_agent" };
  }
  if (norm === "hybrid_burst") {
    return { execution_mode: norm, source_runtime: "awnode", mirror_mode: "copilot_mirror" };
  }
  return { execution_mode: "local_twin", source_runtime: "aither", mirror_mode: "digital_twin" };
}

export function resolvePacksForProvision({ preset = "", packIds = null, includeStarters = false } = {}) {
  if (Array.isArray(packIds) && packIds.length > 0) {
    const out = [];
    const seen = new Set();
    for (const raw of packIds) {
      const p = getWorkforcePack(raw);
      if (p && !seen.has(p.id)) {
        seen.add(p.id);
        out.push(p);
      }
    }
    return { presetId: preset ? String(preset).trim().toLowerCase() : "custom", packs: out };
  }
  const chosenPreset = getWorkforcePreset(preset || "all_12") || WORKFORCE_PRESETS_BY_ID.get("all_12");
  const out = [];
  const seen = new Set();
  for (const id of chosenPreset.pack_ids) {
    const p = getWorkforcePack(id);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      out.push(p);
    }
  }
  if (includeStarters) {
    for (const st of WORKFORCE_STARTER_PACKS) {
      if (!seen.has(st.id)) {
        seen.add(st.id);
        out.push(st);
      }
    }
  }
  return { presetId: chosenPreset.id, packs: out };
}

export function buildWorkforceBundle({ preset = "all_12", mode = "local_twin", room = "", packIds = null, origin = "https://www.openaw.org" } = {}) {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const cleanRoom = String(room || "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  const twinCfg = executionModeToTwinConfig(mode);
  const { presetId, packs } = resolvePacksForProvision({ preset, packIds });
  const hydrated = packs.map((p) => hydratePackWithOrigin(p, base));
  const installCommands = hydrated.map((p) => p.install_cmd);
  const hireTarget =
    presetId === "all_12"
      ? "all"
      : presetId === "custom"
        ? hydrated.map((p) => p.id).join(" ")
        : `--team ${presetId}`;
  const hireFlags = [
    cleanRoom ? `--room ${cleanRoom}` : "",
    twinCfg.execution_mode !== "local_twin" ? `--mode ${twinCfg.execution_mode}` : "",
  ].filter(Boolean).join(" ");
  const hireCmd = `adk hire ${hireTarget}${hireFlags ? ` ${hireFlags}` : ""}`;
  const provisionEndpoint = cleanRoom
    ? `${base}/api/workspaces/${encodeURIComponent(cleanRoom)}/workforce/provision`
    : `${base}/api/workspaces/<slug>/workforce/provision`;
  const isManagedMode = twinCfg.execution_mode === "managed_cloud_twin" || twinCfg.execution_mode === "hybrid_burst";
  return {
    ok: true,
    schema_version: "workforce/v1",
    kind: "WorkforceBundle",
    tier: "free",
    hosting_model: isManagedMode ? "managed_plan" : "self_hosted",
    entitlement_required: isManagedMode,
    activate_url: "https://a30.sh/workforce",
    hosting_modes: WORKFORCE_HOSTING_MODES,
    non_commercial: true,
    preset: presetId,
    execution_mode: twinCfg.execution_mode,
    twin_runtime: twinCfg.source_runtime,
    mirror_mode: twinCfg.mirror_mode,
    room_slug: cleanRoom || null,
    compilers: ["aither-adk", "claude-sdk", "managed-agents"],
    total_packs: hydrated.length,
    packs: hydrated,
    install_cmd: hireCmd,
    install_commands: installCommands,
    cli_quickstart: [
      "pip install awdk",
      hireCmd,
    ],
    endpoints: {
      workforce_manifest: `${base}/api/workforce`,
      mcp_endpoint: `${base}/mcp`,
      a2a_directory: `${base}/api/mesh/a2a/agents`,
      room_provision_url: provisionEndpoint,
      hosted_option_url: HOSTED_TIER_URL,
    },
  };
}

export function buildFirstPartyWorkforceA2aCard(packId, origin = "https://www.openaw.org") {
  const pack = getWorkforcePack(packId);
  if (!pack) return null;
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const hp = hydratePackWithOrigin(pack, base);
  return {
    protocolVersion: "0.2.5",
    name: `${hp.name} — ${hp.role}`,
    description: hp.description,
    url: `${base}/api/mesh/a2a/agents`,
    cardUrl: hp.a2a_card_url,
    documentationUrl: hp.agy_url,
    version: "1.0.0",
    provider: {
      organization: "Aitherium / openAW",
      url: base,
    },
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
      decisionCardGated: true,
    },
    authentication: {
      schemes: ["Bearer"],
      credentials: null,
    },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    skills: [
      {
        id: hp.skill.replace(/\.md$/i, ""),
        name: hp.role,
        description: hp.description,
        tags: [hp.id, hp.department, "workforce/v1", "aitherium"],
        examples: [
          `Run ${hp.name} (${hp.department_label}) playbook`,
          `Inspect ${hp.name} AGY workbench at ${hp.agy_url}`,
        ],
      },
    ],
    "x-openaw": {
      source: "workforce/v1",
      pack_id: hp.id,
      owner_login: "aitherium",
      department: hp.department,
      visibility: hp.visibility,
      agy_url: hp.agy_url,
      mcp_url: hp.mcp_url,
      execution_modes: hp.execution_modes,
      install_cmd: hp.install_cmd,
    },
  };
}

export function listPublicWorkforceA2aAgents(origin = "https://www.openaw.org") {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  return [...WORKFORCE_CORE_PACKS, ...WORKFORCE_SPECIALIST_PACKS].filter((p) => p.visibility === "public").map((p) => {
    const hp = hydratePackWithOrigin(p, base);
    return {
      id: `wf_${hp.id}`,
      slug: hp.id,
      owner_login: "aitherium",
      name: `${hp.name} — ${hp.role}`,
      description: hp.description,
      version: "1.0.0",
      visibility: "public",
      status: "active",
      source: "workforce/v1",
      department: hp.department,
      department_label: hp.department_label,
      agy_url: hp.agy_url,
      documentation_url: hp.agy_url,
      mcp_url: hp.mcp_url,
      card_url: hp.a2a_card_url,
      rpc_url: `${base}/api/mesh/a2a/agents`,
      execution_modes: hp.execution_modes,
      capabilities: {
        streaming: true,
        pushNotifications: false,
        stateTransitionHistory: true,
        decisionCardGated: true,
      },
      skills: [
        {
          id: hp.skill.replace(/\.md$/i, ""),
          name: hp.role,
          description: hp.description,
          tags: [hp.id, hp.department, "workforce/v1"],
        },
      ],
    };
  });
}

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
      label: "Install awdk & hire all 12 Workforce personas",
      cmd: "pip install awdk && adk hire all",
    }),
    Object.freeze({
      step: 2,
      label: "Hire a single specialist or team preset",
      cmd: "adk hire lyra && adk hire --team engineering_team",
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
    bundle_url: `${base}/api/workforce/bundle`,
    a2a_directory_url: `${base}/api/mesh/a2a/agents`,
    repo_url: WORKFORCE_REPO_URL,
    total_core_packs: WORKFORCE_CORE_PACKS.length,
    total_starter_packs: WORKFORCE_STARTER_PACKS.length,
    execution_modes: WORKFORCE_EXECUTION_MODES,
    presets: WORKFORCE_PRESETS,
    departments: WORKFORCE_DEPARTMENTS,
    packs: WORKFORCE_CORE_PACKS.map((p) => hydratePackWithOrigin(p, base)),
    specialist_packs: WORKFORCE_SPECIALIST_PACKS.map((p) => hydratePackWithOrigin(p, base)),
    starter_packs: WORKFORCE_STARTER_PACKS.map((p) => hydratePackWithOrigin(p, base)),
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
      summary: "Free open-source Aitherium Workforce 12-persona pack shelf (workforce/v1), presets, A2A cards, and local-first BusinessPilot ops loop manifest",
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
  "/api/workforce/bundle": {
    get: {
      summary: "Compile a repeatable, distributable workforce/v1 bundle manifest for a preset, execution mode (local_twin, managed_cloud_twin, hybrid_burst), and optional Company Room slug",
      security: [],
    },
  },
  "/api/workspaces/{slug}/workforce/provision": {
    post: {
      summary: "Idempotently provision a workforce/v1 preset or agent subset into a Company Room Workspace as Managed Cloud Twins or Local Twins",
    },
  },
  "/api/workspaces/{slug}/workforce/bundle.json": {
    get: {
      summary: "Export a Company Room Workspace's provisioned agent roster as a clonable workforce/v1 bundle",
    },
  },
  "/.well-known/a2a/aitherium/{id}/agent.json": {
    get: {
      summary: "Google A2A Agent Card for first-party public workforce/v1 personas (plutus remains owner-private)",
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
      "Return the free open-source Aitherium Workforce 12-persona AgentPack shelf (workforce/v1 from github.com/Aitherium/workforce), presets, A2A cards, and local-first zero-noise BusinessPilot Research -> Drafts -> Decision Card loop.",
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
  Object.freeze({
    name: "workforce_export_bundle",
    title: "Export Repeatable Workforce Distribution Bundle",
    description:
      "Compile a portable workforce/v1 distribution bundle for a preset (all_12, starter_3, executive_ops, engineering_team, growth_studio, revenue_desk, security_infra) and execution mode (local_twin, managed_cloud_twin, hybrid_burst).",
    inputSchema: {
      type: "object",
      properties: {
        preset: {
          type: "string",
          enum: ["all_12", "starter_3", "executive_ops", "engineering_team", "growth_studio", "revenue_desk", "security_infra"],
          description: "Workforce preset id (default: all_12)",
        },
        mode: {
          type: "string",
          enum: ["local_twin", "managed_cloud_twin", "hybrid_burst"],
          description: "Execution mode (default: local_twin)",
        },
        room: {
          type: "string",
          description: "Optional Company Room workspace slug",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }),
  Object.freeze({
    name: "workforce_provision_company_room",
    title: "Provision Workforce Agents into Company Room Workspace",
    description:
      "Idempotently provision a workforce/v1 preset or agent subset into an authenticated Company Room Workspace (openaw.org/p/<slug>) as Managed Cloud Twins or Local Twins with live room A2A cards.",
    inputSchema: {
      type: "object",
      required: ["workspace_slug"],
      properties: {
        workspace_slug: {
          type: "string",
          description: "Target Company Room workspace slug (e.g. eusyra-studio)",
        },
        preset: {
          type: "string",
          enum: ["all_12", "starter_3", "executive_ops", "engineering_team", "growth_studio", "revenue_desk", "security_infra"],
          description: "Workforce preset id (default: all_12)",
        },
        pack_ids: {
          type: "array",
          items: { type: "string" },
          description: "Optional explicit list of persona ids overriding preset",
        },
        execution_mode: {
          type: "string",
          enum: ["local_twin", "managed_cloud_twin", "hybrid_burst"],
          description: "Twin execution mode (default: managed_cloud_twin)",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }),
]);

export async function handleWorkforceMcpTool(name, args, { env, user, provisionRoom, appOrigin, ToolError }) {
  const base = (typeof appOrigin === "function" ? appOrigin(env) : "") || "https://www.openaw.org";
  if (name === "get_workforce_catalog") {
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
        pack: hydratePackWithOrigin(pack, base),
        business_pilot: manifest.business_pilot,
      };
    }
    const dept = typeof args?.department === "string" ? args.department.trim().toLowerCase() : "";
    const includeStarters = args?.include_starters === true || dept === "starter";
    const packs = filterWorkforcePacks({ department: dept, includeStarters }).map((p) => hydratePackWithOrigin(p, base));
    return {
      ...manifest,
      packs,
      filtered_count: packs.length,
    };
  }
  if (name === "workforce_export_bundle") {
    return buildWorkforceBundle({
      preset: typeof args?.preset === "string" ? args.preset : "all_12",
      mode: typeof args?.mode === "string" ? args.mode : "local_twin",
      room: typeof args?.room === "string" ? args.room : "",
      origin: base,
    });
  }
  if (name === "workforce_provision_company_room") {
    if (!user || !user.id) throw new ToolError("Authentication required to provision a Company Room workforce.");
    const slug = String(args?.workspace_slug || "").trim();
    if (!slug) throw new ToolError("workspace_slug is required.");
    if (typeof provisionRoom !== "function") throw new ToolError("Company Room provisioning bridge unavailable.");
    const res = await provisionRoom(slug, {
      preset: args?.preset || "all_12",
      pack_ids: Array.isArray(args?.pack_ids) ? args.pack_ids : undefined,
      execution_mode: args?.execution_mode || "managed_cloud_twin",
    });
    if (!res) throw new ToolError("Provisioning route returned no response.");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ToolError(data.error ? `${data.error.code || res.status}: ${data.error.message || data.error}` : `HTTP ${res.status}`);
    }
    return data;
  }
  return null;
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
    pathname === "/api/workforce/bundle" ||
    pathname === "/api/workforce/bundle/" ||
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
  if (p === "/api/workforce/bundle") {
    const preset = url.searchParams.get("preset") || "all_12";
    const mode = url.searchParams.get("mode") || "local_twin";
    const room = url.searchParams.get("room") || "";
    const rawPacks = url.searchParams.get("packs") || "";
    const packIds = rawPacks ? rawPacks.split(",").map((s) => s.trim()).filter(Boolean) : null;
    if (preset && preset !== "custom" && !getWorkforcePreset(preset) && !packIds) {
      return errorResponse(404, "unknown_preset", `Unknown workforce preset: ${preset}`);
    }
    return send(buildWorkforceBundle({ preset, mode, room, packIds, origin: base }));
  }
  if (p === "/api/workforce/packs") {
    const department = url.searchParams.get("department") || "";
    const includeStarters =
      url.searchParams.get("include_starters") === "1" ||
      url.searchParams.get("include_starters") === "true" ||
      department.toLowerCase() === "starter";
    const q = url.searchParams.get("q") || "";
    const packs = filterWorkforcePacks({ department, includeStarters, q }).map((pk) => hydratePackWithOrigin(pk, base));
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
      pack: hydratePackWithOrigin(pack, base),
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
  <link rel="stylesheet" href="/openaw-themes.css?v=832b2484">
  <script defer src="/openaw-themes.js?v=9d4cb6e1"></script>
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
