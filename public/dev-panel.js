/* openAW Obsidian Workspace Engineering & Repos Console — Repos · Issues & PRs · Collaborators · Previews · Mesh
 * Strict-CSP safe (zero inline handlers, zero innerHTML, zero hardcoded hex colors), zero-overflow responsive layout.
 * Exposes window.OpenAWDevPanel.mount(container, slug, opts)
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-dev-panel-styles-v5";

  function safeHttpsUrl(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    try {
      var u = new URL(s);
      if (u.protocol === "https:") return u.href;
    } catch (_) {}
    return "";
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === "className") node.className = String(v);
        else if (k === "text") node.textContent = String(v);
        else if (k === "value") node.value = String(v);
        else if (k === "checked") node.checked = Boolean(v);
        else if (k.indexOf("on") === 0 && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, v === true ? "" : String(v));
        }
      }
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c === undefined || c === null || c === false) continue;
        node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
      }
    }
    return node;
  }

  function ensureStyles() {
    ["openaw-dev-panel-styles", "openaw-dev-panel-styles-v2", "openaw-dev-panel-styles-v3", "openaw-dev-panel-styles-v4"].forEach(function (id) {
      var prev = document.getElementById(id);
      if (prev) prev.remove();
    });
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".oaw-eng{box-sizing:border-box;width:100%;max-width:100%;min-width:0;padding:18px 20px 36px;color:var(--ink);font-family:var(--font,Inter,system-ui,-apple-system,sans-serif);overflow-x:hidden}",
      ".oaw-eng *,.oaw-eng *::before,.oaw-eng *::after{box-sizing:border-box;min-width:0}",
      ".oaw-eng-hero{background:var(--sheet,var(--surface));border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin-bottom:14px;display:flex;flex-direction:column;gap:12px}",
      ".oaw-eng-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}",
      ".oaw-eng-kicker{font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.09em;color:var(--accent);margin-bottom:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".oaw-eng-title{margin:0;font-size:18px;font-weight:750;letter-spacing:-0.02em;color:var(--ink);display:flex;align-items:center;gap:8px;flex-wrap:wrap;overflow-wrap:anywhere}",
      ".oaw-eng-sub{margin:4px 0 0;color:var(--muted);font-size:12.5px;line-height:1.45;max-width:78ch}",
      ".oaw-eng-jumps{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--line)}",
      ".oaw-eng-jump{appearance:none;border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--ink);border-radius:999px;padding:5px 11px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;text-decoration:none;white-space:nowrap;transition:border-color .12s,background .12s,color .12s}",
      ".oaw-eng-jump:hover{border-color:var(--accent);background:var(--accent-soft);color:var(--accent);text-decoration:none}",
      ".oaw-eng-jump.is-pri{border-color:var(--accent);background:var(--accent-soft);color:var(--accent)}",
      ".oaw-eng-seg{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:5px;border-radius:11px;background:var(--paper,var(--bg));border:1px solid var(--line);margin-bottom:16px}",
      ".oaw-eng-tab{appearance:none;border:1px solid transparent;background:transparent;color:var(--muted);padding:7px 12px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:background .12s,color .12s,border-color .12s}",
      ".oaw-eng-tab:hover{color:var(--ink);background:var(--hover)}",
      ".oaw-eng-tab.is-on{background:var(--active,var(--accent-soft));color:var(--accent);border-color:var(--accent)}",
      ".oaw-eng-ct{font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10.5px;padding:1px 6px;border-radius:999px;background:var(--surface-2,var(--side));color:var(--muted)}",
      ".oaw-eng-tab.is-on .oaw-eng-ct{background:var(--accent-soft);color:var(--accent)}",
      ".oaw-eng-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:16px}",
      "@media(max-width:860px){.oaw-eng-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      ".oaw-eng-kpi{background:var(--sheet,var(--surface));border:1px solid var(--line);border-radius:10px;padding:11px 13px}",
      ".oaw-eng-kpi-l{font-family:var(--mono,'JetBrains Mono',monospace);font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);display:block}",
      ".oaw-eng-kpi-v{font-size:19px;font-weight:750;margin-top:3px;display:block;color:var(--ink)}",
      ".oaw-eng-kpi-v.is-ok{color:var(--ok,var(--accent));font-family:var(--mono,'JetBrains Mono',monospace);font-size:13px;margin-top:7px}",
      ".oaw-eng-panel{background:var(--sheet,var(--surface));border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px}",
      ".oaw-eng-phead{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--line)}",
      ".oaw-eng-phead h4{margin:0;font-size:14px;font-weight:700;color:var(--ink);display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".oaw-eng-subhead{font-family:var(--mono,'JetBrains Mono',monospace);font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin:12px 0 8px;display:block}",
      ".oaw-eng-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".oaw-eng-btn{appearance:none;border:1px solid var(--line);background:var(--surface-2,var(--side));color:var(--ink);border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px;text-decoration:none;white-space:nowrap}",
      ".oaw-eng-btn:hover{border-color:var(--accent);background:var(--hover);text-decoration:none}",
      ".oaw-eng-btn:disabled{opacity:.55;cursor:not-allowed}",
      ".oaw-eng-btn-pri{background:var(--accent);color:var(--accent-ink,var(--on-accent));border-color:var(--accent);font-weight:700}",
      ".oaw-eng-btn-pri:hover{filter:brightness(1.08);background:var(--accent);color:var(--accent-ink,var(--on-accent))}",
      ".oaw-eng-btn-ghost{background:transparent;border-color:var(--line);color:var(--muted)}",
      ".oaw-eng-btn-ghost:hover{color:var(--ink);border-color:var(--accent)}",
      ".oaw-eng-btn-danger{background:var(--danger-soft,var(--accent-soft));color:var(--danger,var(--err));border-color:var(--danger,var(--err))}",
      ".oaw-eng-btn-danger:hover{filter:brightness(1.1)}",
      ".oaw-eng-btn-sm{padding:5px 9px;font-size:11.5px;border-radius:7px}",
      ".oaw-eng-drawer{background:var(--paper,var(--bg));border:1px solid var(--accent);border-radius:10px;padding:14px;margin-bottom:14px}",
      ".oaw-eng-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}",
      "@media(max-width:740px){.oaw-eng-form{grid-template-columns:minmax(0,1fr)}}",
      ".oaw-eng-span2{grid-column:1 / -1}",
      ".oaw-eng-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--muted)}",
      ".oaw-eng-input,.oaw-eng-select{width:100%;max-width:100%;background:var(--surface-2,var(--side));color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12.5px}",
      ".oaw-eng-input:focus,.oaw-eng-select:focus{outline:none;border-color:var(--accent)}",
      ".oaw-eng-checks{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr));gap:7px;margin-top:4px}",
      ".oaw-eng-check{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:8px;background:var(--sheet,var(--surface));border:1px solid var(--line);cursor:pointer;font-size:12px;color:var(--ink)}",
      ".oaw-eng-check input{margin-top:2px;accent-color:var(--accent);flex:none}",
      ".oaw-eng-check small{display:block;font-family:var(--mono,'JetBrains Mono',monospace);font-size:10.5px;color:var(--muted);margin-top:2px}",
      ".oaw-eng-list{display:flex;flex-direction:column;gap:8px}",
      ".oaw-eng-row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:11px 13px;border-radius:9px;background:var(--paper,var(--bg));border:1px solid var(--line)}",
      ".oaw-eng-row-main{flex:1 1 220px;min-width:0}",
      ".oaw-eng-name{font-size:13.5px;font-weight:650;color:var(--ink);display:flex;align-items:center;gap:7px;flex-wrap:wrap;overflow-wrap:anywhere}",
      ".oaw-eng-name a{color:var(--ink);text-decoration:none}",
      ".oaw-eng-name a:hover{color:var(--accent);text-decoration:underline}",
      ".oaw-eng-name a.oaw-eng-pill{color:var(--accent);text-decoration:none}",
      ".oaw-eng-name a.oaw-eng-pill-ok{color:var(--ok,var(--accent))}",
      ".oaw-eng-name a.oaw-eng-pill:hover{filter:brightness(1.12);text-decoration:none}",
      ".oaw-eng-meta{font-family:var(--mono,'JetBrains Mono',monospace);font-size:11.5px;color:var(--muted);margin-top:3px;word-break:break-word}",
      ".oaw-eng-desc{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.45;overflow-wrap:anywhere}",
      ".oaw-eng-pills{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}",
      ".oaw-eng-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;font-family:var(--mono,'JetBrains Mono',monospace);font-size:10.5px;background:var(--accent-soft);color:var(--accent);border:1px solid var(--line)}",
      ".oaw-eng-pill-ok{background:var(--ok-soft,var(--accent-soft));color:var(--ok,var(--accent));border-color:var(--ok,var(--accent))}",
      ".oaw-eng-pill-warn{background:var(--gold-soft,var(--accent-soft));color:var(--gold,var(--warn,var(--accent)));border-color:var(--gold,var(--warn,var(--accent)))}",
      ".oaw-eng-pill-muted{background:var(--surface-2,var(--side));color:var(--muted);border-color:var(--line)}",
      ".oaw-eng-pill-bad{background:var(--danger-soft,var(--accent-soft));color:var(--danger,var(--err));border-color:var(--danger,var(--err))}",
      ".oaw-eng-filterbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}",
      ".oaw-eng-repo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr));gap:8px;max-height:260px;overflow:auto;margin-top:8px}",
      ".oaw-eng-repo-card{text-align:left;padding:10px 11px;border-radius:10px;cursor:pointer;border:1.5px solid var(--line);background:var(--paper,var(--bg));display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".oaw-eng-repo-card:hover,.oaw-eng-repo-card.is-sel{border-color:var(--accent);background:var(--accent-soft,var(--surface-2))}",
      ".oaw-eng-code{margin:8px 0 0;padding:11px 12px;background:var(--code-bg,var(--paper));border:1px solid var(--line);border-radius:8px;font-family:var(--mono,'JetBrains Mono',monospace);font-size:11.5px;color:var(--ink);overflow-x:auto;white-space:pre-wrap;word-break:break-word;max-width:100%}",
      ".oaw-eng-notice{margin-bottom:12px;padding:10px 12px;border-radius:9px;font-size:12.5px;background:var(--accent-soft);border:1px solid var(--accent);color:var(--ink);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}",
      ".oaw-eng-notice.is-err{background:var(--danger-soft,var(--accent-soft));border-color:var(--danger,var(--err));color:var(--ink)}",
      ".oaw-eng-empty{padding:18px 14px;text-align:center;border:1px dashed var(--line);border-radius:9px;color:var(--muted);font-size:12.5px}",
      ".oaw-eng-split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}",
      "@media(max-width:860px){.oaw-eng-split{grid-template-columns:minmax(0,1fr)}}",
      "@media(max-width:640px){.oaw-eng{padding:12px 12px 28px}.oaw-eng-hero,.oaw-eng-panel{padding:13px}.oaw-eng-tab{padding:6px 9px;font-size:12px}.oaw-eng-row-main{flex-basis:100%}}",
    ].join("\n");
    document.head.appendChild(el("style", { id: STYLE_ID, text: css }));
  }

  async function apiJson(path, opts) {
    var o = Object.assign({ credentials: "same-origin" }, opts || {});
    var hdrs = Object.assign({}, o.headers || {});
    if (!hdrs["X-OpenAW-CSRF"] && !hdrs["x-openaw-csrf"]) {
      hdrs["X-OpenAW-CSRF"] = "1";
    }
    if (o.body && !hdrs["content-type"] && !hdrs["Content-Type"]) {
      hdrs["content-type"] = "application/json";
    }
    o.headers = hdrs;
    var res = await fetch(path, o);
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var msg = (data && data.error && data.error.message) || ("HTTP " + res.status);
      var err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function copyText(txt, onCopied) {
    if (!txt) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { if (onCopied) onCopied(); }).catch(function () {});
    }
  }

  function mount(container, slug, opts) {
    if (!container || !slug) return;
    ensureStyles();
    var initialTab = (opts && opts.initialTab) || "repos";
    var onTasksChanged = opts && typeof opts.onTasksChanged === "function" ? opts.onTasksChanged : null;
    var state = {
      tab: initialTab,
      loading: true,
      dev: null,
      devIssues: [],
      devIssuesMeta: { loading: false, auth_source: "", note: "", state: "open", kind: "all", repo: "", q: "" },
      issueBusyKey: "",
      repoSyncBusy: false,
      meshCfg: null,
      meshDevices: [],
      sharedDevices: [],
      beamMachines: [],
      meshGrants: [],
      sharedWithMeGrants: [],
      liveSession: null, // { device, mode: "desktop" | "pty" }
      editingRemoteUrlDeviceId: "",
      fleetNodes: [],
      wsMembers: [],
      wsInvites: [],
      wsProfiles: [],
      wsSwarmNodes: [],
      prefillGrantee: "",
      meshPlanes: [],
      nextSuggestedCidr: "100.65.0.0/16",
      meshTrusts: [],
      notice: "",
      noticeErr: false,
      noticeAction: null,
      openDrawer: "",
      lastInviteUrl: "",
      lastPairInfo: null,
      lastShareByGrant: {},
      aclPreview: null,
      trustBundlePreview: null,
      lastProvisionResult: null,
    };

    var activeLiveBridgeHandle = null;
    function destroyLiveBridge() {
      if (activeLiveBridgeHandle && typeof activeLiveBridgeHandle.destroy === "function") {
        activeLiveBridgeHandle.destroy();
      }
      activeLiveBridgeHandle = null;
    }

    function setNotice(text, isErr, actionObj) {
      state.notice = text || "";
      state.noticeErr = Boolean(isErr);
      state.noticeAction = actionObj || null;
      render();
    }

    function getNormalizedRepos() {
      var data = state.dev || {};
      var list = Array.isArray(data.repos) ? data.repos.slice() : [];
      var pRepo = data.project && data.project.primary_repo ? String(data.project.primary_repo).trim() : "";
      if (pRepo && !list.some(function (r) { return String(r.repo_full_name || "").toLowerCase() === pRepo.toLowerCase(); })) {
        list.unshift({
          id: "primary_" + pRepo,
          repo_full_name: pRepo,
          visibility: (data.project && data.project.visibility) || "private",
          default_branch: "main",
          html_url: "https://github.com/" + pRepo,
          is_primary: true,
          deploy_lane: "awrun",
          source: "primary",
        });
      }
      return list;
    }

    async function loadIssues(overrides) {
      var m = state.devIssuesMeta;
      if (overrides) {
        if (overrides.state !== undefined) m.state = overrides.state;
        if (overrides.kind !== undefined) m.kind = overrides.kind;
        if (overrides.repo !== undefined) m.repo = overrides.repo;
      }
      m.loading = true;
      render();
      try {
        var qs = "?state=" + encodeURIComponent(m.state || "open") + "&kind=" + encodeURIComponent(m.kind || "all");
        if (m.repo) qs += "&repo=" + encodeURIComponent(m.repo);
        var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/issues" + qs);
        state.devIssues = Array.isArray(out.issues) ? out.issues : [];
        m.auth_source = out.auth_source || "";
        m.note = out.note || "";
      } catch (e) {
        m.note = e && e.message ? e.message : "Could not load GitHub issues right now.";
      } finally {
        m.loading = false;
        render();
      }
    }

    async function load() {
      state.loading = true;
      render();
      var issueQs = "?state=" + encodeURIComponent(state.devIssuesMeta.state || "open") + "&kind=" + encodeURIComponent(state.devIssuesMeta.kind || "all");
      if (state.devIssuesMeta.repo) issueQs += "&repo=" + encodeURIComponent(state.devIssuesMeta.repo);
      var results = await Promise.allSettled([
        apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/overview"),
        apiJson("/api/mesh/config"),
        apiJson("/api/mesh/devices"),
        apiJson("/api/mesh/grants"),
        apiJson("/api/devices"),
        apiJson("/api/projects/" + encodeURIComponent(slug) + "/members"),
        apiJson("/api/projects/" + encodeURIComponent(slug) + "/invites"),
        apiJson("/api/my/fleet"),
        apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/swarms/overview"),
        apiJson("/api/profiles?limit=80"),
        apiJson("/api/mesh/planes"),
        apiJson("/api/mesh/trusts"),
        apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/issues" + issueQs),
      ]);
      state.dev = results[0].status === "fulfilled" ? results[0].value : null;
      state.meshCfg = results[1].status === "fulfilled" ? results[1].value : null;
      state.meshDevices = results[2].status === "fulfilled" ? (results[2].value.devices || []) : [];
      state.sharedDevices = results[2].status === "fulfilled" ? (results[2].value.shared_devices || []) : [];
      state.meshGrants = results[3].status === "fulfilled" ? (results[3].value.grants || []) : [];
      state.sharedWithMeGrants = results[3].status === "fulfilled" ? (results[3].value.shared_with_me || []) : [];
      state.beamMachines = results[4].status === "fulfilled" ? (results[4].value.machines || []) : [];
      state.wsMembers = results[5].status === "fulfilled" ? (results[5].value.members || []) : [];
      state.wsInvites = results[6].status === "fulfilled" ? (results[6].value.invites || []) : [];
      state.fleetNodes = results[7].status === "fulfilled" ? (results[7].value.nodes || []) : [];
      state.wsSwarmNodes = results[8].status === "fulfilled" ? (results[8].value.nodes || []) : [];
      state.wsProfiles = results[9].status === "fulfilled" ? (results[9].value.profiles || []) : [];
      state.meshPlanes = results[10].status === "fulfilled" ? (results[10].value.planes || []) : [];
      state.nextSuggestedCidr = (results[10].status === "fulfilled" && results[10].value.next_suggested_cidr) || "100.65.0.0/16";
      state.meshTrusts = results[11].status === "fulfilled" ? (results[11].value.trusts || []) : [];
      if (results[12].status === "fulfilled" && results[12].value) {
        state.devIssues = Array.isArray(results[12].value.issues) ? results[12].value.issues : [];
        state.devIssuesMeta.auth_source = results[12].value.auth_source || "";
        state.devIssuesMeta.note = results[12].value.note || "";
      }
      state.loading = false;
      render();
    }

    function renderMeshTab() {
      var frag = el("div");
      var caps = (state.meshCfg && state.meshCfg.capabilities) || [
        { id: "awbeam", label: "awbeam Sovereign Remote Desktop", ports: ["47984-48010", "5900", "9449"], default_on: true },
        { id: "awtunnel", label: "awtunnel & AitherTunnel", ports: ["22", "8199", "9443"], default_on: true },
        { id: "local_llm", label: "Local GPU / LLM Inference", ports: ["8199", "8126", "8124"], default_on: true },
        { id: "ssh", label: "SSH & Remote IDE", ports: ["22"], default_on: true },
        { id: "console", label: "Device Console & Telemetry", ports: ["9443", "9446"], default_on: false },
        { id: "strata_raid", label: "Private Mesh File Sync & RAID", ports: ["8138"], default_on: false },
      ];
      var signedIn = Boolean(state.meshCfg && state.meshCfg.authenticated);

      // KPI Strip
      var activeGrantsCount = state.meshGrants.filter(function (g) { return g.status === "active"; }).length;
      var activeTrustsCount = state.meshTrusts.filter(function (t) { return !t.killswitch_active && t.status === "active"; }).length;
      frag.appendChild(el("div", { className: "oaw-eng-kpis" }, [
        el("div", { className: "oaw-eng-kpi" }, [
          el("span", { className: "oaw-eng-kpi-l", text: "Sovereign Planes" }),
          el("span", { className: "oaw-eng-kpi-v", text: String(state.meshPlanes.length) }),
        ]),
        el("div", { className: "oaw-eng-kpi" }, [
          el("span", { className: "oaw-eng-kpi-l", text: "One-Way Trusts" }),
          el("span", { className: "oaw-eng-kpi-v", text: activeTrustsCount + " / " + state.meshTrusts.length }),
        ]),
        el("div", { className: "oaw-eng-kpi" }, [
          el("span", { className: "oaw-eng-kpi-l", text: "Mesh & awbeam Nodes" }),
          el("span", { className: "oaw-eng-kpi-v", text: String(state.meshDevices.length + state.beamMachines.length) }),
        ]),
        el("div", { className: "oaw-eng-kpi" }, [
          el("span", { className: "oaw-eng-kpi-l", text: "Active RBAC Grants" }),
          el("span", { className: "oaw-eng-kpi-v", text: String(activeGrantsCount) }),
        ]),
      ]));

      if (!signedIn) {
        frag.appendChild(el("div", { className: "oaw-eng-panel" }, [
          el("div", { className: "oaw-eng-phead" }, [
            el("h4", { text: "Sign in to manage Sovereign Meshes, One-Way Trusts, awbeam & awtunnel RBAC" }),
            el("a", { className: "oaw-eng-btn oaw-eng-btn-pri", href: "/auth/aitherium/start?next=%2F%23p%3D" + encodeURIComponent(slug) + "%26c%3D__mesh__", text: "Sign in with Aionyn" }),
          ]),
          el("p", { className: "oaw-eng-sub", text: "Multi-plane sovereign control planes, stateful one-way trusts, customer kill-switches, awbeam pairing codes, and fail-closed Headscale ACL grants are strictly owner-scoped per Aionyn identity." }),
        ]));
        return frag;
      }

      // Panel 0: Sovereign Meshes & One-Way Trust (Repeatable Multi-Plane Federation)
      var sovPanel = el("div", { className: "oaw-eng-panel" });
      sovPanel.appendChild(el("div", { className: "oaw-eng-phead" }, [
        el("h4", null, [
          "Sovereign Meshes & One-Way Trust",
          el("span", { className: "oaw-eng-pill", text: "Non-Overlapping CIDRs" }),
          el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "Next CIDR: " + state.nextSuggestedCidr }),
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri",
            text: state.openDrawer === "provision_customer" ? "Close Template" : "⚡ Provision Customer Sovereign Mesh",
            onClick: function () { state.openDrawer = state.openDrawer === "provision_customer" ? "" : "provision_customer"; render(); },
          }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn",
            text: state.openDrawer === "add_plane" ? "Close" : "+ Add Sovereign Mesh Plane",
            onClick: function () { state.openDrawer = state.openDrawer === "add_plane" ? "" : "add_plane"; render(); },
          }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn",
            text: state.openDrawer === "new_trust" ? "Close" : "+ Create One-Way Trust",
            onClick: function () { state.openDrawer = state.openDrawer === "new_trust" ? "" : "new_trust"; render(); },
          }),
        ]),
      ]));

      // Drawer A: 2-Step Guided Customer Sovereign Mesh + One-Way Trust Wizard (Sensible Defaults)
      if (state.openDrawer === "provision_customer") {
        if (!state.meshWiz) {
          state.meshWiz = {
            step: 1,
            slug: "",
            name: "",
            preset: "workstation",
            cidr: "auto",
            dns: "",
            url: "",
            user: "",
            ports: "22, 5900, 8199, 9443, 9449, 47984-48010",
            exp: "",
          };
        }
        var mw = state.meshWiz;
        var PRESETS = {
          workstation: { label: "Engineering Workstation", desc: "awbeam desktop + SSH + local LLM (:8199) + CPU rescue (:9449)", ports: "22, 5900, 8199, 9443, 9449, 47984-48010" },
          fleet: { label: "Full Sovereign Fleet + GPU", desc: "Workstation ports + AitherZeal (:8124/:8126) + Strata RAID (:8138)", ports: "22, 5900, 8124, 8126, 8138, 8199, 9443, 9449, 47984-48010" },
          minimal: { label: "Minimal SSH & Break-Glass", desc: "Strictly SSH (:22) + CPU Rescue (:9449) only", ports: "22, 9449" },
        };
        var cleanWizSlug = String(mw.slug || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
        var autoName = mw.name.trim() || (cleanWizSlug ? (cleanWizSlug.charAt(0).toUpperCase() + cleanWizSlug.slice(1) + " Sovereign Plane") : "Customer Sovereign Plane");
        var autoCidr = (!mw.cidr || mw.cidr.trim().toLowerCase() === "auto") ? state.nextSuggestedCidr : mw.cidr.trim();
        var autoDns = mw.dns.trim() || (cleanWizSlug ? (cleanWizSlug + ".mesh") : "<slug>.mesh");
        var autoUrl = mw.url.trim() || (cleanWizSlug ? ("https://hs." + cleanWizSlug + ".mesh.aitherium.com") : "https://hs.<slug>.mesh.aitherium.com");

        var wizStepBar = el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px" }, [
          el("div", { style: "font-weight:700;font-size:13.5px;color:var(--ink)", text: "Sovereign Mesh + One-Way Trust Wizard" }),
          el("div", { style: "display:flex;align-items:center;gap:8px;font-size:12px" }, [
            el("span", { className: "oaw-eng-pill " + (mw.step === 1 ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: "1 · Customer & Preset" }),
            el("span", { style: "color:var(--muted)", text: "—" }),
            el("span", { className: "oaw-eng-pill " + (mw.step === 2 ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: "2 · Review & Provision" }),
          ]),
        ]);

        var wizBody;
        if (mw.step === 1) {
          var slugIn = el("input", {
            className: "oaw-eng-input",
            value: mw.slug,
            placeholder: "e.g. garg, acme, northstar",
            onInput: function () { mw.slug = slugIn.value; },
          });
          var userIn = el("input", {
            className: "oaw-eng-input",
            value: mw.user,
            placeholder: "Primary customer @login (optional, e.g. jmorse)",
            onInput: function () { mw.user = userIn.value; },
          });
          var quickPicks = ["garg", "acme", "northstar"].map(function (q) {
            return el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: q,
              onClick: function () { mw.slug = q; render(); },
            });
          });
          var presetCards = el("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-top:8px" }, Object.keys(PRESETS).map(function (pk) {
            var pr = PRESETS[pk];
            var on = mw.preset === pk;
            return el("button", {
              type: "button",
              style: "text-align:left;padding:10px 12px;border-radius:10px;cursor:pointer;border:1.5px solid " + (on ? "var(--accent)" : "var(--line)") + ";background:" + (on ? "var(--accent-soft,var(--surface-2))" : "var(--paper)"),
              onClick: function () { mw.preset = pk; mw.ports = pr.ports; render(); },
            }, [
              el("div", { style: "font-weight:700;font-size:12.5px;color:var(--ink)", text: pr.label }),
              el("div", { style: "font-size:11.5px;color:var(--muted);margin-top:3px", text: pr.desc }),
            ]);
          }));

          var advName = el("input", { className: "oaw-eng-input", value: mw.name, placeholder: autoName, onInput: function () { mw.name = advName.value; } });
          var advCidr = el("input", { className: "oaw-eng-input", value: mw.cidr, placeholder: "auto (" + state.nextSuggestedCidr + ")", onInput: function () { mw.cidr = advCidr.value; } });
          var advDns = el("input", { className: "oaw-eng-input", value: mw.dns, placeholder: autoDns, onInput: function () { mw.dns = advDns.value; } });
          var advUrl = el("input", { className: "oaw-eng-input", value: mw.url, placeholder: autoUrl, onInput: function () { mw.url = advUrl.value; } });
          var advPorts = el("input", { className: "oaw-eng-input", value: mw.ports, onInput: function () { mw.ports = advPorts.value; } });
          var advExp = el("input", { className: "oaw-eng-input", type: "number", min: "1", max: "8760", value: mw.exp, placeholder: "Persistent (blank)", onInput: function () { mw.exp = advExp.value; } });

          wizBody = el("div", null, [
            el("div", { className: "oaw-eng-form" }, [
              el("label", { className: "oaw-eng-field" }, [
                "Customer / Tenant Slug *",
                slugIn,
                el("div", { style: "display:flex;gap:6px;align-items:center;margin-top:5px;flex-wrap:wrap" }, [
                  el("span", { style: "font-size:11px;color:var(--muted)", text: "Quick fill:" }),
                ].concat(quickPicks)),
              ]),
              el("label", { className: "oaw-eng-field" }, ["Primary Customer @login (optional)", userIn]),
            ]),
            el("div", { style: "margin-top:10px" }, [
              el("div", { style: "font-size:12px;font-weight:600;color:var(--muted)", text: "Access & Firewall Profile (fail-closed One-Way Trust)" }),
              presetCards,
            ]),
            el("details", { style: "margin-top:10px;border:1px solid var(--line);border-radius:10px;padding:8px 12px;background:var(--paper)" }, [
              el("summary", { style: "cursor:pointer;font-size:12px;font-weight:600;color:var(--muted)", text: "Advanced CIDR, Split-DNS & Ports (auto-configured: " + autoCidr + " · " + autoDns + ")" }),
              el("div", { className: "oaw-eng-form", style: "margin-top:10px" }, [
                el("label", { className: "oaw-eng-field" }, ["Display Name", advName]),
                el("label", { className: "oaw-eng-field" }, ["Sovereign CIDR", advCidr]),
                el("label", { className: "oaw-eng-field" }, ["Split-Horizon DNS", advDns]),
                el("label", { className: "oaw-eng-field" }, ["Control Plane URL", advUrl]),
                el("label", { className: "oaw-eng-field" }, ["Allowed Forward Ports", advPorts]),
                el("label", { className: "oaw-eng-field" }, ["Trust Expiry (hours)", advExp]),
              ]),
            ]),
            el("div", { className: "oaw-eng-actions", style: "margin-top:12px;justify-content:flex-end" }, [
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "Next: Review Defaults →",
                onClick: function () {
                  if (!String(mw.slug || "").trim()) { setNotice("Enter a customer/tenant slug first (e.g. garg).", true); return; }
                  mw.step = 2;
                  render();
                },
              }),
            ]),
          ]);
        } else {
          wizBody = el("div", null, [
            el("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;padding:12px;border-radius:10px;background:var(--paper);border:1px solid var(--line);font-size:12px" }, [
              el("div", null, [el("div", { style: "color:var(--muted)", text: "Customer Plane" }), el("b", { style: "color:var(--ink)", text: autoName })]),
              el("div", null, [el("div", { style: "color:var(--muted)", text: "Auto-Allocated CIDR" }), el("b", { style: "color:var(--ok)", text: autoCidr })]),
              el("div", null, [el("div", { style: "color:var(--muted)", text: "Split-Horizon DNS" }), el("b", { style: "color:var(--ink)", text: autoDns })]),
              el("div", null, [el("div", { style: "color:var(--muted)", text: "Trust Direction" }), el("b", { style: "color:var(--accent)", text: "One-Way (Operator → " + cleanWizSlug + ")" })]),
              el("div", null, [el("div", { style: "color:var(--muted)", text: "Customer Kill-Switch" }), el("b", { style: "color:var(--ink)", text: "awnix-mesh-trust off" })]),
              el("div", null, [el("div", { style: "color:var(--muted)", text: "Allowed Ports" }), el("b", { style: "color:var(--ink)", text: mw.ports })]),
            ]),
            el("div", { className: "oaw-eng-actions", style: "margin-top:12px;justify-content:space-between" }, [
              el("button", { type: "button", className: "oaw-eng-btn", text: "← Back", onClick: function () { mw.step = 1; render(); } }),
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "⚡ Provision Sovereign Mesh + One-Way Trust",
                onClick: async function () {
                  var ports = String(mw.ports || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
                  var payload = {
                    customer_slug: cleanWizSlug,
                    customer_name: mw.name.trim() || undefined,
                    customer_cidr: mw.cidr.trim() || "auto",
                    customer_dns_domain: mw.dns.trim() || undefined,
                    customer_server_url: mw.url.trim() || undefined,
                    initial_user_login: mw.user.trim() || undefined,
                    allowed_ports: ports,
                  };
                  if (mw.exp) payload.expires_in_hours = Number(mw.exp);
                  try {
                    var out = await apiJson("/api/mesh/provision-customer", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify(payload),
                    });
                    state.openDrawer = "";
                    state.meshWiz = null;
                    state.lastProvisionResult = out;
                    state.trustBundlePreview = { trust: out.trust, bundle: out.bundle };
                    if (out.share_url) copyText(out.share_url);
                    setNotice("Provisioned sovereign mesh " + out.customer_plane.name + " (" + out.customer_plane.cidr + ") + One-Way Trust & copied /mesh/join link.", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
            ]),
          ]);
        }

        sovPanel.appendChild(el("div", { className: "oaw-eng-drawer" }, [wizStepBar, wizBody]));
      }

      // Drawer B: + Add Sovereign Mesh Plane
      if (state.openDrawer === "add_plane") {
        var plName = el("input", { className: "oaw-eng-input", placeholder: "e.g. Aitherium Operator Plane or Customer Sovereign Plane" });
        var plUrl = el("input", { className: "oaw-eng-input", placeholder: "https://hs.customer.example" });
        var plCidr = el("input", { className: "oaw-eng-input", value: state.nextSuggestedCidr, placeholder: "100.65.0.0/16 or auto" });
        var plDns = el("input", { className: "oaw-eng-input", placeholder: "customer.mesh" });
        var plRole = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "sovereign", text: "Sovereign (Customer-Owned Control Plane)" }),
          el("option", { value: "operator", text: "Operator (Platform Support Control Plane)" }),
        ]);
        sovPanel.appendChild(el("div", { className: "oaw-eng-drawer" }, [
          el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Plane Name *", plName]),
            el("label", { className: "oaw-eng-field" }, ["Role", plRole]),
            el("label", { className: "oaw-eng-field" }, ["Control Plane URL (https://) *", plUrl]),
            el("label", { className: "oaw-eng-field" }, ["Non-Overlapping CIDR *", plCidr]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Split-Horizon DNS Domain *", plDns]),
            el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "Save Sovereign Mesh Plane",
                onClick: async function () {
                  try {
                    var out = await apiJson("/api/mesh/planes", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        name: plName.value,
                        server_url: plUrl.value,
                        cidr: plCidr.value || "auto",
                        dns_domain: plDns.value,
                        role: plRole.value,
                      }),
                    });
                    state.openDrawer = "";
                    setNotice("Saved control plane " + out.plane.name + " (" + out.plane.cidr + ").", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-ghost",
                text: "Fill Operator Hub (100.64.0.0/16)",
                onClick: function () {
                  plName.value = "Aitherium Operator Plane";
                  plUrl.value = "https://hs.aitherium.com";
                  plCidr.value = "100.64.0.0/16";
                  plDns.value = "aither.mesh";
                  plRole.value = "operator";
                },
              }),
            ]),
          ]),
        ]));
      }

      // Drawer C: + Create One-Way Trust
      if (state.openDrawer === "new_trust") {
        var trSrc = el("select", { className: "oaw-eng-select" }, state.meshPlanes.map(function (pl) {
          return el("option", { value: pl.id, text: pl.name + " (" + pl.cidr + " · " + pl.role + ")" });
        }));
        var trDst = el("select", { className: "oaw-eng-select" }, state.meshPlanes.map(function (pl) {
          return el("option", { value: pl.id, text: pl.name + " (" + pl.cidr + " · " + pl.role + ")" });
        }));
        if (state.meshPlanes.length >= 2) trDst.value = state.meshPlanes[1].id;
        var trLabel = el("input", { className: "oaw-eng-input", placeholder: "Operator Support -> Customer Sovereign (One-Way)" });
        var trPorts = el("input", { className: "oaw-eng-input", value: "22, 5900, 8199, 9443, 9449, 47984-48010" });
        var trExp = el("input", { className: "oaw-eng-input", type: "number", min: "1", max: "8760", placeholder: "Optional TTL in hours" });
        sovPanel.appendChild(el("div", { className: "oaw-eng-drawer" }, [
          state.meshPlanes.length < 2
            ? el("div", { className: "oaw-eng-empty", text: "Register at least two non-overlapping control planes above (e.g. an Operator plane and a Sovereign customer plane) first." })
            : el("div", { className: "oaw-eng-form" }, [
                el("label", { className: "oaw-eng-field" }, ["Source Plane (Initiates Forward Connections)", trSrc]),
                el("label", { className: "oaw-eng-field" }, ["Target Sovereign Plane (Reverse NEW Dropped)", trDst]),
                el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Trust Label", trLabel]),
                el("label", { className: "oaw-eng-field" }, ["Allowed Forward Ports", trPorts]),
                el("label", { className: "oaw-eng-field" }, ["Expiry (hours, optional)", trExp]),
                el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
                  el("button", {
                    type: "button",
                    className: "oaw-eng-btn oaw-eng-btn-pri",
                    text: "Create One-Way Trust & Compile nftables",
                    onClick: async function () {
                      var ports = trPorts.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
                      var payload = {
                        source_plane_id: trSrc.value,
                        target_plane_id: trDst.value,
                        label: trLabel.value || undefined,
                        allowed_ports: ports,
                      };
                      if (trExp.value) payload.expires_in_hours = Number(trExp.value);
                      try {
                        var out = await apiJson("/api/mesh/trusts", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify(payload),
                        });
                        state.openDrawer = "";
                        state.trustBundlePreview = { trust: out.trust, bundle: out.bundle };
                        setNotice("Created fail-closed One-Way Trust — nftables, Split-DNS & kill-switch compiled below.", false);
                        load();
                      } catch (e) { setNotice(e.message, true); }
                    },
                  }),
                ]),
              ]),
        ]));
      }

      if (state.lastProvisionResult) {
        var pr = state.lastProvisionResult;
        sovPanel.appendChild(el("div", { className: "oaw-eng-drawer" }, [
          el("div", { className: "oaw-eng-phead" }, [
            el("h4", null, [
              "Provisioned Customer Sovereign Mesh",
              el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: pr.customer_plane.cidr }),
              el("span", { className: "oaw-eng-pill", text: "*." + pr.customer_plane.dns_domain }),
            ]),
            el("div", { className: "oaw-eng-actions" }, [
              pr.share_url ? el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy /mesh/join Link", onClick: function () { copyText(pr.share_url); setNotice("Copied " + pr.share_url, false); } }) : null,
              el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "Dismiss", onClick: function () { state.lastProvisionResult = null; render(); } }),
            ]),
          ]),
          el("pre", {
            className: "oaw-eng-code",
            text: [
              "Plane: " + pr.operator_plane.name + " (" + pr.operator_plane.cidr + ") -> " + pr.customer_plane.name + " (" + pr.customer_plane.cidr + ") [ONE-WAY]",
              "Split-DNS: *." + pr.customer_plane.dns_domain + " -> " + (pr.bundle && pr.bundle.split_dns && pr.bundle.split_dns.bridge_dns_ip),
              "Kill-Switch: awnix-mesh-trust off",
              "Join Link: " + (pr.share_url || ""),
            ].join("\n"),
          }),
        ]));
      }

      // Registered Control Planes List
      sovPanel.appendChild(el("span", { className: "oaw-eng-subhead", text: "Registered Control Planes (" + state.meshPlanes.length + ")" }));
      var planeList = el("div", { className: "oaw-eng-list" });
      if (!state.meshPlanes.length) {
        planeList.appendChild(el("div", { className: "oaw-eng-empty", text: "No control planes registered yet. Click 'Provision Customer Sovereign Mesh' for 1-click setup or '+ Add Sovereign Mesh Plane'." }));
      }
      state.meshPlanes.forEach(function (pl) {
        planeList.appendChild(el("div", { className: "oaw-eng-row" }, [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              pl.name,
              el("span", { className: "oaw-eng-pill " + (pl.role === "operator" ? "oaw-eng-pill-ok" : ""), text: pl.role }),
              el("span", { className: "oaw-eng-pill", text: pl.cidr }),
              el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: "*." + pl.dns_domain }),
            ]),
            el("div", { className: "oaw-eng-meta", text: pl.server_url + " · status: " + pl.status }),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
              text: "Archive",
              onClick: async function () {
                try {
                  await apiJson("/api/mesh/planes/" + encodeURIComponent(pl.id), { method: "DELETE" });
                  setNotice("Archived control plane " + pl.name + " (linked trusts kill-switched).", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]));
      });
      sovPanel.appendChild(planeList);

      // One-Way Trusts List + Live Kill-Switch
      sovPanel.appendChild(el("span", { className: "oaw-eng-subhead", text: "One-Way Sovereign Trusts (" + state.meshTrusts.length + ")" }));
      var trustList = el("div", { className: "oaw-eng-list" });
      if (!state.meshTrusts.length) {
        trustList.appendChild(el("div", { className: "oaw-eng-empty", text: "No one-way trusts configured yet. Click '+ Create One-Way Trust' or 'Provision Customer Sovereign Mesh' to link two non-overlapping planes." }));
      }
      state.meshTrusts.forEach(function (tr) {
        var srcTxt = tr.source_plane ? (tr.source_plane.name + " " + tr.source_plane.cidr) : tr.source_plane_id;
        var dstTxt = tr.target_plane ? (tr.target_plane.name + " " + tr.target_plane.cidr) : tr.target_plane_id;
        var killed = Boolean(tr.killswitch_active);
        trustList.appendChild(el("div", { className: "oaw-eng-row" }, [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              tr.label,
              el("span", { className: "oaw-eng-pill " + (killed ? "oaw-eng-pill-bad" : "oaw-eng-pill-ok"), text: killed ? "KILL-SWITCH ENGAGED" : "ONE-WAY ACTIVE" }),
            ]),
            el("div", { className: "oaw-eng-meta", text: srcTxt + " → " + dstTxt + (tr.expires_at ? (" · expires " + tr.expires_at) : "") }),
            el("div", { className: "oaw-eng-pills" }, [
              el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: "ports: " + (tr.allowed_ports || []).join(", ") }),
              el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: "reverse NEW: DROP" }),
              el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: "CLI: awnix-mesh-trust off" }),
            ]),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Inspect nftables + Split-DNS Bundle",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/mesh/trusts/" + encodeURIComponent(tr.id) + "/bundle");
                  state.trustBundlePreview = { trust: out.trust, bundle: out.bundle };
                  render();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm " + (killed ? "oaw-eng-btn-pri" : "oaw-eng-btn-danger"),
              text: killed ? "Trust Kill-Switch: ENGAGED (Restore)" : "Trust Kill-Switch (Engage)",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/mesh/trusts/" + encodeURIComponent(tr.id) + "/killswitch", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ active: !killed }),
                  });
                  if (state.trustBundlePreview && state.trustBundlePreview.trust && state.trustBundlePreview.trust.id === tr.id) {
                    state.trustBundlePreview = { trust: out.trust, bundle: out.bundle };
                  }
                  setNotice(out.killswitch_active ? ("Trust Kill-Switch ENGAGED for " + tr.label + " — all cross-plane packets dropped.") : ("Trust Kill-Switch restored for " + tr.label + "."), false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]));
      });
      sovPanel.appendChild(trustList);

      // Inline Inspector: Compiled nftables + Split-DNS + Customer Kill-Switch Bundle
      if (state.trustBundlePreview && state.trustBundlePreview.bundle) {
        var b = state.trustBundlePreview.bundle;
        var ksLines = [
          "# Customer 1-command emergency kill-switch (run on sovereign gateway):",
          b.killswitch.command_off,
          "",
          "# Re-enable or inspect status:",
          b.killswitch.command_on,
          b.killswitch.command_status,
        ].join("\n");
        sovPanel.appendChild(el("div", { className: "oaw-eng-drawer", style: "margin-top:12px;margin-bottom:0" }, [
          el("div", { className: "oaw-eng-phead" }, [
            el("h4", null, [
              "One-Way Trust Bundle: " + b.source_plane.cidr + " → " + b.target_plane.cidr,
              el("span", { className: "oaw-eng-pill " + (b.killswitch_active ? "oaw-eng-pill-bad" : "oaw-eng-pill-ok"), text: b.killswitch_active ? "KILL-SWITCH ACTIVE" : "FAIL-CLOSED ONE-WAY" }),
            ]),
            el("div", { className: "oaw-eng-actions" }, [
              el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy nftables", onClick: function () { copyText(b.nftables); setNotice("Copied stateful nftables rules.", false); } }),
              el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy Split-DNS", onClick: function () { copyText(b.split_dns.snippet); setNotice("Copied Split-Horizon DNS snippet.", false); } }),
              el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "Close", onClick: function () { state.trustBundlePreview = null; render(); } }),
            ]),
          ]),
          el("div", { className: "oaw-eng-split" }, [
            el("div", null, [
              el("span", { className: "oaw-eng-kpi-l", text: "Stateful nftables Forward-Only Rules" }),
              el("pre", { className: "oaw-eng-code", text: b.nftables }),
            ]),
            el("div", null, [
              el("span", { className: "oaw-eng-kpi-l", text: "Split-Horizon DNS & Customer Kill-Switch" }),
              el("pre", { className: "oaw-eng-code", text: b.split_dns.snippet + "\n\n" + ksLines }),
            ]),
          ]),
        ]));
      }
      frag.appendChild(sovPanel);

      // Active In-Browser Live Desktop / Live Shell Stage (100% contained inside Workspace)
      if (state.liveSession && state.liveSession.device) {
        var livePanel = el("div", { className: "oaw-eng-panel" });
        var liveStageHost = el("div", null);
        livePanel.appendChild(liveStageHost);
        frag.appendChild(livePanel);
        if (window.OpenAWRemoteBridge) {
          if (state.liveSession.mode === "pty") {
            activeLiveBridgeHandle = window.OpenAWRemoteBridge.mountLiveTerminal(liveStageHost, state.liveSession.device, {
              onClose: function () { state.liveSession = null; render(); },
              onOpenDesktop: function (dev) { state.liveSession = { device: dev, mode: "desktop" }; render(); },
            });
          } else {
            activeLiveBridgeHandle = window.OpenAWRemoteBridge.mountDesktopViewer(liveStageHost, state.liveSession.device, {
              onClose: function () { state.liveSession = null; render(); },
              onOpenShell: function (dev) { state.liveSession = { device: dev, mode: "pty" }; render(); },
            });
          }
        } else {
          liveStageHost.appendChild(el("div", { className: "oaw-eng-empty", text: "Loading OpenAWRemoteBridge viewer…" }));
        }
      }

      // Panel 1: Enrolled Mesh Devices + awbeam Pairing
      var devPanel = el("div", { className: "oaw-eng-panel" });
      devPanel.appendChild(el("div", { className: "oaw-eng-phead" }, [
        el("h4", null, [
          "Devices & awbeam Machines",
          el("span", { className: "oaw-eng-pill", text: "hs.aitherium.com" }),
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          (state.meshCfg && state.meshCfg.can_live_sync) ? el("button", {
            type: "button",
            className: "oaw-eng-btn",
            text: "↻ Sync Live Headscale",
            onClick: async function () {
              try {
                var out = await apiJson("/api/mesh/headscale/sync", { method: "POST", body: "{}" });
                setNotice("Synced " + out.count + " live AitherMesh nodes from hs.aitherium.com.", false);
                load();
              } catch (e) { setNotice(e.message, true); }
            },
          }) : null,
          el("button", {
            type: "button",
            className: "oaw-eng-btn",
            text: state.openDrawer === "pair_beam" ? "Close awbeam Pair" : "⚡ Pair awbeam Machine",
            onClick: function () { state.openDrawer = state.openDrawer === "pair_beam" ? "" : "pair_beam"; render(); },
          }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri",
            text: state.openDrawer === "add_device" ? "Close" : "+ Enroll Mesh Device",
            onClick: function () { state.openDrawer = state.openDrawer === "add_device" ? "" : "add_device"; render(); },
          }),
        ]),
      ]));

      // Collapsible: Pair awbeam machine
      if (state.openDrawer === "pair_beam") {
        var bmName = el("input", { className: "oaw-eng-input", placeholder: "my-workstation" });
        var bmOs = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "linux", text: "Linux / awnix (Hyprland / Wayland)" }),
          el("option", { value: "windows", text: "Windows 11" }),
          el("option", { value: "macos", text: "macOS" }),
        ]);
        var pairBox = el("div", { className: "oaw-eng-drawer" }, [
          el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Machine Name", bmName]),
            el("label", { className: "oaw-eng-field" }, ["OS", bmOs]),
            el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "Mint awbeam Pairing Code",
                onClick: async function () {
                  try {
                    var out = await apiJson("/api/devices/pair", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ machine_name: bmName.value || "workstation", os: bmOs.value }),
                    });
                    state.lastPairInfo = out;
                    copyText(out.cli_command);
                    setNotice("awbeam pairing code minted (" + out.pairing_code + ") & CLI command copied.", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
              el("span", { className: "oaw-eng-meta", text: "Apache-2.0 awbeam control plane · Sunshine/WayVNC + :9449 CPU Rescue" }),
            ]),
          ]),
        ]);
        if (state.lastPairInfo) {
          pairBox.appendChild(el("pre", {
            className: "oaw-eng-code",
            text: "# Run on target machine to pair with awbeam + awnode:\n" + state.lastPairInfo.cli_command,
          }));
        }
        devPanel.appendChild(pairBox);
      }

      // Collapsible: Add Mesh Device
      if (state.openDrawer === "add_device") {
        var dHost = el("input", { className: "oaw-eng-input", placeholder: "my-workstation" });
        var dName = el("input", { className: "oaw-eng-input", placeholder: "Primary GPU Workstation" });
        var dIp = el("input", { className: "oaw-eng-input", placeholder: "100.64.0.10" });
        var dCls = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "desktop", text: "Desktop / GPU Box" }),
          el("option", { value: "laptop", text: "Laptop" }),
          el("option", { value: "workstation", text: "Workstation" }),
          el("option", { value: "server", text: "Server" }),
          el("option", { value: "appliance", text: "Appliance" }),
        ]);
        var dHw = el("input", { className: "oaw-eng-input", placeholder: "GPU / RAM / CPU summary (optional)" });
        var dNodeId = el("input", { className: "oaw-eng-input", placeholder: "Headscale node ID (optional)" });
        var dRemoteUrl = el("input", { className: "oaw-eng-input", placeholder: "https://garg-desktop.a30.link (optional in-browser bridge)" });
        var firstFleet = state.fleetNodes[0] || null;
        devPanel.appendChild(el("div", { className: "oaw-eng-drawer" }, [
          el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Hostname *", dHost]),
            el("label", { className: "oaw-eng-field" }, ["Display Name", dName]),
            el("label", { className: "oaw-eng-field" }, ["AitherMesh IP (100.64.x.x)", dIp]),
            el("label", { className: "oaw-eng-field" }, ["Class", dCls]),
            el("label", { className: "oaw-eng-field" }, ["Hardware Summary", dHw]),
            el("label", { className: "oaw-eng-field" }, ["Headscale Node ID", dNodeId]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["In-Browser Remote Bridge URL (https://*.a30.link or https://*.aitherium.com)", dRemoteUrl]),
            el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "Save Mesh Device",
                onClick: async function () {
                  try {
                    await apiJson("/api/mesh/devices", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        hostname: dHost.value,
                        display_name: dName.value,
                        mesh_ip: dIp.value,
                        device_class: dCls.value,
                        hardware_summary: dHw.value,
                        headscale_node_id: dNodeId.value,
                        remote_url: dRemoteUrl.value,
                        mesh_server: "https://hs.aitherium.com",
                      }),
                    });
                    state.openDrawer = "";
                    setNotice("Saved mesh device " + dHost.value, false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
              firstFleet ? el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-ghost",
                text: "Fill from Fleet (" + (firstFleet.hostname || firstFleet.name || "node") + ")",
                onClick: function () {
                  dHost.value = firstFleet.hostname || firstFleet.name || "";
                  dName.value = firstFleet.name || firstFleet.hostname || "";
                  dIp.value = firstFleet.mesh_ip || "";
                  dCls.value = "workstation";
                  dHw.value = [firstFleet.gpu, firstFleet.default_model].filter(Boolean).join(" · ");
                },
              }) : null,
            ]),
          ]),
        ]));
      }

      // Unified list of Owned Mesh Devices + Shared-With-Me Devices + Paired awbeam Machines
      var devList = el("div", { className: "oaw-eng-list" });
      if (!state.meshDevices.length && !state.sharedDevices.length && !state.beamMachines.length) {
        devList.appendChild(el("div", { className: "oaw-eng-empty", text: "No mesh devices or paired awbeam machines yet. Enroll a desktop/laptop above or pair an awbeam machine." }));
      }
      state.meshDevices.forEach(function (d) {
        var rowEl = el("div", { className: "oaw-eng-row" }, [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              d.display_name || d.hostname,
              el("span", { className: "oaw-eng-pill " + (d.status === "online" ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: d.status || "online" }),
              el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: d.device_class }),
              d.mesh_ip ? el("span", { className: "oaw-eng-pill", text: d.mesh_ip }) : null,
              d.headscale_node_id ? el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: "node #" + d.headscale_node_id }) : null,
              d.remote_url ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: d.remote_url.replace(/^https?:\/\//i, "") }) : null,
            ]),
            el("div", { className: "oaw-eng-meta", text: d.hostname + (d.hardware_summary ? " · " + d.hardware_summary : "") }),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            d.remote_url ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "▶ Launch Live Desktop",
              onClick: function () {
                state.liveSession = { device: d, mode: "desktop" };
                render();
              },
            }) : null,
            d.remote_url ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "$_ Live Shell",
              onClick: function () {
                state.liveSession = { device: d, mode: "pty" };
                render();
              },
            }) : null,
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
              text: d.remote_url ? "Edit Bridge URL" : "+ Set Bridge URL",
              onClick: function () {
                state.editingRemoteUrlDeviceId = state.editingRemoteUrlDeviceId === d.id ? "" : d.id;
                render();
              },
            }),
            d.mesh_ip ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Copy awtunnel",
              onClick: function () {
                var cmd = "awtunnel mesh connect " + d.mesh_ip + ":8199 --local-port 8199";
                copyText(cmd);
                setNotice("Copied: " + cmd, false);
              },
            }) : null,
            d.mesh_ip ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Copy awbeam",
              onClick: function () {
                var cmd = "awnix-remote connect " + d.mesh_ip;
                copyText(cmd);
                setNotice("Copied: " + cmd, false);
              },
            }) : null,
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
              text: "Archive",
              onClick: async function () {
                try {
                  await apiJson("/api/mesh/devices/" + encodeURIComponent(d.id), { method: "DELETE" });
                  setNotice("Archived " + d.hostname, false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]);
        if (state.editingRemoteUrlDeviceId === d.id) {
          var urlInput = el("input", {
            className: "oaw-eng-input",
            value: d.remote_url || "",
            placeholder: "https://" + d.hostname + ".a30.link",
          });
          rowEl.appendChild(el("div", { style: "flex-basis:100%;display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap" }, [
            urlInput,
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "Save Remote URL",
              onClick: async function () {
                try {
                  await apiJson("/api/mesh/devices/" + encodeURIComponent(d.id), {
                    method: "PATCH",
                    body: JSON.stringify({ remote_url: urlInput.value.trim() }),
                  });
                  state.editingRemoteUrlDeviceId = "";
                  setNotice("Updated remote bridge URL for " + d.hostname, false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]));
        }
        devList.appendChild(rowEl);
      });

      // Shared devices granted to this user via active RBAC grants (e.g. Jason accessing garg-desktop)
      state.sharedDevices.forEach(function (sd) {
        devList.appendChild(el("div", { className: "oaw-eng-row" }, [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              sd.display_name || sd.hostname,
              el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "Shared · " + (sd.access_role || "user") }),
              sd.mesh_ip ? el("span", { className: "oaw-eng-pill", text: sd.mesh_ip }) : null,
              sd.remote_url ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: sd.remote_url.replace(/^https?:\/\//i, "") }) : null,
            ]),
            el("div", { className: "oaw-eng-meta", text: sd.hostname + " · granted by @" + (sd.granted_by || "owner") + (sd.hardware_summary ? " · " + sd.hardware_summary : "") }),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            sd.remote_url ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "▶ Launch Live Desktop",
              onClick: function () {
                state.liveSession = { device: sd, mode: "desktop" };
                render();
              },
            }) : null,
            sd.remote_url ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "$_ Live Shell",
              onClick: function () {
                state.liveSession = { device: sd, mode: "pty" };
                render();
              },
            }) : null,
          ]),
        ]));
      });

      state.beamMachines.forEach(function (m) {
        var alreadyInMesh = m.mesh_ip && state.meshDevices.some(function (d) { return d.mesh_ip === m.mesh_ip; });
        devList.appendChild(el("div", { className: "oaw-eng-row" }, [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              m.machine_name,
              el("span", { className: "oaw-eng-pill", text: "awbeam · " + (m.status || "paired") }),
              m.sunshine_nvenc ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "NVENC" }) : null,
              m.mesh_ip ? el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: m.mesh_ip }) : null,
            ]),
            el("div", { className: "oaw-eng-meta", text: (m.connect_cmd || ("Pair code: " + m.pairing_code)) + (m.rescue_url ? " · Rescue: " + m.rescue_url : "") }),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            !alreadyInMesh && m.mesh_ip ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "+ Add to Mesh RBAC",
              onClick: async function () {
                try {
                  await apiJson("/api/mesh/devices", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      hostname: m.machine_name,
                      display_name: m.machine_name + " (awbeam)",
                      mesh_ip: m.mesh_ip,
                      device_class: "desktop",
                      hardware_summary: m.os + (m.sunshine_nvenc ? " · NVENC awbeam" : " · awbeam"),
                    }),
                  });
                  setNotice("Imported " + m.machine_name + " into Mesh RBAC.", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
            m.connect_cmd ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
              text: "Copy Connect",
              onClick: function () { copyText(m.connect_cmd); setNotice("Copied: " + m.connect_cmd, false); },
            }) : null,
          ]),
        ]));
      });
      devPanel.appendChild(devList);
      frag.appendChild(devPanel);

      // Panel 1b: Synced AitherOS Fleet linked into this openAW Workspace (s/<slug>)
      if (state.fleetNodes.length || state.wsSwarmNodes.length) {
        var attachedNames = {};
        state.wsSwarmNodes.forEach(function (n) {
          if (n.name) attachedNames[String(n.name).toLowerCase()] = true;
          if (n.hostname) attachedNames[String(n.hostname).toLowerCase()] = true;
        });
        var fleetPanel = el("div", { className: "oaw-eng-panel" });
        fleetPanel.appendChild(el("div", { className: "oaw-eng-phead" }, [
          el("h4", null, [
            "Synced AitherOS Fleet → s/" + slug,
            el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: state.wsSwarmNodes.length + " attached to Space" }),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "Attach All Fleet & Agents to s/" + slug,
              onClick: async function () {
                try {
                  var out = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/fleet/attach", {
                    method: "POST",
                    body: JSON.stringify({}),
                  });
                  setNotice("Attached " + (out.nodes_attached || 0) + " PCs & " + (out.agents_mirrored || 0) + " agents to s/" + slug + ".", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]));
        fleetPanel.appendChild(el("div", { className: "oaw-eng-list" }, state.fleetNodes.map(function (fn) {
          var isAttached = Boolean(attachedNames[String(fn.name || "").toLowerCase()] || attachedNames[String(fn.hostname || "").toLowerCase()]);
          return el("div", { className: "oaw-eng-row" }, [
            el("div", { className: "oaw-eng-row-main" }, [
              el("div", { className: "oaw-eng-name" }, [
                fn.name || fn.hostname,
                el("span", { className: "oaw-eng-pill " + (isAttached ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: isAttached ? "attached · s/" + slug : (fn.status || "online") }),
                fn.mesh_ip ? el("span", { className: "oaw-eng-pill", text: fn.mesh_ip }) : null,
              ]),
              el("div", { className: "oaw-eng-meta", text: [fn.gpu, fn.default_model, fn.os].filter(Boolean).join(" · ") || fn.hostname }),
            ]),
            el("div", { className: "oaw-eng-actions" }, [
              !isAttached ? el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-sm",
                text: "+ Attach to s/" + slug,
                onClick: async function () {
                  try {
                    await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/fleet/attach", {
                      method: "POST",
                      body: JSON.stringify({ node_ids: [fn.id] }),
                    });
                    setNotice("Attached " + (fn.name || fn.hostname) + " to s/" + slug + ".", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }) : null,
            ]),
          ]);
        })));
        frag.appendChild(fleetPanel);
      }

      // Panel 2: Granular RBAC Grants & 1-Click Share Links
      var grtPanel = el("div", { className: "oaw-eng-panel" });
      grtPanel.appendChild(el("div", { className: "oaw-eng-phead" }, [
        el("h4", null, [
          "Granular Device RBAC Grants & 1-Click Share Links",
          el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "Fail-Closed" }),
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri",
            text: state.openDrawer === "new_grant" ? "Close" : "+ New Scoped Grant",
            onClick: function () { state.openDrawer = state.openDrawer === "new_grant" ? "" : "new_grant"; render(); },
          }),
        ]),
      ]));

      if (state.openDrawer === "new_grant") {
        var preLogin = state.prefillGrantee || "";
        var gLabel = el("input", { className: "oaw-eng-input", placeholder: "Teammate — Scoped Workstation Access", value: preLogin ? ("@" + preLogin + " — s/" + slug + " Devices") : "" });
        var gLogin = el("input", { className: "oaw-eng-input", placeholder: "teammate_login", value: preLogin });
        var gTag = el("input", { className: "oaw-eng-input", placeholder: "tag:user-teammate", value: preLogin ? ("tag:user-" + preLogin.toLowerCase()) : "" });
        var memberPick = state.wsMembers.length ? el("select", {
          className: "oaw-eng-select",
          onChange: function () {
            var picked = memberPick.value;
            if (!picked) return;
            gLogin.value = picked;
            gTag.value = "tag:user-" + picked.toLowerCase().replace(/[^a-z0-9_-]/g, "");
            if (!gLabel.value || gLabel.value.indexOf("— s/" + slug) > -1) {
              gLabel.value = "@" + picked + " — s/" + slug + " Devices";
            }
          },
        }, [el("option", { value: "", text: "Pick a member from s/" + slug + " (" + state.wsMembers.length + ")…" })].concat(
          state.wsMembers.map(function (mb) {
            var opt = el("option", { value: mb.login, text: "@" + mb.login + " (" + mb.role + ")" + (mb.name && mb.name !== mb.login ? " · " + mb.name : "") });
            if (preLogin && String(mb.login).toLowerCase() === String(preLogin).toLowerCase()) opt.selected = true;
            return opt;
          })
        )) : null;
        var gRole = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "user", text: "User (awbeam + awtunnel + Local LLM)" }),
          el("option", { value: "viewer", text: "Viewer (Screen view only)" }),
          el("option", { value: "operator", text: "Operator (Full device control)" }),
        ]);
        var selectedDevs = {};
        state.meshDevices.forEach(function (d) { selectedDevs[d.id] = true; });
        var selectedCaps = {};
        caps.forEach(function (c) { if (c.default_on) selectedCaps[c.id] = true; });

        var devChecks = el("div", { className: "oaw-eng-checks" }, state.meshDevices.length ? state.meshDevices.map(function (d) {
          var cb = el("input", {
            type: "checkbox",
            checked: true,
            onChange: function () { selectedDevs[d.id] = cb.checked; },
          });
          return el("label", { className: "oaw-eng-check" }, [
            cb,
            el("span", null, [d.display_name || d.hostname, el("small", { text: d.hostname + " · " + (d.mesh_ip || "pending") })]),
          ]);
        }) : [el("span", { className: "oaw-eng-meta", text: "Enroll at least one Mesh Device above first." })]);

        var capChecks = el("div", { className: "oaw-eng-checks" }, caps.map(function (c) {
          var cb = el("input", {
            type: "checkbox",
            checked: Boolean(c.default_on),
            onChange: function () { selectedCaps[c.id] = cb.checked; },
          });
          return el("label", { className: "oaw-eng-check" }, [
            cb,
            el("span", null, [c.label, el("small", { text: "ports: " + (c.ports || []).join(", ") })]),
          ]);
        }));

        grtPanel.appendChild(el("div", { className: "oaw-eng-drawer" }, [
          el("div", { className: "oaw-eng-form" }, [
            memberPick ? el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Workspace Teammate (s/" + slug + ")", memberPick]) : null,
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Grant Label *", gLabel]),
            el("label", { className: "oaw-eng-field" }, ["Grantee openAW Username", gLogin]),
            el("label", { className: "oaw-eng-field" }, ["Headscale ACL Tag", gTag]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Role", gRole]),
            el("div", { className: "oaw-eng-field oaw-eng-span2" }, ["Allowed Devices (unselected peers are explicitly denied)", devChecks]),
            el("div", { className: "oaw-eng-field oaw-eng-span2" }, ["Allowed Capabilities (awbeam · awtunnel · Local LLM · SSH)", capChecks]),
            el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "Create Scoped Grant & Compile ACL",
                onClick: async function () {
                  var devIds = Object.keys(selectedDevs).filter(function (k) { return selectedDevs[k]; });
                  var capIds = Object.keys(selectedCaps).filter(function (k) { return selectedCaps[k]; });
                  try {
                    var out = await apiJson("/api/mesh/grants", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        label: gLabel.value,
                        grantee_login: gLogin.value,
                        acl_tag: gTag.value,
                        role: gRole.value,
                        device_ids: devIds,
                        capabilities: capIds,
                      }),
                    });
                    state.openDrawer = "";
                    state.aclPreview = { grant: out.grant, acl: out.acl };
                    setNotice("Created fail-closed grant " + out.grant.acl_tag + " — ACL & awtunnel/awbeam bundle compiled below.", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
            ]),
          ]),
        ]));
      }

      var grtList = el("div", { className: "oaw-eng-list" });
      if (!state.meshGrants.length) {
        grtList.appendChild(el("div", { className: "oaw-eng-empty", text: "No scoped RBAC grants yet. Click '+ New Scoped Grant' to lock someone strictly to their desktop & laptop." }));
      }
      state.meshGrants.forEach(function (g) {
        var devSummary = (g.devices || []).map(function (d) { return d.hostname + (d.mesh_ip ? " (" + d.mesh_ip + ")" : ""); }).join(", ");
        var shareUrl = state.lastShareByGrant[g.id];
        var rowChildren = [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              g.label,
              el("span", { className: "oaw-eng-pill " + (g.status === "active" ? "oaw-eng-pill-ok" : "oaw-eng-pill-bad"), text: g.status }),
              el("span", { className: "oaw-eng-pill", text: g.acl_tag }),
            ]),
            el("div", { className: "oaw-eng-meta", text: "Grantee: " + (g.grantee_login || "link holder") + " · Devices: " + (devSummary || "none") }),
            el("div", { className: "oaw-eng-pills" }, (g.capabilities || []).map(function (c) {
              return el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: c });
            }).concat([el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: "ports: " + (g.allowed_ports || []).join(",") })])),
            shareUrl ? el("pre", { className: "oaw-eng-code", text: "Share link (copied): " + shareUrl }) : null,
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Inspect ACL & Commands",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/mesh/grants/" + encodeURIComponent(g.id) + "/acl");
                  state.aclPreview = { grant: out.grant, acl: out.acl };
                  render();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
            g.status === "active" && state.meshCfg && state.meshCfg.can_live_sync ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Apply Live Tags",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/mesh/grants/" + encodeURIComponent(g.id) + "/apply", { method: "POST", body: "{}" });
                  setNotice("Applied " + g.acl_tag + " live on hs.aitherium.com (" + ((out.headscale && out.headscale.results && out.headscale.results.length) || 0) + " nodes).", false);
                } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
            g.status === "active" ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "Mint Share Link",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/mesh/shares", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ grant_id: g.id, max_uses: 3, expires_in_hours: 72 }),
                  });
                  state.lastShareByGrant[g.id] = out.share_url;
                  copyText(out.share_url);
                  setNotice("Minted & copied 1-click share link: " + out.share_url, false);
                } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
            g.status === "active" ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
              text: "Revoke",
              onClick: async function () {
                try {
                  await apiJson("/api/mesh/grants/" + encodeURIComponent(g.id) + "/revoke", { method: "POST", body: "{}" });
                  setNotice("Revoked " + g.acl_tag + " and all share links.", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
          ]),
        ];
        grtList.appendChild(el("div", { className: "oaw-eng-row" }, rowChildren));
      });
      grtPanel.appendChild(grtList);
      frag.appendChild(grtPanel);

      // Compiled ACL + awbeam / awtunnel / AitherTunnel Bundle Drawer
      if (state.aclPreview) {
        var acl = state.aclPreview.acl;
        var gMeta = state.aclPreview.grant;
        var aclJsonStr = JSON.stringify(acl.policy, null, 2);
        var cmdLines = [
          "# 1. Tag nodes on Headscale (hs.aitherium.com)",
          (acl.apply_commands.tag_nodes || []).join("\n"),
          "",
          "# 2. Mint scoped preauth key",
          acl.apply_commands.mint_preauth_key,
          "",
          "# 3. Join via awtunnel (auto-installs Tailscale if missing)",
          acl.apply_commands.client_join,
          "",
          "# 4. awbeam & AitherTunnel seamless connect",
          (acl.connect_guides || []).map(function (c) { return "# " + c.title + "\n" + c.command; }).join("\n\n"),
        ].join("\n");
        frag.appendChild(el("div", { className: "oaw-eng-panel" }, [
          el("div", { className: "oaw-eng-phead" }, [
            el("h4", null, [
              "Compiled Fail-Closed ACL & awtunnel / awbeam Bundle",
              el("span", { className: "oaw-eng-pill", text: gMeta.acl_tag }),
            ]),
            el("div", { className: "oaw-eng-actions" }, [
              el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy ACL JSON", onClick: function () { copyText(aclJsonStr); setNotice("Copied Headscale ACL JSON.", false); } }),
              el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "Close", onClick: function () { state.aclPreview = null; render(); } }),
            ]),
          ]),
          el("div", { className: "oaw-eng-split" }, [
            el("div", null, [
              el("span", { className: "oaw-eng-kpi-l", text: "Headscale Policy + Negative Deny Tests" }),
              el("pre", { className: "oaw-eng-code", text: aclJsonStr }),
            ]),
            el("div", null, [
              el("span", { className: "oaw-eng-kpi-l", text: "awtunnel · AitherTunnel · awbeam Commands" }),
              el("pre", { className: "oaw-eng-code", text: cmdLines }),
            ]),
          ]),
        ]));
      }

      return frag;
    }

    function renderReposTab() {
      var data = state.dev || {};
      var integ = data.integrations || {};
      var repos = getNormalizedRepos();
      var hasApp = Boolean(integ.has_github_app || integ.github_installation_id);
      var authPillText = hasApp
        ? ("GitHub App Connected" + (integ.github_installation_id ? " · inst " + String(integ.github_installation_id) : ""))
        : integ.has_github_token
          ? "GitHub Token Connected"
          : "Public GitHub Read";

      var panel = el("div", { className: "oaw-eng-panel" });
      panel.appendChild(el("div", { className: "oaw-eng-phead" }, [
        el("h4", null, [
          "Connected Repositories",
          el("span", { className: "oaw-eng-pill " + (hasApp || integ.has_github_token ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: authPillText }),
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-sm",
            disabled: state.repoSyncBusy,
            text: state.repoSyncBusy ? "Syncing Issues…" : "↻ Sync Issues",
            onClick: async function () {
              state.repoSyncBusy = true;
              render();
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/sync", { method: "POST", body: "{}" }).catch(function () { return null; });
                await loadIssues();
                setNotice("Synced GitHub issues & PRs (" + state.devIssues.length + " open).", false, { label: "View Issues & PRs →", onClick: function () { state.tab = "issues"; render(); } });
              } catch (e) {
                setNotice(e.message, true);
              } finally {
                state.repoSyncBusy = false;
                render();
              }
            },
          }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-sm",
            text: state.openDrawer === "create_repo" ? "Close" : "+ Create New Repo",
            onClick: function () { state.openDrawer = state.openDrawer === "create_repo" ? "" : "create_repo"; render(); },
          }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: state.openDrawer === "import_repo" ? "Close" : "+ Add Repository",
            onClick: function () { state.openDrawer = state.openDrawer === "import_repo" ? "" : "import_repo"; render(); },
          }),
        ]),
      ]));

      if (state.openDrawer === "import_repo") {
        var defaultOwner = "Aitherium";
        if (repos.length && repos[0].repo_full_name && repos[0].repo_full_name.indexOf("/") > 0) {
          defaultOwner = repos[0].repo_full_name.split("/")[0];
        }
        if (!state.repoWiz) {
          state.repoWiz = {
            step: 1,
            mode: "browse", // browse | manual
            owner: defaultOwner,
            filter: "",
            loading: false,
            error: "",
            source: "",
            canViewPrivate: false,
            items: [],
            loadedOwner: "",
            selectedRepo: "",
            branch: "main",
            lane: "awrun",
            primary: repos.length === 0,
          };
        }
        var rw = state.repoWiz;
        async function fetchOwnerRepos(ownerName) {
          var cleanOwner = String(ownerName || "").trim().replace(/^@/, "");
          if (!cleanOwner) return;
          rw.loading = true;
          rw.error = "";
          rw.loadedOwner = cleanOwner;
          render();
          try {
            var qs = "?owner=" + encodeURIComponent(cleanOwner);
            var dataOut = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/available-repos" + qs);
            var arr = Array.isArray(dataOut.repos) ? dataOut.repos : [];
            rw.source = String(dataOut.source || "");
            rw.canViewPrivate = Boolean(dataOut.can_view_private);
            rw.items = arr.map(function (it) {
              return {
                full_name: it.display_name || it.full_name,
                raw_full_name: it.full_name,
                description: it.description || "",
                default_branch: it.default_branch || "main",
                language: it.language || "",
                private: Boolean(it.private),
                open_issues_count: typeof it.open_issues_count === "number" ? it.open_issues_count : null,
              };
            });
          } catch (err) {
            rw.error = (err && err.message) || "Could not load GitHub repositories";
            rw.items = [];
          } finally {
            rw.loading = false;
            render();
          }
        }
        if (rw.mode === "browse" && rw.loadedOwner !== rw.owner && !rw.loading) {
          fetchOwnerRepos(rw.owner);
        }

        var rwHead = el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px" }, [
          el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, [
            el("span", { style: "font-weight:700;font-size:13.5px;color:var(--ink)", text: "Add Repository" }),
            rw.source ? el("span", {
              className: "oaw-eng-pill " + (rw.canViewPrivate ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"),
              text: rw.canViewPrivate ? ("Private + Public · " + rw.source) : ("Public Only · " + rw.source),
            }) : null,
          ]),
          el("div", { style: "display:flex;align-items:center;gap:8px;font-size:12px" }, [
            el("span", { className: "oaw-eng-pill " + (rw.step === 1 ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: "1 · Pick Repository" }),
            el("span", { style: "color:var(--muted)", text: "—" }),
            el("span", { className: "oaw-eng-pill " + (rw.step === 2 ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: "2 · Configure & Attach" }),
          ]),
        ]);

        var rwBody;
        if (rw.step === 1) {
          var ownerIn = el("input", { className: "oaw-eng-input", style: "flex:1 1 160px", value: rw.owner, placeholder: "GitHub org or username (e.g. Aitherium)" });
          var filterIn = el("input", {
            className: "oaw-eng-input",
            style: "flex:1 1 180px",
            value: rw.filter,
            placeholder: "Filter repositories by name…",
            onInput: function () { rw.filter = filterIn.value; render(); },
          });
          var manualIn = el("input", {
            className: "oaw-eng-input",
            value: rw.selectedRepo,
            placeholder: "owner/repo or https://github.com/owner/repo",
            onInput: function () { rw.selectedRepo = manualIn.value; },
          });
          var q = String(rw.filter || "").trim().toLowerCase();
          var visibleItems = rw.items.filter(function (it) {
            return !q || it.full_name.toLowerCase().indexOf(q) >= 0 || it.description.toLowerCase().indexOf(q) >= 0;
          });
          var modeTabs = el("div", { style: "display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm" + (rw.mode === "browse" ? " oaw-eng-btn-pri" : ""),
              text: "Browse GitHub Repos",
              onClick: function () { rw.mode = "browse"; render(); },
            }),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm" + (rw.mode === "manual" ? " oaw-eng-btn-pri" : ""),
              text: "Paste URL / owner/repo",
              onClick: function () { rw.mode = "manual"; render(); },
            }),
          ]);

          if (rw.mode === "manual") {
            rwBody = el("div", null, [
              modeTabs,
              el("div", { className: "oaw-eng-form" }, [
                el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Repository URL or owner/repo *", manualIn]),
              ]),
              el("div", { className: "oaw-eng-actions", style: "margin-top:10px;justify-content:flex-end" }, [
                el("button", {
                  type: "button",
                  className: "oaw-eng-btn oaw-eng-btn-pri",
                  text: "Next: Configure →",
                  onClick: function () {
                    if (!String(rw.selectedRepo || "").trim()) { setNotice("Enter a repository first.", true); return; }
                    rw.step = 2;
                    render();
                  },
                }),
              ]),
            ]);
          } else {
            var repoGrid = el("div", { className: "oaw-eng-repo-grid" });
            if (rw.loading) {
              repoGrid.appendChild(el("div", { className: "oaw-eng-empty", text: "Loading private & public repositories for " + rw.owner + "…" }));
            } else if (rw.error) {
              repoGrid.appendChild(el("div", { className: "oaw-eng-empty", text: rw.error + " — switch to Paste URL above or try another org/user." }));
            } else if (!visibleItems.length) {
              repoGrid.appendChild(el("div", { className: "oaw-eng-empty", text: "No matching repositories found for " + rw.owner + "." }));
            } else {
              visibleItems.slice(0, 40).forEach(function (it) {
                var sel = rw.selectedRepo === it.full_name;
                var metaParts = [];
                if (it.language) metaParts.push(it.language);
                metaParts.push("branch: " + it.default_branch);
                if (typeof it.open_issues_count === "number") metaParts.push(String(it.open_issues_count) + " open");
                repoGrid.appendChild(el("button", {
                  type: "button",
                  className: "oaw-eng-repo-card" + (sel ? " is-sel" : ""),
                  onClick: function () {
                    rw.selectedRepo = it.full_name;
                    rw.branch = it.default_branch || "main";
                    rw.step = 2;
                    render();
                  },
                }, [
                  el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap" }, [
                    el("span", { style: "font-weight:700;font-size:12.5px;color:var(--ink);overflow-wrap:anywhere", text: it.full_name }),
                    el("span", {
                      className: "oaw-eng-pill " + (it.private ? "oaw-eng-pill-warn" : "oaw-eng-pill-muted"),
                      text: it.private ? "🔒 PRIVATE" : "PUBLIC",
                    }),
                  ]),
                  el("div", { style: "font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis", text: metaParts.join(" · ") }),
                  it.description ? el("div", { style: "font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis", text: it.description }) : null,
                ]));
              });
            }
            rwBody = el("div", null, [
              modeTabs,
              el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center" }, [
                ownerIn,
                el("button", {
                  type: "button",
                  className: "oaw-eng-btn",
                  text: "Load Repos",
                  onClick: function () { rw.owner = ownerIn.value.trim() || defaultOwner; fetchOwnerRepos(rw.owner); },
                }),
                filterIn,
              ]),
              repoGrid,
            ]);
          }
        } else {
          var brIn = el("input", { className: "oaw-eng-input", value: rw.branch, onInput: function () { rw.branch = brIn.value; } });
          var impLane = el("select", { className: "oaw-eng-select", onChange: function () { rw.lane = impLane.value; } }, [
            el("option", { value: "awrun", text: "awrun (*.a30.run)", selected: rw.lane === "awrun" }),
            el("option", { value: "aithercomet", text: "AitherComet", selected: rw.lane === "aithercomet" }),
            el("option", { value: "aitherflow", text: "AitherFlow", selected: rw.lane === "aitherflow" }),
            el("option", { value: "cloudflare", text: "Cloudflare Workers", selected: rw.lane === "cloudflare" }),
          ]);
          rwBody = el("div", null, [
            el("div", { style: "padding:10px 12px;border-radius:10px;background:var(--paper);border:1px solid var(--accent);margin-bottom:10px;font-size:12.5px" }, [
              el("span", { style: "color:var(--muted)", text: "Selected repository: " }),
              el("b", { style: "color:var(--ink)", text: rw.selectedRepo }),
            ]),
            el("div", { className: "oaw-eng-form" }, [
              el("label", { className: "oaw-eng-field" }, ["Default Branch", brIn]),
              el("label", { className: "oaw-eng-field" }, ["Preview & Deploy Lane", impLane]),
            ]),
            el("div", { className: "oaw-eng-actions", style: "margin-top:12px;justify-content:space-between" }, [
              el("button", { type: "button", className: "oaw-eng-btn", text: "← Pick Different Repo", onClick: function () { rw.step = 1; render(); } }),
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "✓ Attach Repository to Space",
                onClick: async function () {
                  try {
                    await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/import", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ repo: rw.selectedRepo, default_branch: rw.branch || "main", deploy_lane: rw.lane, set_primary: Boolean(rw.primary) }),
                    });
                    state.openDrawer = "";
                    state.repoWiz = null;
                    setNotice("Attached " + rw.selectedRepo + " into Space.", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
            ]),
          ]);
        }

        panel.appendChild(el("div", { className: "oaw-eng-drawer" }, [rwHead, rwBody]));
      }

      if (state.openDrawer === "create_repo") {
        var cName = el("input", { className: "oaw-eng-input", placeholder: "new-repo-name" });
        var cOrg = el("input", { className: "oaw-eng-input", placeholder: "GitHub org (optional)" });
        var cLane = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "awrun", text: "awrun (*.a30.run)" }),
          el("option", { value: "aithercomet", text: "AitherComet" }),
          el("option", { value: "aitherflow", text: "AitherFlow" }),
        ]);
        panel.appendChild(el("div", { className: "oaw-eng-drawer" }, [
          el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Repository Name *", cName]),
            el("label", { className: "oaw-eng-field" }, ["Organization", cOrg]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Preview Lane", cLane]),
            el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "Create Private Repo & Scaffold",
                onClick: async function () {
                  try {
                    var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/create-repo", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ name: cName.value, org: cOrg.value, private: true, deploy_lane: cLane.value, scaffold_aitherflow: true }),
                    });
                    state.openDrawer = "";
                    setNotice("Created " + (out.repo && out.repo.repo_full_name), false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
            ]),
          ]),
        ]));
      }

      var list = el("div", { className: "oaw-eng-list" });
      if (!repos.length) {
        list.appendChild(el("div", { className: "oaw-eng-empty", text: "No GitHub repositories attached to this Space yet. Click '+ Add Repository' above to browse private & public repos." }));
      }
      repos.forEach(function (r) {
        var isPriv = String(r.visibility || "").toLowerCase() === "private" || Boolean(r.private);
        var ghHref = safeHttpsUrl(r.html_url || ("https://github.com/" + r.repo_full_name));
        var metaBits = ["branch: " + (r.default_branch || "main")];
        if (r.language) metaBits.push(r.language);
        if (typeof r.open_issues_count === "number") metaBits.push(String(r.open_issues_count) + " open issues");
        if (r.source) metaBits.push(r.source);
        list.appendChild(el("div", { className: "oaw-eng-row" }, [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              ghHref ? el("a", { href: ghHref, target: "_blank", rel: "noopener noreferrer", text: r.repo_full_name }) : el("span", { text: r.repo_full_name }),
              el("span", { className: "oaw-eng-pill " + (isPriv ? "oaw-eng-pill-warn" : "oaw-eng-pill-muted"), text: isPriv ? "🔒 PRIVATE" : "PUBLIC" }),
              r.is_primary ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "primary" }) : null,
              r.deploy_lane ? el("span", { className: "oaw-eng-pill", text: r.deploy_lane }) : null,
            ]),
            el("div", { className: "oaw-eng-meta", text: metaBits.join(" · ") }),
            r.description ? el("div", { className: "oaw-eng-desc", text: r.description }) : null,
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Issues & PRs",
              onClick: function () {
                state.tab = "issues";
                loadIssues({ repo: r.repo_full_name });
              },
            }),
            ghHref ? el("a", { href: ghHref, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "GitHub ↗" }) : null,
          ]),
        ]));
      });
      panel.appendChild(list);
      return panel;
    }

    function renderIssuesTab() {
      var m = state.devIssuesMeta;
      var repos = getNormalizedRepos();
      var panel = el("div", { className: "oaw-eng-panel" });

      panel.appendChild(el("div", { className: "oaw-eng-phead" }, [
        el("h4", null, [
          "GitHub Issues & Pull Requests",
          m.auth_source ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "via " + m.auth_source }) : null,
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", "data-act": "opentaskstab", text: "☑ Open Workspace Tasks" }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            disabled: m.loading,
            text: m.loading ? "Loading…" : "↻ Sync Issues",
            onClick: function () { loadIssues(); },
          }),
        ]),
      ]));

      var kindBtns = [
        { id: "all", label: "All" },
        { id: "issue", label: "Issues" },
        { id: "pr", label: "PRs" },
      ].map(function (k) {
        return el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-sm" + (m.kind === k.id ? " oaw-eng-btn-pri" : " oaw-eng-btn-ghost"),
          text: k.label,
          onClick: function () { loadIssues({ kind: k.id }); },
        });
      });
      var stateBtns = [
        { id: "open", label: "Open" },
        { id: "closed", label: "Closed" },
      ].map(function (st) {
        return el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-sm" + (m.state === st.id ? " oaw-eng-btn-pri" : " oaw-eng-btn-ghost"),
          text: st.label,
          onClick: function () { loadIssues({ state: st.id }); },
        });
      });
      var repoSel = repos.length > 1 ? el("select", {
        className: "oaw-eng-select",
        style: "width:auto;padding:5px 9px;font-size:11.5px",
        "aria-label": "Filter by repository",
        onChange: function () { loadIssues({ repo: repoSel.value }); },
      }, [el("option", { value: "", text: "All Attached Repos (" + repos.length + ")", selected: !m.repo })].concat(
        repos.map(function (r) {
          return el("option", { value: r.repo_full_name, text: r.repo_full_name, selected: m.repo === r.repo_full_name });
        })
      )) : null;
      var qInput = el("input", {
        className: "oaw-eng-input",
        style: "flex:1 1 170px;padding:6px 10px;font-size:12px",
        value: m.q || "",
        placeholder: "Filter issues & PRs by title, author, or label…",
        onInput: function () { m.q = qInput.value; render(); },
      });

      panel.appendChild(el("div", { className: "oaw-eng-filterbar" }, kindBtns.concat(stateBtns).concat([repoSel, qInput])));

      if (m.note) {
        panel.appendChild(el("div", { className: "oaw-eng-notice", style: "margin-bottom:10px" }, [
          el("span", { text: m.note }),
        ]));
      }

      var needle = String(m.q || "").trim().toLowerCase();
      var filtered = state.devIssues.filter(function (it) {
        if (!needle) return true;
        var hay = [it.title, it.author, it.repo_full_name, String(it.number || ""), (it.labels || []).join(" ")].join(" ").toLowerCase();
        return hay.indexOf(needle) >= 0;
      });

      var list = el("div", { className: "oaw-eng-list" });
      if (m.loading && !filtered.length) {
        list.appendChild(el("div", { className: "oaw-eng-empty", text: "Loading GitHub issues & pull requests…" }));
      } else if (!filtered.length) {
        list.appendChild(el("div", {
          className: "oaw-eng-empty",
          text: repos.length
            ? "No matching " + (m.state || "open") + " issues or pull requests found."
            : "Attach a GitHub repository in the Repos tab first to pull live issues & PRs into your Workspace.",
        }));
      }

      async function convertIssueToTask(it, shareToChat) {
        var key = String(it.repo_full_name || "") + ":" + String(it.number) + ":" + (shareToChat ? "chat" : "task");
        state.issueBusyKey = key;
        render();
        try {
          var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/issues/" + encodeURIComponent(String(it.number)) + "/to-task", {
            method: "POST",
            body: JSON.stringify({
              repo: it.repo_full_name,
              title: it.title,
              body: it.body || "",
              html_url: it.html_url || "",
              labels: Array.isArray(it.labels) ? it.labels : [],
              kind: it.kind || "Issue",
              share_to_chat: Boolean(shareToChat),
            }),
          });
          if (out && out.task && out.task.id) {
            it.linked_task_id = out.task.id;
          }
          if (onTasksChanged) onTasksChanged();
          var msg = shareToChat
            ? (out.shared_to_chat
                ? ("Shared " + it.kind + " #" + String(it.number) + " to #general Chat" + (out.created ? " & added to Tasks." : " (linked to existing Task)."))
                : ("Linked " + it.kind + " #" + String(it.number) + " in Tasks."))
            : (out.deduplicated
                ? (it.kind + " #" + String(it.number) + " is already tracked in Workspace Tasks.")
                : ("Added " + it.kind + " #" + String(it.number) + " to Workspace Tasks."));
          setNotice(
            msg,
            false,
            shareToChat
              ? { label: "Open # Chat →", act: "channel", c: "general" }
              : { label: "Open Tasks →", act: "opentaskstab" }
          );
        } catch (e) {
          setNotice(e.message, true);
        } finally {
          state.issueBusyKey = "";
          render();
        }
      }

      filtered.forEach(function (it) {
        var href = safeHttpsUrl(it.html_url);
        var isPr = String(it.kind || "").toUpperCase() === "PR";
        var isLinked = Boolean(it.linked_task_id);
        var taskKey = String(it.repo_full_name || "") + ":" + String(it.number) + ":task";
        var chatKey = String(it.repo_full_name || "") + ":" + String(it.number) + ":chat";
        var numLabel = (isPr ? "PR #" : "Issue #") + String(it.number);
        var metaParts = [it.repo_full_name];
        if (it.author) metaParts.push("by @" + it.author);
        if (typeof it.comments === "number" && it.comments > 0) metaParts.push(String(it.comments) + " comments");
        if (it.updated_at) metaParts.push("updated " + new Date(it.updated_at).toLocaleDateString());

        var labelPills = (Array.isArray(it.labels) ? it.labels : []).slice(0, 6).map(function (lb) {
          return el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: String(lb) });
        });
        if (isLinked) {
          labelPills.unshift(el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "✓ Tracked in Tasks" }));
        }

        list.appendChild(el("div", { className: "oaw-eng-row" }, [
          el("div", { className: "oaw-eng-row-main" }, [
            el("div", { className: "oaw-eng-name" }, [
              el("span", { className: "oaw-eng-pill " + (isPr ? "oaw-eng-pill-ok" : ""), text: numLabel }),
              href ? el("a", { href: href, target: "_blank", rel: "noopener noreferrer", text: it.title || numLabel }) : el("span", { text: it.title || numLabel }),
            ]),
            el("div", { className: "oaw-eng-meta", text: metaParts.join(" · ") }),
            labelPills.length ? el("div", { className: "oaw-eng-pills" }, labelPills) : null,
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm" + (isLinked ? "" : " oaw-eng-btn-pri"),
              disabled: state.issueBusyKey === taskKey,
              text: state.issueBusyKey === taskKey ? "Adding…" : (isLinked ? "✓ In Tasks" : "→ Add to Tasks"),
              onClick: function () { convertIssueToTask(it, false); },
            }),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              disabled: state.issueBusyKey === chatKey,
              text: state.issueBusyKey === chatKey ? "Sharing…" : "Share to # Chat",
              onClick: function () { convertIssueToTask(it, true); },
            }),
          ]),
        ]));
      });
      panel.appendChild(list);
      return panel;
    }

    function renderTunnelsTab() {
      var data = state.dev || {};
      var workspaces = data.workspaces || [];
      var previews = data.previews || [];
      var wrap = el("div");

      // AitherTunnel & awtunnel Dev Workspaces
      var wsBranch = el("input", { className: "oaw-eng-input", placeholder: "branch (main)", value: "main" });
      var wsLane = el("select", { className: "oaw-eng-select" }, [
        el("option", { value: "tunnel+awrun", text: "AitherTunnel (a30.link) + awrun (*.a30.run)" }),
        el("option", { value: "aithercomet", text: "AitherComet Dev Ring" }),
        el("option", { value: "aitherflow", text: "AitherFlow Runner" }),
      ]);
      var wsPanel = el("div", { className: "oaw-eng-panel" }, [
        el("div", { className: "oaw-eng-phead" }, [
          el("h4", null, ["AitherTunnel & awtunnel Dev Workspaces", el("span", { className: "oaw-eng-pill", text: "a30.link · a30.run" })]),
        ]),
        el("div", { className: "oaw-eng-form", style: "margin-bottom:12px" }, [
          el("label", { className: "oaw-eng-field" }, ["Branch", wsBranch]),
          el("label", { className: "oaw-eng-field" }, ["Runtime Tunnel Lane", wsLane]),
          el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri",
              text: "Provision Scoped Workspace",
              onClick: async function () {
                try {
                  await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/workspaces", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ branch: wsBranch.value, runtime_lane: wsLane.value }),
                  });
                  setNotice("Provisioned AitherTunnel dev workspace.", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]),
        el("div", { className: "oaw-eng-list" }, workspaces.length ? workspaces.map(function (w) {
          return el("div", { className: "oaw-eng-row" }, [
            el("div", { className: "oaw-eng-row-main" }, [
              el("div", { className: "oaw-eng-name" }, [w.workspace_slug, el("span", { className: "oaw-eng-pill", text: w.branch })]),
              el("div", { className: "oaw-eng-actions", style: "margin-top:6px" }, [
                el("a", { href: w.tunnel_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Open AitherTunnel ↗" }),
                el("a", { href: w.ssh_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Browser SSH ↗" }),
                el("a", { href: w.preview_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Preview ↗" }),
              ]),
            ]),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
              text: "Teardown",
              onClick: async function () {
                try {
                  await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/workspaces/" + encodeURIComponent(w.id), { method: "DELETE" });
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]);
        }) : [el("div", { className: "oaw-eng-empty", text: "No active dev workspaces yet." })]),
      ]);
      wrap.appendChild(wsPanel);

      // PR Preview Containers
      var prNum = el("input", { className: "oaw-eng-input", type: "number", min: "1", placeholder: "PR # (e.g. 42)" });
      var prLane = el("select", { className: "oaw-eng-select" }, [
        el("option", { value: "awrun", text: "awrun (*.a30.run)" }),
        el("option", { value: "aithercomet", text: "AitherComet" }),
        el("option", { value: "aitherflow", text: "AitherFlow" }),
      ]);
      var prPanel = el("div", { className: "oaw-eng-panel" }, [
        el("div", { className: "oaw-eng-phead" }, [el("h4", { text: "PR Preview Containers (*.a30.run)" })]),
        el("div", { className: "oaw-eng-form", style: "margin-bottom:12px" }, [
          el("label", { className: "oaw-eng-field" }, ["Pull Request Number", prNum]),
          el("label", { className: "oaw-eng-field" }, ["Deploy Lane", prLane]),
          el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn",
              text: "Deploy PR Preview",
              onClick: async function () {
                try {
                  await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/previews", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ pr_number: Number(prNum.value), deploy_lane: prLane.value }),
                  });
                  setNotice("Queued PR #" + prNum.value + " preview.", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]),
        el("div", { className: "oaw-eng-list" }, previews.length ? previews.map(function (p) {
          return el("div", { className: "oaw-eng-row" }, [
            el("div", { className: "oaw-eng-row-main" }, [
              el("div", { className: "oaw-eng-name" }, [
                "PR #" + p.pr_number + " · " + p.repo_full_name,
                el("span", { className: "oaw-eng-pill " + (p.status === "live" ? "oaw-eng-pill-ok" : ""), text: p.status + " · " + p.deploy_lane }),
              ]),
              el("div", { className: "oaw-eng-meta" }, [
                el("a", { href: p.preview_url, target: "_blank", rel: "noopener noreferrer", text: p.preview_url }),
              ]),
            ]),
            p.status !== "torn_down" ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
              text: "Teardown",
              onClick: async function () {
                try {
                  await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/previews/" + encodeURIComponent(p.id), { method: "DELETE" });
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
          ]);
        }) : [el("div", { className: "oaw-eng-empty", text: "No PR preview containers running." })]),
      ]);
      wrap.appendChild(prPanel);

      // Clean CLI Reference
      var cliText = [
        "# awtunnel: join home/fleet Headscale mesh & forward private ports",
        "awtunnel mesh join --server https://hs.aitherium.com --authkey-file ~/.awtunnel/join.key --install",
        "awtunnel mesh connect 100.64.0.10:8199 --local-port 8199",
        "",
        "# AitherTunnel (a30.link) & awrun (*.a30.run)",
        (data.cli && data.cli.tunnel_workspace) || ("adk tunnel connect --workspace " + slug + "-dev --zone a30.link"),
        (data.cli && data.cli.awrun_preview) || ("awrun deploy --host pr-1-" + slug + ".a30.run"),
      ].join("\n");
      wrap.appendChild(el("div", { className: "oaw-eng-panel" }, [
        el("div", { className: "oaw-eng-phead" }, [
          el("h4", { text: "CLI Integration (awtunnel · AitherTunnel · awbeam · awrun)" }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy CLI", onClick: function () { copyText(cliText); setNotice("Copied CLI commands.", false); } }),
        ]),
        el("pre", { className: "oaw-eng-code", text: cliText }),
      ]));
      return wrap;
    }

    function renderCollaboratorsTab() {
      var wrap = el("div");

      // 1. Live Workspace Members & Inline Role / RBAC Management (s/<slug>)
      var existingLogins = {};
      state.wsMembers.forEach(function (mb) { existingLogins[String(mb.login || "").toLowerCase()] = true; });
      var dlId = "oaw-collab-profiles-" + slug.replace(/[^a-z0-9]/gi, "");
      var dl = el("datalist", { id: dlId }, state.wsProfiles.filter(function (pr) {
        return pr && pr.login && !existingLogins[String(pr.login).toLowerCase()];
      }).slice(0, 80).map(function (pr) {
        return el("option", { value: pr.login, text: (pr.name && pr.name !== pr.login ? pr.name + " (@" + pr.login + ")" : "@" + pr.login) });
      }));
      var provLoginIn = el("input", { className: "oaw-eng-input", list: dlId, placeholder: "GitHub / openAW handle (e.g. aditazzz)" });
      var provNameIn = el("input", { className: "oaw-eng-input", placeholder: "Full name (optional)" });
      var provEmailIn = el("input", { className: "oaw-eng-input", type: "email", placeholder: "Email (optional)" });
      var provGhIdIn = el("input", { className: "oaw-eng-input", placeholder: "GitHub numeric ID (optional, auto-links OAuth)" });
      var provSpaceIn = el("input", { className: "oaw-eng-input", placeholder: "Aither Space handle (optional, e.g. aditazzz)" });
      var provRoleSel = el("select", { className: "oaw-eng-select" }, [
        el("option", { value: "contributor", text: "Contributor (repos, issues, tasks & PRs)" }),
        el("option", { value: "maintainer", text: "Maintainer / Lead (repo & Space RBAC)" }),
        el("option", { value: "member", text: "Member (read + Space rooms)" }),
      ]);

      var memPanel = el("div", { className: "oaw-eng-panel" }, [
        el("div", { className: "oaw-eng-phead" }, [
          el("h4", null, [
            "Workspace Members & AitherRBAC · s/" + slug,
            el("span", { className: "oaw-eng-pill", text: String(state.wsMembers.length) + " members" }),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: state.openDrawer === "provision_collab" ? "Close Form" : "+ Add / Pre-Provision Collaborator",
              onClick: function () { state.openDrawer = state.openDrawer === "provision_collab" ? "" : "provision_collab"; render(); },
            }),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Per-Tab & Override RBAC",
              onClick: function () {
                var btn = document.querySelector('[data-act="projsettings"]');
                if (btn) btn.click();
              },
            }),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Mesh Devices →",
              onClick: function () { state.tab = "mesh"; render(); },
            }),
          ]),
        ]),
        state.openDrawer === "provision_collab" ? el("div", { className: "oaw-eng-drawer" }, [
          el("div", { style: "font-weight:700;font-size:13px;color:var(--ink);margin-bottom:4px", text: "Add or Pre-Provision Collaborator (Zero-Friction GitHub OAuth Link)" }),
          el("p", { className: "oaw-eng-sub", style: "margin:0 0 10px", text: "Adds existing openAW members immediately or pre-provisions & links a collaborator's GitHub handle so signing in via GitHub OAuth drops them straight into this Space." }),
          el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["GitHub / openAW Handle *", provLoginIn, dl]),
            el("label", { className: "oaw-eng-field" }, ["Role", provRoleSel]),
            el("label", { className: "oaw-eng-field" }, ["Display Name (optional)", provNameIn]),
            el("label", { className: "oaw-eng-field" }, ["Email (optional)", provEmailIn]),
            el("label", { className: "oaw-eng-field" }, ["GitHub Numeric User ID (optional)", provGhIdIn]),
            el("label", { className: "oaw-eng-field" }, ["Aither Space @handle (optional)", provSpaceIn]),
            el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-pri",
                text: "✓ Provision & Link Collaborator",
                onClick: async function () {
                  var rawLogin = String(provLoginIn.value || "").trim().replace(/^@+/, "");
                  if (!rawLogin) { setNotice("Enter a GitHub or openAW handle first.", true); return; }
                  var payload = {
                    login: rawLogin,
                    role: provRoleSel.value,
                  };
                  if (provNameIn.value.trim()) payload.name = provNameIn.value.trim();
                  if (provEmailIn.value.trim()) payload.email = provEmailIn.value.trim();
                  if (provGhIdIn.value.trim()) payload.github_id = provGhIdIn.value.trim();
                  var rawSpace = String(provSpaceIn.value || "").trim().replace(/^@+/, "");
                  if (rawSpace) payload.aither_space_handle = rawSpace;
                  try {
                    var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/members/provision", {
                      method: "POST",
                      body: JSON.stringify(payload),
                    });
                    state.openDrawer = "";
                    var mObj = out.member || {};
                    setNotice("Provisioned @" + (mObj.login || rawLogin) + " (" + (mObj.role || provRoleSel.value) + ") into Space.", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }),
            ]),
          ]),
        ]) : null,
        el("div", { className: "oaw-eng-list" }, state.wsMembers.length ? state.wsMembers.map(function (mb) {
          var isOwn = mb.role === "owner";
          var ghHandle = mb.github_login ? String(mb.github_login).replace(/^@+/, "") : "";
          var spaceHandle = mb.aither_space_handle ? String(mb.aither_space_handle).trim().replace(/^@+/, "") : "";
          var spaceHref = spaceHandle
            ? safeHttpsUrl(mb.aither_space_url || ("https://aitherium.com/spaces/view/?h=" + encodeURIComponent(spaceHandle)))
            : "";
          var rSel = !isOwn ? el("select", {
            className: "oaw-eng-select",
            style: "width:auto;padding:5px 9px;font-size:11.5px",
            "aria-label": "Role for @" + mb.login,
            onChange: async function () {
              var nextRole = rSel.value;
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/members/" + encodeURIComponent(mb.login), {
                  method: "PATCH",
                  body: JSON.stringify({ role: nextRole }),
                });
                setNotice("Updated @" + mb.login + " role to " + nextRole + ".", false);
                load();
              } catch (e) { setNotice(e.message, true); load(); }
            },
          }, [
            el("option", { value: "member", text: "Member", selected: mb.role === "member" }),
            el("option", { value: "contributor", text: "Contributor", selected: mb.role === "contributor" }),
            el("option", { value: "lead", text: "Lead", selected: mb.role === "lead" }),
          ]) : null;
          return el("div", { className: "oaw-eng-row" }, [
            el("div", { className: "oaw-eng-row-main" }, [
              el("div", { className: "oaw-eng-name" }, [
                "@" + mb.login,
                mb.name && mb.name.toLowerCase() !== String(mb.login || "").toLowerCase() ? el("span", { className: "oaw-eng-meta", text: mb.name }) : null,
                ghHandle ? el("a", {
                  className: "oaw-eng-pill",
                  href: safeHttpsUrl("https://github.com/" + ghHandle),
                  target: "_blank",
                  rel: "noopener noreferrer",
                  text: "GitHub @" + ghHandle,
                }) : null,
                (spaceHandle && spaceHref) ? el("a", {
                  className: "oaw-eng-pill oaw-eng-pill-ok",
                  href: spaceHref,
                  target: "_blank",
                  rel: "noopener noreferrer",
                  title: "Open Aither Space @" + spaceHandle,
                  text: "✦ @" + spaceHandle + " ↗",
                }) : null,
                isOwn ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "owner" }) : el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: mb.role || "member" }),
              ]),
            ]),
            el("div", { className: "oaw-eng-actions" }, [
              rSel,
              !isOwn ? el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-sm",
                text: "Grant Mesh Device",
                onClick: function () {
                  state.prefillGrantee = mb.login;
                  state.tab = "mesh";
                  state.openDrawer = "new_grant";
                  render();
                },
              }) : null,
              !isOwn ? el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
                text: "Remove",
                onClick: async function () {
                  try {
                    await apiJson("/api/projects/" + encodeURIComponent(slug) + "/members/" + encodeURIComponent(mb.login), { method: "DELETE" });
                    setNotice("Removed @" + mb.login + " from s/" + slug + ".", false);
                    load();
                  } catch (e) { setNotice(e.message, true); }
                },
              }) : null,
            ]),
          ]);
        }) : [el("div", { className: "oaw-eng-empty", text: "No members loaded yet." })]),
      ]);
      wrap.appendChild(memPanel);

      // 2. Mint Shareable Aionyn Space Invite Link
      var roleSel = el("select", { className: "oaw-eng-select" }, [
        el("option", { value: "contributor", text: "Contributor (workspaces, repos & PR previews)" }),
        el("option", { value: "member", text: "Member (read + Space rooms)" }),
        el("option", { value: "lead", text: "Lead (repo management & Space RBAC)" }),
      ]);
      var activeInvites = state.wsInvites.filter(function (iv) {
        return !iv.revoked_at && (!iv.expires_at || Date.parse(iv.expires_at) > Date.now()) && (iv.max_uses === null || iv.max_uses === undefined || Number(iv.use_count || 0) < Number(iv.max_uses));
      });
      var invPanel = el("div", { className: "oaw-eng-panel" }, [
        el("div", { className: "oaw-eng-phead" }, [
          el("h4", null, [
            "Invite Space Collaborators via Aionyn SSO",
            el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: activeInvites.length + " active" }),
          ]),
        ]),
        el("p", { className: "oaw-eng-sub", style: "margin-bottom:12px", text: "Mints a clean /invite/<token> link that walks collaborators through Aionyn account creation and drops them straight into s/" + slug + ". Need device-level laptop/desktop isolation? Use Grant Mesh Device above or switch to Mesh · awbeam · awtunnel." }),
        el("div", { className: "oaw-eng-form" }, [
          el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Space Role", roleSel]),
          el("div", { className: "oaw-eng-span2 oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri",
              text: "Mint Aionyn Space Invite Link",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/invites", {
                    method: "POST",
                    body: JSON.stringify({ role: roleSel.value, max_uses: 5, expires_in_days: 14 }),
                  });
                  state.lastInviteUrl = out.invite_url || "";
                  copyText(state.lastInviteUrl);
                  setNotice("Invite link minted & copied to clipboard.", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]),
      ]);
      if (state.lastInviteUrl) {
        invPanel.appendChild(el("pre", { className: "oaw-eng-code", text: state.lastInviteUrl }));
      }
      if (activeInvites.length) {
        invPanel.appendChild(el("div", { className: "oaw-eng-list", style: "margin-top:12px" }, activeInvites.map(function (iv) {
          return el("div", { className: "oaw-eng-row" }, [
            el("div", { className: "oaw-eng-row-main" }, [
              el("div", { className: "oaw-eng-name" }, [
                iv.role + " invite",
                el("span", { className: "oaw-eng-pill", text: (iv.use_count || 0) + "/" + (iv.max_uses === null ? "∞" : iv.max_uses) + " used" }),
              ]),
              el("div", { className: "oaw-eng-meta", text: (iv.created_by ? "by @" + iv.created_by + " · " : "") + "expires " + (iv.expires_at ? new Date(iv.expires_at).toLocaleDateString() : "never") }),
            ]),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
              text: "Revoke",
              onClick: async function () {
                try {
                  await apiJson("/api/projects/" + encodeURIComponent(slug) + "/invites/" + encodeURIComponent(iv.id), { method: "DELETE" });
                  setNotice("Invite link revoked.", false);
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]);
        })));
      }
      wrap.appendChild(invPanel);
      return wrap;
    }

    function render() {
      destroyLiveBridge();
      container.textContent = "";
      var root = el("div", { className: "oaw-eng" });

      var data = state.dev || {};
      var proj = data.project || {};
      var integ = data.integrations || {};
      var repos = getNormalizedRepos();
      var primaryRepo = repos.find(function (r) { return r.is_primary; }) || repos[0] || null;
      var primaryPrivate = primaryRepo ? (String(primaryRepo.visibility || "").toLowerCase() === "private" || Boolean(primaryRepo.private)) : (String(proj.visibility || "").toLowerCase() === "private");
      var primaryGhUrl = primaryRepo ? safeHttpsUrl(primaryRepo.html_url || ("https://github.com/" + primaryRepo.repo_full_name)) : "";
      var openIssuesCt = state.devIssues.length || (primaryRepo && typeof primaryRepo.open_issues_count === "number" ? primaryRepo.open_issues_count : 0);

      // Workspace Engineering & Repos Header anchored to Space's linked repository
      var heroTitleKids = [
        primaryRepo ? primaryRepo.repo_full_name : ((proj.name || slug) + " · Engineering & Repos"),
        primaryRepo ? el("span", {
          className: "oaw-eng-pill " + (primaryPrivate ? "oaw-eng-pill-warn" : "oaw-eng-pill-muted"),
          text: primaryPrivate ? "🔒 PRIVATE" : "PUBLIC",
        }) : null,
        primaryRepo ? el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: "branch: " + (primaryRepo.default_branch || "main") }) : null,
        el("span", { className: "oaw-eng-pill", text: String(openIssuesCt) + " open issues/PRs" }),
      ];
      var heroSub = primaryRepo
        ? ("Connected workspace repository for " + (proj.name || slug) + " — sync GitHub issues directly into Tasks, collaborate in # Chat & Docs, and manage team access.")
        : ("Connect a private or public GitHub repository to sync Issues & PRs into " + (proj.name || slug) + " Tasks, Docs, and # Chat.");

      root.appendChild(el("div", { className: "oaw-eng-hero" }, [
        el("div", { className: "oaw-eng-top" }, [
          el("div", null, [
            el("div", { className: "oaw-eng-kicker" }, [
              "WORKSPACE ENGINEERING & REPOS · p/" + slug,
              integ.has_github_app || integ.github_installation_id
                ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "GitHub App Active" })
                : null,
            ]),
            el("h3", { className: "oaw-eng-title" }, heroTitleKids),
            el("p", { className: "oaw-eng-sub", text: heroSub }),
          ]),
          el("div", { className: "oaw-eng-actions" }, [
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "↻ Refresh", onClick: load }),
          ]),
        ]),
        el("div", { className: "oaw-eng-jumps", role: "navigation", "aria-label": "Workspace quick jumps" }, [
          el("button", { type: "button", className: "oaw-eng-jump", "data-act": "opentaskstab", text: "☑ Tasks" }),
          el("button", { type: "button", className: "oaw-eng-jump", "data-act": "opendocstab", text: "≡ Docs" }),
          el("button", { type: "button", className: "oaw-eng-jump", "data-act": "channel", "data-c": "general", text: "# Chat" }),
          primaryGhUrl ? el("a", { className: "oaw-eng-jump", href: primaryGhUrl, target: "_blank", rel: "noopener noreferrer", text: "GitHub ↗" }) : null,
          el("button", { type: "button", className: "oaw-eng-jump is-pri", "data-act": "openostab", text: "⊞ Open in Workstation / OpenCopilot" }),
        ]),
      ]));

      // Segmented Sub-Nav: Project Collaboration FIRST, Infra LAST
      var repoCt = repos.length;
      var issueCt = state.devIssues.length;
      var tunCt = ((data.workspaces && data.workspaces.length) || 0) + ((data.previews && data.previews.length) || 0);
      var meshCt = state.meshDevices.length + state.beamMachines.length + state.fleetNodes.length;
      var tabs = [
        { id: "repos", label: "Repos", count: repoCt },
        { id: "issues", label: "Issues & PRs", count: issueCt },
        { id: "invites", label: "Collaborators", count: state.wsMembers.length || 0 },
        { id: "tunnels", label: "Previews & Tunnels", count: tunCt },
        { id: "mesh", label: "Mesh & Infra", count: meshCt },
      ];
      root.appendChild(el("div", { className: "oaw-eng-seg", role: "tablist" }, tabs.map(function (t) {
        return el("button", {
          type: "button",
          role: "tab",
          "aria-selected": state.tab === t.id ? "true" : "false",
          className: "oaw-eng-tab" + (state.tab === t.id ? " is-on" : ""),
          onClick: function () {
            state.tab = t.id;
            state.openDrawer = "";
            render();
            if (t.id === "issues" && !state.devIssues.length && !state.devIssuesMeta.loading) {
              loadIssues();
            }
          },
        }, [
          t.label,
          t.count !== null ? el("span", { className: "oaw-eng-ct", text: String(t.count) }) : null,
        ]);
      })));

      if (state.notice) {
        var noticeBtns = [];
        if (state.noticeAction) {
          var actProps = {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: state.noticeAction.label,
          };
          if (state.noticeAction.act) actProps["data-act"] = state.noticeAction.act;
          if (state.noticeAction.c) actProps["data-c"] = state.noticeAction.c;
          if (state.noticeAction.onClick) actProps.onClick = state.noticeAction.onClick;
          noticeBtns.push(el("button", actProps));
        }
        noticeBtns.push(el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
          text: "✕",
          onClick: function () { state.notice = ""; state.noticeAction = null; render(); },
        }));
        root.appendChild(el("div", { className: "oaw-eng-notice" + (state.noticeErr ? " is-err" : "") }, [
          el("span", { text: state.notice }),
          el("div", { className: "oaw-eng-actions" }, noticeBtns),
        ]));
      }

      if (state.loading) {
        root.appendChild(el("div", { className: "oaw-eng-empty", text: "Loading Workspace Engineering, Repos & Issues…" }));
        container.appendChild(root);
        return;
      }

      if (state.tab === "repos") root.appendChild(renderReposTab());
      else if (state.tab === "issues") root.appendChild(renderIssuesTab());
      else if (state.tab === "invites") root.appendChild(renderCollaboratorsTab());
      else if (state.tab === "tunnels") root.appendChild(renderTunnelsTab());
      else root.appendChild(renderMeshTab());

      container.appendChild(root);
    }

    load();
  }

  window.OpenAWDevPanel = { mount: mount };
})();
