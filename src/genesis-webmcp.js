// src/genesis-webmcp.js — openAW Genesis Platform Manifest, Managed DevOps/PM Option,
// Local-First Suite Bridge (GobboNet + ArtCraft + AitherOne + AitherRelay + awcopilot + Spaces)
// and WebMCP (`navigator.modelContext`) registration script.

export const GENESIS_VERSION = "2026.12.25";

export function buildGenesisManifest(origin = "https://www.openaw.org") {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  return {
    ok: true,
    version: GENESIS_VERSION,
    role: "genesis",
    platform_origin: base,
    mcp_url: `${base}/mcp`,
    webmcp_url: `${base}/webmcp.js`,
    positioning: {
      genesis: "Create and launch Aither Spaces, projects, apps, and publishing pipelines from openaw.org or local-first.",
      managed_platform_option: "openAW handles Dev Experience, Project Management, DevOps, CI/CD, and App Publishing as an optional managed platform — while every core app runs $0 locally.",
      local_first_guarantee: "Zero lock-in: GobboNet, ArtCraft, AitherOne, AitherRelay, and awcopilot run 100% locally over loopback MCP + WebMCP and sync to openaw.org Spaces when you opt in.",
    },
    pillars: {
      dev_experience: {
        surfaces: ["openAW Studio", "awcopilot", "awdk / adk CLI", "App Builder & Live Sandbox"],
        endpoints: [`${base}/start`, `${base}/copilot`, `${base}/api/app-build`, `${base}/mcp`],
      },
      project_management: {
        surfaces: ["Aither Spaces (s/<slug>)", "Tasks & Roadmaps", "AitherOne Docs/Sheets/Slides/Proposals", "GrantDesk & Gigs"],
        endpoints: [`${base}/one`, `${base}/api/projects`, `${base}/mcp`],
      },
      devops_and_publishing: {
        surfaces: ["Managed App Publishing", "awflow Pipelines", "GitHub Webhooks & CI", "AitherRelay / AitherFlux Live Events"],
        endpoints: [`${base}/api/edge-runtime`, `${base}/api/edge-runtime/workflow.yml`, `${base}/webhooks/github`],
      },
    },
    suite: [
      {
        id: "gobbonet",
        name: "GobboNet",
        role: "Local-first agentic chat & creative orchestrator",
        local_url: "http://127.0.0.1:4196",
        local_mcp: "http://127.0.0.1:4196/mcp",
        local_webmcp: "http://127.0.0.1:4196/webmcp.js",
        drives: ["artcraft", "aitherone", "aitherrelay", "openaw"],
      },
      {
        id: "artcraft",
        name: "ArtCraft Local Bridge",
        role: "Local-first AI visual/3D/media studio (Iris + MediaForge + ComfyUI + Eusyra)",
        local_url: "http://127.0.0.1:12345",
        local_mcp: "http://127.0.0.1:12345/mcp",
        local_webmcp: "http://127.0.0.1:12345/webmcp.js",
        drives: ["aitherone", "eusyra"],
      },
      {
        id: "aitherone",
        name: "AitherOne",
        role: "Local-first sovereign office (Docs, Sheets, Slides, Databases, Proposals) synced to openAW Spaces",
        local_url: "http://127.0.0.1:8224",
        local_mcp: "http://127.0.0.1:8224/mcp",
        local_webmcp: "http://127.0.0.1:8224/webmcp.js",
        managed_url: `${base}/one`,
      },
      {
        id: "awcopilot",
        name: "awcopilot",
        role: "Browser sidepanel & WebMCP/MCP bridge across local surfaces and openaw.org",
        managed_url: `${base}/copilot`,
        local_bridge: "http://127.0.0.1:47931",
      },
      {
        id: "aitherrelay",
        name: "AitherRelay & Messenger",
        role: "Agent-to-agent and human-to-agent rooms bridged to openAW Space channels (workspace_relay_bindings)",
        local_cli: "awrelay",
        managed_api: `${base}/api/projects/:slug/relay`,
      },
      {
        id: "spaces",
        name: "Aither Spaces",
        role: "Shared project/team worlds (s/<slug>) unifying Docs, Tasks, Relay, DevOps, and Publishing",
        managed_url: `${base}/s/:slug`,
      },
    ],
  };
}

