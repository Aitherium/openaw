/* openAW Obsidian Code, Mesh & Infrastructure Console — Wizard-First + Pop-Out Inspectors
 * Strict-CSP safe (zero inline handlers, zero innerHTML, zero hardcoded hex colors), zero-overflow responsive layout.
 * Exposes window.OpenAWDevPanel.mount(container, slug, opts)
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-dev-panel-styles-v6";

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
    ["openaw-dev-panel-styles", "openaw-dev-panel-styles-v2", "openaw-dev-panel-styles-v3", "openaw-dev-panel-styles-v4", "openaw-dev-panel-styles-v5"].forEach(function (id) {
      var prev = document.getElementById(id);
      if (prev) prev.remove();
    });
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".oaw-eng{box-sizing:border-box;width:100%;max-width:100%;min-width:0;padding:12px 14px 28px;color:var(--ink);font-family:var(--font,Inter,system-ui,-apple-system,sans-serif);overflow-x:hidden}",
      ".oaw-eng *,.oaw-eng *::before,.oaw-eng *::after,.oaw-eng-modal *,.oaw-eng-modal *::before,.oaw-eng-modal *::after{box-sizing:border-box;min-width:0}",
      ".oaw-eng-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}",
      ".oaw-eng-bar-l{display:flex;align-items:center;gap:8px;min-width:0;flex:1;flex-wrap:wrap}",
      ".oaw-eng-title{margin:0;font-size:15px;font-weight:700;letter-spacing:-0.015em;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw-eng-sub{margin:0;color:var(--muted);font-size:12px;line-height:1.45}",
      ".oaw-eng-seg{display:flex;align-items:center;gap:4px;overflow-x:auto;scrollbar-width:none;padding:3px;border-radius:10px;background:var(--paper,var(--bg));border:1px solid var(--line);margin-bottom:10px}",
      ".oaw-eng-seg::-webkit-scrollbar{display:none}",
      ".oaw-eng-tab{appearance:none;border:1px solid transparent;background:transparent;color:var(--muted);padding:6px 10px;border-radius:7px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none;transition:background .12s,color .12s,border-color .12s}",
      ".oaw-eng-tab:hover{color:var(--ink);background:var(--hover)}",
      ".oaw-eng-tab.is-on{background:var(--active,var(--accent-soft));color:var(--ink);border-color:var(--accent-line,var(--accent))}",
      ".oaw-eng-ct{font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10.5px;padding:0 5px;border-radius:999px;background:var(--surface-2,var(--side));color:var(--muted)}",
      ".oaw-eng-tab.is-on .oaw-eng-ct{background:var(--accent-soft);color:var(--accent)}",
      ".oaw-eng-toolbar{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:10px}",
      ".oaw-eng-search{flex:1 1 160px;min-width:120px;background:var(--paper,var(--bg));color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:12px;outline:none}",
      ".oaw-eng-search:focus{border-color:var(--accent)}",
      ".oaw-eng-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}",
      ".oaw-eng-btn{appearance:none;border:1px solid var(--line);background:var(--surface-2,var(--side));color:var(--ink);border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;text-decoration:none;white-space:nowrap;transition:border-color .12s,background .12s}",
      ".oaw-eng-btn:hover{border-color:var(--accent);background:var(--hover);text-decoration:none}",
      ".oaw-eng-btn:disabled{opacity:.5;cursor:not-allowed}",
      ".oaw-eng-btn-pri{background:var(--accent);color:var(--accent-ink,var(--on-accent));border-color:var(--accent);font-weight:700}",
      ".oaw-eng-btn-pri:hover{filter:brightness(1.07);background:var(--accent);color:var(--accent-ink,var(--on-accent))}",
      ".oaw-eng-btn-ghost{background:transparent;border-color:var(--line);color:var(--muted)}",
      ".oaw-eng-btn-ghost:hover{color:var(--ink);border-color:var(--accent)}",
      ".oaw-eng-btn-danger{background:var(--danger-soft,var(--accent-soft));color:var(--danger,var(--err));border-color:var(--danger,var(--err))}",
      ".oaw-eng-btn-sm{padding:4px 8px;font-size:11.5px;border-radius:7px}",
      ".oaw-eng-subhead{font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin:12px 0 6px;display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".oaw-eng-table{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:10px;background:var(--sheet,var(--surface));overflow:hidden}",
      ".oaw-eng-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 11px;min-height:42px;border-bottom:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer;transition:background .1s;text-align:left;width:100%;border-left:0;border-right:0;border-top:0}",
      ".oaw-eng-item:last-child{border-bottom:0}",
      ".oaw-eng-item:hover{background:var(--hover)}",
      ".oaw-eng-item-l{display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow:hidden}",
      ".oaw-eng-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--muted)}",
      ".oaw-eng-dot.ok{background:var(--ok,var(--accent))}",
      ".oaw-eng-dot.bad{background:var(--danger,var(--err))}",
      ".oaw-eng-item-txt{display:flex;flex-direction:column;min-width:0;flex:1;overflow:hidden}",
      ".oaw-eng-item-name{font-size:12.5px;font-weight:620;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw-eng-item-sub{font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw-eng-item-r{display:flex;align-items:center;gap:6px;flex:none}",
      ".oaw-eng-pill{display:inline-flex;align-items:center;gap:4px;padding:1.5px 6.5px;border-radius:999px;font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10.5px;background:var(--accent-soft);color:var(--accent);border:1px solid var(--accent-line,var(--line));white-space:nowrap}",
      ".oaw-eng-pill-ok{background:var(--ok-soft,var(--accent-soft));color:var(--ok,var(--accent));border-color:var(--ok,var(--accent))}",
      ".oaw-eng-pill-warn{background:var(--gold-soft,var(--accent-soft));color:var(--gold,var(--warn,var(--accent)));border-color:var(--gold,var(--warn,var(--accent)))}",
      ".oaw-eng-pill-muted{background:var(--surface-2,var(--side));color:var(--muted);border-color:var(--line)}",
      ".oaw-eng-pill-bad{background:var(--danger-soft,var(--accent-soft));color:var(--danger,var(--err));border-color:var(--danger,var(--err))}",
      ".oaw-eng-notice{margin-bottom:10px;padding:8px 11px;border-radius:9px;font-size:12px;background:var(--accent-soft);border:1px solid var(--accent);color:var(--ink);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}",
      ".oaw-eng-notice.is-err{background:var(--danger-soft,var(--accent-soft));border-color:var(--danger,var(--err))}",
      ".oaw-eng-empty{padding:22px 14px;text-align:center;border:1px dashed var(--line);border-radius:10px;color:var(--muted);font-size:12.5px;display:flex;flex-direction:column;align-items:center;gap:8px}",
      ".oaw-eng-code{margin:6px 0 0;padding:10px 12px;background:var(--code-bg,var(--paper));border:1px solid var(--line);border-radius:8px;font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:11.5px;color:var(--ink);overflow-x:auto;white-space:pre-wrap;word-break:break-word;max-width:100%;max-height:260px;overflow-y:auto}",
      /* Pop-out Modal Overlay for Setup Wizard + Item Inspectors */
      ".oaw-eng-scrim{position:fixed;inset:0;z-index:260;background:color-mix(in srgb,var(--bg) 74%,transparent);backdrop-filter:blur(7px);display:flex;align-items:center;justify-content:center;padding:18px}",
      ".oaw-eng-modal{width:min(600px,100%);max-height:min(86dvh,760px);display:flex;flex-direction:column;border-radius:14px;background:var(--sheet,var(--surface));border:1px solid var(--line-strong,var(--line));box-shadow:var(--glass-shadow,var(--shadow));color:var(--ink);overflow:hidden}",
      ".oaw-eng-modal.is-wide{width:min(860px,100%)}",
      ".oaw-eng-mhead{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line);background:var(--paper,var(--bg));flex:none}",
      ".oaw-eng-mtitle{display:flex;align-items:center;gap:8px;min-width:0;flex:1;flex-wrap:wrap}",
      ".oaw-eng-mtitle h3{margin:0;font-size:14.5px;font-weight:700;color:var(--ink);letter-spacing:-0.01em}",
      ".oaw-eng-mbody{flex:1;min-height:0;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:12px}",
      ".oaw-eng-mfoot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px;border-top:1px solid var(--line);background:var(--paper,var(--bg));flex:none;flex-wrap:wrap}",
      ".oaw-eng-wiz-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}",
      "@media(max-width:560px){.oaw-eng-wiz-grid{grid-template-columns:minmax(0,1fr)}}",
      ".oaw-eng-wiz-card{appearance:none;text-align:left;padding:13px 14px;border-radius:11px;border:1px solid var(--line);background:var(--paper,var(--bg));color:var(--ink);cursor:pointer;display:flex;flex-direction:column;gap:5px;transition:border-color .12s,background .12s,transform .1s}",
      ".oaw-eng-wiz-card:hover{border-color:var(--accent);background:var(--accent-soft);transform:translateY(-1px)}",
      ".oaw-eng-wiz-card-t{font-size:13px;font-weight:700;color:var(--ink);display:flex;align-items:center;gap:7px}",
      ".oaw-eng-wiz-card-d{font-size:11.5px;color:var(--muted);line-height:1.4}",
      ".oaw-eng-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:11px 12px;border-radius:10px;background:var(--paper,var(--bg));border:1px solid var(--line)}",
      "@media(max-width:520px){.oaw-eng-kv{grid-template-columns:minmax(0,1fr)}}",
      ".oaw-eng-kv-k{font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);display:block}",
      ".oaw-eng-kv-v{font-size:12.5px;font-weight:600;color:var(--ink);word-break:break-word;display:block;margin-top:2px}",
      ".oaw-eng-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}",
      "@media(max-width:540px){.oaw-eng-form{grid-template-columns:minmax(0,1fr)}}",
      ".oaw-eng-span2{grid-column:1 / -1}",
      ".oaw-eng-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--muted)}",
      ".oaw-eng-input,.oaw-eng-select{width:100%;max-width:100%;background:var(--paper,var(--bg));color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:7px 10px;font-size:12.5px;outline:none}",
      ".oaw-eng-input:focus,.oaw-eng-select:focus{border-color:var(--accent)}",
      ".oaw-eng-checks{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(210px,100%),1fr));gap:6px;margin-top:2px}",
      ".oaw-eng-check{display:flex;align-items:flex-start;gap:7px;padding:7px 9px;border-radius:8px;background:var(--paper,var(--bg));border:1px solid var(--line);cursor:pointer;font-size:12px;color:var(--ink)}",
      ".oaw-eng-check input{margin-top:2px;accent-color:var(--accent);flex:none}",
      ".oaw-eng-check small{display:block;font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10px;color:var(--muted);margin-top:1px}",
      ".oaw-eng-repo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(200px,100%),1fr));gap:7px;max-height:240px;overflow-y:auto}",
      ".oaw-eng-repo-card{text-align:left;padding:9px 10px;border-radius:9px;cursor:pointer;border:1px solid var(--line);background:var(--paper,var(--bg));display:flex;flex-direction:column;gap:3px}",
      ".oaw-eng-repo-card:hover,.oaw-eng-repo-card.is-sel{border-color:var(--accent);background:var(--accent-soft)}",
      ".oaw-eng-steps{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted)}",
      ".oaw-eng-det{border:1px solid var(--line);border-radius:9px;padding:8px 11px;background:var(--paper,var(--bg))}",
      ".oaw-eng-det summary{cursor:pointer;font-size:12px;font-weight:600;color:var(--muted)}",
      ".oaw-eng-warn{padding:9px 11px;border-radius:9px;font-size:12px;line-height:1.45;background:var(--gold-soft,var(--accent-soft));border:1px solid var(--gold,var(--warn,var(--accent)));color:var(--ink)}",
      ".oaw-eng-cmdrow{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px}",
      ".oaw-eng-cmdlbl{font-family:var(--mono,'JetBrains Mono',ui-monospace,monospace);font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}",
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

  function mount(container, slugArg, optsArg) {
    if (!container) return;
    ensureStyles();
    var slug = "";
    var opts = optsArg || {};
    if (slugArg && typeof slugArg === "object") {
      opts = slugArg;
      slug = String(slugArg.slug || "openaw").trim().toLowerCase();
    } else {
      slug = String(slugArg || "openaw").trim().toLowerCase();
    }
    if (!slug) slug = "openaw";

    var tabAlias = {
      mesh: "devices",
      devices: "devices",
      planes: "meshes",
      meshes: "meshes",
      repos: "repos",
      issues: "repos",
      tunnels: "tunnels",
      invites: "access",
      access: "access",
    };
    var rawInit = String((opts && opts.initialTab) || "devices").toLowerCase();
    var onTasksChanged = opts && typeof opts.onTasksChanged === "function" ? opts.onTasksChanged : null;

    var state = {
      tab: tabAlias[rawInit] || "devices",
      repoSub: rawInit === "issues" ? "issues" : "repos",
      accessSub: "members",
      deviceFilter: "",
      deviceOnlineOnly: false,
      meshFilter: "",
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
      fleetNodes: [],
      wsMembers: [],
      wsInvites: [],
      wsProfiles: [],
      wsSwarmNodes: [],
      meshPlanes: [],
      nextSuggestedCidr: "100.65.0.0/16",
      meshTrusts: [],
      notice: "",
      noticeErr: false,
      noticeAction: null,
      // Pop-out Modal State: null | { kind: "wizard" | "device" | "beam" | "fleet" | "plane" | "trust" | "grant" | "cli" | "live", ... }
      modal: null,
      lastShareByGrant: {},
    };

    var activeLiveBridgeHandle = null;
    var modalHost = null;

    function destroyLiveBridge() {
      if (activeLiveBridgeHandle && typeof activeLiveBridgeHandle.destroy === "function") {
        activeLiveBridgeHandle.destroy();
      }
      activeLiveBridgeHandle = null;
    }

    function removeModalHost() {
      destroyLiveBridge();
      if (modalHost && modalHost.parentNode) {
        modalHost.parentNode.removeChild(modalHost);
      }
      modalHost = null;
    }

    function closeModal() {
      state.modal = null;
      removeModalHost();
    }

    function onEscKey(ev) {
      if (ev.key === "Escape" && state.modal) {
        ev.stopPropagation();
        closeModal();
      }
    }
    document.addEventListener("keydown", onEscKey);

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

    function getCaps() {
      return (state.meshCfg && state.meshCfg.capabilities) || [
        { id: "awbeam", label: "awbeam Sovereign Remote Desktop", ports: ["47984-48010", "5900", "9449"], default_on: true },
        { id: "awtunnel", label: "awtunnel & AitherTunnel", ports: ["22", "8199", "9443"], default_on: true },
        { id: "local_llm", label: "Local GPU / LLM Inference", ports: ["8199", "8126", "8124"], default_on: true },
        { id: "ssh", label: "SSH & Remote IDE", ports: ["22"], default_on: true },
        { id: "console", label: "Device Console & Telemetry", ports: ["9443", "9446"], default_on: false },
        { id: "strata_raid", label: "Private Mesh File Sync & RAID", ports: ["8138"], default_on: false },
      ];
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

    function openWizard(flow, extra) {
      var wiz = Object.assign({
        kind: "wizard",
        step: flow ? 2 : 1,
        flow: flow || "", // pair_beam | enroll_device | provision_mesh | add_plane | new_trust | new_grant | add_member | mint_invite | import_repo | create_repo | new_tunnel
        result: null,
        err: "",
        busy: false,
        // Shared form fields
        slug: "",
        name: "",
        preset: "workstation",
        cidr: "auto",
        dns: "",
        url: "",
        user: "",
        ports: "22, 5900, 8199, 9443, 9449, 47984-48010",
        exp: "",
        prefillGrantee: "",
      }, extra || {});
      state.modal = wiz;
      renderModal();
    }

    function openModal(spec) {
      state.modal = spec;
      renderModal();
    }

    /* =====================================================================
     * POP-OUT MODAL RENDERER (Wizard + Device/Trust/Plane/Grant/Live Inspectors)
     * ===================================================================== */
    function renderModal() {
      removeModalHost();
      if (!state.modal || !container.isConnected) return;
      var m = state.modal;

      var scrim = el("div", {
        className: "oaw-eng-scrim",
        onClick: function (ev) {
          if (ev.target === scrim) closeModal();
        },
      });
      var box = el("div", {
        className: "oaw-eng-modal" + (m.kind === "live" || m.kind === "trust" || m.kind === "grant" ? " is-wide" : ""),
        role: "dialog",
        "aria-modal": "true",
      });

      var closeBtn = el("button", {
        type: "button",
        className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
        text: "✕",
        title: "Close (Esc)",
        onClick: closeModal,
      });

      if (m.kind === "wizard") {
        buildWizardModal(box, m, closeBtn);
      } else if (m.kind === "device") {
        buildDeviceInspector(box, m, closeBtn);
      } else if (m.kind === "beam") {
        buildBeamInspector(box, m, closeBtn);
      } else if (m.kind === "fleet") {
        buildFleetInspector(box, m, closeBtn);
      } else if (m.kind === "plane") {
        buildPlaneInspector(box, m, closeBtn);
      } else if (m.kind === "trust") {
        buildTrustInspector(box, m, closeBtn);
      } else if (m.kind === "grant") {
        buildGrantInspector(box, m, closeBtn);
      } else if (m.kind === "cli") {
        buildCliInspector(box, closeBtn);
      } else if (m.kind === "live") {
        buildLiveSessionModal(box, m, closeBtn);
      }

      scrim.appendChild(box);
      document.body.appendChild(scrim);
      modalHost = scrim;
    }

    function buildLiveSessionModal(box, m, closeBtn) {
      var dev = m.device;
      var isPty = m.mode === "pty";
      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: (isPty ? "$_ Live Shell · " : "▶ Live Desktop · ") + (dev.display_name || dev.hostname) }),
          dev.mesh_ip ? el("span", { className: "oaw-eng-pill", text: dev.mesh_ip }) : null,
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-sm",
            text: isPty ? "▶ Switch to Desktop" : "$_ Switch to Shell",
            onClick: function () { m.mode = isPty ? "desktop" : "pty"; renderModal(); },
          }),
          closeBtn,
        ]),
      ]));
      var stage = el("div", { className: "oaw-eng-mbody" });
      box.appendChild(stage);
      if (window.OpenAWRemoteBridge) {
        activeLiveBridgeHandle = isPty
          ? window.OpenAWRemoteBridge.mountLiveTerminal(stage, dev, {
              onClose: closeModal,
              onOpenDesktop: function (d) { m.device = d; m.mode = "desktop"; renderModal(); },
            })
          : window.OpenAWRemoteBridge.mountDesktopViewer(stage, dev, {
              onClose: closeModal,
              onOpenShell: function (d) { m.device = d; m.mode = "pty"; renderModal(); },
            });
      } else {
        stage.appendChild(el("div", { className: "oaw-eng-empty", text: "OpenAWRemoteBridge viewer is still loading…" }));
      }
    }

    function buildDeviceInspector(box, m, closeBtn) {
      var d = state.meshDevices.find(function (x) { return x.id === m.id; }) ||
              state.sharedDevices.find(function (x) { return x.id === m.id; }) || m.device;
      if (!d) { closeModal(); return; }
      var isShared = Boolean(m.shared);
      var urlInput = el("input", {
        className: "oaw-eng-input",
        value: d.remote_url || "",
        placeholder: "https://" + d.hostname + ".a30.link",
      });
      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: d.display_name || d.hostname }),
          el("span", { className: "oaw-eng-pill " + (d.status === "online" ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: d.status || "online" }),
          isShared ? el("span", { className: "oaw-eng-pill", text: "Shared · " + (d.access_role || "user") }) : null,
        ]),
        closeBtn,
      ]));

      var body = el("div", { className: "oaw-eng-mbody" }, [
        el("div", { className: "oaw-eng-kv" }, [
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Hostname" }), el("span", { className: "oaw-eng-kv-v", text: d.hostname || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "AitherMesh IP" }), el("span", { className: "oaw-eng-kv-v", text: d.mesh_ip || "pending" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Class / Node" }), el("span", { className: "oaw-eng-kv-v", text: (d.device_class || "device") + (d.headscale_node_id ? " · node #" + d.headscale_node_id : "") })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Hardware / Origin" }), el("span", { className: "oaw-eng-kv-v", text: d.hardware_summary || (d.granted_by ? "Granted by @" + d.granted_by : "AitherMesh live node") })]),
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          d.remote_url ? el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri",
            text: "▶ Launch Live Desktop",
            onClick: function () { openModal({ kind: "live", device: d, mode: "desktop" }); },
          }) : null,
          d.remote_url ? el("button", {
            type: "button",
            className: "oaw-eng-btn",
            text: "$_ Open Live Shell",
            onClick: function () { openModal({ kind: "live", device: d, mode: "pty" }); },
          }) : null,
          d.mesh_ip ? el("button", {
            type: "button",
            className: "oaw-eng-btn",
            text: "Copy awtunnel CLI",
            onClick: function () {
              var cmd = "awtunnel mesh connect " + d.mesh_ip + ":8199 --local-port 8199";
              copyText(cmd);
              setNotice("Copied: " + cmd, false);
            },
          }) : null,
          d.mesh_ip ? el("button", {
            type: "button",
            className: "oaw-eng-btn",
            text: "Copy awbeam CLI",
            onClick: function () {
              var cmd = "awnix-remote connect " + d.mesh_ip;
              copyText(cmd);
              setNotice("Copied: " + cmd, false);
            },
          }) : null,
        ]),
        !isShared ? el("div", { className: "oaw-eng-det" }, [
          el("div", { style: "font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:6px", text: "In-Browser Remote Bridge URL (https://*.a30.link or https://*.aitherium.com)" }),
          el("div", { style: "display:flex;gap:8px;align-items:center" }, [
            urlInput,
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "Save URL",
              onClick: async function () {
                try {
                  await apiJson("/api/mesh/devices/" + encodeURIComponent(d.id), {
                    method: "PATCH",
                    body: JSON.stringify({ remote_url: urlInput.value.trim() }),
                  });
                  d.remote_url = urlInput.value.trim();
                  setNotice("Updated bridge URL for " + d.hostname, false);
                  load();
                  renderModal();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]) : null,
      ]);
      box.appendChild(body);
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
        !isShared ? el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
          text: "Archive Device",
          onClick: async function () {
            try {
              await apiJson("/api/mesh/devices/" + encodeURIComponent(d.id), { method: "DELETE" });
              closeModal();
              setNotice("Archived " + d.hostname, false);
              load();
            } catch (e) { setNotice(e.message, true); }
          },
        }) : el("span", { className: "oaw-eng-sub", text: "Shared via scoped RBAC grant" }),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
      ]));
    }

    function buildBeamInspector(box, m, closeBtn) {
      var bm = m.machine;
      var alreadyInMesh = bm.mesh_ip && state.meshDevices.some(function (d) { return d.mesh_ip === bm.mesh_ip; });
      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: bm.machine_name }),
          el("span", { className: "oaw-eng-pill", text: "awbeam · " + (bm.status || "paired") }),
          bm.sunshine_nvenc ? el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "NVENC" }) : null,
        ]),
        closeBtn,
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mbody" }, [
        el("div", { className: "oaw-eng-kv" }, [
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Mesh IP" }), el("span", { className: "oaw-eng-kv-v", text: bm.mesh_ip || "pending" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "OS" }), el("span", { className: "oaw-eng-kv-v", text: bm.os || "linux" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Pairing Code" }), el("span", { className: "oaw-eng-kv-v", text: bm.pairing_code || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Rescue URL" }), el("span", { className: "oaw-eng-kv-v", text: bm.rescue_url || "—" })]),
        ]),
        bm.connect_cmd ? el("pre", { className: "oaw-eng-code", text: bm.connect_cmd }) : null,
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
        el("div", { className: "oaw-eng-actions" }, [
          bm.connect_cmd ? el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy Connect CLI", onClick: function () { copyText(bm.connect_cmd); setNotice("Copied awbeam command.", false); } }) : null,
          !alreadyInMesh && bm.mesh_ip ? el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "+ Import to Mesh RBAC",
            onClick: async function () {
              try {
                await apiJson("/api/mesh/devices", {
                  method: "POST",
                  body: JSON.stringify({
                    hostname: bm.machine_name,
                    display_name: bm.machine_name + " (awbeam)",
                    mesh_ip: bm.mesh_ip,
                    device_class: "desktop",
                    hardware_summary: (bm.os || "linux") + (bm.sunshine_nvenc ? " · NVENC awbeam" : " · awbeam"),
                  }),
                });
                closeModal();
                setNotice("Imported " + bm.machine_name + " into Mesh RBAC.", false);
                load();
              } catch (e) { setNotice(e.message, true); }
            },
          }) : null,
        ]),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
      ]));
    }

    function buildFleetInspector(box, m, closeBtn) {
      var fn = m.node;
      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: fn.name || fn.hostname }),
          el("span", { className: "oaw-eng-pill " + (m.attached ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: m.attached ? "attached · s/" + slug : (fn.status || "online") }),
        ]),
        closeBtn,
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mbody" }, [
        el("div", { className: "oaw-eng-kv" }, [
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Hostname" }), el("span", { className: "oaw-eng-kv-v", text: fn.hostname || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Mesh IP" }), el("span", { className: "oaw-eng-kv-v", text: fn.mesh_ip || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "GPU / Model" }), el("span", { className: "oaw-eng-kv-v", text: [fn.gpu, fn.default_model].filter(Boolean).join(" · ") || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "OS" }), el("span", { className: "oaw-eng-kv-v", text: fn.os || "—" })]),
        ]),
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
        !m.attached ? el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
          text: "+ Attach to s/" + slug,
          onClick: async function () {
            try {
              await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/fleet/attach", {
                method: "POST",
                body: JSON.stringify({ node_ids: [fn.id] }),
              });
              closeModal();
              setNotice("Attached " + (fn.name || fn.hostname) + " to s/" + slug + ".", false);
              load();
            } catch (e) { setNotice(e.message, true); }
          },
        }) : el("span", { className: "oaw-eng-sub", text: "Attached to workspace s/" + slug }),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
      ]));
    }

    function buildPlaneInspector(box, m, closeBtn) {
      var pl = state.meshPlanes.find(function (x) { return x.id === m.id; }) || m.plane;
      if (!pl) { closeModal(); return; }
      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: pl.name }),
          el("span", { className: "oaw-eng-pill " + (pl.role === "operator" ? "oaw-eng-pill-ok" : ""), text: pl.role }),
          el("span", { className: "oaw-eng-pill", text: pl.cidr }),
        ]),
        closeBtn,
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mbody" }, [
        el("div", { className: "oaw-eng-kv" }, [
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Control Plane URL" }), el("span", { className: "oaw-eng-kv-v", text: pl.server_url || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Split-Horizon DNS" }), el("span", { className: "oaw-eng-kv-v", text: "*." + (pl.dns_domain || "mesh") })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Non-Overlapping CIDR" }), el("span", { className: "oaw-eng-kv-v", text: pl.cidr || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Status" }), el("span", { className: "oaw-eng-kv-v", text: pl.status || "active" })]),
        ]),
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
        el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
          text: "Archive Plane",
          onClick: async function () {
            try {
              await apiJson("/api/mesh/planes/" + encodeURIComponent(pl.id), { method: "DELETE" });
              closeModal();
              setNotice("Archived control plane " + pl.name + ".", false);
              load();
            } catch (e) { setNotice(e.message, true); }
          },
        }),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
      ]));
    }

    function buildTrustInspector(box, m, closeBtn) {
      var tr = state.meshTrusts.find(function (x) { return x.id === m.id; }) || m.trust;
      if (!tr) { closeModal(); return; }
      var killed = Boolean(tr.killswitch_active);
      var isMutual = tr.direction === "mutual";
      var myRole = tr.my_role === "peer" ? "peer" : "owner";
      var peerHandle = myRole === "peer" ? (tr.owner_login || "owner") : (tr.peer_login || "");
      var sub = m.sub || "overview";
      var srcTxt = tr.source_plane ? (tr.source_plane.name + " (" + tr.source_plane.cidr + ")") : tr.source_plane_id;
      var dstTxt = tr.target_plane ? (tr.target_plane.name + " (" + tr.target_plane.cidr + ")") : tr.target_plane_id;
      var dirArrow = isMutual ? " ⇄ " : " → ";

      async function runReconcile(applyLive) {
        m.reconciling = true;
        m.reconcileErr = "";
        renderModal();
        try {
          var payload = applyLive
            ? { dry_run: false, apply_live_policy: true }
            : { dry_run: true };
          var out = await apiJson("/api/mesh/trusts/" + encodeURIComponent(tr.id) + "/reconcile-policy", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          m.reconcile = out;
          if (applyLive) {
            if (out.applied) {
              setNotice("Live Headscale ACL policy reconciled for " + tr.label + ".", false);
              await load();
            } else if (out.blocked_reason === "unpolicied_headscale_guard") {
              setNotice("Blocked by safety guard: Headscale has no active policy yet.", true);
            } else {
              setNotice(out.warning || ("Policy not applied (" + (out.blocked_reason || "dry_run") + ")."), true);
            }
          }
        } catch (e) {
          m.reconcileErr = e.message || "Failed to reconcile policy.";
          setNotice(m.reconcileErr, true);
        }
        m.reconciling = false;
        renderModal();
      }

      function buildReconcileBlock() {
        var r = m.reconcile;
        var wrap = el("div", { style: "display:flex;flex-direction:column;gap:8px" });
        wrap.appendChild(el("div", { className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-sm",
            disabled: Boolean(m.reconciling),
            text: m.reconciling ? "Checking ACL Diff…" : "Preview ACL Diff",
            onClick: function () { runReconcile(false); },
          }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            disabled: Boolean(m.reconciling),
            text: "Apply Live Policy",
            onClick: function () { runReconcile(true); },
          }),
        ]));
        if (m.reconcileErr) {
          wrap.appendChild(el("div", { className: "oaw-eng-notice is-err" }, [el("span", { text: m.reconcileErr })]));
        }
        if (r) {
          var livePill = el("span", {
            className: "oaw-eng-pill " + (r.live_policy_present ? "oaw-eng-pill-ok" : "oaw-eng-pill-warn"),
            text: r.live_policy_present ? "Live Policy Present" : "Unpolicied Headscale",
          });
          var appliedPill = el("span", {
            className: "oaw-eng-pill " + (r.applied ? "oaw-eng-pill-ok" : (r.blocked_reason ? "oaw-eng-pill-bad" : "oaw-eng-pill-muted")),
            text: r.applied ? "APPLIED LIVE" : (r.blocked_reason ? ("BLOCKED: " + r.blocked_reason) : "DRY-RUN PREVIEW"),
          });
          var diff = r.diff_summary || {};
          var rules = Array.isArray(r.managed_rules) ? r.managed_rules : [];
          var rulesTxt = rules.length
            ? rules.map(function (rule) {
                var srcs = Array.isArray(rule.src) ? rule.src.join(", ") : String(rule.src || "");
                var dsts = Array.isArray(rule.dst) ? rule.dst.join(", ") : String(rule.dst || "");
                return (rule.action || "accept") + ": " + srcs + " -> " + dsts;
              }).join("\n")
            : "(no active managed tag-to-tag rules — trust may be kill-switched)";

          var det = el("details", { className: "oaw-eng-det", open: true }, [
            el("summary", { text: "Headscale Tag-to-Tag ACL Diff (" + rules.length + " managed rule" + (rules.length === 1 ? "" : "s") + ")" }),
            el("div", { className: "oaw-eng-actions", style: "margin-top:8px" }, [
              livePill,
              appliedPill,
              el("span", {
                className: "oaw-eng-pill oaw-eng-pill-muted",
                text: "+" + (diff.added_rules || 0) + " / -" + (diff.removed_rules || 0) + " rules · " + (diff.preserved_rule_count || 0) + " preserved",
              }),
            ]),
            r.blocked_reason === "unpolicied_headscale_guard" ? el("div", {
              className: "oaw-eng-warn",
              style: "margin-top:8px",
              text: "Safety Guard: Your Headscale server currently has no active ACL policy. Applying a partial tag-only policy would flip Headscale from default-allow to default-deny and lock out untagged nodes. Configure a baseline Headscale ACL first before applying live policy.",
            }) : (r.warning ? el("div", { className: "oaw-eng-warn", style: "margin-top:8px", text: r.warning }) : null),
            el("div", { className: "oaw-eng-cmdrow" }, [
              el("span", { className: "oaw-eng-cmdlbl", text: "Proposed Tag-to-Tag Rules" }),
              el("button", {
                type: "button",
                className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
                text: "Copy Policy JSON",
                onClick: function () {
                  copyText(JSON.stringify(r.proposed_policy || r, null, 2));
                  setNotice("Copied proposed Headscale ACL policy JSON.", false);
                },
              }),
            ]),
            el("pre", { className: "oaw-eng-code", text: rulesTxt }),
          ]);
          wrap.appendChild(det);
        }
        return wrap;
      }

      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: tr.label }),
          el("span", { className: "oaw-eng-pill " + (myRole === "owner" ? "oaw-eng-pill-ok" : "oaw-eng-pill-warn"), text: myRole === "owner" ? "Owner" : "Peer" }),
          el("span", { className: "oaw-eng-pill", text: isMutual ? "Mutual" : "One-Way" }),
          el("span", { className: "oaw-eng-pill " + (killed ? "oaw-eng-pill-bad" : "oaw-eng-pill-ok"), text: killed ? "KILL-SWITCH ENGAGED" : "ACTIVE" }),
        ]),
        closeBtn,
      ]));

      var subBar = el("div", { className: "oaw-eng-seg", style: "margin-bottom:4px" }, [
        { id: "overview", label: "Overview & Policy" },
        { id: "nftables", label: "nftables Rules" },
        { id: "dns", label: "Split-DNS & CLI" },
      ].map(function (stTab) {
        return el("button", {
          type: "button",
          className: "oaw-eng-tab" + (sub === stTab.id ? " is-on" : ""),
          text: stTab.label,
          onClick: async function () {
            m.sub = stTab.id;
            if ((stTab.id === "nftables" || stTab.id === "dns") && !m.bundle && !m.loadingBundle) {
              m.loadingBundle = true;
              renderModal();
              try {
                var out = await apiJson("/api/mesh/trusts/" + encodeURIComponent(tr.id) + "/bundle");
                m.bundle = out.bundle;
                m.trust = out.trust || tr;
              } catch (e) { setNotice(e.message, true); }
              m.loadingBundle = false;
            }
            renderModal();
          },
        });
      }));

      var body = el("div", { className: "oaw-eng-mbody" }, [subBar]);
      if (sub === "overview") {
        var scopesTxt = Array.isArray(tr.scopes) && tr.scopes.length ? tr.scopes.join(", ") : "custom ports";
        var ksDetail = killed
          ? ("ENGAGED" + (tr.killswitched_by ? " by @" + tr.killswitched_by : ""))
          : "Disengaged (traffic allowed per ACL)";
        body.appendChild(el("div", { className: "oaw-eng-kv" }, [
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Planes (" + (isMutual ? "Mutual" : "One-Way") + ")" }), el("span", { className: "oaw-eng-kv-v", text: srcTxt + dirArrow + dstTxt })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: myRole === "peer" ? "Invited By (Owner)" : "Peer" }), el("span", { className: "oaw-eng-kv-v", text: peerHandle ? "@" + peerHandle : "Local plane link" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Scopes & Allowed Ports" }), el("span", { className: "oaw-eng-kv-v", text: scopesTxt + " · " + ((tr.allowed_ports || []).join(", ") || "—") })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Kill-Switch / Live Policy" }), el("span", { className: "oaw-eng-kv-v", text: ksDetail + (tr.policy_applied_at ? " · applied " + tr.policy_applied_at : "") })]),
        ]));
        body.appendChild(buildReconcileBlock());
      } else if (m.loadingBundle) {
        body.appendChild(el("div", { className: "oaw-eng-empty", text: "Compiling stateful nftables & Split-DNS bundle…" }));
      } else if (m.bundle) {
        var b = m.bundle;
        if (sub === "nftables") {
          body.appendChild(el("div", { className: "oaw-eng-actions" }, [
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy nftables", onClick: function () { copyText(b.nftables); setNotice("Copied stateful nftables rules.", false); } }),
          ]));
          body.appendChild(el("pre", { className: "oaw-eng-code", text: b.nftables }));
        } else {
          var dnsTxt = (b.split_dns && b.split_dns.snippet ? b.split_dns.snippet + "\n\n" : "") +
            "# Emergency kill-switch:\n" + (b.killswitch ? [b.killswitch.command_off, b.killswitch.command_on, b.killswitch.command_status].join("\n") : "awnix-mesh-trust off");
          body.appendChild(el("div", { className: "oaw-eng-actions" }, [
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy Split-DNS & CLI", onClick: function () { copyText(dnsTxt); setNotice("Copied Split-DNS & kill-switch commands.", false); } }),
          ]));
          body.appendChild(el("pre", { className: "oaw-eng-code", text: dnsTxt }));
        }
      }

      box.appendChild(body);
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
        el("div", { className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-sm " + (killed ? "oaw-eng-btn-pri" : "oaw-eng-btn-danger"),
            text: killed ? "Restore Trust" : "Engage Kill-Switch",
            onClick: async function () {
              try {
                var out = await apiJson("/api/mesh/trusts/" + encodeURIComponent(tr.id) + "/killswitch", {
                  method: "POST",
                  body: JSON.stringify({ active: !killed }),
                });
                m.trust = out.trust;
                m.bundle = out.bundle;
                if (out.policy_reconcile) m.reconcile = out.policy_reconcile;
                setNotice(out.killswitch_active ? ("Kill-switch ENGAGED for " + tr.label) : ("Trust restored for " + tr.label), false);
                await load();
                renderModal();
              } catch (e) { setNotice(e.message, true); }
            },
          }),
          el("span", { className: "oaw-eng-sub", text: "Both Owner & Peer can toggle kill-switch." }),
        ]),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
      ]));
    }

    function buildGrantInspector(box, m, closeBtn) {
      var g = state.meshGrants.find(function (x) { return x.id === m.id; }) || m.grant;
      if (!g) { closeModal(); return; }
      var devSummary = (g.devices || []).map(function (d) { return d.hostname + (d.mesh_ip ? " (" + d.mesh_ip + ")" : ""); }).join(", ");
      var shareUrl = state.lastShareByGrant[g.id];
      var sub = m.sub || "overview";

      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: g.label }),
          el("span", { className: "oaw-eng-pill " + (g.status === "active" ? "oaw-eng-pill-ok" : "oaw-eng-pill-bad"), text: g.status }),
          el("span", { className: "oaw-eng-pill", text: g.acl_tag }),
        ]),
        closeBtn,
      ]));

      var subBar = el("div", { className: "oaw-eng-seg", style: "margin-bottom:4px" }, [
        { id: "overview", label: "Grant & Share Link" },
        { id: "acl", label: "Compiled ACL & Commands" },
      ].map(function (stTab) {
        return el("button", {
          type: "button",
          className: "oaw-eng-tab" + (sub === stTab.id ? " is-on" : ""),
          text: stTab.label,
          onClick: async function () {
            m.sub = stTab.id;
            if (stTab.id === "acl" && !m.acl && !m.loadingAcl) {
              m.loadingAcl = true;
              renderModal();
              try {
                var out = await apiJson("/api/mesh/grants/" + encodeURIComponent(g.id) + "/acl");
                m.acl = out.acl;
              } catch (e) { setNotice(e.message, true); }
              m.loadingAcl = false;
            }
            renderModal();
          },
        });
      }));

      var body = el("div", { className: "oaw-eng-mbody" }, [subBar]);
      if (sub === "overview") {
        body.appendChild(el("div", { className: "oaw-eng-kv" }, [
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Grantee" }), el("span", { className: "oaw-eng-kv-v", text: g.grantee_login ? "@" + g.grantee_login : "link holder" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Allowed Devices" }), el("span", { className: "oaw-eng-kv-v", text: devSummary || "none" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Capabilities" }), el("span", { className: "oaw-eng-kv-v", text: (g.capabilities || []).join(", ") || "—" })]),
          el("div", null, [el("span", { className: "oaw-eng-kv-k", text: "Allowed Ports" }), el("span", { className: "oaw-eng-kv-v", text: (g.allowed_ports || []).join(", ") || "—" })]),
        ]));
        if (g.status === "active") {
          body.appendChild(el("div", { className: "oaw-eng-actions" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "Mint 1-Click Share Link",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/mesh/shares", {
                    method: "POST",
                    body: JSON.stringify({ grant_id: g.id, max_uses: 3, expires_in_hours: 72 }),
                  });
                  state.lastShareByGrant[g.id] = out.share_url;
                  copyText(out.share_url);
                  setNotice("Minted & copied share link.", false);
                  renderModal();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
            state.meshCfg && state.meshCfg.can_live_sync ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Apply Live Headscale Tags",
              onClick: async function () {
                try {
                  var out = await apiJson("/api/mesh/grants/" + encodeURIComponent(g.id) + "/apply", { method: "POST", body: "{}" });
                  setNotice("Applied " + g.acl_tag + " live (" + ((out.headscale && out.headscale.results && out.headscale.results.length) || 0) + " nodes).", false);
                } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
          ]));
        }
        if (shareUrl) {
          var adkCmd = "adk join " + shareUrl;
          body.appendChild(el("div", { className: "oaw-eng-cmdrow" }, [
            el("span", { className: "oaw-eng-cmdlbl", text: "1-Command Onboarding (Recommended)" }),
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "Copy adk join", onClick: function () { copyText(adkCmd); setNotice("Copied: " + adkCmd, false); } }),
          ]));
          body.appendChild(el("pre", { className: "oaw-eng-code", text: adkCmd }));
          body.appendChild(el("div", { className: "oaw-eng-cmdrow" }, [
            el("span", { className: "oaw-eng-cmdlbl", text: "Browser Share Link (Fallback)" }),
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "Copy Link", onClick: function () { copyText(shareUrl); setNotice("Copied share link.", false); } }),
          ]));
          body.appendChild(el("pre", { className: "oaw-eng-code", text: shareUrl }));
        }
      } else if (m.loadingAcl) {
        body.appendChild(el("div", { className: "oaw-eng-empty", text: "Compiling Headscale ACL policy…" }));
      } else if (m.acl) {
        var aclJsonStr = JSON.stringify(m.acl.policy, null, 2);
        var cmdLines = [
          (m.acl.apply_commands.tag_nodes || []).join("\n"),
          m.acl.apply_commands.mint_preauth_key,
          m.acl.apply_commands.client_join,
        ].filter(Boolean).join("\n\n");
        body.appendChild(el("div", { className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy ACL JSON", onClick: function () { copyText(aclJsonStr); setNotice("Copied ACL JSON.", false); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy CLI Commands", onClick: function () { copyText(cmdLines); setNotice("Copied CLI commands.", false); } }),
        ]));
        body.appendChild(el("pre", { className: "oaw-eng-code", text: cmdLines + "\n\n" + aclJsonStr }));
      }

      box.appendChild(body);
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
        g.status === "active" ? el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
          text: "Revoke Grant",
          onClick: async function () {
            try {
              await apiJson("/api/mesh/grants/" + encodeURIComponent(g.id) + "/revoke", { method: "POST", body: "{}" });
              closeModal();
              setNotice("Revoked " + g.acl_tag + ".", false);
              load();
            } catch (e) { setNotice(e.message, true); }
          },
        }) : el("span", { className: "oaw-eng-sub", text: "Grant revoked" }),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
      ]));
    }

    function buildCliInspector(box, closeBtn) {
      var data = state.dev || {};
      var cliText = [
        "# 1-Command Onboarding (Mesh Share or Two-Sided Trust)",
        "adk join <openaw-share-or-trust-url>",
        "",
        "# Raw Fallback: Join AitherMesh via awtunnel / tailscale",
        "awtunnel mesh join --server https://hs.aitherium.com --authkey-file ~/.awtunnel/join.key --install",
        "awtunnel mesh connect 100.64.0.10:8199 --local-port 8199",
        "",
        "# AitherTunnel (a30.link) & awrun (*.a30.run)",
        (data.cli && data.cli.tunnel_workspace) || ("adk tunnel connect --workspace " + slug + "-dev --zone a30.link"),
        (data.cli && data.cli.awrun_preview) || ("awrun deploy --host pr-1-" + slug + ".a30.run"),
      ].join("\n");
      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [el("h3", { text: "CLI Integration · awtunnel · awbeam · awrun" })]),
        closeBtn,
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mbody" }, [
        el("pre", { className: "oaw-eng-code", text: cliText }),
      ]));
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "Copy Commands", onClick: function () { copyText(cliText); setNotice("Copied CLI commands.", false); } }),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
      ]));
    }

    /* =====================================================================
     * MULTI-STEP POP-OUT SETUP WIZARD (Step 1 Pick Goal -> Step 2 Configure -> Step 3 Ready!)
     * ===================================================================== */
    function buildWizardModal(box, w, closeBtn) {
      var flowTitles = {
        "": "Setup Wizard · w/" + slug,
        invite_trust: "Invite Person to Trust",
        pair_beam: "Pair awbeam Machine",
        enroll_device: "Enroll Mesh Device",
        provision_mesh: "Provision Sovereign Mesh + Trust",
        add_plane: "Add Sovereign Mesh Plane",
        new_trust: "Create One-Way Trust",
        new_grant: "Scoped Device RBAC Grant",
        add_member: "Add / Pre-Provision Collaborator",
        mint_invite: "Mint Aionyn Space Invite",
        import_repo: "Attach GitHub Repository",
        create_repo: "Create Private Repository",
        new_tunnel: "Provision Tunnel or PR Preview",
      };
      var stepNum = w.result ? 3 : (w.flow ? 2 : 1);

      box.appendChild(el("div", { className: "oaw-eng-mhead" }, [
        el("div", { className: "oaw-eng-mtitle" }, [
          el("h3", { text: flowTitles[w.flow] || "Setup Wizard" }),
          el("div", { className: "oaw-eng-steps" }, [
            el("span", { className: "oaw-eng-pill " + (stepNum === 1 ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: "1 · Choose" }),
            el("span", { className: "oaw-eng-pill " + (stepNum === 2 ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: "2 · Configure" }),
            el("span", { className: "oaw-eng-pill " + (stepNum === 3 ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: "3 · Done" }),
          ]),
        ]),
        closeBtn,
      ]));

      var body = el("div", { className: "oaw-eng-mbody" });
      if (w.err) {
        body.appendChild(el("div", { className: "oaw-eng-notice is-err" }, [el("span", { text: w.err })]));
      }

      // STEP 3: Done / Result
      if (w.result) {
        body.appendChild(el("div", { style: "font-weight:700;font-size:13.5px;color:var(--ok,var(--accent))", text: "✓ " + (w.result.title || "Configured") }));
        if (w.result.subtitle) body.appendChild(el("p", { className: "oaw-eng-sub", text: w.result.subtitle }));
        if (w.result.primaryCmd) {
          body.appendChild(el("div", { className: "oaw-eng-cmdrow" }, [
            el("span", { className: "oaw-eng-cmdlbl", text: "1-Command CLI Onboarding (Recommended)" }),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "Copy adk join",
              onClick: function () { copyText(w.result.primaryCmd); setNotice("Copied: " + w.result.primaryCmd, false); },
            }),
          ]));
          body.appendChild(el("pre", { className: "oaw-eng-code", text: w.result.primaryCmd }));
        }
        if (w.result.inviteUrl) {
          body.appendChild(el("div", { className: "oaw-eng-cmdrow" }, [
            el("span", { className: "oaw-eng-cmdlbl", text: "Invite Link (Send to Peer)" }),
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Copy Invite Link",
              onClick: function () { copyText(w.result.inviteUrl); setNotice("Copied invite link.", false); },
            }),
          ]));
          body.appendChild(el("pre", { className: "oaw-eng-code", text: w.result.inviteUrl }));
        }
        if (w.result.blurb || w.result.dmGrantee) {
          var shareBtns = [];
          if (w.result.dmGrantee) {
            shareBtns.push(el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
              text: "💬 Open DM with @" + w.result.dmGrantee,
              onClick: function () {
                if (w.result.blurb) copyText(w.result.blurb);
                closeModal();
                if (window.OpenAWSocial && typeof window.OpenAWSocial.openDmsModal === "function") {
                  window.OpenAWSocial.openDmsModal(w.result.dmGrantee);
                  setNotice("Opened DM with @" + w.result.dmGrantee + " (invite blurb copied to clipboard).", false);
                } else {
                  window.location.href = "/messages";
                }
              },
            }));
          }
          if (w.result.blurb) {
            shareBtns.push(el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm",
              text: "Copy Ready-to-Send Blurb",
              onClick: function () { copyText(w.result.blurb); setNotice("Copied ready-to-send invite blurb.", false); },
            }));
          }
          body.appendChild(el("div", { className: "oaw-eng-actions" }, shareBtns));
        }
        if (w.result.code) {
          if (w.result.codeLabel) {
            body.appendChild(el("div", { className: "oaw-eng-cmdrow" }, [
              el("span", { className: "oaw-eng-cmdlbl", text: w.result.codeLabel }),
            ]));
          }
          body.appendChild(el("pre", { className: "oaw-eng-code", text: w.result.code }));
        }
        box.appendChild(body);
        box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "← Run Another Wizard", onClick: function () { openWizard(""); } }),
          el("div", { className: "oaw-eng-actions" }, [
            w.result.copyValue ? el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Copy Output", onClick: function () { copyText(w.result.copyValue); setNotice("Copied to clipboard.", false); } }) : null,
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "Done", onClick: closeModal }),
          ]),
        ]));
        return;
      }

      // STEP 1: Pick Goal
      if (!w.flow) {
        body.appendChild(el("p", { className: "oaw-eng-sub", text: "Pick one guided flow. Everything else stays out of your way." }));
        var cards = [
          { flow: "invite_trust", t: "🤝 Invite Person to Trust", d: "Generate a /mesh/trust/ link & 1-command adk join for Mutual or One-Way federation." },
          { flow: "provision_mesh", t: "🛡️ Sovereign Mesh + One-Way Trust", d: "Auto-allocate " + state.nextSuggestedCidr + ", Split-DNS, nftables & kill-switch in 1 step." },
          { flow: "pair_beam", t: "⚡ Pair awbeam Machine", d: "Mint a 1-command pairing code for 4K desktop & remote shell." },
          { flow: "enroll_device", t: "💻 Enroll Mesh Device", d: "Register a desktop, laptop, or server with an AitherMesh IP & bridge URL." },
          { flow: "new_grant", t: "🔑 Scoped Device RBAC Grant", d: "Lock a teammate to specific machines & ports with a 1-click share link." },
          { flow: "add_member", t: "👤 Add Member / Invite Link", d: "Add a GitHub/openAW collaborator or mint an Aionyn SSO invite." },
          { flow: "import_repo", t: "📦 Connect or Create GitHub Repo", d: "Browse private & public repos, sync Issues into Tasks, or scaffold new." },
          { flow: "new_tunnel", t: "🌐 Tunnel Workspace or PR Preview", d: "Spin up an AitherTunnel (a30.link) or awrun (*.a30.run) preview." },
          { flow: "new_trust", t: "⇄ Link Existing Mesh Planes", d: "Add a standalone control plane or compile a one-way trust between two planes." },
        ];
        body.appendChild(el("div", { className: "oaw-eng-wiz-grid" }, cards.map(function (c) {
          return el("button", {
            type: "button",
            className: "oaw-eng-wiz-card",
            onClick: function () { w.flow = c.flow; w.err = ""; renderModal(); },
          }, [
            el("span", { className: "oaw-eng-wiz-card-t", text: c.t }),
            el("span", { className: "oaw-eng-wiz-card-d", text: c.d }),
          ]);
        })));
        box.appendChild(body);
        box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [
          (state.meshCfg && state.meshCfg.can_live_sync) ? el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-sm",
            text: "↻ Sync Live Headscale Nodes",
            onClick: async function () {
              try {
                var out = await apiJson("/api/mesh/headscale/sync", { method: "POST", body: "{}" });
                w.result = { title: "Synced " + out.count + " live nodes from hs.aitherium.com" };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          }) : el("span"),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Close", onClick: closeModal }),
        ]));
        return;
      }

      // STEP 2: Focused Form per Flow
      var footAction = null;
      var backBtn = el("button", {
        type: "button",
        className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
        text: "← All Flows",
        onClick: function () { w.flow = ""; w.err = ""; renderModal(); },
      });

      if (w.flow === "invite_trust") {
        var TRUST_SCOPES = [
          { id: "a2a", label: "A2A Agents", ports: "8790, 8182" },
          { id: "mcp", label: "MCP Tools", ports: "8080, 8488" },
          { id: "awbeam", label: "awbeam Remote", ports: "5900, 9449, 47984-48010" },
          { id: "llm", label: "Local LLM", ports: "8124, 8126, 8199" },
          { id: "ssh", label: "SSH", ports: "22" },
        ];
        if (!w.invDir) w.invDir = "mutual";
        if (!w.invExp) w.invExp = "72";
        if (!w.invScopes) w.invScopes = { a2a: true, mcp: false, awbeam: false, llm: false, ssh: false };
        if (w.invPlane === undefined) w.invPlane = "";

        var invPlaneSel = el("select", {
          className: "oaw-eng-select",
          onChange: function () { w.invPlane = invPlaneSel.value; },
        }, [el("option", { value: "", text: "Auto-create / reuse my sovereign plane" })].concat(
          state.meshPlanes.map(function (pl) {
            return el("option", { value: pl.id, text: pl.name + " (" + pl.cidr + ")" });
          })
        ));
        invPlaneSel.value = w.invPlane;

        var invDirSel = el("select", {
          className: "oaw-eng-select",
          onChange: function () { w.invDir = invDirSel.value; },
        }, [
          el("option", { value: "mutual", text: "Mutual — both agents talk" }),
          el("option", { value: "one_way", text: "One-Way — forward only" }),
        ]);
        invDirSel.value = w.invDir;

        var invGrantee = el("input", {
          className: "oaw-eng-input",
          value: w.invGrantee || "",
          placeholder: "@teammate (optional — locks invite to user)",
          onInput: function () { w.invGrantee = invGrantee.value; },
        });
        var invExpSel = el("select", {
          className: "oaw-eng-select",
          onChange: function () { w.invExp = invExpSel.value; },
        }, [
          el("option", { value: "24", text: "24h" }),
          el("option", { value: "72", text: "72h (Recommended)" }),
          el("option", { value: "168", text: "7d" }),
        ]);
        invExpSel.value = String(w.invExp);

        var invLabel = el("input", {
          className: "oaw-eng-input",
          value: w.invLabel || "",
          placeholder: "e.g. Sovereign Research Federation (optional)",
          onInput: function () { w.invLabel = invLabel.value; },
        });

        body.appendChild(el("div", { className: "oaw-eng-form" }, [
          el("label", { className: "oaw-eng-field" }, ["Source Plane", invPlaneSel]),
          el("label", { className: "oaw-eng-field" }, ["Trust Direction", invDirSel]),
          el("label", { className: "oaw-eng-field" }, ["Peer @grantee (optional)", invGrantee]),
          el("label", { className: "oaw-eng-field" }, ["Invite Expiry", invExpSel]),
          el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Trust Label (optional)", invLabel]),
        ]));
        body.appendChild(el("div", { className: "oaw-eng-det" }, [
          el("div", { className: "oaw-eng-cmdlbl", style: "margin-bottom:6px", text: "Allowed Scopes (Closed Allowlist)" }),
          el("div", { className: "oaw-eng-checks" }, TRUST_SCOPES.map(function (sc) {
            var cb = el("input", {
              type: "checkbox",
              checked: Boolean(w.invScopes[sc.id]),
              onChange: function () { w.invScopes[sc.id] = cb.checked; },
            });
            return el("label", { className: "oaw-eng-check" }, [
              cb,
              el("span", null, [sc.label, el("small", { text: "ports: " + sc.ports })]),
            ]);
          })),
        ]));
        footAction = el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
          disabled: Boolean(w.busy),
          text: w.busy ? "Generating…" : "Generate Trust Invite Link",
          onClick: async function () {
            var pickedScopes = Object.keys(w.invScopes).filter(function (k) { return w.invScopes[k]; });
            if (!pickedScopes.length) {
              w.err = "Select at least one scope (e.g. A2A Agents).";
              renderModal();
              return;
            }
            var cleanGrantee = String(w.invGrantee || "").trim().replace(/^@+/, "");
            w.busy = true;
            w.err = "";
            renderModal();
            try {
              var out = await apiJson("/api/mesh/trusts/invite", {
                method: "POST",
                body: JSON.stringify({
                  source_plane_id: w.invPlane || undefined,
                  direction: w.invDir || "mutual",
                  scopes: pickedScopes,
                  grantee_login: cleanGrantee || undefined,
                  label: String(w.invLabel || "").trim() || undefined,
                  expires_in_hours: Number(w.invExp || 72),
                }),
              });
              var invUrl = out.invite_url || "";
              var cliCmd = out.cli_command || (invUrl ? ("adk join " + invUrl) : "");
              var dirText = (out.invite && out.invite.direction === "one_way") ? "One-Way" : "Mutual";
              var blurb = "I invited you to a " + dirText + " openAW Sovereign Mesh Trust (" + pickedScopes.join(", ") + ").\n" +
                "1-command CLI: " + cliCmd + "\n" +
                "Or accept in browser: " + invUrl;
              if (cliCmd) copyText(cliCmd);
              state.tab = "meshes";
              w.busy = false;
              w.result = {
                title: "Trust Invite Link Generated (" + dirText + " · " + pickedScopes.join(", ") + ")",
                subtitle: "Send the link or 1-command CLI to your peer. Either side can engage the kill-switch anytime.",
                primaryCmd: cliCmd,
                inviteUrl: invUrl,
                dmGrantee: cleanGrantee,
                blurb: blurb,
              };
              load();
              renderModal();
            } catch (e) {
              w.busy = false;
              w.err = e.message || "Failed to generate trust invite.";
              renderModal();
            }
          },
        });
      } else if (w.flow === "pair_beam") {
        var bmName = el("input", { className: "oaw-eng-input", placeholder: "my-workstation", value: w.bmName || "" });
        var bmOs = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "linux", text: "Linux / awnix (Hyprland / Wayland)" }),
          el("option", { value: "windows", text: "Windows 11" }),
          el("option", { value: "macos", text: "macOS" }),
        ]);
        body.appendChild(el("div", { className: "oaw-eng-form" }, [
          el("label", { className: "oaw-eng-field" }, ["Machine Name", bmName]),
          el("label", { className: "oaw-eng-field" }, ["Operating System", bmOs]),
        ]));
        footAction = el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
          text: "Mint Pairing Code →",
          onClick: async function () {
            try {
              var out = await apiJson("/api/devices/pair", {
                method: "POST",
                body: JSON.stringify({ machine_name: bmName.value.trim() || "workstation", os: bmOs.value }),
              });
              copyText(out.cli_command);
              w.result = {
                title: "Pairing code minted (" + out.pairing_code + ")",
                subtitle: "Run this on the target machine to pair awbeam + awnode (already copied).",
                code: out.cli_command,
                copyValue: out.cli_command,
              };
              load();
              renderModal();
            } catch (e) { w.err = e.message; renderModal(); }
          },
        });
      } else if (w.flow === "enroll_device") {
        var dHost = el("input", { className: "oaw-eng-input", placeholder: "my-workstation" });
        var dName = el("input", { className: "oaw-eng-input", placeholder: "Primary GPU Workstation" });
        var dIp = el("input", { className: "oaw-eng-input", placeholder: "100.64.0.10" });
        var dCls = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "desktop", text: "Desktop / GPU Box" }),
          el("option", { value: "laptop", text: "Laptop" }),
          el("option", { value: "workstation", text: "Workstation" }),
          el("option", { value: "server", text: "Server" }),
        ]);
        var dRemote = el("input", { className: "oaw-eng-input", placeholder: "https://my-box.a30.link (optional)" });
        var dHw = el("input", { className: "oaw-eng-input", placeholder: "GPU / RAM summary (optional)" });
        body.appendChild(el("div", { className: "oaw-eng-form" }, [
          el("label", { className: "oaw-eng-field" }, ["Hostname *", dHost]),
          el("label", { className: "oaw-eng-field" }, ["Display Name", dName]),
          el("label", { className: "oaw-eng-field" }, ["AitherMesh IP", dIp]),
          el("label", { className: "oaw-eng-field" }, ["Class", dCls]),
          el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["In-Browser Bridge URL (optional)", dRemote]),
          el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Hardware Summary (optional)", dHw]),
        ]));
        footAction = el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
          text: "Enroll Device →",
          onClick: async function () {
            if (!dHost.value.trim()) { w.err = "Enter a hostname."; renderModal(); return; }
            try {
              await apiJson("/api/mesh/devices", {
                method: "POST",
                body: JSON.stringify({
                  hostname: dHost.value.trim(),
                  display_name: dName.value.trim(),
                  mesh_ip: dIp.value.trim(),
                  device_class: dCls.value,
                  hardware_summary: dHw.value.trim(),
                  remote_url: dRemote.value.trim(),
                  mesh_server: "https://hs.aitherium.com",
                }),
              });
              state.tab = "devices";
              w.result = { title: "Enrolled " + dHost.value.trim(), subtitle: "Available immediately in Devices & Mesh RBAC." };
              load();
              renderModal();
            } catch (e) { w.err = e.message; renderModal(); }
          },
        });
      } else if (w.flow === "provision_mesh") {
        var PRESETS = {
          workstation: { label: "Workstation", desc: "awbeam + SSH + local LLM + Rescue", ports: "22, 5900, 8199, 9443, 9449, 47984-48010" },
          fleet: { label: "Full GPU Fleet", desc: "Workstation + AitherZeal + Strata", ports: "22, 5900, 8124, 8126, 8138, 8199, 9443, 9449, 47984-48010" },
          minimal: { label: "Minimal SSH", desc: "SSH (:22) + CPU Rescue (:9449) only", ports: "22, 9449" },
        };
        var sIn = el("input", { className: "oaw-eng-input", value: w.slug, placeholder: "e.g. garg, nillow, acme", onInput: function () { w.slug = sIn.value; } });
        var uIn = el("input", { className: "oaw-eng-input", value: w.user, placeholder: "Primary @login (optional)", onInput: function () { w.user = uIn.value; } });
        var aCidr = el("input", { className: "oaw-eng-input", value: w.cidr, placeholder: "auto (" + state.nextSuggestedCidr + ")", onInput: function () { w.cidr = aCidr.value; } });
        var aPorts = el("input", { className: "oaw-eng-input", value: w.ports, onInput: function () { w.ports = aPorts.value; } });
        var aDns = el("input", { className: "oaw-eng-input", value: w.dns, placeholder: "<slug>.mesh", onInput: function () { w.dns = aDns.value; } });
        var aUrl = el("input", { className: "oaw-eng-input", value: w.url, placeholder: "https://hs.<slug>.mesh.aitherium.com", onInput: function () { w.url = aUrl.value; } });

        body.appendChild(el("div", { className: "oaw-eng-form" }, [
          el("label", { className: "oaw-eng-field" }, ["Customer / Tenant Slug *", sIn]),
          el("label", { className: "oaw-eng-field" }, ["Primary @login (optional)", uIn]),
        ]));
        body.appendChild(el("div", { style: "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px" }, Object.keys(PRESETS).map(function (pk) {
          var pr = PRESETS[pk];
          var on = w.preset === pk;
          return el("button", {
            type: "button",
            className: "oaw-eng-repo-card" + (on ? " is-sel" : ""),
            onClick: function () { w.preset = pk; w.ports = pr.ports; renderModal(); },
          }, [
            el("b", { style: "font-size:12px;color:var(--ink)", text: pr.label }),
            el("span", { style: "font-size:11px;color:var(--muted)", text: pr.desc }),
          ]);
        })));
        body.appendChild(el("details", { className: "oaw-eng-det" }, [
          el("summary", { text: "Advanced CIDR, Split-DNS & Ports (auto: " + state.nextSuggestedCidr + ")" }),
          el("div", { className: "oaw-eng-form", style: "margin-top:8px" }, [
            el("label", { className: "oaw-eng-field" }, ["Sovereign CIDR", aCidr]),
            el("label", { className: "oaw-eng-field" }, ["Split-DNS Domain", aDns]),
            el("label", { className: "oaw-eng-field" }, ["Control Plane URL", aUrl]),
            el("label", { className: "oaw-eng-field" }, ["Allowed Forward Ports", aPorts]),
          ]),
        ]));
        footAction = el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
          text: "⚡ Provision Sovereign Mesh →",
          onClick: async function () {
            var clean = String(w.slug || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
            if (!clean) { w.err = "Enter a customer or tenant slug first."; renderModal(); return; }
            var ports = String(w.ports || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
            try {
              var out = await apiJson("/api/mesh/provision-customer", {
                method: "POST",
                body: JSON.stringify({
                  customer_slug: clean,
                  customer_cidr: w.cidr.trim() || "auto",
                  customer_dns_domain: w.dns.trim() || undefined,
                  customer_server_url: w.url.trim() || undefined,
                  initial_user_login: w.user.trim() || undefined,
                  allowed_ports: ports,
                }),
              });
              var provShare = out.share_url || "";
              var provAdkCmd = provShare ? ("adk join " + provShare) : "";
              if (provAdkCmd) copyText(provAdkCmd);
              state.tab = "meshes";
              w.result = {
                title: "Provisioned " + out.customer_plane.name + " (" + out.customer_plane.cidr + ")",
                subtitle: "One-Way Trust active with customer kill-switch (awnix-mesh-trust off).",
                primaryCmd: provAdkCmd,
                inviteUrl: provShare,
                codeLabel: "Split-DNS & Raw Fallback",
                code: "Split-DNS: *." + out.customer_plane.dns_domain +
                  (out.client_join_command ? ("\nFallback: " + out.client_join_command) : ""),
                copyValue: provAdkCmd || provShare,
              };
              load();
              renderModal();
            } catch (e) { w.err = e.message; renderModal(); }
          },
        });
      } else if (w.flow === "new_trust" || w.flow === "add_plane") {
        var subSw = el("div", { className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (w.flow === "new_trust" ? " oaw-eng-btn-pri" : ""), text: "Link Two Planes (One-Way Trust)", onClick: function () { w.flow = "new_trust"; w.err = ""; renderModal(); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (w.flow === "add_plane" ? " oaw-eng-btn-pri" : ""), text: "+ Register Standalone Plane", onClick: function () { w.flow = "add_plane"; w.err = ""; renderModal(); } }),
        ]);
        body.appendChild(subSw);
        if (w.flow === "add_plane") {
          var plN = el("input", { className: "oaw-eng-input", placeholder: "Customer Sovereign Plane" });
          var plU = el("input", { className: "oaw-eng-input", placeholder: "https://hs.customer.example" });
          var plC = el("input", { className: "oaw-eng-input", value: state.nextSuggestedCidr });
          var plD = el("input", { className: "oaw-eng-input", placeholder: "customer.mesh" });
          var plR = el("select", { className: "oaw-eng-select" }, [
            el("option", { value: "sovereign", text: "Sovereign (Customer-Owned)" }),
            el("option", { value: "operator", text: "Operator (Support Hub)" }),
          ]);
          body.appendChild(el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Plane Name *", plN]),
            el("label", { className: "oaw-eng-field" }, ["Role", plR]),
            el("label", { className: "oaw-eng-field" }, ["Control Plane URL *", plU]),
            el("label", { className: "oaw-eng-field" }, ["CIDR *", plC]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Split-DNS Domain *", plD]),
          ]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Save Control Plane →",
            onClick: async function () {
              try {
                var out = await apiJson("/api/mesh/planes", {
                  method: "POST",
                  body: JSON.stringify({ name: plN.value, server_url: plU.value, cidr: plC.value || "auto", dns_domain: plD.value, role: plR.value }),
                });
                state.tab = "meshes";
                w.result = { title: "Saved control plane " + out.plane.name + " (" + out.plane.cidr + ")" };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        } else if (state.meshPlanes.length < 2) {
          body.appendChild(el("div", { className: "oaw-eng-empty", text: "Register at least two control planes first (or use Provision Sovereign Mesh + One-Way Trust)." }));
        } else {
          var trSrc = el("select", { className: "oaw-eng-select" }, state.meshPlanes.map(function (pl) { return el("option", { value: pl.id, text: pl.name + " (" + pl.cidr + ")" }); }));
          var trDst = el("select", { className: "oaw-eng-select" }, state.meshPlanes.map(function (pl) { return el("option", { value: pl.id, text: pl.name + " (" + pl.cidr + ")" }); }));
          trDst.value = state.meshPlanes[1].id;
          var trL = el("input", { className: "oaw-eng-input", placeholder: "Operator -> Customer (One-Way)" });
          var trP = el("input", { className: "oaw-eng-input", value: "22, 5900, 8199, 9443, 9449, 47984-48010" });
          body.appendChild(el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Source Plane", trSrc]),
            el("label", { className: "oaw-eng-field" }, ["Target Sovereign Plane", trDst]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Trust Label", trL]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Allowed Forward Ports", trP]),
          ]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Create One-Way Trust →",
            onClick: async function () {
              try {
                var out = await apiJson("/api/mesh/trusts", {
                  method: "POST",
                  body: JSON.stringify({
                    source_plane_id: trSrc.value,
                    target_plane_id: trDst.value,
                    label: trL.value || undefined,
                    allowed_ports: trP.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean),
                  }),
                });
                state.tab = "meshes";
                w.result = { title: "One-Way Trust compiled", code: (out.bundle && out.bundle.nftables) || "", copyValue: (out.bundle && out.bundle.nftables) || "" };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        }
      } else if (w.flow === "new_grant") {
        var pre = w.prefillGrantee || "";
        var gLbl = el("input", { className: "oaw-eng-input", value: pre ? ("@" + pre + " — s/" + slug) : "", placeholder: "Teammate — Scoped Access" });
        var gLog = el("input", { className: "oaw-eng-input", value: pre, placeholder: "openaw_login" });
        var gTag = el("input", { className: "oaw-eng-input", value: pre ? ("tag:user-" + pre.toLowerCase()) : "", placeholder: "tag:user-teammate" });
        var gRole = el("select", { className: "oaw-eng-select" }, [
          el("option", { value: "user", text: "User (awbeam + awtunnel + Local LLM)" }),
          el("option", { value: "viewer", text: "Viewer (Screen view only)" }),
          el("option", { value: "operator", text: "Operator (Full device control)" }),
        ]);
        var memPick = state.wsMembers.length ? el("select", {
          className: "oaw-eng-select",
          onChange: function () {
            var p = memPick.value;
            if (!p) return;
            gLog.value = p;
            gTag.value = "tag:user-" + p.toLowerCase().replace(/[^a-z0-9_-]/g, "");
            gLbl.value = "@" + p + " — s/" + slug;
          },
        }, [el("option", { value: "", text: "Pick teammate from s/" + slug + "…" })].concat(
          state.wsMembers.map(function (mb) { return el("option", { value: mb.login, text: "@" + mb.login + " (" + mb.role + ")" }); })
        )) : null;
        var selDevs = {};
        state.meshDevices.forEach(function (d) { selDevs[d.id] = true; });
        var selCaps = {};
        getCaps().forEach(function (c) { if (c.default_on) selCaps[c.id] = true; });

        body.appendChild(el("div", { className: "oaw-eng-form" }, [
          memPick ? el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Teammate", memPick]) : null,
          el("label", { className: "oaw-eng-field" }, ["Grantee @login", gLog]),
          el("label", { className: "oaw-eng-field" }, ["ACL Tag", gTag]),
          el("label", { className: "oaw-eng-field" }, ["Grant Label *", gLbl]),
          el("label", { className: "oaw-eng-field" }, ["Role", gRole]),
        ]));
        body.appendChild(el("details", { className: "oaw-eng-det", open: state.meshDevices.length <= 6 }, [
          el("summary", { text: "Allowed Devices (" + state.meshDevices.length + ") & Capabilities" }),
          el("div", { className: "oaw-eng-checks", style: "margin-top:8px" }, state.meshDevices.map(function (d) {
            var cb = el("input", { type: "checkbox", checked: true, onChange: function () { selDevs[d.id] = cb.checked; } });
            return el("label", { className: "oaw-eng-check" }, [cb, el("span", null, [d.display_name || d.hostname, el("small", { text: d.mesh_ip || "pending" })])]);
          })),
          el("div", { className: "oaw-eng-checks", style: "margin-top:8px" }, getCaps().map(function (c) {
            var cb = el("input", { type: "checkbox", checked: Boolean(c.default_on), onChange: function () { selCaps[c.id] = cb.checked; } });
            return el("label", { className: "oaw-eng-check" }, [cb, el("span", null, [c.label, el("small", { text: (c.ports || []).join(", ") })])]);
          })),
        ]));
        footAction = el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
          text: "Create Scoped Grant →",
          onClick: async function () {
            try {
              var out = await apiJson("/api/mesh/grants", {
                method: "POST",
                body: JSON.stringify({
                  label: gLbl.value,
                  grantee_login: gLog.value,
                  acl_tag: gTag.value,
                  role: gRole.value,
                  device_ids: Object.keys(selDevs).filter(function (k) { return selDevs[k]; }),
                  capabilities: Object.keys(selCaps).filter(function (k) { return selCaps[k]; }),
                }),
              });
              state.tab = "access";
              state.accessSub = "grants";
              var grantFallback = (out.acl && out.acl.apply_commands && out.acl.apply_commands.client_join) || "";
              var grantShare = out.share_url || "";
              w.result = {
                title: "Created fail-closed grant " + out.grant.acl_tag,
                subtitle: grantShare
                  ? "Use 1-command adk join below (or raw tailscale up fallback)."
                  : "Mint a 1-Click Share Link from the Grant inspector to get an adk join <share_url> command.",
                primaryCmd: grantShare ? ("adk join " + grantShare) : "adk join <share_url>",
                inviteUrl: grantShare || "",
                codeLabel: "Raw tailscale up / Headscale Fallback",
                code: grantFallback,
                copyValue: grantShare ? ("adk join " + grantShare) : grantFallback,
              };
              load();
              renderModal();
            } catch (e) { w.err = e.message; renderModal(); }
          },
        });
      } else if (w.flow === "add_member" || w.flow === "mint_invite") {
        body.appendChild(el("div", { className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (w.flow === "add_member" ? " oaw-eng-btn-pri" : ""), text: "Add / Link Handle", onClick: function () { w.flow = "add_member"; w.err = ""; renderModal(); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (w.flow === "mint_invite" ? " oaw-eng-btn-pri" : ""), text: "Mint Aionyn Invite Link", onClick: function () { w.flow = "mint_invite"; w.err = ""; renderModal(); } }),
        ]));
        if (w.flow === "add_member") {
          var pLog = el("input", { className: "oaw-eng-input", placeholder: "GitHub / openAW handle (e.g. arthur)" });
          var pRole = el("select", { className: "oaw-eng-select" }, [
            el("option", { value: "contributor", text: "Contributor (repos, tasks, docs)" }),
            el("option", { value: "maintainer", text: "Maintainer / Lead" }),
            el("option", { value: "member", text: "Member (read + rooms)" }),
          ]);
          var pName = el("input", { className: "oaw-eng-input", placeholder: "Display name (optional)" });
          var pEmail = el("input", { className: "oaw-eng-input", type: "email", placeholder: "Email (optional)" });
          body.appendChild(el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Handle *", pLog]),
            el("label", { className: "oaw-eng-field" }, ["Role", pRole]),
            el("label", { className: "oaw-eng-field" }, ["Display Name", pName]),
            el("label", { className: "oaw-eng-field" }, ["Email", pEmail]),
          ]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Add Collaborator →",
            onClick: async function () {
              var cleanL = String(pLog.value || "").trim().replace(/^@+/, "");
              if (!cleanL) { w.err = "Enter a handle first."; renderModal(); return; }
              try {
                var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/members/provision", {
                  method: "POST",
                  body: JSON.stringify({ login: cleanL, role: pRole.value, name: pName.value.trim() || undefined, email: pEmail.value.trim() || undefined }),
                });
                state.tab = "access";
                w.result = { title: "Provisioned @" + ((out.member && out.member.login) || cleanL) + " into s/" + slug };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        } else {
          var iRole = el("select", { className: "oaw-eng-select" }, [
            el("option", { value: "contributor", text: "Contributor (repos, tasks & previews)" }),
            el("option", { value: "member", text: "Member (read + Space rooms)" }),
            el("option", { value: "lead", text: "Lead (repo management & Space RBAC)" }),
          ]);
          body.appendChild(el("label", { className: "oaw-eng-field" }, ["Space Role for Invite Link", iRole]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Mint Invite Link →",
            onClick: async function () {
              try {
                var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/invites", {
                  method: "POST",
                  body: JSON.stringify({ role: iRole.value, max_uses: 5, expires_in_days: 14 }),
                });
                if (out.invite_url) copyText(out.invite_url);
                state.tab = "access";
                w.result = { title: "Invite link minted & copied", code: out.invite_url || "", copyValue: out.invite_url || "" };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        }
      } else if (w.flow === "import_repo" || w.flow === "create_repo") {
        body.appendChild(el("div", { className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (w.flow === "import_repo" ? " oaw-eng-btn-pri" : ""), text: "Attach Existing Repo", onClick: function () { w.flow = "import_repo"; w.err = ""; renderModal(); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (w.flow === "create_repo" ? " oaw-eng-btn-pri" : ""), text: "+ Create New Private Repo", onClick: function () { w.flow = "create_repo"; w.err = ""; renderModal(); } }),
        ]));
        if (w.flow === "create_repo") {
          var cName = el("input", { className: "oaw-eng-input", placeholder: "new-repo-name" });
          var cOrg = el("input", { className: "oaw-eng-input", placeholder: "GitHub org (optional)" });
          var cLane = el("select", { className: "oaw-eng-select" }, [
            el("option", { value: "awrun", text: "awrun (*.a30.run)" }),
            el("option", { value: "aithercomet", text: "AitherComet" }),
            el("option", { value: "aitherflow", text: "AitherFlow" }),
          ]);
          body.appendChild(el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Repository Name *", cName]),
            el("label", { className: "oaw-eng-field" }, ["Organization", cOrg]),
            el("label", { className: "oaw-eng-field oaw-eng-span2" }, ["Preview Lane", cLane]),
          ]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Create Repo →",
            onClick: async function () {
              try {
                var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/create-repo", {
                  method: "POST",
                  body: JSON.stringify({ name: cName.value, org: cOrg.value, private: true, deploy_lane: cLane.value, scaffold_aitherflow: true }),
                });
                state.tab = "repos";
                w.result = { title: "Created " + ((out.repo && out.repo.repo_full_name) || cName.value) };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        } else {
          if (!w.repoOwner) w.repoOwner = "Aitherium";
          if (!w.repoItems) w.repoItems = [];
          var ownerIn = el("input", { className: "oaw-eng-input", style: "flex:1", value: w.repoOwner, placeholder: "GitHub org/user" });
          var manualIn = el("input", { className: "oaw-eng-input", value: w.selectedRepo || "", placeholder: "owner/repo or https://github.com/owner/repo", onInput: function () { w.selectedRepo = manualIn.value; } });
          var brIn = el("input", { className: "oaw-eng-input", value: w.branch || "main", onInput: function () { w.branch = brIn.value; } });
          async function fetchOwner() {
            w.repoOwner = ownerIn.value.trim() || "Aitherium";
            w.repoLoading = true;
            renderModal();
            try {
              var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/available-repos?owner=" + encodeURIComponent(w.repoOwner));
              w.repoItems = Array.isArray(out.repos) ? out.repos : [];
              w.repoLoaded = w.repoOwner;
            } catch (e) { w.err = e.message; w.repoItems = []; }
            w.repoLoading = false;
            renderModal();
          }
          if (!w.repoLoaded && !w.repoLoading) fetchOwner();
          body.appendChild(el("div", { style: "display:flex;gap:7px" }, [
            ownerIn,
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: w.repoLoading ? "Loading…" : "Browse", onClick: fetchOwner }),
          ]));
          if (w.repoItems.length) {
            body.appendChild(el("div", { className: "oaw-eng-repo-grid" }, w.repoItems.slice(0, 24).map(function (it) {
              var fn = it.display_name || it.full_name;
              var sel = w.selectedRepo === fn;
              return el("button", {
                type: "button",
                className: "oaw-eng-repo-card" + (sel ? " is-sel" : ""),
                onClick: function () { w.selectedRepo = fn; w.branch = it.default_branch || "main"; renderModal(); },
              }, [
                el("b", { style: "font-size:12px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: fn }),
                el("span", { style: "font-size:10.5px;color:var(--muted)", text: (it.private ? "🔒 private" : "public") + " · " + (it.default_branch || "main") }),
              ]);
            })));
          }
          body.appendChild(el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Repository (owner/repo) *", manualIn]),
            el("label", { className: "oaw-eng-field" }, ["Default Branch", brIn]),
          ]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Attach Repository →",
            onClick: async function () {
              if (!String(w.selectedRepo || "").trim()) { w.err = "Pick or enter a repository first."; renderModal(); return; }
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/import", {
                  method: "POST",
                  body: JSON.stringify({ repo: w.selectedRepo.trim(), default_branch: w.branch || "main", deploy_lane: "awrun", set_primary: getNormalizedRepos().length === 0 }),
                });
                state.tab = "repos";
                w.result = { title: "Attached " + w.selectedRepo.trim() };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        }
      } else if (w.flow === "new_tunnel") {
        var tMode = w.tunnelMode || "workspace";
        body.appendChild(el("div", { className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (tMode === "workspace" ? " oaw-eng-btn-pri" : ""), text: "AitherTunnel Dev Workspace", onClick: function () { w.tunnelMode = "workspace"; renderModal(); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (tMode === "preview" ? " oaw-eng-btn-pri" : ""), text: "PR Preview Container", onClick: function () { w.tunnelMode = "preview"; renderModal(); } }),
        ]));
        if (tMode === "workspace") {
          var wbIn = el("input", { className: "oaw-eng-input", value: "main" });
          var wlIn = el("select", { className: "oaw-eng-select" }, [
            el("option", { value: "tunnel+awrun", text: "AitherTunnel (a30.link) + awrun (*.a30.run)" }),
            el("option", { value: "aithercomet", text: "AitherComet Dev Ring" }),
            el("option", { value: "aitherflow", text: "AitherFlow Runner" }),
          ]);
          body.appendChild(el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["Branch", wbIn]),
            el("label", { className: "oaw-eng-field" }, ["Runtime Lane", wlIn]),
          ]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Provision Workspace →",
            onClick: async function () {
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/workspaces", {
                  method: "POST",
                  body: JSON.stringify({ branch: wbIn.value, runtime_lane: wlIn.value }),
                });
                state.tab = "tunnels";
                w.result = { title: "Provisioned AitherTunnel dev workspace" };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        } else {
          var prIn = el("input", { className: "oaw-eng-input", type: "number", min: "1", placeholder: "42" });
          var plIn = el("select", { className: "oaw-eng-select" }, [
            el("option", { value: "awrun", text: "awrun (*.a30.run)" }),
            el("option", { value: "aithercomet", text: "AitherComet" }),
            el("option", { value: "aitherflow", text: "AitherFlow" }),
          ]);
          body.appendChild(el("div", { className: "oaw-eng-form" }, [
            el("label", { className: "oaw-eng-field" }, ["PR Number *", prIn]),
            el("label", { className: "oaw-eng-field" }, ["Deploy Lane", plIn]),
          ]));
          footAction = el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "Deploy Preview →",
            onClick: async function () {
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/previews", {
                  method: "POST",
                  body: JSON.stringify({ pr_number: Number(prIn.value), deploy_lane: plIn.value }),
                });
                state.tab = "tunnels";
                w.result = { title: "Queued PR #" + prIn.value + " preview" };
                load();
                renderModal();
              } catch (e) { w.err = e.message; renderModal(); }
            },
          });
        }
      }

      box.appendChild(body);
      box.appendChild(el("div", { className: "oaw-eng-mfoot" }, [backBtn, footAction || el("span")]));
    }

    /* =====================================================================
     * COMPACT SINGLE-VIEW TAB RENDERERS (Zero Stacked Walls!)
     * ===================================================================== */
    function renderDevicesTab() {
      var wrap = el("div");
      var signedIn = Boolean(state.meshCfg && state.meshCfg.authenticated);
      if (!signedIn) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty" }, [
          el("div", { text: "Sign in with Aionyn to view and manage your AitherMesh devices, awbeam machines & fleet." }),
          el("a", { className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", href: "/auth/aitherium/start?next=%2F%23p%3D" + encodeURIComponent(slug) + "%26c%3D__mesh__", text: "Sign in with Aionyn" }),
        ]));
        return wrap;
      }

      var searchIn = el("input", {
        className: "oaw-eng-search",
        value: state.deviceFilter,
        placeholder: "Filter devices, IPs, or fleet…",
        onInput: function () {
          state.deviceFilter = searchIn.value;
          var pos = searchIn.selectionStart;
          render();
          var again = container.querySelector(".oaw-eng-search");
          if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (_) {} }
        },
      });

      var attachedNames = {};
      state.wsSwarmNodes.forEach(function (n) {
        if (n.name) attachedNames[String(n.name).toLowerCase()] = true;
        if (n.hostname) attachedNames[String(n.hostname).toLowerCase()] = true;
      });
      var hasUnattachedFleet = state.fleetNodes.some(function (fn) {
        return !(attachedNames[String(fn.name || "").toLowerCase()] || attachedNames[String(fn.hostname || "").toLowerCase()]);
      });

      wrap.appendChild(el("div", { className: "oaw-eng-toolbar" }, [
        searchIn,
        el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-sm" + (state.deviceOnlineOnly ? " oaw-eng-btn-pri" : " oaw-eng-btn-ghost"),
          text: state.deviceOnlineOnly ? "Online Only" : "All",
          onClick: function () { state.deviceOnlineOnly = !state.deviceOnlineOnly; render(); },
        }),
        (state.meshCfg && state.meshCfg.can_live_sync) ? el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-sm",
          text: "↻ Sync",
          title: "Sync live nodes from hs.aitherium.com",
          onClick: async function () {
            try {
              var out = await apiJson("/api/mesh/headscale/sync", { method: "POST", body: "{}" });
              setNotice("Synced " + out.count + " live nodes from hs.aitherium.com.", false);
              load();
            } catch (e) { setNotice(e.message, true); }
          },
        }) : null,
        hasUnattachedFleet ? el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-sm",
          text: "Attach Fleet → s/" + slug,
          onClick: async function () {
            try {
              var out = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/fleet/attach", { method: "POST", body: JSON.stringify({}) });
              setNotice("Attached " + (out.nodes_attached || 0) + " PCs & " + (out.agents_mirrored || 0) + " agents to s/" + slug + ".", false);
              load();
            } catch (e) { setNotice(e.message, true); }
          },
        }) : null,
        el("button", {
          type: "button",
          className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
          text: "+ Connect",
          onClick: function () { openWizard("pair_beam"); },
        }),
      ]));

      var q = state.deviceFilter.trim().toLowerCase();
      var rows = [];

      state.meshDevices.forEach(function (d) {
        if (state.deviceOnlineOnly && d.status && d.status !== "online") return;
        if (q && [d.display_name, d.hostname, d.mesh_ip, d.device_class].join(" ").toLowerCase().indexOf(q) < 0) return;
        rows.push(el("button", {
          type: "button",
          className: "oaw-eng-item",
          onClick: function () { openModal({ kind: "device", id: d.id, device: d, shared: false }); },
        }, [
          el("div", { className: "oaw-eng-item-l" }, [
            el("span", { className: "oaw-eng-dot " + (d.status === "online" ? "ok" : "") }),
            el("div", { className: "oaw-eng-item-txt" }, [
              el("span", { className: "oaw-eng-item-name", text: d.display_name || d.hostname }),
              el("span", { className: "oaw-eng-item-sub", text: [d.mesh_ip, d.device_class, d.headscale_node_id ? "#" + d.headscale_node_id : ""].filter(Boolean).join(" · ") }),
            ]),
          ]),
          el("div", { className: "oaw-eng-item-r" }, [
            d.remote_url ? el("span", {
              className: "oaw-eng-pill oaw-eng-pill-ok",
              text: "▶ Live",
              onClick: function (ev) { ev.stopPropagation(); openModal({ kind: "live", device: d, mode: "desktop" }); },
            }) : null,
            el("span", { className: "oaw-eng-sub", text: "›" }),
          ]),
        ]));
      });

      state.sharedDevices.forEach(function (sd) {
        if (q && [sd.display_name, sd.hostname, sd.mesh_ip, sd.granted_by].join(" ").toLowerCase().indexOf(q) < 0) return;
        rows.push(el("button", {
          type: "button",
          className: "oaw-eng-item",
          onClick: function () { openModal({ kind: "device", id: sd.id, device: sd, shared: true }); },
        }, [
          el("div", { className: "oaw-eng-item-l" }, [
            el("span", { className: "oaw-eng-dot ok" }),
            el("div", { className: "oaw-eng-item-txt" }, [
              el("span", { className: "oaw-eng-item-name", text: sd.display_name || sd.hostname }),
              el("span", { className: "oaw-eng-item-sub", text: [sd.mesh_ip, "shared by @" + (sd.granted_by || "owner")].filter(Boolean).join(" · ") }),
            ]),
          ]),
          el("div", { className: "oaw-eng-item-r" }, [
            el("span", { className: "oaw-eng-pill", text: "shared" }),
            el("span", { className: "oaw-eng-sub", text: "›" }),
          ]),
        ]));
      });

      state.beamMachines.forEach(function (bm) {
        if (q && [bm.machine_name, bm.mesh_ip, bm.os].join(" ").toLowerCase().indexOf(q) < 0) return;
        rows.push(el("button", {
          type: "button",
          className: "oaw-eng-item",
          onClick: function () { openModal({ kind: "beam", machine: bm }); },
        }, [
          el("div", { className: "oaw-eng-item-l" }, [
            el("span", { className: "oaw-eng-dot ok" }),
            el("div", { className: "oaw-eng-item-txt" }, [
              el("span", { className: "oaw-eng-item-name", text: bm.machine_name }),
              el("span", { className: "oaw-eng-item-sub", text: ["awbeam", bm.mesh_ip || bm.os].filter(Boolean).join(" · ") }),
            ]),
          ]),
          el("div", { className: "oaw-eng-item-r" }, [
            el("span", { className: "oaw-eng-pill", text: "awbeam" }),
            el("span", { className: "oaw-eng-sub", text: "›" }),
          ]),
        ]));
      });

      state.fleetNodes.forEach(function (fn) {
        if (q && [fn.name, fn.hostname, fn.mesh_ip, fn.gpu].join(" ").toLowerCase().indexOf(q) < 0) return;
        var isAtt = Boolean(attachedNames[String(fn.name || "").toLowerCase()] || attachedNames[String(fn.hostname || "").toLowerCase()]);
        rows.push(el("button", {
          type: "button",
          className: "oaw-eng-item",
          onClick: function () { openModal({ kind: "fleet", node: fn, attached: isAtt }); },
        }, [
          el("div", { className: "oaw-eng-item-l" }, [
            el("span", { className: "oaw-eng-dot " + (isAtt ? "ok" : "") }),
            el("div", { className: "oaw-eng-item-txt" }, [
              el("span", { className: "oaw-eng-item-name", text: fn.name || fn.hostname }),
              el("span", { className: "oaw-eng-item-sub", text: [fn.mesh_ip, fn.gpu, isAtt ? "attached" : "fleet"].filter(Boolean).join(" · ") }),
            ]),
          ]),
          el("div", { className: "oaw-eng-item-r" }, [
            el("span", { className: "oaw-eng-pill " + (isAtt ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: isAtt ? "s/" + slug : "fleet" }),
            el("span", { className: "oaw-eng-sub", text: "›" }),
          ]),
        ]));
      });

      if (!rows.length) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty" }, [
          el("div", { text: q ? "No devices matching \"" + state.deviceFilter + "\"." : "No devices or awbeam machines connected yet." }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "✦ Connect First Device", onClick: function () { openWizard("pair_beam"); } }),
        ]));
      } else {
        wrap.appendChild(el("div", { className: "oaw-eng-table" }, rows));
        wrap.appendChild(el("p", { className: "oaw-eng-sub", style: "margin-top:8px", text: "Click any device to pop out remote desktop, live shell, awtunnel / awbeam commands & bridge URL." }));
      }
      return wrap;
    }

    function renderMeshesTab() {
      var wrap = el("div");
      var signedIn = Boolean(state.meshCfg && state.meshCfg.authenticated);
      if (!signedIn) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty" }, [
          el("div", { text: "Sign in to manage Sovereign Mesh Control Planes & One-Way Trusts." }),
          el("a", { className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", href: "/auth/aitherium/start?next=%2F%23p%3D" + encodeURIComponent(slug) + "%26c%3D__mesh__", text: "Sign in with Aionyn" }),
        ]));
        return wrap;
      }

      wrap.appendChild(el("div", { className: "oaw-eng-toolbar" }, [
        el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "Next CIDR: " + state.nextSuggestedCidr }),
        el("div", { style: "margin-left:auto", className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "🤝 Invite Person to Trust", onClick: function () { openWizard("invite_trust"); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "⚡ Provision Customer Mesh", onClick: function () { openWizard("provision_mesh"); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "+ Plane / Trust", onClick: function () { openWizard("new_trust"); } }),
        ]),
      ]));

      wrap.appendChild(el("div", { className: "oaw-eng-subhead" }, [el("span", { text: "Sovereign & Bilateral Trusts (" + state.meshTrusts.length + ")" })]));
      if (!state.meshTrusts.length) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty" }, [
          el("div", { text: "No trusts yet — invite a person to a bilateral trust or provision a customer mesh." }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "🤝 Invite Person to Trust", onClick: function () { openWizard("invite_trust"); } }),
        ]));
      } else {
        wrap.appendChild(el("div", { className: "oaw-eng-table" }, state.meshTrusts.map(function (tr) {
          var killed = Boolean(tr.killswitch_active);
          var isMutual = tr.direction === "mutual";
          var myRole = tr.my_role === "peer" ? "peer" : "owner";
          var peerLogin = myRole === "peer" ? (tr.owner_login || "owner") : (tr.peer_login || "");
          var srcTxt = tr.source_plane ? tr.source_plane.cidr : tr.source_plane_id;
          var dstTxt = tr.target_plane ? tr.target_plane.cidr : tr.target_plane_id;
          var scopeStr = Array.isArray(tr.scopes) && tr.scopes.length ? tr.scopes.join(", ") : "";
          var subParts = [
            srcTxt + (isMutual ? " ⇄ " : " → ") + dstTxt,
            peerLogin ? ((myRole === "peer" ? "from @" : "peer @") + peerLogin) : "",
            scopeStr,
            killed && tr.killswitched_by ? ("tripped by @" + tr.killswitched_by) : "",
          ].filter(Boolean);
          return el("button", {
            type: "button",
            className: "oaw-eng-item",
            onClick: function () { openModal({ kind: "trust", id: tr.id, trust: tr, sub: "overview" }); },
          }, [
            el("div", { className: "oaw-eng-item-l" }, [
              el("span", { className: "oaw-eng-dot " + (killed ? "bad" : "ok") }),
              el("div", { className: "oaw-eng-item-txt" }, [
                el("span", { className: "oaw-eng-item-name", text: tr.label }),
                el("span", { className: "oaw-eng-item-sub", text: subParts.join(" · ") }),
              ]),
            ]),
            el("div", { className: "oaw-eng-item-r" }, [
              el("span", { className: "oaw-eng-pill " + (myRole === "owner" ? "oaw-eng-pill-ok" : "oaw-eng-pill-warn"), text: myRole === "owner" ? "Owner" : "Peer" }),
              el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: isMutual ? "Mutual" : "One-Way" }),
              el("span", { className: "oaw-eng-pill " + (killed ? "oaw-eng-pill-bad" : "oaw-eng-pill-ok"), text: killed ? "KILL-SWITCH" : "ACTIVE" }),
              el("span", { className: "oaw-eng-sub", text: "›" }),
            ]),
          ]);
        })));
      }

      wrap.appendChild(el("div", { className: "oaw-eng-subhead" }, [el("span", { text: "Registered Control Planes (" + state.meshPlanes.length + ")" })]));
      if (!state.meshPlanes.length) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty", text: "No control planes registered yet." }));
      } else {
        wrap.appendChild(el("div", { className: "oaw-eng-table" }, state.meshPlanes.map(function (pl) {
          return el("button", {
            type: "button",
            className: "oaw-eng-item",
            onClick: function () { openModal({ kind: "plane", id: pl.id, plane: pl }); },
          }, [
            el("div", { className: "oaw-eng-item-l" }, [
              el("span", { className: "oaw-eng-dot ok" }),
              el("div", { className: "oaw-eng-item-txt" }, [
                el("span", { className: "oaw-eng-item-name", text: pl.name }),
                el("span", { className: "oaw-eng-item-sub", text: pl.cidr + " · *." + pl.dns_domain }),
              ]),
            ]),
            el("div", { className: "oaw-eng-item-r" }, [
              el("span", { className: "oaw-eng-pill " + (pl.role === "operator" ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: pl.role }),
              el("span", { className: "oaw-eng-sub", text: "›" }),
            ]),
          ]);
        })));
      }
      wrap.appendChild(el("p", { className: "oaw-eng-sub", style: "margin-top:8px", text: "Click any trust or control plane to inspect nftables, Split-DNS, and live kill-switch." }));
      return wrap;
    }

    function renderReposTab() {
      var wrap = el("div");
      var repos = getNormalizedRepos();
      wrap.appendChild(el("div", { className: "oaw-eng-toolbar" }, [
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (state.repoSub === "repos" ? " oaw-eng-btn-pri" : " oaw-eng-btn-ghost"), text: "Repos (" + repos.length + ")", onClick: function () { state.repoSub = "repos"; render(); } }),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (state.repoSub === "issues" ? " oaw-eng-btn-pri" : " oaw-eng-btn-ghost"), text: "Issues & PRs (" + state.devIssues.length + ")", onClick: function () { state.repoSub = "issues"; render(); if (!state.devIssues.length && !state.devIssuesMeta.loading) loadIssues(); } }),
        el("div", { style: "margin-left:auto", className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-sm",
            disabled: state.repoSyncBusy,
            text: state.repoSyncBusy ? "Syncing…" : "↻ Sync",
            onClick: async function () {
              state.repoSyncBusy = true; render();
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/sync", { method: "POST", body: "{}" }).catch(function () { return null; });
                await loadIssues();
                setNotice("Synced GitHub issues & PRs (" + state.devIssues.length + ").", false);
              } catch (e) { setNotice(e.message, true); }
              state.repoSyncBusy = false; render();
            },
          }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "+ Add Repo", onClick: function () { openWizard("import_repo"); } }),
        ]),
      ]));

      if (state.repoSub === "repos") {
        if (!repos.length) {
          wrap.appendChild(el("div", { className: "oaw-eng-empty" }, [
            el("div", { text: "No GitHub repositories attached to w/" + slug + " yet." }),
            el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "✦ Connect or Create Repo", onClick: function () { openWizard("import_repo"); } }),
          ]));
        } else {
          wrap.appendChild(el("div", { className: "oaw-eng-table" }, repos.map(function (r) {
            var isPriv = String(r.visibility || "").toLowerCase() === "private" || Boolean(r.private);
            var ghHref = safeHttpsUrl(r.html_url || ("https://github.com/" + r.repo_full_name));
            return el("div", { className: "oaw-eng-item", style: "cursor:default" }, [
              el("div", { className: "oaw-eng-item-l" }, [
                el("span", { className: "oaw-eng-dot ok" }),
                el("div", { className: "oaw-eng-item-txt" }, [
                  el("span", { className: "oaw-eng-item-name", text: r.repo_full_name }),
                  el("span", { className: "oaw-eng-item-sub", text: (isPriv ? "private" : "public") + " · " + (r.default_branch || "main") + (r.deploy_lane ? " · " + r.deploy_lane : "") }),
                ]),
              ]),
              el("div", { className: "oaw-eng-item-r" }, [
                el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Issues", onClick: function () { state.repoSub = "issues"; loadIssues({ repo: r.repo_full_name }); } }),
                ghHref ? el("a", { href: ghHref, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "↗" }) : null,
              ]),
            ]);
          })));
        }
        return wrap;
      }

      // Issues & PRs compact list
      var m = state.devIssuesMeta;
      if (m.loading && !state.devIssues.length) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty", text: "Loading GitHub issues & PRs…" }));
        return wrap;
      }
      if (!state.devIssues.length) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty", text: repos.length ? "No open issues or pull requests." : "Attach a GitHub repository first to sync issues." }));
        return wrap;
      }
      wrap.appendChild(el("div", { className: "oaw-eng-table" }, state.devIssues.slice(0, 40).map(function (it) {
        var isPr = String(it.kind || "").toUpperCase() === "PR";
        var href = safeHttpsUrl(it.html_url);
        var key = String(it.repo_full_name || "") + ":" + String(it.number);
        return el("div", { className: "oaw-eng-item", style: "cursor:default" }, [
          el("div", { className: "oaw-eng-item-l" }, [
            el("span", { className: "oaw-eng-pill " + (isPr ? "oaw-eng-pill-ok" : "oaw-eng-pill-muted"), text: (isPr ? "PR #" : "#") + String(it.number) }),
            el("div", { className: "oaw-eng-item-txt" }, [
              href ? el("a", { href: href, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-item-name", style: "text-decoration:none", text: it.title || ("#" + it.number) })
                   : el("span", { className: "oaw-eng-item-name", text: it.title || ("#" + it.number) }),
              el("span", { className: "oaw-eng-item-sub", text: it.repo_full_name + (it.author ? " · @" + it.author : "") }),
            ]),
          ]),
          el("div", { className: "oaw-eng-item-r" }, [
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-sm" + (it.linked_task_id ? "" : " oaw-eng-btn-pri"),
              disabled: state.issueBusyKey === key,
              text: it.linked_task_id ? "✓ Task" : "→ Task",
              onClick: async function () {
                state.issueBusyKey = key; render();
                try {
                  var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/issues/" + encodeURIComponent(String(it.number)) + "/to-task", {
                    method: "POST",
                    body: JSON.stringify({ repo: it.repo_full_name, title: it.title, body: it.body || "", html_url: it.html_url || "", labels: Array.isArray(it.labels) ? it.labels : [], kind: it.kind || "Issue" }),
                  });
                  if (out && out.task && out.task.id) it.linked_task_id = out.task.id;
                  if (onTasksChanged) onTasksChanged();
                  setNotice("Linked #" + String(it.number) + " in Workspace Tasks.", false);
                } catch (e) { setNotice(e.message, true); }
                state.issueBusyKey = ""; render();
              },
            }),
          ]),
        ]);
      })));
      return wrap;
    }

    function renderTunnelsTab() {
      var wrap = el("div");
      var data = state.dev || {};
      var workspaces = data.workspaces || [];
      var previews = data.previews || [];

      wrap.appendChild(el("div", { className: "oaw-eng-toolbar" }, [
        el("span", { className: "oaw-eng-pill", text: "a30.link · *.a30.run" }),
        el("div", { style: "margin-left:auto", className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: ">_ CLI Reference", onClick: function () { openModal({ kind: "cli" }); } }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "+ New Tunnel / Preview", onClick: function () { openWizard("new_tunnel"); } }),
        ]),
      ]));

      var rows = [];
      workspaces.forEach(function (w) {
        rows.push(el("div", { className: "oaw-eng-item", style: "cursor:default" }, [
          el("div", { className: "oaw-eng-item-l" }, [
            el("span", { className: "oaw-eng-dot ok" }),
            el("div", { className: "oaw-eng-item-txt" }, [
              el("span", { className: "oaw-eng-item-name", text: w.workspace_slug }),
              el("span", { className: "oaw-eng-item-sub", text: "branch: " + (w.branch || "main") }),
            ]),
          ]),
          el("div", { className: "oaw-eng-item-r" }, [
            w.tunnel_url ? el("a", { href: w.tunnel_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Open ↗" }) : null,
            el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
              text: "✕",
              title: "Teardown",
              onClick: async function () {
                try { await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/workspaces/" + encodeURIComponent(w.id), { method: "DELETE" }); load(); } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]),
        ]));
      });
      previews.forEach(function (p) {
        rows.push(el("div", { className: "oaw-eng-item", style: "cursor:default" }, [
          el("div", { className: "oaw-eng-item-l" }, [
            el("span", { className: "oaw-eng-dot " + (p.status === "live" ? "ok" : "") }),
            el("div", { className: "oaw-eng-item-txt" }, [
              el("span", { className: "oaw-eng-item-name", text: "PR #" + p.pr_number + " · " + p.repo_full_name }),
              el("span", { className: "oaw-eng-item-sub", text: p.preview_url || p.deploy_lane }),
            ]),
          ]),
          el("div", { className: "oaw-eng-item-r" }, [
            p.preview_url ? el("a", { href: p.preview_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Preview ↗" }) : null,
            p.status !== "torn_down" ? el("button", {
              type: "button",
              className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
              text: "✕",
              onClick: async function () {
                try { await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/previews/" + encodeURIComponent(p.id), { method: "DELETE" }); load(); } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
          ]),
        ]));
      });

      if (!rows.length) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty" }, [
          el("div", { text: "No active AitherTunnel workspaces or PR preview containers." }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "✦ Launch Tunnel or Preview", onClick: function () { openWizard("new_tunnel"); } }),
        ]));
      } else {
        wrap.appendChild(el("div", { className: "oaw-eng-table" }, rows));
      }
      return wrap;
    }

    function renderAccessTab() {
      var wrap = el("div");
      var activeGrants = state.meshGrants.filter(function (g) { return g.status === "active"; }).length;

      wrap.appendChild(el("div", { className: "oaw-eng-toolbar" }, [
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (state.accessSub === "members" ? " oaw-eng-btn-pri" : " oaw-eng-btn-ghost"), text: "Members (" + state.wsMembers.length + ")", onClick: function () { state.accessSub = "members"; render(); } }),
        el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm" + (state.accessSub === "grants" ? " oaw-eng-btn-pri" : " oaw-eng-btn-ghost"), text: "Device RBAC Grants (" + activeGrants + ")", onClick: function () { state.accessSub = "grants"; render(); } }),
        el("div", { style: "margin-left:auto", className: "oaw-eng-actions" }, [
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-sm", text: "Tab RBAC", onClick: function () { var b = document.querySelector('[data-act="projsettings"]'); if (b) b.click(); } }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: state.accessSub === "grants" ? "+ New Grant" : "+ Invite / Add",
            onClick: function () { openWizard(state.accessSub === "grants" ? "new_grant" : "add_member"); },
          }),
        ]),
      ]));

      if (state.accessSub === "members") {
        wrap.appendChild(el("div", { className: "oaw-eng-subhead" }, [el("span", { text: "Workspace Members & AitherRBAC · s/" + slug })]));
        if (!state.wsMembers.length) {
          wrap.appendChild(el("div", { className: "oaw-eng-empty", text: "No members loaded yet." }));
        } else {
          wrap.appendChild(el("div", { className: "oaw-eng-table" }, state.wsMembers.map(function (mb) {
            var isOwn = mb.role === "owner";
            return el("div", { className: "oaw-eng-item", style: "cursor:default" }, [
              el("div", { className: "oaw-eng-item-l" }, [
                el("span", { className: "oaw-eng-dot ok" }),
                el("div", { className: "oaw-eng-item-txt" }, [
                  el("span", { className: "oaw-eng-item-name", text: "@" + mb.login + (mb.name && mb.name.toLowerCase() !== String(mb.login || "").toLowerCase() ? " · " + mb.name : "") }),
                  el("span", { className: "oaw-eng-item-sub", text: (mb.role || "member") + (mb.github_login ? " · gh:@" + mb.github_login : "") }),
                ]),
              ]),
              el("div", { className: "oaw-eng-item-r" }, [
                !isOwn ? el("button", {
                  type: "button",
                  className: "oaw-eng-btn oaw-eng-btn-sm",
                  text: "Grant Device",
                  onClick: function () { openWizard("new_grant", { prefillGrantee: mb.login }); },
                }) : el("span", { className: "oaw-eng-pill oaw-eng-pill-ok", text: "owner" }),
                !isOwn ? el("button", {
                  type: "button",
                  className: "oaw-eng-btn oaw-eng-btn-danger oaw-eng-btn-sm",
                  text: "✕",
                  title: "Remove @" + mb.login,
                  onClick: async function () {
                    try {
                      await apiJson("/api/projects/" + encodeURIComponent(slug) + "/members/" + encodeURIComponent(mb.login), { method: "DELETE" });
                      setNotice("Removed @" + mb.login + ".", false);
                      load();
                    } catch (e) { setNotice(e.message, true); }
                  },
                }) : null,
              ]),
            ]);
          })));
        }
        return wrap;
      }

      // Scoped Device RBAC Grants
      if (!state.meshGrants.length) {
        wrap.appendChild(el("div", { className: "oaw-eng-empty" }, [
          el("div", { text: "No scoped device RBAC grants yet." }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm", text: "✦ Create Scoped Grant", onClick: function () { openWizard("new_grant"); } }),
        ]));
      } else {
        wrap.appendChild(el("div", { className: "oaw-eng-table" }, state.meshGrants.map(function (g) {
          var devCt = (g.devices || []).length;
          return el("button", {
            type: "button",
            className: "oaw-eng-item",
            onClick: function () { openModal({ kind: "grant", id: g.id, grant: g, sub: "overview" }); },
          }, [
            el("div", { className: "oaw-eng-item-l" }, [
              el("span", { className: "oaw-eng-dot " + (g.status === "active" ? "ok" : "bad") }),
              el("div", { className: "oaw-eng-item-txt" }, [
                el("span", { className: "oaw-eng-item-name", text: g.label }),
                el("span", { className: "oaw-eng-item-sub", text: (g.grantee_login ? "@" + g.grantee_login : "link holder") + " · " + devCt + " devices · " + g.acl_tag }),
              ]),
            ]),
            el("div", { className: "oaw-eng-item-r" }, [
              el("span", { className: "oaw-eng-pill " + (g.status === "active" ? "oaw-eng-pill-ok" : "oaw-eng-pill-bad"), text: g.status }),
              el("span", { className: "oaw-eng-sub", text: "›" }),
            ]),
          ]);
        })));
      }
      return wrap;
    }

    function render() {
      if (!container.isConnected) {
        removeModalHost();
        document.removeEventListener("keydown", onEscKey);
        return;
      }
      container.textContent = "";
      var root = el("div", { className: "oaw-eng" });

      var data = state.dev || {};
      var proj = data.project || {};
      var repos = getNormalizedRepos();
      var devCount = state.meshDevices.length + state.sharedDevices.length + state.beamMachines.length + state.fleetNodes.length;
      var meshCount = state.meshPlanes.length + state.meshTrusts.length;
      var tunCount = ((data.workspaces && data.workspaces.length) || 0) + ((data.previews && data.previews.length) || 0);
      var accessCount = state.wsMembers.length + state.meshGrants.filter(function (g) { return g.status === "active"; }).length;

      var isRemoteMode = Boolean(opts && opts.mode === "remote");
      // Sleek 1-line Header + Wizard CTA (zero bloated hero wall!)
      root.appendChild(el("div", { className: "oaw-eng-bar" }, [
        el("div", { className: "oaw-eng-bar-l" }, [
          el("h3", { className: "oaw-eng-title", text: isRemoteMode ? "Code & Mesh" : ((proj.name || slug) + " · Code & Mesh") }),
          el("span", { className: "oaw-eng-pill oaw-eng-pill-muted", text: isRemoteMode ? ("Repos: w/" + slug) : ("w/" + slug) }),
        ]),
        el("div", { className: "oaw-eng-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-pri oaw-eng-btn-sm",
            text: "✦ Setup Wizard",
            onClick: function () { openWizard(""); },
          }),
          el("button", {
            type: "button",
            className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm",
            text: "↻",
            title: "Refresh",
            onClick: load,
          }),
        ]),
      ]));

      // Clean 5-Tab Segmented Switcher — ONE focused list per tab!
      var tabs = [
        { id: "devices", label: "Devices", count: devCount },
        { id: "meshes", label: "Meshes & Trusts", count: meshCount },
        { id: "repos", label: "Repos", count: repos.length },
        { id: "tunnels", label: "Tunnels", count: tunCount },
        { id: "access", label: "Access", count: accessCount },
      ];
      root.appendChild(el("div", { className: "oaw-eng-seg", role: "tablist" }, tabs.map(function (t) {
        return el("button", {
          type: "button",
          role: "tab",
          "aria-selected": state.tab === t.id ? "true" : "false",
          className: "oaw-eng-tab" + (state.tab === t.id ? " is-on" : ""),
          onClick: function () {
            state.tab = t.id;
            render();
            if (t.id === "repos" && state.repoSub === "issues" && !state.devIssues.length && !state.devIssuesMeta.loading) {
              loadIssues();
            }
          },
        }, [
          t.label,
          el("span", { className: "oaw-eng-ct", text: String(t.count) }),
        ]);
      })));

      if (state.notice) {
        root.appendChild(el("div", { className: "oaw-eng-notice" + (state.noticeErr ? " is-err" : "") }, [
          el("span", { text: state.notice }),
          el("button", { type: "button", className: "oaw-eng-btn oaw-eng-btn-ghost oaw-eng-btn-sm", text: "✕", onClick: function () { state.notice = ""; render(); } }),
        ]));
      }

      if (state.loading) {
        root.appendChild(el("div", { className: "oaw-eng-empty", text: "Loading Devices, Meshes & Repos…" }));
        container.appendChild(root);
        return;
      }

      if (state.tab === "devices") root.appendChild(renderDevicesTab());
      else if (state.tab === "meshes") root.appendChild(renderMeshesTab());
      else if (state.tab === "repos") root.appendChild(renderReposTab());
      else if (state.tab === "tunnels") root.appendChild(renderTunnelsTab());
      else root.appendChild(renderAccessTab());

      container.appendChild(root);
    }

    load();
  }

  window.OpenAWDevPanel = { mount: mount };
})();
