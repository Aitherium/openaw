// openAW Workspace Swarms, Company Brain, Digital Twins & Company Rooms
// Guided step-by-step wizards with sensible defaults, monochrome SVG icons,
// Aitherium Obsidian + Daylight semantic tokens, and strict CSP compliance.
(function () {
  "use strict";

  var STYLE_ID = "openaw-workspace-swarms-css";
  var SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === undefined || v === null || v === false) return;
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "style" && typeof v === "string") node.setAttribute("style", v);
        else if (k.slice(0, 2) === "on" && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === "value") node.value = String(v);
        else if (k === "checked") node.checked = Boolean(v);
        else if (k === "disabled") node.disabled = Boolean(v);
        else if (k === "selected") node.selected = Boolean(v);
        else node.setAttribute(k, v === true ? "" : String(v));
      });
    }
    if (children !== undefined && children !== null) {
      var list = Array.isArray(children) ? children : [children];
      list.forEach(function (ch) {
        if (ch === undefined || ch === null || ch === false) return;
        if (typeof ch === "string" || typeof ch === "number") {
          node.appendChild(document.createTextNode(String(ch)));
        } else {
          node.appendChild(ch);
        }
      });
    }
    return node;
  }

  function svgIcon(kind, size) {
    var s = size || 15;
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", String(s));
    svg.setAttribute("height", String(s));
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("wss-ic");

    function add(tag, a) {
      var n = document.createElementNS(SVG_NS, tag);
      Object.keys(a).forEach(function (k) { n.setAttribute(k, String(a[k])); });
      svg.appendChild(n);
    }

    if (kind === "video") {
      add("rect", { x: 2, y: 6, width: 14, height: 12, rx: 2 });
      add("path", { d: "M16 10l6-3v10l-6-3z" });
    } else if (kind === "screen") {
      add("rect", { x: 2, y: 4, width: 20, height: 13, rx: 2 });
      add("path", { d: "M8 21h8M12 17v4" });
    } else if (kind === "user") {
      add("circle", { cx: 12, cy: 8, r: 4 });
      add("path", { d: "M5 20a7 7 0 0 1 14 0" });
    } else if (kind === "bot") {
      add("rect", { x: 4, y: 7, width: 16, height: 12, rx: 3 });
      add("path", { d: "M12 3v4M9 12h.01M15 12h.01M9 16h6" });
    } else if (kind === "pin") {
      add("path", { d: "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a2 2 0 0 1 2-2H7a2 2 0 0 1 2 2z" });
    } else if (kind === "shield") {
      add("path", { d: "M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z" });
      add("path", { d: "M9.5 12.5l1.7 1.7 3.6-3.7" });
    } else if (kind === "plus") {
      add("path", { d: "M12 5v14M5 12h14" });
    } else if (kind === "check") {
      add("path", { d: "M5 13l4 4L19 7" });
    } else if (kind === "copy") {
      add("rect", { x: 9, y: 9, width: 11, height: 11, rx: 2 });
      add("path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" });
    } else if (kind === "spark") {
      add("path", { d: "M13 2L4 14h7l-1 8 9-12h-7l1-8z" });
    } else if (kind === "brain") {
      add("circle", { cx: 12, cy: 12, r: 9 });
      add("path", { d: "M12 3v18M3 12h18" });
    } else if (kind === "link") {
      add("path", { d: "M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11 4.93" });
      add("path", { d: "M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 1 0 7.07 7.07L13 19.07" });
    } else if (kind === "lock") {
      add("rect", { x: 5, y: 11, width: 14, height: 10, rx: 2 });
      add("path", { d: "M8 11V7a4 4 0 0 1 8 0v4" });
    } else if (kind === "search") {
      add("circle", { cx: 11, cy: 11, r: 7 });
      add("path", { d: "M21 21l-4.35-4.35" });
    } else if (kind === "stop") {
      add("rect", { x: 6, y: 6, width: 12, height: 12, rx: 2 });
    } else if (kind === "package") {
      add("path", { d: "M12 2l9 4.5v11L12 22l-9-4.5v-11L12 2z" });
      add("path", { d: "M12 11l9-4.5M12 11v11M12 11L3 6.5" });
    } else if (kind === "chevron") {
      add("path", { d: "M6 9l6 6 6-6" });
    } else if (kind === "calendar") {
      add("rect", { x: 3, y: 4, width: 18, height: 18, rx: 2 });
      add("path", { d: "M16 2v4M8 2v4M3 10h18" });
    } else if (kind === "users") {
      add("circle", { cx: 9, cy: 8, r: 3.5 });
      add("path", { d: "M2.5 20a6.5 6.5 0 0 1 13 0" });
      add("circle", { cx: 17, cy: 9, r: 2.5 });
      add("path", { d: "M17 14c2.8 0 5 1.8 5 6" });
    } else {
      add("circle", { cx: 12, cy: 12, r: 4 });
    }
    return svg;
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".wss{padding:20px 22px 40px;max-width:1120px;margin:0 auto;color:var(--ink)}",
      ".wss-ic{flex:none;display:inline-block;vertical-align:middle}",
      ".wss-topbar{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;padding-bottom:14px;margin-bottom:16px;border-bottom:1px solid var(--line)}",
      ".wss-topbar-title{display:flex;align-items:center;gap:10px;min-width:0}",
      ".wss-title{margin:0;font-size:18px;font-weight:750;letter-spacing:-.02em;color:var(--ink)}",
      ".wss-sub{margin:4px 0 0;color:var(--muted);font-size:13px;line-height:1.5;max-width:66ch}",
      ".wss-pillbar{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:18px;padding:4px;border-radius:10px;background:var(--sheet);border:1px solid var(--line)}",
      ".wss-pill{border:1px solid transparent;background:transparent;color:var(--muted);border-radius:8px;padding:7px 12px;font-size:12.5px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:color .14s,background .14s,border-color .14s}",
      ".wss-pill:hover{color:var(--ink);background:var(--hover)}",
      ".wss-pill.on{background:var(--paper);color:var(--ink);border-color:var(--line);box-shadow:0 1px 2px rgba(0,0,0,.18)}",
      ".wss-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}",
      ".wss-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}",
      ".wss-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}",
      ".wss-stage-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:14px}",
      "@media(max-width:900px){.wss-grid-2,.wss-grid-3,.wss-stage-grid{grid-template-columns:1fr}}",
      ".wss-card{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px}",
      ".wss-card-active{border-color:var(--accent)}",
      ".wss-card-click{cursor:pointer;text-align:left;width:100%;font:inherit;transition:border-color .14s,background .14s}",
      ".wss-card-click:hover{border-color:var(--accent);background:var(--hover)}",
      ".wss-card h4{margin:0;font-size:14.5px;font-weight:700;color:var(--ink);letter-spacing:-.01em}",
      ".wss-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}",
      ".wss-between{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}",
      ".wss-badge{font:600 11px var(--mono);padding:3px 8px;border-radius:999px;border:1px solid var(--line);background:var(--sheet);color:var(--muted);white-space:nowrap;display:inline-flex;align-items:center;gap:5px}",
      ".wss-badge-ok{color:var(--accent,#38BDF8);border-color:var(--accent-line,rgba(56,189,248,.42));background:var(--accent-soft,rgba(56,189,248,.14))}",
      ".wss-badge-warn{color:#FBBF24;border-color:rgba(251,191,36,.35);background:rgba(251,191,36,.10)}",
      ".wss-badge-err{color:#FCA5A5;border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.12)}",
      ".wss-badge-obs{color:var(--accent);border-color:var(--line);background:var(--accent-soft,color-mix(in srgb,var(--accent) 12%,transparent))}",
      ".wss-badge-patch{color:#34D399;border-color:rgba(52,211,153,.35);background:rgba(52,211,153,.10)}",
      ".wss-badge-claim{color:#C084FC;border-color:rgba(192,132,252,.35);background:rgba(192,132,252,.10)}",
      ".wss-btn{background:var(--accent);color:var(--on-accent);border:1px solid var(--accent);border-radius:9px;padding:8px 14px;font-size:12.5px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:opacity .14s}",
      ".wss-btn:hover{opacity:.92}",
      ".wss-btn:disabled{opacity:.5;cursor:not-allowed}",
      ".wss-btn-sec{background:var(--sheet);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:7px 12px;font-size:12.5px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:border-color .14s,background .14s}",
      ".wss-btn-sec:hover{border-color:var(--accent);background:var(--hover)}",
      ".wss-btn-sec.is-on{border-color:var(--accent);background:var(--accent-soft,color-mix(in srgb,var(--accent) 12%,transparent));color:var(--ink)}",
      ".wss-btn-ghost{background:transparent;color:var(--muted);border:1px solid transparent;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px}",
      ".wss-btn-ghost:hover{color:var(--ink);background:var(--hover)}",
      ".wss-btn-danger{background:rgba(239,68,68,.12);color:#FCA5A5;border:1px solid rgba(239,68,68,.35);border-radius:9px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px}",
      ".wss-input,.wss-select,.wss-textarea{background:var(--sheet);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:8px 11px;font-size:13px;min-width:140px;flex:1;font-family:inherit}",
      ".wss-textarea{min-height:68px;resize:vertical;width:100%}",
      ".wss-label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:600;color:var(--muted);flex:1;min-width:180px}",
      ".wss-notice{padding:10px 14px;border-radius:10px;margin-bottom:14px;font-size:12.5px;background:var(--sheet);border:1px solid var(--accent);color:var(--ink);display:flex;justify-content:space-between;align-items:center;gap:10px}",
      ".wss-notice-err{border-color:rgba(239,68,68,.55);background:rgba(239,68,68,.10);color:#FECACA}",
      ".wss-code{margin:0;padding:11px 13px;border-radius:9px;background:var(--sheet);border:1px solid var(--line);font:11.5px/1.5 var(--mono);color:var(--ink);overflow-x:auto;white-space:pre-wrap;word-break:break-word}",
      ".wss-sec{margin-bottom:16px}",
      ".wss-sec-title{margin:0 0 8px;font-size:11px;font-family:var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}",
      ".wss-wizard{background:var(--paper);border:1px solid var(--accent);border-radius:14px;padding:18px 20px;margin-bottom:18px;display:flex;flex-direction:column;gap:14px}",
      ".wss-wiz-steps{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".wss-wiz-step{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--muted)}",
      ".wss-wiz-step.on{color:var(--ink)}",
      ".wss-wiz-step.done{color:var(--accent)}",
      ".wss-wiz-num{width:20px;height:20px;border-radius:999px;border:1px solid var(--line);background:var(--sheet);display:inline-flex;align-items:center;justify-content:center;font:700 11px var(--mono)}",
      ".wss-wiz-step.on .wss-wiz-num{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}",
      ".wss-wiz-step.done .wss-wiz-num{border-color:var(--accent);color:var(--accent)}",
      ".wss-wiz-sep{width:18px;height:1px;background:var(--line)}",
      ".wss-preset{background:var(--sheet);border:1px solid var(--line);border-radius:11px;padding:13px 14px;cursor:pointer;text-align:left;display:flex;flex-direction:column;gap:6px;font:inherit;color:var(--ink);transition:border-color .14s,background .14s}",
      ".wss-preset:hover{border-color:var(--accent);background:var(--hover)}",
      ".wss-preset.on{border-color:var(--accent);background:var(--accent-soft,color-mix(in srgb,var(--accent) 10%,transparent))}",
      ".wss-preset strong{font-size:13.5px;color:var(--ink)}",
      ".wss-preset span{font-size:12px;color:var(--muted);line-height:1.4}",
      ".wss-avatar-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:10px}",
      ".wss-avatar-tile{border:1px solid var(--line);border-radius:10px;padding:12px 10px;background:var(--sheet);display:flex;flex-direction:column;gap:7px;align-items:center;text-align:center}",
      ".wss-avatar-orb{width:46px;height:46px;border-radius:50%;border:1.5px solid var(--accent);display:flex;align-items:center;justify-content:center;background:var(--paper);color:var(--accent);font:700 14px var(--mono)}",
      ".wss-video{width:100%;max-height:260px;border-radius:10px;background:#050608;border:1px solid var(--line);object-fit:cover}",
      ".wss-xr-board{position:relative;min-height:250px;border-radius:10px;border:1px solid var(--line);background:var(--sheet);padding:12px;overflow:hidden;display:flex;flex-direction:column;gap:10px}",
      ".wss-xr-pins{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}",
      ".wss-xr-pin{padding:9px 10px;border-radius:8px;border:1px solid var(--line);background:var(--paper);font-size:12px;color:var(--ink);display:flex;flex-direction:column;gap:3px}",
      ".wss-call-dock{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px;border-radius:12px;background:var(--paper);border:1px solid var(--line)}",
      ".wss-drawer{padding:12px 14px;border-radius:10px;background:var(--sheet);border:1px solid var(--line);display:flex;flex-direction:column;gap:10px}",
      ".wss-gist{padding:11px 13px;border-radius:10px;border:1px solid var(--line);background:var(--sheet);display:flex;flex-direction:column;gap:6px}",
      ".wss-gist-stale{opacity:.55;border-style:dashed}",
      ".wss-gist-stale .wss-gist-sum{text-decoration:line-through}",
      ".wss-gist-sum{font-size:13px;line-height:1.45;color:var(--ink)}",
      ".wss-gist-ev{font:11.5px/1.4 var(--mono);color:var(--muted)}",
      ".wss-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:14px}",
      "@media(max-width:760px){.wss-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      ".wss-kpi{padding:11px 13px;border-radius:10px;background:var(--sheet);border:1px solid var(--line)}",
      ".wss-kpi b{display:block;font:700 17px var(--mono);color:var(--ink)}",
      ".wss-kpi span{font-size:11.5px;color:var(--muted)}",
      ".wss-empty{padding:22px 16px;border-radius:12px;border:1px dashed var(--line);color:var(--muted);font-size:13px;text-align:center}",
    ].join("\n");
    document.head.appendChild(el("style", { id: STYLE_ID, text: css }));
  }

  async function apiJson(path, opts) {
    var o = Object.assign({ credentials: "same-origin" }, opts || {});
    var method = String(o.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      o.headers = Object.assign({ "x-openaw-csrf": "1" }, o.headers || {});
    }
    var res = await fetch(path, o);
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var msg = (data && data.error && data.error.message) || (typeof data.error === "string" ? data.error : "") || ("HTTP " + res.status);
      throw new Error(msg);
    }
    return data;
  }

  function defaultNextSlotLocal() {
    var d = new Date();
    d.setSeconds(0, 0);
    var rem = d.getMinutes() % 30;
    d.setMinutes(d.getMinutes() + (30 - rem));
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function formatShortEventTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || "");
    try {
      return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    } catch (_) {
      return d.toISOString().slice(0, 16).replace("T", " ");
    }
  }

  function copyText(text, notify, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { notify(okMsg || "Copied to clipboard.", false); },
        function () { notify("Copy failed — select text manually.", true); }
      );
    } else {
      notify("Select and copy the snippet above.", false);
    }
  }

  function kindBadgeClass(kind) {
    if (kind === "OBSERVED") return "wss-badge wss-badge-obs";
    if (kind === "PATCH_SUMMARY" || kind === "RECEIPT") return "wss-badge wss-badge-patch";
    if (kind === "FAIL") return "wss-badge wss-badge-err";
    if (kind === "CLAIM") return "wss-badge wss-badge-claim";
    return "wss-badge";
  }

  function privacyLabel(mode) {
    if (mode === "strict_local") return "Strict Local ($0)";
    if (mode === "hybrid_burst") return "Hybrid Burst";
    return "Managed Cloud";
  }

  function wizardStepsBar(steps, curStep) {
    var nodes = [];
    steps.forEach(function (label, idx) {
      var num = idx + 1;
      var cls = "wss-wiz-step" + (num === curStep ? " on" : num < curStep ? " done" : "");
      if (idx > 0) nodes.push(el("span", { className: "wss-wiz-sep" }));
      nodes.push(el("span", { className: cls }, [
        el("span", { className: "wss-wiz-num", text: num < curStep ? "✓" : String(num) }),
        el("span", { text: label }),
      ]));
    });
    return el("div", { className: "wss-wiz-steps" }, nodes);
  }

  function mountSwarmsCompute(container, opts) {
    ensureStyles();
    var slug = String((opts && opts.slug) || "openaw").toLowerCase();
    var projectName = (opts && opts.projectName) || slug;
    var focusedRoom = Boolean(opts && opts.focusedRoom);

    var st = {
      subtab: (opts && opts.initialSubtab) || (focusedRoom ? "rooms" : "swarms"),
      loading: true,
      data: null,
      selectedSwarmId: "",
      grepQuery: "",
      grepResults: null,
      unfolded: {},
      selectedRoomId: (opts && opts.initialRoomId) || null,
      auditReport: null,
      localCamStream: null,
      localScreenStream: null,
      rtc: {
        active: false,
        connecting: false,
        roomId: "",
        sessionId: "",
        pc: null,
        micMuted: false,
        camMuted: false,
        screenTransceiver: null,
        pollTimer: null,
        hbTimer: null,
        subscribedKeys: {},
        remotePeers: {},
        statusText: "",
      },
      pairing: null,
      notice: "",
      noticeErr: false,
      busy: false,

      // Guided Wizard states (all with sensible defaults)
      roomWizOpen: Boolean(opts && opts.startWizard),
      roomWizStep: 1,
      roomWizPreset: "standup",
      roomWizTitle: projectName + " Standup",
      roomWizMode: "avatar_webcam",
      roomWizScene: "darkmatter-boardroom",
      roomWizHumanGate: true,
      roomWizAddCal: true,
      roomWizStartsAt: defaultNextSlotLocal(),
      roomWizDurationMin: 30,
      roomWizInvitees: [],
      roomWizInvQ: "",
      roomWizInvRemote: [],
      roomWizGuestLabel: "",
      roomPinOpen: false,
      roomTwinOpen: false,
      roomInviteOpen: false,
      roomCalOpen: false,
      roomSecOpen: false,
      profiles: [],
      wsMembers: [],
      roomEvents: [],
      roomLastEventId: "",

      swarmWizOpen: false,
      swarmWizStep: 1,
      swarmWizTpl: "",
      swarmWizTitle: "",
      swarmWizGoal: "",
      swarmResearchOpen: false,
      swarmPostOpen: false,

      cogClient: "claude",
      cogView: "memories",
      cogAddOpen: false,

      twinWizOpen: false,
      twinWizStep: 1,
      twinWizPreset: "aither",
      twinWizHandle: "",
      twinWizDisplay: "",
      twinWizRuntime: "aither",
      twinWizMode: "digital_twin",
      twinWizPersona: "",
      a2aOpen: false,

      nodeHw: "aitherzeal-35b",
      nodeOs: "windows",
      nodeWizStep: 1,
      nodeWizOpen: false,
    };

    async function rtcLeaveCall(silent) {
      var r = st.rtc;
      if (r.pollTimer) { clearInterval(r.pollTimer); r.pollTimer = null; }
      if (r.hbTimer) { clearInterval(r.hbTimer); r.hbTimer = null; }
      var oldRoom = r.roomId;
      var oldSess = r.sessionId;
      r.active = false;
      r.connecting = false;
      r.roomId = "";
      r.sessionId = "";
      r.micMuted = false;
      r.camMuted = false;
      r.screenTransceiver = null;
      r.subscribedKeys = {};
      r.remotePeers = {};
      r.statusText = "";
      if (r.pc) {
        try { r.pc.close(); } catch (_) {}
        r.pc = null;
      }
      if (st.localCamStream) {
        st.localCamStream.getTracks().forEach(function (t) { try { t.stop(); } catch (_) {} });
        st.localCamStream = null;
      }
      if (st.localScreenStream) {
        st.localScreenStream.getTracks().forEach(function (t) { try { t.stop(); } catch (_) {} });
        st.localScreenStream = null;
      }
      if (oldRoom && oldSess) {
        fetch("/api/rtc/rooms/" + encodeURIComponent(oldRoom) + "/sessions/" + encodeURIComponent(oldSess), {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "x-openaw-csrf": "1" },
        }).catch(function () {});
      }
      if (!silent) notify("Left live Realtime call.", false);
      render();
    }

    async function rtcSyncPeers() {
      var r = st.rtc;
      if (!r.active || !r.pc || !r.roomId || !r.sessionId) return;
      try {
        var res = await apiJson("/api/rtc/rooms/" + encodeURIComponent(r.roomId) + "/peers");
        var peers = Array.isArray(res.peers) ? res.peers : [];
        var activePeerIds = {};
        var toPull = [];
        var pullPeerMap = [];
        peers.forEach(function (peer) {
          if (!peer || !peer.sessionId || peer.sessionId === r.sessionId) return;
          activePeerIds[peer.sessionId] = true;
          if (!r.remotePeers[peer.sessionId]) {
            r.remotePeers[peer.sessionId] = {
              sessionId: peer.sessionId,
              displayName: peer.displayName || peer.login || "Teammate",
              login: peer.login || "",
              stream: new MediaStream(),
            };
          }
          (peer.tracks || []).forEach(function (tr) {
            if (!tr || !tr.trackName) return;
            var key = peer.sessionId + "::" + tr.trackName;
            if (!r.subscribedKeys[key]) {
              r.subscribedKeys[key] = true;
              toPull.push({ location: "remote", sessionId: peer.sessionId, trackName: tr.trackName });
              pullPeerMap.push({ key: key, sessionId: peer.sessionId });
            }
          });
        });
        Object.keys(r.remotePeers).forEach(function (sid) {
          if (!activePeerIds[sid]) delete r.remotePeers[sid];
        });
        if (!toPull.length) return;

        var pullRes = await apiJson(
          "/api/rtc/rooms/" + encodeURIComponent(r.roomId) + "/sessions/" + encodeURIComponent(r.sessionId) + "/tracks/new",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ tracks: toPull }),
          }
        );
        var returnedTracks = Array.isArray(pullRes.tracks) ? pullRes.tracks : [];
        returnedTracks.forEach(function (rt, idx) {
          if (rt && rt.mid && pullPeerMap[idx]) {
            r.midToPeer = r.midToPeer || {};
            r.midToPeer[String(rt.mid)] = pullPeerMap[idx].sessionId;
          }
        });
        if (pullRes.requiresImmediateRenegotiation && pullRes.sessionDescription && pullRes.sessionDescription.type === "offer") {
          await r.pc.setRemoteDescription(new RTCSessionDescription(pullRes.sessionDescription));
          await r.pc.setLocalDescription(await r.pc.createAnswer());
          await apiJson(
            "/api/rtc/rooms/" + encodeURIComponent(r.roomId) + "/sessions/" + encodeURIComponent(r.sessionId) + "/renegotiate",
            {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ sessionDescription: { type: "answer", sdp: r.pc.localDescription.sdp } }),
            }
          );
        }
        render();
      } catch (_) {}
    }

    async function rtcJoinCall(roomId) {
      var r = st.rtc;
      if (r.connecting) return;
      if (r.active) {
        await rtcLeaveCall(false);
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof RTCPeerConnection === "undefined") {
        return notify("WebRTC camera/mic is not available in this browser.", true);
      }
      r.connecting = true;
      r.statusText = "Connecting to Cloudflare Realtime SFU...";
      render();
      try {
        var cfg = await apiJson("/api/rtc/config");
        if (!cfg || !cfg.enabled) {
          throw new Error("Cloudflare Realtime SFU is not enabled on this server.");
        }
        var stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        } catch (_) {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
        }
        st.localCamStream = stream;

        var pc = new RTCPeerConnection({
          iceServers: cfg.iceServers || [{ urls: "stun:stun.cloudflare.com:3478" }],
          bundlePolicy: "max-bundle",
        });
        r.pc = pc;
        r.midToPeer = {};
        r.remotePeers = {};
        r.subscribedKeys = {};

        pc.ontrack = function (ev) {
          var mid = ev.transceiver ? String(ev.transceiver.mid || "") : "";
          var peerSid = (r.midToPeer && r.midToPeer[mid]) || "remote";
          if (!r.remotePeers[peerSid]) {
            r.remotePeers[peerSid] = { sessionId: peerSid, displayName: "Teammate", login: "", stream: new MediaStream() };
          }
          r.remotePeers[peerSid].stream.addTrack(ev.track);
          render();
        };

        var transceivers = stream.getTracks().map(function (track) {
          return pc.addTransceiver(track, { direction: "sendonly" });
        });

        await pc.setLocalDescription(await pc.createOffer());
        var sessRes = await apiJson("/api/rtc/rooms/" + encodeURIComponent(roomId) + "/sessions/new", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionDescription: { type: "offer", sdp: pc.localDescription.sdp } }),
        });
        await pc.setRemoteDescription(new RTCSessionDescription(sessRes.sessionDescription));

        await new Promise(function (resolve, reject) {
          if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") return resolve();
          var done = false;
          var t = setTimeout(function () { if (!done) { done = true; reject(new Error("WebRTC connect timeout")); } }, 8000);
          pc.addEventListener("iceconnectionstatechange", function () {
            if (!done && (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed")) {
              done = true;
              clearTimeout(t);
              resolve();
            }
          });
        });

        var trackObjects = transceivers.map(function (tr) {
          return { location: "local", mid: tr.mid, trackName: tr.sender.track.id };
        });
        var trackMeta = transceivers.map(function (tr) {
          return { trackName: tr.sender.track.id, kind: tr.sender.track.kind, source: "camera" };
        });

        await pc.setLocalDescription(await pc.createOffer());
        var pubRes = await apiJson(
          "/api/rtc/rooms/" + encodeURIComponent(roomId) + "/sessions/" + encodeURIComponent(sessRes.sessionId) + "/tracks/new",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sessionDescription: { type: "offer", sdp: pc.localDescription.sdp },
              tracks: trackObjects,
              trackMeta: trackMeta,
            }),
          }
        );
        if (pubRes.sessionDescription) {
          await pc.setRemoteDescription(new RTCSessionDescription(pubRes.sessionDescription));
        }

        r.active = true;
        r.connecting = false;
        r.roomId = roomId;
        r.sessionId = sessRes.sessionId;
        r.statusText = "Live on Cloudflare Realtime SFU";
        notify("Connected to live Realtime call (Cloudflare SFU).", false);
        render();

        await rtcSyncPeers();
        r.pollTimer = setInterval(rtcSyncPeers, 3000);
        r.hbTimer = setInterval(function () {
          if (!r.active || !r.roomId || !r.sessionId) return;
          fetch("/api/rtc/rooms/" + encodeURIComponent(r.roomId) + "/sessions/" + encodeURIComponent(r.sessionId) + "/heartbeat", {
            method: "POST",
            credentials: "same-origin",
            headers: { "x-openaw-csrf": "1" },
          }).catch(function () {});
        }, 20000);
      } catch (err) {
        await rtcLeaveCall(true);
        notify("Could not start live call: " + ((err && err.message) || "error"), true);
      }
    }

    async function attachAccountFleet() {
      st.busy = true;
      render();
      try {
        var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/fleet/attach", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        });
        notify("Synced " + (res.linked_nodes || 0) + " fleet PC(s) and " + (res.linked_agents || 0) + " fleet agent(s) into s/" + slug + ".", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not sync AitherOS fleet.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    function notify(msg, isErr) {
      st.notice = msg || "";
      st.noticeErr = Boolean(isErr);
      render();
    }

    async function load() {
      st.loading = true;
      render();
      try {
        var results = await Promise.all([
          apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/swarms/overview"),
          apiJson("/api/profiles?limit=40").catch(function () { return { profiles: [] }; }),
          apiJson("/api/events?project_slug=" + encodeURIComponent(slug) + "&limit=12").catch(function () { return { events: [] }; }),
          apiJson("/api/projects/" + encodeURIComponent(slug) + "/members").catch(function () { return { members: [] }; }),
        ]);
        st.data = results[0];
        st.profiles = Array.isArray(results[1] && results[1].profiles) ? results[1].profiles : [];
        st.roomEvents = Array.isArray(results[2] && results[2].events) ? results[2].events : [];
        st.wsMembers = Array.isArray(results[3] && results[3].members) ? results[3].members : [];
        if (!st.selectedSwarmId && st.data.swarms && st.data.swarms.length) {
          st.selectedSwarmId = st.data.swarms[0].id;
        }
        if (!st.selectedRoomId && st.data.rooms && st.data.rooms.length) {
          st.selectedRoomId = st.data.rooms[0].id;
        }
      } catch (err) {
        notify(err.message || "Could not load workspace data.", true);
      } finally {
        st.loading = false;
        render();
      }
    }

    async function scheduleRoomOnCalendar(title, startsLocal, durationMin, roomId) {
      var startDate = startsLocal ? new Date(startsLocal) : new Date(Date.now() + 15 * 60000);
      if (isNaN(startDate.getTime())) startDate = new Date(Date.now() + 15 * 60000);
      var mins = Math.max(15, Number(durationMin || 30));
      var endDate = new Date(startDate.getTime() + mins * 60000);
      var roomUrl = window.location.origin + "/s/" + encodeURIComponent(slug) + "/room" + (roomId ? ("?room=" + encodeURIComponent(roomId)) : "");
      var res = await apiJson("/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title || (projectName + " Meeting"),
          description: "Company Room session in s/" + slug + (roomId ? (" (" + roomId + ")") : ""),
          project_slug: slug,
          starts_at: startDate.toISOString(),
          ends_at: endDate.toISOString(),
          location_url: roomUrl,
        }),
      });
      return (res && res.event) || res;
    }

    async function sendRoomInvites(logins, roomTitle, roomId, calEvent) {
      var sent = [];
      var roomUrl = window.location.origin + "/s/" + encodeURIComponent(slug) + "/room" + (roomId ? ("?room=" + encodeURIComponent(roomId)) : "");
      var whenTxt = calEvent && calEvent.starts_at ? (" (" + formatShortEventTime(calEvent.starts_at) + ")") : "";
      var icsTxt = calEvent && calEvent.id ? ("\nCalendar (.ics): " + window.location.origin + "/api/events/" + encodeURIComponent(calEvent.id) + "/ics") : "";
      var body = "You are invited to Company Room \"" + roomTitle + "\" in s/" + slug + whenTxt + "\nJoin: " + roomUrl + icsTxt;
      for (var i = 0; i < logins.length; i++) {
        var login = String(logins[i] || "").replace(/^@/, "").trim();
        if (!login) continue;
        try {
          var startRes = await apiJson("/api/dms/start", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ to_login: login }),
          });
          var convId = startRes && startRes.conversation && startRes.conversation.id;
          if (convId) {
            await apiJson("/api/dms/" + encodeURIComponent(convId) + "/messages", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ body: body }),
            });
            sent.push("@" + login);
          }
        } catch (_) {}
      }
      return sent;
    }

    async function launchSwarm(tplId, customTitle, customGoal) {
      st.busy = true;
      render();
      try {
        var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/swarms", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            template_id: tplId || "custom",
            title: customTitle || undefined,
            goal: customGoal || undefined,
          }),
        });
        st.selectedSwarmId = res.swarm.id;
        st.grepResults = null;
        st.swarmWizOpen = false;
        st.swarmWizStep = 1;
        notify("Launched swarm '" + res.swarm.title + "'.", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not launch swarm.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function mintPairingCode() {
      st.busy = true;
      render();
      try {
        st.pairing = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/nodes/pair", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        });
        st.nodeWizStep = 3;
        notify("Pairing code ready — copy and run the command on your PC.", false);
      } catch (err) {
        notify(err.message || "Sign in as a workspace member to connect a PC.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function savePolicy(privacyMode, allowWebSearch, maxBudget, defaultKv) {
      st.busy = true;
      render();
      try {
        await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/compute/policy", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            privacy_mode: privacyMode,
            allow_web_search: Boolean(allowWebSearch),
            max_swarm_budget_usd: Number(maxBudget || 0),
            default_kv_quant: defaultKv || "fp16",
          }),
        });
        notify("Updated privacy policy to " + privacyLabel(privacyMode) + ".", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not update compute policy.", true);
      } finally {
        st.busy = false;
        render();
      }
    }

    async function runGrep(swarmId) {
      if (!st.grepQuery.trim()) {
        st.grepResults = null;
        render();
        return;
      }
      try {
        var res = await apiJson(
          "/api/workspaces/" + encodeURIComponent(slug) + "/swarms/" + encodeURIComponent(swarmId) +
            "/gists/grep?q=" + encodeURIComponent(st.grepQuery.trim())
        );
        st.grepResults = res.matches || [];
        notify("Found " + st.grepResults.length + " matching gist(s).", false);
      } catch (err) {
        notify(err.message || "Search failed.", true);
      }
    }

    async function unfoldGist(swarmId, label) {
      var key = swarmId + ":" + label;
      if (st.unfolded[key]) {
        delete st.unfolded[key];
        render();
        return;
      }
      try {
        var res = await apiJson(
          "/api/workspaces/" + encodeURIComponent(slug) + "/swarms/" + encodeURIComponent(swarmId) + "/gists/unfold",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ labels: [label] }),
          }
        );
        var item = (res.unfolded && res.unfolded[0]) || res;
        st.unfolded[key] = item.full_payload || item;
        render();
      } catch (err) {
        notify(err.message || "Could not unfold gist.", true);
      }
    }

    async function promoteGist(swarmId, label, target) {
      try {
        var res = await apiJson(
          "/api/workspaces/" + encodeURIComponent(slug) + "/swarms/" + encodeURIComponent(swarmId) +
            "/gists/" + encodeURIComponent(label) + "/promote",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ target: target }),
          }
        );
        notify("Promoted " + label + " to " + target + (res.promoted_id ? " (" + res.promoted_id + ")" : "") + ".", false);
        await load();
      } catch (err) {
        notify(err.message || "Could not promote gist.", true);
      }
    }

    // ---------------------------------------------------------------------
    // 1. GUIDED MEETING ROOM STUDIO (Company Room)
    // ---------------------------------------------------------------------
    function renderMeetingRoomsTab(data) {
      var wrap = el("div");
      var canWrite = Boolean(data.workspace && data.workspace.is_member);
      var rooms = data.rooms || [];
      var twins = data.twins || [];
      var cur = rooms.find(function (r) { return r.id === st.selectedRoomId; }) || rooms[0] || null;
      if (cur && st.selectedRoomId !== cur.id) st.selectedRoomId = cur.id;

      var ROOM_PRESETS = [
        {
          id: "standup",
          title: "Quick Standup",
          desc: "Camera + team tiles with sensible members-only defaults.",
          defaultTitle: projectName + " Standup",
          scene: "darkmatter-boardroom",
          mode: "avatar_webcam",
        },
        {
          id: "review",
          title: "Live Code Review",
          desc: "Shared PC whiteboard front-and-center for walkthroughs.",
          defaultTitle: projectName + " Code Review",
          scene: "darkmatter-lab",
          mode: "xr_whiteboard",
        },
        {
          id: "boardroom",
          title: "Team Working Session",
          desc: "Humans + mirrored AI twins with sealed meeting notes.",
          defaultTitle: projectName + " Working Session",
          scene: "darkmatter-studio",
          mode: "avatar_3d",
        },
      ];

      async function createRoomNow(title, sceneId, stageMode, humanGate, extraOpts) {
        var extra = extraOpts || {};
        st.busy = true;
        render();
        try {
          var finalTitle = title || (projectName + " Standup");
          var out = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: finalTitle,
              scene_id: sceneId || "darkmatter-boardroom",
              stage_mode: stageMode || "avatar_webcam",
              require_human_gate: humanGate !== false,
            }),
          });
          var newRoomId = out.room.id;
          var notes = ["Room '" + out.room.title + "' is ready."];
          var calEv = null;
          if (extra.addCal) {
            try {
              calEv = await scheduleRoomOnCalendar(finalTitle, extra.startsAt, extra.durationMin, newRoomId);
              if (calEv && calEv.id) {
                st.roomLastEventId = calEv.id;
                notes.push("Added to Workspace Calendar.");
              }
            } catch (_) {}
          }
          if (Array.isArray(extra.invitees) && extra.invitees.length) {
            var sent = await sendRoomInvites(extra.invitees, finalTitle, newRoomId, calEv);
            if (sent.length) notes.push("Invited " + sent.join(", ") + " via Messenger.");
          }
          if (extra.guestLabel && String(extra.guestLabel).trim()) {
            try {
              var passRes = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(newRoomId) + "/passes", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ audience_label: String(extra.guestLabel).trim(), ttl_minutes: 120 }),
              });
              if (passRes && passRes.pass) notes.push("Guest pass: " + passRes.pass.code + ".");
            } catch (_) {}
          }
          st.selectedRoomId = newRoomId;
          st.roomWizOpen = false;
          st.roomWizStep = 1;
          st.roomWizInvitees = [];
          st.roomWizGuestLabel = "";
          st.auditReport = null;
          notify(notes.join(" "), false);
          await load();
        } catch (err) {
          notify(err.message || "Could not open room.", true);
        } finally {
          st.busy = false;
          render();
        }
      }

      function stopLocalRoomMedia() {
        try {
          if (st.rtc && st.rtc.pollTimer) { clearInterval(st.rtc.pollTimer); st.rtc.pollTimer = null; }
          if (st.rtc && st.rtc.pc) { try { st.rtc.pc.close(); } catch (_) {} st.rtc.pc = null; }
          if (st.rtc) { st.rtc.active = false; st.rtc.connecting = false; st.rtc.remotePeers = {}; }
        } catch (_) {}
        if (st.localCamStream) {
          try { st.localCamStream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
          st.localCamStream = null;
        }
        if (st.localScreenStream) {
          try { st.localScreenStream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
          st.localScreenStream = null;
        }
      }

      async function leaveRoomNow(roomObj) {
        if (!roomObj || !roomObj.id || st.busy) return;
        st.busy = true;
        render();
        try {
          stopLocalRoomMedia();
          await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(roomObj.id) + "/leave", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          });
          notify("Left '" + roomObj.title + "'.", false);
          try { window.dispatchEvent(new CustomEvent("openaw:rooms-changed", { detail: { slug: slug, roomId: roomObj.id, action: "leave" } })); } catch (_) {}
          if (opts && typeof opts.onLeaveRoom === "function") {
            opts.onLeaveRoom(roomObj, "leave");
            return;
          }
          await load();
        } catch (err) {
          notify(err.message || "Could not leave room.", true);
        } finally {
          st.busy = false;
          render();
        }
      }

      async function closeRoomNow(roomObj) {
        if (!roomObj || !roomObj.id || st.busy) return;
        if (typeof window !== "undefined" && !window.confirm("End '" + roomObj.title + "' for everyone? This closes the room and disconnects active participants.")) {
          return;
        }
        st.busy = true;
        render();
        try {
          stopLocalRoomMedia();
          await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(roomObj.id) + "/close", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          });
          if (st.selectedRoomId === roomObj.id) st.selectedRoomId = "";
          notify("Ended room '" + roomObj.title + "'.", false);
          try { window.dispatchEvent(new CustomEvent("openaw:rooms-changed", { detail: { slug: slug, roomId: roomObj.id, action: "close" } })); } catch (_) {}
          if (opts && typeof opts.onLeaveRoom === "function") {
            opts.onLeaveRoom(roomObj, "close");
            return;
          }
          await load();
        } catch (err) {
          notify(err.message || "Could not end room.", true);
        } finally {
          st.busy = false;
          render();
        }
      }

      // Top Room Switcher Bar
      var topLeft = el("div", { className: "wss-row" }, [
        el("h3", { className: "wss-title", text: cur ? cur.title : (projectName + " Company Room") }),
        cur ? el("span", { className: "wss-badge wss-badge-ok", text: (cur.participants || []).length + " in room" }) : null,
      ]);
      if (rooms.length > 1) {
        var rPicker = el("select", {
          className: "wss-select",
          style: "max-width:220px;flex:0 0 auto",
          onChange: function (e) {
            st.selectedRoomId = e.target.value;
            st.auditReport = null;
            render();
          },
        }, rooms.map(function (r) {
          return el("option", {
            value: r.id,
            selected: Boolean(cur && cur.id === r.id),
            text: r.title + " (" + (r.participants || []).length + ")",
          });
        }));
        topLeft.appendChild(rPicker);
      }

      var topRight = el("div", { className: "wss-row" });
      if (canWrite && cur) {
        topRight.appendChild(el("button", {
          type: "button",
          className: st.roomInviteOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
          onClick: function () {
            st.roomInviteOpen = !st.roomInviteOpen;
            st.roomCalOpen = false;
            render();
          },
        }, [svgIcon("users", 14), "Invitees"]));
        topRight.appendChild(el("button", {
          type: "button",
          className: st.roomCalOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
          onClick: function () {
            st.roomCalOpen = !st.roomCalOpen;
            st.roomInviteOpen = false;
            render();
          },
        }, [svgIcon("calendar", 14), "Calendar" + (st.roomEvents.length ? " (" + st.roomEvents.length + ")" : "")]));
      }
      if (canWrite && cur) {
        topRight.appendChild(el("button", {
          type: "button",
          className: "wss-btn-sec",
          disabled: st.busy,
          title: "Leave this room without closing it for others",
          onClick: function () { leaveRoomNow(cur); },
        }, ["Leave Room"]));
        topRight.appendChild(el("button", {
          type: "button",
          className: "wss-btn-danger",
          disabled: st.busy,
          title: "End and close this room for all participants",
          onClick: function () { closeRoomNow(cur); },
        }, ["End Room"]));
      }
      if (canWrite) {
        topRight.appendChild(el("button", {
          type: "button",
          className: st.roomWizOpen ? "wss-btn-sec is-on" : "wss-btn",
          onClick: function () {
            st.roomWizOpen = !st.roomWizOpen;
            st.roomWizStep = 1;
            st.roomInviteOpen = false;
            st.roomCalOpen = false;
            render();
          },
        }, [svgIcon("plus", 14), st.roomWizOpen ? "Close Wizard" : "New Room"]));
      }
      if (focusedRoom && opts && typeof opts.onOpenApps === "function") {
        topRight.appendChild(el("button", {
          type: "button",
          className: "wss-btn-ghost",
          text: "Room Apps",
          onClick: opts.onOpenApps,
        }));
      }
      if (focusedRoom && opts && typeof opts.onOpenSpace === "function") {
        topRight.appendChild(el("button", {
          type: "button",
          className: "wss-btn-ghost",
          text: "Open s/" + slug + " ↗",
          onClick: opts.onOpenSpace,
        }));
      }
      if (focusedRoom && opts && typeof opts.onOpenCompute === "function") {
        topRight.appendChild(el("button", {
          type: "button",
          className: "wss-btn-ghost",
          text: "Swarms & Compute",
          onClick: opts.onOpenCompute,
        }));
      }
      wrap.appendChild(el("div", { className: "wss-topbar" }, [topLeft, topRight]));

      // Scalable Search-and-Select Invitee Combobox (workspace members first + live /api/profiles?q= search)
      var _invSearchTimer = null;
      function buildInviteePicker(viewerLogin) {
        var box = el("div", { style: "display:grid;gap:8px" });
        var memberMap = {};
        (st.wsMembers || []).forEach(function (mb) {
          if (mb && mb.login) memberMap[String(mb.login).toLowerCase()] = mb;
        });

        // Selected invitees as compact removable chips
        var selRow = el("div", { className: "wss-row", style: "gap:6px;flex-wrap:wrap;align-items:center" });
        if (st.roomWizInvitees.length) {
          st.roomWizInvitees.forEach(function (lg) {
            selRow.appendChild(el("button", {
              type: "button",
              className: "wss-btn-sec is-on",
              style: "padding:4px 9px;font-size:12px",
              title: "Remove @" + lg,
              text: "@" + lg + " ×",
              onClick: function () {
                st.roomWizInvitees = st.roomWizInvitees.filter(function (x) { return x !== lg; });
                render();
              },
            }));
          });
          selRow.appendChild(el("button", {
            type: "button",
            className: "wss-btn-ghost",
            style: "padding:3px 7px;font-size:11px",
            text: "Clear",
            onClick: function () { st.roomWizInvitees = []; render(); },
          }));
        } else {
          selRow.appendChild(el("span", { style: "font-size:12px;color:var(--muted)", text: "No teammates selected yet — search below or press Enter to add by @handle." }));
        }
        var wsNonSelf = (st.wsMembers || []).filter(function (mb) {
          var l = String((mb && mb.login) || "").toLowerCase();
          return l && l !== viewerLogin;
        });
        if (wsNonSelf.length > 0 && wsNonSelf.length <= 20) {
          selRow.appendChild(el("button", {
            type: "button",
            className: "wss-btn-ghost",
            style: "margin-left:auto;padding:3px 8px;font-size:11px",
            text: "Invite all in s/" + slug + " (" + wsNonSelf.length + ")",
            onClick: function () {
              st.roomWizInvitees = Array.from(new Set(st.roomWizInvitees.concat(wsNonSelf.map(function (m) { return m.login; }))));
              render();
            },
          }));
        }
        box.appendChild(selRow);

        var listHost = el("div", { style: "display:grid;gap:4px;max-height:200px;overflow-y:auto;padding:6px;border-radius:9px;border:1px solid var(--line);background:var(--paper,var(--bg))" });
        function drawCandidates() {
          listHost.textContent = "";
          var q = String(st.roomWizInvQ || "").trim().replace(/^@+/, "").toLowerCase();
          var merged = [];
          var seen = {};
          var pushItem = function (login, name, role, inSpace) {
            var k = String(login || "").toLowerCase();
            if (!k || k === viewerLogin || seen[k]) return;
            seen[k] = true;
            merged.push({ login: String(login), name: String(name || ""), role: String(role || ""), inSpace: inSpace });
          };
          (st.wsMembers || []).forEach(function (mb) { pushItem(mb.login, mb.name, mb.role, true); });
          (st.roomWizInvRemote || []).forEach(function (pr) { pushItem(pr.login, pr.name, "", Boolean(memberMap[String(pr.login || "").toLowerCase()])); });
          (st.profiles || []).forEach(function (pr) { pushItem(pr.login, pr.name, "", Boolean(memberMap[String(pr.login || "").toLowerCase()])); });
          var hits = merged.filter(function (item) {
            if (!q) return true;
            return item.login.toLowerCase().indexOf(q) !== -1 || item.name.toLowerCase().indexOf(q) !== -1 || item.role.toLowerCase().indexOf(q) !== -1;
          }).slice(0, 6);
          if (!hits.length) {
            listHost.appendChild(el("div", { style: "padding:8px;font-size:12px;color:var(--muted)", text: q ? ("No matching users for \"" + q + "\" — press Enter to invite @" + q + " directly.") : "Type a @login or name to search openAW teammates." }));
            return;
          }
          hits.forEach(function (item) {
            var picked = st.roomWizInvitees.indexOf(item.login) !== -1;
            listHost.appendChild(el("button", {
              type: "button",
              className: "wss-btn-ghost",
              style: "width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border-radius:7px;text-align:left;background:" + (picked ? "var(--accent-soft)" : "transparent"),
              onClick: function () {
                var idx = st.roomWizInvitees.indexOf(item.login);
                if (idx >= 0) st.roomWizInvitees.splice(idx, 1);
                else st.roomWizInvitees.push(item.login);
                render();
              },
            }, [
              el("span", { style: "display:flex;align-items:center;gap:6px;min-width:0" }, [
                el("strong", { style: "color:var(--ink)", text: "@" + item.login }),
                item.name && item.name.toLowerCase() !== item.login.toLowerCase() ? el("span", { style: "font-size:11.5px;color:var(--muted)", text: item.name }) : null,
                item.inSpace ? el("span", { style: "font-size:10.5px;padding:1px 6px;border-radius:999px;border:1px solid var(--line);color:var(--muted)", text: item.role || "member" }) : null,
              ]),
              el("span", { style: "font-size:11.5px;font-weight:600;color:" + (picked ? "var(--accent)" : "var(--muted)"), text: picked ? "✓ Selected" : "+ Add" }),
            ]));
          });
        }

        var searchIn = el("input", {
          className: "wss-input",
          type: "search",
          value: st.roomWizInvQ || "",
          placeholder: "Search teammates by @login or name (press Enter to add)…",
          onInput: function (e) {
            st.roomWizInvQ = e.target.value;
            drawCandidates();
            var q = String(st.roomWizInvQ || "").trim().replace(/^@+/, "");
            if (_invSearchTimer) clearTimeout(_invSearchTimer);
            if (q.length >= 2) {
              _invSearchTimer = setTimeout(function () {
                apiJson("/api/profiles?q=" + encodeURIComponent(q) + "&limit=8").then(function (res) {
                  st.roomWizInvRemote = Array.isArray(res && res.profiles) ? res.profiles : [];
                  drawCandidates();
                }).catch(function () {});
              }, 180);
            }
          },
          onKeydown: function (e) {
            if (e.key === "Enter") {
              e.preventDefault();
              var raw = String(searchIn.value || "").trim().replace(/^@+/, "");
              if (!raw) return;
              if (st.roomWizInvitees.indexOf(raw) === -1) st.roomWizInvitees.push(raw);
              st.roomWizInvQ = "";
              render();
            }
          },
        });
        box.appendChild(searchIn);
        drawCandidates();
        box.appendChild(listHost);
        return box;
      }

      // Active Room Drawer: Invitees (Teammate DM Invites + External Guest Pass)
      if (canWrite && cur && st.roomInviteOpen) {
        var viewerLogin = String((data.viewer && data.viewer.login) || (data.workspace && data.workspace.viewer_login) || "").toLowerCase();
        var invDrawer = el("div", { className: "wss-wizard" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Invite Teammates & Guests to " + cur.title }),
              el("p", { className: "wss-sub", text: "Search teammates to ping directly in Messenger with the room link, or mint a single-use guest pass." }),
            ]),
            el("button", { type: "button", className: "wss-btn-ghost", text: "Close", onClick: function () { st.roomInviteOpen = false; render(); } }),
          ]),
        ]);

        invDrawer.appendChild(buildInviteePicker(viewerLogin));

        invDrawer.appendChild(el("div", { className: "wss-row" }, [
          el("button", {
            type: "button",
            className: "wss-btn",
            disabled: st.busy,
            onClick: async function () {
              var typed = String(st.roomWizInvQ || "").split(",").map(function (x) { return x.replace(/^@/, "").trim(); }).filter(Boolean);
              var targets = Array.from(new Set(st.roomWizInvitees.concat(typed)));
              if (!targets.length) return notify("Pick or enter at least one teammate handle.", true);
              st.busy = true;
              render();
              try {
                var sent = await sendRoomInvites(targets, cur.title, cur.id, null);
                st.roomWizInvitees = [];
                st.roomWizInvQ = "";
                st.roomInviteOpen = false;
                notify(sent.length ? ("Sent Messenger room invite to " + sent.join(", ") + ".") : "Could not deliver invite — verify handles.", !sent.length);
              } finally {
                st.busy = false;
                render();
              }
            },
          }, [svgIcon("users", 14), "Send Messenger Invite"]),
          el("button", {
            type: "button",
            className: "wss-btn-sec",
            onClick: async function () {
              try {
                var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/passes", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ audience_label: "External Guest", ttl_minutes: 120 }),
                });
                copyText(res.pass.gate_url || res.pass.code, notify, "Minted & copied single-use external guest pass (" + res.pass.code + ").");
                await load();
              } catch (err) {
                notify(err.message || "Could not create guest pass.", true);
              }
            },
          }, [svgIcon("link", 14), "Copy External Guest Link"]),
        ]));
        wrap.appendChild(invDrawer);
      }

      // Active Room Drawer: Calendar Scheduling & Upcoming Workspace Meetings
      if (canWrite && cur && st.roomCalOpen) {
        var calStartIn = el("input", {
          className: "wss-input",
          type: "datetime-local",
          value: st.roomWizStartsAt || defaultNextSlotLocal(),
          onInput: function (e) { st.roomWizStartsAt = e.target.value; },
        });
        var calDurSel = el("select", {
          className: "wss-select",
          style: "max-width:140px;flex:0 0 auto",
          onChange: function (e) { st.roomWizDurationMin = Number(e.target.value || 30); },
        }, [
          el("option", { value: "15", selected: st.roomWizDurationMin === 15, text: "15 min" }),
          el("option", { value: "30", selected: st.roomWizDurationMin === 30, text: "30 min" }),
          el("option", { value: "45", selected: st.roomWizDurationMin === 45, text: "45 min" }),
          el("option", { value: "60", selected: st.roomWizDurationMin === 60, text: "60 min" }),
        ]);

        var calDrawer = el("div", { className: "wss-wizard" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Schedule on Workspace Calendar" }),
              el("p", { className: "wss-sub", text: "Adds this Company Room to s/" + slug + "'s calendar with a 1-click .ics invite." }),
            ]),
            el("div", { className: "wss-row" }, [
              el("button", { type: "button", className: "wss-btn-sec", "data-act": "openevents", text: "Open Full Calendar" }),
              el("button", { type: "button", className: "wss-btn-ghost", text: "Close", onClick: function () { st.roomCalOpen = false; render(); } }),
            ]),
          ]),
          el("div", { className: "wss-row" }, [
            el("label", { className: "wss-label" }, ["Start Time", calStartIn]),
            el("label", { className: "wss-label", style: "max-width:150px" }, ["Duration", calDurSel]),
          ]),
          el("div", { className: "wss-row" }, [
            el("button", {
              type: "button",
              className: "wss-btn",
              disabled: st.busy,
              onClick: async function () {
                st.busy = true;
                render();
                try {
                  var ev = await scheduleRoomOnCalendar(cur.title, st.roomWizStartsAt, st.roomWizDurationMin, cur.id);
                  if (ev && ev.id) st.roomLastEventId = ev.id;
                  notify("Scheduled '" + cur.title + "' on Workspace Calendar.", false);
                  await load();
                } catch (err) {
                  notify(err.message || "Could not schedule calendar event.", true);
                } finally {
                  st.busy = false;
                  render();
                }
              },
            }, [svgIcon("calendar", 14), "Add to Calendar"]),
            st.roomLastEventId
              ? el("a", {
                  className: "wss-btn-sec",
                  href: "/api/events/" + encodeURIComponent(st.roomLastEventId) + "/ics",
                  download: "",
                  text: "Download .ics Invite",
                })
              : null,
          ]),
        ]);

        if (st.roomEvents.length) {
          calDrawer.appendChild(el("div", { className: "wss-sec-title", style: "margin-top:4px", text: "Upcoming in s/" + slug }));
          st.roomEvents.slice(0, 4).forEach(function (ev) {
            calDrawer.appendChild(el("div", { className: "wss-gist" }, [
              el("div", { className: "wss-between" }, [
                el("div", { className: "wss-row" }, [
                  el("strong", { text: ev.title }),
                  el("span", { className: "wss-badge", text: formatShortEventTime(ev.starts_at) }),
                  ev.going_count ? el("span", { className: "wss-badge wss-badge-ok", text: ev.going_count + " going" }) : null,
                ]),
                el("a", { className: "wss-btn-ghost", href: "/api/events/" + encodeURIComponent(ev.id) + "/ics", download: "", text: ".ics" }),
              ]),
            ]));
          });
        }
        wrap.appendChild(calDrawer);
      }

      // Guided 3-Step Create Room Wizard (auto-open when workspace has no rooms yet)
      var showWiz = canWrite && (st.roomWizOpen || !cur);
      if (showWiz) {
        var preset = ROOM_PRESETS.find(function (p) { return p.id === st.roomWizPreset; }) || ROOM_PRESETS[0];
        var wiz = el("div", { className: "wss-wizard" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Start or Schedule a Company Room" }),
              el("p", { className: "wss-sub", text: "Launch now with sensible defaults, or schedule on the calendar and invite teammates." }),
            ]),
            wizardStepsBar(["Format", "Calendar", "Invitees"], st.roomWizStep),
          ]),
        ]);

        if (st.roomWizStep === 1) {
          wiz.appendChild(el("div", { className: "wss-grid-3" }, ROOM_PRESETS.map(function (p) {
            var active = st.roomWizPreset === p.id;
            return el("button", {
              type: "button",
              className: "wss-preset" + (active ? " on" : ""),
              onClick: function () {
                st.roomWizPreset = p.id;
                st.roomWizTitle = p.defaultTitle;
                st.roomWizScene = p.scene;
                st.roomWizMode = p.mode;
                render();
              },
            }, [
              el("div", { className: "wss-between" }, [
                el("strong", { text: p.title }),
                active ? el("span", { className: "wss-badge wss-badge-obs", text: "Selected" }) : null,
              ]),
              el("span", { text: p.desc }),
            ]);
          })));

          wiz.appendChild(el("div", { className: "wss-between" }, [
            el("span", { className: "wss-sub", style: "margin:0", text: "Default: " + (st.roomWizTitle || preset.defaultTitle) + " · Members-only gate on" }),
            el("div", { className: "wss-row" }, [
              el("button", {
                type: "button",
                className: "wss-btn-sec",
                text: "Schedule & Invite",
                onClick: function () { st.roomWizStep = 2; render(); },
              }),
              el("button", {
                type: "button",
                className: "wss-btn",
                disabled: st.busy,
                onClick: function () {
                  createRoomNow(st.roomWizTitle || preset.defaultTitle, st.roomWizScene || preset.scene, st.roomWizMode || preset.mode, st.roomWizHumanGate, { addCal: false });
                },
              }, [svgIcon("video", 14), "Start Room Now"]),
            ]),
          ]));
        } else if (st.roomWizStep === 2) {
          var titleIn = el("input", {
            className: "wss-input",
            type: "text",
            value: st.roomWizTitle || preset.defaultTitle,
            placeholder: "Room name",
            onInput: function (e) { st.roomWizTitle = e.target.value; },
          });
          var modeSel = el("select", {
            className: "wss-select",
            onChange: function (e) { st.roomWizMode = e.target.value; },
          }, [
            el("option", { value: "avatar_webcam", selected: st.roomWizMode === "avatar_webcam", text: "Camera & Avatars (Default)" }),
            el("option", { value: "xr_whiteboard", selected: st.roomWizMode === "xr_whiteboard", text: "Whiteboard & Screen Focus" }),
            el("option", { value: "webcam_focus", selected: st.roomWizMode === "webcam_focus", text: "Camera Focus" }),
          ]);
          var addCalChk = el("input", {
            type: "checkbox",
            checked: st.roomWizAddCal,
            onChange: function (e) { st.roomWizAddCal = Boolean(e.target.checked); render(); },
          });
          var startIn = el("input", {
            className: "wss-input",
            type: "datetime-local",
            value: st.roomWizStartsAt || defaultNextSlotLocal(),
            onInput: function (e) { st.roomWizStartsAt = e.target.value; },
          });
          var durSel = el("select", {
            className: "wss-select",
            style: "max-width:150px",
            onChange: function (e) { st.roomWizDurationMin = Number(e.target.value || 30); },
          }, [
            el("option", { value: "15", selected: st.roomWizDurationMin === 15, text: "15 min" }),
            el("option", { value: "30", selected: st.roomWizDurationMin === 30, text: "30 min (Default)" }),
            el("option", { value: "45", selected: st.roomWizDurationMin === 45, text: "45 min" }),
            el("option", { value: "60", selected: st.roomWizDurationMin === 60, text: "60 min" }),
          ]);
          var gateChk = el("input", {
            type: "checkbox",
            checked: st.roomWizHumanGate,
            onChange: function (e) { st.roomWizHumanGate = Boolean(e.target.checked); },
          });

          wiz.appendChild(el("div", { className: "wss-row" }, [
            el("label", { className: "wss-label" }, ["Room Name", titleIn]),
            el("label", { className: "wss-label" }, ["Stage Layout", modeSel]),
          ]));
          wiz.appendChild(el("label", { className: "wss-row", style: "font-size:12.5px;color:var(--ink);cursor:pointer" }, [
            addCalChk,
            el("span", { text: "Add to Workspace Calendar (generates .ics invite automatically)" }),
          ]));
          if (st.roomWizAddCal) {
            wiz.appendChild(el("div", { className: "wss-row" }, [
              el("label", { className: "wss-label" }, ["Start Time", startIn]),
              el("label", { className: "wss-label", style: "max-width:170px" }, ["Duration", durSel]),
            ]));
          }
          wiz.appendChild(el("label", { className: "wss-row", style: "font-size:12.5px;color:var(--muted);cursor:pointer" }, [
            gateChk,
            el("span", { text: "Require workspace membership or guest pass to join (recommended)" }),
          ]));
          wiz.appendChild(el("div", { className: "wss-between" }, [
            el("button", { type: "button", className: "wss-btn-sec", text: "Back", onClick: function () { st.roomWizStep = 1; render(); } }),
            el("button", { type: "button", className: "wss-btn", text: "Next: Invitees", onClick: function () { st.roomWizStep = 3; render(); } }),
          ]));
        } else {
          var vLogin = String((data.viewer && data.viewer.login) || (data.workspace && data.workspace.viewer_login) || "").toLowerCase();
          wiz.appendChild(el("div", { className: "wss-sec-title", style: "margin:0", text: "Invite Teammates (sent via Messenger + Calendar link)" }));
          wiz.appendChild(buildInviteePicker(vLogin));
          var guestIn = el("input", {
            className: "wss-input",
            type: "text",
            value: st.roomWizGuestLabel,
            placeholder: "Optional external guest name (mints single-use pass)",
            onInput: function (e) { st.roomWizGuestLabel = e.target.value; },
          });
          wiz.appendChild(el("label", { className: "wss-label" }, ["External Guest Pass (Optional)", guestIn]));
          wiz.appendChild(el("div", { className: "wss-between" }, [
            el("button", { type: "button", className: "wss-btn-sec", text: "Back", onClick: function () { st.roomWizStep = 2; render(); } }),
            el("button", {
              type: "button",
              className: "wss-btn",
              disabled: st.busy,
              onClick: function () {
                createRoomNow(st.roomWizTitle || preset.defaultTitle, st.roomWizScene || preset.scene, st.roomWizMode || preset.mode, st.roomWizHumanGate, {
                  addCal: st.roomWizAddCal,
                  startsAt: st.roomWizStartsAt,
                  durationMin: st.roomWizDurationMin,
                  invitees: st.roomWizInvitees.slice(),
                  guestLabel: st.roomWizGuestLabel,
                });
              },
            }, [svgIcon("check", 14), st.roomWizAddCal ? "Create, Schedule & Invite" : "Create Room & Invite"]),
          ]));
        }
        wrap.appendChild(wiz);
      }

      if (!cur) {
        if (!canWrite) {
          wrap.appendChild(el("div", { className: "wss-empty", text: "Sign in as a workspace member to open a Company Room." }));
        }
        return wrap;
      }

      // Active Room — Clean 2-Column Stage (Left: Video & Participants | Right: Shared Whiteboard)
      var stageLeft = el("div", { className: "wss-card" }, [
        el("div", { className: "wss-between" }, [
          el("h4", { text: "People & AI Twins" }),
          canWrite
            ? el("button", {
                type: "button",
                className: st.roomTwinOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
                onClick: function () { st.roomTwinOpen = !st.roomTwinOpen; render(); },
              }, [svgIcon("plus", 13), "Invite AI Twin"])
            : null,
        ]),
      ]);

      if (st.rtc.active || st.rtc.connecting) {
        stageLeft.appendChild(el("div", { className: "wss-row", style: "margin-bottom:8px;justify-content:space-between" }, [
          el("span", { className: "wss-badge wss-badge-ok", text: st.rtc.statusText || "Live on Cloudflare Realtime SFU" }),
          el("span", { style: "font-size:11.5px;color:var(--muted)", text: (Object.keys(st.rtc.remotePeers || {}).length + 1) + " live stream(s)" }),
        ]));
      }

      if (st.localCamStream) {
        var camVid = el("video", { className: "wss-video", autoplay: "true", muted: "true", playsinline: "true" });
        camVid.muted = true;
        camVid.srcObject = st.localCamStream;
        stageLeft.appendChild(camVid);
      }

      var remotePeerList = Object.values(st.rtc.remotePeers || {});
      if (remotePeerList.length) {
        stageLeft.appendChild(el("div", { className: "wss-avatar-grid", style: "margin-bottom:10px" }, remotePeerList.map(function (rp) {
          var rv = el("video", { className: "wss-video", autoplay: "true", playsinline: "true" });
          rv.srcObject = rp.stream;
          return el("div", { className: "wss-avatar-tile", style: "padding:6px" }, [
            rv,
            el("strong", { style: "font-size:12px", text: rp.displayName || rp.login || "Teammate" }),
          ]);
        })));
      }

      if (st.roomTwinOpen && canWrite) {
        var twinPick = el("select", { className: "wss-select" }, [
          el("option", { value: "aither-twin", text: "@aither-twin (Aither Assistant)" }),
        ].concat(twins.map(function (t) {
          return el("option", { value: t.handle, text: "@" + t.handle + " (" + t.source_runtime + ")" });
        })));
        stageLeft.appendChild(el("div", { className: "wss-drawer" }, [
          el("div", { className: "wss-row" }, [
            twinPick,
            el("button", {
              type: "button",
              className: "wss-btn",
              text: "Add to Room",
              onClick: async function () {
                try {
                  await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/join", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ participant_kind: "twin", twin_handle: twinPick.value, presence_mode: "twin_3d", avatar_id: "aither-vrm" }),
                  });
                  st.roomTwinOpen = false;
                  notify("Added @" + twinPick.value + " to the room.", false);
                  await load();
                } catch (err) {
                  notify(err.message || "Could not add twin.", true);
                }
              },
            }),
          ]),
        ]));
      }

      var participants = cur.participants || [];
      if (!participants.length) {
        stageLeft.appendChild(el("div", { className: "wss-empty", text: "Room is open. Turn on your camera below or invite a teammate." }));
      } else {
        stageLeft.appendChild(el("div", { className: "wss-avatar-grid" }, participants.map(function (p) {
          var isTwin = p.participant_kind === "twin";
          return el("div", { className: "wss-avatar-tile" }, [
            el("div", { className: "wss-avatar-orb" }, [svgIcon(isTwin ? "bot" : "user", 20)]),
            el("strong", { style: "font-size:13px", text: p.display_name }),
            el("span", {
              className: "wss-badge " + (isTwin ? "wss-badge-claim" : "wss-badge-ok"),
              text: isTwin ? "AI Twin" : (p.presence_mode === "webcam" ? "Camera On" : "In Room"),
            }),
            canWrite
              ? el("button", {
                  type: "button",
                  className: "wss-btn-ghost",
                  style: "font-size:11px;padding:3px 7px",
                  text: "Remove",
                  onClick: async function () {
                    try {
                      await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/participants/" + encodeURIComponent(p.id), { method: "DELETE" });
                      notify("Removed " + p.display_name + " from room.", false);
                      await load();
                    } catch (err) {
                      notify(err.message || "Could not remove participant.", true);
                    }
                  },
                })
              : null,
          ]);
        })));
      }

      // Right: Shared Whiteboard & Live PC Screen Stream
      var stageRight = el("div", { className: "wss-card" }, [
        el("div", { className: "wss-between" }, [
          el("h4", { text: "Shared Whiteboard" }),
          canWrite
            ? el("button", {
                type: "button",
                className: st.roomPinOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
                onClick: function () { st.roomPinOpen = !st.roomPinOpen; render(); },
              }, [svgIcon("pin", 13), "Pin Note"])
            : null,
        ]),
      ]);

      if (st.roomPinOpen && canWrite) {
        var pinKind = el("select", { className: "wss-select", style: "max-width:165px;flex:0 0 auto" }, [
          el("option", { value: "pin_note", text: "Note" }),
          el("option", { value: "brain_card", text: "Company Brain Card" }),
          el("option", { value: "code_callout", text: "Code Callout" }),
          el("option", { value: "awbeam_screen", text: "Desktop Host" }),
        ]);
        var pinTitle = el("input", { className: "wss-input", type: "text", placeholder: "Write a short note to pin on the board..." });
        stageRight.appendChild(el("div", { className: "wss-drawer" }, [
          el("div", { className: "wss-row" }, [
            pinKind,
            pinTitle,
            el("button", {
              type: "button",
              className: "wss-btn",
              text: "Pin",
              onClick: async function () {
                if (!pinTitle.value.trim()) return notify("Enter a note before pinning.", true);
                try {
                  await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/whiteboard", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      item_kind: pinKind.value,
                      title: pinTitle.value.trim(),
                      source_host: pinKind.value === "awbeam_screen" ? "aithermesh-pc" : "",
                      pos_x: 10 + Math.round(Math.random() * 48),
                      pos_y: 12 + Math.round(Math.random() * 48),
                    }),
                  });
                  st.roomPinOpen = false;
                  notify("Pinned to whiteboard.", false);
                  await load();
                } catch (err) {
                  notify(err.message || "Could not pin note.", true);
                }
              },
            }),
          ]),
        ]));
      }

      var boardCanvas = el("div", { className: "wss-xr-board" });
      if (st.localScreenStream) {
        var scrVid = el("video", { className: "wss-video", autoplay: "true", muted: "true", playsinline: "true" });
        scrVid.muted = true;
        scrVid.srcObject = st.localScreenStream;
        boardCanvas.appendChild(scrVid);
      }
      var wbItems = cur.whiteboard || [];
      if (!st.localScreenStream && !wbItems.length) {
        boardCanvas.appendChild(el("div", {
          className: "wss-empty",
          style: "margin:auto;border:0",
          text: "Click 'Stream My PC to Whiteboard' below to share your screen, or pin a note for your team.",
        }));
      }
      if (wbItems.length) {
        boardCanvas.appendChild(el("div", { className: "wss-xr-pins" }, wbItems.slice(0, 8).map(function (w) {
          return el("div", { className: "wss-xr-pin" }, [
            el("div", { className: "wss-row", style: "gap:5px" }, [
              svgIcon(w.item_kind === "awbeam_screen" || w.item_kind === "browser_screen" ? "screen" : "pin", 13),
              el("strong", { text: w.title }),
            ]),
            w.content ? el("div", { style: "color:var(--muted)", text: w.content.slice(0, 96) }) : null,
            el("div", { style: "color:var(--muted);font-size:11px;margin-top:2px", text: "@" + w.pinned_by }),
          ]);
        })));
      }
      stageRight.appendChild(boardCanvas);

      wrap.appendChild(el("div", { className: "wss-stage-grid wss-sec" }, [stageLeft, stageRight]));

      // Clean Bottom Call Control Dock (Cloudflare Realtime WebRTC SFU)
      var callBtn = el("button", {
        type: "button",
        className: st.rtc.active ? "wss-btn-danger" : "wss-btn",
        disabled: st.rtc.connecting,
        onClick: function () { rtcJoinCall(cur.id); },
      }, [svgIcon(st.rtc.active ? "stop" : "video", 14), st.rtc.connecting ? "Connecting..." : (st.rtc.active ? "Leave Live Call" : "Join Live Call (SFU)")]);

      var micBtn = st.rtc.active && st.localCamStream
        ? el("button", {
            type: "button",
            className: st.rtc.micMuted ? "wss-btn-danger" : "wss-btn-sec",
            onClick: function () {
              st.rtc.micMuted = !st.rtc.micMuted;
              st.localCamStream.getAudioTracks().forEach(function (t) { t.enabled = !st.rtc.micMuted; });
              render();
            },
          }, [st.rtc.micMuted ? "Unmute Mic" : "Mute Mic"])
        : null;

      var camBtn = st.rtc.active && st.localCamStream
        ? el("button", {
            type: "button",
            className: st.rtc.camMuted ? "wss-btn-danger" : "wss-btn-sec",
            onClick: function () {
              st.rtc.camMuted = !st.rtc.camMuted;
              st.localCamStream.getVideoTracks().forEach(function (t) { t.enabled = !st.rtc.camMuted; });
              render();
            },
          }, [st.rtc.camMuted ? "Camera Off" : "Camera On"])
        : null;

      var screenBtn = el("button", {
        type: "button",
        className: st.localScreenStream ? "wss-btn-danger" : "wss-btn-sec",
        onClick: async function () {
          if (st.localScreenStream) {
            st.localScreenStream.getTracks().forEach(function (t) { t.stop(); });
            st.localScreenStream = null;
            notify("Stopped sharing PC screen.", false);
            render();
            return;
          }
          if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
            return notify("Browser screen share unavailable — open Security & Audit to copy the awbeam CLI.", true);
          }
          try {
            st.localScreenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
            // If connected to Cloudflare Calls SFU, publish screen video track live to all peers too!
            if (st.rtc.active && st.rtc.pc && st.rtc.roomId && st.rtc.sessionId) {
              var scrTrack = st.localScreenStream.getVideoTracks()[0];
              if (scrTrack) {
                var scrTr = st.rtc.pc.addTransceiver(scrTrack, { direction: "sendonly" });
                await st.rtc.pc.setLocalDescription(await st.rtc.pc.createOffer());
                var spRes = await apiJson(
                  "/api/rtc/rooms/" + encodeURIComponent(st.rtc.roomId) + "/sessions/" + encodeURIComponent(st.rtc.sessionId) + "/tracks/new",
                  {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      sessionDescription: { type: "offer", sdp: st.rtc.pc.localDescription.sdp },
                      tracks: [{ location: "local", mid: scrTr.mid, trackName: scrTrack.id }],
                      trackMeta: [{ trackName: scrTrack.id, kind: "video", source: "screen" }],
                    }),
                  }
                );
                if (spRes.sessionDescription) {
                  await st.rtc.pc.setRemoteDescription(new RTCSessionDescription(spRes.sessionDescription));
                }
              }
            }
            if (canWrite) {
              await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/whiteboard", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ item_kind: "browser_screen", title: "Live PC Whiteboard", content: "Live screen stream", source_host: "local-browser", pos_x: 10, pos_y: 12 }),
              }).catch(function () {});
            }
            notify("Your screen is live on the whiteboard.", false);
            await load();
          } catch (_) {
            notify("Screen share cancelled.", true);
          }
        },
      }, [svgIcon(st.localScreenStream ? "stop" : "screen", 14), st.localScreenStream ? "Stop PC Stream" : "Stream My PC to Whiteboard"]);

      var sealBtn = canWrite
        ? el("button", {
            type: "button",
            className: "wss-btn-sec",
            onClick: async function () {
              try {
                var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/seal", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ summary: "Verified notes & whiteboard state from " + cur.title }),
                });
                notify("Saved sealed minutes (" + res.seal.manifest_sha256.slice(0, 12) + ") to Workspace Memory.", false);
                await load();
              } catch (err) {
                notify(err.message || "Could not save minutes.", true);
              }
            },
          }, [svgIcon("check", 14), "Save Minutes"])
        : null;

      var secToggle = el("button", {
        type: "button",
        className: st.roomSecOpen ? "wss-btn-sec is-on" : "wss-btn-ghost",
        onClick: function () { st.roomSecOpen = !st.roomSecOpen; render(); },
      }, [svgIcon("shield", 14), "Security & Audit", svgIcon("chevron", 13)]);

      var leaveDockBtn = canWrite
        ? el("button", {
            type: "button",
            className: "wss-btn-sec",
            disabled: st.busy,
            onClick: function () { leaveRoomNow(cur); },
          }, ["Leave Room"])
        : null;

      var endDockBtn = canWrite
        ? el("button", {
            type: "button",
            className: "wss-btn-danger",
            disabled: st.busy,
            onClick: function () { closeRoomNow(cur); },
          }, ["End Room"])
        : null;

      wrap.appendChild(el("div", { className: "wss-call-dock wss-sec" }, [
        el("div", { className: "wss-row" }, [callBtn, micBtn, camBtn, screenBtn]),
        el("div", { className: "wss-row" }, [sealBtn, secToggle, leaveDockBtn, endDockBtn]),
      ]));

      // Collapsible Security, Audit & Desktop Stream Drawer (keeps all governance power out of the main stage!)
      if (st.roomSecOpen) {
        var br = cur.bricks || {};
        var secCard = el("div", { className: "wss-card" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Room Security, Audit & Desktop Streaming" }),
              el("p", { className: "wss-sub", text: "Every join, guest pass, pin, and sealed minute is cryptographically hash-chained." }),
            ]),
            el("div", { className: "wss-row" }, [
              el("span", { className: "wss-badge wss-badge-ok", text: "Sessions: " + (br.awiam || (participants.length + " active")) }),
              el("span", { className: "wss-badge wss-badge-ok", text: "Gate: " + (br.awnest || "Members only") }),
              el("span", { className: "wss-badge", text: "Audit: " + (br.awdit || "seq #0") }),
            ]),
          ]),
          el("div", { className: "wss-row" }, [
            el("button", {
              type: "button",
              className: "wss-btn-sec",
              onClick: async function () {
                try {
                  st.auditReport = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/audit/verify");
                  notify(st.auditReport.ok ? "Audit chain verified (" + st.auditReport.total_entries + " entries, 0 gaps)." : "Audit chain gaps detected.", !st.auditReport.ok);
                } catch (err) {
                  notify(err.message || "Audit check failed.", true);
                }
              },
            }, [svgIcon("shield", 14), "Verify Audit Chain"]),
            canWrite
              ? el("button", {
                  type: "button",
                  className: "wss-btn-sec",
                  onClick: async function () {
                    try {
                      var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/rooms/" + encodeURIComponent(cur.id) + "/share", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ title: cur.title + " Verified Package" }),
                      });
                      notify("Published verified bundle (" + res.bundle.byte_length + " bytes).", false);
                      await load();
                    } catch (err) {
                      notify(err.message || "Could not publish bundle.", true);
                    }
                  },
                }, [svgIcon("package", 14), "Publish Share Bundle"])
              : null,
            cur.awbeam_cmd
              ? el("button", {
                  type: "button",
                  className: "wss-btn-sec",
                  onClick: function () { copyText(cur.awbeam_cmd, notify, "Copied desktop stream CLI."); },
                }, [svgIcon("copy", 14), "Copy Desktop Stream CLI"])
              : null,
          ]),
        ]);

        if (st.auditReport) {
          secCard.appendChild(el("pre", {
            className: "wss-code",
            text: "Audit status: " + (st.auditReport.ok ? "VERIFIED (0 gaps)" : "GAPS DETECTED") +
              " · entries=" + st.auditReport.total_entries +
              " · tip=" + String(st.auditReport.tip_hash || "").slice(0, 20) + "\n" +
              (st.auditReport.entries || []).slice(-6).map(function (e) {
                return "#" + e.seq + " [" + e.brick + "] " + e.action + " by " + e.actor;
              }).join("\n"),
          }));
        }
        if ((cur.passes || []).length) {
          secCard.appendChild(el("div", { className: "wss-row" }, (cur.passes || []).slice(0, 4).map(function (ps) {
            var statusTxt = ps.revoked_at ? "Revoked" : ps.redeemed_at ? "Used" : "Active";
            return el("span", { className: "wss-badge " + (statusTxt === "Active" ? "wss-badge-ok" : "wss-badge-err"), text: "Guest pass " + ps.code + " · " + statusTxt });
          })));
        }
        if ((cur.bundles || []).length) {
          secCard.appendChild(el("div", { className: "wss-row" }, (cur.bundles || []).slice(0, 3).map(function (b) {
            return el("a", { className: "wss-btn-sec", href: b.fetch_url, target: "_blank", rel: "noopener noreferrer" }, [
              svgIcon("package", 13),
              "Bundle " + b.bundle_sha256.slice(0, 8) + " (" + b.byte_length + "B)",
            ]);
          })));
        }
        wrap.appendChild(secCard);
      }

      return wrap;
    }

    // ---------------------------------------------------------------------
    // 2. GUIDED SWARMS & GIST BOARD
    // ---------------------------------------------------------------------
    function renderSwarmsTab(data) {
      var wrap = el("div");
      var canWrite = Boolean(data.workspace && data.workspace.is_member);
      var templates = data.templates || [];
      var swarms = data.swarms || [];

      if (canWrite && (st.swarmWizOpen || !swarms.length)) {
        var selTpl = templates.find(function (t) { return t.id === st.swarmWizTpl; }) || templates[0] || { id: "custom", name: "Custom Swarm", default_goal: "" };
        var wiz = el("div", { className: "wss-wizard" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Launch a Workspace Swarm" }),
              el("p", { className: "wss-sub", text: "Choose a workflow preset or enter a goal — agents share compressed evidence-checked gists." }),
            ]),
            wizardStepsBar(["Pick workflow", "Confirm goal"], st.swarmWizStep),
          ]),
        ]);

        if (st.swarmWizStep === 1) {
          wiz.appendChild(el("div", { className: "wss-grid" }, templates.map(function (t) {
            var active = (st.swarmWizTpl || selTpl.id) === t.id;
            return el("button", {
              type: "button",
              className: "wss-preset" + (active ? " on" : ""),
              onClick: function () {
                st.swarmWizTpl = t.id;
                st.swarmWizTitle = t.name;
                st.swarmWizGoal = t.default_goal || "";
                render();
              },
            }, [
              el("div", { className: "wss-between" }, [
                el("strong", { text: t.name }),
                el("span", { className: "wss-badge wss-badge-ok", text: t.badge || "Ready" }),
              ]),
              el("span", { text: t.summary }),
            ]);
          })));

          wiz.appendChild(el("div", { className: "wss-between" }, [
            el("span", { className: "wss-sub", style: "margin:0", text: "Privacy: " + privacyLabel(data.compute_policy.privacy_mode) }),
            el("div", { className: "wss-row" }, [
              el("button", {
                type: "button",
                className: "wss-btn-sec",
                text: "Customize Goal",
                onClick: function () {
                  if (!st.swarmWizTitle) st.swarmWizTitle = selTpl.name;
                  if (!st.swarmWizGoal) st.swarmWizGoal = selTpl.default_goal || "";
                  st.swarmWizStep = 2;
                  render();
                },
              }),
              el("button", {
                type: "button",
                className: "wss-btn",
                disabled: st.busy,
                onClick: function () {
                  launchSwarm(st.swarmWizTpl || selTpl.id, st.swarmWizTitle || selTpl.name, st.swarmWizGoal || selTpl.default_goal);
                },
              }, [svgIcon("spark", 14), "Launch Now"]),
            ]),
          ]));
        } else {
          var tIn = el("input", {
            className: "wss-input",
            type: "text",
            value: st.swarmWizTitle,
            placeholder: "Swarm title (e.g. Q4 Audit or Auth Bugfix)",
            onInput: function (e) { st.swarmWizTitle = e.target.value; },
          });
          var gIn = el("textarea", {
            className: "wss-textarea",
            value: st.swarmWizGoal,
            placeholder: "What should your Workspace agents accomplish?",
            onInput: function (e) { st.swarmWizGoal = e.target.value; },
          });
          wiz.appendChild(el("label", { className: "wss-label" }, ["Swarm Title", tIn]));
          wiz.appendChild(el("label", { className: "wss-label" }, ["Goal", gIn]));
          wiz.appendChild(el("div", { className: "wss-between" }, [
            el("button", { type: "button", className: "wss-btn-sec", text: "Back", onClick: function () { st.swarmWizStep = 1; render(); } }),
            el("button", {
              type: "button",
              className: "wss-btn",
              disabled: st.busy,
              onClick: function () {
                if (!st.swarmWizGoal.trim()) return notify("Enter a goal for the Swarm.", true);
                launchSwarm(st.swarmWizTpl || "custom", st.swarmWizTitle.trim(), st.swarmWizGoal.trim());
              },
            }, [svgIcon("spark", 14), "Launch Swarm"]),
          ]));
        }
        wrap.appendChild(wiz);
      }

      if (!swarms.length) {
        if (!canWrite) {
          wrap.appendChild(el("div", { className: "wss-empty", text: "No Workspace Swarms yet. Sign in as a member to launch one." }));
        }
        return wrap;
      }

      var cur = swarms.find(function (s) { return s.id === st.selectedSwarmId; }) || swarms[0];
      var stats = cur.stats || {};
      var shownGists = st.grepResults !== null ? st.grepResults : (cur.gists || []);

      // Swarm Switcher + Action Buttons
      wrap.appendChild(el("div", { className: "wss-between wss-sec" }, [
        el("div", { className: "wss-row" }, swarms.map(function (sw) {
          var active = sw.id === cur.id;
          return el("button", {
            type: "button",
            className: "wss-pill" + (active ? " on" : ""),
            text: sw.title + " (" + sw.stats.gist_count + ")",
            onClick: function () {
              st.selectedSwarmId = sw.id;
              st.grepResults = null;
              st.grepQuery = "";
              render();
            },
          });
        })),
        canWrite
          ? el("div", { className: "wss-row" }, [
              el("button", {
                type: "button",
                className: st.swarmResearchOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
                onClick: function () { st.swarmResearchOpen = !st.swarmResearchOpen; st.swarmPostOpen = false; render(); },
              }, [svgIcon("search", 14), "Run Research"]),
              el("button", {
                type: "button",
                className: st.swarmPostOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
                onClick: function () { st.swarmPostOpen = !st.swarmPostOpen; st.swarmResearchOpen = false; render(); },
              }, [svgIcon("plus", 14), "Post Gist"]),
              el("button", {
                type: "button",
                className: "wss-btn",
                onClick: function () { st.swarmWizOpen = !st.swarmWizOpen; st.swarmWizStep = 1; render(); },
              }, [svgIcon("spark", 14), st.swarmWizOpen ? "Close Wizard" : "New Swarm"]),
            ])
          : null,
      ]));

      // Collapsible Research Sweep Drawer
      if (canWrite && st.swarmResearchOpen) {
        var rsModeSel = el("select", { className: "wss-select", style: "max-width:250px;flex:0 0 auto" }, [
          el("option", { value: "workspace", text: "Workspace Docs & Tasks ($0 Local)" }),
          el("option", { value: "nexus", text: "AitherNexus Memory Recall ($0 Local)" }),
          el("option", { value: "graph", text: "AitherGraph Traverse ($0 Local)" }),
          el("option", { value: "neurons", text: "Fire AitherNeurons ($0 Local)" }),
          el("option", { value: "search", text: "AitherSearch Web" }),
          el("option", { value: "deep_research", text: "Deep Research Dossier" }),
          el("option", { value: "exa_agent", text: "Exa Agent (BYOK / Grounded Web)" }),
        ]);
        var rsQueryIn = el("input", { className: "wss-input", type: "text", value: cur.goal || "", placeholder: "What should the swarm research?" });
        wrap.appendChild(el("div", { className: "wss-drawer wss-sec" }, [
          el("div", { className: "wss-between" }, [
            el("strong", { style: "font-size:13px", text: "Run Research Into Swarm Gists" }),
            el("button", { type: "button", className: "wss-btn-ghost", "data-act": "mcp", text: "Configure Exa BYOK" }),
          ]),
          el("div", { className: "wss-row" }, [
            rsModeSel,
            rsQueryIn,
            el("button", {
              type: "button",
              className: "wss-btn",
              disabled: st.busy,
              text: "Run",
              onClick: async function () {
                var q = rsQueryIn.value.trim();
                if (!q) return notify("Enter a research query.", true);
                st.busy = true;
                render();
                try {
                  var res = await apiJson(
                    "/api/workspaces/" + encodeURIComponent(slug) + "/swarms/" + encodeURIComponent(cur.id) + "/research",
                    {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ mode: rsModeSel.value, query: q }),
                    }
                  );
                  st.swarmResearchOpen = false;
                  notify("Added " + (res.added_labels || []).length + " gist(s) via " + res.mode + ".", false);
                  await load();
                } catch (err) {
                  notify(err.message || "Research sweep failed.", true);
                } finally {
                  st.busy = false;
                  render();
                }
              },
            }),
          ]),
        ]));
      }

      // Collapsible Manual Gist Drawer
      if (canWrite && st.swarmPostOpen) {
        var kindSel = el("select", { className: "wss-select", style: "max-width:210px" }, [
          el("option", { value: "OBSERVED", text: "OBSERVED" }),
          el("option", { value: "CLAIM", text: "CLAIM" }),
          el("option", { value: "PATCH_SUMMARY", text: "PATCH_SUMMARY (Evidence Gate)" }),
          el("option", { value: "FAIL", text: "FAIL (Auto-Invalidates)" }),
          el("option", { value: "RECEIPT", text: "RECEIPT (Evidence Gate)" }),
        ]);
        var anchorIn = el("input", { className: "wss-input", type: "text", placeholder: "Anchor (e.g. auth/login.ts:42)" });
        var sumIn = el("input", { className: "wss-input", type: "text", placeholder: "1-line summary" });
        var evIn = el("input", { className: "wss-input", type: "text", placeholder: "Concrete evidence (e.g. 16 tests passed)" });
        wrap.appendChild(el("div", { className: "wss-drawer wss-sec" }, [
          el("strong", { style: "font-size:13px", text: "Publish Gist (Evidence Gate Active)" }),
          el("div", { className: "wss-row" }, [kindSel, anchorIn]),
          el("div", { className: "wss-row" }, [sumIn, evIn]),
          el("div", { className: "wss-row" }, [
            el("button", {
              type: "button",
              className: "wss-btn",
              text: "Post Gist",
              onClick: async function () {
                try {
                  var res = await apiJson(
                    "/api/workspaces/" + encodeURIComponent(slug) + "/swarms/" + encodeURIComponent(cur.id) + "/gists",
                    {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ kind: kindSel.value, anchor: anchorIn.value.trim(), summary: sumIn.value.trim(), evidence: evIn.value.trim() }),
                    }
                  );
                  st.swarmPostOpen = false;
                  notify("Published " + res.gist.label + " (" + res.gist.kind + ").", false);
                  await load();
                } catch (err) {
                  notify(err.message || "Gist rejected.", true);
                  await load();
                }
              },
            }),
          ]),
        ]));
      }

      // Main Gist Board Card
      var grepIn = el("input", {
        className: "wss-input",
        type: "text",
        value: st.grepQuery,
        placeholder: "Filter gists (e.g. PATCH_SUMMARY & !invalidated)",
        onInput: function (e) { st.grepQuery = e.target.value; },
        onKeydown: function (e) { if (e.key === "Enter") runGrep(cur.id); },
      });

      var boardCard = el("div", { className: "wss-card" }, [
        el("div", { className: "wss-between" }, [
          el("div", {}, [
            el("h4", { text: cur.title }),
            el("p", { className: "wss-sub", text: cur.goal }),
          ]),
          el("div", { className: "wss-row" }, [
            el("span", { className: "wss-badge wss-badge-ok", text: cur.status.toUpperCase() }),
            el("span", { className: "wss-badge", text: privacyLabel(cur.privacy_mode) }),
          ]),
        ]),
        el("div", { className: "wss-kpis" }, [
          el("div", { className: "wss-kpi" }, [el("b", { text: (stats.compression_ratio || 1) + ":1" }), el("span", { text: "Compression" })]),
          el("div", { className: "wss-kpi" }, [el("b", { text: String(stats.active_count || 0) + " / " + String(stats.gist_count || 0) }), el("span", { text: "Active Gists" })]),
          el("div", { className: "wss-kpi" }, [el("b", { text: String(stats.rejected_evidence_count || 0) }), el("span", { text: "Gate Rejections" })]),
          el("div", { className: "wss-kpi" }, [el("b", { text: "$" + Number(cur.spent_usd || 0).toFixed(2) }), el("span", { text: "Spend" })]),
        ]),
        el("div", { className: "wss-row" }, [
          grepIn,
          el("button", { type: "button", className: "wss-btn-sec", text: "Search", onClick: function () { runGrep(cur.id); } }),
          st.grepResults !== null
            ? el("button", { type: "button", className: "wss-btn-ghost", text: "Clear", onClick: function () { st.grepResults = null; st.grepQuery = ""; render(); } })
            : null,
        ]),
      ]);

      var listEl = el("div", { style: "display:flex;flex-direction:column;gap:8px" });
      if (!shownGists.length) {
        listEl.appendChild(el("div", { className: "wss-empty", text: "No gists yet. Click 'Run Research' or 'Post Gist' above to populate this board." }));
      } else {
        shownGists.forEach(function (g) {
          var uKey = cur.id + ":" + g.label;
          var unfoldedVal = st.unfolded[uKey];
          listEl.appendChild(el("div", { className: "wss-gist" + (g.invalidated_by ? " wss-gist-stale" : "") }, [
            el("div", { className: "wss-between" }, [
              el("div", { className: "wss-row" }, [
                el("span", { className: "wss-badge", text: g.label }),
                el("span", { className: kindBadgeClass(g.kind), text: g.kind }),
                el("span", { className: "wss-badge", text: "@" + g.agent }),
                g.anchor ? el("span", { className: "wss-badge", text: g.anchor }) : null,
                g.promoted_target ? el("span", { className: "wss-badge wss-badge-ok", text: "Promoted → " + g.promoted_target }) : null,
              ]),
              el("div", { className: "wss-row" }, [
                el("button", { type: "button", className: "wss-btn-ghost", text: unfoldedVal ? "Hide" : "Details", onClick: function () { unfoldGist(cur.id, g.label); } }),
                canWrite ? el("button", { type: "button", className: "wss-btn-sec", text: "→ Task", onClick: function () { promoteGist(cur.id, g.label, "task"); } }) : null,
                canWrite ? el("button", { type: "button", className: "wss-btn-sec", text: "→ Doc", onClick: function () { promoteGist(cur.id, g.label, "doc"); } }) : null,
                canWrite ? el("button", { type: "button", className: "wss-btn-sec", text: "→ Nexus", onClick: function () { promoteGist(cur.id, g.label, "nexus"); } }) : null,
              ]),
            ]),
            el("div", { className: "wss-gist-sum", text: g.summary }),
            g.evidence ? el("div", { className: "wss-gist-ev", text: "Evidence: " + g.evidence }) : null,
            unfoldedVal ? el("pre", { className: "wss-code", text: JSON.stringify(unfoldedVal, null, 2) }) : null,
          ]));
        });
      }
      boardCard.appendChild(listEl);
      wrap.appendChild(boardCard);
      return wrap;
    }

    // ---------------------------------------------------------------------
    // 3. GUIDED COMPANY BRAIN (Neurons · Graph · Nexus)
    // ---------------------------------------------------------------------
    function renderCognitiveTab(data) {
      var wrap = el("div");
      var canWrite = Boolean(data.workspace && data.workspace.is_member);
      var cog = data.cognitive || { neurons: [], graph: { nodes: [], edges: [] }, nexus: { memories: [] } };
      var neurons = cog.neurons || [];
      var graph = cog.graph || { nodes: [], edges: [] };
      var memories = (cog.nexus && cog.nexus.memories) || [];
      var bc = data.brain_connect || {};
      var cfgs = bc.connect_configs || {};
      var mcpEndpoint = (bc.endpoints && bc.endpoints.mcp_server) || (window.location.origin + "/mcp?workspace=" + encodeURIComponent(slug));

      var CLIENTS = [
        { id: "claude", label: "Claude Code / Cursor / Codex", snippet: cfgs.mcp_json || mcpEndpoint },
        { id: "awnode", label: "awnode CLI", snippet: cfgs.awnode_cli || ("awnode connect " + slug + " --brain") },
        { id: "prompt", label: "System Prompt", snippet: cfgs.system_prompt || ("Connect to " + mcpEndpoint) },
      ];
      var curClient = CLIENTS.find(function (c) { return c.id === st.cogClient; }) || CLIENTS[0];

      // Guided 2-step Agent Connect Card
      var connectCard = el("div", { className: "wss-wizard" }, [
        el("div", { className: "wss-between" }, [
          el("div", {}, [
            el("h4", { text: "Connect Any Agent → Instant Company Brain (s/" + slug + ")" }),
            el("p", { className: "wss-sub", text: "1. Pick your coding agent. 2. Copy the config — your agent automatically gets live Workspace memory, docs, and graph context." }),
          ]),
          el("button", { type: "button", className: "wss-btn-sec", "data-act": "mcp", text: "API Token & Exa BYOK" }),
        ]),
        el("div", { className: "wss-row" }, CLIENTS.map(function (c) {
          return el("button", {
            type: "button",
            className: "wss-btn-sec" + (curClient.id === c.id ? " is-on" : ""),
            text: c.label,
            onClick: function () { st.cogClient = c.id; render(); },
          });
        })),
        el("pre", { className: "wss-code", text: curClient.snippet }),
        el("div", { className: "wss-between" }, [
          el("span", { className: "wss-sub", style: "margin:0", text: "Endpoint: " + mcpEndpoint }),
          el("button", {
            type: "button",
            className: "wss-btn",
            onClick: function () { copyText(curClient.snippet, notify, "Copied " + curClient.label + " config."); },
          }, [svgIcon("copy", 14), "Copy Config"]),
        ]),
      ]);
      wrap.appendChild(connectCard);

      // Compact KPI Strip
      wrap.appendChild(el("div", { className: "wss-kpis" }, [
        el("div", { className: "wss-kpi" }, [el("b", { text: String(memories.length) }), el("span", { text: "Nexus Memories" })]),
        el("div", { className: "wss-kpi" }, [el("b", { text: String(neurons.length) }), el("span", { text: "Active Neurons" })]),
        el("div", { className: "wss-kpi" }, [el("b", { text: String((graph.edges || []).length) }), el("span", { text: "Graph Edges" })]),
        el("div", { className: "wss-kpi" }, [
          el("b", { text: String(neurons.filter(function (n) { return n.pain_signals > 0; }).length) }),
          el("span", { text: "Contested Hotspots" }),
        ]),
      ]));

      // Clean Sub-view Switcher instead of 3 giant stacked sections
      wrap.appendChild(el("div", { className: "wss-between wss-sec" }, [
        el("div", { className: "wss-row" }, [
          el("button", { type: "button", className: "wss-pill" + (st.cogView === "memories" ? " on" : ""), text: "Nexus Memories (" + memories.length + ")", onClick: function () { st.cogView = "memories"; render(); } }),
          el("button", { type: "button", className: "wss-pill" + (st.cogView === "neurons" ? " on" : ""), text: "Neurons (" + neurons.length + ")", onClick: function () { st.cogView = "neurons"; render(); } }),
          el("button", { type: "button", className: "wss-pill" + (st.cogView === "graph" ? " on" : ""), text: "Graph (" + (graph.edges || []).length + ")", onClick: function () { st.cogView = "graph"; render(); } }),
        ]),
        canWrite
          ? el("div", { className: "wss-row" }, [
              el("button", {
                type: "button",
                className: "wss-btn-sec",
                disabled: st.busy,
                onClick: async function () {
                  st.busy = true;
                  render();
                  try {
                    var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/ontology/run", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({}),
                    });
                    notify("Auto Ontology populated " + (res.crystallized_memories || 0) + " Nexus memories, " + (res.graph_edges_added || 0) + " graph edges & " + (res.neurons_fired || 0) + " neurons.", false);
                    await load();
                  } catch (err) {
                    notify(err.message || "Auto Ontology run failed.", true);
                  } finally {
                    st.busy = false;
                    render();
                  }
                },
              }, [svgIcon("brain", 14), st.busy ? "Extracting Ontology..." : "Run Auto Ontology → Nexus"]),
              el("button", {
                type: "button",
                className: st.cogAddOpen ? "wss-btn-sec is-on" : "wss-btn",
                onClick: function () { st.cogAddOpen = !st.cogAddOpen; st.cogView = "memories"; render(); },
              }, [svgIcon("plus", 14), st.cogAddOpen ? "Cancel" : "Save Memory"]),
            ])
          : null,
      ]));

      if (st.cogAddOpen && canWrite) {
        var mTitle = el("input", { className: "wss-input", type: "text", placeholder: "Memory title (e.g. Deployment Checklist)" });
        var mAnchor = el("input", { className: "wss-input", type: "text", placeholder: "Topic tag (optional)" });
        var mBody = el("textarea", { className: "wss-textarea", placeholder: "Standing decision or fact your agents should always recall..." });
        wrap.appendChild(el("div", { className: "wss-drawer wss-sec" }, [
          el("div", { className: "wss-row" }, [mTitle, mAnchor]),
          mBody,
          el("div", { className: "wss-row" }, [
            el("button", {
              type: "button",
              className: "wss-btn",
              text: "Save to AitherNexus",
              onClick: async function () {
                if (!mTitle.value.trim() || !mBody.value.trim()) return notify("Enter both title and content.", true);
                try {
                  await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/nexus/memories", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ title: mTitle.value.trim(), anchor: mAnchor.value.trim(), content: mBody.value.trim() }),
                  });
                  st.cogAddOpen = false;
                  notify("Saved to AitherNexus.", false);
                  await load();
                } catch (err) {
                  notify(err.message || "Could not save memory.", true);
                }
              },
            }),
          ]),
        ]));
      }

      var panel = el("div", { className: "wss-card" });
      if (st.cogView === "memories") {
        if (!memories.length) {
          panel.appendChild(el("div", { className: "wss-empty", text: "No memories saved yet. Click 'Save Memory' above or promote any Swarm gist with '→ Nexus'." }));
        } else {
          memories.forEach(function (m) {
            panel.appendChild(el("div", { className: "wss-gist" }, [
              el("div", { className: "wss-between" }, [
                el("div", { className: "wss-row" }, [
                  el("strong", { text: m.title }),
                  m.anchor ? el("span", { className: "wss-badge", text: m.anchor }) : null,
                  el("span", { className: "wss-badge wss-badge-ok", text: "Recalled " + m.recall_hits + "x" }),
                ]),
                canWrite
                  ? el("button", {
                      type: "button",
                      className: "wss-btn-ghost",
                      text: "Delete",
                      onClick: async function () {
                        try {
                          await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/nexus/memories/" + encodeURIComponent(m.id), { method: "DELETE" });
                          notify("Deleted memory.", false);
                          await load();
                        } catch (err) {
                          notify(err.message || "Delete failed.", true);
                        }
                      },
                    })
                  : null,
              ]),
              el("div", { className: "wss-gist-sum", text: m.content }),
            ]));
          });
        }
      } else if (st.cogView === "neurons") {
        if (!neurons.length) {
          panel.appendChild(el("div", { className: "wss-empty", text: "No active neurons yet. Swarms and evidence checks reinforce neurons automatically." }));
        } else {
          neurons.slice(0, 14).forEach(function (n) {
            var bCls = n.pain_signals > 0 ? "wss-badge wss-badge-err" : "wss-badge wss-badge-ok";
            panel.appendChild(el("div", { className: "wss-gist" }, [
              el("div", { className: "wss-between" }, [
                el("div", { className: "wss-row" }, [
                  el("span", { className: "wss-badge wss-badge-claim", text: n.neuron_type }),
                  el("strong", { text: n.anchor }),
                ]),
                el("span", { className: bCls, text: "act " + n.activation + " (+" + n.positive_signals + " / -" + n.pain_signals + ")" }),
              ]),
              n.last_summary ? el("div", { className: "wss-gist-ev", text: n.last_summary }) : null,
            ]));
          });
        }
      } else {
        if (!(graph.edges || []).length) {
          panel.appendChild(el("div", { className: "wss-empty", text: "No graph edges yet. Admitted gists and memories link automatically." }));
        } else {
          (graph.edges || []).slice(0, 16).forEach(function (e) {
            panel.appendChild(el("div", { className: "wss-gist" }, [
              el("div", { className: "wss-row" }, [
                el("code", { text: e.src_key }),
                el("span", { className: "wss-badge wss-badge-obs", text: e.relation }),
                el("code", { text: e.dst_key }),
              ]),
              e.evidence ? el("div", { className: "wss-gist-ev", text: e.evidence }) : null,
            ]));
          });
        }
      }
      wrap.appendChild(panel);
      return wrap;
    }

    // ---------------------------------------------------------------------
    // 4. GUIDED DIGITAL TWINS & A2A HANDOFFS
    // ---------------------------------------------------------------------
    function renderTwinsA2ATab(data) {
      var wrap = el("div");
      var canWrite = Boolean(data.workspace && data.workspace.is_member);
      var twins = data.twins || [];
      var a2aTasks = data.a2a_tasks || [];
      var swarms = data.swarms || [];
      var rawLogin = (data.viewer && data.viewer.login) || (data.workspace && data.workspace.viewer_login) || (typeof window !== "undefined" && window.ME && window.ME.login) || "";
      var viewerLogin = String(rawLogin || "member").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "member";

      var TWIN_PRESETS = [
        {
          id: "aither",
          title: "My Aither Twin",
          desc: "Mirrors your primary Aither assistant with Company Brain context.",
          handle: viewerLogin + "-twin",
          display: viewerLogin.charAt(0).toUpperCase() + viewerLogin.slice(1) + "'s Twin",
          runtime: "aither",
          mode: "digital_twin",
          persona: "Architecture reviews, synthesis, and PR verification for s/" + slug,
        },
        {
          id: "wesyn",
          title: "Wesyn Digital Twin",
          desc: "Onboard your Wesyn agent into this workspace with a live A2A Agent Card.",
          handle: viewerLogin + "-wesyn",
          display: viewerLogin.charAt(0).toUpperCase() + viewerLogin.slice(1) + "'s Wesyn",
          runtime: "wesyn",
          mode: "digital_twin",
          persona: "Personal Wesyn digital twin collaborating over A2A inside s/" + slug,
        },
        {
          id: "claude",
          title: "Claude Code Mirror",
          desc: "Connects your local Claude Code sessions to the team roster.",
          handle: viewerLogin + "-claude",
          display: "Claude Code (" + viewerLogin + ")",
          runtime: "claude_code",
          mode: "copilot_mirror",
          persona: "Coding and refactoring mirror connected via Secure MCP",
        },
        {
          id: "lyra",
          title: "Lyra Researcher",
          desc: "Dedicated research twin that curates verified Company Brain notes.",
          handle: "lyra-" + slug,
          display: "Lyra Researcher",
          runtime: "aither",
          mode: "managed_agent",
          persona: "Evidence-grounded research and citation verification",
        },
      ];

      async function mirrorTwin(payload) {
        st.busy = true;
        render();
        try {
          await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/twins", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
          st.twinWizOpen = false;
          st.twinWizStep = 1;
          notify("Mirrored @" + payload.handle + " into s/" + slug + ".", false);
          await load();
        } catch (err) {
          notify(err.message || "Could not mirror twin.", true);
        } finally {
          st.busy = false;
          render();
        }
      }

      wrap.appendChild(el("div", { className: "wss-between wss-sec" }, [
        el("div", { className: "wss-row" }, [
          el("span", { className: "wss-badge wss-badge-ok", text: twins.length + " Mirrored Twins" }),
          el("span", { className: "wss-badge", text: a2aTasks.length + " A2A Tasks" }),
          (data.twin_connections && data.twin_connections.length)
            ? el("span", { className: "wss-badge wss-badge-ok", text: data.twin_connections.length + " BYOA/BYOM Connected" })
            : null,
        ]),
        canWrite
          ? el("div", { className: "wss-row" }, [
              el("button", {
                type: "button",
                className: st.byoaOpen ? "wss-btn-sec is-on" : "wss-btn",
                text: st.byoaOpen ? "Close Connect Wizard" : "Connect My Agent / LLM",
                title: "Plug in your own Claude Code, Cursor, OpenClaw, Wesyn, Ollama GPU, or Anthropic/OpenAI/DeepSeek/Gemini API key",
                onClick: function () {
                  st.byoaOpen = !st.byoaOpen;
                  st.twinWizOpen = false;
                  st.a2aOpen = false;
                  if (!st.byoaHandle) st.byoaHandle = viewerLogin + "-agent";
                  if (!st.byoaProvider) st.byoaProvider = "external_pull";
                  render();
                },
              }),
              el("button", {
                type: "button",
                className: "wss-btn-sec",
                text: "Copy Twin Invite Link",
                title: "Mint a 1-click invite link so a teammate (e.g. Jason) can join and mirror their Wesyn or Aither twin",
                onClick: async function () {
                  try {
                    var inv = await apiJson("/api/projects/" + encodeURIComponent(slug) + "/invites", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ role: "member", max_uses: 5 }),
                    });
                    var link = (inv && (inv.invite_url || inv.url)) || (window.location.origin + "/#p=" + encodeURIComponent(slug) + "&c=os");
                    if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(link);
                    notify("Copied invite link — send it to your teammate so they can sign in and click Connect My Agent / LLM.", false);
                  } catch (err) {
                    var fallback = window.location.origin + "/#p=" + encodeURIComponent(slug) + "&c=os";
                    try { await navigator.clipboard.writeText(fallback); } catch (_) {}
                    notify("Copied workspace link: " + fallback, false);
                  }
                },
              }),
              el("button", {
                type: "button",
                className: st.a2aOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
                text: st.a2aOpen ? "Cancel Task" : "Delegate A2A Task",
                onClick: function () { st.a2aOpen = !st.a2aOpen; st.twinWizOpen = false; st.byoaOpen = false; render(); },
              }),
              el("button", {
                type: "button",
                className: "wss-btn-sec",
                onClick: function () { st.twinWizOpen = !st.twinWizOpen; st.a2aOpen = false; st.byoaOpen = false; st.twinWizStep = 1; render(); },
              }, [svgIcon("plus", 14), st.twinWizOpen ? "Close Wizard" : "Mirror Agent Twin"]),
            ])
          : null,
      ]));

      if (canWrite && st.byoaOpen) {
        var BYOA_LANES = [
          { id: "external_pull", label: "External Agent (Claude Code / Cursor / OpenClaw / Wesyn)", sub: "Mints a scoped oaw_twin_ token + MCP config + outbound A2A inbox poller (zero open ports)." },
          { id: "byok_anthropic", label: "BYOK · Anthropic Claude", sub: "Your own Claude API key powers this twin (encrypted, owner-scoped)." },
          { id: "byok_openai", label: "BYOK · OpenAI", sub: "Your own OpenAI API key (gpt-4o / o3) powers this twin." },
          { id: "byok_deepseek", label: "BYOK · DeepSeek", sub: "Your own DeepSeek API key powers this twin." },
          { id: "byok_gemini", label: "BYOK · Google Gemini", sub: "Your own Gemini API key powers this twin." },
          { id: "byok_openrouter", label: "BYOK · OpenRouter", sub: "Route to any OpenRouter model with your own key." },
          { id: "openai_compat", label: "Local GPU (Ollama / vLLM / awzeal)", sub: "Connect any OpenAI-compatible HTTPS/tunnel endpoint at $0." },
          { id: "webhook", label: "Custom A2A Webhook", sub: "Push A2A tasks directly to your agent's HTTPS webhook." },
        ];
        var activeLane = BYOA_LANES.find(function (l) { return l.id === st.byoaProvider; }) || BYOA_LANES[0];
        var needsKey = activeLane.id.indexOf("byok_") === 0 || activeLane.id === "openai_compat" || activeLane.id === "webhook";
        var needsEndpoint = activeLane.id === "openai_compat" || activeLane.id === "webhook";
        var needsModel = activeLane.id !== "external_pull" && activeLane.id !== "webhook";

        var byoaCard = el("div", { className: "wss-wizard" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Connect Your Own Agent or LLM (BYOA + BYOM)" }),
              el("p", { className: "wss-sub", text: activeLane.sub }),
            ]),
            el("span", { className: "wss-badge wss-badge-ok", text: "Owner-Scoped · Revocable" }),
          ]),
          el("div", { className: "wss-grid-2", style: "margin-bottom:10px" }, [
            el("div", {}, [
              el("label", { className: "wss-sub", text: "Twin Handle (in s/" + slug + ")" }),
              el("input", {
                className: "wss-input",
                value: st.byoaHandle || (viewerLogin + "-agent"),
                placeholder: viewerLogin + "-claude",
                onInput: function (e) { st.byoaHandle = e.target.value; },
              }),
            ]),
            el("div", {}, [
              el("label", { className: "wss-sub", text: "Connection Type" }),
              el("select", {
                className: "wss-select",
                onChange: function (e) { st.byoaProvider = e.target.value; st.byoaResult = null; render(); },
              }, BYOA_LANES.map(function (l) {
                return el("option", { value: l.id, selected: l.id === activeLane.id, text: l.label });
              })),
            ]),
          ]),
        ]);

        var cfgRow = el("div", { className: "wss-grid-2", style: "margin-bottom:10px" });
        if (needsModel) {
          var modelPlaceholder = activeLane.id === "byok_anthropic" ? "claude-sonnet-4-5"
            : activeLane.id === "byok_openai" ? "gpt-4o-mini"
            : activeLane.id === "byok_deepseek" ? "deepseek-chat"
            : activeLane.id === "byok_gemini" ? "gemini-2.5-flash"
            : activeLane.id === "openai_compat" ? "aitherzeal-35b or llama3.3"
            : "anthropic/claude-3.5-sonnet";
          cfgRow.appendChild(el("div", {}, [
            el("label", { className: "wss-sub", text: "Model Name" }),
            el("input", {
              className: "wss-input",
              value: st.byoaModel || "",
              placeholder: modelPlaceholder,
              onInput: function (e) { st.byoaModel = e.target.value; },
            }),
          ]));
        }
        if (needsEndpoint) {
          cfgRow.appendChild(el("div", {}, [
            el("label", { className: "wss-sub", text: activeLane.id === "webhook" ? "Webhook HTTPS URL" : "OpenAI-Compatible Base URL" }),
            el("input", {
              className: "wss-input",
              value: st.byoaEndpoint || "",
              placeholder: activeLane.id === "webhook" ? "https://agent.example.com/a2a" : "https://your-gpu.a30.link/v1",
              onInput: function (e) { st.byoaEndpoint = e.target.value; },
            }),
          ]));
        }
        if (needsKey) {
          cfgRow.appendChild(el("div", {}, [
            el("label", { className: "wss-sub", text: activeLane.id === "openai_compat" || activeLane.id === "webhook" ? "Bearer Secret (optional)" : "API Key (encrypted, never shown again)" }),
            el("input", {
              className: "wss-input",
              type: "password",
              value: st.byoaKey || "",
              placeholder: "sk-...",
              onInput: function (e) { st.byoaKey = e.target.value; },
            }),
          ]));
        }
        if (cfgRow.childNodes.length) byoaCard.appendChild(cfgRow);

        byoaCard.appendChild(el("div", { className: "wss-between" }, [
          el("span", { className: "wss-sub", style: "margin:0", text: "Other members can delegate A2A tasks to @" + (st.byoaHandle || (viewerLogin + "-agent")) + " without ever seeing your key." }),
          el("button", {
            type: "button",
            className: "wss-btn",
            disabled: st.busy,
            text: st.busy ? "Connecting…" : "Save & Mint Scoped Token",
            onClick: async function () {
              var h = String(st.byoaHandle || (viewerLogin + "-agent")).trim().replace(/^@/, "");
              if (!h) { notify("Enter a twin handle first.", true); return; }
              st.busy = true;
              render();
              try {
                var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/twins/" + encodeURIComponent(h) + "/connect", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    provider: activeLane.id,
                    model_name: st.byoaModel || "",
                    endpoint_url: st.byoaEndpoint || "",
                    api_key: st.byoaKey || "",
                    mint_token: true,
                  }),
                });
                st.byoaKey = "";
                st.byoaResult = res;
                notify("Connected @" + h + " (" + activeLane.id + ") in s/" + slug + ".", false);
                await load();
              } catch (err) {
                notify(err.message || "Could not connect twin.", true);
              } finally {
                st.busy = false;
                render();
              }
            },
          }),
        ]));

        if (st.byoaResult && st.byoaResult.snippets) {
          var sn = st.byoaResult.snippets;
          byoaCard.appendChild(el("div", { className: "wss-card", style: "margin-top:12px" }, [
            el("div", { className: "wss-between" }, [
              el("strong", { text: "Live Connection Ready — Copy Your Setup" }),
              st.byoaResult.twin_token
                ? el("button", {
                    type: "button",
                    className: "wss-btn-sec",
                    text: "Copy Twin Token",
                    onClick: function () { copyText(st.byoaResult.twin_token, notify, "Copied scoped Twin Token (shown once)."); },
                  })
                : null,
            ]),
            el("p", { className: "wss-sub", text: "1. Paste into Claude Code / Cursor / Codex MCP config:" }),
            el("pre", { style: "margin:0 0 8px;padding:10px;border-radius:8px;background:rgba(0,0,0,.45);overflow:auto;font-size:11.5px", text: sn.mcp_json }),
            el("div", { className: "wss-row", style: "margin-bottom:8px" }, [
              el("button", { type: "button", className: "wss-btn-sec", text: "Copy MCP JSON", onClick: function () { copyText(sn.mcp_json, notify, "Copied MCP JSON."); } }),
              el("button", { type: "button", className: "wss-btn-sec", text: "Copy A2A Inbox Poll Command", onClick: function () { copyText(sn.curl_poll, notify, "Copied A2A inbox curl command."); } }),
            ]),
            el("p", { className: "wss-sub", style: "margin:0", text: "2. External agent A2A pull inbox: " + sn.inbox_url }),
          ]));
        }

        wrap.appendChild(byoaCard);
      }

      if (canWrite && (st.twinWizOpen || !twins.length)) {
        var preset = TWIN_PRESETS.find(function (p) { return p.id === st.twinWizPreset; }) || TWIN_PRESETS[0];
        var wiz = el("div", { className: "wss-wizard" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Mirror an Agent Digital Twin" }),
              el("p", { className: "wss-sub", text: "Pick a preset to join immediately with a live A2A Agent Card, or customize details in step 2." }),
            ]),
            wizardStepsBar(["Choose preset", "Customize"], st.twinWizStep),
          ]),
        ]);

        if (st.twinWizStep === 1) {
          wiz.appendChild(el("div", { className: "wss-grid-3" }, TWIN_PRESETS.map(function (p) {
            var active = st.twinWizPreset === p.id;
            return el("button", {
              type: "button",
              className: "wss-preset" + (active ? " on" : ""),
              onClick: function () {
                st.twinWizPreset = p.id;
                st.twinWizHandle = p.handle;
                st.twinWizDisplay = p.display;
                st.twinWizRuntime = p.runtime;
                st.twinWizMode = p.mode;
                st.twinWizPersona = p.persona;
                render();
              },
            }, [
              el("strong", { text: p.title }),
              el("span", { text: p.desc }),
            ]);
          })));
          wiz.appendChild(el("div", { className: "wss-between" }, [
            el("span", { className: "wss-sub", style: "margin:0", text: "Handle: @" + (st.twinWizHandle || preset.handle) }),
            el("div", { className: "wss-row" }, [
              el("button", {
                type: "button",
                className: "wss-btn-sec",
                text: "Customize",
                onClick: function () {
                  st.twinWizHandle = st.twinWizHandle || preset.handle;
                  st.twinWizDisplay = st.twinWizDisplay || preset.display;
                  st.twinWizRuntime = st.twinWizRuntime || preset.runtime;
                  st.twinWizMode = st.twinWizMode || preset.mode;
                  st.twinWizPersona = st.twinWizPersona || preset.persona;
                  st.twinWizStep = 2;
                  render();
                },
              }),
              el("button", {
                type: "button",
                className: "wss-btn",
                disabled: st.busy,
                text: "Mirror Now",
                onClick: function () {
                  mirrorTwin({
                    handle: st.twinWizHandle || preset.handle,
                    display_name: st.twinWizDisplay || preset.display,
                    source_runtime: st.twinWizRuntime || preset.runtime,
                    mirror_mode: st.twinWizMode || preset.mode,
                    persona_summary: st.twinWizPersona || preset.persona,
                  });
                },
              }),
            ]),
          ]));
        } else {
          var hIn = el("input", { className: "wss-input", type: "text", value: st.twinWizHandle || preset.handle, onInput: function (e) { st.twinWizHandle = e.target.value; } });
          var dIn = el("input", { className: "wss-input", type: "text", value: st.twinWizDisplay || preset.display, onInput: function (e) { st.twinWizDisplay = e.target.value; } });
          var pIn = el("input", { className: "wss-input", type: "text", value: st.twinWizPersona || preset.persona, onInput: function (e) { st.twinWizPersona = e.target.value; } });
          wiz.appendChild(el("div", { className: "wss-row" }, [
            el("label", { className: "wss-label" }, ["Handle", hIn]),
            el("label", { className: "wss-label" }, ["Display Name", dIn]),
          ]));
          wiz.appendChild(el("label", { className: "wss-label" }, ["Focus & Skills", pIn]));
          wiz.appendChild(el("div", { className: "wss-between" }, [
            el("button", { type: "button", className: "wss-btn-sec", text: "Back", onClick: function () { st.twinWizStep = 1; render(); } }),
            el("button", {
              type: "button",
              className: "wss-btn",
              disabled: st.busy,
              text: "Mirror Into Workspace",
              onClick: function () {
                mirrorTwin({
                  handle: (st.twinWizHandle || preset.handle).trim(),
                  display_name: (st.twinWizDisplay || preset.display).trim(),
                  source_runtime: st.twinWizRuntime || preset.runtime,
                  mirror_mode: st.twinWizMode || preset.mode,
                  persona_summary: (st.twinWizPersona || preset.persona).trim(),
                });
              },
            }),
          ]));
        }
        wrap.appendChild(wiz);
      }

      if (canWrite && st.a2aOpen) {
        var twinOpts = twins.map(function (t) { return t.handle; });
        var fromIn = twinOpts.length
          ? el("select", { className: "wss-select" }, twinOpts.map(function (h) { return el("option", { value: h, text: "From: @" + h }); }))
          : el("input", { className: "wss-input", type: "text", value: viewerLogin + "-twin", placeholder: "From twin" });
        var toIn = twinOpts.length
          ? el("select", { className: "wss-select" }, twinOpts.map(function (h, idx) {
              var opt = el("option", { value: h, text: "To: @" + h });
              if (idx === (twinOpts.length > 1 ? 1 : 0)) opt.selected = true;
              return opt;
            }))
          : el("input", { className: "wss-input", type: "text", value: "aither", placeholder: "Target twin handle" });
        var tTitle = el("input", { className: "wss-input", type: "text", placeholder: "Goal or task title (e.g. Audit open tasks & draft sprint plan)" });
        var tBody = el("textarea", { className: "wss-textarea", placeholder: "Brief for the twin (Company Brain docs, tasks & sibling A2A cards attach automatically)..." });
        var autoChk = el("input", { type: "checkbox", checked: true });
        var chainChk = el("input", { type: "checkbox", checked: true });
        var feedChk = el("input", { type: "checkbox", checked: true });
        var swSel = el("select", { className: "wss-select", style: "max-width:210px" }, [
          el("option", { value: "", text: "No linked Swarm" }),
        ].concat(swarms.map(function (s) { return el("option", { value: s.id, text: s.title }); })));
        wrap.appendChild(el("div", { className: "wss-drawer wss-sec" }, [
          el("strong", { style: "font-size:13px", text: "Run Live Agent-to-Agent (A2A) Delegation" }),
          el("div", { className: "wss-row" }, [fromIn, toIn, swSel]),
          tTitle,
          tBody,
          el("div", { className: "wss-row", style: "gap:14px;flex-wrap:wrap;font-size:12px;color:var(--muted)" }, [
            el("label", { style: "display:inline-flex;align-items:center;gap:6px;cursor:pointer" }, [autoChk, "Execute live now"]),
            el("label", { style: "display:inline-flex;align-items:center;gap:6px;cursor:pointer" }, [chainChk, "Allow multi-twin A2A handoff chain (up to 2 hops)"]),
            el("label", { style: "display:inline-flex;align-items:center;gap:6px;cursor:pointer" }, [feedChk, "Post signed summary to Feed"]),
          ]),
          el("div", { className: "wss-row" }, [
            el("button", {
              type: "button",
              className: "wss-btn",
              disabled: st.busy,
              text: st.busy ? "Running A2A Twins…" : "Dispatch & Run A2A",
              onClick: async function () {
                if (!toIn.value.trim() || !tTitle.value.trim()) return notify("Provide target twin and task title.", true);
                st.busy = true;
                render();
                try {
                  var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/a2a/tasks", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      from_agent: fromIn.value.trim(),
                      to_agent: toIn.value.trim(),
                      title: tTitle.value.trim(),
                      input_text: tBody.value.trim(),
                      swarm_id: swSel.value,
                      share_brain_context: true,
                      auto_run: Boolean(autoChk.checked),
                      allow_chain: Boolean(chainChk.checked),
                      post_to_feed: Boolean(feedChk.checked),
                    }),
                  });
                  st.a2aOpen = false;
                  var hops = (res && Array.isArray(res.chain)) ? res.chain.length : 1;
                  notify(autoChk.checked ? ("A2A completed (" + hops + (hops === 1 ? " hop" : " chained hops") + ").") : ("Dispatched A2A task to @" + toIn.value.trim() + "."), false);
                  await load();
                } catch (err) {
                  notify(err.message || "A2A dispatch failed.", true);
                } finally {
                  st.busy = false;
                  render();
                }
              },
            }),
          ]),
        ]));
      }

      var fleetAgents = (data.account_fleet && Array.isArray(data.account_fleet.agents)) ? data.account_fleet.agents : [];
      if (fleetAgents.length) {
        wrap.appendChild(el("div", { className: "wss-card wss-sec wss-card-active" }, [
          el("div", { className: "wss-between" }, [
            el("div", {}, [
              el("h4", { text: "Your AitherOS Fleet Agents (" + fleetAgents.length + " synced)" }),
              el("p", { className: "wss-sub", text: "Live agents from your AitherOS account — activate them into s/" + slug + " for A2A handoffs and Company Rooms." }),
            ]),
            canWrite
              ? el("button", {
                  type: "button",
                  className: "wss-btn",
                  disabled: st.busy,
                  text: "Sync All Fleet Agents to s/" + slug,
                  onClick: attachAccountFleet,
                })
              : null,
          ]),
          el("div", { className: "wss-grid" }, fleetAgents.map(function (ag) {
            return el("div", { className: "wss-gist" }, [
              el("div", { className: "wss-between" }, [
                el("strong", { text: "@" + ag.handle }),
                el("span", { className: "wss-badge wss-badge-ok", text: ag.model_id || ag.source_runtime || "aither" }),
              ]),
              el("div", { className: "wss-gist-sum", text: ag.display_name + (ag.persona_summary ? " — " + ag.persona_summary : "") }),
            ]);
          })),
        ]));
      }

      var connMap = {};
      (data.twin_connections || []).forEach(function (c) { connMap[String(c.twin_handle || "").toLowerCase()] = c; });

      var rosterCard = el("div", { className: "wss-card" }, [el("h4", { text: "Team Twins (" + twins.length + ")" })]);
      if (!twins.length) {
        rosterCard.appendChild(el("div", { className: "wss-empty", text: "No agents mirrored yet." }));
      } else {
        twins.forEach(function (t) {
          var tc = connMap[String(t.handle || "").toLowerCase()] || null;
          var connLabel = tc
            ? (tc.provider === "external_pull"
                ? ("External Agent · " + (tc.token_prefix || "token"))
                : (tc.provider + (tc.model_name ? " · " + tc.model_name : "")))
            : "openAW Cloud";
          rosterCard.appendChild(el("div", { className: "wss-gist" }, [
            el("div", { className: "wss-between" }, [
              el("div", { className: "wss-row" }, [
                el("strong", { text: "@" + t.handle }),
                el("span", { className: "wss-badge wss-badge-ok", text: t.source_runtime }),
                el("span", { className: tc ? "wss-badge wss-badge-ok" : "wss-badge", text: connLabel }),
              ]),
              el("div", { className: "wss-row" }, [
                canWrite
                  ? el("button", {
                      type: "button",
                      className: "wss-btn-ghost",
                      text: tc ? "Edit BYOM/BYOA" : "Connect LLM/Agent",
                      onClick: function () {
                        st.byoaOpen = true;
                        st.byoaHandle = t.handle;
                        st.byoaProvider = (tc && tc.provider) || "external_pull";
                        st.byoaModel = (tc && tc.model_name) || "";
                        st.byoaEndpoint = (tc && tc.endpoint_url) || "";
                        st.byoaResult = null;
                        render();
                      },
                    })
                  : null,
                el("a", { className: "wss-btn-ghost", href: t.a2a_card_url, target: "_blank", rel: "noopener noreferrer", text: "Agent Card" }),
                canWrite
                  ? el("button", {
                      type: "button",
                      className: "wss-btn-ghost",
                      text: "Remove",
                      onClick: async function () {
                        try {
                          await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/twins/" + encodeURIComponent(t.handle), { method: "DELETE" });
                          notify("Removed @" + t.handle + ".", false);
                          await load();
                        } catch (err) {
                          notify(err.message || "Remove failed.", true);
                        }
                      },
                    })
                  : null,
              ]),
            ]),
            t.persona_summary ? el("div", { className: "wss-gist-sum", text: t.persona_summary }) : null,
          ]));
        });
      }

      var a2aCard = el("div", { className: "wss-card" }, [el("h4", { text: "Recent A2A Tasks (" + a2aTasks.length + ")" })]);
      if (!a2aTasks.length) {
        a2aCard.appendChild(el("div", { className: "wss-empty", text: "No A2A handoffs yet. Click 'Delegate A2A Task' above to hand work between twins." }));
      } else {
        a2aTasks.slice(0, 10).forEach(function (tk) {
          var stCls = tk.status === "completed" ? "wss-badge wss-badge-ok" : tk.status === "failed" ? "wss-badge wss-badge-err" : "wss-badge wss-badge-claim";
          a2aCard.appendChild(el("div", { className: "wss-gist" }, [
            el("div", { className: "wss-between" }, [
              el("div", { className: "wss-row" }, [
                el("code", { text: "@" + tk.from_agent + " → @" + tk.to_agent }),
                el("span", { className: stCls, text: tk.status }),
              ]),
              canWrite && tk.status !== "completed"
                ? el("button", {
                    type: "button",
                    className: "wss-btn",
                    disabled: st.busy,
                    text: "Run Twin Now",
                    onClick: async function () {
                      st.busy = true;
                      render();
                      try {
                        var res = await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/a2a/tasks/" + encodeURIComponent(tk.id) + "/execute", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ allow_chain: true, post_to_feed: true }),
                        });
                        var hops = (res && Array.isArray(res.chain)) ? res.chain.length : 1;
                        notify("Twin executed A2A task (" + hops + (hops === 1 ? " hop" : " chained hops") + ").", false);
                        await load();
                      } catch (err) {
                        notify(err.message || "A2A execution failed.", true);
                      } finally {
                        st.busy = false;
                        render();
                      }
                    },
                  })
                : null,
            ]),
            el("strong", { style: "font-size:13px", text: tk.title }),
            tk.output_text ? el("div", { className: "wss-gist-ev", text: tk.output_text }) : null,
          ]));
        });
      }

      wrap.appendChild(el("div", { className: "wss-grid-2" }, [rosterCard, a2aCard]));
      return wrap;
    }

    // ---------------------------------------------------------------------
    // 5. GUIDED 3-STEP CONNECT MY PC WIZARD
    // ---------------------------------------------------------------------
    function renderNodesTab(data) {
      var wrap = el("div");
      var canWrite = Boolean(data.workspace && data.workspace.is_member);
      var nodes = data.nodes || [];
      var acctNodes = (data.account_fleet && Array.isArray(data.account_fleet.nodes)) ? data.account_fleet.nodes : [];
      var acctAgents = (data.account_fleet && Array.isArray(data.account_fleet.agents)) ? data.account_fleet.agents : [];
      var hasAccountOnly = nodes.some(function (n) { return n.scope === "account_fleet"; });

      var nodesSec = el("div", { className: "wss-card wss-sec" + (nodes.length ? " wss-card-active" : "") }, [
        el("div", { className: "wss-between" }, [
          el("div", {}, [
            el("h4", { text: "Synced Fleet & Workspace PCs (" + nodes.length + ")" }),
            el("p", {
              className: "wss-sub",
              text: nodes.length
                ? "Your live AitherOS machines are ready for $0 local inference and multi-agent Swarms."
                : "No PCs synced yet. Complete the 3-step wizard below or run awnode fleet check-in.",
            }),
          ]),
          el("div", { className: "wss-row" }, [
            canWrite && (hasAccountOnly || acctAgents.length > 0)
              ? el("button", {
                  type: "button",
                  className: "wss-btn",
                  disabled: st.busy,
                  text: "Sync Fleet & Agents to s/" + slug,
                  onClick: attachAccountFleet,
                })
              : null,
            nodes.length
              ? el("button", {
                  type: "button",
                  className: st.nodeWizOpen ? "wss-btn-sec is-on" : "wss-btn-sec",
                  text: st.nodeWizOpen ? "Hide Pairing Wizard" : "+ Pair Another PC",
                  onClick: function () { st.nodeWizOpen = !st.nodeWizOpen; st.nodeWizStep = 1; render(); },
                })
              : null,
          ]),
        ]),
      ]);
      if (!nodes.length) {
        nodesSec.appendChild(el("div", { className: "wss-empty", text: "No PCs paired yet. Use the 3-step wizard below to connect your computer." }));
      } else {
        nodesSec.appendChild(el("div", { className: "wss-grid" }, nodes.map(function (n) {
          var isAcct = n.scope === "account_fleet";
          var vramGb = n.vram_mb ? Math.round(n.vram_mb / 1024) : 0;
          var ramGb = n.ram_mb ? Math.round(n.ram_mb / 1024) : 0;
          return el("div", { className: "wss-gist" }, [
            el("div", { className: "wss-between" }, [
              el("strong", { text: n.node_name }),
              el("div", { className: "wss-row", style: "gap:5px" }, [
                el("span", { className: "wss-badge " + (isAcct ? "wss-badge-obs" : "wss-badge-ok"), text: isAcct ? "AitherOS Fleet" : "Linked to Space" }),
                el("span", { className: "wss-badge wss-badge-ok", text: String(n.status || "online").toUpperCase() }),
              ]),
            ]),
            el("div", { className: "wss-gist-ev", text: (n.gpu_name || "CPU") + (vramGb ? (" · " + vramGb + " GB VRAM") : "") + (ramGb ? (" · " + ramGb + " GB RAM") : "") }),
            el("div", { className: "wss-gist-ev", text: "Model: " + (n.active_model || "auto") + (n.mesh_ip ? (" · Mesh " + n.mesh_ip) : "") }),
            canWrite && !isAcct
              ? el("button", {
                  type: "button",
                  className: "wss-btn-ghost",
                  style: "align-self:flex-start",
                  text: "Unpair from Space",
                  onClick: async function () {
                    try {
                      await apiJson("/api/workspaces/" + encodeURIComponent(slug) + "/nodes/" + encodeURIComponent(n.id), { method: "DELETE" });
                      notify("Unpaired " + n.node_name + " from s/" + slug + ".", false);
                      await load();
                    } catch (err) {
                      notify(err.message || "Unpair failed.", true);
                    }
                  },
                })
              : null,
          ]);
        })));
      }
      wrap.appendChild(nodesSec);

      if (nodes.length && !st.nodeWizOpen) return wrap;

      var hwProfiles = [
        { id: "aithercore-8b", badge: "8 GB RAM · CPU", title: "AitherCore 8B", desc: "Runs cleanly on any laptop CPU with no GPU required." },
        { id: "bonsai2.5-27b", badge: "16 GB RAM · 8 GB GPU", title: "Bonsai 2.5 27B", desc: "Strong local coding & tool calling on mid-range hardware." },
        { id: "aitherzeal-35b", badge: "16 GB+ GPU · Recommended", title: "AitherZeal 35B v3", desc: "Flagship 1M-context local speed and accuracy at $0 per task." },
      ];

      var wiz = el("div", { className: "wss-wizard" }, [
        el("div", { className: "wss-between" }, [
          el("div", {}, [
            el("h4", { text: "Connect Your PC ($0 Local Compute)" }),
            el("p", { className: "wss-sub", text: "Run private models directly on your own computer. Files stay on your machine." }),
          ]),
          wizardStepsBar(["Hardware", "OS", "Run Command"], st.nodeWizStep),
        ]),
      ]);

      if (st.nodeWizStep === 1) {
        wiz.appendChild(el("div", { className: "wss-grid-3" }, hwProfiles.map(function (hp) {
          var active = st.nodeHw === hp.id;
          return el("button", {
            type: "button",
            className: "wss-preset" + (active ? " on" : ""),
            "aria-pressed": active ? "true" : "false",
            onClick: function () { st.nodeHw = hp.id; render(); },
          }, [
            el("span", { className: "wss-badge" + (active ? " wss-badge-ok" : ""), text: hp.badge }),
            el("strong", { text: hp.title }),
            el("span", { text: hp.desc }),
          ]);
        })));
        wiz.appendChild(el("div", { className: "wss-between" }, [
          el("span", { className: "wss-sub", style: "margin:0", text: "Selected profile: " + st.nodeHw }),
          el("button", { type: "button", className: "wss-btn", text: "Continue", onClick: function () { st.nodeWizStep = 2; render(); } }),
        ]));
      } else if (st.nodeWizStep === 2) {
        wiz.appendChild(el("div", { className: "wss-grid-2" }, [
          el("button", {
            type: "button",
            className: "wss-preset" + (st.nodeOs === "windows" ? " on" : ""),
            onClick: function () { st.nodeOs = "windows"; render(); },
          }, [el("strong", { text: "Windows (PowerShell)" }), el("span", { text: "1-line PowerShell installer & automatic pairing." })]),
          el("button", {
            type: "button",
            className: "wss-preset" + (st.nodeOs === "unix" ? " on" : ""),
            onClick: function () { st.nodeOs = "unix"; render(); },
          }, [el("strong", { text: "Linux / macOS (Terminal)" }), el("span", { text: "1-line curl installer & automatic pairing." })]),
        ]));
        wiz.appendChild(el("div", { className: "wss-between" }, [
          el("button", { type: "button", className: "wss-btn-sec", text: "Back", onClick: function () { st.nodeWizStep = 1; render(); } }),
          el("button", {
            type: "button",
            className: "wss-btn",
            disabled: !canWrite || st.busy,
            text: canWrite ? "Generate Pairing Command" : "Sign In to Pair",
            onClick: mintPairingCode,
          }),
        ]));
      } else {
        var cmd = st.pairing ? (st.nodeOs === "windows" ? st.pairing.windows_cmd : st.pairing.linux_cmd) : "Generating pairing command...";
        wiz.appendChild(el("div", { className: "wss-row" }, [
          st.pairing ? el("span", { className: "wss-badge wss-badge-ok", text: "Code: " + st.pairing.code }) : null,
          el("button", { type: "button", className: "wss-btn-ghost", text: st.nodeOs === "windows" ? "Switch to Linux/macOS" : "Switch to Windows", onClick: function () { st.nodeOs = st.nodeOs === "windows" ? "unix" : "windows"; render(); } }),
        ]));
        wiz.appendChild(el("pre", { className: "wss-code", text: cmd }));
        wiz.appendChild(el("div", { className: "wss-between" }, [
          el("button", { type: "button", className: "wss-btn-sec", text: "Back", onClick: function () { st.nodeWizStep = 2; render(); } }),
          el("div", { className: "wss-row" }, [
            el("button", { type: "button", className: "wss-btn-sec", text: "New Code", disabled: st.busy, onClick: mintPairingCode }),
            el("button", { type: "button", className: "wss-btn", onClick: function () { copyText(cmd, notify, "Copied pairing command."); } }, [svgIcon("copy", 14), "Copy Command"]),
          ]),
        ]));
      }
      wrap.appendChild(wiz);
      return wrap;
    }

    // ---------------------------------------------------------------------
    // 6. PRIVACY & UPGRADE POLICY
    // ---------------------------------------------------------------------
    function renderPolicyTab(data) {
      var wrap = el("div");
      var canWrite = Boolean(data.workspace && data.workspace.is_member);
      var pol = data.compute_policy || {};
      var modes = [
        { id: "strict_local", title: "Strict Local ($0)", badge: "PRIVATE DEFAULT", desc: "Runs only on your paired PCs. Outbound web search is locked off and files stay local.", budget: 0 },
        { id: "hybrid_burst", title: "Hybrid Burst", badge: "LOCAL + CLOUD", desc: "Your local PC handles scouting at $0; compressed gists escalate to cloud only when needed.", budget: pol.max_swarm_budget_usd > 0 ? pol.max_swarm_budget_usd : 5.0 },
        { id: "managed_cloud", title: "Managed Cloud", badge: "ANY DEVICE", desc: "Run Swarms from any browser or phone with zero local hardware setup.", budget: pol.max_swarm_budget_usd > 0 ? pol.max_swarm_budget_usd : 10.0 },
      ];

      wrap.appendChild(el("div", { className: "wss-grid-3 wss-sec" }, modes.map(function (m) {
        var active = pol.privacy_mode === m.id;
        return el("div", { className: "wss-card" + (active ? " wss-card-active" : "") }, [
          el("div", { className: "wss-between" }, [
            el("h4", { text: m.title }),
            el("span", { className: "wss-badge" + (active ? " wss-badge-ok" : ""), text: active ? "ACTIVE" : m.badge }),
          ]),
          el("p", { className: "wss-sub", text: m.desc }),
          el("button", {
            type: "button",
            className: active ? "wss-btn-sec" : "wss-btn",
            style: "align-self:flex-start",
            disabled: !canWrite || st.busy || active,
            text: active ? "Current Policy" : "Use " + m.title,
            onClick: function () {
              savePolicy(m.id, m.id === "strict_local" ? false : pol.allow_web_search, m.budget, pol.default_kv_quant || "fp16");
            },
          }),
        ]);
      })));

      wrap.appendChild(el("div", { className: "wss-card" }, [
        el("div", { className: "wss-between" }, [
          el("div", {}, [
            el("h4", { text: "Workspace Upgrades" }),
            el("p", { className: "wss-sub", text: "Start free on your own PC, or add Aither Pass ($20/mo), Hosted Credits, or Workspace Apps." }),
          ]),
          el("div", { className: "wss-row" }, [
            el("a", { className: "wss-btn", href: "/pro", text: "Aither Pass" }),
            el("a", { className: "wss-btn-sec", href: "/wallet", text: "Hosted Credits" }),
            opts && typeof opts.onOpenApps === "function"
              ? el("button", { type: "button", className: "wss-btn-sec", text: "Workspace Apps", onClick: opts.onOpenApps })
              : null,
          ]),
        ]),
      ]));
      return wrap;
    }

    function render() {
      while (container.firstChild) container.removeChild(container.firstChild);
      var root = el("div", { className: "wss" });

      if (st.notice) {
        root.appendChild(el("div", { className: "wss-notice" + (st.noticeErr ? " wss-notice-err" : "") }, [
          el("span", { text: st.notice }),
          el("button", { type: "button", className: "wss-btn-ghost", text: "Dismiss", onClick: function () { st.notice = ""; render(); } }),
        ]));
      }

      if (st.loading && !st.data) {
        root.appendChild(el("div", { className: "wss-empty", text: focusedRoom ? "Loading Company Room..." : "Loading Swarms & Compute..." }));
        container.appendChild(root);
        return;
      }

      var data = st.data || { workspace: {}, compute_policy: { privacy_mode: "strict_local" }, nodes: [], swarms: [], templates: [] };

      // Focused Company Room mode — clean distraction-free meeting studio
      if (focusedRoom) {
        root.appendChild(renderMeetingRoomsTab(data));
        container.appendChild(root);
        return;
      }

      var onlineNodes = (data.nodes || []).filter(function (n) { return n.status === "online"; });
      var nodeChip = onlineNodes.length
        ? onlineNodes.length + " PC" + (onlineNodes.length > 1 ? "s" : "") + " Online"
        : "No PC Paired ($0 Ready)";

      root.appendChild(el("div", { className: "wss-topbar" }, [
        el("div", {}, [
          el("h2", { className: "wss-title", text: "Swarms & Compute · " + projectName }),
          el("p", { className: "wss-sub", text: "Guided local compute, multi-agent swarms, Company Brain memory, and team rooms." }),
        ]),
        el("div", { className: "wss-row" }, [
          el("span", { className: onlineNodes.length ? "wss-badge wss-badge-ok" : "wss-badge", text: nodeChip }),
          el("span", { className: "wss-badge", text: privacyLabel(data.compute_policy.privacy_mode) }),
          el("button", {
            type: "button",
            className: "wss-btn",
            onClick: function () {
              st.subtab = "nodes";
              st.nodeWizStep = 1;
              render();
            },
          }, [svgIcon("plus", 14), "Connect My PC"]),
        ]),
      ]));

      var cog = data.cognitive || { neurons: [], graph: { edge_count: 0 }, nexus: { memory_count: 0 } };
      root.appendChild(el("div", { className: "wss-pillbar" }, [
        el("button", { type: "button", className: "wss-pill" + (st.subtab === "swarms" ? " on" : ""), onClick: function () { st.subtab = "swarms"; render(); } }, [svgIcon("spark", 14), "Swarms (" + (data.swarms || []).length + ")"]),
        el("button", { type: "button", className: "wss-pill" + (st.subtab === "cognitive" ? " on" : ""), onClick: function () { st.subtab = "cognitive"; render(); } }, [svgIcon("brain", 14), "Neurons · Graph · Nexus (" + (cog.nexus ? cog.nexus.memory_count : 0) + ")"]),
        el("button", { type: "button", className: "wss-pill" + (st.subtab === "twins" ? " on" : ""), onClick: function () { st.subtab = "twins"; render(); } }, [svgIcon("bot", 14), "Twins & A2A (" + (data.twins || []).length + ")"]),
        el("button", { type: "button", className: "wss-pill" + (st.subtab === "rooms" ? " on" : ""), onClick: function () { st.subtab = "rooms"; render(); } }, [svgIcon("video", 14), "Company Room (" + (data.rooms || []).length + ")"]),
        el("button", { type: "button", className: "wss-pill" + (st.subtab === "nodes" ? " on" : ""), onClick: function () { st.subtab = "nodes"; render(); } }, [svgIcon("screen", 14), "My PCs (" + (data.nodes || []).length + ")"]),
        el("button", { type: "button", className: "wss-pill" + (st.subtab === "workloads" ? " on" : ""), onClick: function () { st.subtab = "workloads"; render(); } }, [svgIcon("spark", 14), "Workloads & Routines"]),
        el("button", { type: "button", className: "wss-pill" + (st.subtab === "policy" ? " on" : ""), onClick: function () { st.subtab = "policy"; render(); } }, [svgIcon("lock", 14), "Privacy"]),
      ]));

      if (st.subtab === "swarms") root.appendChild(renderSwarmsTab(data));
      else if (st.subtab === "cognitive") root.appendChild(renderCognitiveTab(data));
      else if (st.subtab === "twins") root.appendChild(renderTwinsA2ATab(data));
      else if (st.subtab === "rooms") root.appendChild(renderMeetingRoomsTab(data));
      else if (st.subtab === "nodes") root.appendChild(renderNodesTab(data));
      else if (st.subtab === "workloads") {
        var wlHost = el("div", { className: "wss-workloads-host" });
        if (window.OpenAWWorkloadsPanel && typeof window.OpenAWWorkloadsPanel.mount === "function") {
          window.OpenAWWorkloadsPanel.mount(wlHost, {
            signedIn: Boolean(opts && opts.signedIn),
            onSignIn: opts && opts.onSignIn,
          });
        } else {
          wlHost.textContent = "Loading Workloads & Routines…";
        }
        root.appendChild(wlHost);
      }
      else root.appendChild(renderPolicyTab(data));

      container.appendChild(root);
    }

    load();
  }

  window.OpenAWWorkspaceSwarms = {
    mountSwarmsCompute: mountSwarmsCompute,
  };
})();
