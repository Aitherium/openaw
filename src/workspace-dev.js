// src/workspace-dev.js — openAW Space GitHub Repo Import/Create, Scoped Dev Workspaces
// (tunnel.aitherium.com + Genesis /v1/dev-workspace), and PR-Triggered Preview Containers
// (awrun *.a30.run + AitherComet + AitherFlow).
//
// Security invariants:
//   - Private-Space isolation: non-members receive 404 on every /dev/* and /github/* route.
//   - Role tiers: members read; contributors+ provision dev workspaces & trigger previews;
//     leads+ import/create repos & tear down others' workspaces/previews.
//   - Never persists or echoes caller-supplied GitHub tokens; uses encrypted project token
//     store (projectGithubToken) when bound.

const devTablesReady = new WeakSet();

export const VALID_DEPLOY_LANES = Object.freeze([
  "awrun",
  "aithercomet",
  "aitherflow",
  "cloudflare",
]);

export const VALID_RUNTIME_LANES = Object.freeze([
  "tunnel+awrun",
  "aithercomet",
  "aitherflow",
]);

export const VALID_PREVIEW_STATUSES = Object.freeze([
  "queued",
  "building",
  "live",
  "torn_down",
  "failed",
]);

export async function ensureDevTables(env) {
  if (!env || !env.DB || devTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS project_repos (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      repo_full_name TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public',
      default_branch TEXT NOT NULL DEFAULT 'main',
      html_url TEXT NOT NULL DEFAULT '',
      clone_url TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'imported',
      auto_preview INTEGER NOT NULL DEFAULT 1,
      deploy_lane TEXT NOT NULL DEFAULT 'awrun',
      is_primary INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, repo_full_name)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_project_repos_proj ON project_repos(project_id, is_primary DESC, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_project_repos_name ON project_repos(repo_full_name)`,
    `CREATE TABLE IF NOT EXISTS project_dev_workspaces (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      workspace_slug TEXT NOT NULL,
      repo_full_name TEXT NOT NULL DEFAULT '',
      branch TEXT NOT NULL DEFAULT 'main',
      owner_user_id TEXT NOT NULL,
      owner_login TEXT NOT NULL DEFAULT '',
      runtime_lane TEXT NOT NULL DEFAULT 'tunnel+awrun',
      tunnel_url TEXT NOT NULL DEFAULT '',
      ssh_url TEXT NOT NULL DEFAULT '',
      preview_url TEXT NOT NULL DEFAULT '',
      genesis_workspace_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ready',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_dev_ws_proj ON project_dev_workspaces(project_id, status, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS project_pr_previews (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      repo_full_name TEXT NOT NULL,
      pr_number INTEGER NOT NULL,
      pr_title TEXT NOT NULL DEFAULT '',
      branch TEXT NOT NULL DEFAULT '',
      head_sha TEXT NOT NULL DEFAULT '',
      preview_url TEXT NOT NULL,
      container_image TEXT NOT NULL DEFAULT '',
      deploy_lane TEXT NOT NULL DEFAULT 'awrun',
      status TEXT NOT NULL DEFAULT 'queued',
      triggered_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, repo_full_name, pr_number)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_pr_previews_proj ON project_pr_previews(project_id, updated_at DESC)`,
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  devTablesReady.add(env.DB);
}

export function normalizeRepoFullName(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  s = s.replace(/^https?:\/\/(?:www\.)?github\.com\//i, "");
  s = s.replace(/^git@github\.com:/i, "");
  s = s.replace(/\.git$/i, "");
  s = s.replace(/^\/+|\/+$/g, "");
  const parts = s.split("/").filter(Boolean);
  if (parts.length < 2) return "";
  const owner = parts[0];
  const repo = parts[1];
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,38}$/.test(owner)) return "";
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo)) return "";
  return `${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

function cleanSlug(raw, fallback = "ws") {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s || fallback;
}

function cleanBranch(raw, fallback = "main") {
  const s = String(raw || "").trim().replace(/[^A-Za-z0-9._/-]/g, "-").slice(0, 80);
  return s || fallback;
}

export function buildPreviewUrl(projectSlug, prNumber) {
  const slug = cleanSlug(projectSlug, "space").slice(0, 28);
  const num = Math.max(1, Math.floor(Number(prNumber) || 1));
  return `https://pr-${num}-${slug}.a30.run`;
}

export function buildContainerImage(repoFullName, prNumber) {
  const norm = normalizeRepoFullName(repoFullName) || "aitherium/app";
  const num = Math.max(1, Math.floor(Number(prNumber) || 1));
  return `ghcr.io/${norm}:pr-${num}`;
}

export function buildAitherflowPreviewYaml({ projectSlug, repoFullName, deployLane }) {
  const lane = VALID_DEPLOY_LANES.includes(deployLane) ? deployLane : "awrun";
  return [
    `# .aitherflow/preview.yaml — Auto-provisioned by openAW Space (${projectSlug})`,
    `version: 1`,
    `project: ${projectSlug}`,
    `repo: ${repoFullName}`,
    `deploy_lane: ${lane}`,
    `preview_zone: a30.run`,
    `tunnel_origin: https://tunnel.aitherium.com`,
    `triggers:`,
    `  pull_request: [opened, reopened, synchronize, labeled:preview]`,
    `  teardown_on_close: true`,
    `steps:`,
    `  - id: build`,
    `    run: docker build -t ghcr.io/${repoFullName}:pr-\${PR_NUMBER} .`,
    `  - id: deploy`,
    `    lane: ${lane}`,
    `    url: https://pr-\${PR_NUMBER}-${cleanSlug(projectSlug, "space")}.a30.run`,
    "",
  ].join("\n");
}

function devCliSnippets({ projectSlug, repoFullName, workspaceSlug, prNumber }) {
  const repo = repoFullName || `aitherium/${cleanSlug(projectSlug, "app")}`;
  const ws = workspaceSlug || `${cleanSlug(projectSlug, "space")}-dev`;
  const pr = prNumber || 1;
  return {
    tunnel_workspace: `adk tunnel connect --workspace ${ws} --repo ${repo}`,
    awrun_preview: `awrun deploy --image ghcr.io/${repo}:pr-${pr} --host pr-${pr}-${cleanSlug(projectSlug, "space")}.a30.run`,
    aithercomet_deploy: `aithercomet deploy --repo ${repo} --ref pr-${pr} --ring dev`,
    aitherflow_run: `awflow run .aitherflow/preview.yaml --var PR_NUMBER=${pr}`,
  };
}

function serializeRepoRow(r) {
  return {
    id: r.id,
    repo_full_name: r.repo_full_name,
    visibility: r.visibility || "public",
    default_branch: r.default_branch || "main",
    html_url: r.html_url || `https://github.com/${r.repo_full_name}`,
    clone_url: r.clone_url || `https://github.com/${r.repo_full_name}.git`,
    source: r.source || "imported",
    auto_preview: Boolean(Number(r.auto_preview)),
    deploy_lane: r.deploy_lane || "awrun",
    is_primary: Boolean(Number(r.is_primary)),
    created_by: r.created_by || "",
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function serializeWorkspaceRow(w, projectSlug) {
  const wsSlug = String(w.workspace_slug || "");
  const slug = String(projectSlug || "").trim();
  const baseOrigin = "https://www.openaw.org";
  let tunnelUrl = String(w.tunnel_url || "");
  let sshUrl = String(w.ssh_url || "");
  let previewUrl = String(w.preview_url || "");
  // Replace legacy synthetic 404/unclaimed URLs with live working routes
  if (slug && (!tunnelUrl || /tunnel\.aitherium\.com\/\?workspace=/i.test(tunnelUrl))) {
    tunnelUrl = `${baseOrigin}/#p=${encodeURIComponent(slug)}&c=__mesh__&ws=${encodeURIComponent(wsSlug)}`;
  }
  if (slug && (!sshUrl || /tunnel\.aitherium\.com\/tunnel\/ssh/i.test(sshUrl))) {
    sshUrl = `${baseOrigin}/#p=${encodeURIComponent(slug)}&c=__terminals__&ws=${encodeURIComponent(wsSlug)}`;
  }
  if (slug && (!previewUrl || /^https:\/\/[^/]+\.a30\.run\/?$/i.test(previewUrl))) {
    previewUrl = `${baseOrigin}/api/projects/${encodeURIComponent(slug)}/dev/workspaces/${encodeURIComponent(wsSlug)}/preview`;
  }
  return {
    id: w.id,
    workspace_slug: wsSlug,
    repo_full_name: w.repo_full_name || "",
    branch: w.branch || "main",
    owner_user_id: w.owner_user_id,
    owner_login: w.owner_login || "",
    runtime_lane: w.runtime_lane || "tunnel+awrun",
    tunnel_url: tunnelUrl,
    ssh_url: sshUrl,
    preview_url: previewUrl,
    genesis_workspace_id: w.genesis_workspace_id || "",
    status: w.status || "ready",
    created_at: w.created_at,
    updated_at: w.updated_at,
  };
}

function serializePreviewRow(p) {
  return {
    id: p.id,
    repo_full_name: p.repo_full_name,
    pr_number: Number(p.pr_number),
    pr_title: p.pr_title || "",
    branch: p.branch || "",
    head_sha: p.head_sha || "",
    preview_url: p.preview_url,
    container_image: p.container_image || "",
    deploy_lane: p.deploy_lane || "awrun",
    status: p.status || "queued",
    triggered_by: p.triggered_by || "",
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

export async function findProjectForGithubRepo(env, { one }, repoFullName) {
  const norm = normalizeRepoFullName(repoFullName);
  if (!norm) return null;
  const direct = await one(env, "SELECT * FROM projects WHERE LOWER(repo_full_name) = ?", norm);
  if (direct) return direct;
  await ensureDevTables(env);
  const linked = await one(
    env,
    `SELECT p.* FROM project_repos r JOIN projects p ON p.id = r.project_id
      WHERE LOWER(r.repo_full_name) = ? ORDER BY r.is_primary DESC, r.updated_at DESC LIMIT 1`,
    norm
  );
  return linked || null;
}

export async function syncPrPreviewFromWebhook(env, deps, { project, repoFullName, pr, action }) {
  const { one, run, newId, nowIso, audit } = deps;
  if (!project || !pr || !pr.number) return null;
  await ensureDevTables(env);
  const norm = normalizeRepoFullName(repoFullName || project.repo_full_name);
  if (!norm) return null;

  const repoRow = await one(
    env,
    "SELECT * FROM project_repos WHERE project_id = ? AND LOWER(repo_full_name) = ?",
    project.id,
    norm
  );
  if (repoRow && !Number(repoRow.auto_preview)) return null;

  const deployLane = (repoRow && repoRow.deploy_lane) || "awrun";
  const prNum = Math.max(1, Math.floor(Number(pr.number)));
  const previewUrl = buildPreviewUrl(project.slug, prNum);
  const image = buildContainerImage(norm, prNum);
  const branch = cleanBranch(pr.head && pr.head.ref, `pr-${prNum}`);
  const headSha = String((pr.head && pr.head.sha) || "").slice(0, 12);
  const title = String(pr.title || `PR #${prNum}`).slice(0, 200);
  const now = nowIso();
  const isClosed = action === "closed" || pr.state === "closed" || Boolean(pr.merged);
  const nextStatus = isClosed ? "torn_down" : (action === "labeled" || action === "opened" || action === "reopened" || action === "synchronize" ? "building" : "queued");

  const existing = await one(
    env,
    "SELECT id FROM project_pr_previews WHERE project_id = ? AND LOWER(repo_full_name) = ? AND pr_number = ?",
    project.id,
    norm,
    prNum
  );
  let id = existing ? existing.id : newId("prv");
  if (existing) {
    await run(
      env,
      `UPDATE project_pr_previews
          SET pr_title = ?, branch = ?, head_sha = ?, preview_url = ?, container_image = ?,
              deploy_lane = ?, status = ?, updated_at = ?
        WHERE id = ?`,
      title, branch, headSha, previewUrl, image, deployLane, nextStatus, now, id
    );
  } else {
    await run(
      env,
      `INSERT INTO project_pr_previews
        (id, project_id, repo_full_name, pr_number, pr_title, branch, head_sha, preview_url,
         container_image, deploy_lane, status, triggered_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, project.id, norm, prNum, title, branch, headSha, previewUrl,
      image, deployLane, nextStatus, String((pr.user && pr.user.login) || "github-webhook"), now, now
    );
  }
  await audit(env, {
    projectId: project.id,
    actorId: null,
    action: isClosed ? "dev.preview.teardown" : "dev.preview.webhook_sync",
    target: id,
    detail: { repo: norm, pr_number: prNum, status: nextStatus, preview_url: previewUrl, deploy_lane: deployLane },
  });
  return { id, repo_full_name: norm, pr_number: prNum, preview_url: previewUrl, container_image: image, status: nextStatus, deploy_lane: deployLane };
}

export function createDevRoutes(deps) {
  const {
    one, all, run, json, fail, deny, readJson, newId, nowIso, audit,
    loadProject, membershipOf, can, projectGithubToken, syncProjectGithubRepo,
    fetchImpl = fetch,
  } = deps;

  async function requireDevProjectAccess(env, slug, user, minRole = "member") {
    const project = await loadProject(env, slug);
    const membership = await membershipOf(env, project.id, user && user.id);
    if ((project.visibility || "public") !== "public" && (!membership || membership.banned_at)) {
      fail(404, "not_found", "Project not found");
    }
    if (minRole === "member") {
      if (!user) fail(401, "auth_required", "Sign in required");
      if ((project.visibility || "public") !== "public" && !membership) fail(404, "not_found", "Project not found");
    } else if (minRole === "contributor") {
      if (!user) fail(401, "auth_required", "Sign in required");
      if (!membership || membership.banned_at) deny(`Join ${project.name} first`);
    } else if (minRole === "lead") {
      if (!user) fail(401, "auth_required", "Sign in required");
      if (!can("lead", { user, membership, project, env })) deny("Leads only");
    }
    return { project, membership };
  }

  return [
    // GET /api/projects/:slug/dev/overview
    ["GET", /^\/api\/projects\/([\w-]+)\/dev\/overview$/, async ({ env, user }, slug) => {
      const { project, membership } = await requireDevProjectAccess(env, slug, user, "member");
      await ensureDevTables(env);
      const repos = await all(
        env,
        "SELECT * FROM project_repos WHERE project_id = ? ORDER BY is_primary DESC, updated_at DESC LIMIT 30",
        project.id
      );
      const workspaces = await all(
        env,
        "SELECT * FROM project_dev_workspaces WHERE project_id = ? AND status != 'torn_down' ORDER BY updated_at DESC LIMIT 30",
        project.id
      );
      const previews = await all(
        env,
        "SELECT * FROM project_pr_previews WHERE project_id = ? ORDER BY updated_at DESC LIMIT 40",
        project.id
      );
      const ghTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
      const primaryRepo = (repos[0] && repos[0].repo_full_name) || project.repo_full_name || "";
      return json({
        ok: true,
        project: {
          slug: project.slug,
          name: project.name,
          visibility: project.visibility || "public",
          primary_repo: primaryRepo,
          role: membership ? membership.role : "visitor",
        },
        integrations: {
          has_github_token: Boolean(ghTok),
          tunnel_origin: "https://tunnel.aitherium.com",
          preview_zone: "a30.run",
          deploy_lanes: VALID_DEPLOY_LANES,
          runtime_lanes: VALID_RUNTIME_LANES,
          genesis_provisioner_configured: Boolean(env && env.GENESIS_URL),
        },
        repos: repos.map(serializeRepoRow),
        workspaces: workspaces.map((w) => serializeWorkspaceRow(w, project.slug)),
        previews: previews.map(serializePreviewRow),
        cli: devCliSnippets({
          projectSlug: project.slug,
          repoFullName: primaryRepo,
          workspaceSlug: workspaces[0] && workspaces[0].workspace_slug,
          prNumber: previews[0] && previews[0].pr_number,
        }),
      });
    }],

    // GET /api/projects/:slug/github/available-repos
    ["GET", /^\/api\/projects\/([\w-]+)\/github\/available-repos$/, async ({ env, user }, slug) => {
      const { project } = await requireDevProjectAccess(env, slug, user, "contributor");
      const ghTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
      const hdrs = {
        accept: "application/vnd.github+json",
        "user-agent": "openAW-DevWorkspace/1.0",
        ...(ghTok ? { authorization: `Bearer ${ghTok}` } : {}),
      };
      let endpoint = "";
      if (ghTok) {
        endpoint = "https://api.github.com/user/repos?per_page=50&sort=updated&affiliation=owner,collaborator,organization_member";
      } else if (user && user.login && /^[A-Za-z0-9-]+$/.test(user.login)) {
        endpoint = `https://api.github.com/users/${encodeURIComponent(user.login)}/repos?per_page=40&sort=updated`;
      } else {
        return json({ ok: true, source: "none", repos: [], note: "Bind a GitHub token or link your GitHub account to browse repositories." });
      }
      try {
        const r = await fetchImpl(endpoint, { headers: hdrs, signal: AbortSignal.timeout(8e3) });
        if (!r.ok) {
          return json({ ok: true, source: ghTok ? "project_token" : "public_login", repos: [], note: `GitHub API returned HTTP ${r.status}` });
        }
        const list = await r.json().catch(() => []);
        const repos = (Array.isArray(list) ? list : []).slice(0, 50).map((it) => ({
          full_name: String(it.full_name || "").toLowerCase(),
          private: Boolean(it.private),
          default_branch: String(it.default_branch || "main"),
          description: String(it.description || "").slice(0, 200),
          html_url: String(it.html_url || ""),
          updated_at: String(it.updated_at || ""),
        }));
        return json({ ok: true, source: ghTok ? "project_token" : "public_login", repos });
      } catch {
        return json({ ok: true, source: "unreachable", repos: [], note: "Could not reach GitHub API right now; paste owner/repo manually to import." });
      }
    }],

    // POST /api/projects/:slug/github/import
    ["POST", /^\/api\/projects\/([\w-]+)\/github\/import$/, async ({ req, env, ctx, user }, slug) => {
      const { project } = await requireDevProjectAccess(env, slug, user, "lead");
      await ensureDevTables(env);
      const body = await readJson(req);
      const norm = normalizeRepoFullName(body.repo || body.repo_full_name || body.url);
      if (!norm) fail(400, "invalid_repo", "Provide a valid GitHub repo (e.g. owner/repo or https://github.com/owner/repo)");

      const deployLane = VALID_DEPLOY_LANES.includes(String(body.deploy_lane || "").toLowerCase())
        ? String(body.deploy_lane).toLowerCase()
        : "awrun";
      const autoPreview = body.auto_preview === false ? 0 : 1;
      const setPrimary = body.set_primary === true || !project.repo_full_name;

      let visibility = body.private ? "private" : "public";
      let defaultBranch = cleanBranch(body.default_branch, "main");
      let htmlUrl = `https://github.com/${norm}`;
      let cloneUrl = `https://github.com/${norm}.git`;
      let verifiedRemote = false;

      if (body.skip_remote_check !== true) {
        const ghTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
        try {
          const r = await fetchImpl(`https://api.github.com/repos/${norm}`, {
            headers: {
              accept: "application/vnd.github+json",
              "user-agent": "openAW-DevWorkspace/1.0",
              ...(ghTok ? { authorization: `Bearer ${ghTok}` } : {}),
            },
            signal: AbortSignal.timeout(6e3),
          });
          if (r.ok) {
            const meta = await r.json().catch(() => null);
            if (meta && meta.full_name) {
              visibility = meta.private ? "private" : "public";
              defaultBranch = cleanBranch(meta.default_branch, defaultBranch);
              htmlUrl = String(meta.html_url || htmlUrl);
              cloneUrl = String(meta.clone_url || cloneUrl);
              verifiedRemote = true;
            }
          }
        } catch {
          // Allow importing private repos before token binding; verifiedRemote stays false.
        }
      }

      const now = nowIso();
      if (setPrimary) {
        await run(env, "UPDATE project_repos SET is_primary = 0 WHERE project_id = ?", project.id);
        await run(env, "UPDATE projects SET repo_full_name = ? WHERE id = ?", norm, project.id);
      }
      const existing = await one(
        env,
        "SELECT id FROM project_repos WHERE project_id = ? AND LOWER(repo_full_name) = ?",
        project.id,
        norm
      );
      const id = existing ? existing.id : newId("rep");
      if (existing) {
        await run(
          env,
          `UPDATE project_repos
              SET visibility = ?, default_branch = ?, html_url = ?, clone_url = ?,
                  auto_preview = ?, deploy_lane = ?, is_primary = ?, updated_at = ?
            WHERE id = ?`,
          visibility, defaultBranch, htmlUrl, cloneUrl, autoPreview, deployLane, setPrimary ? 1 : 0, now, id
        );
      } else {
        await run(
          env,
          `INSERT INTO project_repos
            (id, project_id, repo_full_name, visibility, default_branch, html_url, clone_url,
             source, auto_preview, deploy_lane, is_primary, created_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          id, project.id, norm, visibility, defaultBranch, htmlUrl, cloneUrl,
          "imported", autoPreview, deployLane, setPrimary ? 1 : 0, user.login || user.id, now, now
        );
      }
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "dev.repo.import",
        target: id,
        detail: { repo_full_name: norm, deploy_lane: deployLane, auto_preview: Boolean(autoPreview), is_primary: setPrimary, verified_remote: verifiedRemote },
      });

      if (body.sync_now === true && typeof syncProjectGithubRepo === "function" && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(syncProjectGithubRepo({ env, ctx, user, slug }).catch(() => {}));
      }

      const row = await one(env, "SELECT * FROM project_repos WHERE id = ?", id);
      return json({
        ok: true,
        verified_remote: verifiedRemote,
        repo: serializeRepoRow(row),
        aitherflow_preview_yaml: buildAitherflowPreviewYaml({ projectSlug: project.slug, repoFullName: norm, deployLane }),
      }, 201);
    }],

    // POST /api/projects/:slug/github/create-repo
    ["POST", /^\/api\/projects\/([\w-]+)\/github\/create-repo$/, async ({ req, env, user }, slug) => {
      const { project } = await requireDevProjectAccess(env, slug, user, "lead");
      await ensureDevTables(env);
      const body = await readJson(req);

      const rawName = String(body.name || "").trim();
      if (!/^[A-Za-z0-9._-]{1,100}$/.test(rawName)) {
        fail(400, "invalid_repo_name", "Repository name must match [A-Za-z0-9._-]{1,100}");
      }
      const org = String(body.org || "").trim();
      if (org && !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(org)) {
        fail(400, "invalid_org", "GitHub organization name is invalid");
      }
      const deployLane = VALID_DEPLOY_LANES.includes(String(body.deploy_lane || "").toLowerCase())
        ? String(body.deploy_lane).toLowerCase()
        : "awrun";
      const autoPreview = body.auto_preview === false ? 0 : 1;
      const isPrivate = body.private !== false;
      const description = String(body.description || `${project.name} workspace repository (provisioned via openAW)`).slice(0, 300);

      // Prefer Space-bound encrypted GitHub token; allow ephemeral X-GitHub-Token header (never stored/logged)
      const boundTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
      const headerTok = String(req.headers.get("x-github-token") || "").trim();
      const ghTok = boundTok || headerTok;
      if (!ghTok) {
        fail(
          412,
          "github_token_required",
          "Bind a GitHub token with repository creation permission via PUT /api/projects/" + slug + "/github/token (or pass X-GitHub-Token) to create a new repository directly from openAW."
        );
      }

      const endpoint = org
        ? `https://api.github.com/orgs/${encodeURIComponent(org)}/repos`
        : "https://api.github.com/user/repos";
      let ghRes;
      try {
        ghRes = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            accept: "application/vnd.github+json",
            authorization: `Bearer ${ghTok}`,
            "content-type": "application/json",
            "user-agent": "openAW-DevWorkspace/1.0",
          },
          body: JSON.stringify({
            name: rawName,
            description,
            private: isPrivate,
            auto_init: body.auto_init !== false,
          }),
          signal: AbortSignal.timeout(10e3),
        });
      } catch {
        fail(502, "github_unreachable", "Could not reach GitHub API to create repository");
      }

      const ghData = await ghRes.json().catch(() => ({}));
      if (!ghRes.ok || !ghData.full_name) {
        fail(
          ghRes.status === 422 ? 409 : 502,
          "github_create_failed",
          String(ghData.message || `GitHub API returned HTTP ${ghRes.status}`).slice(0, 200)
        );
      }

      const norm = normalizeRepoFullName(ghData.full_name);
      const defaultBranch = cleanBranch(ghData.default_branch, "main");
      const htmlUrl = String(ghData.html_url || `https://github.com/${norm}`);
      const cloneUrl = String(ghData.clone_url || `https://github.com/${norm}.git`);
      const previewYaml = buildAitherflowPreviewYaml({ projectSlug: project.slug, repoFullName: norm, deployLane });

      let scaffoldCommitted = false;
      if (body.scaffold_aitherflow !== false) {
        try {
          const contentB64 = btoa(unescape(encodeURIComponent(previewYaml)));
          const putRes = await fetchImpl(`https://api.github.com/repos/${norm}/contents/.aitherflow/preview.yaml`, {
            method: "PUT",
            headers: {
              accept: "application/vnd.github+json",
              authorization: `Bearer ${ghTok}`,
              "content-type": "application/json",
              "user-agent": "openAW-DevWorkspace/1.0",
            },
            body: JSON.stringify({
              message: "chore: add openAW AitherFlow PR preview manifest",
              content: contentB64,
              branch: defaultBranch,
            }),
            signal: AbortSignal.timeout(8e3),
          });
          scaffoldCommitted = putRes.ok;
        } catch {
          scaffoldCommitted = false;
        }
      }

      const setPrimary = body.set_primary === true || !project.repo_full_name;
      const now = nowIso();
      if (setPrimary) {
        await run(env, "UPDATE project_repos SET is_primary = 0 WHERE project_id = ?", project.id);
        await run(env, "UPDATE projects SET repo_full_name = ? WHERE id = ?", norm, project.id);
      }
      const id = newId("rep");
      await run(
        env,
        `INSERT INTO project_repos
          (id, project_id, repo_full_name, visibility, default_branch, html_url, clone_url,
           source, auto_preview, deploy_lane, is_primary, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(project_id, repo_full_name) DO UPDATE SET
           visibility=excluded.visibility, default_branch=excluded.default_branch,
           html_url=excluded.html_url, clone_url=excluded.clone_url,
           auto_preview=excluded.auto_preview, deploy_lane=excluded.deploy_lane,
           is_primary=excluded.is_primary, updated_at=excluded.updated_at`,
        id, project.id, norm, isPrivate ? "private" : "public", defaultBranch, htmlUrl, cloneUrl,
        "created", autoPreview, deployLane, setPrimary ? 1 : 0, user.login || user.id, now, now
      );
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "dev.repo.create",
        target: id,
        detail: { repo_full_name: norm, private: isPrivate, deploy_lane: deployLane, scaffold_committed: scaffoldCommitted },
      });

      const row = await one(env, "SELECT * FROM project_repos WHERE project_id = ? AND repo_full_name = ?", project.id, norm);
      return json({
        ok: true,
        repo: serializeRepoRow(row),
        scaffold_committed: scaffoldCommitted,
        aitherflow_preview_yaml: previewYaml,
      }, 201);
    }],

    // POST /api/projects/:slug/dev/workspaces
    ["POST", /^\/api\/projects\/([\w-]+)\/dev\/workspaces$/, async ({ req, env, user }, slug) => {
      const { project } = await requireDevProjectAccess(env, slug, user, "contributor");
      await ensureDevTables(env);
      const body = await readJson(req);

      const repoNorm = normalizeRepoFullName(body.repo || body.repo_full_name || project.repo_full_name);
      const branch = cleanBranch(body.branch, "main");
      const runtimeLane = VALID_RUNTIME_LANES.includes(String(body.runtime_lane || "").toLowerCase())
        ? String(body.runtime_lane).toLowerCase()
        : "tunnel+awrun";
      const wsSlug = cleanSlug(
        body.workspace_slug || `${project.slug}-${user.login || "dev"}-${Date.now().toString(36).slice(-4)}`,
        `${project.slug}-dev`
      );

      const baseOrigin = (env && env.APP_ORIGIN ? String(env.APP_ORIGIN).replace(/\/+$/, "") : "https://www.openaw.org");
      const tunnelUrl = `${baseOrigin}/#p=${encodeURIComponent(project.slug)}&c=__mesh__&ws=${encodeURIComponent(wsSlug)}`;
      const sshUrl = `${baseOrigin}/#p=${encodeURIComponent(project.slug)}&c=__terminals__&ws=${encodeURIComponent(wsSlug)}`;
      const previewUrl = `${baseOrigin}/api/projects/${encodeURIComponent(project.slug)}/dev/workspaces/${encodeURIComponent(wsSlug)}/preview`;

      let genesisWorkspaceId = "";
      let status = "ready";
      if (env && env.GENESIS_URL && env.GENESIS_INTERNAL_TOKEN) {
        const genesisRepo = (() => {
          const r = String(repoNorm || "").toLowerCase();
          if (r === "awkit" || r.endsWith("/awkit")) return "awkit";
          if (r === "gargbot" || r.endsWith("/gargbot")) return "gargbot";
          return "adk";
        })();
        try {
          const gRes = await fetchImpl(`${String(env.GENESIS_URL).replace(/\/+$/, "")}/v1/dev-workspace/provision`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${env.GENESIS_INTERNAL_TOKEN}`,
              "user-agent": "openAW-DevWorkspace/1.0",
            },
            body: JSON.stringify({
              workspace_slug: wsSlug,
              allowed_repos: [genesisRepo],
            }),
            signal: AbortSignal.timeout(10e3),
          });
          if (gRes.ok) {
            const gJson = await gRes.json().catch(() => ({}));
            genesisWorkspaceId = String(gJson.workspace_id || "");
          } else {
            status = "provisioning";
          }
        } catch {
          status = "provisioning";
        }
      }

      const id = newId("dws");
      const now = nowIso();
      await run(
        env,
        `INSERT INTO project_dev_workspaces
          (id, project_id, workspace_slug, repo_full_name, branch, owner_user_id, owner_login,
           runtime_lane, tunnel_url, ssh_url, preview_url, genesis_workspace_id, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, project.id, wsSlug, repoNorm, branch, user.id, user.login || "",
        runtimeLane, tunnelUrl, sshUrl, previewUrl, genesisWorkspaceId, status, now, now
      );
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "dev.workspace.provision",
        target: id,
        detail: { workspace_slug: wsSlug, repo: repoNorm, branch, runtime_lane: runtimeLane, preview_url: previewUrl },
      });

      const row = await one(env, "SELECT * FROM project_dev_workspaces WHERE id = ?", id);
      return json({
        ok: true,
        workspace: serializeWorkspaceRow(row, project.slug),
        cli: devCliSnippets({ projectSlug: project.slug, repoFullName: repoNorm, workspaceSlug: wsSlug }),
      }, 201);
    }],

    // GET /api/projects/:slug/dev/workspaces/:wsSlug/preview — Live Workspace Preview Page (zero unclaimed dead ends)
    ["GET", /^\/api\/projects\/([\w-]+)\/dev\/workspaces\/([\w-]+)\/preview$/, async ({ env, user }, slug, wsSlug) => {
      const { project } = await requireDevProjectAccess(env, slug, user, "member");
      await ensureDevTables(env);
      const row = await one(
        env,
        "SELECT * FROM project_dev_workspaces WHERE project_id = ? AND workspace_slug = ? ORDER BY created_at DESC LIMIT 1",
        project.id,
        wsSlug
      );
      if (!row) fail(404, "not_found", "Dev workspace preview not found");
      const escHtml = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const repoName = row.repo_full_name || "No repository attached yet";
      const ghUrl = row.repo_full_name ? `https://github.com/${row.repo_full_name}` : "";
      const baseOrigin = (env && env.APP_ORIGIN ? String(env.APP_ORIGIN).replace(/\/+$/, "") : "https://www.openaw.org");
      const termUrl = `${baseOrigin}/#p=${encodeURIComponent(project.slug)}&c=__terminals__&ws=${encodeURIComponent(wsSlug)}`;
      const spaceUrl = `${baseOrigin}/#p=${encodeURIComponent(project.slug)}`;
      const cli = devCliSnippets({ projectSlug: project.slug, repoFullName: row.repo_full_name, workspaceSlug: wsSlug });
      const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(wsSlug)} · Dev Workspace Preview · openAW</title><style>
        body{margin:0;background:#07080B;color:#E2E8F0;font-family:Inter,system-ui,sans-serif;padding:28px 20px;line-height:1.55}
        .wrap{max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
        .card{background:#0C0E13;border:1px solid rgba(255,255,255,.11);border-radius:14px;padding:18px 20px}
        .row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
        .pill{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font:600 11.5px ui-monospace,monospace;background:rgba(56, 189, 248,.12);color:#38BDF8;border:1px solid rgba(56, 189, 248,.35)}
        .btn{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:9px;text-decoration:none;font:600 13px Inter,sans-serif;color:#E2E8F0;border:1px solid rgba(255,255,255,.16);background:#131722}
        .btn.pri{background:#38BDF8;color:#05090D;border-color:#38BDF8}
        pre{margin:8px 0 0;background:#05070A;border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:12px;overflow:auto;font:12px ui-monospace,monospace;color:#CBD5E1}
        .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:10px}
        .kv{background:#090B10;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:10px 12px}
        .kv span{display:block;font-size:11px;color:#94A3B8;text-transform:uppercase;letter-spacing:.05em}
        .kv b{display:block;margin-top:3px;font-size:13.5px;color:#F8FAFC}
      </style></head><body><div class="wrap">
        <div class="card"><div class="row"><div><div class="pill">● ${escHtml(row.status || "ready")} · ${escHtml(row.runtime_lane || "tunnel+awrun")}</div><h1 style="margin:10px 0 4px;font-size:22px">${escHtml(wsSlug)}</h1><div style="color:#94A3B8;font-size:13px">Scoped Dev Workspace for <b>${escHtml(project.name || project.slug)}</b> (w/${escHtml(project.slug)})</div></div>
        <div class="row"><a class="btn pri" href="${escHtml(termUrl)}">$_ Open Live Shell</a><a class="btn" href="${escHtml(spaceUrl)}">← Back to Space</a></div></div>
        <div class="grid">
          <div class="kv"><span>Repository</span><b>${ghUrl ? `<a style="color:#38BDF8;text-decoration:none" href="${escHtml(ghUrl)}" target="_blank" rel="noopener noreferrer">${escHtml(repoName)} ↗</a>` : escHtml(repoName)}</b></div>
          <div class="kv"><span>Branch</span><b>${escHtml(row.branch || "main")}</b></div>
          <div class="kv"><span>Owner</span><b>@${escHtml(row.owner_login || "member")}</b></div>
          <div class="kv"><span>Runtime Lane</span><b>${escHtml(row.runtime_lane || "tunnel+awrun")}</b></div>
        </div></div>
        <div class="card"><h2 style="margin:0 0 6px;font-size:15px">Connect or Publish Live Container to ${escHtml(wsSlug)}.a30.run</h2><div style="color:#94A3B8;font-size:13px">Run on your paired PC or AitherComet node to bind your local dev server directly to this workspace preview URL:</div><pre>${escHtml(cli.tunnel_workspace)}\n${escHtml(cli.awrun_preview)}</pre></div>
      </div></body></html>`;
      return new Response(page, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }],

    // DELETE /api/projects/:slug/dev/workspaces/:id
    ["DELETE", /^\/api\/projects\/([\w-]+)\/dev\/workspaces\/([\w-]+)$/, async ({ env, user }, slug, wsId) => {
      const { project, membership } = await requireDevProjectAccess(env, slug, user, "contributor");
      await ensureDevTables(env);
      const row = await one(env, "SELECT * FROM project_dev_workspaces WHERE id = ? AND project_id = ?", wsId, project.id);
      if (!row) fail(404, "not_found", "Dev workspace not found");
      if (row.owner_user_id !== user.id && !can("lead", { user, membership, project, env })) {
        deny("Only the workspace owner or a Space lead can tear down this dev workspace");
      }
      await run(env, "UPDATE project_dev_workspaces SET status = 'torn_down', updated_at = ? WHERE id = ?", nowIso(), wsId);
      if (row.genesis_workspace_id && env && env.GENESIS_URL && env.GENESIS_INTERNAL_TOKEN) {
        try {
          await fetchImpl(
            `${String(env.GENESIS_URL).replace(/\/+$/, "")}/v1/dev-workspace/${encodeURIComponent(row.genesis_workspace_id)}/teardown`,
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${env.GENESIS_INTERNAL_TOKEN}`,
                "user-agent": "openAW-DevWorkspace/1.0",
              },
              body: "{}",
              signal: AbortSignal.timeout(8e3),
            }
          );
        } catch {
          // Best-effort remote Genesis teardown; D1 state is already torn_down.
        }
      }
      await audit(env, { projectId: project.id, actorId: user.id, action: "dev.workspace.teardown", target: wsId, detail: { workspace_slug: row.workspace_slug } });
      return json({ ok: true, id: wsId, status: "torn_down" });
    }],

    // POST /api/projects/:slug/dev/previews
    ["POST", /^\/api\/projects\/([\w-]+)\/dev\/previews$/, async ({ req, env, user }, slug) => {
      const { project } = await requireDevProjectAccess(env, slug, user, "contributor");
      await ensureDevTables(env);
      const body = await readJson(req);

      const prNumber = Math.floor(Number(body.pr_number || 0));
      if (!Number.isFinite(prNumber) || prNumber < 1 || prNumber > 999999) {
        fail(400, "invalid_pr_number", "pr_number must be a positive integer");
      }
      const repoNorm = normalizeRepoFullName(body.repo || body.repo_full_name || project.repo_full_name);
      if (!repoNorm) fail(400, "missing_repo", "Import or create a GitHub repository in this Space first, or pass repo='owner/name'");

      const deployLane = VALID_DEPLOY_LANES.includes(String(body.deploy_lane || "").toLowerCase())
        ? String(body.deploy_lane).toLowerCase()
        : "awrun";
      const branch = cleanBranch(body.branch, `pr-${prNumber}`);
      const headSha = String(body.head_sha || "").replace(/[^a-fA-F0-9]/g, "").slice(0, 12);
      const prTitle = String(body.pr_title || `PR #${prNumber}`).slice(0, 200);
      const previewUrl = buildPreviewUrl(project.slug, prNumber);
      const image = buildContainerImage(repoNorm, prNumber);
      const now = nowIso();

      let workflowDispatched = false;
      const ghTok = typeof projectGithubToken === "function" ? await projectGithubToken(env, project.id) : null;
      if (ghTok && body.dispatch_workflow !== false) {
        try {
          const dRes = await fetchImpl(
            `https://api.github.com/repos/${repoNorm}/actions/workflows/preview-deploy.yml/dispatches`,
            {
              method: "POST",
              headers: {
                accept: "application/vnd.github+json",
                authorization: `Bearer ${ghTok}`,
                "content-type": "application/json",
                "user-agent": "openAW-DevWorkspace/1.0",
              },
              body: JSON.stringify({
                ref: branch,
                inputs: { target_app: cleanSlug(project.slug, "awkit"), ref: branch, deploy_to_dev: "true" },
              }),
              signal: AbortSignal.timeout(6e3),
            }
          );
          workflowDispatched = dRes.status === 204 || dRes.ok;
        } catch {
          workflowDispatched = false;
        }
      }

      const status = workflowDispatched ? "building" : (VALID_PREVIEW_STATUSES.includes(body.status) ? body.status : "queued");
      const existing = await one(
        env,
        "SELECT id FROM project_pr_previews WHERE project_id = ? AND LOWER(repo_full_name) = ? AND pr_number = ?",
        project.id,
        repoNorm,
        prNumber
      );
      const id = existing ? existing.id : newId("prv");
      if (existing) {
        await run(
          env,
          `UPDATE project_pr_previews
              SET pr_title = ?, branch = ?, head_sha = ?, preview_url = ?, container_image = ?,
                  deploy_lane = ?, status = ?, triggered_by = ?, updated_at = ?
            WHERE id = ?`,
          prTitle, branch, headSha, previewUrl, image, deployLane, status, user.login || user.id, now, id
        );
      } else {
        await run(
          env,
          `INSERT INTO project_pr_previews
            (id, project_id, repo_full_name, pr_number, pr_title, branch, head_sha, preview_url,
             container_image, deploy_lane, status, triggered_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          id, project.id, repoNorm, prNumber, prTitle, branch, headSha, previewUrl,
          image, deployLane, status, user.login || user.id, now, now
        );
      }
      await audit(env, {
        projectId: project.id,
        actorId: user.id,
        action: "dev.preview.deploy",
        target: id,
        detail: { repo: repoNorm, pr_number: prNumber, preview_url: previewUrl, deploy_lane: deployLane, workflow_dispatched: workflowDispatched },
      });

      const row = await one(env, "SELECT * FROM project_pr_previews WHERE id = ?", id);
      return json({
        ok: true,
        workflow_dispatched: workflowDispatched,
        preview: serializePreviewRow(row),
        cli: devCliSnippets({ projectSlug: project.slug, repoFullName: repoNorm, prNumber }),
      }, 201);
    }],

    // DELETE /api/projects/:slug/dev/previews/:id
    ["DELETE", /^\/api\/projects\/([\w-]+)\/dev\/previews\/([\w-]+)$/, async ({ env, user }, slug, previewId) => {
      const { project } = await requireDevProjectAccess(env, slug, user, "lead");
      await ensureDevTables(env);
      const row = await one(env, "SELECT * FROM project_pr_previews WHERE id = ? AND project_id = ?", previewId, project.id);
      if (!row) fail(404, "not_found", "PR preview not found");
      await run(env, "UPDATE project_pr_previews SET status = 'torn_down', updated_at = ? WHERE id = ?", nowIso(), previewId);
      await audit(env, { projectId: project.id, actorId: user.id, action: "dev.preview.teardown", target: previewId, detail: { pr_number: row.pr_number, preview_url: row.preview_url } });
      return json({ ok: true, id: previewId, status: "torn_down" });
    }],
  ];
}

export const DEV_MCP_TOOLS = [
  {
    name: "dev_overview",
    description: "Inspect a Space's imported/created GitHub repositories, scoped tunnel.aitherium.com dev workspaces, and live PR preview containers (awrun / AitherComet / AitherFlow).",
    inputSchema: { type: "object", required: ["slug"], properties: { slug: { type: "string" } } },
  },
  {
    name: "dev_import_github_repo",
    description: "Import an existing GitHub repository (owner/repo or URL) into an openAW Space and wire PR preview deployment defaults.",
    inputSchema: {
      type: "object",
      required: ["slug", "repo"],
      properties: {
        slug: { type: "string" },
        repo: { type: "string" },
        deploy_lane: { type: "string", enum: ["awrun", "aithercomet", "aitherflow", "cloudflare"] },
        auto_preview: { type: "boolean" },
        set_primary: { type: "boolean" },
      },
    },
  },
  {
    name: "dev_create_github_repo",
    description: "Create a brand-new GitHub repository directly from an openAW Space (with optional .aitherflow/preview.yaml scaffold) and attach it to the Space.",
    inputSchema: {
      type: "object",
      required: ["slug", "name"],
      properties: {
        slug: { type: "string" },
        name: { type: "string" },
        org: { type: "string" },
        description: { type: "string" },
        private: { type: "boolean" },
        deploy_lane: { type: "string", enum: ["awrun", "aithercomet", "aitherflow", "cloudflare"] },
        scaffold_aitherflow: { type: "boolean" },
      },
    },
  },
  {
    name: "dev_provision_workspace",
    description: "Provision a scoped developer workspace for a Space repository (tunnel.aitherium.com browser SSH + *.a30.run preview URL + Genesis dev-workspace bridge).",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: { type: "string" },
        repo: { type: "string" },
        branch: { type: "string" },
        workspace_slug: { type: "string" },
        runtime_lane: { type: "string", enum: ["tunnel+awrun", "aithercomet", "aitherflow"] },
      },
    },
  },
  {
    name: "dev_teardown_workspace",
    description: "Tear down a provisioned developer workspace inside an openAW Space.",
    inputSchema: { type: "object", required: ["slug", "id"], properties: { slug: { type: "string" }, id: { type: "string" } } },
  },
  {
    name: "dev_deploy_pr_preview",
    description: "Trigger or register a PR-backed preview container deployment (pr-N-<slug>.a30.run) via awrun, AitherComet, or AitherFlow.",
    inputSchema: {
      type: "object",
      required: ["slug", "pr_number"],
      properties: {
        slug: { type: "string" },
        pr_number: { type: "integer" },
        repo: { type: "string" },
        branch: { type: "string" },
        pr_title: { type: "string" },
        deploy_lane: { type: "string", enum: ["awrun", "aithercomet", "aitherflow", "cloudflare"] },
      },
    },
  },
  {
    name: "dev_teardown_pr_preview",
    description: "Tear down an ephemeral PR preview container in an openAW Space.",
    inputSchema: { type: "object", required: ["slug", "id"], properties: { slug: { type: "string" }, id: { type: "string" } } },
  },
];

export async function handleDevMcpTool(name, args, { env, ctx, user, handleApi, appOrigin, need, ToolError }) {
  if (!name.startsWith("dev_")) return null;
  const origin = appOrigin(env) || "https://www.openaw.org";
  const callInternal = async (method, path, body) => {
    const req = new Request(`${origin}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const res = await handleApi(req, env, ctx, new URL(req.url), { overrideUser: user });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ToolError(data.error ? `${data.error.code}: ${data.error.message}` : `HTTP ${res.status}`);
    return data;
  };

  if (name === "dev_overview") {
    const slug = need(args, "slug");
    return callInternal("GET", `/api/projects/${encodeURIComponent(slug)}/dev/overview`);
  }
  if (name === "dev_import_github_repo") {
    const slug = need(args, "slug");
    return callInternal("POST", `/api/projects/${encodeURIComponent(slug)}/github/import`, args);
  }
  if (name === "dev_create_github_repo") {
    const slug = need(args, "slug");
    return callInternal("POST", `/api/projects/${encodeURIComponent(slug)}/github/create-repo`, args);
  }
  if (name === "dev_provision_workspace") {
    const slug = need(args, "slug");
    return callInternal("POST", `/api/projects/${encodeURIComponent(slug)}/dev/workspaces`, args);
  }
  if (name === "dev_teardown_workspace") {
    const slug = need(args, "slug");
    const id = need(args, "id");
    return callInternal("DELETE", `/api/projects/${encodeURIComponent(slug)}/dev/workspaces/${encodeURIComponent(id)}`);
  }
  if (name === "dev_deploy_pr_preview") {
    const slug = need(args, "slug");
    return callInternal("POST", `/api/projects/${encodeURIComponent(slug)}/dev/previews`, args);
  }
  if (name === "dev_teardown_pr_preview") {
    const slug = need(args, "slug");
    const id = need(args, "id");
    return callInternal("DELETE", `/api/projects/${encodeURIComponent(slug)}/dev/previews/${encodeURIComponent(id)}`);
  }
  return null;
}

export const DEV_OPENAPI_PATHS = {
  "/api/projects/{slug}/dev/overview": {
    get: { summary: "Inspect Space GitHub repos, scoped tunnel.aitherium.com dev workspaces, and PR preview containers (awrun/AitherComet/AitherFlow)" },
  },
  "/api/projects/{slug}/github/available-repos": {
    get: { summary: "List GitHub repositories available to import into this Space" },
  },
  "/api/projects/{slug}/github/import": {
    post: { summary: "Import an existing GitHub repository into an openAW Space with PR preview settings" },
  },
  "/api/projects/{slug}/github/create-repo": {
    post: { summary: "Create a new GitHub repository directly from an openAW Space and attach it (with optional .aitherflow/preview.yaml scaffold)" },
  },
  "/api/projects/{slug}/dev/workspaces": {
    post: { summary: "Provision a scoped developer workspace (tunnel.aitherium.com + awrun + Genesis bridge)" },
  },
  "/api/projects/{slug}/dev/workspaces/{id}": {
    delete: { summary: "Tear down a developer workspace in this Space" },
  },
  "/api/projects/{slug}/dev/previews": {
    post: { summary: "Deploy or register a PR-backed preview container (pr-N-<slug>.a30.run) via awrun / AitherComet / AitherFlow" },
  },
  "/api/projects/{slug}/dev/previews/{id}": {
    delete: { summary: "Tear down an ephemeral PR preview container" },
  },
};
