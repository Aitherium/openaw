/* openAW AitherMail UI — Shared Workspace Mailboxes (<slug>@openaw.org) + Personal Sovereign AitherMail Bridge (:8205) + awdecide Gate
 * Strict-CSP compliant (zero inline handlers, zero innerHTML on untrusted data), pure openaw-themes.css tokens.
 * Exposes window.OpenAWWorkspaceMail = { mount(container, opts) }.
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-workspace-mail-styles-v1";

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
      ".oaw-mail{box-sizing:border-box;width:100%;height:100%;min-height:580px;display:flex;flex-direction:column;color:var(--ink);font-family:var(--font,Inter,system-ui,sans-serif);background:var(--paper,var(--bg))}",
      ".oaw-mail *{box-sizing:border-box;min-width:0}",
      ".oaw-mail-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px 18px;background:var(--sheet,var(--surface));border-bottom:1px solid var(--line)}",
      ".oaw-mail-title{margin:0;font-size:16px;font-weight:750;color:var(--ink)}",
      ".oaw-mail-addr{font:600 11.5px var(--mono,monospace);padding:3px 9px;border-radius:999px;background:var(--surface-2,var(--active));border:1px solid var(--line);color:var(--ink)}",
      ".oaw-mail-tabs{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 18px;background:var(--side,var(--sheet));border-bottom:1px solid var(--line)}",
      ".oaw-mail-tab{appearance:none;border:1px solid transparent;background:transparent;color:var(--muted);padding:6px 11px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px}",
      ".oaw-mail-tab:hover{color:var(--ink);background:var(--hover)}",
      ".oaw-mail-tab.is-on{background:var(--active);color:var(--ink);border-color:var(--accent)}",
      ".oaw-mail-badge{font:700 10px var(--mono,monospace);padding:1px 6px;border-radius:999px;background:var(--surface-2);color:var(--ink);border:1px solid var(--line)}",
      ".oaw-mail-grid{flex:1;display:grid;grid-template-columns:330px minmax(0,1fr);min-height:0}",
      "@media(max-width:860px){.oaw-mail-grid{grid-template-columns:1fr}}",
      ".oaw-mail-list{border-right:1px solid var(--line);overflow-y:auto;background:var(--side,var(--sheet));display:flex;flex-direction:column}",
      ".oaw-mail-search{padding:10px;border-bottom:1px solid var(--line)}",
      ".oaw-mail-in,.oaw-mail-ta,.oaw-mail-sel{width:100%;background:var(--paper,var(--bg));color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:13px}",
      ".oaw-mail-ta{min-height:150px;resize:vertical;font-family:inherit;line-height:1.5}",
      ".oaw-mail-row{appearance:none;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--ink);text-align:left;padding:12px 14px;cursor:pointer;display:grid;gap:4px;width:100%}",
      ".oaw-mail-row:hover{background:var(--hover)}",
      ".oaw-mail-row.is-on{background:var(--active);box-shadow:inset 3px 0 0 var(--accent)}",
      ".oaw-mail-row.is-unread .oaw-mail-subj{font-weight:800}",
      ".oaw-mail-subj{font-size:13px;font-weight:650;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw-mail-meta{display:flex;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--muted)}",
      ".oaw-mail-snip{font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".oaw-mail-pane{overflow-y:auto;padding:20px 24px;display:flex;flex-direction:column;gap:14px}",
      ".oaw-mail-card{background:var(--sheet,var(--surface));border:1px solid var(--line);border-radius:12px;padding:18px 20px;display:grid;gap:12px}",
      ".oaw-mail-body{white-space:pre-wrap;word-break:break-word;font-size:13.5px;line-height:1.6;color:var(--ink);padding-top:10px;border-top:1px solid var(--line)}",
      ".oaw-mail-gate{padding:12px 14px;border-radius:10px;border:1px solid var(--accent);background:var(--active);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}",
      ".oaw-mail-empty{padding:32px 20px;text-align:center;color:var(--muted);font-size:13px;line-height:1.5}",
    ].join("\n");
    document.head.appendChild(el("style", { id: STYLE_ID, text: css }));
  }

  async function apiJson(path, opts) {
    var o = Object.assign({ credentials: "same-origin" }, opts || {});
    var method = String(o.method || "GET").toUpperCase();
    var hdrs = Object.assign({}, o.headers || {});
    if (method !== "GET" && method !== "HEAD" && !hdrs["X-OpenAW-CSRF"]) hdrs["X-OpenAW-CSRF"] = "1";
    if (o.body && !hdrs["content-type"]) hdrs["content-type"] = "application/json";
    o.headers = hdrs;
    var res = await fetch(path, o);
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && data.error && data.error.message) || ("HTTP " + res.status));
    return data;
  }

  function copyText(txt) {
    if (txt && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).catch(function () {});
  }

  function mount(container, opts) {
    if (!container) return;
    ensureStyles();
    var o = opts || {};
    var slug = String(o.slug || "openaw").toLowerCase();
    var state = {
      loading: true,
      error: "",
      view: "inbox", // inbox | approval | drafts | sent | archived | compose | personal | setup
      query: "",
      mailbox: null,
      counts: { inbox: 0, unread: 0, sent: 0, drafts: 0, archived: 0, awaiting_awdecide: 0 },
      messages: [],
      selectedId: "",
      isLead: Boolean(o.isLead),
      outboundDeliveryLive: false,
      personalBridge: null,
      dnsSetup: null,
      compose: { to: "", subject: "", body: "", inReplyTo: "" },
      busy: false,
      statusMsg: "",
    };

    function notify(msg) {
      state.statusMsg = msg || "";
      if (typeof o.onToast === "function" && msg) o.onToast(msg);
    }

    async function load() {
      state.loading = true;
      state.error = "";
      render();
      try {
        var folderParam = ["inbox", "approval", "drafts", "sent", "archived"].indexOf(state.view) >= 0 ? state.view : "inbox";
        var qParam = state.query ? ("&q=" + encodeURIComponent(state.query)) : "";
        var data = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/overview?folder=" + encodeURIComponent(folderParam) + qParam);
        state.mailbox = data.mailbox || null;
        state.counts = data.counts || state.counts;
        state.messages = Array.isArray(data.messages) ? data.messages : [];
        state.isLead = Boolean(data.is_lead);
        var modeLow = String(data.outbound_delivery_mode || "").toLowerCase();
        var explicitCompose = typeof data.compose_enabled === "boolean" ? data.compose_enabled : null;
        var explicitOut = typeof data.outbound_delivery_enabled === "boolean" ? data.outbound_delivery_enabled : null;
        state.outboundDeliveryLive = modeLow === "recorded_outbound"
          ? false
          : (explicitCompose !== null
              ? explicitCompose
              : (explicitOut !== null ? explicitOut : Boolean(data.outbound_delivery_live)));
        state.personalBridge = data.personal_bridge || null;
        state.dnsSetup = data.dns_setup || null;
        if (!state.selectedId || !state.messages.some(function (m) { return m.id === state.selectedId; })) {
          state.selectedId = state.messages.length ? state.messages[0].id : "";
        }
      } catch (err) {
        state.error = (err && err.message) || "Unable to load Workspace Mail.";
      } finally {
        state.loading = false;
        render();
      }
    }

    async function sendCompose(asDraft) {
      if (state.busy) return;
      if (!asDraft && !state.outboundDeliveryLive) {
        notify("Outbound email delivery is not configured on this workspace");
        render();
        return;
      }
      state.busy = true;
      render();
      try {
        var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/messages", {
          method: "POST",
          body: JSON.stringify({
            to: state.compose.to,
            subject: state.compose.subject,
            body_text: state.compose.body,
            in_reply_to: state.compose.inReplyTo,
            draft: Boolean(asDraft),
          }),
        });
        state.compose = { to: "", subject: "", body: "", inReplyTo: "" };
        notify(asDraft ? "Saved draft" : (res.delivery_status === "recorded_outbound" ? "Queued (not delivered yet — SMTP relay pending)" : ("Sent (" + (res.delivery_status || "ok") + ")")));
        state.view = asDraft ? "drafts" : "sent";
        await load();
      } catch (err) {
        notify(err.message || "Send failed");
      } finally {
        state.busy = false;
        render();
      }
    }

    function renderCompose() {
      if (!state.outboundDeliveryLive) {
        return el("div", { className: "oaw-mail-pane" }, [
          el("div", { className: "oaw-mail-card", style: "max-width:760px" }, [
            el("h3", { style: "margin:0;font-size:15.5px", text: "Outbound Email Delivery Not Configured" }),
            el("p", { style: "margin:0;font-size:13px;color:var(--muted)", text: "Outbound email delivery is not configured on this workspace. Inbound messages still arrive at " + ((state.mailbox && state.mailbox.address) || (slug + "@openaw.org")) + "." }),
            el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
              el("button", { type: "button", className: "oaw-btn", text: "Back to Inbox", onClick: function () { state.view = "inbox"; render(); } }),
            ]),
          ]),
        ]);
      }
      var toIn = el("input", { className: "oaw-mail-in", placeholder: "To (e.g. partner@company.com)", value: state.compose.to });
      toIn.addEventListener("input", function () { state.compose.to = toIn.value; });
      var subIn = el("input", { className: "oaw-mail-in", placeholder: "Subject", value: state.compose.subject });
      subIn.addEventListener("input", function () { state.compose.subject = subIn.value; });
      var bodyTa = el("textarea", { className: "oaw-mail-ta", placeholder: "Write your message…" });
      bodyTa.value = state.compose.body;
      bodyTa.addEventListener("input", function () { state.compose.body = bodyTa.value; });

      return el("div", { className: "oaw-mail-pane" }, [
        el("div", { className: "oaw-mail-card", style: "max-width:760px" }, [
          el("h3", { style: "margin:0;font-size:15.5px", text: "Compose Workspace Email · " + ((state.mailbox && state.mailbox.address) || (slug + "@openaw.org")) }),
          toIn,
          subIn,
          bodyTa,
          el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
            el("button", { type: "button", className: "oaw-btn oaw-btn-pri", disabled: state.busy, text: state.busy ? "Sending…" : "Send Email", onClick: function () { sendCompose(false); } }),
            el("button", { type: "button", className: "oaw-btn", disabled: state.busy, text: "Save Draft", onClick: function () { sendCompose(true); } }),
            el("button", { type: "button", className: "oaw-btn", text: "Cancel", onClick: function () { state.view = "inbox"; render(); } }),
          ]),
        ]),
      ]);
    }

    function renderPersonalBridge() {
      var pb = state.personalBridge || { provider: "proton_bridge", bridge_url: "https://127.0.0.1:8205", mesh_node: "", account_hint: "" };
      var provSel = el("select", { className: "oaw-mail-sel" }, [
        ["proton_bridge", "AitherMail + Proton Mail Bridge (:8205 / IMAP :1143)"],
        ["aithermail_mesh", "AitherMail over AitherMesh (100.64.x.x:8205)"],
        ["imap_smtp", "Sovereign Local IMAP / SMTP Bridge"],
      ].map(function (pair) {
        var opt = el("option", { value: pair[0], text: pair[1] });
        if (pair[0] === pb.provider) opt.selected = true;
        return opt;
      }));
      var urlIn = el("input", { className: "oaw-mail-in", value: pb.bridge_url || "https://127.0.0.1:8205", placeholder: "https://127.0.0.1:8205 or https://100.64.0.1:8205" });
      var nodeIn = el("input", { className: "oaw-mail-in", value: pb.mesh_node || "", placeholder: "Optional AitherMesh node (e.g. onyx-zero / dgx-spark)" });
      var acctIn = el("input", { className: "oaw-mail-in", value: pb.account_hint || "", placeholder: "Personal mailbox label (e.g. david@proton.me — zero passwords stored)" });

      return el("div", { className: "oaw-mail-pane" }, [
        el("div", { className: "oaw-mail-card", style: "max-width:760px" }, [
          el("h3", { style: "margin:0;font-size:15.5px", text: "Personal Sovereign Mail · AitherMail Bridge" }),
          el("p", { style: "margin:0;font-size:13px;color:var(--muted)", text: "Your personal email never touches openAW cloud storage. Link your local AitherMail (:8205 + Proton Mail Bridge) over AitherMesh so agents triage via MCP while mail stays strictly on your own machine." }),
          provSel,
          urlIn,
          nodeIn,
          acctIn,
          el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
            el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-pri",
              text: "Save Sovereign Bridge Link",
              onClick: async function () {
                try {
                  var r = await apiJson("/api/my/mail/bridge", {
                    method: "PUT",
                    body: JSON.stringify({ provider: provSel.value, bridge_url: urlIn.value, mesh_node: nodeIn.value, account_hint: acctIn.value }),
                  });
                  state.personalBridge = r.bridge;
                  notify("Personal AitherMail bridge saved (zero cloud storage)");
                  render();
                } catch (err) {
                  notify(err.message || "Save failed");
                }
              },
            }),
            el("button", { type: "button", className: "oaw-btn", text: "Copy aither-mail MCP CLI", onClick: function () { copyText("python3.11 -m adk.harnesses.mail_mcp"); notify("Copied aither-mail MCP command"); } }),
            el("a", { className: "oaw-btn", href: "https://app.aitherium.com/workspace/one?tab=mail", target: "_blank", rel: "noopener noreferrer", text: "Open AitherOne Mail ↗" }),
          ]),
        ]),
      ]);
    }

    function renderSetup() {
      var mb = state.mailbox || { address: slug + "@openaw.org", custom_domain: "", inbound_enabled: 1, require_awdecide_send: 1, smtp_mode: "cloudflare_email" };
      var domIn = el("input", { className: "oaw-mail-in", value: mb.custom_domain || "", placeholder: "Optional custom domain (e.g. acme.com)" });
      var gateChk = el("input", { type: "checkbox", checked: Number(mb.require_awdecide_send) === 1 });
      var inbChk = el("input", { type: "checkbox", checked: Number(mb.inbound_enabled) === 1 });

      return el("div", { className: "oaw-mail-pane" }, [
        el("div", { className: "oaw-mail-card", style: "max-width:760px" }, [
          el("h3", { style: "margin:0;font-size:15.5px", text: "Workspace Mailbox & Cloudflare Email Routing" }),
          el("div", { style: "font-size:13px;color:var(--muted)", text: "Shared inbound address: " + mb.address + " — inbound mail lands in this Workspace's D1 inbox via Cloudflare Email Routing and inherits Space RBAC." }),
          domIn,
          el("label", { style: "display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer" }, [gateChk, "Require human awdecide approval before any agent-drafted email can send (Recommended)"]),
          el("label", { style: "display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer" }, [inbChk, "Accept inbound mail at " + mb.address]),
          el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
            state.isLead ? el("button", {
              type: "button",
              className: "oaw-btn oaw-btn-pri",
              text: "Save Mailbox Settings",
              onClick: async function () {
                try {
                  var r = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/config", {
                    method: "PATCH",
                    body: JSON.stringify({ custom_domain: domIn.value, require_awdecide_send: gateChk.checked, inbound_enabled: inbChk.checked }),
                  });
                  state.mailbox = r.mailbox;
                  notify("Mailbox settings updated");
                  render();
                } catch (err) {
                  notify(err.message || "Update failed");
                }
              },
            }) : el("span", { style: "font-size:12px;color:var(--muted)", text: "Lead/Owner permissions required to edit mailbox config." }),
            state.isLead ? el("button", {
              type: "button",
              className: "oaw-btn",
              text: "Send Live Test Inbound Email",
              onClick: async function () {
                try {
                  await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/inbound-test", { method: "POST", body: JSON.stringify({}) });
                  notify("Test inbound email delivered to Inbox");
                  state.view = "inbox";
                  await load();
                } catch (err) {
                  notify(err.message || "Test failed");
                }
              },
            }) : null,
          ]),
        ]),
      ]);
    }

    function render() {
      container.textContent = "";
      var root = el("div", { className: "oaw-mail" });
      var addr = (state.mailbox && state.mailbox.address) || (slug + "@openaw.org");

      root.appendChild(el("div", { className: "oaw-mail-top" }, [
        el("div", { style: "display:flex;align-items:center;gap:10px;flex-wrap:wrap" }, [
          el("h3", { className: "oaw-mail-title", text: "AitherMail" }),
          el("span", { className: "oaw-mail-addr", text: addr }),
          state.statusMsg ? el("span", { style: "font-size:12px;color:var(--muted)", text: state.statusMsg }) : null,
        ]),
        el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center" }, [
          state.outboundDeliveryLive
            ? el("button", { type: "button", className: "oaw-btn oaw-btn-pri oaw-btn-sm", text: "+ Compose", onClick: function () { state.view = "compose"; render(); } })
            : el("span", { className: "oaw-mail-outbound-notice", style: "font-size:11.5px;color:var(--muted);padding:4px 8px;border:1px solid var(--line);border-radius:6px", text: "Outbound email delivery is not configured on this workspace" }),
          el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "Copy Address", onClick: function () { copyText(addr); notify("Copied " + addr); } }),
          el("button", { type: "button", className: "oaw-btn oaw-btn-sm", text: "↻ Sync", onClick: load }),
        ]),
      ]));

      var tabs = [
        ["inbox", "Inbox", state.counts.unread || state.counts.inbox],
        ["approval", "Needs Approval (awdecide)", state.counts.awaiting_awdecide],
        ["drafts", "Drafts", state.counts.drafts],
        ["sent", "Sent", state.counts.sent],
        ["archived", "Archived", state.counts.archived],
        ["personal", "Personal Sovereign Bridge", 0],
        ["setup", "Mailbox & DNS", 0],
      ];
      root.appendChild(el("div", { className: "oaw-mail-tabs", role: "tablist" }, tabs.map(function (t) {
        return el("button", {
          type: "button",
          className: "oaw-mail-tab" + (state.view === t[0] ? " is-on" : ""),
          onClick: function () {
            state.view = t[0];
            if (["inbox", "approval", "drafts", "sent", "archived"].indexOf(t[0]) >= 0) load();
            else render();
          },
        }, [
          t[1],
          t[2] > 0 ? el("span", { className: "oaw-mail-badge", text: String(t[2]) }) : null,
        ]);
      })));

      if (state.error) {
        root.appendChild(el("div", { className: "oaw-mail-empty" }, [
          el("p", { text: state.error }),
          !o.signedIn && typeof o.onSignIn === "function"
            ? el("button", { type: "button", className: "oaw-btn oaw-btn-pri", text: "Sign in to access AitherMail", onClick: o.onSignIn })
            : null,
        ]));
        container.appendChild(root);
        return;
      }

      if (state.view === "compose") {
        root.appendChild(renderCompose());
        container.appendChild(root);
        return;
      }
      if (state.view === "personal") {
        root.appendChild(renderPersonalBridge());
        container.appendChild(root);
        return;
      }
      if (state.view === "setup") {
        root.appendChild(renderSetup());
        container.appendChild(root);
        return;
      }

      // 2-pane folder view
      var searchIn = el("input", { className: "oaw-mail-in", type: "search", value: state.query, placeholder: "Filter mail by sender, subject, or body…" });
      searchIn.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { state.query = searchIn.value; load(); } });

      var listEl = el("div", { className: "oaw-mail-list" }, [
        el("div", { className: "oaw-mail-search" }, [searchIn]),
      ]);
      if (state.loading) {
        listEl.appendChild(el("div", { className: "oaw-mail-empty", text: "Loading " + addr + "…" }));
      } else if (!state.messages.length) {
        listEl.appendChild(el("div", { className: "oaw-mail-empty" }, [
          el("div", { text: "No messages in " + state.view + " yet." }),
          state.view === "inbox" && state.isLead ? el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-pri oaw-btn-sm",
            style: "margin-top:10px",
            text: "Deliver Test Inbound Email",
            onClick: async function () {
              await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/inbound-test", { method: "POST", body: JSON.stringify({}) });
              await load();
            },
          }) : null,
        ]));
      } else {
        state.messages.forEach(function (msg) {
          var isOn = msg.id === state.selectedId;
          var unread = Number(msg.is_read) === 0;
          listEl.appendChild(el("button", {
            type: "button",
            className: "oaw-mail-row" + (isOn ? " is-on" : "") + (unread ? " is-unread" : ""),
            onClick: async function () {
              state.selectedId = msg.id;
              render();
              if (unread) {
                msg.is_read = 1;
                apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/messages/" + encodeURIComponent(msg.id), {
                  method: "PATCH",
                  body: JSON.stringify({ is_read: true }),
                }).catch(function () {});
              }
            },
          }, [
            el("div", { className: "oaw-mail-meta" }, [
              el("span", { text: msg.direction === "outbound" ? ("To: " + msg.to_addrs) : msg.from_addr }),
              el("span", { text: String(msg.created_at || "").slice(0, 10) }),
            ]),
            el("div", { className: "oaw-mail-subj", text: msg.subject || "(no subject)" }),
            el("div", { className: "oaw-mail-snip", text: (msg.triage_status === "awaiting_awdecide" ? "[awdecide approval needed] " : "") + String(msg.body_text || "").replace(/\s+/g, " ").slice(0, 90) }),
          ]));
        });
      }

      var sel = state.messages.find(function (m) { return m.id === state.selectedId; }) || null;
      var paneEl = el("div", { className: "oaw-mail-pane" });
      if (!sel) {
        paneEl.appendChild(el("div", {
          className: "oaw-mail-empty",
          text: state.outboundDeliveryLive
            ? ("Select an email thread on the left, or click + Compose to send from " + addr + ".")
            : "Select an email thread on the left. Outbound email delivery is not configured on this workspace.",
        }));
      } else {
        var cardKids = [];
        if (sel.triage_status === "awaiting_awdecide") {
          cardKids.push(el("div", { className: "oaw-mail-gate" }, [
            el("div", null, [
              el("b", { style: "font-size:13px", text: "awdecide Human Approval Gate" }),
              el("div", { style: "font-size:12px;color:var(--muted)", text: sel.triage_summary || "Agent-drafted outbound email waiting for human approval before send." }),
            ]),
            el("div", { style: "display:flex;gap:6px;align-items:center" }, [
              state.outboundDeliveryLive ? el("button", {
                type: "button",
                className: "oaw-btn oaw-btn-pri oaw-btn-sm",
                text: "✓ Approve & Send",
                onClick: async function () {
                  try {
                    await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/messages/" + encodeURIComponent(sel.id) + "/approve", { method: "POST", body: JSON.stringify({}) });
                    notify("Approved & sent");
                    await load();
                  } catch (err) { notify(err.message || "Approval failed"); }
                },
              }) : el("span", { style: "font-size:11.5px;color:var(--muted)", text: "Outbound delivery not configured" }),
              el("button", {
                type: "button",
                className: "oaw-btn oaw-btn-sm",
                text: "Reject",
                onClick: async function () {
                  await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/messages/" + encodeURIComponent(sel.id), {
                    method: "PATCH",
                    body: JSON.stringify({ triage_status: "rejected", folder: "archived" }),
                  });
                  notify("Draft rejected");
                  await load();
                },
              }),
            ]),
          ]));
        }
        cardKids.push(el("h3", { style: "margin:0;font-size:17px", text: sel.subject || "(no subject)" }));
        cardKids.push(el("div", { style: "display:grid;gap:3px;font-size:12.5px;color:var(--muted)" }, [
          el("div", { text: "From: " + sel.from_addr }),
          el("div", { text: "To: " + sel.to_addrs + (sel.cc_addrs ? (" · CC: " + sel.cc_addrs) : "") }),
          el("div", { text: "Status: " + (sel.delivery_status === "recorded_outbound" ? "Queued (not delivered yet)" : sel.delivery_status) + (sel.linked_task_id ? (" · Task: " + sel.linked_task_id) : "") + (sel.linked_gist_id ? (" · Gist: " + sel.linked_gist_id) : "") }),
        ]));
        cardKids.push(el("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, [
          state.outboundDeliveryLive ? el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-pri oaw-btn-sm",
            text: "Reply",
            onClick: function () {
              state.compose = {
                to: sel.direction === "outbound" ? sel.to_addrs : sel.from_addr,
                subject: /^re:/i.test(sel.subject || "") ? sel.subject : ("Re: " + (sel.subject || "")),
                body: "\n\n--- Original message ---\n" + String(sel.body_text || "").slice(0, 1200),
                inReplyTo: sel.message_id_hdr || sel.id,
              };
              state.view = "compose";
              render();
            },
          }) : null,
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-sm",
            text: sel.linked_task_id ? "✓ Linked to Task" : "→ Create Task",
            onClick: async function () {
              try {
                var r = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/messages/" + encodeURIComponent(sel.id) + "/to-task", { method: "POST", body: JSON.stringify({}) });
                sel.linked_task_id = r.task_id;
                notify("Created Workspace Task: " + r.title);
                render();
              } catch (err) { notify(err.message || "Failed"); }
            },
          }),
          el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-sm",
            text: sel.linked_gist_id ? "✓ Sent to Swarm" : "→ Swarm Gist",
            onClick: async function () {
              try {
                var r = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/messages/" + encodeURIComponent(sel.id) + "/to-gist", { method: "POST", body: JSON.stringify({}) });
                sel.linked_gist_id = r.gist_id;
                notify("Projected email into Swarm Gist Board");
                render();
              } catch (err) { notify(err.message || "Failed"); }
            },
          }),
          sel.folder !== "archived" ? el("button", {
            type: "button",
            className: "oaw-btn oaw-btn-sm",
            text: "Archive",
            onClick: async function () {
              await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/mail/messages/" + encodeURIComponent(sel.id), {
                method: "PATCH",
                body: JSON.stringify({ folder: "archived" }),
              });
              notify("Archived");
              await load();
            },
          }) : null,
        ]));
        cardKids.push(el("div", { className: "oaw-mail-body", text: sel.body_text || "(empty body)" }));
        paneEl.appendChild(el("div", { className: "oaw-mail-card" }, cardKids));
      }

      root.appendChild(el("div", { className: "oaw-mail-grid" }, [listEl, paneEl]));
      container.appendChild(root);
    }

    load();
  }

  window.OpenAWWorkspaceMail = { mount: mount };
})();
