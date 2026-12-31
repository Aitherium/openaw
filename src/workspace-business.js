// Aither Business Desk — openAW Business Hub & Manifest API
// Unifies AitherOne + awdk Agent Fleets + AitherCore Local Family +
// aitherium .WORKFORCE Managed Agent Twins + openaw.org & Aitherium Workspaces.

export function buildBusinessDeskManifest(origin = "https://www.openaw.org") {
  const base = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  return {
    schema_version: "1.0.0",
    flavor_id: "business-desk",
    name: "Aither Business Desk",
    tagline:
      "Your private AI staff, AitherOne Office Suite, and .WORKFORCE Managed Agent Twins — self-hosted first ($0), zero Anthropic lock-in.",
    audience: "non_technical_business_owner",
    zero_anthropic: true,
    default_privacy_mode: "sovereign",
    default_hosting_platform: "desktop_self_hosted",
    pillars: {
      aitherone: {
        name: "AitherOne Office Suite",
        openaw_url: `${base}/one`,
        veil_url: "https://app.aitherium.com/workspace/one",
        modules: ["Docs & Notes", "Sheets", "Slides", "Tables", "Agent Proposals", "Company Brain"],
      },
      awdk_fleet: {
        meta_pack: "business-desk",
        included_packs: [
          "business-desk",
          "openaw",
          "smb-ops-desk",
          "smb-lead-response",
          "smb-order-intake",
          "smb-invoicing",
          "smb-customer-followup",
          "deep-research",
          "servidora",
          "sophidora",
          "whisperwell",
          "serenehr",
          "hydra-autopilot",
          "awdecide",
          "awrise",
        ],
        shield_enabled: true,
        fusion_default_preset: "sovereign",
      },
      local_model_family: {
        default_spine: "AitherCore-14B-Spine-v2.1",
        default_lora: "aithercore/business-ops",
        ladder: [
          {
            id: "aithercore-3b",
            name: "AitherCore 3B (Everyday Laptop CPU)",
            min_ram_gb: 8,
            min_vram_gb: 0,
            size_gib: 1.2,
            runtime: "awzeal-core",
          },
          {
            id: "aitherbits-4b-v3",
            name: "AitherBits 4B Omni (Vision + Voice + PDFs)",
            min_ram_gb: 8,
            min_vram_gb: 4,
            size_gib: 1.4,
            runtime: "awzeal-core",
          },
          {
            id: "aithercore-8b",
            name: "AitherCore 8B (Fast Office PC)",
            min_ram_gb: 16,
            min_vram_gb: 6,
            size_gib: 2.99,
            runtime: "awzeal-core",
          },
          {
            id: "aithercore-14b-spine-v2.1",
            name: "AitherCore 14B + Business Ops Expert",
            min_ram_gb: 16,
            min_vram_gb: 10,
            size_gib: 6.04,
            lora_cartridge: "aithercore/business-ops",
            runtime: "awzeal-core",
          },
          {
            id: "bonsai2.5-27b",
            name: "Bonsai 2.5 27B (High-Throughput Local / DGX Spark)",
            min_ram_gb: 24,
            min_vram_gb: 12,
            size_gib: 8.6,
            runtime: "llama.cpp",
          },
          {
            id: "aitherzeal-35b",
            name: "AitherZeal 35B v3 (Workstation / Office Box)",
            min_ram_gb: 32,
            min_vram_gb: 24,
            size_gib: 18.5,
            runtime: "awzeal-core",
          },
          {
            id: "aither-awzeal-pool",
            name: "AitherZeal 35B v3 + Engineer Pool (Team Cluster / Multi-GPU)",
            min_ram_gb: 64,
            min_vram_gb: 48,
            size_gib: 37.0,
            runtime: "awzeal-pool",
          },
        ],
      },
      workforce_twins: {
        brand: "aitherium .WORKFORCE",
        pricing_url: "https://workforce.aitherium.com",
        sync_engine: "AitherComet",
        departments: [
          { id: "executive-ops", dept: ".DAO-COMPANY-BRAIN", title: "Executive Assistant & Morning Brief", agents: ["aither", "viviane"] },
          { id: "docs-proposals", dept: ".PRODUCTS", title: "AitherOne Docs, Sheets & Proposals", agents: ["vera", "aither"] },
          { id: "inbox-leads", dept: ".INTEGRATIONS", title: "Inbox, Leads & CRM Follow-Up", agents: ["prospero", "hermes"] },
          { id: "invoices-orders", dept: ".DEPLOYMENT", title: "Invoices, Quotes & Order Intake", agents: ["plutus", "atlas"] },
          { id: "research-strategy", dept: ".RESEARCH", title: "Market Research & Cited Briefs", agents: ["lyra", "vera"] },
          { id: "marketing-brand", dept: ".ELEMENT", title: "Marketing, Brand & Client Comms", agents: ["hera", "iris"] },
          { id: "itsm-knowledge", dept: ".OPS-DESK", title: "Servidora ITSM, SLAs & Sophidora Knowledge Base", agents: ["atlas", "lyra"] },
          { id: "governance-shield", dept: "CODEOWNERS", title: "Privacy Shield & Audit Receipts", agents: ["athena", "themis"] },
        ],
        platforms: [
          {
            id: "desktop_self_hosted",
            label: "This Computer (Windows / Mac / Linux)",
            hosting_kind: "self_hosted",
            monthly_usd: 0,
            per_seat_usd: 0,
            cloud_egress_bytes: 0,
            recommended: true,
          },
          {
            id: "office_box_awnix",
            label: "Office Box Appliance (awnix Mini-PC / LAN Server)",
            hosting_kind: "self_hosted",
            monthly_usd: 149,
            per_seat_usd: 0,
            cloud_egress_bytes: 0,
            recommended: false,
          },
          {
            id: "self_hosted_cloud",
            label: "Your Own Cloud / VPS (Docker / Podman — Hetzner, AWS, GCP, Azure)",
            hosting_kind: "self_hosted",
            monthly_usd: 149,
            per_seat_usd: 0,
            cloud_egress_bytes: 0,
            recommended: false,
          },
          {
            id: "aitherium_managed_cloud",
            label: "Aitherium Managed Sovereign Twin (aith.cloud)",
            hosting_kind: "managed_cloud",
            monthly_usd: 199,
            per_seat_usd: 0,
            cloud_egress_bytes: null,
            recommended: false,
          },
        ],
      },
      occupysaas_suite: {
        brand: "OccupySaaS Sovereign Business Suite",
        apps: [
          {
            slug: "salescompel",
            name: "SalesCompel CRM",
            category: "CRM",
            url: "https://crm.aitherium.com/",
            openaw_tab: "business-stack:crm",
            description: "Apache-2.0 Salesforce-compatible CRM for deals, accounts & pipelines.",
          },
          {
            slug: "gidora",
            name: "Gidora Issues",
            category: "Issues",
            url: `${base}/#c=__tasks__`,
            openaw_tab: "__tasks__",
            description: "Apache-2.0 Jira-compatible engineering issues, sprints & escalations.",
          },
          {
            slug: "servidora",
            name: "Servidora ITSM",
            category: "ITSM",
            url: `${base}/#c=__servidora__`,
            openaw_tab: "__servidora__",
            description: "Apache-2.0 ServiceNow-compatible Help Desk, Service Catalog, SLAs, W1 Flows, Portal & AI triage.",
          },
          {
            slug: "sophidora",
            name: "Sophidora Knowledge",
            category: "Knowledge Base",
            url: `${base}/#c=__sophidora__`,
            openaw_tab: "__sophidora__",
            description: "Apache-2.0 Team Wiki & Knowledge Base with revision history, full-text search, S6 incident linking & AI drafts.",
          },
          {
            slug: "whisperwell",
            name: "Whisperwell Chat",
            category: "Team Chat",
            url: `${base}/#c=__whisperwell__`,
            openaw_tab: "__whisperwell__",
            description: "Apache-2.0 Zulip-compatible topic-threaded chat with Hydra linkifiers & AitherRelay bridge.",
          },
          {
            slug: "serenehr",
            name: "SereneHR People",
            category: "HR & People Ops",
            url: `${base}/#c=__serenehr__`,
            openaw_tab: "__serenehr__",
            description: "Apache-2.0 BambooHR-compatible directory, org chart, PTO approvals & onboarding checklists.",
          },
          {
            slug: "hydra-ops",
            name: "Ops Autopilot & Morning Brief",
            category: "Autonomous Ops",
            url: `${base}/#c=__hydra_ops__`,
            openaw_tab: "__hydra_ops__",
            description: "60-second Morning Brief with T0/T1/T2 graduated trust tiers, Earned Autonomy & rollback receipts.",
          },
          {
            slug: "zeroauthy",
            name: "ZeroAuthy IdP",
            category: "Identity",
            url: "https://zeroauthy.aitherium.com/admin/",
            openaw_tab: "business-stack:zeroauthy",
            description: "Apache-2.0 Auth0-compatible OIDC/MFA identity provider with Space RBAC sync.",
          },
          {
            slug: "signxline",
            name: "SignXLine eSign",
            category: "eSign",
            url: `${base}/#c=__docs__`,
            openaw_tab: "business-stack:signx",
            description: "Apache-2.0 DocuSign-compatible eSignature with verified receipts & CRM auto-advance.",
          },
        ],
      },
    },
    workspaces: {
      openaw_business_hub: `${base}/business`,
      openaw_aitherone: `${base}/one`,
      openaw_servidora: `${base}/#c=__servidora__`,
      openaw_sophidora: `${base}/#c=__sophidora__`,
      openaw_whisperwell: `${base}/#c=__whisperwell__`,
      openaw_serenehr: `${base}/#c=__serenehr__`,
      openaw_hydra_ops: `${base}/#c=__hydra_ops__`,
      openaw_start_smb: `${base}/start#smb`,
      aitherium_business: "https://aitherium.com/business",
      aitherium_veil_copilot: "https://app.aitherium.com/?app=awcopilot&flavor=business",
      aitherium_veil_aitherone: "https://app.aitherium.com/workspace/one",
      aitherium_workforce: "https://workforce.aitherium.com",
      aitherdesk_releases: "https://github.com/Aitherium/awdesk/releases",
    },
    claude_migration: {
      cloud_egress_bytes: 0,
      sources: ["claude.ai Export ZIP", "projects.json", "conversations.json", "claude_desktop_config.json", "CLAUDE.md"],
      shield_redaction: true,
    },
  };
}

