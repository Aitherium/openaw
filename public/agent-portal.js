/* public/agent-portal.js — Strict-CSP Personal Agents Documentation & Schema Reference (/docs/agents)
 * Interactive agent creation lives inside the main openAW chat (/?create-agent=1).
 * This script hydrates the read-only docs page from /api/agent-portal/templates with zero inline handlers.
 */
(function () {
  "use strict";

  var FALLBACK_DATA = {
    old_vs_new: [
      {
        step: "01",
        old_way: "Juggling 8 tabs, filling out rigid web forms, and copying & pasting between chat, docs, and tickets.",
        new_way: "Create and refine your personal agent right inside the openAW chat in plain English."
      },
      {
        step: "02",
        old_way: "Drowning in constant pings and manually prompting AI from scratch every morning.",
        new_way: "A calm 60-Second Morning Brief where routine prep is grouped for 1-click approval."
      },
      {
        step: "03",
        old_way: "Locked inside someone else's cloud with black-box actions you can't inspect or take with you.",
        new_way: "Undoable receipts for every action, plus a portable .aither-agent.json file for your phone or PC."
      }
    ],
    autonomy_tiers: [
      {
        id: "t2_ask_first",
        code: "T2",
        label: "Ask First",
        badge: "Full Control",
        summary: "Your agent prepares every draft, reply, or action and waits for your tap before anything happens."
      },
      {
        id: "t1_morning_brief",
        code: "T1",
        label: "60-Second Morning Brief",
        badge: "Recommended",
        recommended: true,
        summary: "Your agent organizes your inbox, tasks, and updates overnight into one calm daily brief you approve in 1 click."
      },
      {
        id: "t0_quiet_autopilot",
        code: "T0",
        label: "Quiet Autopilot with Receipts",
        badge: "Hands-Free",
        summary: "Routine safe tasks run quietly in the background and leave a timestamped, undoable receipt for everything."
      }
    ],
    superpowers: [
      { id: "morning_brief", label: "Morning Brief", icon: "⚡", module: "hydra-ops", plain: "One calm 60-second summary every morning instead of 50 notifications." },
      { id: "whisperwell_chat", label: "Whisperwell Team Chat", icon: "💬", module: "whisperwell", plain: "Keep team conversations sorted by topic so nothing gets buried." },
      { id: "servidora_helpdesk", label: "Servidora Help Desk", icon: "⛨", module: "servidora", plain: "Track customer requests, IT tickets, and follow-ups automatically." },
      { id: "sophidora_wiki", label: "Sophidora Knowledge Base", icon: "❖", module: "sophidora", plain: "Turn repeated answers into a searchable team handbook automatically." },
      { id: "serenehr_people", label: "SereneHR People", icon: "👥", module: "serenehr", plain: "Organize time-off requests, team directory, and onboarding checklists." },
      { id: "web_research", label: "Web Research & Summaries", icon: "⌕", module: "aither-search", plain: "Read dozens of web sources and hand you clear, cited takeaways." },
      { id: "daily_reminders", label: "Daily Reminders", icon: "⏰", module: "workloads", plain: "Gentle nudges for deadlines, follow-ups, and personal routines." }
    ],
    templates: [
      {
        id: "morning-ops",
        icon: "⚡",
        name: "Morning Ops Assistant",
        tagline: "Turn overnight chaos into a 60-second plan.",
        description: "Reads open requests, team messages, and deadlines overnight, then greets you with 3 clear decisions."
      }
    ]
  };

  var EXAMPLE_SCHEMA = {
    schema: "aither.agent.portable/v1",
    format: "openaw-agent-blueprint",
    agent: {
      slug: "sunny-ops",
      name: "Sunny Ops",
      role_template: "morning-ops",
      goal: "Summarize overnight updates, flag anything urgent, and draft quick replies for my 60-second morning review.",
      space_slug: "aitherium",
      autonomy: {
        tier_id: "t1_morning_brief",
        trust_level: "T1",
        label: "60-Second Morning Brief",
        hard_t2_floor: ["external_send", "delete_data", "security_patch", "billing_write"],
        receipts_required: true,
        rollback_enabled: true
      },
      superpowers: ["morning_brief", "servidora_helpdesk", "whisperwell_chat", "daily_reminders"],
      awpack_modules: ["hydra-ops", "servidora", "whisperwell", "workloads"],
      import_commands: {
        awdk_cli: "pip install awdk && adk agent import sunny-ops.aither-agent.json"
      }
    }
  };

  var state = {
    catalog: FALLBACK_DATA,
    compareMode: "both",
    deferredPwaPrompt: null
  };

  function byId(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === undefined || v === null || v === false) return;
        if (k === "className") node.className = String(v);
        else if (k === "text") node.textContent = String(v);
        else if (k.indexOf("on") === 0 && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, v === true ? "" : String(v));
        }
      });
    }
    if (children !== undefined && children !== null) {
      (Array.isArray(children) ? children : [children]).forEach(function (c) {
        if (c === undefined || c === null || c === false) return;
        node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
      });
    }
    return node;
  }

  function renderCompare() {
    var grid = byId("apCompareGrid");
    if (!grid) return;
    grid.className = "ap-compare-grid" + (state.compareMode === "new" ? " only-new" : "");
    grid.innerHTML = "";
    var items = (state.catalog && state.catalog.old_vs_new) || FALLBACK_DATA.old_vs_new;
    items.forEach(function (item) {
      grid.appendChild(
        el("article", { className: "ap-compare-card" }, [
          el("div", { className: "ap-compare-old" }, [
            el("span", { text: "Old Way · " + item.step }),
            document.createTextNode(item.old_way)
          ]),
          el("div", { className: "ap-compare-new" }, [
            el("span", { text: "New Way · " + item.step }),
            document.createTextNode(item.new_way)
          ])
        ])
      );
    });
  }

  function renderTiers() {
    var grid = byId("apDocsTierGrid");
    if (!grid) return;
    grid.innerHTML = "";
    var list = (state.catalog && state.catalog.autonomy_tiers) || FALLBACK_DATA.autonomy_tiers;
    list.forEach(function (tier) {
      grid.appendChild(
        el("article", { className: "ap-tier-btn" + (tier.recommended ? " on" : "") }, [
          el("div", { className: "ap-tier-head" }, [
            el("strong", { text: tier.code + " · " + tier.label }),
            el("span", { className: "ap-pill " + (tier.recommended ? "ap-pill-cyan" : "ap-pill-gold"), text: tier.badge || tier.code })
          ]),
          el("p", { text: tier.summary }),
          tier.example ? el("p", { className: "ap-muted", text: tier.example }) : null
        ])
      );
    });
  }

  function renderTemplates() {
    var grid = byId("apDocsTemplateGrid");
    if (!grid) return;
    grid.innerHTML = "";
    var list = (state.catalog && state.catalog.templates) || FALLBACK_DATA.templates;
    list.forEach(function (tpl) {
      grid.appendChild(
        el("article", { className: "ap-tpl-card", role: "listitem" }, [
          el("div", { className: "ap-tpl-top" }, [
            el("span", { className: "ap-tpl-ic", "aria-hidden": "true", text: tpl.icon || "✦" }),
            el("div", null, [
              el("strong", { text: tpl.name }),
              el("span", { className: "ap-tpl-tag", text: tpl.tagline })
            ])
          ]),
          el("p", { className: "ap-tpl-desc", text: tpl.description }),
          el("a", {
            className: "ap-btn ap-btn-sm ap-btn-primary",
            href: "/?create-agent=1&template=" + encodeURIComponent(tpl.id),
            text: "Start from this in Chat →"
          })
        ])
      );
    });
  }

  function renderSuperpowers() {
    var grid = byId("apDocsPowerGrid");
    if (!grid) return;
    grid.innerHTML = "";
    var list = (state.catalog && state.catalog.superpowers) || FALLBACK_DATA.superpowers;
    list.forEach(function (sp) {
      grid.appendChild(
        el("div", { className: "ap-power-chip on", title: sp.plain || sp.label }, [
          el("span", { "aria-hidden": "true", text: sp.icon || "✦" }),
          el("span", { text: sp.label }),
          sp.module ? el("code", { text: sp.module }) : null
        ])
      );
    });
  }

  function renderSchema() {
    var codeEl = byId("apSchemaCode");
    if (codeEl) codeEl.textContent = JSON.stringify(EXAMPLE_SCHEMA, null, 2);
  }

  function renderAll() {
    renderCompare();
    renderTiers();
    renderTemplates();
    renderSuperpowers();
    renderSchema();
  }

  function bindEvents() {
    var bothBtn = byId("apViewBoth");
    var newBtn = byId("apViewNew");
    if (bothBtn && newBtn) {
      bothBtn.addEventListener("click", function () {
        state.compareMode = "both";
        bothBtn.classList.add("on");
        newBtn.classList.remove("on");
        renderCompare();
      });
      newBtn.addEventListener("click", function () {
        state.compareMode = "new";
        newBtn.classList.add("on");
        bothBtn.classList.remove("on");
        renderCompare();
      });
    }

    var copySchemaBtn = byId("apCopySchemaBtn");
    if (copySchemaBtn) {
      copySchemaBtn.addEventListener("click", function () {
        var txt = JSON.stringify(EXAMPLE_SCHEMA, null, 2);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () {
            copySchemaBtn.textContent = "Copied ✓";
            setTimeout(function () { copySchemaBtn.textContent = "Copy Example JSON"; }, 1800);
          });
        }
      });
    }

    var copyCmdBtn = byId("apCopyCmdBtn");
    if (copyCmdBtn) {
      copyCmdBtn.addEventListener("click", function () {
        var cmd = (byId("apImportCmd") && byId("apImportCmd").textContent) || "";
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cmd).then(function () {
            copyCmdBtn.textContent = "Copied ✓";
            setTimeout(function () { copyCmdBtn.textContent = "Copy"; }, 1800);
          });
        }
      });
    }

    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      state.deferredPwaPrompt = e;
    });

    var pwaBtn = byId("apInstallPwaBtn");
    if (pwaBtn) {
      pwaBtn.addEventListener("click", function () {
        var hint = byId("apPwaHint");
        if (state.deferredPwaPrompt && typeof state.deferredPwaPrompt.prompt === "function") {
          state.deferredPwaPrompt.prompt();
          state.deferredPwaPrompt = null;
          return;
        }
        if (hint) {
          hint.hidden = false;
          hint.textContent = "On iPhone/iPad: tap Share (↑) → Add to Home Screen. On Android Chrome: tap ⋮ Menu → Install app.";
        }
      });
    }
  }

  async function init() {
    bindEvents();
    renderAll();

    try {
      var tplRes = await fetch("/api/agent-portal/templates", { headers: { accept: "application/json" } });
      if (tplRes.ok) {
        var tplData = await tplRes.json();
        if (tplData && tplData.ok && Array.isArray(tplData.templates)) {
          state.catalog = tplData;
          renderAll();
        }
      }
    } catch (_) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
