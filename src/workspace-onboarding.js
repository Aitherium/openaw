// src/workspace-onboarding.js — Native Project Onboarding System for openAW Workspaces
// D1 + REST + MCP backend: per-project onboarding checklist, starter awdk packs, resource links,
// per-member progress tracking, and team completion overview for project owners/leads.
import { emitWorkspaceEvent } from "./workspace-realtime.js";

export const TASK_ENGINEERING_STACK_CHECKLIST = {
  version: "2027-01",
  category: "Task Engineering (2027)",
  formula: "Task Engineering = Agent Harness (Tools, Memory, Security, Approvals, Workflows) + Model (BYOK Frontier or Sovereign Local)",
  default_zero_gpu_preset: "byok-starter",
  quickstart_cli: "pip install awdk openaw-copilot && adk quickstart --cloud && adk byok status && awsh mode use engineering-team",
  mcp_endpoints: {
    openaw: "https://www.openaw.org/mcp",
    opencopilot: "https://opencopilot.dev/mcp",
    aitheros: "https://mcp.aitherium.com/mcp",
    iris_studio: "https://iris.a30.run/mcp"
  },
  oauth_discovery: {
    openaw_protected_resource: "https://www.openaw.org/.well-known/oauth-protected-resource",
    opencopilot_protected_resource: "https://opencopilot.dev/.well-known/oauth-protected-resource",
    authorization_server: "https://www.openaw.org/.well-known/oauth-authorization-server",
    issuer: "https://idp.aitherium.com/identity"
  },
  mode_packs: [
    {
      id: "mode-business-desk",
      mode: "business-desk",
      name: "Business Desk",
      summary: "SalesCompel CRM, SMB ops & invoicing packs, AitherOne Office Suite, mail/calendar, local brain & Decision Card write gates.",
      command: "adk pack enable mode-business-desk && awsh mode use business-desk",
      url: "https://aitherium.com/business/"
    },
    {
      id: "mode-iris-eusyra-studio",
      mode: "iris-studio",
      name: "Iris × Eusyra Studio",
      summary: "Art, music, music video, DJ mixing, VRM choreography & DarkMatter storyboards via BYOK keys or local RTX 5090.",
      command: "adk pack enable mode-iris-eusyra-studio && awsh mode use iris-studio",
      url: "https://iris.a30.run/"
    },
    {
      id: "mode-engineering-team",
      mode: "engineering-team",
      name: "Full Engineering Team",
      summary: "OpenCopilot Fusion coding (byok-starter or sovereign), SARIF guard, browser QA, App Factory & MicroSec patching.",
      command: "adk pack enable mode-engineering-team && awsh mode use engineering-team",
      url: "https://opencopilot.dev/"
    }
  ],
  steps: [
    {
      step: 1,
      id: "te-1",
      title: "BYOK Frontier Key + Secure Self-Deployed MCP",
      summary: "Keep your existing Claude, GPT, Gemini, or DeepSeek key (zero local GPU required via byok-starter) and deploy a sealed, egress-firewalled MCP server wired to your own data.",
      command: "pip install awdk openaw-copilot && adk quickstart --cloud && adk byok status && adk mcp deploy --dry-run --json",
      url: "https://opencopilot.dev/#task-engineering"
    },
    {
      step: 2,
      id: "te-2",
      title: "Unified OIDC Workspaces (openaw.org + aitherium.com)",
      summary: "Sign in once with Aionyn / AitherIdentity OIDC to activate your open collaboration Space on openaw.org and your private Agent OS workspace on app.aitherium.com.",
      command: "adk login",
      url: "https://www.openaw.org/auth/aitherium/start",
      secondary_url: "https://app.aitherium.com/"
    },
    {
      step: 3,
      id: "te-3",
      title: "Mobile Android (v1.9.39) & Wear OS",
      summary: "Install the signed native Aither Android app (aither-android-v1.9.39) and pair via aither://pair for voice, mesh presence, and Decision Card approvals anywhere.",
      command: "https://a30.run/android",
      url: "https://a30.run/android"
    },
    {
      step: 4,
      id: "te-4",
      title: "awcopilot Chrome Extension",
      summary: "Install the open-source awcopilot browser extension (formerly awconnect) from the Chrome Web Store and pair live browser tabs to your local harness.",
      command: "adk harness pair",
      url: "https://chromewebstore.google.com/detail/awcopilot/peeojgjhjficedkncdejbfnacooodbak"
    },
    {
      step: 5,
      id: "te-5",
      title: "awdk + awsh + opencopilot.dev Local Harness",
      summary: "Install the unified Aither Task Engineering harness (awdk, awsh TUI, OpenCopilot v0.4.1, AitherRouter) supporting zero-GPU byok-starter through $0 sovereign local silicon.",
      command: "curl -fsSL https://a30.sh/opencopilot | sh && awsh mode list",
      url: "https://opencopilot.dev/"
    },
    {
      step: 6,
      id: "te-6",
      title: "Activate a Mode-of-Operation Pack",
      summary: "Switch between Business Desk (mode-business-desk), Iris × Eusyra Studio (mode-iris-eusyra-studio), and Full Engineering Team (mode-engineering-team) with one command.",
      command: "adk pack enable mode-engineering-team && awsh mode use engineering-team",
      url: "https://www.openaw.org/start#task-engineering-stack"
    }
  ]
};