const BUSINESS_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Aither Business Desk — AitherOne + AitherCore + .WORKFORCE Twins · openAW</title>
</head>
<body>
  <main>
    <h1>Aither Business Desk</h1>
    <p>Move off Claude and per-seat AI SaaS in 5 minutes: AitherOne Office Suite, local AitherCore models ($0), and aitherium .WORKFORCE Managed Agent Twins on your platform of choice.</p>
    <p><a href="/one">Open AitherOne Workspace</a> · <a href="/api/business/manifest">View Business Desk Manifest (JSON)</a></p>
  </main>
</body>
</html>`;

export async function handleBusinessPage(req, env, url) {
  const cacheHeaders = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=300, stale-while-revalidate=86400",
  };
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    const cleanUrl = new URL("/business", url.origin);
    let res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method, headers: req.headers }));
    if (!res.ok && res.status !== 304) {
      const htmlUrl = new URL("/business.html", url.origin);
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
  return new Response(req.method === "HEAD" ? null : BUSINESS_FALLBACK_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "business",
    },
  });
}

export function handleBusinessManifest(req, env, url) {
  const origin = (env && env.APP_ORIGIN) || (url && url.origin) || "https://www.openaw.org";
  const body = JSON.stringify(buildBusinessDeskManifest(origin));
  return new Response(req.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=300, stale-while-revalidate=600",
    },
  });
}
