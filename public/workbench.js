/* openAW Antigravity-Style Persistent Multi-Tab Right Workbench
 * Strict CSP compliant (zero inline event handlers), pure theme variables.
 * Exposes window.OpenAWWorkbench
 */
(function (global) {
  "use strict";

  const STORE_KEY = "openaw.wb.v1";

  const IC = {
    plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    close: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    expand: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
    shrink: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
    pane: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    feed: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="13" y2="13"/></svg>',
    chat: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    agents: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>',
    os: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    term: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
    browser: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    docs: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
    tasks: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    code: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
    room: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
    apps: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    user: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    ws: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
    ext: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
    sideq: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><line x1="12" y1="8.5" x2="12" y2="14.5"/><line x1="9" y1="11.5" x2="15" y2="11.5"/></svg>',
    plugins: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/><circle cx="12" cy="12" r="3"/></svg>',
    dots: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>',
    chev: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
    chevR: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>',
    remote: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="7" rx="2"/><rect x="2" y="13" width="20" height="7" rx="2"/><circle cx="6" cy="7.5" r="1"/><circle cx="6" cy="16.5" r="1"/></svg>',
    mail: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/></svg>',
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  const HOME_BLOCKED_CHANNELS = new Set(["dev", "rfcs", "roadmap", "github", "contribute", "__dev__", "__mesh__", "__gtm__", "__swarms__"]);
  const HOME_DEFAULT_TAGS = ["Note", "Plan", "Update"];
  const HOME_DEV_TAG_MAP = {
    release: "Update",
    milestone: "Plan",
    progress: "Note",
    weekly: "Update",
    rfc: "Plan",
    architecture: "Plan",
    design: "Plan",
    roadmap: "Plan",
  };

  function isHomeProjectMeta(p) {
    if (!p || typeof p !== "object") return false;
    const gk = String(p.group_kind || "").toLowerCase();
    if (gk === "family" || gk === "home" || gk === "homeos" || gk === "personal") return true;
    const wl = (p.world_link && typeof p.world_link === "object") ? p.world_link : {};
    const ek = String(wl.entity_kind || wl.kind || p.entity_kind || "").toLowerCase();
    return ek === "home" || ek === "family" || ek === "homeos" || ek === "personal";
  }

  function isHomeBlockedChannelKey(key) {
    return HOME_BLOCKED_CHANNELS.has(String(key || "").trim().toLowerCase());
  }

  function homeFriendlyTag(raw) {
    const s = String(raw || "").trim();
    if (!s) return "Note";
    const mapped = HOME_DEV_TAG_MAP[s.toLowerCase()];
    return mapped || s;
  }

  function homeDisplayTagsFor(rawTags) {
    const list = Array.isArray(rawTags) ? rawTags : [];
    const out = [];
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const clean = homeFriendlyTag(list[i]);
      const k = clean.toLowerCase();
      if (!seen[k]) {
        seen[k] = true;
        out.push(clean);
      }
    }
    for (let j = 0; j < HOME_DEFAULT_TAGS.length; j++) {
      const d = HOME_DEFAULT_TAGS[j];
      if (!seen[d.toLowerCase()]) {
        seen[d.toLowerCase()] = true;
        out.push(d);
      }
    }
    return out;
  }

  function resolveSubmitTags(chosenTags, allowedTags, homeMode) {
    const allowed = Array.isArray(allowedTags) ? allowedTags : [];
    const chosen = Array.isArray(chosenTags) ? chosenTags.filter(Boolean) : [];
    if (!homeMode) {
      return chosen.length ? chosen.slice() : (allowed.length ? [allowed[0]] : []);
    }
    const desired = chosen.length ? chosen.slice() : [homeDisplayTagsFor(allowed)[0] || "Update"];
    if (!allowed.length) return desired;
    const matched = [];
    for (let i = 0; i < desired.length; i++) {
      const wantLow = String(desired[i]).toLowerCase();
      const hit = allowed.find(function (a) { return String(a || "").toLowerCase() === wantLow; });
      if (hit && matched.indexOf(hit) === -1) matched.push(hit);
    }
    if (matched.length) return matched;
    const safeAllowed = allowed.find(function (a) { return !HOME_DEV_TAG_MAP[String(a || "").toLowerCase()]; });
    return safeAllowed ? [safeAllowed] : desired;
  }

  function newTabId() {
    return "wbt_" + Math.random().toString(36).slice(2, 9);
  }

  const LAUNCH_CATALOG = [
    { kind: "feed", title: "Feed", ic: IC.feed, desc: "Cross-world LinkedIn × Reddit stream", keys: "feed posts social updates news" },
    { kind: "messenger", title: "Messages", ic: IC.chat, desc: "Direct messages, group chats & rooms", keys: "messages messenger dm chat people" },
    { kind: "mail", title: "Mail", ic: IC.mail, desc: "Workspace inbox & send email (AitherMail)", keys: "mail email inbox send compose aithermail" },
    { kind: "docs", title: "Files & Docs", ic: IC.docs, desc: "Workspace documentation, uploads & GitHub mirror", keys: "docs files notes wiki notion knowledge github sync mirror" },
    { kind: "artifact", title: "Artifacts", ic: IC.docs, desc: "Conversation & workspace plans, walkthroughs, specs", keys: "artifact artifacts walkthrough plan spec markdown" },
    { kind: "automations", title: "Automations", ic: IC.tasks, desc: "Scheduled prompts, GitHub sync & agent routines", keys: "automations routines schedule cron timer jobs" },
    { kind: "terminal", title: "Terminal", ic: IC.term, desc: "Local awsh / awdk & in-browser awnix Linux", keys: "terminal shell linux awnix awsh awdk bash cli" },
    { kind: "browser", title: "Browser", ic: IC.browser, desc: "Remote sovereign Chromium viewport", keys: "browser web chromium aitherbrowser awbrowser" },
    { kind: "sideq", title: "Side Question", ic: IC.sideq, desc: "Ask without interrupting main thread", keys: "side question ask chat parallel thread" },
    { kind: "a2a", title: "A2A Agent Threads", ic: IC.agents, desc: "Live Google A2A agent conversations", keys: "a2a agents mesh threads compass awflow" },
    { kind: "os", title: "AitherOS Living Desktop", ic: IC.os, desc: "Full desktop environment for this workspace", keys: "os desktop aitheros uprize living" },
    { kind: "tasks", title: "Tasks & Sprints", ic: IC.tasks, desc: "Kanban board, checklists & milestones", keys: "tasks kanban sprint todo issues" },
    { kind: "dev", title: "awcode · Repos & Mesh", ic: IC.code, desc: "GitHub repos, awgit, Sovereign Mesh & code", keys: "awcode dev repos github mesh code git awgraph" },
    { kind: "workspaces", title: "Workspaces", ic: IC.ws, desc: "Switch tenants, private team rooms & worlds", keys: "workspaces spaces worlds projects tenants teams" },
    { kind: "nodes", title: "awconnect · Remote Control", ic: IC.remote, desc: "awconnect (awcopilot), awdesk & mesh nodes", keys: "awconnect awcopilot remote control nodes awdesk awmesh pc" },
    { kind: "room", title: "Company Room", ic: IC.room, desc: "Live webcam, 3D room & whiteboard", keys: "room meeting video voice whiteboard" },
    { kind: "apps", title: "Plugins Marketplace", ic: IC.apps, desc: "awcode, awconnect, awsh, OccupySaaS & MCP plugins", keys: "apps plugins store install awcode awconnect awcopilot awdesk awbrain awflow" },
  ];

  const OV_SECS_KEY = "openaw.ov.secs.v2";
  const DEFAULT_OV_SECS = { artifacts: true, automations: true, agents: true, a2a: true, people: true, sideq: true, tasks: true, docs: true, workspaces: true, links: true };
  function loadOvSecs() {
    try {
      const r = JSON.parse(localStorage.getItem(OV_SECS_KEY) || "null");
      if (r && typeof r === "object") return Object.assign({}, DEFAULT_OV_SECS, r);
    } catch (_) {}
    return Object.assign({}, DEFAULT_OV_SECS);
  }
  const ovSecs = loadOvSecs();
  function saveOvSecs() { try { localStorage.setItem(OV_SECS_KEY, JSON.stringify(ovSecs)); } catch (_) {} }
  const ovCollapsed = { artifacts: false, automations: false, agents: false, a2a: false, people: false, sideq: false, tasks: true, docs: true, workspaces: true, links: true };
  let ntPluginsOpen = false;
  let ntCustOpen = false;
  const OV_CUST_ITEMS = [
    { k: "artifacts", lbl: "Artifacts" },
    { k: "automations", lbl: "Automations & Routines" },
    { k: "agents", lbl: "Personal & Workspace Agents" },
    { k: "a2a", lbl: "A2A Threads & Swarms" },
    { k: "people", lbl: "Multiplayer People & Rooms" },
    { k: "sideq", lbl: "Side Questions" },
    { k: "tasks", lbl: "Tasks & Goals" },
    { k: "docs", lbl: "Documents & Files" },
    { k: "workspaces", lbl: "Workspaces (Tenants)" },
    { k: "links", lbl: "Nodes & Links" },
  ];

  const PLUGINS_FLYOUT = [
    { kind: "dev", title: "awcode · Repos & Code", ic: IC.code },
    { kind: "nodes", title: "awconnect · Remote Control", ic: IC.remote },
    { kind: "tasks", title: "Tasks & Sprints", ic: IC.tasks },
    { kind: "os", title: "AitherOS Living Desktop", ic: IC.os },
    { kind: "a2a", title: "awflow · A2A Agent Swarm", ic: IC.agents },
    { kind: "room", title: "Company Room", ic: IC.room },
    { kind: "apps", title: "Browse All Plugins…", ic: IC.apps },
  ];

  function kindIcon(kind) {
    const hit = LAUNCH_CATALOG.find(function (x) { return x.kind === kind; });
    if (hit) return hit.ic;
    if (kind === "sideq") return IC.sideq;
    if (kind === "workforce_agent" || kind === "workforce_hire") return IC.agents;
    if (kind === "nodes") return IC.remote;
    if (kind === "workspaces" || kind === "space") return IC.ws;
    if (kind === "url") return IC.browser;
    return IC.plus;
  }

  function loadPersisted() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (raw && typeof raw === "object") {
        const rawTabs = Array.isArray(raw.tabs) && raw.tabs.length
          ? raw.tabs.filter(function (t) { return t && t.id && t.kind; }).slice(0, 12)
          : [{ id: "t_init", kind: "newtab", title: "New Tab" }];
        const tabs = [];
        let seenNodes = false;
        rawTabs.forEach(function (t) {
          if (t.kind === "dev" || t.kind === "nodes") {
            if (seenNodes) return;
            seenNodes = true;
            tabs.push({ id: t.id, kind: "nodes", title: "Remote Control", initialTab: t.initialTab || (t.kind === "dev" ? "devices" : "") });
          } else {
            tabs.push(t);
          }
        });
        if (!tabs.length) tabs.push({ id: "t_init", kind: "newtab", title: "New Tab" });
        return {
          open: (global.innerWidth >= 1180) ? (typeof raw.open === "boolean" ? raw.open : true) : false,
          wide: false,
          activeId: tabs.some(function (t) { return t.id === raw.activeId; }) ? raw.activeId : tabs[0].id,
          tabs: tabs,
        };
      }
    } catch (_) {}
    return {
      open: global.innerWidth >= 1180,
      wide: false,
      activeId: "t_init",
      tabs: [{ id: "t_init", kind: "newtab", title: "New Tab" }],
    };
  }

  function loadSavedWbWidth() {
    try {
      const w = parseInt(localStorage.getItem("openaw.wb.w") || "0", 10);
      if (w >= 240 && w <= 1600) return w;
    } catch (_) {}
    return 0;
  }

  const st = Object.assign(loadPersisted(), {
    query: "",
    ctx: {},
    a2aTasks: [],
    a2aFetchedAt: 0,
    wsMetaSlug: "",
    wsMetaAt: 0,
    wsDocs: [],
    wsTasks: [],
    wsAgents: [],
    wsArtifacts: [],
    wsAutomations: [],
    mountedKey: "",
    customWidth: loadSavedWbWidth(),
    el: null,
    cleanupFn: null,
    bound: false,
  });

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        open: st.open,
        wide: false,
        activeId: st.activeId,
        tabs: st.tabs.map(function (t) {
          return { id: t.id, kind: t.kind, title: t.title, slug: t.slug || "", channel: t.channel || "", isHome: Boolean(t.isHome), osTier: t.osTier || "", url: t.url || "", peer: t.peer || "", a2aId: t.a2aId || "" };
        }),
      }));
    } catch (_) {}
  }

  function activeTab() {
    return st.tabs.find(function (t) { return t.id === st.activeId; }) || st.tabs[0] || null;
  }

  function isSuppressed() {
    const c = st.ctx || {};
    // When center canvas is explicitly in full-canvas Living Desktop mode (⊞ OS), auto-yield unless user expanded Workbench
    return Boolean(c.inCenterOs && !st.wide);
  }

  function currentSideWidth() {
    if (!document.body.classList.contains("oaw-side-pinned")) return 0;
    const dr = document.getElementById("drawer");
    if (dr) {
      const r = dr.getBoundingClientRect();
      if (r && r.width > 40) return Math.round(r.width);
    }
    const cssW = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--oaw-side-w") || "224", 10);
    return isNaN(cssW) ? 224 : cssW;
  }

  function clampWbWidth(rawW) {
    const vw = global.innerWidth || 1280;
    const sideW = vw < 1180 ? 0 : currentSideWidth();
    const minMain = vw >= 720 ? 340 : 280;
    const maxW = Math.max(260, Math.min(Math.round(vw * 0.72), vw - sideW - minMain));
    return Math.max(240, Math.min(maxW, Math.round(rawW)));
  }

  function syncBodyClasses() {
    const vw = global.innerWidth || 1280;
    const effectiveOpen = Boolean(st.open && !isSuppressed());
    const cur = activeTab();
    const isOverviewOnly = Boolean(cur && cur.kind === "newtab" && st.tabs.length === 1 && !st.customWidth);
    document.body.classList.add("oaw-wb-ready");
    document.body.classList.toggle("oaw-wb-open", effectiveOpen);
    document.body.classList.toggle("oaw-wb-overview", Boolean(effectiveOpen && !st.wide && isOverviewOnly));
    document.body.classList.toggle("oaw-wb-wide", Boolean(effectiveOpen && st.wide));
    // Half-width / narrow desktop guard: never let pinned left sidebar + right Space pane squeeze #main below 320px
    if (effectiveOpen && !st.wide && vw >= 641 && vw < 1180 && document.body.classList.contains("oaw-side-pinned")) {
      document.body.classList.remove("oaw-side-pinned");
    }
    if (!effectiveOpen || vw >= 1180) {
      document.body.classList.remove("oaw-side-overlay");
    }
    if (st.customWidth && effectiveOpen && !st.wide && vw >= 641) {
      const clamped = clampWbWidth(st.customWidth);
      document.documentElement.style.setProperty("--oaw-wb-w", clamped + "px");
    } else if (effectiveOpen && !st.wide && vw >= 641 && vw < 1280) {
      const minMain = vw >= 720 ? 340 : 280;
      const sideW = vw < 1180 ? 0 : currentSideWidth();
      const rawTarget = vw < 900
        ? Math.max(240, Math.min(360, Math.round(vw * 0.44)))
        : (isOverviewOnly ? 276 : Math.max(280, Math.min(440, Math.round(vw * 0.40))));
      const targetW = Math.max(240, Math.min(rawTarget, Math.max(240, vw - sideW - minMain)));
      document.documentElement.style.setProperty("--oaw-wb-w", targetW + "px");
    } else {
      document.documentElement.style.removeProperty("--oaw-wb-w");
    }
    if (st.el) st.el.hidden = !effectiveOpen;
  }

  /* Universal window-tracked split-pane resizer with full-screen drag shield
   * (zero pointer-capture drops, works cleanly over iframes & fast cursor sweeps). */
  function bindSplitResizer(handleEl, opts) {
    if (!handleEl || handleEl.dataset.oawResizeBound === "1") return;
    handleEl.dataset.oawResizeBound = "1";
    let dragging = false;

    const startDrag = function (ev) {
      if (dragging) return;
      if (typeof ev.button === "number" && ev.button !== 0) return;
      if (typeof opts.canDrag === "function" && !opts.canDrag()) return;
      ev.preventDefault();
      ev.stopPropagation();
      dragging = true;
      if (opts.bodyClass) document.body.classList.add(opts.bodyClass);
      handleEl.classList.add("is-dragging");

      const shield = document.createElement("div");
      shield.className = "oaw-drag-shield";
      document.body.appendChild(shield);

      const applyX = function (clientX) {
        if (typeof clientX !== "number" || isNaN(clientX)) return;
        opts.onDrag(clientX);
      };
      const onMove = function (mv) {
        if (!dragging) return;
        mv.preventDefault();
        const x = (mv.touches && mv.touches[0]) ? mv.touches[0].clientX : mv.clientX;
        applyX(x);
      };
      const finish = function () {
        if (!dragging) return;
        dragging = false;
        if (opts.bodyClass) document.body.classList.remove(opts.bodyClass);
        handleEl.classList.remove("is-dragging");
        if (shield.parentNode) shield.remove();
        global.removeEventListener("pointermove", onMove, true);
        global.removeEventListener("mousemove", onMove, true);
        global.removeEventListener("touchmove", onMove, true);
        global.removeEventListener("pointerup", finish, true);
        global.removeEventListener("mouseup", finish, true);
        global.removeEventListener("touchend", finish, true);
        global.removeEventListener("pointercancel", finish, true);
        global.removeEventListener("blur", finish, true);
        global.removeEventListener("keydown", onKey, true);
        if (typeof opts.onEnd === "function") opts.onEnd();
      };
      const onKey = function (ke) {
        if (ke.key === "Escape") finish();
      };

      global.addEventListener("pointermove", onMove, true);
      global.addEventListener("mousemove", onMove, true);
      global.addEventListener("touchmove", onMove, { capture: true, passive: false });
      global.addEventListener("pointerup", finish, true);
      global.addEventListener("mouseup", finish, true);
      global.addEventListener("touchend", finish, true);
      global.addEventListener("pointercancel", finish, true);
      global.addEventListener("blur", finish, true);
      global.addEventListener("keydown", onKey, true);
    };

    handleEl.addEventListener("pointerdown", startDrag);
    handleEl.addEventListener("mousedown", startDrag);
    handleEl.addEventListener("touchstart", startDrag, { passive: false });
    if (typeof opts.onReset === "function") {
      handleEl.addEventListener("dblclick", function (ev) {
        ev.preventDefault();
        opts.onReset();
      });
    }
  }

  function ensureSideResizer() {
    const drawer = document.getElementById("drawer");
    if (!drawer) return;
    try {
      const savedSide = parseInt(localStorage.getItem("openaw.side.w") || "0", 10);
      if (savedSide >= 204 && savedSide <= 420) {
        document.documentElement.style.setProperty("--oaw-side-w", savedSide + "px");
      }
    } catch (_) {}
    let sr = drawer.querySelector("#oawSideResize");
    if (!sr) {
      sr = document.createElement("div");
      sr.id = "oawSideResize";
      sr.className = "side-resizer";
      sr.title = "Drag to resize left sidebar (double-click to reset)";
      sr.setAttribute("aria-hidden", "true");
      drawer.appendChild(sr);
    }
    bindSplitResizer(sr, {
      bodyClass: "oaw-side-resizing",
      canDrag: function () { return document.body.classList.contains("oaw-side-pinned") && (global.innerWidth || 1280) >= 641; },
      onDrag: function (clientX) {
        const maxSide = Math.min(420, Math.max(240, Math.round((global.innerWidth || 1280) * 0.38)));
        const w = Math.max(204, Math.min(maxSide, Math.round(clientX)));
        document.documentElement.style.setProperty("--oaw-side-w", w + "px");
      },
      onEnd: function () {
        const curW = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--oaw-side-w") || "224", 10);
        if (curW >= 204) { try { localStorage.setItem("openaw.side.w", String(curW)); } catch (_) {} }
      },
      onReset: function () {
        document.documentElement.style.setProperty("--oaw-side-w", "224px");
        try { localStorage.removeItem("openaw.side.w"); } catch (_) {}
      },
    });
  }

  function ensureInnerResizers() {
    // 1. Workspace Docs inner sidebar (.dc-side inside .dc-layout)
    const dcSide = document.querySelector(".dc-layout > .dc-side");
    if (dcSide) {
      try {
        const savedDocs = parseInt(localStorage.getItem("openaw.docs.w") || "0", 10);
        if (savedDocs >= 160 && savedDocs <= 420) {
          document.documentElement.style.setProperty("--oaw-docs-side-w", savedDocs + "px");
        }
      } catch (_) {}
      let dr = dcSide.querySelector("#oawDocsResize");
      if (!dr) {
        dr = document.createElement("div");
        dr.id = "oawDocsResize";
        dr.className = "inner-resizer";
        dr.title = "Drag to resize Docs sidebar (double-click to reset)";
        dr.setAttribute("aria-hidden", "true");
        dcSide.appendChild(dr);
      }
      bindSplitResizer(dr, {
        bodyClass: "oaw-wb-resizing",
        canDrag: function () { return (global.innerWidth || 1280) > 860; },
        onDrag: function (clientX) {
          const rect = dcSide.getBoundingClientRect();
          const maxW = Math.min(420, Math.max(200, Math.round((dcSide.parentElement ? dcSide.parentElement.clientWidth : 800) * 0.52)));
          const w = Math.max(160, Math.min(maxW, Math.round(clientX - rect.left)));
          document.documentElement.style.setProperty("--oaw-docs-side-w", w + "px");
        },
        onEnd: function () {
          const curW = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--oaw-docs-side-w") || "224", 10);
          if (curW >= 160) { try { localStorage.setItem("openaw.docs.w", String(curW)); } catch (_) {} }
        },
        onReset: function () {
          document.documentElement.style.setProperty("--oaw-docs-side-w", "224px");
          try { localStorage.removeItem("openaw.docs.w"); } catch (_) {}
        },
      });
    }

    // 2. Messenger inner conversation rail (.oaw-msgr-rail inside .oaw-msgr-grid)
    const mRails = document.querySelectorAll(".oaw-msgr-grid > .oaw-msgr-rail");
    mRails.forEach(function (rail) {
      if (!rail) return;
      try {
        const savedM = parseInt(localStorage.getItem("openaw.msgr.w") || "0", 10);
        if (savedM >= 180 && savedM <= 420) {
          document.documentElement.style.setProperty("--oaw-msgr-side-w", savedM + "px");
        }
      } catch (_) {}
      let mr = rail.querySelector(".oaw-msgr-resizer");
      if (!mr) {
        mr = document.createElement("div");
        mr.className = "inner-resizer oaw-msgr-resizer";
        mr.title = "Drag to resize conversations list (double-click to reset)";
        mr.setAttribute("aria-hidden", "true");
        rail.appendChild(mr);
      }
      bindSplitResizer(mr, {
        bodyClass: "oaw-wb-resizing",
        canDrag: function () { return (global.innerWidth || 1280) > 760; },
        onDrag: function (clientX) {
          const rect = rail.getBoundingClientRect();
          const maxW = Math.min(420, Math.max(200, Math.round((rail.parentElement ? rail.parentElement.clientWidth : 800) * 0.52)));
          const w = Math.max(170, Math.min(maxW, Math.round(clientX - rect.left)));
          document.documentElement.style.setProperty("--oaw-msgr-side-w", w + "px");
        },
        onEnd: function () {
          const curW = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--oaw-msgr-side-w") || "248", 10);
          if (curW >= 170) { try { localStorage.setItem("openaw.msgr.w", String(curW)); } catch (_) {} }
        },
        onReset: function () {
          document.documentElement.style.setProperty("--oaw-msgr-side-w", "248px");
          try { localStorage.removeItem("openaw.msgr.w"); } catch (_) {}
        },
      });
    });
  }

  function maybeFetchA2a() {
    const c = st.ctx || {};
    const slug = String(c.spaceSlug || "openaw").toLowerCase();
    const now = Date.now();
    if (st.wsMetaSlug !== slug || (now - st.wsMetaAt > 45000)) {
      st.wsMetaSlug = slug;
      st.wsMetaAt = now;
      Promise.all([
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        c.signedIn
          ? fetch("/api/projects/" + encodeURIComponent(slug) + "/control-plane", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          : Promise.resolve(null),
        c.signedIn
          ? fetch("/api/artifacts?project=" + encodeURIComponent(slug), { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          : Promise.resolve(null),
        c.signedIn
          ? fetch("/api/automations?project=" + encodeURIComponent(slug), { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          : Promise.resolve(null),
      ]).then(function (res) {
        if (res[0] && Array.isArray(res[0].docs)) st.wsDocs = res[0].docs.slice(0, 6);
        if (res[1] && Array.isArray(res[1].tasks)) st.wsTasks = res[1].tasks.slice(0, 6);
        if (res[2] && Array.isArray(res[2].agents)) st.wsAgents = res[2].agents.slice(0, 6);
        if (res[3] && Array.isArray(res[3].artifacts)) st.wsArtifacts = res[3].artifacts.slice(0, 8);
        if (res[4] && Array.isArray(res[4].automations)) st.wsAutomations = res[4].automations.slice(0, 8);
        const t = activeTab();
        if (t && t.kind === "newtab" && st.open) renderBody();
      }).catch(function () {});
    }
    if (!c.signedIn) return;
    if (now - st.a2aFetchedAt < 45000) return;
    st.a2aFetchedAt = now;
    fetch("/api/mesh/a2a/tasks?role=all", { credentials: "same-origin", headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && Array.isArray(j.tasks)) {
          st.a2aTasks = j.tasks.slice(0, 8);
          const t = activeTab();
          if (t && t.kind === "newtab" && st.open) renderBody();
        }
      })
      .catch(function () {});
  }

  function runCleanup() {
    if (typeof st.cleanupFn === "function") {
      try { st.cleanupFn(); } catch (_) {}
      st.cleanupFn = null;
    }
  }

  function contextualToolsFor(c) {
    const byKind = {};
    for (const it of LAUNCH_CATALOG) byKind[it.kind] = it;
    const pick = function (arr) { return arr.map(function (k) { return byKind[k]; }).filter(Boolean); };
    return pick(["docs", "artifact", "automations", "terminal", "browser", "sideq", "feed", "messenger"]);
  }

  function sideQuestionTabs() {
    return st.tabs.filter(function (t) { return t && t.kind === "sideq"; });
  }

  function renderNewTabHtml() {
    const c = st.ctx || {};
    const q = String(st.query || "").trim().toLowerCase();
    const wsName = String(c.spaceName || "openAW");
    const projects = Array.isArray(c.projects) ? c.projects : [];
    const members = Array.isArray(c.members) ? c.members : [];
    const links = Array.isArray(c.links) ? c.links : [];
    const sqTabs = sideQuestionTabs();

    const filteredTools = q
      ? LAUNCH_CATALOG.filter(function (it) { return (it.title + " " + it.desc + " " + it.keys).toLowerCase().includes(q); })
      : contextualToolsFor(c);

    const filteredWs = projects.filter(function (p) {
      if (!p) return false;
      if (!q) return true;
      return ((p.n || "") + " " + (p.slug || "")).toLowerCase().includes(q);
    });

    let h = '<div class="wb-newtab">';
    h += '<div class="wb-newtab-in">';
    h += '<div class="wb-search-row">';
    h += '<form class="wb-search-wrap" data-wbform="search">';
    h += '<span class="wb-search-ic" aria-hidden="true">' + IC.search + '</span>';
    h += '<input type="text" class="wb-search-inp" name="wb_q" value="' + esc(st.query) + '" placeholder="Search or enter a URL" autocomplete="off" aria-label="Search or enter a URL">';
    h += '</form>';
    h += '<div class="wb-ov-cust-wrap">';
    h += '<button type="button" class="wb-ibtn' + (ntCustOpen ? ' on' : '') + '" data-wbact="toggle-nt-cust" title="Customize Sections" aria-label="Customize Sections">' + IC.dots + '</button>';
    if (ntCustOpen) {
      h += '<div class="wb-ov-cust" role="menu">';
      h += '<div class="wb-ov-cust-hd">Customize Sections</div>';
      for (const ci of OV_CUST_ITEMS) {
        h += '<button type="button" class="wb-ov-cust-it" data-wbact="toggle-sec-vis" data-sec="' + ci.k + '"><span>' + esc(ci.lbl) + '</span><span>' + (ovSecs[ci.k] ? '✓' : '') + '</span></button>';
      }
      h += '</div>';
    }
    h += '</div>';
    h += '</div>';

    if (!q) {
      const agCount = (st.wsAgents || []).length;
      h += '<div class="wb-byoa-pillar">' +
        '<div class="wb-byoa-top">' +
          '<div class="wb-byoa-ic" aria-hidden="true">' + IC.agents + '</div>' +
          '<div class="wb-byoa-hd"><b>Connect Your Own Agent</b>' + (agCount > 0 ? '<span class="wb-cnt">' + agCount + ' live</span>' : '<span class="wb-byoa-tag">BYOA</span>') + '</div>' +
        '</div>' +
        '<div class="wb-byoa-bot">' +
          '<span class="wb-byoa-sub">Claude Code · Codex · Cursor · awdk · MCP · A2A</span>' +
          '<button type="button" class="wb-term-btn pri" data-3connectmodal="1">+ Connect</button>' +
        '</div>' +
      '</div>';
    }

    if (filteredTools.length) {
      h += '<div class="wb-list">';
      for (const it of filteredTools) {
        h += '<button type="button" class="wb-row" data-wbact="launch" data-kind="' + esc(it.kind) + '" data-title="' + esc(it.kind === "sideq" ? "New Side Question" : it.title) + '">';
        h += '<span class="wb-row-ic" aria-hidden="true">' + it.ic + '</span>';
        h += '<span class="wb-row-lbl">' + esc(it.title) + '</span>';
        if (q) h += '<span class="wb-row-meta">' + esc(it.desc) + '</span>';
        h += '</button>';
      }
      if (!q) {
        h += '<button type="button" class="wb-row' + (ntPluginsOpen ? ' on' : '') + '" data-wbact="toggle-nt-plugins">';
        h += '<span class="wb-row-ic" aria-hidden="true">' + IC.plugins + '</span>';
        h += '<span class="wb-row-lbl">Plugins</span>';
        h += '<span class="wb-row-chev" aria-hidden="true">' + (ntPluginsOpen ? IC.chev : IC.chevR) + '</span>';
        h += '</button>';
        if (ntPluginsOpen) {
          h += '<div class="wb-sub-list">';
          for (const pl of PLUGINS_FLYOUT) {
            h += '<button type="button" class="wb-row" data-wbact="launch" data-kind="' + esc(pl.kind) + '" data-title="' + esc(pl.title) + '">';
            h += '<span class="wb-row-ic" aria-hidden="true">' + pl.ic + '</span>';
            h += '<span class="wb-row-lbl">' + esc(pl.title) + '</span>';
            h += '</button>';
          }
          h += '</div>';
        }
      }
      h += '</div>';
    }

    const ntSec = function (secKey, label, count, bodyHtml) {
      const col = !q && Boolean(ovCollapsed[secKey]);
      return '<div class="wb-sec">' +
        '<button type="button" class="wb-ov-sec-btn' + (col ? ' is-col' : '') + '" data-wbact="toggle-nt-sec" data-sec="' + secKey + '"><span>' + esc(label) + '</span><span class="wb-cnt">' + Number(count) + '</span><span class="wb-ov-sec-ch">' + IC.chev + '</span></button>' +
        (col ? '' : bodyHtml) +
      '</div>';
    };

    if (ovSecs.artifacts && (st.wsArtifacts || []).length && !q) {
      let bh = st.wsArtifacts.slice(0, 4).map(function (ar) {
        return '<button type="button" class="wb-row" data-wbact="open-artifact" data-aid="' + esc(ar.id) + '" data-title="' + esc(ar.title || "Artifact") + '"><span class="wb-row-ic">' + IC.docs + '</span><span class="wb-row-lbl">' + esc(ar.title || "Artifact") + '</span><span class="wb-row-meta">' + esc(ar.kind || "md") + '</span></button>';
      }).join("");
      h += ntSec("artifacts", "Artifacts", st.wsArtifacts.length, bh);
    }

    if (ovSecs.automations && (st.wsAutomations || []).length && !q) {
      let bh = st.wsAutomations.slice(0, 4).map(function (au) {
        return '<button type="button" class="wb-row" data-wbact="launch" data-kind="automations" data-title="Automations"><span class="wb-row-ic">' + IC.tasks + '</span><span class="wb-row-lbl">' + esc(au.name || "Routine") + '</span><span class="wb-row-meta">' + esc(au.enabled ? au.schedule : "paused") + '</span></button>';
      }).join("");
      h += ntSec("automations", "Automations & Routines", st.wsAutomations.length, bh);
    }

    if (ovSecs.agents && !q) {
      const agList = st.wsAgents || [];
      let bh = agList.length
        ? agList.slice(0, 4).map(function (ag) {
            const nm = ag.display_name || ag.name || ag.slug || "Agent";
            return '<button type="button" class="wb-row" data-wbact="launch" data-kind="a2a" data-title="' + esc(nm) + '"><span class="wb-row-ic">' + IC.agents + '</span><span class="wb-row-lbl">' + esc(nm) + '</span><span class="wb-row-meta">' + esc(ag.role || "Agent") + '</span></button>';
          }).join("")
        : '<button type="button" class="wb-row" data-3connectmodal="1"><span class="wb-row-ic">' + IC.agents + '</span><span class="wb-row-lbl">Connect your personal agent</span><span class="wb-row-meta">A2A / MCP</span></button>';
      h += ntSec("agents", "Personal & Workspace Agents", agList.length, bh);
    }

    if (ovSecs.sideq && sqTabs.length && !q) {
      let bh = sqTabs.slice(0, 4).map(function (sq) {
        return '<button type="button" class="wb-row" data-wbact="sel" data-id="' + esc(sq.id) + '"><span class="wb-row-ic">' + IC.sideq + '</span><span class="wb-row-lbl">' + esc(sq.title || "New Side Question") + '</span><span class="wb-row-meta">Open</span></button>';
      }).join("");
      h += ntSec("sideq", "Side Questions", sqTabs.length, bh);
    }

    if (ovSecs.a2a && st.a2aTasks.length && !q) {
      let bh = st.a2aTasks.slice(0, 4).map(function (tk) {
        const caller = tk.caller_agent_slug || (tk.caller_login ? "@" + tk.caller_login : "peer");
        const target = tk.agent_name || tk.agent_slug || (tk.metadata && (tk.metadata.agent_name || tk.metadata.agent_slug || tk.metadata.target_agent)) || tk.agent_id || "agent";
        const stLbl = (tk.status && tk.status.state) || "open";
        return '<button type="button" class="wb-row" data-wbact="open-a2a" data-tid="' + esc(tk.id) + '"><span class="wb-row-ic">' + IC.agents + '</span><span class="wb-row-lbl">' + esc(caller + " → " + target) + '</span><span class="wb-row-meta">' + esc(stLbl) + '</span></button>';
      }).join("");
      h += ntSec("a2a", "A2A Threads & Swarms", st.a2aTasks.length, bh);
    }

    if (ovSecs.people && members.length && !q) {
      let bh = members.slice(0, 4).map(function (mem) {
        const login = String(mem.login || "").trim();
        if (!login) return "";
        return '<button type="button" class="wb-row" data-wbact="open-dm" data-peer="' + esc(login) + '"><span class="wb-row-ic">' + IC.user + '</span><span class="wb-row-lbl">@' + esc(login) + '</span><span class="wb-row-meta">' + esc(mem.role === "maintainer" ? "Lead" : "DM") + '</span></button>';
      }).join("") + '<button type="button" class="wb-ov-seeall" data-wbact="launch" data-kind="room" data-title="Company Room">Join live room →</button>';
      h += ntSec("people", "Multiplayer People & Rooms", members.length, bh);
    }

    if (ovSecs.tasks && (st.wsTasks || []).length && !q) {
      let bh = st.wsTasks.slice(0, 4).map(function (tk) {
        return '<button type="button" class="wb-row" data-wbact="launch" data-kind="tasks" data-title="Tasks & Sprints"><span class="wb-row-ic">' + IC.tasks + '</span><span class="wb-row-lbl">' + esc(tk.title || "Task") + '</span><span class="wb-row-meta">' + esc(tk.status || "todo") + '</span></button>';
      }).join("");
      h += ntSec("tasks", "Tasks & Goals", st.wsTasks.length, bh);
    }

    if (ovSecs.docs && (st.wsDocs || []).length && !q) {
      let bh = st.wsDocs.slice(0, 4).map(function (dc) {
        return '<button type="button" class="wb-row" data-wbact="launch" data-kind="docs" data-title="Files & Docs"><span class="wb-row-ic">' + IC.docs + '</span><span class="wb-row-lbl">' + esc(dc.title || dc.slug) + '</span><span class="wb-row-meta">v' + Number(dc.version || 1) + '</span></button>';
      }).join("");
      h += ntSec("docs", "Documents & Artifacts", st.wsDocs.length, bh);
    }

    if (ovSecs.workspaces && filteredWs.length) {
      let bh = filteredWs.slice(0, 4).map(function (wp) {
        const sl = String(wp.slug || wp.n || "").toLowerCase();
        const pfx = isHomeProjectMeta(wp) ? "h/" : "w/";
        return '<button type="button" class="wb-row" data-wbact="open-ws" data-p="' + esc(wp.n) + '"><span class="wb-row-ic">' + IC.ws + '</span><span class="wb-row-lbl">' + esc(wp.n) + '</span><span class="wb-row-meta">' + pfx + esc(sl) + '</span></button>';
      }).join("") + (filteredWs.length > 4 ? '<button type="button" class="wb-ov-seeall" data-act="openworkspaceshub">See all</button>' : '');
      h += ntSec("workspaces", "Workspaces", filteredWs.length, bh);
    }

    if (ovSecs.links && c.inWorkspace && !q) {
      let bh = links.slice(0, 4).map(function (lk) {
        if (lk.href) return '<a class="wb-row" href="' + esc(lk.href) + '" target="_blank" rel="noopener noreferrer"><span class="wb-row-ic">' + IC.ext + '</span><span class="wb-row-lbl">' + esc(lk.label) + '</span><span class="wb-row-meta">' + esc(lk.meta || "") + '</span></a>';
        if (lk.act) return '<button type="button" class="wb-row" data-act="' + esc(lk.act) + '"><span class="wb-row-ic">' + IC.docs + '</span><span class="wb-row-lbl">' + esc(lk.label) + '</span></button>';
        return "";
      }).join("");
      if (c.isLead) {
        bh += '<button type="button" class="wb-row" data-act="projinvite"><span class="wb-row-ic">' + IC.plus + '</span><span class="wb-row-lbl">Invite teammates to ' + esc(wsName) + '</span></button>';
        bh += '<button type="button" class="wb-row" data-act="projsettings"><span class="wb-row-ic">' + IC.apps + '</span><span class="wb-row-lbl">Workspace settings &amp; RBAC</span></button>';
      }
      if (bh) h += ntSec("links", wsName + " · Links", links.length, bh);
    }

    if (q && !filteredTools.length && !filteredWs.length) {
      h += '<div class="wb-empty">Press <b>Enter</b> to open <code class="ic">' + esc(st.query) + '</code> or ask openAW.</div>';
    }

    h += '</div>';
    h += '</div>';
    return h;
  }

  function renderSideQuestionHtml(tab) {
    const msgs = Array.isArray(tab.messages) ? tab.messages : [];
    const title = tab.title || "New Side Question";
    let flow = "";
    if (!msgs.length) {
      flow = '<div class="wb-sideq-empty">' +
        '<span class="wb-sideq-empty-ic" aria-hidden="true">' + IC.sideq + '</span>' +
        '<p>Ask a side question without interrupting the main conversation</p>' +
      '</div>';
    } else {
      flow = '<div class="wb-sideq-turns">';
      for (const m of msgs) {
        if (m.role === "user") {
          flow += '<div class="wb-sideq-me">' + esc(m.text) + '</div>';
        } else {
          flow += '<div class="wb-sideq-bot' + (m.loading ? ' is-loading' : '') + '">' + esc(m.text || "Thinking…").replace(/\n/g, "<br>") + '</div>';
        }
      }
      flow += '</div>';
    }
    return '<div class="wb-sideq">' +
      '<div class="wb-sideq-hd"><span>' + esc(title) + '</span></div>' +
      '<div class="wb-sideq-flow" id="oawSideQFlow">' + flow + '</div>' +
      '<div class="wb-sideq-foot">' +
        '<form class="oaw-gbar-box" data-wbform="sideq" data-tid="' + esc(tab.id) + '" autocomplete="off">' +
          '<input type="text" class="oaw-gbar-in" name="sq_q" placeholder="Ask anything, @ to mention, / for actions" autocomplete="off" aria-label="Ask a side question">' +
          '<div class="oaw-gbar-row">' +
            '<button type="button" class="oaw3-ag-plus" data-wbact="launch" data-kind="newtab" data-title="New Tab" title="New Tab">+</button>' +
            '<span class="oaw3-ag-trig" style="pointer-events:none"><span style="display:inline-flex">' + G_IC.spark + '</span><span>Side Question</span></span>' +
            '<span style="flex:1"></span>' +
            '<button type="submit" class="oaw3-go-circle" title="Send" aria-label="Send"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></button>' +
          '</div>' +
        '</form>' +
      '</div>' +
    '</div>';
  }

  function submitSideQuestion(tabId, prompt) {
    const tab = st.tabs.find(function (t) { return t && t.id === tabId; });
    const q = String(prompt || "").trim();
    if (!tab || !q) return;
    if (!Array.isArray(tab.messages)) tab.messages = [];
    if (!tab.messages.length) {
      tab.title = q.slice(0, 34);
      saveState();
      renderTabsBar();
    }
    tab.messages.push({ role: "user", text: q });
    const reply = { role: "assistant", text: "Thinking…", loading: true };
    tab.messages.push(reply);
    renderBody(true);
    const fl = st.el && st.el.querySelector("#oawSideQFlow");
    if (fl) fl.scrollTop = fl.scrollHeight;
    const slug = String((st.ctx && st.ctx.spaceSlug) || "openaw").toLowerCase();
    fetch("/api/ask", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
      body: JSON.stringify({ q: q, mode: "ask", workspace: slug }),
    })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (j) {
        reply.loading = false;
        reply.text = (j && (j.answer || j.text || j.reply || j.error)) || "No answer returned.";
        if (activeTab() && activeTab().id === tab.id) {
          renderBody(true);
          const fl2 = st.el && st.el.querySelector("#oawSideQFlow");
          if (fl2) fl2.scrollTop = fl2.scrollHeight;
        }
      })
      .catch(function () {
        reply.loading = false;
        reply.text = "Could not reach openAW right now — try again.";
        if (activeTab() && activeTab().id === tab.id) renderBody(true);
      });
  }

  function renderTabsBar() {
    if (!st.el) return;
    const bar = st.el.querySelector("#oawWbTabs");
    if (!bar) return;
    const isOverviewOnly = st.tabs.length === 1 && st.tabs[0].kind === "newtab" && !st.wide;
    const showWideSideBtn = Boolean(st.wide && !document.body.classList.contains("oaw-side-pinned"));
    let h = '<button type="button" class="wb-ibtn wb-mob-back" data-wbact="hide" title="Back to Chat" aria-label="Back to Chat">←</button>' +
      (showWideSideBtn ? '<button type="button" class="wb-ibtn wb-side-unpin" data-act="togglesidepin" title="Show sidebar" aria-label="Show sidebar">◧</button>' : '') +
      '<div class="wb-tab-list" role="tablist" aria-label="Workbench tabs">';
    if (isOverviewOnly) {
      h += '<span class="wb-overview-title">Overview</span>';
    } else {
      for (const t of st.tabs) {
        const on = t.id === st.activeId;
        h += '<div class="wb-tab' + (on ? ' on' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '">';
        h += '<button type="button" class="wb-tab-btn" data-wbact="sel" data-id="' + esc(t.id) + '" title="' + esc(t.title) + '">';
        h += '<span class="wb-tab-ic" aria-hidden="true">' + kindIcon(t.kind) + '</span>';
        h += '<span class="wb-tab-lbl">' + esc(t.title) + '</span>';
        h += '</button>';
        if (st.tabs.length > 1 || t.kind !== "newtab") {
          h += '<button type="button" class="wb-tab-x" data-wbact="close" data-id="' + esc(t.id) + '" aria-label="Close ' + esc(t.title) + '">' + IC.close + '</button>';
        }
        h += '</div>';
      }
    }
    h += '</div>';
    h += '<div class="wb-bar-acts">';
    h += '<button type="button" class="wb-ibtn wb-add-btn" data-wbact="add" title="New Tab — open anything" aria-label="New Tab">' + IC.plus + '</button>';
    h += '<button type="button" class="wb-ibtn' + (st.wide ? ' on' : '') + '" data-wbact="wide" title="' + (st.wide ? 'Restore 3-pane split' : 'Expand Workbench full width') + '" aria-label="Toggle full width">' + (st.wide ? IC.shrink : IC.expand) + '</button>';
    h += '<button type="button" class="wb-ibtn" data-wbact="hide" title="Hide Right Workbench" aria-label="Hide Right Workbench">' + IC.pane + '</button>';
    h += '</div>';
    bar.innerHTML = h;
    const listEl = bar.querySelector(".wb-tab-list");
    if (listEl) {
      listEl.addEventListener("wheel", function (we) {
        if (Math.abs(we.deltaY) > Math.abs(we.deltaX) && listEl.scrollWidth > listEl.clientWidth) {
          we.preventDefault();
          listEl.scrollLeft += we.deltaY;
        }
      }, { passive: false });
      const activeEl = listEl.querySelector(".wb-tab.on");
      if (activeEl && typeof activeEl.scrollIntoView === "function") {
        try { activeEl.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (_) {}
      }
    }
  }

  function wfCopyText(text, btn) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        if (!btn) return;
        const orig = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(function () { btn.textContent = orig; }, 1400);
      }).catch(function () {});
    }
  }

  function mountWorkforceAgentTab(body, tab, slug, wsName) {
    const store = global.OpenAWWorkforceStore;
    const agentId = String(tab.agentId || "atlas").toLowerCase();
    const roomSlug = String(slug || "openaw").toLowerCase();
    const roomLabel = wsName || roomSlug;

    function drawAgentPane() {
      const pack = (store && store.getPack(agentId)) || {
        id: agentId,
        name: agentId.charAt(0).toUpperCase() + agentId.slice(1),
        role: "Workforce AgentPack",
        department_label: "Workforce",
        visibility: agentId === "plutus" ? "private" : "public",
        description: "Portable workforce/v1 AgentPack scoped to this Company Room.",
        skill: "playbook.md",
        install_cmd: "adk hire " + agentId
      };
      const hiredIds = store ? store.getRoomHiredIds(roomSlug) : [];
      const isHired = hiredIds.indexOf(pack.id) >= 0;
      const a2aUrl = store ? store.a2aCardUrl(pack.id, roomSlug) : (global.location.origin + "/.well-known/a2a/aitherium/" + pack.id + "/agent.json");
      const deepUrl = store ? store.deepStudioUrl(pack.id) : (pack.id === "iris" ? "https://eusyra.com/" : (pack.id === "vesta" ? "https://www.openaw.org/grants" : ("https://studio.aitherium.com/" + (pack.id === "athena" ? "microsec" : pack.id))));
      const deepLabel = pack.id === "vesta" ? "Open GrantDesk ↗" : "Open Deep Studio ↗";
      const hireCmd = pack.install_cmd || ("adk hire " + pack.id);
      const roomCmd = "adk hire --room " + roomSlug;
      const quickPrompts = [
        { lbl: "Run Playbook in w/" + roomSlug, text: "@" + pack.id + " Run your primary playbook (" + (pack.skill || "default") + ") scoped to Company Room w/" + roomSlug + " Docs, Tasks, and Repos." },
        { lbl: "Audit Room Tasks & Docs", text: "@" + pack.id + " Review open tasks, docs, and active swarms in w/" + roomSlug + " and stage concrete next actions." },
        { lbl: "Stage Decision Card", text: "@" + pack.id + " Summarize highest-priority blockers in w/" + roomSlug + " and draft a human-gated Decision Card." }
      ];

      body.innerHTML =
        '<div class="wb-pad-scroll" style="padding:16px;display:flex;flex-direction:column;gap:14px">' +
          '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
            '<div>' +
              '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                '<h2 style="margin:0;font-size:18px;font-weight:800">' + esc(pack.name) + '</h2>' +
                '<span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:' + (isHired ? 'rgba(34,197,94,.16);color:#22C55E;border:1px solid rgba(34,197,94,.35)' : 'rgba(148,163,184,.14);color:var(--muted);border:1px solid rgba(148,163,184,.28)') + '">' + (isHired ? '● Hired in Room' : '○ Available') + '</span>' +
                '<span style="font-size:11px;padding:2px 7px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.12));color:var(--muted)">' + esc(pack.department_label || "Workforce") + '</span>' +
              '</div>' +
              '<div style="font-size:12.5px;color:var(--muted);margin-top:3px">' + esc(pack.role || "") + ' · Scoped to <b>w/' + esc(roomSlug) + '</b> (' + esc(roomLabel) + ')</div>' +
            '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
              '<button type="button" class="btn sm primary" id="wfHireSingleBtn">' + (isHired ? '↻ Re-Sync Local Twin' : '+ Hire Local Twin') + '</button>' +
              '<button type="button" class="btn sm" id="wfOpenPresetBtn">Hire Team Preset…</button>' +
              '<a class="btn sm" href="' + esc(deepUrl) + '" target="_blank" rel="noopener noreferrer" style="text-decoration:none">' + esc(deepLabel) + '</a>' +
            '</div>' +
          '</div>' +

          '<p style="margin:0;font-size:13px;line-height:1.5;color:var(--ink,#E4E8F0)">' + esc(pack.description || "") + '</p>' +

          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
            '<span style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">Room Scope:</span>' +
            '<button type="button" class="btn sm" data-wfjump="docs">Docs</button>' +
            '<button type="button" class="btn sm" data-wfjump="tasks">Tasks</button>' +
            '<button type="button" class="btn sm" data-wfjump="dev">Repos</button>' +
            '<button type="button" class="btn sm" data-wfjump="a2a">Swarms &amp; A2A</button>' +
            '<button type="button" class="btn sm" data-wfjump="space">Gist Board</button>' +
          '</div>' +

          '<div style="padding:12px;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.1));background:rgba(255,255,255,.02);display:flex;flex-direction:column;gap:8px">' +
            '<div style="font-size:11.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">Quick Room-Scoped Prompts (A2A Dispatch)</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              quickPrompts.map(function (qp, i) {
                return '<button type="button" class="btn sm" data-wfprompt="' + i + '">' + esc(qp.lbl) + '</button>';
              }).join("") +
            '</div>' +
            '<div style="display:flex;gap:6px;margin-top:2px">' +
              '<input type="text" id="wfCustomPrompt" class="oaw-gbar-in" placeholder="Send A2A task to ' + esc(pack.name) + ' in w/' + esc(roomSlug) + '…" style="flex:1;padding:7px 10px;border-radius:8px;border:1px solid var(--border,rgba(255,255,255,.14));background:transparent;color:inherit;font-size:12.5px">' +
              '<button type="button" class="btn sm primary" id="wfSendA2aBtn">Dispatch A2A</button>' +
            '</div>' +
            '<div id="wfAgentStatus" style="font-size:12px;color:var(--muted);min-height:16px"></div>' +
          '</div>' +

          '<div style="padding:12px;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.1));display:flex;flex-direction:column;gap:8px">' +
            '<div style="font-size:11.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">CLI Hire &amp; Google A2A Agent Card</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button type="button" class="btn sm" data-wfcopy="' + esc(hireCmd) + '">Copy: <code>' + esc(hireCmd) + '</code></button>' +
              '<button type="button" class="btn sm" data-wfcopy="' + esc(roomCmd) + '">Copy: <code>' + esc(roomCmd) + '</code></button>' +
            '</div>' +
            '<div style="font-size:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<span style="color:var(--muted)">A2A Card:</span>' +
              (pack.visibility === "private"
                ? '<span style="font-size:11px;padding:2px 7px;border-radius:999px;border:1px solid rgba(245,158,11,.35);color:#F59E0B">Owner-Private (' + esc(a2aUrl) + ')</span>'
                : '<a href="' + esc(a2aUrl) + '" target="_blank" rel="noopener noreferrer" style="word-break:break-all;font-family:monospace;font-size:11.5px">' + esc(a2aUrl) + ' ↗</a>') +
            '</div>' +
          '</div>' +
        '</div>';

      const statusEl = body.querySelector("#wfAgentStatus");
      const openPresetBtn = body.querySelector("#wfOpenPresetBtn");
      if (openPresetBtn) {
        openPresetBtn.addEventListener("click", function () {
          addTab({ kind: "workforce_hire", title: "Workforce · Hire Team", slug: roomSlug });
        });
      }
      const hireBtn = body.querySelector("#wfHireSingleBtn");
      if (hireBtn && store) {
        hireBtn.addEventListener("click", function () {
          hireBtn.disabled = true;
          hireBtn.textContent = "Hiring…";
          store.provisionIntoRoom(roomSlug, { pack_ids: [pack.id], execution_mode: "local_twin" }).then(function (res) {
            if (res.ok) {
              drawAgentPane();
              const s2 = body.querySelector("#wfAgentStatus");
              if (s2) s2.textContent = pack.name + " is now paired in w/" + roomSlug + " (Self-Host / Local Twin).";
            } else {
              hireBtn.disabled = false;
              hireBtn.textContent = isHired ? "↻ Re-Sync Local Twin" : "+ Hire Local Twin";
              if (statusEl) {
                if (res.status === 401) statusEl.textContent = "Sign in to hire agents into this Company Room.";
                else if (res.status === 403 && res.data && res.data.error === "entitlement_required") {
                  statusEl.innerHTML = 'Managed Cloud Twins require a Managed Plan — <a href="https://a30.sh/workforce" target="_blank" rel="noopener noreferrer">Activate at a30.sh/workforce ↗</a>.';
                } else statusEl.textContent = "Hire failed: " + (res.error || "check permissions");
              }
            }
          });
        });
      }

      function runPrompt(promptText) {
        if (!promptText) return;
        if (statusEl) statusEl.textContent = "Dispatching A2A task to wf_" + pack.id + "…";
        if (store) {
          store.dispatchA2a(pack.id, promptText, roomSlug).then(function (res) {
            if (res.ok && res.data && res.data.result) {
              const r = res.data.result;
              const dm = r.dispatch_mode || (r.metadata && r.metadata.dispatch_mode) || "queued_managed_twin";
              const stLabel = (r.status && r.status.state) || "submitted";
              const hist = Array.isArray(r.history) ? r.history : [];
              const agentMsg = hist.filter(function (m) { return m && m.role === "agent"; }).pop();
              const replyText = agentMsg && Array.isArray(agentMsg.parts) ? agentMsg.parts.map(function (pt) { return pt.text || ""; }).join(" ") : "";
              if (statusEl) {
                statusEl.textContent = "Task " + r.id + " · " + stLabel + " (" + dm + ")" + (replyText ? " — " + replyText.slice(0, 260) : "");
              }
            } else if (res.status === 401) {
              if (statusEl) statusEl.textContent = "Sign in to dispatch A2A tasks — opening in chat composer instead.";
              const qEl = document.getElementById("oaw3Q");
              if (qEl) { qEl.value = promptText; try { qEl.focus(); } catch (_) {} }
            } else {
              if (statusEl) statusEl.textContent = "A2A dispatch returned HTTP " + res.status + (res.error ? (": " + res.error) : "");
            }
          });
        }
      }

      body.querySelectorAll("[data-wfprompt]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const idx = Number(btn.getAttribute("data-wfprompt"));
          if (quickPrompts[idx]) runPrompt(quickPrompts[idx].text);
        });
      });
      const sendBtn = body.querySelector("#wfSendA2aBtn");
      const customIn = body.querySelector("#wfCustomPrompt");
      if (sendBtn && customIn) {
        sendBtn.addEventListener("click", function () { runPrompt(customIn.value.trim()); });
        customIn.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter") { ev.preventDefault(); runPrompt(customIn.value.trim()); }
        });
      }
      body.querySelectorAll("[data-wfcopy]").forEach(function (btn) {
        btn.addEventListener("click", function () { wfCopyText(btn.getAttribute("data-wfcopy"), btn); });
      });
      body.querySelectorAll("[data-wfjump]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const k = btn.getAttribute("data-wfjump");
          if (k) addTab({ kind: k, title: roomLabel + " · " + k.toUpperCase(), slug: roomSlug });
        });
      });
    }

    drawAgentPane();
    if (store) {
      store.loadCatalog().then(drawAgentPane);
      store.loadRoom(roomSlug).then(drawAgentPane);
    }
  }

  function mountWorkforceHireTab(body, tab, slug, wsName) {
    const store = global.OpenAWWorkforceStore;
    const roomSlug = String(slug || "openaw").toLowerCase();
    const roomLabel = wsName || roomSlug;
    let selectedPreset = "all_12";
    let selectedMode = "local_twin";

    const PRESETS = [
      { id: "all_12", label: "All 12 Workforce Agents", sub: "Full 6-department constellation" },
      { id: "engineering_team", label: "Engineering Team", sub: "Demiurge, Hydra, Athena, Prometheus" },
      { id: "growth_studio", label: "Growth Studio", sub: "Hera, Saga, Iris, Lyra" },
      { id: "revenue_desk", label: "Revenue Desk", sub: "Prospero, Plutus, Atlas" },
      { id: "executive_ops", label: "Executive Ops", sub: "Atlas, Lyra, Vera" },
      { id: "security_infra", label: "Security & Infra", sub: "Athena, Prometheus, Hydra" }
    ];
    const MODES = [
      { id: "local_twin", label: "Self-Host / Local", sub: "Open-source pack on your own hardware / BYOK (adk hire)" },
      { id: "managed_cloud_twin", label: "Managed Cloud Twin · Managed Plan", sub: "Hosted room twin · requires active entitlement (a30.sh/workforce)" },
      { id: "hybrid_burst", label: "Hybrid Burst · Managed Plan", sub: "Local-first with cloud burst · requires active entitlement" }
    ];

    function buildCmd() {
      const target = selectedPreset === "all_12" ? "all" : ("--team " + selectedPreset);
      const modeFlag = selectedMode !== "local_twin" ? (" --mode " + selectedMode) : "";
      return "adk hire " + target + " --room " + roomSlug + modeFlag;
    }

    function drawHire() {
      const cmd = buildCmd();
      body.innerHTML =
        '<div class="wb-pad-scroll" style="padding:16px;display:flex;flex-direction:column;gap:14px">' +
          '<div>' +
            '<h2 style="margin:0;font-size:18px;font-weight:800">Hire Workforce into w/' + esc(roomSlug) + '</h2>' +
            '<div style="font-size:12.5px;color:var(--muted);margin-top:3px">Pair open-source <code>workforce/v1</code> packs on your own hardware (<b>Self-Host / Local</b>), or activate a <b>Managed Plan</b> (<a href="https://a30.sh/workforce" target="_blank" rel="noopener noreferrer">a30.sh/workforce ↗</a>) for Managed Cloud Twins \u0026 Hybrid Burst in <b>' + esc(roomLabel) + '</b>.</div>' +
          '</div>' +
          '<div>' +
            '<div style="font-size:11.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px">1. Choose Workforce Preset</div>' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px">' +
              PRESETS.map(function (pr) {
                const on = pr.id === selectedPreset;
                return '<button type="button" data-wfpreset="' + esc(pr.id) + '" style="text-align:left;padding:10px;border-radius:10px;cursor:pointer;border:1px solid ' + (on ? '#F97316' : 'var(--border,rgba(255,255,255,.12))') + ';background:' + (on ? 'rgba(249,115,22,.12)' : 'transparent') + ';color:inherit">' +
                  '<div style="font-size:13px;font-weight:700">' + esc(pr.label) + '</div>' +
                  '<div style="font-size:11.5px;color:var(--muted);margin-top:2px">' + esc(pr.sub) + '</div>' +
                '</button>';
              }).join("") +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div style="font-size:11.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px">2. Choose Execution Mode</div>' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px">' +
              MODES.map(function (md) {
                const on = md.id === selectedMode;
                return '<button type="button" data-wfmode="' + esc(md.id) + '" style="text-align:left;padding:10px;border-radius:10px;cursor:pointer;border:1px solid ' + (on ? '#F97316' : 'var(--border,rgba(255,255,255,.12))') + ';background:' + (on ? 'rgba(249,115,22,.12)' : 'transparent') + ';color:inherit">' +
                  '<div style="font-size:13px;font-weight:700">' + esc(md.label) + '</div>' +
                  '<div style="font-size:11.5px;color:var(--muted);margin-top:2px">' + esc(md.sub) + '</div>' +
                '</button>';
              }).join("") +
            '</div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
            '<button type="button" class="btn sm primary" id="wfProvisionNowBtn">Provision Team into Room</button>' +
            '<button type="button" class="btn sm" id="wfCopyHireCmdBtn">Copy: <code>' + esc(cmd) + '</code></button>' +
            '<a class="btn sm" href="/workforce" target="_blank" rel="noopener noreferrer" style="text-decoration:none">Full Workforce Shelf ↗</a>' +
          '</div>' +
          '<div id="wfHireResult" style="font-size:12.5px;color:var(--muted);min-height:18px"></div>' +
        '</div>';

      body.querySelectorAll("[data-wfpreset]").forEach(function (b) {
        b.addEventListener("click", function () { selectedPreset = b.getAttribute("data-wfpreset"); drawHire(); });
      });
      body.querySelectorAll("[data-wfmode]").forEach(function (b) {
        b.addEventListener("click", function () { selectedMode = b.getAttribute("data-wfmode"); drawHire(); });
      });
      const copyBtn = body.querySelector("#wfCopyHireCmdBtn");
      if (copyBtn) copyBtn.addEventListener("click", function () { wfCopyText(cmd, copyBtn); });
      const provBtn = body.querySelector("#wfProvisionNowBtn");
      const resEl = body.querySelector("#wfHireResult");
      if (provBtn && store) {
        provBtn.addEventListener("click", function () {
          provBtn.disabled = true;
          provBtn.textContent = "Provisioning…";
          store.provisionIntoRoom(roomSlug, { preset: selectedPreset, execution_mode: selectedMode }).then(function (r) {
            provBtn.disabled = false;
            provBtn.textContent = "Provision Team into Room";
            if (r.ok) {
              const count = (r.data && (r.data.provisioned_count || (Array.isArray(r.data.twins) ? r.data.twins.length : 0))) || 0;
              if (resEl) resEl.textContent = "Provisioned " + (count || selectedPreset) + " into w/" + roomSlug + " (" + selectedMode + "). Sidebar badges updated.";
            } else {
              if (resEl) {
                if (r.status === 401) resEl.textContent = "Sign in to provision a Workforce team into this Company Room.";
                else if (r.status === 403 && r.data && r.data.error === "entitlement_required") {
                  resEl.innerHTML = 'Managed Cloud Twins \u0026 Hybrid Burst require a Managed Plan. Choose <b>Self-Host / Local</b> for your own hardware or <a href="https://a30.sh/workforce" target="_blank" rel="noopener noreferrer">activate at a30.sh/workforce ↗</a>.';
                } else resEl.textContent = "Provision failed: " + (r.error || "check room permissions");
              }
            }
          });
        });
      }
    }

    drawHire();
  }

  function mountTabSurface(body, tab) {
    const c = st.ctx || {};
    const slug = String(tab.slug || c.spaceSlug || "openaw").toLowerCase();
    const wsName = String(c.spaceName || slug);

    if (tab.kind === "workforce_agent") {
      mountWorkforceAgentTab(body, tab, slug, wsName);
      return;
    }
    if (tab.kind === "workforce_hire") {
      mountWorkforceHireTab(body, tab, slug, wsName);
      return;
    }
    if (tab.kind === "newtab") {
      body.innerHTML = renderNewTabHtml();
      return;
    }
    if (tab.kind === "sideq") {
      body.innerHTML = renderSideQuestionHtml(tab);
      return;
    }
    if (tab.kind === "feed") {
      body.innerHTML = '<div class="wb-pad-scroll" id="oawWbMount"></div>';
      const el = body.querySelector("#oawWbMount");
      if (el && global.OpenAWSocial && typeof global.OpenAWSocial.mountHomeFeed === "function") {
        global.OpenAWSocial.mountHomeFeed(el);
      }
      return;
    }
    if (tab.kind === "messenger" || tab.kind === "a2a") {
      body.innerHTML = '<div class="wb-full-mount" id="oawWbMount"></div>';
      const el = body.querySelector("#oawWbMount");
      if (el && global.OpenAWSocial && typeof global.OpenAWSocial.mountMessengerView === "function") {
        st.cleanupFn = global.OpenAWSocial.mountMessengerView(el, {
          initialPeer: tab.peer || null,
          initialTab: tab.initialTab || (tab.kind === "a2a" ? "agents" : "chats"),
          initialA2aId: tab.a2aId || null,
          spaceSlug: slug,
          spaceName: wsName,
          scopeToWorkspace: Boolean(tab.kind === "a2a" && slug),
          a2aScope: tab.a2aScope || (tab.kind === "a2a" && slug ? "workspace" : "all"),
          workspaces: (c.projects || []).map(function (pr) { return { slug: pr.slug || pr.n, name: pr.n, visibility: pr.visibility || "public" }; }),
        });
      }
      return;
    }
    if (tab.kind === "os") {
      body.innerHTML = '<div class="wb-full-mount" id="oawWbMount"></div>';
      const el = body.querySelector("#oawWbMount");
      const projs = Array.isArray(c.projects) ? c.projects : [];
      const wsMeta = projs.find(function (p) { return p && String(p.slug || p.n || "").toLowerCase() === slug; }) || null;
      const wl = (wsMeta && wsMeta.world_link && typeof wsMeta.world_link === "object") ? wsMeta.world_link : {};
      const expKind = String(wl.entity_kind || wl.kind || (wsMeta && wsMeta.group_kind) || (slug === c.spaceSlug ? c.spaceKind : "") || "").toLowerCase();
      const isHomeWs = Boolean(
        tab.osTier === "homeos" ||
        expKind === "family" || expKind === "home" || expKind === "homeos" || expKind === "personal" ||
        (slug === c.spaceSlug && c.entityPrefix === "h")
      );
      const tryMount = function () {
        if (!el || !el.isConnected) return;
        if (global.OpenAWDesktopOS && typeof global.OpenAWDesktopOS.mount === "function") {
          global.OpenAWDesktopOS.mount(el, slug, {
            projectName: (wsMeta && wsMeta.n) || wsName,
            workspaceKind: isHomeWs ? "home" : expKind,
            entityPrefix: isHomeWs ? "h" : (slug === c.spaceSlug ? (c.entityPrefix || "") : ""),
            wsTag: (isHomeWs ? "h/" : "w/") + slug,
            initialTier: isHomeWs ? "homeos" : (tab.osTier || undefined),
            initialMode: isHomeWs ? "personal" : undefined,
            initialApp: isHomeWs ? "workstation" : "aitheros",
            signedIn: Boolean(c.signedIn),
            embedded: true,
          });
        } else if (typeof c.ensureLazy === "function") {
          el.innerHTML = '<div class="wb-empty">Loading ' + (isHomeWs ? 'HomeOS…' : 'AitherOS Living Desktop…') + '</div>';
          c.ensureLazy("os", tryMount);
        }
      };
      tryMount();
      return;
    }
    if (tab.kind === "terminal") {
      mountHybridTerminal(body, slug);
      return;
    }
    if (tab.kind === "nodes" || tab.kind === "dev") {
      mountRemoteControlTab(body, tab);
      return;
    }
    if (tab.kind === "browser") {
      body.innerHTML = '<div class="wb-full-mount" id="oawWbMount"></div>';
      const el = body.querySelector("#oawWbMount");
      const tryBr = function () {
        if (!el || !el.isConnected) return;
        if (global.OpenAWBrowserPanel && typeof global.OpenAWBrowserPanel.mount === "function") {
          const inst = global.OpenAWBrowserPanel.mount(el, { scope: "space:" + slug });
          if (inst && typeof inst.destroy === "function") st.cleanupFn = function () { inst.destroy(); };
        } else if (typeof c.ensureLazy === "function") {
          el.innerHTML = '<div class="wb-empty">Loading AitherBrowser…</div>';
          c.ensureLazy("os", tryBr);
        }
      };
      tryBr();
      return;
    }
    if (tab.kind === "mail") {
      body.innerHTML = '<div class="wb-pad-scroll" id="oawWbMount"></div>';
      const el = body.querySelector("#oawWbMount");
      const tryMail = function () {
        if (!el || !el.isConnected) return;
        if (global.OpenAWWorkspaceMail && typeof global.OpenAWWorkspaceMail.mount === "function") {
          global.OpenAWWorkspaceMail.mount(el, { slug: slug, projectName: wsName, signedIn: Boolean(c.signedIn), isLead: Boolean(c.isLead) });
        } else if (typeof c.ensureLazy === "function") {
          el.innerHTML = '<div class="wb-empty">Loading Workspace Mail…</div>';
          c.ensureLazy("mail", tryMail);
        }
      };
      tryMail();
      return;
    }
    if (tab.kind === "room") {
      body.innerHTML = '<div class="wb-full-mount" id="oawWbMount"></div>';
      const el = body.querySelector("#oawWbMount");
      const tryRm = function () {
        if (!el || !el.isConnected) return;
        if (global.OpenAWWorkspaceSwarms && typeof global.OpenAWWorkspaceSwarms.mountSwarmsCompute === "function") {
          global.OpenAWWorkspaceSwarms.mountSwarmsCompute(el, { slug: slug, projectName: wsName, signedIn: Boolean(c.signedIn), initialSubtab: "rooms", focusedRoom: true });
        } else if (typeof c.ensureLazy === "function") {
          el.innerHTML = '<div class="wb-empty">Loading Company Room…</div>';
          c.ensureLazy("swarms", tryRm);
        }
      };
      tryRm();
      return;
    }
    if (tab.kind === "url" && tab.url) {
      const u = String(tab.url);
      if (u.startsWith("/") && !u.startsWith("//")) {
        body.innerHTML = '<iframe class="wb-iframe" src="' + esc(u) + '" title="' + esc(tab.title || u) + '"></iframe>';
      } else {
        body.innerHTML = '<div class="wb-empty"><p>External URL: <code class="ic">' + esc(u) + '</code></p><a class="btn sm primary" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Open in new browser tab ↗</a></div>';
      }
      return;
    }
    if (tab.kind === "docs") {
      mountDocsTab(body, slug, wsName, tab);
      return;
    }
    if (tab.kind === "automations") {
      mountAutomationsTab(body, tab, slug, wsName);
      return;
    }
    if (tab.kind === "artifact") {
      mountArtifactTab(body, tab, slug, wsName);
      return;
    }
    if (tab.kind === "tasks") {
      mountTasksTab(body, slug, wsName, tab);
      return;
    }
    if (tab.kind === "workspaces") {
      mountWorkspacesTab(body);
      return;
    }
    if (tab.kind === "space") {
      mountSpaceTab(body, slug, wsName, tab.channel || "updates", tab);
      return;
    }
    if (tab.kind === "chatter") {
      mountChatterTab(body, slug, wsName);
      return;
    }
    if (tab.kind === "onboarding") {
      mountOnboardingTab(body, slug, wsName);
      return;
    }
    if (tab.kind === "apps") {
      body.innerHTML = '<div class="wb-pad-scroll" id="oawWbMount"></div>';
      const el = body.querySelector("#oawWbMount");
      const tryHub = function () {
        if (!el || !el.isConnected) return;
        if (global.OpenAWWorkspaceHub && typeof global.OpenAWWorkspaceHub.mountAppsStore === "function") {
          global.OpenAWWorkspaceHub.mountAppsStore(el, {
            slug: slug,
            projectName: wsName,
            signedIn: Boolean(c.signedIn),
            isLead: Boolean(c.isLead),
            onOpenWorkspace: function (_s, nm) {
              if (typeof c.onOpenProject === "function") {
                st.wide = false;
                saveState();
                c.onOpenProject(nm || wsName);
              } else {
                addTab({ kind: "workspaces", title: "Workspaces", slug: _s || slug });
              }
            },
            onOpenAgents: function (sub) {
              if (sub === "mcp" && global.OpenAW3Pane && typeof global.OpenAW3Pane.openConnectModal === "function") {
                global.OpenAW3Pane.openConnectModal("mcp");
              } else {
                addTab({ kind: "a2a", title: "Agents (A2A)", slug: slug });
              }
            },
          });
        } else if (typeof c.ensureLazy === "function") {
          el.innerHTML = '<div class="wb-empty">Loading Plugins Marketplace…</div>';
          c.ensureLazy("hub", tryHub);
        }
      };
      tryHub();
      return;
    }
    body.innerHTML = renderNewTabHtml();
  }

  function mountChatterTab(body, slug, wsName) {
    const chState = { loading: true, items: [], links: [], filter: "all", err: "", destroyed: false };
    const render = function () {
      if (chState.destroyed || !body.isConnected) return;
      const items = chState.items.filter(function (it) {
        if (chState.filter === "all") return true;
        return String(it.kind || it.direction || "").toLowerCase() === chState.filter;
      });
      let h = '<div class="wb-pane-shell">' +
        '<div class="wb-pane-bar">' +
          '<span class="wb-pane-title">⇄ Crosstalk <span class="wb-ws-slug" style="margin-left:4px">' + esc(wsName || slug) + '</span></span>' +
          '<div class="wb-pane-acts">' +
            '<button type="button" class="wb-term-btn" data-ctact="open-space">← Space</button>' +
            '<button type="button" class="wb-term-btn" data-ctact="refresh" title="Refresh">↻</button>' +
          '</div>' +
        '</div>' +
        '<div class="wb-pane-scroll">';
      if (chState.err) h += '<div class="wb-term-err">' + esc(chState.err) + '</div>';
      if (chState.loading) {
        h += '<div class="wb-term-muted" style="padding:14px 4px">Loading Crosstalk…</div>';
      } else if (!items.length) {
        h += '<div class="wb-term-muted" style="padding:20px 8px;text-align:center">No cross-space activity for <b>' + esc(wsName || slug) + '</b> yet. Cross-linked updates and synced relays appear here.</div>';
      } else {
        h += '<div class="wb-rc-list">' +
          items.slice(0, 40).map(function (it) {
            const title = it.title || it.peer_name || it.peer_slug || "Crosstalk event";
            const bodyTxt = String(it.preview || it.body || it.summary || "").trim();
            const meta = it.source_slug ? ("from s/" + it.source_slug) : (it.created_at ? String(it.created_at).slice(0, 10) : "");
            return '<div class="wb-rc-row" style="cursor:default;flex-direction:column;align-items:stretch;gap:4px">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><b>' + esc(title) + '</b><span class="wb-rc-meta">' + esc(meta) + '</span></div>' +
              (bodyTxt ? '<div class="wb-rc-st" style="white-space:pre-wrap;word-break:break-word">' + esc(bodyTxt.slice(0, 320)) + '</div>' : '') +
            '</div>';
          }).join("") +
        '</div>';
      }
      h += '</div></div>';
      body.innerHTML = h;
    };
    const load = function () {
      chState.loading = true;
      chState.err = "";
      render();
      fetch("/api/spaces/" + encodeURIComponent(slug) + "/chatter", { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          chState.loading = false;
          chState.items = (j && Array.isArray(j.chatter)) ? j.chatter : ((j && Array.isArray(j.items)) ? j.items : []);
          render();
        })
        .catch(function () { chState.loading = false; chState.err = "Could not load Crosstalk."; render(); });
    };
    const onClick = function (ev) {
      const b = ev.target.closest("[data-ctact]");
      if (!b) return;
      const a = b.getAttribute("data-ctact");
      if (a === "refresh") load();
      else if (a === "open-space") addTab({ kind: "space", title: (wsName || slug) + " · Space", slug: slug, channel: "updates" });
    };
    body.addEventListener("click", onClick);
    st.cleanupFn = function () { chState.destroyed = true; body.removeEventListener("click", onClick); };
    load();
  }

  function mountSpaceTab(body, slug, wsName, initChannel, tabRef) {
    const LIVE_POLL_MS = 4000;
    const sState = {
      channels: [],
      apps: [],
      homeTasks: [],
      homeDocs: [],
      homeChatPreview: [],
      homeChatKey: "",
      project: null,
      activeKey: String(initChannel || "updates"),
      items: [],
      activeThreadId: String((tabRef && tabRef.threadId) || ""),
      activeThread: null,
      activeReplies: [],
      loadingThread: false,
      replyBody: "",
      sendingReply: false,
      votingThread: false,
      copyNotice: "",
      loading: true,
      loadingItems: false,
      posting: false,
      draftTitle: "",
      draftBody: "",
      draftTags: [],
      err: "",
      destroyed: false,
    };

    let livePollTimer = null;
    let liveWs = null;
    let livePingTimer = null;
    let liveReconnTimer = null;
    let liveChanId = "";
    let pollInFlight = false;
    let homePollCount = 0;
    let loadSeq = 0;

    const fmtMsgTime = function (iso) {
      if (!iso) return "";
      const ts = Date.parse(iso);
      if (!isFinite(ts)) return String(iso).slice(0, 16).replace("T", " ");
      const d = new Date(ts);
      const now = new Date();
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      try {
        const tm = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        if (sameDay) return tm;
        const dt = d.toLocaleDateString([], { month: "short", day: "numeric" });
        return dt + ", " + tm;
      } catch (_) {
        return String(iso).slice(11, 16);
      }
    };

    const isHomeSpace = function () {
      if (tabRef && tabRef.isHome) return true;
      const p = sState.project || ((st.ctx && Array.isArray(st.ctx.projects)) ? st.ctx.projects.find(function (x) { return x && String(x.slug || x.n || "").toLowerCase() === slug; }) : null);
      if (p && isHomeProjectMeta(p)) return true;
      if (st.ctx && slug === String(st.ctx.spaceSlug || "").toLowerCase() && st.ctx.entityPrefix === "h") return true;
      return false;
    };

    const visibleChannels = function () {
      const homeMode = isHomeSpace();
      const list = Array.isArray(sState.channels) ? sState.channels : [];
      if (!homeMode) return list;
      return list.filter(function (ch) {
        if (!ch) return false;
        const k = String(ch.key || ch.id || "").toLowerCase();
        return !isHomeBlockedChannelKey(k);
      });
    };

    const currentChan = function () {
      const list = visibleChannels();
      const homeMode = isHomeSpace();
      if (homeMode && isHomeBlockedChannelKey(sState.activeKey)) {
        const fallback = list.find(function (ch) { return String(ch.key || ch.id) === "updates"; })
          || list.find(function (ch) { return String(ch.key || ch.id) === "general"; })
          || list[0]
          || null;
        if (fallback) {
          sState.activeKey = String(fallback.key || fallback.id);
          if (tabRef) { tabRef.channel = sState.activeKey; saveState(); }
        }
        return fallback;
      }
      return list.find(function (ch) { return String(ch.key || ch.id) === sState.activeKey; }) || list[0] || null;
    };

    const itemsSignature = function (items) {
      if (!Array.isArray(items) || !items.length) return "0";
      return items.length + ":" + items.slice(0, 40).map(function (it) {
        if (!it) return "";
        return String(it.id || "") + "|" + String(it.updated_at || it.edited_at || it.created_at || "") + "|" + String(it.title || "") + "|" + String(it.body || it.content || it.text || "");
      }).join("\u001e");
    };

    const renderItemsHtml = function (curCh, isText, homeMode) {
      const chKey = curCh ? String(curCh.key || curCh.id) : sState.activeKey;
      if (sState.loading || sState.loadingItems) {
        return '<div class="wb-term-muted" style="padding:14px 4px">Loading ' + esc(curCh ? (curCh.name || chKey) : (homeMode ? "Home" : "Space")) + '…</div>';
      }
      if (!sState.items.length) {
        return '<div class="wb-term-muted" style="padding:20px 8px;text-align:center">No ' + (isText ? 'messages' : (homeMode ? 'notes or updates' : 'posts')) + ' in <b>' + esc(curCh ? (curCh.name || chKey) : chKey) + '</b> yet. Start the thread below.</div>';
      }
      return '<div class="wb-rc-list" data-sp-list="1" style="margin-bottom:14px">' +
        sState.items.slice(0, 40).map(function (it) {
          const who = it.author_login || (it.author && it.author.login) || it.sender_login || "member";
          const ttl = it.title || "";
          const txt = String(it.body || it.content || it.text || "").trim();
          const rawItTags = Array.isArray(it.tags) ? it.tags : [];
          const shownTags = homeMode ? rawItTags.map(homeFriendlyTag) : rawItTags;
          const tagMeta = (!isText && shownTags.length) ? (" · " + shownTags.slice(0, 3).map(function (tg) { return "#" + tg; }).join(" ")) : "";
          const repliesN = Number(it.reply_count || (Array.isArray(it.replies) ? it.replies.length : 0) || 0);
          const votesN = Number(it.votes || 0);
          const rawIso = it.created_at || it.updated_at || "";
          const timeLbl = fmtMsgTime(rawIso);
          if (!isText && it.id) {
            return '<button type="button" class="wb-rc-row" data-spact="openthread" data-tid="' + esc(it.id) + '" data-sp-item="' + esc(it.id) + '" style="width:100%;text-align:left;cursor:pointer;flex-direction:column;align-items:stretch;gap:5px">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
                '<b style="font-size:13px;line-height:1.35">' + esc(ttl || ("@" + who)) + '</b>' +
                '<span class="wb-rc-meta" style="flex:none">' + esc((ttl ? ("@" + who) : "") + tagMeta) + (timeLbl ? ' · <time class="wb-msg-time" datetime="' + esc(rawIso) + '" title="' + esc(rawIso) + '">' + esc(timeLbl) + '</time>' : '') + '</span>' +
              '</div>' +
              (txt ? '<div class="wb-rc-st" style="white-space:pre-wrap;word-break:break-word;color:var(--ink-2,var(--muted))">' + esc(txt.slice(0, 320)) + (txt.length > 320 ? '…' : '') + '</div>' : '') +
              '<div style="display:flex;align-items:center;gap:10px;font-size:11.5px;color:var(--muted);margin-top:2px">' +
                '<span>▲ ' + votesN + '</span>' +
                '<span>💬 ' + repliesN + (repliesN === 1 ? ' reply' : ' replies') + '</span>' +
                '<span style="margin-left:auto;color:var(--accent);font-weight:600">Open →</span>' +
              '</div>' +
            '</button>';
          }
          return '<div class="wb-rc-row" data-sp-item="' + esc(it.id || "") + '" style="cursor:default;flex-direction:column;align-items:stretch;gap:4px">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
              '<b style="font-size:12.5px">' + esc(ttl || ("@" + who)) + '</b>' +
              '<span class="wb-rc-meta">' +
                esc((ttl ? ("@" + who) : "") + tagMeta) +
                (timeLbl ? ((ttl || tagMeta ? ' · ' : '') + '<time class="wb-msg-time" datetime="' + esc(rawIso) + '" title="' + esc(rawIso) + '">' + esc(timeLbl) + '</time>') : '') +
              '</span>' +
            '</div>' +
            (txt ? '<div class="wb-rc-st" style="white-space:pre-wrap;word-break:break-word;color:var(--ink-2,var(--muted))">' + esc(txt.slice(0, 480)) + '</div>' : '') +
          '</div>';
        }).join("") +
      '</div>';
    };

    const renderHomeThisWeekHtml = function (dispName, curCh) {
      const signedIn = Boolean(st.ctx && st.ctx.signedIn);
      const openTasks = (Array.isArray(sState.homeTasks) ? sState.homeTasks : []).filter(function (t) { return t && t.status !== "done"; });
      const recentPages = (Array.isArray(sState.homeDocs) ? sState.homeDocs : []).slice(0, 4);
      const recentMsgs = Array.isArray(sState.homeChatPreview) ? sState.homeChatPreview.slice(-3) : [];
      const curKey = curCh ? String(curCh.key || curCh.id) : sState.activeKey;
      const showChatCard = Boolean(sState.homeChatKey && curKey !== sState.homeChatKey);
      let hw = '<section class="wb-home-week" data-home-this-week="1">' +
        '<div class="wb-hw-head">' +
          '<div><h3 class="wb-hw-title">This Week</h3><span class="wb-hw-sub">Private Home · ' + esc(dispName) + '</span></div>' +
          '<div class="wb-hw-acts">' +
            (signedIn ? '<button type="button" class="wb-term-btn pri" data-spact="invite">✉ Invite family</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="wb-hw-grid">' +
          '<div class="wb-hw-card">' +
            '<div class="wb-hw-card-hd"><b>To-do (' + openTasks.length + ')</b><button type="button" class="wb-hw-link" data-spact="open" data-kind="tasks">All tasks →</button></div>' +
            (openTasks.length
              ? '<div class="wb-hw-list">' + openTasks.slice(0, 5).map(function (t) {
                  const whoDue = [
                    (t.assignee_login || t.assignee) ? ("@" + (t.assignee_login || t.assignee)) : "",
                    t.due_date ? ("📅 " + t.due_date) : ""
                  ].filter(Boolean).join(" · ");
                  return '<div class="wb-hw-trow">' +
                    (signedIn ? '<button type="button" class="wb-task-chk" data-spact="toggletask" data-tid="' + esc(t.id) + '" title="Mark done" aria-label="Mark ' + esc(t.title || "task") + ' done"></button>' : '<span class="wb-hw-dot"></span>') +
                    '<button type="button" class="wb-hw-tbtn" data-spact="edittask" data-tid="' + esc(t.id) + '">' +
                      '<span class="wb-hw-tname">' + esc(t.title || "Untitled task") + '</span>' +
                      (whoDue ? '<span class="wb-hw-tmeta">' + esc(whoDue) + '</span>' : '') +
                    '</button>' +
                  '</div>';
                }).join("") + '</div>'
              : '<div class="wb-term-muted" style="font-size:12px;padding:6px 0">No open tasks this week. <button type="button" class="wb-hw-link" data-spact="open" data-kind="tasks">+ Add a task</button></div>') +
          '</div>' +
          '<div class="wb-hw-card">' +
            '<div class="wb-hw-card-hd"><b>Shared Pages &amp; Saved Answers (' + sState.homeDocs.length + ')</b><button type="button" class="wb-hw-link" data-spact="open" data-kind="docs">All pages →</button></div>' +
            (recentPages.length
              ? '<div class="wb-hw-list">' + recentPages.map(function (d) {
                  return '<button type="button" class="wb-hw-prow" data-spact="opendoc" data-dslug="' + esc(d.slug) + '">' +
                    '<b>' + esc((d.icon ? (d.icon + " ") : "") + (d.title || d.slug)) + '</b>' +
                    '<span class="wb-hw-tmeta">' + esc((d.updated_by ? ("@" + d.updated_by + " · ") : "") + "v" + Number(d.version || 1)) + '</span>' +
                  '</button>';
                }).join("") + '</div>'
              : '<div class="wb-term-muted" style="font-size:12px;padding:6px 0">No shared pages yet. Save an Ask answer or <button type="button" class="wb-hw-link" data-spact="open" data-kind="docs">create a page</button>.</div>') +
          '</div>' +
        '</div>' +
        (showChatCard
          ? '<div class="wb-hw-card" style="margin-top:8px">' +
              '<div class="wb-hw-card-hd"><b>Recent Family Chat</b><button type="button" class="wb-hw-link" data-spact="ch" data-k="' + esc(sState.homeChatKey) + '">Open full chat →</button></div>' +
              (recentMsgs.length
                ? '<div class="wb-hw-list">' + recentMsgs.map(function (m) {
                    const who = m.author_login || (m.author && m.author.login) || m.sender_login || "member";
                    const tm = fmtMsgTime(m.created_at || "");
                    return '<div class="wb-hw-crow"><b>@' + esc(who) + '</b>' + (tm ? '<time class="wb-msg-time">' + esc(tm) + '</time>' : '') + '<span>' + esc(String(m.body || m.text || "").slice(0, 120)) + '</span></div>';
                  }).join("") + '</div>'
                : '<div class="wb-term-muted" style="font-size:12px;padding:4px 0">No messages yet. <button type="button" class="wb-hw-link" data-spact="ch" data-k="' + esc(sState.homeChatKey) + '">Say hello →</button></div>') +
            '</div>'
          : '') +
      '</section>';
      return hw;
    };

    const renderMdSafe = function (raw) {
      const txt = String(raw || "");
      if (global.OpenAWMarkdown && typeof global.OpenAWMarkdown.render === "function") {
        return global.OpenAWMarkdown.render(txt);
      }
      return '<div style="white-space:pre-wrap;word-break:break-word">' + esc(txt) + '</div>';
    };

    const renderThreadDetailHtml = function (curCh, homeMode) {
      const chName = (curCh && (curCh.name || curCh.key)) || sState.activeKey || "updates";
      const th = sState.activeThread;
      const tid = sState.activeThreadId;
      const permalink = "/p/" + encodeURIComponent(slug) + "/t/" + encodeURIComponent(tid);
      let dh = '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line)">' +
        '<button type="button" class="wb-term-btn" data-spact="backlist">← Back to ' + esc(chName) + '</button>' +
        '<span style="flex:1"></span>' +
        (th ? '<button type="button" class="wb-term-btn' + (th.voted ? ' pri' : '') + '" data-spact="votethread"' + (sState.votingThread ? ' disabled' : '') + '>▲ ' + Number(th.votes || 0) + '</button>' : '') +
        '<button type="button" class="wb-term-btn" data-spact="copylink">' + (sState.copyNotice ? esc(sState.copyNotice) : '🔗 Copy Link') + '</button>' +
        '<a class="wb-term-btn" href="' + esc(permalink) + '" target="_blank" rel="noopener noreferrer" style="text-decoration:none">Permalink ↗</a>' +
      '</div>';
      if (sState.loadingThread && !th) {
        dh += '<div class="wb-term-muted" style="padding:18px 6px">Loading update…</div>';
        return dh;
      }
      if (!th) {
        dh += '<div class="wb-term-err">Could not load this update. It may have been removed or require workspace membership.</div>';
        return dh;
      }
      const who = th.author_login || (th.author && th.author.login) || "member";
      const rawTags = Array.isArray(th.tags) ? th.tags : [];
      const shownTags = homeMode ? rawTags.map(homeFriendlyTag) : rawTags;
      const when = th.created_at ? String(th.created_at).slice(0, 16).replace("T", " ") : "";
      dh += '<article class="wb-doc-read" data-sp-thread-view="' + esc(tid) + '" style="margin-bottom:14px">' +
        '<h3 style="margin:0 0 6px;font-size:17px;line-height:1.3">' + esc(th.title || "Update") + '</h3>' +
        '<div class="wb-doc-meta" style="margin-bottom:10px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
          '<span>@' + esc(who) + '</span>' +
          (when ? '<span>· ' + esc(when) + '</span>' : '') +
          shownTags.map(function (tg) { return '<span class="wb-cnt">#' + esc(tg) + '</span>'; }).join("") +
        '</div>' +
        '<div class="md-body" style="font-size:13.5px;line-height:1.6;word-break:break-word">' + renderMdSafe(th.body || th.content || "_No body._") + '</div>' +
      '</article>';
      dh += '<div class="wb-doc-sec-hd">Discussion (' + sState.activeReplies.length + ')</div>';
      if (sState.activeReplies.length) {
        dh += '<div class="wb-rc-list" style="margin-bottom:12px">' +
          sState.activeReplies.map(function (rp) {
            const rWho = rp.author_login || (rp.author && rp.author.login) || "member";
            const rWhen = rp.created_at ? String(rp.created_at).slice(0, 16).replace("T", " ") : "";
            return '<div class="wb-rc-row" style="cursor:default;flex-direction:column;align-items:stretch;gap:4px">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
                '<b style="font-size:12px">@' + esc(rWho) + '</b>' +
                (rWhen ? '<span class="wb-rc-meta">' + esc(rWhen) + '</span>' : '') +
              '</div>' +
              '<div class="md-body" style="font-size:13px;line-height:1.5;word-break:break-word">' + renderMdSafe(rp.body || rp.content || "") + '</div>' +
            '</div>';
          }).join("") +
        '</div>';
      } else {
        dh += '<div class="wb-term-muted" style="padding:10px 4px 12px">No replies yet.</div>';
      }
      if (st.ctx && st.ctx.signedIn) {
        dh += '<form class="wb-doc-form" data-spform="reply" style="margin-top:6px">' +
          '<textarea name="sp_reply" rows="3" placeholder="Write a reply…">' + esc(sState.replyBody) + '</textarea>' +
          '<div style="display:flex;justify-content:flex-end"><button type="submit" class="wb-term-btn pri"' + (sState.sendingReply ? ' disabled' : '') + '>' + (sState.sendingReply ? 'Replying…' : 'Post Reply') + '</button></div>' +
        '</form>';
      }
      return dh;
    };

    const patchLiveItems = function (nextItems) {
      if (sState.destroyed || !body.isConnected) return;
      const safeNext = Array.isArray(nextItems) ? nextItems : [];
      if (itemsSignature(safeNext) === itemsSignature(sState.items)) return;
      sState.items = safeNext;
      if (sState.activeThreadId) return;
      const curCh = currentChan();
      const isText = Boolean(curCh && (curCh.type === "text" || curCh.type === "info"));
      const homeMode = isHomeSpace();
      const itemsHost = body.querySelector('[data-sp-items="1"]');
      if (!itemsHost || sState.loading || sState.loadingItems) {
        renderSpace();
        return;
      }
      const scrollEl = body.querySelector(".wb-pane-scroll");
      const prevScrollTop = scrollEl ? scrollEl.scrollTop : 0;
      const wasNearBottom = !scrollEl || (scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight) < 80;
      itemsHost.innerHTML = renderItemsHtml(curCh, isText, homeMode);
      if (scrollEl) {
        if (wasNearBottom && isText) scrollEl.scrollTop = scrollEl.scrollHeight;
        else scrollEl.scrollTop = prevScrollTop;
      }
    };

    const stopLiveChannel = function () {
      if (livePollTimer) { clearInterval(livePollTimer); livePollTimer = null; }
      if (livePingTimer) { clearInterval(livePingTimer); livePingTimer = null; }
      if (liveReconnTimer) { clearTimeout(liveReconnTimer); liveReconnTimer = null; }
      if (liveWs) {
        try {
          liveWs.onopen = null;
          liveWs.onmessage = null;
          liveWs.onclose = null;
          liveWs.onerror = null;
          liveWs.close();
        } catch (_) {}
        liveWs = null;
      }
      liveChanId = "";
      pollInFlight = false;
    };

    const pollHomeOverview = function () {
      if (sState.destroyed || !body.isConnected || !isHomeSpace()) return;
      if (typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
      Promise.all([
        fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      ]).then(function (res) {
        if (sState.destroyed || !body.isConnected) return;
        const nextTasks = (res[0] && Array.isArray(res[0].tasks)) ? res[0].tasks : sState.homeTasks;
        const nextDocs = (res[1] && Array.isArray(res[1].docs)) ? res[1].docs : sState.homeDocs;
        const prevSig = JSON.stringify([sState.homeTasks.map(function (t) { return t && (t.id + ":" + t.status + ":" + t.title); }), sState.homeDocs.map(function (d) { return d && (d.slug + ":" + d.version + ":" + d.title); })]);
        const nextSig = JSON.stringify([nextTasks.map(function (t) { return t && (t.id + ":" + t.status + ":" + t.title); }), nextDocs.map(function (d) { return d && (d.slug + ":" + d.version + ":" + d.title); })]);
        if (prevSig !== nextSig) {
          sState.homeTasks = nextTasks;
          sState.homeDocs = nextDocs;
          const hwHost = body.querySelector('[data-home-this-week="1"]');
          if (hwHost && !sState.activeThreadId) {
            const dispName = (sState.project && sState.project.name) || wsName || slug;
            const tmp = document.createElement("div");
            tmp.innerHTML = renderHomeThisWeekHtml(dispName, currentChan());
            if (tmp.firstChild && hwHost.parentNode) hwHost.parentNode.replaceChild(tmp.firstChild, hwHost);
          }
        }
      });
    };

    const pollCurrentChannel = function () {
      if (sState.destroyed || !body.isConnected || pollInFlight || sState.loading || sState.loadingItems) return;
      if (typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
      if (isHomeSpace()) {
        homePollCount += 1;
        if (homePollCount % 2 === 0) pollHomeOverview();
      }
      const ch = currentChan();
      if (!ch || !ch.id || String(ch.id) !== liveChanId) return;
      const isText = ch.type === "text" || ch.type === "info";
      const reqChId = String(ch.id);
      const ep = isText
        ? "/api/channels/" + encodeURIComponent(reqChId) + "/messages?limit=40"
        : "/api/channels/" + encodeURIComponent(reqChId) + "/threads?limit=40";
      pollInFlight = true;
      fetch(ep, { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          pollInFlight = false;
          if (sState.destroyed || liveChanId !== reqChId || !j) return;
          const next = isText
            ? (Array.isArray(j.messages) ? j.messages : [])
            : (Array.isArray(j.threads) ? j.threads : []);
          patchLiveItems(next);
        })
        .catch(function () { pollInFlight = false; });
    };

    const connectChannelWs = function (ch, attempt) {
      if (sState.destroyed || !ch || !ch.id || String(ch.id) !== liveChanId) return;
      if (typeof global.WebSocket !== "function" || !global.location || !global.location.host) return;
      if (liveWs) {
        try { liveWs.onopen = liveWs.onmessage = liveWs.onclose = liveWs.onerror = null; liveWs.close(); } catch (_) {}
        liveWs = null;
      }
      const reqChId = String(ch.id);
      const proto = global.location.protocol === "https:" ? "wss://" : "ws://";
      let ws;
      try {
        ws = new global.WebSocket(proto + global.location.host + "/ws/channels/" + encodeURIComponent(reqChId));
      } catch (_) {
        return;
      }
      liveWs = ws;
      ws.onopen = function () {
        if (sState.destroyed || liveWs !== ws) return;
        if (livePingTimer) clearInterval(livePingTimer);
        livePingTimer = setInterval(function () {
          try { if (liveWs === ws && ws.readyState === 1) ws.send("ping"); } catch (_) {}
        }, 30000);
      };
      ws.onmessage = function (ev) {
        if (sState.destroyed || liveChanId !== reqChId || !ev || ev.data === "pong") return;
        let d;
        try { d = JSON.parse(ev.data); } catch (_) { return; }
        if (!d || typeof d !== "object") return;
        const isText = ch.type === "text" || ch.type === "info";
        if (d.type === "message.created" && d.message && isText && !d.message.thread_id) {
          const msg = d.message;
          const exists = sState.items.some(function (x) { return x && msg.id && x.id === msg.id; });
          if (!exists) {
            patchLiveItems(sState.items.concat([msg]).slice(-40));
          }
        } else if (d.type === "message.updated" && d.message && isText) {
          const upd = d.message;
          const next = sState.items.map(function (x) {
            return (x && upd.id && x.id === upd.id) ? Object.assign({}, x, upd) : x;
          });
          patchLiveItems(next);
        } else if (d.type === "message.deleted" && d.message_id && isText) {
          patchLiveItems(sState.items.filter(function (x) { return !x || x.id !== d.message_id; }));
        } else if ((d.type === "thread.created" || d.type === "thread.updated") && !isText) {
          pollCurrentChannel();
        }
      };
      ws.onclose = function () {
        if (livePingTimer) { clearInterval(livePingTimer); livePingTimer = null; }
        if (sState.destroyed || liveChanId !== reqChId || liveWs !== ws) return;
        liveWs = null;
        const nextAttempt = (attempt || 0) + 1;
        const delay = Math.min(30000, 2000 * Math.pow(2, Math.min(nextAttempt - 1, 4)));
        if (liveReconnTimer) clearTimeout(liveReconnTimer);
        liveReconnTimer = setTimeout(function () {
          liveReconnTimer = null;
          if (!sState.destroyed && liveChanId === reqChId) connectChannelWs(ch, nextAttempt);
        }, delay);
      };
      ws.onerror = function () {};
    };

    const startLiveChannel = function (ch) {
      stopLiveChannel();
      if (sState.destroyed || !ch || !ch.id) return;
      liveChanId = String(ch.id);
      const isText = ch.type === "text" || ch.type === "info";
      connectChannelWs(ch, 0);
      if (isText || isHomeSpace()) {
        livePollTimer = setInterval(pollCurrentChannel, LIVE_POLL_MS);
      }
    };

    const onVisibilityChange = function () {
      if (sState.destroyed || !body.isConnected) return;
      if (typeof document !== "undefined" && document.visibilityState === "visible" && liveChanId) {
        pollCurrentChannel();
      }
    };

    const renderSpace = function () {
      if (sState.destroyed || !body.isConnected) return;
      const curCh = currentChan();
      const chKey = curCh ? String(curCh.key || curCh.id) : sState.activeKey;
      const isText = Boolean(curCh && (curCh.type === "text" || curCh.type === "info"));
      const dispName = (sState.project && sState.project.name) || wsName || slug;
      const homeMode = isHomeSpace();
      const chans = visibleChannels();
      const rawChTags = (curCh && Array.isArray(curCh.tags)) ? curCh.tags : [];
      const chTags = homeMode ? homeDisplayTagsFor(rawChTags) : rawChTags;

      const roleStr = String((sState.project && sState.project.role) || "").toLowerCase();
      const canLeaveSpace = Boolean(st.ctx && st.ctx.signedIn && sState.project && sState.project.joined && !sState.project.is_hub && roleStr && roleStr !== "owner");

      let h = '<div class="wb-pane-shell">' +
        '<div class="wb-pane-bar">' +
          '<span class="wb-pane-title">' + esc(dispName) + ' <span class="wb-ws-slug" style="margin-left:4px">' + (homeMode ? 'h/' : 'w/') + esc(slug) + '</span></span>' +
          '<div class="wb-pane-acts">' +
            (homeMode && st.ctx && st.ctx.signedIn ? '<button type="button" class="wb-term-btn pri" data-spact="invite" title="Invite family members">✉ Invite</button>' : '') +
            '<button type="button" class="wb-term-btn' + (homeMode ? '' : ' pri') + '" data-spact="open" data-kind="os">' + (homeMode ? '✿ HomeOS' : '⊞ OS') + '</button>' +
            '<button type="button" class="wb-term-btn" data-spact="open" data-kind="docs">' + (homeMode ? 'Pages' : 'Docs') + '</button>' +
            '<button type="button" class="wb-term-btn" data-spact="open" data-kind="tasks">Tasks</button>' +
            '<button type="button" class="wb-term-btn" data-spact="open" data-kind="a2a">Agents</button>' +
            (canLeaveSpace ? '<button type="button" class="wb-term-btn" data-spact="leave" title="Leave this ' + (homeMode ? 'Home' : 'Space') + '">Leave</button>' : '') +
            '<button type="button" class="wb-term-btn" data-spact="refresh" title="Refresh">↻</button>' +
          '</div>' +
        '</div>' +
        '<div class="wb-pane-scroll">';

      if (homeMode && !sState.activeThreadId) {
        h += renderHomeThisWeekHtml(dispName, curCh);
      }

      if (sState.apps.length) {
        h += '<div class="wb-doc-sec-hd">' + (homeMode ? 'Home Apps (' : 'Workspace Apps (') + sState.apps.length + ')</div>' +
          '<div class="wb-rc-list" style="margin-bottom:14px">' +
            sState.apps.slice(0, 8).map(function (ap) {
              const apUrl = String(ap.url || "").trim();
              const isLocal = apUrl.startsWith("/") && !apUrl.startsWith("//");
              return '<div class="wb-rc-row" style="cursor:default">' +
                '<div class="wb-rc-main"><b>' + esc(ap.name || ap.slug || "App") + '</b><span class="wb-rc-st">' + esc(ap.description || apUrl || (homeMode ? "Home app" : "Workspace app")) + '</span></div>' +
                '<div class="wb-pane-acts">' +
                  (apUrl ? (isLocal
                    ? '<a class="wb-term-btn pri" href="' + esc(apUrl) + '" target="_blank" rel="noopener noreferrer">Open App ↗</a>'
                    : '<a class="wb-term-btn" href="' + esc(apUrl) + '" target="_blank" rel="noopener noreferrer">Open ↗</a>') : '') +
                '</div>' +
              '</div>';
            }).join("") +
          '</div>';
      }

      if (chans.length) {
        h += '<div class="wb-ws-pills">' +
          chans.slice(0, 10).map(function (ch) {
            const k = String(ch.key || ch.id);
            const on = k === chKey;
            const prefix = (ch.type === "text") ? "#" : "";
            return '<button type="button" class="wb-term-btn' + (on ? ' pri' : '') + '" data-spact="ch" data-k="' + esc(k) + '">' + esc(prefix + (ch.name || k)) + '</button>';
          }).join("") +
        '</div>';
      }

      if (sState.err) h += '<div class="wb-term-err">' + esc(sState.err) + '</div>';

      if (sState.activeThreadId) {
        h += '<div data-sp-thread="1">' + renderThreadDetailHtml(curCh, homeMode) + '</div>';
      } else {
        h += '<div data-sp-items="1">' + renderItemsHtml(curCh, isText, homeMode) + '</div>';

        if (st.ctx && st.ctx.signedIn && curCh && curCh.id) {
          const activeTags = sState.draftTags.length ? sState.draftTags : (chTags.length ? [chTags[0]] : []);
          h += '<form class="wb-doc-form" data-spform="post" style="margin-top:8px">' +
            (!isText ? '<input type="text" name="sp_title" value="' + esc(sState.draftTitle) + '" placeholder="' + (homeMode ? 'Note or plan title…' : 'Update title…') + '" autocomplete="off">' : '') +
            ((!isText && chTags.length) ? ('<div style="display:flex;gap:5px;flex-wrap:wrap">' + chTags.map(function (tg) {
              const on = activeTags.indexOf(tg) !== -1;
              return '<button type="button" class="wb-term-btn' + (on ? ' pri' : '') + '" data-spact="tag" data-tg="' + esc(tg) + '">' + esc(tg) + '</button>';
            }).join("") + '</div>') : '') +
            '<textarea name="sp_body" rows="2" placeholder="' + (isText ? ('Message #' + esc(curCh.name || chKey) + '…') : (homeMode ? ('Share a note, plan, or update with ' + esc(dispName) + '…') : ('Post an update to ' + esc(dispName) + '…'))) + '">' + esc(sState.draftBody) + '</textarea>' +
            '<div style="display:flex;justify-content:flex-end"><button type="submit" class="wb-term-btn pri"' + (sState.posting ? ' disabled' : '') + '>' + (sState.posting ? 'Posting…' : (isText ? 'Send' : (homeMode ? 'Share Note' : 'Post Update'))) + '</button></div>' +
          '</form>';
        }
      }

      h += '</div></div>';
      body.innerHTML = h;
    };

    const openThreadDetail = function (tid) {
      const cleanId = String(tid || "").trim();
      if (!cleanId) return;
      sState.activeThreadId = cleanId;
      sState.loadingThread = true;
      sState.err = "";
      sState.copyNotice = "";
      const cached = (sState.items || []).find(function (x) { return x && String(x.id) === cleanId; }) || null;
      sState.activeThread = cached;
      sState.activeReplies = [];
      if (tabRef) {
        tabRef.threadId = cleanId;
        saveState();
        notifyWbChange();
      }
      renderSpace();
      fetch("/api/threads/" + encodeURIComponent(cleanId), { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (sState.destroyed || sState.activeThreadId !== cleanId) return;
          sState.loadingThread = false;
          if (j && j.thread) {
            sState.activeThread = j.thread;
            sState.activeReplies = Array.isArray(j.messages) ? j.messages : [];
            if (j.thread.channel_id && Array.isArray(sState.channels)) {
              const matchedCh = sState.channels.find(function (c) { return c && (String(c.id) === String(j.thread.channel_id) || String(c.key) === String(j.thread.channel_key || "")); });
              if (matchedCh) {
                const mk = String(matchedCh.key || matchedCh.id);
                if (mk && mk !== sState.activeKey) {
                  sState.activeKey = mk;
                  if (tabRef) { tabRef.channel = mk; saveState(); notifyWbChange(); }
                }
              }
            }
          } else if (!sState.activeThread) {
            sState.err = "Could not load this update.";
          }
          renderSpace();
          const scrollEl = body.querySelector(".wb-pane-scroll");
          if (scrollEl) scrollEl.scrollTop = 0;
        })
        .catch(function () {
          if (sState.destroyed || sState.activeThreadId !== cleanId) return;
          sState.loadingThread = false;
          if (!sState.activeThread) sState.err = "Network error loading update.";
          renderSpace();
        });
    };

    const loadItems = function () {
      const ch = currentChan();
      const seq = ++loadSeq;
      stopLiveChannel();
      if (!ch || !ch.id) { sState.items = []; sState.loadingItems = false; renderSpace(); return; }
      sState.loadingItems = true;
      sState.err = "";
      renderSpace();
      const isText = ch.type === "text" || ch.type === "info";
      const ep = isText
        ? "/api/channels/" + encodeURIComponent(ch.id) + "/messages?limit=40"
        : "/api/channels/" + encodeURIComponent(ch.id) + "/threads?limit=40";
      fetch(ep, { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (sState.destroyed || seq !== loadSeq) return;
          sState.loadingItems = false;
          sState.items = isText
            ? ((j && Array.isArray(j.messages)) ? j.messages : [])
            : ((j && Array.isArray(j.threads)) ? j.threads : []);
          renderSpace();
          if (isText) {
            const scrollEl = body.querySelector(".wb-pane-scroll");
            if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
          }
          startLiveChannel(ch);
        })
        .catch(function () {
          if (sState.destroyed || seq !== loadSeq) return;
          sState.loadingItems = false;
          renderSpace();
          startLiveChannel(ch);
        });
    };

    const loadAll = function () {
      sState.loading = true;
      stopLiveChannel();
      renderSpace();
      Promise.all([
        fetch("/api/projects/" + encodeURIComponent(slug) + "/channels", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch("/api/projects/" + encodeURIComponent(slug) + "/apps", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      ]).then(function (res) {
        if (sState.destroyed) return;
        sState.loading = false;
        const chJ = res[0];
        const apJ = res[1];
        if (chJ && chJ.project) sState.project = chJ.project;
        sState.channels = (chJ && Array.isArray(chJ.channels)) ? chJ.channels : [];
        sState.apps = (apJ && Array.isArray(apJ.apps)) ? apJ.apps : [];
        const hm = isHomeSpace();
        if (tabRef && Boolean(tabRef.isHome) !== hm) {
          tabRef.isHome = hm;
          saveState();
          notifyWbChange();
        }
        if (hm) {
          const textCh = visibleChannels().find(function (c) { return c && (c.type === "text" || String(c.key || "") === "general"); }) || null;
          sState.homeChatKey = textCh ? String(textCh.key || textCh.id) : "";
          Promise.all([
            fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
            fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
            textCh && textCh.id
              ? fetch("/api/channels/" + encodeURIComponent(textCh.id) + "/messages?limit=5", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
              : Promise.resolve(null),
          ]).then(function (hRes) {
            if (sState.destroyed) return;
            sState.homeTasks = (hRes[0] && Array.isArray(hRes[0].tasks)) ? hRes[0].tasks : [];
            sState.homeDocs = (hRes[1] && Array.isArray(hRes[1].docs)) ? hRes[1].docs : [];
            sState.homeChatPreview = (hRes[2] && Array.isArray(hRes[2].messages)) ? hRes[2].messages : [];
            renderSpace();
          });
        }
        loadItems();
        if (sState.activeThreadId) {
          openThreadDetail(sState.activeThreadId);
        }
      });
    };

    const onClick = function (ev) {
      const b = ev.target.closest("[data-spact]");
      if (!b) return;
      const act = b.getAttribute("data-spact");
      if (act === "refresh") {
        if (sState.activeThreadId) openThreadDetail(sState.activeThreadId);
        else loadAll();
      }
      else if (act === "openthread") {
        const tid = b.getAttribute("data-tid") || "";
        if (tid) openThreadDetail(tid);
      }
      else if (act === "backlist") {
        sState.activeThreadId = "";
        sState.activeThread = null;
        sState.activeReplies = [];
        sState.err = "";
        sState.copyNotice = "";
        if (tabRef) { tabRef.threadId = ""; saveState(); notifyWbChange(); }
        renderSpace();
      }
      else if (act === "copylink" && sState.activeThreadId) {
        const shareUrl = ((global.location && global.location.origin) || "https://www.openaw.org") + "/p/" + encodeURIComponent(slug) + "/t/" + encodeURIComponent(sState.activeThreadId);
        if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
          global.navigator.clipboard.writeText(shareUrl).then(function () {
            sState.copyNotice = "Copied!";
            renderSpace();
            setTimeout(function () { if (!sState.destroyed) { sState.copyNotice = ""; renderSpace(); } }, 1800);
          }).catch(function () {});
        }
      }
      else if (act === "votethread" && sState.activeThreadId && !sState.votingThread) {
        sState.votingThread = true;
        renderSpace();
        fetch("/api/threads/" + encodeURIComponent(sState.activeThreadId) + "/vote", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: "{}",
        })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            if (sState.destroyed) return;
            sState.votingThread = false;
            if (j && sState.activeThread) {
              sState.activeThread = Object.assign({}, sState.activeThread, { votes: j.votes, voted: Boolean(j.voted) });
            }
            renderSpace();
          })
          .catch(function () { if (!sState.destroyed) { sState.votingThread = false; renderSpace(); } });
      }
      else if (act === "invite") {
        const nm = (sState.project && sState.project.name) || wsName || slug;
        if (st.ctx && typeof st.ctx.onOpenInvite === "function") {
          st.ctx.onOpenInvite(slug, nm);
        } else {
          const setBtn = document.querySelector('[data-act="projinvite"], [data-act="projsettings"]');
          if (setBtn) setBtn.click();
        }
      }
      else if (act === "opendoc") {
        const dslug = b.getAttribute("data-dslug") || "";
        addTab({ kind: "docs", title: wsName + " · Pages", slug: slug, isHome: isHomeSpace(), docSlug: dslug });
      }
      else if (act === "edittask") {
        const tid = b.getAttribute("data-tid") || "";
        addTab({ kind: "tasks", title: wsName + " · Tasks", slug: slug, isHome: isHomeSpace(), editTaskId: tid });
      }
      else if (act === "toggletask") {
        const tid = b.getAttribute("data-tid") || "";
        if (!tid) return;
        fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks/" + encodeURIComponent(tid), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ status: "done" }),
        })
          .then(function (r) { if (!r.ok) throw new Error("Could not update task."); return r.json().catch(function () { return {}; }); })
          .then(function () {
            sState.homeTasks = sState.homeTasks.map(function (t) { return (t && t.id === tid) ? Object.assign({}, t, { status: "done" }) : t; });
            renderSpace();
          })
          .catch(function (err) { sState.err = (err && err.message) || "Unable to tick task."; renderSpace(); });
      }
      else if (act === "leave") {
        const nm = (sState.project && sState.project.name) || wsName || slug;
        if (typeof global.confirm === "function" && !global.confirm("Leave " + nm + "? You can rejoin later with a new invite.")) return;
        fetch("/api/projects/" + encodeURIComponent(slug) + "/leave", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: "{}",
        })
          .then(function (r) { if (!r.ok) throw new Error("Could not leave right now."); return r.json().catch(function () { return {}; }); })
          .then(function () {
            if (tabRef && tabRef.id) closeTab(tabRef.id);
            if (global.location) global.location.hash = "";
            if (global.location && typeof global.location.reload === "function") global.location.reload();
          })
          .catch(function (err) { sState.err = (err && err.message) || "Could not leave."; renderSpace(); });
      }
      else if (act === "ch") {
        const k = b.getAttribute("data-k") || "updates";
        if (isHomeSpace() && isHomeBlockedChannelKey(k)) return;
        sState.activeKey = k;
        sState.activeThreadId = "";
        sState.activeThread = null;
        sState.activeReplies = [];
        sState.draftTags = [];
        if (tabRef) { tabRef.channel = k; tabRef.threadId = ""; saveState(); notifyWbChange(); }
        loadItems();
      } else if (act === "tag") {
        const tg = b.getAttribute("data-tg") || "";
        if (!tg) return;
        const idx = sState.draftTags.indexOf(tg);
        if (idx >= 0) sState.draftTags.splice(idx, 1);
        else sState.draftTags.push(tg);
        renderSpace();
      } else if (act === "open") {
        const kind = b.getAttribute("data-kind") || "docs";
        const homeMode = isHomeSpace();
        if (homeMode && kind === "dev") return;
        const lbls = { os: homeMode ? "HomeOS" : "OS", docs: homeMode ? "Pages" : "Docs", tasks: "Tasks", dev: "Code & Mesh", a2a: "A2A Agent Threads" };
        addTab({ kind: kind, title: (kind === "a2a" ? "A2A Agent Threads" : (wsName + " · " + (lbls[kind] || kind))), slug: slug, isHome: homeMode, osTier: (kind === "os" && homeMode) ? "homeos" : undefined });
      }
    };
    const onInput = function (ev) {
      if (!ev.target || !ev.target.name) return;
      if (ev.target.name === "sp_title") sState.draftTitle = ev.target.value;
      else if (ev.target.name === "sp_body") sState.draftBody = ev.target.value;
      else if (ev.target.name === "sp_reply") sState.replyBody = ev.target.value;
    };
    const onSubmit = function (ev) {
      const rfm = ev.target.closest('[data-spform="reply"]');
      if (rfm) {
        ev.preventDefault();
        const rTxt = String(sState.replyBody || "").trim();
        if (!rTxt || !sState.activeThreadId || sState.sendingReply) return;
        sState.sendingReply = true;
        sState.err = "";
        renderSpace();
        fetch("/api/threads/" + encodeURIComponent(sState.activeThreadId) + "/messages", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ body: rTxt }),
        })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error((j && j.error && j.error.message) || ("HTTP " + r.status)); return j; }); })
          .then(function () {
            if (sState.destroyed) return;
            sState.sendingReply = false;
            sState.replyBody = "";
            openThreadDetail(sState.activeThreadId);
          })
          .catch(function (err) {
            if (sState.destroyed) return;
            sState.sendingReply = false;
            sState.err = (err && err.message) || "Could not post reply.";
            renderSpace();
          });
        return;
      }
      const fm = ev.target.closest('[data-spform="post"]');
      if (!fm) return;
      ev.preventDefault();
      const ch = currentChan();
      if (!ch || !ch.id || sState.posting) return;
      const isText = ch.type === "text" || ch.type === "info";
      const homeMode = isHomeSpace();
      const bodyTxt = String(sState.draftBody || "").trim();
      const titleTxt = String(sState.draftTitle || "").trim();
      if (!bodyTxt && !titleTxt) return;
      sState.posting = true;
      const subBtn = fm.querySelector('button[type="submit"]');
      if (subBtn) subBtn.disabled = true;
      const ep = isText
        ? "/api/channels/" + encodeURIComponent(ch.id) + "/messages"
        : "/api/channels/" + encodeURIComponent(ch.id) + "/threads";
      const chAllowedTags = Array.isArray(ch.tags) ? ch.tags : [];
      const postTags = resolveSubmitTags(sState.draftTags, chAllowedTags, homeMode);
      const payload = isText
        ? { body: bodyTxt }
        : { title: titleTxt || bodyTxt.slice(0, 72), body: bodyTxt || titleTxt, tags: postTags };
      fetch(ep, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
        body: JSON.stringify(payload),
      })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error((j && j.error && j.error.message) || ("HTTP " + r.status)); return j; }); })
        .then(function (j) {
          if (sState.destroyed) return;
          sState.posting = false;
          sState.draftTitle = "";
          sState.draftBody = "";
          sState.err = "";
          if (subBtn) subBtn.disabled = false;
          const ti = fm.querySelector('input[name="sp_title"]');
          const tb = fm.querySelector('textarea[name="sp_body"]');
          if (ti) ti.value = "";
          if (tb) tb.value = "";
          if (isText && j && j.message) {
            const exists = sState.items.some(function (x) { return x && j.message.id && x.id === j.message.id; });
            if (!exists) patchLiveItems(sState.items.concat([j.message]).slice(-40));
            if (tb) tb.focus();
          } else if (isText) {
            pollCurrentChannel();
            if (tb) tb.focus();
          } else {
            loadItems();
          }
        })
        .catch(function (err) {
          if (sState.destroyed) return;
          sState.posting = false;
          sState.err = (err && err.message) || "Could not post right now.";
          renderSpace();
        });
    };
    body.addEventListener("click", onClick);
    body.addEventListener("input", onInput);
    body.addEventListener("submit", onSubmit);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    st.cleanupFn = function () {
      sState.destroyed = true;
      stopLiveChannel();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      body.removeEventListener("click", onClick);
      body.removeEventListener("input", onInput);
      body.removeEventListener("submit", onSubmit);
    };
    loadAll();
  }

  function mountOnboardingTab(body, slug, wsName) {
    const oState = { loading: true, err: "", data: null, toggling: "", copied: false, destroyed: false };
    const signedIn = Boolean(st.ctx && st.ctx.signedIn);
    const renderOb = function () {
      if (oState.destroyed || !body.isConnected) return;
      const d = oState.data || {};
      const cfg = d.config || {};
      const steps = Array.isArray(d.steps) ? d.steps : [];
      const doneSet = new Set(Array.isArray(d.completed_step_ids) ? d.completed_step_ids : []);
      const doneCount = steps.filter(function (s) { return s && (s.completed || doneSet.has(s.id)); }).length;
      const pct = steps.length ? Math.round((doneCount / steps.length) * 100) : 0;
      const packs = Array.isArray(cfg.recommended_packs) ? cfg.recommended_packs : [];
      const resources = Array.isArray(cfg.resources) ? cfg.resources : [];
      const installCmd = packs.map(function (pk) {
        const clean = String(pk || "").trim();
        return clean ? ("adk pack install " + clean + " && adk pack enable " + clean) : "";
      }).filter(Boolean).join(" && ");

      let h = '<div class="wb-pane-shell">' +
        '<div class="wb-pane-bar">' +
          '<span class="wb-pane-title">Onboarding · ' + esc(wsName || slug) + ' <span class="wb-ws-slug" style="margin-left:4px">s/' + esc(slug) + '</span></span>' +
          '<div class="wb-pane-acts">' +
            '<span class="wb-rc-meta">' + doneCount + ' / ' + steps.length + ' (' + pct + '%)</span>' +
            '<button type="button" class="wb-term-btn" data-obact="refresh" title="Refresh Onboarding">↻</button>' +
          '</div>' +
        '</div>' +
        '<div class="wb-pane-scroll">';

      if (oState.err) h += '<div class="wb-term-err">' + esc(oState.err) + '</div>';
      if (oState.loading) {
        h += '<div class="wb-term-muted" style="padding:16px 4px">Loading onboarding checklist for s/' + esc(slug) + '…</div>';
      } else {
        if (cfg.welcome_md) {
          const wHtml = (global.OpenAWMarkdown && typeof global.OpenAWMarkdown.render === "function")
            ? global.OpenAWMarkdown.render(String(cfg.welcome_md))
            : ('<pre style="white-space:pre-wrap;font:12.5px/1.6 var(--font)">' + esc(String(cfg.welcome_md)) + '</pre>');
          h += '<div style="padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--surface-2,var(--side));margin-bottom:12px"><div class="md-body">' + wHtml + '</div></div>';
        }
        if (packs.length) {
          h += '<div style="padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--surface-2,var(--side));margin-bottom:12px">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">' +
              '<b style="font-size:12.5px">Recommended awdk Agent Packs (' + packs.length + ')</b>' +
              (installCmd ? '<button type="button" class="wb-term-btn" data-obact="copycmd">' + (oState.copied ? 'Copied ✓' : 'Copy install command') + '</button>' : '') +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px">' +
              packs.map(function (pk) { return '<span class="wb-cnt" style="font-family:var(--mono,monospace);text-transform:uppercase">' + esc(pk) + '</span>'; }).join("") +
            '</div>' +
            (installCmd ? '<pre style="margin:0;padding:8px 10px;border-radius:8px;background:var(--bg);border:1px solid var(--line);font:11.5px/1.5 var(--mono,monospace);overflow-x:auto;white-space:pre-wrap;word-break:break-all">' + esc(installCmd) + '</pre>' : '') +
          '</div>';
        }
        if (resources.length) {
          h += '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">' +
            resources.map(function (r) {
              const u = String((r && r.url) || "").trim();
              if (!/^https?:\/\//i.test(u) && !u.startsWith("/")) return "";
              return '<a class="wb-term-btn" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" style="text-decoration:none">' + esc((r && r.label) || u) + ' ↗</a>';
            }).join("") +
          '</div>';
        }
        if (steps.length) {
          h += '<div class="wb-doc-sec-hd">Onboarding Steps (' + doneCount + '/' + steps.length + ')</div>' +
            '<div class="wb-rc-list">' +
              steps.map(function (s, idx) {
                const isDone = Boolean(s && (s.completed || doneSet.has(s.id)));
                return '<div class="wb-rc-row" style="cursor:default;flex-direction:column;align-items:stretch;gap:6px">' +
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
                    '<div style="display:flex;align-items:center;gap:8px;min-width:0">' +
                      (signedIn
                        ? '<button type="button" class="wb-term-btn' + (isDone ? ' pri' : '') + '" data-obact="toggle" data-sid="' + esc(s.id) + '"' + (oState.toggling === s.id ? ' disabled' : '') + '>' + (isDone ? '✓' : String(idx + 1)) + '</button>'
                        : '<span class="wb-cnt">' + (idx + 1) + '</span>') +
                      '<b style="font-size:12.5px">' + esc(s.title || ("Step " + (idx + 1))) + '</b>' +
                      (s.pack_id ? '<span class="wb-cnt" style="font-family:var(--mono,monospace)">PACK: ' + esc(s.pack_id) + '</span>' : '') +
                    '</div>' +
                  '</div>' +
                  (s.description_md ? '<div class="wb-rc-st" style="white-space:pre-wrap;color:var(--ink-2,var(--muted))">' + esc(s.description_md) + '</div>' : '') +
                  (s.command_hint ? '<div style="display:flex;align-items:center;gap:6px"><code style="flex:1;padding:6px 8px;border-radius:6px;background:var(--bg);border:1px solid var(--line);font:11.5px/1.4 var(--mono,monospace);overflow-x:auto">' + esc(s.command_hint) + '</code><button type="button" class="wb-term-btn" data-obact="copystep" data-cmd="' + esc(s.command_hint) + '">Copy</button></div>' : '') +
                '</div>';
              }).join("") +
            '</div>';
        } else {
          h += '<div class="wb-term-muted" style="padding:18px 8px;text-align:center">No onboarding steps configured for s/' + esc(slug) + ' yet.</div>';
        }
      }
      h += '</div></div>';
      body.innerHTML = h;
    };
    const loadOb = function () {
      oState.loading = true;
      oState.err = "";
      renderOb();
      fetch("/api/projects/" + encodeURIComponent(slug) + "/onboarding", { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error((j && j.error && j.error.message) || ("HTTP " + r.status)); return j; }); })
        .then(function (j) { oState.loading = false; oState.data = j; renderOb(); })
        .catch(function (err) { oState.loading = false; oState.err = (err && err.message) || "Unable to load onboarding."; renderOb(); });
    };
    const onClick = function (ev) {
      const b = ev.target.closest("[data-obact]");
      if (!b) return;
      const act = b.getAttribute("data-obact");
      if (act === "refresh") { loadOb(); }
      else if (act === "copycmd") {
        const packs = Array.isArray(oState.data && oState.data.config && oState.data.config.recommended_packs) ? oState.data.config.recommended_packs : [];
        const cmd = packs.map(function (pk) { return "adk pack install " + pk + " && adk pack enable " + pk; }).join(" && ");
        if (cmd && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cmd).then(function () { oState.copied = true; renderOb(); setTimeout(function () { oState.copied = false; renderOb(); }, 1800); }).catch(function () {});
        }
      } else if (act === "copystep") {
        const cmd = b.getAttribute("data-cmd") || "";
        if (cmd && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cmd).then(function () { b.textContent = "Copied ✓"; setTimeout(function () { b.textContent = "Copy"; }, 1400); }).catch(function () {});
        }
      } else if (act === "toggle") {
        const sid = b.getAttribute("data-sid") || "";
        if (!sid) return;
        oState.toggling = sid;
        renderOb();
        fetch("/api/projects/" + encodeURIComponent(slug) + "/onboarding/steps/" + encodeURIComponent(sid) + "/toggle", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: "{}",
        })
          .then(function (r) { return r.json().catch(function () { return {}; }); })
          .then(function (j) { oState.toggling = ""; if (j && j.steps) oState.data = j; renderOb(); })
          .catch(function () { oState.toggling = ""; renderOb(); });
      }
    };
    body.addEventListener("click", onClick);
    st.cleanupFn = function () { oState.destroyed = true; body.removeEventListener("click", onClick); };
    loadOb();
  }

  function mountDocsTab(body, slug, wsName, tabRef) {
    const TEXT_EXT_RE = /\.(md|markdown|txt|json|ya?ml|csv|toml|rst|sql|js|mjs|ts|tsx|jsx|py|sh|css|html?|xml|log)$/i;
    const isHomeDocs = Boolean(
      (tabRef && tabRef.isHome) ||
      ((st.ctx && Array.isArray(st.ctx.projects)) && st.ctx.projects.some(function (x) { return x && String(x.slug || x.n || "").toLowerCase() === slug && isHomeProjectMeta(x); }))
    );
    const docsNoun = isHomeDocs ? "Page" : "Doc";
    const docsPlural = isHomeDocs ? "Pages" : "Docs";
    const slugTag = (isHomeDocs ? "h/" : "w/") + slug;
    const dState = {
      docs: [],
      files: [],
      sources: [],
      catalog: [],
      mirror: null,
      ghHasToken: false,
      revisions: [],
      showHistory: false,
      editBaseVersion: 1,
      conflict: null,
      activeSlug: "",
      activeDoc: null,
      q: "",
      loading: true,
      creating: false,
      createTitle: "",
      createBody: "",
      editing: false,
      editSlug: "",
      editTitle: "",
      editBody: "",
      err: "",
      showSources: Boolean(tabRef && tabRef.openSources),
      syncingGh: false,
      mirroringGh: false,
      uploading: false,
      dragging: false,
      statusMsg: "",
      statusErr: false,
      destroyed: false,
    };
    let docsPollTimer = null;
    const fmtSize = function (b) {
      const n = Number(b || 0);
      if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
      if (n >= 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
      return n + " B";
    };
    const renderDocs = function () {
      if (dState.destroyed || !body.isConnected) return;
      const signedIn = Boolean(st.ctx && st.ctx.signedIn);
      const ql = dState.q.trim().toLowerCase();
      const filteredDocs = ql
        ? dState.docs.filter(function (d) { return ((d.title || "") + " " + (d.slug || "") + " " + (d.excerpt || "")).toLowerCase().includes(ql); })
        : dState.docs;
      const filteredFiles = ql
        ? dState.files.filter(function (f) { return ((f.filename || "") + " " + (f.content_type || "") + " " + (f.uploaded_by || "")).toLowerCase().includes(ql); })
        : dState.files;
      const wsLabel = wsName && wsName.toLowerCase() !== slug.toLowerCase() ? (wsName + " · " + slugTag) : slugTag;
      let h = '<div class="wb-pane-shell">' +
        '<div class="wb-pane-bar">' +
          '<span class="wb-pane-title">' + docsPlural + ' · ' + esc(wsLabel) + '</span>' +
          '<div class="wb-pane-acts">' +
            (dState.activeDoc ? '<button type="button" class="wb-term-btn" data-dact="back">← All ' + docsPlural + '</button>' : '') +
            (dState.activeDoc && !dState.editing ? '<button type="button" class="wb-term-btn' + (dState.showHistory ? ' pri' : '') + '" data-dact="history">⏱ History (' + (dState.revisions ? dState.revisions.length : 0) + ')</button>' : '') +
            (dState.activeDoc && signedIn && !dState.editing ? '<button type="button" class="wb-term-btn" data-dact="edit">✎ Edit</button>' : '') +
            (dState.activeDoc && signedIn && !dState.editing ? '<button type="button" class="wb-term-btn" data-dact="delete" title="Delete ' + docsNoun.toLowerCase() + '">Delete</button>' : '') +
            (signedIn && !isHomeDocs ? '<button type="button" class="wb-term-btn' + (dState.showSources ? ' pri' : '') + '" data-dact="sources">⇄ Data Sources' + (dState.sources.length ? (' (' + dState.sources.length + ')') : '') + '</button>' : '') +
            (signedIn ? '<button type="button" class="wb-term-btn" data-dact="upload"' + (dState.uploading ? ' disabled' : '') + '>' + (dState.uploading ? 'Uploading…' : '↑ Upload') + '</button>' : '') +
            (signedIn ? '<button type="button" class="wb-term-btn pri" data-dact="new">' + (dState.creating ? 'Cancel' : ('+ New ' + docsNoun)) + '</button>' : '') +
            '<button type="button" class="wb-term-btn" data-dact="refresh" title="Refresh ' + docsPlural + '">↻</button>' +
          '</div>' +
        '</div>' +
        '<input type="file" id="oawWbDocUploadInput" multiple style="display:none" aria-hidden="true">' +
        '<div class="wb-pane-scroll"' + (dState.dragging ? ' style="outline:2px dashed var(--accent);outline-offset:-6px"' : '') + '>';

      if (dState.statusMsg) {
        h += '<div class="' + (dState.statusErr ? 'wb-term-err' : 'wb-term-muted') + '" style="margin-bottom:10px;padding:7px 10px;border-radius:8px;border:1px solid var(--line)">' + esc(dState.statusMsg) + '</div>';
      }

      if (dState.showSources && signedIn) {
        const installedIds = {};
        dState.sources.forEach(function (s) { installedIds[String(s.plugin_id || "").toLowerCase()] = true; });
        const mCfg = dState.mirror || {};
        h += '<div style="margin-bottom:14px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--surface-2,var(--side))">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap">' +
            '<b style="font-size:13px">Import &amp; Connect Data Sources · w/' + esc(slug) + '</b>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button type="button" class="wb-term-btn" data-dact="upload">↑ Import .md / .docx / .xlsx / .pdf</button>' +
            '</div>' +
          '</div>' +
          '<div style="margin-bottom:12px;padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--bg)">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap">' +
              '<b style="font-size:12px">GitHub Repo Sync &amp; Auto-Mirror Backup</b>' +
              '<span class="wb-cnt">' + (dState.ghHasToken ? 'GitHub Token Linked ✓' : 'Read-Only (Public Repo)') + '</span>' +
            '</div>' +
            '<form class="wb-doc-form" data-dform="savemirror" style="gap:6px">' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                '<input type="text" name="gh_repo" value="' + esc(mCfg.repo || "") + '" placeholder="owner/repo (e.g. Aitherium/AitherOS)" required style="flex:2;min-width:160px">' +
                '<input type="text" name="gh_branch" value="' + esc(mCfg.branch || "main") + '" placeholder="main" style="flex:1;min-width:80px">' +
                '<input type="text" name="gh_dir" value="' + esc(mCfg.docs_dir !== undefined ? mCfg.docs_dir : "docs") + '" placeholder="docs" style="flex:1;min-width:80px">' +
              '</div>' +
              '<label style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--muted);cursor:pointer">' +
                '<input type="checkbox" name="gh_auto"' + (mCfg.auto_mirror !== false ? ' checked' : '') + '>' +
                '<span>Automatically mirror &amp; back up workspace docs to this GitHub repo on every save</span>' +
              '</label>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                '<button type="submit" class="wb-term-btn pri">Save Repo Mirror</button>' +
                '<button type="button" class="wb-term-btn" data-dact="syncgh"' + (dState.syncingGh ? ' disabled' : '') + '>' + (dState.syncingGh ? 'Importing…' : '↓ Import Repo &amp; Docs') + '</button>' +
                '<button type="button" class="wb-term-btn" data-dact="mirrorgh"' + (dState.mirroringGh ? ' disabled' : '') + '>' + (dState.mirroringGh ? 'Mirroring…' : '↑ Backup All Docs to GitHub') + '</button>' +
                (!dState.ghHasToken ? '<button type="button" class="wb-term-btn" data-dact="openrepos">Connect GitHub Token →</button>' : '') +
              '</div>' +
            '</form>' +
          '</div>';
        if (dState.sources.length) {
          h += '<div class="wb-doc-sec-hd" style="margin-top:4px">Connected to w/' + esc(slug) + ' (' + dState.sources.length + ')</div>' +
            '<div class="wb-rc-list" style="margin-bottom:10px">' +
              dState.sources.map(function (s) {
                return '<div class="wb-rc-row" style="cursor:default">' +
                  '<div class="wb-rc-main"><b>' + esc(s.display_name || s.plugin_id) + '</b><span class="wb-rc-st">' + esc(s.mcp_endpoint || s.plugin_kind || "connected") + '</span></div>' +
                  '<button type="button" class="wb-term-btn" data-dact="rmsource" data-sid="' + esc(s.id) + '" title="Disconnect data source">Disconnect</button>' +
                '</div>';
              }).join("") +
            '</div>';
        }
        if (dState.catalog.length) {
          h += '<div class="wb-doc-sec-hd">Available OAuth &amp; Workspace Connectors</div>' +
            '<div class="wb-rc-list" style="margin-bottom:10px">' +
              dState.catalog.slice(0, 8).map(function (cn) {
                const cid = String(cn.id || cn.slug || "").toLowerCase();
                const on = Boolean(installedIds[cid]);
                return '<div class="wb-rc-row" style="cursor:default">' +
                  '<div class="wb-rc-main"><b>' + esc(cn.name || cid) + '</b><span class="wb-rc-st">' + esc(cn.summary || cn.description || "OAuth2+PKCE connector") + '</span></div>' +
                  '<button type="button" class="wb-term-btn' + (on ? '' : ' pri') + '" data-dact="addconn" data-cid="' + esc(cid) + '" data-cname="' + esc(cn.name || cid) + '" data-ckind="' + esc(cn.kind || "oauth_connector") + '" data-curl="' + esc(cn.connect_url || "") + '"' + (on ? ' disabled' : '') + '>' + (on ? 'Connected' : '+ Connect') + '</button>' +
                '</div>';
              }).join("") +
            '</div>';
        }
        h += '<div class="wb-doc-sec-hd">Connect Custom HTTPS MCP Data Source</div>' +
          '<form class="wb-doc-form" data-dform="mcp" style="gap:6px">' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<input type="text" name="m_name" placeholder="Source name (e.g. Company Wiki MCP)" required maxlength="80" style="flex:1;min-width:140px">' +
              '<input type="url" name="m_url" placeholder="https://mcp.example.com/mcp" required style="flex:2;min-width:180px">' +
              '<button type="submit" class="wb-term-btn pri">Connect MCP</button>' +
            '</div>' +
          '</form>' +
        '</div>';
      }

      if (dState.err) h += '<div class="wb-term-err">' + esc(dState.err) + '</div>';

      if (dState.creating) {
        h += '<form class="wb-doc-form" data-dform="create">' +
          '<input type="text" name="d_title" value="' + esc(dState.createTitle || "") + '" placeholder="' + docsNoun + ' title in ' + esc(slugTag) + '…" required maxlength="140">' +
          '<textarea name="d_body" rows="10" placeholder="Write Markdown…">' + esc(dState.createBody || "") + '</textarea>' +
          '<div class="row" style="justify-content:flex-end;gap:6px">' +
            '<button type="button" class="wb-term-btn" data-dact="new">Cancel</button>' +
            '<button type="submit" class="wb-term-btn pri">Save ' + docsNoun + '</button>' +
          '</div>' +
        '</form>';
      } else if (dState.activeDoc && dState.editing) {
        const edoc = dState.activeDoc;
        const curEditTitle = dState.editTitle !== undefined ? dState.editTitle : (edoc.title || edoc.slug || "");
        const curEditBody = dState.editBody !== undefined ? dState.editBody : (edoc.content_md || "");
        if (dState.conflict) {
          h += '<div class="wb-term-err" style="margin-bottom:10px;padding:10px 12px;border-radius:8px;border:1px solid var(--line)">' +
            '<b>Version conflict:</b> ' + esc(dState.conflict.message || "Another member saved a newer version while you were editing.") +
            ' Your typed text is preserved below.' +
            '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">' +
              '<button type="button" class="wb-term-btn" data-dact="reloadconflict">Reload Latest (v' + Number(dState.conflict.server_version || 1) + ')</button>' +
              '<button type="button" class="wb-term-btn pri" data-dact="forcesave">Save My Version Anyway</button>' +
            '</div>' +
          '</div>';
        }
        h += '<form class="wb-doc-form" data-dform="edit">' +
          '<input type="hidden" name="d_slug" value="' + esc(edoc.slug || dState.activeSlug) + '">' +
          '<input type="text" name="d_title" value="' + esc(curEditTitle) + '" placeholder="Doc title…" required maxlength="140">' +
          '<textarea name="d_body" rows="12" placeholder="Write Markdown…">' + esc(curEditBody) + '</textarea>' +
          '<div class="row" style="justify-content:flex-end;gap:6px">' +
            '<button type="button" class="wb-term-btn" data-dact="canceledit">Cancel</button>' +
            '<button type="submit" class="wb-term-btn pri">Save Changes</button>' +
          '</div>' +
        '</form>';
      } else if (dState.editing) {
        h += '<form class="wb-doc-form" data-dform="edit">' +
          '<input type="text" name="d_title" value="' + esc(dState.editTitle) + '" placeholder="Page title…" required maxlength="160">' +
          '<textarea name="d_body" rows="10" placeholder="Write Markdown…">' + esc(dState.editBody) + '</textarea>' +
          '<div class="row" style="justify-content:flex-end;gap:6px">' +
            '<button type="button" class="wb-term-btn" data-dact="canceledit">Cancel</button>' +
            '<button type="submit" class="wb-term-btn pri">Save Changes</button>' +
          '</div>' +
        '</form>';
      } else if (dState.activeDoc) {
        const doc = dState.activeDoc;
        const bodyHtml = (global.OpenAWMarkdown && typeof global.OpenAWMarkdown.render === "function")
          ? global.OpenAWMarkdown.render(doc.content_md || "_Empty doc._")
          : ('<pre style="white-space:pre-wrap;font:12.5px/1.6 var(--font)">' + esc(doc.content_md || "") + '</pre>');
        h += '<article class="wb-doc-read">' +
          '<h3>' + esc(doc.title || doc.slug) + '</h3>' +
          '<div class="wb-doc-meta">v' + Number(doc.version || 1) + ' · w/' + esc(slug) + (doc.updated_by ? (' · @' + esc(doc.updated_by)) : '') + '</div>' +
          (dState.showHistory
            ? ('<div style="margin:10px 0 14px;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface-2,var(--side))">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b style="font-size:12.5px">Revision History</b><span class="wb-term-muted">Every save keeps an immutable snapshot</span></div>' +
                ((dState.revisions && dState.revisions.length)
                  ? dState.revisions.map(function (rv) {
                      return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-top:1px solid var(--line);font-size:12px">' +
                        '<span><b>v' + Number(rv.version || 1) + '</b> · @' + esc(rv.edited_by || "member") + (rv.summary ? (' · ' + esc(rv.summary)) : '') + '</span>' +
                        (signedIn && Number(rv.version) !== Number(doc.version)
                          ? '<button type="button" class="wb-term-btn" data-dact="restorerev" data-rev="' + esc(rv.id) + '">Restore</button>'
                          : '<span class="wb-term-muted">' + (Number(rv.version) === Number(doc.version) ? 'Current' : '') + '</span>') +
                      '</div>';
                    }).join("")
                  : '<div class="wb-term-muted">No earlier revisions yet.</div>') +
              '</div>')
            : '') +
          '<div class="md-body">' + bodyHtml + '</div>' +
        '</article>';
      } else {
        h += '<div class="wb-doc-search-row"><input type="search" class="dc-search" name="wb_doc_q" value="' + esc(dState.q) + '" placeholder="Search docs &amp; files in w/' + esc(slug) + '…"></div>';
        if (signedIn) {
          h += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;margin-bottom:12px;border:1px dashed var(--line);border-radius:8px;font-size:12px;color:var(--muted);flex-wrap:wrap">' +
            '<span>Drop <b>.md</b>, <b>.docx</b>, <b>.xlsx</b>, <b>.txt</b>, <b>.pdf</b>, or connect GitHub / Google Drive / MCP data sources for w/' + esc(slug) + '.</span>' +
            '<div style="display:flex;gap:6px;flex:none">' +
              '<button type="button" class="wb-term-btn" data-dact="sources">⇄ Connect Sources</button>' +
              '<button type="button" class="wb-term-btn" data-dact="upload"' + (dState.uploading ? ' disabled' : '') + '>' + (dState.uploading ? 'Uploading…' : '↑ Upload Files') + '</button>' +
            '</div>' +
          '</div>';
        }
        if (dState.loading) {
          h += '<div class="wb-term-muted" style="padding:12px 4px">Loading docs &amp; files in w/' + esc(slug) + '…</div>';
        } else {
          if (filteredDocs.length) {
            h += '<div class="wb-doc-sec-hd">Workspace Docs (' + filteredDocs.length + ')</div>' +
              '<div class="wb-rc-list" style="margin-bottom:14px">' +
                filteredDocs.map(function (d) {
                  return '<div class="wb-rc-row" style="cursor:default;display:flex;align-items:center;gap:8px">' +
                    '<button type="button" style="flex:1;min-width:0;display:flex;align-items:center;justify-content:space-between;gap:8px;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer;padding:0" data-dact="open" data-dslug="' + esc(d.slug) + '">' +
                      '<div class="wb-rc-main"><b>' + esc(d.title || d.slug) + '</b><span class="wb-rc-st">' + esc(d.excerpt || ("w/" + slug + "/docs/" + d.slug)) + '</span></div>' +
                      '<span class="wb-rc-meta">v' + Number(d.version || 1) + '</span>' +
                    '</button>' +
                    (signedIn
                      ? '<div style="display:flex;gap:4px;flex:none">' +
                          '<button type="button" class="wb-term-btn" data-dact="editrow" data-dslug="' + esc(d.slug) + '" title="Edit doc">✎</button>' +
                          '<button type="button" class="wb-term-btn" data-dact="delrow" data-dslug="' + esc(d.slug) + '" data-dtitle="' + esc(d.title || d.slug) + '" title="Delete doc">×</button>' +
                        '</div>'
                      : '') +
                  '</div>';
                }).join("") +
              '</div>';
          }
          if (filteredFiles.length) {
            h += '<div class="wb-doc-sec-hd">Uploaded Workspace Files (' + filteredFiles.length + ')</div>' +
              '<div class="wb-rc-list" style="margin-bottom:14px">' +
                filteredFiles.map(function (f) {
                  const dlUrl = f.download_url || f.url || ("/api/workspaces/" + encodeURIComponent(slug) + "/files/" + encodeURIComponent(f.id));
                  return '<div class="wb-rc-row" style="cursor:default">' +
                    '<div class="wb-rc-main">' +
                      '<a href="' + esc(dlUrl) + '" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none;font-weight:600">' + esc(f.filename || f.name || f.id) + '</a>' +
                      '<span class="wb-rc-st">' + esc(fmtSize(f.byte_size)) + (f.uploaded_by ? (' · @' + esc(f.uploaded_by)) : '') + (f.content_type ? (' · ' + esc(f.content_type)) : '') + '</span>' +
                    '</div>' +
                    '<div style="display:flex;align-items:center;gap:6px;flex:none">' +
                      '<a class="wb-term-btn" href="' + esc(dlUrl) + '" target="_blank" rel="noopener noreferrer" style="text-decoration:none">Open ↗</a>' +
                      (signedIn ? '<button type="button" class="wb-term-btn" data-dact="delfile" data-fid="' + esc(f.id) + '" title="Delete file">×</button>' : '') +
                    '</div>' +
                  '</div>';
                }).join("") +
              '</div>';
          }
          if (!filteredDocs.length && !filteredFiles.length) {
            h += '<div class="wb-term-muted" style="padding:20px 8px;text-align:center">' +
              (ql
                ? ('No docs or files matching "' + esc(dState.q) + '" in w/' + esc(slug) + '.')
                : ('No docs or uploaded files in <b>w/' + esc(slug) + '</b> yet.' + (signedIn ? ' Click <b>+ New Doc</b> or <b>↑ Upload</b> to add workspace documentation.' : ' Sign in to create or upload workspace docs.'))) +
            '</div>';
          }
        }
      }
      h += '</div></div>';
      body.innerHTML = h;
    };

    const loadList = function () {
      dState.loading = true;
      dState.err = "";
      renderDocs();
      const signedIn = Boolean(st.ctx && st.ctx.signedIn);
      Promise.all([
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", { credentials: "same-origin", headers: { accept: "application/json" } })
          .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        signedIn
          ? fetch("/api/workspaces/" + encodeURIComponent(slug) + "/files", { credentials: "same-origin", headers: { accept: "application/json" } })
            .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          : Promise.resolve(null),
        signedIn
          ? fetch("/api/projects/" + encodeURIComponent(slug) + "/plugins", { credentials: "same-origin", headers: { accept: "application/json" } })
            .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
          : Promise.resolve(null),
        fetch("/api/connectors", { credentials: "same-origin", headers: { accept: "application/json" } })
          .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/github-mirror", { credentials: "same-origin", headers: { accept: "application/json" } })
          .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      ]).then(function (res) {
        dState.loading = false;
        dState.docs = (res[0] && Array.isArray(res[0].docs)) ? res[0].docs : [];
        dState.files = (res[1] && Array.isArray(res[1].files)) ? res[1].files : [];
        dState.sources = (res[2] && Array.isArray(res[2].plugins)) ? res[2].plugins : [];
        dState.catalog = (res[3] && Array.isArray(res[3].connectors)) ? res[3].connectors : [];
        if (res[4]) {
          dState.mirror = res[4].mirror || (res[4].default_repo ? { repo: res[4].default_repo, branch: "main", docs_dir: "docs", auto_mirror: true } : null);
          dState.ghHasToken = Boolean(res[4].has_github_token);
        }
        renderDocs();
      }).catch(function () { dState.loading = false; renderDocs(); });
    };

    const openPage = function (dslug, startEdit) {
      dState.activeSlug = dslug;
      dState.editing = false;
      dState.showHistory = false;
      dState.conflict = null;
      dState.err = "";
      fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/" + encodeURIComponent(dslug), { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          dState.activeDoc = (j && (j.doc || j)) || null;
          dState.revisions = (j && Array.isArray(j.revisions)) ? j.revisions : [];
          if (dState.activeDoc) dState.editBaseVersion = Number(dState.activeDoc.version || 1);
          if (startEdit && dState.activeDoc) {
            dState.creating = false;
            dState.editing = true;
            dState.editSlug = dState.activeDoc.slug || dslug;
            dState.editTitle = dState.activeDoc.title || "";
            dState.editBody = dState.activeDoc.content_md || "";
          }
          renderDocs();
        })
        .catch(function () {});
    };

    const deletePage = function (dslug, dtitle) {
      if (!dslug) return;
      if (typeof global.confirm === "function" && !global.confirm('Delete page "' + (dtitle || dslug) + '"? This cannot be undone.')) return;
      dState.err = "";
      fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/" + encodeURIComponent(dslug), {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
      })
        .then(function (r) {
          if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error((j && j.error && j.error.message) || ("Delete failed (HTTP " + r.status + ")")); });
          dState.activeDoc = null;
          dState.activeSlug = "";
          dState.editing = false;
          loadList();
        })
        .catch(function (err) { dState.err = (err && err.message) || "Unable to delete page."; renderDocs(); });
    };

    const uploadFiles = function (fileList) {
      const picked = Array.prototype.slice.call(fileList || [], 0, 8);
      if (!picked.length) return;
      dState.uploading = true;
      dState.statusMsg = "Uploading " + picked.length + (picked.length === 1 ? " item" : " items") + " to w/" + slug + "…";
      dState.statusErr = false;
      renderDocs();
      let okDocs = 0;
      let okFiles = 0;
      const errs = [];
      Promise.all(picked.map(function (file) {
        const name = String(file.name || "document");
        const isTextDoc = (TEXT_EXT_RE.test(name) || String(file.type || "").startsWith("text/")) && file.size <= 256 * 1024;
        if (isTextDoc && typeof file.text === "function") {
          return file.text().then(function (txt) {
            const title = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 140) || name.slice(0, 140);
            const isMd = /\.(md|markdown|txt)$/i.test(name);
            const ext = (name.split(".").pop() || "").toLowerCase();
            const contentMd = isMd ? txt : ("```" + ext + "\n" + txt + "\n```");
            return fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
              body: JSON.stringify({ title: title, content_md: contentMd }),
            }).then(function (r) {
              if (!r.ok) return r.json().catch(function () { return null; }).then(function (j) { errs.push(name + ": " + ((j && j.error && j.error.message) || ("HTTP " + r.status))); });
              okDocs++;
            });
          }).catch(function (err) { errs.push(name + ": " + String((err && err.message) || err)); });
        }
        if (file.size > 10 * 1024 * 1024) {
          errs.push(name + ": exceeds 10 MB limit");
          return Promise.resolve();
        }
        if (/\.docx$/i.test(name)) {
          const dfd = new FormData();
          dfd.append("file", file, name);
          dfd.append("project", slug);
          return fetch("/api/one/docs/import/docx?project=" + encodeURIComponent(slug), {
            method: "POST",
            credentials: "same-origin",
            headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
            body: dfd,
          }).then(function (r) {
            if (!r.ok) return r.json().catch(function () { return null; }).then(function (j) { errs.push(name + ": " + ((j && j.error && j.error.message) || ("HTTP " + r.status))); });
            okDocs++;
          }).catch(function (err) { errs.push(name + ": " + String((err && err.message) || err)); });
        }
        if (/\.xlsx$/i.test(name)) {
          const xfd = new FormData();
          xfd.append("file", file, name);
          xfd.append("project", slug);
          return fetch("/api/one/sheets/import/xlsx?project=" + encodeURIComponent(slug), {
            method: "POST",
            credentials: "same-origin",
            headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
            body: xfd,
          }).then(function (r) {
            if (!r.ok) return r.json().catch(function () { return null; }).then(function (j) { errs.push(name + ": " + ((j && j.error && j.error.message) || ("HTTP " + r.status))); });
            okFiles++;
          }).catch(function (err) { errs.push(name + ": " + String((err && err.message) || err)); });
        }
        const fd = new FormData();
        fd.append("file", file, name);
        return fetch("/api/workspaces/" + encodeURIComponent(slug) + "/files", {
          method: "POST",
          credentials: "same-origin",
          headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: fd,
        }).then(function (r) {
          if (!r.ok) return r.json().catch(function () { return null; }).then(function (j) { errs.push(name + ": " + ((j && j.error && j.error.message) || ("HTTP " + r.status))); });
          okFiles++;
        }).catch(function (err) { errs.push(name + ": " + String((err && err.message) || err)); });
      })).then(function () {
        dState.uploading = false;
        const parts = [];
        if (okDocs) parts.push(okDocs + (okDocs === 1 ? " doc" : " docs"));
        if (okFiles) parts.push(okFiles + (okFiles === 1 ? " file" : " files"));
        if (errs.length) {
          dState.statusErr = true;
          dState.statusMsg = (parts.length ? ("Uploaded " + parts.join(" & ") + "; errors: ") : "Upload failed: ") + errs.join("; ");
        } else if (parts.length) {
          dState.statusErr = false;
          dState.statusMsg = "Uploaded " + parts.join(" & ") + " to w/" + slug + ".";
        } else {
          dState.statusMsg = "";
        }
        loadList();
      });
    };

    const onClick = function (ev) {
      const b = ev.target.closest("[data-dact]");
      if (!b) return;
      const act = b.getAttribute("data-dact");
      if (act === "refresh") { dState.statusMsg = ""; dState.err = ""; loadList(); }
      else if (act === "back") { dState.activeDoc = null; dState.activeSlug = ""; dState.editing = false; dState.err = ""; renderDocs(); }
      else if (act === "new") { dState.creating = !dState.creating; dState.activeDoc = null; dState.editing = false; dState.statusMsg = ""; dState.err = ""; renderDocs(); }
      else if (act === "edit" && dState.activeDoc) {
        dState.creating = false;
        dState.editing = true;
        dState.showHistory = false;
        dState.conflict = null;
        dState.editSlug = dState.activeDoc.slug || dState.activeSlug;
        dState.editTitle = dState.activeDoc.title || "";
        dState.editBody = dState.activeDoc.content_md || "";
        dState.editBaseVersion = Number(dState.activeDoc.version || 1);
        dState.err = "";
        renderDocs();
      }
      else if (act === "history" && dState.activeDoc) {
        dState.showHistory = !dState.showHistory;
        renderDocs();
      }
      else if (act === "restorerev" && dState.activeDoc) {
        const revId = b.getAttribute("data-rev") || "";
        const dslug = dState.activeDoc.slug || dState.activeSlug;
        if (!revId || !dslug) return;
        dState.err = "";
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/" + encodeURIComponent(dslug) + "/restore", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ revision_id: revId }),
        })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); })
          .then(function (res) {
            if (!res.ok) {
              dState.err = (res.data && res.data.error && res.data.error.message) || ("Restore failed (HTTP " + res.status + ")");
              renderDocs();
              return;
            }
            if (res.data && res.data.doc) {
              dState.activeDoc = res.data.doc;
              dState.editBaseVersion = Number(res.data.doc.version || 1);
            }
            if (res.data && Array.isArray(res.data.revisions)) dState.revisions = res.data.revisions;
            dState.statusErr = false;
            dState.statusMsg = "Restored revision cleanly (now v" + Number((dState.activeDoc && dState.activeDoc.version) || 1) + ").";
            renderDocs();
          })
          .catch(function (err) { dState.err = (err && err.message) || "Restore failed."; renderDocs(); });
      }
      else if (act === "reloadconflict" && dState.activeDoc) {
        const dslug = dState.activeDoc.slug || dState.activeSlug;
        dState.conflict = null;
        if (dslug) openPage(dslug, true);
      }
      else if (act === "forcesave" && dState.activeDoc) {
        const dslug = dState.editSlug || dState.activeDoc.slug || dState.activeSlug;
        const fmEl = body.querySelector('form[data-dform="edit"]');
        const titleNow = fmEl ? ((fmEl.querySelector('input[name="d_title"]') || {}).value || dState.editTitle || "") : (dState.editTitle || "");
        const bodyNow = fmEl ? ((fmEl.querySelector('textarea[name="d_body"]') || {}).value || dState.editBody || "") : (dState.editBody || "");
        dState.editTitle = titleNow;
        dState.editBody = bodyNow;
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/" + encodeURIComponent(dslug), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ title: titleNow.trim(), content_md: bodyNow, force: true }),
        })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); })
          .then(function (res) {
            if (!res.ok) {
              dState.err = (res.data && res.data.error && res.data.error.message) || ("Save failed (HTTP " + res.status + ")");
              renderDocs();
              return;
            }
            dState.editing = false;
            dState.conflict = null;
            if (res.data && res.data.doc) {
              dState.activeDoc = res.data.doc;
              dState.editBaseVersion = Number(res.data.doc.version || 1);
            }
            if (res.data && Array.isArray(res.data.revisions)) dState.revisions = res.data.revisions;
            loadList();
          })
          .catch(function (err) { dState.err = (err && err.message) || "Unable to save doc."; renderDocs(); });
      }
      else if (act === "canceledit") { dState.editing = false; dState.conflict = null; dState.err = ""; renderDocs(); }
      else if (act === "open") { const ds = b.getAttribute("data-dslug"); if (ds) openPage(ds, false); }
      else if (act === "editrow") { const ds = b.getAttribute("data-dslug"); if (ds) openPage(ds, true); }
      else if (act === "delete" && dState.activeDoc) { deletePage(dState.activeDoc.slug || dState.activeSlug, dState.activeDoc.title); }
      else if (act === "delrow") { deletePage(b.getAttribute("data-dslug"), b.getAttribute("data-dtitle")); }
      else if (act === "sources") { dState.showSources = !dState.showSources; dState.statusMsg = ""; renderDocs(); }
      else if (act === "syncgh") {
        dState.syncingGh = true;
        dState.statusMsg = "Syncing GitHub repo docs into w/" + slug + "…";
        dState.statusErr = false;
        renderDocs();
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/sync-github", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: "{}",
        })
          .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); })
          .then(function (res) {
            dState.syncingGh = false;
            if (!res.ok) {
              dState.statusErr = true;
              dState.statusMsg = (res.data && res.data.error && res.data.error.message) || ("GitHub sync failed (HTTP " + res.status + ") — link a repo in Remote Control → Repos first.");
              renderDocs();
            } else {
              dState.statusErr = false;
              dState.statusMsg = "Synced " + Number((res.data && res.data.docs_synced) || 0) + " GitHub doc(s) into w/" + slug + ".";
              loadList();
            }
          })
          .catch(function (err) { dState.syncingGh = false; dState.statusErr = true; dState.statusMsg = String((err && err.message) || err); renderDocs(); });
      } else if (act === "mirrorgh") {
        dState.mirroringGh = true;
        dState.statusMsg = "Mirroring all w/" + slug + " docs to GitHub…";
        dState.statusErr = false;
        renderDocs();
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/mirror-github", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: "{}",
        })
          .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); })
          .then(function (res) {
            dState.mirroringGh = false;
            if (!res.ok) {
              dState.statusErr = true;
              dState.statusMsg = (res.data && res.data.error && res.data.error.message) || ("Mirror failed (HTTP " + res.status + ")");
            } else {
              const mc = Number((res.data && res.data.mirrored_count) || 0);
              const fc = Number((res.data && res.data.failed_count) || 0);
              dState.statusErr = fc > 0 && mc === 0;
              dState.statusMsg = mc > 0
                ? ("Mirrored " + mc + " doc(s) to " + ((res.data && res.data.repo) || "GitHub") + (fc ? (" (" + fc + " failed)") : ".") )
                : (fc > 0 && !dState.ghHasToken
                  ? "Connect a GitHub App or PAT in Remote Control → Repos to enable GitHub writes."
                  : ("Mirror completed with " + fc + " failure(s)."));
            }
            renderDocs();
          })
          .catch(function (err) { dState.mirroringGh = false; dState.statusErr = true; dState.statusMsg = String((err && err.message) || err); renderDocs(); });
      } else if (act === "openrepos") {
        addTab({ kind: "nodes", title: "Remote Control", initialTab: "repos" });
      } else if (act === "addconn") {
        const cid = b.getAttribute("data-cid") || "";
        const cname = b.getAttribute("data-cname") || cid;
        const ckind = b.getAttribute("data-ckind") || "oauth_connector";
        const curl = b.getAttribute("data-curl") || "";
        if (!cid) return;
        fetch("/api/projects/" + encodeURIComponent(slug) + "/plugins", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ plugin_id: cid, plugin_kind: ckind, display_name: cname }),
        })
          .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); })
          .then(function (res) {
            if (!res.ok) {
              dState.statusErr = true;
              dState.statusMsg = (res.data && res.data.error && res.data.error.message) || ("Failed to connect " + cname);
              renderDocs();
            } else {
              dState.statusErr = false;
              dState.statusMsg = "Connected " + cname + " to w/" + slug + "." + (curl ? " Complete OAuth authorization if prompted." : "");
              if (curl && /^https?:\/\//.test(curl)) window.open(curl, "_blank", "noopener,noreferrer");
              loadList();
            }
          })
          .catch(function () {});
      } else if (act === "rmsource") {
        const sid = b.getAttribute("data-sid") || "";
        if (!sid) return;
        fetch("/api/projects/" + encodeURIComponent(slug) + "/plugins/" + encodeURIComponent(sid), {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
        }).then(function () { dState.statusErr = false; dState.statusMsg = "Disconnected data source from w/" + slug + "."; loadList(); }).catch(function () {});
      } else if (act === "upload") {
        const inp = body.querySelector("#oawWbDocUploadInput");
        if (inp) { inp.value = ""; inp.click(); }
      } else if (act === "delfile") {
        const fid = b.getAttribute("data-fid");
        if (!fid) return;
        fetch("/api/workspaces/" + encodeURIComponent(slug) + "/files/" + encodeURIComponent(fid), {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
        }).then(function () { loadList(); }).catch(function () {});
      }
    };
    const onChange = function (ev) {
      if (ev.target && ev.target.id === "oawWbDocUploadInput" && ev.target.files && ev.target.files.length) {
        uploadFiles(ev.target.files);
      }
    };
    const onDragOver = function (ev) {
      if (!st.ctx || !st.ctx.signedIn) return;
      ev.preventDefault();
      if (!dState.dragging) { dState.dragging = true; renderDocs(); }
    };
    const onDragLeave = function (ev) {
      if (dState.dragging && !body.contains(ev.relatedTarget)) { dState.dragging = false; renderDocs(); }
    };
    const onDrop = function (ev) {
      if (!st.ctx || !st.ctx.signedIn) return;
      ev.preventDefault();
      dState.dragging = false;
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
        uploadFiles(ev.dataTransfer.files);
      } else {
        renderDocs();
      }
    };
    const onInput = function (ev) {
      if (ev.target && ev.target.name === "wb_doc_q") {
        dState.q = ev.target.value;
        const pos = ev.target.selectionStart;
        renderDocs();
        const inp = body.querySelector('input[name="wb_doc_q"]');
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) {} }
      }
    };
    const onSubmit = function (ev) {
      const fm = ev.target.closest("[data-dform]");
      if (!fm) return;
      ev.preventDefault();
      const kind = fm.getAttribute("data-dform");
      if (kind === "savemirror") {
        const ghRepo = ((fm.querySelector('input[name="gh_repo"]') || {}).value || "").trim();
        const ghBranch = ((fm.querySelector('input[name="gh_branch"]') || {}).value || "main").trim();
        const ghDir = ((fm.querySelector('input[name="gh_dir"]') || {}).value || "docs").trim();
        const ghAuto = Boolean((fm.querySelector('input[name="gh_auto"]') || {}).checked);
        if (!ghRepo) return;
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/github-mirror", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ repo: ghRepo, branch: ghBranch, docs_dir: ghDir, auto_mirror: ghAuto }),
        })
          .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); })
          .then(function (res) {
            if (!res.ok) {
              dState.statusErr = true;
              dState.statusMsg = (res.data && res.data.error && res.data.error.message) || ("Could not save mirror config (HTTP " + res.status + ")");
            } else {
              dState.mirror = (res.data && res.data.mirror) || dState.mirror;
              dState.ghHasToken = Boolean(res.data && res.data.has_github_token);
              dState.statusErr = false;
              dState.statusMsg = "Saved GitHub mirror (" + ghRepo + " · " + ghBranch + "/" + ghDir + ").";
            }
            renderDocs();
          })
          .catch(function (err) { dState.statusErr = true; dState.statusMsg = String((err && err.message) || err); renderDocs(); });
        return;
      }
      if (kind === "mcp") {
        const mName = ((fm.querySelector('input[name="m_name"]') || {}).value || "").trim();
        const mUrl = ((fm.querySelector('input[name="m_url"]') || {}).value || "").trim();
        if (!mName || !mUrl) return;
        const pid = ("mcp-" + mName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).slice(0, 48) || "mcp-source";
        fetch("/api/projects/" + encodeURIComponent(slug) + "/plugins", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ plugin_id: pid, plugin_kind: "mcp_connector", display_name: mName, mcp_endpoint: mUrl }),
        })
          .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); })
          .then(function (res) {
            if (!res.ok) {
              dState.statusErr = true;
              dState.statusMsg = (res.data && res.data.error && res.data.error.message) || ("MCP connect failed (HTTP " + res.status + ")");
              renderDocs();
            } else {
              dState.statusErr = false;
              dState.statusMsg = "Connected MCP data source \"" + mName + "\" to w/" + slug + ".";
              loadList();
            }
          })
          .catch(function (err) { dState.statusErr = true; dState.statusMsg = String((err && err.message) || err); renderDocs(); });
        return;
      }
      const title = (fm.querySelector('input[name="d_title"]') || {}).value || "";
      const content = (fm.querySelector('textarea[name="d_body"]') || {}).value || "";
      if (!title.trim()) return;
      dState.err = "";
      if (kind === "edit") {
        const dslug = (fm.querySelector('input[name="d_slug"]') || {}).value || dState.editSlug || dState.activeSlug;
        // Preserve user's typed edits in dState BEFORE request so a 403/409/network error NEVER wipes their text
        dState.editTitle = title;
        dState.editBody = content;
        dState.conflict = null;
        if (dslug) {
          fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/" + encodeURIComponent(dslug), {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
            body: JSON.stringify({ title: title.trim(), content_md: content, expected_version: dState.editBaseVersion }),
          })
            .then(function (r) {
              return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, data: j }; });
            })
            .then(function (res) {
              if (!res.ok) {
                if (res.status === 409 && res.data && res.data.error && res.data.error.code === "version_conflict") {
                  dState.conflict = {
                    message: res.data.error.message,
                    server_version: res.data.server_version,
                    server_updated_by: res.data.server_updated_by,
                  };
                  renderDocs();
                  return;
                }
                throw new Error((res.data && res.data.error && res.data.error.message) || ("Save failed (HTTP " + res.status + ")"));
              }
              dState.editing = false;
              dState.conflict = null;
              if (res.data && res.data.doc) {
                dState.activeDoc = res.data.doc;
                dState.editBaseVersion = Number(res.data.doc.version || 1);
              }
              if (res.data && Array.isArray(res.data.revisions)) dState.revisions = res.data.revisions;
              loadList();
            })
            .catch(function (err) { dState.err = (err && err.message) || "Unable to save doc."; renderDocs(); });
          return;
        }
      }
      const payload = { title: title.trim(), content_md: content };
      dState.createTitle = title;
      dState.createBody = content;
      fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
        body: JSON.stringify(payload),
      })
        .then(function (r) {
          if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error((j && j.error && j.error.message) || ("Create failed (HTTP " + r.status + ")")); });
          return r.json();
        })
        .then(function () { dState.creating = false; dState.createTitle = ""; dState.createBody = ""; dState.editing = false; loadList(); })
        .catch(function (err) { dState.err = (err && err.message) || "Unable to save page."; renderDocs(); });
    };
    const pollDocsList = function () {
      if (dState.destroyed || !body.isConnected || dState.creating || dState.editing || dState.uploading) return;
      if (typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
      fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (dState.destroyed || !body.isConnected || !j || !Array.isArray(j.docs) || dState.creating || dState.editing) return;
          const prevSig = dState.docs.map(function (d) { return d && (d.slug + ":" + d.version + ":" + d.title); }).join("|");
          const nextSig = j.docs.map(function (d) { return d && (d.slug + ":" + d.version + ":" + d.title); }).join("|");
          if (prevSig !== nextSig) {
            dState.docs = j.docs;
            if (!dState.activeDoc) renderDocs();
          }
        })
        .catch(function () {});
    };
    docsPollTimer = setInterval(pollDocsList, 10000);
    body.addEventListener("click", onClick);
    body.addEventListener("change", onChange);
    body.addEventListener("input", onInput);
    body.addEventListener("submit", onSubmit);
    body.addEventListener("dragover", onDragOver);
    body.addEventListener("dragleave", onDragLeave);
    body.addEventListener("drop", onDrop);
    st.cleanupFn = function () {
      dState.destroyed = true;
      if (docsPollTimer) { clearInterval(docsPollTimer); docsPollTimer = null; }
      body.removeEventListener("click", onClick);
      body.removeEventListener("change", onChange);
      body.removeEventListener("input", onInput);
      body.removeEventListener("submit", onSubmit);
      body.removeEventListener("dragover", onDragOver);
      body.removeEventListener("dragleave", onDragLeave);
      body.removeEventListener("drop", onDrop);
    };
    loadList();
    if (tabRef && tabRef.docSlug) {
      openPage(String(tabRef.docSlug), false);
    }
  }

  function mountAutomationsTab(body, tab, slug, wsName) {
    const aState = {
      items: [],
      loading: true,
      creating: Boolean(tab && tab.prefillPrompt),
      runningId: "",
      err: "",
      notice: "",
      destroyed: false,
    };
    const signedIn = Boolean(st.ctx && st.ctx.signedIn);
    const render = function () {
      if (aState.destroyed || !body.isConnected) return;
      let h = '<div class="wb-pane-shell">' +
        '<div class="wb-pane-bar">' +
          '<span class="wb-pane-title">⏱ Automations <span class="wb-ws-slug" style="margin-left:4px">w/' + esc(slug) + '</span></span>' +
          '<div class="wb-pane-acts">' +
            (signedIn ? '<button type="button" class="wb-term-btn pri" data-auact="new">' + (aState.creating ? 'Cancel' : '+ New Automation') + '</button>' : '') +
            '<button type="button" class="wb-term-btn" data-auact="refresh" title="Refresh">↻</button>' +
          '</div>' +
        '</div>' +
        '<div class="wb-pane-scroll">';
      if (aState.notice) h += '<div class="wb-term-muted" style="margin-bottom:10px;padding:8px 10px;border-radius:8px;border:1px solid var(--line)">' + esc(aState.notice) + '</div>';
      if (aState.err) h += '<div class="wb-term-err" style="margin-bottom:10px">' + esc(aState.err) + '</div>';
      if (!signedIn) {
        h += '<div class="wb-empty" style="padding:36px 16px;text-align:center"><h3 style="margin:0 0 8px">Automations</h3><p class="wb-term-muted">Sign in to run scheduled prompts, GitHub docs syncs, and agent routines on your workspaces.</p></div>';
      } else {
        if (aState.creating) {
          h += '<form class="wb-doc-form" data-auform="create" style="margin-bottom:14px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--surface-2,var(--side))">' +
            '<b style="font-size:13px">New Automation · w/' + esc(slug) + '</b>' +
            '<input type="text" name="au_name" placeholder="Routine name (e.g. Morning Workspace Summary)" required maxlength="120">' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<select name="au_kind" aria-label="Action type" style="flex:1;min-width:140px;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
                '<option value="prompt">Prompt / Morning Summary</option>' +
                '<option value="github_sync">GitHub Docs Sync (Pull)</option>' +
                '<option value="github_mirror">GitHub Docs Backup (Mirror)</option>' +
                '<option value="agent_brief">Agent Brief</option>' +
              '</select>' +
              '<select name="au_sched" aria-label="Schedule" style="flex:1;min-width:140px;padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
                '<option value="0 9 * * *">Daily at 9:00 AM</option>' +
                '<option value="0 * * * *">Hourly</option>' +
                '<option value="0 9 * * 1">Weekly (Monday 9:00 AM)</option>' +
                '<option value="*/30 * * * *">Every 30 minutes</option>' +
              '</select>' +
            '</div>' +
            '<textarea name="au_prompt" rows="3" placeholder="Prompt or routine instructions…">' + esc((tab && tab.prefillPrompt) || "") + '</textarea>' +
            '<div style="display:flex;justify-content:flex-end;gap:6px">' +
              '<button type="button" class="wb-term-btn" data-auact="new">Cancel</button>' +
              '<button type="submit" class="wb-term-btn pri">Create Automation</button>' +
            '</div>' +
          '</form>';
        }
        if (aState.loading) {
          h += '<div class="wb-term-muted" style="padding:14px 4px">Loading automations…</div>';
        } else if (!aState.items.length) {
          h += '<div style="padding:40px 14px;max-width:440px">' +
            '<h3 style="margin:0 0 8px;font-size:17px">No automations yet</h3>' +
            '<p class="wb-term-muted" style="margin:0 0 14px;line-height:1.5">Run a prompt, GitHub docs sync, or agent routine on a schedule, like a morning summary of yesterday\'s changes. Runs show up here.</p>' +
            '<button type="button" class="wb-term-btn pri" data-auact="new">+ Create First Automation</button>' +
          '</div>';
        } else {
          h += '<div class="wb-rc-list">' +
            aState.items.map(function (au) {
              const isRun = aState.runningId === au.id;
              const runs = Array.isArray(au.recent_runs) ? au.recent_runs : [];
              return '<div class="wb-rc-row" style="cursor:default;flex-direction:column;align-items:stretch;gap:6px">' +
                '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
                  '<div class="wb-rc-main"><b>' + esc(au.name) + '</b><span class="wb-rc-st">' + esc(au.action_kind) + ' · <code>' + esc(au.schedule) + '</code> · w/' + esc(au.project_slug || slug) + (au.enabled ? '' : ' · paused') + '</span></div>' +
                  '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
                    '<button type="button" class="wb-term-btn pri" data-auact="run" data-id="' + esc(au.id) + '"' + (isRun ? ' disabled' : '') + '>' + (isRun ? 'Running…' : '▶ Run Now') + '</button>' +
                    '<button type="button" class="wb-term-btn" data-auact="toggle" data-id="' + esc(au.id) + '" data-en="' + (au.enabled ? '1' : '0') + '">' + (au.enabled ? 'Pause' : 'Resume') + '</button>' +
                    '<button type="button" class="wb-term-btn" data-auact="del" data-id="' + esc(au.id) + '" title="Delete">×</button>' +
                  '</div>' +
                '</div>' +
                (au.prompt ? '<div class="wb-rc-st" style="white-space:pre-wrap">' + esc(au.prompt.slice(0, 220)) + '</div>' : '') +
                (au.last_summary ? '<div style="font-size:11.5px;color:var(--muted)">Last run (' + esc(String(au.last_run_at || "").slice(0, 16)) + '): ' + esc(au.last_summary) + '</div>' : '') +
                (runs.length
                  ? '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
                      runs.slice(0, 3).map(function (r) {
                        return r.artifact_id
                          ? '<button type="button" class="wb-term-btn" data-auact="openart" data-aid="' + esc(r.artifact_id) + '">📄 Run Artifact (' + esc(String(r.started_at || "").slice(5, 16)) + ')</button>'
                          : '<span class="wb-cnt">' + esc(r.status) + ' · ' + esc(String(r.started_at || "").slice(5, 16)) + '</span>';
                      }).join("") +
                    '</div>'
                  : '') +
              '</div>';
            }).join("") +
          '</div>';
        }
      }
      h += '</div></div>';
      body.innerHTML = h;
    };
    const load = function () {
      if (!signedIn) { aState.loading = false; render(); return; }
      aState.loading = true;
      render();
      fetch("/api/automations", { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          aState.loading = false;
          aState.items = (j && Array.isArray(j.automations)) ? j.automations : [];
          st.wsAutomations = aState.items.slice(0, 8);
          render();
        })
        .catch(function () { aState.loading = false; render(); });
    };
    const onClick = function (ev) {
      const b = ev.target.closest("[data-auact]");
      if (!b) return;
      const act = b.getAttribute("data-auact");
      const id = b.getAttribute("data-id") || "";
      if (act === "refresh") load();
      else if (act === "new") { aState.creating = !aState.creating; aState.err = ""; render(); }
      else if (act === "openart") {
        const aid = b.getAttribute("data-aid") || "";
        if (aid) addTab({ kind: "artifact", title: "Automation Run", slug: slug, artifactId: aid });
      } else if (act === "run" && id) {
        aState.runningId = id;
        aState.err = "";
        aState.notice = "";
        render();
        fetch("/api/automations/" + encodeURIComponent(id) + "/run", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: "{}",
        })
          .then(function (r) { return r.json().catch(function () { return {}; }); })
          .then(function (j) {
            aState.runningId = "";
            aState.notice = (j && j.run && j.run.summary) || "Automation run finished.";
            load();
          })
          .catch(function () { aState.runningId = ""; aState.err = "Could not run automation."; render(); });
      } else if (act === "toggle" && id) {
        const curEn = b.getAttribute("data-en") === "1";
        fetch("/api/automations/" + encodeURIComponent(id), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ enabled: !curEn }),
        }).then(function () { load(); }).catch(function () {});
      } else if (act === "del" && id) {
        fetch("/api/automations/" + encodeURIComponent(id), {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
        }).then(function () { load(); }).catch(function () {});
      }
    };
    const onSubmit = function (ev) {
      const fm = ev.target.closest('[data-auform="create"]');
      if (!fm) return;
      ev.preventDefault();
      const name = ((fm.querySelector('[name="au_name"]') || {}).value || "").trim();
      const actionKind = (fm.querySelector('[name="au_kind"]') || {}).value || "prompt";
      const schedule = (fm.querySelector('[name="au_sched"]') || {}).value || "0 9 * * *";
      const prompt = ((fm.querySelector('[name="au_prompt"]') || {}).value || "").trim();
      if (!name) return;
      aState.err = "";
      fetch("/api/automations", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
        body: JSON.stringify({ name: name, action_kind: actionKind, schedule: schedule, prompt: prompt, project_slug: slug }),
      })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error((j && j.error && j.error.message) || ("HTTP " + r.status)); return j; }); })
        .then(function () { aState.creating = false; aState.notice = 'Created automation "' + name + '".'; load(); })
        .catch(function (err) { aState.err = (err && err.message) || "Could not create automation."; render(); });
    };
    body.addEventListener("click", onClick);
    body.addEventListener("submit", onSubmit);
    st.cleanupFn = function () { aState.destroyed = true; body.removeEventListener("click", onClick); body.removeEventListener("submit", onSubmit); };
    load();
  }

  function mountArtifactTab(body, tab, slug, wsName) {
    const arState = {
      artifacts: [],
      docs: [],
      selectedId: String((tab && tab.artifactId) || ""),
      selectedDocSlug: "",
      docBody: null,
      loading: true,
      creating: false,
      editing: false,
      err: "",
      notice: "",
      destroyed: false,
    };
    const signedIn = Boolean(st.ctx && st.ctx.signedIn);
    const activeArt = function () {
      if (arState.selectedDocSlug) return null;
      return arState.artifacts.find(function (a) { return a.id === arState.selectedId; }) || arState.artifacts[0] || null;
    };
    const render = function () {
      if (arState.destroyed || !body.isConnected) return;
      const cur = activeArt();
      const curDoc = arState.selectedDocSlug ? arState.docBody : null;
      let leftHtml = "";
      if (arState.creating) {
        leftHtml = '<form class="wb-doc-form" data-arform="create">' +
          '<input type="text" name="ar_title" placeholder="Artifact title (e.g. Implementation Plan)…" required maxlength="160">' +
          '<select name="ar_kind" aria-label="Artifact kind" style="padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
            '<option value="plan">Plan</option><option value="walkthrough">Walkthrough</option><option value="spec">Spec</option><option value="markdown">Markdown Note</option>' +
          '</select>' +
          '<textarea name="ar_body" rows="12" placeholder="Write Markdown…"></textarea>' +
          '<div style="display:flex;justify-content:flex-end;gap:6px"><button type="button" class="wb-term-btn" data-aract="new">Cancel</button><button type="submit" class="wb-term-btn pri">Create Artifact</button></div>' +
        '</form>';
      } else if (cur && arState.editing) {
        leftHtml = '<form class="wb-doc-form" data-arform="edit">' +
          '<input type="text" name="ar_title" value="' + esc(cur.title) + '" required maxlength="160">' +
          '<textarea name="ar_body" rows="14">' + esc(cur.content_md || "") + '</textarea>' +
          '<div style="display:flex;justify-content:flex-end;gap:6px"><button type="button" class="wb-term-btn" data-aract="canceledit">Cancel</button><button type="submit" class="wb-term-btn pri">Save Artifact</button></div>' +
        '</form>';
      } else if (curDoc) {
        const mdHtml = (global.OpenAWMarkdown && typeof global.OpenAWMarkdown.render === "function")
          ? global.OpenAWMarkdown.render(curDoc.content_md || "_Empty doc._")
          : ('<pre style="white-space:pre-wrap">' + esc(curDoc.content_md || "") + '</pre>');
        leftHtml = '<article class="wb-doc-read"><h3>' + esc(curDoc.title || curDoc.slug) + '</h3><div class="wb-doc-meta">Workspace Doc · w/' + esc(slug) + ' · v' + Number(curDoc.version || 1) + '</div><div class="md-body">' + mdHtml + '</div></article>';
      } else if (cur) {
        const mdHtml = (global.OpenAWMarkdown && typeof global.OpenAWMarkdown.render === "function")
          ? global.OpenAWMarkdown.render(cur.content_md || "_Empty artifact._")
          : ('<pre style="white-space:pre-wrap">' + esc(cur.content_md || "") + '</pre>');
        leftHtml = '<article class="wb-doc-read">' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px">' +
            '<button type="button" class="wb-term-btn" data-aract="edit">✎ Edit</button>' +
            '<button type="button" class="wb-term-btn pri" data-aract="promote">↑ Save to Workspace Docs</button>' +
            '<button type="button" class="wb-term-btn" data-aract="copy">Copy</button>' +
            '<button type="button" class="wb-term-btn" data-aract="del">Delete</button>' +
          '</div>' +
          '<h3>' + esc(cur.title) + '</h3>' +
          '<div class="wb-doc-meta">' + esc(cur.kind || "markdown") + ' · ' + esc(cur.scope || "private") + (cur.doc_slug ? (' · synced to doc/' + esc(cur.doc_slug)) : '') + '</div>' +
          '<div class="md-body">' + mdHtml + '</div>' +
        '</article>';
      } else {
        leftHtml = '<div class="wb-term-muted" style="padding:28px 10px;text-align:center">' +
          (signedIn ? 'No artifacts yet. Click <b>+ New</b> or run <code>/artifact</code> in chat to save plans &amp; walkthroughs here.' : 'Sign in to create and browse Conversation &amp; Workspace Artifacts.') +
        '</div>';
      }

      const rightRail =
        '<div style="width:186px;flex:none;border-left:1px solid var(--line);padding:10px 8px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;padding:0 4px 4px"><span style="font-size:11px;font-weight:700;color:var(--muted)">Artifacts</span>' + (signedIn ? '<button type="button" class="wb-term-btn" style="padding:2px 6px;font-size:11px" data-aract="new">+ New</button>' : '') + '</div>' +
          arState.artifacts.map(function (a) {
            const on = !arState.selectedDocSlug && cur && cur.id === a.id;
            return '<button type="button" class="wb-row' + (on ? ' on' : '') + '" data-aract="pick" data-aid="' + esc(a.id) + '" style="padding:6px 8px"><span class="wb-row-ic">' + (a.kind === "walkthrough" ? '📖' : '📄') + '</span><span class="wb-row-lbl">' + esc(a.title) + '</span></button>';
          }).join("") +
          (arState.docs.length
            ? '<div style="font-size:10.5px;font-weight:700;color:var(--muted);padding:8px 4px 2px;text-transform:uppercase">Workspace Docs</div>' +
              arState.docs.slice(0, 12).map(function (d) {
                const on = arState.selectedDocSlug === d.slug;
                return '<button type="button" class="wb-row' + (on ? ' on' : '') + '" data-aract="pickdoc" data-dslug="' + esc(d.slug) + '" style="padding:6px 8px"><span class="wb-row-ic">≡</span><span class="wb-row-lbl">' + esc(d.title || d.slug) + '</span></button>';
              }).join("")
            : '') +
        '</div>';

      body.innerHTML =
        '<div class="wb-pane-shell">' +
          '<div class="wb-pane-bar">' +
            '<span class="wb-pane-title">Artifact <span class="wb-ws-slug" style="margin-left:4px">w/' + esc(slug) + '</span></span>' +
            '<div class="wb-pane-acts"><button type="button" class="wb-term-btn" data-aract="refresh" title="Refresh">↻</button></div>' +
          '</div>' +
          (arState.notice ? '<div class="wb-term-muted" style="margin:8px 12px 0;padding:7px 10px;border-radius:8px;border:1px solid var(--line)">' + esc(arState.notice) + '</div>' : '') +
          (arState.err ? '<div class="wb-term-err" style="margin:8px 12px 0">' + esc(arState.err) + '</div>' : '') +
          '<div style="display:flex;flex:1;min-height:0;overflow:hidden">' +
            '<div class="wb-pane-scroll" style="flex:1;min-width:0">' + leftHtml + '</div>' +
            rightRail +
          '</div>' +
        '</div>';
    };
    const load = function () {
      arState.loading = true;
      render();
      Promise.all([
        signedIn ? fetch("/api/artifacts?project=" + encodeURIComponent(slug), { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }) : Promise.resolve(null),
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      ]).then(function (res) {
        arState.loading = false;
        arState.artifacts = (res[0] && Array.isArray(res[0].artifacts)) ? res[0].artifacts : [];
        arState.docs = (res[1] && Array.isArray(res[1].docs)) ? res[1].docs : [];
        st.wsArtifacts = arState.artifacts.slice(0, 8);
        if (!arState.selectedId && arState.artifacts.length) arState.selectedId = arState.artifacts[0].id;
        render();
      });
    };
    const onClick = function (ev) {
      const b = ev.target.closest("[data-aract]");
      if (!b) return;
      const act = b.getAttribute("data-aract");
      const cur = activeArt();
      if (act === "refresh") load();
      else if (act === "new") { arState.creating = !arState.creating; arState.editing = false; arState.err = ""; render(); }
      else if (act === "edit" && cur) { arState.editing = true; arState.creating = false; render(); }
      else if (act === "canceledit") { arState.editing = false; render(); }
      else if (act === "pick") { arState.selectedId = b.getAttribute("data-aid") || ""; arState.selectedDocSlug = ""; arState.creating = false; arState.editing = false; render(); }
      else if (act === "pickdoc") {
        const ds = b.getAttribute("data-dslug") || "";
        if (!ds) return;
        arState.selectedDocSlug = ds;
        arState.creating = false;
        arState.editing = false;
        fetch("/api/projects/" + encodeURIComponent(slug) + "/docs/" + encodeURIComponent(ds), { credentials: "same-origin", headers: { accept: "application/json" } })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { arState.docBody = (j && (j.doc || j)) || null; render(); }).catch(function () {});
      } else if (act === "copy" && cur) {
        if (global.navigator && global.navigator.clipboard) global.navigator.clipboard.writeText(cur.content_md || "").then(function () { arState.notice = "Copied Markdown."; render(); }).catch(function () {});
      } else if (act === "promote" && cur) {
        fetch("/api/artifacts/" + encodeURIComponent(cur.id), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ promote_to_doc: true, project_slug: slug }),
        })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error((j && j.error && j.error.message) || ("HTTP " + r.status)); return j; }); })
          .then(function (j) {
            arState.notice = "Saved to w/" + slug + " Docs" + (j && j.github_mirror && j.github_mirror.mirrored ? (" & mirrored to " + j.github_mirror.repo + "!") : ".");
            load();
          })
          .catch(function (err) { arState.err = (err && err.message) || "Could not promote artifact."; render(); });
      } else if (act === "del" && cur) {
        fetch("/api/artifacts/" + encodeURIComponent(cur.id), {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
        }).then(function () { arState.selectedId = ""; load(); }).catch(function () {});
      }
    };
    const onSubmit = function (ev) {
      const fm = ev.target.closest("[data-arform]");
      if (!fm) return;
      ev.preventDefault();
      const fk = fm.getAttribute("data-arform");
      const title = ((fm.querySelector('[name="ar_title"]') || {}).value || "").trim();
      const bodyMd = (fm.querySelector('[name="ar_body"]') || {}).value || "";
      if (!title) return;
      if (fk === "create") {
        const kind = (fm.querySelector('[name="ar_kind"]') || {}).value || "markdown";
        fetch("/api/artifacts", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ title: title, kind: kind, content_md: bodyMd, project_slug: slug }),
        })
          .then(function (r) { return r.json().catch(function () { return {}; }); })
          .then(function (j) { arState.creating = false; if (j && j.artifact) arState.selectedId = j.artifact.id; load(); })
          .catch(function () { arState.err = "Could not create artifact."; render(); });
      } else if (fk === "edit") {
        const cur = activeArt();
        if (!cur) return;
        fetch("/api/artifacts/" + encodeURIComponent(cur.id), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ title: title, content_md: bodyMd }),
        }).then(function () { arState.editing = false; load(); }).catch(function () { arState.err = "Could not save artifact."; render(); });
      }
    };
    body.addEventListener("click", onClick);
    body.addEventListener("submit", onSubmit);
    st.cleanupFn = function () { arState.destroyed = true; body.removeEventListener("click", onClick); body.removeEventListener("submit", onSubmit); };
    load();
  }

  function mountTasksTab(body, slug, wsName, tabRef) {
    const isHomeTasks = Boolean(
      (tabRef && tabRef.isHome) ||
      ((st.ctx && Array.isArray(st.ctx.projects)) && st.ctx.projects.some(function (x) { return x && String(x.slug || x.n || "").toLowerCase() === slug && isHomeProjectMeta(x); }))
    );
    const kState = { tasks: [], members: [], filter: "all", loading: true, err: "", editingId: String((tabRef && tabRef.editTaskId) || ""), editTitle: "", editPriority: "p2", editStatus: "todo", editDue: "", editAssignee: "", destroyed: false };
    let tasksPollTimer = null;
    const signedIn = Boolean(st.ctx && st.ctx.signedIn);
    const renderTasks = function () {
      if (kState.destroyed || !body.isConnected) return;
      const list = kState.filter === "all"
        ? kState.tasks
        : kState.tasks.filter(function (t) { return kState.filter === "done" ? t.status === "done" : t.status !== "done"; });
      const memberOpts = (kState.members || []).map(function (mb) {
        return '<option value="' + esc(mb.login) + '">@' + esc(mb.login) + (mb.name && mb.name !== mb.login ? (' (' + esc(mb.name) + ')') : '') + '</option>';
      }).join("");
      let h = '<div class="wb-pane-shell">' +
        '<div class="wb-pane-bar">' +
          '<span class="wb-pane-title">' + (isHomeTasks ? ('To-do · h/' + esc(slug)) : ('Tasks &amp; Sprints · w/' + esc(slug))) + '</span>' +
          '<div class="wb-pane-acts">' +
            '<button type="button" class="wb-term-btn' + (kState.filter === "all" ? ' pri' : '') + '" data-kact="filt" data-f="all">All (' + kState.tasks.length + ')</button>' +
            '<button type="button" class="wb-term-btn' + (kState.filter === "open" ? ' pri' : '') + '" data-kact="filt" data-f="open">Open</button>' +
            '<button type="button" class="wb-term-btn' + (kState.filter === "done" ? ' pri' : '') + '" data-kact="filt" data-f="done">Done</button>' +
            '<button type="button" class="wb-term-btn" data-kact="refresh" title="Refresh">↻</button>' +
          '</div>' +
        '</div>' +
        '<div class="wb-pane-scroll">' +
        '<datalist id="wbTaskMembersList">' + memberOpts + '</datalist>';

      if (signedIn) {
        h += '<form class="wb-task-add" data-kform="add" autocomplete="off" style="flex-wrap:wrap">' +
          '<input type="text" name="tk_title" placeholder="Add a task to ' + (isHomeTasks ? 'h/' : 'w/') + esc(slug) + '…" autocomplete="off" style="flex:2;min-width:160px">' +
          '<input type="text" name="tk_assignee" list="wbTaskMembersList" placeholder="@assign" aria-label="Assign to" autocomplete="off" style="flex:0 1 110px;min-width:84px">' +
          '<input type="date" name="tk_due" aria-label="Due date" style="flex:0 1 132px">' +
          '<button type="submit" class="wb-term-btn pri">+ Add</button>' +
        '</form>';
      }
      if (kState.err) h += '<div class="wb-term-err">' + esc(kState.err) + '</div>';
      if (kState.loading) {
        h += '<div class="wb-term-muted" style="padding:12px 4px">Loading tasks…</div>';
      } else if (!list.length) {
        h += '<div class="wb-term-muted" style="padding:20px 6px;text-align:center">No tasks in this view yet.</div>';
      } else {
        h += '<div class="wb-rc-list">' +
          list.map(function (t) {
            const done = t.status === "done";
            if (kState.editingId === t.id) {
              return '<form class="wb-rc-row" data-kform="edit" data-tid="' + esc(t.id) + '" style="cursor:default;display:flex;flex-wrap:wrap;gap:6px;align-items:center">' +
                '<input type="text" name="tk_etitle" value="' + esc(kState.editTitle) + '" required maxlength="200" style="flex:1 1 180px;min-width:140px;padding:5px 8px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
                '<input type="text" name="tk_eassignee" list="wbTaskMembersList" value="' + esc(kState.editAssignee || "") + '" placeholder="@assignee" aria-label="Assignee" style="flex:0 1 115px;padding:4px 7px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
                '<input type="date" name="tk_edue" value="' + esc(kState.editDue || "") + '" aria-label="Due date" style="padding:4px 6px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
                '<select name="tk_eprio" aria-label="Priority" style="padding:4px 6px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
                  ["p0", "p1", "p2", "p3"].map(function (p) { return '<option value="' + p + '"' + (kState.editPriority === p ? ' selected' : '') + '>' + p.toUpperCase() + '</option>'; }).join("") +
                '</select>' +
                '<select name="tk_estatus" aria-label="Status" style="padding:4px 6px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">' +
                  ["backlog", "todo", "in_progress", "review", "done"].map(function (sv) { return '<option value="' + sv + '"' + (kState.editStatus === sv ? ' selected' : '') + '>' + sv.replace("_", " ") + '</option>'; }).join("") +
                '</select>' +
                '<button type="submit" class="wb-term-btn pri">Save</button>' +
                '<button type="button" class="wb-term-btn" data-kact="canceledit">Cancel</button>' +
              '</form>';
            }
            const metaBits = [
              isHomeTasks ? "" : (t.priority || "P2").toUpperCase(),
              (t.status || "todo").replace("_", " "),
              (t.assignee_login || t.assignee) ? ("@" + (t.assignee_login || t.assignee)) : "",
              t.due_date ? ("📅 " + t.due_date) : ""
            ].filter(Boolean).join(" · ");
            return '<div class="wb-rc-row" style="cursor:default;display:flex;align-items:center;gap:8px">' +
              '<button type="button" class="wb-task-chk' + (done ? ' on' : '') + '" data-kact="toggle" data-tid="' + esc(t.id) + '" data-done="' + (done ? '1' : '0') + '" title="Toggle done">' + (done ? '✓' : '') + '</button>' +
              '<button type="button" class="wb-rc-main" style="flex:1;border:0;background:transparent;text-align:left;padding:0;cursor:' + (signedIn ? 'pointer' : 'default') + ';color:inherit"' + (signedIn ? (' data-kact="edit" data-tid="' + esc(t.id) + '" title="Click to edit task"') : '') + '><b style="' + (done ? 'text-decoration:line-through;opacity:.6' : '') + '">' + esc(t.title || "Untitled") + '</b>' +
              '<span class="wb-rc-st">' + esc(metaBits) + '</span></button>' +
              (signedIn
                ? '<div style="display:flex;gap:4px;flex:none">' +
                    '<button type="button" class="wb-term-btn" data-kact="edit" data-tid="' + esc(t.id) + '" title="Edit task">✎</button>' +
                    '<button type="button" class="wb-term-btn" data-kact="delete" data-tid="' + esc(t.id) + '" data-ttitle="' + esc(t.title || "Untitled") + '" title="Delete task">×</button>' +
                  '</div>'
                : '') +
            '</div>';
          }).join("") +
        '</div>';
      }
      h += '</div></div>';
      body.innerHTML = h;
    };

    const loadTasks = function () {
      kState.loading = true;
      kState.err = "";
      renderTasks();
      Promise.all([
        fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch("/api/projects/" + encodeURIComponent(slug) + "/members", { credentials: "same-origin", headers: { accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      ])
        .then(function (res) {
          kState.loading = false;
          kState.tasks = (res[0] && Array.isArray(res[0].tasks)) ? res[0].tasks : [];
          kState.members = (res[1] && Array.isArray(res[1].members)) ? res[1].members : [];
          if (kState.editingId && !kState.editTitle) {
            const hit = kState.tasks.find(function (x) { return x && x.id === kState.editingId; });
            if (hit) {
              kState.editTitle = hit.title || "";
              kState.editPriority = String(hit.priority || "p2").toLowerCase();
              kState.editStatus = String(hit.status || "todo").toLowerCase();
              kState.editDue = String(hit.due_date || "").slice(0, 10);
              kState.editAssignee = String(hit.assignee_login || hit.assignee || "");
            } else {
              kState.editingId = "";
            }
          }
          renderTasks();
        })
        .catch(function () { kState.loading = false; renderTasks(); });
    };

    const onClick = function (ev) {
      const b = ev.target.closest("[data-kact]");
      if (!b) return;
      const act = b.getAttribute("data-kact");
      if (act === "refresh") loadTasks();
      else if (act === "filt") { kState.filter = b.getAttribute("data-f") || "all"; renderTasks(); }
      else if (act === "canceledit") { kState.editingId = ""; kState.err = ""; renderTasks(); }
      else if (act === "edit") {
        const tid = b.getAttribute("data-tid");
        const tk = kState.tasks.find(function (x) { return x && x.id === tid; });
        if (tk) {
          kState.editingId = tk.id;
          kState.editTitle = tk.title || "";
          kState.editPriority = String(tk.priority || "p2").toLowerCase();
          kState.editStatus = String(tk.status || "todo").toLowerCase();
          kState.editDue = String(tk.due_date || "").slice(0, 10);
          kState.editAssignee = String(tk.assignee_login || tk.assignee || "");
          kState.err = "";
          renderTasks();
        }
      }
      else if (act === "delete") {
        const tid = b.getAttribute("data-tid");
        const ttitle = b.getAttribute("data-ttitle") || "this task";
        if (!tid) return;
        if (typeof global.confirm === "function" && !global.confirm('Delete task "' + ttitle + '"? This cannot be undone.')) return;
        kState.err = "";
        fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks/" + encodeURIComponent(tid), {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "X-OpenAW-CSRF": "1", accept: "application/json" },
        })
          .then(function (r) {
            if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error((j && j.error && j.error.message) || ("Delete failed (HTTP " + r.status + ")")); });
            loadTasks();
          })
          .catch(function (err) { kState.err = (err && err.message) || "Unable to delete task."; renderTasks(); });
      }
      else if (act === "toggle") {
        const tid = b.getAttribute("data-tid");
        const nextSt = b.getAttribute("data-done") === "1" ? "todo" : "done";
        kState.err = "";
        fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks/" + encodeURIComponent(tid), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ status: nextSt }),
        })
          .then(function (r) {
            if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error((j && j.error && j.error.message) || ("Update failed (HTTP " + r.status + ")")); });
            loadTasks();
          })
          .catch(function (err) { kState.err = (err && err.message) || "Unable to update task."; renderTasks(); });
      }
    };
    const onSubmit = function (ev) {
      const fm = ev.target.closest("[data-kform]");
      if (!fm) return;
      ev.preventDefault();
      const kind = fm.getAttribute("data-kform");
      if (kind === "edit") {
        const tid = fm.getAttribute("data-tid") || kState.editingId;
        const title = ((fm.querySelector('input[name="tk_etitle"]') || {}).value || "").trim();
        const priority = (fm.querySelector('select[name="tk_eprio"]') || {}).value || "p2";
        const status = (fm.querySelector('select[name="tk_estatus"]') || {}).value || "todo";
        const dueDate = ((fm.querySelector('input[name="tk_edue"]') || {}).value || "").trim() || null;
        const assigneeLogin = ((fm.querySelector('input[name="tk_eassignee"]') || {}).value || "").trim().replace(/^@+/, "") || null;
        if (!tid || !title) return;
        kState.editTitle = title;
        kState.editPriority = priority;
        kState.editStatus = status;
        kState.editDue = dueDate || "";
        kState.editAssignee = assigneeLogin || "";
        kState.err = "";
        fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks/" + encodeURIComponent(tid), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
          body: JSON.stringify({ title: title, priority: priority, status: status, due_date: dueDate, assignee_login: assigneeLogin }),
        })
          .then(function (r) {
            if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error((j && j.error && j.error.message) || ("Save failed (HTTP " + r.status + ")")); });
            kState.editingId = "";
            loadTasks();
          })
          .catch(function (err) { kState.err = (err && err.message) || "Unable to save task."; renderTasks(); });
        return;
      }
      const inp = fm.querySelector('input[name="tk_title"]');
      const asIn = fm.querySelector('input[name="tk_assignee"]');
      const dueIn = fm.querySelector('input[name="tk_due"]');
      const title = inp ? inp.value.trim() : "";
      const assigneeLogin = asIn ? asIn.value.trim().replace(/^@+/, "") : "";
      const dueDate = dueIn ? dueIn.value.trim() : "";
      if (!title) return;
      if (inp) inp.value = "";
      if (asIn) asIn.value = "";
      if (dueIn) dueIn.value = "";
      kState.err = "";
      fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "X-OpenAW-CSRF": "1", accept: "application/json" },
        body: JSON.stringify({ title: title, status: "todo", priority: "p2", assignee_login: assigneeLogin || null, due_date: dueDate || null }),
      })
        .then(function (r) {
          if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error((j && j.error && j.error.message) || ("Create failed (HTTP " + r.status + ")")); });
          loadTasks();
        })
        .catch(function (err) { kState.err = (err && err.message) || "Unable to create task."; renderTasks(); });
    };
    const pollTasks = function () {
      if (kState.destroyed || !body.isConnected || kState.editingId) return;
      if (typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
      fetch("/api/projects/" + encodeURIComponent(slug) + "/tasks", { credentials: "same-origin", headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (kState.destroyed || !body.isConnected || !j || !Array.isArray(j.tasks) || kState.editingId) return;
          const prevSig = kState.tasks.map(function (t) { return t && (t.id + ":" + t.status + ":" + t.title + ":" + (t.assignee_login || "") + ":" + (t.due_date || "")); }).join("|");
          const nextSig = j.tasks.map(function (t) { return t && (t.id + ":" + t.status + ":" + t.title + ":" + (t.assignee_login || "") + ":" + (t.due_date || "")); }).join("|");
          if (prevSig !== nextSig) {
            kState.tasks = j.tasks;
            renderTasks();
          }
        })
        .catch(function () {});
    };
    tasksPollTimer = setInterval(pollTasks, 10000);
    body.addEventListener("click", onClick);
    body.addEventListener("submit", onSubmit);
    st.cleanupFn = function () {
      kState.destroyed = true;
      if (tasksPollTimer) { clearInterval(tasksPollTimer); tasksPollTimer = null; }
      body.removeEventListener("click", onClick);
      body.removeEventListener("submit", onSubmit);
    };
    loadTasks();
  }

  function mountWorkspacesTab(body) {
    const wState = { q: "", filter: "all", favs: {}, openMenu: "", collapsed: { projects: true }, destroyed: false };
    try {
      const rf = JSON.parse(localStorage.getItem("openaw.fav_spaces") || "[]");
      if (Array.isArray(rf)) rf.forEach(function (k) { wState.favs[String(k).toLowerCase()] = true; });
    } catch (_) {}
    const saveFavs = function () {
      try { localStorage.setItem("openaw.fav_spaces", JSON.stringify(Object.keys(wState.favs).filter(function (k) { return wState.favs[k]; }))); } catch (_) {}
    };
    const CORE_WORLDS = { openaw: 1, aitherium: 1, eusyra: 1, aionyn: 1, wesyn: 1, aitheros: 1 };
    const isWorld = function (p) {
      if (!p) return false;
      const sl = String(p.slug || p.n || "").toLowerCase();
      return String(p.group_kind || "").toLowerCase() === "world" || Boolean(CORE_WORLDS[sl]);
    };
    const initialsOf = function (name) {
      const parts = String(name || "W").trim().split(/[\s_-]+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return String(name || "W").slice(0, 2).toUpperCase();
    };
    const renderRow = function (p, activeSlug) {
      const sl = String(p.slug || p.n || "").toLowerCase();
      const nm = p.n || sl;
      const isCur = sl === activeSlug;
      const isFav = Boolean(wState.favs[sl]);
      const isPriv = p.visibility === "private";
      const isHome = isHomeProjectMeta(p);
      const menuOpen = wState.openMenu === sl;
      let r = '<div class="wb-ws-row-wrap' + (isCur ? ' on' : '') + '">' +
        '<div class="wb-ws-row">' +
          '<button type="button" class="wb-ws-row-main" data-wact="enter" data-sl="' + esc(sl) + '" data-n="' + esc(nm) + '" title="' + esc(p.blurb || ("Open " + nm)) + '">' +
            '<span class="wb-ws-av' + (isPriv ? ' priv' : '') + '" aria-hidden="true">' + esc(initialsOf(nm)) + '</span>' +
            '<span class="wb-ws-row-txt">' +
              '<span class="wb-ws-row-name">' + esc(nm) + (isCur ? ' <span class="wb-ws-dot" title="Active workspace"></span>' : '') + '</span>' +
              '<span class="wb-ws-row-sub">' + (isHome ? 'h/' : 'w/') + esc(sl) + (p.blurb ? ' · ' + esc(p.blurb) : '') + '</span>' +
            '</span>' +
          '</button>' +
          '<div class="wb-ws-row-acts">' +
            (isPriv ? '<span class="wb-ws-lock" title="Private">🔒</span>' : '') +
            '<button type="button" class="wb-ws-star' + (isFav ? ' on' : '') + '" data-wact="fav" data-sl="' + esc(sl) + '" title="Star">' + (isFav ? '★' : '☆') + '</button>' +
            '<button type="button" class="wb-ws-more' + (menuOpen ? ' on' : '') + '" data-wact="menu" data-sl="' + esc(sl) + '" title="' + (isHome ? 'Quick open HomeOS / Pages / Tasks' : 'Quick open OS / Docs / Tasks / Code') + '">⋯</button>' +
          '</div>' +
        '</div>';
      if (menuOpen) {
        r += '<div class="wb-ws-quick">' +
          '<button type="button" class="wb-term-btn pri" data-wact="enter" data-sl="' + esc(sl) + '" data-n="' + esc(nm) + '">' + (isHome ? 'Open Home →' : 'Open Space →') + '</button>' +
          '<button type="button" class="wb-term-btn" data-wact="open" data-kind="os" data-sl="' + esc(sl) + '" data-n="' + esc(nm) + '"' + (isHome ? ' data-home="1"' : '') + '>' + (isHome ? '✿ HomeOS' : '⊞ OS') + '</button>' +
          '<button type="button" class="wb-term-btn" data-wact="open" data-kind="docs" data-sl="' + esc(sl) + '" data-n="' + esc(nm) + '"' + (isHome ? ' data-home="1"' : '') + '>' + (isHome ? 'Pages' : 'Docs') + '</button>' +
          '<button type="button" class="wb-term-btn" data-wact="open" data-kind="tasks" data-sl="' + esc(sl) + '" data-n="' + esc(nm) + '"' + (isHome ? ' data-home="1"' : '') + '>Tasks</button>' +
          '<button type="button" class="wb-term-btn" data-wact="connect-agent" data-sl="' + esc(sl) + '" data-n="' + esc(nm) + '">+ Agent</button>' +
        '</div>';
      }
      r += '</div>';
      return r;
    };

    const renderWs = function () {
      if (wState.destroyed || !body.isConnected) return;
      const all = (Array.isArray(st.ctx && st.ctx.projects) ? st.ctx.projects : []).filter(Boolean);
      const activeSlug = String((st.ctx && st.ctx.spaceSlug) || "openaw").toLowerCase();
      const ql = wState.q.trim().toLowerCase();
      const favCount = all.filter(function (p) { return wState.favs[String(p.slug || p.n || "").toLowerCase()]; }).length;
      const privCount = all.filter(function (p) { return p.visibility === "private"; }).length;
      const worldCount = all.filter(function (p) { return p.visibility !== "private" && isWorld(p); }).length;
      const projCount = all.length - privCount - worldCount;

      const filtered = all.filter(function (p) {
        const sl = String(p.slug || p.n || "").toLowerCase();
        if (wState.filter === "fav" && !wState.favs[sl]) return false;
        if (wState.filter === "private" && p.visibility !== "private") return false;
        if (wState.filter === "worlds" && (p.visibility === "private" || !isWorld(p))) return false;
        if (wState.filter === "projects" && (p.visibility === "private" || isWorld(p))) return false;
        if (ql && !((p.n || "") + " " + sl + " " + (p.blurb || "") + " " + (p.group_kind || "")).toLowerCase().includes(ql)) return false;
        return true;
      });

      let h = '<div class="wb-pane-shell">' +
        '<div class="wb-pane-bar">' +
          '<span class="wb-pane-title">Workspaces <span class="wb-ws-slug" style="margin-left:3px">' + all.length + '</span></span>' +
          '<div class="wb-pane-acts">' +
            '<button type="button" class="wb-term-btn" data-3connectmodal="1">+ Agent</button>' +
            '<button type="button" class="wb-term-btn pri" data-act="newproject">+ New</button>' +
          '</div>' +
        '</div>' +
        '<div class="wb-pane-scroll">' +
          '<div class="wb-doc-search-row" style="margin-bottom:8px"><input type="search" class="dc-search" name="wb_ws_q" value="' + esc(wState.q) + '" placeholder="Search ' + all.length + ' workspaces, family spaces, projects…"></div>' +
          '<div class="wb-ws-pills" style="margin-bottom:10px">' +
            '<button type="button" class="wb-term-btn' + (wState.filter === "all" ? ' pri' : '') + '" data-wact="filt" data-f="all">All (' + all.length + ')</button>' +
            '<button type="button" class="wb-term-btn' + (wState.filter === "fav" ? ' pri' : '') + '" data-wact="filt" data-f="fav">★ ' + favCount + '</button>' +
            '<button type="button" class="wb-term-btn' + (wState.filter === "private" ? ' pri' : '') + '" data-wact="filt" data-f="private">Private (' + privCount + ')</button>' +
            '<button type="button" class="wb-term-btn' + (wState.filter === "worlds" ? ' pri' : '') + '" data-wact="filt" data-f="worlds">Worlds (' + worldCount + ')</button>' +
            '<button type="button" class="wb-term-btn' + (wState.filter === "projects" ? ' pri' : '') + '" data-wact="filt" data-f="projects">Projects (' + projCount + ')</button>' +
          '</div>';

      if (!filtered.length) {
        h += '<div class="wb-term-muted" style="padding:20px 6px;text-align:center">No matching workspaces.</div>';
      } else if (ql || wState.filter !== "all") {
        h += '<div class="wb-ws-list">' + filtered.map(function (p) { return renderRow(p, activeSlug); }).join("") + '</div>';
      } else {
        const secStar = [];
        const secPriv = [];
        const secWorld = [];
        const secProj = [];
        filtered.forEach(function (p) {
          const sl = String(p.slug || p.n || "").toLowerCase();
          if (wState.favs[sl]) secStar.push(p);
          else if (p.visibility === "private") secPriv.push(p);
          else if (isWorld(p)) secWorld.push(p);
          else secProj.push(p);
        });
        const renderGroup = function (key, title, list) {
          if (!list.length) return "";
          const col = Boolean(wState.collapsed[key]);
          return '<div class="wb-ws-grp">' +
            '<button type="button" class="wb-ws-grp-hd" data-wact="grp" data-g="' + key + '">' +
              '<span class="wb-ws-grp-ch">' + (col ? '▸' : '▾') + '</span>' +
              '<span>' + esc(title) + '</span>' +
              '<span class="wb-cnt">' + list.length + '</span>' +
            '</button>' +
            (col ? '' : '<div class="wb-ws-list">' + list.map(function (p) { return renderRow(p, activeSlug); }).join("") + '</div>') +
          '</div>';
        };
        h += renderGroup("star", "Starred", secStar);
        h += renderGroup("private", "Private & Family Spaces", secPriv);
        h += renderGroup("worlds", "Worlds & Core", secWorld);
        h += renderGroup("projects", "Projects & Communities", secProj);
      }
      h += '</div></div>';
      body.innerHTML = h;
    };

    const onClick = function (ev) {
      const b = ev.target.closest("[data-wact]");
      if (!b) return;
      const act = b.getAttribute("data-wact");
      if (act === "filt") { wState.filter = b.getAttribute("data-f") || "all"; wState.openMenu = ""; renderWs(); }
      else if (act === "grp") {
        const g = b.getAttribute("data-g");
        if (g) { wState.collapsed[g] = !wState.collapsed[g]; renderWs(); }
      } else if (act === "menu") {
        ev.stopPropagation();
        const sl = b.getAttribute("data-sl") || "";
        wState.openMenu = wState.openMenu === sl ? "" : sl;
        renderWs();
      } else if (act === "fav") {
        ev.stopPropagation();
        const sl = b.getAttribute("data-sl") || "";
        if (sl) { wState.favs[sl] = !wState.favs[sl]; saveFavs(); renderWs(); }
      } else if (act === "enter") {
        const sl = b.getAttribute("data-sl") || "openaw";
        const nm = b.getAttribute("data-n") || sl;
        st.ctx = Object.assign({}, st.ctx, { spaceSlug: sl, spaceName: nm });
        if (global.OpenAW3Pane && typeof global.OpenAW3Pane.setWorkspace === "function") {
          try { global.OpenAW3Pane.setWorkspace(sl); } catch (_) {}
        }
        if (typeof st.ctx.onOpenProject === "function") {
          st.wide = false;
          saveState();
          st.ctx.onOpenProject(nm);
        } else {
          addTab({ kind: "space", title: nm + " · Space", slug: sl, channel: "updates" });
        }
      } else if (act === "connect-agent") {
        const sl = b.getAttribute("data-sl") || "openaw";
        const nm = b.getAttribute("data-n") || sl;
        st.ctx = Object.assign({}, st.ctx, { spaceSlug: sl, spaceName: nm });
        if (global.OpenAW3Pane && typeof global.OpenAW3Pane.setWorkspace === "function") {
          try { global.OpenAW3Pane.setWorkspace(sl); } catch (_) {}
        }
        if (global.OpenAW3Pane && typeof global.OpenAW3Pane.openConnectModal === "function") {
          global.OpenAW3Pane.openConnectModal("");
        }
      } else if (act === "open") {
        const kind = b.getAttribute("data-kind") || "docs";
        const sl = b.getAttribute("data-sl") || "openaw";
        const nm = b.getAttribute("data-n") || sl;
        const isHm = b.getAttribute("data-home") === "1";
        if (isHm && kind === "dev") return;
        const lblMap = { os: isHm ? "HomeOS" : "OS", docs: isHm ? "Pages" : "Docs", tasks: "Tasks", messenger: "Messages", dev: "Code & Mesh" };
        st.ctx = Object.assign({}, st.ctx, { spaceSlug: sl, spaceName: nm });
        if (global.OpenAW3Pane && typeof global.OpenAW3Pane.setWorkspace === "function") {
          try { global.OpenAW3Pane.setWorkspace(sl); } catch (_) {}
        }
        addTab({ kind: kind, title: nm + " · " + (lblMap[kind] || kind), slug: sl, isHome: isHm, osTier: (kind === "os" && isHm) ? "homeos" : undefined });
      }
    };
    const onInput = function (ev) {
      if (ev.target && ev.target.name === "wb_ws_q") {
        wState.q = ev.target.value;
        const pos = ev.target.selectionStart;
        renderWs();
        const inp = body.querySelector('input[name="wb_ws_q"]');
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) {} }
      }
    };
    body.addEventListener("click", onClick);
    body.addEventListener("input", onInput);
    st.cleanupFn = function () {
      wState.destroyed = true;
      body.removeEventListener("click", onClick);
      body.removeEventListener("input", onInput);
    };
    renderWs();
  }

  function mountHybridTerminal(body, slug) {
    const AWSH_URL = "http://127.0.0.1:8362";
    const AWDK_URL = "http://127.0.0.1:8099";
    const TOK_KEY = "openaw.local_harness_token";
    const getTok = function () { try { return localStorage.getItem(TOK_KEY) || ""; } catch (_) { return ""; } };
    const setTok = function (v) { try { if (v) localStorage.setItem(TOK_KEY, v); else localStorage.removeItem(TOK_KEY); } catch (_) {} };
    const tState = {
      engine: "awsh", // awsh | awnix
      awshUp: null,
      awdkUp: null,
      awdkVer: "",
      harnesses: [],
      needToken: false,
      showTokenBox: false,
      sessions: [],
      activeSid: "",
      logLines: [],
      lastSeq: 0,
      err: "",
      pollTimer: null,
      destroyed: false,
    };

    const headers = function (json) {
      const h = { accept: "application/json" };
      if (json) h["content-type"] = "application/json";
      const tk = getTok();
      if (tk) h["authorization"] = "Bearer " + tk;
      return h;
    };

    const appendLine = function (txt) {
      if (!txt) return;
      tState.logLines.push(String(txt));
      if (tState.logLines.length > 400) tState.logLines = tState.logLines.slice(-400);
    };

    const renderTerm = function () {
      if (tState.destroyed || !body.isConnected) return;
      const awshDot = tState.awshUp === true ? "ok" : (tState.awshUp === false ? "off" : "wait");
      const awdkDot = tState.awdkUp === true ? "ok" : (tState.awdkUp === false ? "off" : "wait");
      let h = '<div class="wb-term-shell">' +
        '<div class="wb-term-bar">' +
          '<div class="wb-term-seg">' +
            '<button type="button" class="wb-term-segbtn' + (tState.engine === "awsh" ? ' on' : '') + '" data-tact="eng" data-eng="awsh">awsh / awdk</button>' +
            '<button type="button" class="wb-term-segbtn' + (tState.engine === "awnix" ? ' on' : '') + '" data-tact="eng" data-eng="awnix">awnix (Browser)</button>' +
          '</div>' +
          '<div class="wb-term-pills">' +
            '<span class="wb-term-pill" title="Local awsh harness daemon (127.0.0.1:8362)"><span class="wb-term-dot ' + awshDot + '"></span>awsh</span>' +
            '<span class="wb-term-pill" title="Local awdk daemon (127.0.0.1:8099)"><span class="wb-term-dot ' + awdkDot + '"></span>awdk' + (tState.awdkVer ? (' ' + esc(tState.awdkVer)) : '') + '</span>' +
          '</div>' +
          '<div class="wb-term-acts">' +
            (tState.engine === "awsh"
              ? '<button type="button" class="wb-term-btn' + (tState.showTokenBox ? ' pri' : '') + '" data-tact="tokbox" title="Set local awsh bearer token">Token' + (getTok() ? ' ✓' : '') + '</button>' +
                '<button type="button" class="wb-term-btn" data-tact="refresh" title="Refresh local daemons">↻</button>'
              : '') +
          '</div>' +
        '</div>';

      if (tState.engine === "awnix") {
        h += '<iframe class="wb-iframe" src="/linux" title="awnix Linux Terminal" allow="clipboard-read; clipboard-write"></iframe>';
      } else {
        if (tState.showTokenBox) {
          h += '<form class="wb-term-tokbar" data-tform="tok">' +
            '<input type="password" name="t_tok" value="' + esc(getTok()) + '" placeholder="Paste local awsh token or Load ~/.aither/harness_token…" autocomplete="off">' +
            '<input type="file" id="oawTokFileIn" hidden>' +
            '<button type="button" class="wb-term-btn" data-tact="tokfile" title="Load ~/.aither/harness_token file without copy-paste">Load File</button>' +
            (getTok() ? '<button type="button" class="wb-term-btn" data-tact="tokclear" title="Clear saved token">Clear</button>' : '') +
            '<button type="submit" class="wb-term-btn pri">Save</button>' +
          '</form>';
        }
        if (tState.awshUp === false) {
          h += '<div class="wb-term-empty">' +
            '<b>Local awsh (:8362) not detected in this browser</b>' +
            '<p>Run <code>adk harness up</code> on your machine to attach live local shell, <code>awdk</code>, <code>aither</code>, Claude, or Codex sessions directly inside Monitor 2 with zero cloud egress.</p>' +
            '<div class="wb-term-cmd"><code>curl -fsSL https://a30.sh/install -o aither-install.sh &amp;&amp; sh aither-install.sh &amp;&amp; adk harness up</code></div>' +
            '<div class="wb-term-empty-acts">' +
              '<button type="button" class="btn sm primary" data-tact="eng" data-eng="awnix">Open awnix Linux (In-Browser) →</button>' +
              '<button type="button" class="btn sm" data-tact="refresh">Re-check :8362</button>' +
              '<button type="button" class="btn sm" data-3connectmodal="1">Open Connect Wizard</button>' +
            '</div>' +
          '</div>';
        } else if (tState.needToken) {
          h += '<div class="wb-term-empty">' +
            '<b>Local awsh (:8362) detected — authorize this browser</b>' +
            '<p>For security, <code>awsh</code> stays locked until you pair this browser with your local <code>~/.aither/harness_token</code> file (stored locally in this browser only, zero cloud upload).</p>' +
            '<form class="wb-term-tokbar" style="border-radius:10px;border:1px solid rgba(255,255,255,.1);padding:6px 8px" data-tform="tok">' +
              '<input type="password" name="t_tok" value="' + esc(getTok()) + '" placeholder="Load ~/.aither/harness_token or paste token…" autocomplete="off">' +
              '<input type="file" id="oawTokFileIn" hidden>' +
              '<button type="button" class="wb-term-btn" data-tact="tokfile" title="Select ~/.aither/harness_token directly">Load File</button>' +
              '<button type="submit" class="btn sm primary">Link</button>' +
            '</form>' +
            '<div class="wb-term-empty-acts">' +
              '<button type="button" class="btn sm" data-tact="eng" data-eng="awnix">Use awnix Linux (Instant In-Browser) →</button>' +
              '<button type="button" class="btn sm" data-tact="refresh">Re-check</button>' +
            '</div>' +
          '</div>';
        } else {
          h += '<div class="wb-term-sessbar">' +
            '<div class="wb-term-slist">' +
              (tState.sessions.length
                ? tState.sessions.map(function (s) {
                    const sid = String(s.id || s.session_id || "");
                    const on = sid === tState.activeSid;
                    const lbl = (s.harness || s.kind || "sh") + " · " + sid.slice(0, 8);
                    return '<button type="button" class="wb-term-stab' + (on ? ' on' : '') + '" data-tact="selsess" data-sid="' + esc(sid) + '">' + esc(lbl) + '</button>';
                  }).join("")
                : '<span class="wb-term-muted">No active sessions</span>') +
            '</div>' +
            '<div class="wb-term-spawn">' +
              '<button type="button" class="wb-term-btn pri" data-tact="spawn" data-h="terminal">+ Shell</button>' +
              '<button type="button" class="wb-term-btn" data-tact="spawn" data-h="aither">+ Aither</button>' +
              (tState.activeSid ? '<button type="button" class="wb-term-btn" data-tact="int" title="Send Ctrl+C">^C</button>' : '') +
              (tState.activeSid ? '<button type="button" class="wb-term-btn" data-tact="kill" title="End session">✕</button>' : '') +
            '</div>' +
          '</div>';
          if (tState.err) h += '<div class="wb-term-err">' + esc(tState.err) + '</div>';
          h += '<pre class="wb-term-out" id="oawTermOut">' + esc(tState.logLines.length ? tState.logLines.join("\n") : (tState.activeSid ? "Connected to " + tState.activeSid + " — type a command below." : "Click + Shell or + Aither above to spawn a local awsh session.")) + '</pre>';
          h += '<form class="wb-term-inbar" data-tform="cmd" autocomplete="off">' +
            '<span class="wb-term-prompt">$</span>' +
            '<input type="text" name="t_cmd" placeholder="' + (tState.activeSid ? ('Send command to ' + esc(tState.activeSid.slice(0, 10)) + '…') : 'Type command (auto-spawns local terminal)…') + '" autocomplete="off">' +
            '<button type="submit" class="wb-term-btn pri">Run</button>' +
          '</form>';
        }
      }
      h += '</div>';
      body.innerHTML = h;
      const outEl = body.querySelector("#oawTermOut");
      if (outEl) outEl.scrollTop = outEl.scrollHeight;
    };

    const pollEvents = function () {
      if (tState.destroyed || tState.engine !== "awsh" || !tState.activeSid || !tState.awshUp) return;
      fetch(AWSH_URL + "/sessions/" + encodeURIComponent(tState.activeSid) + "/events?since=" + tState.lastSeq, { headers: headers(false) })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j || tState.destroyed) return;
          const evs = Array.isArray(j.events) ? j.events : (Array.isArray(j) ? j : []);
          let changed = false;
          for (const ev of evs) {
            if (ev && typeof ev.seq === "number" && ev.seq > tState.lastSeq) tState.lastSeq = ev.seq;
            const txt = ev && (ev.text || ev.data || ev.output || ev.line || ev.message);
            if (txt) { appendLine(txt); changed = true; }
          }
          if (changed) {
            const outEl = body.querySelector("#oawTermOut");
            if (outEl) { outEl.textContent = tState.logLines.join("\n"); outEl.scrollTop = outEl.scrollHeight; }
          }
        })
        .catch(function () {});
    };

    const fetchSessions = function () {
      return fetch(AWSH_URL + "/sessions", { headers: headers(false) })
        .then(function (r) {
          if (r.status === 401 || r.status === 403) {
            tState.needToken = true;
            tState.err = "";
            renderTerm();
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then(function (j) {
          if (!j || tState.destroyed) return;
          tState.needToken = false;
          tState.err = "";
          const list = Array.isArray(j.sessions) ? j.sessions : (Array.isArray(j) ? j : []);
          tState.sessions = list;
          if (!tState.activeSid && list.length) {
            tState.activeSid = String(list[0].id || list[0].session_id || "");
            tState.lastSeq = 0;
            tState.logLines = [];
          }
          renderTerm();
          pollEvents();
        })
        .catch(function () {});
    };

    const probeLocal = function () {
      tState.err = "";
      fetch(AWDK_URL + "/health", { headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          tState.awdkUp = Boolean(j);
          tState.awdkVer = (j && j.version) ? ("v" + j.version) : "";
          renderTerm();
        })
        .catch(function () { tState.awdkUp = false; renderTerm(); });

      fetch(AWSH_URL + "/health", { headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          tState.awshUp = Boolean(j && j.ok);
          tState.harnesses = (j && Array.isArray(j.harnesses_installed)) ? j.harnesses_installed : [];
          renderTerm();
          if (tState.awshUp) fetchSessions();
        })
        .catch(function () { tState.awshUp = false; renderTerm(); });
    };

    const spawnSession = function (harness, initialCmd) {
      tState.err = "";
      return fetch(AWSH_URL + "/sessions", {
        method: "POST",
        headers: headers(true),
        body: JSON.stringify({ harness: harness || "terminal" }),
      })
        .then(function (r) {
          if (r.status === 401 || r.status === 403) { tState.needToken = true; renderTerm(); return null; }
          return r.json().catch(function () { return null; });
        })
        .then(function (j) {
          if (!j || tState.destroyed) return null;
          const sid = String(j.id || j.session_id || (j.session && j.session.id) || "");
          if (sid) {
            tState.activeSid = sid;
            tState.lastSeq = 0;
            tState.logLines = ["[spawned " + (harness || "terminal") + " session " + sid + "]"];
            fetchSessions().then(function () {
              if (initialCmd) sendCmd(initialCmd);
            });
            return sid;
          }
          tState.err = (j && (j.detail || j.error)) || "Could not spawn session.";
          renderTerm();
          return null;
        })
        .catch(function () { tState.err = "Failed to reach local awsh (:8362)."; renderTerm(); return null; });
    };

    const sendCmd = function (cmd) {
      const text = String(cmd || "").trim();
      if (!text) return;
      if (!tState.activeSid) {
        spawnSession("terminal", text);
        return;
      }
      appendLine("$ " + text);
      renderTerm();
      fetch(AWSH_URL + "/sessions/" + encodeURIComponent(tState.activeSid) + "/submit", {
        method: "POST",
        headers: headers(true),
        body: JSON.stringify({ text: text }),
      })
        .then(function (r) {
          if (!r.ok) tState.err = "Submit returned HTTP " + r.status;
          setTimeout(pollEvents, 350);
        })
        .catch(function () { tState.err = "Could not send command to awsh."; renderTerm(); });
    };

    const onClick = function (ev) {
      const b = ev.target.closest("[data-tact]");
      if (!b) return;
      const act = b.getAttribute("data-tact");
      if (act === "eng") {
        tState.engine = b.getAttribute("data-eng") || "awsh";
        renderTerm();
      } else if (act === "refresh") {
        probeLocal();
      } else if (act === "tokbox") {
        tState.showTokenBox = !tState.showTokenBox;
        renderTerm();
        if (tState.showTokenBox) {
          const ti = body.querySelector('.wb-term-tokbar input[name="t_tok"]');
          if (ti) setTimeout(function () { ti.focus(); }, 10);
        }
      } else if (act === "tokclear") {
        setTok("");
        tState.showTokenBox = false;
        probeLocal();
      } else if (act === "tokfile") {
        const fi = body.querySelector("#oawTokFileIn");
        if (fi) {
          fi.onchange = function () {
            const f = fi.files && fi.files[0];
            if (!f) return;
            const rd = new FileReader();
            rd.onload = function () {
              const v = String(rd.result || "").trim();
              if (v) {
                setTok(v);
                tState.showTokenBox = false;
                tState.needToken = false;
                tState.err = "";
                fetchSessions();
              }
            };
            rd.readAsText(f);
          };
          fi.click();
        }
      } else if (act === "selsess") {
        tState.activeSid = b.getAttribute("data-sid") || "";
        tState.lastSeq = 0;
        tState.logLines = [];
        renderTerm();
        pollEvents();
      } else if (act === "spawn") {
        spawnSession(b.getAttribute("data-h") || "terminal");
      } else if (act === "int" && tState.activeSid) {
        fetch(AWSH_URL + "/sessions/" + encodeURIComponent(tState.activeSid) + "/interrupt", { method: "POST", headers: headers(false) }).catch(function () {});
        appendLine("^C");
        renderTerm();
      } else if (act === "kill" && tState.activeSid) {
        const sid = tState.activeSid;
        tState.activeSid = "";
        tState.logLines = [];
        fetch(AWSH_URL + "/sessions/" + encodeURIComponent(sid), { method: "DELETE", headers: headers(false) }).then(fetchSessions).catch(fetchSessions);
      }
    };
    const onSubmit = function (ev) {
      const fm = ev.target.closest("[data-tform]");
      if (!fm) return;
      ev.preventDefault();
      const k = fm.getAttribute("data-tform");
      if (k === "tok") {
        const inp = fm.querySelector('input[name="t_tok"]');
        setTok(inp ? inp.value.trim() : "");
        tState.showTokenBox = false;
        tState.needToken = false;
        probeLocal();
      } else if (k === "cmd") {
        const inp = fm.querySelector('input[name="t_cmd"]');
        const v = inp ? inp.value : "";
        if (inp) inp.value = "";
        sendCmd(v);
      }
    };

    body.addEventListener("click", onClick);
    body.addEventListener("submit", onSubmit);
    tState.pollTimer = setInterval(pollEvents, 1400);
    st.cleanupFn = function () {
      tState.destroyed = true;
      if (tState.pollTimer) clearInterval(tState.pollTimer);
      body.removeEventListener("click", onClick);
      body.removeEventListener("submit", onSubmit);
    };
    renderTerm();
    probeLocal();
  }

  function mountRemoteControlTab(body, tab) {
    const c = st.ctx || {};
    const slug = String((tab && tab.slug) || c.slug || c.spaceSlug || "openaw").toLowerCase();
    const nState = { awdk: null, awsh: null, destroyed: false };

    body.innerHTML =
      '<div class="wb-rc-wrap">' +
        '<div class="wb-rc-in">' +
          '<div class="wb-rc-hd"><h2>Remote Control</h2><div style="display:flex;gap:6px"><button type="button" class="wb-term-btn" data-rcact="refresh" title="Refresh">↻</button><button type="button" class="wb-term-btn pri" data-3connectmodal="1">+ Connect Machine</button></div></div>' +
          '<div class="wb-rc-list" id="oawRcLocalList"></div>' +
          '<div id="oawRcDevMount" style="margin-top:14px"></div>' +
        '</div>' +
      '</div>';

    const localListEl = body.querySelector("#oawRcLocalList");
    const devMountEl = body.querySelector("#oawRcDevMount");
    const renderLocal = function () {
      if (nState.destroyed || !localListEl || !localListEl.isConnected) return;
      const rows = [
        {
          name: "This PC · awdk Daemon (:8099)",
          online: Boolean(nState.awdk && nState.awdk.ok),
          meta: (nState.awdk && nState.awdk.version) ? ("v" + nState.awdk.version) : "127.0.0.1:8099",
          act: "term",
        },
        {
          name: "This PC · awsh Harness (:8362)",
          online: Boolean(nState.awsh && nState.awsh.ok),
          meta: (nState.awsh && typeof nState.awsh.sessions === "number") ? (nState.awsh.sessions + " sessions") : "127.0.0.1:8362",
          act: "term",
        },
      ];
      localListEl.innerHTML = rows.map(function (r) {
        return '<button type="button" class="wb-rc-row" data-rcact="' + r.act + '">' +
          '<div class="wb-rc-main">' +
            '<b>' + esc(r.name) + '</b>' +
            '<span class="wb-rc-st"><span class="wb-term-dot ' + (r.online ? 'ok' : 'off') + '"></span>' + (r.online ? 'Online' : 'Offline') + '</span>' +
          '</div>' +
          '<span class="wb-rc-meta">' + esc(r.meta) + '</span>' +
        '</button>';
      }).join("");
    };

    const probe = function () {
      fetch("http://127.0.0.1:8099/health", { headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { nState.awdk = j ? { ok: true, version: j.version || "" } : { ok: false }; renderLocal(); })
        .catch(function () { nState.awdk = { ok: false }; renderLocal(); });
      fetch("http://127.0.0.1:8362/health", { headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { nState.awsh = (j && j.ok) ? { ok: true, sessions: j.sessions || 0 } : { ok: false }; renderLocal(); })
        .catch(function () { nState.awsh = { ok: false }; renderLocal(); });
    };

    const mountCodeMesh = function () {
      if (nState.destroyed || !devMountEl || !devMountEl.isConnected) return;
      if (global.OpenAWDevPanel && typeof global.OpenAWDevPanel.mount === "function") {
        global.OpenAWDevPanel.mount(devMountEl, slug, {
          projectName: "Remote Control",
          signedIn: Boolean(c.signedIn),
          initialTab: (tab && tab.initialTab) || "devices",
          mode: "remote",
        });
      } else if (typeof c.ensureLazy === "function") {
        devMountEl.innerHTML = '<div class="wb-empty">Loading Devices, Meshes &amp; Code…</div>';
        c.ensureLazy("dev", mountCodeMesh);
      }
    };

    const onRcClick = function (ev) {
      const b = ev.target.closest("[data-rcact]");
      if (!b) return;
      const a = b.getAttribute("data-rcact");
      if (a === "refresh") { probe(); mountCodeMesh(); }
      else if (a === "term" && global.OpenAWWorkbench) global.OpenAWWorkbench.openTerminal();
    };
    body.addEventListener("click", onRcClick);
    st.cleanupFn = function () { nState.destroyed = true; body.removeEventListener("click", onRcClick); };
    renderLocal();
    probe();
    mountCodeMesh();
  }

  function renderBody(force) {
    if (!st.el) return;
    const body = st.el.querySelector("#oawWbBody");
    if (!body) return;
    const tab = activeTab();
    if (!tab) return;
    const key = tab.id + "|" + tab.kind + "|" + (tab.slug || "") + "|" + (tab.agentId || "") + "|" + (tab.peer || "") + "|" + (tab.a2aId || "") + "|" + (tab.initialTab || "") + "|" + (tab.url || "") + "|" + (st.wide ? "W" : "N");
    if (!force && tab.kind !== "newtab" && st.mountedKey === key) return;
    runCleanup();
    st.mountedKey = key;
    mountTabSurface(body, tab);
  }

  /* =====================================================================
   * PERSISTENT CONDENSED ANTIGRAVITY CHAT BAR (GOES EVERYWHERE!)
   * ===================================================================== */
  let globalBarEl = null;
  let gMode = "ask";
  let gAddOpen = false;
  let gModeOpen = false;
  const G_IC = {
    clip: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
    folder: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    at: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>',
    slash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="9" y1="15" x2="15" y2="9"/></svg>',
    spark: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 12l-6.1 3.2L12 21l-1.9-5.8L4 12l6.1-3.2L12 3z"/></svg>',
    swarm: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    shield: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  };
  const G_MODES = {
    ask: { ic: G_IC.spark, lbl: "Ask", sub: "Direct answers & search" },
    research: { ic: IC.search, lbl: "Research", sub: "Multi-source synthesis" },
    swarm: { ic: G_IC.swarm, lbl: "Swarm", sub: "Multi-agent team" },
    build: { ic: IC.code, lbl: "Build App", sub: "Live web app builder" },
    agent: { ic: IC.agents, lbl: "Agent", sub: "Autonomous A2A twins" },
  };

  function closeGlobalMenus() {
    gAddOpen = false;
    gModeOpen = false;
    if (!globalBarEl) return;
    const ap = globalBarEl.querySelector("#oawGAddPop");
    const mp = globalBarEl.querySelector("#oawGModePop");
    if (ap) ap.hidden = true;
    if (mp) mp.hidden = true;
  }

  function renderGlobalBarHtml() {
    const c = st.ctx || {};
    const cm = G_MODES[gMode] || G_MODES.ask;
    const wsHint = c.inWorkspace && c.spaceName ? (" in " + c.spaceName) : "";
    const wsSlug = String(c.spaceSlug || "workspace");
    return '<form class="oaw-gbar-box" id="oawGBarForm" autocomplete="off">' +
      '<input type="text" id="oawGBarIn" class="oaw-gbar-in" placeholder="Ask anything' + esc(wsHint) + ', @ to mention, / for actions" aria-label="Ask anything">' +
      '<div class="oaw-gbar-row">' +
        '<div class="oaw3-ag-wrap">' +
          '<button type="button" class="oaw3-ag-plus' + (gAddOpen ? " on" : "") + '" data-gbact="addmenu" title="Add Context" aria-label="Add Context">+</button>' +
          '<div class="oaw3-ag-pop" id="oawGAddPop"' + (gAddOpen ? '' : ' hidden') + '>' +
            '<div class="oaw3-ag-pop-hd">Add Context</div>' +
            '<button type="button" class="oaw3-ag-it" data-gbqa="attach"><span class="oaw3-ag-it-ic">' + G_IC.clip + '</span><span class="oaw3-ag-it-txt"><b>Files</b></span></button>' +
            '<button type="button" class="oaw3-ag-it" data-gbins="@' + esc(wsSlug) + ' "><span class="oaw3-ag-it-ic">' + G_IC.folder + '</span><span class="oaw3-ag-it-txt"><b>Workspace</b></span></button>' +
            '<button type="button" class="oaw3-ag-it" data-gbins="@"><span class="oaw3-ag-it-ic">' + G_IC.at + '</span><span class="oaw3-ag-it-txt"><b>Mentions</b></span></button>' +
            '<button type="button" class="oaw3-ag-it" data-gbins="/"><span class="oaw3-ag-it-ic">' + G_IC.slash + '</span><span class="oaw3-ag-it-txt"><b>Actions</b></span></button>' +
            '<button type="button" class="oaw3-ag-it" data-gbqa="browser"><span class="oaw3-ag-it-ic">' + IC.browser + '</span><span class="oaw3-ag-it-txt"><b>Browser</b></span></button>' +
          '</div>' +
        '</div>' +
        '<div class="oaw3-ag-wrap">' +
          '<button type="button" class="oaw3-ag-trig' + (gModeOpen ? " on" : "") + '" data-gbact="modemenu" title="Switch mode"><span style="display:inline-flex">' + cm.ic + '</span><span>' + esc(cm.lbl) + '</span><span style="opacity:.55;font-size:10px">▾</span></button>' +
          '<div class="oaw3-ag-pop" id="oawGModePop"' + (gModeOpen ? '' : ' hidden') + '>' +
            '<div class="oaw3-ag-pop-hd">Mode</div>' +
            (gMode === "swarm" ? ["ask", "research", "swarm", "build", "agent"] : ["ask", "research", "build", "agent"]).map(function (mk) {
              const mm = G_MODES[mk];
              const on = mk === gMode;
              return '<button type="button" class="oaw3-ag-it' + (on ? " on" : "") + '" data-gbmode="' + mk + '"><span class="oaw3-ag-it-ic">' + mm.ic + '</span><span class="oaw3-ag-it-txt"><b>' + esc(mm.lbl) + '</b><small>' + esc(mm.sub) + '</small></span>' + (on ? '<span class="oaw3-ag-it-chk">✓</span>' : '') + '</button>';
            }).join("") +
          '</div>' +
        '</div>' +
        '<span style="flex:1"></span>' +
        '<button type="button" class="oaw3-ag-trig oaw3-ag-trig-dim" data-gbqa="options" title="Compute &amp; Model Options"><span style="display:inline-flex">' + G_IC.shield + '</span><span>Cloud</span></button>' +
        '<button type="submit" class="oaw3-go-circle" title="Send" aria-label="Send"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></button>' +
      '</div>' +
    '</form>';
  }

  function syncGlobalChatBar() {
    const c = st.ctx || {};
    const vk = c.viewKind || "ask";
    const curTab = activeTab();
    const wideNative = Boolean(st.wide && curTab && (curTab.kind === "sideq" || curTab.kind === "newtab" || curTab.kind === "messenger" || curTab.kind === "os" || curTab.kind === "terminal" || curTab.kind === "nodes" || curTab.kind === "workspaces" || curTab.kind === "docs" || curTab.kind === "tasks" || curTab.kind === "apps"));
    const hideBar = wideNative || (!st.wide && (vk === "ask" || vk === "ws-chat" || vk === "ws-os" || vk === "messenger"));
    const host = st.wide ? st.el : document.getElementById("main");
    if (!host || hideBar) {
      if (globalBarEl) globalBarEl.hidden = true;
      document.body.classList.remove("oaw-gbar-on");
      return;
    }
    if (!globalBarEl) {
      globalBarEl = document.createElement("div");
      globalBarEl.id = "oawGlobalChatBar";
      globalBarEl.className = "oaw-gbar";
      globalBarEl.addEventListener("click", function (ev) {
        const b = ev.target.closest("button");
        if (!b) return;
        if (b.getAttribute("data-gbact") === "addmenu") {
          ev.stopPropagation();
          gAddOpen = !gAddOpen;
          gModeOpen = false;
          globalBarEl.innerHTML = renderGlobalBarHtml();
        } else if (b.getAttribute("data-gbact") === "modemenu") {
          ev.stopPropagation();
          gModeOpen = !gModeOpen;
          gAddOpen = false;
          globalBarEl.innerHTML = renderGlobalBarHtml();
        } else if (b.hasAttribute("data-gbmode")) {
          gMode = b.getAttribute("data-gbmode") || "ask";
          gModeOpen = false;
          globalBarEl.innerHTML = renderGlobalBarHtml();
          const qi = globalBarEl.querySelector("#oawGBarIn");
          if (qi) qi.focus();
        } else if (b.hasAttribute("data-gbsay")) {
          const say = b.getAttribute("data-gbsay") || "";
          closeGlobalMenus();
          if (say && st.ctx && typeof st.ctx.onAsk === "function") st.ctx.onAsk(say, { mode: gMode });
        } else if (b.hasAttribute("data-gbins")) {
          const ins = b.getAttribute("data-gbins") || "";
          closeGlobalMenus();
          const qi = globalBarEl.querySelector("#oawGBarIn");
          if (qi) {
            qi.value = (qi.value ? (qi.value + (/\s$/.test(qi.value) ? "" : " ")) : "") + ins;
            qi.focus();
          }
        } else if (b.hasAttribute("data-gbqa")) {
          const qa = b.getAttribute("data-gbqa") || "";
          closeGlobalMenus();
          if (qa === "browser") {
            addTab({ kind: "browser", title: "Browser" });
          } else if (st.ctx && typeof st.ctx.onQuickAction === "function") {
            st.ctx.onQuickAction(qa);
          }
        }
      });
      globalBarEl.addEventListener("submit", function (ev) {
        ev.preventDefault();
        const inp = globalBarEl.querySelector("#oawGBarIn");
        const q = inp ? String(inp.value || "").trim() : "";
        if (!q) return;
        inp.value = "";
        closeGlobalMenus();
        if (st.wide) { st.wide = false; saveState(); syncBodyClasses(); }
        if (st.ctx && typeof st.ctx.onAsk === "function") st.ctx.onAsk(q, { mode: gMode });
      });
      document.addEventListener("click", function (ev) {
        if ((gAddOpen || gModeOpen) && globalBarEl && !globalBarEl.contains(ev.target)) closeGlobalMenus();
      });
      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape" && (gAddOpen || gModeOpen)) closeGlobalMenus();
      });
    }
    if (globalBarEl.parentElement !== host) host.appendChild(globalBarEl);
    const activeVal = (globalBarEl.querySelector("#oawGBarIn") || {}).value || "";
    const wasFocused = document.activeElement && globalBarEl.contains(document.activeElement);
    globalBarEl.hidden = false;
    document.body.classList.add("oaw-gbar-on");
    if (!wasFocused) {
      globalBarEl.innerHTML = renderGlobalBarHtml();
      const ni = globalBarEl.querySelector("#oawGBarIn");
      if (ni && activeVal) ni.value = activeVal;
    }
  }

  let lastWbSig = "";
  function notifyWbChange() {
    const cur = (st.open && !isSuppressed()) ? activeTab() : null;
    const sig = cur ? (cur.id + ":" + cur.kind + ":" + (cur.slug || "") + ":" + (cur.channel || "") + ":" + (cur.isHome ? "h" : "s")) : "closed";
    if (sig === lastWbSig) return;
    lastWbSig = sig;
    try { global.dispatchEvent(new CustomEvent("openaw:wb-change")); } catch (_) {}
  }

  function renderAll(force) {
    ensureEl();
    ensureSideResizer();
    syncBodyClasses();
    if (st.open && !isSuppressed()) {
      renderTabsBar();
      renderBody(force);
      maybeFetchA2a();
    } else {
      runCleanup();
      st.mountedKey = "";
    }
    syncGlobalChatBar();
    ensureInnerResizers();
    notifyWbChange();
  }

  global.addEventListener("resize", function () {
    syncBodyClasses();
    syncGlobalChatBar();
  }, { passive: true });

  function addTab(spec) {
    const wasClosed = !st.open;
    const rawKind = (spec && spec.kind) || "newtab";
    const wantKind = rawKind === "dev" ? "nodes" : rawKind;
    if (rawKind === "dev") {
      spec = Object.assign({}, spec, { kind: "nodes", title: "Remote Control", initialTab: (spec && spec.initialTab) || "devices" });
    }
    if (wantKind === "messenger" || wantKind === "a2a") {
      const reuseM = st.tabs.find(function (x) { return x && (x.kind === "messenger" || x.kind === "a2a"); });
      if (reuseM) {
        reuseM.kind = wantKind;
        reuseM.title = (spec && spec.title) || (wantKind === "a2a" ? "A2A Agent Threads" : "Messenger");
        reuseM.slug = (spec && spec.slug) || (wantKind === "a2a" ? ((st.ctx && st.ctx.spaceSlug) || "") : "");
        reuseM.a2aScope = (spec && spec.a2aScope) || (wantKind === "a2a" && reuseM.slug ? "workspace" : "all");
        reuseM.peer = (spec && spec.peer) || "";
        reuseM.a2aId = (spec && spec.a2aId) || "";
        reuseM.initialTab = (spec && spec.initialTab) || (wantKind === "a2a" ? "agents" : "chats");
        st.activeId = reuseM.id;
        st.open = true;
        if (wasClosed) st.wide = false;
        saveState();
        renderAll(true);
        return;
      }
    }
    if (wantKind === "space") {
      const wantSlug = String((spec && spec.slug) || (st.ctx && st.ctx.spaceSlug) || "openaw").toLowerCase();
      const reuseS = st.tabs.find(function (x) { return x && x.kind === "space" && String(x.slug || "").toLowerCase() === wantSlug; });
      if (reuseS) {
        if (spec && spec.channel) reuseS.channel = spec.channel;
        else if (!reuseS.channel) reuseS.channel = "updates";
        if (spec && spec.threadId !== undefined) reuseS.threadId = String(spec.threadId || "");
        if (spec && spec.isHome !== undefined) reuseS.isHome = Boolean(spec.isHome);
        if (spec && spec.title) reuseS.title = spec.title;
        st.activeId = reuseS.id;
        st.open = true;
        if (wasClosed) st.wide = false;
        saveState();
        renderAll(true);
        return;
      }
    }
    if (wantKind === "workforce_agent") {
      const wantAgent = String((spec && spec.agentId) || "").toLowerCase();
      const wantSlug = String((spec && spec.slug) || (st.ctx && st.ctx.spaceSlug) || "openaw").toLowerCase();
      const reuseWf = st.tabs.find(function (x) {
        return x && x.kind === "workforce_agent" && String(x.agentId || "").toLowerCase() === wantAgent && String(x.slug || "").toLowerCase() === wantSlug;
      });
      if (reuseWf) {
        st.activeId = reuseWf.id;
        st.open = true;
        if (wasClosed) st.wide = false;
        saveState();
        renderAll(true);
        return;
      }
    }
    if (wantKind === "workforce_hire") {
      const reuseHire = st.tabs.find(function (x) { return x && x.kind === "workforce_hire"; });
      if (reuseHire) {
        if (spec && spec.slug) reuseHire.slug = spec.slug;
        st.activeId = reuseHire.id;
        st.open = true;
        if (wasClosed) st.wide = false;
        saveState();
        renderAll(true);
        return;
      }
    }
    if (wantKind === "terminal" || wantKind === "nodes" || wantKind === "docs" || wantKind === "tasks" || wantKind === "apps" || wantKind === "workspaces" || wantKind === "dev" || wantKind === "os" || wantKind === "mail" || wantKind === "automations" || wantKind === "artifact" || wantKind === "onboarding" || wantKind === "chatter") {
      const reuse = st.tabs.find(function (x) { return x && x.kind === wantKind && (!spec || !spec.slug || !x.slug || x.slug === spec.slug); });
      if (reuse) {
        if (spec && spec.initialTab) reuse.initialTab = spec.initialTab;
        if (spec && spec.title) reuse.title = spec.title;
        if (spec && spec.artifactId !== undefined) reuse.artifactId = spec.artifactId;
        if (spec && spec.openSources !== undefined) reuse.openSources = Boolean(spec.openSources);
        if (spec && spec.prefillPrompt !== undefined) reuse.prefillPrompt = spec.prefillPrompt;
        st.activeId = reuse.id;
        st.open = true;
        if (wasClosed) st.wide = false;
        saveState();
        renderAll(true);
        return;
      }
    }
    const t = Object.assign({ id: newTabId(), kind: "newtab", title: "New Tab", slug: (st.ctx && st.ctx.spaceSlug) || "" }, spec || {});
    if (t.kind === "space" && !t.channel) t.channel = "updates";
    st.tabs.push(t);
    if (st.tabs.length > 10) st.tabs.shift();
    st.activeId = t.id;
    st.open = true;
    if (wasClosed) st.wide = false;
    st.query = "";
    saveState();
    renderAll(true);
    if (t.kind === "newtab" && st.el) {
      const inp = st.el.querySelector(".wb-search-inp");
      if (inp) setTimeout(function () { inp.focus(); }, 10);
    }
  }

  function replaceActiveTab(spec) {
    const cur = activeTab();
    if (!cur) { addTab(spec); return; }
    Object.assign(cur, { slug: (st.ctx && st.ctx.spaceSlug) || "", url: "", peer: "", a2aId: "" }, spec || {});
    st.query = "";
    saveState();
    renderAll(true);
  }

  function closeTab(id) {
    const idx = st.tabs.findIndex(function (t) { return t.id === id; });
    if (idx < 0) return;
    if (st.tabs.length === 1) {
      st.tabs[0] = { id: newTabId(), kind: "newtab", title: "New Tab" };
      st.activeId = st.tabs[0].id;
    } else {
      st.tabs.splice(idx, 1);
      if (st.activeId === id) {
        st.activeId = st.tabs[Math.max(0, idx - 1)].id;
      }
    }
    saveState();
    renderAll(true);
  }

  function handleSearchSubmit(raw) {
    const s = String(raw || "").trim();
    if (!s) return;
    if (/^https?:\/\//i.test(s) || (s.startsWith("/") && !s.startsWith("//"))) {
      replaceActiveTab({ kind: "url", title: s.replace(/^https?:\/\//i, "").slice(0, 24), url: s });
      return;
    }
    const low = s.toLowerCase();
    const hitTool = LAUNCH_CATALOG.find(function (it) {
      return (it.title + " " + it.keys).toLowerCase().includes(low);
    });
    if (hitTool) {
      replaceActiveTab({ kind: hitTool.kind, title: hitTool.title });
      return;
    }
    const hitWs = (st.ctx.projects || []).find(function (p) {
      return p && ((p.n || "").toLowerCase().includes(low) || (p.slug || "").toLowerCase().includes(low));
    });
    if (hitWs && typeof st.ctx.onOpenProject === "function") {
      st.ctx.onOpenProject(hitWs.n);
      st.query = "";
      renderBody(true);
      return;
    }
    if (typeof st.ctx.onAsk === "function") {
      st.wide = false;
      saveState();
      syncBodyClasses();
      st.ctx.onAsk(s);
    }
  }

  function ensureEl() {
    if (st.el && st.el.isConnected) return st.el;
    let el = document.getElementById("oawWorkbench");
    if (!el) {
      const app = document.querySelector(".app");
      if (!app) return null;
      el = document.createElement("aside");
      el.id = "oawWorkbench";
      el.className = "oaw-wb";
      el.setAttribute("aria-label", "Workbench");
      app.appendChild(el);
    }
    if (!el.querySelector("#oawWbTabs")) {
      el.innerHTML = '<div class="wb-resizer" id="oawWbResize" title="Drag to resize Monitor 1 / Monitor 2" aria-hidden="true"></div><header class="wb-tabs" id="oawWbTabs"></header><div class="wb-body" id="oawWbBody"></div>';
    }
    st.el = el;
    if (!st.bound) {
      st.bound = true;
      const resizer = el.querySelector("#oawWbResize");
      if (resizer) {
        bindSplitResizer(resizer, {
          bodyClass: "oaw-wb-resizing",
          canDrag: function () { return !st.wide && (global.innerWidth || 1280) >= 641; },
          onDrag: function (clientX) {
            const w = clampWbWidth((global.innerWidth || 1280) - clientX);
            st.customWidth = w;
            document.documentElement.style.setProperty("--oaw-wb-w", w + "px");
            document.body.classList.remove("oaw-wb-overview");
          },
          onEnd: function () {
            if (st.customWidth) {
              try { localStorage.setItem("openaw.wb.w", String(st.customWidth)); } catch (_) {}
            }
          },
          onReset: function () {
            st.customWidth = 0;
            try { localStorage.removeItem("openaw.wb.w"); } catch (_) {}
            syncBodyClasses();
          },
        });
      }
      el.addEventListener("click", function (e) {
        const connBtn = e.target.closest("[data-3connectmodal]");
        if (connBtn) {
          e.preventDefault();
          e.stopPropagation();
          if (global.OpenAW3Pane && typeof global.OpenAW3Pane.openConnectModal === "function") {
            global.OpenAW3Pane.openConnectModal(connBtn.getAttribute("data-3connecttab") || "");
          }
          return;
        }
        const instBtn = e.target.closest("[data-3installmodal]");
        if (instBtn) {
          e.preventDefault();
          e.stopPropagation();
          if (global.OpenAW3Pane && typeof global.OpenAW3Pane.openInstallModal === "function") {
            global.OpenAW3Pane.openInstallModal();
          }
          return;
        }
        const btn = e.target.closest("[data-wbact]");
        if (!btn) return;
        const act = btn.getAttribute("data-wbact");
        if (act === "add") {
          const existingNew = st.tabs.find(function (t) { return t && t.kind === "newtab"; });
          if (existingNew) {
            st.activeId = existingNew.id;
            st.open = true;
            saveState();
            renderAll(true);
            const inp = st.el && st.el.querySelector(".wb-search-inp");
            if (inp) setTimeout(function () { inp.focus(); }, 10);
          } else {
            addTab({ kind: "newtab", title: "New Tab" });
          }
        } else if (act === "sel") {
          st.activeId = btn.getAttribute("data-id") || st.activeId;
          saveState();
          renderAll(true);
        } else if (act === "close") {
          e.stopPropagation();
          closeTab(btn.getAttribute("data-id"));
        } else if (act === "wide") {
          st.wide = !st.wide;
          saveState();
          renderAll(true);
        } else if (act === "hide") {
          st.open = false;
          st.wide = false;
          runCleanup();
          st.mountedKey = "";
          saveState();
          syncBodyClasses();
          notifyWbChange();
          if (typeof st.ctx.onStateChange === "function") st.ctx.onStateChange();
        } else if (act === "launch") {
          const kind = btn.getAttribute("data-kind") || "newtab";
          const title = btn.getAttribute("data-title") || kind;
          if (kind === "sideq") {
            replaceActiveTab({ kind: "sideq", title: "New Side Question", messages: [] });
            const sqIn = st.el && st.el.querySelector('input[name="sq_q"]');
            if (sqIn) setTimeout(function () { sqIn.focus(); }, 15);
            return;
          }
          replaceActiveTab({ kind: kind, title: title });
        } else if (act === "toggle-nt-plugins") {
          ntPluginsOpen = !ntPluginsOpen;
          ntCustOpen = false;
          renderBody(true);
        } else if (act === "toggle-nt-cust") {
          e.stopPropagation();
          ntCustOpen = !ntCustOpen;
          renderBody(true);
        } else if (act === "toggle-sec-vis") {
          e.stopPropagation();
          const sk = btn.getAttribute("data-sec");
          if (sk && Object.prototype.hasOwnProperty.call(ovSecs, sk)) {
            ovSecs[sk] = !ovSecs[sk];
            saveOvSecs();
            renderBody(true);
          }
        } else if (act === "toggle-nt-sec") {
          const sk = btn.getAttribute("data-sec");
          if (sk) {
            ovCollapsed[sk] = !ovCollapsed[sk];
            renderBody(true);
          }
        } else if (act === "toggle-nt-ws") {
          ovCollapsed.workspaces = !ovCollapsed.workspaces;
          renderBody(true);
        } else if (act === "reset-tab") {
          replaceActiveTab({ kind: "newtab", title: "New Tab" });
        } else if (act === "open-ws") {
          const pn = btn.getAttribute("data-p");
          const hit = (st.ctx && Array.isArray(st.ctx.projects))
            ? st.ctx.projects.find(function (p) { return p && (p.n === pn || p.slug === pn); })
            : null;
          const sl = String((hit && hit.slug) || pn || "openaw").toLowerCase().replace(/[^a-z0-9_-]/g, "");
          const nm = (hit && hit.n) || pn || sl;
          st.ctx = Object.assign({}, st.ctx, { spaceSlug: sl, spaceName: nm });
          if (global.OpenAW3Pane && typeof global.OpenAW3Pane.setWorkspace === "function") {
            try { global.OpenAW3Pane.setWorkspace(sl); } catch (_) {}
          }
          if (typeof st.ctx.onOpenProject === "function") {
            st.wide = false;
            saveState();
            st.ctx.onOpenProject(nm);
          } else {
            addTab({ kind: "workspaces", title: "Workspaces", slug: sl });
          }
        } else if (act === "open-dm") {
          const peer = btn.getAttribute("data-peer") || "";
          if (peer) replaceActiveTab({ kind: "messenger", title: "@" + peer, peer: peer });
        } else if (act === "open-artifact") {
          const aid = btn.getAttribute("data-aid") || "";
          const atitle = btn.getAttribute("data-title") || "Artifact";
          replaceActiveTab({ kind: "artifact", title: atitle, artifactId: aid });
        } else if (act === "open-a2a") {
          const tid = btn.getAttribute("data-tid") || "";
          addTab({ kind: "a2a", title: "A2A Agent Threads", a2aId: tid });
        }
      });
      el.addEventListener("input", function (e) {
        if (e.target && e.target.name === "wb_q") {
          st.query = e.target.value;
          const body = el.querySelector("#oawWbBody");
          const pos = e.target.selectionStart;
          if (body) {
            body.innerHTML = renderNewTabHtml();
            const inp2 = body.querySelector(".wb-search-inp");
            if (inp2) { inp2.focus(); try { inp2.setSelectionRange(pos, pos); } catch (_) {} }
          }
        }
      });
      el.addEventListener("submit", function (e) {
        const form = e.target.closest("[data-wbform]");
        if (!form) return;
        e.preventDefault();
        const ft = form.getAttribute("data-wbform");
        if (ft === "search") {
          handleSearchSubmit(st.query);
        } else if (ft === "sideq") {
          const inp = form.querySelector('input[name="sq_q"]');
          const q = inp ? String(inp.value || "").trim() : "";
          const tid = form.getAttribute("data-tid") || "";
          if (inp) inp.value = "";
          if (q && tid) submitSideQuestion(tid, q);
        } else if (ft === "float-ask") {
          const inp = form.querySelector('input[name="wb_ask"]');
          const q = inp ? String(inp.value || "").trim() : "";
          if (q && typeof st.ctx.onAsk === "function") {
            st.wide = false;
            saveState();
            syncBodyClasses();
            st.ctx.onAsk(q);
          }
        }
      });
    }
    return el;
  }

  /* =====================================================================
   * ADAPTIVE RIGHT-CLICK CONTEXT MENU + DRAG-TO-SELECT REGION ANNOTATOR
   * ===================================================================== */
  let ctxMenuEl = null;
  let ctxBound = false;

  function closeCtxMenu() {
    if (ctxMenuEl) {
      ctxMenuEl.hidden = true;
      ctxMenuEl.innerHTML = "";
    }
  }

  function ensureCtxMenuEl() {
    if (ctxMenuEl && ctxMenuEl.isConnected) return ctxMenuEl;
    ctxMenuEl = document.createElement("div");
    ctxMenuEl.id = "oawCtxMenu";
    ctxMenuEl.className = "wb-ctx-menu";
    ctxMenuEl.setAttribute("role", "menu");
    ctxMenuEl.hidden = true;
    document.body.appendChild(ctxMenuEl);
    ctxMenuEl.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-ctxact]");
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const act = btn.getAttribute("data-ctxact");
      const val = btn.getAttribute("data-val") || "";
      const val2 = btn.getAttribute("data-val2") || "";
      closeCtxMenu();
      const c = st.ctx || {};
      if (act === "copy") {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(val).catch(function () {});
      } else if (act === "ask") {
        if (typeof c.onAsk === "function") c.onAsk(val);
      } else if (act === "open-ws") {
        if (val && typeof c.onOpenProject === "function") c.onOpenProject(val);
      } else if (act === "wb-tab") {
        addTab({ kind: val || "newtab", title: val2 || "New Tab", slug: btn.getAttribute("data-slug") || c.spaceSlug || "" });
      } else if (act === "wb-dm") {
        addTab({ kind: "messenger", title: "@" + val, peer: val });
      } else if (act === "wb-wide") {
        st.open = true; st.wide = !st.wide; saveState(); renderAll(true);
      } else if (act === "wb-close-tab") {
        closeTab(val);
      } else if (act === "region") {
        startRegionAnnotator();
      } else if (act === "trigger") {
        const fake = document.querySelector('[data-act="' + CSS.escape(val) + '"]') ||
          (val === "account" ? document.querySelector('[data-act="theme"]') : null);
        if (fake) fake.click();
      }
    });
    return ctxMenuEl;
  }

  function startRegionAnnotator() {
    const existing = document.getElementById("oawRegionOverlay");
    if (existing) existing.remove();
    const ov = document.createElement("div");
    ov.id = "oawRegionOverlay";
    ov.className = "wb-reg-overlay";
    ov.innerHTML =
      '<div class="wb-reg-banner">Drag to select a region to comment · Esc to cancel</div>' +
      '<div class="wb-reg-box" id="oawRegBox" hidden></div>' +
      '<form class="wb-reg-pop" id="oawRegPop" hidden>' +
        '<input type="text" name="reg_note" placeholder="Leave a comment or ask AI about this region…" autocomplete="off" aria-label="Region comment">' +
        '<div class="wb-reg-pop-foot">' +
          '<button type="button" class="wb-reg-cancel" data-regcancel="1">Cancel</button>' +
          '<button type="submit" class="btn sm primary">Add Comment</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(ov);

    let sx = 0, sy = 0, dragging = false, rect = null;
    const box = ov.querySelector("#oawRegBox");
    const pop = ov.querySelector("#oawRegPop");
    const inp = pop.querySelector('input[name="reg_note"]');

    const done = function () {
      document.removeEventListener("keydown", onEsc);
      ov.remove();
    };
    const onEsc = function (ev) { if (ev.key === "Escape") done(); };
    document.addEventListener("keydown", onEsc);

    ov.addEventListener("mousedown", function (ev) {
      if (ev.target.closest("#oawRegPop")) return;
      dragging = true;
      sx = ev.clientX;
      sy = ev.clientY;
      pop.hidden = true;
      box.hidden = false;
      box.style.left = sx + "px";
      box.style.top = sy + "px";
      box.style.width = "0px";
      box.style.height = "0px";
    });
    ov.addEventListener("mousemove", function (ev) {
      if (!dragging) return;
      const x = Math.min(sx, ev.clientX);
      const y = Math.min(sy, ev.clientY);
      const w = Math.abs(ev.clientX - sx);
      const h = Math.abs(ev.clientY - sy);
      rect = { x, y, w, h };
      box.style.left = x + "px";
      box.style.top = y + "px";
      box.style.width = w + "px";
      box.style.height = h + "px";
    });
    ov.addEventListener("mouseup", function () {
      if (!dragging) return;
      dragging = false;
      if (!rect || rect.w < 16 || rect.h < 16) { box.hidden = true; return; }
      pop.hidden = false;
      pop.style.left = Math.max(12, Math.min(global.innerWidth - 356, rect.x)) + "px";
      pop.style.top = Math.min(global.innerHeight - 110, rect.y + rect.h + 10) + "px";
      setTimeout(function () { if (inp) inp.focus(); }, 10);
    });
    ov.addEventListener("click", function (ev) {
      if (ev.target.closest("[data-regcancel]")) done();
    });
    pop.addEventListener("submit", function (ev) {
      ev.preventDefault();
      const note = inp ? String(inp.value || "").trim() : "";
      if (!note) return;
      // Sample readable text inside the selected viewport region cleanly
      ov.style.pointerEvents = "none";
      const cx = rect ? Math.round(rect.x + rect.w / 2) : Math.round(global.innerWidth / 2);
      const cy = rect ? Math.round(rect.y + rect.h / 2) : Math.round(global.innerHeight / 2);
      const targetEl = document.elementFromPoint(cx, cy);
      const snippet = targetEl ? String(targetEl.innerText || targetEl.textContent || "").replace(/\s+/g, " ").trim().slice(0, 220) : "";
      const ctxPrompt = snippet
        ? ('[UI Region "' + snippet + '"] ' + note)
        : ('[Page ' + (location.pathname + location.hash) + '] ' + note);
      done();
      if (st.ctx && typeof st.ctx.onAsk === "function") {
        st.ctx.onAsk(ctxPrompt);
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ctxPrompt).catch(function () {});
      }
    });
  }

  function buildAdaptiveContextItems(target) {
    const items = [];
    const c = st.ctx || {};
    const sel = String((global.getSelection && global.getSelection().toString()) || "").trim();
    if (sel) {
      items.push({ sec: "Selection" });
      items.push({ act: "ask", val: 'Explain or help with: "' + sel.slice(0, 280) + '"', ic: IC.search, lbl: "Ask AI about selection" });
      items.push({ act: "copy", val: sel, ic: IC.docs, lbl: "Copy selection" });
    }

    const wbTabEl = target.closest(".wb-tab");
    if (wbTabEl) {
      const tid = (wbTabEl.querySelector("[data-id]") && wbTabEl.querySelector("[data-id]").getAttribute("data-id")) || "";
      items.push({ sec: "Monitor 2 Tab" });
      items.push({ act: "wb-tab", val: "newtab", val2: "New Tab", ic: IC.plus, lbl: "New Tab" });
      items.push({ act: "wb-wide", ic: IC.expand, lbl: st.wide ? "Restore 3-Pane Split" : "Expand Full Width" });
      if (tid) items.push({ act: "wb-close-tab", val: tid, ic: IC.close, lbl: "Close Tab" });
    }

    const personEl = target.closest("[data-login],[data-peer]");
    if (personEl) {
      const pl = String(personEl.getAttribute("data-login") || personEl.getAttribute("data-peer") || "").replace(/^@+/, "");
      if (pl) {
        items.push({ sec: "@" + pl });
        items.push({ act: "wb-dm", val: pl, ic: IC.chat, lbl: "Message @" + pl + " in Monitor 2" });
        items.push({ act: "copy", val: "@" + pl, ic: IC.user, lbl: "Copy @" + pl });
      }
    }

    const wsEl = target.closest('[data-act="project"][data-p]');
    if (wsEl) {
      const pn = wsEl.getAttribute("data-p") || "";
      const pObj = (c.projects || []).find(function (x) { return x && x.n === pn; });
      const sl = pObj ? String(pObj.slug || pn).toLowerCase() : pn.toLowerCase();
      items.push({ sec: pn || "Workspace" });
      items.push({ act: "open-ws", val: pn, ic: IC.ws, lbl: "Open " + pn });
      items.push({ act: "wb-tab", val: "os", val2: pn + " · OS", slug: sl, ic: IC.os, lbl: "Open Living Desktop in Monitor 2" });
      items.push({ act: "copy", val: (location.origin || "https://www.openaw.org") + "/p/" + encodeURIComponent(sl), ic: IC.ext, lbl: "Copy Workspace Link" });
    }

    const postEl = target.closest(".oaw-feed-card, .post");
    if (postEl) {
      const titleEl = postEl.querySelector(".oaw-feed-title, .ptitle");
      const ttl = titleEl ? String(titleEl.textContent || "").trim() : "";
      const bodyEl = postEl.querySelector(".oaw-feed-body, .pprev");
      const bod = bodyEl ? String(bodyEl.textContent || "").replace(/\s+/g, " ").trim().slice(0, 240) : "";
      if (ttl || bod) {
        items.push({ sec: "Post" });
        items.push({ act: "ask", val: 'Analyze and summarize this post: "' + ttl + '" — ' + bod, ic: IC.search, lbl: "Ask AI about this post" });
        items.push({ act: "copy", val: ttl + (bod ? "\n\n" + bod : ""), ic: IC.docs, lbl: "Copy Post Text" });
      }
    }

    const msgEl = target.closest(".msg, .oaw-msgr-msg");
    if (msgEl) {
      const txt = String(msgEl.innerText || "").replace(/\s+/g, " ").trim().slice(0, 280);
      if (txt) {
        items.push({ sec: "Message" });
        items.push({ act: "ask", val: 'Help me respond to this message: "' + txt + '"', ic: IC.search, lbl: "Draft reply with AI" });
        items.push({ act: "copy", val: txt, ic: IC.docs, lbl: "Copy Message" });
      }
    }

    items.push({ sec: "Quick Actions" });
    items.push({ act: "region", ic: IC.browser, lbl: "Comment on Region (Drag Box)", meta: "Annotate" });
    items.push({ act: "wb-tab", val: "sideq", val2: "New Side Question", ic: IC.sideq, lbl: "New Side Question in Monitor 2" });
    items.push({ act: "wb-tab", val: "newtab", val2: "New Tab", ic: IC.plus, lbl: "New Tab in Monitor 2" });
    items.push({ act: "wb-tab", val: "messenger", val2: "Messenger", ic: IC.chat, lbl: "Open Messenger in Monitor 2" });
    items.push({ act: "wb-tab", val: "os", val2: "AitherOS Desktop", ic: IC.os, lbl: "Open Living Desktop in Monitor 2" });
    items.push({ act: "trigger", val: "account", ic: IC.apps, lbl: "Settings & Appearance" });
    return items;
  }

  function bindAdaptiveContextMenu() {
    if (ctxBound) return;
    ctxBound = true;
    document.addEventListener("contextmenu", function (e) {
      const t = e.target;
      if (!t || t.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.shiftKey) return; // Shift+Right-click always accesses native browser menu
      e.preventDefault();
      const menu = ensureCtxMenuEl();
      const items = buildAdaptiveContextItems(t);
      let h = "";
      for (const it of items) {
        if (it.sec) {
          h += '<div class="wb-ctx-sec">' + esc(it.sec) + '</div>';
        } else {
          h += '<button type="button" class="wb-ctx-it" data-ctxact="' + esc(it.act) + '"' +
            (it.val != null ? ' data-val="' + esc(it.val) + '"' : '') +
            (it.val2 != null ? ' data-val2="' + esc(it.val2) + '"' : '') +
            (it.slug ? ' data-slug="' + esc(it.slug) + '"' : '') + '>' +
            '<span class="wb-ctx-ic" aria-hidden="true">' + (it.ic || "") + '</span>' +
            '<span class="wb-ctx-lbl">' + esc(it.lbl) + '</span>' +
            (it.meta ? '<span class="wb-ctx-meta">' + esc(it.meta) + '</span>' : '') +
          '</button>';
        }
      }
      menu.innerHTML = h;
      menu.hidden = false;
      const mw = Math.min(270, menu.offsetWidth || 250);
      const mh = Math.min(global.innerHeight - 24, menu.offsetHeight || 320);
      const left = Math.max(8, Math.min(global.innerWidth - mw - 8, e.clientX));
      const top = Math.max(8, Math.min(global.innerHeight - mh - 8, e.clientY));
      menu.style.left = left + "px";
      menu.style.top = top + "px";
    });
    document.addEventListener("click", function (e) {
      if (ctxMenuEl && !ctxMenuEl.hidden && !ctxMenuEl.contains(e.target)) closeCtxMenu();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeCtxMenu();
    });
  }
  bindAdaptiveContextMenu();

  /* =====================================================================
   * FLOATING ANTIGRAVITY OVERVIEW POPOVER (Customize + Plugins Flyout + Collapsible Sections)
   * ===================================================================== */
  let ovPopEl = null;
  let ovCustOpen = false;
  let ovPluginsOpen = false;
  let ovLastAnchor = null;

  function closeOverviewPop() {
    ovCustOpen = false;
    ovPluginsOpen = false;
    if (ovPopEl) ovPopEl.hidden = true;
  }

  function renderOverviewPopHtml() {
    const c = st.ctx || {};
    const members = Array.isArray(c.members) ? c.members : [];
    const projects = Array.isArray(c.projects) ? c.projects : [];
    const sqTabs = sideQuestionTabs();
    const custItems = OV_CUST_ITEMS;
    let h = '<div class="wb-ov-hd">' +
      '<span>Overview</span>' +
      '<div class="wb-ov-cust-wrap">' +
        '<button type="button" class="wb-ibtn' + (ovCustOpen ? ' on' : '') + '" data-ovact="toggle-cust" title="Customize Sections" aria-label="Customize Sections">' + IC.dots + '</button>' +
        (ovCustOpen
          ? '<div class="wb-ov-cust" role="menu">' +
              '<div class="wb-ov-cust-hd">Customize Sections</div>' +
              custItems.map(function (ci) {
                const on = Boolean(ovSecs[ci.k]);
                return '<button type="button" class="wb-ov-cust-it" data-ovact="toggle-sec-vis" data-sec="' + ci.k + '"><span>' + esc(ci.lbl) + '</span><span>' + (on ? '✓' : '') + '</span></button>';
              }).join("") +
            '</div>'
          : '') +
      '</div>' +
    '</div>';

    h += '<div class="wb-list">';
    h += '<button type="button" class="wb-row wb-row-byoa" data-3connectmodal="1"><span class="wb-row-ic">' + IC.agents + '</span><span class="wb-row-lbl">Connect Your Own Agent</span><span class="wb-row-meta">BYOA</span></button>';
    for (const it of contextualToolsFor(c).slice(0, 6)) {
      h += '<button type="button" class="wb-row" data-wbact="launch" data-kind="' + esc(it.kind) + '" data-title="' + esc(it.kind === "sideq" ? "New Side Question" : it.title) + '"><span class="wb-row-ic">' + it.ic + '</span><span class="wb-row-lbl">' + esc(it.title) + '</span></button>';
    }
    h += '<div class="wb-ov-fly-wrap">' +
      '<button type="button" class="wb-row' + (ovPluginsOpen ? ' on' : '') + '" data-ovact="toggle-plugins"><span class="wb-row-ic">' + IC.plugins + '</span><span class="wb-row-lbl">Plugins</span><span class="wb-row-chev">' + IC.chevR + '</span></button>' +
      (ovPluginsOpen
        ? '<div class="wb-ov-flyout" role="menu">' +
            PLUGINS_FLYOUT.map(function (pl) {
              return '<button type="button" class="wb-row" data-wbact="launch" data-kind="' + esc(pl.kind) + '" data-title="' + esc(pl.title) + '"><span class="wb-row-ic">' + pl.ic + '</span><span class="wb-row-lbl">' + esc(pl.title) + '</span></button>';
            }).join("") +
          '</div>'
        : '') +
    '</div>';
    h += '</div>';

    const renderCollapsibleSec = function (secKey, label, count, bodyHtml) {
      const col = Boolean(ovCollapsed[secKey]);
      return '<div class="wb-sec wb-ov-sec">' +
        '<button type="button" class="wb-ov-sec-btn' + (col ? ' is-col' : '') + '" data-ovact="collapse-sec" data-sec="' + secKey + '">' +
          '<span>' + esc(label) + '</span><span class="wb-cnt">' + Number(count) + '</span><span class="wb-ov-sec-ch">' + IC.chev + '</span>' +
        '</button>' +
        (col ? '' : bodyHtml) +
      '</div>';
    };

    if (ovSecs.artifacts && (st.wsArtifacts || []).length) {
      let bh = "";
      for (const ar of st.wsArtifacts.slice(0, 4)) {
        bh += '<button type="button" class="wb-row" data-wbact="open-artifact" data-aid="' + esc(ar.id) + '" data-title="' + esc(ar.title || "Artifact") + '"><span class="wb-row-ic">' + IC.docs + '</span><span class="wb-row-lbl">' + esc(ar.title || "Artifact") + '</span></button>';
      }
      h += renderCollapsibleSec("artifacts", "Artifacts", st.wsArtifacts.length, bh);
    }
    if (ovSecs.automations && (st.wsAutomations || []).length) {
      let bh = "";
      for (const au of st.wsAutomations.slice(0, 4)) {
        bh += '<button type="button" class="wb-row" data-wbact="launch" data-kind="automations" data-title="Automations"><span class="wb-row-ic">' + IC.tasks + '</span><span class="wb-row-lbl">' + esc(au.name || "Routine") + '</span></button>';
      }
      h += renderCollapsibleSec("automations", "Automations", st.wsAutomations.length, bh);
    }
    if (ovSecs.sideq && sqTabs.length) {
      let bh = "";
      for (const sq of sqTabs.slice(0, 3)) {
        bh += '<button type="button" class="wb-row" data-wbact="sel" data-id="' + esc(sq.id) + '"><span class="wb-row-ic">' + IC.sideq + '</span><span class="wb-row-lbl">' + esc(sq.title || "New Side Question") + '</span><span class="wb-row-meta">Open</span></button>';
      }
      h += renderCollapsibleSec("sideq", "Side Questions", sqTabs.length, bh);
    }
    if (ovSecs.a2a && st.a2aTasks.length) {
      let bh = "";
      for (const tk of st.a2aTasks.slice(0, 3)) {
        const caller = tk.caller_agent_slug || (tk.caller_login ? "@" + tk.caller_login : "peer");
        const target = tk.agent_name || tk.agent_slug || (tk.metadata && (tk.metadata.agent_name || tk.metadata.agent_slug || tk.metadata.target_agent)) || tk.agent_id || "agent";
        bh += '<button type="button" class="wb-row" data-wbact="open-a2a" data-tid="' + esc(tk.id) + '"><span class="wb-row-ic">' + IC.agents + '</span><span class="wb-row-lbl">' + esc(caller + " → " + target) + '</span></button>';
      }
      h += renderCollapsibleSec("a2a", "Agents & A2A", st.a2aTasks.length, bh);
    }
    if (ovSecs.workspaces && projects.length) {
      let bh = "";
      for (const wp of projects.slice(0, 4)) {
        bh += '<button type="button" class="wb-row" data-wbact="open-ws" data-p="' + esc(wp.n) + '"><span class="wb-row-ic">' + IC.ws + '</span><span class="wb-row-lbl">' + esc(wp.n) + '</span></button>';
      }
      if (projects.length > 4) bh += '<button type="button" class="wb-ov-seeall" data-act="openworkspaceshub">See all</button>';
      h += renderCollapsibleSec("workspaces", "Workspaces", projects.length, bh);
    }
    if (ovSecs.people && members.length) {
      let bh = "";
      for (const mem of members.slice(0, 4)) {
        if (!mem.login) continue;
        bh += '<button type="button" class="wb-row" data-wbact="open-dm" data-peer="' + esc(mem.login) + '"><span class="wb-row-ic">' + IC.user + '</span><span class="wb-row-lbl">@' + esc(mem.login) + '</span></button>';
      }
      h += renderCollapsibleSec("people", "People", members.length, bh);
    }
    return h;
  }

  function toggleOverview(anchorEl) {
    if (ovPopEl && !ovPopEl.hidden) { closeOverviewPop(); return; }
    ovLastAnchor = anchorEl || ovLastAnchor;
    if (!ovPopEl) {
      ovPopEl = document.createElement("div");
      ovPopEl.id = "oawOverviewPop";
      ovPopEl.className = "wb-ov-pop";
      ovPopEl.setAttribute("role", "menu");
      document.body.appendChild(ovPopEl);
      ovPopEl.addEventListener("click", function (ev) {
        const connBtn = ev.target.closest("[data-3connectmodal]");
        if (connBtn) {
          ev.stopPropagation();
          closeOverviewPop();
          if (global.OpenAW3Pane && typeof global.OpenAW3Pane.openConnectModal === "function") {
            global.OpenAW3Pane.openConnectModal(connBtn.getAttribute("data-3connecttab") || "");
          }
          return;
        }
        const ovBtn = ev.target.closest("[data-ovact]");
        if (ovBtn) {
          ev.stopPropagation();
          const oa = ovBtn.getAttribute("data-ovact");
          if (oa === "toggle-cust") {
            ovCustOpen = !ovCustOpen;
            ovPluginsOpen = false;
            ovPopEl.innerHTML = renderOverviewPopHtml();
          } else if (oa === "toggle-sec-vis") {
            const sk = ovBtn.getAttribute("data-sec");
            if (sk && Object.prototype.hasOwnProperty.call(ovSecs, sk)) {
              ovSecs[sk] = !ovSecs[sk];
              saveOvSecs();
              ovPopEl.innerHTML = renderOverviewPopHtml();
              const t = activeTab();
              if (t && t.kind === "newtab" && st.open) renderBody(true);
            }
          } else if (oa === "toggle-plugins") {
            ovPluginsOpen = !ovPluginsOpen;
            ovCustOpen = false;
            ovPopEl.innerHTML = renderOverviewPopHtml();
          } else if (oa === "collapse-sec") {
            const sk = ovBtn.getAttribute("data-sec");
            if (sk) {
              ovCollapsed[sk] = !ovCollapsed[sk];
              ovPopEl.innerHTML = renderOverviewPopHtml();
            }
          }
          return;
        }
        const b = ev.target.closest("[data-wbact]");
        if (!b) return;
        const act = b.getAttribute("data-wbact");
        closeOverviewPop();
        if (act === "launch") {
          const kind = b.getAttribute("data-kind") || "newtab";
          const title = b.getAttribute("data-title") || kind;
          addTab({ kind: kind, title: kind === "sideq" ? "New Side Question" : title, messages: kind === "sideq" ? [] : undefined });
        } else if (act === "sel") {
          st.activeId = b.getAttribute("data-id") || st.activeId;
          st.open = true;
          saveState();
          renderAll(true);
        } else if (act === "open-ws") {
          const pn = b.getAttribute("data-p");
          const hit = (st.ctx && Array.isArray(st.ctx.projects))
            ? st.ctx.projects.find(function (p) { return p && (p.n === pn || p.slug === pn); })
            : null;
          const sl = String((hit && hit.slug) || pn || "openaw").toLowerCase().replace(/[^a-z0-9_-]/g, "");
          const nm = (hit && hit.n) || pn || sl;
          st.ctx = Object.assign({}, st.ctx, { spaceSlug: sl, spaceName: nm });
          if (global.OpenAW3Pane && typeof global.OpenAW3Pane.setWorkspace === "function") {
            try { global.OpenAW3Pane.setWorkspace(sl); } catch (_) {}
          }
          if (typeof st.ctx.onOpenProject === "function") {
            st.wide = false;
            saveState();
            st.ctx.onOpenProject(nm);
          } else {
            addTab({ kind: "workspaces", title: "Workspaces", slug: sl });
          }
        } else if (act === "open-dm") {
          const peer = b.getAttribute("data-peer") || "";
          if (peer) addTab({ kind: "messenger", title: "@" + peer, peer: peer });
        } else if (act === "open-artifact") {
          addTab({ kind: "artifact", title: b.getAttribute("data-title") || "Artifact", artifactId: b.getAttribute("data-aid") || "" });
        } else if (act === "open-a2a") {
          addTab({ kind: "a2a", title: "A2A Agent Threads", a2aId: b.getAttribute("data-tid") || "" });
        }
      });
      document.addEventListener("click", function (ev) {
        if (ovPopEl && !ovPopEl.hidden && !ovPopEl.contains(ev.target) && !ev.target.closest('[data-act="wboverview"]')) closeOverviewPop();
      });
      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape") closeOverviewPop();
      });
    }
    ovCustOpen = false;
    ovPluginsOpen = false;
    ovPopEl.innerHTML = renderOverviewPopHtml();
    ovPopEl.hidden = false;
    const rect = ovLastAnchor && ovLastAnchor.getBoundingClientRect ? ovLastAnchor.getBoundingClientRect() : { right: global.innerWidth - 20, bottom: 44 };
    const pw = 296;
    ovPopEl.style.left = Math.max(10, Math.min(global.innerWidth - pw - 10, rect.right - pw)) + "px";
    ovPopEl.style.top = Math.min(global.innerHeight - 140, rect.bottom + 6) + "px";
  }

  global.OpenAWWorkbench = {
    sync: function (ctx) {
      const prevVk = st.ctx && st.ctx.viewKind;
      const prevSlug = st.ctx && st.ctx.spaceSlug;
      const prevSignedIn = Boolean(st.ctx && st.ctx.signedIn);
      st.ctx = Object.assign({}, st.ctx, ctx || {});
      const nowSignedIn = Boolean(st.ctx && st.ctx.signedIn);
      if (st.wide && ctx && ((ctx.viewKind && prevVk && ctx.viewKind !== prevVk) || (ctx.spaceSlug && prevSlug && ctx.spaceSlug !== prevSlug))) {
        st.wide = false;
      }
      renderAll(Boolean(!prevSignedIn && nowSignedIn));
    },
    toggle: function () {
      const nowOpen = Boolean(st.open && !isSuppressed());
      st.open = !nowOpen;
      st.wide = false;
      saveState();
      renderAll(true);
    },
    toggleOverview: toggleOverview,
    setOpen: function (flag) {
      st.open = Boolean(flag);
      st.wide = false;
      saveState();
      renderAll(true);
    },
    isOpen: function () {
      return Boolean(st.open && !isSuppressed());
    },
    getActiveTab: function () {
      return (st.open && !isSuppressed()) ? activeTab() : null;
    },
    openTab: function (spec) {
      st.wide = false;
      addTab(spec);
    },
    openTerminal: function () {
      st.wide = false;
      const existing = st.tabs.find(function (t) { return t && t.kind === "terminal"; });
      if (existing) {
        st.activeId = existing.id;
        st.open = true;
        saveState();
        renderAll(true);
      } else {
        addTab({ kind: "terminal", title: "Terminal (awsh)" });
      }
    },
    askSideQuestion: function (prompt) {
      st.wide = false;
      addTab({ kind: "sideq", title: "New Side Question", messages: [] });
      const cur = activeTab();
      if (cur && prompt) submitSideQuestion(cur.id, prompt);
    },
    startRegionComment: startRegionAnnotator,
    clearUserCache: function () {
      if (typeof st.cleanupFn === "function") {
        try { st.cleanupFn(); } catch (_) {}
        st.cleanupFn = null;
      }
      st.tabs = [];
      st.activeId = "";
      st.open = false;
      st.wide = false;
      st.ctx = Object.assign({}, st.ctx, { signedIn: false, projects: [], spaceSlug: "openaw", spaceName: "openAW" });
      try { localStorage.removeItem(STORE_KEY); } catch (_) {}
      try { localStorage.removeItem("openaw.fav_spaces"); } catch (_) {}
      try { localStorage.removeItem("openaw.local_harness_token"); } catch (_) {}
      renderAll(true);
    },
  };
})(window);
