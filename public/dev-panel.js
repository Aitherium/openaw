/* openAW Native Dev & Repos Console (GitHub Import/Create, Aionyn Invite Links,
 * tunnel.aitherium.com Dev Workspaces & PR Preview Containers via awrun/AitherComet/AitherFlow).
 * Exposes window.OpenAWDevPanel (strict-CSP safe — zero inline event handlers).
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-dev-panel-styles";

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
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".oaw-dev{padding:18px 20px;color:#F2F5FA;font-family:Inter,system-ui,sans-serif}",
      ".oaw-dev-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:16px}",
      ".oaw-dev-title{margin:0;font-size:18px;font-weight:800;letter-spacing:-0.02em}",
      ".oaw-dev-sub{margin:4px 0 0;color:#98A3B8;font-size:13px}",
      ".oaw-dev-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:16px}",
      "@media(max-width:860px){.oaw-dev-grid{grid-template-columns:1fr}}",
      ".oaw-dev-card{background:#0C0E13;border:1px solid rgba(255,255,255,0.09);border-radius:12px;padding:16px}",
      ".oaw-dev-card h4{margin:0 0 8px;font-size:14.5px;font-weight:700;display:flex;align-items:center;gap:8px}",
      ".oaw-dev-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}",
      ".oaw-dev-input,.oaw-dev-select{background:#07080B;color:#F2F5FA;border:1px solid rgba(255,255,255,0.16);border-radius:8px;padding:8px 10px;font-size:13px;min-width:140px;flex:1}",
      ".oaw-dev-btn{background:#F97316;color:#07080B;border:1px solid #F97316;border-radius:8px;padding:8px 13px;font-size:12.5px;font-weight:700;cursor:pointer}",
      ".oaw-dev-btn-sec{background:#131823;color:#F2F5FA;border:1px solid rgba(255,255,255,0.22);border-radius:8px;padding:7px 11px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}",
      ".oaw-dev-btn-danger{background:rgba(239,68,68,0.14);color:#FCA5A5;border:1px solid rgba(239,68,68,0.35);border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer}",
      ".oaw-dev-list{display:flex;flex-direction:column;gap:8px;margin-top:10px}",
      ".oaw-dev-item{background:#07080B;border:1px solid rgba(255,255,255,0.08);border-radius:9px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}",
      ".oaw-dev-mono{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:12px;color:#38BDF8}",
      ".oaw-dev-pill{display:inline-block;padding:2px 8px;border-radius:999px;font-family:'JetBrains Mono',monospace;font-size:11px;background:rgba(56,189,248,0.12);color:#38BDF8;border:1px solid rgba(56,189,248,0.32)}",
      ".oaw-dev-pill-ok{background:rgba(52,211,153,0.12);color:#34D399;border-color:rgba(52,211,153,0.35)}",
      ".oaw-dev-msg{margin-top:10px;padding:9px 12px;border-radius:8px;font-size:12.5px;background:rgba(56,189,248,0.10);border:1px solid rgba(56,189,248,0.35);color:#E0F2FE}",
      ".oaw-dev-msg-err{background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.42);color:#FDE68A}",
      ".oaw-dev-code{margin:8px 0 0;padding:10px;background:#050608;border:1px solid rgba(255,255,255,0.08);border-radius:8px;font-family:'JetBrains Mono',monospace;font-size:11.5px;color:#CBD5E1;overflow-x:auto;white-space:pre}",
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

  function mount(container, slug) {
    if (!container || !slug) return;
    ensureStyles();
    var state = { loading: true, data: null, notice: "", noticeErr: false, lastInviteUrl: "" };

    function setNotice(text, isErr) {
      state.notice = text || "";
      state.noticeErr = Boolean(isErr);
      render();
    }

    async function load() {
      state.loading = true;
      render();
      try {
        state.data = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/overview");
        state.loading = false;
      } catch (err) {
        state.loading = false;
        state.notice = err.message || "Sign in to manage Space repositories and dev workspaces.";
        state.noticeErr = true;
      }
      render();
    }

    function render() {
      container.innerHTML = "";
      var root = el("div", { className: "oaw-dev" });
      root.appendChild(el("div", { className: "oaw-dev-head" }, [
        el("div", null, [
          el("h3", { className: "oaw-dev-title", text: "Dev Workspaces, GitHub Repos & PR Previews" }),
          el("p", { className: "oaw-dev-sub", text: "Invite collaborators via Aionyn, import or create GitHub repos, and launch PR preview containers on tunnel.aitherium.com + awrun / AitherComet / AitherFlow." }),
        ]),
        el("button", { type: "button", className: "oaw-dev-btn-sec", text: "↻ Refresh", onClick: load }),
      ]));

      if (state.notice) {
        root.appendChild(el("div", {
          className: "oaw-dev-msg" + (state.noticeErr ? " oaw-dev-msg-err" : ""),
          text: state.notice,
        }));
      }

      if (state.loading) {
        root.appendChild(el("p", { className: "oaw-dev-sub", text: "Loading Space Dev & Repos…" }));
        container.appendChild(root);
        return;
      }
      if (!state.data) {
        container.appendChild(root);
        return;
      }

      var data = state.data;
      var grid = el("div", { className: "oaw-dev-grid" });

      // 1. Aionyn 1-Click Collaborator Invite Card
      var roleSel = el("select", { className: "oaw-dev-select" }, [
        el("option", { value: "contributor", text: "Contributor (can open workspaces & PR previews)" }),
        el("option", { value: "member", text: "Member (read + chat)" }),
        el("option", { value: "lead", text: "Lead (can import/create repos & manage Space)" }),
      ]);
      var inviteCard = el("div", { className: "oaw-dev-card" }, [
        el("h4", { text: "1. Invite Collaborator via Aionyn" }),
        el("p", { className: "oaw-dev-sub", text: "Generates a clean /invite/<token> link that walks new users smoothly through Aionyn account creation and drops them directly into this Space." }),
        el("div", { className: "oaw-dev-row" }, [
          roleSel,
          el("button", {
            type: "button",
            className: "oaw-dev-btn",
            text: "Mint Aionyn Invite Link",
            onClick: async function () {
              try {
                var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/invites", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ role: roleSel.value, max_uses: 5, expires_in_days: 14 }),
                });
                state.lastInviteUrl = out.invite_url || "";
                if (navigator.clipboard && state.lastInviteUrl) {
                  navigator.clipboard.writeText(state.lastInviteUrl).catch(function () {});
                }
                setNotice("Invite link minted (copied to clipboard): " + state.lastInviteUrl, false);
              } catch (e) { setNotice(e.message, true); }
            },
          }),
        ]),
      ]);
      if (state.lastInviteUrl) {
        inviteCard.appendChild(el("pre", { className: "oaw-dev-code", text: state.lastInviteUrl }));
      }
      grid.appendChild(inviteCard);

      // 2. Import or Create GitHub Repo Card
      var importIn = el("input", { className: "oaw-dev-input", placeholder: "owner/repo or https://github.com/owner/repo" });
      var importLane = el("select", { className: "oaw-dev-select" }, [
        el("option", { value: "awrun", text: "Preview lane: awrun (*.a30.run)" }),
        el("option", { value: "aithercomet", text: "Preview lane: AitherComet" }),
        el("option", { value: "aitherflow", text: "Preview lane: AitherFlow" }),
        el("option", { value: "cloudflare", text: "Preview lane: Cloudflare Workers" }),
      ]);
      var createNameIn = el("input", { className: "oaw-dev-input", placeholder: "new-repo-name" });
      var createOrgIn = el("input", { className: "oaw-dev-input", placeholder: "GitHub org (optional)" });
      var repoCard = el("div", { className: "oaw-dev-card" }, [
        el("h4", { text: "2. GitHub Repositories (Import or Create)" }),
        el("div", { className: "oaw-dev-row" }, [
          importIn,
          importLane,
          el("button", {
            type: "button",
            className: "oaw-dev-btn",
            text: "Import Repo",
            onClick: async function () {
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/import", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ repo: importIn.value, deploy_lane: importLane.value, set_primary: true }),
                });
                setNotice("Imported GitHub repo " + importIn.value + " into Space.", false);
                load();
              } catch (e) { setNotice(e.message, true); }
            },
          }),
        ]),
        el("div", { className: "oaw-dev-row" }, [
          createNameIn,
          createOrgIn,
          el("button", {
            type: "button",
            className: "oaw-dev-btn-sec",
            text: "+ Create New GitHub Repo",
            onClick: async function () {
              try {
                var out = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/github/create-repo", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    name: createNameIn.value,
                    org: createOrgIn.value,
                    private: true,
                    deploy_lane: importLane.value,
                    scaffold_aitherflow: true,
                  }),
                });
                setNotice("Created GitHub repo " + (out.repo && out.repo.repo_full_name) + " & attached to Space.", false);
                load();
              } catch (e) { setNotice(e.message, true); }
            },
          }),
        ]),
        el("div", { className: "oaw-dev-list" }, (data.repos || []).map(function (r) {
          return el("div", { className: "oaw-dev-item" }, [
            el("div", null, [
              el("a", { href: r.html_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-dev-mono", text: r.repo_full_name }),
              el("span", { className: "oaw-dev-pill", text: r.deploy_lane, style: "margin-left:8px" }),
              r.is_primary ? el("span", { className: "oaw-dev-pill oaw-dev-pill-ok", text: "primary", style: "margin-left:6px" }) : null,
            ]),
            el("span", { className: "oaw-dev-sub", text: r.source + " · " + r.default_branch }),
          ]);
        })),
      ]);
      grid.appendChild(repoCard);

      // 3. Scoped Dev Workspaces (tunnel.aitherium.com + awrun)
      var wsBranchIn = el("input", { className: "oaw-dev-input", placeholder: "branch (default: main)", value: "main" });
      var wsLaneSel = el("select", { className: "oaw-dev-select" }, [
        el("option", { value: "tunnel+awrun", text: "tunnel.aitherium.com + awrun" }),
        el("option", { value: "aithercomet", text: "AitherComet Dev Ring" }),
        el("option", { value: "aitherflow", text: "AitherFlow Runner" }),
      ]);
      var wsCard = el("div", { className: "oaw-dev-card" }, [
        el("h4", { text: "3. Dev Workspaces (tunnel.aitherium.com)" }),
        el("div", { className: "oaw-dev-row" }, [
          wsBranchIn,
          wsLaneSel,
          el("button", {
            type: "button",
            className: "oaw-dev-btn",
            text: "Provision Dev Workspace",
            onClick: async function () {
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/workspaces", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ branch: wsBranchIn.value, runtime_lane: wsLaneSel.value }),
                });
                setNotice("Provisioned scoped Dev Workspace.", false);
                load();
              } catch (e) { setNotice(e.message, true); }
            },
          }),
        ]),
        el("div", { className: "oaw-dev-list" }, (data.workspaces || []).map(function (w) {
          return el("div", { className: "oaw-dev-item" }, [
            el("div", null, [
              el("div", { className: "oaw-dev-mono", text: w.workspace_slug + " (" + w.branch + ")" }),
              el("div", { className: "oaw-dev-row" }, [
                el("a", { href: w.tunnel_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-dev-btn-sec", text: "Open Tunnel" }),
                el("a", { href: w.ssh_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-dev-btn-sec", text: "Browser SSH" }),
                el("a", { href: w.preview_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-dev-btn-sec", text: "Preview URL" }),
              ]),
            ]),
            el("button", {
              type: "button",
              className: "oaw-dev-btn-danger",
              text: "Teardown",
              onClick: async function () {
                try {
                  await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/workspaces/" + encodeURIComponent(w.id), { method: "DELETE" });
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }),
          ]);
        })),
      ]);
      grid.appendChild(wsCard);

      // 4. PR Preview Containers (awrun / AitherComet / AitherFlow)
      var prNumIn = el("input", { className: "oaw-dev-input", type: "number", min: "1", placeholder: "PR # (e.g. 42)" });
      var prLaneSel = el("select", { className: "oaw-dev-select" }, [
        el("option", { value: "awrun", text: "awrun (*.a30.run)" }),
        el("option", { value: "aithercomet", text: "AitherComet" }),
        el("option", { value: "aitherflow", text: "AitherFlow" }),
      ]);
      var prCard = el("div", { className: "oaw-dev-card" }, [
        el("h4", { text: "4. PR Preview Containers" }),
        el("div", { className: "oaw-dev-row" }, [
          prNumIn,
          prLaneSel,
          el("button", {
            type: "button",
            className: "oaw-dev-btn",
            text: "Deploy PR Preview",
            onClick: async function () {
              try {
                await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/previews", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ pr_number: Number(prNumIn.value), deploy_lane: prLaneSel.value }),
                });
                setNotice("Queued PR #" + prNumIn.value + " preview container.", false);
                load();
              } catch (e) { setNotice(e.message, true); }
            },
          }),
        ]),
        el("div", { className: "oaw-dev-list" }, (data.previews || []).map(function (p) {
          return el("div", { className: "oaw-dev-item" }, [
            el("div", null, [
              el("div", { className: "oaw-dev-mono", text: "PR #" + p.pr_number + " · " + p.repo_full_name }),
              el("div", { className: "oaw-dev-row" }, [
                el("span", { className: "oaw-dev-pill" + (p.status === "live" ? " oaw-dev-pill-ok" : ""), text: p.status + " · " + p.deploy_lane }),
                el("a", { href: p.preview_url, target: "_blank", rel: "noopener noreferrer", className: "oaw-dev-btn-sec", text: p.preview_url }),
              ]),
            ]),
            p.status !== "torn_down" ? el("button", {
              type: "button",
              className: "oaw-dev-btn-danger",
              text: "Teardown",
              onClick: async function () {
                try {
                  await apiJson("/api/projects/" + encodeURIComponent(slug) + "/dev/previews/" + encodeURIComponent(p.id), { method: "DELETE" });
                  load();
                } catch (e) { setNotice(e.message, true); }
              },
            }) : null,
          ]);
        })),
      ]);
      grid.appendChild(prCard);

      root.appendChild(grid);
      if (data.cli) {
        root.appendChild(el("div", { className: "oaw-dev-card" }, [
          el("h4", { text: "CLI Integration (awrun · AitherComet · AitherFlow · Tunnel)" }),
          el("pre", {
            className: "oaw-dev-code",
            text: [
              "# Connect scoped dev workspace",
              data.cli.tunnel_workspace,
              "",
              "# Deploy PR container preview",
              data.cli.awrun_preview,
              data.cli.aithercomet_deploy,
              data.cli.aitherflow_run,
            ].join("\n"),
          }),
        ]));
      }
      container.appendChild(root);
    }

    load();
  }

  window.OpenAWDevPanel = { mount: mount };
})();