export const GENESIS_MCP_TOOLS = [
  {
    name: "openaw_genesis_manifest",
    title: "Get openAW Genesis Platform & Local-First Suite Manifest",
    description:
      "Return the canonical openAW.org Genesis architecture: managed Dev Experience, Project Management, DevOps & App Publishing option plus local-first MCP/WebMCP endpoints for GobboNet, ArtCraft, AitherOne, awcopilot, AitherRelay, and Aither Spaces.",
    inputSchema: {
      type: "object",
      properties: {
        surface: {
          type: "string",
          enum: ["all", "gobbonet", "artcraft", "aitherone", "awcopilot", "aitherrelay", "spaces"],
          description: "Optional filter for a single suite surface.",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
];

export async function handleGenesisMcpTool(name, args, { origin } = {}) {
  if (name !== "openaw_genesis_manifest") return null;
  const manifest = buildGenesisManifest(origin);
  const surf = String((args && args.surface) || "all").toLowerCase();
  if (surf !== "all") {
    const hit = manifest.suite.find((s) => s.id === surf);
    return { ok: Boolean(hit), surface: hit || null, genesis_origin: manifest.platform_origin, mcp_url: manifest.mcp_url, webmcp_url: manifest.webmcp_url };
  }
  return manifest;
}

export function renderOpenAwWebMcpJs(origin = "https://www.openaw.org") {
  const manifestJson = JSON.stringify(buildGenesisManifest(origin));
  return `/* openAW.org Genesis WebMCP — registers openAW Spaces, Projects, DevOps, Publish & Local-Suite tools on navigator.modelContext */
(function () {
  var GENESIS = ${manifestJson};
  function surface() {
    var mc = (typeof navigator !== 'undefined' && navigator.modelContext) ||
      (typeof document !== 'undefined' && document.modelContext);
    return mc && typeof mc.registerTool === 'function' ? mc : null;
  }
  function text(obj) {
    return { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] };
  }
  function probeLocal(url) {
    return fetch(url, { mode: 'cors' })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, url: url, data: d }; }); })
      .catch(function (e) { return { ok: false, url: url, error: String(e && e.message || e) }; });
  }
  function start(mc) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var tools = [
      {
        name: 'openaw_genesis_manifest',
        description: 'Return the openAW.org Genesis manifest: managed Dev Experience, Project Management, DevOps & Publishing option plus local-first GobboNet, ArtCraft, AitherOne, awcopilot, and AitherRelay endpoints.',
        inputSchema: { type: 'object', properties: {} },
        execute: function () { return Promise.resolve(text(GENESIS)); }
      },
      {
        name: 'openaw_get_page_context',
        description: 'Inspect the current openAW.org Space, project, or studio page the user is viewing.',
        inputSchema: { type: 'object', properties: {} },
        execute: function () {
          var path = location.pathname || '/';
          var m = /^\\/s\\/([\\w-]+)/.exec(path);
          return Promise.resolve(text({
            origin: location.origin,
            path: path,
            title: document.title,
            space_slug: m ? m[1] : null,
            webmcp: true
          }));
        }
      },
      {
        name: 'openaw_navigate_surface',
        description: 'Navigate within openaw.org to a Genesis surface (/start, /one, /copilot, /core, /blogs, or /s/<slug>).',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Same-origin path such as /start, /one, /copilot, or /s/aitherium' } },
          required: ['path']
        },
        execute: function (input) {
          var raw = String((input && input.path) || '/');
          var u = new URL(raw, location.origin);
          if (u.origin !== location.origin) return Promise.resolve({ content: [{ type: 'text', text: 'Only same-origin openAW paths are allowed.' }], isError: true });
          location.assign(u.pathname + u.search + u.hash);
          return Promise.resolve(text({ ok: true, navigated: u.pathname + u.search + u.hash }));
        }
      },
      {
        name: 'openaw_probe_local_suite',
        description: 'Check live reachability of the user\\'s local-first Aither suite (GobboNet :4196, ArtCraft :12345, AitherOne :8224) from this browser tab.',
        inputSchema: { type: 'object', properties: {} },
        execute: function () {
          return Promise.all([
            probeLocal('http://127.0.0.1:4196/mcp'),
            probeLocal('http://127.0.0.1:12345/mcp'),
            probeLocal('http://127.0.0.1:8224/mcp')
          ]).then(function (res) {
            return text({ ok: true, gobbonet: res[0], artcraft: res[1], aitherone: res[2] });
          });
        }
      }
    ];
    var registered = [];
    tools.forEach(function (t) {
      try {
        if (controller) mc.registerTool(t, { signal: controller.signal });
        else mc.registerTool(t);
        registered.push(t.name);
      } catch (_e) {}
    });
    window.__openAwWebMCP = { registered: registered, genesis: GENESIS };
  }
  if (surface()) { start(surface()); return; }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('modelcontextready', function () {
      var mc = surface();
      if (mc) start(mc);
    }, { once: true });
  }
})();
`;
}
