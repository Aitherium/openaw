/* openAW Unified Workspace Control Plane (Apps & Store + Agents + App-to-Agent Access + Managed Agents + Secure MCP & Tools)
 * Matches openAW's native CSS custom properties (--paper, --sheet, --line, --ink, --muted, --accent, --on-accent, --mono).
 * Strict-CSP safe: zero inline event handlers, zero unsafe HTML interpolation.
 * Exposes window.OpenAWWorkspaceHub = { mountAppsStore, mountAgentsMcp }.
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-wshub-styles";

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
        node.appendChild(
          typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c
        );
      }
    }
    return node;
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".wsh{padding:18px 20px 36px;max-width:1120px;margin:0 auto;color:var(--ink)}",
      ".wsh-hero{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;padding:16px 18px;border-radius:14px;background:var(--paper);border:1px solid var(--line);margin-bottom:16px}",
      ".wsh-title{margin:0;font-size:19px;font-weight:800;letter-spacing:-.02em;color:var(--ink)}",
      ".wsh-sub{margin:4px 0 0;color:var(--muted);font-size:13px;line-height:1.45;max-width:66ch}",
      ".wsh-pillbar{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px;padding-bottom:10px;border-bottom:1px solid var(--line)}",
      ".wsh-pill{border:1px solid var(--line);background:var(--sheet);color:var(--muted);border-radius:10px;padding:7px 12px;font-size:12.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:all .12s}",
      ".wsh-pill:hover{color:var(--ink);border-color:var(--accent)}",
      ".wsh-pill.on{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}",
      ".wsh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}",
      ".wsh-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}",
      "@media(max-width:860px){.wsh-grid-2{grid-template-columns:1fr}}",
      ".wsh-card{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:15px;display:flex;flex-direction:column;gap:10px}",
      ".wsh-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}",
      ".wsh-card h4{margin:0;font-size:14.5px;font-weight:750;color:var(--ink)}",
      ".wsh-icon{width:32px;height:32px;border-radius:9px;background:var(--sheet);border:1px solid var(--line);display:grid;place-items:center;font:700 11.5px var(--mono);color:var(--accent);flex:none}",
      ".wsh-price{font:700 12px var(--mono);padding:3px 8px;border-radius:999px;background:var(--sheet);border:1px solid var(--line);color:var(--accent);white-space:nowrap}",
      ".wsh-badge{font:600 11px var(--mono);padding:2px 8px;border-radius:999px;border:1px solid var(--line);background:var(--sheet);color:var(--muted);white-space:nowrap}",
      ".wsh-badge-ok{color:var(--accent,#38BDF8);border-color:var(--accent-line,rgba(56,189,248,.42));background:var(--accent-soft,rgba(56,189,248,.14))}",
      ".wsh-badge-warn{color:#FBBF24;border-color:rgba(251,191,36,.35);background:rgba(251,191,36,.10)}",
      ".wsh-badge-err{color:#FCA5A5;border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.12)}",
      ".wsh-list{margin:0;padding-left:16px;color:var(--muted);font-size:12.5px;line-height:1.45;display:grid;gap:3px}",
      ".wsh-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}",
      ".wsh-sec{margin-bottom:20px}",
      ".wsh-sec-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}",
      ".wsh-sec-title{margin:0;font-size:12px;font-family:var(--mono);text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}",
      ".wsh-input,.wsh-select,.wsh-textarea{background:var(--sheet);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:8px 10px;font-size:13px;min-width:140px;flex:1}",
      ".wsh-textarea{min-height:66px;resize:vertical;font-family:inherit;width:100%}",
      ".wsh-btn{background:var(--accent);color:var(--on-accent);border:1px solid var(--accent);border-radius:9px;padding:7px 12px;font-size:12.5px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}",
      ".wsh-btn:disabled{opacity:.55;cursor:not-allowed}",
      ".wsh-btn-sec{background:var(--sheet);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:7px 11px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}",
      ".wsh-btn-sec:hover{border-color:var(--accent)}",
      ".wsh-btn-danger{background:rgba(239,68,68,.12);color:#FCA5A5;border:1px solid rgba(239,68,68,.35);border-radius:9px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer}",
      ".wsh-notice{padding:10px 13px;border-radius:10px;margin-bottom:14px;font-size:12.5px;background:var(--sheet);border:1px solid var(--accent);color:var(--ink);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}",
      ".wsh-notice button{flex:none;white-space:nowrap}",
      ".wsh-notice-err{border-color:rgba(239,68,68,.55);background:rgba(239,68,68,.10);color:#FECACA}",
      ".wsh-checks{display:flex;gap:8px;flex-wrap:wrap}",
      ".wsh-check{display:inline-flex;align-items:center;gap:6px;padding:5px 9px;border-radius:8px;border:1px solid var(--line);background:var(--sheet);font-size:12px;cursor:pointer}",
      ".wsh-code{margin:6px 0 0;padding:10px 12px;border-radius:9px;background:var(--sheet);border:1px solid var(--line);font:11.5px/1.45 var(--mono);color:var(--ink);overflow-x:auto;white-space:pre-wrap;word-break:break-word}",
      ".wsh-table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px}",
      ".wsh-table{width:100%;border-collapse:collapse;font-size:12px}",
      ".wsh-table th,.wsh-table td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left}",
      ".wsh-table th{font:600 10.5px var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--muted);background:var(--sheet)}",
      ".wsh-empty{padding:16px;border-radius:12px;border:1px dashed var(--line);color:var(--muted);font-size:13px;text-align:center}",
      ".wsh-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:16px}",
      "@media(max-width:860px){.wsh-steps{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      "@media(max-width:720px){.wsh{padding:12px 12px 32px}.wsh-hero{padding:12px 14px}.wsh-pillbar{flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;max-width:100%}.wsh-pillbar::-webkit-scrollbar{display:none}.wsh-pill{flex:0 0 auto;min-height:40px}.wsh-grid{grid-template-columns:minmax(0,1fr)}.wsh-input,.wsh-select,.wsh-textarea{font-size:16px;min-height:42px;min-width:0}}",
      ".wsh-step{padding:10px 12px;border-radius:10px;background:var(--sheet);border:1px solid var(--line);font-size:12px;cursor:pointer;text-align:left}",
      ".wsh-step:hover{border-color:var(--accent)}",
      ".wsh-step b{display:block;color:var(--ink);font-size:12.5px;margin-bottom:2px}",
      ".wsh-step span{color:var(--muted);font-size:11.5px}",
      /* Antigravity Plugins Marketplace Clone */
      ".wsh-ag{container-type:inline-size;padding:16px 24px 110px;max-width:980px;margin:0 auto;color:var(--ink);display:flex;flex-direction:column;gap:14px}",
      ".wsh-ag-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}",
      ".wsh-ag-h1{margin:0;font:650 18px/1.2 var(--font,system-ui,sans-serif);letter-spacing:-.02em;color:var(--ink)}",
      ".wsh-ag-top-r{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".wsh-ag-seg{display:inline-flex;align-items:center;padding:2px;border-radius:999px;border:1px solid var(--line);background:var(--surface-2,var(--sheet))}",
      ".wsh-ag-seg button{border:0;background:transparent;color:var(--muted);padding:4px 12px;border-radius:999px;font:550 12px var(--font,system-ui,sans-serif);cursor:pointer;transition:background .12s,color .12s}",
      ".wsh-ag-seg button:hover{color:var(--ink)}",
      ".wsh-ag-seg button.on{background:var(--accent-soft);color:var(--ink)}",
      ".wsh-ag-pill{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border-radius:999px;border:1px solid var(--line);background:var(--sheet);color:var(--ink-2,var(--ink));font:500 12px var(--font,system-ui,sans-serif);cursor:pointer;white-space:nowrap}",
      ".wsh-ag-pill:hover{background:var(--hover);border-color:var(--accent-line,var(--line))}",
      ".wsh-ag-search-row{display:flex;align-items:center;gap:8px}",
      ".wsh-ag-search{flex:1;min-width:0;height:34px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:var(--sheet);color:var(--ink);font:12.5px var(--font,system-ui,sans-serif);outline:0}",
      ".wsh-ag-search:focus{border-color:var(--accent);background:var(--surface-2,var(--sheet))}",
      ".wsh-ag-search::placeholder{color:var(--muted)}",
      ".wsh-ag-info{font:450 11.5px var(--font,system-ui,sans-serif);color:var(--muted);display:flex;align-items:center;gap:6px}",
      ".wsh-ag-feat{display:grid;grid-template-columns:1.05fr 1fr;border-radius:14px;border:1px solid var(--line-strong,var(--line));overflow:hidden;background:var(--sheet);box-shadow:var(--glass-shadow,var(--shadow))}",
      "@media(max-width:700px){.wsh-ag-feat{grid-template-columns:1fr}}",
      ".wsh-ag-feat-art{position:relative;min-height:152px;padding:18px;background:radial-gradient(85% 95% at 35% 40%,var(--accent-soft) 0%,var(--surface-2,var(--paper)) 100%);display:grid;grid-template-columns:repeat(3,48px);gap:14px;place-content:center;align-items:center}",
      ".wsh-ag-feat-tile{width:46px;height:46px;border-radius:12px;background:var(--sheet);border:1px solid var(--accent-line,var(--line));box-shadow:var(--glass-shadow,0 6px 16px rgba(0,0,0,.18));display:grid;place-items:center;font:700 12.5px var(--mono,monospace);color:var(--accent)}",
      ".wsh-ag-feat-tile:nth-child(2n){transform:translateY(8px)}",
      ".wsh-ag-feat-copy{padding:20px 22px;display:flex;flex-direction:column;justify-content:center;gap:8px}",
      ".wsh-ag-feat-k{font:600 11px var(--mono,monospace);text-transform:uppercase;letter-spacing:.06em;color:var(--accent)}",
      ".wsh-ag-feat-copy h4{margin:0;font:650 17px/1.2 var(--font,system-ui,sans-serif);color:var(--ink)}",
      ".wsh-ag-feat-copy p{margin:0;font:450 12.5px/1.45 var(--font,system-ui,sans-serif);color:var(--muted)}",
      ".wsh-ag-feat-acts{display:flex;align-items:center;gap:8px;margin-top:4px;flex-wrap:wrap}",
      ".wsh-ag-btn-pri{border:0;border-radius:999px;background:var(--accent);color:var(--accent-ink,#03101E);padding:6px 14px;font:600 12px var(--font,system-ui,sans-serif);cursor:pointer;display:inline-flex;align-items:center;gap:5px}",
      ".wsh-ag-btn-pri:hover{filter:brightness(1.08)}",
      ".wsh-ag-btn-sub{border:1px solid var(--line);border-radius:999px;background:var(--surface-2,var(--sheet));color:var(--ink);padding:6px 13px;font:550 12px var(--font,system-ui,sans-serif);cursor:pointer}",
      ".wsh-ag-btn-sub:hover{background:var(--hover);border-color:var(--accent-line,var(--line))}",
      ".wsh-ag-shelf{display:flex;flex-direction:column;gap:8px;margin-top:6px}",
      ".wsh-ag-shelf-hd h4{margin:0;font:650 14.5px/1.25 var(--font,system-ui,sans-serif);color:var(--ink)}",
      ".wsh-ag-shelf-hd p{margin:2px 0 0;font:450 12px/1.4 var(--font,system-ui,sans-serif);color:var(--muted)}",
      ".wsh-plug-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 18px}",
      "@media(max-width:740px){.wsh-plug-grid{grid-template-columns:1fr}}",
      "@container (max-width:580px){.wsh-ag{padding:12px 12px 84px}.wsh-plug-grid{grid-template-columns:1fr}.wsh-ag-feat{grid-template-columns:1fr}.wsh-plug-row{align-items:flex-start}.wsh-plug-desc{white-space:normal}}",
      ".wsh-plug-row{display:flex;align-items:center;gap:11px;padding:8px 9px;border-radius:10px;border:1px solid transparent;background:transparent;transition:background .12s,border-color .12s;min-width:0}",
      ".wsh-plug-row:hover{background:var(--hover);border-color:var(--line)}",
      ".wsh-plug-ic{width:34px;height:34px;border-radius:9px;background:var(--surface-2,var(--sheet));border:1px solid var(--line);display:grid;place-items:center;font:700 11px var(--mono,monospace);color:var(--accent);flex:none}",
      ".wsh-plug-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}",
      ".wsh-plug-title-line{display:flex;align-items:flex-start;flex-wrap:wrap;gap:4px 7px;min-width:0}",
      ".wsh-plug-name{font:600 13px/1.3 var(--font,system-ui,sans-serif);color:var(--ink);min-width:0;white-space:normal;overflow-wrap:anywhere;word-break:break-word;overflow:visible;display:block}",
      ".wsh-plug-tag{font:500 10.5px var(--font,system-ui,sans-serif);padding:1px 6px;border-radius:5px;background:var(--surface-2,var(--sheet));border:1px solid var(--line);color:var(--muted);flex:none}",
      ".wsh-plug-desc{font:450 11.8px/1.35 var(--font,system-ui,sans-serif);color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".wsh-plug-acts{display:inline-flex;align-items:center;gap:4px;flex:none}",
      ".wsh-plug-act{width:28px;height:28px;border-radius:7px;border:0;background:transparent;color:var(--muted);font:600 16px/1 var(--font,system-ui,sans-serif);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;text-decoration:none;transition:background .12s,color .12s}",
      ".wsh-plug-act:hover{background:var(--hover);color:var(--ink)}",
      ".wsh-plug-act-txt{width:auto;padding:0 8px;font-size:11.5px}",
    ].join("\n");
    document.head.appendChild(el("style", { id: STYLE_ID, text: css }));
  }

  async function apiJson(path, opts) {
    var res = await fetch(path, Object.assign({ credentials: "same-origin" }, opts || {}));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var msg = (data && data.error && data.error.message) || ("HTTP " + res.status);
      throw new Error(msg);
    }
    return data;
  }

  function copyText(text, notify) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        notify("Copied to clipboard.", false);
      }, function () {
        notify("Copy failed — select text manually.", true);
      });
    } else {
      notify("Select and copy the command above.", false);
    }
  }

  function renderNotice(st, clearFn) {
    if (!st.notice) return null;
    return el("div", { className: "wsh-notice" + (st.noticeErr ? " wsh-notice-err" : "") }, [
      el("span", { text: st.notice }),
      el("button", { type: "button", className: "wsh-btn-sec", text: "Dismiss", onClick: clearFn }),
    ]);
  }

  // =========================================================================
  // 1. APPS & STORE VIEW (Installed in THIS Workspace + Curated Priced Store)
  // =========================================================================
  function mountAppsStore(container, opts) {
    if (!container || !opts || !opts.slug) return;
    ensureStyles();
    var slug = opts.slug;
    var st = {
      loading: true,
      data: null,
      notice: "",
      noticeErr: false,
      busySlug: "",
      tier: opts.initialTier || "completed_apps", // projects | completed_apps | completed_solutions
      category: "All",
    };

    function notify(msg, isErr) {
      st.notice = msg || "";
      st.noticeErr = Boolean(isErr);
      render();
    }

    async function load() {
      st.loading = true;
      render();
      try {
        st.data = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/control-plane");
      } catch (err) {
        st.notice = err.message || "Could not load Workspace apps";
        st.noticeErr = true;
      } finally {
        st.loading = false;
        render();
      }
    }

    async function getApp(app) {
      if (!st.data || !st.data.signed_in) {
        if (typeof opts.onSignIn === "function") opts.onSignIn();
        else window.location.href = "/auth/aitherium/start?next=" + encodeURIComponent(window.location.pathname + window.location.hash);
        return;
      }
      var wsId = st.data.workspace.id;
      st.busySlug = app.slug;
      render();
      try {
        await apiJson("/api/store/install", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            app_slug: app.slug,
            workspace_id: wsId,
            grants: {
              data_scopes: ["web_public", "workspace_notes"],
              agents: app.recommended_agents || ["aither"],
            },
          }),
        });
        notify(app.name + " is now installed in s/" + slug + ". Click 'Give to Agents' to customize file access.", false);
        if (typeof opts.onAppsChanged === "function") opts.onAppsChanged(slug);
        await load();
      } catch (err) {
        notify(err.message || "Install failed", true);
      } finally {
        st.busySlug = "";
        render();
      }
    }

    async function removeInstall(ins) {
      try {
        await apiJson("/api/store/installs/" + encodeURIComponent(ins.install_id), { method: "DELETE" });
        notify("Removed " + ins.name + " from s/" + slug + ".", false);
        if (typeof opts.onAppsChanged === "function") opts.onAppsChanged(slug);
        await load();
      } catch (err) {
        notify(err.message || "Could not remove app", true);
      }
    }

    function deployProjectToOs(proj) {
      var launchUrl = proj.launch_url || ("/wfp/" + encodeURIComponent(proj.slug) + "/");
      var payload = {
        type: "openaw:app_deployed",
        tier: "projects",
        workspace: slug,
        slug: proj.slug,
        name: proj.name || proj.slug,
        url: launchUrl,
      };
      try {
        window.postMessage(payload, window.location.origin);
        document.querySelectorAll("iframe.oaw-os-frame, #oaw3GlobalDock iframe").forEach(function (ifr) {
          try {
            if (ifr.contentWindow) ifr.contentWindow.postMessage(payload, "*");
          } catch {}
        });
      } catch {}
      try { if (typeof opts.onDeployToOs === "function") opts.onDeployToOs(proj); } catch {}
      notify("Deployed " + (proj.name || proj.slug) + " to Workspace OS & Desktop catalog.", false);
    }

    async function installSolution(sol) {
      if (!st.data || !st.data.signed_in) {
        if (typeof opts.onSignIn === "function") opts.onSignIn();
        else window.location.href = "/auth/aitherium/start?next=" + encodeURIComponent(window.location.pathname + window.location.hash);
        return;
      }
      var wsId = st.data.workspace.id;
      st.busySlug = sol.slug;
      render();
      try {
        var installedSet = {};
        ((st.data && st.data.installed_apps) || []).forEach(function (ins) {
          installedSet[ins.slug] = true;
        });
        var toInstall = (sol.app_slugs || []).filter(function (s) { return !installedSet[s]; });
        for (var i = 0; i < toInstall.length; i++) {
          await apiJson("/api/store/install", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              app_slug: toInstall[i],
              workspace_id: wsId,
              grants: {
                data_scopes: ["web_public", "workspace_notes", "workspace_profile"],
                agents: ["aither", "atlas", "demiurge"],
              },
            }),
          });
        }
        notify("Installed " + sol.name + " (" + (sol.app_slugs || []).length + " apps + " + (sol.orchestrator || "HydraOpsOrchestrator") + ") into s/" + slug + ".", false);
        if (typeof opts.onAppsChanged === "function") opts.onAppsChanged(slug);
        await load();
      } catch (err) {
        notify(err.message || "Solution install failed", true);
      } finally {
        st.busySlug = "";
        render();
      }
    }

    function renderSubtabInfra(root) {
      var inf = st.infra || {};
      var targets = Array.isArray(inf.deploy_targets) ? inf.deploy_targets : [];
      var activeDeploys = Array.isArray(inf.active_deployments) ? inf.active_deployments : [];
      var fleetAgents = Array.isArray(inf.fleet_agents) ? inf.fleet_agents : [];
      var managedMcps = Array.isArray(inf.managed_mcps) ? inf.managed_mcps : [];
      var wsLinks = Array.isArray(inf.workspace_links) ? inf.workspace_links : [];
      var scaling = inf.gpu_scaling && inf.gpu_scaling.gpu ? inf.gpu_scaling.gpu : null;
      var apps = inf.apps || {
        agent_fleet: "https://aitherium.com/os/?app=agent-fleet",
        cloud_console: "https://aitherium.com/os/?app=cloud",
        mcp_portal: "https://aitherium.com/os/?app=mcp-portal",
        compute_mesh: "https://aitherium.com/os/?app=compute",
      };

      // Status & App Deep-Link Bar
      var topCard = el("div", { className: "wsh-card wsh-sec" });
      topCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Aitherium Cloud Infrastructure · Flowing into s/" + slug }),
        el("span", {
          className: inf.upstream_live ? "wsh-badge wsh-badge-ok" : "wsh-badge",
          text: inf.upstream_live ? "Aitherium Infra Live" : "Ready (Sync Aionyn SSO)",
        }),
      ]));
      topCard.appendChild(el("p", {
        className: "fine",
        text: scaling
          ? ("Live GPU Mesh: " + (scaling.active_nodes || 0) + "/" + (scaling.total_nodes || 0) + " local nodes · " + (scaling.cloud_nodes || 0) + " cloud GPUs · " + (scaling.total_vram_gb || 0) + " GB VRAM · " + fleetAgents.length + " Agent Fleet daemons online.")
          : "Deploy cloud GPUs (Vast.ai, RunPod, Lambda), cloud services (AWS EC2, DigitalOcean, AitherOS Appliance), Managed Agents, and Managed MCP servers riding directly on Aitherium infrastructure.",
      }));
      topCard.appendChild(el("div", { className: "wsh-row", style: "flex-wrap:wrap" }, [
        el("a", { className: "wsh-btn-sec", href: apps.agent_fleet, target: "_blank", rel: "noopener noreferrer", text: "Open Agent Fleet App ↗" }),
        el("a", { className: "wsh-btn-sec", href: apps.cloud_console, target: "_blank", rel: "noopener noreferrer", text: "AitherCloud Console ↗" }),
        el("a", { className: "wsh-btn-sec", href: apps.mcp_portal, target: "_blank", rel: "noopener noreferrer", text: "MCP Portal ↗" }),
        el("a", { className: "wsh-btn-sec", href: apps.compute_mesh, target: "_blank", rel: "noopener noreferrer", text: "Compute & GPU Mesh ↗" }),
        !inf.aitherium_connected
          ? el("a", {
              className: "wsh-btn",
              href: "/auth/aitherium/start?next=" + encodeURIComponent(window.location.pathname + window.location.hash),
              text: "Link Aionyn SSO for 1-Click Cloud Deploys",
            })
          : el("button", {
              type: "button",
              className: "wsh-btn-sec",
              text: "↻ Refresh Live Telemetry",
              onClick: function () { loadInfra(false); },
            }),
      ]));
      root.appendChild(topCard);

      // 1. Deploy Cloud GPUs & Cloud Services Panel
      var depCard = el("div", { className: "wsh-card wsh-sec" });
      depCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Deploy Cloud GPU or Cloud Service (Aitherium Deploy Plane)" }),
        el("span", { className: "wsh-badge", text: targets.length + " live targets" }),
      ]));
      var tgtSel = el("select", {
        className: "wsh-select",
        onChange: function (e) { st.infraTarget = e.target.value; st.infraQuote = null; render(); },
      }, targets.map(function (t) {
        return el("option", {
          value: t.id,
          selected: t.id === st.infraTarget,
          text: t.title + " (" + t.kind + " · " + (t.lanes || []).join("/") + ")",
        });
      }));
      var laneSel = el("select", {
        className: "wsh-select",
        onChange: function (e) { st.infraLane = e.target.value; },
      }, [
        el("option", { value: "managed_cloud", selected: st.infraLane !== "byo", text: "Managed Cloud (Aitherium-hosted)" }),
        el("option", { value: "byo", selected: st.infraLane === "byo", text: "BYO Cloud Account (Your Vast/RunPod/Anthropic key)" }),
      ]);
      var gpuIn = el("input", {
        type: "text",
        className: "wsh-input",
        value: st.infraGpu || "RTX 4090",
        placeholder: "GPU / size (e.g. RTX 4090, A100, H100, t3.large)",
        onInput: function (e) { st.infraGpu = e.target.value; },
      });
      var mdlIn = el("input", {
        type: "text",
        className: "wsh-input",
        value: st.infraModel || "aitherzeal-35b",
        placeholder: "Workload / model (e.g. aitherzeal-35b, mcp-gateway)",
        onInput: function (e) { st.infraModel = e.target.value; },
      });
      depCard.appendChild(el("div", { className: "wsh-grid-2", style: "margin-bottom:8px" }, [tgtSel, laneSel]));
      depCard.appendChild(el("div", { className: "wsh-grid-2", style: "margin-bottom:10px" }, [gpuIn, mdlIn]));

      async function runDeploy(dryRun) {
        st.infraBusy = true;
        render();
        try {
          var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/aitherium-infra/deploy", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              target: st.infraTarget || "vast",
              lane: st.infraLane || "managed_cloud",
              gpu_type: st.infraGpu || "RTX 4090",
              model: st.infraModel || "aitherzeal-35b",
              dry_run: dryRun,
            }),
          });
          if (dryRun) {
            st.infraQuote = res.result || res;
            notify("Live quote fetched from Aitherium Deploy Plane for " + (st.infraTarget || "vast") + ".", false);
          } else {
            notify("Provisioning " + (st.infraTarget || "vast") + " (" + (st.infraLane || "managed_cloud") + ") on Aitherium Cloud for s/" + slug + ".", false);
            await loadInfra(true);
          }
        } catch (err) {
          notify(err.message || "Deploy Plane request failed.", true);
        } finally {
          st.infraBusy = false;
          render();
        }
      }

      depCard.appendChild(el("div", { className: "wsh-row" }, [
        el("button", {
          type: "button",
          className: "wsh-btn-sec",
          disabled: st.infraBusy,
          text: st.infraBusy ? "Working…" : "Get Live Quote",
          onClick: function () { runDeploy(true); },
        }),
        el("button", {
          type: "button",
          className: "wsh-btn",
          disabled: st.infraBusy,
          text: st.infraBusy ? "Provisioning…" : "Deploy to Workspace s/" + slug,
          onClick: function () { runDeploy(false); },
        }),
      ]));
      if (st.infraQuote) {
        depCard.appendChild(el("div", { className: "wsh-code", style: "margin-top:8px", text: JSON.stringify(st.infraQuote, null, 2).slice(0, 800) }));
      }
      if (activeDeploys.length || wsLinks.length) {
        depCard.appendChild(el("div", { style: "margin-top:12px" }, [
          el("strong", { style: "font-size:12.5px", text: "Linked Cloud Deployments & Infra (" + (activeDeploys.length + wsLinks.length) + ")" }),
          el("div", { className: "wsh-list", style: "margin-top:6px" },
            activeDeploys.slice(0, 6).map(function (d) {
              return el("li", { text: "[LIVE] " + (d.target || d.provider || "cloud") + " · " + (d.name || d.id || "") + " (" + (d.status || "running") + ")" });
            }).concat(wsLinks.slice(0, 8).map(function (l) {
              return el("li", { text: "[" + l.kind + "] " + l.title + " · " + l.status });
            }))
          ),
        ]));
      }
      root.appendChild(depCard);

      // 2. Live Aitherium Agent Fleet Integration
      var flCard = el("div", { className: "wsh-card wsh-sec" });
      flCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Live Aitherium Agent Fleet (" + fleetAgents.length + " agents)" }),
        el("a", { className: "wsh-btn-sec", href: apps.agent_fleet, target: "_blank", rel: "noopener noreferrer", text: "Full Agent Fleet App ↗" }),
      ]));
      if (!fleetAgents.length) {
        flCard.appendChild(el("p", { className: "fine", text: "Link Aionyn SSO above to inspect and activate your live Aitherium Agent Fleet directly into s/" + slug + "." }));
      } else {
        flCard.appendChild(el("div", { className: "wsh-grid-2" }, fleetAgents.slice(0, 12).map(function (ag) {
          var agId = String(ag.id || ag.name || "agent").toLowerCase();
          return el("div", { className: "wsh-card", style: "padding:10px 12px" }, [
            el("div", { className: "wsh-card-head" }, [
              el("strong", { text: ag.name || agId }),
              el("span", { className: ag.status === "online" ? "wsh-badge wsh-badge-ok" : "wsh-badge", text: ag.status || "ready" }),
            ]),
            el("p", { className: "fine", style: "margin:4px 0 8px", text: (ag.role || "Fleet specialist") + (ag.current_task ? " · " + ag.current_task : "") }),
            el("div", { className: "wsh-row" }, [
              el("button", {
                type: "button",
                className: "wsh-btn-sec",
                text: "Activate in s/" + slug,
                onClick: async function () {
                  try {
                    await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/aitherium-infra/fleet-sync", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ action: "activate", agent_id: agId, display_name: ag.name || agId, role: ag.role || "Aitherium Fleet Agent" }),
                    });
                    notify("Activated Fleet agent " + (ag.name || agId) + " as Managed Cloud agent in s/" + slug + ".", false);
                    await load();
                  } catch (err) {
                    notify(err.message || "Could not activate fleet agent.", true);
                  }
                },
              }),
            ]),
          ]);
        })));
      }
      root.appendChild(flCard);

      // 3. Managed MCP Servers on Aitherium Agent Binding Plane
      var mcpCard = el("div", { className: "wsh-card" });
      mcpCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Aitherium Managed MCP Bindings (" + managedMcps.length + ")" }),
        el("button", { type: "button", className: "wsh-btn-sec", text: "+ Bind Managed MCP", onClick: function () { st.subtab = "mcp"; render(); } }),
      ]));
      mcpCard.appendChild(el("p", {
        className: "fine",
        text: managedMcps.length
          ? managedMcps.map(function (m) { return (m.name || m.id) + " (" + (m.url || "bound") + ")"; }).join(" · ")
          : "No external MCP servers bound on Aitherium Fleet yet — register one in Tab 4 with 'Also bind to Aitherium Managed Agent Fleet' checked.",
      }));
      root.appendChild(mcpCard);

      // Edge Workers (Cloudflare Workers for Platforms — openaw-apps Dispatch Namespace)
      var wfpCard = el("div", { className: "wsh-card", style: "margin-top:12px" });
      wfpCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Edge Workers (Workers for Platforms · openaw-apps)" }),
        el("span", { className: "wsh-badge wsh-badge-ok", text: "Isolated V8 · 50ms CPU cap" }),
      ]));
      wfpCard.appendChild(el("p", {
        className: "fine",
        text: "Deploy isolated Cloudflare Workers (apps, MCP endpoints, or microsites) scoped to s/" + slug + " and live immediately at /wfp/<script>/ with zero session cookie exposure.",
      }));
      var wfpNameIn = el("input", { className: "wsh-input", type: "text", placeholder: "worker-name (e.g. hello-mcp)" });
      var wfpKindSel = el("select", { className: "wsh-select", style: "max-width:140px" }, [
        el("option", { value: "app", text: "App" }),
        el("option", { value: "mcp", text: "MCP Server" }),
        el("option", { value: "microsite", text: "Microsite" }),
        el("option", { value: "api", text: "API" }),
      ]);
      var wfpCodeIn = el("textarea", {
        className: "wsh-input",
        rows: "4",
        style: "font-family:var(--mono,monospace);font-size:12px",
        value: 'export default {\n  fetch(req) {\n    return Response.json({ ok: true, workspace: "' + slug + '", path: new URL(req.url).pathname });\n  }\n};',
      });
      var wfpListBox = el("div", { style: "display:grid;gap:6px;margin-top:8px" });
      var loadWfpWorkers = async function () {
        try {
          var wRes = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/workers");
          var list = (wRes && wRes.workers) || [];
          wfpListBox.innerHTML = "";
          if (!list.length) {
            wfpListBox.appendChild(el("div", { className: "fine", text: "No Edge Workers deployed in s/" + slug + " yet." }));
            return;
          }
          list.forEach(function (w) {
            wfpListBox.appendChild(el("div", { className: "wsh-row", style: "justify-content:space-between;padding:6px 8px;border:1px solid var(--line);border-radius:8px" }, [
              el("div", null, [
                el("strong", { style: "font-size:12.5px", text: w.title || w.name }),
                el("div", { className: "fine", text: w.script_name + " · " + (w.kind || "app") }),
              ]),
              el("div", { className: "wsh-row" }, [
                el("a", { className: "wsh-btn-sec", href: w.url, target: "_blank", rel: "noopener noreferrer", text: "Open ↗" }),
                el("button", {
                  type: "button",
                  className: "wsh-btn-danger",
                  text: "Delete",
                  onClick: async function () {
                    try {
                      await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/workers/" + encodeURIComponent(w.script_name), { method: "DELETE" });
                      notify("Deleted Edge Worker " + w.script_name, false);
                      loadWfpWorkers();
                    } catch (err) {
                      notify(err.message || "Delete failed", true);
                    }
                  },
                }),
              ]),
            ]));
          });
        } catch (_) {}
      };
      wfpCard.appendChild(el("div", { className: "wsh-row", style: "margin-top:6px" }, [wfpNameIn, wfpKindSel]));
      wfpCard.appendChild(wfpCodeIn);
      wfpCard.appendChild(el("div", { className: "wsh-row", style: "margin-top:6px" }, [
        el("button", {
          type: "button",
          className: "wsh-btn",
          text: "Deploy Edge Worker",
          onClick: async function () {
            if (!wfpNameIn.value.trim()) return notify("Enter a worker name first.", true);
            try {
              var dep = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/workers", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name: wfpNameIn.value.trim(), kind: wfpKindSel.value, script: wfpCodeIn.value }),
              });
              notify("Deployed " + dep.worker.script_name + " live at " + dep.worker.url, false);
              wfpNameIn.value = "";
              loadWfpWorkers();
            } catch (err) {
              notify(err.message || "Worker deploy failed", true);
            }
          },
        }),
      ]));
      wfpCard.appendChild(wfpListBox);
      root.appendChild(wfpCard);
      loadWfpWorkers();
    }

    function render() {
      container.innerHTML = "";
      var root = el("div", { className: "wsh-ag" });
      var wsName = (st.data && st.data.workspace && st.data.workspace.name) || opts.projectName || slug;
      var viewTab = st.viewTab || "marketplace"; // marketplace | installed
      var qSearch = String(st.search || "").trim().toLowerCase();
      var installed = (st.data && st.data.installed_apps) || [];
      var tiers = (st.data && st.data.tiers) || {};
      var projectsTier = Array.isArray(tiers.projects) ? tiers.projects : [];
      var storeApps = (Array.isArray(tiers.completed_apps) ? tiers.completed_apps : ((st.data && st.data.store_apps) || []))
        .filter(function (a) { return Number(a.price_cents || 0) === 0 && String((a && a.slug) || "").toLowerCase() !== "homeos-personal-suite"; });
      var solutionsTier = (Array.isArray(tiers.completed_solutions) ? tiers.completed_solutions : [])
        .filter(function (s) { return String((s && s.slug) || "").toLowerCase() !== "homeos-personal-suite"; });

      // Top Antigravity Plugins Header (Title left · [Marketplace | Installed] + [Workspace] right)
      root.appendChild(
        el("div", { className: "wsh-ag-top" }, [
          el("h3", { className: "wsh-ag-h1", text: "Plugins" }),
          el("div", { className: "wsh-ag-top-r" }, [
            el("div", { className: "wsh-ag-seg", role: "tablist" }, [
              el("button", {
                type: "button",
                className: viewTab === "marketplace" ? "on" : "",
                text: "Marketplace",
                onClick: function () { st.viewTab = "marketplace"; render(); },
              }),
              el("button", {
                type: "button",
                className: viewTab === "installed" ? "on" : "",
                text: "Installed" + (installed.length ? " (" + installed.length + ")" : ""),
                onClick: function () { st.viewTab = "installed"; render(); },
              }),
            ]),
            el("button", {
              type: "button",
              className: "wsh-ag-pill",
              text: "w/" + slug,
              title: "Open " + wsName + " Space",
              onClick: function () {
                if (typeof opts.onOpenWorkspace === "function") opts.onOpenWorkspace(slug, wsName);
                else if (typeof opts.onOpenAgents === "function") opts.onOpenAgents("access");
                else if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
                  window.OpenAWWorkbench.openTab({ kind: "workspaces", title: "Workspaces" });
                }
              },
            }),
            el("button", {
              type: "button",
              className: "wsh-ag-pill",
              text: "Agents & MCP →",
              title: "Connect Your Own Agent, MCP & A2A",
              onClick: function () {
                if (typeof opts.onOpenAgents === "function") opts.onOpenAgents("mcp");
                else if (window.OpenAW3Pane && typeof window.OpenAW3Pane.openConnectModal === "function") {
                  window.OpenAW3Pane.openConnectModal("mcp");
                } else if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
                  window.OpenAWWorkbench.openTab({ kind: "a2a", title: "Agents (A2A)" });
                }
              },
            }),
          ]),
        ])
      );

      // Rounded Full-Width Antigravity Search Bar
      var searchInput = el("input", {
        type: "search",
        className: "wsh-ag-search",
        value: st.search || "",
        placeholder: "Search plugins, apps, MCP servers…",
        "aria-label": "Search plugins",
        onInput: function (ev) {
          var pos = ev.target.selectionStart;
          st.search = ev.target.value;
          render();
          var nextIn = container.querySelector(".wsh-ag-search");
          if (nextIn) { nextIn.focus(); try { nextIn.setSelectionRange(pos, pos); } catch (_) {} }
        },
      });
      root.appendChild(el("div", { className: "wsh-ag-search-row" }, [searchInput]));
      root.appendChild(
        el("div", {
          className: "wsh-ag-info",
          text: "ⓘ Added plugins install into w/" + slug + " and sync across your agents & devices.",
        })
      );

      var n = renderNotice(st, function () { notify("", false); });
      if (n) root.appendChild(n);

      var matchesQ = function (hay) {
        return !qSearch || String(hay || "").toLowerCase().indexOf(qSearch) >= 0;
      };

      var aitherWorldPlugins = [
        { slug: "awcode", icon: "AC", name: "awcode", tag: "Coding", keys: "awcode code ide repo harness claude codex aitherzeal", desc: "Multi-harness coding studio & local repo shell (Claude Code, Codex, AitherZeal, awgit).", wbKind: "dev", wbTitle: "awcode · Repos & Code" },
        { slug: "awconnect", icon: "CN", name: "awconnect", tag: "Extension", keys: "awconnect awcopilot copilot chrome edge extension bridge overlay", desc: "Chrome/Edge extension, Living Desktop overlay & local MCP host bridge (formerly awcopilot).", act: "connect" },
        { slug: "awsh", icon: ">_", name: "awsh + awdk", tag: "Local :8362", keys: "awsh awdk terminal shell harness daemon local cli", desc: "Local shell & agent harness daemon (:8362 / :8099) for zero-egress terminals, swarms & packs.", wbKind: "terminal", wbTitle: "Terminal (awsh)" },
        { slug: "awbrowser", icon: "BR", name: "awbrowser", tag: "Browser", keys: "awbrowser browser chromium playwright web automation", desc: "Sovereign interactive Chromium viewport & DOM automation inside Monitor 2.", wbKind: "browser", wbTitle: "Browser" },
        { slug: "awdesk", icon: "DK", name: "awdesk", tag: "Desktop", keys: "awdesk desktop companion decision cards tray voice avatar remote", desc: "Native desktop companion, Decision Cards, voice avatar & remote fleet control.", wbKind: "nodes", wbTitle: "Remote Control" },
        { slug: "awbrain", icon: "BR", name: "awbrain & awresearch", tag: "Knowledge", keys: "awbrain awresearch wiki docs research citations graph", desc: "Evidence-pinned linked-markdown wiki & cited multi-source Deep Research.", wbKind: "docs", wbTitle: "Files & Docs" },
        { slug: "awflow", icon: "FL", name: "awflow & awrise", tag: "Workflows", keys: "awflow awrise workflows cron wakes automations swarm a2a", desc: "Deterministic, journaled multi-agent workflows, swarms & scheduled wakes.", wbKind: "a2a", wbTitle: "A2A Agent Threads" },
        { slug: "awmesh", icon: "MS", name: "awmesh · awtunnel", tag: "Mesh", keys: "awmesh awtunnel wireguard headscale tailscale vpn nodes", desc: "Private WireGuard / Headscale mesh linking your PC, laptop, DGX Spark & cloud nodes.", wbKind: "nodes", wbTitle: "Remote Control" },
        { slug: "awgit", icon: "GT", name: "awgit & awgraph", tag: "Codegraph", keys: "awgit awgraph git worktree semantic codegraph callgraph", desc: "Semantic edit-op git, collision-free agent worktrees & call-graph code intelligence.", wbKind: "dev", wbTitle: "Repos & Mesh" },
        { slug: "awvoice", icon: "AV", name: "awvoice & awvision", tag: "Multimodal", keys: "awvoice awvision tts stt chatterbox camera screen multimodal", desc: "Local Chatterbox TTS, speech-to-text & screen/vision tools for your agents.", act: "connect" },
      ];

      var bizSuiteCards = [
        { slug: "hydra-ops", icon: "HA", name: "Ops Autopilot · Morning Brief", desc: "60-second digest, T1 batch approval, Earned Autonomy & rollback receipts.", ch: "__hydra_ops__", bizTab: "autopilot" },
        { slug: "salescompel", icon: "SC", name: "SalesCompel CRM", desc: "Accounts, deals, pipelines & closed-won onboarding triggers.", ch: "__hydra_ops__", bizTab: "crm" },
        { slug: "gidora", icon: "GD", name: "Gidora Issues", desc: "Jira-compatible boards, sprints & incident escalations.", ch: "__tasks__", bizTab: "gidora" },
        { slug: "servidora", icon: "SV", name: "Servidora ITSM", desc: "Incidents, service catalog, SLAs, W1 flows & AI triage.", ch: "__servidora__", bizTab: "servidora" },
        { slug: "sophidora", icon: "SP", name: "Sophidora Knowledge", desc: "Team wiki, SHA-256 revisions, ranked search & AI drafts.", ch: "__sophidora__", bizTab: "sophidora" },
        { slug: "whisperwell", icon: "WW", name: "Whisperwell Chat", desc: "Topic-threaded streams, Hydra linkifiers & AitherRelay federation.", ch: "__whisperwell__", bizTab: "whisperwell" },
        { slug: "serenehr", icon: "SH", name: "SereneHR People", desc: "Directory, org chart, PTO approvals & onboarding checklists.", ch: "__serenehr__", bizTab: "serenehr" },
        { slug: "greetwell", icon: "GW", name: "Greetwell Support", desc: "Customer support inbox, contacts, widget & Help Center.", ch: "__greetwell__", bizTab: "overview" },
        { slug: "datawell", icon: "DW", name: "Datawell Lakehouse", desc: "Unity catalogs, SQL sandbox, notebooks & scheduled jobs.", ch: "__datawell__", bizTab: "overview" },
        { slug: "uprize-roles", icon: "UR", name: "UprizeOS Sovereign Roles", desc: "AI Governance, Secure Networking, Storage & Plane 2 Secrets.", ch: "__uprize_roles__", bizTab: "overview" },
      ];

      if (viewTab === "installed") {
        var instShelf = el("section", { className: "wsh-ag-shelf" });
        instShelf.appendChild(
          el("div", { className: "wsh-ag-shelf-hd" }, [
            el("h4", { text: "Installed in w/" + slug }),
            el("p", { text: "Active workspace plugins, permissions & agent bindings." }),
          ])
        );
        var filtInst = installed.filter(function (ins) { return matchesQ((ins.name || "") + " " + (ins.tagline || "") + " " + (ins.category || "")); });
        if (!filtInst.length) {
          instShelf.appendChild(
            el("div", {
              className: "wsh-empty",
              text: st.data && !st.data.signed_in
                ? "Sign in to install plugins into w/" + slug + " and grant them to your agents."
                : "No installed plugins yet — switch to Marketplace and click + on any plugin.",
            })
          );
        } else {
          var instGrid = el("div", { className: "wsh-plug-grid" });
          filtInst.forEach(function (ins) {
            var rawHref = ins.launch_url || "/#c=__apps__";
            var chMatch = /^\/#c=(__[a-z0-9_]+__)$/.exec(rawHref);
            var finalHref = chMatch ? ("/#p=" + encodeURIComponent(slug) + "&c=" + chMatch[1]) : rawHref;
            instGrid.appendChild(
              el("div", { className: "wsh-plug-row" }, [
                el("span", { className: "wsh-plug-ic", text: ins.icon || "AP" }),
                el("div", { className: "wsh-plug-body" }, [
                  el("div", { className: "wsh-plug-title-line" }, [
                    el("span", { className: "wsh-plug-name", text: ins.name, title: ins.name }),
                    el("span", { className: "wsh-plug-tag", text: ins.status || "Installed" }),
                  ]),
                  el("span", { className: "wsh-plug-desc", text: ins.tagline || (ins.category || "Plugin") }),
                ]),
                el("div", { className: "wsh-plug-acts" }, [
                  el("a", {
                    className: "wsh-plug-act wsh-plug-act-txt",
                    href: finalHref,
                    title: "Open " + ins.name,
                    text: "Open",
                    onClick: function (ev) {
                      if (typeof opts.onOpenApp === "function") { ev.preventDefault(); opts.onOpenApp(ins); return; }
                      if (chMatch && typeof opts.onOpenChannel === "function") { ev.preventDefault(); opts.onOpenChannel(chMatch[1]); }
                    },
                  }),
                  el("button", {
                    type: "button",
                    className: "wsh-plug-act",
                    title: "Manage agent access",
                    text: "⚙",
                    onClick: function () { if (opts.onOpenAgents) opts.onOpenAgents("access", ins.install_id); },
                  }),
                  el("button", {
                    type: "button",
                    className: "wsh-plug-act",
                    title: "Remove plugin",
                    text: "×",
                    onClick: function () { removeInstall(ins); },
                  }),
                ]),
              ])
            );
          });
          instShelf.appendChild(instGrid);
        }
        root.appendChild(instShelf);
        container.appendChild(root);
        return;
      }

      // Featured Antigravity Hero Banner (shown when search is empty)
      if (!qSearch) {
        root.appendChild(
          el("div", { className: "wsh-ag-feat" }, [
            el("div", { className: "wsh-ag-feat-art", "aria-hidden": "true" }, [
              el("span", { className: "wsh-ag-feat-tile", text: "CC" }),
              el("span", { className: "wsh-ag-feat-tile", text: "CX" }),
              el("span", { className: "wsh-ag-feat-tile", text: "CU" }),
              el("span", { className: "wsh-ag-feat-tile", text: "AG" }),
              el("span", { className: "wsh-ag-feat-tile", text: "AW" }),
              el("span", { className: "wsh-ag-feat-tile", text: "A2A" }),
            ]),
            el("div", { className: "wsh-ag-feat-copy" }, [
              el("span", { className: "wsh-ag-feat-k", text: "Bring Your Own Agent" }),
              el("h4", { text: "Connect Your Own Agent" }),
              el("p", { text: "Bring Claude Code, Codex, Cursor, Antigravity, Hermes, awdk, or any Google A2A / MCP agent into w/" + slug + " — alongside Aither World & OccupySaaS plugins." }),
              el("div", { className: "wsh-ag-feat-acts" }, [
                el("button", {
                  type: "button",
                  className: "wsh-ag-btn-pri",
                  text: "+ Connect Your Agent",
                  onClick: function () {
                    if (window.OpenAW3Pane && typeof window.OpenAW3Pane.openConnectModal === "function") {
                      window.OpenAW3Pane.openConnectModal("");
                    } else if (typeof opts.onOpenAgents === "function") {
                      opts.onOpenAgents("agents");
                    }
                  },
                }),
                el("button", {
                  type: "button",
                  className: "wsh-ag-btn-sub",
                  text: "Open Autopilot",
                  onClick: function () {
                    if (typeof opts.onOpenChannel === "function") opts.onOpenChannel("__hydra_ops__");
                    else if (typeof opts.onOpenAgents === "function") opts.onOpenAgents("agents");
                  },
                }),
              ]),
            ]),
          ])
        );
      }

      // Shelf 0: Aither World Plugins (awcode, awconnect/awcopilot, awsh/awdk, awbrowser, awdesk, awmesh...)
      var filtAw = aitherWorldPlugins.filter(function (it) { return matchesQ(it.name + " " + it.desc + " " + it.slug + " " + (it.keys || "")); });
      if (filtAw.length) {
        var awShelf = el("section", { className: "wsh-ag-shelf" });
        awShelf.appendChild(
          el("div", { className: "wsh-ag-shelf-hd" }, [
            el("h4", { text: "Aither World · Coding, Browser & Local Stack" }),
            el("p", { text: "First-party open-source plugins (awcode, awconnect / awcopilot, awsh, awbrowser, awdesk, awmesh) — open straight in Monitor 2." }),
          ])
        );
        var awGrid = el("div", { className: "wsh-plug-grid" });
        filtAw.forEach(function (item) {
          awGrid.appendChild(
            el("div", { className: "wsh-plug-row" }, [
              el("span", { className: "wsh-plug-ic", text: item.icon }),
              el("div", { className: "wsh-plug-body" }, [
                el("div", { className: "wsh-plug-title-line" }, [
                  el("span", { className: "wsh-plug-name", text: item.name, title: item.name }),
                  item.tag ? el("span", { className: "wsh-plug-tag", text: item.tag }) : null,
                ]),
                el("span", { className: "wsh-plug-desc", text: item.desc }),
              ]),
              el("div", { className: "wsh-plug-acts" }, [
                el("button", {
                  type: "button",
                  className: "wsh-plug-act",
                  title: "Open " + item.name,
                  "aria-label": "Open " + item.name,
                  text: "+",
                  onClick: function () {
                    if (item.act === "connect") {
                      if (window.OpenAW3Pane && typeof window.OpenAW3Pane.openConnectModal === "function") {
                        window.OpenAW3Pane.openConnectModal("");
                      }
                      return;
                    }
                    if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
                      window.OpenAWWorkbench.openTab({ kind: item.wbKind || "terminal", title: item.wbTitle || item.name });
                    }
                  },
                }),
              ]),
            ])
          );
        });
        awShelf.appendChild(awGrid);
        root.appendChild(awShelf);
      }

      // Shelf 1: OccupySaaS Business Suite (clean borderless 2-column Antigravity shelf)
      var filtBiz = bizSuiteCards.filter(function (it) { return matchesQ(it.name + " " + it.desc + " " + it.slug); });
      if (filtBiz.length) {
        var bizShelf = el("section", { className: "wsh-ag-shelf" });
        bizShelf.appendChild(
          el("div", { className: "wsh-ag-shelf-hd" }, [
            el("h4", { text: "Business Suite · OccupySaaS" }),
            el("p", { text: "Clean-room open-source business apps — 1-click launch inside your workspace." }),
          ])
        );
        var bizGrid = el("div", { className: "wsh-plug-grid" });
        filtBiz.forEach(function (item) {
          bizGrid.appendChild(
            el("div", { className: "wsh-plug-row" }, [
              el("span", { className: "wsh-plug-ic", text: item.icon }),
              el("div", { className: "wsh-plug-body" }, [
                el("div", { className: "wsh-plug-title-line" }, [
                  el("span", { className: "wsh-plug-name", text: item.name, title: item.name }),
                ]),
                el("span", { className: "wsh-plug-desc", text: item.desc }),
              ]),
              el("div", { className: "wsh-plug-acts" }, [
                el("button", {
                  type: "button",
                  className: "wsh-plug-act",
                  "data-act": "openbusinessstack",
                  "data-tab": item.bizTab,
                  title: "Open " + item.name,
                  "aria-label": "Open " + item.name,
                  text: "+",
                  onClick: typeof opts.onOpenChannel === "function" && item.ch
                    ? function (ev) { ev.preventDefault(); opts.onOpenChannel(item.ch); }
                    : undefined,
                }),
              ]),
            ])
          );
        });
        bizShelf.appendChild(bizGrid);
        root.appendChild(bizShelf);
      }

      if (st.loading && !st.data) {
        root.appendChild(el("div", { className: "wsh-empty", text: "Loading Marketplace…" }));
        container.appendChild(root);
        return;
      }

      // Shelf 2: App Catalog (grouped cleanly as borderless Antigravity rows)
      var filtStore = storeApps.filter(function (a) {
        return matchesQ((a.name || "") + " " + (a.tagline || "") + " " + (a.category || "") + " " + (a.slug || ""));
      });
      if (filtStore.length) {
        var catShelf = el("section", { className: "wsh-ag-shelf" });
        catShelf.appendChild(
          el("div", { className: "wsh-ag-shelf-hd" }, [
            el("h4", { text: "AitherOS & Open-Source Plugins" }),
            el("p", { text: "Free sovereign apps, tools & MCP connectors ready to add to w/" + slug + "." }),
          ])
        );
        var catGrid = el("div", { className: "wsh-plug-grid" });
        filtStore.forEach(function (app) {
          catGrid.appendChild(
            el("div", { className: "wsh-plug-row" }, [
              el("span", { className: "wsh-plug-ic", text: app.icon || "AP" }),
              el("div", { className: "wsh-plug-body" }, [
                el("div", { className: "wsh-plug-title-line" }, [
                  el("span", { className: "wsh-plug-name", text: app.name, title: app.name }),
                  app.installed ? el("span", { className: "wsh-plug-tag", text: "Installed" }) : null,
                ]),
                el("span", { className: "wsh-plug-desc", text: app.tagline || app.category || "Free open-source plugin" }),
              ]),
              el("div", { className: "wsh-plug-acts" }, [
                app.installed
                  ? el("button", {
                      type: "button",
                      className: "wsh-plug-act",
                      title: "Open " + app.name,
                      "aria-label": "Open " + app.name,
                      text: "⋮",
                      onClick: function () {
                        if (typeof opts.onOpenApp === "function") { opts.onOpenApp(app); return; }
                        var rawHref = app.launch_url || "/#c=__apps__";
                        var chMatch = /^\/#c=(__[a-z_]+__)$/.exec(rawHref);
                        if (chMatch && typeof opts.onOpenChannel === "function") opts.onOpenChannel(chMatch[1]);
                        else window.location.href = rawHref;
                      },
                    })
                  : el("button", {
                      type: "button",
                      className: "wsh-plug-act",
                      disabled: st.busySlug === app.slug,
                      title: "Install " + app.name,
                      "aria-label": "Install " + app.name,
                      text: st.busySlug === app.slug ? "…" : "+",
                      onClick: function () { getApp(app); },
                    }),
              ]),
            ])
          );
        });
        catShelf.appendChild(catGrid);
        root.appendChild(catShelf);
      }

      // Shelf 3: Turnkey Solution Bundles (if any match)
      var filtSols = solutionsTier.filter(function (s) { return matchesQ((s.name || "") + " " + (s.tagline || "")); });
      if (filtSols.length) {
        var solShelf = el("section", { className: "wsh-ag-shelf" });
        solShelf.appendChild(
          el("div", { className: "wsh-ag-shelf-hd" }, [
            el("h4", { text: "Turnkey Bundles" }),
            el("p", { text: "Multi-app stacks wired with autonomous orchestration." }),
          ])
        );
        var solGrid = el("div", { className: "wsh-plug-grid" });
        filtSols.forEach(function (sol) {
          var allInst = (sol.total_apps || 0) > 0 && sol.installed_count >= sol.total_apps;
          solGrid.appendChild(
            el("div", { className: "wsh-plug-row" }, [
              el("span", { className: "wsh-plug-ic", text: sol.icon || "SL" }),
              el("div", { className: "wsh-plug-body" }, [
                el("div", { className: "wsh-plug-title-line" }, [
                  el("span", { className: "wsh-plug-name", text: sol.name, title: sol.name }),
                  allInst ? el("span", { className: "wsh-plug-tag", text: "Installed" }) : null,
                ]),
                el("span", { className: "wsh-plug-desc", text: sol.tagline || ((sol.total_apps || 0) + " bundled apps") }),
              ]),
              el("div", { className: "wsh-plug-acts" }, [
                el("button", {
                  type: "button",
                  className: "wsh-plug-act",
                  disabled: st.busySlug === sol.slug,
                  title: allInst ? "Launch bundle" : "Install bundle",
                  text: allInst ? "→" : (st.busySlug === sol.slug ? "…" : "+"),
                  onClick: function () {
                    if (allInst) {
                      var rawLaunch = String(sol.launch_url || "");
                      var chM = /^\/(?:\?[^#]*)?#c=(__[a-z0-9_]+__)$/.exec(rawLaunch);
                      if (/os=homeos/i.test(rawLaunch)) {
                        try { localStorage.setItem("openaw.os_tier." + slug, "homeos"); } catch (_) {}
                        if (window.OpenAWWorkbench && typeof window.OpenAWWorkbench.openTab === "function") {
                          window.OpenAWWorkbench.openTab({ kind: "os", title: wsName + " · HomeOS", slug: slug, osTier: "homeos" });
                        } else if (typeof opts.onOpenChannel === "function") {
                          opts.onOpenChannel("__os__");
                        } else {
                          window.location.href = rawLaunch;
                        }
                      } else if (chM && typeof opts.onOpenChannel === "function") {
                        opts.onOpenChannel(chM[1]);
                      } else if (/^https:\/\//i.test(rawLaunch)) {
                        window.open(rawLaunch, "_blank", "noopener,noreferrer");
                      } else if (rawLaunch) {
                        window.location.href = rawLaunch;
                      } else if (typeof opts.onOpenChannel === "function") {
                        opts.onOpenChannel("__hydra_ops__");
                      }
                    }
                    else installSolution(sol);
                  },
                }),
              ]),
            ])
          );
        });
        solShelf.appendChild(solGrid);
        root.appendChild(solShelf);
      }

      // Shelf 4: Built Prototypes (if any exist)
      var filtProjs = projectsTier.filter(function (pr) { return matchesQ((pr.name || "") + " " + (pr.tagline || "")); });
      if (filtProjs.length) {
        var prShelf = el("section", { className: "wsh-ag-shelf" });
        prShelf.appendChild(
          el("div", { className: "wsh-ag-shelf-hd" }, [
            el("h4", { text: "Built Prototypes" }),
            el("p", { text: "Apps generated with Build App ready to deploy to your workspace." }),
          ])
        );
        var prGrid = el("div", { className: "wsh-plug-grid" });
        filtProjs.forEach(function (proj) {
          prGrid.appendChild(
            el("div", { className: "wsh-plug-row" }, [
              el("span", { className: "wsh-plug-ic", text: proj.icon || "PJ" }),
              el("div", { className: "wsh-plug-body" }, [
                el("span", { className: "wsh-plug-name", text: proj.name }),
                el("span", { className: "wsh-plug-desc", text: proj.tagline || "Prototype build" }),
              ]),
              el("div", { className: "wsh-plug-acts" }, [
                el("button", {
                  type: "button",
                  className: "wsh-plug-act",
                  title: "Deploy to OS",
                  text: "+",
                  onClick: function () { deployProjectToOs(proj); },
                }),
              ]),
            ])
          );
        });
        prShelf.appendChild(prGrid);
        root.appendChild(prShelf);
      }

      container.appendChild(root);
    }

    load();
  }

  // =========================================================================
  // 2. AGENTS & SECURE MCP VIEW (Activate & Use Agents + Give Apps + Managed + MCP)
  // =========================================================================
  function mountAgentsMcp(container, opts) {
    if (!container || !opts || !opts.slug) return;
    ensureStyles();
    var slug = opts.slug;
    var st = {
      loading: true,
      data: null,
      subtab: opts.initialSubtab || "agents", // agents | access | managed | mcp
      selectedInstallId: opts.focusInstallId || "",
      activityRows: [],
      authResult: null,
      notice: "",
      noticeErr: false,
      runAgentId: "aither",
      runPrompt: "",
      running: false,
      newTokenValue: "",
      mcpProbes: {},
      infra: null,
      infraBusy: false,
      infraTarget: "vast",
      infraLane: "managed_cloud",
      infraGpu: "RTX 4090",
      infraModel: "aitherzeal-35b",
      infraQuote: null,
    };

    function notify(msg, isErr) {
      st.notice = msg || "";
      st.noticeErr = Boolean(isErr);
      render();
    }

    async function loadInfra(silent) {
      try {
        st.infra = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/aitherium-infra");
      } catch (err) {
        if (!silent) notify(err.message || "Could not reach Aitherium Infra bridge.", true);
      }
      if (!silent) render();
    }

    async function load() {
      st.loading = true;
      render();
      try {
        var resArr = await Promise.all([
          apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/control-plane"),
          apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/aitherium-infra").catch(function () { return null; }),
        ]);
        st.data = resArr[0];
        if (resArr[1]) st.infra = resArr[1];
        var installs = (st.data && st.data.installed_apps) || [];
        if (!st.selectedInstallId && installs.length) {
          st.selectedInstallId = installs[0].install_id;
        }
        if (st.selectedInstallId) {
          await loadActivity(st.selectedInstallId, true);
        }
      } catch (err) {
        st.notice = err.message || "Could not load Workspace Control Plane";
        st.noticeErr = true;
      } finally {
        st.loading = false;
        render();
      }
    }

    async function loadActivity(installId, silent) {
      if (!installId) return;
      try {
        var res = await apiJson("/api/store/installs/" + encodeURIComponent(installId) + "/activity");
        st.activityRows = res.activity || [];
      } catch {
        st.activityRows = [];
      }
      if (!silent) render();
    }

    async function saveAgent(agentId, patch) {
      try {
        await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/agents/" + encodeURIComponent(agentId), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patch),
        });
        notify("Updated " + agentId + " in s/" + slug + ".", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not update agent", true);
      }
    }

    async function runAgentTask(agentId, prompt) {
      if (!prompt.trim()) {
        notify("Enter a task or question for the agent first.", true);
        return;
      }
      st.running = true;
      render();
      try {
        await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/agents/" + encodeURIComponent(agentId) + "/run", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: prompt.trim() }),
        });
        st.runPrompt = "";
        notify("Ran task with " + agentId + " using this Workspace's granted apps & MCP servers.", false);
        await load();
      } catch (err) {
        notify(err.message || "Agent run failed", true);
      } finally {
        st.running = false;
        render();
      }
    }

    async function decidePurchase(reqId, decision) {
      try {
        await apiJson("/api/store/purchase-requests/" + encodeURIComponent(reqId) + "/" + decision, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ notes: decision === "approve" ? "Approved in Workspace" : "Declined in Workspace" }),
        });
        notify("Purchase request " + decision + "d.", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not update purchase request", true);
      }
    }

    async function probeMcp(srvId) {
      try {
        var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mcp-servers/" + encodeURIComponent(srvId) + "/probe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        st.mcpProbes[srvId] = res.probe;
        notify(res.probe && res.probe.note ? res.probe.note : "Probe complete.", !(res.probe && res.probe.reachable));
        await load();
      } catch (err) {
        notify(err.message || "MCP probe failed", true);
      }
    }

    async function mintToken(name, scopes) {
      try {
        var res = await apiJson("/api/tokens", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: name || ("ws-" + slug + "-mcp"), scopes: scopes }),
        });
        st.newTokenValue = res.token || "";
        notify("Minted scoped MCP token. Copy it now — it is shown once.", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not mint token", true);
      }
    }

    async function revokeToken(id) {
      try {
        await apiJson("/api/tokens/" + encodeURIComponent(id), { method: "DELETE" });
        notify("Revoked token.", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not revoke token", true);
      }
    }

    function renderSubtabAgents(root) {
      var agents = (st.data && st.data.agents) || [];
      var runs = (st.data && st.data.recent_runs) || [];
      var reqs = (st.data && st.data.purchase_requests) || [];

      // Pending Ask-Before-Spending requests
      if (reqs.length) {
        var reqBox = el("section", { className: "wsh-sec" });
        reqBox.appendChild(el("div", { className: "wsh-sec-head" }, [
          el("h4", { className: "wsh-sec-title", text: "Ask-Before-Spending · Pending Owner Approvals (" + reqs.length + ")" }),
        ]));
        reqs.forEach(function (r) {
          var dollars = "$" + ((Number(r.amount_cents) || 0) / 100).toFixed(2);
          reqBox.appendChild(
            el("div", { className: "wsh-card", style: "margin-bottom:8px" }, [
              el("div", { className: "wsh-card-head" }, [
                el("div", null, [
                  el("h4", { text: (r.requested_by_agent_id || "Agent") + " requested " + r.app_slug + " (" + dollars + ")" }),
                  el("div", { className: "fine", text: r.reason || "No reason provided" }),
                ]),
                el("div", { className: "wsh-row" }, [
                  el("button", { type: "button", className: "wsh-btn", text: "Approve", onClick: function () { decidePurchase(r.id, "approve"); } }),
                  el("button", { type: "button", className: "wsh-btn-danger", text: "Reject", onClick: function () { decidePurchase(r.id, "reject"); } }),
                ]),
              ]),
            ])
          );
        });
        root.appendChild(reqBox);
      }

      // Run Task with Active Agent
      var activeAgents = agents.filter(function (a) { return a.status === "active"; });
      var runCard = el("div", { className: "wsh-card wsh-sec" });
      runCard.appendChild(el("h4", { text: "Use an Agent in s/" + slug }));
      runCard.appendChild(el("p", {
        className: "fine",
        text: "Dispatch a task directly to an active Workspace agent. Every run only sees the apps, file scopes, and MCP servers explicitly granted in this Workspace.",
      }));
      var selAgent = el("select", {
        className: "wsh-select",
        style: "max-width:220px",
        onChange: function (e) { st.runAgentId = e.target.value; },
      }, (activeAgents.length ? activeAgents : agents).map(function (a) {
        return el("option", { value: a.id, selected: st.runAgentId === a.id, text: a.name + " (" + (a.mode === "managed_cloud" ? "Managed" : "Local") + ")" });
      }));
      var promptIn = el("input", {
        type: "text",
        className: "wsh-input",
        value: st.runPrompt,
        placeholder: "e.g. Summarize our Workspace docs and check Q4 research notes…",
        onInput: function (e) { st.runPrompt = e.target.value; },
      });
      var runBtn = el("button", {
        type: "button",
        className: "wsh-btn",
        disabled: st.running,
        text: st.running ? "Running…" : "Run Agent",
        onClick: function () { runAgentTask(selAgent.value, promptIn.value); },
      });
      runCard.appendChild(el("div", { className: "wsh-row" }, [selAgent, promptIn, runBtn]));
      if (runs.length) {
        var rList = el("div", { style: "display:grid;gap:8px;margin-top:8px" });
        runs.slice(0, 4).forEach(function (r) {
          rList.appendChild(el("div", { className: "wsh-code" }, [
            el("strong", { text: "@" + r.agent_id + " · " + r.mode + " · " + (r.created_at || "").slice(0, 19).replace("T", " ") + "\n" }),
            document.createTextNode(r.response_text || r.prompt),
          ]));
        });
        runCard.appendChild(rList);
      }
      root.appendChild(runCard);

      // Agent Roster Grid
      var secRoster = el("section", { className: "wsh-sec" });
      secRoster.appendChild(el("div", { className: "wsh-sec-head" }, [
        el("h4", { className: "wsh-sec-title", text: "Workspace Agent Roster (" + activeAgents.length + "/" + agents.length + " Active)" }),
      ]));
      var grid = el("div", { className: "wsh-grid" });
      agents.forEach(function (a) {
        var isOn = a.status === "active";
        var modeLabel = a.mode === "managed_cloud" ? "Managed Cloud" : "Sovereign Local (Free)";
        var appsTxt = a.granted_apps && a.granted_apps.length
          ? "Apps: " + a.granted_apps.map(function (x) { return x.name; }).join(", ")
          : "No Workspace apps granted yet";
        grid.appendChild(
          el("div", { className: "wsh-card" }, [
            el("div", { className: "wsh-card-head" }, [
              el("div", null, [
                el("h4", { text: a.name + " · " + a.role }),
                el("div", { className: "fine", text: modeLabel + " · " + a.model_profile }),
              ]),
              el("span", {
                className: "wsh-badge " + (isOn ? "wsh-badge-ok" : ""),
                text: isOn ? "active" : "paused",
              }),
            ]),
            el("div", { className: "fine", text: a.summary }),
            el("div", { className: "fine", text: appsTxt }),
            el("div", { className: "wsh-row", style: "margin-top:auto" }, [
              el("button", {
                type: "button",
                className: isOn ? "wsh-btn-sec" : "wsh-btn",
                text: isOn ? "Pause" : "Activate in s/" + slug,
                onClick: function () {
                  saveAgent(a.id, { status: isOn ? "paused" : "active", mode: a.mode, model_profile: a.model_profile });
                },
              }),
              el("button", {
                type: "button",
                className: "wsh-btn-sec",
                text: a.mode === "managed_cloud" ? "Switch Local" : "Switch Managed",
                onClick: function () {
                  saveAgent(a.id, {
                    status: "active",
                    mode: a.mode === "managed_cloud" ? "sovereign_local" : "managed_cloud",
                    model_profile: a.model_profile,
                  });
                },
              }),
              el("button", {
                type: "button",
                className: "wsh-btn-sec",
                text: "Give Apps →",
                onClick: function () { st.subtab = "access"; render(); },
              }),
            ]),
          ])
        );
      });
      secRoster.appendChild(grid);
      root.appendChild(secRoster);
    }

    function renderSubtabAccess(root) {
      var installs = (st.data && st.data.installed_apps) || [];
      var agents = (st.data && st.data.agents) || [];
      var scopesCatalog = (st.data && st.data.data_scopes) || [];

      if (!installs.length) {
        root.appendChild(
          el("div", { className: "wsh-card" }, [
            el("h4", { text: "Install an App First" }),
            el("p", {
              className: "fine",
              text: "No Workspace apps are installed in s/" + slug + " yet. Install any free or paid app in 'Apps & Store', then come right back here to choose which agents and exact files it can touch.",
            }),
            el("div", { className: "wsh-row" }, [
              el("button", {
                type: "button",
                className: "wsh-btn",
                text: "Go to Apps & Store →",
                onClick: function () { if (opts.onOpenApps) opts.onOpenApps(); },
              }),
            ]),
          ])
        );
        return;
      }

      var cur = installs.find(function (x) { return x.install_id === st.selectedInstallId; }) || installs[0];
      st.selectedInstallId = cur.install_id;

      // App picker bar
      root.appendChild(
        el("div", { className: "wsh-row wsh-sec" }, [
          el("span", { className: "wsh-sec-title", text: "Configure App:" }),
          el("select", {
            className: "wsh-select",
            style: "max-width:320px",
            onChange: function (e) {
              st.selectedInstallId = e.target.value;
              st.authResult = null;
              loadActivity(st.selectedInstallId);
            },
          }, installs.map(function (ins) {
            return el("option", { value: ins.install_id, selected: ins.install_id === cur.install_id, text: ins.name + " (" + ins.status + ")" });
          })),
        ])
      );

      // Permission editor state bound to DOM controls
      var grantedAgentSet = new Set(cur.granted_agents || []);
      var grantedScopeSet = new Set((cur.granted_scopes || []).map(function (g) { return g.data_scope; }));
      var customScopes = (cur.granted_scopes || [])
        .map(function (g) { return g.data_scope; })
        .filter(function (sc) { return /^(file|folder|dataset):/.test(sc); });

      var agentChecks = {};
      var scopeChecks = {};

      var permCard = el("div", { className: "wsh-card wsh-sec" });
      permCard.appendChild(el("h4", { text: "Give '" + cur.name + "' to Your Agents (Fail-Closed Least Privilege)" }));
      permCard.appendChild(el("p", {
        className: "fine",
        text: "Only checked agents and checked scopes/files are allowed. Every other agent or file request is denied (HTTP 403) and recorded in the immutable audit log below.",
      }));

      permCard.appendChild(el("div", { className: "wsh-sec-title", text: "1. Which Agents Can Use " + cur.name }));
      permCard.appendChild(
        el("div", { className: "wsh-checks" }, agents.map(function (a) {
          var cb = el("input", { type: "checkbox", checked: grantedAgentSet.has(a.id) });
          agentChecks[a.id] = cb;
          return el("label", { className: "wsh-check" }, [cb, el("span", { text: a.name + " (" + a.role + ")" })]);
        }))
      );

      permCard.appendChild(el("div", { className: "wsh-sec-title", style: "margin-top:6px", text: "2. Which Workspace Data Scopes" }));
      permCard.appendChild(
        el("div", { className: "wsh-checks" }, scopesCatalog.map(function (sc) {
          var cb = el("input", { type: "checkbox", checked: grantedScopeSet.has(sc.id) });
          scopeChecks[sc.id] = cb;
          return el("label", { className: "wsh-check", title: sc.description }, [cb, el("span", { text: sc.label })]);
        }))
      );

      var customIn = el("input", {
        type: "text",
        className: "wsh-input",
        value: customScopes.join(", "),
        placeholder: "Optional exact files/folders, comma-separated: file:notes.md, folder:research/, dataset:q4",
      });
      var modeSel = el("select", { className: "wsh-select", style: "max-width:140px" }, [
        el("option", { value: "read", text: "Read only" }),
        el("option", { value: "write", text: "Read & Write" }),
      ]);
      permCard.appendChild(el("div", { className: "wsh-sec-title", style: "margin-top:6px", text: "3. Exact Files / Folders & Mode" }));
      permCard.appendChild(el("div", { className: "wsh-row" }, [customIn, modeSel]));

      permCard.appendChild(el("div", { className: "wsh-row" }, [
        el("button", {
          type: "button",
          className: "wsh-btn",
          text: "Save App & Agent Grants",
          onClick: async function () {
            var chosenAgents = Object.keys(agentChecks).filter(function (id) { return agentChecks[id].checked; });
            var chosenScopes = Object.keys(scopeChecks).filter(function (id) { return scopeChecks[id].checked; });
            customIn.value.split(",").map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (x) {
              chosenScopes.push(x);
            });
            var mode = modeSel.value || "read";
            try {
              await apiJson("/api/store/installs/" + encodeURIComponent(cur.install_id) + "/grants", {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  agents: chosenAgents,
                  data_scopes: chosenScopes.map(function (sc) { return { data_scope: sc, mode: mode }; }),
                }),
              });
              notify("Saved grants for " + cur.name + " (" + chosenAgents.length + " agents, " + chosenScopes.length + " scopes).", false);
              await load();
            } catch (err) {
              notify(err.message || "Could not save grants", true);
            }
          },
        }),
      ]));
      root.appendChild(permCard);

      // Live Authorization Proof Tester
      var testCard = el("div", { className: "wsh-card wsh-sec" });
      testCard.appendChild(el("h4", { text: "Live Fail-Closed Access Check & Audit Log" }));
      var tAgent = el("select", { className: "wsh-select", style: "max-width:170px" }, agents.map(function (a) {
        return el("option", { value: a.id, text: a.name });
      }));
      var tScope = el("input", {
        type: "text",
        className: "wsh-input",
        value: customScopes[0] || "workspace_notes",
        placeholder: "e.g. file:notes.md or workspace_notes",
      });
      var tAction = el("select", { className: "wsh-select", style: "max-width:120px" }, [
        el("option", { value: "read", text: "read" }),
        el("option", { value: "write", text: "write" }),
        el("option", { value: "execute", text: "execute" }),
      ]);
      testCard.appendChild(el("div", { className: "wsh-row" }, [
        tAgent,
        tScope,
        tAction,
        el("button", {
          type: "button",
          className: "wsh-btn-sec",
          text: "Test Access Live",
          onClick: async function () {
            try {
              var resp = await fetch("/api/store/installs/" + encodeURIComponent(cur.install_id) + "/authorize", {
                method: "POST",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  agent_id: tAgent.value,
                  data_scope: tScope.value.trim(),
                  action: tAction.value,
                }),
              });
              var body = await resp.json().catch(function () { return {}; });
              st.authResult = { ok: resp.ok && body.allowed, status: resp.status, body: body };
              await loadActivity(cur.install_id);
            } catch (err) {
              notify(err.message || "Access check failed", true);
            }
          },
        }),
      ]));

      if (st.authResult) {
        testCard.appendChild(el("div", {
          className: "wsh-notice" + (st.authResult.ok ? "" : " wsh-notice-err"),
          text: (st.authResult.ok ? "ALLOWED (HTTP 200)" : "DENIED (HTTP " + st.authResult.status + ")") + " — " +
            ((st.authResult.body && (st.authResult.body.reason || (st.authResult.body.error && st.authResult.body.error.message))) || "logged"),
        }));
      }

      if (st.activityRows.length) {
        var tbody = el("tbody", null, st.activityRows.slice(-15).reverse().map(function (row) {
          return el("tr", null, [
            el("td", { text: (row.created_at || "").slice(11, 19) }),
            el("td", { text: row.agent_id }),
            el("td", { text: row.data_scope }),
            el("td", { text: row.action }),
            el("td", null, [
              el("span", {
                className: "wsh-badge " + (row.decision === "allow" ? "wsh-badge-ok" : "wsh-badge-err"),
                text: row.decision,
              }),
            ]),
            el("td", { text: row.reason || "" }),
          ]);
        }));
        testCard.appendChild(
          el("div", { className: "wsh-table-wrap" }, [
            el("table", { className: "wsh-table" }, [
              el("thead", null, [
                el("tr", null, ["Time", "Agent", "Data Scope", "Action", "Decision", "Reason"].map(function (h) {
                  return el("th", { text: h });
                })),
              ]),
              tbody,
            ]),
          ])
        );
      } else {
        testCard.appendChild(el("div", { className: "fine", text: "No access log entries yet — run 'Test Access Live' above to record a verified audit entry." }));
      }
      root.appendChild(testCard);
    }

    function renderSubtabManaged(root) {
      var agents = (st.data && st.data.agents) || [];
      var bridges = (st.data && st.data.discord_bridges) || [];
      var managedAgents = agents.filter(function (a) { return a.status === "active" && a.mode === "managed_cloud"; });
      var localAgents = agents.filter(function (a) { return a.status === "active" && a.mode === "sovereign_local"; });

      var cols = el("div", { className: "wsh-grid-2 wsh-sec" });

      // Managed Cloud Agents card
      var cloudCard = el("div", { className: "wsh-card" });
      cloudCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Managed Cloud Agents (Zero-Setup)" }),
        el("span", { className: "wsh-badge wsh-badge-ok", text: managedAgents.length + " active" }),
      ]));
      cloudCard.appendChild(el("p", {
        className: "fine",
        text: "Run agents 24/7 on AitherOS Cloud Core (mcp.aitherium.com) with automatic Workspace app grants, fail-closed auth, and Ask-Before-Spending protection.",
      }));
      cloudCard.appendChild(el("div", { className: "wsh-list" }, [
        el("li", { text: "Active Managed Agents in s/" + slug + ": " + (managedAgents.length ? managedAgents.map(function (a) { return a.name; }).join(", ") : "None yet — click Switch Managed on any agent") }),
        el("li", { text: "Cloud Gateway: https://mcp.aitherium.com (fail-closed Bearer/OIDC auth)" }),
        el("li", { text: "Every agent call honors this Workspace's per-file & per-app grants" }),
      ]));
      cloudCard.appendChild(el("div", { className: "wsh-row", style: "margin-top:auto" }, [
        el("button", {
          type: "button",
          className: "wsh-btn",
          text: "Configure Managed Agents",
          onClick: function () { st.subtab = "agents"; render(); },
        }),
        el("a", { className: "wsh-btn-sec", href: "https://aitherium.com/os/?app=agent-life", target: "_blank", rel: "noopener noreferrer", text: "AitherOS Console ↗" }),
      ]));
      cols.appendChild(cloudCard);

      // Sovereign Local & Home-Lab Fleet card
      var localCard = el("div", { className: "wsh-card" });
      localCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Sovereign Local & Home-Lab Agents (Free)" }),
        el("span", { className: "wsh-badge", text: localAgents.length + " active" }),
      ]));
      localCard.appendChild(el("p", {
        className: "fine",
        text: "Run agents on your own workstation, laptop, or home-lab cluster with zero cloud inference dependency and cryptographic hub-key pinning.",
      }));
      var homelabCmd = "pip install -U awdk awnode\nadk homelab serve\nadk pair --join <ahlab1_code>";
      localCard.appendChild(el("div", { className: "wsh-code", text: homelabCmd }));
      localCard.appendChild(el("div", { className: "wsh-row", style: "margin-top:auto" }, [
        el("button", {
          type: "button",
          className: "wsh-btn-sec",
          text: "Copy Home-Lab Setup",
          onClick: function () { copyText(homelabCmd, notify); },
        }),
        el("a", { className: "wsh-btn-sec", href: "https://developer.aitherium.com/developers/awsh", target: "_blank", rel: "noopener noreferrer", text: "Local Setup Docs ↗" }),
      ]));
      cols.appendChild(localCard);
      root.appendChild(cols);

      // Optional Channel Adapters (Discord Bridge tucked here cleanly, never masquerading as Activate Agents)
      var chCard = el("div", { className: "wsh-card" });
      chCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Optional Channel Adapters (Discord Bridge)" }),
        el("a", { className: "wsh-btn-sec", href: "/discord", text: "Configure Discord Bot ↗" }),
      ]));
      chCard.appendChild(el("p", {
        className: "fine",
        text: bridges.length
          ? bridges.length + " Discord server bridge(s) linked to s/" + slug + "."
          : "No Discord bridge linked. Workspace agents run directly inside openAW without needing Discord.",
      }));
      root.appendChild(chCard);
    }

    function renderSubtabMcp(root) {
      var servers = (st.data && st.data.mcp_servers) || [];
      var tokens = (st.data && st.data.tokens) || [];
      var agents = (st.data && st.data.agents) || [];

      // Connected Secure MCP Servers
      var secSrv = el("section", { className: "wsh-sec" });
      secSrv.appendChild(el("div", { className: "wsh-sec-head" }, [
        el("h4", { className: "wsh-sec-title", text: "Secure MCP Servers & Tools in s/" + slug + " (" + servers.length + ")" }),
      ]));
      var srvGrid = el("div", { className: "wsh-grid" });
      servers.forEach(function (srv) {
        var pInfo = st.mcpProbes[srv.id];
        var probeTxt = pInfo
          ? pInfo.note
          : (srv.last_probe_note || "Not probed yet");
        var probeCls = (pInfo ? pInfo.reachable : srv.last_probe_ok)
          ? "wsh-badge-ok"
          : (srv.last_probe_ok === false ? "wsh-badge-err" : "");
        srvGrid.appendChild(
          el("div", { className: "wsh-card" }, [
            el("div", { className: "wsh-card-head" }, [
              el("div", null, [
                el("h4", { text: srv.name }),
                el("div", { className: "fine", style: "font-family:var(--mono);word-break:break-all", text: srv.url }),
              ]),
              el("span", { className: "wsh-badge " + probeCls, text: srv.auth_type + " · " + srv.transport }),
            ]),
            srv.description ? el("div", { className: "fine", text: srv.description }) : null,
            el("div", { className: "fine", text: "Allowed agents: " + (srv.allowed_agents || []).join(", ") + " · Tools: " + (srv.tool_allowlist || ["*"]).join(", ") }),
            el("div", { className: "fine", text: "Health: " + probeTxt }),
            el("div", { className: "wsh-row", style: "margin-top:auto" }, [
              el("button", { type: "button", className: "wsh-btn-sec", text: "Probe Live", onClick: function () { probeMcp(srv.id); } }),
              !srv.built_in
                ? el("button", {
                    type: "button",
                    className: "wsh-btn-danger",
                    text: "Remove",
                    onClick: async function () {
                      try {
                        await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mcp-servers/" + encodeURIComponent(srv.id), { method: "DELETE" });
                        notify("Removed MCP server " + srv.name + ".", false);
                        await load();
                      } catch (err) {
                        notify(err.message || "Remove failed", true);
                      }
                    },
                  })
                : null,
            ]),
          ])
        );
      });
      secSrv.appendChild(srvGrid);
      root.appendChild(secSrv);

      // Add Custom Secure MCP Server + Scoped Tokens side by side
      var cols = el("div", { className: "wsh-grid-2 wsh-sec" });

      var addCard = el("div", { className: "wsh-card" });
      addCard.appendChild(el("h4", { text: "+ Add Secure MCP Server" }));
      addCard.appendChild(el("p", {
        className: "fine",
        text: "Remote MCP servers must use https:// (plain http:// is rejected except for local 127.0.0.1 loopback). Private/metadata IPs are blocked fail-closed.",
      }));
      var nameIn = el("input", { type: "text", className: "wsh-input", placeholder: "Server name (e.g. Stripe Ops MCP)" });
      var urlIn = el("input", { type: "text", className: "wsh-input", placeholder: "https://mcp.example.com/mcp" });
      var trSel = el("select", { className: "wsh-select" }, [
        el("option", { value: "streamable-http", text: "Streamable HTTP (HTTPS)" }),
        el("option", { value: "sse", text: "SSE (HTTPS)" }),
        el("option", { value: "stdio", text: "Local stdio (adk/awnode)" }),
      ]);
      var authSel = el("select", { className: "wsh-select" }, [
        el("option", { value: "bearer", text: "Bearer Token" }),
        el("option", { value: "oidc", text: "OIDC / Aionyn" }),
        el("option", { value: "none", text: "None (loopback only)" }),
      ]);
      var toolsIn = el("input", { type: "text", className: "wsh-input", value: "*", placeholder: "Allowed tools (comma-separated, or *)" });
      var allowedChecks = {};
      var agWrap = el("div", { className: "wsh-checks" }, agents.map(function (a) {
        var cb = el("input", { type: "checkbox", checked: a.id === "aither" || a.id === "demiurge" });
        allowedChecks[a.id] = cb;
        return el("label", { className: "wsh-check" }, [cb, el("span", { text: a.name })]);
      }));
      var syncFleetCb = el("input", { type: "checkbox", checked: true });
      addCard.appendChild(el("div", { className: "wsh-row" }, [nameIn]));
      addCard.appendChild(el("div", { className: "wsh-row" }, [urlIn]));
      addCard.appendChild(el("div", { className: "wsh-row" }, [trSel, authSel]));
      addCard.appendChild(el("div", { className: "wsh-row" }, [toolsIn]));
      addCard.appendChild(agWrap);
      addCard.appendChild(el("label", { className: "wsh-check", style: "margin:4px 0 8px" }, [
        syncFleetCb,
        el("span", { text: "Also bind to Aitherium Managed Agent Fleet (mcp.aitherium.com)" }),
      ]));
      addCard.appendChild(el("div", { className: "wsh-row" }, [
        el("button", {
          type: "button",
          className: "wsh-btn",
          text: "Register & Bind Managed MCP",
          onClick: async function () {
            var chosen = Object.keys(allowedChecks).filter(function (id) { return allowedChecks[id].checked; });
            try {
              if (syncFleetCb.checked) {
                var bRes = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/aitherium-infra/mcp-bind", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    name: nameIn.value.trim(),
                    url: urlIn.value.trim(),
                    sync_to_aitherium_fleet: true,
                  }),
                });
                var fb = bRes && bRes.fleet_bind;
                notify(
                  "Registered Managed MCP '" + nameIn.value.trim() + "'" +
                    (fb && fb.ok ? " and synced to Aitherium Agent Fleet." : " in Workspace s/" + slug + "."),
                  false
                );
              } else {
                await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mcp-servers", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    name: nameIn.value.trim(),
                    url: urlIn.value.trim(),
                    transport: trSel.value,
                    auth_type: authSel.value,
                    allowed_agents: chosen,
                    tool_allowlist: toolsIn.value.trim() || "*",
                  }),
                });
                notify("Registered secure MCP server '" + nameIn.value.trim() + "'.", false);
              }
              await load();
            } catch (err) {
              notify(err.message || "Could not register MCP server", true);
            }
          },
        }),
      ]));
      cols.appendChild(addCard);

      // Scoped MCP Tokens & Client Config
      var tokCard = el("div", { className: "wsh-card" });
      tokCard.appendChild(el("h4", { text: "Scoped MCP Tokens & Client Config" }));
      tokCard.appendChild(el("p", {
        className: "fine",
        text: "Mint scoped Bearer tokens (oaw_pat_...) for Claude Code, Cursor, Codex, or awdk — revoke individually anytime.",
      }));
      var tokName = el("input", { type: "text", className: "wsh-input", placeholder: "Token label (e.g. cursor-" + slug + ")" });
      var tokScope = el("select", { className: "wsh-select", style: "max-width:150px" }, [
        el("option", { value: "read,write", text: "read, write" }),
        el("option", { value: "read", text: "read only" }),
      ]);
      tokCard.appendChild(el("div", { className: "wsh-row" }, [
        tokName,
        tokScope,
        el("button", {
          type: "button",
          className: "wsh-btn",
          text: "Mint Token",
          onClick: function () { mintToken(tokName.value.trim(), tokScope.value.split(",")); },
        }),
      ]));
      if (st.newTokenValue) {
        tokCard.appendChild(el("div", { className: "wsh-code", text: st.newTokenValue }));
        tokCard.appendChild(el("div", { className: "wsh-row" }, [
          el("button", { type: "button", className: "wsh-btn-sec", text: "Copy Token", onClick: function () { copyText(st.newTokenValue, notify); } }),
        ]));
      }
      if (tokens.length) {
        tokens.slice(0, 6).forEach(function (t) {
          tokCard.appendChild(el("div", { className: "wsh-row", style: "justify-content:space-between;padding:6px 8px;border-radius:8px;background:var(--sheet);border:1px solid var(--line)" }, [
            el("div", null, [
              el("strong", { style: "font-size:12.5px", text: t.name || t.id }),
              el("div", { className: "fine", text: "scopes: " + (t.scopes || "read,write") }),
            ]),
            el("button", { type: "button", className: "wsh-btn-danger", text: "Revoke", onClick: function () { revokeToken(t.id); } }),
          ]));
        });
      }
      var mcpSnippet = JSON.stringify({
        mcpServers: {
          openaw: {
            url: "https://www.openaw.org/mcp",
            headers: { Authorization: "Bearer ${OPENAW_TOKEN}" },
          },
          aitherium: {
            url: "https://mcp.aitherium.com/mcp",
            headers: { Authorization: "Bearer ${AITHER_API_KEY}" },
          },
        },
      }, null, 2);
      tokCard.appendChild(el("div", { className: "wsh-code", text: mcpSnippet }));
      tokCard.appendChild(el("div", { className: "wsh-row" }, [
        el("button", { type: "button", className: "wsh-btn-sec", text: "Copy MCP Config JSON", onClick: function () { copyText(mcpSnippet, notify); } }),
      ]));
      cols.appendChild(tokCard);

      root.appendChild(cols);
    }

    function renderSubtabInfra(root) {
      var inf = st.infra || {};
      var targets = Array.isArray(inf.deploy_targets) ? inf.deploy_targets : [];
      var activeDeploys = Array.isArray(inf.active_deployments) ? inf.active_deployments : [];
      var fleetAgents = Array.isArray(inf.fleet_agents) ? inf.fleet_agents : [];
      var managedMcps = Array.isArray(inf.managed_mcps) ? inf.managed_mcps : [];
      var wsLinks = Array.isArray(inf.workspace_links) ? inf.workspace_links : [];
      var scaling = inf.gpu_scaling && inf.gpu_scaling.gpu ? inf.gpu_scaling.gpu : null;
      var apps = inf.apps || {
        agent_fleet: "https://aitherium.com/os/?app=agent-fleet",
        cloud_console: "https://aitherium.com/os/?app=cloud",
        mcp_portal: "https://aitherium.com/os/?app=mcp-portal",
        compute_mesh: "https://aitherium.com/os/?app=compute",
      };

      // Status & App Deep-Link Bar
      var topCard = el("div", { className: "wsh-card wsh-sec" });
      topCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Aitherium Cloud Infrastructure · Flowing into s/" + slug }),
        el("span", {
          className: inf.upstream_live ? "wsh-badge wsh-badge-ok" : "wsh-badge",
          text: inf.upstream_live ? "Aitherium Infra Live" : "Ready (Sync Aionyn SSO)",
        }),
      ]));
      topCard.appendChild(el("p", {
        className: "fine",
        text: scaling
          ? ("Live GPU Mesh: " + (scaling.active_nodes || 0) + "/" + (scaling.total_nodes || 0) + " local nodes · " + (scaling.cloud_nodes || 0) + " cloud GPUs · " + (scaling.total_vram_gb || 0) + " GB VRAM · " + fleetAgents.length + " Agent Fleet daemons online.")
          : "Deploy cloud GPUs (Vast.ai, RunPod, Lambda), cloud services (AWS EC2, DigitalOcean, AitherOS Appliance), Managed Agents, and Managed MCP servers riding directly on Aitherium infrastructure.",
      }));
      topCard.appendChild(el("div", { className: "wsh-row", style: "flex-wrap:wrap" }, [
        el("a", { className: "wsh-btn-sec", href: apps.agent_fleet, target: "_blank", rel: "noopener noreferrer", text: "Open Agent Fleet App ↗" }),
        el("a", { className: "wsh-btn-sec", href: apps.cloud_console, target: "_blank", rel: "noopener noreferrer", text: "AitherCloud Console ↗" }),
        el("a", { className: "wsh-btn-sec", href: apps.mcp_portal, target: "_blank", rel: "noopener noreferrer", text: "MCP Portal ↗" }),
        el("a", { className: "wsh-btn-sec", href: apps.compute_mesh, target: "_blank", rel: "noopener noreferrer", text: "Compute & GPU Mesh ↗" }),
        !inf.aitherium_connected
          ? el("a", {
              className: "wsh-btn",
              href: "/auth/aitherium/start?next=" + encodeURIComponent(window.location.pathname + window.location.hash),
              text: "Link Aionyn SSO for 1-Click Cloud Deploys",
            })
          : el("button", {
              type: "button",
              className: "wsh-btn-sec",
              text: "↻ Refresh Live Telemetry",
              onClick: function () { loadInfra(false); },
            }),
      ]));
      root.appendChild(topCard);

      // 1. Deploy Cloud GPUs & Cloud Services Panel
      var depCard = el("div", { className: "wsh-card wsh-sec" });
      depCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Deploy Cloud GPU or Cloud Service (Aitherium Deploy Plane)" }),
        el("span", { className: "wsh-badge", text: targets.length + " live targets" }),
      ]));
      var tgtSel = el("select", {
        className: "wsh-select",
        onChange: function (e) { st.infraTarget = e.target.value; st.infraQuote = null; render(); },
      }, targets.map(function (t) {
        return el("option", {
          value: t.id,
          selected: t.id === st.infraTarget,
          text: t.title + " (" + t.kind + " · " + (t.lanes || []).join("/") + ")",
        });
      }));
      var laneSel = el("select", {
        className: "wsh-select",
        onChange: function (e) { st.infraLane = e.target.value; },
      }, [
        el("option", { value: "managed_cloud", selected: st.infraLane !== "byo", text: "Managed Cloud (Aitherium-hosted)" }),
        el("option", { value: "byo", selected: st.infraLane === "byo", text: "BYO Cloud Account (Your Vast/RunPod/Anthropic key)" }),
      ]);
      var gpuIn = el("input", {
        type: "text",
        className: "wsh-input",
        value: st.infraGpu || "RTX 4090",
        placeholder: "GPU / size (e.g. RTX 4090, A100, H100, t3.large)",
        onInput: function (e) { st.infraGpu = e.target.value; },
      });
      var mdlIn = el("input", {
        type: "text",
        className: "wsh-input",
        value: st.infraModel || "aitherzeal-35b",
        placeholder: "Workload / model (e.g. aitherzeal-35b, mcp-gateway)",
        onInput: function (e) { st.infraModel = e.target.value; },
      });
      depCard.appendChild(el("div", { className: "wsh-grid-2", style: "margin-bottom:8px" }, [tgtSel, laneSel]));
      depCard.appendChild(el("div", { className: "wsh-grid-2", style: "margin-bottom:10px" }, [gpuIn, mdlIn]));

      async function runDeploy(dryRun) {
        st.infraBusy = true;
        render();
        try {
          var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/aitherium-infra/deploy", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              target: st.infraTarget || "vast",
              lane: st.infraLane || "managed_cloud",
              gpu_type: st.infraGpu || "RTX 4090",
              model: st.infraModel || "aitherzeal-35b",
              dry_run: dryRun,
            }),
          });
          if (dryRun) {
            st.infraQuote = res.result || res;
            notify("Live quote fetched from Aitherium Deploy Plane for " + (st.infraTarget || "vast") + ".", false);
          } else {
            notify("Provisioning " + (st.infraTarget || "vast") + " (" + (st.infraLane || "managed_cloud") + ") on Aitherium Cloud for s/" + slug + ".", false);
            await loadInfra(true);
          }
        } catch (err) {
          notify(err.message || "Deploy Plane request failed.", true);
        } finally {
          st.infraBusy = false;
          render();
        }
      }

      depCard.appendChild(el("div", { className: "wsh-row" }, [
        el("button", {
          type: "button",
          className: "wsh-btn-sec",
          disabled: st.infraBusy,
          text: st.infraBusy ? "Working…" : "Get Live Quote",
          onClick: function () { runDeploy(true); },
        }),
        el("button", {
          type: "button",
          className: "wsh-btn",
          disabled: st.infraBusy,
          text: st.infraBusy ? "Provisioning…" : "Deploy to Workspace s/" + slug,
          onClick: function () { runDeploy(false); },
        }),
      ]));
      if (st.infraQuote) {
        depCard.appendChild(el("div", { className: "wsh-code", style: "margin-top:8px", text: JSON.stringify(st.infraQuote, null, 2).slice(0, 800) }));
      }
      if (activeDeploys.length || wsLinks.length) {
        depCard.appendChild(el("div", { style: "margin-top:12px" }, [
          el("strong", { style: "font-size:12.5px", text: "Linked Cloud Deployments & Infra (" + (activeDeploys.length + wsLinks.length) + ")" }),
          el("div", { className: "wsh-list", style: "margin-top:6px" },
            activeDeploys.slice(0, 6).map(function (d) {
              return el("li", { text: "[LIVE] " + (d.target || d.provider || "cloud") + " · " + (d.name || d.id || "") + " (" + (d.status || "running") + ")" });
            }).concat(wsLinks.slice(0, 8).map(function (l) {
              return el("li", { text: "[" + l.kind + "] " + l.title + " · " + l.status });
            }))
          ),
        ]));
      }
      root.appendChild(depCard);

      // 2. Live Aitherium Agent Fleet Integration
      var flCard = el("div", { className: "wsh-card wsh-sec" });
      flCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Live Aitherium Agent Fleet (" + fleetAgents.length + " agents)" }),
        el("a", { className: "wsh-btn-sec", href: apps.agent_fleet, target: "_blank", rel: "noopener noreferrer", text: "Full Agent Fleet App ↗" }),
      ]));
      if (!fleetAgents.length) {
        flCard.appendChild(el("p", { className: "fine", text: "Link Aionyn SSO above to inspect and activate your live Aitherium Agent Fleet directly into s/" + slug + "." }));
      } else {
        flCard.appendChild(el("div", { className: "wsh-grid-2" }, fleetAgents.slice(0, 12).map(function (ag) {
          var agId = String(ag.id || ag.name || "agent").toLowerCase();
          return el("div", { className: "wsh-card", style: "padding:10px 12px" }, [
            el("div", { className: "wsh-card-head" }, [
              el("strong", { text: ag.name || agId }),
              el("span", { className: ag.status === "online" ? "wsh-badge wsh-badge-ok" : "wsh-badge", text: ag.status || "ready" }),
            ]),
            el("p", { className: "fine", style: "margin:4px 0 8px", text: (ag.role || "Fleet specialist") + (ag.current_task ? " · " + ag.current_task : "") }),
            el("div", { className: "wsh-row" }, [
              el("button", {
                type: "button",
                className: "wsh-btn-sec",
                text: "Activate in s/" + slug,
                onClick: async function () {
                  try {
                    await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/aitherium-infra/fleet-sync", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ action: "activate", agent_id: agId, display_name: ag.name || agId, role: ag.role || "Aitherium Fleet Agent" }),
                    });
                    notify("Activated Fleet agent " + (ag.name || agId) + " as Managed Cloud agent in s/" + slug + ".", false);
                    await load();
                  } catch (err) {
                    notify(err.message || "Could not activate fleet agent.", true);
                  }
                },
              }),
            ]),
          ]);
        })));
      }
      root.appendChild(flCard);

      // 3. Managed MCP Servers on Aitherium Agent Binding Plane
      var mcpCard = el("div", { className: "wsh-card" });
      mcpCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Aitherium Managed MCP Bindings (" + managedMcps.length + ")" }),
        el("button", { type: "button", className: "wsh-btn-sec", text: "+ Bind Managed MCP", onClick: function () { st.subtab = "mcp"; render(); } }),
      ]));
      mcpCard.appendChild(el("p", {
        className: "fine",
        text: managedMcps.length
          ? managedMcps.map(function (m) { return (m.name || m.id) + " (" + (m.url || "bound") + ")"; }).join(" · ")
          : "No external MCP servers bound on Aitherium Fleet yet — register one in Tab 4 with 'Also bind to Aitherium Managed Agent Fleet' checked.",
      }));
      root.appendChild(mcpCard);

      // Edge Workers (Cloudflare Workers for Platforms — openaw-apps Dispatch Namespace)
      var wfpCard = el("div", { className: "wsh-card", style: "margin-top:12px" });
      wfpCard.appendChild(el("div", { className: "wsh-card-head" }, [
        el("h4", { text: "Edge Workers (Workers for Platforms · openaw-apps)" }),
        el("span", { className: "wsh-badge wsh-badge-ok", text: "Isolated V8 · 50ms CPU cap" }),
      ]));
      wfpCard.appendChild(el("p", {
        className: "fine",
        text: "Deploy isolated Cloudflare Workers (apps, MCP endpoints, or microsites) scoped to s/" + slug + " and live immediately at /wfp/<script>/ with zero session cookie exposure.",
      }));
      var wfpNameIn = el("input", { className: "wsh-input", type: "text", placeholder: "worker-name (e.g. hello-mcp)" });
      var wfpKindSel = el("select", { className: "wsh-select", style: "max-width:140px" }, [
        el("option", { value: "app", text: "App" }),
        el("option", { value: "mcp", text: "MCP Server" }),
        el("option", { value: "microsite", text: "Microsite" }),
        el("option", { value: "api", text: "API" }),
      ]);
      var wfpCodeIn = el("textarea", {
        className: "wsh-input",
        rows: "4",
        style: "font-family:var(--mono,monospace);font-size:12px",
        value: 'export default {\n  fetch(req) {\n    return Response.json({ ok: true, workspace: "' + slug + '", path: new URL(req.url).pathname });\n  }\n};',
      });
      var wfpListBox = el("div", { style: "display:grid;gap:6px;margin-top:8px" });
      var loadWfpWorkers = async function () {
        try {
          var wRes = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/workers");
          var list = (wRes && wRes.workers) || [];
          wfpListBox.innerHTML = "";
          if (!list.length) {
            wfpListBox.appendChild(el("div", { className: "fine", text: "No Edge Workers deployed in s/" + slug + " yet." }));
            return;
          }
          list.forEach(function (w) {
            wfpListBox.appendChild(el("div", { className: "wsh-row", style: "justify-content:space-between;padding:6px 8px;border:1px solid var(--line);border-radius:8px" }, [
              el("div", null, [
                el("strong", { style: "font-size:12.5px", text: w.title || w.name }),
                el("div", { className: "fine", text: w.script_name + " · " + (w.kind || "app") }),
              ]),
              el("div", { className: "wsh-row" }, [
                el("a", { className: "wsh-btn-sec", href: w.url, target: "_blank", rel: "noopener noreferrer", text: "Open ↗" }),
                el("button", {
                  type: "button",
                  className: "wsh-btn-danger",
                  text: "Delete",
                  onClick: async function () {
                    try {
                      await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/workers/" + encodeURIComponent(w.script_name), { method: "DELETE" });
                      notify("Deleted Edge Worker " + w.script_name, false);
                      loadWfpWorkers();
                    } catch (err) {
                      notify(err.message || "Delete failed", true);
                    }
                  },
                }),
              ]),
            ]));
          });
        } catch (_) {}
      };
      wfpCard.appendChild(el("div", { className: "wsh-row", style: "margin-top:6px" }, [wfpNameIn, wfpKindSel]));
      wfpCard.appendChild(wfpCodeIn);
      wfpCard.appendChild(el("div", { className: "wsh-row", style: "margin-top:6px" }, [
        el("button", {
          type: "button",
          className: "wsh-btn",
          text: "Deploy Edge Worker",
          onClick: async function () {
            if (!wfpNameIn.value.trim()) return notify("Enter a worker name first.", true);
            try {
              var dep = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/workers", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name: wfpNameIn.value.trim(), kind: wfpKindSel.value, script: wfpCodeIn.value }),
              });
              notify("Deployed " + dep.worker.script_name + " live at " + dep.worker.url, false);
              wfpNameIn.value = "";
              loadWfpWorkers();
            } catch (err) {
              notify(err.message || "Worker deploy failed", true);
            }
          },
        }),
      ]));
      wfpCard.appendChild(wfpListBox);
      root.appendChild(wfpCard);
      loadWfpWorkers();
    }

    function render() {
      container.innerHTML = "";
      var root = el("div", { className: "wsh" });
      var wsName = (st.data && st.data.workspace && st.data.workspace.name) || opts.projectName || slug;

      root.appendChild(
        el("div", { className: "wsh-hero" }, [
          el("div", null, [
            el("h3", { className: "wsh-title", text: "Agents, App Permissions & Secure MCP · " + wsName }),
            el("p", {
              className: "wsh-sub",
              text: "Activate agents in s/" + slug + ", give installed Workspace apps and exact files to specific agents, run Managed Cloud or Free Local agents, and connect secure MCP servers & tools.",
            }),
          ]),
          el("div", { className: "wsh-row" }, [
            el("button", {
              type: "button",
              className: "wsh-btn-sec",
              text: "← Apps & Store",
              onClick: function () { if (opts.onOpenApps) opts.onOpenApps(); },
            }),
          ]),
        ])
      );

      var tabs = [
        { id: "room", label: "✦ Agent Room & Threads" },
        { id: "agents", label: "Workspace Agents" },
        { id: "access", label: "App Permissions" },
        { id: "managed", label: "Fleet" },
        { id: "mcp", label: "MCP & Tools" },
        { id: "infra", label: "Cloud Infra" },
      ];
      root.appendChild(
        el("div", { className: "wsh-pillbar" }, tabs.map(function (t) {
          return el("button", {
            type: "button",
            className: "wsh-pill" + (st.subtab === t.id ? " on" : ""),
            text: t.label,
            onClick: function () {
              st.subtab = t.id;
              render();
              if (t.id === "access" && st.selectedInstallId) loadActivity(st.selectedInstallId);
            },
          });
        }))
      );

      var n = renderNotice(st, function () { notify("", false); });
      if (n) root.appendChild(n);

      if (st.loading && !st.data) {
        root.appendChild(el("div", { className: "wsh-empty", text: "Loading Workspace Agents & MCP Control Plane…" }));
        container.appendChild(root);
        return;
      }

      if (st.data && !st.data.signed_in) {
        root.appendChild(
          el("div", { className: "wsh-card wsh-sec" }, [
            el("h4", { text: "Sign in to Manage Agents & MCP in s/" + slug }),
            el("p", { className: "fine", text: "Sign in with your openAW / Aionyn account to activate agents, grant installed apps & files, and connect secure MCP servers." }),
            el("div", { className: "wsh-row" }, [
              el("button", {
                type: "button",
                className: "wsh-btn",
                text: "Sign In",
                onClick: function () {
                  if (typeof opts.onSignIn === "function") opts.onSignIn();
                  else window.location.href = "/auth/aitherium/start?next=" + encodeURIComponent(window.location.pathname + window.location.hash);
                },
              }),
            ]),
          ])
        );
      }

      if (st.subtab === "room") {
        var roomHost = el("div", { className: "wsh-sec" });
        root.appendChild(roomHost);
        if (typeof opts.onMountAgentRoom === "function") opts.onMountAgentRoom(roomHost);
      }
      else if (st.subtab === "agents") renderSubtabAgents(root);
      else if (st.subtab === "access") renderSubtabAccess(root);
      else if (st.subtab === "managed") renderSubtabManaged(root);
      else if (st.subtab === "infra") renderSubtabInfra(root);
      else renderSubtabMcp(root);

      container.appendChild(root);
    }

    load();
  }

  window.OpenAWWorkspaceHub = {
    mountAppsStore: mountAppsStore,
    mountAgentsMcp: mountAgentsMcp,
  };
})();
