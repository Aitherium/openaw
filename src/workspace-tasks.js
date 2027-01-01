// src/workspace-tasks.js — Structured Workspace Tasks, To-Do Checklists & Milestone Roadmap
// Modular D1 + REST + MCP backend for openAW workspaces (Linear/Trello/Roadmap parity).
import { emitWorkspaceEvent } from "./workspace-realtime.js";
import { formatSourcesMarkdown } from "./workspace-docs.js";
import { ensureSocialTables } from "./social/social-api.js";

const VALID_STATUSES = new Set(["backlog", "todo", "in_progress", "review", "done"]);
const VALID_LANES = new Set(["now", "next", "later"]);
const VALID_PRIORITIES = new Set(["p0", "p1", "p2", "p3"]);
const VALID_MILESTONE_STATUSES = new Set(["open", "closed"]);

const tasksTableReady = new WeakSet();
const autoGithubSyncAt = new Map();
const AUTO_SYNC_COOLDOWN_MS = 10 * 60 * 1000;

function parseMarkdownChecks(text) {
  const lines = String(text || "").split(/\r?\n/);
  const out = [];
  const seen = new Set();
  for (const raw of lines) {
    const m = /^\s*[-*+]\s+\[([ xX])\]\s+(.+?)\s*$/.exec(raw);
    if (!m) continue;
    const label = m[2].replace(/\s+/g, " ").trim().slice(0, 240);
    if (!label) continue;
    const k = label.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ label, done: m[1].toLowerCase() === "x" });
    if (out.length >= 20) break;
  }
  return out;
}

function inferStatusFromGithub(item) {
  if (String(item.state || "").toLowerCase() === "closed") return "done";
  const labels = (item.labels || []).map((l) => String(typeof l === "string" ? l : (l && l.name) || "").toLowerCase());
  if (item.pull_request || labels.some((l) => l.includes("review") || l === "pr")) return "review";
  if (labels.some((l) => l.includes("in progress") || l.includes("in-progress") || l === "wip" || l === "doing")) return "in_progress";
  if (labels.some((l) => l.includes("backlog") || l.includes("icebox") || l === "later")) return "backlog";
  if (item.assignee || (Array.isArray(item.assignees) && item.assignees.length > 0)) return "in_progress";
  return "todo";
}

function inferPriorityFromLabels(labels) {
  const ls = (labels || []).map((l) => String(l).toLowerCase());
  if (ls.some((l) => l === "p0" || l.includes("critical") || l.includes("urgent") || l.includes("sev0") || l.includes("security"))) return "p0";
  if (ls.some((l) => l === "p1" || l.includes("high") || l === "bug" || l.includes("priority"))) return "p1";
  if (ls.some((l) => l === "p3" || l.includes("low") || l.includes("nice-to-have"))) return "p3";
  return "p2";
}

function inferLaneFromLabels(labels, status) {
  const ls = (labels || []).map((l) => String(l).toLowerCase());
  if (ls.some((l) => l === "later" || l.includes("backlog") || l.includes("future"))) return "later";
  if (ls.some((l) => l === "next" || l.includes("planned"))) return "next";
  if (status === "backlog") return "later";
  return "now";
}

function decodeBase64Utf8(b64) {
  try {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return "";
  }
}

