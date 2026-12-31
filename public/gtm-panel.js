/* openAW Native Headless GTM & RevOps Console + Enterprise Scoping Form Handler
 * Exposes window.OpenAWGtmPanel (IIFE, strict-CSP safe — zero inline event handlers).
 * Aesthetic: Aitherium Obsidian (#07080B / #0C0E13, 1px hairlines, Inter + JetBrains Mono).
 */
(function () {
  "use strict";

  var STYLE_ID = "openaw-gtm-panel-styles";

  var COMPANY_STAGES = ["prospect", "active", "expansion", "at_risk", "churned"];
  var COMPANY_SIZE_TIERS = ["startup", "smb", "mid_market", "enterprise"];
  var LIFECYCLE_STAGES = [
    "subscriber",
    "lead",
    "mql",
    "sql",
    "opportunity",
    "customer",
    "evangelist",
  ];
  var TICKET_STATUSES = [
    "open",
    "in_progress",
    "waiting_customer",
    "resolved",
    "closed",
  ];
  var TICKET_PRIORITIES = ["low", "normal", "high", "urgent"];
  var FIELD_TYPES = [
    "string",
    "number",
    "boolean",
    "enum",
    "date",
    "url",
    "email",
    "ref",
  ];
  var WORKFLOW_EVENTS = [
    "company.created",
    "company.updated",
    "contact.created",
    "contact.updated",
    "ticket.created",
    "ticket.status_changed",
    "deal.stage_changed",
    "record.created",
    "record.updated",
    "activity.logged",
  ];
  var CONDITION_OPS = [
    "eq",
    "neq",
    "in",
    "gte",
    "lte",
    "gt",
    "lt",
    "contains",
    "exists",
  ];
  var WORKFLOW_ACTIONS = [
    { value: "set_field", label: "Set Field (set_field)" },
    { value: "create_ticket", label: "Create Ticket (create_ticket)" },
    { value: "log_activity", label: "Log Activity (log_activity)" },
    { value: "post_channel", label: "Post to Channel (post_channel)" },
    { value: "emit_webhook", label: "Emit Signed Webhook (emit_webhook)" },
    { value: "require_decision_card", label: "Decision Card Gate (require_decision_card)" },
  ];

  // ── Pure Safe Helpers ───────────────────────────────────────────────────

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
        else if (k === "disabled") node.disabled = Boolean(v);
        else if (k === "dataset" && typeof v === "object") {
          for (var dk in v) {
            if (Object.prototype.hasOwnProperty.call(v, dk)) {
              node.dataset[dk] = String(v[dk]);
            }
          }
        } else if (k.indexOf("on") === 0 && typeof v === "function") {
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
        if (typeof c === "string" || typeof c === "number") {
          node.appendChild(document.createTextNode(String(c)));
        } else if (c && c.nodeType) {
          node.appendChild(c);
        }
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function fmtUsd(amount) {
    var n = Number(amount || 0);
    if (!Number.isFinite(n)) return "$0";
    return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }

  function fmtAgo(iso, nowMs) {
    if (!iso) return "—";
    var ts = Date.parse(iso);
    if (Number.isNaN(ts)) return String(iso);
    var refNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    var delta = refNow - ts;
    if (delta < -60000) return "scheduled";
    var sec = Math.max(0, Math.floor(delta / 1000));
    if (sec < 60) return "just now";
    if (sec < 3600) return Math.floor(sec / 60) + "m ago";
    if (sec < 86400) return Math.floor(sec / 3600) + "h ago";
    return Math.floor(sec / 86400) + "d ago";
  }

  function parseCsv(raw) {
    return String(raw || "")
      .split(",")
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
  }

  function copyText(text, onDone) {
    var s = String(text || "");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(s)
        .then(function () {
          if (onDone) onDone(true);
        })
        .catch(function () {
          if (onDone) onDone(false);
        });
    } else if (onDone) {
      onDone(false);
    }
  }

  async function gtmApi(method, path, body) {
    var opts = {
      method: method,
      credentials: "same-origin",
      headers: { accept: "application/json" },
    };
    if (method !== "GET") {
      opts.headers["x-openaw-csrf"] = "1";
      if (body !== undefined && body !== null) {
        opts.headers["content-type"] = "application/json";
        opts.body = JSON.stringify(body);
      }
    }
    var res = await fetch(path, opts);
    var data = null;
    try {
      data = await res.json();
    } catch (_) {
      data = null;
    }
    if (!res.ok) {
      var msg =
        (data && data.error && (data.error.message || data.error)) ||
        (data && data.message) ||
        "Request failed (" + res.status + ")";
      var err = new Error(String(msg));
      err.status = res.status;
      err.code = data && data.error && data.error.code ? String(data.error.code) : "";
      throw err;
    }
    return data || {};
  }

  // ── Scoped Aitherium Obsidian CSS ───────────────────────────────────────

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".gtm-shell {",
      "  --gtm-bg: #07080B;",
      "  --gtm-surf: #0C0E13;",
      "  --gtm-surf-2: #11141C;",
      "  --gtm-line: rgba(255, 255, 255, 0.08);",
      "  --gtm-line-hi: rgba(56, 189, 248, 0.34);",
      "  --gtm-text: #F2F5FA;",
      "  --gtm-muted: #98A3B8;",
      "  --gtm-dim: #667085;",
      "  --gtm-cyan: #38BDF8;",
      "  --gtm-green: #34D399;",
      "  --gtm-gold: #F5B841;",
      "  --gtm-red: #F87171;",
      "  --gtm-sans: 'Inter', system-ui, -apple-system, sans-serif;",
      "  --gtm-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;",
      "  background: var(--gtm-bg);",
      "  color: var(--gtm-text);",
      "  font-family: var(--gtm-sans);",
      "  min-height: 100%;",
      "  padding: 18px 20px 36px;",
      "  box-sizing: border-box;",
      "  scrollbar-color: rgba(255,255,255,0.16) #07080B;",
      "  scrollbar-width: thin;",
      "}",
      ".gtm-shell *, .gtm-shell *::before, .gtm-shell *::after { box-sizing: border-box; }",
      ".gtm-shell ::-webkit-scrollbar { width: 8px; height: 8px; }",
      ".gtm-shell ::-webkit-scrollbar-track { background: #07080B; }",
      ".gtm-shell ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.14); border-radius: 4px; }",
      ".gtm-shell ::-webkit-scrollbar-thumb:hover { background: rgba(56, 189, 248,0.35); }",
      ".gtm-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding-bottom: 14px; border-bottom: 1px solid var(--gtm-line); margin-bottom: 14px; }",
      ".gtm-title-wrap { display: flex; flex-direction: column; gap: 4px; }",
      ".gtm-kicker { font-family: var(--gtm-mono); font-size: 10.5px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--gtm-cyan); }",
      ".gtm-title { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: var(--gtm-text); display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }",
      ".gtm-sub { margin: 0; font-size: 13px; color: var(--gtm-muted); }",
      ".gtm-header-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }",
      ".gtm-tabs { display: flex; gap: 6px; flex-wrap: wrap; padding-bottom: 14px; border-bottom: 1px solid var(--gtm-line); margin-bottom: 16px; }",
      ".gtm-tab { background: var(--gtm-surf); color: var(--gtm-muted); border: 1px solid var(--gtm-line); border-radius: 8px; padding: 7px 12px; font-size: 12.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; font-family: var(--gtm-sans); transition: border-color .12s ease, color .12s ease, background .12s ease; }",
      ".gtm-tab:hover { color: var(--gtm-text); border-color: rgba(255,255,255,0.18); }",
      ".gtm-tab.active { color: var(--gtm-cyan); border-color: var(--gtm-line-hi); background: rgba(56, 189, 248,0.08); }",
      ".gtm-tab-ct { font-family: var(--gtm-mono); font-size: 10.5px; padding: 1px 6px; border-radius: 999px; background: rgba(255,255,255,0.07); color: var(--gtm-text); }",
      ".gtm-tab.active .gtm-tab-ct { background: rgba(56, 189, 248,0.16); color: var(--gtm-cyan); }",
      ".gtm-tab-ct.alert { background: rgba(245,184,65,0.18); color: var(--gtm-gold); border: 1px solid rgba(245,184,65,0.45); }",
      ".gtm-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 12px; border-radius: 7px; font-size: 12.5px; font-weight: 600; cursor: pointer; border: 1px solid var(--gtm-line); background: var(--gtm-surf-2); color: var(--gtm-text); font-family: var(--gtm-sans); text-decoration: none; }",
      ".gtm-btn:hover { border-color: rgba(255,255,255,0.22); }",
      ".gtm-btn:disabled { opacity: 0.5; cursor: not-allowed; }",
      ".gtm-btn.primary { background: var(--gtm-cyan); color: #07080B; border-color: var(--gtm-cyan); font-weight: 700; }",
      ".gtm-btn.primary:hover { opacity: 0.92; }",
      ".gtm-btn.danger { color: var(--gtm-red); border-color: rgba(248,113,113,0.32); background: rgba(248,113,113,0.08); }",
      ".gtm-btn.sm { padding: 5px 9px; font-size: 11.5px; }",
      ".gtm-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 16px; }",
      ".gtm-kpi { background: var(--gtm-surf); border: 1px solid var(--gtm-line); border-radius: 10px; padding: 13px 14px; }",
      ".gtm-kpi-lbl { font-family: var(--gtm-mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--gtm-dim); }",
      ".gtm-kpi-val { font-family: var(--gtm-mono); font-size: 22px; font-weight: 700; color: var(--gtm-text); margin-top: 4px; letter-spacing: -0.02em; }",
      ".gtm-kpi-val.cyan { color: var(--gtm-cyan); }",
      ".gtm-kpi-val.green { color: var(--gtm-green); }",
      ".gtm-kpi-val.gold { color: var(--gtm-gold); }",
      ".gtm-kpi-sub { font-size: 11.5px; color: var(--gtm-muted); margin-top: 2px; }",
      ".gtm-card { background: var(--gtm-surf); border: 1px solid var(--gtm-line); border-radius: 11px; padding: 16px; margin-bottom: 14px; }",
      ".gtm-card.hi { border-color: var(--gtm-line-hi); }",
      ".gtm-card.gate-alert { border-color: rgba(245,184,65,0.52); background: linear-gradient(135deg, rgba(245,184,65,0.10), var(--gtm-surf) 55%); }",
      ".gtm-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }",
      ".gtm-card-head h3 { margin: 0; font-size: 14.5px; font-weight: 700; color: var(--gtm-text); }",
      ".gtm-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }",
      ".gtm-toolbar-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }",
      ".gtm-input, .gtm-select, .gtm-textarea { background: #080A0F; color: var(--gtm-text); border: 1px solid var(--gtm-line); border-radius: 7px; padding: 7px 10px; font-size: 12.5px; font-family: var(--gtm-sans); outline: none; }",
      ".gtm-input:focus, .gtm-select:focus, .gtm-textarea:focus { border-color: var(--gtm-line-hi); }",
      ".gtm-input.mono, .gtm-textarea.mono { font-family: var(--gtm-mono); font-size: 12px; }",
      ".gtm-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 12px; }",
      ".gtm-field { display: flex; flex-direction: column; gap: 4px; }",
      ".gtm-field label { font-family: var(--gtm-mono); font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--gtm-muted); }",
      ".gtm-field.full { grid-column: 1 / -1; }",
      ".gtm-table-wrap { overflow-x: auto; border: 1px solid var(--gtm-line); border-radius: 10px; background: var(--gtm-surf); }",
      ".gtm-table { width: 100%; border-collapse: collapse; min-width: 640px; font-size: 12.5px; }",
      ".gtm-table th, .gtm-table td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--gtm-line); vertical-align: middle; }",
      ".gtm-table th { font-family: var(--gtm-mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--gtm-dim); background: var(--gtm-surf-2); }",
      ".gtm-table tr:last-child td { border-bottom: none; }",
      ".gtm-table tr:hover td { background: rgba(255,255,255,0.02); }",
      ".gtm-badge { display: inline-flex; align-items: center; gap: 5px; font-family: var(--gtm-mono); font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--gtm-line); color: var(--gtm-muted); background: var(--gtm-surf-2); white-space: nowrap; }",
      ".gtm-badge.cyan { color: var(--gtm-cyan); border-color: rgba(56, 189, 248,0.4); background: rgba(56, 189, 248,0.09); }",
      ".gtm-badge.green { color: var(--gtm-green); border-color: rgba(52,211,153,0.4); background: rgba(52,211,153,0.1); }",
      ".gtm-badge.gold { color: var(--gtm-gold); border-color: rgba(245,184,65,0.48); background: rgba(245,184,65,0.12); }",
      ".gtm-badge.red { color: var(--gtm-red); border-color: rgba(248,113,113,0.45); background: rgba(248,113,113,0.1); }",
      ".gtm-mono { font-family: var(--gtm-mono); font-size: 11.5px; }",
      ".gtm-dim { color: var(--gtm-dim); font-size: 11.5px; }",
      ".gtm-muted { color: var(--gtm-muted); font-size: 12.5px; }",
      ".gtm-banner { border: 1px solid var(--gtm-line); border-radius: 9px; padding: 10px 13px; margin-bottom: 12px; font-size: 12.5px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }",
      ".gtm-banner.ok { border-color: rgba(52,211,153,0.45); background: rgba(52,211,153,0.09); color: #A7F3D0; }",
      ".gtm-banner.err { border-color: rgba(248,113,113,0.45); background: rgba(248,113,113,0.09); color: #FECACA; }",
      ".gtm-banner.warn { border-color: rgba(245,184,65,0.5); background: rgba(245,184,65,0.1); color: #FDE68A; }",
      ".gtm-endpoint-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border: 1px solid var(--gtm-line); border-radius: 8px; background: #080A0F; margin-bottom: 8px; flex-wrap: wrap; }",
      ".gtm-endpoint-row:last-child { margin-bottom: 0; }",
      ".gtm-pills { display: flex; gap: 5px; flex-wrap: wrap; }",
      ".gtm-run-item { border: 1px solid var(--gtm-line); border-radius: 9px; padding: 12px 14px; background: #080A0F; margin-bottom: 9px; }",
      ".gtm-run-item.gate { border-left: 3px solid var(--gtm-gold); border-color: rgba(245,184,65,0.48); background: linear-gradient(90deg, rgba(245,184,65,0.09), #080A0F 48%); }",
      ".gtm-run-item.err { border-left: 3px solid var(--gtm-red); border-color: rgba(248,113,113,0.4); }",
      ".gtm-run-item.ok { border-left: 3px solid var(--gtm-green); }",
      ".gtm-empty { padding: 26px 18px; text-align: center; color: var(--gtm-muted); border: 1px dashed var(--gtm-line); border-radius: 10px; background: rgba(255,255,255,0.01); font-size: 13px; }",
      ".gtm-split { display: grid; grid-template-columns: 310px minmax(0, 1fr); gap: 14px; align-items: start; }",
      "@media (max-width: 860px) { .gtm-split { grid-template-columns: 1fr; } }",
      ".gtm-schema-item { width: 100%; text-align: left; background: #080A0F; border: 1px solid var(--gtm-line); border-radius: 9px; padding: 11px 12px; color: var(--gtm-text); cursor: pointer; margin-bottom: 8px; display: block; font-family: var(--gtm-sans); }",
      ".gtm-schema-item:hover { border-color: rgba(255,255,255,0.2); }",
      ".gtm-schema-item.active { border-color: var(--gtm-line-hi); background: rgba(56, 189, 248,0.07); }",
      ".gtm-builder-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; align-items: end; padding: 10px; border: 1px solid var(--gtm-line); border-radius: 8px; background: #080A0F; margin-bottom: 8px; }",
      ".gtm-auth-wall { max-width: 680px; margin: 18px auto; border: 1px solid var(--gtm-line-hi); background: linear-gradient(135deg, rgba(56, 189, 248,0.08), var(--gtm-surf) 55%); border-radius: 12px; padding: 24px; }",
    ].join("\n");
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ── Badge Tone Helpers ──────────────────────────────────────────────────

  function stageBadgeClass(stage) {
    if (stage === "active" || stage === "expansion") return "gtm-badge green";
    if (stage === "at_risk" || stage === "churned") return "gtm-badge red";
    return "gtm-badge cyan";
  }

  function lifecycleBadgeClass(stage) {
    if (stage === "customer" || stage === "evangelist") return "gtm-badge green";
    if (stage === "sql" || stage === "opportunity") return "gtm-badge cyan";
    if (stage === "mql") return "gtm-badge gold";
    return "gtm-badge";
  }

  function scoreBadgeClass(score) {
    var n = Number(score || 0);
    if (n >= 80) return "gtm-badge green";
    if (n >= 40) return "gtm-badge gold";
    return "gtm-badge";
  }

  function ticketStatusBadgeClass(status) {
    if (status === "resolved") return "gtm-badge green";
    if (status === "in_progress") return "gtm-badge cyan";
    if (status === "waiting_customer") return "gtm-badge gold";
    if (status === "open") return "gtm-badge red";
    return "gtm-badge";
  }

  function ticketPriorityBadgeClass(prio) {
    if (prio === "urgent") return "gtm-badge red";
    if (prio === "high") return "gtm-badge gold";
    if (prio === "normal") return "gtm-badge cyan";
    return "gtm-badge";
  }

  function runStatusBadge(status) {
    if (status === "awaiting_decision") {
      return el("span", { className: "gtm-badge gold", text: "AWAITING DECISION GATE" });
    }
    if (status === "partial_error") {
      return el("span", { className: "gtm-badge red", text: "PARTIAL ERROR" });
    }
    return el("span", { className: "gtm-badge green", text: String(status || "completed").toUpperCase() });
  }

  // ── Main Space GTM Console Instance ─────────────────────────────────────

  var activeInstance = null;

  function createPanel(container, opts) {
    ensureStyles();
    var slug = String((opts && opts.slug) || "openaw").toLowerCase();
    var projectName = String((opts && opts.projectName) || slug);
    var base = "/api/projects/" + encodeURIComponent(slug) + "/gtm";

    var st = {
      tab: (opts && opts.initialTab) || "overview",
      signedIn: Boolean(opts && opts.signedIn),
      isLead: Boolean(opts && opts.isLead),
      canWrite: Boolean(opts && opts.canWrite),
      authError: null,
      loading: false,
      notice: null,
      overview: null,
      companies: [],
      companyFilterStage: "",
      companyQuery: "",
      showCompanyForm: false,
      contacts: [],
      contactFilterStage: "",
      contactQuery: "",
      showContactForm: false,
      tickets: [],
      ticketFilterStatus: "",
      ticketFilterPriority: "",
      showTicketForm: false,
      schemas: [],
      selectedSchemaSlug: "",
      records: [],
      showSchemaModal: false,
      schemaDraftFields: [
        { name: "region", label: "Region", type: "enum", options: "us-east, eu-west, on-prem", required: true },
        { name: "active", label: "Active", type: "boolean", options: "", required: false },
      ],
      workflows: [],
      runs: [],
      runsFilter: "all",
      showWorkflowForm: false,
      wfConditions: [{ field: "lead_score", op: "gte", value: "80" }],
      wfActions: [{ type: "require_decision_card", summary: "Approve outbound follow-up for {{email}}", risk: "amber" }],
      destroyed: false,
    };

    function notify(kind, text) {
      st.notice = { kind: kind, text: text };
      if (opts && typeof opts.onToast === "function" && kind !== "err") {
        try {
          opts.onToast(text);
        } catch (_) {}
      }
      render();
    }

    function summarizeRuns(runs) {
      if (!Array.isArray(runs) || runs.length === 0) return "";
      var gates = runs.filter(function (r) {
        return r && r.status === "awaiting_decision";
      }).length;
      if (gates > 0) {
        return " · " + runs.length + " workflow run(s), " + gates + " awaiting Decision Gate";
      }
      return " · " + runs.length + " workflow run(s) executed";
    }

    async function loadOverview() {
      st.loading = true;
      st.authError = null;
      render();
      try {
        st.overview = await gtmApi("GET", base + "/overview");
        st.authError = null;
      } catch (err) {
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          st.authError = { status: err.status, message: err.message };
        } else {
          st.notice = { kind: "err", text: err.message };
        }
      } finally {
        st.loading = false;
        render();
      }
    }

    async function loadCompanies() {
      st.loading = true;
      render();
      try {
        var qp = new URLSearchParams();
        if (st.companyFilterStage) qp.set("stage", st.companyFilterStage);
        if (st.companyQuery) qp.set("q", st.companyQuery);
        var qs = qp.toString() ? "?" + qp.toString() : "";
        var res = await gtmApi("GET", base + "/companies" + qs);
        st.companies = Array.isArray(res.companies) ? res.companies : [];
        st.authError = null;
      } catch (err) {
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          st.authError = { status: err.status, message: err.message };
        } else {
          st.notice = { kind: "err", text: err.message };
        }
      } finally {
        st.loading = false;
        render();
      }
    }

    async function loadContacts() {
      st.loading = true;
      render();
      try {
        var qp = new URLSearchParams();
        if (st.contactFilterStage) qp.set("lifecycle_stage", st.contactFilterStage);
        if (st.contactQuery) qp.set("q", st.contactQuery);
        var qs = qp.toString() ? "?" + qp.toString() : "";
        var [cRes, coRes] = await Promise.all([
          gtmApi("GET", base + "/contacts" + qs),
          st.companies.length ? Promise.resolve({ companies: st.companies }) : gtmApi("GET", base + "/companies?limit=100").catch(function () { return { companies: [] }; }),
        ]);
        st.contacts = Array.isArray(cRes.contacts) ? cRes.contacts : [];
        if (Array.isArray(coRes.companies)) st.companies = coRes.companies;
        st.authError = null;
      } catch (err) {
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          st.authError = { status: err.status, message: err.message };
        } else {
          st.notice = { kind: "err", text: err.message };
        }
      } finally {
        st.loading = false;
        render();
      }
    }

    async function loadTickets() {
      st.loading = true;
      render();
      try {
        var qp = new URLSearchParams();
        if (st.ticketFilterStatus) qp.set("status", st.ticketFilterStatus);
        if (st.ticketFilterPriority) qp.set("priority", st.ticketFilterPriority);
        var qs = qp.toString() ? "?" + qp.toString() : "";
        var res = await gtmApi("GET", base + "/tickets" + qs);
        st.tickets = Array.isArray(res.tickets) ? res.tickets : [];
        st.authError = null;
      } catch (err) {
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          st.authError = { status: err.status, message: err.message };
        } else {
          st.notice = { kind: "err", text: err.message };
        }
      } finally {
        st.loading = false;
        render();
      }
    }

    async function loadSchemasAndRecords(preferSlug) {
      st.loading = true;
      render();
      try {
        var res = await gtmApi("GET", base + "/schemas");
        st.schemas = Array.isArray(res.schemas) ? res.schemas : [];
        var pick = preferSlug || st.selectedSchemaSlug;
        if (!pick || !st.schemas.some(function (s) { return s.slug === pick; })) {
          pick = st.schemas.length ? st.schemas[0].slug : "";
        }
        st.selectedSchemaSlug = pick;
        if (pick) {
          var recRes = await gtmApi("GET", base + "/objects/" + encodeURIComponent(pick) + "/records");
          st.records = Array.isArray(recRes.records) ? recRes.records : [];
        } else {
          st.records = [];
        }
        st.authError = null;
      } catch (err) {
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          st.authError = { status: err.status, message: err.message };
        } else {
          st.notice = { kind: "err", text: err.message };
        }
      } finally {
        st.loading = false;
        render();
      }
    }

    async function loadWorkflowsAndRuns() {
      st.loading = true;
      render();
      try {
        var [wfRes, runRes] = await Promise.all([
          gtmApi("GET", base + "/workflows"),
          gtmApi("GET", base + "/workflows/runs?limit=60"),
        ]);
        st.workflows = Array.isArray(wfRes.workflows) ? wfRes.workflows : [];
        st.runs = Array.isArray(runRes.runs) ? runRes.runs : [];
        st.authError = null;
      } catch (err) {
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          st.authError = { status: err.status, message: err.message };
        } else {
          st.notice = { kind: "err", text: err.message };
        }
      } finally {
        st.loading = false;
        render();
      }
    }

    function loadCurrentTab() {
      if (st.tab === "overview") return loadOverview();
      if (st.tab === "companies") return loadCompanies();
      if (st.tab === "contacts") return loadContacts();
      if (st.tab === "tickets") return loadTickets();
      if (st.tab === "objects") return loadSchemasAndRecords();
      if (st.tab === "workflows") return loadWorkflowsAndRuns();
    }

    function switchTab(nextTab) {
      st.tab = nextTab;
      st.notice = null;
      loadCurrentTab();
    }

    // ── Auth / Read-Only State View ────────────────────────────────────────

    function renderAuthWall() {
      var status = st.authError ? st.authError.status : 401;
      var notSignedIn = !st.signedIn || status === 401;
      var title = notSignedIn
        ? "Sign in to open Headless GTM & RevOps"
        : status === 403
          ? "Space Membership Required"
          : "Private Space GTM Isolated";
      var body = notSignedIn
        ? "Headless GTM & RevOps for s/" + slug + " enforces Private-Space ACLs and scoped Bearer tokens. Sign in to view Companies, Contacts, Tickets, Custom Objects, and Decision Card Workflow Gates — or connect an AI agent via /mcp."
        : (st.authError && st.authError.message) ||
          "Join s/" + slug + " to inspect its Headless GTM customer graph, custom object schemas, and workflow audit ledger.";

      var actions = [
        notSignedIn
          ? el("button", {
              type: "button",
              className: "gtm-btn primary",
              "data-act": "signin",
              text: "Sign In to openAW",
              onClick: function () {
                if (opts && typeof opts.onSignIn === "function") opts.onSignIn();
              },
            })
          : el("button", {
              type: "button",
              className: "gtm-btn primary",
              text: "Retry Access Check",
              onClick: function () {
                loadCurrentTab();
              },
            }),
        el("a", {
          className: "gtm-btn",
          href: "/developers",
          text: "API & MCP Docs →",
        }),
        el("a", {
          className: "gtm-btn",
          href: "/api/openapi.json",
          target: "_blank",
          rel: "noopener noreferrer",
          text: "OpenAPI 3.1 Spec ↗",
        }),
      ];

      return el("div", { className: "gtm-auth-wall" }, [
        el("div", { className: "gtm-kicker", text: "HEADLESS GTM INFRASTRUCTURE · READ-ONLY GATE" }),
        el("h3", {
          text: title,
          style: "margin:8px 0 8px;font-size:18px;letter-spacing:-0.02em",
        }),
        el("p", {
          className: "gtm-muted",
          text: body,
          style: "margin:0 0 16px;line-height:1.55",
        }),
        el("div", { className: "gtm-pills", style: "margin-bottom:16px" }, [
          el("span", { className: "gtm-badge cyan", text: "GET /api/projects/" + slug + "/gtm/overview" }),
          el("span", { className: "gtm-badge", text: "Streamable HTTP MCP: /mcp" }),
          el("span", { className: "gtm-badge", text: "HMAC-SHA256 Webhooks" }),
        ]),
        el("div", { className: "gtm-toolbar-group" }, actions),
      ]);
    }

    // ── Tab 1: Overview ────────────────────────────────────────────────────

    function renderOverviewTab() {
      var ov = st.overview;
      if (!ov) {
        return el("div", { className: "gtm-empty", text: st.loading ? "Loading GTM overview…" : "No overview data loaded yet." });
      }
      var c = ov.counts || {};
      var eps = ov.endpoints || {};
      var runs = Array.isArray(ov.recent_workflow_runs) ? ov.recent_workflow_runs : [];
      var pendingGates = runs.filter(function (r) {
        return r && r.status === "awaiting_decision";
      });

      var wrap = el("div");

      if (pendingGates.length > 0) {
        wrap.appendChild(
          el("div", { className: "gtm-card gate-alert" }, [
            el("div", { className: "gtm-card-head", style: "margin-bottom:4px" }, [
              el("h3", {
                text: pendingGates.length + " Decision Gate" + (pendingGates.length === 1 ? "" : "s") + " Awaiting Human Approval",
              }),
              el("button", {
                type: "button",
                className: "gtm-btn sm",
                text: "Inspect Workflow Ledger →",
                onClick: function () {
                  switchTab("workflows");
                },
              }),
            ]),
            el("div", {
              className: "gtm-muted",
              text: "Declarative workflows paused on require_decision_card before executing external or high-risk actions.",
            }),
          ])
        );
      }

      wrap.appendChild(
        el("div", { className: "gtm-kpi-grid" }, [
          el("div", { className: "gtm-kpi" }, [
            el("div", { className: "gtm-kpi-lbl", text: "Total ARR" }),
            el("div", { className: "gtm-kpi-val green", text: fmtUsd(c.total_arr_usd) }),
            el("div", { className: "gtm-kpi-sub", text: (c.companies || 0) + " companies tracked" }),
          ]),
          el("div", { className: "gtm-kpi" }, [
            el("div", { className: "gtm-kpi-lbl", text: "Contacts & Leads" }),
            el("div", { className: "gtm-kpi-val cyan", text: String(c.contacts || 0) }),
            el("div", { className: "gtm-kpi-sub", text: (c.deals || 0) + " linked CRM deals" }),
          ]),
          el("div", { className: "gtm-kpi" }, [
            el("div", { className: "gtm-kpi-lbl", text: "Open Tickets" }),
            el("div", { className: "gtm-kpi-val" + ((c.open_tickets || 0) > 0 ? " gold" : ""), text: String(c.open_tickets || 0) }),
            el("div", { className: "gtm-kpi-sub", text: (c.tickets || 0) + " total service tickets" }),
          ]),
          el("div", { className: "gtm-kpi" }, [
            el("div", { className: "gtm-kpi-lbl", text: "Custom Objects" }),
            el("div", { className: "gtm-kpi-val", text: String(c.custom_schemas || 0) }),
            el("div", { className: "gtm-kpi-sub", text: (c.custom_records || 0) + " typed records" }),
          ]),
          el("div", { className: "gtm-kpi" }, [
            el("div", { className: "gtm-kpi-lbl", text: "Active Workflows" }),
            el("div", { className: "gtm-kpi-val cyan", text: String(c.active_workflows || 0) }),
            el("div", { className: "gtm-kpi-sub", text: (c.workflows || 0) + " rules configured" }),
          ]),
        ])
      );

      // Endpoints Card
      var epRows = [
        ["Streamable HTTP MCP", eps.mcp || location.origin + "/mcp"],
        ["GTM REST Base", eps.gtm_base || location.origin + base],
        ["CRM Deals REST", eps.crm_deals || location.origin + "/api/projects/" + encodeURIComponent(slug) + "/crm/deals"],
        ["OpenAPI 3.1 Spec", eps.openapi || location.origin + "/api/openapi.json"],
      ].map(function (pair) {
        var btn = el("button", {
          type: "button",
          className: "gtm-btn sm",
          text: "Copy",
          onClick: function () {
            copyText(pair[1], function (ok) {
              btn.textContent = ok ? "Copied" : "Copy failed";
              setTimeout(function () {
                btn.textContent = "Copy";
              }, 1400);
            });
          },
        });
        return el("div", { className: "gtm-endpoint-row" }, [
          el("div", null, [
            el("div", { className: "gtm-dim", text: pair[0] }),
            el("code", { className: "gtm-mono", text: pair[1], style: "color:#D7E2F2;word-break:break-all" }),
          ]),
          btn,
        ]);
      });

      wrap.appendChild(
        el("div", { className: "gtm-card hi" }, [
          el("div", { className: "gtm-card-head" }, [
            el("h3", { text: "Agent & API Endpoints" }),
            el("span", { className: "gtm-badge cyan", text: "17 MCP Tools Live" }),
          ]),
          el("div", null, epRows),
        ])
      );

      // Recent Workflow Runs Card
      var runNodes = runs.length
        ? runs.map(renderRunRow)
        : [el("div", { className: "gtm-empty", text: "No workflow runs recorded yet. Create an event rule in Workflows & Decision Gates." })];

      wrap.appendChild(
        el("div", { className: "gtm-card" }, [
          el("div", { className: "gtm-card-head" }, [
            el("h3", { text: "Recent Workflow Runs & Decision Gates" }),
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "View All Runs →",
              onClick: function () {
                switchTab("workflows");
              },
            }),
          ]),
          el("div", null, runNodes),
        ])
      );

      return wrap;
    }

    // ── Tab 2: Companies ───────────────────────────────────────────────────

    function renderCompaniesTab() {
      var wrap = el("div");

      var qInput = el("input", {
        type: "search",
        className: "gtm-input",
        placeholder: "Search name, domain, industry…",
        value: st.companyQuery,
        style: "min-width:210px",
      });
      var stageSel = el(
        "select",
        { className: "gtm-select", "aria-label": "Filter company stage" },
        [el("option", { value: "", text: "All stages" })].concat(
          COMPANY_STAGES.map(function (s) {
            var opt = el("option", { value: s, text: s });
            if (st.companyFilterStage === s) opt.selected = true;
            return opt;
          })
        )
      );

      stageSel.addEventListener("change", function () {
        st.companyFilterStage = stageSel.value;
        loadCompanies();
      });
      qInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          st.companyQuery = qInput.value.trim();
          loadCompanies();
        }
      });

      wrap.appendChild(
        el("div", { className: "gtm-toolbar" }, [
          el("div", { className: "gtm-toolbar-group" }, [
            qInput,
            stageSel,
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "Filter",
              onClick: function () {
                st.companyQuery = qInput.value.trim();
                loadCompanies();
              },
            }),
          ]),
          el("div", { className: "gtm-toolbar-group" }, [
            el("button", {
              type: "button",
              className: "gtm-btn primary sm",
              text: st.showCompanyForm ? "Close Form" : "+ Upsert Company",
              onClick: function () {
                st.showCompanyForm = !st.showCompanyForm;
                render();
              },
            }),
          ]),
        ])
      );

      if (st.showCompanyForm) {
        var fName = el("input", { className: "gtm-input", required: true, placeholder: "Acme Logistics" });
        var fDomain = el("input", { className: "gtm-input mono", placeholder: "acmelogistics.io (dedupe key)" });
        var fInd = el("input", { className: "gtm-input", placeholder: "Logistics / SaaS / Healthcare" });
        var fTier = el(
          "select",
          { className: "gtm-select" },
          COMPANY_SIZE_TIERS.map(function (t) {
            return el("option", { value: t, text: t });
          })
        );
        fTier.value = "smb";
        var fArr = el("input", { className: "gtm-input mono", type: "number", min: "0", step: "100", value: "0" });
        var fStage = el(
          "select",
          { className: "gtm-select" },
          COMPANY_STAGES.map(function (s) {
            return el("option", { value: s, text: s });
          })
        );
        var fTags = el("input", { className: "gtm-input", placeholder: "enterprise, selfhost, q1" });
        var submitBtn = el("button", { type: "submit", className: "gtm-btn primary", text: "Save Company" });

        var form = el(
          "form",
          {
            className: "gtm-card hi",
            onSubmit: async function (e) {
              e.preventDefault();
              submitBtn.disabled = true;
              try {
                var res = await gtmApi("POST", base + "/companies", {
                  name: fName.value.trim(),
                  domain: fDomain.value.trim(),
                  industry: fInd.value.trim(),
                  size_tier: fTier.value,
                  arr_usd: Number(fArr.value || 0),
                  stage: fStage.value,
                  tags: parseCsv(fTags.value),
                });
                st.showCompanyForm = false;
                notify(
                  "ok",
                  (res.created ? "Created company " : "Updated company ") +
                    (res.company ? res.company.name : "") +
                    summarizeRuns(res.workflow_runs)
                );
                await loadCompanies();
              } catch (err) {
                submitBtn.disabled = false;
                notify("err", err.message);
              }
            },
          },
          [
            el("div", { className: "gtm-card-head" }, [
              el("h3", { text: "Create or Upsert Company (deduped by domain)" }),
              el("span", { className: "gtm-dim", text: "POST /gtm/companies" }),
            ]),
            el("div", { className: "gtm-form-grid" }, [
              el("div", { className: "gtm-field" }, [el("label", { text: "Company Name *" }), fName]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Domain" }), fDomain]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Industry" }), fInd]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Size Tier" }), fTier]),
              el("div", { className: "gtm-field" }, [el("label", { text: "ARR (USD)" }), fArr]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Stage" }), fStage]),
              el("div", { className: "gtm-field full" }, [el("label", { text: "Tags (comma-separated)" }), fTags]),
            ]),
            el("div", { className: "gtm-toolbar-group" }, [submitBtn]),
          ]
        );
        wrap.appendChild(form);
      }

      if (st.companies.length === 0) {
        wrap.appendChild(
          el("div", {
            className: "gtm-empty",
            text: st.loading ? "Loading companies…" : "No companies yet. Click '+ Upsert Company' or push via MCP gtm_upsert_company.",
          })
        );
        return wrap;
      }

      var rows = st.companies.map(function (co) {
        var inlineStage = el(
          "select",
          {
            className: "gtm-select",
            "aria-label": "Update stage for " + co.name,
            style: "padding:4px 7px;font-size:11.5px",
            onChange: async function () {
              try {
                var res = await gtmApi("PATCH", base + "/companies/" + encodeURIComponent(co.id), {
                  stage: inlineStage.value,
                });
                notify("ok", "Updated " + co.name + " stage -> " + inlineStage.value + summarizeRuns(res.workflow_runs));
                await loadCompanies();
              } catch (err) {
                inlineStage.value = co.stage;
                notify("err", err.message);
              }
            },
          },
          COMPANY_STAGES.map(function (s) {
            var o = el("option", { value: s, text: s });
            if (co.stage === s) o.selected = true;
            return o;
          })
        );

        return el("tr", null, [
          el("td", null, [
            el("div", { text: co.name, style: "font-weight:600" }),
            el("div", { className: "gtm-mono gtm-dim", text: co.domain || co.id }),
          ]),
          el("td", null, [el("span", { className: stageBadgeClass(co.stage), text: co.stage }), " ", inlineStage]),
          el("td", { className: "gtm-mono", text: fmtUsd(co.arr_usd) }),
          el("td", null, [
            el("div", { text: co.industry || "—" }),
            el("div", { className: "gtm-dim", text: co.size_tier || "smb" }),
          ]),
          el("td", null, [
            el(
              "div",
              { className: "gtm-pills" },
              (co.tags || []).slice(0, 4).map(function (t) {
                return el("span", { className: "gtm-badge", text: t });
              })
            ),
          ]),
          el("td", { className: "gtm-dim gtm-mono", text: fmtAgo(co.updated_at) }),
        ]);
      });

      wrap.appendChild(
        el("div", { className: "gtm-table-wrap" }, [
          el("table", { className: "gtm-table" }, [
            el("thead", null, [
              el("tr", null, [
                el("th", { text: "Company" }),
                el("th", { text: "Stage" }),
                el("th", { text: "ARR" }),
                el("th", { text: "Industry / Tier" }),
                el("th", { text: "Tags" }),
                el("th", { text: "Updated" }),
              ]),
            ]),
            el("tbody", null, rows),
          ]),
        ])
      );
      return wrap;
    }

    // ── Tab 3: Contacts ────────────────────────────────────────────────────

    function renderContactsTab() {
      var wrap = el("div");

      var qInput = el("input", {
        type: "search",
        className: "gtm-input",
        placeholder: "Search email, name, title…",
        value: st.contactQuery,
        style: "min-width:210px",
      });
      var stageSel = el(
        "select",
        { className: "gtm-select", "aria-label": "Filter lifecycle stage" },
        [el("option", { value: "", text: "All lifecycle stages" })].concat(
          LIFECYCLE_STAGES.map(function (s) {
            var opt = el("option", { value: s, text: s });
            if (st.contactFilterStage === s) opt.selected = true;
            return opt;
          })
        )
      );
      stageSel.addEventListener("change", function () {
        st.contactFilterStage = stageSel.value;
        loadContacts();
      });
      qInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          st.contactQuery = qInput.value.trim();
          loadContacts();
        }
      });

      wrap.appendChild(
        el("div", { className: "gtm-toolbar" }, [
          el("div", { className: "gtm-toolbar-group" }, [
            qInput,
            stageSel,
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "Filter",
              onClick: function () {
                st.contactQuery = qInput.value.trim();
                loadContacts();
              },
            }),
          ]),
          el("div", { className: "gtm-toolbar-group" }, [
            el("button", {
              type: "button",
              className: "gtm-btn primary sm",
              text: st.showContactForm ? "Close Form" : "+ Upsert Contact",
              onClick: function () {
                st.showContactForm = !st.showContactForm;
                render();
              },
            }),
          ]),
        ])
      );

      if (st.showContactForm) {
        var fEmail = el("input", { className: "gtm-input mono", type: "email", required: true, placeholder: "dana@acmelogistics.io" });
        var fFull = el("input", { className: "gtm-input", placeholder: "Dana Ruiz" });
        var fTitle = el("input", { className: "gtm-input", placeholder: "VP Operations" });
        var fPhone = el("input", { className: "gtm-input mono", placeholder: "+1-555-0142" });
        var fStage = el(
          "select",
          { className: "gtm-select" },
          LIFECYCLE_STAGES.map(function (s) {
            var o = el("option", { value: s, text: s });
            if (s === "lead") o.selected = true;
            return o;
          })
        );
        var fScore = el("input", { className: "gtm-input mono", type: "number", min: "0", max: "1000", value: "50" });
        var fCompany = el(
          "select",
          { className: "gtm-select" },
          [el("option", { value: "", text: "— No company linked —" })].concat(
            st.companies.map(function (co) {
              return el("option", { value: co.id, text: co.name + (co.domain ? " (" + co.domain + ")" : "") });
            })
          )
        );
        var fSource = el("input", { className: "gtm-input", value: "web_console" });
        var fTags = el("input", { className: "gtm-input", placeholder: "high-intent, inbound" });
        var submitBtn = el("button", { type: "submit", className: "gtm-btn primary", text: "Save Contact" });

        wrap.appendChild(
          el(
            "form",
            {
              className: "gtm-card hi",
              onSubmit: async function (e) {
                e.preventDefault();
                submitBtn.disabled = true;
                try {
                  var res = await gtmApi("POST", base + "/contacts", {
                    email: fEmail.value.trim(),
                    full_name: fFull.value.trim(),
                    title: fTitle.value.trim(),
                    phone: fPhone.value.trim(),
                    company_id: fCompany.value || null,
                    lifecycle_stage: fStage.value,
                    lead_score: Number(fScore.value || 0),
                    source: fSource.value.trim() || "web_console",
                    tags: parseCsv(fTags.value),
                  });
                  st.showContactForm = false;
                  notify(
                    "ok",
                    (res.created ? "Created contact " : "Updated contact ") +
                      (res.contact ? res.contact.email : "") +
                      summarizeRuns(res.workflow_runs)
                  );
                  await loadContacts();
                } catch (err) {
                  submitBtn.disabled = false;
                  notify("err", err.message);
                }
              },
            },
            [
              el("div", { className: "gtm-card-head" }, [
                el("h3", { text: "Create or Upsert Contact (deduped by email)" }),
                el("span", { className: "gtm-dim", text: "POST /gtm/contacts" }),
              ]),
              el("div", { className: "gtm-form-grid" }, [
                el("div", { className: "gtm-field" }, [el("label", { text: "Email *" }), fEmail]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Full Name" }), fFull]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Title" }), fTitle]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Phone" }), fPhone]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Company" }), fCompany]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Lifecycle Stage" }), fStage]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Lead Score (0-1000)" }), fScore]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Source" }), fSource]),
                el("div", { className: "gtm-field full" }, [el("label", { text: "Tags (comma-separated)" }), fTags]),
              ]),
              el("div", { className: "gtm-toolbar-group" }, [submitBtn]),
            ]
          )
        );
      }

      if (st.contacts.length === 0) {
        wrap.appendChild(
          el("div", {
            className: "gtm-empty",
            text: st.loading ? "Loading contacts…" : "No contacts yet. Click '+ Upsert Contact' or push leads via MCP gtm_upsert_contact.",
          })
        );
        return wrap;
      }

      var rows = st.contacts.map(function (ct) {
        var inlineStage = el(
          "select",
          {
            className: "gtm-select",
            "aria-label": "Update lifecycle stage for " + ct.email,
            style: "padding:4px 7px;font-size:11.5px",
            onChange: async function () {
              try {
                var res = await gtmApi("PATCH", base + "/contacts/" + encodeURIComponent(ct.id), {
                  lifecycle_stage: inlineStage.value,
                });
                notify("ok", "Updated " + ct.email + " -> " + inlineStage.value + summarizeRuns(res.workflow_runs));
                await loadContacts();
              } catch (err) {
                inlineStage.value = ct.lifecycle_stage;
                notify("err", err.message);
              }
            },
          },
          LIFECYCLE_STAGES.map(function (s) {
            var o = el("option", { value: s, text: s });
            if (ct.lifecycle_stage === s) o.selected = true;
            return o;
          })
        );

        return el("tr", null, [
          el("td", null, [
            el("div", { text: ct.full_name || ct.email, style: "font-weight:600" }),
            el("div", { className: "gtm-mono gtm-dim", text: ct.email }),
          ]),
          el("td", { text: ct.title || "—" }),
          el("td", null, [
            el("span", { className: scoreBadgeClass(ct.lead_score), text: "SCORE " + Number(ct.lead_score || 0) }),
          ]),
          el("td", null, [
            el("span", { className: lifecycleBadgeClass(ct.lifecycle_stage), text: ct.lifecycle_stage }),
            " ",
            inlineStage,
          ]),
          el("td", { className: "gtm-mono gtm-dim", text: ct.source || "api" }),
          el("td", { className: "gtm-dim gtm-mono", text: fmtAgo(ct.updated_at) }),
        ]);
      });

      wrap.appendChild(
        el("div", { className: "gtm-table-wrap" }, [
          el("table", { className: "gtm-table" }, [
            el("thead", null, [
              el("tr", null, [
                el("th", { text: "Contact" }),
                el("th", { text: "Title" }),
                el("th", { text: "Lead Score" }),
                el("th", { text: "Lifecycle" }),
                el("th", { text: "Source" }),
                el("th", { text: "Updated" }),
              ]),
            ]),
            el("tbody", null, rows),
          ]),
        ])
      );
      return wrap;
    }

    // ── Tab 4: Tickets ─────────────────────────────────────────────────────

    function renderTicketsTab() {
      var wrap = el("div");

      var statusSel = el(
        "select",
        { className: "gtm-select", "aria-label": "Filter ticket status" },
        [el("option", { value: "", text: "All statuses" })].concat(
          TICKET_STATUSES.map(function (s) {
            var o = el("option", { value: s, text: s });
            if (st.ticketFilterStatus === s) o.selected = true;
            return o;
          })
        )
      );
      var prioSel = el(
        "select",
        { className: "gtm-select", "aria-label": "Filter ticket priority" },
        [el("option", { value: "", text: "All priorities" })].concat(
          TICKET_PRIORITIES.map(function (p) {
            var o = el("option", { value: p, text: p });
            if (st.ticketFilterPriority === p) o.selected = true;
            return o;
          })
        )
      );
      statusSel.addEventListener("change", function () {
        st.ticketFilterStatus = statusSel.value;
        loadTickets();
      });
      prioSel.addEventListener("change", function () {
        st.ticketFilterPriority = prioSel.value;
        loadTickets();
      });

      wrap.appendChild(
        el("div", { className: "gtm-toolbar" }, [
          el("div", { className: "gtm-toolbar-group" }, [statusSel, prioSel]),
          el("div", { className: "gtm-toolbar-group" }, [
            el("button", {
              type: "button",
              className: "gtm-btn primary sm",
              text: st.showTicketForm ? "Close Form" : "+ Create Ticket",
              onClick: function () {
                st.showTicketForm = !st.showTicketForm;
                render();
              },
            }),
          ]),
        ])
      );

      if (st.showTicketForm) {
        var fSubj = el("input", { className: "gtm-input", required: true, placeholder: "Provision ZeroAuthy SSO for Apex Logistics" });
        var fPrio = el(
          "select",
          { className: "gtm-select" },
          TICKET_PRIORITIES.map(function (p) {
            var o = el("option", { value: p, text: p });
            if (p === "normal") o.selected = true;
            return o;
          })
        );
        var fStatus = el(
          "select",
          { className: "gtm-select" },
          TICKET_STATUSES.map(function (s) {
            return el("option", { value: s, text: s });
          })
        );
        var fAssignee = el("input", { className: "gtm-input mono", placeholder: "revops-lead" });
        var fBody = el("textarea", {
          className: "gtm-textarea",
          rows: "3",
          placeholder: "Context, SLA expectations, or linked deal notes…",
        });
        var fTags = el("input", { className: "gtm-input", placeholder: "onboarding, sso, sla" });
        var submitBtn = el("button", { type: "submit", className: "gtm-btn primary", text: "Create Ticket" });

        wrap.appendChild(
          el(
            "form",
            {
              className: "gtm-card hi",
              onSubmit: async function (e) {
                e.preventDefault();
                submitBtn.disabled = true;
                try {
                  var res = await gtmApi("POST", base + "/tickets", {
                    subject: fSubj.value.trim(),
                    body: fBody.value.trim(),
                    priority: fPrio.value,
                    status: fStatus.value,
                    assignee_login: fAssignee.value.trim(),
                    tags: parseCsv(fTags.value),
                  });
                  st.showTicketForm = false;
                  notify("ok", "Created ticket " + (res.ticket ? res.ticket.id : "") + summarizeRuns(res.workflow_runs));
                  await loadTickets();
                } catch (err) {
                  submitBtn.disabled = false;
                  notify("err", err.message);
                }
              },
            },
            [
              el("div", { className: "gtm-card-head" }, [
                el("h3", { text: "Create Service / RevOps Ticket" }),
                el("span", { className: "gtm-dim", text: "POST /gtm/tickets" }),
              ]),
              el("div", { className: "gtm-form-grid" }, [
                el("div", { className: "gtm-field full" }, [el("label", { text: "Subject *" }), fSubj]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Priority" }), fPrio]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Status" }), fStatus]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Assignee Login" }), fAssignee]),
                el("div", { className: "gtm-field" }, [el("label", { text: "Tags" }), fTags]),
                el("div", { className: "gtm-field full" }, [el("label", { text: "Details" }), fBody]),
              ]),
              el("div", { className: "gtm-toolbar-group" }, [submitBtn]),
            ]
          )
        );
      }

      if (st.tickets.length === 0) {
        wrap.appendChild(
          el("div", {
            className: "gtm-empty",
            text: st.loading ? "Loading tickets…" : "No tickets match this filter. Create one above or via MCP gtm_create_ticket.",
          })
        );
        return wrap;
      }

      var rows = st.tickets.map(function (tk) {
        var inlineStatus = el(
          "select",
          {
            className: "gtm-select",
            "aria-label": "Update status for ticket " + tk.id,
            style: "padding:4px 7px;font-size:11.5px",
            onChange: async function () {
              try {
                var res = await gtmApi("PATCH", base + "/tickets/" + encodeURIComponent(tk.id), {
                  status: inlineStatus.value,
                });
                notify("ok", "Ticket " + tk.id + " -> " + inlineStatus.value + summarizeRuns(res.workflow_runs));
                await loadTickets();
              } catch (err) {
                inlineStatus.value = tk.status;
                notify("err", err.message);
              }
            },
          },
          TICKET_STATUSES.map(function (s) {
            var o = el("option", { value: s, text: s });
            if (tk.status === s) o.selected = true;
            return o;
          })
        );

        return el("tr", null, [
          el("td", null, [
            el("div", { text: tk.subject, style: "font-weight:600" }),
            el("div", { className: "gtm-mono gtm-dim", text: tk.id + (tk.body ? " · " + tk.body.slice(0, 80) : "") }),
          ]),
          el("td", null, [
            el("span", { className: ticketStatusBadgeClass(tk.status), text: tk.status }),
            " ",
            inlineStatus,
          ]),
          el("td", null, [el("span", { className: ticketPriorityBadgeClass(tk.priority), text: tk.priority })]),
          el("td", { className: "gtm-mono gtm-dim", text: tk.assignee_login || "unassigned" }),
          el("td", { className: "gtm-dim gtm-mono", text: fmtAgo(tk.updated_at) }),
        ]);
      });

      wrap.appendChild(
        el("div", { className: "gtm-table-wrap" }, [
          el("table", { className: "gtm-table" }, [
            el("thead", null, [
              el("tr", null, [
                el("th", { text: "Ticket" }),
                el("th", { text: "Status" }),
                el("th", { text: "Priority" }),
                el("th", { text: "Assignee" }),
                el("th", { text: "Updated" }),
              ]),
            ]),
            el("tbody", null, rows),
          ]),
        ])
      );
      return wrap;
    }

    // ── Tab 5: Custom Objects ──────────────────────────────────────────────

    function renderDefineSchemaForm() {
      var fSlug = el("input", { className: "gtm-input mono", required: true, placeholder: "deployments" });
      var fLabel = el("input", { className: "gtm-input", required: true, placeholder: "Customer Deployment" });
      var fPlural = el("input", { className: "gtm-input", placeholder: "Customer Deployments" });
      var fDesc = el("input", { className: "gtm-input", placeholder: "VPC/on-prem cluster deployments tracked per account" });

      var fieldsWrap = el("div");

      function renderFieldRows() {
        clearNode(fieldsWrap);
        st.schemaDraftFields.forEach(function (fd, idx) {
          var nIn = el("input", {
            className: "gtm-input mono",
            placeholder: "field_name",
            value: fd.name,
            onInput: function () { fd.name = nIn.value; },
          });
          var lIn = el("input", {
            className: "gtm-input",
            placeholder: "Display Label",
            value: fd.label,
            onInput: function () { fd.label = lIn.value; },
          });
          var tSel = el(
            "select",
            {
              className: "gtm-select",
              onChange: function () {
                fd.type = tSel.value;
                renderFieldRows();
              },
            },
            FIELD_TYPES.map(function (t) {
              var o = el("option", { value: t, text: t });
              if (fd.type === t) o.selected = true;
              return o;
            })
          );
          var optIn = el("input", {
            className: "gtm-input mono",
            placeholder: "opt1, opt2, opt3",
            value: fd.options || "",
            disabled: fd.type !== "enum",
            onInput: function () { fd.options = optIn.value; },
          });
          var reqChk = el("input", {
            type: "checkbox",
            checked: Boolean(fd.required),
            onChange: function () { fd.required = reqChk.checked; },
          });
          var rmBtn = el("button", {
            type: "button",
            className: "gtm-btn sm danger",
            text: "Remove",
            disabled: st.schemaDraftFields.length <= 1,
            onClick: function () {
              st.schemaDraftFields.splice(idx, 1);
              renderFieldRows();
            },
          });

          fieldsWrap.appendChild(
            el("div", { className: "gtm-builder-row" }, [
              el("div", { className: "gtm-field" }, [el("label", { text: "Field Key" }), nIn]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Label" }), lIn]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Type" }), tSel]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Enum Options" }), optIn]),
              el("label", { style: "display:flex;align-items:center;gap:6px;font-size:12px;color:var(--gtm-muted);padding-bottom:6px" }, [reqChk, "Required"]),
              rmBtn,
            ])
          );
        });
      }
      renderFieldRows();

      var submitBtn = el("button", { type: "submit", className: "gtm-btn primary", text: "Save Custom Object Schema" });

      return el(
        "form",
        {
          className: "gtm-card hi",
          onSubmit: async function (e) {
            e.preventDefault();
            var fields = st.schemaDraftFields
              .map(function (f) {
                var item = {
                  name: String(f.name || "").trim().toLowerCase(),
                  label: String(f.label || f.name || "").trim(),
                  type: f.type || "string",
                  required: Boolean(f.required),
                };
                if (item.type === "enum") {
                  item.options = parseCsv(f.options);
                }
                return item;
              })
              .filter(function (f) { return Boolean(f.name); });
            if (fields.length === 0) {
              notify("err", "Add at least one valid field definition.");
              return;
            }
            submitBtn.disabled = true;
            try {
              var res = await gtmApi("POST", base + "/schemas", {
                slug: fSlug.value.trim().toLowerCase(),
                label: fLabel.value.trim(),
                plural_label: fPlural.value.trim() || fLabel.value.trim() + "s",
                description: fDesc.value.trim(),
                fields: fields,
              });
              st.showSchemaModal = false;
              notify("ok", "Saved custom object schema '" + (res.schema ? res.schema.slug : fSlug.value) + "'");
              await loadSchemasAndRecords(res.schema ? res.schema.slug : fSlug.value.trim().toLowerCase());
            } catch (err) {
              submitBtn.disabled = false;
              notify("err", err.message);
            }
          },
        },
        [
          el("div", { className: "gtm-card-head" }, [
            el("h3", { text: "Define Custom Object Schema (Lead / Owner)" }),
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "Cancel",
              onClick: function () {
                st.showSchemaModal = false;
                render();
              },
            }),
          ]),
          el("div", { className: "gtm-form-grid" }, [
            el("div", { className: "gtm-field" }, [el("label", { text: "Schema Slug *" }), fSlug]),
            el("div", { className: "gtm-field" }, [el("label", { text: "Singular Label *" }), fLabel]),
            el("div", { className: "gtm-field" }, [el("label", { text: "Plural Label" }), fPlural]),
            el("div", { className: "gtm-field full" }, [el("label", { text: "Description" }), fDesc]),
          ]),
          el("div", { className: "gtm-card-head", style: "margin-top:6px" }, [
            el("h3", { text: "Typed Fields (validated at write time)" }),
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "+ Add Field",
              onClick: function () {
                st.schemaDraftFields.push({ name: "", label: "", type: "string", options: "", required: false });
                renderFieldRows();
              },
            }),
          ]),
          fieldsWrap,
          el("div", { className: "gtm-toolbar-group", style: "margin-top:10px" }, [submitBtn]),
        ]
      );
    }

    function renderCustomObjectsTab() {
      var wrap = el("div");

      wrap.appendChild(
        el("div", { className: "gtm-toolbar" }, [
          el("div", { className: "gtm-muted", text: "Builder-defined typed entities enforced across REST, UI, and MCP agents." }),
          el("button", {
            type: "button",
            className: "gtm-btn primary sm",
            text: st.showSchemaModal ? "Close Schema Builder" : "+ Define Schema",
            onClick: function () {
              st.showSchemaModal = !st.showSchemaModal;
              render();
            },
          }),
        ])
      );

      if (st.showSchemaModal) {
        wrap.appendChild(renderDefineSchemaForm());
      }

      if (st.schemas.length === 0) {
        wrap.appendChild(
          el("div", {
            className: "gtm-empty",
            text: st.loading
              ? "Loading custom object schemas…"
              : "No custom object schemas defined yet. Click '+ Define Schema' (e.g., deployments, subscriptions, referrals) or call MCP gtm_define_object_schema.",
          })
        );
        return wrap;
      }

      var selected = st.schemas.find(function (s) { return s.slug === st.selectedSchemaSlug; }) || st.schemas[0];

      var leftCol = el("div", null, [
        el("div", { className: "gtm-kicker", text: "SCHEMAS (" + st.schemas.length + ")", style: "margin-bottom:8px" }),
      ].concat(
        st.schemas.map(function (sc) {
          return el(
            "button",
            {
              type: "button",
              className: "gtm-schema-item" + (selected && selected.slug === sc.slug ? " active" : ""),
              onClick: function () {
                loadSchemasAndRecords(sc.slug);
              },
            },
            [
              el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:6px" }, [
                el("strong", { text: sc.plural_label || sc.label }),
                el("span", { className: "gtm-badge cyan", text: sc.slug }),
              ]),
              sc.description
                ? el("div", { className: "gtm-dim", text: sc.description, style: "margin-top:4px" })
                : null,
              el(
                "div",
                { className: "gtm-pills", style: "margin-top:6px" },
                (sc.fields || []).map(function (f) {
                  return el("span", {
                    className: "gtm-badge",
                    text: f.name + ":" + f.type + (f.required ? "*" : ""),
                  });
                })
              ),
            ]
          );
        })
      ));

      var rightCol = el("div");
      if (selected) {
        // Dynamic Typed Record Creator
        var rTitle = el("input", { className: "gtm-input", required: true, placeholder: "Record title (e.g., Apex EU-West Cluster)" });
        var rExt = el("input", { className: "gtm-input mono", placeholder: "optional external_id (upsert key)" });
        var fieldInputs = {};
        var dynFields = (selected.fields || []).map(function (f) {
          var inp;
          if (f.type === "enum") {
            inp = el(
              "select",
              { className: "gtm-select", required: Boolean(f.required) },
              (f.required ? [] : [el("option", { value: "", text: "— select —" })]).concat(
                (f.options || []).map(function (o) {
                  return el("option", { value: o, text: o });
                })
              )
            );
          } else if (f.type === "boolean") {
            inp = el("input", { type: "checkbox" });
          } else if (f.type === "number") {
            inp = el("input", { className: "gtm-input mono", type: "number", step: "any", required: Boolean(f.required) });
          } else if (f.type === "date") {
            inp = el("input", { className: "gtm-input mono", type: "date", required: Boolean(f.required) });
          } else if (f.type === "email") {
            inp = el("input", { className: "gtm-input mono", type: "email", required: Boolean(f.required) });
          } else if (f.type === "url") {
            inp = el("input", { className: "gtm-input mono", type: "url", placeholder: "https://…", required: Boolean(f.required) });
          } else {
            inp = el("input", { className: "gtm-input", type: "text", required: Boolean(f.required) });
          }
          fieldInputs[f.name] = { def: f, input: inp };
          if (f.type === "boolean") {
            return el("label", { style: "display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--gtm-text);padding-top:18px" }, [
              inp,
              (f.label || f.name) + (f.required ? " *" : ""),
            ]);
          }
          return el("div", { className: "gtm-field" }, [
            el("label", { text: (f.label || f.name) + " (" + f.type + ")" + (f.required ? " *" : "") }),
            inp,
          ]);
        });

        var recSubmitBtn = el("button", { type: "submit", className: "gtm-btn primary sm", text: "Upsert " + selected.label + " Record" });

        rightCol.appendChild(
          el(
            "form",
            {
              className: "gtm-card",
              onSubmit: async function (e) {
                e.preventDefault();
                var data = {};
                for (var fn in fieldInputs) {
                  if (!Object.prototype.hasOwnProperty.call(fieldInputs, fn)) continue;
                  var entry = fieldInputs[fn];
                  if (entry.def.type === "boolean") {
                    data[fn] = Boolean(entry.input.checked);
                  } else if (entry.def.type === "number") {
                    if (entry.input.value !== "") data[fn] = Number(entry.input.value);
                  } else if (entry.input.value !== "") {
                    data[fn] = entry.input.value.trim();
                  }
                }
                recSubmitBtn.disabled = true;
                try {
                  var res = await gtmApi(
                    "POST",
                    base + "/objects/" + encodeURIComponent(selected.slug) + "/records",
                    {
                      title: rTitle.value.trim(),
                      external_id: rExt.value.trim() || undefined,
                      data: data,
                    }
                  );
                  notify(
                    "ok",
                    (res.created ? "Created " : "Updated ") +
                      selected.label +
                      " '" +
                      rTitle.value.trim() +
                      "'" +
                      summarizeRuns(res.workflow_runs)
                  );
                  await loadSchemasAndRecords(selected.slug);
                } catch (err) {
                  recSubmitBtn.disabled = false;
                  notify("err", err.message);
                }
              },
            },
            [
              el("div", { className: "gtm-card-head" }, [
                el("h3", { text: "New " + selected.label + " Record" }),
                el("span", { className: "gtm-mono gtm-dim", text: "POST /gtm/objects/" + selected.slug + "/records" }),
              ]),
              el("div", { className: "gtm-form-grid" }, [
                el("div", { className: "gtm-field" }, [el("label", { text: "Record Title *" }), rTitle]),
                el("div", { className: "gtm-field" }, [el("label", { text: "External ID (Optional Upsert Key)" }), rExt]),
              ].concat(dynFields)),
              el("div", { className: "gtm-toolbar-group" }, [recSubmitBtn]),
            ]
          )
        );

        // Records Table
        if (st.records.length === 0) {
          rightCol.appendChild(
            el("div", { className: "gtm-empty", text: "No " + (selected.plural_label || selected.slug) + " records yet." })
          );
        } else {
          var showFields = (selected.fields || []).slice(0, 5);
          rightCol.appendChild(
            el("div", { className: "gtm-table-wrap" }, [
              el("table", { className: "gtm-table" }, [
                el("thead", null, [
                  el(
                    "tr",
                    null,
                    [el("th", { text: "Record" })]
                      .concat(
                        showFields.map(function (f) {
                          return el("th", { text: f.label || f.name });
                        })
                      )
                      .concat([el("th", { text: "Updated" })])
                  ),
                ]),
                el(
                  "tbody",
                  null,
                  st.records.map(function (rec) {
                    var recData = rec.data || {};
                    return el(
                      "tr",
                      null,
                      [
                        el("td", null, [
                          el("div", { text: rec.title, style: "font-weight:600" }),
                          el("div", { className: "gtm-mono gtm-dim", text: rec.external_id || rec.id }),
                        ]),
                      ]
                        .concat(
                          showFields.map(function (f) {
                            var v = recData[f.name];
                            if (typeof v === "boolean") {
                              return el("td", null, [
                                el("span", {
                                  className: v ? "gtm-badge green" : "gtm-badge",
                                  text: v ? "true" : "false",
                                }),
                              ]);
                            }
                            return el("td", {
                              className: f.type === "number" || f.type === "date" ? "gtm-mono" : "",
                              text: v === undefined || v === null || v === "" ? "—" : String(v),
                            });
                          })
                        )
                        .concat([el("td", { className: "gtm-dim gtm-mono", text: fmtAgo(rec.updated_at) })])
                    );
                  })
                ),
              ]),
            ])
          );
        }
      }

      wrap.appendChild(el("div", { className: "gtm-split" }, [leftCol, rightCol]));
      return wrap;
    }

    // ── Tab 6: Workflows & Decision Gates ──────────────────────────────────

    function renderRunRow(run) {
      var isGate = run.status === "awaiting_decision";
      var isErr = run.status === "partial_error";
      var acts = Array.isArray(run.actions_executed) ? run.actions_executed : [];
      var gateAct = acts.find(function (a) {
        return a && (a.type === "require_decision_card" || a.status === "awaiting_decision");
      });

      return el(
        "div",
        { className: "gtm-run-item " + (isGate ? "gate" : isErr ? "err" : "ok") },
        [
          el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px" }, [
            el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, [
              runStatusBadge(run.status),
              el("strong", { text: run.workflow_name || run.workflow_id }),
              el("span", { className: "gtm-badge cyan", text: run.trigger_event }),
            ]),
            el("span", { className: "gtm-mono gtm-dim", text: run.id + " · " + fmtAgo(run.created_at) }),
          ]),
          el("div", {
            className: "gtm-mono gtm-dim",
            text: "Entity: " + run.entity_type + " / " + run.entity_id,
            style: "margin-bottom:6px",
          }),
          gateAct && gateAct.prompt
            ? el("div", {
                className: "gtm-banner warn",
                style: "margin:6px 0 8px;padding:8px 10px",
              }, [
                el("span", { text: "Decision Gate Prompt: " + gateAct.prompt }),
                el("span", { className: "gtm-mono", text: "PAUSED" }),
              ])
            : null,
          el(
            "div",
            { className: "gtm-pills" },
            acts.map(function (a) {
              var lbl = a.type || "action";
              if (a.type === "set_field" && a.field) lbl += " (" + a.field + "=" + a.value + ")";
              else if (a.type === "create_ticket" && a.ticket_id) lbl += " (" + a.ticket_id + ")";
              else if (a.type === "emit_webhook") lbl += " (HTTP " + (a.http_status || "?") + ")";
              else if (a.type === "require_decision_card") lbl += " (awaiting_decision)";
              return el("span", {
                className: a.ok === false ? "gtm-badge red" : a.status === "awaiting_decision" ? "gtm-badge gold" : "gtm-badge",
                text: lbl,
              });
            })
          ),
          run.error
            ? el("div", { className: "gtm-mono", style: "color:var(--gtm-red);margin-top:6px", text: "Error: " + run.error })
            : null,
        ]
      );
    }

    function renderWorkflowBuilder() {
      var fName = el("input", { className: "gtm-input", required: true, placeholder: "High-Intent Lead Fast-Track" });
      var fDesc = el("input", { className: "gtm-input", placeholder: "Promote score >= 80 leads and pause on Decision Card" });
      var fTrig = el(
        "select",
        { className: "gtm-select" },
        WORKFLOW_EVENTS.map(function (ev) {
          var o = el("option", { value: ev, text: ev });
          if (ev === "contact.created") o.selected = true;
          return o;
        })
      );
      var fSecret = el("input", {
        className: "gtm-input mono",
        type: "password",
        placeholder: "Optional HMAC webhook_secret (sealed AES-256-GCM)",
      });

      var condsWrap = el("div");
      var actsWrap = el("div");

      function renderConds() {
        clearNode(condsWrap);
        st.wfConditions.forEach(function (c, idx) {
          var fi = el("input", {
            className: "gtm-input mono",
            placeholder: "lead_score",
            value: c.field,
            onInput: function () { c.field = fi.value; },
          });
          var opSel = el(
            "select",
            {
              className: "gtm-select",
              onChange: function () { c.op = opSel.value; },
            },
            CONDITION_OPS.map(function (op) {
              var o = el("option", { value: op, text: op });
              if (c.op === op) o.selected = true;
              return o;
            })
          );
          var vi = el("input", {
            className: "gtm-input mono",
            placeholder: "80",
            value: c.value,
            onInput: function () { c.value = vi.value; },
          });
          var rm = el("button", {
            type: "button",
            className: "gtm-btn sm danger",
            text: "Remove",
            onClick: function () {
              st.wfConditions.splice(idx, 1);
              renderConds();
            },
          });
          condsWrap.appendChild(
            el("div", { className: "gtm-builder-row" }, [
              el("div", { className: "gtm-field" }, [el("label", { text: "Field Path" }), fi]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Operator" }), opSel]),
              el("div", { className: "gtm-field" }, [el("label", { text: "Value" }), vi]),
              rm,
            ])
          );
        });
      }

      function renderActs() {
        clearNode(actsWrap);
        st.wfActions.forEach(function (a, idx) {
          var tSel = el(
            "select",
            {
              className: "gtm-select",
              onChange: function () {
                a.type = tSel.value;
                renderActs();
              },
            },
            WORKFLOW_ACTIONS.map(function (wa) {
              var o = el("option", { value: wa.value, text: wa.label });
              if (a.type === wa.value) o.selected = true;
              return o;
            })
          );

          var extras = [];
          if (a.type === "set_field") {
            var sf = el("input", { className: "gtm-input mono", placeholder: "lifecycle_stage", value: a.field || "", onInput: function () { a.field = sf.value; } });
            var sv = el("input", { className: "gtm-input mono", placeholder: "sql", value: a.value || "", onInput: function () { a.value = sv.value; } });
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Field" }), sf]));
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "New Value" }), sv]));
          } else if (a.type === "create_ticket") {
            var ts = el("input", { className: "gtm-input", placeholder: "Follow up {{full_name}}", value: a.subject || "", onInput: function () { a.subject = ts.value; } });
            var tp = el(
              "select",
              { className: "gtm-select", onChange: function () { a.priority = tp.value; } },
              TICKET_PRIORITIES.map(function (p) {
                var o = el("option", { value: p, text: p });
                if ((a.priority || "high") === p) o.selected = true;
                return o;
              })
            );
            a.priority = a.priority || "high";
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Ticket Subject" }), ts]));
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Priority" }), tp]));
          } else if (a.type === "log_activity") {
            var ls = el("input", { className: "gtm-input", placeholder: "Lead qualified automatically", value: a.summary || "", onInput: function () { a.summary = ls.value; } });
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Summary" }), ls]));
          } else if (a.type === "post_channel") {
            var ch = el("input", { className: "gtm-input mono", placeholder: "general", value: a.channel_key || "general", onInput: function () { a.channel_key = ch.value; } });
            var msg = el("input", { className: "gtm-input", placeholder: "New SQL lead: {{email}}", value: a.message || "", onInput: function () { a.message = msg.value; } });
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Channel Key" }), ch]));
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Message Template" }), msg]));
          } else if (a.type === "emit_webhook") {
            var wu = el("input", { className: "gtm-input mono", type: "url", placeholder: "https://ops.example.com/hooks/gtm", value: a.url || "", onInput: function () { a.url = wu.value; } });
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "HTTPS Webhook URL" }), wu]));
          } else if (a.type === "require_decision_card") {
            var ds = el("input", { className: "gtm-input", placeholder: "Approve outbound proposal for {{email}}", value: a.summary || "", onInput: function () { a.summary = ds.value; } });
            var dr = el(
              "select",
              { className: "gtm-select", onChange: function () { a.risk = dr.value; } },
              ["amber", "red", "green"].map(function (rk) {
                var o = el("option", { value: rk, text: rk });
                if ((a.risk || "amber") === rk) o.selected = true;
                return o;
              })
            );
            a.risk = a.risk || "amber";
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Approval Prompt" }), ds]));
            extras.push(el("div", { className: "gtm-field" }, [el("label", { text: "Risk Tier" }), dr]));
          }

          var rm = el("button", {
            type: "button",
            className: "gtm-btn sm danger",
            text: "Remove",
            disabled: st.wfActions.length <= 1,
            onClick: function () {
              st.wfActions.splice(idx, 1);
              renderActs();
            },
          });

          actsWrap.appendChild(
            el(
              "div",
              { className: "gtm-builder-row" },
              [el("div", { className: "gtm-field" }, [el("label", { text: "Action Type" }), tSel])]
                .concat(extras)
                .concat([rm])
            )
          );
        });
      }

      renderConds();
      renderActs();

      var submitBtn = el("button", { type: "submit", className: "gtm-btn primary", text: "Create Workflow Rule" });

      return el(
        "form",
        {
          className: "gtm-card hi",
          onSubmit: async function (e) {
            e.preventDefault();
            var conditions = st.wfConditions
              .filter(function (c) { return String(c.field || "").trim().length > 0; })
              .map(function (c) {
                var val = c.value;
                if (c.op === "gte" || c.op === "lte" || c.op === "gt" || c.op === "lt") {
                  val = Number(val);
                } else if (c.op === "in") {
                  val = parseCsv(val);
                } else if (c.op === "exists") {
                  val = String(val).toLowerCase() !== "false";
                }
                return { field: String(c.field).trim(), op: c.op || "eq", value: val };
              });
            var actions = st.wfActions.map(function (a) {
              var out = { type: a.type };
              if (a.type === "set_field") { out.field = a.field || ""; out.value = a.value || ""; }
              else if (a.type === "create_ticket") { out.subject = a.subject || ""; out.priority = a.priority || "normal"; }
              else if (a.type === "log_activity") { out.summary = a.summary || ""; }
              else if (a.type === "post_channel") { out.channel_key = a.channel_key || "general"; out.message = a.message || ""; }
              else if (a.type === "emit_webhook") { out.url = a.url || ""; }
              else if (a.type === "require_decision_card") { out.summary = a.summary || ""; out.risk = a.risk || "amber"; }
              return out;
            });
            submitBtn.disabled = true;
            try {
              var payload = {
                name: fName.value.trim(),
                description: fDesc.value.trim(),
                trigger_event: fTrig.value,
                conditions: conditions,
                actions: actions,
                enabled: true,
              };
              if (fSecret.value.trim()) payload.webhook_secret = fSecret.value.trim();
              var res = await gtmApi("POST", base + "/workflows", payload);
              st.showWorkflowForm = false;
              notify("ok", "Created workflow '" + (res.workflow ? res.workflow.name : payload.name) + "'");
              await loadWorkflowsAndRuns();
            } catch (err) {
              submitBtn.disabled = false;
              notify("err", err.message);
            }
          },
        },
        [
          el("div", { className: "gtm-card-head" }, [
            el("h3", { text: "Create Declarative Event Workflow (Lead / Owner)" }),
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "Cancel",
              onClick: function () {
                st.showWorkflowForm = false;
                render();
              },
            }),
          ]),
          el("div", { className: "gtm-form-grid" }, [
            el("div", { className: "gtm-field" }, [el("label", { text: "Workflow Name *" }), fName]),
            el("div", { className: "gtm-field" }, [el("label", { text: "Trigger Event *" }), fTrig]),
            el("div", { className: "gtm-field" }, [el("label", { text: "Description" }), fDesc]),
            el("div", { className: "gtm-field" }, [el("label", { text: "Webhook Signing Secret" }), fSecret]),
          ]),
          el("div", { className: "gtm-card-head", style: "margin-top:6px" }, [
            el("h3", { text: "Conditions (all must match)" }),
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "+ Add Condition",
              onClick: function () {
                st.wfConditions.push({ field: "", op: "eq", value: "" });
                renderConds();
              },
            }),
          ]),
          condsWrap,
          el("div", { className: "gtm-card-head", style: "margin-top:10px" }, [
            el("h3", { text: "Actions Sequence (zero-eval declarative)" }),
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "+ Add Action",
              onClick: function () {
                st.wfActions.push({ type: "log_activity", summary: "Workflow triggered on {{id}}" });
                renderActs();
              },
            }),
          ]),
          actsWrap,
          el("div", { className: "gtm-toolbar-group", style: "margin-top:10px" }, [submitBtn]),
        ]
      );
    }

    function renderWorkflowsTab() {
      var wrap = el("div");
      var pendingCount = st.runs.filter(function (r) {
        return r && r.status === "awaiting_decision";
      }).length;

      if (pendingCount > 0) {
        wrap.appendChild(
          el("div", { className: "gtm-card gate-alert" }, [
            el("div", { className: "gtm-card-head", style: "margin-bottom:4px" }, [
              el("h3", {
                text: pendingCount + " Workflow Run" + (pendingCount === 1 ? "" : "s") + " Paused at Decision Card Gate",
              }),
              el("button", {
                type: "button",
                className: "gtm-btn sm",
                text: "Filter Awaiting Decision",
                onClick: function () {
                  st.runsFilter = "awaiting_decision";
                  render();
                },
              }),
            ]),
            el("div", {
              className: "gtm-muted",
              text: "Audit ledger highlights all awaiting_decision gates below so operators can review agent-triggered external actions.",
            }),
          ])
        );
      }

      wrap.appendChild(
        el("div", { className: "gtm-toolbar" }, [
          el("div", { className: "gtm-muted", text: "Zero-eval declarative rules: trigger -> conditions -> actions & Decision Card gates." }),
          el("div", { className: "gtm-toolbar-group" }, [
            el("button", {
              type: "button",
              className: "gtm-btn primary sm",
              text: st.showWorkflowForm ? "Close Builder" : "+ Create Workflow",
              onClick: function () {
                st.showWorkflowForm = !st.showWorkflowForm;
                render();
              },
            }),
          ]),
        ])
      );

      if (st.showWorkflowForm) {
        wrap.appendChild(renderWorkflowBuilder());
      }

      // Active Rules Card
      var wfNodes = st.workflows.length
        ? st.workflows.map(function (wf) {
            var condPills = (wf.conditions || []).map(function (c) {
              return el("span", { className: "gtm-badge", text: c.field + " " + c.op + " " + JSON.stringify(c.value) });
            });
            var actPills = (wf.actions || []).map(function (a) {
              return el("span", {
                className: a.type === "require_decision_card" ? "gtm-badge gold" : "gtm-badge cyan",
                text: a.type,
              });
            });
            return el("div", { className: "gtm-run-item", style: "margin-bottom:8px" }, [
              el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px" }, [
                el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, [
                  el("span", { className: wf.enabled ? "gtm-badge green" : "gtm-badge", text: wf.enabled ? "ACTIVE" : "DISABLED" }),
                  el("strong", { text: wf.name }),
                  el("span", { className: "gtm-badge cyan", text: wf.trigger_event }),
                  wf.has_webhook_secret ? el("span", { className: "gtm-badge", text: "HMAC Sealed" }) : null,
                ]),
                el("button", {
                  type: "button",
                  className: "gtm-btn sm danger",
                  text: "Delete",
                  onClick: async function () {
                    try {
                      await gtmApi("DELETE", base + "/workflows/" + encodeURIComponent(wf.id));
                      notify("ok", "Deleted workflow '" + wf.name + "'");
                      await loadWorkflowsAndRuns();
                    } catch (err) {
                      notify("err", err.message);
                    }
                  },
                }),
              ]),
              wf.description ? el("div", { className: "gtm-muted", text: wf.description, style: "margin-bottom:6px" }) : null,
              el("div", { className: "gtm-pills" }, condPills.concat(actPills)),
            ]);
          })
        : [el("div", { className: "gtm-empty", text: "No workflow rules configured yet. Click '+ Create Workflow' above." })];

      wrap.appendChild(
        el("div", { className: "gtm-card" }, [
          el("div", { className: "gtm-card-head" }, [
            el("h3", { text: "Configured Workflows (" + st.workflows.length + ")" }),
            el("span", { className: "gtm-mono gtm-dim", text: "GET /gtm/workflows" }),
          ]),
          el("div", null, wfNodes),
        ])
      );

      // Runs Audit Ledger
      var filteredRuns = st.runs.filter(function (r) {
        if (st.runsFilter === "all") return true;
        return r && r.status === st.runsFilter;
      });
      var filterBtns = [
        ["all", "All (" + st.runs.length + ")"],
        ["awaiting_decision", "Awaiting Decision (" + pendingCount + ")"],
        ["completed", "Completed"],
        ["partial_error", "Partial Error"],
      ].map(function (pair) {
        return el("button", {
          type: "button",
          className: "gtm-btn sm" + (st.runsFilter === pair[0] ? " primary" : ""),
          text: pair[1],
          onClick: function () {
            st.runsFilter = pair[0];
            render();
          },
        });
      });

      wrap.appendChild(
        el("div", { className: "gtm-card" }, [
          el("div", { className: "gtm-card-head" }, [
            el("h3", { text: "Live Workflow Runs Audit Ledger" }),
            el("div", { className: "gtm-toolbar-group" }, filterBtns),
          ]),
          filteredRuns.length
            ? el("div", null, filteredRuns.map(renderRunRow))
            : el("div", { className: "gtm-empty", text: "No workflow runs match the selected status filter." }),
        ])
      );

      return wrap;
    }

    // ── Root Render ────────────────────────────────────────────────────────

    function render() {
      if (st.destroyed || !container) return;
      clearNode(container);

      var counts = (st.overview && st.overview.counts) || {};
      var gateCount = (st.runs.length ? st.runs : (st.overview && st.overview.recent_workflow_runs) || []).filter(function (r) {
        return r && r.status === "awaiting_decision";
      }).length;

      var shell = el("section", { className: "gtm-shell", "aria-label": "Headless GTM and RevOps Console" });

      // Header
      shell.appendChild(
        el("div", { className: "gtm-header" }, [
          el("div", { className: "gtm-title-wrap" }, [
            el("div", { className: "gtm-kicker", text: "OPENAW HEADLESS GTM & REVOPS · S/" + slug.toUpperCase() }),
            el("h2", { className: "gtm-title" }, [
              projectName + " · GTM Infrastructure",
              el("span", { className: "gtm-badge cyan", text: "OBSIDIAN CONSOLE" }),
            ]),
            el("p", {
              className: "gtm-sub",
              text: "Composable Customer Graph, Typed Custom Objects, Event Workflows, and Decision Card Gates — synced live with /mcp.",
            }),
          ]),
          el("div", { className: "gtm-header-actions" }, [
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: st.loading ? "Refreshing…" : "↻ Refresh",
              disabled: st.loading,
              onClick: function () {
                loadCurrentTab();
              },
            }),
            el("a", {
              className: "gtm-btn sm",
              href: "/developers",
              target: "_blank",
              rel: "noopener noreferrer",
              text: "API & MCP Docs ↗",
            }),
          ]),
        ])
      );

      // Sub-tabs
      var tabsDef = [
        { id: "overview", label: "Overview", count: null },
        { id: "companies", label: "Companies", count: counts.companies != null ? counts.companies : (st.companies.length || null) },
        { id: "contacts", label: "Contacts", count: counts.contacts != null ? counts.contacts : (st.contacts.length || null) },
        { id: "tickets", label: "Tickets", count: counts.open_tickets != null ? counts.open_tickets : (st.tickets.length || null) },
        { id: "objects", label: "Custom Objects", count: counts.custom_schemas != null ? counts.custom_schemas : (st.schemas.length || null) },
        { id: "workflows", label: "Workflows & Decision Gates", count: gateCount > 0 ? gateCount + " gate" : (counts.active_workflows != null ? counts.active_workflows : null), alert: gateCount > 0 },
      ];

      shell.appendChild(
        el(
          "nav",
          { className: "gtm-tabs", role: "tablist", "aria-label": "GTM Console Sections" },
          tabsDef.map(function (td) {
            var kids = [el("span", { text: td.label })];
            if (td.count !== null && td.count !== undefined && td.count !== 0) {
              kids.push(el("span", { className: "gtm-tab-ct" + (td.alert ? " alert" : ""), text: String(td.count) }));
            }
            return el(
              "button",
              {
                type: "button",
                role: "tab",
                "aria-selected": st.tab === td.id ? "true" : "false",
                className: "gtm-tab" + (st.tab === td.id ? " active" : ""),
                onClick: function () {
                  switchTab(td.id);
                },
              },
              kids
            );
          })
        )
      );

      if (st.notice) {
        shell.appendChild(
          el("div", { className: "gtm-banner " + st.notice.kind, role: "status" }, [
            el("span", { text: st.notice.text }),
            el("button", {
              type: "button",
              className: "gtm-btn sm",
              text: "✕",
              "aria-label": "Dismiss notice",
              onClick: function () {
                st.notice = null;
                render();
              },
            }),
          ])
        );
      }

      if (st.authError || !st.signedIn) {
        shell.appendChild(renderAuthWall());
      } else if (st.tab === "overview") {
        shell.appendChild(renderOverviewTab());
      } else if (st.tab === "companies") {
        shell.appendChild(renderCompaniesTab());
      } else if (st.tab === "contacts") {
        shell.appendChild(renderContactsTab());
      } else if (st.tab === "tickets") {
        shell.appendChild(renderTicketsTab());
      } else if (st.tab === "objects") {
        shell.appendChild(renderCustomObjectsTab());
      } else if (st.tab === "workflows") {
        shell.appendChild(renderWorkflowsTab());
      }

      container.appendChild(shell);
    }

    render();
    if (st.signedIn) {
      loadCurrentTab();
    }

    return {
      slug: slug,
      refresh: loadCurrentTab,
      destroy: function () {
        st.destroyed = true;
      },
    };
  }

  // ── P1-3 Interactive Enterprise Scoping & Licensing Form Binder ─────────

  function buildMailtoFallback(payload) {
    var subj = "openAW Enterprise Scoping — " + (payload.company || "Private Deployment");
    var lines = [
      "Company: " + (payload.company || ""),
      "Work Email: " + (payload.email || ""),
      "Team Size: " + (payload.team_size || ""),
      "Deployment Mode: " + (payload.deployment_mode || ""),
      "Products: " + (Array.isArray(payload.products) ? payload.products.join(", ") : ""),
      "",
      "Notes:",
      payload.notes || "",
    ];
    return (
      "mailto:licensing@aitherium.com?subject=" +
      encodeURIComponent(subj) +
      "&body=" +
      encodeURIComponent(lines.join("\n"))
    );
  }

  function mountEnterpriseForm(form) {
    if (!form || form.dataset.entBound === "1") return;
    form.dataset.entBound = "1";

    var statusEl = form.querySelector("[data-ent-status]");
    var submitBtn = form.querySelector('button[type="submit"]');
    var defaultBtnText = submitBtn ? submitBtn.textContent : "Submit Enterprise Scoping Request →";

    function renderStatus(kind, heading, detail, extraLink) {
      if (!statusEl) return;
      clearNode(statusEl);
      statusEl.hidden = false;
      statusEl.className = "ent-status ent-status-" + kind;
      statusEl.appendChild(el("div", { className: "ent-status-head", text: heading }));
      if (detail) {
        statusEl.appendChild(el("div", { className: "ent-status-body", text: detail }));
      }
      if (extraLink) {
        statusEl.appendChild(extraLink);
      }
    }

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var company = String(fd.get("company") || "").trim();
      var email = String(fd.get("email") || "").trim();
      var teamSize = String(fd.get("team_size") || "").trim();
      var deploymentMode = String(fd.get("deployment_mode") || "").trim();
      var notes = String(fd.get("notes") || "").trim();
      var products = [];
      form.querySelectorAll('input[name="products"]:checked').forEach(function (box) {
        if (box.value) products.push(box.value);
      });

      if (!company || !email) {
        renderStatus("error", "Missing required fields", "Please provide both your company name and work email.");
        return;
      }
      if (products.length === 0) {
        products = ["openaw_enterprise_selfhost"];
      }

      var payload = {
        company: company,
        email: email,
        team_size: teamSize || "11-50",
        products: products,
        deployment_mode: deploymentMode || "docker_compose_vpc",
        notes: notes,
      };

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Submitting Scoping Request…";
      }

      try {
        var res = await fetch("/api/enterprise/inquiries", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify(payload),
        });
        var data = null;
        try {
          data = await res.json();
        } catch (_) {
          data = null;
        }
        if (!res.ok || !data || !data.ok) {
          var errMsg =
            (data && data.error && (data.error.message || data.error)) ||
            "Endpoint unavailable (HTTP " + res.status + ")";
          throw new Error(String(errMsg));
        }
        var inqId = data.inquiry_id || data.id || "received";
        renderStatus(
          "ok",
          "Scoping Request Received — Inquiry ID: " + inqId,
          "Logged for " +
            company +
            " (" +
            email +
            "). Aitherium engineering will respond with deployment sizing, commercial license terms, and OccupySaaS bundle guidance."
        );
        form.reset();
      } catch (err) {
        var mailLink = el("a", {
          className: "btn btn-ghost",
          href: buildMailtoFallback(payload),
          style: "margin-top:10px;padding:7px 12px;font-size:12.5px",
          text: "Send via Email Fallback (licensing@aitherium.com) →",
        });
        renderStatus(
          "error",
          "Could not reach /api/enterprise/inquiries (" + (err && err.message ? err.message : "offline") + ")",
          "Your details are preserved below — click the fallback button to email licensing@aitherium.com directly with your scoping brief pre-filled.",
          mailLink
        );
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = defaultBtnText;
        }
      }
    });
  }

  function autoBindEnterpriseForms() {
    var forms = document.querySelectorAll("[data-enterprise-scoping-form]");
    for (var i = 0; i < forms.length; i++) {
      mountEnterpriseForm(forms[i]);
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", autoBindEnterpriseForms);
    } else {
      autoBindEnterpriseForms();
    }
  }

  window.OpenAWGtmPanel = {
    mount: function (container, opts) {
      if (activeInstance && typeof activeInstance.destroy === "function") {
        activeInstance.destroy();
      }
      activeInstance = createPanel(container, opts || {});
      return activeInstance;
    },
    unmount: function () {
      if (activeInstance && typeof activeInstance.destroy === "function") {
        activeInstance.destroy();
      }
      activeInstance = null;
    },
    mountEnterpriseForm: mountEnterpriseForm,
    autoBindEnterpriseForms: autoBindEnterpriseForms,
  };
})();
