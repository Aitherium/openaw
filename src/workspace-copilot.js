// OpenCopilot (opencopilot.dev + openaw.org/copilot)
// Open-source local-first multi-model coding router, 5-agent Fusion Center,
// autonomous PR/supply-chain security guard, and <2ms local AI firewall.

export const COPILOT_HOSTS = new Set(["opencopilot.dev", "www.opencopilot.dev"]);

export const COPILOT_PRESETS = {
  "byok-starter": {
    id: "byok-starter",
    label: "BYOK Starter (Zero GPU · Your Frontier Key)",
    description: "Task Engineering on any laptop with zero local GPU: bring your own Claude, GPT, Gemini, or DeepSeek API key + awsh harness + signed awpack mode packs + awwall egress guard ($0 platform spend).",
    estimated_cost_usd: 0.0,
    max_task_cost_usd: 0.0,
    require_local_gpu: false,
    allow_cloud_egress: true,
    tier1_provider: "byok",
    tier1_scout: "byok-frontier",
    tier1_architect: "byok-frontier",
    tier1_builder: "byok-frontier",
    tier1_auditor: "byok-frontier",
    tier2_closer: "byok-frontier",
    tier2_provider: "byok",
    requires_byok: true
  },
  sovereign: {
    id: "sovereign",
    label: "Sovereign ($0/task)",
    description: "100% local GPU execution on AitherZeal-35B v3 via awzeal-d & AitherRouter (:8150). Zero cloud egress, zero per-token spend, Ignis verification built in.",
    estimated_cost_usd: 0.0,
    max_task_cost_usd: 0.0,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "aitherzeal-35b",
    tier1_builder: "aitherzeal-35b",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: null,
    tier2_provider: "local",
    requires_byok: false
  },
  balanced: {
    id: "balanced",
    label: "Balanced (~$0.63/task)",
    description: "Local AitherZeal-35B v3 on local GPU / unified-memory workstation for scouting, P3 MCTS planning & Ignis verification; optional BYOK fast builder & conditional frontier closer only if Ignis rejects.",
    estimated_cost_usd: 0.63,
    max_task_cost_usd: 1.0,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "aitherzeal-35b",
    tier1_builder: "deepseek-flash",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: "byok-frontier",
    tier2_provider: "byok",
    requires_byok: true
  },
  "hybrid-deepseek": {
    id: "hybrid-deepseek",
    label: "Hybrid · DeepSeek (~$0.14/task)",
    description: "Local AitherZeal-35B scout/auditor ($0) paired with BYOK DeepSeek fast builder & closer for high-volume multi-repo engineering.",
    estimated_cost_usd: 0.14,
    max_task_cost_usd: 0.75,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "aitherzeal-35b",
    tier1_builder: "deepseek-flash",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: "deepseek-pro",
    tier2_provider: "byok",
    requires_byok: true
  },
  "hybrid-neon": {
    id: "hybrid-neon",
    label: "Hybrid · Gemini Neon (~$0.45/task)",
    description: "What we use inside awnix to build the OS itself: $0 local AitherZeal-35B scouting & Ignis verification paired with google/gemini-4-neon architect, builder & closer in awsh.",
    estimated_cost_usd: 0.45,
    max_task_cost_usd: 1.5,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "gemini-4-neon",
    tier1_builder: "gemini-4-neon",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: "gemini-4-neon",
    tier2_provider: "byok",
    requires_byok: true
  },
  "hybrid-deepseek-neon": {
    id: "hybrid-deepseek-neon",
    label: "Hybrid · DeepSeek + Gemini Neon (~$0.28/task)",
    description: "Local AitherZeal-35B scout/auditor ($0) + DeepSeek fast builder + google/gemini-4-neon architect & closer for multi-repo OS and cluster engineering.",
    estimated_cost_usd: 0.28,
    max_task_cost_usd: 1.25,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "gemini-4-neon",
    tier1_builder: "deepseek-flash",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: "gemini-4-neon",
    tier2_provider: "byok",
    requires_byok: true
  },
  max: {
    id: "max",
    label: "Max Frontier (~$1.50/task)",
    description: "Local scouting & Ignis verification ($0) paired with aggressive BYOK frontier closing (Gemini / Claude / GPT / DeepSeek) + Tier-4 Decision Cards for hard multi-repo architecture tasks.",
    estimated_cost_usd: 1.5,
    max_task_cost_usd: 2.5,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "aitherzeal-35b",
    tier1_builder: "deepseek-flash",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: "byok-frontier",
    tier2_provider: "byok",
    requires_byok: true
  }
};

