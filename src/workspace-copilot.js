// OpenCopilot (opencopilot.dev + openaw.org/copilot)
// Open-source multi-model coding router & 5-agent Fusion Center,
// integrated natively into openAW and Aitherium's local coding router.

export const COPILOT_HOSTS = new Set(["opencopilot.dev", "www.opencopilot.dev"]);

export const COPILOT_PRESETS = {
  "byok-starter": {
    id: "byok-starter",
    label: "BYOK Starter (Zero-GPU)",
    description: "Zero-GPU quickstart using your own cloud API key (Anthropic, OpenAI, Gemini, DeepSeek, or OpenRouter).",
    estimated_cost_usd: 0.25,
    max_task_cost_usd: 0.0,
    tier1_scout: "byok-frontier",
    tier1_architect: "byok-frontier",
    tier1_builder: "byok-frontier",
    tier1_auditor: "byok-frontier",
    tier2_closer: "byok-frontier",
    tier2_provider: "openrouter",
    requires_byok: true,
    require_local_gpu: false
  },
  sovereign: {
    id: "sovereign",
    label: "Sovereign ($0/task)",
    description: "100% local GPU execution via Aither Router (:8150). Zero cloud calls, zero per-token spend.",
    estimated_cost_usd: 0.0,
    max_task_cost_usd: 0.0,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "bonsai2.5-27b",
    tier1_builder: "aitherzeal-35b",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: null,
    tier2_provider: "local",
    requires_byok: false
  },
  balanced: {
    id: "balanced",
    label: "Balanced (~$0.35/task)",
    description: "Local Qwen4 35B + Bonsai 2.5 27B for scouting & planning, DeepSeek Flash for fast edits, OpenRouter Gemini 4 Neon closer only if Ignis audit fails.",
    estimated_cost_usd: 0.35,
    max_task_cost_usd: 1.0,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "bonsai2.5-27b",
    tier1_builder: "deepseek-flash",
    tier1_auditor: "aitherzeal-35b",
    tier2_closer: "google/gemini-4-neon",
    tier2_provider: "openrouter",
    requires_byok: true
  },
  max: {
    id: "max",
    label: "Max Frontier (~$1.50/task)",
    description: "Local scouting ($0) paired with aggressive Tier-2 frontier closing via OpenRouter BYOK (Gemini 4 Neon / Claude / GPT) for hard multi-file bugs.",
    estimated_cost_usd: 1.5,
    max_task_cost_usd: 2.5,
    tier1_scout: "aitherzeal-35b",
    tier1_architect: "bonsai2.5-27b",
    tier1_builder: "deepseek-flash",
    tier1_auditor: "deepseek-flash",
    tier2_closer: "google/gemini-4-neon",
    tier2_provider: "openrouter",
    requires_byok: true
  }
};