export async function ensureTasksTables(env) {
  if (!env || !env.DB || tasksTableReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_milestones (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      position INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_milestones_proj ON workspace_milestones(project_id, position, created_at)`,
    `CREATE TABLE IF NOT EXISTS workspace_tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      milestone_id TEXT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      lane TEXT NOT NULL DEFAULT 'now',
      priority TEXT NOT NULL DEFAULT 'p2',
      assignee_login TEXT,
      due_date TEXT,
      labels_json TEXT NOT NULL DEFAULT '[]',
      github_issue_url TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_tasks_proj ON workspace_tasks(project_id, status, position, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_tasks_ms ON workspace_tasks(milestone_id)`,
    `CREATE TABLE IF NOT EXISTS workspace_task_checks (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      label TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_checks_task ON workspace_task_checks(task_id, position, created_at)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  tasksTableReady.add(env.DB);
}

function cleanLogin(v) {
  if (v === null || v === void 0) return null;
  const s = String(v).trim().replace(/^@+/, "").slice(0, 64);
  return s || null;
}

function cleanDate(v) {
  if (v === null || v === void 0 || v === "") return null;
  const s = String(v).trim().slice(0, 32);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}

function cleanUrl(v) {
  if (v === null || v === void 0 || v === "") return null;
  const s = String(v).trim().slice(0, 400);
  if (!/^https?:\/\//i.test(s)) return null;
  return s;
}

function cleanLabels(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of v) {
    const s = String(raw || "").trim().slice(0, 32);
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= 10) break;
  }
  return out;
}

function parseLabels(raw) {
  try {
    const a = JSON.parse(raw || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}

function formatTask(row, checks) {
  const list = (checks || []).map((c) => ({
    id: c.id,
    task_id: c.task_id,
    label: c.label,
    done: Boolean(c.done),
    position: Number(c.position || 0),
    created_at: c.created_at,
    updated_at: c.updated_at
  }));
  const checks_done = list.filter((c) => c.done).length;
  return {
    id: row.id,
    project_id: row.project_id,
    milestone_id: row.milestone_id || null,
    title: row.title,
    description: row.description || "",
    status: row.status || "todo",
    lane: row.lane || "now",
    priority: row.priority || "p2",
    assignee_login: row.assignee_login || null,
    due_date: row.due_date || null,
    labels: parseLabels(row.labels_json),
    github_issue_url: row.github_issue_url || null,
    position: Number(row.position || 0),
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    checks: list,
    checks_done,
    checks_total: list.length
  };
}

function formatMilestone(row, tasks) {
  const mine = (tasks || []).filter((t) => t.milestone_id === row.id);
  const doneCount = mine.filter((t) => t.status === "done").length;
  return {
    id: row.id,
    project_id: row.project_id,
    title: row.title,
    description: row.description || "",
    due_date: row.due_date || null,
    status: row.status || "open",
    position: Number(row.position || 0),
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    tasks_total: mine.length,
    tasks_done: doneCount,
    progress_pct: mine.length ? Math.round((doneCount * 100) / mine.length) : 0
  };
}

function canEditWorkspaceTasks({ user, membership, project, can, isSiteAdmin, env }) {
  if (!user) return false;
  if (typeof isSiteAdmin === "function" && isSiteAdmin(user, env)) return true;
  if (can("lead", { user, membership, project, env })) return true;
  if (membership && ["owner", "lead", "contributor", "member"].includes(membership.role)) return true;
  return false;
}

export function createTaskRoutes(deps) {
  const {
    json, fail, one, all, run, newId, nowIso, readJson,
    can, isSiteAdmin, loadProject, membershipOf, audit, projectGithubToken
  } = deps;

  function repoForProject(project) {
    const direct = String((project && project.repo_full_name) || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/^\/+|\/+$/g, "");
    if (/^[\w.-]+\/[\w.-]+$/.test(direct)) return direct;
    const desc = String((project && project.description) || "");
    const m = /github\.com\/([\w.-]+\/[\w.-]+)/i.exec(desc);
    if (m && m[1]) return m[1].replace(/[.,;)]+$/, "").replace(/\.git$/i, "");
    return null;
  }

  async function syncGithubIntoTasks(env, project, actorId, { throwOnError = false } = {}) {
    const repo = repoForProject(project);
    if (!repo) {
      if (throwOnError) fail(400, "no_repo_linked", `No GitHub repository is linked to ${project.name} yet.`);
      return { ok: false, repo: null, milestones_synced: 0, tasks_synced: 0, checks_synced: 0, note: "no_repo_linked" };
    }
    await ensureTasksTables(env);
    const ghHeaders = { accept: "application/vnd.github+json", "user-agent": "openAW-TasksSync/1.0" };
    const projTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
    const bearerTok = projTok || (env && env.GITHUB_PUBLIC_READ_TOKEN) || "";
    if (bearerTok) ghHeaders.authorization = `Bearer ${bearerTok}`;

    const [msRes, issRes] = await Promise.allSettled([
      fetch(`https://api.github.com/repos/${repo}/milestones?state=all&per_page=30`, { headers: ghHeaders, signal: AbortSignal.timeout(7000) }),
      fetch(`https://api.github.com/repos/${repo}/issues?state=all&per_page=50`, { headers: ghHeaders, signal: AbortSignal.timeout(7000) })
    ]);

    let ghIssues = null;
    let sourceUsed = "github_api";

    if (issRes.status === "fulfilled" && issRes.value.ok) {
      ghIssues = await issRes.value.json().catch(() => []);
    } else {
      const code = issRes.status === "fulfilled" ? issRes.value.status : 0;
      // Shared Cloudflare Worker egress IPs frequently hit unauthenticated api.github.com 403 rate limits.
      // Automatically fail over to github.com's public JSON issues endpoint for public repositories.
      if (code === 403 || code === 429 || code === 0) {
        try {
          const webRes = await fetch(`https://github.com/${repo}/issues?q=is%3Aissue`, {
            headers: { accept: "application/json", "user-agent": "openAW-TasksSync/1.0" },
            signal: AbortSignal.timeout(7000)
          });
          if (webRes.ok) {
            const webJson = await webRes.json().catch(() => null);
            const results = webJson && webJson.payload && webJson.payload.issuesIndexContentRoute && webJson.payload.issuesIndexContentRoute.results;
            if (Array.isArray(results)) {
              sourceUsed = "github_web_json";
              ghIssues = results.map((r) => {
                const it = (r && r.issue) || r || {};
                const rawState = String(it.state || "").toUpperCase();
                const isClosed = rawState.includes("CLOSED");
                const lblEdges = (it.labels && Array.isArray(it.labels.edges) ? it.labels.edges.map((e) => e && e.node && e.node.name) : [])
                  .concat(Array.isArray(it.labels) ? it.labels.map((l) => typeof l === "string" ? l : (l && l.name)) : [])
                  .filter(Boolean);
                const asgEdges = (it.assignees && Array.isArray(it.assignees.edges) ? it.assignees.edges.map((e) => e && e.node && e.node.login) : [])
                  .filter(Boolean);
                return {
                  number: it.number,
                  title: it.title,
                  body: it.body || "",
                  state: isClosed ? "closed" : "open",
                  html_url: it.permalink || (it.number ? `https://github.com/${repo}/issues/${it.number}` : null),
                  labels: lblEdges.map((name) => ({ name })),
                  assignee: asgEdges[0] ? { login: asgEdges[0] } : null,
                  user: it.author && it.author.login ? { login: it.author.login } : null,
                  milestone: it.milestone && it.milestone.title ? { title: it.milestone.title } : null
                };
              }).filter((x) => x.number && x.title);
            }
          }
        } catch {}
      }
      if (ghIssues === null) {
        if (throwOnError) {
          fail(code === 404 ? 404 : 502, "github_sync_failed", code ? `GitHub API returned HTTP ${code} for ${repo}` : `Could not reach GitHub for ${repo}`);
        }
        return { ok: false, repo, milestones_synced: 0, tasks_synced: 0, checks_synced: 0, note: code ? `github_http_${code}` : "github_unreachable" };
      }
    }

    const now = nowIso();
    const existingMs = await all(env, "SELECT * FROM workspace_milestones WHERE project_id = ?", project.id);
    const msByTitle = new Map(existingMs.map((m) => [String(m.title || "").trim().toLowerCase(), m]));
    const msByNumber = new Map();
    let milestonesSynced = 0;

    if (msRes.status === "fulfilled" && msRes.value.ok) {
      const ghMs = await msRes.value.json().catch(() => []);
      for (const gm of Array.isArray(ghMs) ? ghMs : []) {
        const title = String(gm.title || "").trim().slice(0, 160);
        if (!title) continue;
        const key = title.toLowerCase();
        const due = gm.due_on ? cleanDate(String(gm.due_on).slice(0, 10)) : null;
        const st = String(gm.state || "").toLowerCase() === "closed" ? "closed" : "open";
        const desc = String(gm.description || "").trim().slice(0, 2000);
        let row = msByTitle.get(key);
        if (row) {
          await run(
            env,
            "UPDATE workspace_milestones SET description = ?, due_date = ?, status = ?, updated_at = ? WHERE id = ?",
            desc, due, st, now, row.id
          );
        } else {
          const mid = newId("ms");
          await run(
            env,
            `INSERT INTO workspace_milestones (id, project_id, title, description, due_date, status, position, created_by, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?)`,
            mid, project.id, title, desc, due, st, milestonesSynced, actorId || "github-sync", now, now
          );
          row = { id: mid, title };
          msByTitle.set(key, row);
        }
        if (gm.number) msByNumber.set(Number(gm.number), row.id);
        milestonesSynced++;
      }
    }

    const existingTasks = await all(env, "SELECT * FROM workspace_tasks WHERE project_id = ?", project.id);
    const taskByUrl = new Map();
    for (const et of existingTasks) {
      if (et.github_issue_url) taskByUrl.set(String(et.github_issue_url).trim().toLowerCase(), et);
    }

    let tasksSynced = 0;
    let checksSynced = 0;
    const list = Array.isArray(ghIssues) ? ghIssues : [];

    for (const gi of list) {
      const url = cleanUrl(gi.html_url);
      if (!url) continue;
      const isPr = Boolean(gi.pull_request);
      const rawTitle = String(gi.title || "").trim();
      if (!rawTitle) continue;
      const title = `${isPr ? "[PR] " : ""}#${gi.number} ${rawTitle}`.slice(0, 200);
      const desc = String(gi.body || "").trim().slice(0, 4000);
      const labels = cleanLabels((gi.labels || []).map((l) => typeof l === "string" ? l : (l && l.name)).concat(isPr ? ["pr"] : []));
      const status = inferStatusFromGithub(gi);
      const priority = inferPriorityFromLabels(labels);
      const lane = inferLaneFromLabels(labels, status);
      const assignee = cleanLogin(
        (gi.assignee && gi.assignee.login) ||
        (Array.isArray(gi.assignees) && gi.assignees[0] && gi.assignees[0].login) ||
        (gi.user && gi.user.login)
      );
      const milestoneId = (gi.milestone && gi.milestone.number && msByNumber.get(Number(gi.milestone.number))) ||
        (gi.milestone && gi.milestone.title && (msByTitle.get(String(gi.milestone.title).trim().toLowerCase()) || {}).id) ||
        null;

      let taskId;
      const prev = taskByUrl.get(url.toLowerCase());
      if (prev) {
        taskId = prev.id;
        await run(
          env,
          `UPDATE workspace_tasks
             SET title = ?, description = ?, status = ?, lane = ?, priority = ?, assignee_login = ?, milestone_id = ?, labels_json = ?, updated_at = ?
           WHERE id = ?`,
          title, desc, status, lane, priority, assignee, milestoneId, JSON.stringify(labels), now, taskId
        );
      } else {
        taskId = newId("tsk");
        await run(
          env,
          `INSERT INTO workspace_tasks (
             id, project_id, milestone_id, title, description, status, lane, priority,
             assignee_login, due_date, labels_json, github_issue_url, position, created_by, created_at, updated_at
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          taskId, project.id, milestoneId, title, desc, status, lane, priority,
          assignee, null, JSON.stringify(labels), url, tasksSynced, actorId || "github-sync", now, now
        );
        taskByUrl.set(url.toLowerCase(), { id: taskId, github_issue_url: url });
      }
      tasksSynced++;

      const mdChecks = parseMarkdownChecks(gi.body);
      if (mdChecks.length) {
        const curChecks = await all(env, "SELECT * FROM workspace_task_checks WHERE task_id = ?", taskId);
        const byLbl = new Map(curChecks.map((c) => [String(c.label || "").trim().toLowerCase(), c]));
        let cPos = curChecks.length;
        for (const ck of mdChecks) {
          const hit = byLbl.get(ck.label.toLowerCase());
          if (hit) {
            if (Boolean(hit.done) !== ck.done) {
              await run(env, "UPDATE workspace_task_checks SET done = ?, updated_at = ? WHERE id = ?", ck.done ? 1 : 0, now, hit.id);
              checksSynced++;
            }
          } else {
            await run(
              env,
              `INSERT INTO workspace_task_checks (id, task_id, project_id, label, done, position, created_at, updated_at)
               VALUES (?,?,?,?,?,?,?,?)`,
              newId("chk"), taskId, project.id, ck.label, ck.done ? 1 : 0, cPos++, now, now
            );
            checksSynced++;
          }
        }
      }
    }

    // If the repo has 0 GitHub issues yet (e.g. brand-new carve-out repo), check ROADMAP.md / TODO.md checklists.
    if (list.length === 0) {
      for (const fname of ["ROADMAP.md", "TODO.md"]) {
        try {
          const cf = await fetch(`https://api.github.com/repos/${repo}/contents/${fname}`, { headers: ghHeaders, signal: AbortSignal.timeout(4000) });
          if (!cf.ok) continue;
          const cj = await cf.json().catch(() => null);
          if (!cj || !cj.content) continue;
          const text = decodeBase64Utf8(cj.content);
          const items = parseMarkdownChecks(text);
          if (!items.length) continue;
          const baseUrl = cleanUrl(cj.html_url) || `https://github.com/${repo}/blob/main/${fname}`;
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            const itemUrl = `${baseUrl}#L${i + 1}`;
            const status = it.done ? "done" : "todo";
            const prev = taskByUrl.get(itemUrl.toLowerCase());
            if (prev) {
              await run(env, "UPDATE workspace_tasks SET title = ?, status = ?, updated_at = ? WHERE id = ?", it.label.slice(0, 200), status, now, prev.id);
            } else {
              const tid = newId("tsk");
              await run(
                env,
                `INSERT INTO workspace_tasks (
                   id, project_id, milestone_id, title, description, status, lane, priority,
                   assignee_login, due_date, labels_json, github_issue_url, position, created_by, created_at, updated_at
                 ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                tid, project.id, null, it.label.slice(0, 200), `Synced from ${fname} in github.com/${repo}`, status, "now", "p2",
                null, null, JSON.stringify(["roadmap", fname.toLowerCase()]), itemUrl, tasksSynced, actorId || "github-sync", now, now
              );
              taskByUrl.set(itemUrl.toLowerCase(), { id: tid });
            }
            tasksSynced++;
          }
          break;
        } catch {}
      }
    }

    autoGithubSyncAt.set(project.id, Date.now());
    return {
      ok: true,
      repo,
      source: sourceUsed,
      milestones_synced: milestonesSynced,
      tasks_synced: tasksSynced,
      checks_synced: checksSynced,
      note: tasksSynced === 0 ? `Synced with github.com/${repo} (0 issues/PRs or roadmap checklists found yet)` : null
    };
  }

  async function requireRead(env, user, slug) {
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
    return { project, membership };
  }

  async function requireEdit(env, user, slug) {
    if (!user) fail(401, "auth_required", "Sign in to edit workspace tasks");
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user.id);
    if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
    if (!canEditWorkspaceTasks({ user, membership, project, can, isSiteAdmin, env })) {
      fail(403, "forbidden", "Join this workspace to manage tasks and roadmap items");
    }
    return { project, membership };
  }

  async function buildTasksPayload(env, project, membership, user, url) {
    const statusFilter = String((url && url.searchParams.get("status")) || "").trim().toLowerCase();
    const laneFilter = String((url && url.searchParams.get("lane")) || "").trim().toLowerCase();
    const assigneeFilter = cleanLogin(url && url.searchParams.get("assignee"));
    const milestoneFilter = String((url && url.searchParams.get("milestone_id")) || "").trim();
    const qFilter = String((url && url.searchParams.get("q")) || "").trim().toLowerCase();

    const rawTasks = await all(
      env,
      "SELECT * FROM workspace_tasks WHERE project_id = ? ORDER BY position ASC, created_at DESC",
      project.id
    );
    const rawChecks = await all(
      env,
      "SELECT * FROM workspace_task_checks WHERE project_id = ? ORDER BY position ASC, created_at ASC",
      project.id
    );
    const rawMilestones = await all(
      env,
      "SELECT * FROM workspace_milestones WHERE project_id = ? ORDER BY position ASC, created_at ASC",
      project.id
    );

    const checksByTask = new Map();
    for (const c of rawChecks) {
      if (!checksByTask.has(c.task_id)) checksByTask.set(c.task_id, []);
      checksByTask.get(c.task_id).push(c);
    }

    const allFormatted = rawTasks.map((r) => formatTask(r, checksByTask.get(r.id) || []));
    const filtered = allFormatted.filter((t) => {
      if (statusFilter && VALID_STATUSES.has(statusFilter) && t.status !== statusFilter) return false;
      if (laneFilter && VALID_LANES.has(laneFilter) && t.lane !== laneFilter) return false;
      if (assigneeFilter && String(t.assignee_login || "").toLowerCase() !== assigneeFilter.toLowerCase()) return false;
      if (milestoneFilter && String(t.milestone_id || "") !== milestoneFilter) return false;
      if (qFilter) {
        const hay = `${t.title} ${t.description} ${(t.labels || []).join(" ")} ${t.assignee_login || ""}`.toLowerCase();
        if (!hay.includes(qFilter)) return false;
      }
      return true;
    });

    const summary = {
      total: allFormatted.length,
      backlog: 0,
      todo: 0,
      in_progress: 0,
      review: 0,
      done: 0,
      checks_done: 0,
      checks_total: 0
    };
    for (const t of allFormatted) {
      if (summary[t.status] !== void 0) summary[t.status]++;
      summary.checks_done += t.checks_done;
      summary.checks_total += t.checks_total;
    }

    const milestones = rawMilestones.map((m) => formatMilestone(m, allFormatted));
    return {
      project: project.slug,
      repo: repoForProject(project),
      tasks: filtered,
      milestones,
      summary,
      can_edit: canEditWorkspaceTasks({ user, membership, project, can, isSiteAdmin, env })
    };
  }

  async function notifyTaskAssignee(env, { project, actor, taskId, taskTitle, assigneeLogin, dueDate }) {
    const cleanTarget = cleanLogin(assigneeLogin);
    if (!cleanTarget || !env || !env.DB || !project || !actor) return null;
    try {
      const target = await one(
        env,
        "SELECT id, login FROM users WHERE LOWER(login) = LOWER(?) AND banned_at IS NULL LIMIT 1",
        cleanTarget
      );
      if (!target || String(target.id) === String(actor.id)) return null;
      if (project.visibility === "private" || project.group_kind === "family") {
        const mem = await membershipOf(env, project.id, target.id);
        if (!mem || mem.banned_at) return null;
      }
      await ensureSocialTables(env);
      const actorLogin = String(actor.login || actor.id || "member").slice(0, 64);
      const routePrefix = project.group_kind === "family" ? "/h/" : "/s/";
      const targetUrl = `${routePrefix}${encodeURIComponent(project.slug)}#tasks`;
      const title = `@${actorLogin} assigned you a task in ${project.name}`.slice(0, 160);
      const bodyText = `${String(taskTitle || "New task").trim()}${dueDate ? ` (due ${dueDate})` : ""}`.slice(0, 300);
      await run(
        env,
        `INSERT INTO notifications (id, user_id, kind, actor_login, title, body, target_url, created_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        newId("ntf"),
        target.id,
        "task_assigned",
        actorLogin,
        title,
        bodyText,
        targetUrl.slice(0, 300),
        nowIso()
      );
      return target.login;
    } catch {
      return null;
    }
  }

  return [
    ["GET", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks$/, async ({ env, url, user }, slug) => {
      const { project, membership } = await requireRead(env, user, slug);
      await ensureTasksTables(env);

      // Auto-hydrate public workspaces linked to a GitHub repo on first load if empty.
      const repo = repoForProject(project);
      let syncNote = null;
      if (repo && project.visibility === "public") {
        const lastAt = autoGithubSyncAt.get(project.id) || 0;
        const wantForce = url.searchParams.get("sync") === "github";
        if (wantForce || (Date.now() - lastAt) > AUTO_SYNC_COOLDOWN_MS) {
          const existing = await one(env, "SELECT COUNT(*) AS n FROM workspace_tasks WHERE project_id = ?", project.id);
          if (wantForce || !existing || Number(existing.n || 0) === 0) {
            const sr = await syncGithubIntoTasks(env, project, (user && user.id) || "github-sync", { throwOnError: false }).catch((err) => ({ ok: false, note: String((err && err.message) || "sync_error") }));
            if (sr && sr.note) syncNote = sr.note;
          } else {
            autoGithubSyncAt.set(project.id, Date.now());
          }
        }
      }

      const payload = await buildTasksPayload(env, project, membership, user, url);
      if (syncNote) payload.sync_note = syncNote;
      return json(payload);
    }],

    ["POST", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks\/sync-github$/, async ({ env, url, user }, slug) => {
      if (!user) fail(401, "auth_required", "Sign in to sync GitHub issues and milestones");
      const { project, membership } = await requireRead(env, user, slug);
      if (project.visibility !== "public" && !canEditWorkspaceTasks({ user, membership, project, can, isSiteAdmin, env })) {
        fail(403, "forbidden", "Join this workspace to sync GitHub tasks");
      }
      const syncResult = await syncGithubIntoTasks(env, project, user.id, { throwOnError: true });
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "task.sync_github",
        targetId: syncResult.repo,
        detail: `${syncResult.tasks_synced} tasks, ${syncResult.milestones_synced} milestones`
      });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "tasks",
        eventType: "tasks.synced",
        entityKind: "task",
        entityId: syncResult.repo || project.slug,
        actor: user,
        payload: { repo: syncResult.repo, tasks_synced: syncResult.tasks_synced, milestones_synced: syncResult.milestones_synced }
      });
      const payload = await buildTasksPayload(env, project, membership, user, url);
      return json({ ...syncResult, ...payload });
    }],

    ["POST", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks$/, async ({ req, env, user }, slug) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const body = await readJson(req);
      const title = String(body.title || "").trim().slice(0, 200);
      if (!title) fail(400, "invalid", "Task title is required");

      const rawDesc = String(body.description ?? body.body ?? body.markdown ?? "").trim();
      const formattedSources = formatSourcesMarkdown(body.sources ?? body.citations, rawDesc);
      const description = formattedSources.markdown.trim().slice(0, 8000);
      const status = VALID_STATUSES.has(String(body.status || "").toLowerCase())
        ? String(body.status).toLowerCase()
        : "todo";
      const lane = VALID_LANES.has(String(body.lane || "").toLowerCase())
        ? String(body.lane).toLowerCase()
        : "now";
      const priority = VALID_PRIORITIES.has(String(body.priority || "").toLowerCase())
        ? String(body.priority).toLowerCase()
        : "p2";
      const assignee_login = cleanLogin(body.assignee_login !== void 0 ? body.assignee_login : body.assignee);
      const due_date = cleanDate(body.due_date);
      const labels = cleanLabels(body.labels);
      const github_issue_url = cleanUrl(body.github_issue_url);
      let milestone_id = body.milestone_id ? String(body.milestone_id).trim() : null;
      if (milestone_id) {
        const ms = await one(env, "SELECT id FROM workspace_milestones WHERE id = ? AND project_id = ?", milestone_id, project.id);
        if (!ms) fail(400, "invalid_milestone", "Milestone not found in this project");
      }

      const maxPos = await one(env, "SELECT COALESCE(MAX(position), -1) AS m FROM workspace_tasks WHERE project_id = ? AND status = ?", project.id, status);
      const position = Number.isFinite(Number(body.position)) ? Number(body.position) : Number((maxPos && maxPos.m) ?? -1) + 1;
      const now = nowIso();
      const id = newId("tsk");
      await run(
        env,
        `INSERT INTO workspace_tasks
         (id, project_id, milestone_id, title, description, status, lane, priority, assignee_login, due_date, labels_json, github_issue_url, position, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, project.id, milestone_id, title, description, status, lane, priority,
        assignee_login, due_date, JSON.stringify(labels), github_issue_url, position,
        user.login || user.id, now, now
      );

      const checks = [];
      if (Array.isArray(body.checks)) {
        let idx = 0;
        for (const raw of body.checks.slice(0, 30)) {
          const label = typeof raw === "string" ? raw.trim().slice(0, 200) : String((raw && raw.label) || "").trim().slice(0, 200);
          if (!label) continue;
          const done = typeof raw === "object" && raw && raw.done ? 1 : 0;
          const cid = newId("chk");
          await run(
            env,
            `INSERT INTO workspace_task_checks (id, task_id, project_id, label, done, position, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            cid, id, project.id, label, done, idx++, now, now
          );
          checks.push({ id: cid, task_id: id, label, done: Boolean(done), position: idx - 1, created_at: now, updated_at: now });
        }
      }

      const row = await one(env, "SELECT * FROM workspace_tasks WHERE id = ?", id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "task.create", targetId: id });
      const formatted = formatTask(row, checks);
      const notifiedAssignee = assignee_login
        ? await notifyTaskAssignee(env, {
            project,
            actor: user,
            taskId: id,
            taskTitle: formatted.title,
            assigneeLogin: assignee_login,
            dueDate: formatted.due_date
          })
        : null;
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "tasks",
        eventType: "task.created",
        entityKind: "task",
        entityId: id,
        actor: user,
        payload: { task_id: id, title: formatted.title, status: formatted.status, lane: formatted.lane, priority: formatted.priority, assignee_login: formatted.assignee_login }
      });
      return json({
        ok: true,
        task: formatted,
        sources_saved: formattedSources.sources_saved,
        notified_assignee: notifiedAssignee
      }, 201);
    }],

    ["PATCH", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks\/([\w-]+)$/, async ({ req, env, user }, slug, taskId) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const existing = await one(env, "SELECT * FROM workspace_tasks WHERE id = ? AND project_id = ?", taskId, project.id);
      if (!existing) fail(404, "not_found", "Task not found");

      const body = await readJson(req);
      const sets = [];
      const vals = [];
      let nextAssigneeForNotify = null;

      if (body.title !== void 0) {
        const title = String(body.title || "").trim().slice(0, 200);
        if (!title) fail(400, "invalid", "Task title cannot be empty");
        sets.push("title = ?");
        vals.push(title);
      }
      if (body.description !== void 0 || body.body !== void 0 || body.markdown !== void 0) {
        const rawDesc = String(body.description ?? body.body ?? body.markdown ?? "").trim();
        const fmt = formatSourcesMarkdown(body.sources ?? body.citations, rawDesc);
        sets.push("description = ?");
        vals.push(fmt.markdown.trim().slice(0, 8000));
      }
      if (body.status !== void 0) {
        const st = String(body.status || "").toLowerCase();
        if (!VALID_STATUSES.has(st)) fail(400, "invalid", "Invalid status");
        sets.push("status = ?");
        vals.push(st);
      }
      if (body.lane !== void 0) {
        const ln = String(body.lane || "").toLowerCase();
        if (!VALID_LANES.has(ln)) fail(400, "invalid", "Invalid roadmap lane");
        sets.push("lane = ?");
        vals.push(ln);
      }
      if (body.priority !== void 0) {
        const pr = String(body.priority || "").toLowerCase();
        if (!VALID_PRIORITIES.has(pr)) fail(400, "invalid", "Invalid priority");
        sets.push("priority = ?");
        vals.push(pr);
      }
      if (body.assignee_login !== void 0 || body.assignee !== void 0) {
        const nextAsg = cleanLogin(body.assignee_login !== void 0 ? body.assignee_login : body.assignee);
        sets.push("assignee_login = ?");
        vals.push(nextAsg);
        const prevAsg = String(existing.assignee_login || "").trim().toLowerCase();
        if (nextAsg && nextAsg.toLowerCase() !== prevAsg) {
          nextAssigneeForNotify = nextAsg;
        }
      }
      if (body.due_date !== void 0) {
        sets.push("due_date = ?");
        vals.push(cleanDate(body.due_date));
      }
      if (body.labels !== void 0) {
        sets.push("labels_json = ?");
        vals.push(JSON.stringify(cleanLabels(body.labels)));
      }
      if (body.github_issue_url !== void 0) {
        sets.push("github_issue_url = ?");
        vals.push(cleanUrl(body.github_issue_url));
      }
      if (body.milestone_id !== void 0) {
        const mid = body.milestone_id ? String(body.milestone_id).trim() : null;
        if (mid) {
          const ms = await one(env, "SELECT id FROM workspace_milestones WHERE id = ? AND project_id = ?", mid, project.id);
          if (!ms) fail(400, "invalid_milestone", "Milestone not found in this project");
        }
        sets.push("milestone_id = ?");
        vals.push(mid);
      }
      if (body.position !== void 0 && Number.isFinite(Number(body.position))) {
        sets.push("position = ?");
        vals.push(Number(body.position));
      }

      if (sets.length) {
        sets.push("updated_at = ?");
        vals.push(nowIso(), taskId, project.id);
        await run(env, `UPDATE workspace_tasks SET ${sets.join(", ")} WHERE id = ? AND project_id = ?`, ...vals);
        await audit(env, { projectId: project.id, actorId: user.id, action: "task.update", targetId: taskId });
      }

      const row = await one(env, "SELECT * FROM workspace_tasks WHERE id = ?", taskId);
      const checks = await all(env, "SELECT * FROM workspace_task_checks WHERE task_id = ? ORDER BY position ASC, created_at ASC", taskId);
      const formatted = formatTask(row, checks);
      const notifiedAssignee = nextAssigneeForNotify
        ? await notifyTaskAssignee(env, {
            project,
            actor: user,
            taskId,
            taskTitle: formatted.title,
            assigneeLogin: nextAssigneeForNotify,
            dueDate: formatted.due_date
          })
        : null;
      if (sets.length) {
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: "tasks",
          eventType: "task.updated",
          entityKind: "task",
          entityId: taskId,
          actor: user,
          payload: { task_id: taskId, title: formatted.title, status: formatted.status, lane: formatted.lane, priority: formatted.priority, assignee_login: formatted.assignee_login }
        });
      }
      return json({ ok: true, task: formatted, notified_assignee: notifiedAssignee });
    }],

    ["DELETE", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks\/([\w-]+)$/, async ({ env, user }, slug, taskId) => {
      const { project, membership } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const existing = await one(env, "SELECT * FROM workspace_tasks WHERE id = ? AND project_id = ?", taskId, project.id);
      if (!existing) fail(404, "not_found", "Task not found");
      const isCreator = existing.created_by === (user.login || user.id) || existing.created_by === user.id;
      if (!isCreator && !can("lead", { user, membership, project, env })) {
        fail(403, "forbidden", "Only the task creator or a workspace lead can delete tasks");
      }
      await run(env, "DELETE FROM workspace_task_checks WHERE task_id = ? AND project_id = ?", taskId, project.id);
      await run(env, "DELETE FROM workspace_tasks WHERE id = ? AND project_id = ?", taskId, project.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "task.delete", targetId: taskId });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "tasks",
        eventType: "task.deleted",
        entityKind: "task",
        entityId: taskId,
        actor: user,
        payload: { task_id: taskId, title: existing.title }
      });
      return json({ ok: true, deleted: taskId });
    }],

    ["POST", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks\/([\w-]+)\/checks$/, async ({ req, env, user }, slug, taskId) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const existing = await one(env, "SELECT id FROM workspace_tasks WHERE id = ? AND project_id = ?", taskId, project.id);
      if (!existing) fail(404, "not_found", "Task not found");
      const body = await readJson(req);
      const label = String(body.label || "").trim().slice(0, 200);
      if (!label) fail(400, "invalid", "Checklist item label is required");
      const maxPos = await one(env, "SELECT COALESCE(MAX(position), -1) AS m FROM workspace_task_checks WHERE task_id = ?", taskId);
      const pos = Number((maxPos && maxPos.m) ?? -1) + 1;
      const now = nowIso();
      const cid = newId("chk");
      const done = body.done ? 1 : 0;
      await run(
        env,
        `INSERT INTO workspace_task_checks (id, task_id, project_id, label, done, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        cid, taskId, project.id, label, done, pos, now, now
      );
      await run(env, "UPDATE workspace_tasks SET updated_at = ? WHERE id = ?", now, taskId);
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "tasks",
        eventType: "todo.created",
        entityKind: "todo",
        entityId: cid,
        actor: user,
        payload: { task_id: taskId, check_id: cid, label, done: Boolean(done) }
      });
      return json({ ok: true, check: { id: cid, task_id: taskId, label, done: Boolean(done), position: pos, created_at: now, updated_at: now } }, 201);
    }],

    ["PATCH", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks\/([\w-]+)\/checks\/([\w-]+)$/, async ({ req, env, user }, slug, taskId, checkId) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const existing = await one(
        env,
        "SELECT * FROM workspace_task_checks WHERE id = ? AND task_id = ? AND project_id = ?",
        checkId, taskId, project.id
      );
      if (!existing) fail(404, "not_found", "Checklist item not found");
      const body = await readJson(req);
      const sets = [];
      const vals = [];
      if (body.done !== void 0) {
        sets.push("done = ?");
        vals.push(body.done ? 1 : 0);
      }
      if (body.label !== void 0) {
        const lbl = String(body.label || "").trim().slice(0, 200);
        if (!lbl) fail(400, "invalid", "Label cannot be empty");
        sets.push("label = ?");
        vals.push(lbl);
      }
      const now = nowIso();
      if (sets.length) {
        sets.push("updated_at = ?");
        vals.push(now, checkId, taskId, project.id);
        await run(env, `UPDATE workspace_task_checks SET ${sets.join(", ")} WHERE id = ? AND task_id = ? AND project_id = ?`, ...vals);
        await run(env, "UPDATE workspace_tasks SET updated_at = ? WHERE id = ?", now, taskId);
      }
      const row = await one(env, "SELECT * FROM workspace_task_checks WHERE id = ?", checkId);
      if (sets.length) {
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: "tasks",
          eventType: "todo.updated",
          entityKind: "todo",
          entityId: checkId,
          actor: user,
          payload: { task_id: taskId, check_id: checkId, label: row.label, done: Boolean(row.done) }
        });
      }
      return json({
        ok: true,
        check: {
          id: row.id, task_id: row.task_id, label: row.label, done: Boolean(row.done),
          position: Number(row.position || 0), created_at: row.created_at, updated_at: row.updated_at
        }
      });
    }],

    ["DELETE", /^\/api\/(?:projects|workspaces)\/([\w-]+)\/tasks\/([\w-]+)\/checks\/([\w-]+)$/, async ({ env, user }, slug, taskId, checkId) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const existing = await one(
        env,
        "SELECT id FROM workspace_task_checks WHERE id = ? AND task_id = ? AND project_id = ?",
        checkId, taskId, project.id
      );
      if (!existing) fail(404, "not_found", "Checklist item not found");
      await run(env, "DELETE FROM workspace_task_checks WHERE id = ? AND task_id = ? AND project_id = ?", checkId, taskId, project.id);
      await run(env, "UPDATE workspace_tasks SET updated_at = ? WHERE id = ?", nowIso(), taskId);
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "tasks",
        eventType: "todo.deleted",
        entityKind: "todo",
        entityId: checkId,
        actor: user,
        payload: { task_id: taskId, check_id: checkId }
      });
      return json({ ok: true, deleted: checkId });
    }],

    ["GET", /^\/api\/projects\/([\w-]+)\/milestones$/, async ({ env, user }, slug) => {
      const { project } = await requireRead(env, user, slug);
      await ensureTasksTables(env);
      const rawMilestones = await all(env, "SELECT * FROM workspace_milestones WHERE project_id = ? ORDER BY position ASC, created_at ASC", project.id);
      const rawTasks = await all(env, "SELECT id, milestone_id, status FROM workspace_tasks WHERE project_id = ?", project.id);
      return json({ milestones: rawMilestones.map((m) => formatMilestone(m, rawTasks)) });
    }],

    ["POST", /^\/api\/projects\/([\w-]+)\/milestones$/, async ({ req, env, user }, slug) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const body = await readJson(req);
      const title = String(body.title || "").trim().slice(0, 160);
      if (!title) fail(400, "invalid", "Milestone title is required");
      const description = String(body.description || "").trim().slice(0, 2000);
      const due_date = cleanDate(body.due_date);
      const status = VALID_MILESTONE_STATUSES.has(String(body.status || "").toLowerCase()) ? String(body.status).toLowerCase() : "open";
      const maxPos = await one(env, "SELECT COALESCE(MAX(position), -1) AS m FROM workspace_milestones WHERE project_id = ?", project.id);
      const pos = Number((maxPos && maxPos.m) ?? -1) + 1;
      const now = nowIso();
      const mid = newId("mls");
      await run(
        env,
        `INSERT INTO workspace_milestones (id, project_id, title, description, due_date, status, position, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        mid, project.id, title, description, due_date, status, pos, user.login || user.id, now, now
      );
      const row = await one(env, "SELECT * FROM workspace_milestones WHERE id = ?", mid);
      await audit(env, { projectId: project.id, actorId: user.id, action: "milestone.create", targetId: mid });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "tasks",
        eventType: "milestone.created",
        entityKind: "milestone",
        entityId: mid,
        actor: user,
        payload: { milestone_id: mid, title: row.title, status: row.status }
      });
      return json({ ok: true, milestone: formatMilestone(row, []) }, 201);
    }],

    ["PATCH", /^\/api\/projects\/([\w-]+)\/milestones\/([\w-]+)$/, async ({ req, env, user }, slug, mid) => {
      const { project } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const existing = await one(env, "SELECT * FROM workspace_milestones WHERE id = ? AND project_id = ?", mid, project.id);
      if (!existing) fail(404, "not_found", "Milestone not found");
      const body = await readJson(req);
      const sets = [];
      const vals = [];
      if (body.title !== void 0) {
        const title = String(body.title || "").trim().slice(0, 160);
        if (!title) fail(400, "invalid", "Milestone title cannot be empty");
        sets.push("title = ?");
        vals.push(title);
      }
      if (body.description !== void 0) {
        sets.push("description = ?");
        vals.push(String(body.description || "").trim().slice(0, 2000));
      }
      if (body.due_date !== void 0) {
        sets.push("due_date = ?");
        vals.push(cleanDate(body.due_date));
      }
      if (body.status !== void 0) {
        const st = String(body.status || "").toLowerCase();
        if (!VALID_MILESTONE_STATUSES.has(st)) fail(400, "invalid", "Invalid milestone status");
        sets.push("status = ?");
        vals.push(st);
      }
      if (sets.length) {
        sets.push("updated_at = ?");
        vals.push(nowIso(), mid, project.id);
        await run(env, `UPDATE workspace_milestones SET ${sets.join(", ")} WHERE id = ? AND project_id = ?`, ...vals);
      }
      const row = await one(env, "SELECT * FROM workspace_milestones WHERE id = ?", mid);
      const tasks = await all(env, "SELECT id, milestone_id, status FROM workspace_tasks WHERE project_id = ? AND milestone_id = ?", project.id, mid);
      if (sets.length) {
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: "tasks",
          eventType: "milestone.updated",
          entityKind: "milestone",
          entityId: mid,
          actor: user,
          payload: { milestone_id: mid, title: row.title, status: row.status }
        });
      }
      return json({ ok: true, milestone: formatMilestone(row, tasks) });
    }],

    ["DELETE", /^\/api\/projects\/([\w-]+)\/milestones\/([\w-]+)$/, async ({ env, user }, slug, mid) => {
      const { project, membership } = await requireEdit(env, user, slug);
      await ensureTasksTables(env);
      const existing = await one(env, "SELECT * FROM workspace_milestones WHERE id = ? AND project_id = ?", mid, project.id);
      if (!existing) fail(404, "not_found", "Milestone not found");
      const isCreator = existing.created_by === (user.login || user.id) || existing.created_by === user.id;
      if (!isCreator && !can("lead", { user, membership, project, env })) {
        fail(403, "forbidden", "Only the milestone creator or a workspace lead can delete milestones");
      }
      await run(env, "UPDATE workspace_tasks SET milestone_id = NULL WHERE milestone_id = ? AND project_id = ?", mid, project.id);
      await run(env, "DELETE FROM workspace_milestones WHERE id = ? AND project_id = ?", mid, project.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "milestone.delete", targetId: mid });
      await emitWorkspaceEvent(env, {
        projectId: project.id,
        projectSlug: project.slug,
        channel: "tasks",
        eventType: "milestone.deleted",
        entityKind: "milestone",
        entityId: mid,
        actor: user,
        payload: { milestone_id: mid, title: existing.title }
      });
      return json({ ok: true, deleted: mid });
    }]
  ];
}

const ro = { readOnlyHint: true, openWorldHint: false };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const TASK_MCP_TOOLS = [
  {
    name: "list_tasks",
    title: "List workspace tasks, to-dos & milestones",
    description: "List structured tasks, sub-todo checklists, and roadmap milestones for an openAW project.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug, e.g. aither-awzeal-core" },
        status: { type: "string", enum: ["backlog", "todo", "in_progress", "review", "done"] },
        lane: { type: "string", enum: ["now", "next", "later"] },
        assignee: { type: "string", description: "Filter by @login assignee" },
        milestone_id: { type: "string" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "create_task",
    title: "Create workspace task or to-do",
    description: "Create a structured task/to-do on a project's Kanban board and roadmap with optional checklist items. Requires write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        title: { type: "string", minLength: 1, maxLength: 200 },
        description: { type: "string", maxLength: 8000 },
        status: { type: "string", enum: ["backlog", "todo", "in_progress", "review", "done"], default: "todo" },
        lane: { type: "string", enum: ["now", "next", "later"], default: "now" },
        priority: { type: "string", enum: ["p0", "p1", "p2", "p3"], default: "p2" },
        assignee_login: { type: "string" },
        due_date: { type: "string", description: "YYYY-MM-DD" },
        milestone_id: { type: "string" },
        labels: { type: "array", items: { type: "string" } },
        github_issue_url: { type: "string" },
        checks: { type: "array", items: { type: "string" }, description: "Initial sub-todo checklist items" }
      },
      required: ["project", "title"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "update_task",
    title: "Update workspace task status, lane, or fields",
    description: "Move a task across Kanban statuses (backlog/todo/in_progress/review/done), roadmap lanes, priority, assignee, or milestone. Requires write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        task_id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        status: { type: "string", enum: ["backlog", "todo", "in_progress", "review", "done"] },
        lane: { type: "string", enum: ["now", "next", "later"] },
        priority: { type: "string", enum: ["p0", "p1", "p2", "p3"] },
        assignee_login: { type: "string" },
        due_date: { type: "string" },
        milestone_id: { type: "string" },
        labels: { type: "array", items: { type: "string" } }
      },
      required: ["project", "task_id"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "toggle_task_check",
    title: "Add or toggle a sub-todo checklist item",
    description: "Toggle a checklist item done/undone (pass check_id + done) or add a new sub-todo item (pass label) on a task. Requires write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        task_id: { type: "string" },
        check_id: { type: "string", description: "Existing check ID to toggle/rename; omit to create a new check" },
        label: { type: "string" },
        done: { type: "boolean" }
      },
      required: ["project", "task_id"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "create_milestone",
    title: "Create roadmap milestone",
    description: "Create a roadmap milestone on an openAW project to group tasks and track % completion. Requires write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        title: { type: "string", minLength: 1, maxLength: 160 },
        description: { type: "string", maxLength: 2000 },
        due_date: { type: "string", description: "YYYY-MM-DD" }
      },
      required: ["project", "title"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "sync_tasks_github",
    title: "Sync GitHub Issues, PRs & Milestones into workspace tasks",
    description: "Pull GitHub Issues, PRs, Milestones, and Markdown - [ ] checklists from the project's linked GitHub repository into openAW Tasks & Roadmap. Requires write scope.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project slug, e.g. aither-awzeal-core or zeroauthy" }
      },
      required: ["project"],
      additionalProperties: false
    },
    annotations: wr
  }
];

export async function handleTaskMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  const base = appOrigin(env) || "https://www.openaw.org";
  if (name === "list_tasks") {
    const slug = need(args.project, "project");
    const qs = new URLSearchParams();
    for (const k of ["status", "lane", "assignee", "milestone_id"]) {
      if (typeof args[k] === "string" && args[k].trim()) qs.set(k, args[k].trim());
    }
    const qStr = qs.toString();
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/tasks${qStr ? `?${qStr}` : ""}`, { method: "GET" });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "create_task") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to create tasks.");
    const slug = need(args.project, "project");
    const payload = { ...args };
    delete payload.project;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "update_task") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to update tasks.");
    const slug = need(args.project, "project");
    const taskId = need(args.task_id, "task_id");
    const payload = { ...args };
    delete payload.project;
    delete payload.task_id;
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "toggle_task_check") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to edit checklists.");
    const slug = need(args.project, "project");
    const taskId = need(args.task_id, "task_id");
    if (args.check_id) {
      const payload = {};
      if (args.done !== void 0) payload.done = Boolean(args.done);
      if (typeof args.label === "string") payload.label = args.label;
      const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/tasks/${encodeURIComponent(taskId)}/checks/${encodeURIComponent(args.check_id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      const res = await handleApi(req, env, ctx, new URL(req.url), user);
      return await res.json();
    }
    const label = need(args.label, "label");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/tasks/${encodeURIComponent(taskId)}/checks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label, done: Boolean(args.done) })
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "create_milestone") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to create milestones.");
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/milestones`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: need(args.title, "title"),
        description: args.description || "",
        due_date: args.due_date || null
      })
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  if (name === "sync_tasks_github") {
    if (!(user.scopes || []).includes("write")) throw new ToolError("This token is read-only. Create a token with the write scope to sync GitHub tasks.");
    const slug = need(args.project, "project");
    const req = new Request(`${base}/api/projects/${encodeURIComponent(slug)}/tasks/sync-github`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), user);
    return await res.json();
  }
  return null;
}

export const TASK_OPENAPI_PATHS = {
  "/api/projects/{slug}/tasks": {
    get: { summary: "List structured workspace tasks, sub-todo checklists, milestones, and status counts (auto-syncs linked public GitHub repo when empty)" },
    post: { summary: "Create a structured workspace task/to-do with priority, roadmap lane, milestone, assignee, and checklist items" }
  },
  "/api/projects/{slug}/tasks/sync-github": {
    post: { summary: "Sync GitHub Issues, PRs, Milestones, and Markdown checklists from the project's linked GitHub repo into Tasks & Roadmap" }
  },
  "/api/projects/{slug}/tasks/{id}": {
    patch: { summary: "Update a workspace task status, lane, priority, assignee, milestone, or metadata" },
    delete: { summary: "Delete a workspace task and its checklist items (creator or lead)" }
  },
  "/api/projects/{slug}/tasks/{id}/checks": {
    post: { summary: "Add a sub-todo checklist item to a task" }
  },
  "/api/projects/{slug}/tasks/{id}/checks/{cid}": {
    patch: { summary: "Toggle or rename a sub-todo checklist item" },
    delete: { summary: "Delete a sub-todo checklist item" }
  },
  "/api/projects/{slug}/milestones": {
    get: { summary: "List project roadmap milestones with completion progress" },
    post: { summary: "Create a project roadmap milestone" }
  },
  "/api/projects/{slug}/milestones/{mid}": {
    patch: { summary: "Update a roadmap milestone" },
    delete: { summary: "Delete a roadmap milestone (unassigns linked tasks)" }
  }
};