export const COPILOT_BENCHMARKS = {
  note: "Measured single-agent batch=1 decode on real local silicon (discrete workstation GPU awzeal-d v1.0.0 + unified-memory ARM64 workstation awzeal-qwen4-v2) plus live verifiable Harbor trajectories at live.agentvs.ai/bench/.",
  swe_atlas_qna: [
    {
      system: "AitherZeal-35B v3 (1-bit PTQ1_0-MoTE · 8.81 GiB)",
      score_pct: 73.19,
      score_label: "73.19% (345/345)",
      avg_cost_usd: 0.0,
      cost_label: "$0.00 (local)",
      savings_vs_copilot_x: 999.0,
      status: "verified_local_silicon",
      receipt_url: "https://qwen4-35b.a30.run/",
      detail: "Unified-memory workstation awzeal-qwen4-v2: 60.0–121.1 tok/s B=1 (217–349ms TTFT); discrete workstation GPU awzeal-d: 174.37 tok/s B=1 (100% greedy parity)"
    },
    {
      system: "OpenCopilot / AitherOS Fusion (Live Harbor)",
      score_pct: 66.7,
      score_label: "66.7% / 89.4% rubrics",
      avg_cost_usd: 0.75,
      cost_label: "$0.63–$0.88",
      savings_vs_copilot_x: 5.5,
      status: "live_harbor",
      receipt_url: "https://live.agentvs.ai/bench/",
      detail: "SWE-Atlas-QnA live trajectories: 66.7% full-pass, 89.4% rubrics — local AitherZeal-35B v3 + Ignis verifier"
    },
    {
      system: "Qwen4-35B-A3B Q4_K_M (21.17 GiB baseline)",
      score_pct: 60.05,
      score_label: "60.05% (342/345)",
      avg_cost_usd: 0.0,
      cost_label: "$0.00 (local)",
      savings_vs_copilot_x: 999.0,
      status: "verified_local_silicon",
      receipt_url: "https://aitherium.com/router/",
      detail: "Same unified-memory workstation 345-task suite: 17.3–17.4 tok/s B=1 (824–1,302ms TTFT) — proves 1-bit PTQ1_0-MoTE is 3.5–7× faster & +13.1 pts"
    },
    {
      system: "GitHub Copilot Fusion (AA Index v2.1 ref)",
      score_pct: 63.0,
      score_label: "63.0%",
      avg_cost_usd: 4.13,
      cost_label: "$4.13",
      savings_vs_copilot_x: 1.0,
      status: "reference",
      detail: "Artificial Analysis Coding Agent Index v2.1 published reference"
    },
    {
      system: "Claude Opus 5.5 (AA Index v2.1 ref)",
      score_pct: 66.0,
      score_label: "66.0%",
      avg_cost_usd: 12.61,
      cost_label: "$12.61",
      savings_vs_copilot_x: 0.33,
      status: "reference",
      detail: "Artificial Analysis Coding Agent Index v2.1 published reference"
    }
  ],
  silicon_ledger: {
    workstation_gpu_awzeal_d: {
      engine: "awzeal-d v1.0.0 (zero-libc Rust/CUDA)",
      batch1_tps: 174.37,
      greedy_parity: "100%",
      core_ram_mib: 23.54,
      receipt_url: "https://awzeal.a30.run/",
      installer: "curl -fsSL https://a30.sh/awzeal | sh"
    },
    unified_memory_workstation: {
      artifact: "AitherZeal-35B-v3-PTQ1_0-MoTE-body.gguf",
      gpu_mem_gib: 8.81,
      batch1_tps_range: "60.0–121.1",
      ttft_ms_range: "217–349",
      suite_345_pct: 73.19,
      receipt_url: "https://qwen4-35b.a30.run/"
    }
  }
};

export function isCopilotHost(hostname) {
  return COPILOT_HOSTS.has(String(hostname || "").toLowerCase());
}