export const COPILOT_BENCHMARKS = {
  note: "Measured on stratified Pilot10 splits via Harbor 0.25 + awdk FusionCenter. Local GPU runs on local workstation GPUs (aitherzeal-35b + bonsai2.5-27b) and unified-memory hosts.",
  swe_atlas_qna: [
    {
      system: "OpenCopilot / AitherOS Fusion (v4)",
      score_pct: 70.0,
      avg_cost_usd: 0.47,
      savings_vs_copilot_x: 8.8,
      status: "verified_pilot10",
      detail: "7/10 passed, 0 exceptions (local scout/plan + Flash/Pro escalation)"
    },
    {
      system: "GitHub Copilot Fusion (AA Index v2.1 ref)",
      score_pct: 63.0,
      avg_cost_usd: 4.13,
      savings_vs_copilot_x: 1.0,
      status: "reference",
      detail: "Artificial Analysis Coding Agent Index v2.1 published reference"
    },
    {
      system: "Claude Opus 5.5 (AA Index v2.1 ref)",
      score_pct: 66.0,
      avg_cost_usd: 12.61,
      savings_vs_copilot_x: 0.33,
      status: "reference",
      detail: "Artificial Analysis Coding Agent Index v2.1 published reference"
    },
    {
      system: "awdk-cloud (solo DeepSeek V4 Pro control)",
      score_pct: 50.0,
      avg_cost_usd: 0.36,
      savings_vs_copilot_x: 11.5,
      status: "verified_pilot10",
      detail: "5/10 passed, 0 exceptions — proves multi-agent Fusion adds +20 pts"
    }
  ],
  terminal_bench_41_cost_proof: {
    system: "3-Family Local + Flash (aitherzeal-35b + bonsai2.5-27b + deepseek-flash)",
    tool_turns: 277,
    total_cost_usd: 0.18,
    avg_cost_usd: 0.06,
    savings_vs_copilot_x: 68.8,
    note: "Tier-2 OpenRouter Gemini 4 Neon closer is actively verifying final edge-case pass rate on TB 4.1."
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
    tagline: "Open-source multi-model coding router & 5-agent Fusion Center — powered by Aither Router & openAW",
    license: "MITNC-1.0",
    domain: "https://opencopilot.dev",
    github_url: "https://github.com/Aitherium/opencopilot",
    canonical_url: copilotOrigin,
    openaw: {
      hub_url: openawOrigin,
      project_url: `${openawOrigin}/p/opencopilot`,
      copilot_url: `${openawOrigin}/copilot`,
      mcp_url: `${openawOrigin}/mcp`,
      discord_url: `${openawOrigin}/discord`,
      spaces: ["s/openaw", "s/aitherium"]
    },
    aither_router: {
      landing_url: "https://aitherium.com/router/",
      cloud_v1_url: `${apiOrigin}/v1`,
      local_v1_url: "http://127.0.0.1:8150/v1",
      local_fusion_api: "http://127.0.0.1:8150/v1/fusion",
      veil_settings_url: "https://aitherium.com/settings/fusion",
      default_local_model: "aitherzeal-35b",
      companion_local_model: "bonsai2.5-27b"
    },
    spine: [
      { role: "Lyra", stage: "1 · Scout", model: "aitherzeal-35b (local $0)", purpose: "Fast repo & symbol reconnaissance with 131K–1M context" },
      { role: "Atlas", stage: "2 · Architect", model: "bonsai2.5-27b (local $0)", purpose: "Cross-family plan synthesis & edge-case checklist" },
      { role: "Demiurge", stage: "3 · Builder", model: "deepseek-flash ($0.09/M)", purpose: "High-speed multi-file implementation & patching" },
      { role: "Ignis", stage: "4 · Auditor", model: "aitherzeal-35b (local $0)", purpose: "Live adversarial verification & test execution" },
      { role: "Aither", stage: "5 · Closer", model: "google/gemini-4-neon (OpenRouter BYOK)", purpose: "Conditional Tier-2 frontier closer — fires only if Ignis rejects" }
    ],
    presets: Object.values(COPILOT_PRESETS),
    dev_pack: {
      awpack: "opencopilot-dev",
      model_recipe: "aitherzeal-35b",
      awsh_tui: "adk harness ensure && awsh",
      aitherzero_playbook: "Invoke-AitherPlaybook -Name opencopilot-dev",
      awsettings_domain: "opencopilot",
      awskill: "opencopilot-dev-pack",
      quickstart: [
        "pip install awdk openaw-copilot && uv tool install awsh-tui",
        "adk login && adk pack install opencopilot-dev && adk pack enable opencopilot-dev",
        "adk harness ensure && awsh"
      ]
    },
    benchmarks: COPILOT_BENCHMARKS
  };
}

