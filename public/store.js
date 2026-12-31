(() => {
  const STEPS = [
    "I see that app",
    "I want it",
    "I pay for it",
    "I paid",
    "In my Workspace, working",
  ];

  const S = {
    signedIn: false,
    user: null,
    workspaces: [],
    workspaceId: "",
    apps: [],
    myApps: [],
    dataScopes: [],
    agents: [],
    purchaseRequests: [],
    sellerSubmissions: [],
    sellerPayouts: [],
    sellerSummary: null,
    sellerIsAdmin: false,
    view: "store", // store | detail | use | mine | sell
    curSlug: null,
    launchData: null,
    expandedInstallId: null,
    activityByInstall: {},
    draftGrantsByInstall: {},
    lastCheckByInstall: {},
    step: 0,
    banner: null,
  };

  const $ = (sel) => document.querySelector(sel);
  const D = $("#dlg");

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtMoney(cents) {
    const n = Number(cents || 0) / 100;
    return `$${n.toFixed(2)}`;
  }

  function appBySlug(slug) {
    return S.apps.find((a) => a.slug === slug) || null;
  }

  function activeWs() {
    return S.workspaces.find((w) => w.id === S.workspaceId) || S.workspaces[0] || { id: "", name: "My Workspace", description: "Private, only you" };
  }

  function installedFor(slug) {
    return S.myApps.find((m) => m.app_slug === slug) || null;
  }

  function ic(app, cls = "") {
    return `<span class="ic ${cls}" aria-hidden="true">${esc((app && app.icon) || "AP")}</span>`;
  }

  function setStep(n) {
    S.step = n;
    const el = $("#steps");
    if (!el) return;
    el.innerHTML = STEPS.map(
      (t, i) =>
        `<li class="${i < n ? "done" : i === n ? "now" : ""}" ${i === n ? 'aria-current="step"' : ""}>${i < n ? "✓ " : ""}${esc(t)}</li>`
    ).join("");
  }

  function announce(msg) {
    const live = $("#live");
    if (live) live.textContent = msg;
  }

  async function api(method, path, body) {
    const opts = {
      method,
      headers: { accept: "application/json" },
      credentials: "same-origin",
    };
    if (body !== undefined) {
      opts.headers["content-type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({ ok: false, error: { message: `HTTP ${res.status}` } }));
    return { status: res.status, ok: res.ok, data };
  }

  function initDraftGrants(installId, grants) {
    const list = Array.isArray(grants) ? grants : [];
    const data_scopes = [];
    const agents = [];
    const seenS = new Set();
    const seenA = new Set();
    for (const g of list) {
      if (g.data_scope && !seenS.has(g.data_scope)) {
        seenS.add(g.data_scope);
        data_scopes.push({ data_scope: g.data_scope, mode: g.mode || "read" });
      }
      if (g.agent_id && !seenA.has(g.agent_id)) {
        seenA.add(g.agent_id);
        agents.push({ agent_id: g.agent_id, mode: g.mode || "read" });
      }
    }
    S.draftGrantsByInstall[installId] = { data_scopes, agents };
    return S.draftGrantsByInstall[installId];
  }

  function getDraftGrants(installId, fallbackGrants) {
    if (!S.draftGrantsByInstall[installId]) {
      return initDraftGrants(installId, fallbackGrants);
    }
    return S.draftGrantsByInstall[installId];
  }

  async function loadActivity(installId) {
    if (!installId || !S.signedIn) return;
    const res = await api("GET", `/api/store/installs/${encodeURIComponent(installId)}/activity`);
    if (res.ok && res.data && res.data.ok) {
      S.activityByInstall[installId] = Array.isArray(res.data.entries) ? res.data.entries : [];
    }
  }

  async function loadSellerData() {
    if (!S.signedIn) {
      S.sellerSubmissions = [];
      S.sellerPayouts = [];
      S.sellerSummary = null;
      return;
    }
    const [subRes, payRes] = await Promise.all([
      api("GET", "/api/store/sellers/submissions"),
      api("GET", "/api/store/sellers/payouts"),
    ]);
    if (subRes.ok && subRes.data && subRes.data.ok) {
      S.sellerSubmissions = Array.isArray(subRes.data.submissions) ? subRes.data.submissions : [];
      S.sellerIsAdmin = Boolean(subRes.data.is_admin);
    }
    if (payRes.ok && payRes.data && payRes.data.ok) {
      S.sellerPayouts = Array.isArray(payRes.data.payouts) ? payRes.data.payouts : [];
      S.sellerSummary = payRes.data.summary || null;
    }
  }

  async function loadStoreData() {
    const qs = S.workspaceId ? `?workspace_id=${encodeURIComponent(S.workspaceId)}` : "";
    const { ok, data } = await api("GET", `/api/store/apps${qs}`);
    if (ok && data && data.ok) {
      S.signedIn = Boolean(data.signed_in);
      S.user = data.user || null;
      S.workspaces = Array.isArray(data.workspaces) ? data.workspaces : [];
      if (!S.workspaceId && data.active_workspace) S.workspaceId = data.active_workspace.id;
      S.apps = Array.isArray(data.apps) ? data.apps : [];
      S.dataScopes = Array.isArray(data.data_scopes) ? data.data_scopes : [];
      S.agents = Array.isArray(data.agents) ? data.agents : [];
    }
    if (S.signedIn) {
      const mqs = S.workspaceId ? `?workspace_id=${encodeURIComponent(S.workspaceId)}` : "";
      const [myRes, prRes] = await Promise.all([
        api("GET", `/api/store/my-apps${mqs}`),
        api("GET", `/api/store/purchase-requests${mqs}`),
      ]);
      if (myRes.ok && myRes.data && myRes.data.ok) {
        S.myApps = Array.isArray(myRes.data.apps) ? myRes.data.apps : [];
      }
      if (prRes.ok && prRes.data && prRes.data.ok) {
        S.purchaseRequests = Array.isArray(prRes.data.requests) ? prRes.data.requests : [];
      }
    } else {
      S.myApps = [];
      S.purchaseRequests = [];
    }
  }

  function renderSidebar() {
    const ws = activeWs();
    const installed = S.myApps.filter((m) => m.status === "installed");
    const pendingPr = S.purchaseRequests.filter((r) => r.status === "pending").length;
    const wsControl = S.signedIn && S.workspaces.length > 1
      ? `<select id="wsSwitcher" aria-label="Active Workspace">${S.workspaces
          .map((w) => `<option value="${esc(w.id)}" ${w.id === ws.id ? "selected" : ""}>${esc(w.name)}</option>`)
          .join("")}</select>`
      : `<b>${esc(ws.name)}</b>`;

    $("#side").innerHTML =
      `<div class="brand"><a href="/">open<b>AW</b></a><span class="badge">Store</span></div>` +
      `<div class="ws">${wsControl}<div class="sm mut">${S.signedIn ? esc(ws.description || "Private, only you") : "Sign in to install in your Workspace"}</div></div>` +
      `<button type="button" class="nav" data-go="store" ${S.view === "store" || S.view === "detail" ? 'aria-current="page"' : ""}>Browse apps</button>` +
      `<button type="button" class="nav" data-go="mine" ${S.view === "mine" ? 'aria-current="page"' : ""}>My apps${S.myApps.length ? ` (${S.myApps.length})` : ""}${pendingPr ? ` · ${pendingPr} req` : ""}</button>` +
      `<button type="button" class="nav" data-go="sell" ${S.view === "sell" ? 'aria-current="page"' : ""}>Sell an app (80/20)</button>` +
      `<div class="lab">Installed in Workspace</div>` +
      (installed.length
        ? installed
            .map(
              (m) =>
                `<button type="button" class="nav inst" data-use="${esc(m.app_slug)}" ${S.view === "use" && S.curSlug === m.app_slug ? 'aria-current="page"' : ""}>${ic(m, "s")}<span>${esc(m.name.split(",")[0])}</span></button>`
            )
            .join("")
        : `<div class="sm mut inst" style="padding:4px 10px">Nothing yet. Apps you get show up here.</div>`) +
      `<div class="side-foot" style="margin-top:auto;padding:12px 8px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:8px">` +
      (S.signedIn
        ? `<div class="sm mut">Signed in as <b>@${esc(S.user.login)}</b>${S.user && S.user.is_admin ? ' <span class="badge warn">Admin</span>' : ""}</div>`
        : `<a class="btn p" href="/auth/aitherium/start?next=${encodeURIComponent(location.pathname + location.search)}">Sign in with Aionyn</a>`) +
      `<a class="nav sm mut" href="/">← Back to openAW</a>` +
      `</div>`;
  }

  function bannerHtml() {
    if (!S.banner) return "";
    const cls = S.banner.kind === "err" ? "err" : S.banner.kind === "ok" ? "okbox" : "notice";
    return `<div class="${cls}" style="margin-bottom:18px" role="status">${esc(S.banner.text)}</div>`;
  }

  function renderStoreView() {
    setStep(0);
    return (
      bannerHtml() +
      `<div class="head"><h1>Apps for your Workspace</h1><p class="mut">Pick one. It installs in your Workspace and works only with the files and agents you allow.</p></div>` +
      `<div class="grid">` +
      S.apps
        .map((a) => {
          const inst = installedFor(a.slug);
          const isInstalled = inst && inst.status === "installed";
          const isLocked = inst && inst.status === "locked";
          const actionBtn = isInstalled
            ? `<button type="button" class="btn ok" data-use="${esc(a.slug)}" aria-label="Open ${esc(a.name)}">Open</button>`
            : `<button type="button" class="btn p" data-see="${esc(a.slug)}" aria-label="Get ${esc(a.name)}">${isLocked ? "Unlock app" : "Get this app"}</button>`;
          return (
            `<article class="app">` +
            `<div class="row">${ic(a)}<div><h3>${esc(a.name)}</h3>` +
            `${isInstalled ? '<span class="badge ok">Installed</span>' : isLocked ? '<span class="badge bad">Locked</span>' : ""}` +
            `${a.is_third_party ? ' <span class="badge warn">Seller app</span>' : ""}` +
            `</div></div>` +
            `<p class="mut">${esc(a.tagline)}</p>` +
            `<div class="row sp"><span class="price">${esc(a.price_label)}</span>${actionBtn}</div>` +
            `</article>`
          );
        })
        .join("") +
      `</div>` +
      `<div class="foot-links">` +
      `<a href="/#app=aithershop">Full AitherShop catalog (267 SKUs)</a>` +
      `<button type="button" class="link" style="margin:0;min-height:auto;padding:0" data-go="sell">Sell an app (80/20 rev-share)</button>` +
      `<a href="/terms.html">Terms &amp; Refunds</a>` +
      `<a href="/privacy.html">Privacy</a>` +
      `</div>`
    );
  }

  function renderDetailView() {
    const a = appBySlug(S.curSlug);
    if (!a) return renderStoreView();
    setStep(1);
    const ws = activeWs();
    const inst = installedFor(a.slug);
    const isInstalled = inst && inst.status === "installed";
    const scopes = S.dataScopes.filter((s) => (a.available_scopes || []).includes(s.id));

    return (
      bannerHtml() +
      `<button type="button" class="link" data-go="store">← Back to all apps</button>` +
      `<div class="two">` +
      `<div class="stack">` +
      `<div class="row">${ic(a, "l")}<div><h1>${esc(a.name)}</h1><div class="sm mut">${esc(a.category || "App")} · v${esc(a.version || "1.0.0")}${a.seller ? ` · by ${esc(a.seller.seller_name)}` : ""}</div></div></div>` +
      `<p style="font-size:18px">${esc(a.tagline)}</p>` +
      `<div><h2 style="margin-bottom:12px">What it does</h2><ul class="plain">${(a.does || []).map((d) => `<li>${esc(d)}</li>`).join("")}</ul></div>` +
      `<div><h2 style="margin-bottom:12px">Permissions &amp; data (nothing by default)</h2><ul class="plain">` +
      `<li>It sees <b>zero files</b> until you explicitly pick Workspace or per-file scopes (<code>file:...</code>).</li>` +
      `<li>Agents cannot use this app until you explicitly allow them, and every access check is logged.</li>` +
      `<li>Agents cannot spend money without Workspace owner approval.</li>` +
      `<li>Optional scopes you can toggle anytime: ${scopes.map((s) => esc(s.label)).join(", ")}.</li>` +
      `<li>You can remove it any time from <b>My apps</b>; your saved Workspace files stay intact.</li>` +
      `</ul></div>` +
      `</div>` +
      `<div class="box">` +
      `<div style="font:600 26px var(--serif)">${esc(a.price_label)}</div>` +
      `<p class="mut sm">Installs directly in <b style="color:var(--ink)">${esc(ws.name)}</b>. Ready to use right after confirmation.</p>` +
      (isInstalled
        ? `<button type="button" class="btn ok" data-use="${esc(a.slug)}">Open app</button>`
        : `<button type="button" class="btn p" data-buy="${esc(a.slug)}">${a.price_cents > 0 ? "Get this app" : "Get this app (Free)"}</button>`) +
      `<p class="sm mut">Payments processed by Stripe. Cancel or remove any time.</p>` +
      `</div>` +
      `</div>`
    );
  }

  function renderPermissionsAndActivityPanel(installId, app, currentGrants) {
    const draft = getDraftGrants(installId, currentGrants);
    const scopeMap = new Map(draft.data_scopes.map((d) => [d.data_scope, d.mode]));
    const agentMap = new Map(draft.agents.map((a) => [a.agent_id, a.mode]));
    const presetScopes = S.dataScopes.filter((s) => !app || !app.available_scopes || app.available_scopes.includes(s.id));
    const customFileScopes = draft.data_scopes.filter((d) => !S.dataScopes.some((s) => s.id === d.data_scope));
    const activity = S.activityByInstall[installId] || [];
    const lastCheck = S.lastCheckByInstall[installId] || null;
    const defaultTestScope = (draft.data_scopes[0] && draft.data_scopes[0].data_scope) || "file:q4-report.pdf";
    const defaultTestAgent = (draft.agents[0] && draft.agents[0].agent_id) || "lyra";

    return (
      `<div class="perm-panel" data-perm-panel="${esc(installId)}">` +
      `<div class="row sp wrap"><h3>Permissions &amp; Activity Log</h3><span class="sm mut">Fail-closed runtime enforcement · default deny</span></div>` +
      `<div class="field"><b>Workspace data scopes</b><p class="sm mut">Nothing is shared until you turn it on. Click to toggle read access.</p>` +
      `<div class="chips" role="group">` +
      presetScopes
        .map((s) => {
          const on = scopeMap.has(s.id);
          return `<button type="button" class="chip" data-draft-scope="${esc(s.id)}" data-inst="${esc(installId)}" aria-pressed="${on ? "true" : "false"}">${esc(s.label)}${on ? ` (${esc(scopeMap.get(s.id))})` : ""}</button>`;
        })
        .join("") +
      `</div></div>` +

      `<div class="field"><b>Per-file data scopes (<span class="mono">file:...</span>)</b><p class="sm mut">Grant an exact file, folder, or dataset (e.g. <span class="mono">file:q4-report.pdf</span>). Other files stay blocked.</p>` +
      `<div class="inline-form">` +
      `<input type="text" id="fileScopeInput_${esc(installId)}" placeholder="file:q4-report.pdf" value="file:q4-report.pdf" aria-label="Per-file data scope">` +
      `<select id="fileScopeMode_${esc(installId)}" aria-label="Per-file access mode"><option value="read">read</option><option value="write">write</option></select>` +
      `<button type="button" class="btn" data-add-file-scope="${esc(installId)}">+ Add file scope</button>` +
      `</div>` +
      `<div class="chips">` +
      (customFileScopes.length
        ? customFileScopes
            .map(
              (c) =>
                `<button type="button" class="chip mono" aria-pressed="true" data-remove-file-scope="${esc(c.data_scope)}" data-inst="${esc(installId)}" title="Click to remove">${esc(c.data_scope)} · ${esc(c.mode)} <span class="x">×</span></button>`
            )
            .join("")
        : `<span class="sm mut">No per-file scopes added yet.</span>`) +
      `</div></div>` +

      `<div class="field"><b>Allowed agents</b><p class="sm mut">Toggle agents allowed to invoke this app (<span class="mono">lyra</span>, <span class="mono">aither</span>, <span class="mono">atlas</span>, <span class="mono">demiurge</span>, …).</p>` +
      `<div class="chips" role="group">` +
      S.agents
        .map((ag) => {
          const on = agentMap.has(ag.id);
          return `<button type="button" class="chip" data-draft-agent="${esc(ag.id)}" data-inst="${esc(installId)}" aria-pressed="${on ? "true" : "false"}">${esc(ag.name)} · ${esc(ag.role)}${on ? ` (${esc(agentMap.get(ag.id))})` : ""}</button>`;
        })
        .join("") +
      `</div></div>` +

      `<div class="row wrap">` +
      `<button type="button" class="btn p" data-save-grants="${esc(installId)}">Save permissions</button>` +
      `<button type="button" class="btn" data-refresh-activity="${esc(installId)}">Refresh activity log</button>` +
      `</div>` +
      `<div id="grantStatus_${esc(installId)}" aria-live="polite"></div>` +

      `<div class="field" style="border-top:1px solid var(--line);padding-top:14px">` +
      `<b>Test live access check</b><p class="sm mut">Calls <span class="mono">POST /api/store/installs/${esc(installId)}/authorize</span> and writes an immutable audit row.</p>` +
      `<div class="inline-form">` +
      `<select id="testAgent_${esc(installId)}" aria-label="Agent to test">${S.agents
        .map((ag) => `<option value="${esc(ag.id)}" ${ag.id === defaultTestAgent ? "selected" : ""}>${esc(ag.name)} (${esc(ag.id)})</option>`)
        .join("")}</select>` +
      `<input type="text" id="testScope_${esc(installId)}" value="${esc(defaultTestScope)}" placeholder="file:q4-report.pdf or file:payroll.csv" aria-label="Data scope to test">` +
      `<select id="testAction_${esc(installId)}" aria-label="Action to test"><option value="read">read</option><option value="write">write</option><option value="execute">execute</option></select>` +
      `<button type="button" class="btn ok" data-test-authz="${esc(installId)}">Test access check</button>` +
      `</div>` +
      (lastCheck
        ? `<div class="${lastCheck.allowed ? "okbox" : "err"}" style="margin-top:8px">` +
          `<b>${lastCheck.allowed ? "200 ALLOW" : `${esc(lastCheck.status || 403)} DENY`}</b> — ` +
          `<span class="mono">${esc(lastCheck.agent_id)}</span> ${esc(lastCheck.action)} <span class="mono">${esc(lastCheck.data_scope)}</span> · reason: <span class="mono">${esc(lastCheck.reason)}</span>` +
          `</div>`
        : "") +
      `</div>` +

      `<div class="field">` +
      `<b>Chronological Activity Audit Log (${activity.length})</b>` +
      (activity.length
        ? `<div class="log-wrap"><table class="log-table"><thead><tr><th>Time</th><th>Agent</th><th>Data Scope</th><th>Action</th><th>Decision</th><th>Reason</th></tr></thead><tbody>` +
          activity
            .map(
              (e) =>
                `<tr>` +
                `<td class="mono sm mut">${esc(String(e.created_at || "").replace("T", " ").slice(0, 19))}</td>` +
                `<td class="mono">${esc(e.agent_id)}</td>` +
                `<td class="mono">${esc(e.data_scope)}</td>` +
                `<td class="mono">${esc(e.action)}</td>` +
                `<td><span class="badge ${e.decision === "allow" ? "ok" : "bad"}">${esc(e.decision)}</span></td>` +
                `<td class="mono sm mut">${esc(e.reason)}</td>` +
                `</tr>`
            )
            .join("") +
          `</tbody></table></div>`
        : `<p class="sm mut">No access checks recorded yet. Run a live access check above to see audit entries appear here.</p>`) +
      `</div>` +
      `</div>`
    );
  }

  function renderUseView() {
    const a = appBySlug(S.curSlug);
    if (!a) return renderStoreView();
    const ws = activeWs();
    const ld = S.launchData;

    if (!ld) {
      return `<div class="head"><h1>Opening ${esc(a.name)}…</h1><p class="mut">Verifying Workspace ownership on the server…</p></div>`;
    }
    if (!ld.ok) {
      setStep(1);
      return (
        `<button type="button" class="link" data-go="store">← Back to all apps</button>` +
        `<div class="box"><div class="row">${ic(a)}<h2>${esc(a.name)}</h2></div>` +
        `<div class="err" role="alert">${esc(ld.message || "You do not have active access to this app in this Workspace.")}</div>` +
        `<div class="row wrap">` +
        `<button type="button" class="btn p" data-buy="${esc(a.slug)}">Get this app (${esc(a.price_label)})</button>` +
        `<button type="button" class="btn" data-go="mine">View My apps</button>` +
        `</div></div>`
      );
    }

    setStep(4);
    const grants = Array.isArray(ld.access_grants) ? ld.access_grants : [];
    const externalLaunch = a.launch_url && !a.launch_url.startsWith("/store");

    return (
      bannerHtml() +
      `<div class="head"><div class="row sp wrap"><div class="row">${ic(a)}<div><h1>${esc(a.name)}</h1><p class="mut">Verified &amp; installed in ${esc(ws.name)} · v${esc((ld.install && ld.install.version) || a.version)}</p></div></div>` +
      `<div class="row wrap">` +
      (externalLaunch ? `<a class="btn ok" href="${esc(a.launch_url)}" ${/^https:\/\//.test(a.launch_url) ? 'target="_blank" rel="noopener noreferrer"' : ""}>Open ${esc(a.name)} →</a>` : "") +
      `<button type="button" class="btn" data-go="mine">My apps</button>` +
      `</div></div></div>` +
      renderPermissionsAndActivityPanel(ld.install.id, a, grants)
    );
  }

  function renderMineView() {
    setStep(S.myApps.some((m) => m.status === "installed") ? 4 : 0);
    const ws = activeWs();
    if (!S.signedIn) {
      return (
        `<div class="head"><h1>My apps</h1><p class="mut">Sign in to see what is installed in your Workspace, what it costs, and what it can touch.</p></div>` +
        `<div class="box" style="align-items:flex-start"><p>You are browsing signed out.</p>` +
        `<a class="btn p" href="/auth/aitherium/start?next=${encodeURIComponent("/store#mine")}">Sign in with Aionyn</a></div>`
      );
    }

    const scopeLabel = (id) => (S.dataScopes.find((s) => s.id === id) || { label: id }).label;
    const agentLabel = (id) => {
      const ag = S.agents.find((a) => a.id === id);
      return ag ? ag.name : id;
    };

    const pendingRequests = S.purchaseRequests.filter((r) => r.status === "pending");
    const prHtml = pendingRequests.length
      ? `<div class="box" style="margin-bottom:20px;border-color:var(--amber)">` +
        `<h2>Pending purchase approvals (${pendingRequests.length})</h2>` +
        `<p class="sm mut">Agents cannot buy apps without Workspace owner approval.</p>` +
        pendingRequests
          .map(
            (r) =>
              `<div class="row sp wrap" style="padding-top:10px;border-top:1px solid var(--line)">` +
              `<div><b>${esc(r.app_slug)}</b> · ${fmtMoney(r.amount_cents)} ${r.requested_by_agent_id ? `<span class="badge warn">Agent: ${esc(r.requested_by_agent_id)}</span>` : ""}` +
              `${r.reason ? `<div class="sm mut">${esc(r.reason)}</div>` : ""}</div>` +
              `<div class="row wrap">` +
              `<button type="button" class="btn ok" data-approve-pr="${esc(r.id)}">Approve</button>` +
              `<button type="button" class="btn bad" data-reject-pr="${esc(r.id)}">Reject</button>` +
              `</div></div>`
          )
          .join("") +
        `</div>`
      : "";

    return (
      bannerHtml() +
      `<div class="head"><h1>My apps</h1><p class="mut">Installed in <b>${esc(ws.name)}</b> — manage per-file permissions, agent access, live audit logs, and removals.</p></div>` +
      prHtml +
      (S.myApps.length
        ? S.myApps
            .map((m) => {
              const dsText = m.data_scopes && m.data_scopes.length
                ? m.data_scopes.map((d) => `${scopeLabel(d.data_scope)} (${d.mode})`).join(", ")
                : "no data access granted";
              const agText = m.agents && m.agents.length
                ? m.agents.map((a) => agentLabel(a.agent_id)).join(", ")
                : "none";
              const statusBadge = m.status === "installed"
                ? `<span class="badge ok">Active</span>`
                : `<span class="badge bad">Locked (${esc(m.entitlement_status || "locked")})</span>`;
              const isExpanded = S.expandedInstallId === m.install_id;
              const appObj = appBySlug(m.app_slug) || m;
              return (
                `<div class="tr">` +
                `<div class="row">${ic(m)}<div><b>${esc(m.name)}</b> ${statusBadge}<div class="sm mut">${esc(m.price_label)}${m.active_until ? ` · active through ${esc(m.active_until.slice(0, 10))}` : ""}</div></div></div>` +
                `<div class="sm mut">Can use: ${esc(dsText)}<br>Agents: ${esc(agText)}</div>` +
                `<div class="row wrap">` +
                `<button type="button" class="btn" data-toggle-perm-panel="${esc(m.install_id)}">${isExpanded ? "Hide Permissions & Log" : "Permissions & Activity"}</button>` +
                (m.status === "installed"
                  ? `<button type="button" class="btn ok" data-use="${esc(m.app_slug)}">Open</button>`
                  : `<button type="button" class="btn p" data-buy="${esc(m.app_slug)}">Renew</button>`) +
                `<button type="button" class="btn bad" data-rm="${esc(m.install_id)}" data-rm-name="${esc(m.name)}" data-rm-paid="${m.price_cents > 0 ? "1" : "0"}">Remove</button>` +
                `</div></div>` +
                (isExpanded ? renderPermissionsAndActivityPanel(m.install_id, appObj, m.access_grants) : "")
              );
            })
            .join("")
        : `<div class="box" style="align-items:flex-start"><p>No apps installed in ${esc(ws.name)} yet.</p><button type="button" class="btn p" data-go="store">Browse apps</button></div>`)
    );
  }

  function renderSellView() {
    setStep(0);
    if (!S.signedIn) {
      return (
        `<div class="head"><h1>Sell an app on openAW (80/20)</h1><p class="mut">Publish Workspace apps to the openAW Store and keep 80% of every sale via Stripe Connect.</p></div>` +
        `<div class="box" style="align-items:flex-start"><p>Sign in to submit an app, track review status, and view your 80/20 payout ledger.</p>` +
        `<a class="btn p" href="/auth/aitherium/start?next=${encodeURIComponent("/store#sell")}">Sign in with Aionyn</a></div>`
      );
    }

    const sum = S.sellerSummary || { total_gross_cents: 0, total_seller_cents: 0, total_platform_cents: 0, reversed_cents: 0, payout_count: 0 };

    return (
      bannerHtml() +
      `<div class="head"><h1>Sell an app (80/20)</h1><p class="mut">Submit your app for review. Once approved, it appears directly in the openAW App Store and automatically splits every paid order <b>80% to you / 20% platform</b>.</p></div>` +
      `<div class="stack">` +

      `<form id="sellerSubmitForm" class="box">` +
      `<h2>Submit an app for Store review</h2>` +
      `<div class="form-grid">` +
      `<div class="field"><label for="sellName"><b>App name</b></label><input id="sellName" required placeholder="Contract Copilot"></div>` +
      `<div class="field"><label for="sellSlug"><b>Slug (URL id)</b></label><input id="sellSlug" required placeholder="contract-copilot" pattern="[a-z0-9][a-z0-9-]{2,48}"></div>` +
      `<div class="field"><label for="sellCategory"><b>Category</b></label><input id="sellCategory" value="Community" placeholder="Legal, Finance, DevTools"></div>` +
      `<div class="field"><label for="sellBilling"><b>Billing interval</b></label><select id="sellBilling"><option value="monthly">Monthly subscription</option><option value="one_time">One-time purchase</option><option value="free">Free</option></select></div>` +
      `<div class="field"><label for="sellPriceUsd"><b>Price (USD)</b></label><input id="sellPriceUsd" type="number" min="0" max="10000" step="0.01" value="29.00"></div>` +
      `<div class="field"><label for="sellConnect"><b>Stripe Connect Account ID (optional)</b></label><input id="sellConnect" placeholder="acct_1Example12345"></div>` +
      `</div>` +
      `<div class="field"><label for="sellTagline"><b>Plain-English tagline</b></label><input id="sellTagline" required placeholder="Reviews vendor contracts and flags renewal traps in seconds."></div>` +
      `<div class="field"><label for="sellLaunch"><b>HTTPS Launch URL</b></label><input id="sellLaunch" type="url" required placeholder="https://app.example.com/openaw-launch"></div>` +
      `<div class="field"><label for="sellDesc"><b>What it does (one bullet per line)</b></label><textarea id="sellDesc" rows="3" placeholder="Reads only the contract PDFs you pick&#10;Highlights indemnity and auto-renewal clauses&#10;Exports redline notes back to your Workspace"></textarea></div>` +
      `<div><b>Requested optional permissions</b><div class="chips" style="margin-top:8px">` +
      S.dataScopes
        .map(
          (s) =>
            `<label class="chk" style="padding:4px 8px;border:1px solid var(--line);border-radius:10px"><input type="checkbox" class="sellPerm" value="${esc(s.id)}"><span>${esc(s.label)}</span></label>`
        )
        .join("") +
      `</div></div>` +
      `<div class="row wrap"><button type="submit" class="btn p">Submit for review (80/20)</button><span class="sm mut">New submissions enter <span class="mono">pending_review</span> until approved.</span></div>` +
      `<div id="sellerFormStatus" aria-live="polite"></div>` +
      `</form>` +

      `<div class="box">` +
      `<div class="row sp wrap"><h2>${S.sellerIsAdmin ? "Seller Submissions & Admin Review Queue" : "Your Submissions"} (${S.sellerSubmissions.length})</h2>` +
      `<button type="button" class="btn" data-refresh-sell>Refresh</button></div>` +
      (S.sellerSubmissions.length
        ? `<div class="log-wrap"><table class="log-table"><thead><tr><th>App</th><th>Price</th><th>Launch URL</th><th>Status</th><th>Split</th>${S.sellerIsAdmin ? "<th>Admin Review</th>" : ""}</tr></thead><tbody>` +
          S.sellerSubmissions
            .map((sub) => {
              const bCls = sub.status === "approved" ? "ok" : sub.status === "rejected" || sub.status === "suspended" ? "bad" : "warn";
              return (
                `<tr>` +
                `<td><b>${esc(sub.name)}</b><div class="mono sm mut">${esc(sub.slug)} · ${esc(sub.seller_name)}</div></td>` +
                `<td class="mono">${sub.price_cents > 0 ? fmtMoney(sub.price_cents) : "Free"}<div class="sm mut">${esc(sub.billing_interval)}</div></td>` +
                `<td class="mono sm"><a href="${esc(sub.launch_url)}" target="_blank" rel="noopener noreferrer">${esc(sub.launch_url)}</a></td>` +
                `<td><span class="badge ${bCls}">${esc(sub.status)}</span>${sub.review_notes ? `<div class="sm mut">${esc(sub.review_notes)}</div>` : ""}</td>` +
                `<td class="mono">${esc(sub.rev_share_seller_pct)}/${esc(sub.rev_share_platform_pct)}</td>` +
                (S.sellerIsAdmin
                  ? `<td><div class="row wrap">` +
                    (sub.status !== "approved" ? `<button type="button" class="btn ok" style="min-height:34px;padding:4px 10px" data-review-sub="${esc(sub.id)}" data-decision="approve">Approve</button>` : "") +
                    (sub.status !== "rejected" ? `<button type="button" class="btn bad" style="min-height:34px;padding:4px 10px" data-review-sub="${esc(sub.id)}" data-decision="reject">Reject</button>` : "") +
                    `</div></td>`
                  : "") +
                `</tr>`
              );
            })
            .join("") +
          `</tbody></table></div>`
        : `<p class="sm mut">No app submissions yet.</p>`) +
      `</div>` +

      `<div class="box">` +
      `<h2>80/20 Stripe Connect Payout Ledger</h2>` +
      `<div class="kpi-row">` +
      `<div class="kpi"><span class="sm mut">Gross sales</span><b>${fmtMoney(sum.total_gross_cents)}</b></div>` +
      `<div class="kpi"><span class="sm mut">Your 80% share</span><b style="color:var(--ok)">${fmtMoney(sum.total_seller_cents)}</b></div>` +
      `<div class="kpi"><span class="sm mut">Platform 20%</span><b>${fmtMoney(sum.total_platform_cents)}</b></div>` +
      `<div class="kpi"><span class="sm mut">Reversed / Refunded</span><b style="color:var(--bad)">${fmtMoney(sum.reversed_cents)}</b></div>` +
      `</div>` +
      (S.sellerPayouts.length
        ? `<div class="log-wrap"><table class="log-table"><thead><tr><th>Date</th><th>Order</th><th>App</th><th>Gross</th><th>Seller (80%)</th><th>Platform (20%)</th><th>Status</th></tr></thead><tbody>` +
          S.sellerPayouts
            .map(
              (pay) =>
                `<tr>` +
                `<td class="mono sm mut">${esc(String(pay.created_at || "").slice(0, 10))}</td>` +
                `<td class="mono">${esc(pay.order_id)}</td>` +
                `<td class="mono">${esc(pay.app_slug)}</td>` +
                `<td class="mono">${fmtMoney(pay.gross_cents)}</td>` +
                `<td class="mono" style="color:var(--ok)">${fmtMoney(pay.seller_cents)}</td>` +
                `<td class="mono mut">${fmtMoney(pay.platform_cents)}</td>` +
                `<td><span class="badge ${pay.status === "transferred" ? "ok" : pay.status === "reversed" ? "bad" : "warn"}">${esc(pay.status)}</span></td>` +
                `</tr>`
            )
            .join("") +
          `</tbody></table></div>`
        : `<p class="sm mut">No paid orders recorded yet. Every completed Stripe order for your approved apps appears here automatically.</p>`) +
      `</div>` +
      `</div>`
    );
  }

  function renderMain(focusMain = false) {
    renderSidebar();
    const m = $("#main");
    if (S.view === "detail") m.innerHTML = renderDetailView();
    else if (S.view === "use") m.innerHTML = renderUseView();
    else if (S.view === "mine") m.innerHTML = renderMineView();
    else if (S.view === "sell") m.innerHTML = renderSellView();
    else m.innerHTML = renderStoreView();
    if (focusMain) {
      m.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  async function show(view, slug = null) {
    S.view = view;
    S.curSlug = slug;
    if (view === "mine") {
      history.replaceState(null, "", "/store#mine");
    } else if (view === "sell") {
      history.replaceState(null, "", "/store#sell");
      await loadSellerData();
    } else if (view === "detail" && slug) {
      history.replaceState(null, "", `/store?app=${encodeURIComponent(slug)}`);
    } else if (view === "use" && slug) {
      history.replaceState(null, "", `/store?view=use&app=${encodeURIComponent(slug)}`);
    } else {
      history.replaceState(null, "", "/store");
    }
    renderMain(true);
  }

  async function openAppLaunch(slug) {
    S.view = "use";
    S.curSlug = slug;
    S.launchData = null;
    renderMain(true);
    if (!S.signedIn) {
      S.launchData = { ok: false, message: "Sign in to open apps installed in your Workspace." };
      renderMain(false);
      return;
    }
    const qs = S.workspaceId ? `?workspace_id=${encodeURIComponent(S.workspaceId)}` : "";
    const res = await api("GET", `/api/store/apps/${encodeURIComponent(slug)}/launch${qs}`);
    if (res.ok && res.data && res.data.ok) {
      S.launchData = res.data;
      if (res.data.install && res.data.install.id) {
        initDraftGrants(res.data.install.id, res.data.access_grants);
        await loadActivity(res.data.install.id);
      }
    } else {
      S.launchData = {
        ok: false,
        message: (res.data && res.data.error && res.data.error.message) || "Access check failed.",
      };
    }
    renderMain(false);
  }

  function openGetDialog(slug, errMsg = "") {
    const a = appBySlug(slug);
    if (!a) return;
    if (!S.signedIn) {
      location.href = `/auth/aitherium/start?next=${encodeURIComponent(`/store?app=${slug}`)}`;
      return;
    }
    setStep(a.price_cents > 0 ? 2 : 1);
    const scopes = S.dataScopes.filter((s) => (a.available_scopes || []).includes(s.id));
    D.dataset.slug = slug;
    D.innerHTML =
      `<form method="dialog" class="sheet">` +
      `<div class="row">${ic(a)}<h2 id="dt">${a.price_cents > 0 ? "Get" : "Install"} ${esc(a.name)}</h2></div>` +
      (errMsg ? `<div class="err" role="alert">${esc(errMsg)}</div>` : "") +
      `<div class="field"><label for="dlgWs"><b>Install in Workspace</b></label>` +
      `<select id="dlgWs">${S.workspaces
        .map((w) => `<option value="${esc(w.id)}" ${w.id === S.workspaceId ? "selected" : ""}>${esc(w.name)} (${esc(w.role)})</option>`)
        .join("")}</select></div>` +
      `<div><b>Let it use (optional — nothing shared by default)</b>` +
      scopes
        .map(
          (s) =>
            `<label class="chk"><input type="checkbox" class="pd" value="${esc(s.id)}"><span>${esc(s.label)}<br><span class="sm mut">${esc(s.description)}</span></span></label>`
        )
        .join("") +
      `</div>` +
      `<div><b>Allow agents to use it (optional)</b>` +
      S.agents
        .filter((ag) => (a.recommended_agents || []).includes(ag.id))
        .map(
          (ag) =>
            `<label class="chk"><input type="checkbox" class="pa" value="${esc(ag.id)}"><span>${esc(ag.name)}<br><span class="sm mut">${esc(ag.role)}</span></span></label>`
        )
        .join("") +
      `</div>` +
      (a.price_cents > 0
        ? `<div class="total"><div class="row sp"><b>Total today</b><b>$${(a.price_cents / 100).toFixed(2)}</b></div>` +
          `<p class="sm mut">${a.billing_mode === "monthly" ? `Then ${esc(a.price_label)} until you cancel in My apps.` : "One-time purchase."} Stripe handles payment &amp; tax. openAW never sees your card.</p></div>`
        : `<p class="sm mut">Free — installs straight into your Workspace with zero payment needed.</p>`) +
      `<button type="button" class="btn p" data-confirm-get>${a.price_cents > 0 ? `Continue to payment (${esc(a.price_label)})` : "Install free in Workspace"}</button>` +
      `<button type="button" class="btn" data-close-dlg>Not now</button>` +
      `</form>`;
    if (!D.open) D.showModal();
  }

  async function executeGet() {
    const slug = D.dataset.slug;
    const a = appBySlug(slug);
    if (!a) return;
    const workspace_id = ($("#dlgWs") && $("#dlgWs").value) || S.workspaceId;
    const data_scopes = [...D.querySelectorAll(".pd:checked")].map((el) => ({ data_scope: el.value, mode: "read" }));
    const agents = [...D.querySelectorAll(".pa:checked")].map((el) => ({ agent_id: el.value, mode: "read" }));

    D.innerHTML =
      `<div class="sheet"><h2 id="dt">Setting up ${esc(a.name)}</h2>` +
      `<ul class="prog"><li class="on"><i>✓</i>Checking Workspace permissions</li><li><i>2</i>${a.price_cents > 0 ? "Opening Stripe checkout" : "Installing in your Workspace"}</li></ul>` +
      `<p class="sm mut">One moment…</p></div>`;

    if (a.price_cents === 0) {
      const res = await api("POST", "/api/store/install", { app_slug: slug, workspace_id, data_scopes, agents });
      if (!res.ok || !res.data || !res.data.ok) {
        const msg = (res.data && res.data.error && res.data.error.message) || "Install failed. Please try again.";
        openGetDialog(slug, msg);
        return;
      }
      S.workspaceId = workspace_id;
      await loadStoreData();
      setStep(4);
      announce(`${a.name} is installed in your Workspace`);
      D.innerHTML =
        `<div class="sheet"><h2 id="dt">${esc(a.name)} is ready</h2>` +
        `<p>It is installed in <b>${esc(activeWs().name)}</b> now.</p>` +
        `<button type="button" class="btn p" data-use="${esc(slug)}">Open app</button>` +
        `<button type="button" class="btn" data-close-dlg>Keep browsing</button></div>`;
      renderMain(false);
      return;
    }

    const res = await api("POST", "/api/store/checkout", { app_slug: slug, workspace_id, data_scopes, agents });
    if (!res.ok || !res.data || !res.data.ok) {
      const msg = (res.data && res.data.error && res.data.error.message) || "Could not start checkout. You were not charged.";
      openGetDialog(slug, msg);
      return;
    }
    if (res.data.checkout_mode === "stripe_checkout" && res.data.checkout_url) {
      location.href = res.data.checkout_url;
      return;
    }
    D.innerHTML =
      `<div class="sheet"><h2 id="dt">Complete payment for ${esc(a.name)}</h2>` +
      `<p class="sm mut">Order <code>${esc(res.data.order && res.data.order.id)}</code> is staged for <b>${esc(activeWs().name)}</b>. Continue on AitherShop to complete Stripe checkout — your Workspace unlocks automatically as soon as Stripe confirms payment.</p>` +
      `<a class="btn p" href="${esc(res.data.checkout_url || a.shop_url)}" target="_blank" rel="noopener noreferrer">Pay on AitherShop (${esc(a.price_label)}) ↗</a>` +
      `<button type="button" class="btn" data-close-dlg>Close</button></div>`;
  }

  async function pollPostCheckout(orderId, slug) {
    setStep(3);
    S.banner = { kind: "info", text: "Confirming payment and installing in your Workspace… You can close this tab and it will still finish." };
    renderMain(false);
    for (let i = 0; i < 8; i++) {
      const res = await api("GET", `/api/store/orders/${encodeURIComponent(orderId)}`);
      if (res.ok && res.data && res.data.install && res.data.install.status === "installed") {
        await loadStoreData();
        S.banner = { kind: "ok", text: "Payment confirmed! Your app is installed and ready in your Workspace." };
        await openAppLaunch(slug);
        return;
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
    await loadStoreData();
    S.banner = { kind: "info", text: "Payment is still finalizing with Stripe. Refresh My apps in a moment — your install completes automatically." };
    await show("mine");
  }

  function openRemoveDialog(installId, appName, isPaid) {
    D.dataset.rmId = installId;
    D.innerHTML =
      `<div class="sheet"><h2 id="dt">Remove ${esc(appName)}?</h2>` +
      `<p>It loses access to your Workspace files and agents right away.${isPaid ? " Your recurring subscription stops too, so you will not be billed again." : ""} Work you saved stays in your Workspace.</p>` +
      `<button type="button" class="btn bad" data-confirm-rm>Remove app</button>` +
      `<button type="button" class="btn" data-close-dlg>Keep it</button></div>`;
    D.showModal();
  }

  document.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const d = btn.dataset;

    if (d.go) {
      S.banner = null;
      await show(d.go);
    } else if (d.see) {
      S.banner = null;
      await show("detail", d.see);
    } else if (d.use) {
      if (D.open) D.close();
      await openAppLaunch(d.use);
    } else if (d.buy) {
      openGetDialog(d.buy);
    } else if ("confirmGet" in d) {
      await executeGet();
    } else if ("closeDlg" in d) {
      D.close();
      renderMain(false);
    } else if (d.togglePermPanel) {
      const id = d.togglePermPanel;
      if (S.expandedInstallId === id) {
        S.expandedInstallId = null;
        renderMain(false);
      } else {
        S.expandedInstallId = id;
        const m = S.myApps.find((x) => x.install_id === id);
        if (m) initDraftGrants(id, m.access_grants);
        await loadActivity(id);
        renderMain(false);
      }
    } else if (d.draftScope && d.inst) {
      const draft = getDraftGrants(d.inst, []);
      const idx = draft.data_scopes.findIndex((x) => x.data_scope === d.draftScope);
      if (idx >= 0) draft.data_scopes.splice(idx, 1);
      else draft.data_scopes.push({ data_scope: d.draftScope, mode: "read" });
      renderMain(false);
    } else if (d.addFileScope) {
      const instId = d.addFileScope;
      const inp = $(`#fileScopeInput_${instId}`);
      const modeSel = $(`#fileScopeMode_${instId}`);
      const raw = String((inp && inp.value) || "").trim();
      const scope = /^(file|folder|dataset):/.test(raw) ? raw : raw ? `file:${raw}` : "";
      const mode = (modeSel && modeSel.value) === "write" ? "write" : "read";
      if (!scope) return;
      const draft = getDraftGrants(instId, []);
      const existing = draft.data_scopes.find((x) => x.data_scope === scope);
      if (existing) existing.mode = mode;
      else draft.data_scopes.push({ data_scope: scope, mode });
      renderMain(false);
    } else if (d.removeFileScope && d.inst) {
      const draft = getDraftGrants(d.inst, []);
      draft.data_scopes = draft.data_scopes.filter((x) => x.data_scope !== d.removeFileScope);
      renderMain(false);
    } else if (d.draftAgent && d.inst) {
      const draft = getDraftGrants(d.inst, []);
      const idx = draft.agents.findIndex((x) => x.agent_id === d.draftAgent);
      if (idx >= 0) draft.agents.splice(idx, 1);
      else draft.agents.push({ agent_id: d.draftAgent, mode: "read" });
      renderMain(false);
    } else if (d.saveGrants) {
      const instId = d.saveGrants;
      const draft = getDraftGrants(instId, []);
      const res = await api("PUT", `/api/store/installs/${encodeURIComponent(instId)}/grants`, {
        data_scopes: draft.data_scopes,
        agents: draft.agents,
      });
      if (res.ok && res.data && res.data.ok) {
        initDraftGrants(instId, res.data.access_grants);
        await loadStoreData();
        if (S.launchData && S.launchData.install && S.launchData.install.id === instId) {
          S.launchData.access_grants = res.data.access_grants;
        }
        renderMain(false);
        const statusEl = $(`#grantStatus_${instId}`);
        if (statusEl) statusEl.innerHTML = `<div class="okbox">Permissions saved for this Workspace.</div>`;
        announce("Permissions saved");
      } else {
        const statusEl = $(`#grantStatus_${instId}`);
        if (statusEl) statusEl.innerHTML = `<div class="err">${esc((res.data && res.data.error && res.data.error.message) || "Could not save permissions.")}</div>`;
      }
    } else if (d.testAuthz) {
      const instId = d.testAuthz;
      const agent_id = ($(`#testAgent_${instId}`) && $(`#testAgent_${instId}`).value) || "lyra";
      const data_scope = String(($(`#testScope_${instId}`) && $(`#testScope_${instId}`).value) || "").trim();
      const action = ($(`#testAction_${instId}`) && $(`#testAction_${instId}`).value) || "read";
      const res = await api("POST", `/api/store/installs/${encodeURIComponent(instId)}/authorize`, {
        agent_id,
        data_scope,
        action,
      });
      S.lastCheckByInstall[instId] = {
        status: res.status,
        allowed: Boolean(res.ok && res.data && res.data.allowed),
        agent_id,
        data_scope,
        action,
        reason:
          (res.data && (res.data.reason || (res.data.error && (res.data.error.reason || res.data.error.code)))) ||
          (res.ok ? "allow" : "access_denied"),
      };
      await loadActivity(instId);
      renderMain(false);
    } else if (d.refreshActivity) {
      await loadActivity(d.refreshActivity);
      renderMain(false);
    } else if (d.approvePr || d.rejectPr) {
      const prId = d.approvePr || d.rejectPr;
      const action = d.approvePr ? "approve" : "reject";
      const res = await api("POST", `/api/store/purchase-requests/${encodeURIComponent(prId)}/${action}`, {});
      await loadStoreData();
      if (res.ok && res.data && res.data.ok) {
        S.banner = { kind: "ok", text: action === "approve" ? "Purchase request approved by Workspace owner." : "Purchase request rejected." };
      } else {
        S.banner = { kind: "err", text: (res.data && res.data.error && res.data.error.message) || "Could not update purchase request." };
      }
      renderMain(false);
    } else if (d.reviewSub && d.decision) {
      const res = await api("POST", `/api/store/sellers/submissions/${encodeURIComponent(d.reviewSub)}/review`, {
        decision: d.decision,
        notes: d.decision === "approve" ? "Approved in Store review queue" : "Rejected in Store review queue",
      });
      await Promise.all([loadStoreData(), loadSellerData()]);
      S.banner = res.ok
        ? { kind: "ok", text: `Submission ${d.decision === "approve" ? "approved and published to Store" : "rejected"}.` }
        : { kind: "err", text: (res.data && res.data.error && res.data.error.message) || "Review action failed." };
      renderMain(false);
    } else if ("refreshSell" in d) {
      await loadSellerData();
      renderMain(false);
    } else if (d.rm) {
      openRemoveDialog(d.rm, d.rmName || "this app", d.rmPaid === "1");
    } else if ("confirmRm" in d) {
      const installId = D.dataset.rmId;
      const res = await api("DELETE", `/api/store/installs/${encodeURIComponent(installId)}`);
      D.close();
      if (res.ok && res.data && res.data.ok) {
        if (S.expandedInstallId === installId) S.expandedInstallId = null;
        await loadStoreData();
        S.banner = { kind: "ok", text: res.data.message || "App removed from your Workspace." };
        await show("mine");
      } else {
        S.banner = { kind: "err", text: (res.data && res.data.error && res.data.error.message) || "Could not remove app." };
        renderMain(false);
      }
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target && e.target.id === "sellerSubmitForm") {
      e.preventDefault();
      const billing_interval = $("#sellBilling").value;
      const priceUsd = Math.max(0, Number($("#sellPriceUsd").value || 0));
      const price_cents = billing_interval === "free" ? 0 : Math.round(priceUsd * 100);
      const requested_permissions = [...document.querySelectorAll(".sellPerm:checked")].map((el) => el.value);
      const payload = {
        name: $("#sellName").value.trim(),
        slug: $("#sellSlug").value.trim().toLowerCase(),
        category: $("#sellCategory").value.trim() || "Community",
        billing_interval,
        price_cents,
        stripe_connect_account_id: $("#sellConnect").value.trim(),
        tagline: $("#sellTagline").value.trim(),
        launch_url: $("#sellLaunch").value.trim(),
        description: $("#sellDesc").value.trim(),
        requested_permissions,
      };
      const res = await api("POST", "/api/store/sellers/submit", payload);
      const st = $("#sellerFormStatus");
      if (res.ok && res.data && res.data.ok) {
        await loadSellerData();
        S.banner = { kind: "ok", text: `Submitted "${payload.name}" (${payload.slug}) for Store review.` };
        renderMain(false);
      } else if (st) {
        st.innerHTML = `<div class="err">${esc((res.data && res.data.error && res.data.error.message) || "Submission failed.")}</div>`;
      }
    }
  });

  document.addEventListener("change", async (e) => {
    if (e.target && e.target.id === "wsSwitcher") {
      S.workspaceId = e.target.value;
      S.expandedInstallId = null;
      await loadStoreData();
      renderMain(false);
    }
  });

  async function init() {
    await loadStoreData();
    const params = new URLSearchParams(location.search);
    const checkout = params.get("checkout");
    const orderId = params.get("order_id");
    const appSlug = params.get("app");
    const viewParam = params.get("view");

    if (checkout === "canceled") {
      S.banner = { kind: "err", text: "Checkout was canceled. You were not charged and nothing was installed. Try again whenever you are ready." };
      await show(appSlug ? "detail" : "store", appSlug || null);
      return;
    }
    if (checkout === "success" && orderId && appSlug) {
      await pollPostCheckout(orderId, appSlug);
      return;
    }
    if (location.hash === "#sell" || viewParam === "sell") {
      await show("sell");
      return;
    }
    if (location.hash === "#mine" || location.hash === "#my-apps" || viewParam === "mine") {
      await show("mine");
      return;
    }
    if (viewParam === "use" && appSlug) {
      await openAppLaunch(appSlug);
      return;
    }
    if (appSlug && appBySlug(appSlug)) {
      await show("detail", appSlug);
      return;
    }
    renderMain(false);
  }

  init();
})();