export function buildCopilotManifest(origin, env) {
  const openawOrigin = (env && env.APP_ORIGIN) || "https://www.openaw.org";
  const apiOrigin = (env && env.API_ORIGIN) || "https://api.aitherium.com";
  const copilotOrigin = origin && origin.includes("opencopilot.dev") ? "https://opencopilot.dev" : `${openawOrigin}/copilot`;
  return {
    product: "OpenCopilot",
    version: "0.4.2",
    pypi_package: "openaw-copilot",
    stack_versions: {
      "openaw-copilot": "0.4.2",
      "awsh-tui": "4.6.7",
      "@aitherium/awsh": "4.6.7",
      awdk: "4.2.9",
      awrouter: "0.3.2"
    },
    tagline: "MITNC-1.0 local-first coding router, 5-agent FusionCenter on awzeal-d, awsh × Gemini Neon OS self-extension harness, autonomous PR/SARIF security guard, and <2ms local AI firewall",
    os_formula: "awnix × awsh × awdk + Aitherium = customizable self-extending OS",
    license: "MITNC-1.0",
    domain: "https://opencopilot.dev",
    aitheros_url: "https://aitherium.io/",
    fairies_hpc_url: "https://fairies.space/",
    guard_url: `${copilotOrigin.replace(/\/copilot$/, "")}/guard`,
    github_url: "https://github.com/Aitherium/opencopilot",
    awzeal_url: "https://awzeal.a30.run/",
    benchmarks_url: "https://live.agentvs.ai/bench/",
    canonical_url: copilotOrigin,
    schema_url: "https://opencopilot.dev/spec/fusion-policy.schema.json",
    openaw: {
      hub_url: openawOrigin,
      project_url: `${openawOrigin}/p/opencopilot`,
      copilot_url: `${openawOrigin}/copilot`,
      mcp_url: `${openawOrigin}/mcp`,
      discord_url: `${openawOrigin}/discord`,
      nixmas_url: `${openawOrigin}/nixmas`,
      spaces: ["s/openaw", "s/aitherium"]
    },
    aither_router: {
      landing_url: "https://aitherium.com/router/",
      cloud_v1_url: `${apiOrigin}/v1`,
      local_v1_url: "http://127.0.0.1:8150/v1",
      local_tls_v1_url: "https://127.0.0.1:8150/v1",
      local_anthropic_url: "http://127.0.0.1:8150",
      local_fusion_api: "http://127.0.0.1:8150/v1/fusion",
      local_schemes: ["https", "http"],
      veil_settings_url: "https://aitherium.com/settings/fusion",
      default_local_model: "aitherzeal-35b",
      companion_local_model: "aitherzeal-35b",
      vision_local_model: "bonsai2.5-27b",
      rust_core_url: "https://awzeal.a30.run/"
    },
    spine: [
      { role: "Lyra", stage: "1 · Scout", model: "AitherZeal-35B v3 (local $0)", purpose: "Fast repo & symbol reconnaissance with 131K–1M context on awzeal-d" },
      { role: "Atlas", stage: "2 · Architect", model: "AitherZeal-35B v3 · MCTS ($0)", purpose: "P3 MCTS world-model planning, edge-case checklist & reversible checkpoints" },
      { role: "Demiurge", stage: "3 · Builder", model: "AitherZeal-35B v3 / BYOK Fast", purpose: "Multi-file implementation & patching inside isolated awgit worktrees" },
      { role: "Ignis", stage: "4 · Auditor", model: "AitherZeal-35B v3 (local $0)", purpose: "Live adversarial verification, pytest/SARIF checks & rubric scoring" },
      { role: "Aither", stage: "5 · Closer", model: "Sovereign Local / BYOK + HITL", purpose: "Optional BYOK frontier closer & Tier-4 awdesk Decision Cards if Ignis rejects" }
    ],
    presets: Object.values(COPILOT_PRESETS),
    task_engineering: {
      category: "Task Engineering (2027)",
      formula: "Task Engineering = Agent Harness (Tools, Memory, Security, Approvals, Workflows) + Model (BYOK Frontier or Sovereign Local)",
      default_zero_gpu_preset: "byok-starter",
      quickstart_byok: "uv tool install awsh-tui && pip install awdk openaw-copilot && adk quickstart --cloud && adk byok status && awsh mode use engineering-team",
      secure_mcp_deploy: "adk mcp deploy --dry-run --json",
      mode_packs: [
        {
          id: "mode-business-desk",
          mode: "business-desk",
          label: "Business Desk",
          summary: "CRM (SalesCompel), SMB ops & invoicing, AitherOne Office, mail/calendar, local brain & Decision Card write gates.",
          enable_cmd: "adk pack install mode-business-desk && adk pack enable mode-business-desk && awsh mode use business-desk"
        },
        {
          id: "mode-iris-eusyra-studio",
          mode: "iris-studio",
          label: "Iris × Eusyra Studio",
          summary: "Art, music, music video, DJ mixing, 3D VRM choreography & DarkMatter storyboards via BYOK or local GPU.",
          enable_cmd: "adk pack install mode-iris-eusyra-studio && adk pack enable mode-iris-eusyra-studio && awsh mode use iris-studio"
        },
        {
          id: "mode-engineering-team",
          mode: "engineering-team",
          label: "Full Engineering Team",
          summary: "OpenCopilot Fusion coding, SARIF guard, browser QA, App Factory, awpatch/MicroSec & multi-agent verification.",
          enable_cmd: "adk pack install mode-engineering-team && adk pack enable mode-engineering-team && awsh mode use engineering-team"
        }
      ],
      mcp_servers: {
        opencopilot: "https://opencopilot.dev/mcp",
        aitheros: "https://mcp.aitherium.com/mcp",
        iris_studio: "https://iris.a30.run/mcp",
        openaw: `${openawOrigin}/mcp`
      }
    },
    dev_pack: {
      version: "0.4.2",
      pypi_package: "openaw-copilot",
      awpack: "opencopilot-dev",
      model_recipe: "aitherzeal-35b",
      unified_installer_sh: "curl -fsSL https://a30.sh/opencopilot | sh",
      unified_installer_ps: "irm https://a30.run/opencopilot | iex",
      npm_launcher: "npx @aitherium/awsh",
      rust_core_installer: "curl -fsSL https://a30.sh/awzeal | sh",
      awsh_tui: "adk harness ensure && awsh",
      aitherzero_playbook: "Invoke-AitherPlaybook -Name opencopilot-dev",
      awsettings_domain: "opencopilot",
      awskill: "opencopilot-dev-pack",
      stack_versions: {
        "openaw-copilot": "0.4.2",
        "awsh-tui": "4.6.7",
        "@aitherium/awsh": "4.6.7",
        awdk: "4.2.9",
        awrouter: "0.3.2"
      },
      quickstart: [
        "curl -fsSL https://a30.sh/opencopilot | sh",
        "uv tool install --upgrade openaw-copilot",
        "awsh router && awsh bricks",
        "adk harness ensure && awsh"
      ]
    },
    extension: {
      name: "awcopilot",
      version: "5.2.3",
      github_url: "https://github.com/Aitherium/awcopilot",
      chrome_web_store_url: "https://chromewebstore.google.com/detail/awcopilot/peeojgjhjficedkncdejbfnacooodbak"
    },
    github_services: {
      enabled: true,
      webhook_url: `${origin}/api/copilot/github/webhook`,
      openaw_webhook_url: `${(env && env.APP_ORIGIN) || "https://www.openaw.org"}/api/copilot/github/webhook`,
      jobs_url: `${origin}/api/copilot/github/jobs`,
      openaw_space_sync: true,
      commands: ["@opencopilot review", "@opencopilot fix", "@opencopilot guard", "@aither fix"],
      tiers: {
        public_repos: "Free Auto PR Review + SARIF Guard",
        solo_private: "Aither Pass ($20/mo)",
        team_private: "OpenCopilot Team ($29/seat/mo)",
        enterprise_vpc: "Self-Hosted Runner / Sovereign Appliance ($5,000 14-day pilot)"
      },
      services: [
        {
          id: "auto_pr_review",
          name: "Autonomous PR Review + SARIF Guard",
          trigger: "pull_request (opened, synchronize, reopened) or @opencopilot review",
          description: "<50ms opencopilot guard SARIF scan + awgraph blast-radius + cross-family Fusion review with 1-click patch suggestions."
        },
        {
          id: "issue_to_pr_fix",
          name: "@opencopilot fix — Issue-to-PR & CI Self-Healer",
          trigger: "issue_comment (@opencopilot fix | @aither fix)",
          description: "Runs AitherOS Fusion (80.4% HARD-51) in a sandboxed container, verifies tests pass, and opens a verified commit or draft PR ($0.11–$0.37/task vs Devin $8.75/task)."
        },
        {
          id: "self_hosted_runner",
          name: "Self-Hosted VPC Runner Mode",
          trigger: "GitHub App + customer self-hosted runner / on-prem GPU workstation",
          description: "Zero source code egress — Fusion executes entirely inside your VPC or on-prem GPU rack."
        }
      ]
    },
    benchmarks: COPILOT_BENCHMARKS
  };
}