export function generateClientConfig({ client = "awdk", preset = "balanced", router = "local" } = {}) {
  const p = COPILOT_PRESETS[preset] || COPILOT_PRESETS.balanced;
  const isCloud = router === "aitherium";
  const baseUrl = isCloud ? "https://api.aitherium.com/v1" : "http://127.0.0.1:8150/v1";
  const fusionUrl = isCloud ? "https://api.aitherium.com/v1/fusion" : "http://127.0.0.1:8150/v1/fusion";
  const modelId = p.id === "sovereign" ? "aitherzeal-35b" : p.id === "byok-starter" ? "byok-frontier" : `aither-fusion-${p.id}`;

  switch (client) {
    case "claude_code":
      return {
        client,
        preset: p.id,
        router,
        filename: "shell (Claude Code via Aither Router)",
        language: "bash",
        snippet: [
          `# Route Claude Code through OpenCopilot + Aither Router (${p.label})`,
          `export ANTHROPIC_BASE_URL="${baseUrl.replace(/\/v1$/, "")}"`,
          `export ANTHROPIC_AUTH_TOKEN="\${AITHER_ROUTER_KEY:-local-sovereign}"`,
          `export ANTHROPIC_MODEL="${modelId}"`,
          `# Optional: switch active Fusion Center preset on your local router`,
          `curl -sS -X PUT "${fusionUrl}/policy" \\`,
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
        filename: "~/.codex/config.toml",
        language: "toml",
        snippet: [
          `# OpenCopilot + Aither Router (${p.label})`,
          `model_provider = "opencopilot"`,
          `model = "${modelId}"`,
          ``,
          `[model_providers.opencopilot]`,
          `name = "OpenCopilot via Aither Router"`,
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
        filename: "mcp_config.json (openAW + OpenCopilot MCP)",
        language: "json",
        snippet: JSON.stringify(
          {
            mcpServers: {
              openaw: {
                url: "https://opencopilot.dev/mcp",
                transport: "streamable-http"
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
    case "awdk":
    default:
      return {
        client: "awdk",
        preset: p.id,
        router,
        filename: "shell (awdk + Aither Router + FusionCenter)",
        language: "bash",
        snippet: [
          `# 1. Install awdk + OpenCopilot & sign in to openAW / Aitherium (RFC 8628 device flow)`,
          `pip install awdk openaw-copilot && adk login`,
          ``,
          `# 2. Store OpenRouter BYOK key in encrypted local keyring (only for byok-starter/balanced/max)`,
          ...(p.requires_byok
            ? [`adk keys set openrouter`]
            : [`# Sovereign preset needs zero cloud keys — 100% local GPU`]),
          ``,
          `# 3. Point FusionCenter at Aither Router (${p.label})`,
          `export AITHER_ROUTER_URL="${baseUrl}"`,
          `export AITHER_FUSION_PRESET="${p.id}"`,
          `adk fusion run --preset ${p.id} "Fix the failing tests and verify with pytest"`
        ].join("\n")
      };
  }
}

export const COPILOT_MCP_TOOLS = [
  {
    name: "get_opencopilot_router_config",
    description: "Generate an OpenCopilot + Aither Router configuration snippet for awdk, claude_code, codex, cursor, openaw_mcp, or discord.",
    inputSchema: {
      type: "object",
      properties: {
        client: {
          type: "string",
          enum: ["awdk", "claude_code", "codex", "cursor", "openaw_mcp", "discord"],
          description: "Target coding harness or IDE client"
        },
        preset: {
          type: "string",
          enum: ["byok-starter", "sovereign", "balanced", "max"],
          description: "Fusion Center routing tier preset"
        },
        router: {
          type: "string",
          enum: ["local", "aitherium"],
          description: "Local Aither Router (:8150) or Aitherium Cloud Router (api.aitherium.com/v1)"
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
  <title>OpenCopilot — Open-Source Multi-Model Coding Router · openAW × Aither Router</title>
</head>
<body>
  <main>
    <h1>OpenCopilot</h1>
    <p>Open-source multi-model coding router &amp; 5-agent Fusion Center integrated with openAW and Aitherium's local coding router (aitherium.com/router/).</p>
    <p><a href="https://aitherium.com/router/">Aither Router</a> · <a href="https://www.openaw.org/">openAW</a> · <a href="/api/copilot/manifest">API Manifest</a></p>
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

export async function handleCopilotRoute(req, env, ctx, url, { json, errorResponse, readJson }) {
  const p = url.pathname.replace(/\/+$/, "");
  const m = req.method;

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
        preset: url.searchParams.get("preset") || "balanced",
        router: url.searchParams.get("router") || "local"
      });
      return json({ ok: true, ...cfg }, 200, { "cache-control": "public, max-age=60" });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const cfg = generateClientConfig({
        client: String(body.client || "awdk"),
        preset: String(body.preset || "balanced"),
        router: String(body.router || "local")
      });
      return json({ ok: true, ...cfg }, 200);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  return null;
}
