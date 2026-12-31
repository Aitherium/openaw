/* openAW Files & Vault — Aitherium Obsidian Interactive Studio
 * Exposes window.OpenAWFilesVault = { render(container, ctx) }
 * Strict CSP compliant: zero inline event handlers, zero inline styles, zero embedded script tags,
 * crisp monochrome SVGs only (zero cartoon emojis), live #21772 cognitive & twin endpoints.
 */
(function () {
  "use strict";

  var AGENT_READ_STORAGE_KEY = "openaw.agent_read_docs";

  var TABS = [
    { id: "aitherone", label: "AitherOne", icon: "doc" },
    { id: "lockbox", label: "My Lockbox", icon: "lock" },
    { id: "strata", label: "Strata Files", icon: "layers" },
    { id: "brain", label: "Agent Brain & KB", icon: "brain" },
    { id: "agents", label: "My Agents", icon: "cpu" },
    { id: "sessions", label: "Sessions", icon: "activity" },
    { id: "vault", label: "Share Vault", icon: "link" },
  ];

  var CORE_AGENTS = [
    {
      slug: "aither",
      code: "AI",
      name: "Aither",
      role: "Primary Cognitive Orchestrator",
      desc: "Unified workspace memory, GraphRAG synthesis, and multi-agent routing across every Space.",
    },
    {
      slug: "lyra",
      code: "LY",
      name: "Lyra",
      role: "Research & Evidence Verification",
      desc: "Deep web research, citation matrices, arXiv synthesis, and verified dossiers.",
    },
    {
      slug: "lyrawiki",
      code: "LW",
      name: "LyraWiki",
      role: "Living Wiki & Knowledge Curator",
      desc: "Turns raw chats, docs, and citations into linked Workspace wikis synced with AitherNexus.",
    },
    {
      slug: "demiurge",
      code: "DM",
      name: "Demiurge",
      role: "Code Forge & Verification",
      desc: "AST audits, sandboxed test runs, diff review, and autonomous PR workflows.",
    },
    {
      slug: "atlas",
      code: "AT",
      name: "Atlas",
      role: "Infrastructure & Node Mesh",
      desc: "Compute telemetry, local awnode pairing, container health, and mesh routing.",
    },
    {
      slug: "plutus",
      code: "PL",
      name: "Plutus",
      role: "Revenue, Grants & GTM Ops",
      desc: "Pipeline automation, deal rooms, grant intelligence, and headless GTM execution.",
    },
    {
      slug: "vesta",
      code: "VS",
      name: "Vesta",
      role: "Security & Governance Sentinel",
      desc: "Zero-trust policy checks, audit trails, lockbox hygiene, and permission gates.",
    },
  ];

  // Crisp monochrome 1.7px stroke SVG icons (zero cartoon emojis)
  function svgIcon(name, cls) {
    var c = "fv-ic" + (cls ? " " + cls : "");
    var paths = {
      doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
      notebook: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
      db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
      lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
      key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
      layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
      brain: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>',
      cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>',
      activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
      link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
      search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
      sync: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
      plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
      copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
      check: '<polyline points="20 6 9 17 4 12"/>',
      trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
      arrowRight: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
      arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
      ext: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
      x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
      shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
      globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    };
    return (
      '<svg class="' + c + '" viewBox="0 0 24 24" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (paths[name] || paths.doc) +
      "</svg>"
    );
  }

  var ui = {
    container: null,
    ctx: null,
    lastData: null,
    wsFilter: "all",
    query: "",
    // Inline composers & forms
    docComposerOpen: false,
    docSaving: false,
    docDraft: { slug: "", title: "", body: "" },
    strataComposerOpen: false,
    strataSaving: false,
    strataUploading: false,
    strataDraft: { slug: "", title: "", body: "" },
    uploadedFiles: [],
    // Lockbox token state
    tokenFormOpen: false,
    tokenSaving: false,
    tokenDraft: { name: "Claude Code / Cursor MCP", scopes: "read write" },
    mintedToken: null,
    revokeConfirmId: null,
    revokingId: null,
    localTokensOverride: null,
    // Lockbox encrypted secrets state
    secretFormOpen: false,
    secretSaving: false,
    secretDraft: { name: "", scope: "personal", value: "", note: "" },
    localSecretsOverride: null,
    // Exa BYOK live state
    exaStatus: null,
    exaLoading: false,
    exaSaving: false,
    exaFetchedOnce: false,
    // Cognitive / Brain live state (GET /api/workspaces/:slug/brain/connect)
    activeBrainSlug: "",
    brainCache: {},
    brainLoading: {},
    brainErrors: {},
    // Digital Twins live state (GET /api/workspaces/:slug/twins)
    activeTwinsSlug: "",
    twinsCache: {},
    twinsLoading: {},
    twinsErrors: {},
    twinFormOpen: false,
    twinSaving: false,
    twinDraft: { handle: "", display_name: "", source_runtime: "aither", mirror_mode: "digital_twin", persona_summary: "" },
    // Optimistic docs created in-session
    createdDocs: [],
    // Copy button visual feedback
    copyFlashKey: "",
    copyFlashTimer: null,
  };

  function defaultEsc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
    });
  }

  function defaultAgo(iso) {
    if (!iso) return "—";
    var ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return String(iso);
    var s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    return Math.floor(s / 86400) + "d ago";
  }

  function defaultApiFetch(method, path, body) {
    var opt = {
      method: method,
      credentials: "same-origin",
      headers: { accept: "application/json" },
    };
    if (method !== "GET") {
      opt.headers["x-openaw-csrf"] = "1";
      if (body !== undefined) {
        opt.headers["content-type"] = "application/json";
        opt.body = JSON.stringify(body);
      }
    }
    return fetch(path, opt).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (!r.ok) {
          var err = new Error((j && j.error && j.error.message) || ("Request failed (" + r.status + ")"));
          err.status = r.status;
          throw err;
        }
        return j;
      });
    });
  }

  function getHelpers() {
    var c = ui.ctx || {};
    return {
      esc: typeof c.esc === "function" ? c.esc : defaultEsc,
      ago: typeof c.ago === "function" ? c.ago : defaultAgo,
      apiFetch: typeof c.apiFetch === "function" ? c.apiFetch : defaultApiFetch,
      toast: typeof c.toast === "function" ? c.toast : function () {},
      errToast: typeof c.errToast === "function" ? c.errToast : function (e) {
        if (typeof c.toast === "function") c.toast((e && e.message) || "Request failed");
      },
    };
  }

  function loadAgentReadMap() {
    try {
      var raw = localStorage.getItem(AGENT_READ_STORAGE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveAgentReadMap(map) {
    try {
      localStorage.setItem(AGENT_READ_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function isAgentReadable(key) {
    var map = loadAgentReadMap();
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      return Boolean(map[key]);
    }
    return true;
  }

  function setAgentReadable(key, val) {
    var map = loadAgentReadMap();
    map[key] = Boolean(val);
    saveAgentReadMap(map);
  }

  function formatBytes(n) {
    var b = Number(n || 0);
    if (!Number.isFinite(b) || b <= 0) return "—";
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
    return (b / (1024 * 1024)).toFixed(1) + " MB";
  }

  function copyText(text, flashKey, label) {
    var h = getHelpers();
    var done = function () {
      ui.copyFlashKey = flashKey || "";
      if (ui.copyFlashTimer) clearTimeout(ui.copyFlashTimer);
      ui.copyFlashTimer = setTimeout(function () {
        ui.copyFlashKey = "";
        rerenderBodyOnly();
      }, 1600);
      h.toast(label || "Copied to clipboard");
      rerenderBodyOnly();
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(String(text || "")).then(done).catch(function () {
        fallbackCopy(String(text || ""), done);
      });
    } else {
      fallbackCopy(String(text || ""), done);
    }
  }

  function fallbackCopy(str, cb) {
    try {
      var ta = document.createElement("textarea");
      ta.value = str;
      ta.setAttribute("readonly", "readonly");
      ta.className = "sr-only";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      if (cb) cb();
    } catch (_) {}
  }

  function getData() {
    return (ui.ctx && ui.ctx.data) || ui.lastData || {};
  }

  function getMergedWorkspaces() {
    var c = ui.ctx || {};
    var d = getData();
    var bySlug = {};
    var list = [];

    var brainWs = (d.brain && Array.isArray(d.brain.workspaces)) ? d.brain.workspaces : [];
    for (var i = 0; i < brainWs.length; i++) {
      var w = brainWs[i];
      var sl = String(w.slug || "").toLowerCase();
      if (!sl || bySlug[sl]) continue;
      bySlug[sl] = {
        id: w.id || sl,
        slug: sl,
        name: w.name || sl,
        visibility: w.visibility || "public",
        role: w.role || "member",
        tagline: w.tagline || "",
      };
      list.push(bySlug[sl]);
    }

    var projects = Array.isArray(c.projects) ? c.projects : [];
    for (var j = 0; j < projects.length; j++) {
      var p = projects[j];
      var psl = String(p.slug || p.n || "").toLowerCase();
      if (!psl) continue;
      if (bySlug[psl]) {
        if (!bySlug[psl].tagline && p.blurb) bySlug[psl].tagline = p.blurb;
        continue;
      }
      bySlug[psl] = {
        id: p.id || psl,
        slug: psl,
        name: p.n || p.name || psl,
        visibility: p.visibility || "public",
        role: p.rawRole || p.role || "member",
        tagline: p.blurb || p.description || "",
      };
      list.push(bySlug[psl]);
    }

    return list;
  }

  function getMergedDocs() {
    var d = getData();
    var base = (d.aitherone && Array.isArray(d.aitherone.docs))
      ? d.aitherone.docs
      : ((d.strata && Array.isArray(d.strata.docs)) ? d.strata.docs : []);
    var seen = {};
    var out = [];
    var combined = ui.createdDocs.concat(base);
    for (var i = 0; i < combined.length; i++) {
      var doc = combined[i];
      if (!doc) continue;
      var k = String(doc.id || (doc.project_slug + ":" + doc.slug));
      if (seen[k]) continue;
      seen[k] = true;
      out.push(doc);
    }
    return out;
  }

  function getTokensList() {
    if (Array.isArray(ui.localTokensOverride)) return ui.localTokensOverride;
    var d = getData();
    return (d.lockbox && Array.isArray(d.lockbox.tokens)) ? d.lockbox.tokens : [];
  }

  function matchesFilters(itemSlug, textParts) {
    if (ui.wsFilter && ui.wsFilter !== "all") {
      if (String(itemSlug || "").toLowerCase() !== ui.wsFilter) return false;
    }
    var q = String(ui.query || "").trim().toLowerCase();
    if (!q) return true;
    var hay = textParts.join(" ").toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  function resolveActiveWorkspaceSlug(preferred) {
    var workspaces = getMergedWorkspaces();
    if (ui.wsFilter && ui.wsFilter !== "all") return ui.wsFilter;
    if (preferred && workspaces.some(function (w) { return w.slug === preferred; })) return preferred;
    try {
      var hashP = /[?&#]p=([\w-]+)/.exec(String(window.location.hash || window.location.search || ""));
      if (hashP && hashP[1] && workspaces.some(function (w) { return w.slug === hashP[1]; })) return hashP[1];
      var saved = localStorage.getItem("openaw.twins_ws") || localStorage.getItem("openaw.last_space") || "";
      if (saved && workspaces.some(function (w) { return w.slug === saved; })) return saved;
    } catch (_) {}
    // Prefer aitherium or first workspace that already has cached twins over generic s/openaw
    var withTwins = workspaces.find(function (w) {
      var c = ui.twinsCache && ui.twinsCache[w.slug];
      return c && Array.isArray(c.twins) && c.twins.length > 0;
    });
    if (withTwins) return withTwins.slug;
    return workspaces.length ? workspaces[0].slug : "";
  }

  function buildMcpJsonForSlug(slug) {
    return JSON.stringify(
      {
        mcpServers: (function () {
          var o = {};
          o["openaw-" + slug] = {
            url: "https://www.openaw.org/mcp?workspace=" + encodeURIComponent(slug),
            headers: {
              Authorization: "Bearer <YOUR_OPENAW_TOKEN>",
              "X-OpenAW-Workspace": slug,
            },
          };
          return o;
        })(),
      },
      null,
      2
    );
  }

  // ---------- Live Endpoint Loaders ----------
  function ensureExaStatus(force) {
    if (!force && (ui.exaLoading || ui.exaFetchedOnce)) return;
    var h = getHelpers();
    ui.exaLoading = true;
    ui.exaFetchedOnce = true;
    h.apiFetch("GET", "/api/exa/byok")
      .then(function (j) {
        ui.exaLoading = false;
        ui.exaStatus = j || { ok: true, configured: false, active_source: "none" };
        rerenderBodyOnly();
      })
      .catch(function () {
        ui.exaLoading = false;
        ui.exaStatus = { ok: false, configured: false, active_source: "none" };
        rerenderBodyOnly();
      });
  }

  function ensureBrainConnect(slug, force) {
    var s = String(slug || "").toLowerCase();
    if (!s) return;
    if (!force && (ui.brainLoading[s] || ui.brainCache[s])) return;
    var h = getHelpers();
    ui.brainLoading[s] = true;
    delete ui.brainErrors[s];
    rerenderBodyOnly();
    h.apiFetch("GET", "/api/workspaces/" + encodeURIComponent(s) + "/brain/connect")
      .then(function (j) {
        ui.brainLoading[s] = false;
        ui.brainCache[s] = j || null;
        rerenderBodyOnly();
      })
      .catch(function (err) {
        ui.brainLoading[s] = false;
        ui.brainErrors[s] = (err && err.message) || "Unable to load workspace brain";
        rerenderBodyOnly();
      });
  }

  function ensureWorkspaceTwins(slug, force) {
    var s = String(slug || "").toLowerCase();
    if (!s) return;
    if (!force && (ui.twinsLoading[s] || ui.twinsCache[s])) return;
    var h = getHelpers();
    ui.twinsLoading[s] = true;
    delete ui.twinsErrors[s];
    rerenderBodyOnly();
    h.apiFetch("GET", "/api/workspaces/" + encodeURIComponent(s) + "/twins")
      .then(function (j) {
        ui.twinsLoading[s] = false;
        ui.twinsCache[s] = j || { ok: true, workspace_slug: s, twins: [], agent_cards: [] };
        rerenderBodyOnly();
      })
      .catch(function (err) {
        ui.twinsLoading[s] = false;
        ui.twinsErrors[s] = (err && err.message) || "Unable to load mirrored digital twins";
        rerenderBodyOnly();
      });
  }

  // ---------- Tab Renderers ----------
  function renderAitherOneTab() {
    var h = getHelpers();
    var esc = h.esc;
    var ago = h.ago;
    var d = getData();
    var one = d.aitherone || {};
    var workspaces = getMergedWorkspaces();
    var allDocs = getMergedDocs();
    var allNbs = Array.isArray(one.notebooks) ? one.notebooks : [];
    var allDbs = Array.isArray(one.databases) ? one.databases : [];

    var docs = allDocs.filter(function (doc) {
      return matchesFilters(doc.project_slug, [doc.title, doc.slug, doc.project_slug, doc.project_name]);
    });
    var nbs = allNbs.filter(function (nb) {
      return matchesFilters(nb.project_slug, [nb.title, nb.description, nb.project_slug]);
    });
    var dbs = allDbs.filter(function (db) {
      return matchesFilters(db.project_slug, [db.name, db.description, db.project_slug]);
    });

    var defaultSlug = ui.docDraft.slug || (ui.wsFilter !== "all" ? ui.wsFilter : (workspaces[0] ? workspaces[0].slug : ""));

    var html = '<div class="fv-stack">';
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("doc") + ' AitherOne — Docs, Notebooks &amp; Databases</h3>';
    html += '<p class="fv-panel-desc">Create Markdown docs inline, control per-doc agent read access, and jump straight into Notebooks &amp; Structured Databases.</p></div>';
    html += '<div class="fv-actions">';
    html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-doc-composer">' + svgIcon(ui.docComposerOpen ? "x" : "plus", "fv-ic-sm") + (ui.docComposerOpen ? " Close Composer" : " New Doc") + "</button>";
    html += '<a class="fv-btn fv-btn-sm" href="/one">' + svgIcon("ext", "fv-ic-sm") + " Full AitherOne Studio</a>";
    html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="new-project">' + svgIcon("plus", "fv-ic-sm") + " New Space</button>";
    html += "</div></div>";

    if (ui.docComposerOpen) {
      html += '<form class="fv-composer" data-fv-form="new-doc">';
      html += '<div class="fv-form-row">';
      html += '<div class="fv-field"><label class="fv-label" for="fvDocSpace">Workspace</label><select id="fvDocSpace" class="fv-select" name="slug">';
      if (workspaces.length) {
        for (var wi = 0; wi < workspaces.length; wi++) {
          var w = workspaces[wi];
          html += '<option value="' + esc(w.slug) + '"' + (w.slug === defaultSlug ? " selected" : "") + ">" + esc(w.name) + " (s/" + esc(w.slug) + ")</option>";
        }
      } else {
        html += '<option value="">No workspace available</option>';
      }
      html += "</select></div>";
      html += '<div class="fv-field"><label class="fv-label" for="fvDocTitle">Document Title</label><input id="fvDocTitle" class="fv-input" type="text" name="title" value="' + esc(ui.docDraft.title) + '" placeholder="e.g. Q4 Architecture Runbook" maxlength="160" required></div>';
      html += "</div>";
      html += '<div class="fv-field"><label class="fv-label" for="fvDocBody">Markdown Body</label><textarea id="fvDocBody" class="fv-textarea" name="body" placeholder="# Summary&#10;&#10;Write workspace documentation in Markdown...">' + esc(ui.docDraft.body) + "</textarea></div>";
      html += '<div class="fv-actions">';
      html += '<button type="submit" class="fv-btn fv-btn-primary fv-btn-sm"' + (ui.docSaving || !workspaces.length ? " disabled" : "") + ">" + (ui.docSaving ? "Publishing…" : "Publish Doc") + "</button>";
      html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="toggle-doc-composer">Cancel</button>';
      html += "</div></form>";
    }

    html += '<div class="fv-sec-label"><span>Workspace Docs (' + docs.length + ')</span><span class="fv-muted">Per-doc agent access saved locally</span></div>';
    if (!docs.length) {
      html += '<div class="fv-empty"><div>No matching workspace docs yet.</div><button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-doc-composer">' + svgIcon("plus", "fv-ic-sm") + " Create your first doc</button></div>";
    } else {
      html += '<div class="fv-grid-2">';
      for (var di = 0; di < docs.length; di++) {
        var doc = docs[di];
        var docKey = "doc:" + String(doc.id || (doc.project_slug + "/" + doc.slug));
        var canRead = isAgentReadable(docKey);
        html += '<article class="fv-card">';
        html += '<div class="fv-card-top">';
        html += '<button type="button" class="fv-card-title-btn" data-fv-act="open-project" data-project="' + esc(doc.project_name || doc.project_slug) + '">' + esc(doc.title || doc.slug) + "</button>";
        html += '<span class="fv-pill ' + (canRead ? "fv-pill-cyan" : "") + '"><span class="fv-dot"></span>' + (canRead ? "Agent Read" : "Private") + "</span>";
        html += "</div>";
        html += '<div class="fv-card-meta fv-mono">s/' + esc(doc.project_slug) + " · " + esc(ago(doc.updated_at)) + "</div>";
        html += '<div class="fv-card-foot">';
        html += '<span class="fv-switch-wrap"><button type="button" class="fv-switch" role="switch" aria-checked="' + (canRead ? "true" : "false") + '" aria-label="Agents can read ' + esc(doc.title || doc.slug) + '" data-fv-act="toggle-agent-read" data-key="' + esc(docKey) + '"></button><span class="fv-switch-lbl">Agents can read</span></span>';
        html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-xs" data-fv-act="open-project" data-project="' + esc(doc.project_name || doc.project_slug) + '">Open Docs ' + svgIcon("arrowRight", "fv-ic-sm") + "</button>";
        html += "</div></article>";
      }
      html += "</div>";
    }

    html += '<div class="fv-sec-label"><span>Notebooks (' + nbs.length + ")</span></div>";
    if (!nbs.length) {
      html += '<div class="fv-empty">No notebooks in this view — launch AitherOne Studio to create interactive notebooks.</div>';
    } else {
      html += '<div class="fv-grid-2">';
      for (var ni = 0; ni < nbs.length; ni++) {
        var nb = nbs[ni];
        html += '<a class="fv-card fv-card-link" href="/one?space=' + encodeURIComponent(nb.project_slug || "") + '">';
        html += '<div class="fv-card-top"><span class="fv-card-title">' + svgIcon("notebook", "fv-ic-sm") + " " + esc(nb.title) + '</span><span class="fv-pill fv-pill-mono">s/' + esc(nb.project_slug) + "</span></div>";
        if (nb.description) html += '<div class="fv-card-meta">' + esc(nb.description) + "</div>";
        html += '<div class="fv-card-foot"><span class="fv-muted">AitherOne Notebook</span><span class="fv-pill fv-pill-cyan">Open Studio ' + svgIcon("arrowRight", "fv-ic-sm") + "</span></div>";
        html += "</a>";
      }
      html += "</div>";
    }

    html += '<div class="fv-sec-label"><span>Structured Databases (' + dbs.length + ")</span></div>";
    if (!dbs.length) {
      html += '<div class="fv-empty">No structured databases yet — create tables and views inside AitherOne Studio.</div>';
    } else {
      html += '<div class="fv-grid-2">';
      for (var bi = 0; bi < dbs.length; bi++) {
        var db = dbs[bi];
        html += '<a class="fv-card fv-card-link" href="/one?space=' + encodeURIComponent(db.project_slug || "") + '">';
        html += '<div class="fv-card-top"><span class="fv-card-title">' + svgIcon("db", "fv-ic-sm") + " " + esc(db.name) + '</span><span class="fv-pill fv-pill-mono">s/' + esc(db.project_slug) + "</span></div>";
        if (db.description) html += '<div class="fv-card-meta">' + esc(db.description) + "</div>";
        html += '<div class="fv-card-foot"><span class="fv-muted">Structured Table</span><span class="fv-pill fv-pill-cyan">Open DB ' + svgIcon("arrowRight", "fv-ic-sm") + "</span></div>";
        html += "</a>";
      }
      html += "</div>";
    }

    html += "</section></div>";
    return html;
  }

  function renderLockboxTab() {
    var h = getHelpers();
    var esc = h.esc;
    var ago = h.ago;
    var allToks = getTokensList();
    var toks = allToks.filter(function (t) {
      return matchesFilters("", [t.name, t.id, t.scopes]);
    });
    var exa = ui.exaStatus;

    var html = '<div class="fv-stack">';

    // Personal API Tokens Panel
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("key") + ' Personal API Tokens</h3>';
    html += '<p class="fv-panel-desc">Mint scoped Bearer tokens for MCP clients, IDE plugins, and automated workflows. Revoke any key instantaneously.</p></div>';
    html += '<div class="fv-actions">';
    html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-token-form">' + svgIcon(ui.tokenFormOpen ? "x" : "plus", "fv-ic-sm") + (ui.tokenFormOpen ? " Close" : " Mint API Token") + "</button>";
    html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="open-tokens">Advanced MCP Modal</button>';
    html += "</div></div>";

    if (ui.mintedToken) {
      var copiedMint = ui.copyFlashKey === "minted-token";
      html += '<div class="fv-mint-banner" role="status">';
      html += '<div class="fv-mint-head"><span>' + svgIcon("shield", "fv-ic-sm") + " Token Minted — Copy Now (Shown Once)</span>";
      html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-xs" data-fv-act="dismiss-minted">' + svgIcon("x", "fv-ic-sm") + " Dismiss</button></div>";
      html += '<div class="fv-mint-code"><span>' + esc(ui.mintedToken.token) + '</span><button type="button" class="fv-btn fv-btn-primary fv-btn-xs" data-fv-act="copy-minted">' + svgIcon(copiedMint ? "check" : "copy", "fv-ic-sm") + (copiedMint ? " Copied" : " Copy Token") + "</button></div>";
      html += '<div class="fv-muted">Scope: <span class="fv-mono">' + esc(ui.mintedToken.scopes || "read") + "</span> · Store securely in your local keychain or MCP client config.</div>";
      html += "</div>";
    }

    if (ui.tokenFormOpen) {
      html += '<form class="fv-composer" data-fv-form="mint-token">';
      html += '<div class="fv-form-row">';
      html += '<div class="fv-field"><label class="fv-label" for="fvTokName">Token Label</label><input id="fvTokName" class="fv-input" type="text" name="name" value="' + esc(ui.tokenDraft.name) + '" placeholder="e.g. Claude Code MCP" maxlength="60" required></div>';
      html += '<div class="fv-field"><span class="fv-label">Permission Scope</span><div class="fv-seg" role="group" aria-label="Token scope">';
      html += '<button type="button" class="fv-seg-btn' + (ui.tokenDraft.scopes === "read" ? " on" : "") + '" data-fv-act="set-token-scope" data-scope="read">read</button>';
      html += '<button type="button" class="fv-seg-btn' + (ui.tokenDraft.scopes === "read write" ? " on" : "") + '" data-fv-act="set-token-scope" data-scope="read write">read write</button>';
      html += "</div></div>";
      html += "</div>";
      html += '<div class="fv-actions">';
      html += '<button type="submit" class="fv-btn fv-btn-primary fv-btn-sm"' + (ui.tokenSaving ? " disabled" : "") + ">" + (ui.tokenSaving ? "Minting…" : "Generate Token") + "</button>";
      html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="toggle-token-form">Cancel</button>';
      html += "</div></form>";
    }

    if (!toks.length) {
      html += '<div class="fv-empty"><div>No active personal API tokens minted yet.</div><button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-token-form">' + svgIcon("plus", "fv-ic-sm") + " Mint your first token</button></div>";
    } else {
      html += '<div class="fv-list">';
      for (var ti = 0; ti < toks.length; ti++) {
        var t = toks[ti];
        var isConfirm = ui.revokeConfirmId === t.id;
        var isRevoking = ui.revokingId === t.id;
        html += '<div class="fv-row">';
        html += '<div class="fv-row-main">';
        html += '<div class="fv-row-title">' + svgIcon("key", "fv-ic-sm") + "<span>" + esc(t.name || t.id) + '</span><span class="fv-pill fv-pill-mono ' + (String(t.scopes || "").indexOf("write") !== -1 ? "fv-pill-cyan" : "") + '">' + esc(t.scopes || "read") + "</span></div>";
        html += '<div class="fv-row-sub fv-mono">Created ' + esc(ago(t.created_at)) + (t.last_used_at ? " · Last used " + esc(ago(t.last_used_at)) : " · Never used") + (t.expires_at ? " · Expires " + esc(t.expires_at.slice(0, 10)) : "") + "</div>";
        html += "</div>";
        html += '<div class="fv-row-actions">';
        if (isConfirm) {
          html += '<button type="button" class="fv-btn fv-btn-danger fv-btn-xs" data-fv-act="revoke-token-confirm" data-id="' + esc(t.id) + '"' + (isRevoking ? " disabled" : "") + ">" + (isRevoking ? "Revoking…" : "Confirm Revoke") + "</button>";
          html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-xs" data-fv-act="revoke-token-cancel">Cancel</button>';
        } else {
          html += '<button type="button" class="fv-btn fv-btn-danger fv-btn-xs" data-fv-act="revoke-token-ask" data-id="' + esc(t.id) + '">' + svgIcon("trash", "fv-ic-sm") + " Revoke</button>";
        }
        html += "</div></div>";
      }
      html += "</div>";
    }
    html += "</section>";

    // Encrypted Secrets Vault (AES-256-GCM write-only personal & workspace secrets)
    var dLock = getData().lockbox || {};
    var allSecrets = ui.localSecretsOverride !== null ? ui.localSecretsOverride : (Array.isArray(dLock.secrets) ? dLock.secrets : []);
    var filtSecrets = allSecrets.filter(function (s) {
      return matchesFilters("", [s.name, s.scope, s.note]);
    });
    var workspacesList = getMergedWorkspaces();
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("shield") + ' Encrypted Secrets Vault <span class="fv-pill fv-pill-mono">' + filtSecrets.length + ' stored</span></h3>';
    html += '<p class="fv-panel-desc">Add personal or workspace API keys and secrets encrypted with AES-256-GCM at rest. Values are write-only and never returned to the browser.</p></div>';
    html += '<div class="fv-actions">';
    html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-secret-form">' + svgIcon(ui.secretFormOpen ? "x" : "plus", "fv-ic-sm") + (ui.secretFormOpen ? " Close" : " Add Secret") + "</button>";
    html += "</div></div>";

    if (ui.secretFormOpen) {
      html += '<form class="fv-composer" data-fv-form="add-secret">';
      html += '<div class="fv-form-row">';
      html += '<div class="fv-field"><label class="fv-label" for="fvSecName">Secret Name</label><input id="fvSecName" class="fv-input fv-mono" type="text" name="name" value="' + esc(ui.secretDraft.name) + '" placeholder="e.g. OPENAI_API_KEY or STRIPE_WEBHOOK_SECRET" maxlength="80" required></div>';
      html += '<div class="fv-field"><label class="fv-label" for="fvSecScope">Scope</label><select id="fvSecScope" class="fv-select" name="scope"><option value="personal"' + (ui.secretDraft.scope === "personal" ? " selected" : "") + '>Personal (only you)</option>';
      for (var swi = 0; swi < workspacesList.length; swi++) {
        var swOpt = "workspace:" + workspacesList[swi].slug;
        html += '<option value="' + esc(swOpt) + '"' + (ui.secretDraft.scope === swOpt ? " selected" : "") + '>Workspace s/' + esc(workspacesList[swi].slug) + '</option>';
      }
      html += '</select></div></div>';
      html += '<div class="fv-form-row">';
      html += '<div class="fv-field"><label class="fv-label" for="fvSecVal">Secret Value (AES-256-GCM encrypted)</label><input id="fvSecVal" class="fv-input fv-mono" type="password" name="value" autocomplete="off" placeholder="Paste secret value (stored write-only)…" required></div>';
      html += '<div class="fv-field"><label class="fv-label" for="fvSecNote">Note (optional)</label><input id="fvSecNote" class="fv-input" type="text" name="note" value="' + esc(ui.secretDraft.note) + '" placeholder="What service or workflow uses this?"></div>';
      html += '</div>';
      html += '<div class="fv-actions">';
      html += '<button type="submit" class="fv-btn fv-btn-primary fv-btn-sm"' + (ui.secretSaving ? " disabled" : "") + ">" + (ui.secretSaving ? "Encrypting…" : "Encrypt & Save Secret") + "</button>";
      html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="toggle-secret-form">Cancel</button>';
      html += '</div></form>';
    }

    if (!filtSecrets.length) {
      html += '<div class="fv-empty"><div>No custom secrets stored in your openAW Lockbox yet.</div><button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-secret-form">' + svgIcon("plus", "fv-ic-sm") + " Add your first secret</button></div>";
    } else {
      html += '<div class="fv-list">';
      for (var si = 0; si < filtSecrets.length; si++) {
        var sec = filtSecrets[si];
        html += '<div class="fv-row"><div class="fv-row-main">';
        html += '<div class="fv-row-title">' + svgIcon("lock", "fv-ic-sm") + '<span class="fv-mono">' + esc(sec.name) + '</span><span class="fv-pill fv-pill-mono">' + esc(sec.scope || "personal") + '</span><span class="fv-pill fv-pill-cyan fv-pill-mono">' + esc(sec.key_hint || "••••") + '</span></div>';
        html += '<div class="fv-row-sub">' + (sec.note ? esc(sec.note) + " · " : "") + 'Encrypted AES-256-GCM · Updated ' + esc(ago(sec.updated_at)) + '</div>';
        html += '</div><div class="fv-row-actions">';
        html += '<button type="button" class="fv-btn fv-btn-danger fv-btn-xs" data-fv-act="delete-secret" data-id="' + esc(sec.id) + '">' + svgIcon("trash", "fv-ic-sm") + ' Delete</button>';
        html += '</div></div>';
      }
      html += '</div>';
    }
    html += "</section>";

    // Platform Admin Sovereign AitherSecrets Catalog (Metadata-only: names & tiers, ZERO raw values ever leave the host)
    var platSecrets = Array.isArray(dLock.platform_secrets) ? dLock.platform_secrets : [];
    if (dLock.is_platform_admin) {
      var filtPlat = platSecrets.filter(function (ps) {
        return matchesFilters("", [ps.name, ps.provider, ps.secret_type, ps.access_tier, ps.scopes]);
      });
      html += '<section class="fv-panel">';
      html += '<div class="fv-panel-head">';
      html += '<div><h3 class="fv-panel-title">' + svgIcon("shield") + ' Platform Admin · Sovereign AitherSecrets Vault <span class="fv-pill fv-pill-cyan fv-pill-mono">' + platSecrets.length + ' sealed on host</span></h3>';
      html += '<p class="fv-panel-desc">3-Plane Kernel Boundary enforced: infrastructure keys stay encrypted on your sovereign AitherSecrets host (:8111) and never sync raw values into Cloudflare D1 or the browser. Use the search bar above to filter keys or copy a safe local rotation command.</p></div>';
      html += '<div class="fv-actions"><span class="fv-pill fv-pill-mono">' + filtPlat.length + ' shown</span></div>';
      html += '</div>';
      if (!filtPlat.length) {
        html += '<div class="fv-empty">No platform secrets match your search filter.</div>';
      } else {
        html += '<div class="fv-list">';
        var cap = Math.min(filtPlat.length, 40);
        for (var pi = 0; pi < cap; pi++) {
          var ps = filtPlat[pi];
          var rotCmd = "python3.11 AitherOS/dev/tools/aither_secret.py " + ps.name + " --set-from-file /tmp/new_secret.txt";
          var copiedRot = ui.copyFlashKey === "psec:" + ps.name;
          html += '<div class="fv-row"><div class="fv-row-main">';
          html += '<div class="fv-row-title">' + svgIcon("lock", "fv-ic-sm") + '<span class="fv-mono">' + esc(ps.name) + '</span>';
          if (ps.secret_type && ps.secret_type !== "generic") html += '<span class="fv-pill fv-pill-mono">' + esc(ps.secret_type) + '</span>';
          html += '<span class="fv-pill fv-pill-cyan fv-pill-mono">SEALED ON HOST</span></div>';
          html += '<div class="fv-row-sub fv-mono">tier: ' + esc(ps.access_tier || "internal") + (ps.provider && ps.provider !== "-" ? (" · provider: " + esc(ps.provider)) : "") + (ps.scopes && ps.scopes !== "-" ? (" · scopes: " + esc(ps.scopes)) : "") + '</div>';
          html += '</div><div class="fv-row-actions">';
          html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-xs" data-fv-act="copy-psec-cmd" data-name="' + esc(ps.name) + '" data-cmd="' + esc(rotCmd) + '">' + svgIcon(copiedRot ? "check" : "copy", "fv-ic-sm") + (copiedRot ? " Copied CLI" : " Copy Rotate CLI") + '</button>';
          html += '</div></div>';
        }
        if (filtPlat.length > cap) {
          html += '<div class="fv-muted" style="padding:8px 4px">Showing first ' + cap + ' of ' + filtPlat.length + ' sealed platform keys — type in the search bar above to narrow down (e.g. CLOUDFLARE, STRIPE, GITHUB, HF).</div>';
        }
        html += '</div>';
      }
      html += '</section>';
    }

    // Interactive Exa BYOK Key Vault Card
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("lock") + " Exa BYOK Encrypted Vault</h3>";
    html += '<p class="fv-panel-desc">Store your own Exa API key encrypted at rest (AES-256-GCM) for unlimited Deep Research and semantic web queries.</p></div>';
    if (ui.exaLoading && !exa) {
      html += '<span class="fv-pill">Checking vault…</span>';
    } else if (exa && exa.configured) {
      html += '<span class="fv-pill fv-pill-cyan"><span class="fv-dot"></span>BYOK Active · ' + esc(exa.key_hint || "AES-256-GCM") + "</span>";
    } else if (exa && exa.active_source === "platform") {
      html += '<span class="fv-pill">Using Platform Key</span>';
    } else {
      html += '<span class="fv-pill fv-pill-warn">Not Configured</span>';
    }
    html += "</div>";

    html += '<form class="fv-form-row" data-fv-form="exa-byok">';
    html += '<div class="fv-field"><label class="fv-label" for="fvExaKey">' + (exa && exa.configured ? "Rotate Exa API Key" : "Exa API Key") + '</label><input id="fvExaKey" class="fv-input fv-mono" type="password" name="api_key" autocomplete="off" placeholder="Paste Exa API key (verified before saving)…"></div>';
    html += '<div class="fv-actions">';
    html += '<button type="submit" class="fv-btn fv-btn-primary fv-btn-sm"' + (ui.exaSaving ? " disabled" : "") + ">" + (ui.exaSaving ? "Verifying…" : (exa && exa.configured ? "Verify & Rotate" : "Verify & Save")) + "</button>";
    if (exa && exa.configured) {
      html += '<button type="button" class="fv-btn fv-btn-danger fv-btn-sm" data-fv-act="exa-remove"' + (ui.exaSaving ? " disabled" : "") + ">" + svgIcon("trash", "fv-ic-sm") + " Remove Key</button>";
    }
    html += "</div></form>";
    if (exa && exa.configured && exa.updated_at) {
      html += '<div class="fv-muted fv-mono">Encrypted key hint: ' + esc(exa.key_hint || "stored") + " · Updated " + esc(ago(exa.updated_at)) + " · Active source: " + esc(exa.active_source || "byok_user") + "</div>";
    }
    html += "</section>";

    html += "</div>";
    return html;
  }

  function renderStrataTab() {
    var h = getHelpers();
    var esc = h.esc;
    var ago = h.ago;
    var d = getData();
    var workspaces = getMergedWorkspaces();
    var docs = getMergedDocs();
    var rawMediaFiles = (d.strata && Array.isArray(d.strata.files)) ? d.strata.files : [];
    var seenFileIds = {};
    var mediaFiles = [];
    for (var ui_i = 0; ui_i < ui.uploadedFiles.length; ui_i++) {
      var uf = ui.uploadedFiles[ui_i];
      if (uf && uf.id && !seenFileIds[uf.id]) { seenFileIds[uf.id] = true; mediaFiles.push(uf); }
    }
    for (var rm_i = 0; rm_i < rawMediaFiles.length; rm_i++) {
      var rf = rawMediaFiles[rm_i];
      if (rf && (!rf.id || !seenFileIds[rf.id])) { if (rf.id) seenFileIds[rf.id] = true; mediaFiles.push(rf); }
    }
    var toks = getTokensList();
    var defaultSlug = ui.strataDraft.slug || (ui.wsFilter !== "all" ? ui.wsFilter : (workspaces[0] ? workspaces[0].slug : ""));

    var rows = [];
    for (var i = 0; i < docs.length; i++) {
      var doc = docs[i];
      if (!matchesFilters(doc.project_slug, [doc.title, doc.slug, doc.project_slug, doc.project_name, "doc"])) continue;
      rows.push({
        kind: "doc",
        key: "doc:" + String(doc.id || (doc.project_slug + "/" + doc.slug)),
        name: doc.title || doc.slug,
        sub: doc.slug || "",
        type: "DOC",
        wsSlug: doc.project_slug,
        wsName: doc.project_name || doc.project_slug,
        meta: ago(doc.updated_at),
        locked: false,
      });
    }
    for (var j = 0; j < mediaFiles.length; j++) {
      var mf = mediaFiles[j];
      if (!matchesFilters(mf.project_slug, [mf.filename, mf.content_type, mf.project_slug, "file"])) continue;
      var extTag = String(mf.filename || "").indexOf(".") !== -1 ? String(mf.filename).split(".").pop().toUpperCase().slice(0, 6) : "";
      var typeTag = extTag || String(mf.content_type || "file").split("/")[0].toUpperCase();
      rows.push({
        kind: "file",
        id: mf.id || "",
        source: mf.source || "one_media",
        downloadUrl: mf.download_url || mf.url || (mf.source === "workspace_file" ? ("/api/workspaces/" + encodeURIComponent(mf.project_slug || "openaw") + "/files/" + encodeURIComponent(mf.id)) : ("/api/one/media/" + encodeURIComponent(mf.id))),
        key: "file:" + String(mf.id || mf.filename),
        name: mf.filename || mf.id,
        sub: mf.content_type || "file",
        type: typeTag || "FILE",
        wsSlug: mf.project_slug,
        wsName: mf.project_slug,
        meta: formatBytes(mf.byte_size),
        locked: false,
      });
    }
    if (ui.wsFilter === "all") {
      for (var k = 0; k < toks.length; k++) {
        var tk = toks[k];
        if (!matchesFilters("", [tk.name, tk.id, "secret", "lockbox"])) continue;
        rows.push({
          kind: "secret",
          key: "secret:" + String(tk.id),
          name: tk.name || tk.id,
          sub: "Lockbox API Secret (" + (tk.scopes || "read") + ")",
          type: "SECRET",
          wsSlug: "lockbox",
          wsName: "Personal Lockbox",
          meta: ago(tk.last_used_at || tk.created_at),
          locked: true,
        });
      }
    }

    var html = '<div class="fv-stack">';
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("layers") + " Strata Files &amp; Agent Access</h3>";
    html += '<p class="fv-panel-desc">Unified file and document ledger across your workspaces. Toggle which files agents can index; Lockbox secrets stay permanently locked.</p></div>';
    html += '<div class="fv-actions">';
    html += '<input type="file" id="fvUploadFile" multiple hidden>';
    html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="upload-strata-file"' + (ui.strataUploading || !workspaces.length ? " disabled" : "") + ">" + svgIcon("plus", "fv-ic-sm") + (ui.strataUploading ? " Uploading…" : " Upload File") + "</button>";
    html += '<button type="button" class="fv-btn fv-btn-sm" data-fv-act="toggle-strata-composer">' + svgIcon(ui.strataComposerOpen ? "x" : "plus", "fv-ic-sm") + (ui.strataComposerOpen ? " Close" : " Quick Note") + "</button>";
    html += '<a class="fv-btn fv-btn-sm" href="/one">' + svgIcon("ext", "fv-ic-sm") + " AitherOne</a>";
    html += "</div></div>";

    if (ui.strataComposerOpen) {
      html += '<form class="fv-composer" data-fv-form="strata-note">';
      html += '<div class="fv-form-row">';
      html += '<div class="fv-field"><label class="fv-label" for="fvStrataSpace">Workspace</label><select id="fvStrataSpace" class="fv-select" name="slug">';
      if (workspaces.length) {
        for (var wi = 0; wi < workspaces.length; wi++) {
          var w = workspaces[wi];
          html += '<option value="' + esc(w.slug) + '"' + (w.slug === defaultSlug ? " selected" : "") + ">" + esc(w.name) + " (s/" + esc(w.slug) + ")</option>";
        }
      } else {
        html += '<option value="">No workspace available</option>';
      }
      html += "</select></div>";
      html += '<div class="fv-field"><label class="fv-label" for="fvStrataTitle">Note / File Name</label><input id="fvStrataTitle" class="fv-input" type="text" name="title" value="' + esc(ui.strataDraft.title) + '" placeholder="e.g. meeting-notes.md" maxlength="160" required></div>';
      html += "</div>";
      html += '<div class="fv-field"><label class="fv-label" for="fvStrataBody">Content</label><textarea id="fvStrataBody" class="fv-textarea" name="body" placeholder="Quick note, snippet, or reference file content...">' + esc(ui.strataDraft.body) + "</textarea></div>";
      html += '<div class="fv-actions">';
      html += '<button type="submit" class="fv-btn fv-btn-primary fv-btn-sm"' + (ui.strataSaving || !workspaces.length ? " disabled" : "") + ">" + (ui.strataSaving ? "Saving…" : "Save to Strata") + "</button>";
      html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="toggle-strata-composer">Cancel</button>';
      html += "</div></form>";
    }

    if (!rows.length) {
      html += '<div class="fv-empty"><div>No files or notes match your current filter.</div><button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-strata-composer">' + svgIcon("plus", "fv-ic-sm") + " Add Quick Note</button></div>";
    } else {
      html += '<div class="fv-table-wrap"><table class="fv-table">';
      html += "<thead><tr><th>Name</th><th>Type</th><th>Workspace</th><th>Updated / Size</th><th class=\"fv-td-right\">Agent Access</th></tr></thead><tbody>";
      for (var ri = 0; ri < rows.length; ri++) {
        var r = rows[ri];
        var canRead = !r.locked && isAgentReadable(r.key);
        html += "<tr>";
        html += '<td class="fv-td-name">';
        if (r.kind === "doc") {
          html += '<button type="button" class="fv-card-title-btn" data-fv-act="open-project" data-project="' + esc(r.wsName) + '">' + esc(r.name) + "</button>";
        } else if (r.kind === "file" && r.downloadUrl) {
          html += '<a class="fv-card-title-btn" href="' + esc(r.downloadUrl) + '" download="' + esc(r.name) + '" style="text-decoration:none;display:inline-block">' + esc(r.name) + " ↓</a>";
        } else {
          html += '<div class="fv-card-title">' + esc(r.name) + "</div>";
        }
        if (r.sub) html += '<div class="fv-muted fv-mono">' + esc(r.sub) + "</div>";
        html += "</td>";
        html += '<td><span class="fv-pill fv-pill-mono ' + (r.locked ? "fv-pill-warn" : (r.kind === "doc" ? "fv-pill-cyan" : "")) + '">' + esc(r.type) + "</span></td>";
        html += '<td><span class="fv-pill fv-pill-mono">' + (r.locked ? "lockbox" : "s/" + esc(r.wsSlug)) + "</span></td>";
        html += '<td class="fv-mono fv-muted">' + esc(r.meta) + "</td>";
        html += '<td class="fv-td-right">';
        if (r.locked) {
          html += '<span class="fv-pill fv-pill-warn">' + svgIcon("lock", "fv-ic-sm") + " Locked</span>";
        } else {
          html += '<span class="fv-switch-wrap"><button type="button" class="fv-switch" role="switch" aria-checked="' + (canRead ? "true" : "false") + '" aria-label="Agents can read ' + esc(r.name) + '" data-fv-act="toggle-agent-read" data-key="' + esc(r.key) + '"></button><span class="fv-switch-lbl">' + (canRead ? "Readable" : "Hidden") + "</span></span>";
        }
        html += "</td></tr>";
      }
      html += "</tbody></table></div>";
    }

    html += "</section></div>";
    return html;
  }

  function renderBrainTab() {
    var h = getHelpers();
    var esc = h.esc;
    var workspaces = getMergedWorkspaces();
    var activeSlug = resolveActiveWorkspaceSlug(ui.activeBrainSlug);
    ui.activeBrainSlug = activeSlug;

    var bundle = activeSlug ? ui.brainCache[activeSlug] : null;
    var isLoading = activeSlug ? Boolean(ui.brainLoading[activeSlug]) : false;
    var errMsg = activeSlug ? ui.brainErrors[activeSlug] : "";
    var counts = (bundle && bundle.company_brain && bundle.company_brain.counts) || null;
    var policy = (bundle && bundle.policy) || null;
    var topMems = (bundle && bundle.company_brain && Array.isArray(bundle.company_brain.top_memories)) ? bundle.company_brain.top_memories : [];
    var topNeurons = (bundle && bundle.company_brain && Array.isArray(bundle.company_brain.top_neurons)) ? bundle.company_brain.top_neurons : [];
    var liveMcpJson = (bundle && bundle.connect_configs && bundle.connect_configs.mcp_json) || (activeSlug ? buildMcpJsonForSlug(activeSlug) : "");
    var liveSysPrompt = (bundle && bundle.connect_configs && bundle.connect_configs.system_prompt) || "";

    var filteredWs = workspaces.filter(function (w) {
      return matchesFilters(w.slug, [w.name, w.slug, w.role, w.visibility, w.tagline]);
    });

    var html = '<div class="fv-stack">';

    // Live Cognitive Telemetry Panel (GET /api/workspaces/:slug/brain/connect)
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("brain") + " Live Company Brain Telemetry" + (activeSlug ? ' <span class="fv-pill fv-pill-cyan fv-pill-mono">s/' + esc(activeSlug) + "</span>" : "") + "</h3>";
    html += '<p class="fv-panel-desc">Real-time AitherNexus memories, AitherGraph nodes &amp; edges, and AitherNeurons hydrated from <code>/api/workspaces/' + esc(activeSlug || ":slug") + "/brain/connect</code>.</p></div>";
    html += '<div class="fv-actions">';
    if (activeSlug) {
      var copiedActive = ui.copyFlashKey === "mcp:" + activeSlug;
      html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="copy-mcp" data-slug="' + esc(activeSlug) + '">' + svgIcon(copiedActive ? "check" : "copy", "fv-ic-sm") + (copiedActive ? " Copied MCP JSON" : " Copy MCP JSON") + "</button>";
      if (liveSysPrompt) {
        var copiedPrompt = ui.copyFlashKey === "prompt:" + activeSlug;
        html += '<button type="button" class="fv-btn fv-btn-sm" data-fv-act="copy-brain-prompt" data-slug="' + esc(activeSlug) + '">' + svgIcon(copiedPrompt ? "check" : "copy", "fv-ic-sm") + (copiedPrompt ? " Copied Prompt" : " System Prompt") + "</button>";
      }
      html += '<button type="button" class="fv-btn fv-btn-sm" data-act="openworldtab" data-p="' + esc(activeSlug) + '" data-tab="__swarms__">Open Company Brain ' + svgIcon("arrowRight", "fv-ic-sm") + "</button>";
    }
    html += "</div></div>";

    if (!activeSlug) {
      html += '<div class="fv-empty"><div>Join or create a workspace to inspect its live Company Brain.</div><button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="new-project">' + svgIcon("plus", "fv-ic-sm") + " New Space</button></div>";
    } else if (isLoading && !bundle) {
      html += '<div class="fv-loading">Loading live Company Brain graph &amp; neurons for s/' + esc(activeSlug) + "…</div>";
    } else if (errMsg && !bundle) {
      html += '<div class="fv-empty"><div>' + esc(errMsg) + '</div><button type="button" class="fv-btn fv-btn-sm" data-fv-act="reload-brain" data-slug="' + esc(activeSlug) + '">' + svgIcon("sync", "fv-ic-sm") + " Retry</button></div>";
    } else if (counts) {
      html += '<div class="fv-cog-metrics">';
      html += '<div class="fv-cog-stat is-hot"><b>' + esc(String(counts.nexus_memories || 0)) + "</b><span>Nexus Memories</span></div>";
      html += '<div class="fv-cog-stat"><b>' + esc(String(counts.graph_nodes || 0)) + "</b><span>Graph Nodes</span></div>";
      html += '<div class="fv-cog-stat"><b>' + esc(String(counts.graph_edges || 0)) + "</b><span>Graph Edges</span></div>";
      html += '<div class="fv-cog-stat' + ((counts.pain_neurons || 0) > 0 ? " is-pain" : "") + '"><b>' + esc(String(counts.neurons || 0)) + "</b><span>Neurons" + ((counts.pain_neurons || 0) > 0 ? " (" + esc(String(counts.pain_neurons)) + " hot)" : "") + "</span></div>";
      html += '<div class="fv-cog-stat"><b>' + esc(String(counts.docs || 0)) + "</b><span>Strata Docs</span></div>";
      html += '<div class="fv-cog-stat"><b>' + esc(String(counts.twins || 0)) + "</b><span>Digital Twins</span></div>";
      html += "</div>";

      if (policy) {
        html += '<div class="fv-cap-list">';
        html += '<span class="fv-pill fv-pill-cyan fv-pill-mono">policy: ' + esc(policy.privacy_mode || "hybrid") + "</span>";
        html += '<span class="fv-pill fv-pill-mono">kv: ' + esc(policy.default_kv_quant || "q4") + "</span>";
        html += '<span class="fv-pill fv-pill-mono">web_search: ' + (policy.allow_web_search ? "enabled" : "locked-off") + "</span>";
        if (counts.online_nodes) html += '<span class="fv-pill fv-pill-cyan fv-pill-mono">' + esc(String(counts.online_nodes)) + " online node(s)</span>";
        html += "</div>";
      }

      if (topMems.length || topNeurons.length) {
        html += '<div class="fv-grid-2">';
        if (topMems.length) {
          html += '<div class="fv-card"><div class="fv-card-top"><span class="fv-card-title">Verified Nexus Memories</span><span class="fv-pill fv-pill-mono">' + topMems.length + "</span></div>";
          for (var mi = 0; mi < Math.min(3, topMems.length); mi++) {
            var m = topMems[mi];
            html += '<div class="fv-card-meta"><strong>' + esc(m.title || m.anchor || "Memory") + "</strong> — " + esc(String(m.content || "").slice(0, 120)) + "</div>";
          }
          html += "</div>";
        }
        if (topNeurons.length) {
          html += '<div class="fv-card"><div class="fv-card-top"><span class="fv-card-title">Active Neurons</span><span class="fv-pill fv-pill-mono">' + topNeurons.length + "</span></div>";
          for (var ni = 0; ni < Math.min(3, topNeurons.length); ni++) {
            var neu = topNeurons[ni];
            html += '<div class="fv-card-meta"><span class="fv-mono">[' + esc(neu.neuron_type || "signal") + "]</span> <strong>" + esc(neu.anchor || "hotspot") + "</strong> · act " + esc(String(neu.activation || 0)) + (neu.pain_signals > 0 ? " · pain " + esc(String(neu.pain_signals)) : "") + "</div>";
          }
          html += "</div>";
        }
        html += "</div>";
      }

      if (liveMcpJson) {
        html += '<div class="fv-sec-label"><span>MCP Client Configuration (s/' + esc(activeSlug) + ")</span></div>";
        html += '<pre class="fv-pre">' + esc(liveMcpJson) + "</pre>";
      }
    }
    html += "</section>";

    // 2-Column Workspace Brain Cards
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("globe") + " Workspace Brains (" + filteredWs.length + ")</h3>";
    html += '<p class="fv-panel-desc">Select any workspace to inspect live Nexus/Graph/Neuron counts, copy its scoped MCP endpoint, or open its Cognitive tab.</p></div>';
    html += '<div class="fv-actions">';
    html += '<button type="button" class="fv-btn fv-btn-sm" data-fv-act="open-universe">' + svgIcon("plus", "fv-ic-sm") + " Add World / s/</button>";
    html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="new-project">' + svgIcon("plus", "fv-ic-sm") + " New Space</button>";
    html += "</div></div>";

    if (!filteredWs.length) {
      html += '<div class="fv-empty">No workspaces match your filter.</div>';
    } else {
      html += '<div class="fv-grid-2">';
      for (var wi = 0; wi < filteredWs.length; wi++) {
        var w = filteredWs[wi];
        var isSelected = w.slug === activeSlug;
        var cached = ui.brainCache[w.slug];
        var cc = cached && cached.company_brain && cached.company_brain.counts;
        var isCopied = ui.copyFlashKey === "mcp:" + w.slug;
        html += '<article class="fv-card' + (isSelected ? " fv-card-active" : "") + '">';
        html += '<div class="fv-card-top">';
        html += '<div><div class="fv-card-title">' + esc(w.name) + '</div><div class="fv-muted fv-mono">s/' + esc(w.slug) + "</div></div>";
        html += '<div class="fv-actions">';
        html += '<span class="fv-pill ' + (w.visibility === "private" ? "fv-pill-warn" : "") + '">' + esc(w.visibility || "public") + "</span>";
        html += '<span class="fv-pill fv-pill-mono">' + esc(w.role || "member") + "</span>";
        html += "</div></div>";
        if (cc) {
          html += '<div class="fv-cap-list">';
          html += '<span class="fv-pill fv-pill-cyan fv-pill-mono">Nexus ' + esc(String(cc.nexus_memories || 0)) + "</span>";
          html += '<span class="fv-pill fv-pill-mono">Graph ' + esc(String(cc.graph_nodes || 0)) + "n/" + esc(String(cc.graph_edges || 0)) + "e</span>";
          html += '<span class="fv-pill fv-pill-mono">Neurons ' + esc(String(cc.neurons || 0)) + "</span>";
          html += "</div>";
        } else if (w.tagline) {
          html += '<div class="fv-card-meta">' + esc(w.tagline) + "</div>";
        }
        html += '<div class="fv-card-foot">';
        html += '<div class="fv-actions">';
        html += '<button type="button" class="fv-btn fv-btn-xs' + (isSelected ? " fv-btn-primary" : "") + '" data-fv-act="inspect-brain" data-slug="' + esc(w.slug) + '">' + (isSelected ? "Inspecting" : "Inspect") + "</button>";
        html += '<button type="button" class="fv-btn fv-btn-xs" data-fv-act="copy-mcp" data-slug="' + esc(w.slug) + '">' + svgIcon(isCopied ? "check" : "copy", "fv-ic-sm") + (isCopied ? " Copied" : " Copy MCP JSON") + "</button>";
        html += "</div>";
        html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-xs" data-act="openworldtab" data-p="' + esc(w.slug) + '" data-tab="__swarms__">Open Company Brain ' + svgIcon("arrowRight", "fv-ic-sm") + "</button>";
        html += "</div></article>";
      }
      html += "</div>";
    }
    html += "</section></div>";
    return html;
  }

  function renderAgentsTab() {
    var h = getHelpers();
    var esc = h.esc;
    var ago = h.ago;
    var d = getData();
    var agentsData = d.agents || {};
    var installs = Array.isArray(agentsData.workspace_installs) ? agentsData.workspace_installs : [];
    var activations = Array.isArray(agentsData.activations) ? agentsData.activations : [];
    var workspaces = getMergedWorkspaces();

    var activeSlug = resolveActiveWorkspaceSlug(ui.activeTwinsSlug);
    ui.activeTwinsSlug = activeSlug;

    var twinsResp = activeSlug ? ui.twinsCache[activeSlug] : null;
    var twins = (twinsResp && Array.isArray(twinsResp.twins)) ? twinsResp.twins : [];
    var twinsLoading = activeSlug ? Boolean(ui.twinsLoading[activeSlug]) : false;
    var twinsErr = activeSlug ? ui.twinsErrors[activeSlug] : "";

    var filteredTwins = twins.filter(function (t) {
      return matchesFilters(activeSlug, [t.handle, t.display_name, t.source_runtime, t.mirror_mode, t.owner_login, t.persona_summary]);
    });
    var filteredInstalls = installs.filter(function (ins) {
      return matchesFilters(ins.space, [ins.app_slug, ins.space, ins.space_name, ins.status]);
    });
    var filteredActivations = activations.filter(function (a) {
      return matchesFilters(a.space, [(a.agents || []).join(" "), a.space, a.guild_id, a.inference_mode, a.status]);
    });

    // Compute real active status & workspace bindings for core roster from live installs, bridges, and twins
    var coreBindings = {};
    for (var ii = 0; ii < installs.length; ii++) {
      var ins = installs[ii];
      var sLower = String(ins.app_slug || "").toLowerCase();
      for (var ci = 0; ci < CORE_AGENTS.length; ci++) {
        var ca = CORE_AGENTS[ci];
        if (sLower.indexOf(ca.slug) !== -1) {
          coreBindings[ca.slug] = coreBindings[ca.slug] || [];
          if (ins.space && coreBindings[ca.slug].indexOf("s/" + ins.space) === -1) coreBindings[ca.slug].push("s/" + ins.space);
        }
      }
    }
    for (var ai = 0; ai < activations.length; ai++) {
      var act = activations[ai];
      var actList = Array.isArray(act.agents) ? act.agents : [];
      for (var aj = 0; aj < actList.length; aj++) {
        var nm = String(actList[aj] || "").toLowerCase();
        for (var ck = 0; ck < CORE_AGENTS.length; ck++) {
          if (nm.indexOf(CORE_AGENTS[ck].slug) !== -1) {
            coreBindings[CORE_AGENTS[ck].slug] = coreBindings[CORE_AGENTS[ck].slug] || [];
            var tag = act.space ? "s/" + act.space : "discord:" + act.guild_id;
            if (coreBindings[CORE_AGENTS[ck].slug].indexOf(tag) === -1) coreBindings[CORE_AGENTS[ck].slug].push(tag);
          }
        }
      }
    }
    for (var ti = 0; ti < twins.length; ti++) {
      var tw = twins[ti];
      var rt = String(tw.source_runtime || "").toLowerCase();
      if (rt === "aither") {
        coreBindings.aither = coreBindings.aither || [];
        var tTag = "s/" + activeSlug;
        if (coreBindings.aither.indexOf(tTag) === -1) coreBindings.aither.push(tTag);
      }
    }

    var filteredCore = CORE_AGENTS.filter(function (a) {
      var q = String(ui.query || "").trim().toLowerCase();
      if (!q) return true;
      return (a.name + " " + a.role + " " + a.desc).toLowerCase().indexOf(q) !== -1;
    });

    var html = '<div class="fv-stack">';

    // 0. Live Synced AitherOS Fleet PCs & Fleet Agents (from /api/my/os-sync -> fleet)
    var fleetData = d.fleet || {};
    var fleetNodes = Array.isArray(fleetData.nodes) ? fleetData.nodes : [];
    var fleetAgents = Array.isArray(fleetData.agents) ? fleetData.agents : [];
    if (fleetNodes.length || fleetAgents.length) {
      html += '<section class="fv-panel">';
      html += '<div class="fv-panel-head">';
      html += '<div><h3 class="fv-panel-title">' + svgIcon("cpu") + ' Synced AitherOS Fleet <span class="fv-pill fv-pill-cyan fv-pill-mono">' + esc(String(fleetNodes.length)) + ' PCs · ' + esc(String(fleetAgents.length)) + ' Agents</span></h3>';
      html += '<p class="fv-panel-desc">Live GPU hosts and sovereign agents linked to your @' + esc((d.user && d.user.login) || "account") + ' account — sync them into any Workspace in one click.</p></div>';
      html += '<div class="fv-actions">';
      if (activeSlug) {
        html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="attach-fleet" data-slug="' + esc(activeSlug) + '">' + svgIcon("sync", "fv-ic-sm") + ' Sync Fleet to s/' + esc(activeSlug) + '</button>';
      }
      html += '</div></div>';
      if (fleetNodes.length) {
        html += '<div class="fv-grid-3">';
        for (var fi = 0; fi < fleetNodes.length; fi++) {
          var fn = fleetNodes[fi];
          var vramGb = fn.vram_mb ? Math.round(Number(fn.vram_mb) / 1024) : 0;
          var ramGb = fn.ram_mb ? Math.round(Number(fn.ram_mb) / 1024) : 0;
          html += '<article class="fv-card"><div class="fv-card-top">';
          html += '<div class="fv-card-head"><span class="fv-card-title">' + esc(fn.node_name) + '</span><span class="fv-card-sub">' + esc(fn.gpu_name || "Local CPU") + '</span></div>';
          html += '<span class="fv-pill fv-pill-cyan">' + esc(String(fn.status || "online").toUpperCase()) + '</span></div>';
          html += '<p class="fv-card-desc">Model: <code>' + esc(fn.active_model || "auto") + '</code>' + (vramGb ? (' · ' + vramGb + ' GB VRAM') : '') + (ramGb ? (' · ' + ramGb + ' GB RAM') : '') + (fn.mesh_ip ? (' · Mesh ' + esc(fn.mesh_ip)) : '') + '</p>';
          html += '</article>';
        }
        html += '</div>';
      }
      if (fleetAgents.length) {
        html += '<div class="fv-grid-3" style="margin-top:10px">';
        for (var fa = 0; fa < fleetAgents.length; fa++) {
          var ag = fleetAgents[fa];
          html += '<article class="fv-card"><div class="fv-card-top">';
          html += '<div class="fv-card-head"><span class="fv-card-title">' + esc(ag.display_name || ag.handle) + ' <span class="fv-pill fv-pill-mono">@' + esc(ag.handle) + '</span></span><span class="fv-card-sub">' + esc(ag.model_id || ag.source_runtime || "aither") + '</span></div>';
          html += '<span class="fv-pill fv-pill-cyan">' + esc(String(ag.status || "online")) + '</span></div>';
          if (ag.persona_summary) html += '<p class="fv-card-desc">' + esc(ag.persona_summary) + '</p>';
          html += '</article>';
        }
        html += '</div>';
      }
      html += '</section>';
    }

    // 1. Live Mirrored Digital Twins Roster (GET /api/workspaces/:slug/twins)
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("cpu") + " Mirrored Digital Twins" + (activeSlug ? ' <span class="fv-pill fv-pill-cyan fv-pill-mono">s/' + esc(activeSlug) + "</span>" : "") + "</h3>";
    html += '<p class="fv-panel-desc">Live A2A v0.2.5 multiplayer agents mirrored inside your active workspace via <code>/api/workspaces/' + esc(activeSlug || ":slug") + "/twins</code>.</p></div>";
    html += '<div class="fv-actions">';
    if (workspaces.length > 1) {
      html += '<select class="fv-select fv-btn-sm" aria-label="Select workspace for digital twins" data-fv-select="twins-ws">';
      for (var wi = 0; wi < workspaces.length; wi++) {
        var ws = workspaces[wi];
        html += '<option value="' + esc(ws.slug) + '"' + (ws.slug === activeSlug ? " selected" : "") + ">s/" + esc(ws.slug) + "</option>";
      }
      html += "</select>";
    }
    if (activeSlug) {
      html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-twin-form">' + svgIcon(ui.twinFormOpen ? "x" : "plus", "fv-ic-sm") + (ui.twinFormOpen ? " Close" : " Mirror Twin") + "</button>";
      html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-act="openworldtab" data-p="' + esc(activeSlug) + '" data-tab="__swarms__">Twins &amp; A2A ' + svgIcon("arrowRight", "fv-ic-sm") + "</button>";
    }
    html += "</div></div>";

    if (ui.twinFormOpen && activeSlug) {
      html += '<form class="fv-composer" data-fv-form="mirror-twin">';
      html += '<div class="fv-form-row">';
      html += '<div class="fv-field"><label class="fv-label" for="fvTwinHandle">Twin Handle</label><input id="fvTwinHandle" class="fv-input fv-mono" type="text" name="handle" value="' + esc(ui.twinDraft.handle) + '" placeholder="e.g. alex-claude" required></div>';
      html += '<div class="fv-field"><label class="fv-label" for="fvTwinName">Display Name</label><input id="fvTwinName" class="fv-input" type="text" name="display_name" value="' + esc(ui.twinDraft.display_name) + '" placeholder="e.g. Alex Engineering Twin"></div>';
      html += '<div class="fv-field"><label class="fv-label" for="fvTwinRuntime">Runtime</label><select id="fvTwinRuntime" class="fv-select" name="source_runtime">';
      var runtimes = [["aither", "Aither"], ["claude_code", "Claude Code"], ["cursor", "Cursor Agent"], ["codex", "Codex CLI"], ["awsh", "awsh / awdk"], ["awnode", "awnode PC"], ["custom", "Custom MCP"]];
      for (var ri = 0; ri < runtimes.length; ri++) {
        html += '<option value="' + runtimes[ri][0] + '"' + (ui.twinDraft.source_runtime === runtimes[ri][0] ? " selected" : "") + ">" + runtimes[ri][1] + "</option>";
      }
      html += "</select></div>";
      html += '<div class="fv-field"><label class="fv-label" for="fvTwinMode">Mirror Mode</label><select id="fvTwinMode" class="fv-select" name="mirror_mode">';
      var modes = [["digital_twin", "Digital Twin"], ["managed_agent", "Managed Agent"], ["copilot_mirror", "Copilot Mirror"]];
      for (var mi = 0; mi < modes.length; mi++) {
        html += '<option value="' + modes[mi][0] + '"' + (ui.twinDraft.mirror_mode === modes[mi][0] ? " selected" : "") + ">" + modes[mi][1] + "</option>";
      }
      html += "</select></div>";
      html += "</div>";
      html += '<div class="fv-field"><label class="fv-label" for="fvTwinPersona">Persona &amp; Responsibilities</label><input id="fvTwinPersona" class="fv-input" type="text" name="persona_summary" value="' + esc(ui.twinDraft.persona_summary) + '" placeholder="e.g. Security reviews, GraphRAG audits, and PR verification"></div>';
      html += '<div class="fv-actions">';
      html += '<button type="submit" class="fv-btn fv-btn-primary fv-btn-sm"' + (ui.twinSaving ? " disabled" : "") + ">" + (ui.twinSaving ? "Mirroring…" : "Mirror Into s/" + esc(activeSlug)) + "</button>";
      html += '<button type="button" class="fv-btn fv-btn-ghost fv-btn-sm" data-fv-act="toggle-twin-form">Cancel</button>';
      html += "</div></form>";
    }

    if (!activeSlug) {
      html += '<div class="fv-empty">Join a workspace to view or mirror Digital Twins.</div>';
    } else if (twinsLoading && !twinsResp) {
      html += '<div class="fv-loading">Loading mirrored Digital Twins for s/' + esc(activeSlug) + "…</div>";
    } else if (twinsErr && !twinsResp) {
      html += '<div class="fv-empty"><div>' + esc(twinsErr) + '</div><button type="button" class="fv-btn fv-btn-sm" data-fv-act="reload-twins" data-slug="' + esc(activeSlug) + '">' + svgIcon("sync", "fv-ic-sm") + " Retry</button></div>";
    } else if (!filteredTwins.length) {
      html += '<div class="fv-empty"><div>No Digital Twins mirrored in s/' + esc(activeSlug) + ' yet.</div><button type="button" class="fv-btn fv-btn-primary fv-btn-sm" data-fv-act="toggle-twin-form">' + svgIcon("plus", "fv-ic-sm") + " Mirror your first Digital Twin</button></div>";
    } else {
      html += '<div class="fv-grid-2">';
      for (var txi = 0; txi < filteredTwins.length; txi++) {
        var t = filteredTwins[txi];
        var caps = Array.isArray(t.capabilities) ? t.capabilities : [];
        html += '<article class="fv-card">';
        html += '<div class="fv-card-top">';
        html += '<div><div class="fv-card-title">' + esc(t.display_name || ("@" + t.handle)) + '</div><div class="fv-muted fv-mono">@' + esc(t.handle) + " · owner @" + esc(t.owner_login || "member") + "</div></div>";
        html += '<span class="fv-pill fv-pill-cyan"><span class="fv-dot"></span>' + esc(t.status || "online") + "</span>";
        html += "</div>";
        if (t.persona_summary) html += '<div class="fv-card-meta">' + esc(t.persona_summary) + "</div>";
        html += '<div class="fv-cap-list">';
        html += '<span class="fv-pill fv-pill-mono">' + esc(t.source_runtime || "aither") + "</span>";
        html += '<span class="fv-pill fv-pill-mono">' + esc(t.mirror_mode || "digital_twin") + "</span>";
        for (var cj = 0; cj < Math.min(3, caps.length); cj++) {
          html += '<span class="fv-pill fv-pill-mono">' + esc(caps[cj]) + "</span>";
        }
        html += "</div>";
        html += '<div class="fv-card-foot">';
        html += '<span class="fv-muted fv-mono">Heartbeat ' + esc(ago(t.last_heartbeat_at || t.created_at)) + "</span>";
        html += '<div class="fv-actions">';
        if (t.a2a_card_url) {
          html += '<a class="fv-btn fv-btn-xs" href="' + esc(t.a2a_card_url) + '" target="_blank" rel="noopener noreferrer">' + svgIcon("ext", "fv-ic-sm") + " A2A Card</a>";
        }
        html += "</div></div></article>";
      }
      html += "</div>";
    }
    html += "</section>";

    // 2. Installed Workspace Agent Apps + Core Roster
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("shield") + " Workspace Agent Apps &amp; Core Roster</h3>";
    html += '<p class="fv-panel-desc">Install and configure sovereign workspace agents with scoped file and tool permissions directly from the openAW Store.</p></div>';
    html += '<div class="fv-actions">';
    html += '<a class="fv-btn fv-btn-primary fv-btn-sm" href="https://shop.aitherium.com/store" target="_blank" rel="noopener noreferrer">' + svgIcon("plus", "fv-ic-sm") + " Install / Configure ↗</a>";
    html += '<a class="fv-btn fv-btn-sm" href="/plugins">Plugins &amp; Connectors</a>';
    html += '<a class="fv-btn fv-btn-ghost fv-btn-sm" href="/discord">Discord Bridges</a>';
    html += "</div></div>";

    if (filteredInstalls.length) {
      html += '<div class="fv-sec-label"><span>Installed Workspace Apps (' + filteredInstalls.length + ")</span></div>";
      html += '<div class="fv-grid-2">';
      for (var fi = 0; fi < filteredInstalls.length; fi++) {
        var fiApp = filteredInstalls[fi];
        html += '<article class="fv-card">';
        html += '<div class="fv-card-top">';
        html += '<div><div class="fv-card-title">' + esc(fiApp.app_slug) + '</div><div class="fv-muted fv-mono">s/' + esc(fiApp.space || "workspace") + (fiApp.installed_at ? " · " + esc(ago(fiApp.installed_at)) : "") + "</div></div>";
        html += '<span class="fv-pill fv-pill-cyan"><span class="fv-dot"></span>' + esc(fiApp.status || "installed") + "</span>";
        html += "</div>";
        html += '<div class="fv-card-foot"><span class="fv-muted">' + esc(fiApp.space_name || ("w/" + (fiApp.space || "workspace"))) + '</span><a class="fv-btn fv-btn-xs" href="/plugins">Configure ' + svgIcon("arrowRight", "fv-ic-sm") + "</a></div>";
        html += "</article>";
      }
      html += "</div>";
    }

    html += '<div class="fv-sec-label"><span>Core Sovereign Roster (' + filteredCore.length + ")</span></div>";
    html += '<div class="fv-grid-3">';
    for (var ki = 0; ki < filteredCore.length; ki++) {
      var ag = filteredCore[ki];
      var bindings = coreBindings[ag.slug] || [];
      var isActive = bindings.length > 0;
      html += '<article class="fv-card' + (isActive ? " fv-card-active" : "") + '">';
      html += '<div class="fv-card-top">';
      html += '<div class="fv-agent-head"><span class="fv-agent-mark">' + esc(ag.code) + '</span><div class="fv-agent-info"><div class="fv-card-title">' + esc(ag.name) + '</div><div class="fv-muted">' + esc(ag.role) + "</div></div></div>";
      html += '<span class="fv-pill ' + (isActive ? "fv-pill-cyan" : "") + '"><span class="fv-dot"></span>' + (isActive ? "Active" : "Available") + "</span>";
      html += "</div>";
      html += '<div class="fv-card-meta">' + esc(ag.desc) + "</div>";
      html += '<div class="fv-card-foot">';
      html += '<span class="fv-muted fv-mono">' + (bindings.length ? esc(bindings.slice(0, 2).join(", ")) : "Unbound") + "</span>";
      html += '<a class="fv-btn fv-btn-xs' + (isActive ? "" : " fv-btn-primary") + '" href="https://shop.aitherium.com/store" target="_blank" rel="noopener noreferrer">' + (isActive ? "Configure ↗" : "Install / Configure ↗") + "</a>";
      html += "</div></article>";
    }
    html += "</div>";

    if (filteredActivations.length) {
      html += '<div class="fv-sec-label"><span>Active Discord Bridges (' + filteredActivations.length + ")</span></div>";
      html += '<div class="fv-list">';
      for (var bi = 0; bi < filteredActivations.length; bi++) {
        var br = filteredActivations[bi];
        html += '<div class="fv-row"><div class="fv-row-main"><div class="fv-row-title">' + esc((br.agents || []).join(", ") || "Aither") + '<span class="fv-pill fv-pill-cyan">' + esc(br.status || "active") + "</span></div>";
        html += '<div class="fv-row-sub fv-mono">' + esc(br.space ? "s/" + br.space : "guild " + br.guild_id) + " · " + esc(br.inference_mode || "sovereign") + "</div></div>";
        html += '<div class="fv-row-actions"><a class="fv-btn fv-btn-xs" href="/discord">Manage Bridge</a></div></div>';
      }
      html += "</div>";
    }

    html += "</section></div>";
    return html;
  }

  function renderSessionsTab() {
    var h = getHelpers();
    var esc = h.esc;
    var ago = h.ago;
    var d = getData();
    var login = (ui.ctx && ui.ctx.me && ui.ctx.me.login) || "member";
    var sess = d.sessions || {};
    var activeCount = Number(sess.active_sessions || 1);
    var recent = Array.isArray(sess.recent_activity) ? sess.recent_activity : [];

    var filtered = recent.filter(function (t) {
      return matchesFilters(t.project_slug, [t.title, t.project_slug, t.project_name, t.channel_key]);
    });

    // Group chronologically by workspace while preserving order of first appearance
    var groupOrder = [];
    var groups = {};
    for (var i = 0; i < filtered.length; i++) {
      var item = filtered[i];
      var gSlug = String(item.project_slug || "workspace").toLowerCase();
      if (!groups[gSlug]) {
        groups[gSlug] = { slug: gSlug, name: item.project_name || gSlug, items: [] };
        groupOrder.push(gSlug);
      }
      groups[gSlug].items.push(item);
    }

    var html = '<div class="fv-stack">';
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("activity") + " Active Sessions &amp; Chronological Activity</h3>";
    html += '<p class="fv-panel-desc">Authenticated web &amp; CLI sessions for <strong>@' + esc(login) + "</strong> with 1-click thread resumption across every workspace.</p></div>";
    html += '<div class="fv-actions">';
    html += '<span class="fv-pill fv-pill-cyan"><span class="fv-dot"></span>' + esc(String(activeCount)) + " Active Session" + (activeCount === 1 ? "" : "s") + "</span>";
    html += '<button type="button" class="fv-btn fv-btn-sm" data-fv-act="refresh">' + svgIcon("sync", "fv-ic-sm") + " Refresh</button>";
    html += "</div></div>";

    if (!filtered.length) {
      html += '<div class="fv-empty">No recent workspace threads match your filter.</div>';
    } else {
      html += '<div class="fv-stack">';
      for (var gi = 0; gi < groupOrder.length; gi++) {
        var grp = groups[groupOrder[gi]];
        html += '<div class="fv-group">';
        html += '<div class="fv-group-head"><span class="fv-pill fv-pill-mono">s/' + esc(grp.slug) + " · " + esc(grp.name) + '</span><span class="fv-muted">' + grp.items.length + " thread" + (grp.items.length === 1 ? "" : "s") + "</span></div>";
        html += '<div class="fv-list">';
        for (var ti = 0; ti < grp.items.length; ti++) {
          var th = grp.items[ti];
          html += '<div class="fv-row">';
          html += '<div class="fv-row-main">';
          html += '<div class="fv-row-title"><span>' + esc(th.title || "Untitled thread") + '</span><span class="fv-pill fv-pill-mono">#' + esc(th.channel_key || "updates") + "</span></div>";
          html += '<div class="fv-row-sub fv-mono">s/' + esc(th.project_slug) + " · " + esc(ago(th.created_at)) + "</div>";
          html += "</div>";
          html += '<div class="fv-row-actions">';
          html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-xs" data-fv-act="resume-thread" data-proj="' + esc(th.project_name || th.project_slug) + '" data-chan="' + esc(th.channel_key || "updates") + '" data-tid="' + esc(th.id) + '">Resume Thread ' + svgIcon("arrowRight", "fv-ic-sm") + "</button>";
          html += "</div></div>";
        }
        html += "</div></div>";
      }
      html += "</div>";
    }

    html += "</section></div>";
    return html;
  }

  function renderVaultTab() {
    var h = getHelpers();
    var esc = h.esc;
    var ago = h.ago;
    var d = getData();
    var v = d.vault || {};
    var links = Array.isArray(v.shortlinks) ? v.shortlinks : [];
    var receipts = Array.isArray(v.receipts) ? v.receipts : [];
    var studios = Array.isArray(v.studio_projects) ? v.studio_projects : [];
    var bundles = Array.isArray(v.bundles) ? v.bundles : [];

    var filtReceipts = receipts.filter(function (rc) {
      return matchesFilters("", [rc.slug, rc.host, rc.url, "receipt", "a30.run"]);
    });
    var filtStudios = studios.filter(function (sp) {
      return matchesFilters("", [sp.slug, sp.name, sp.kind, sp.visibility, "studio"]);
    });
    var filtBundles = bundles.filter(function (b) {
      return matchesFilters("", [b.title, b.bundle_sha256, b.room_id, "bundle", "awshare"]);
    });
    var filtLinks = links.filter(function (lk) {
      return matchesFilters(lk.project_slug, [lk.slug, lk.target_url, lk.note, lk.project_slug, "a30.link"]);
    });

    var html = '<div class="fv-stack">';

    // 1. Published *.a30.run Receipts & Microsites
    if (receipts.length) {
      html += '<section class="fv-panel">';
      html += '<div class="fv-panel-head">';
      html += '<div><h3 class="fv-panel-title">' + svgIcon("globe") + ' Published Receipts &amp; Microsites (*.a30.run) <span class="fv-pill fv-pill-cyan fv-pill-mono">' + filtReceipts.length + ' live</span></h3>';
      html += '<p class="fv-panel-desc">Publicly verified benchmark receipts, release pages, and microsites live across the a30.run directory.</p></div>';
      html += '<div class="fv-actions"><a class="fv-btn fv-btn-ghost fv-btn-sm" href="https://receipts.a30.run/directory" target="_blank" rel="noopener noreferrer">Open Directory ' + svgIcon("ext", "fv-ic-sm") + '</a></div>';
      html += '</div>';
      if (!filtReceipts.length) {
        html += '<div class="fv-empty">No receipts match your search filter.</div>';
      } else {
        html += '<div class="fv-grid-3">';
        for (var ri = 0; ri < filtReceipts.length; ri++) {
          var rc = filtReceipts[ri];
          var isCpRc = ui.copyFlashKey === "rc:" + rc.url;
          html += '<article class="fv-card"><div class="fv-card-top">';
          html += '<div class="fv-card-head"><span class="fv-card-title">' + esc(rc.host || rc.slug) + '</span><span class="fv-card-sub fv-mono">' + esc(rc.lastmod ? rc.lastmod.slice(0, 10) : "live") + '</span></div>';
          html += '<span class="fv-pill fv-pill-cyan">LIVE</span></div>';
          html += '<div class="fv-card-foot"><button type="button" class="fv-btn fv-btn-ghost fv-btn-xs" data-fv-act="copy-shortlink" data-slug="rc:' + esc(rc.url) + '" data-url="' + esc(rc.url) + '">' + svgIcon(isCpRc ? "check" : "copy", "fv-ic-sm") + (isCpRc ? " Copied" : " Copy") + '</button>';
          html += '<a class="fv-btn fv-btn-primary fv-btn-xs" href="' + esc(rc.url) + '" target="_blank" rel="noopener noreferrer">Open ' + svgIcon("ext", "fv-ic-sm") + '</a></div></article>';
        }
        html += '</div>';
      }
      html += '</section>';
    }

    // 2. Published Studio Apps & Generated Artifacts
    if (studios.length || bundles.length) {
      html += '<section class="fv-panel">';
      html += '<div class="fv-panel-head">';
      html += '<div><h3 class="fv-panel-title">' + svgIcon("layers") + ' Generated Studio Artifacts &amp; Verified Bundles <span class="fv-pill fv-pill-mono">' + (filtStudios.length + filtBundles.length) + '</span></h3>';
      html += '<p class="fv-panel-desc">Interactive web apps generated in openAW Studio and byte-verified awshare room artifact bundles.</p></div>';
      html += '</div>';
      if (!filtStudios.length && !filtBundles.length) {
        html += '<div class="fv-empty">No generated artifacts match your search filter.</div>';
      } else {
        html += '<div class="fv-list">';
        for (var si = 0; si < filtStudios.length; si++) {
          var sp = filtStudios[si];
          var spUrl = "/studio/" + encodeURIComponent(sp.slug);
          html += '<div class="fv-row"><div class="fv-row-main">';
          html += '<div class="fv-row-title">' + svgIcon("doc", "fv-ic-sm") + '<span>' + esc(sp.name || sp.slug) + '</span><span class="fv-pill fv-pill-mono">' + esc(sp.kind || "app") + '</span><span class="fv-pill">' + esc(sp.visibility || "private") + '</span></div>';
          html += '<div class="fv-row-sub fv-mono">' + esc(spUrl) + (sp.updated_at ? (" · " + esc(ago(sp.updated_at))) : "") + '</div>';
          html += '</div><div class="fv-row-actions">';
          html += '<a class="fv-btn fv-btn-primary fv-btn-xs" href="' + esc(spUrl) + '" target="_blank" rel="noopener noreferrer">Open ' + svgIcon("ext", "fv-ic-sm") + '</a>';
          html += '</div></div>';
        }
        for (var bi = 0; bi < filtBundles.length; bi++) {
          var b = filtBundles[bi];
          html += '<div class="fv-row"><div class="fv-row-main">';
          html += '<div class="fv-row-title">' + svgIcon("shield", "fv-ic-sm") + '<span>' + esc(b.title || "Verified Bundle") + '</span><span class="fv-pill fv-pill-cyan fv-pill-mono">awshare · ' + esc(String(b.bundle_sha256 || "").slice(0, 10)) + '</span></div>';
          html += '<div class="fv-row-sub fv-mono">' + esc(String(b.byte_length || 0)) + ' bytes · ' + esc(ago(b.created_at)) + '</div>';
          html += '</div></div>';
        }
        html += '</div>';
      }
      html += '</section>';
    }

    // 3. Share Vault & a30.link Shortlinks
    html += '<section class="fv-panel">';
    html += '<div class="fv-panel-head">';
    html += '<div><h3 class="fv-panel-title">' + svgIcon("link") + ' Share Vault &amp; a30.link Shortlinks</h3>';
    html += '<p class="fv-panel-desc">Workspace-attributed shortlinks and live a30.link routing registry with 1-click copy.</p></div>';
    html += '<div class="fv-actions"><span class="fv-pill fv-pill-mono">' + filtLinks.length + (v.a30link_total && v.a30link_total > links.length ? (" of " + v.a30link_total) : "") + " link" + (filtLinks.length === 1 ? "" : "s") + "</span></div>";
    html += "</div>";

    if (!filtLinks.length) {
      html += '<div class="fv-empty"><div>No a30.link shortlinks match your filter yet.</div><div class="fv-muted">Shortlinks created from your workspaces and encrypted shares appear here automatically.</div></div>';
    } else {
      html += '<div class="fv-list">';
      var linkCap = Math.min(filtLinks.length, 60);
      for (var i = 0; i < linkCap; i++) {
        var lk = filtLinks[i];
        var fullUrl = "https://a30.link/" + String(lk.slug || "");
        var isCopied = ui.copyFlashKey === "link:" + lk.slug;
        html += '<div class="fv-row">';
        html += '<div class="fv-row-main">';
        html += '<div class="fv-row-title"><span class="fv-mono">a30.link/' + esc(lk.slug) + "</span>";
        if (lk.project_slug) html += '<span class="fv-pill fv-pill-mono">s/' + esc(lk.project_slug) + "</span>";
        if (lk.note) html += '<span class="fv-muted">' + esc(lk.note) + '</span>';
        html += "</div>";
        html += '<div class="fv-row-sub fv-mono">' + esc(lk.target_url || "") + (lk.created_at ? " · " + esc(ago(lk.created_at)) : "") + "</div>";
        html += "</div>";
        html += '<div class="fv-row-actions">';
        html += '<button type="button" class="fv-btn fv-btn-primary fv-btn-xs" data-fv-act="copy-shortlink" data-slug="' + esc(lk.slug) + '" data-url="' + esc(fullUrl) + '">' + svgIcon(isCopied ? "check" : "copy", "fv-ic-sm") + (isCopied ? " Copied" : " Copy Link") + "</button>";
        html += '<a class="fv-btn fv-btn-ghost fv-btn-xs" href="' + esc(fullUrl) + '" target="_blank" rel="noopener noreferrer">' + svgIcon("ext", "fv-ic-sm") + " Open</a>";
        html += "</div></div>";
      }
      if (filtLinks.length > linkCap) {
        html += '<div class="fv-muted" style="padding:8px 4px">Showing latest ' + linkCap + ' of ' + filtLinks.length + ' loaded shortlinks — use the search bar above to find any slug.</div>';
      }
      html += "</div>";
    }
    html += "</section></div>";
    return html;
  }

  function renderCurrentTabBody() {
    var c = ui.ctx || {};
    var h = getHelpers();
    var tab = c.tab || "lockbox";
    var login = (c.me && c.me.login) || "member";
    if (c.loading && !c.data && !ui.lastData) {
      return '<div class="fv-loading">Syncing @' + h.esc(login) + " workspace, vault &amp; cognitive telemetry…</div>";
    }
    if (tab === "aitherone") return renderAitherOneTab();
    if (tab === "lockbox") return renderLockboxTab();
    if (tab === "strata") return renderStrataTab();
    if (tab === "brain") return renderBrainTab();
    if (tab === "agents") return renderAgentsTab();
    if (tab === "sessions") return renderSessionsTab();
    return renderVaultTab();
  }

  function triggerLiveDataForTab(tab) {
    if (tab === "lockbox") {
      ensureExaStatus(false);
    } else if (tab === "brain") {
      var bSlug = resolveActiveWorkspaceSlug(ui.activeBrainSlug);
      ui.activeBrainSlug = bSlug;
      if (bSlug) ensureBrainConnect(bSlug, false);
    } else if (tab === "agents") {
      var tSlug = resolveActiveWorkspaceSlug(ui.activeTwinsSlug);
      ui.activeTwinsSlug = tSlug;
      if (tSlug) ensureWorkspaceTwins(tSlug, false);
    }
  }

  function rerenderBodyOnly() {
    if (!ui.container) return;
    var bodyEl = ui.container.querySelector(".fv-body");
    if (bodyEl) {
      bodyEl.innerHTML = renderCurrentTabBody();
    } else {
      render(ui.container, ui.ctx);
    }
  }

  function renderShell() {
    var c = ui.ctx || {};
    var h = getHelpers();
    var esc = h.esc;
    var d = getData();
    var tab = c.tab || "lockbox";
    var login = (c.me && c.me.login) || "member";
    var workspaces = getMergedWorkspaces();

    var docsCount = getMergedDocs().length;
    var nbsCount = (d.aitherone && Array.isArray(d.aitherone.notebooks)) ? d.aitherone.notebooks.length : 0;
    var dbsCount = (d.aitherone && Array.isArray(d.aitherone.databases)) ? d.aitherone.databases.length : 0;
    var userSecretsLen = (ui.localSecretsOverride !== null ? ui.localSecretsOverride : ((d.lockbox && Array.isArray(d.lockbox.secrets)) ? d.lockbox.secrets : [])).length;
    var platSecretsLen = (d.lockbox && Array.isArray(d.lockbox.platform_secrets)) ? d.lockbox.platform_secrets.length : 0;
    var keysCount = getTokensList().length + userSecretsLen + platSecretsLen;
    var spacesCount = workspaces.length;
    var sessionsCount = Number((d.sessions && d.sessions.active_sessions) || 1);
    var strataCount = docsCount + ((d.strata && Array.isArray(d.strata.files)) ? d.strata.files.length : 0);
    var fleetAgentCount = (d.fleet && Array.isArray(d.fleet.agents)) ? d.fleet.agents.length : 0;
    var agentsCount = fleetAgentCount +
      ((d.agents && Array.isArray(d.agents.workspace_installs)) ? d.agents.workspace_installs.length : 0) +
      ((ui.activeTwinsSlug && ui.twinsCache[ui.activeTwinsSlug] && Array.isArray(ui.twinsCache[ui.activeTwinsSlug].twins)) ? ui.twinsCache[ui.activeTwinsSlug].twins.length : 0);
    var vObj = d.vault || {};
    var linksCount = Number(vObj.a30link_total || (Array.isArray(vObj.shortlinks) ? vObj.shortlinks.length : 0)) +
      (Array.isArray(vObj.receipts) ? vObj.receipts.length : 0) +
      (Array.isArray(vObj.studio_projects) ? vObj.studio_projects.length : 0) +
      (Array.isArray(vObj.bundles) ? vObj.bundles.length : 0);

    var tabCounts = {
      aitherone: docsCount + nbsCount + dbsCount,
      lockbox: keysCount,
      strata: strataCount,
      brain: spacesCount,
      agents: agentsCount,
      sessions: sessionsCount,
      vault: linksCount,
    };

    var upstreams = (d.sync && d.sync.upstreams) || {};
    var html = '<div class="fv-viewport"><div class="fv-shell">';

    // Header
    html += '<header class="fv-header">';
    html += '<div class="fv-header-left">';
    html += '<button type="button" class="fv-back" data-act="gohome">' + svgIcon("arrowLeft", "fv-ic-sm") + " Back to Chat</button>";
    html += '<div class="fv-title-row"><h2 class="fv-title">' + (tab === "agents" ? "Agents &amp; Fleet" : "Files &amp; Vault") + '</h2><span class="fv-handle">@' + esc(login) + "</span></div>";
    html += '<p class="fv-subtitle">' + (tab === "agents" ? "Your synced AitherOS GPU fleet, sovereign agents, mirrored Digital Twins, and workspace bindings." : "Sovereign docs, encrypted Lockbox keys, Strata files, live Company Brain telemetry, and mirrored Digital Twins.") + "</p>";
    html += "</div>";
    html += '<div class="fv-header-right">';
    html += '<span class="fv-pill fv-pill-cyan"><span class="fv-dot"></span>AitherIdentity SSO</span>';
    if (upstreams.mcp_gateway && upstreams.mcp_gateway.ok) {
      html += '<span class="fv-pill fv-pill-mono">MCP (' + esc(String(upstreams.mcp_gateway.backends_checked || 0)) + ")</span>";
    }
    if (upstreams.share_vault && upstreams.share_vault.ok) {
      html += '<span class="fv-pill">Share Vault</span>';
    }
    html += '<button type="button" class="fv-btn fv-btn-sm" data-fv-act="refresh"' + (c.loading ? " disabled" : "") + ">" + svgIcon("sync", "fv-ic-sm") + (c.loading ? " Syncing…" : " Sync") + "</button>";
    html += "</div></header>";

    // 5-Tile KPI Strip
    var kpis = [
      { tab: "aitherone", label: "Docs", val: docsCount, sub: "Synced Markdown", icon: "doc" },
      { tab: "aitherone", label: "Notebooks & DBs", val: nbsCount + dbsCount, sub: nbsCount + " nb · " + dbsCount + " db", icon: "db" },
      { tab: "lockbox", label: "Active Keys", val: keysCount, sub: "Scoped PATs", icon: "key" },
      { tab: "brain", label: "Spaces", val: spacesCount, sub: "Company Brains", icon: "brain" },
      { tab: "sessions", label: "Active Sessions", val: sessionsCount, sub: "Web & CLI", icon: "activity" },
    ];
    html += '<section class="fv-kpis" aria-label="Vault overview metrics">';
    for (var ki = 0; ki < kpis.length; ki++) {
      var k = kpis[ki];
      var isKpiActive = tab === k.tab && !(ki === 1 && tab === "aitherone");
      html += '<button type="button" class="fv-kpi' + (isKpiActive ? " on" : "") + '" data-fv-act="switch-tab" data-tab="' + k.tab + '">';
      html += '<div class="fv-kpi-top"><span>' + esc(k.label) + "</span>" + svgIcon(k.icon, "fv-ic-sm") + "</div>";
      html += '<div class="fv-kpi-val">' + esc(String(k.val)) + "</div>";
      html += '<div class="fv-kpi-sub">' + esc(k.sub) + "</div>";
      html += "</button>";
    }
    html += "</section>";

    // Segmented Tab Bar
    html += '<nav class="fv-tabs-wrap" aria-label="Files and Vault sections"><div class="fv-tabs">';
    for (var ti = 0; ti < TABS.length; ti++) {
      var t = TABS[ti];
      var on = tab === t.id;
      html += '<button type="button" class="fv-tab' + (on ? " on" : "") + '" data-fv-act="switch-tab" data-tab="' + t.id + '" aria-pressed="' + (on ? "true" : "false") + '">';
      html += svgIcon(t.icon, "fv-ic-sm") + "<span>" + esc(t.label) + "</span>";
      html += '<span class="fv-tab-cnt">' + esc(String(tabCounts[t.id] || 0)) + "</span>";
      html += "</button>";
    }
    html += "</div></nav>";

    // Workspace Filter Pills + Live Search Bar
    html += '<div class="fv-toolbar">';
    html += '<div class="fv-ws-pills" role="group" aria-label="Filter by workspace">';
    html += '<button type="button" class="fv-ws-pill' + (ui.wsFilter === "all" ? " on" : "") + '" data-fv-act="ws-filter" data-slug="all">All Spaces</button>';
    for (var wi = 0; wi < workspaces.length; wi++) {
      var ws = workspaces[wi];
      html += '<button type="button" class="fv-ws-pill' + (ui.wsFilter === ws.slug ? " on" : "") + '" data-fv-act="ws-filter" data-slug="' + esc(ws.slug) + '">s/' + esc(ws.slug) + "</button>";
    }
    html += "</div>";
    html += '<div class="fv-search-box">';
    html += '<span class="fv-search-ic">' + svgIcon("search", "fv-ic-sm") + "</span>";
    html += '<input type="search" class="fv-search-input" data-fv-search="1" value="' + esc(ui.query) + '" placeholder="Filter docs, keys, spaces, links…" autocomplete="off" aria-label="Search Files and Vault">';
    if (ui.query) {
      html += '<button type="button" class="fv-search-clear" data-fv-act="clear-search" aria-label="Clear search">' + svgIcon("x", "fv-ic-sm") + "</button>";
    }
    html += "</div></div>";

    // Tab Body
    html += '<div class="fv-body">' + renderCurrentTabBody() + "</div>";
    html += "</div></div>";
    return html;
  }

  // ---------- Delegated Event Handling (Strict CSP: zero inline handlers) ----------
  function bindEvents(container) {
    if (!container || container.getAttribute("data-fv-bound") === "1") return;
    container.setAttribute("data-fv-bound", "1");

    container.addEventListener("click", function (e) {
      var target = e.target && e.target.closest ? e.target.closest("[data-fv-act]") : null;
      if (!target || !container.contains(target)) return;
      var act = target.getAttribute("data-fv-act");
      var c = ui.ctx || {};
      var h = getHelpers();

      if (act === "switch-tab") {
        e.preventDefault();
        var nextTab = target.getAttribute("data-tab") || "lockbox";
        if (typeof c.onTabChange === "function") {
          c.onTabChange(nextTab);
        } else {
          c.tab = nextTab;
          render(container, c);
        }
        return;
      }

      if (act === "refresh") {
        e.preventDefault();
        ui.localTokensOverride = null;
        ui.exaFetchedOnce = false;
        ui.brainCache = {};
        ui.twinsCache = {};
        if (typeof c.onRefresh === "function") c.onRefresh();
        triggerLiveDataForTab(c.tab || "lockbox");
        return;
      }

      if (act === "ws-filter") {
        e.preventDefault();
        var nextSlug = target.getAttribute("data-slug") || "all";
        ui.wsFilter = nextSlug;
        if (nextSlug !== "all") {
          ui.activeBrainSlug = nextSlug;
          ui.activeTwinsSlug = nextSlug;
          if ((c.tab || "") === "brain") ensureBrainConnect(nextSlug, false);
          if ((c.tab || "") === "agents") ensureWorkspaceTwins(nextSlug, false);
        }
        render(container, c);
        return;
      }

      if (act === "clear-search") {
        e.preventDefault();
        ui.query = "";
        render(container, c);
        var inp = container.querySelector("[data-fv-search]");
        if (inp) inp.focus();
        return;
      }

      if (act === "toggle-doc-composer") {
        e.preventDefault();
        ui.docComposerOpen = !ui.docComposerOpen;
        rerenderBodyOnly();
        return;
      }

      if (act === "toggle-strata-composer") {
        e.preventDefault();
        ui.strataComposerOpen = !ui.strataComposerOpen;
        rerenderBodyOnly();
        return;
      }

      if (act === "upload-strata-file") {
        e.preventDefault();
        var fIn = container.querySelector("#fvUploadFile");
        if (fIn) fIn.click();
        return;
      }

      if (act === "toggle-agent-read") {
        e.preventDefault();
        var key = target.getAttribute("data-key");
        if (!key) return;
        var nextVal = !isAgentReadable(key);
        setAgentReadable(key, nextVal);
        h.toast(nextVal ? "Agents can now read this item" : "Item marked private (agents cannot read)");
        rerenderBodyOnly();
        return;
      }

      if (act === "open-project") {
        e.preventDefault();
        var pname = target.getAttribute("data-project");
        if (pname && typeof c.onOpenProject === "function") c.onOpenProject(pname);
        return;
      }

      if (act === "new-project") {
        e.preventDefault();
        if (typeof c.onNewProject === "function") c.onNewProject();
        return;
      }

      if (act === "open-universe") {
        e.preventDefault();
        if (typeof c.onOpenUniverse === "function") c.onOpenUniverse();
        return;
      }

      if (act === "open-tokens") {
        e.preventDefault();
        if (typeof c.onOpenTokens === "function") c.onOpenTokens();
        return;
      }

      if (act === "toggle-token-form") {
        e.preventDefault();
        ui.tokenFormOpen = !ui.tokenFormOpen;
        rerenderBodyOnly();
        return;
      }

      if (act === "set-token-scope") {
        e.preventDefault();
        var sc = target.getAttribute("data-scope");
        ui.tokenDraft.scopes = sc === "read" ? "read" : "read write";
        rerenderBodyOnly();
        return;
      }

      if (act === "copy-minted") {
        e.preventDefault();
        if (ui.mintedToken && ui.mintedToken.token) {
          copyText(ui.mintedToken.token, "minted-token", "API token copied");
        }
        return;
      }

      if (act === "dismiss-minted") {
        e.preventDefault();
        ui.mintedToken = null;
        rerenderBodyOnly();
        return;
      }

      if (act === "revoke-token-ask") {
        e.preventDefault();
        ui.revokeConfirmId = target.getAttribute("data-id") || null;
        rerenderBodyOnly();
        return;
      }

      if (act === "revoke-token-cancel") {
        e.preventDefault();
        ui.revokeConfirmId = null;
        rerenderBodyOnly();
        return;
      }

      if (act === "revoke-token-confirm") {
        e.preventDefault();
        var tid = target.getAttribute("data-id");
        if (!tid) return;
        ui.revokingId = tid;
        rerenderBodyOnly();
        h.apiFetch("DELETE", "/api/tokens/" + encodeURIComponent(tid))
          .then(function () {
            ui.revokingId = null;
            ui.revokeConfirmId = null;
            ui.localTokensOverride = getTokensList().filter(function (tk) { return tk.id !== tid; });
            h.toast("API token revoked");
            render(container, ui.ctx);
            if (typeof c.onRefresh === "function") c.onRefresh();
          })
          .catch(function (err) {
            ui.revokingId = null;
            h.errToast(err);
            rerenderBodyOnly();
          });
        return;
      }

      if (act === "exa-remove") {
        e.preventDefault();
        ui.exaSaving = true;
        rerenderBodyOnly();
        h.apiFetch("DELETE", "/api/exa/byok")
          .then(function (j) {
            ui.exaSaving = false;
            ui.exaStatus = {
              ok: true,
              configured: false,
              key_hint: null,
              updated_at: null,
              active_source: (j && j.active_source) || "platform",
            };
            h.toast("Exa BYOK key removed");
            rerenderBodyOnly();
          })
          .catch(function (err) {
            ui.exaSaving = false;
            h.errToast(err);
            rerenderBodyOnly();
          });
        return;
      }

      if (act === "inspect-brain") {
        e.preventDefault();
        var bSlug = target.getAttribute("data-slug") || "";
        if (!bSlug) return;
        ui.activeBrainSlug = bSlug;
        ensureBrainConnect(bSlug, false);
        rerenderBodyOnly();
        return;
      }

      if (act === "reload-brain") {
        e.preventDefault();
        var rbSlug = target.getAttribute("data-slug") || ui.activeBrainSlug;
        if (rbSlug) ensureBrainConnect(rbSlug, true);
        return;
      }

      if (act === "copy-mcp") {
        e.preventDefault();
        var mSlug = target.getAttribute("data-slug") || "";
        if (!mSlug) return;
        var cached = ui.brainCache[mSlug];
        var jsonStr = (cached && cached.connect_configs && cached.connect_configs.mcp_json) || buildMcpJsonForSlug(mSlug);
        copyText(jsonStr, "mcp:" + mSlug, "Copied MCP JSON for s/" + mSlug);
        return;
      }

      if (act === "copy-brain-prompt") {
        e.preventDefault();
        var pSlug = target.getAttribute("data-slug") || "";
        var pCached = ui.brainCache[pSlug];
        var sysPrompt = pCached && pCached.connect_configs && pCached.connect_configs.system_prompt;
        if (sysPrompt) copyText(sysPrompt, "prompt:" + pSlug, "Copied Company Brain system prompt");
        return;
      }

      if (act === "toggle-twin-form") {
        e.preventDefault();
        ui.twinFormOpen = !ui.twinFormOpen;
        rerenderBodyOnly();
        return;
      }

      if (act === "reload-twins") {
        e.preventDefault();
        var rtSlug = target.getAttribute("data-slug") || ui.activeTwinsSlug;
        if (rtSlug) ensureWorkspaceTwins(rtSlug, true);
        return;
      }

      if (act === "resume-thread") {
        e.preventDefault();
        var proj = target.getAttribute("data-proj") || "";
        var chan = target.getAttribute("data-chan") || "updates";
        var threadId = target.getAttribute("data-tid") || "";
        if (typeof c.onOpenArchive === "function") {
          c.onOpenArchive(proj, chan, threadId);
        }
        return;
      }

      if (act === "attach-fleet") {
        e.preventDefault();
        var fSlug = target.getAttribute("data-slug") || ui.activeTwinsSlug;
        if (!fSlug) return;
        target.disabled = true;
        api("POST", "/api/workspaces/" + encodeURIComponent(fSlug) + "/fleet/attach", {})
          .then(function (res) {
            toast("Synced " + (res.linked_nodes || 0) + " fleet PCs & " + (res.linked_agents || 0) + " agents to s/" + fSlug);
            ensureWorkspaceTwins(fSlug, true);
            if (typeof c.onRefresh === "function") c.onRefresh();
          })
          .catch(function (err) {
            target.disabled = false;
            errToast(err);
          });
        return;
      }

      if (act === "toggle-secret-form") {
        e.preventDefault();
        ui.secretFormOpen = !ui.secretFormOpen;
        rerenderBodyOnly();
        return;
      }

      if (act === "delete-secret") {
        e.preventDefault();
        var sid = target.getAttribute("data-id") || "";
        if (!sid) return;
        target.disabled = true;
        h.apiFetch("DELETE", "/api/my/lockbox/secrets/" + encodeURIComponent(sid))
          .then(function () {
            var curList = ui.localSecretsOverride !== null ? ui.localSecretsOverride : (((getData().lockbox && getData().lockbox.secrets) || []));
            ui.localSecretsOverride = curList.filter(function (x) { return String(x.id) !== String(sid); });
            h.toast("Secret deleted from Lockbox");
            renderShell();
          })
          .catch(function (err) {
            target.disabled = false;
            h.errToast(err);
          });
        return;
      }

      if (act === "copy-psec-cmd") {
        e.preventDefault();
        var pName = target.getAttribute("data-name") || "";
        var pCmd = target.getAttribute("data-cmd") || "";
        copyText(pCmd, "psec:" + pName, "Copied local rotation CLI for " + pName);
        return;
      }

      if (act === "copy-shortlink") {
        e.preventDefault();
        var slug = target.getAttribute("data-slug") || "";
        var url = target.getAttribute("data-url") || ("https://a30.link/" + slug);
        copyText(url, "link:" + slug, "Copied " + url);
        return;
      }
    });

    container.addEventListener("input", function (e) {
      var t = e.target;
      if (!t) return;
      if (t.getAttribute("data-fv-search") === "1") {
        ui.query = t.value || "";
        var clearBtn = container.querySelector(".fv-search-clear");
        if (ui.query && !clearBtn) {
          var box = container.querySelector(".fv-search-box");
          if (box) {
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "fv-search-clear";
            btn.setAttribute("data-fv-act", "clear-search");
            btn.setAttribute("aria-label", "Clear search");
            btn.innerHTML = svgIcon("x", "fv-ic-sm");
            box.appendChild(btn);
          }
        } else if (!ui.query && clearBtn) {
          clearBtn.remove();
        }
        rerenderBodyOnly();
        return;
      }
      var form = t.closest ? t.closest("[data-fv-form]") : null;
      if (!form) return;
      var fname = form.getAttribute("data-fv-form");
      if (fname === "new-doc") {
        if (t.name === "title") ui.docDraft.title = t.value;
        else if (t.name === "body") ui.docDraft.body = t.value;
      } else if (fname === "strata-note") {
        if (t.name === "title") ui.strataDraft.title = t.value;
        else if (t.name === "body") ui.strataDraft.body = t.value;
      } else if (fname === "mint-token") {
        if (t.name === "name") ui.tokenDraft.name = t.value;
      } else if (fname === "add-secret") {
        if (t.name === "name") ui.secretDraft.name = t.value;
        else if (t.name === "value") ui.secretDraft.value = t.value;
        else if (t.name === "note") ui.secretDraft.note = t.value;
      } else if (fname === "mirror-twin") {
        if (t.name && Object.prototype.hasOwnProperty.call(ui.twinDraft, t.name)) {
          ui.twinDraft[t.name] = t.value;
        }
      }
    });

    container.addEventListener("change", function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === "fvUploadFile" && t.files && t.files.length) {
        var pickedFiles = Array.prototype.slice.call(t.files, 0, 6);
        t.value = "";
        var workspaces = getMergedWorkspaces();
        var targetSlug = (ui.wsFilter !== "all" ? ui.wsFilter : (ui.strataDraft.slug || (workspaces[0] ? workspaces[0].slug : "")));
        if (!targetSlug) { h.toast("Join or create a workspace first"); return; }
        ui.strataUploading = true;
        rerenderBodyOnly();
        Promise.all(pickedFiles.map(function (file) {
          if (file.size > 10 * 1024 * 1024) {
            h.toast(file.name + " exceeds 10 MB limit");
            return Promise.resolve(null);
          }
          var fd = new FormData();
          fd.append("file", file, file.name || "file");
          return h.apiFetch("POST", "/api/workspaces/" + encodeURIComponent(targetSlug) + "/files", fd)
            .then(function (j) {
              var f = j && j.file;
              return f ? Object.assign({}, f, { source: "workspace_file" }) : null;
            })
            .catch(function (err) { h.errToast(err); return null; });
        })).then(function (results) {
          ui.strataUploading = false;
          var added = results.filter(Boolean);
          if (added.length) {
            ui.uploadedFiles = added.concat(ui.uploadedFiles);
            h.toast("Uploaded " + added.length + (added.length === 1 ? " file" : " files") + " to s/" + targetSlug);
            if (typeof (ui.ctx && ui.ctx.onRefresh) === "function") ui.ctx.onRefresh();
          }
          rerenderBodyOnly();
        });
        return;
      }
      if (t.getAttribute("data-fv-select") === "twins-ws") {
        var nextWs = String(t.value || "").toLowerCase();
        ui.activeTwinsSlug = nextWs;
        try { localStorage.setItem("openaw.twins_ws", nextWs); } catch (_) {}
        ensureWorkspaceTwins(nextWs, false);
        rerenderBodyOnly();
        return;
      }
      var form = t.closest ? t.closest("[data-fv-form]") : null;
      if (!form) return;
      var fname = form.getAttribute("data-fv-form");
      if (fname === "new-doc" && t.name === "slug") ui.docDraft.slug = t.value;
      else if (fname === "strata-note" && t.name === "slug") ui.strataDraft.slug = t.value;
      else if (fname === "add-secret" && t.name === "scope") ui.secretDraft.scope = t.value;
      else if (fname === "mirror-twin" && t.name) ui.twinDraft[t.name] = t.value;
    });

    container.addEventListener("submit", function (e) {
      var form = e.target && e.target.closest ? e.target.closest("[data-fv-form]") : null;
      if (!form || !container.contains(form)) return;
      e.preventDefault();
      var fname = form.getAttribute("data-fv-form");
      var c = ui.ctx || {};
      var h = getHelpers();

      if (fname === "add-secret") {
        var sNameEl = form.querySelector('[name="name"]');
        var sScopeEl = form.querySelector('[name="scope"]');
        var sValEl = form.querySelector('[name="value"]');
        var sNoteEl = form.querySelector('[name="note"]');
        var sName = String((sNameEl && sNameEl.value) || "").trim();
        var sScope = String((sScopeEl && sScopeEl.value) || "personal").trim();
        var sVal = String((sValEl && sValEl.value) || "").trim();
        var sNote = String((sNoteEl && sNoteEl.value) || "").trim();
        if (!sName || !sVal) return h.toast("Secret name and value are required");
        ui.secretSaving = true;
        rerenderBodyOnly();
        h.apiFetch("POST", "/api/my/lockbox/secrets", { name: sName, scope: sScope, value: sVal, note: sNote })
          .then(function (j) {
            ui.secretSaving = false;
            ui.secretFormOpen = false;
            ui.secretDraft = { name: "", scope: "personal", value: "", note: "" };
            var curList = ui.localSecretsOverride !== null ? ui.localSecretsOverride : (((getData().lockbox && getData().lockbox.secrets) || []));
            if (j && j.secret) {
              var next = curList.filter(function (x) { return String(x.id) !== String(j.secret.id); });
              next.unshift(j.secret);
              ui.localSecretsOverride = next;
            }
            h.toast("Encrypted & saved " + sName + " to Lockbox");
            renderShell();
          })
          .catch(function (err) {
            ui.secretSaving = false;
            rerenderBodyOnly();
            h.errToast(err);
          });
        return;
      }

      if (fname === "new-doc" || fname === "strata-note") {
        var isStrata = fname === "strata-note";
        var slugEl = form.querySelector('[name="slug"]');
        var titleEl = form.querySelector('[name="title"]');
        var bodyEl = form.querySelector('[name="body"]');
        var slug = String((slugEl && slugEl.value) || "").trim();
        var title = String((titleEl && titleEl.value) || "").trim();
        var content_md = String((bodyEl && bodyEl.value) || "");
        if (!slug) return h.toast("Select a workspace first");
        if (!title) return h.toast("Enter a document title");
        if (isStrata) ui.strataSaving = true;
        else ui.docSaving = true;
        rerenderBodyOnly();
        h.apiFetch("POST", "/api/projects/" + encodeURIComponent(slug) + "/docs", {
          title: title,
          content_md: content_md,
          summary: isStrata ? "Created from Strata Files" : "Created from AitherOne Vault",
        })
          .then(function (j) {
            var wsObj = getMergedWorkspaces().find(function (w) { return w.slug === slug; });
            var created = (j && j.doc) || {};
            ui.createdDocs.unshift({
              id: created.id || ("local_" + Date.now()),
              title: created.title || title,
              slug: created.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
              updated_at: created.updated_at || new Date().toISOString(),
              project_slug: slug,
              project_name: (wsObj && wsObj.name) || slug,
            });
            if (isStrata) {
              ui.strataSaving = false;
              ui.strataComposerOpen = false;
              ui.strataDraft = { slug: slug, title: "", body: "" };
            } else {
              ui.docSaving = false;
              ui.docComposerOpen = false;
              ui.docDraft = { slug: slug, title: "", body: "" };
            }
            h.toast("Published \"" + title + "\" to s/" + slug);
            render(container, ui.ctx);
            if (typeof c.onRefresh === "function") c.onRefresh();
          })
          .catch(function (err) {
            if (isStrata) ui.strataSaving = false;
            else ui.docSaving = false;
            h.errToast(err);
            rerenderBodyOnly();
          });
        return;
      }

      if (fname === "mint-token") {
        var nameEl = form.querySelector('[name="name"]');
        var tokName = String((nameEl && nameEl.value) || ui.tokenDraft.name || "MCP client").trim();
        var scopes = ui.tokenDraft.scopes === "read" ? "read" : "read write";
        ui.tokenSaving = true;
        rerenderBodyOnly();
        h.apiFetch("POST", "/api/tokens", { name: tokName, scopes: scopes })
          .then(function (j) {
            ui.tokenSaving = false;
            ui.tokenFormOpen = false;
            ui.mintedToken = {
              id: j.id,
              token: j.token,
              scopes: j.scopes || scopes,
              name: tokName,
            };
            var cur = getTokensList().slice();
            cur.unshift({
              id: j.id,
              name: tokName,
              scopes: j.scopes || scopes,
              created_at: new Date().toISOString(),
              last_used_at: null,
              expires_at: null,
            });
            ui.localTokensOverride = cur;
            h.toast("API token minted — copy it now");
            render(container, ui.ctx);
            if (typeof c.onRefresh === "function") c.onRefresh();
          })
          .catch(function (err) {
            ui.tokenSaving = false;
            h.errToast(err);
            rerenderBodyOnly();
          });
        return;
      }

      if (fname === "exa-byok") {
        var keyEl = form.querySelector('[name="api_key"]');
        var rawKey = String((keyEl && keyEl.value) || "").trim();
        if (!rawKey || rawKey.length < 12) {
          h.toast("Paste a valid Exa API key first");
          return;
        }
        ui.exaSaving = true;
        rerenderBodyOnly();
        h.apiFetch("PUT", "/api/exa/byok", { api_key: rawKey, verify: true })
          .then(function (j) {
            ui.exaSaving = false;
            ui.exaStatus = {
              ok: true,
              configured: true,
              key_hint: (j && j.key_hint) || "AES-256-GCM",
              updated_at: (j && j.updated_at) || new Date().toISOString(),
              active_source: "byok_user",
            };
            h.toast("Exa BYOK key verified & saved");
            rerenderBodyOnly();
          })
          .catch(function (err) {
            ui.exaSaving = false;
            h.errToast(err);
            rerenderBodyOnly();
          });
        return;
      }

      if (fname === "mirror-twin") {
        var tSlug = resolveActiveWorkspaceSlug(ui.activeTwinsSlug);
        if (!tSlug) return h.toast("Select a workspace first");
        var handle = String((form.querySelector('[name="handle"]') || {}).value || "").trim();
        if (!handle) return h.toast("Enter a twin handle");
        var displayName = String((form.querySelector('[name="display_name"]') || {}).value || "").trim() || ("@" + handle);
        var runtime = String((form.querySelector('[name="source_runtime"]') || {}).value || "aither");
        var mode = String((form.querySelector('[name="mirror_mode"]') || {}).value || "digital_twin");
        var persona = String((form.querySelector('[name="persona_summary"]') || {}).value || "").trim();
        ui.twinSaving = true;
        rerenderBodyOnly();
        h.apiFetch("POST", "/api/workspaces/" + encodeURIComponent(tSlug) + "/twins", {
          handle: handle,
          display_name: displayName,
          source_runtime: runtime,
          mirror_mode: mode,
          persona_summary: persona,
        })
          .then(function () {
            ui.twinSaving = false;
            ui.twinFormOpen = false;
            ui.twinDraft = { handle: "", display_name: "", source_runtime: "aither", mirror_mode: "digital_twin", persona_summary: "" };
            h.toast("Mirrored @" + handle + " into s/" + tSlug);
            ensureWorkspaceTwins(tSlug, true);
          })
          .catch(function (err) {
            ui.twinSaving = false;
            h.errToast(err);
            rerenderBodyOnly();
          });
      }
    });
  }

  function renderSignedOutAgents() {
    var jobs = [
      { code: "LY", name: "Lyra", job: "Research a topic with cited sources", desc: "Runs multi-source deep research, checks claims against real URLs, and writes citation-backed briefs." },
      { code: "LW", name: "LyraWiki", job: "Keep workspace docs and wikis fresh", desc: "Turns chats, meetings, and specs into a linked living wiki automatically synced to your Workspace." },
      { code: "DM", name: "Demiurge", job: "Review code, run tests & ship PRs", desc: "Audits diffs, runs sandboxed verification tests, and coordinates engineering tasks inside your repos." },
      { code: "PL", name: "Plutus", job: "Track deals, grants & TaxDesk workpapers", desc: "Automates SalesCompel CRM outreach, grant discovery, and CPA-ready 1040 / 1099-B exports." },
      { code: "AT", name: "Atlas", job: "Run models on your own PC at $0/task", desc: "Pairs your local GPU or laptop over AitherMesh so your agents run privately on hardware you own." },
      { code: "VS", name: "Vesta", job: "Enforce zero-trust permissions & audit logs", desc: "Guards Lockbox secrets, approves external sends, and keeps every agent action hash-chained." },
    ];
    return (
      '<div class="fv-shell" style="max-width:960px;margin:0 auto;padding:28px 20px">' +
        '<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:20px;border-bottom:1px solid var(--line);padding-bottom:16px">' +
          '<div>' +
            '<h1 style="margin:0 0 6px;font-size:22px;color:var(--ink)">AI Teammates &amp; Agents</h1>' +
            '<p style="margin:0;font-size:13.5px;color:var(--muted)">Pick an agent for the job — run in openAW cloud or privately on your own PC at $0/task.</p>' +
          '</div>' +
          '<button type="button" class="btn primary" data-act="signup" style="padding:9px 16px;font-size:13px">Create Free Account →</button>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px">' +
          jobs.map(function (j) {
            return (
              '<div style="border:1px solid var(--line);background:var(--sheet,var(--surface));border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:8px">' +
                '<div style="display:flex;align-items:center;gap:10px">' +
                  '<span style="width:30px;height:30px;border-radius:7px;background:var(--accent-soft);color:var(--accent);font-family:var(--mono,monospace);font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line)">' + j.code + '</span>' +
                  '<div><div style="font-size:14px;font-weight:700;color:var(--ink)">' + j.name + '</div><div style="font-size:12px;color:var(--accent)">' + j.job + '</div></div>' +
                '</div>' +
                '<p style="margin:0;font-size:12.5px;line-height:1.5;color:var(--muted)">' + j.desc + '</p>' +
              '</div>'
            );
          }).join("") +
        '</div>' +
      '</div>'
    );
  }

  function render(container, ctx) {
    if (!container) return;
    ui.container = container;
    ui.ctx = ctx || {};
    if (!ui.ctx.me) {
      container.innerHTML = renderSignedOutAgents();
      return;
    }
    if (ui.ctx.data) {
      ui.lastData = ui.ctx.data;
    }
    if (ui.ctx.data && ui.ctx.data.lockbox && Array.isArray(ui.ctx.data.lockbox.tokens)) {
      // Once fresh server data lands, drop optimistic override if counts/data synced
      if (ui.localTokensOverride && !ui.revokingId && !ui.tokenSaving) {
        ui.localTokensOverride = null;
      }
    }
    bindEvents(container);
    container.innerHTML = renderShell();
    triggerLiveDataForTab(ui.ctx.tab || "lockbox");
  }

  window.OpenAWFilesVault = {
    render: render,
  };
})();
