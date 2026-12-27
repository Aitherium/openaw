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
      ".wsh-badge-ok{color:#34D399;border-color:rgba(52,211,153,.35);background:rgba(52,211,153,.10)}",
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
      ".wsh-notice{padding:10px 13px;border-radius:10px;margin-bottom:14px;font-size:12.5px;background:var(--sheet);border:1px solid var(--accent);color:var(--ink);display:flex;justify-content:space-between;align-items:center;gap:10px}",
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
      ".wsh-step{padding:10px 12px;border-radius:10px;background:var(--sheet);border:1px solid var(--line);font-size:12px;cursor:pointer;text-align:left}",
      ".wsh-step:hover{border-color:var(--accent)}",
      ".wsh-step b{display:block;color:var(--ink);font-size:12.5px;margin-bottom:2px}",
      ".wsh-step span{color:var(--muted);font-size:11.5px}",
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
        if ((app.price_cents || 0) <= 0) {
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
          await load();
        } else {
          var res = await apiJson("/api/store/checkout", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              app_slug: app.slug,
              workspace_id: wsId,
              grants: {
                data_scopes: ["workspace_notes"],
                agents: app.recommended_agents || ["aither"],
              },
            }),
          });
          if (res.checkout_url) {
            window.location.href = res.checkout_url;
          } else {
            notify("Checkout initialized — refresh after completing payment.", false);
            await load();
          }
        }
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
        await load();
      } catch (err) {
        notify(err.message || "Could not remove app", true);
      }
    }

    function render() {
      container.innerHTML = "";
      var root = el("div", { className: "wsh" });
      var wsName = (st.data && st.data.workspace && st.data.workspace.name) || opts.projectName || slug;

      root.appendChild(
        el("div", { className: "wsh-hero" }, [
          el("div", null, [
            el("h3", { className: "wsh-title", text: "Workspace Apps & Store · " + wsName }),
            el("p", {
              className: "wsh-sub",
              text: "Every app shows its real price and one 'Get this app' button. Apps install straight into s/" + slug + " — no license keys to paste — and you choose which agents and files each app can touch.",
            }),
          ]),
          el("div", { className: "wsh-row" }, [
            el("button", {
              type: "button",
              className: "wsh-btn",
              text: "Agents & MCP →",
              onClick: function () {
                if (typeof opts.onOpenAgents === "function") opts.onOpenAgents("access");
              },
            }),
            el("a", { className: "wsh-btn-sec", href: "/store#sell", text: "Sell an App (80/20)" }),
            el("a", { className: "wsh-btn-sec", href: "/store", text: "Full Store ↗" }),
          ]),
        ])
      );

      // 4-step Workspace Lifecycle bar
      root.appendChild(
        el("div", { className: "wsh-steps" }, [
          el("button", { type: "button", className: "wsh-step", onClick: function () { /* already here */ } }, [
            el("b", { text: "1. Install Apps" }),
            el("span", { text: "Pick priced apps below into s/" + slug }),
          ]),
          el("button", {
            type: "button",
            className: "wsh-step",
            onClick: function () { if (opts.onOpenAgents) opts.onOpenAgents("agents"); },
          }, [
            el("b", { text: "2. Activate Agents" }),
            el("span", { text: "Turn on Aither, Lyra, Demiurge, Atlas" }),
          ]),
          el("button", {
            type: "button",
            className: "wsh-step",
            onClick: function () { if (opts.onOpenAgents) opts.onOpenAgents("access"); },
          }, [
            el("b", { text: "3. Give Apps to Agents" }),
            el("span", { text: "Set per-file & per-agent access + audit log" }),
          ]),
          el("button", {
            type: "button",
            className: "wsh-step",
            onClick: function () { if (opts.onOpenAgents) opts.onOpenAgents("mcp"); },
          }, [
            el("b", { text: "4. Secure MCP & Tools" }),
            el("span", { text: "Connect HTTPS MCP servers & scoped tokens" }),
          ]),
        ])
      );

      var n = renderNotice(st, function () { notify("", false); });
      if (n) root.appendChild(n);

      if (st.loading && !st.data) {
        root.appendChild(el("div", { className: "wsh-empty", text: "Loading Workspace Apps & Store…" }));
        container.appendChild(root);
        return;
      }

      var installed = (st.data && st.data.installed_apps) || [];
      var storeApps = (st.data && st.data.store_apps) || [];

      // Installed in THIS Workspace
      var secInst = el("section", { className: "wsh-sec" });
      secInst.appendChild(
        el("div", { className: "wsh-sec-head" }, [
          el("h4", { className: "wsh-sec-title", text: "Installed in s/" + slug + " (" + installed.length + ")" }),
        ])
      );
      if (!installed.length) {
        secInst.appendChild(
          el("div", {
            className: "wsh-empty",
            text: st.data && !st.data.signed_in
              ? "Sign in to install apps directly into this Workspace and grant them to your agents."
              : "No apps installed in s/" + slug + " yet — click 'Get this app' on any card below to install it straight into this Workspace.",
          })
        );
      } else {
        var instGrid = el("div", { className: "wsh-grid" });
        installed.forEach(function (ins) {
          var agentNames = ins.granted_agents && ins.granted_agents.length ? ins.granted_agents.join(", ") : "no agents yet";
          var scopeCount = (ins.granted_scopes || []).length;
          instGrid.appendChild(
            el("div", { className: "wsh-card" }, [
              el("div", { className: "wsh-card-head" }, [
                el("div", { className: "wsh-row" }, [
                  el("span", { className: "wsh-icon", text: ins.icon || "AP" }),
                  el("div", null, [
                    el("h4", { text: ins.name }),
                    el("div", { className: "fine", text: ins.category + " · v" + (ins.version || "1.0.0") }),
                  ]),
                ]),
                el("span", {
                  className: "wsh-badge " + (ins.status === "installed" ? "wsh-badge-ok" : "wsh-badge-warn"),
                  text: ins.status,
                }),
              ]),
              el("div", { className: "fine", text: ins.tagline }),
              el("div", {
                className: "fine",
                text: "Agents: " + agentNames + " · " + scopeCount + " data scope(s)",
              }),
              el("div", { className: "wsh-row", style: "margin-top:auto" }, [
                el("a", { className: "wsh-btn", href: ins.launch_url || "/store#mine", text: "Open App" }),
                el("button", {
                  type: "button",
                  className: "wsh-btn-sec",
                  text: "Give to Agents",
                  onClick: function () {
                    if (opts.onOpenAgents) opts.onOpenAgents("access", ins.install_id);
                  },
                }),
                el("button", {
                  type: "button",
                  className: "wsh-btn-danger",
                  text: "Remove",
                  onClick: function () { removeInstall(ins); },
                }),
              ]),
            ])
          );
        });
        secInst.appendChild(instGrid);
      }
      root.appendChild(secInst);

      // Curated Priced Store
      var cats = ["All"];
      storeApps.forEach(function (a) {
        if (a.category && cats.indexOf(a.category) === -1) cats.push(a.category);
      });
      var secStore = el("section", { className: "wsh-sec" });
      secStore.appendChild(
        el("div", { className: "wsh-sec-head" }, [
          el("h4", { className: "wsh-sec-title", text: "App Store · Curated for Workspaces (" + storeApps.length + ")" }),
          el("div", { className: "wsh-row" }, cats.map(function (c) {
            return el("button", {
              type: "button",
              className: "wsh-pill" + (st.category === c ? " on" : ""),
              text: c,
              onClick: function () { st.category = c; render(); },
            });
          })),
        ])
      );
      var filtered = st.category === "All"
        ? storeApps
        : storeApps.filter(function (a) { return a.category === st.category; });

      var storeGrid = el("div", { className: "wsh-grid" });
      filtered.forEach(function (app) {
        var bullets = (app.does || []).slice(0, 3).map(function (d) { return el("li", { text: d }); });
        var ctaBtn = app.installed
          ? el("a", { className: "wsh-btn-sec", href: app.launch_url || "/store#mine", text: "Installed · Open →" })
          : el("button", {
              type: "button",
              className: "wsh-btn",
              disabled: st.busySlug === app.slug,
              text: st.busySlug === app.slug ? "Installing…" : "Get this app · " + app.price_label,
              onClick: function () { getApp(app); },
            });
        storeGrid.appendChild(
          el("div", { className: "wsh-card" }, [
            el("div", { className: "wsh-card-head" }, [
              el("div", { className: "wsh-row" }, [
                el("span", { className: "wsh-icon", text: app.icon || "AP" }),
                el("div", null, [
                  el("h4", { text: app.name }),
                  el("div", { className: "fine", text: app.category + (app.third_party ? " · Partner App" : "") }),
                ]),
              ]),
              el("span", { className: "wsh-price", text: app.price_label }),
            ]),
            el("div", { className: "fine", text: app.tagline }),
            bullets.length ? el("ul", { className: "wsh-list" }, bullets) : null,
            el("div", { className: "wsh-row", style: "margin-top:auto" }, [ctaBtn]),
          ])
        );
      });
      secStore.appendChild(storeGrid);
      root.appendChild(secStore);

      // Optional legacy ecosystem downloads tucked cleanly below
      if (opts.legacyHtml) {
        var det = el("details", { className: "hub-details" });
        det.appendChild(el("summary", { text: "Ecosystem Services, CLI Tools & Downloads (Legacy Directory) ▾" }));
        var inner = el("div", { style: "margin-top:12px" });
        inner.innerHTML = opts.legacyHtml;
        det.appendChild(inner);
        root.appendChild(det);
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
        var modeLabel = a.mode === "managed_cloud" ? "Managed Cloud" : "Sovereign Local ($0)";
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
        el("h4", { text: "Sovereign Local & Home-Lab Agents ($0/mo)" }),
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
      addCard.appendChild(el("div", { className: "wsh-row" }, [nameIn]));
      addCard.appendChild(el("div", { className: "wsh-row" }, [urlIn]));
      addCard.appendChild(el("div", { className: "wsh-row" }, [trSel, authSel]));
      addCard.appendChild(el("div", { className: "wsh-row" }, [toolsIn]));
      addCard.appendChild(agWrap);
      addCard.appendChild(el("div", { className: "wsh-row" }, [
        el("button", {
          type: "button",
          className: "wsh-btn",
          text: "Register Secure MCP Server",
          onClick: async function () {
            var chosen = Object.keys(allowedChecks).filter(function (id) { return allowedChecks[id].checked; });
            try {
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
              text: "Activate agents in s/" + slug + ", give installed Workspace apps and exact files to specific agents, run Managed Cloud or $0 Local agents, and connect secure MCP servers & tools.",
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
        { id: "agents", label: "1. Workspace Agents" },
        { id: "access", label: "2. Give Apps & Files" },
        { id: "managed", label: "3. Managed & Local Fleet" },
        { id: "mcp", label: "4. Secure MCP & Tools" },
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

      if (st.subtab === "agents") renderSubtabAgents(root);
      else if (st.subtab === "access") renderSubtabAccess(root);
      else if (st.subtab === "managed") renderSubtabManaged(root);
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