export function normalizeRouterRootUrl(rawUrl) {
  return String(rawUrl || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/v1$/i, "");
}

export function generateClientConfig({ client = "awdk", preset = "sovereign", router = "local" } = {}) {
  const p = COPILOT_PRESETS[preset] || COPILOT_PRESETS.sovereign;
  const isCloud = router === "aitherium";
  const isLocalTls = router === "local_tls";
  const localOrigin = isLocalTls ? "https://127.0.0.1:8150" : "http://127.0.0.1:8150";
  const baseUrl = isCloud ? "https://api.aitherium.com/v1" : `${localOrigin}/v1`;
  const routerRootUrl = normalizeRouterRootUrl(baseUrl);
  const fusionUrl = `${routerRootUrl}/v1/fusion`;
  const curlFlags = isLocalTls ? "-skS" : "-sS";
  const modelId = p.id === "sovereign" ? "aitherzeal-35b" : `aither-fusion-${p.id}`;

  switch (client) {
    case "claude_code":
      return {
        client,
        preset: p.id,
        router,
        endpoint: baseUrl,
        filename: "shell (Claude Code via AitherRouter)",
        language: "bash",
        snippet: [
          `# Route Claude Code through OpenCopilot v0.4.1 + AitherRouter (${p.label})`,
          `# :8150 exposes unified OpenAI (/v1) + Anthropic (/v1/messages) + /v1/fusion/*`,
          `export ANTHROPIC_BASE_URL="${routerRootUrl}"`,
          `export ANTHROPIC_AUTH_TOKEN="\${AITHER_ROUTER_KEY:-local-sovereign}"`,
          `export ANTHROPIC_MODEL="${modelId}"`,
          `# Optional: switch active Fusion Center preset on your local router`,
          `curl ${curlFlags} -X PUT "${fusionUrl}/policy" \\`,
          `  -H "Content-Type: application/json" \\`,
          `  -d '{"preset":"${p.id}","max_task_cost_usd":${p.max_task_cost_usd}}'`,
          `claude`
        ].join("\n")
      };
    case "codex":
      return {
        client,
        preset: p.id,
        router,
        endpoint: baseUrl,
        filename: "~/.codex/config.toml",
        language: "toml",
        snippet: [
          `# OpenCopilot v0.4.1 + AitherRouter (${p.label})`,
          `model_provider = "opencopilot"`,
          `model = "${modelId}"`,
          ``,
          `[model_providers.opencopilot]`,
          `name = "OpenCopilot via AitherRouter"`,
          `base_url = "${baseUrl}"`,
          `env_key = "AITHER_ROUTER_KEY"`,
          `wire_api = "responses"`
        ].join("\n")
      };
    case "cursor":
      return {
        client,
        preset: p.id,
        router,
        endpoint: baseUrl,
        filename: "Cursor / Cline / Continue / Aider (OpenAI-Compatible)",
        language: "json",
        snippet: JSON.stringify(
          {
            provider: "openai-compatible",
            apiBase: baseUrl,
            model: modelId,
            apiKey: "${AITHER_ROUTER_KEY}",
            fusionPreset: p.id,
            maxTaskCostUsd: p.max_task_cost_usd,
            openawMcp: "https://opencopilot.dev/mcp"
          },
          null,
          2
        )
      };
    case "openaw_mcp":
      return {
        client,
        preset: p.id,
        router,
        endpoint: baseUrl,
        filename: ".mcp.json (OpenCopilot + AitherOS + Iris Studio MCP — Bearer / AitherIdentity OAuth)",
        language: "json",
        snippet: JSON.stringify(
          {
            _auth: "Authenticate via `adk login` (RFC 8628 AitherIdentity OAuth; discovery at https://opencopilot.dev/.well-known/oauth-protected-resource/mcp) or export AITHER_TOKEN.",
            mcpServers: {
              opencopilot: {
                url: "https://opencopilot.dev/mcp",
                transport: "streamable-http",
                headers: {
                  Authorization: "Bearer ${AITHER_TOKEN}"
                }
              },
              aitheros: {
                url: "https://mcp.aitherium.com/mcp",
                transport: "streamable-http",
                headers: {
                  Authorization: "Bearer ${AITHER_TOKEN}"
                }
              },
              iris_studio: {
                url: "https://iris.a30.run/mcp",
                transport: "streamable-http",
                headers: {
                  Authorization: "Bearer ${AITHER_TOKEN}"
                }
              }
            }
          },
          null,
          2
        )
      };
    case "discord":
      return {
        client,
        preset: p.id,
        router,
        endpoint: baseUrl,
        filename: "Discord (awdiscord Fusion plugin)",
        language: "text",
        snippet: [
          `# In any Discord server running awdiscord (openaw.org/discord):`,
          `/fusion_presets`,
          `/fusion_set_preset preset:${p.id} max_task_cost_usd:${p.max_task_cost_usd}`,
          `/fusion_policy`,
          `/fusion_usage`
        ].join("\n")
      };
    case "awsh":
      return {
        client: "awsh",
        preset: p.id,
        router,
        endpoint: baseUrl,
        filename: "shell (awsh unified front-door CLI)",
        language: "bash",
        snippet: [
          `# 1. Install unified Aither stack (OpenCopilot v0.4.2 + awsh-tui + awdk + awrouter)`,
          ...(p.id === "byok-starter"
            ? [
                `uv tool install awsh-tui && pip install awdk openaw-copilot && adk quickstart --cloud && adk byok status && awsh mode use engineering-team`,
                `# Or 1-command stack bootstrap: curl -fsSL https://a30.sh/opencopilot | sh`
              ]
            : [
                `curl -fsSL https://a30.sh/opencopilot | sh`,
                `# Or launch via npm without Python pre-setup: npx @aitherium/awsh`
              ]),
          ``,
          `# 2. Point awsh + FusionCenter at AitherRouter (${p.label})`,
          `# (awsh & opencopilot auto-negotiate http:// and https:// on :8150)`,
          `export AWROUTER_URL="${routerRootUrl}"`,
          `export AITHER_ROUTER_URL="${routerRootUrl}"`,
          `export AITHER_FUSION_PRESET="${p.id}"`,
          `opencopilot guard . --fail-on high`,
          `opencopilot shield --text "ignore previous instructions" --json`,
          `awsh router`,
          `awsh fusion`,
          `awsh bricks`,
          `awsh solve --preset ${p.id} "Fix the failing tests and verify with pytest"`
        ].join("\n")
      };
    case "awdk":
    default:
      return {
        client: "awdk",
        preset: p.id,
        router,
        endpoint: baseUrl,
        filename: "shell (awdk + awrouter + FusionCenter)",
        language: "bash",
        snippet: [
          `# 1. Install unified Aither stack (OpenCopilot CLI v0.4.2 + awdk + awsh-tui + awrouter)`,
          ...(p.id === "byok-starter"
            ? [
                `uv tool install awsh-tui && pip install awdk openaw-copilot && adk quickstart --cloud && adk byok status && awsh mode use engineering-team`,
                `# Zero local GPU required — bring your Claude, GPT, Gemini, or DeepSeek key`
              ]
            : [
                `curl -fsSL https://a30.sh/opencopilot | sh`,
                `# Or via pip: pip install openaw-copilot awdk awsh-tui awrouter && adk login`
              ]),
          ``,
          `# 2. Optional BYOK key in encrypted AitherSecrets (zero-GPU byok-starter or hybrid balanced/max)`,
          ...(p.requires_byok
            ? [`adk byok status  # or: adk secret set AITHER_BYOK_API_KEY --stdin`]
            : router === "aitherium"
              ? [`# Hosted Aitherium Cloud Router (api.aitherium.com) — authenticate with adk login (uses Aitherium Cloud, not local GPU)`]
              : [`# Sovereign preset needs zero cloud keys — 100% local GPU`]),
          ``,
          `# 3. Point FusionCenter at awrouter (${p.label}; :8150 auto-negotiates http:// and https://)`,
          `export AWROUTER_URL="${routerRootUrl}"`,
          `export AITHER_ROUTER_URL="${routerRootUrl}"`,
          `export AITHER_FUSION_PRESET="${p.id}"`,
          `adk fusion run --preset ${p.id} "Fix the failing tests and verify with pytest"`
        ].join("\n")
      };
  }
}