const onboardingTableReady = new WeakSet();

export async function ensureOnboardingTables(env) {
  if (!env || !env.DB || onboardingTableReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_onboarding_config (
      project_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      welcome_md TEXT NOT NULL DEFAULT '',
      starter_packs_json TEXT NOT NULL DEFAULT '[]',
      resources_json TEXT NOT NULL DEFAULT '[]',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS workspace_onboarding_steps (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      description_md TEXT NOT NULL DEFAULT '',
      command_hint TEXT NOT NULL DEFAULT '',
      pack_id TEXT NOT NULL DEFAULT '',
      doc_url TEXT NOT NULL DEFAULT '',
      required INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_onboard_steps_proj ON workspace_onboarding_steps(project_id, position ASC, id ASC)`,
    `CREATE TABLE IF NOT EXISTS workspace_onboarding_progress (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      step_id TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (project_id, user_id, step_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_onboard_prog_proj ON workspace_onboarding_progress(project_id, user_id)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  onboardingTableReady.add(env.DB);
}

function safeParseJson(raw, fallback) {
  try {
    const v = JSON.parse(String(raw || ""));
    return v !== null && v !== undefined ? v : fallback;
  } catch {
    return fallback;
  }
}

function cleanPackList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const s = String(item || "").trim().toLowerCase().slice(0, 64);
    if (!s || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(s) || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= 30) break;
  }
  return out;
}

function cleanResources(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const label = String(r.label || "").trim().slice(0, 100);
    const url = String(r.url || "").trim().slice(0, 400);
    if (!label || !url) continue;
    if (!/^https?:\/\/|^\/[^/]/i.test(url)) continue;
    out.push({ label, url });
    if (out.length >= 20) break;
  }
  return out;
}

function cleanStepInput(raw, idx) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim().slice(0, 140);
  if (!title) return null;
  const description_md = String(raw.description_md || raw.description || "").trim().slice(0, 4000);
  const command_hint = String(raw.command_hint || raw.command || "").trim().slice(0, 1000);
  const pack_id = String(raw.pack_id || "").trim().toLowerCase().slice(0, 64);
  const doc_url = String(raw.doc_url || "").trim().slice(0, 400);
  const safeDocUrl = doc_url && /^https?:\/\/|^\/[^/]/i.test(doc_url) ? doc_url : "";
  const required = raw.required === false || raw.required === 0 ? 0 : 1;
  const position = Number.isFinite(Number(raw.position)) ? Math.max(0, Math.min(999, Math.floor(Number(raw.position)))) : idx;
  const id = typeof raw.id === "string" && /^obs_[a-z0-9_-]{4,40}$/i.test(raw.id.trim()) ? raw.id.trim() : "";
  return { id, title, description_md, command_hint, pack_id, doc_url: safeDocUrl, required, position };
}

function canManageOnboarding({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (membership && ["owner", "lead"].includes(String(membership.role || "").toLowerCase())) return true;
  if (typeof can === "function" && can("lead", { user, membership, project, env })) return true;
  return false;
}

export function createOnboardingRoutes(deps) {
  const {
    json, fail, one, all, run, newId, nowIso, readJson,
    can, isSiteAdmin, loadProject, membershipOf, audit
  } = deps;

  async function requireRead(env, user, slug) {
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if (!can("read", { user, membership, project, env })) fail(404, "not_found", "Project not found");
    return { project, membership };
  }

  async function requireMember(env, user, slug) {
    if (!user) fail(401, "auth_required", "Sign in to update onboarding progress");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project, env })) fail(404, "not_found", "Project not found");
    const isAdmin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
    if (!membership && !isAdmin) {
      fail(403, "forbidden", "Join this project to track onboarding progress");
    }
    return { project, membership };
  }

  async function requireManage(env, user, slug) {
    if (!user) fail(401, "auth_required", "Sign in to configure project onboarding");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project, env })) fail(404, "not_found", "Project not found");
    if (!canManageOnboarding({ user, membership, project, can, isSiteAdmin, env })) {
      fail(403, "forbidden", "Only project owners and leads can edit onboarding checklists");
    }
    return { project, membership };
  }

  async function buildOnboardingPayload(env, project, user, membership) {
    await ensureOnboardingTables(env);
    const cfgRow = await one(env, "SELECT * FROM workspace_onboarding_config WHERE project_id = ?", project.id);
    const stepRows = await all(
      env,
      "SELECT * FROM workspace_onboarding_steps WHERE project_id = ? ORDER BY position ASC, id ASC",
      project.id
    );
    const myProgRows = user
      ? await all(
          env,
          "SELECT step_id, completed_at, note FROM workspace_onboarding_progress WHERE project_id = ? AND user_id = ?",
          project.id,
          user.id
        )
      : [];
    const myDoneMap = new Map(myProgRows.map((r) => [r.step_id, { completed_at: r.completed_at, note: r.note || "" }]));

    const steps = stepRows.map((s) => {
      const done = myDoneMap.get(s.id);
      return {
        id: s.id,
        position: Number(s.position || 0),
        title: s.title,
        description_md: s.description_md || "",
        command_hint: s.command_hint || "",
        pack_id: s.pack_id || "",
        doc_url: s.doc_url || "",
        required: Boolean(s.required),
        completed: Boolean(done),
        completed_at: done ? done.completed_at : null,
        note: done ? done.note : ""
      };
    });

    const total = steps.length;
    const completed = steps.filter((s) => s.completed).length;
    const requiredTotal = steps.filter((s) => s.required).length;
    const requiredCompleted = steps.filter((s) => s.required && s.completed).length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    const canEdit = canManageOnboarding({ user, membership, project, can, isSiteAdmin, env });
    let membersProgress = [];
    if (canEdit) {
      const memRows = await all(
        env,
        `SELECT m.user_id, m.role, u.login, u.name, u.avatar_url
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.project_id = ? AND m.banned_at IS NULL
         ORDER BY u.login ASC`,
        project.id
      );
      const allProgRows = await all(
        env,
        "SELECT user_id, step_id, completed_at FROM workspace_onboarding_progress WHERE project_id = ?",
        project.id
      );
      const validStepIds = new Set(steps.map((s) => s.id));
      const byUser = new Map();
      for (const r of allProgRows) {
        if (!validStepIds.has(r.step_id)) continue;
        const entry = byUser.get(r.user_id) || { count: 0, last_at: null };
        entry.count += 1;
        if (!entry.last_at || String(r.completed_at) > entry.last_at) entry.last_at = r.completed_at;
        byUser.set(r.user_id, entry);
      }
      membersProgress = memRows.map((m) => {
        const st = byUser.get(m.user_id) || { count: 0, last_at: null };
        return {
          login: m.login,
          name: m.name || m.login,
          avatar_url: m.avatar_url || null,
          role: m.role,
          completed: st.count,
          total,
          pct: total > 0 ? Math.round((st.count / total) * 100) : 0,
          last_activity_at: st.last_at
        };
      });
    }

    const starterPacks = cleanPackList(safeParseJson(cfgRow && cfgRow.starter_packs_json, []));
    const resources = cleanResources(safeParseJson(cfgRow && cfgRow.resources_json, []));

    return {
      ok: true,
      project: project.slug,
      can_edit: canEdit,
      config: {
        enabled: cfgRow ? Boolean(cfgRow.enabled) : true,
        welcome_md: (cfgRow && cfgRow.welcome_md) || "",
        starter_packs: starterPacks,
        resources,
        updated_by: (cfgRow && cfgRow.updated_by) || null,
        updated_at: (cfgRow && cfgRow.updated_at) || null
      },
      steps,
      summary: {
        total,
        completed,
        remaining: Math.max(0, total - completed),
        required_total: requiredTotal,
        required_completed: requiredCompleted,
        pct
      },
      members_progress: membersProgress,
      task_engineering_stack: TASK_ENGINEERING_STACK_CHECKLIST
    };
  }

  return [
    ["GET", /^\/api\/onboarding\/task-engineering$/, async () => {
      return json({ ok: true, ...TASK_ENGINEERING_STACK_CHECKLIST }, 200, {
        "cache-control": "public, max-age=300",
        "access-control-allow-origin": "*",
        "cross-origin-resource-policy": "cross-origin"
      });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/onboarding$/, async ({ env, user }, slug) => {
      const { project, membership } = await requireRead(env, user, slug);
      return json(await buildOnboardingPayload(env, project, user, membership));
    }],

    ["PUT", /^\/api\/projects\/([\w-]+)\/onboarding$/, async ({ req, env, user }, slug) => {
      const { project, membership } = await requireManage(env, user, slug);
      await ensureOnboardingTables(env);
      const body = await readJson(req);
      const now = nowIso();
      const enabled = body.enabled === false ? 0 : 1;
      const welcomeMd = String(body.welcome_md || "").slice(0, 12000);
      const starterPacks = cleanPackList(body.starter_packs);
      const resources = cleanResources(body.resources);

      await run(
        env,
        `INSERT INTO workspace_onboarding_config (project_id, enabled, welcome_md, starter_packs_json, resources_json, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           enabled = excluded.enabled,
           welcome_md = excluded.welcome_md,
           starter_packs_json = excluded.starter_packs_json,
           resources_json = excluded.resources_json,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
        project.id,
        enabled,
        welcomeMd,
        JSON.stringify(starterPacks),
        JSON.stringify(resources),
        user.login,
        now
      );

      if (Array.isArray(body.steps)) {
        const cleaned = [];
        for (let i = 0; i < Math.min(body.steps.length, 40); i++) {
          const st = cleanStepInput(body.steps[i], i);
          if (st) cleaned.push(st);
        }
        const keepIds = new Set();
        for (let i = 0; i < cleaned.length; i++) {
          const st = cleaned[i];
          const stepId = st.id || newId("obs");
          keepIds.add(stepId);
          await run(
            env,
            `INSERT INTO workspace_onboarding_steps (id, project_id, position, title, description_md, command_hint, pack_id, doc_url, required, created_by, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               position = excluded.position,
               title = excluded.title,
               description_md = excluded.description_md,
               command_hint = excluded.command_hint,
               pack_id = excluded.pack_id,
               doc_url = excluded.doc_url,
               required = excluded.required,
               updated_at = excluded.updated_at`,
            stepId,
            project.id,
            i,
            st.title,
            st.description_md,
            st.command_hint,
            st.pack_id,
            st.doc_url,
            st.required,
            user.login,
            now
          );
        }
        const existing = await all(env, "SELECT id FROM workspace_onboarding_steps WHERE project_id = ?", project.id);
        for (const row of existing) {
          if (!keepIds.has(row.id)) {
            await run(env, "DELETE FROM workspace_onboarding_steps WHERE id = ? AND project_id = ?", row.id, project.id);
            await run(env, "DELETE FROM workspace_onboarding_progress WHERE step_id = ? AND project_id = ?", row.id, project.id);
          }
        }
      }

      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "onboarding.upsert",
          targetId: project.id,
          detail: `steps=${Array.isArray(body.steps) ? body.steps.length : 0}`
        });
      }
      await emitWorkspaceEvent(env, {
        project_id: project.id,
        kind: "onboarding.updated",
        actor: user.login,
        summary: `Updated onboarding checklist for ${project.name}`
      }).catch(() => {});

      return json(await buildOnboardingPayload(env, project, user, membership));
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/onboarding\/steps$/, async ({ req, env, user }, slug) => {
      const { project, membership } = await requireManage(env, user, slug);
      await ensureOnboardingTables(env);
      const body = await readJson(req);
      const existing = await all(env, "SELECT id FROM workspace_onboarding_steps WHERE project_id = ?", project.id);
      const st = cleanStepInput(body, existing.length);
      if (!st) fail(400, "invalid", "Step title is required");
      const stepId = st.id || newId("obs");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO workspace_onboarding_steps (id, project_id, position, title, description_md, command_hint, pack_id, doc_url, required, created_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        stepId,
        project.id,
        st.position,
        st.title,
        st.description_md,
        st.command_hint,
        st.pack_id,
        st.doc_url,
        st.required,
        user.login,
        now
      );
      return json(await buildOnboardingPayload(env, project, user, membership), 201);
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/onboarding\/steps\/([\w-]+)\/toggle$/, async ({ req, env, user }, slug, rawStepId) => {
      const { project, membership } = await requireMember(env, user, slug);
      await ensureOnboardingTables(env);
      const stepId = String(rawStepId || "").trim();
      const step = await one(
        env,
        "SELECT id, title FROM workspace_onboarding_steps WHERE id = ? AND project_id = ?",
        stepId,
        project.id
      );
      if (!step) fail(404, "not_found", "Onboarding step not found");

      let body = {};
      try {
        body = await readJson(req);
      } catch {}
      const existing = await one(
        env,
        "SELECT step_id FROM workspace_onboarding_progress WHERE project_id = ? AND user_id = ? AND step_id = ?",
        project.id,
        user.id,
        stepId
      );
      const wantCompleted = body.completed !== undefined ? Boolean(body.completed) : !existing;
      const note = String(body.note || "").trim().slice(0, 500);
      if (wantCompleted) {
        await run(
          env,
          `INSERT INTO workspace_onboarding_progress (project_id, user_id, step_id, completed_at, note)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(project_id, user_id, step_id) DO UPDATE SET completed_at = excluded.completed_at, note = excluded.note`,
          project.id,
          user.id,
          stepId,
          nowIso(),
          note
        );
      } else {
        await run(
          env,
          "DELETE FROM workspace_onboarding_progress WHERE project_id = ? AND user_id = ? AND step_id = ?",
          project.id,
          user.id,
          stepId
        );
      }
      await emitWorkspaceEvent(env, {
        project_id: project.id,
        kind: "onboarding.progress",
        actor: user.login,
        summary: `${user.login} ${wantCompleted ? "completed" : "unchecked"} onboarding step: ${step.title}`
      }).catch(() => {});

      return json(await buildOnboardingPayload(env, project, user, membership));
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/onboarding\/steps\/([\w-]+)$/, async ({ env, user }, slug, rawStepId) => {
      const { project, membership } = await requireManage(env, user, slug);
      await ensureOnboardingTables(env);
      const stepId = String(rawStepId || "").trim();
      await run(env, "DELETE FROM workspace_onboarding_steps WHERE id = ? AND project_id = ?", stepId, project.id);
      await run(env, "DELETE FROM workspace_onboarding_progress WHERE step_id = ? AND project_id = ?", stepId, project.id);
      return json(await buildOnboardingPayload(env, project, user, membership));
    }]
  ];
}

const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const ONBOARDING_MCP_TOOLS = [
  {
    name: "get_project_onboarding",
    description: "Get a project's native onboarding checklist, starter awdk packs, resource links, your completion status, and (for owners/leads) team onboarding progress.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug (e.g. aitherium-wesyn)" }
      },
      required: ["project"]
    },
    annotations: ro
  },
  {
    name: "upsert_project_onboarding",
    description: "Configure a project's native onboarding welcome brief, starter awdk packs, resources, and ordered checklist steps (project owner/lead only).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug" },
        welcome_md: { type: "string", description: "Welcome Markdown shown at the top of the Onboarding tab" },
        starter_packs: { type: "array", items: { type: "string" }, description: "Recommended awdk pack IDs (e.g. ['wesyn', 'aitherbench'])" },
        resources: {
          type: "array",
          items: { type: "object", properties: { label: { type: "string" }, url: { type: "string" } }, required: ["label", "url"] }
        },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              description_md: { type: "string" },
              command_hint: { type: "string" },
              pack_id: { type: "string" },
              doc_url: { type: "string" },
              required: { type: "boolean" }
            },
            required: ["title"]
          }
        }
      },
      required: ["project"]
    },
    annotations: wr
  },
  {
    name: "toggle_onboarding_step",
    description: "Mark a project onboarding checklist step completed or incomplete for the authenticated member.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug" },
        step_id: { type: "string", description: "Onboarding step ID (obs_...)" },
        completed: { type: "boolean", description: "true to mark complete, false to uncheck" },
        note: { type: "string", description: "Optional completion note or verification proof" }
      },
      required: ["project", "step_id"]
    },
    annotations: wr
  }
];

export async function handleOnboardingMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = appOrigin(env) || "https://www.openaw.org";
  if (name === "get_project_onboarding") {
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/onboarding`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "upsert_project_onboarding") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to edit onboarding.");
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/onboarding`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        welcome_md: args.welcome_md,
        starter_packs: args.starter_packs,
        resources: args.resources,
        steps: args.steps
      })
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "toggle_onboarding_step") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to update onboarding progress.");
    const slug = need(args.project, "project");
    const stepId = need(args.step_id, "step_id");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/onboarding/steps/${encodeURIComponent(stepId)}/toggle`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(args.completed !== undefined ? { completed: Boolean(args.completed) } : {}),
        ...(args.note !== undefined ? { note: String(args.note) } : {})
      })
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  return null;
}

export const ONBOARDING_OPENAPI_PATHS = {
  "/api/onboarding/task-engineering": {
    get: {
      summary: "Public Task Engineering (2027) 6-step stack onboarding checklist, zero-GPU byok-starter quickstart, 3 Mode-of-Operation packs, and MCP endpoints",
      security: []
    }
  },
  "/api/projects/{slug}/onboarding": {
    get: { summary: "Get project onboarding checklist, starter awdk packs, resource links, and member progress" },
    put: { summary: "Configure project onboarding welcome brief, starter packs, resources, and ordered checklist steps (owner/lead)" }
  },
  "/api/projects/{slug}/onboarding/steps": {
    post: { summary: "Append an onboarding step to a project (owner/lead)" }
  },
  "/api/projects/{slug}/onboarding/steps/{step_id}/toggle": {
    post: { summary: "Toggle completion of an onboarding step for the current member" }
  },
  "/api/projects/{slug}/onboarding/steps/{step_id}": {
    delete: { summary: "Delete an onboarding step (owner/lead)" }
  }
};
