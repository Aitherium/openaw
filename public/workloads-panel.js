/* openAW Workloads & Routines Control Plane (public/workloads-panel.js)
 * Marker: openaw-workloads-routines-v1
 *
 * Design & Security invariants:
 * - Zero hardcoded hex colors (100% openaw-themes.css semantic CSS variables so all 4 neutral
 *   surfaces — obsidian, grey, papyrus, white — render cleanly).
 * - Strict CSP compliant: zero inline event handlers, zero string-concatenated innerHTML,
 *   all DOM nodes constructed with document.createElement + textContent.
 * - Zero fake numbers: renders "—" and an explicit Unavailable banner whenever telemetry is
 *   unavailable or unauthenticated.
 * - Optional AitherIdentity Bearer token is kept strictly in memory (never localStorage/cookies).
 * - Exposes window.OpenAWWorkloadsPanel = { mount(container, opts), MARKER }.
 */
(function () {
  "use strict";

  var MARKER = "openaw-workloads-routines-v1";
  var STYLE_ID = "openaw-workloads-panel-styles-v1";
  var DEEP_LINK_URL = "https://aitherium.com/workspace/ops";
  var ALLOWED_ACTIONS = { pause_wake: true, resume_wake: true, run_wake_now: true };
  var WAKE_NAME_RE = /^[a-zA-Z0-9._-]+$/;

  // Ephemeral in-memory only bearer token for live AitherIdentity ops telemetry (never persisted).
  var ephemeralBearer = "";

  function ensureStyles() {
    if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = [
      ".oaw-wl{display:flex;flex-direction:column;gap:14px;padding:16px;color:var(--ink);font-family:var(--sans,Inter,system-ui,sans-serif);min-width:0}",
      ".oaw-wl.is-compact{padding:12px;gap:12px}",
      ".oaw-wl-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--line)}",
      ".oaw-wl-title-wrap{display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".oaw-wl-title-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".oaw-wl-title{margin:0;font-size:17px;font-weight:750;letter-spacing:-0.015em;color:var(--ink)}",
      ".oaw-wl-sub{margin:0;font-size:12.5px;color:var(--muted)}",
      ".oaw-wl-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}",
      ".oaw-wl-btn{appearance:none;border:1px solid var(--line);background:var(--sheet);color:var(--ink);border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:5px;transition:border-color .12s,background .12s}",
      ".oaw-wl-btn:hover{border-color:var(--accent);background:var(--surface-2)}",
      ".oaw-wl-btn:disabled{opacity:0.5;cursor:not-allowed}",
      ".oaw-wl-btn-pri{background:var(--accent);border-color:var(--accent);color:var(--accent-ink,var(--bg))}",
      ".oaw-wl-btn-pri:hover{opacity:0.92;background:var(--accent)}",
      ".oaw-wl-btn-warn{border-color:var(--gold-line,var(--line));color:var(--gold);background:var(--gold-soft,var(--surface-2))}",
      ".oaw-wl-btn-ok{border-color:var(--emerald-line,var(--line));color:var(--ok);background:var(--ok-soft,var(--surface-2))}",
      ".oaw-wl-btn-xs{padding:4px 8px;font-size:11.5px;border-radius:6px}",
      ".oaw-wl-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:650;border:1px solid var(--line);background:var(--surface-2);color:var(--muted);font-family:var(--mono,'JetBrains Mono',monospace)}",
      ".oaw-wl-badge-ok{color:var(--ok);background:var(--ok-soft,var(--surface-2));border-color:var(--emerald-line,var(--line))}",
      ".oaw-wl-badge-warn{color:var(--gold);background:var(--gold-soft,var(--surface-2));border-color:var(--gold-line,var(--line))}",
      ".oaw-wl-badge-err{color:var(--danger);background:var(--danger-soft,var(--surface-2));border-color:var(--berry-line,var(--line))}",
      ".oaw-wl-badge-info{color:var(--info);background:var(--info-soft,var(--surface-2))}",
      ".oaw-wl-banner{border:1px solid var(--line-strong,var(--line));background:var(--sheet);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}",
      ".oaw-wl-banner.is-err{border-color:var(--berry-line,var(--danger));background:var(--danger-soft,var(--sheet))}",
      ".oaw-wl-banner.is-warn{border-color:var(--gold-line,var(--gold));background:var(--gold-soft,var(--sheet))}",
      ".oaw-wl-banner-title{font-size:13px;font-weight:700;color:var(--ink)}",
      ".oaw-wl-banner-body{font-size:12.5px;color:var(--ink-2,var(--muted));line-height:1.45}",
      ".oaw-wl-token-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:2px}",
      ".oaw-wl-input{border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:8px;padding:6px 10px;font-size:12px;font-family:var(--mono,'JetBrains Mono',monospace);min-width:200px;flex:1}",
      ".oaw-wl-input:focus{outline:none;border-color:var(--accent)}",
      ".oaw-wl-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}",
      ".oaw-wl.is-compact .oaw-wl-strip{grid-template-columns:repeat(2,minmax(0,1fr))}",
      ".oaw-wl-stat{background:var(--sheet);border:1px solid var(--line);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".oaw-wl-stat-k{font-size:11px;font-weight:650;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted)}",
      ".oaw-wl-stat-v{font-size:21px;font-weight:750;font-family:var(--mono,'JetBrains Mono',monospace);color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw-wl-stat-v.is-danger{color:var(--danger)}",
      ".oaw-wl-stat-v.is-ok{color:var(--ok)}",
      ".oaw-wl-stat-s{font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".oaw-wl-card{background:var(--sheet);border:1px solid var(--line);border-radius:12px;display:flex;flex-direction:column;overflow:hidden}",
      ".oaw-wl-card-hd{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:11px 14px;border-bottom:1px solid var(--line);background:var(--surface-2)}",
      ".oaw-wl-card-title{margin:0;font-size:13.5px;font-weight:700;color:var(--ink)}",
      ".oaw-wl-filters{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:10px 14px;border-bottom:1px solid var(--line)}",
      ".oaw-wl-pill{appearance:none;border:1px solid var(--line);background:var(--paper);color:var(--muted);border-radius:999px;padding:4px 10px;font-size:11.5px;font-weight:600;cursor:pointer}",
      ".oaw-wl-pill.is-on{background:var(--accent-soft,var(--surface-2));border-color:var(--accent);color:var(--accent)}",
      ".oaw-wl-search{margin-left:auto;min-width:160px;max-width:260px;flex:0 1 220px}",
      ".oaw-wl-tscroll{overflow-x:auto;width:100%}",
      ".oaw-wl-table{width:100%;border-collapse:collapse;font-size:12.5px}",
      ".oaw-wl-table th{text-align:left;padding:8px 12px;font-size:11px;font-weight:650;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);border-bottom:1px solid var(--line);white-space:nowrap}",
      ".oaw-wl-table td{padding:8px 12px;border-bottom:1px solid var(--line);color:var(--ink);vertical-align:middle}",
      ".oaw-wl-table tr:last-child td{border-bottom:0}",
      ".oaw-wl-table tbody tr:hover{background:var(--surface-hover,var(--surface-2))}",
      ".oaw-wl-mono{font-family:var(--mono,'JetBrains Mono',monospace);font-size:12px}",
      ".oaw-wl-why{max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:12px}",
      ".oaw-wl-prog{display:inline-flex;align-items:center;gap:6px;min-width:86px}",
      ".oaw-wl-bar{width:48px;height:6px;border-radius:999px;background:var(--surface-2);border:1px solid var(--line);overflow:hidden}",
      ".oaw-wl-bar-fill{height:100%;background:var(--accent)}",
      ".oaw-wl-row-acts{display:flex;align-items:center;gap:5px;flex-wrap:nowrap}",
      ".oaw-wl-empty{padding:18px 14px;text-align:center;color:var(--muted);font-size:12.5px}",
      ".oaw-wl-toast{font-size:12px;padding:8px 12px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink)}",
      ".oaw-wl-toast.is-ok{border-color:var(--emerald-line,var(--line));color:var(--ok);background:var(--ok-soft,var(--surface-2))}",
      ".oaw-wl-toast.is-err{border-color:var(--berry-line,var(--line));color:var(--danger);background:var(--danger-soft,var(--surface-2))}",
      "@media(max-width:980px){.oaw-wl-strip{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      "@media(max-width:560px){.oaw-wl-strip{grid-template-columns:1fr}.oaw-wl-search{margin-left:0;max-width:none;width:100%}}"
    ].join("\n");
    document.head.appendChild(st);
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "className") node.className = String(v);
        else if (k === "text") node.textContent = String(v);
        else if (k === "onClick" && typeof v === "function") node.addEventListener("click", v);
        else if (k === "onInput" && typeof v === "function") node.addEventListener("input", v);
        else if (k === "onChange" && typeof v === "function") node.addEventListener("change", v);
        else if (k === "onSubmit" && typeof v === "function") node.addEventListener("submit", v);
        else if (k === "disabled") node.disabled = Boolean(v);
        else if (k === "value") node.value = String(v);
        else node.setAttribute(k, v === true ? "" : String(v));
      });
    }
    if (Array.isArray(children)) {
      children.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        if (typeof c === "string" || typeof c === "number") {
          node.appendChild(document.createTextNode(String(c)));
        } else {
          node.appendChild(c);
        }
      });
    }
    return node;
  }

  function fmtNum(v, digits) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return "—";
    var n = Number(v);
    return typeof digits === "number" ? n.toFixed(digits) : String(Math.round(n));
  }

  function fmtDurationMs(ms) {
    if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return "—";
    var n = Number(ms);
    if (n >= 60000) return (n / 60000).toFixed(1) + "m";
    if (n >= 1000) return (n / 1000).toFixed(1) + "s";
    return Math.round(n) + "ms";
  }

  function fmtAgeS(s) {
    if (s === null || s === undefined || !Number.isFinite(Number(s))) return "—";
    var n = Number(s);
    if (n >= 60) return (n / 60).toFixed(1) + "m";
    return n.toFixed(1) + "s";
  }

  function isLlmWake(w) {
    var ex = String((w && w.executor) || "").toLowerCase();
    return ex === "session" || ex === "agent" || ex === "llm";
  }

  function mount(container, opts) {
    if (!container) return null;
    ensureStyles();
    var o = opts || {};
    var alive = true;
    var timer = null;

    var state = {
      loading: true,
      httpStatus: 0,
      authError: "",
      data: null,
      filter: "all",
      search: "",
      autoRefresh: true,
      busyWake: "",
      notice: null,
      showTokenBox: false,
    };

    function authHeaders(isPost) {
      var h = { Accept: "application/json" };
      if (isPost) {
        h["Content-Type"] = "application/json";
        h["X-OpenAW-CSRF"] = "1";
      }
      if (ephemeralBearer) {
        h["X-Aither-Bearer"] = ephemeralBearer;
      }
      return h;
    }

    async function loadSnapshot() {
      if (!alive) return;
      state.loading = true;
      render();
      try {
        var res = await fetch("/api/ops/workloads?window_s=900", {
          method: "GET",
          credentials: "same-origin",
          headers: authHeaders(false),
        });
        state.httpStatus = res.status;
        var payload = null;
        try { payload = await res.json(); } catch (_) { payload = null; }
        if (!alive) return;
        state.loading = false;
        if (res.status === 401 || res.status === 403) {
          state.data = null;
          state.authError =
            (payload && payload.error && payload.error.message) ||
            (res.status === 401
              ? "Sign in as a platform owner / site administrator to inspect Workloads & Routines."
              : "Owner / site administrator permissions are required to inspect Workloads & Routines.");
        } else if (!res.ok || !payload) {
          state.authError = "";
          state.data = {
            ok: false,
            status: "unavailable",
            error: (payload && payload.error && payload.error.message) || ("HTTP " + res.status),
            deep_link: DEEP_LINK_URL,
            summary: { active_slots: null, total_slots: null, prefill_tps: null, decode_tps: null, enabled_wakes: null, total_wakes: null, chronic_failing_wakes: null },
            gpu_slots: { status: "unavailable", slots: [] },
            gpu_health: { status: "unavailable" },
            rolling: { status: "unavailable", by_source: [] },
            wakes: { status: "unavailable", items: [] },
          };
        } else {
          state.authError = "";
          state.data = payload;
        }
      } catch (_) {
        if (!alive) return;
        state.loading = false;
        state.httpStatus = 0;
        state.authError = "";
        state.data = {
          ok: false,
          status: "unavailable",
          error: "Network error contacting /api/ops/workloads",
          deep_link: DEEP_LINK_URL,
          summary: { active_slots: null, total_slots: null, prefill_tps: null, decode_tps: null, enabled_wakes: null, total_wakes: null, chronic_failing_wakes: null },
          gpu_slots: { status: "unavailable", slots: [] },
          gpu_health: { status: "unavailable" },
          rolling: { status: "unavailable", by_source: [] },
          wakes: { status: "unavailable", items: [] },
        };
      }
      render();
    }

    async function runWakeAction(action, wakeName) {
      if (!ALLOWED_ACTIONS[action] || !WAKE_NAME_RE.test(String(wakeName || ""))) {
        state.notice = { kind: "err", text: "Blocked invalid wake action or name." };
        render();
        return;
      }
      if (state.busyWake) return;
      state.busyWake = wakeName + ":" + action;
      state.notice = null;
      render();
      try {
        var res = await fetch("/api/ops/workloads", {
          method: "POST",
          credentials: "same-origin",
          headers: authHeaders(true),
          body: JSON.stringify({ action: action, name: wakeName }),
        });
        var body = null;
        try { body = await res.json(); } catch (_) { body = null; }
        if (!alive) return;
        state.busyWake = "";
        if (!res.ok) {
          var msg = (body && body.error && body.error.message) || ("Action failed (HTTP " + res.status + ")");
          state.notice = { kind: "err", text: msg };
          if (typeof o.onToast === "function") o.onToast(msg);
          render();
          return;
        }
        var okMsg = action.replace(/_/g, " ") + " succeeded for " + wakeName;
        state.notice = { kind: "ok", text: okMsg };
        if (typeof o.onToast === "function") o.onToast(okMsg);
        await loadSnapshot();
      } catch (_) {
        if (!alive) return;
        state.busyWake = "";
        state.notice = { kind: "err", text: "Network error sending wake action." };
        render();
      }
    }

    function scheduleAutoRefresh() {
      if (timer) { clearInterval(timer); timer = null; }
      if (state.autoRefresh) {
        timer = setInterval(function () {
          if (!alive || !document.body.contains(container)) {
            if (timer) { clearInterval(timer); timer = null; }
            return;
          }
          if (!state.busyWake && !state.authError) loadSnapshot();
        }, 15000);
      }
    }

    function renderSummaryStrip(data) {
      var sum = (data && data.summary) || {};
      var health = (data && data.gpu_health) || {};
      var slotsStr = (sum.active_slots !== null && sum.active_slots !== undefined)
        ? (fmtNum(sum.active_slots) + " / " + (sum.total_slots != null ? fmtNum(sum.total_slots) : "8"))
        : "— / —";
      var tpsStr = (sum.prefill_tps != null || sum.decode_tps != null)
        ? (fmtNum(sum.prefill_tps, 1) + " / " + fmtNum(sum.decode_tps, 1))
        : "— / —";
      var wakesStr = sum.enabled_wakes != null
        ? (fmtNum(sum.enabled_wakes) + (sum.total_wakes != null ? " / " + fmtNum(sum.total_wakes) : ""))
        : "—";
      var failingVal = sum.chronic_failing_wakes;
      var failingStr = failingVal != null ? fmtNum(failingVal) : "—";

      var gpuSub = health.status === "ok"
        ? ((health.gpu_name ? health.gpu_name + " · " : "") +
          (health.gpu_util_pct != null ? fmtNum(health.gpu_util_pct) + "% util · " : "") +
          (health.temp_c != null ? fmtNum(health.temp_c) + "°C" : "Prefill / Decode tok/s"))
        : "Prefill / Decode tok/s (unavailable)";

      var slotSub = health.status === "ok" && health.queued_total != null
        ? ("Queued: " + fmtNum(health.queued_total) +
          (health.pending_interactive != null ? " · Interactive: " + fmtNum(health.pending_interactive) : ""))
        : (data && data.gpu_slots && data.gpu_slots.status === "ok" ? "Live inference slot occupancy" : "Telemetry unavailable");

      return el("div", { className: "oaw-wl-strip" }, [
        el("div", { className: "oaw-wl-stat" }, [
          el("div", { className: "oaw-wl-stat-k", text: "Active GPU Slots" }),
          el("div", { className: "oaw-wl-stat-v", text: slotsStr }),
          el("div", { className: "oaw-wl-stat-s", text: slotSub }),
        ]),
        el("div", { className: "oaw-wl-stat" }, [
          el("div", { className: "oaw-wl-stat-k", text: "Prefill / Decode tok/s" }),
          el("div", { className: "oaw-wl-stat-v", text: tpsStr }),
          el("div", { className: "oaw-wl-stat-s", text: gpuSub }),
        ]),
        el("div", { className: "oaw-wl-stat" }, [
          el("div", { className: "oaw-wl-stat-k", text: "Enabled Wakes" }),
          el("div", { className: "oaw-wl-stat-v" + (sum.enabled_wakes != null ? " is-ok" : ""), text: wakesStr }),
          el("div", { className: "oaw-wl-stat-s", text: data && data.wakes && data.wakes.status === "ok" ? "Scheduled awrise routines" : "Wakes unavailable" }),
        ]),
        el("div", { className: "oaw-wl-stat" }, [
          el("div", { className: "oaw-wl-stat-k", text: "Chronic Failing Wakes" }),
          el("div", { className: "oaw-wl-stat-v" + (failingVal != null && failingVal > 0 ? " is-danger" : ""), text: failingStr }),
          el("div", { className: "oaw-wl-stat-s", text: "Consecutive failures >= 3" }),
        ]),
      ]);
    }

    function renderSlotHoldersCard(data) {
      var gs = (data && data.gpu_slots) || { status: "unavailable", slots: [] };
      var slots = Array.isArray(gs.slots) ? gs.slots : [];
      var card = el("section", { className: "oaw-wl-card" }, [
        el("div", { className: "oaw-wl-card-hd" }, [
          el("h3", { className: "oaw-wl-card-title", text: "Live GPU Slot Holders" }),
          el("span", {
            className: "oaw-wl-badge " + (gs.status === "ok" ? "oaw-wl-badge-ok" : "oaw-wl-badge-warn"),
            text: gs.status === "ok" ? (slots.length + " slots") : "unavailable",
          }),
        ]),
      ]);

      if (gs.status !== "ok") {
        card.appendChild(el("div", { className: "oaw-wl-empty", text: gs.error || "Live GPU slot telemetry is unavailable." }));
        return card;
      }
      if (!slots.length) {
        card.appendChild(el("div", { className: "oaw-wl-empty", text: "No active GPU slot holders reported." }));
        return card;
      }

      var tbody = el("tbody", {}, slots.map(function (s) {
        var st = String(s.state || "idle");
        var stBadge = st === "prefill" || st === "decode" || s.is_processing
          ? "oaw-wl-badge oaw-wl-badge-info"
          : "oaw-wl-badge";
        var pct = s.progress_pct != null && Number.isFinite(Number(s.progress_pct))
          ? Math.max(0, Math.min(100, Number(s.progress_pct)))
          : null;
        var fill = el("div", { className: "oaw-wl-bar-fill" });
        fill.style.width = (pct != null ? pct : 0) + "%";
        var src = String(s.source || "—");
        var isAnon = src === "openai_compat";

        return el("tr", {}, [
          el("td", { className: "oaw-wl-mono", text: "#" + fmtNum(s.id) }),
          el("td", {}, [el("span", { className: stBadge, text: st })]),
          el("td", {}, [el("span", { className: "oaw-wl-badge" + (s.is_interactive ? " oaw-wl-badge-ok" : ""), text: s.priority_label || (s.is_interactive ? "interactive" : "normal") })]),
          el("td", { className: "oaw-wl-mono", text: fmtNum(s.n_prompt) }),
          el("td", {}, [
            pct != null
              ? el("div", { className: "oaw-wl-prog" }, [
                  el("div", { className: "oaw-wl-bar" }, [fill]),
                  el("span", { className: "oaw-wl-mono", text: pct.toFixed(0) + "%" }),
                ])
              : el("span", { className: "oaw-wl-mono", text: "—" }),
          ]),
          el("td", { className: "oaw-wl-mono", text: fmtAgeS(s.age_s) }),
          el("td", {}, [
            el("span", { className: isAnon ? "oaw-wl-badge oaw-wl-badge-warn" : "oaw-wl-mono", text: src }),
          ]),
        ]);
      }));

      var tbl = el("table", { className: "oaw-wl-table" }, [
        el("thead", {}, [
          el("tr", {}, [
            el("th", { text: "Slot" }),
            el("th", { text: "State" }),
            el("th", { text: "Priority" }),
            el("th", { text: "Prompt Tok" }),
            el("th", { text: "Progress" }),
            el("th", { text: "Age" }),
            el("th", { text: "Source" }),
          ]),
        ]),
        tbody,
      ]);
      card.appendChild(el("div", { className: "oaw-wl-tscroll" }, [tbl]));
      return card;
    }

    function renderConsumersCard(data) {
      var rl = (data && data.rolling) || { status: "unavailable", by_source: [] };
      var rows = Array.isArray(rl.by_source) ? rl.by_source : [];
      var card = el("section", { className: "oaw-wl-card" }, [
        el("div", { className: "oaw-wl-card-hd" }, [
          el("h3", { className: "oaw-wl-card-title", text: "Top Consumers (Last 15m)" }),
          el("span", {
            className: "oaw-wl-badge " + (rl.status === "ok" ? "oaw-wl-badge-ok" : "oaw-wl-badge-warn"),
            text: rl.status === "ok" ? (rows.length + " sources") : "unavailable",
          }),
        ]),
      ]);

      if (rl.status !== "ok") {
        card.appendChild(el("div", { className: "oaw-wl-empty", text: rl.error || "Rolling 15m consumer telemetry is unavailable." }));
        return card;
      }
      if (!rows.length) {
        card.appendChild(el("div", { className: "oaw-wl-empty", text: "No completed LLM calls recorded in the last 15 minutes." }));
        return card;
      }

      var tbody = el("tbody", {}, rows.map(function (c) {
        var src = String(c.source || "unknown");
        var isAnon = src === "openai_compat";
        return el("tr", {}, [
          el("td", {}, [
            el("span", { className: isAnon ? "oaw-wl-badge oaw-wl-badge-warn" : "oaw-wl-mono", text: src }),
          ]),
          el("td", { className: "oaw-wl-mono", text: fmtNum(c.calls) }),
          el("td", { className: "oaw-wl-mono", text: fmtDurationMs(c.total_ms) }),
          el("td", { className: "oaw-wl-mono", text: fmtDurationMs(c.avg_ms) }),
          el("td", { className: "oaw-wl-mono", text: fmtNum(c.errors) }),
          el("td", { className: "oaw-wl-mono", text: c.share_pct != null ? (Number(c.share_pct).toFixed(1) + "%") : "—" }),
          el("td", { className: "oaw-wl-why", text: Array.isArray(c.models) && c.models.length ? c.models.join(", ") : "—" }),
        ]);
      }));

      var tbl = el("table", { className: "oaw-wl-table" }, [
        el("thead", {}, [
          el("tr", {}, [
            el("th", { text: "Source" }),
            el("th", { text: "Calls" }),
            el("th", { text: "Total Wall-Time" }),
            el("th", { text: "Avg Latency" }),
            el("th", { text: "Errors" }),
            el("th", { text: "Share" }),
            el("th", { text: "Models" }),
          ]),
        ]),
        tbody,
      ]);
      card.appendChild(el("div", { className: "oaw-wl-tscroll" }, [tbl]));
      return card;
    }

    function renderWakesCard(data) {
      var wk = (data && data.wakes) || { status: "unavailable", items: [] };
      var items = Array.isArray(wk.items) ? wk.items : [];
      var q = state.search.trim().toLowerCase();
      var filtered = items.filter(function (w) {
        if (state.filter === "llm" && !isLlmWake(w)) return false;
        if (state.filter === "failing" && (w.consecutive_failures == null || w.consecutive_failures < 3)) return false;
        if (state.filter === "enabled" && !w.enabled) return false;
        if (state.filter === "disabled" && w.enabled) return false;
        if (q) {
          var hay = (String(w.name || "") + " " + String(w.executor || "") + " " + String(w.last_why || "")).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });

      var card = el("section", { className: "oaw-wl-card" }, [
        el("div", { className: "oaw-wl-card-hd" }, [
          el("h3", { className: "oaw-wl-card-title", text: "Scheduled Routines (awrise wakes)" }),
          el("span", {
            className: "oaw-wl-badge " + (wk.status === "ok" ? "oaw-wl-badge-ok" : "oaw-wl-badge-warn"),
            text: wk.status === "ok" ? (filtered.length + " / " + items.length) : "unavailable",
          }),
        ]),
      ]);

      var filterDefs = [
        { id: "all", label: "All" },
        { id: "llm", label: "LLM Sessions" },
        { id: "failing", label: "Failing >=3" },
        { id: "enabled", label: "Enabled" },
        { id: "disabled", label: "Disabled" },
      ];
      var searchInput = el("input", {
        type: "search",
        className: "oaw-wl-input oaw-wl-search",
        placeholder: "Filter wakes...",
        "aria-label": "Filter scheduled routines",
        value: state.search,
        onInput: function (ev) {
          state.search = ev.target.value;
          render();
        },
      });
      card.appendChild(el("div", { className: "oaw-wl-filters" }, filterDefs.map(function (f) {
        return el("button", {
          type: "button",
          className: "oaw-wl-pill" + (state.filter === f.id ? " is-on" : ""),
          text: f.label,
          onClick: function () { state.filter = f.id; render(); },
        });
      }).concat([searchInput])));

      if (wk.status !== "ok") {
        card.appendChild(el("div", { className: "oaw-wl-empty", text: wk.error || "Scheduled awrise wakes are unavailable." }));
        return card;
      }
      if (!filtered.length) {
        card.appendChild(el("div", { className: "oaw-wl-empty", text: "No scheduled routines match the current filter." }));
        return card;
      }

      var tbody = el("tbody", {}, filtered.map(function (w) {
        var fails = w.consecutive_failures;
        var isChronic = fails != null && fails >= 3;
        var validName = WAKE_NAME_RE.test(String(w.name || ""));
        var isBusy = Boolean(state.busyWake);

        var toggleAction = w.enabled ? "pause_wake" : "resume_wake";
        var toggleLabel = w.enabled ? "Pause" : "Resume";
        var toggleCls = w.enabled ? "oaw-wl-btn oaw-wl-btn-xs oaw-wl-btn-warn" : "oaw-wl-btn oaw-wl-btn-xs oaw-wl-btn-ok";

        return el("tr", {}, [
          el("td", { className: "oaw-wl-mono", text: w.name }),
          el("td", {}, [el("span", { className: "oaw-wl-badge", text: w.executor || "—" })]),
          el("td", { className: "oaw-wl-mono", text: w.every || "—" }),
          el("td", {}, [
            el("span", {
              className: "oaw-wl-badge " + (w.enabled ? "oaw-wl-badge-ok" : ""),
              text: w.enabled ? (w.last_state || "enabled") : "paused",
            }),
          ]),
          el("td", {}, [
            el("span", {
              className: "oaw-wl-badge" + (isChronic ? " oaw-wl-badge-err" : ""),
              text: fmtNum(fails),
            }),
          ]),
          el("td", { className: "oaw-wl-why", title: w.last_why || "", text: w.last_why || "—" }),
          el("td", {}, [
            el("div", { className: "oaw-wl-row-acts" }, [
              el("button", {
                type: "button",
                className: toggleCls,
                disabled: !validName || isBusy,
                text: state.busyWake === w.name + ":" + toggleAction ? "…" : toggleLabel,
                onClick: function () { runWakeAction(toggleAction, w.name); },
              }),
              el("button", {
                type: "button",
                className: "oaw-wl-btn oaw-wl-btn-xs",
                disabled: !validName || isBusy,
                text: state.busyWake === w.name + ":run_wake_now" ? "…" : "Run Now",
                onClick: function () { runWakeAction("run_wake_now", w.name); },
              }),
            ]),
          ]),
        ]);
      }));

      var tbl = el("table", { className: "oaw-wl-table" }, [
        el("thead", {}, [
          el("tr", {}, [
            el("th", { text: "Wake" }),
            el("th", { text: "Executor" }),
            el("th", { text: "Cadence" }),
            el("th", { text: "State" }),
            el("th", { text: "Fails" }),
            el("th", { text: "Last Why" }),
            el("th", { text: "Controls" }),
          ]),
        ]),
        tbody,
      ]);
      card.appendChild(el("div", { className: "oaw-wl-tscroll" }, [tbl]));
      return card;
    }

    function render() {
      if (!alive) return;
      var root = el("div", {
        className: "oaw-wl" + (o.compact ? " is-compact" : ""),
        "data-workloads-marker": MARKER,
      });

      var statusBadgeText = state.loading
        ? "Loading…"
        : state.authError
          ? (state.httpStatus === 401 ? "Sign In Required" : "Owner Only")
          : (state.data && state.data.status === "ok" ? "Live" : "Unavailable");
      var statusBadgeCls = state.loading
        ? "oaw-wl-badge"
        : state.authError
          ? "oaw-wl-badge oaw-wl-badge-err"
          : (state.data && state.data.status === "ok" ? "oaw-wl-badge oaw-wl-badge-ok" : "oaw-wl-badge oaw-wl-badge-warn");

      root.appendChild(el("div", { className: "oaw-wl-head" }, [
        el("div", { className: "oaw-wl-title-wrap" }, [
          el("div", { className: "oaw-wl-title-row" }, [
            el("h2", { className: "oaw-wl-title", text: "Workloads & Routines" }),
            el("span", { className: statusBadgeCls, text: statusBadgeText }),
          ]),
          el("p", {
            className: "oaw-wl-sub",
            text: "Live GPU slot holders, 15m rolling consumers, and awrise scheduled wakes.",
          }),
        ]),
        el("div", { className: "oaw-wl-actions" }, [
          el("button", {
            type: "button",
            className: "oaw-wl-btn",
            disabled: state.loading,
            text: state.loading ? "Refreshing…" : "↻ Refresh",
            onClick: function () { loadSnapshot(); },
          }),
          el("button", {
            type: "button",
            className: "oaw-wl-btn",
            text: state.autoRefresh ? "Auto: 15s" : "Auto: Off",
            onClick: function () {
              state.autoRefresh = !state.autoRefresh;
              scheduleAutoRefresh();
              render();
            },
          }),
          el("a", {
            className: "oaw-wl-btn oaw-wl-btn-pri",
            href: (state.data && state.data.deep_link) || DEEP_LINK_URL,
            target: "_blank",
            rel: "noopener noreferrer",
            text: "aitherium.com/workspace/ops ↗",
          }),
        ]),
      ]));

      if (state.notice) {
        root.appendChild(el("div", {
          className: "oaw-wl-toast " + (state.notice.kind === "ok" ? "is-ok" : "is-err"),
          role: "status",
          text: state.notice.text,
        }));
      }

      if (state.authError) {
        var authBanner = el("div", { className: "oaw-wl-banner is-err", role: "alert" }, [
          el("div", { className: "oaw-wl-banner-title", text: state.httpStatus === 401 ? "Owner Sign-In Required" : "Access Denied (Owner / Site Admin Only)" }),
          el("div", { className: "oaw-wl-banner-body", text: state.authError }),
          el("div", { className: "oaw-wl-actions" }, [
            state.httpStatus === 401 && typeof o.onSignIn === "function"
              ? el("button", { type: "button", className: "oaw-wl-btn oaw-wl-btn-pri", text: "Sign In", onClick: o.onSignIn })
              : null,
            el("a", {
              className: "oaw-wl-btn",
              href: DEEP_LINK_URL,
              target: "_blank",
              rel: "noopener noreferrer",
              text: "Open aitherium.com/workspace/ops ↗",
            }),
          ]),
        ]);
        root.appendChild(authBanner);
        container.textContent = "";
        container.appendChild(root);
        return;
      }

      if (state.data && state.data.status === "unavailable") {
        var tokenInput = el("input", {
          type: "password",
          className: "oaw-wl-input",
          placeholder: "Paste AitherIdentity Bearer token (in-memory only, never saved)",
          "aria-label": "AitherIdentity Bearer token",
          value: ephemeralBearer,
        });
        var tokenForm = el("form", {
          className: "oaw-wl-token-row",
          onSubmit: function (ev) {
            ev.preventDefault();
            ephemeralBearer = tokenInput.value.trim();
            state.showTokenBox = false;
            loadSnapshot();
          },
        }, [
          tokenInput,
          el("button", { type: "submit", className: "oaw-wl-btn oaw-wl-btn-pri", text: "Connect Live" }),
          ephemeralBearer
            ? el("button", {
                type: "button",
                className: "oaw-wl-btn",
                text: "Clear Token",
                onClick: function () {
                  ephemeralBearer = "";
                  loadSnapshot();
                },
              })
            : null,
        ]);

        root.appendChild(el("div", { className: "oaw-wl-banner is-warn", role: "status" }, [
          el("div", { className: "oaw-wl-banner-title", text: "Live Telemetry Unavailable" }),
          el("div", { className: "oaw-wl-banner-body", text: state.data.error || "Upstream workloads origin is unreachable. Zero placeholder metrics are shown." }),
          el("div", { className: "oaw-wl-actions" }, [
            el("a", {
              className: "oaw-wl-btn oaw-wl-btn-pri",
              href: state.data.deep_link || DEEP_LINK_URL,
              target: "_blank",
              rel: "noopener noreferrer",
              text: "Open full console on aitherium.com/workspace/ops ↗",
            }),
            state.data.auth_required_upstream
              ? el("button", {
                  type: "button",
                  className: "oaw-wl-btn",
                  text: state.showTokenBox ? "Hide Token Input" : "Attach AitherIdentity Token",
                  onClick: function () { state.showTokenBox = !state.showTokenBox; render(); },
                })
              : null,
          ]),
          state.showTokenBox ? tokenForm : null,
        ]));
      }

      root.appendChild(renderSummaryStrip(state.data));
      root.appendChild(renderSlotHoldersCard(state.data));
      root.appendChild(renderConsumersCard(state.data));
      root.appendChild(renderWakesCard(state.data));

      container.textContent = "";
      container.appendChild(root);
    }

    scheduleAutoRefresh();
    loadSnapshot();

    return {
      refresh: loadSnapshot,
      unmount: function () {
        alive = false;
        if (timer) { clearInterval(timer); timer = null; }
      },
    };
  }

  window.OpenAWWorkloadsPanel = {
    MARKER: MARKER,
    DEEP_LINK_URL: DEEP_LINK_URL,
    mount: mount,
  };
})();