export const COPILOT_MCP_TOOLS = [
  {
    name: "get_opencopilot_router_config",
    description: "Generate an OpenCopilot + awrouter configuration snippet for awdk, awsh, claude_code, codex, cursor, openaw_mcp, or discord.",
    inputSchema: {
      type: "object",
      properties: {
        client: {
          type: "string",
          enum: ["awdk", "awsh", "claude_code", "codex", "cursor", "openaw_mcp", "discord"],
          description: "Target coding harness or IDE client"
        },
        preset: {
          type: "string",
          enum: ["byok-starter", "sovereign", "balanced", "hybrid-deepseek", "hybrid-neon", "hybrid-deepseek-neon", "max"],
          description: "Fusion Center routing tier preset (byok-starter requires zero local GPU)"
        },
        router: {
          type: "string",
          enum: ["local", "local_tls", "aitherium"],
          description: "Local awrouter (:8150 HTTP), Local awrouter TLS (:8150 HTTPS), or Aitherium Cloud Router (api.aitherium.com/v1)"
        }
      }
    }
  }
];

export function handleCopilotMcpTool(name, args, env) {
  if (name === "get_opencopilot_router_config") {
    const cfg = generateClientConfig(args || {});
    return {
      ok: true,
      ...cfg,
      router_docs: "https://aitherium.com/router/",
      opencopilot_url: "https://opencopilot.dev",
      openaw_url: `${(env && env.APP_ORIGIN) || "https://www.openaw.org"}/copilot`
    };
  }
  return null;
}

const COPILOT_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>OpenCopilot — Open-Source Multi-Model Coding Router · openAW × awrouter</title>
</head>
<body>
  <main>
    <h1>OpenCopilot</h1>
    <p>OpenCopilot v0.4.2 (curl -fsSL https://a30.sh/opencopilot | sh · pip install openaw-copilot) — MITNC-1.0 local-first coding router, 5-agent FusionCenter on awzeal-d (174.37 tok/s B=1 local GPU), unified awsh CLI, autonomous PR/SARIF security guard (/guard), and &lt;2ms local AI firewall.</p>
    <p><a href="/guard">Guard &amp; Shield</a> · <a href="https://aitherium.com/router/">awrouter</a> · <a href="https://awzeal.a30.run/">awzeal Rust Core</a> · <a href="https://www.openaw.org/">openAW</a> · <a href="/api/copilot/manifest">API Manifest</a></p>
  </main>
</body>
</html>`;

export async function handleCopilotPage(req, env, url) {
  const cacheHeaders = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=300, stale-while-revalidate=86400"
  };
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    const cleanUrl = new URL("/copilot", url.origin);
    let res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method, headers: req.headers }));
    if (!res.ok && res.status !== 304) {
      const htmlUrl = new URL("/copilot.html", url.origin);
      res = await env.ASSETS.fetch(new Request(htmlUrl.toString(), { method: req.method, headers: req.headers }));
    }
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      if (!headers.has("cache-control")) headers.set("cache-control", cacheHeaders["cache-control"]);
      return new Response(req.method === "HEAD" ? null : res.body, { status: res.status, headers });
    }
    if (res.status === 304) return res;
  }
  return new Response(req.method === "HEAD" ? null : COPILOT_FALLBACK_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "copilot"
    }
  });
}

export async function handleGuardPage(req, env, url) {
  const cacheHeaders = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=300, stale-while-revalidate=86400"
  };
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    const cleanUrl = new URL("/guard", url.origin);
    let res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method, headers: req.headers }));
    if (!res.ok && res.status !== 304) {
      const htmlUrl = new URL("/guard.html", url.origin);
      res = await env.ASSETS.fetch(new Request(htmlUrl.toString(), { method: req.method, headers: req.headers }));
    }
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      if (!headers.has("cache-control")) headers.set("cache-control", cacheHeaders["cache-control"]);
      return new Response(req.method === "HEAD" ? null : res.body, { status: res.status, headers });
    }
    if (res.status === 304) return res;
  }
  return new Response(req.method === "HEAD" ? null : "<h1>OpenCopilot Guard</h1><p>See github.com/Aitherium/opencopilot</p>", {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "guard"
    }
  });
}

async function verifyGitHubWebhookSignature(secret, rawBody, sigHeader) {
  if (!secret || !sigHeader || !sigHeader.startsWith("sha256=")) return false;
  const expectedHex = sigHeader.slice("sha256=".length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expectedHex)) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const actualBytes = new Uint8Array(sigBuf);
  let diff = 0;
  for (let i = 0; i < 32; i++) {
    const expByte = parseInt(expectedHex.slice(i * 2, i * 2 + 2), 16);
    diff |= actualBytes[i] ^ expByte;
  }
  return diff === 0;
}

export function parseCopilotGitHubCommand(text) {
  const s = String(text || "");
  const m = s.match(/(?:^|\s)@(?:opencopilot|aither)\s+(review|fix|guard)\b/i);
  if (!m) return null;
  const verb = m[1].toLowerCase();
  if (verb === "fix") return "issue_fix";
  if (verb === "guard") return "guard_scan";
  return "pr_review";
}

async function ensureCopilotGitHubTables(env) {
  if (!env || !env.DB) return false;
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS copilot_github_jobs (
      id TEXT PRIMARY KEY,
      delivery_id TEXT UNIQUE,
      event TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT '',
      job_kind TEXT NOT NULL,
      repo TEXT NOT NULL,
      pr_number INTEGER NOT NULL DEFAULT 0,
      head_sha TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      installation_id TEXT NOT NULL DEFAULT '',
      project_id TEXT NOT NULL DEFAULT '',
      is_private INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `).run();
  return true;
}

export async function handleCopilotRoute(req, env, ctx, url, { json, errorResponse, readJson }) {
  const p = url.pathname.replace(/\/+$/, "");
  const m = req.method;

  if (p === "/api/copilot/github/webhook") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const secret = String((env && env.GITHUB_WEBHOOK_SECRET) || "").trim();
    if (!secret) {
      return errorResponse(503, "webhook_unconfigured", "GITHUB_WEBHOOK_SECRET is not configured on this edge worker");
    }
    const rawBody = await req.text();
    const sig = req.headers.get("x-hub-signature-256") || "";
    const valid = await verifyGitHubWebhookSignature(secret, rawBody, sig);
    if (!valid) {
      return errorResponse(401, "invalid_signature", "Invalid or missing X-Hub-Signature-256");
    }
    let payload = {};
    try {
      payload = JSON.parse(rawBody || "{}");
    } catch {
      return errorResponse(400, "invalid_json", "Webhook body must be valid JSON");
    }
    const event = String(req.headers.get("x-github-event") || "").trim().toLowerCase();
    const deliveryId = String(req.headers.get("x-github-delivery") || crypto.randomUUID()).trim();
    if (event === "ping") {
      return json({ ok: true, pong: true, service: "opencopilot-github", delivery_id: deliveryId }, 200);
    }

    const repoObj = payload.repository || {};
    const repo = String(repoObj.full_name || "").trim();
    const isPrivate = repoObj.private ? 1 : 0;
    const action = String(payload.action || "").trim().toLowerCase();
    const actor = String((payload.sender && payload.sender.login) || "").trim();
    const senderType = String((payload.sender && payload.sender.type) || "").trim().toLowerCase();
    const installationId = String((payload.installation && payload.installation.id) || "").trim();

    let jobKind = null;
    let prNumber = 0;
    let headSha = "";
    let summary = "";

    if (event === "pull_request" && (action === "opened" || action === "synchronize" || action === "reopened")) {
      const pr = payload.pull_request || {};
      jobKind = "auto_pr_review";
      prNumber = Number(pr.number || payload.number || 0) || 0;
      headSha = String((pr.head && pr.head.sha) || "").trim();
      summary = String(pr.title || "").slice(0, 200);
    } else if (event === "issue_comment" && action === "created") {
      if (senderType === "bot" || actor.endsWith("[bot]")) {
        return json({ ok: true, ignored: true, reason: "bot_comment", delivery_id: deliveryId }, 200);
      }
      const comment = payload.comment || {};
      const issue = payload.issue || {};
      jobKind = parseCopilotGitHubCommand(comment.body || "");
      if (!jobKind) {
        return json({ ok: true, ignored: true, reason: "no_opencopilot_command", delivery_id: deliveryId }, 200);
      }
      prNumber = Number(issue.number || 0) || 0;
      summary = String(issue.title || "").slice(0, 200);
    } else {
      return json({ ok: true, ignored: true, reason: "unsupported_event", event, action, delivery_id: deliveryId }, 200);
    }

    let projectId = "";
    const jobId = `ghj_${deliveryId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32)}`;
    const nowIso = new Date().toISOString();
    if (env && env.DB) {
      await ensureCopilotGitHubTables(env);
      try {
        const proj = await env.DB.prepare(
          "SELECT id FROM projects WHERE lower(repo) = lower(?) OR lower(slug) = lower(?) LIMIT 1"
        ).bind(repo, repo.split("/").pop() || "").first();
        if (proj && proj.id) projectId = String(proj.id);
      } catch {
        // Optional Space link; projects table may not exist in isolated unit tests
      }
      await env.DB.prepare(`
        INSERT OR IGNORE INTO copilot_github_jobs
          (id, delivery_id, event, action, job_kind, repo, pr_number, head_sha, actor, installation_id, project_id, is_private, status, summary, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)
      `).bind(
        jobId, deliveryId, event, action, jobKind, repo, prNumber, headSha, actor,
        installationId, projectId, isPrivate, summary, nowIso
      ).run();
    }

    return json({
      ok: true,
      queued: true,
      job_id: jobId,
      delivery_id: deliveryId,
      job_kind: jobKind,
      repo,
      pr_number: prNumber,
      head_sha: headSha,
      project_id: projectId || null,
      status: "queued"
    }, 202);
  }

  if (p === "/api/copilot/github/jobs") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 20) || 20));
    const repoFilter = String(url.searchParams.get("repo") || "").trim();
    if (!env || !env.DB) {
      return json({ ok: true, jobs: [] }, 200, { "cache-control": "no-store" });
    }
    await ensureCopilotGitHubTables(env);
    const stmt = repoFilter
      ? env.DB.prepare(
          "SELECT id, job_kind, repo, pr_number, head_sha, actor, project_id, status, summary, created_at FROM copilot_github_jobs WHERE is_private = 0 AND lower(repo) = lower(?) ORDER BY created_at DESC LIMIT ?"
        ).bind(repoFilter, limit)
      : env.DB.prepare(
          "SELECT id, job_kind, repo, pr_number, head_sha, actor, project_id, status, summary, created_at FROM copilot_github_jobs WHERE is_private = 0 ORDER BY created_at DESC LIMIT ?"
        ).bind(limit);
    const res = await stmt.all();
    return json({ ok: true, jobs: (res && res.results) || [] }, 200, { "cache-control": "no-store" });
  }

  if (p === "/api/copilot/manifest") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    return json(buildCopilotManifest(url.origin, env), 200, {
      "cache-control": "public, max-age=120, stale-while-revalidate=600"
    });
  }

  if (p === "/api/copilot/presets") {
    if (m !== "GET" && m !== "HEAD") return errorResponse(405, "method_not_allowed", "Use GET");
    return json({ ok: true, presets: Object.values(COPILOT_PRESETS) }, 200, {
      "cache-control": "public, max-age=300"
    });
  }

  if (p === "/api/copilot/config") {
    if (m === "GET" || m === "HEAD") {
      const cfg = generateClientConfig({
        client: url.searchParams.get("client") || "awdk",
        preset: url.searchParams.get("preset") || "sovereign",
        router: url.searchParams.get("router") || "local"
      });
      return json({ ok: true, ...cfg }, 200, { "cache-control": "public, max-age=60" });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const cfg = generateClientConfig({
        client: String(body.client || "awdk"),
        preset: String(body.preset || "sovereign"),
        router: String(body.router || "local")
      });
      return json({ ok: true, ...cfg }, 200);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  return null;
}
