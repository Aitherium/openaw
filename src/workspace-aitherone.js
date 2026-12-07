// src/workspace-aitherone.js — Native AitherOne Microsoft Office Replacement Suite on openAW:
// Docs (Word + .doc/.md/PDF + Promote-to-Blog), Sheets (Excel + live formulas + .csv/.xls),
// Slides (PowerPoint + Presenter Mode + HTML/PDF), Notebooks (OneNote), Structured Databases,
// Comments & Agent Tracked-Change Proposals (Lyra · Vera · Hera · Vesta) on D1 + REST + MCP.
import { ensureDocsTables } from "./workspace-docs.js";
import { ensureBlogsTables, resolveBlogTrack, BLOG_TRACK_INFO, getBlogSite, normalizeSiteSlug } from "./workspace-blogs.js";

const oneTablesReady = new WeakSet();
const oneSeededReady = new WeakSet();

const STARTER_NOTEBOOKS = [
  {
    id: "nb_openaw_knowledge",
    project_slug: "openaw",
    title: "AitherOne — Workspace Knowledge & Research",
    description: "Collaborative notebooks, meeting notes, architecture briefs, and Lyra/Vera research pages synced with openAW Docs.",
    icon: "📓",
    color: "#5FA8FF"
  },
  {
    id: "nb_openaw_grants_law",
    project_slug: "openaw",
    title: "GrantDesk, Global Law & Auto Ontology",
    description: "Nonprofit 501(c)(3) grant drafts, point-in-time lexifina/global-law citations, and NVIDIA Auto Ontology notes.",
    icon: "⚖",
    color: "#38D39F"
  },
  {
    id: "nb_aitherium_editorial",
    project_slug: "aitherium",
    title: "Aitherium Editorial & Content OS (Lyra · Vera · Hera)",
    description: "Shared editorial workspace for Engineering vs. Journal blog drafts, Substack dispatches, and LinkedIn/X distribution.",
    icon: "✦",
    color: "#5FA8FF"
  },
  {
    id: "nb_aitherium_specs",
    project_slug: "aitherium",
    title: "AitherOS Product Specs & Office Templates",
    description: "Architecture briefs, release specs, customer onboarding notes, and sovereign office templates across Aitherium.",
    icon: "📐",
    color: "#38D39F"
  }
];

const STARTER_DATABASES = [
  {
    id: "db_openaw_grant_tracker",
    project_slug: "openaw",
    name: "Grant & Compliance Pipeline Tracker",
    description: "Structured nonprofit NOFO pipeline linked to GrantDesk (Vesta), ProPublica 990s, and 2 CFR 200 audits.",
    icon: "📊",
    columns: [
      { key: "opportunity", label: "Opportunity", type: "text" },
      { key: "agency", label: "Agency / Funder", type: "text" },
      { key: "eligibility", label: "Eligibility", type: "badge" },
      { key: "status", label: "Stage", type: "badge" },
      { key: "owner", label: "Agent / Owner", type: "text" }
    ],
    rows: [
      {
        id: "row_grant_1",
        cells: {
          opportunity: "Community Disaster Resilience Fund",
          agency: "FEMA / DHS",
          eligibility: "501(c)(3) Code 25",
          status: "Stage 4 · Evidence",
          owner: "Vesta + Lyra"
        }
      },
      {
        id: "row_grant_2",
        cells: {
          opportunity: "Digital Literacy & Open AI Access",
          agency: "IMLS / NTIA",
          eligibility: "501(c)(3) Code 25",
          status: "Stage 5 · Drafting",
          owner: "Vesta + Vera"
        }
      },
      {
        id: "row_grant_3",
        cells: {
          opportunity: "Rural Clean Water Infrastructure",
          agency: "USDA Rural Dev",
          eligibility: "501(c)(3) / Tribal",
          status: "Stage 6 · Audit Gate",
          owner: "Vesta"
        }
      }
    ]
  },
  {
    id: "db_openaw_ontology_registry",
    project_slug: "openaw",
    name: "Knowledge Graphs & Ontology Registry",
    description: "Live semantic schemas, statutory corpora, and MCP packs integrated across openAW & AitherOne.",
    icon: "◈",
    columns: [
      { key: "domain", label: "Domain", type: "text" },
      { key: "contract", label: "Schema / Corpus", type: "text" },
      { key: "mcp_prefix", label: "MCP Tools", type: "badge" },
      { key: "surface", label: "Studio Route", type: "text" },
      { key: "status", label: "Status", type: "badge" }
    ],
    rows: [
      {
        id: "row_ont_1",
        cells: {
          domain: "Nonprofit Grants (Vesta)",
          contract: "NVIDIA Auto Ontology (Apache Ossie YAML)",
          mcp_prefix: "grant_* (9 tools)",
          surface: "/grants#ontology",
          status: "Live"
        }
      },
      {
        id: "row_ont_2",
        cells: {
          domain: "Global Law (~200 Jurisdictions)",
          contract: "lexifina/global-law (CC0-1.0 Git History)",
          mcp_prefix: "law_* (6 tools)",
          surface: "/grants#law",
          status: "Live"
        }
      },
      {
        id: "row_ont_3",
        cells: {
          domain: "AitherOne Office Suite (Docs · Sheets · Slides)",
          contract: "openAW Unified Docs, Formulas & Slide Decks",
          mcp_prefix: "one_* (19 tools)",
          surface: "/one",
          status: "Live"
        }
      },
      {
        id: "row_ont_4",
        cells: {
          domain: "Dual-Blog Studio (Engineering + Journal)",
          contract: "Veil RSS + Substack Journal Sync + Vera/Hera CMS",
          mcp_prefix: "blog_* (6 tools)",
          surface: "/blogs",
          status: "Live"
        }
      },
      {
        id: "row_ont_5",
        cells: {
          domain: "TaxDesk (1040 / 1099-B)",
          contract: "toolpack.taxdesk + IRS 26 U.S.C.",
          mcp_prefix: "tax_* (Genesis)",
          surface: "/#app=taxdesk",
          status: "Beta"
        }
      }
    ]
  },
  {
    id: "db_aitherium_content_os",
    project_slug: "aitherium",
    name: "Aitherium Content & Distribution Pipeline",
    description: "End-to-end CMS handoff across Lyra (research), Vera (editorial), and Hera (social + Substack distribution).",
    icon: "📰",
    columns: [
      { key: "stream", label: "Content Stream", type: "text" },
      { key: "track", label: "Blog Track", type: "badge" },
      { key: "owner", label: "Lead Spirit", type: "text" },
      { key: "destination", label: "Distribution Surface", type: "text" },
      { key: "status", label: "Status", type: "badge" }
    ],
    rows: [
      {
        id: "row_cms_1",
        cells: {
          stream: "Research Briefs & Source Matrices",
          track: "Engineering + Journal",
          owner: "Lyra",
          destination: "openAW AitherOne Notebooks & Proposals",
          status: "Active"
        }
      },
      {
        id: "row_cms_2",
        cells: {
          stream: "Engineering Deep-Dives & Benchmarks",
          track: "Engineering",
          owner: "Vera",
          destination: "blog.aitherium.com + /blogs (RSS)",
          status: "Active"
        }
      },
      {
        id: "row_cms_3",
        cells: {
          stream: "Founder Essays & Ecosystem Dispatches",
          track: "Journal",
          owner: "Vera + Hera",
          destination: "blog.aitherium.com/journal + aitherium.substack.com",
          status: "Active"
        }
      },
      {
        id: "row_cms_4",
        cells: {
          stream: "LinkedIn, X & Discord Announcements",
          track: "All Published",
          owner: "Hera",
          destination: "ship_share + Relay #announcements",
          status: "Active"
        }
      }
    ]
  }
];

const STARTER_SHEETS = [
  {
    id: "sheet_openaw_budget",
    project_slug: "openaw",
    title: "Grant & Sovereign Ops Budget",
    description: "Live formula workbook demonstrating =SUM, =AVERAGE, =IF, and cell math inside AitherOne Sheets.",
    icon: "▦",
    rows: 14,
    cols: 7,
    cells: {
      A1: "Line Item", B1: "Category", C1: "Qty", D1: "Unit Cost", E1: "Total", F1: "Status",
      A2: "Local RTX 5090 Inference Node", B2: "Hardware", C2: "1", D2: "3400", E2: "=C2*D2", F2: "Owned",
      A3: "DGX Spark Unified Memory Node", B3: "Hardware", C3: "1", D3: "3999", E3: "=C3*D3", F3: "Owned",
      A4: "Cloudflare Edge + D1 (openAW)", B4: "Cloud Infra", C4: "12", D4: "25", E4: "=C4*D4", F4: "Active",
      A5: "Community Nonprofit Workshops", B5: "Program", C5: "6", D5: "450", E5: "=C5*D5", F5: "Planned",
      A6: "Open-Source Security Audits", B6: "Compliance", C6: "2", D6: "1200", E6: "=C6*D6", F6: "Planned",
      A8: "Total Budget", E8: "=SUM(E2:E6)", F8: '=IF(E8>10000,"Board Review","Standard")',
      A9: "Average Line Item", E9: "=AVERAGE(E2:E6)",
      A10: "Largest Allocation", E10: "=MAX(E2:E6)",
      A11: "Active Items Count", E11: "=COUNT(E2:E6)"
    }
  },
  {
    id: "sheet_aitherium_kpis",
    project_slug: "aitherium",
    title: "Aitherium Content OS & Blog Cadence",
    description: "Weekly Engineering vs. Journal publishing targets, Substack dispatches, and Hera social fanout metrics.",
    icon: "▦",
    rows: 14,
    cols: 7,
    cells: {
      A1: "Channel / Track", B1: "Lead Agent", C1: "Weekly Target", D1: "Drafted", E1: "Published", F1: "Completion %",
      A2: "Engineering Blog (Deep-Dives)", B2: "Vera", C2: "2", D2: "3", E2: "2", F2: "=ROUND((E2/C2)*100,1)",
      A3: "Journal & Substack Dispatches", B3: "Vera + Hera", C3: "2", D3: "2", E3: "1", F3: "=ROUND((E3/C3)*100,1)",
      A4: "Lyra Research Dossiers", B4: "Lyra", C4: "3", D4: "4", E4: "3", F4: "=ROUND((E4/C4)*100,1)",
      A5: "LinkedIn & X Ship Threads", B5: "Hera", C5: "5", D5: "5", E5: "4", F5: "=ROUND((E5/C5)*100,1)",
      A7: "Total Weekly Volume", C7: "=SUM(C2:C5)", D7: "=SUM(D2:D5)", E7: "=SUM(E2:E5)", F7: "=ROUND((E7/C7)*100,1)",
      A8: "Average Completion %", F8: "=ROUND(AVERAGE(F2:F5),1)",
      A9: "Health Gate", F9: '=IF(F7>=75,"On Track","Needs Triage")'
    }
  }
];

const STARTER_SLIDES = [
  {
    id: "deck_openaw_suite",
    project_slug: "openaw",
    title: "AitherOne — Sovereign Microsoft Office Replacement",
    description: "Free collaborative Docs, Sheets, Slides, Notebooks, and Databases on openAW.org and local awnix desktops.",
    theme: "obsidian",
    slides: [
      {
        id: "s1",
        layout: "title",
        title: "AitherOne",
        subtitle: "Sovereign Office Suite — Free for openAW Members & Local-First on awnix",
        bullets: ["Docs (Word) · Sheets (Excel) · Slides (PowerPoint) · Notebooks (OneNote) · Databases"],
        notes: "Introduce AitherOne as the Microsoft 365 replacement, cleanly separated from ArtCraft (Photoshop / Creative Studio)."
      },
      {
        id: "s2",
        layout: "two-col",
        title: "Clear Product Boundary: AitherOne vs. ArtCraft",
        subtitle: "Two focused suites, zero feature confusion",
        bullets: [
          "AitherOne (Office): Docs, Sheets with live formulas, Slides with Presenter Mode, Notebooks, Databases, Mail/Calendar, Blog CMS",
          "ArtCraft (Creative): Photoshop-class 2D/3D canvas, mask inpainting, ComfyUI/Iris diffusion, DarkMatter & Eusyra video",
          "Shared Spine: One AitherIdentity SSO, one MCP tool plane, local-first on awnix0 + cloud sync on openAW.org"
        ],
        notes: "Emphasize that Office work stays crisp and fast in AitherOne while GPU creative workflows live in ArtCraft."
      },
      {
        id: "s3",
        layout: "bullets",
        title: "AI Co-Authors With Zero Silent Overwrites",
        subtitle: "Lyra · Vera · Hera · Vesta wired directly over MCP",
        bullets: [
          "Lyra researches sources and populates Notebooks, Sheets, and citation tables",
          "Vera drafts docs, specs, slide decks, and Engineering/Journal blog posts",
          "Hera schedules Substack dispatches, LinkedIn/X threads, and Relay announcements",
          "Every autonomous document edit lands as a tracked-change Proposal for 1-click Accept or Reject"
        ],
        notes: "Walk through human-in-the-loop proposals tab."
      },
      {
        id: "s4",
        layout: "metric",
        title: "Built For Real Files & Zero Vendor Lock-In",
        subtitle: "Export standard formats anytime",
        bullets: [
          ".doc & .md — Word-compatible documents and versioned Markdown",
          ".xls & .csv — Live formula workbooks exported cleanly to Excel or CSV",
          "HTML / PDF — Standalone Obsidian decks with full-screen Presenter Mode"
        ],
        notes: "Demonstrate live Presenter Mode and export buttons."
      }
    ]
  },
  {
    id: "deck_aitherium_content_os",
    project_slug: "aitherium",
    title: "Aitherium Content OS — Lyra, Vera & Hera",
    description: "How Aitherium org runs dual-track publishing (Engineering vs. Journal + Substack) through AitherOne and openAW.",
    theme: "cobalt",
    slides: [
      {
        id: "ac1",
        layout: "title",
        title: "Aitherium Content OS",
        subtitle: "Research → AitherOne Docs → Dual-Blog Studio → Substack & Social",
        bullets: ["Unified CMS across app.aitherium.com, www.openaw.org/one, and local awnix0"],
        notes: "Opening slide for Aitherium org editorial workflow."
      },
      {
        id: "ac2",
        layout: "bullets",
        title: "Two Distinct Editorial Tracks",
        subtitle: "Zero signal dilution between kernel benchmarks and founder essays",
        bullets: [
          "Engineering Track (/blog/engineering/rss.xml): Kernels, awzeal quantization, benchmarks, security, architecture",
          "Journal Track (/blog/journal/rss.xml → aitherium.substack.com): Founder essays, product launches, partner & community stories",
          "1-Click Promote: Draft in AitherOne Docs, click 'Send to Blog Studio', pick Engineering or Journal"
        ],
        notes: "Highlight owner decision d-8567: Journal-only auto-import to Substack."
      },
      {
        id: "ac3",
        layout: "two-col",
        title: "Autonomous Spirit Roles",
        subtitle: "Clear ownership across the editorial lifecycle",
        bullets: [
          "Lyra — Deep research, repo/arXiv synthesis, source spreadsheets, briefing notebooks",
          "Vera — Editorial slate harvesting, IP/OPSEC gate, Markdown & slide deck drafting",
          "Hera — Substack Journal sync, LinkedIn/X staggered distribution, Relay #announcements"
        ],
        notes: "All three spirits share the openaw v0.3 tool pack and MCP surface."
      },
      {
        id: "ac4",
        layout: "metric",
        title: "Works Offline on awnix0, Syncs on openAW",
        subtitle: "Local-first SQLite AitherOne (:8224) + Cloudflare D1 Edge",
        bullets: [
          "0 ms login friction locally on awnix0 via aither-one.service",
          "19 one_* + 6 blog_* MCP tools exposed on www.openaw.org/mcp",
          "Free for every Aitherium, AitherOS, and openAW member"
        ],
        notes: "Close with live demo on local awnix0 and openaw.org/one?project=aitherium."
      }
    ]
  }
];

export const AITHERONE_OFFICE_SUITE = [
  { id: "docs", name: "AitherOne Docs", replaces: "Microsoft Word", route: "/one#notebooks", status: "Live", exports: [".md", ".doc", "PDF"] },
  { id: "sheets", name: "AitherOne Sheets", replaces: "Microsoft Excel", route: "/one#sheets", status: "Live", exports: [".csv", ".xls"] },
  { id: "slides", name: "AitherOne Slides", replaces: "Microsoft PowerPoint", route: "/one#slides", status: "Live", exports: ["HTML Deck", "PDF"] },
  { id: "notebooks", name: "AitherOne Notebooks", replaces: "Microsoft OneNote", route: "/one#notebooks", status: "Live", exports: [".md"] },
  { id: "databases", name: "AitherOne Tables", replaces: "Microsoft Access / Lists", route: "/one#databases", status: "Live", exports: [".csv"] },
  { id: "blogs", name: "Dual-Blog Studio", replaces: "Publisher / Substack CMS", route: "/blogs", status: "Live", exports: ["RSS 2.0", "Substack"] },
  { id: "mail_cal", name: "AitherMail & Calendar", replaces: "Microsoft Outlook", route: "https://app.aitherium.com/workspace/one?tab=mail", status: "AitherOS Veil", exports: ["IMAP/SMTP", "ICS"] }
];

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

function slugify(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72) || "untitled";
}

function parseJsonSafe(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeCsvCell(val) {
  const s = String(val ?? "");
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// ── Deterministic Safe Spreadsheet Formula Engine (zero eval) ────────────────

export function colIndexToLetters(idx) {
  let n = Number(idx);
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

export function lettersToColIndex(letters) {
  const s = String(letters || "").toUpperCase();
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    n = n * 26 + (s.charCodeAt(i) - 64);
  }
  return n - 1;
}

function parseCellRef(ref) {
  const m = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/.exec(String(ref || "").toUpperCase());
  if (!m) return null;
  return { col: lettersToColIndex(m[1]), row: Number(m[2]) };
}

function expandRange(startRef, endRef) {
  const a = parseCellRef(startRef);
  const b = parseCellRef(endRef);
  if (!a || !b) return [];
  const c1 = Math.min(a.col, b.col);
  const c2 = Math.max(a.col, b.col);
  const r1 = Math.min(a.row, b.row);
  const r2 = Math.max(a.row, b.row);
  const out = [];
  for (let r = r1; r <= r2 && out.length < 500; r++) {
    for (let c = c1; c <= c2 && out.length < 500; c++) {
      out.push(`${colIndexToLetters(c)}${r}`);
    }
  }
  return out;
}

function splitTopLevelArgs(raw) {
  const parts = [];
  let cur = "";
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inStr = !inStr;
      cur += ch;
    } else if (!inStr && ch === "(") {
      depth++;
      cur += ch;
    } else if (!inStr && ch === ")") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (!inStr && depth === 0 && ch === ",") {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== "") parts.push(cur.trim());
  return parts;
}

function toNum(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v ?? "").trim().replace(/[$,%\s]/g, "");
  if (s === "") return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function evalArithmeticExpr(expr) {
  // Recursive-descent arithmetic parser: +, -, *, /, unary -, parentheses, numbers
  const tokens = [];
  let i = 0;
  const s = String(expr || "");
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ("+-*/()".includes(ch)) {
      tokens.push({ t: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = "";
      while (i < s.length && /[0-9.]/.test(s[i])) {
        num += s[i++];
      }
      tokens.push({ t: "num", v: Number(num) });
      continue;
    }
    return NaN;
  }
  let pos = 0;
  function parseExpr() {
    let left = parseTerm();
    while (pos < tokens.length && (tokens[pos].t === "+" || tokens[pos].t === "-")) {
      const op = tokens[pos++].t;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }
  function parseTerm() {
    let left = parseFactor();
    while (pos < tokens.length && (tokens[pos].t === "*" || tokens[pos].t === "/")) {
      const op = tokens[pos++].t;
      const right = parseFactor();
      if (op === "/") left = right === 0 ? NaN : left / right;
      else left = left * right;
    }
    return left;
  }
  function parseFactor() {
    if (pos >= tokens.length) return NaN;
    if (tokens[pos].t === "+") {
      pos++;
      return parseFactor();
    }
    if (tokens[pos].t === "-") {
      pos++;
      return -parseFactor();
    }
    if (tokens[pos].t === "(") {
      pos++;
      const val = parseExpr();
      if (pos < tokens.length && tokens[pos].t === ")") pos++;
      return val;
    }
    if (tokens[pos].t === "num") {
      return tokens[pos++].v;
    }
    return NaN;
  }
  const out = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(out)) return NaN;
  return Math.round(out * 1e9) / 1e9;
}

export function evaluateSheetCells(rawCells = {}) {
  const cells = {};
  for (const [k, v] of Object.entries(rawCells || {})) {
    const key = String(k || "").toUpperCase().trim();
    if (/^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(key)) {
      cells[key] = String(v ?? "");
    }
  }
  const cache = new Map();
  const visiting = new Set();

  function evalCell(key) {
    if (cache.has(key)) return cache.get(key);
    if (visiting.has(key)) return "#CYCLE!";
    const raw = cells[key];
    if (raw === undefined || raw === "") {
      cache.set(key, "");
      return "";
    }
    if (!raw.startsWith("=")) {
      const trimmed = raw.trim();
      const num = Number(trimmed);
      const val = trimmed !== "" && Number.isFinite(num) && !/^0[0-9]/.test(trimmed) ? num : raw;
      cache.set(key, val);
      return val;
    }
    visiting.add(key);
    let result;
    try {
      result = evalFormula(raw.slice(1).trim());
    } catch {
      result = "#ERR!";
    }
    visiting.delete(key);
    cache.set(key, result);
    return result;
  }

  function collectRangeNums(args) {
    const nums = [];
    for (const arg of args) {
      const rm = /^([A-Z]{1,2}[1-9][0-9]{0,2}):([A-Z]{1,2}[1-9][0-9]{0,2})$/i.exec(arg.trim());
      if (rm) {
        for (const ref of expandRange(rm[1], rm[2])) {
          const val = evalCell(ref);
          if (val !== "" && val !== null && val !== undefined) {
            const n = toNum(val);
            if (Number.isFinite(n)) nums.push(n);
          }
        }
      } else {
        const val = evalFormula(arg);
        const n = toNum(val);
        if (Number.isFinite(n)) nums.push(n);
      }
    }
    return nums;
  }

  function evalCondition(condStr) {
    const m = /^(.+?)(>=|<=|<>|!=|=|>|<)(.+)$/.exec(condStr);
    if (!m) return Boolean(evalFormula(condStr));
    const lhs = evalFormula(m[1].trim());
    const op = m[2];
    const rhs = evalFormula(m[3].trim());
    const ln = toNum(lhs);
    const rn = toNum(rhs);
    const bothNum = Number.isFinite(ln) && Number.isFinite(rn) && String(lhs).trim() !== "" && String(rhs).trim() !== "";
    const a = bothNum ? ln : String(lhs);
    const b = bothNum ? rn : String(rhs);
    if (op === ">=") return a >= b;
    if (op === "<=") return a <= b;
    if (op === ">") return a > b;
    if (op === "<") return a < b;
    if (op === "=" ) return a === b;
    if (op === "!=" || op === "<>") return a !== b;
    return false;
  }

  function evalFormula(expr) {
    const s = String(expr || "").trim();
    if (!s) return "";
    // Quoted string literal
    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"') && !s.slice(1, -1).includes('"')) {
      return s.slice(1, -1);
    }
    // Single function call wrapping the entire expression (e.g. IF(...), SUM(...), ROUND(...))
    const fnMatch = /^([A-Z]+)\(([\s\S]*)\)$/i.exec(s);
    if (fnMatch) {
      // Ensure the opening '(' matches the final ')'
      let depth = 0;
      let balancedOuter = true;
      const openIdx = s.indexOf("(");
      for (let i = openIdx; i < s.length; i++) {
        if (s[i] === "(") depth++;
        else if (s[i] === ")") {
          depth--;
          if (depth === 0 && i < s.length - 1) {
            balancedOuter = false;
            break;
          }
        }
      }
      if (balancedOuter) {
        const fn = fnMatch[1].toUpperCase();
        const args = splitTopLevelArgs(fnMatch[2]);
        if (fn === "SUM") return Math.round(collectRangeNums(args).reduce((a, b) => a + b, 0) * 1e9) / 1e9;
        if (fn === "AVERAGE" || fn === "AVG") {
          const ns = collectRangeNums(args);
          return ns.length ? Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 1e9) / 1e9 : 0;
        }
        if (fn === "MIN") {
          const ns = collectRangeNums(args);
          return ns.length ? Math.min(...ns) : 0;
        }
        if (fn === "MAX") {
          const ns = collectRangeNums(args);
          return ns.length ? Math.max(...ns) : 0;
        }
        if (fn === "COUNT") return collectRangeNums(args).length;
        if (fn === "ABS") {
          const n = toNum(evalFormula(args[0] || "0"));
          return Number.isFinite(n) ? Math.abs(n) : "#VALUE!";
        }
        if (fn === "ROUND") {
          const n = toNum(evalFormula(args[0] || "0"));
          const d = Math.max(0, Math.min(8, Math.trunc(toNum(evalFormula(args[1] || "0")) || 0)));
          if (!Number.isFinite(n)) return "#VALUE!";
          const p = Math.pow(10, d);
          return Math.round(n * p) / p;
        }
        if (fn === "IF") {
          const cond = evalCondition(args[0] || "");
          return evalFormula(cond ? (args[1] ?? "") : (args[2] ?? ""));
        }
        if (fn === "CONCAT") {
          return args.map((a) => String(evalFormula(a))).join("");
        }
      }
    }
    // Resolve nested function calls inside arithmetic (e.g. SUM(A1:A3)*2)
    let resolved = s;
    let guard = 0;
    const innerFnRe = /\b(SUM|AVERAGE|AVG|MIN|MAX|COUNT|ABS|ROUND)\(([^()]*)\)/gi;
    while (innerFnRe.test(resolved) && guard++ < 20) {
      resolved = resolved.replace(innerFnRe, (full) => {
        const val = evalFormula(full);
        return typeof val === "number" ? String(val) : "0";
      });
    }
    // Single bare cell ref
    if (/^[A-Z]{1,2}[1-9][0-9]{0,2}$/i.test(resolved)) {
      return evalCell(resolved.toUpperCase());
    }
    // Substitute cell refs inside arithmetic expression
    const subst = resolved.replace(/\b([A-Z]{1,2}[1-9][0-9]{0,2})\b/gi, (m) => {
      const v = evalCell(m.toUpperCase());
      if (v === "#CYCLE!") throw new Error("cycle");
      const n = toNum(v);
      return Number.isFinite(n) ? String(n) : "0";
    });
    const arith = evalArithmeticExpr(subst);
    if (Number.isFinite(arith)) return arith;
    return "#ERR!";
  }

  const evaluated = {};
  for (const key of Object.keys(cells)) {
    const val = evalCell(key);
    evaluated[key] = val === undefined || val === null ? "" : val;
  }
  return evaluated;
}

function markdownToBasicHtml(md) {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inList = false;
  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      continue;
    }
    const fmt = (s) =>
      escapeHtml(s)
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");
    if (t.startsWith("### ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h3>${fmt(t.slice(4))}</h3>`);
    } else if (t.startsWith("## ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h2>${fmt(t.slice(3))}</h2>`);
    } else if (t.startsWith("# ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h1>${fmt(t.slice(2))}</h1>`);
    } else if (t.startsWith("- ") || t.startsWith("* ")) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${fmt(t.slice(2))}</li>`);
    } else {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<p>${fmt(t)}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  return out.join("\n");
}

function renderWordDocHtml(doc, projectSlug) {
  const body = markdownToBasicHtml(doc.content_md || "");
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${escapeHtml(doc.title || "AitherOne Document")}</title>
<style>
  body { font-family: Calibri, "Segoe UI", Arial, sans-serif; color: #111827; line-height: 1.55; margin: 48px; }
  h1 { font-size: 22pt; color: #0F172A; border-bottom: 1px solid #CBD5E1; padding-bottom: 6px; }
  h2 { font-size: 15pt; color: #1E293B; margin-top: 20px; }
  h3 { font-size: 12.5pt; color: #334155; }
  code { font-family: Consolas, monospace; background: #F1F5F9; padding: 1px 4px; }
  .meta { font-size: 9pt; color: #64748B; margin-bottom: 18px; }
</style>
</head>
<body>
<div class="meta">AitherOne Document · Workspace: s/${escapeHtml(projectSlug)} · v${escapeHtml(doc.version || 1)} · Updated ${escapeHtml(doc.updated_at || "")}</div>
${body}
</body>
</html>`;
}

function renderSpreadsheetXml(sheet, evaluated) {
  const rowsCount = Math.max(1, Math.min(100, Number(sheet.rows) || 14));
  const colsCount = Math.max(1, Math.min(26, Number(sheet.cols) || 7));
  const cells = sheet.cells || {};
  let rowsXml = "";
  for (let r = 1; r <= rowsCount; r++) {
    let cellsXml = "";
    for (let c = 0; c < colsCount; c++) {
      const ref = `${colIndexToLetters(c)}${r}`;
      const raw = cells[ref] ?? "";
      const val = evaluated[ref] ?? "";
      const isNum = typeof val === "number" && Number.isFinite(val);
      const dataType = isNum ? "Number" : "String";
      const safeVal = escapeHtml(val);
      cellsXml += `<Cell><Data ss:Type="${dataType}">${safeVal}</Data></Cell>`;
    }
    rowsXml += `<Row>${cellsXml}</Row>\n`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escapeHtml(String(sheet.title || "Sheet1").slice(0, 28))}">
  <Table>
${rowsXml}  </Table>
 </Worksheet>
</Workbook>`;
}

function renderSlidesHtmlExport(deck) {
  const slides = Array.isArray(deck.slides) ? deck.slides : [];
  const palette = {
    obsidian: { bg: "#07080B", card: "#0C0E13", accent: "#5FA8FF", text: "#E6EAF2" },
    cobalt: { bg: "#060B16", card: "#0D1629", accent: "#60A5FA", text: "#E6EAF2" },
    emerald: { bg: "#06100D", card: "#0C1C17", accent: "#38D39F", text: "#E6F4EF" },
    amber: { bg: "#100C06", card: "#1A140B", accent: "#F0B44C", text: "#F5EFE6" }
  }[deck.theme || "obsidian"] || { bg: "#07080B", card: "#0C0E13", accent: "#5FA8FF", text: "#E6EAF2" };

  const slidesHtml = slides
    .map(
      (s, i) => `<section class="slide" data-idx="${i}">
  <div class="slide-kicker">AitherOne Slides · ${escapeHtml(deck.title)} · ${i + 1} / ${slides.length}</div>
  <h1>${escapeHtml(s.title || `Slide ${i + 1}`)}</h1>
  ${s.subtitle ? `<p class="sub">${escapeHtml(s.subtitle)}</p>` : ""}
  ${
    Array.isArray(s.bullets) && s.bullets.length
      ? `<ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`
      : ""
  }
  ${s.notes ? `<div class="notes">Speaker Notes: ${escapeHtml(s.notes)}</div>` : ""}
</section>`
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(deck.title || "AitherOne Presentation")}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: ${palette.bg}; color: ${palette.text}; font-family: Inter, system-ui, sans-serif; }
  .slide { min-height: 100vh; padding: 64px 80px; display: flex; flex-direction: column; justify-content: center; border-bottom: 1px solid #202532; background: ${palette.card}; }
  .slide-kicker { font-family: ui-monospace, monospace; font-size: 12px; color: ${palette.accent}; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 18px; }
  h1 { font-size: 46px; line-height: 1.15; margin: 0 0 14px; }
  .sub { font-size: 22px; color: #939DB3; margin: 0 0 28px; }
  ul { font-size: 22px; line-height: 1.6; max-width: 960px; }
  li { margin-bottom: 12px; }
  .notes { margin-top: auto; padding-top: 24px; font-size: 13px; color: #939DB3; border-top: 1px solid #202532; }
  @media print { .slide { page-break-after: always; min-height: 0; height: 100vh; } .notes { display: none; } }
</style>
</head>
<body>
${slidesHtml}
<script>
let cur = 0; const slides = [...document.querySelectorAll('.slide')];
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === ' ') cur = Math.min(slides.length - 1, cur + 1);
  else if (e.key === 'ArrowLeft') cur = Math.max(0, cur - 1);
  else return;
  slides[cur] && slides[cur].scrollIntoView({ behavior: 'smooth' });
});
</script>
</body>
</html>`;
}

export async function ensureAitherOneTables(env) {
  if (!env || !env.DB) return;
  await ensureDocsTables(env);
  if (!oneTablesReady.has(env.DB)) {
    const stmts = [
      `CREATE TABLE IF NOT EXISTS aitherone_notebooks (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '📓',
        color TEXT NOT NULL DEFAULT '#5FA8FF',
        owner_id TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_nb_proj ON aitherone_notebooks(project_slug, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_databases (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '📊',
        columns_json TEXT NOT NULL DEFAULT '[]',
        owner_id TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_db_proj ON aitherone_databases(project_slug, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_db_rows (
        id TEXT PRIMARY KEY,
        database_id TEXT NOT NULL,
        project_slug TEXT NOT NULL,
        cells_json TEXT NOT NULL DEFAULT '{}',
        created_by TEXT NOT NULL DEFAULT 'system',
        updated_by TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_rows_db ON aitherone_db_rows(database_id, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_doc_comments (
        id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL,
        project_slug TEXT NOT NULL,
        author_login TEXT NOT NULL,
        body TEXT NOT NULL,
        anchor_text TEXT NOT NULL DEFAULT '',
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_comments_doc ON aitherone_doc_comments(doc_id, created_at ASC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_doc_proposals (
        id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL,
        project_slug TEXT NOT NULL,
        proposer TEXT NOT NULL,
        summary TEXT NOT NULL,
        proposed_md TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        reviewer TEXT,
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_proposals_proj ON aitherone_doc_proposals(project_slug, status, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_sheets (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '▦',
        rows_count INTEGER NOT NULL DEFAULT 16,
        cols_count INTEGER NOT NULL DEFAULT 8,
        cells_json TEXT NOT NULL DEFAULT '{}',
        owner_id TEXT NOT NULL DEFAULT 'system',
        updated_by TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_sheets_proj ON aitherone_sheets(project_slug, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS aitherone_slides (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        theme TEXT NOT NULL DEFAULT 'obsidian',
        slides_json TEXT NOT NULL DEFAULT '[]',
        owner_id TEXT NOT NULL DEFAULT 'system',
        updated_by TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_slides_proj ON aitherone_slides(project_slug, updated_at DESC)`
    ];
    for (const sql of stmts) {
      await env.DB.prepare(sql).run();
    }
    oneTablesReady.add(env.DB);
  }

  if (!oneSeededReady.has(env.DB)) {
    const ts = nowIso();
    for (const nb of STARTER_NOTEBOOKS) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO aitherone_notebooks (id, project_slug, title, description, icon, color, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'aither', ?, ?)`
      )
        .bind(nb.id, nb.project_slug, nb.title, nb.description, nb.icon, nb.color, ts, ts)
        .run();
    }
    for (const db of STARTER_DATABASES) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO aitherone_databases (id, project_slug, name, description, icon, columns_json, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'aither', ?, ?)`
      )
        .bind(db.id, db.project_slug, db.name, db.description, db.icon, JSON.stringify(db.columns), ts, ts)
        .run();
      for (const row of db.rows) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO aitherone_db_rows (id, database_id, project_slug, cells_json, created_by, updated_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'aither', 'aither', ?, ?)`
        )
          .bind(row.id, db.id, db.project_slug, JSON.stringify(row.cells), ts, ts)
          .run();
      }
    }
    for (const sh of STARTER_SHEETS) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO aitherone_sheets (id, project_slug, title, description, icon, rows_count, cols_count, cells_json, owner_id, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aither', 'aither', ?, ?)`
      )
        .bind(sh.id, sh.project_slug, sh.title, sh.description, sh.icon, sh.rows, sh.cols, JSON.stringify(sh.cells), ts, ts)
        .run();
    }
    for (const dk of STARTER_SLIDES) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO aitherone_slides (id, project_slug, title, description, theme, slides_json, owner_id, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'aither', 'aither', ?, ?)`
      )
        .bind(dk.id, dk.project_slug, dk.title, dk.description, dk.theme, JSON.stringify(dk.slides), ts, ts)
        .run();
    }

    // Seed welcome doc in s/openaw
    const openawProj = await env.DB.prepare(`SELECT id FROM projects WHERE slug = 'openaw' LIMIT 1`).first().catch(() => null);
    const openawProjId = (openawProj && openawProj.id) || "openaw";
    const welcomeDocId = "doc_one_welcome";
    const welcomeMd =
      "# Welcome to AitherOne on openAW\n\n" +
      "AitherOne is the **free sovereign Microsoft Office replacement** built by Aitherium — combining **Docs (Word)**, **Sheets (Excel with live formulas)**, **Slides (PowerPoint + Presenter Mode)**, **Notebooks (OneNote)**, **Databases**, and **Agent Tracked-Change Proposals**.\n\n" +
      "## Suite Map (AitherOne vs. ArtCraft)\n" +
      "- **AitherOne (Office Suite):** Docs, Sheets, Slides, Notebooks, Databases, Dual-Blog Studio (`/blogs`), Mail & Calendar\n" +
      "- **ArtCraft (Creative Studio):** Photoshop-class image editing, mask painting, diffusion, 3D & video\n" +
      "- **GrantDesk (Vesta):** `/grants` — Grants.gov NOFO radar, ProPublica 990 verification, compliance gate\n" +
      "- **Global Law:** `/grants#law` — point-in-time statutes across ~200 jurisdictions\n" +
      "- **AitherOS Veil AitherOne:** `https://app.aitherium.com/workspace/one` (Strata-backed sovereign edition)\n";
    await env.DB.prepare(
      `INSERT OR IGNORE INTO workspace_docs
       (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, NULL, 'aitherone-welcome', 'AitherOne Office Suite Guide', '📓', ?, 1, 'https://app.aitherium.com/workspace/one', 0, 1, 'aither', 'aither', ?, ?)`
    )
      .bind(welcomeDocId, openawProjId, welcomeMd, ts, ts)
      .run();
    await env.DB.prepare(
      `INSERT OR IGNORE INTO aitherone_doc_proposals
       (id, doc_id, project_slug, proposer, summary, proposed_md, status, created_at)
       VALUES ('prop_one_welcome_vesta', ?, 'openaw', 'vesta', 'Add 2 CFR 200.414 de minimis indirect cost note & Global Law verification reminder', ?, 'pending', ?)`
    )
      .bind(
        welcomeDocId,
        welcomeMd +
          "\n## Agent Compliance Reminder (Vesta)\n" +
          "Always verify `26 U.S.C. § 501(c)(3)` and `2 CFR Part 200` citations via `/grants#law` before filing any nonprofit proposal.\n",
        ts
      )
      .run();

    // Seed Aitherium Content OS doc + Vera proposal in s/aitherium
    const aithProj = await env.DB.prepare(`SELECT id FROM projects WHERE slug = 'aitherium' LIMIT 1`).first().catch(() => null);
    const aithProjId = (aithProj && aithProj.id) || "aitherium";
    const aithDocId = "doc_aitherium_content_playbook";
    const aithDocMd =
      "# Aitherium Content & Dual-Blog Playbook\n\n" +
      "This workspace coordinates **Lyra**, **Vera**, and **Hera** across AitherOne, `www.openaw.org/blogs`, `blog.aitherium.com`, and `aitherium.substack.com`.\n\n" +
      "## Editorial Split\n" +
      "- **Engineering Track** (`/blog/engineering/rss.xml`): Kernels, quantization, awzeal benchmarks, security, and systems architecture.\n" +
      "- **Journal Track** (`/blog/journal/rss.xml` → Substack): Founder essays, product launches, partner programs, and community dispatches.\n\n" +
      "## Spirit Ownership\n" +
      "- **Lyra**: Research dossiers, source spreadsheets (`one_update_sheet_cells`), and citation notebooks.\n" +
      "- **Vera**: Weekly editorial slate, doc drafting, IP/OPSEC clearance, and Blog Studio promotion (`one_promote_doc_to_blog`).\n" +
      "- **Hera**: Substack Journal sync, LinkedIn/X staggered threads, and Relay `#announcements`.\n";
    await env.DB.prepare(
      `INSERT OR IGNORE INTO workspace_docs
       (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, NULL, 'aitherium-content-playbook', 'Aitherium Content & Dual-Blog Playbook', '✦', ?, 1, 'https://www.openaw.org/blogs', 0, 1, 'vera', 'vera', ?, ?)`
    )
      .bind(aithDocId, aithProjId, aithDocMd, ts, ts)
      .run();
    await env.DB.prepare(
      `INSERT OR IGNORE INTO aitherone_doc_proposals
       (id, doc_id, project_slug, proposer, summary, proposed_md, status, created_at)
       VALUES ('prop_aitherium_vera_playbook', ?, 'aitherium', 'vera', 'Add pre-publish IP/OPSEC checklist & local awnix0 AitherOne sync notes', ?, 'pending', ?)`
    )
      .bind(
        aithDocId,
        aithDocMd +
          "\n## Pre-Publish Gate (Vera + Hera)\n" +
          "- Confirm `track` is explicitly set (`engineering` or `journal`) before scheduling.\n" +
          "- Run `patentforge_ip_gate_check` on all hardware/inference claims.\n" +
          "- Draft locally in AitherOne on `awnix0` (`http://127.0.0.1:8224`) and push directly to `s/aitherium`.\n",
        ts
      )
      .run();

    oneSeededReady.add(env.DB);
  }
}

async function resolveProjectAccess(env, rawSlug, user, { requireWrite = false, isSiteAdmin } = {}) {
  const slug = slugify(rawSlug || "openaw");
  let project = null;
  try {
    project = await env.DB.prepare(`SELECT id, slug, name, visibility FROM projects WHERE slug = ? LIMIT 1`)
      .bind(slug)
      .first();
  } catch {
    project = null;
  }

  if (project && project.visibility === "private") {
    if (!user) return { ok: false, status: 404, code: "not_found", message: "Workspace not found" };
    const admin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
    if (!admin) {
      const mem = await env.DB.prepare(
        `SELECT role FROM memberships WHERE project_id = ? AND user_id = ? LIMIT 1`
      )
        .bind(project.id, user.id)
        .first()
        .catch(() => null);
      if (!mem) return { ok: false, status: 404, code: "not_found", message: "Workspace not found" };
      if (requireWrite && !["owner", "lead", "contributor", "member"].includes(mem.role)) {
        return { ok: false, status: 403, code: "forbidden", message: "Write access required in this workspace." };
      }
    }
  } else if (requireWrite) {
    if (!user) return { ok: false, status: 401, code: "unauthorized", message: "Sign in or send a Bearer PAT with write scope." };
    if (user.scopes && !user.scopes.includes("write")) {
      return { ok: false, status: 403, code: "forbidden", message: "Token requires write scope." };
    }
  }

  return {
    ok: true,
    slug,
    projectId: (project && project.id) || slug,
    projectName: (project && project.name) || slug,
    visibility: (project && project.visibility) || "public"
  };
}

export async function searchAitherOneKnowledge(env, q, limit = 8) {
  if (!env || !env.DB) return [];
  await ensureAitherOneTables(env);
  const query = String(q || "").trim();
  const like = `%${query}%`;
  const cap = Math.max(1, Math.min(20, Number(limit) || 8));
  const out = [];
  try {
    const nbs = await env.DB.prepare(
      `SELECT id, project_slug, title, description, icon, updated_at
       FROM aitherone_notebooks
       WHERE project_slug IN ('openaw', 'aitherium') AND (? = '' OR title LIKE ? OR description LIKE ?)
       ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(query, like, like, cap)
      .all();
    for (const r of (nbs && nbs.results) || []) {
      out.push({
        title: `${r.icon || "📓"} ${r.title}`,
        url: `https://www.openaw.org/one?project=${encodeURIComponent(r.project_slug)}#notebooks`,
        snippet: r.description || "AitherOne collaborative notebook on openAW.",
        category: "aitherone_notebook",
        source: "openaw-aitherone"
      });
    }
    const sheets = await env.DB.prepare(
      `SELECT id, project_slug, title, description, icon, updated_at
       FROM aitherone_sheets
       WHERE project_slug IN ('openaw', 'aitherium') AND (? = '' OR title LIKE ? OR description LIKE ?)
       ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(query, like, like, cap)
      .all();
    for (const r of (sheets && sheets.results) || []) {
      out.push({
        title: `${r.icon || "▦"} ${r.title}`,
        url: `https://www.openaw.org/one?project=${encodeURIComponent(r.project_slug)}#sheets`,
        snippet: r.description || "AitherOne spreadsheet workbook on openAW.",
        category: "aitherone_sheet",
        source: "openaw-aitherone"
      });
    }
    const decks = await env.DB.prepare(
      `SELECT id, project_slug, title, description, updated_at
       FROM aitherone_slides
       WHERE project_slug IN ('openaw', 'aitherium') AND (? = '' OR title LIKE ? OR description LIKE ?)
       ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(query, like, like, cap)
      .all();
    for (const r of (decks && decks.results) || []) {
      out.push({
        title: `▤ ${r.title}`,
        url: `https://www.openaw.org/one?project=${encodeURIComponent(r.project_slug)}#slides`,
        snippet: r.description || "AitherOne presentation deck on openAW.",
        category: "aitherone_slides",
        source: "openaw-aitherone"
      });
    }
    const dbs = await env.DB.prepare(
      `SELECT id, project_slug, name, description, icon, updated_at
       FROM aitherone_databases
       WHERE project_slug IN ('openaw', 'aitherium') AND (? = '' OR name LIKE ? OR description LIKE ?)
       ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(query, like, like, cap)
      .all();
    for (const r of (dbs && dbs.results) || []) {
      out.push({
        title: `${r.icon || "📊"} ${r.name}`,
        url: `https://www.openaw.org/one?project=${encodeURIComponent(r.project_slug)}#databases`,
        snippet: r.description || "AitherOne structured database on openAW.",
        category: "aitherone_database",
        source: "openaw-aitherone"
      });
    }
  } catch {
    return out;
  }
  return out.slice(0, cap);
}

function normalizeSlidesArray(rawSlides) {
  const arr = Array.isArray(rawSlides) ? rawSlides : [];
  const validLayouts = new Set(["title", "bullets", "two-col", "metric", "quote"]);
  return arr.slice(0, 60).map((s, idx) => ({
    id: String((s && s.id) || `s${idx + 1}`).slice(0, 40),
    layout: validLayouts.has(s && s.layout) ? s.layout : idx === 0 ? "title" : "bullets",
    title: String((s && s.title) || `Slide ${idx + 1}`).slice(0, 180),
    subtitle: String((s && s.subtitle) || "").slice(0, 320),
    bullets: Array.isArray(s && s.bullets)
      ? s.bullets.slice(0, 12).map((b) => String(b ?? "").slice(0, 320)).filter(Boolean)
      : [],
    notes: String((s && s.notes) || "").slice(0, 2000)
  }));
}

function sanitizeSheetCells(rawCells) {
  const clean = {};
  if (!rawCells || typeof rawCells !== "object") return clean;
  let count = 0;
  for (const [k, v] of Object.entries(rawCells)) {
    if (count >= 1500) break;
    const key = String(k || "").toUpperCase().trim();
    if (!/^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(key)) continue;
    const val = String(v ?? "").slice(0, 500);
    if (val !== "") {
      clean[key] = val;
      count++;
    }
  }
  return clean;
}

export async function handleAitherOneRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, readJson, sessionUser, tokenUser, isSiteAdmin } = deps;
  const p = url.pathname;
  const m = req.method;

  await ensureAitherOneTables(env);

  async function resolveUser() {
    const bearer = await tokenUser(req, env);
    if (bearer) return bearer;
    return await sessionUser(req, env);
  }

  // GET /api/one/status
  if (p === "/api/one/status" && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);

    const [nbRow, dbRow, rowCnt, docRow, propRow, sheetRow, slideRow] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_notebooks WHERE project_slug = ?`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_databases WHERE project_slug = ?`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_db_rows WHERE project_slug = ?`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM workspace_docs WHERE project_id = ?`).bind(acc.projectId).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_doc_proposals WHERE project_slug = ? AND status = 'pending'`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_sheets WHERE project_slug = ?`).bind(acc.slug).first(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM aitherone_slides WHERE project_slug = ?`).bind(acc.slug).first()
    ]);

    let blogCounts = { total: 0, engineering: 0, journal: 0 };
    try {
      await ensureBlogsTables(env);
      const bRow = await env.DB.prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN track = 'engineering' THEN 1 ELSE 0 END) AS eng,
                SUM(CASE WHEN track = 'journal' THEN 1 ELSE 0 END) AS jrn
         FROM blog_posts`
      ).first();
      if (bRow) {
        blogCounts = {
          total: Number(bRow.total || 0),
          engineering: Number(bRow.eng || 0),
          journal: Number(bRow.jrn || 0)
        };
      }
    } catch {
      // Blogs table optional in minimal test harnesses
    }

    return json({
      ok: true,
      service: "AitherOne",
      positioning: "Sovereign Microsoft Office Replacement (Docs · Sheets · Slides · Notebooks · Tables · Blog CMS) — separate from ArtCraft (Creative Studio)",
      pricing: {
        tier: "free_for_openaw_members",
        provider: "Aitherium",
        label: "Free for openAW members through Aitherium"
      },
      project: acc.slug,
      project_name: acc.projectName,
      visibility: acc.visibility,
      counts: {
        notebooks: Number((nbRow && nbRow.c) || 0),
        databases: Number((dbRow && dbRow.c) || 0),
        database_rows: Number((rowCnt && rowCnt.c) || 0),
        docs: Number((docRow && docRow.c) || 0),
        sheets: Number((sheetRow && sheetRow.c) || 0),
        slides: Number((slideRow && slideRow.c) || 0),
        pending_proposals: Number((propRow && propRow.c) || 0),
        blogs: blogCounts
      },
      suite: AITHERONE_OFFICE_SUITE,
      agents: ["lyra", "vera", "hera", "vesta"],
      surfaces: {
        openaw_one: "/one",
        aitherium_org_one: "/one?project=aitherium",
        blogs_studio: "/blogs",
        veil_one: "https://app.aitherium.com/workspace/one",
        local_awnix_one: "http://127.0.0.1:8224",
        grantdesk: "/grants",
        global_law: "/grants#law",
        auto_ontology: "/grants#ontology",
        taxdesk: "/#app=taxdesk"
      },
      mcp_tools: AITHERONE_MCP_TOOLS.map((t) => t.name)
    });
  }

  // GET / POST /api/one/notebooks
  if (p === "/api/one/notebooks") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, project_slug, title, description, icon, color, owner_id, created_at, updated_at
         FROM aitherone_notebooks WHERE project_slug = ? ORDER BY updated_at DESC LIMIT 100`
      )
        .bind(acc.slug)
        .all();
      return json({ ok: true, project: acc.slug, notebooks: (rows && rows.results) || [] });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        requireWrite: true,
        isSiteAdmin
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const title = String((body && body.title) || "").trim().slice(0, 140);
      if (!title) return errorResponse(400, "bad_request", "Notebook title is required.");
      const description = String((body && body.description) || "").trim().slice(0, 400);
      const icon = Array.from(String((body && body.icon) || "📓").trim()).slice(0, 2).join("") || "📓";
      const color = /^#[0-9a-fA-F]{6}$/.test(String((body && body.color) || "")) ? String(body.color) : "#5FA8FF";
      const id = makeId("nb");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO aitherone_notebooks (id, project_slug, title, description, icon, color, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, acc.slug, title, description, icon, color, String(user.login || user.id), ts, ts)
        .run();
      return json({ ok: true, notebook: { id, project_slug: acc.slug, title, description, icon, color, owner_id: String(user.login || user.id), created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET / POST /api/one/docs (unified directly with workspace_docs!)
  if (p === "/api/one/docs") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const q = String(url.searchParams.get("q") || "").trim();
      const like = `%${q}%`;
      const rows = await env.DB.prepare(
        `SELECT id, project_id, slug, title, icon, content_md, pinned, source_url, version, created_by, updated_by, created_at, updated_at
         FROM workspace_docs
         WHERE project_id = ? AND (? = '' OR title LIKE ? OR content_md LIKE ?)
         ORDER BY pinned DESC, updated_at DESC LIMIT 100`
      )
        .bind(acc.projectId, q, like, like)
        .all();
      const docs = ((rows && rows.results) || []).map((d) => ({
        ...d,
        project_slug: acc.slug,
        excerpt: String(d.content_md || "").replace(/[#>*_`[\]()!-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180)
      }));
      return json({ ok: true, project: acc.slug, docs });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        requireWrite: true,
        isSiteAdmin
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const title = String((body && body.title) || "").trim().slice(0, 160);
      if (!title) return errorResponse(400, "bad_request", "Document title is required.");
      const contentMd = String((body && body.content_md) || "").slice(0, 200000);
      const icon = Array.from(String((body && body.icon) || "📄").trim()).slice(0, 2).join("") || "📄";
      const baseSlug = slugify((body && body.slug) || title);
      const id = makeId("doc");
      const slug = `${baseSlug}-${id.slice(-4)}`;
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO workspace_docs
         (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, 0, NULL, 0, 1, ?, ?, ?, ?)`
      )
        .bind(id, acc.projectId, slug, title, icon, contentMd, actor, actor, ts, ts)
        .run();
      await env.DB.prepare(
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, 'Created in AitherOne', ?)`
      )
        .bind(makeId("rev"), id, acc.projectId, title, contentMd, actor, ts)
        .run();
      return json({ ok: true, doc: { id, project_slug: acc.slug, slug, title, icon, content_md: contentMd, version: 1, created_by: actor, updated_by: actor, created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // /api/one/docs/:id/export/markdown
  const expMatch = /^\/api\/one\/docs\/([^/]+)\/export\/markdown$/.exec(p);
  if (expMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const docId = decodeURIComponent(expMatch[1]);
    const doc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const acc = await resolveProjectAccess(env, (projRow && projRow.slug) || doc.project_id, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const mdOut = `---\ntitle: "${String(doc.title || "").replace(/"/g, '\\"')}"\nproject: "${acc.slug}"\nversion: ${doc.version || 1}\nupdated_at: "${doc.updated_at || ""}"\n---\n\n${doc.content_md || ""}\n`;
    return new Response(mdOut, {
      status: 200,
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${slugify(doc.slug || doc.title)}.md"`
      }
    });
  }

  // /api/one/docs/:id/export/doc (Word-compatible .doc export)
  const expDocMatch = /^\/api\/one\/docs\/([^/]+)\/export\/doc$/.exec(p);
  if (expDocMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const docId = decodeURIComponent(expDocMatch[1]);
    const doc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const acc = await resolveProjectAccess(env, (projRow && projRow.slug) || doc.project_id, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const htmlDoc = renderWordDocHtml(doc, acc.slug);
    return new Response(htmlDoc, {
      status: 200,
      headers: {
        "content-type": "application/msword; charset=utf-8",
        "content-disposition": `attachment; filename="${slugify(doc.slug || doc.title)}.doc"`
      }
    });
  }

  // POST /api/one/docs/:id/to-blog — Promote an AitherOne Doc directly to Dual-Blog Studio (/blogs)
  const toBlogMatch = /^\/api\/one\/docs\/([^/]+)\/to-blog$/.exec(p);
  if (toBlogMatch && m === "POST") {
    const user = await resolveUser();
    const docId = decodeURIComponent(toBlogMatch[1]);
    const doc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const acc = await resolveProjectAccess(env, (projRow && projRow.slug) || doc.project_id, user, { requireWrite: true, isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const body = await readJson(req);
    const tags = Array.isArray(body && body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
      : [acc.slug, "aitherone"];
    const track = resolveBlogTrack({
      track: body && body.track,
      tags,
      title: (body && body.title) || doc.title
    });
    const substackSync = track === "journal" ? "auto" : "skip";
    const targetSiteSlug = normalizeSiteSlug((body && body.site) || (acc.slug === "openaw" ? "aitherium" : acc.slug));
    const blogSlug = slugify((body && body.slug) || doc.slug || doc.title);
    const dbKey = targetSiteSlug === "aitherium" ? blogSlug : `${targetSiteSlug}--${blogSlug}`;
    const blogTitle = String((body && body.title) || doc.title || "Untitled Draft").trim().slice(0, 180);
    const excerpt = String(
      (body && body.excerpt) ||
        String(doc.content_md || "").replace(/[#>*_`[\]()!-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 220)
    );
    const author = String((body && body.author) || user.login || "vera").slice(0, 80);
    const status = (body && body.status) === "scheduled" ? "scheduled" : "draft";
    const publishedAt = body && body.scheduled_for ? String(body.scheduled_for).slice(0, 40) : "";
    const ts = nowIso();
    await ensureBlogsTables(env);
    const actor = String(user.login || user.id);
    // Auto-create publication for caller's Space if it doesn't exist yet
    let siteRow = await getBlogSite(env, targetSiteSlug);
    if (!siteRow) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO blog_sites
         (slug, owner_id, owner_login, project_slug, name, description, hosting_mode, website_url, import_rss_url,
          substack_url, substack_track, eng_label, journal_label, publish_webhook_url, github_repo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', 'openaw_hosted', '', '', '', 'journal', 'Engineering', 'Journal', '', '', ?, ?)`
      ).bind(targetSiteSlug, String(user.id || actor), actor, acc.slug, acc.projectName || targetSiteSlug, ts, ts).run();
      siteRow = await getBlogSite(env, targetSiteSlug);
    }
    const existing = await env.DB.prepare(`SELECT slug FROM blog_posts WHERE slug = ? LIMIT 1`).bind(dbKey).first();
    const canonical = targetSiteSlug === "aitherium"
      ? `https://blog.aitherium.com/blog/${blogSlug}`
      : (siteRow && siteRow.website_url && siteRow.hosting_mode !== "openaw_hosted"
          ? `${siteRow.website_url.replace(/\/+$/, "")}/blog/${blogSlug}`
          : `https://www.openaw.org/b/${encodeURIComponent(targetSiteSlug)}/${encodeURIComponent(blogSlug)}`);
    if (existing) {
      await env.DB.prepare(
        `UPDATE blog_posts
         SET site_slug = ?, post_slug = ?, title = ?, excerpt = ?, content_md = ?, track = ?, track_pinned = 1, status = ?,
             published_at = ?, tags_json = ?, author = ?, canonical_url = ?, substack_sync = ?, updated_by = ?, updated_at = ?
         WHERE slug = ?`
      )
        .bind(targetSiteSlug, blogSlug, blogTitle, excerpt, doc.content_md || "", track, status, publishedAt, JSON.stringify(tags), author, canonical, substackSync, actor, ts, dbKey)
        .run();
    } else {
      await env.DB.prepare(
        `INSERT INTO blog_posts
         (slug, site_slug, post_slug, title, excerpt, content_md, track, track_pinned, status, published_at, tags_json, author, canonical_url, substack_sync, substack_url, source, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, '', 'aitherone', ?, ?, ?, ?)`
      )
        .bind(
          dbKey,
          targetSiteSlug,
          blogSlug,
          blogTitle,
          excerpt,
          doc.content_md || "",
          track,
          status,
          publishedAt,
          JSON.stringify(tags),
          author,
          canonical,
          substackSync,
          actor,
          actor,
          ts,
          ts
        )
        .run();
    }
    return json(
      {
        ok: true,
        promoted: true,
        doc_id: doc.id,
        blog: {
          site_slug: targetSiteSlug,
          slug: blogSlug,
          title: blogTitle,
          track,
          track_label: BLOG_TRACK_INFO[track].label,
          status,
          published_at: publishedAt,
          substack_sync: substackSync,
          substack_status: substackSync,
          studio_url: `/blogs?site=${encodeURIComponent(targetSiteSlug)}#${track}`,
          hosted_url: `/b/${encodeURIComponent(targetSiteSlug)}/${encodeURIComponent(blogSlug)}`,
          updated_at: ts
        }
      },
      existing ? 200 : 201
    );
  }

  // /api/one/docs/:id/comments
  const cmtMatch = /^\/api\/one\/docs\/([^/]+)\/comments$/.exec(p);
  if (cmtMatch) {
    const user = await resolveUser();
    const docId = decodeURIComponent(cmtMatch[1]);
    const doc = await env.DB.prepare(`SELECT id, project_id FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const slug = (projRow && projRow.slug) || doc.project_id;
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, slug, user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, doc_id, project_slug, author_login, body, anchor_text, resolved, created_at
         FROM aitherone_doc_comments WHERE doc_id = ? ORDER BY created_at ASC LIMIT 100`
      )
        .bind(doc.id)
        .all();
      return json({ ok: true, doc_id: doc.id, comments: (rows && rows.results) || [] });
    }
    if (m === "POST") {
      const acc = await resolveProjectAccess(env, slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const text = String((body && body.body) || "").trim().slice(0, 4000);
      if (!text) return errorResponse(400, "bad_request", "Comment body is required.");
      const anchor = String((body && body.anchor_text) || "").trim().slice(0, 240);
      const id = makeId("cmt");
      const ts = nowIso();
      const author = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_doc_comments (id, doc_id, project_slug, author_login, body, anchor_text, resolved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      )
        .bind(id, doc.id, acc.slug, author, text, anchor, ts)
        .run();
      return json({ ok: true, comment: { id, doc_id: doc.id, project_slug: acc.slug, author_login: author, body: text, anchor_text: anchor, resolved: 0, created_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // /api/one/proposals (project-wide list)
  if (p === "/api/one/proposals" && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const status = String(url.searchParams.get("status") || "").trim();
    const proposer = String(url.searchParams.get("proposer") || "").trim().toLowerCase();
    const rows = await env.DB.prepare(
      `SELECT p.id, p.doc_id, p.project_slug, p.proposer, p.summary, p.proposed_md, p.status, p.reviewer, p.created_at, p.reviewed_at,
              d.title AS doc_title, d.version AS doc_version
       FROM aitherone_doc_proposals p
       LEFT JOIN workspace_docs d ON d.id = p.doc_id
       WHERE p.project_slug = ? AND (? = '' OR p.status = ?) AND (? = '' OR LOWER(p.proposer) = ?)
       ORDER BY p.created_at DESC LIMIT 100`
    )
      .bind(acc.slug, status, status, proposer, proposer)
      .all();
    return json({ ok: true, project: acc.slug, proposals: (rows && rows.results) || [] });
  }

  // /api/one/docs/:id/proposals
  const propListMatch = /^\/api\/one\/docs\/([^/]+)\/proposals$/.exec(p);
  if (propListMatch) {
    const user = await resolveUser();
    const docId = decodeURIComponent(propListMatch[1]);
    const doc = await env.DB.prepare(`SELECT id, project_id, title FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const slug = (projRow && projRow.slug) || doc.project_id;
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, slug, user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, doc_id, project_slug, proposer, summary, proposed_md, status, reviewer, created_at, reviewed_at
         FROM aitherone_doc_proposals WHERE doc_id = ? ORDER BY created_at DESC LIMIT 50`
      )
        .bind(doc.id)
        .all();
      return json({ ok: true, doc_id: doc.id, doc_title: doc.title, proposals: (rows && rows.results) || [] });
    }
    if (m === "POST") {
      const acc = await resolveProjectAccess(env, slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const summary = String((body && body.summary) || "").trim().slice(0, 300);
      const proposedMd = String((body && body.proposed_md) || "").slice(0, 200000);
      if (!summary || !proposedMd) return errorResponse(400, "bad_request", "Both summary and proposed_md are required.");
      const proposer = String((body && body.proposer) || user.login || user.id).slice(0, 80);
      const id = makeId("prop");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO aitherone_doc_proposals (id, doc_id, project_slug, proposer, summary, proposed_md, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
        .bind(id, doc.id, acc.slug, proposer, summary, proposedMd, ts)
        .run();
      return json({ ok: true, proposal: { id, doc_id: doc.id, project_slug: acc.slug, proposer, summary, proposed_md: proposedMd, status: "pending", created_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // /api/one/docs/:id/proposals/:pid/(accept|reject)
  const propActMatch = /^\/api\/one\/docs\/([^/]+)\/proposals\/([^/]+)\/(accept|reject)$/.exec(p);
  if (propActMatch && m === "POST") {
    const user = await resolveUser();
    const docId = decodeURIComponent(propActMatch[1]);
    const propId = decodeURIComponent(propActMatch[2]);
    const action = propActMatch[3];
    const doc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const acc = await resolveProjectAccess(env, (projRow && projRow.slug) || doc.project_id, user, { requireWrite: true, isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const prop = await env.DB.prepare(`SELECT * FROM aitherone_doc_proposals WHERE id = ? AND doc_id = ? LIMIT 1`).bind(propId, doc.id).first();
    if (!prop) return errorResponse(404, "not_found", "Proposal not found");
    const ts = nowIso();
    const reviewer = String(user.login || user.id);
    if (action === "accept") {
      const nextVersion = Number(doc.version || 1) + 1;
      await env.DB.prepare(
        `UPDATE workspace_docs SET content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?`
      )
        .bind(prop.proposed_md, nextVersion, reviewer, ts, doc.id)
        .run();
      await env.DB.prepare(
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(makeId("rev"), doc.id, doc.project_id, nextVersion, doc.title, prop.proposed_md, reviewer, `Accepted proposal (${prop.proposer}): ${prop.summary}`, ts)
        .run();
      await env.DB.prepare(
        `UPDATE aitherone_doc_proposals SET status = 'accepted', reviewer = ?, reviewed_at = ? WHERE id = ?`
      )
        .bind(reviewer, ts, prop.id)
        .run();
      return json({ ok: true, status: "accepted", doc_id: doc.id, new_version: nextVersion, reviewer, reviewed_at: ts });
    }
    await env.DB.prepare(
      `UPDATE aitherone_doc_proposals SET status = 'rejected', reviewer = ?, reviewed_at = ? WHERE id = ?`
    )
      .bind(reviewer, ts, prop.id)
      .run();
    return json({ ok: true, status: "rejected", doc_id: doc.id, reviewer, reviewed_at: ts });
  }

  // GET / PUT /api/one/docs/:id
  const docMatch = /^\/api\/one\/docs\/([^/]+)$/.exec(p);
  if (docMatch) {
    const user = await resolveUser();
    const docId = decodeURIComponent(docMatch[1]);
    const doc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const slug = (projRow && projRow.slug) || doc.project_id;
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, slug, user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const [revs, cmts, props] = await Promise.all([
        env.DB.prepare(`SELECT id, version, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? ORDER BY version DESC LIMIT 20`).bind(doc.id).all(),
        env.DB.prepare(`SELECT id, author_login, body, anchor_text, resolved, created_at FROM aitherone_doc_comments WHERE doc_id = ? ORDER BY created_at ASC LIMIT 50`).bind(doc.id).all(),
        env.DB.prepare(`SELECT id, proposer, summary, proposed_md, status, reviewer, created_at, reviewed_at FROM aitherone_doc_proposals WHERE doc_id = ? ORDER BY created_at DESC LIMIT 20`).bind(doc.id).all()
      ]);
      return json({
        ok: true,
        doc: { ...doc, project_slug: acc.slug },
        revisions: (revs && revs.results) || [],
        comments: (cmts && cmts.results) || [],
        proposals: (props && props.results) || []
      });
    }
    if (m === "PUT") {
      const acc = await resolveProjectAccess(env, slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const title = String((body && body.title) !== undefined ? body.title : doc.title).trim().slice(0, 160) || doc.title;
      const contentMd = String((body && body.content_md) !== undefined ? body.content_md : doc.content_md).slice(0, 200000);
      const summary = String((body && body.summary) || "Edited in AitherOne").trim().slice(0, 200);
      const nextVersion = Number(doc.version || 1) + 1;
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `UPDATE workspace_docs SET title = ?, content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?`
      )
        .bind(title, contentMd, nextVersion, actor, ts, doc.id)
        .run();
      await env.DB.prepare(
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(makeId("rev"), doc.id, doc.project_id, nextVersion, title, contentMd, actor, summary, ts)
        .run();
      return json({ ok: true, doc: { ...doc, project_slug: acc.slug, title, content_md: contentMd, version: nextVersion, updated_by: actor, updated_at: ts } });
    }
    return errorResponse(405, "method_not_allowed", "Use GET or PUT");
  }

  // ── SHEETS (Excel replacement with live formulas) ───────────────────────────

  // GET / POST /api/one/sheets
  if (p === "/api/one/sheets") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, project_slug, title, description, icon, rows_count, cols_count, cells_json, owner_id, updated_by, created_at, updated_at
         FROM aitherone_sheets WHERE project_slug = ? ORDER BY updated_at DESC LIMIT 100`
      )
        .bind(acc.slug)
        .all();
      const sheets = ((rows && rows.results) || []).map((s) => {
        const cells = parseJsonSafe(s.cells_json, {});
        return {
          id: s.id,
          project_slug: s.project_slug,
          title: s.title,
          description: s.description,
          icon: s.icon,
          rows: Number(s.rows_count || 16),
          cols: Number(s.cols_count || 8),
          cell_count: Object.keys(cells).length,
          owner_id: s.owner_id,
          updated_by: s.updated_by,
          created_at: s.created_at,
          updated_at: s.updated_at
        };
      });
      return json({ ok: true, project: acc.slug, sheets });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        requireWrite: true,
        isSiteAdmin
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const title = String((body && body.title) || "").trim().slice(0, 140);
      if (!title) return errorResponse(400, "bad_request", "Spreadsheet title is required.");
      const description = String((body && body.description) || "").trim().slice(0, 400);
      const icon = Array.from(String((body && body.icon) || "▦").trim()).slice(0, 2).join("") || "▦";
      const rowsCount = Math.max(4, Math.min(100, Number((body && body.rows) || 16) || 16));
      const colsCount = Math.max(2, Math.min(26, Number((body && body.cols) || 8) || 8));
      const cells = sanitizeSheetCells(body && body.cells);
      const evaluated = evaluateSheetCells(cells);
      const id = makeId("sh");
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_sheets (id, project_slug, title, description, icon, rows_count, cols_count, cells_json, owner_id, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, acc.slug, title, description, icon, rowsCount, colsCount, JSON.stringify(cells), actor, actor, ts, ts)
        .run();
      return json(
        {
          ok: true,
          sheet: {
            id,
            project_slug: acc.slug,
            title,
            description,
            icon,
            rows: rowsCount,
            cols: colsCount,
            cells,
            evaluated,
            owner_id: actor,
            updated_by: actor,
            created_at: ts,
            updated_at: ts
          }
        },
        201
      );
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET /api/one/sheets/:id/export/(csv|xls)
  const shExpMatch = /^\/api\/one\/sheets\/([^/]+)\/export\/(csv|xls)$/.exec(p);
  if (shExpMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const sheetId = decodeURIComponent(shExpMatch[1]);
    const fmt = shExpMatch[2];
    const row = await env.DB.prepare(`SELECT * FROM aitherone_sheets WHERE id = ? LIMIT 1`).bind(sheetId).first();
    if (!row) return errorResponse(404, "not_found", "Spreadsheet not found");
    const acc = await resolveProjectAccess(env, row.project_slug, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const cells = parseJsonSafe(row.cells_json, {});
    const evaluated = evaluateSheetCells(cells);
    const sheetObj = {
      id: row.id,
      title: row.title,
      rows: Number(row.rows_count || 16),
      cols: Number(row.cols_count || 8),
      cells
    };
    if (fmt === "xls") {
      const xml = renderSpreadsheetXml(sheetObj, evaluated);
      return new Response(xml, {
        status: 200,
        headers: {
          "content-type": "application/vnd.ms-excel; charset=utf-8",
          "content-disposition": `attachment; filename="${slugify(row.title)}.xls"`
        }
      });
    }
    const lines = [];
    for (let r = 1; r <= sheetObj.rows; r++) {
      const line = [];
      for (let c = 0; c < sheetObj.cols; c++) {
        const ref = `${colIndexToLetters(c)}${r}`;
        line.push(escapeCsvCell(evaluated[ref] ?? ""));
      }
      lines.push(line.join(","));
    }
    return new Response(lines.join("\n") + "\n", {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${slugify(row.title)}.csv"`
      }
    });
  }

  // GET / PUT / DELETE /api/one/sheets/:id
  const sheetMatch = /^\/api\/one\/sheets\/([^/]+)$/.exec(p);
  if (sheetMatch) {
    const user = await resolveUser();
    const sheetId = decodeURIComponent(sheetMatch[1]);
    const row = await env.DB.prepare(`SELECT * FROM aitherone_sheets WHERE id = ? LIMIT 1`).bind(sheetId).first();
    if (!row) return errorResponse(404, "not_found", "Spreadsheet not found");
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, row.project_slug, user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const cells = parseJsonSafe(row.cells_json, {});
      const evaluated = evaluateSheetCells(cells);
      return json({
        ok: true,
        sheet: {
          id: row.id,
          project_slug: row.project_slug,
          title: row.title,
          description: row.description,
          icon: row.icon,
          rows: Number(row.rows_count || 16),
          cols: Number(row.cols_count || 8),
          cells,
          evaluated,
          owner_id: row.owner_id,
          updated_by: row.updated_by,
          created_at: row.created_at,
          updated_at: row.updated_at
        }
      });
    }
    if (m === "PUT") {
      const acc = await resolveProjectAccess(env, row.project_slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const title = String(body && body.title !== undefined ? body.title : row.title).trim().slice(0, 140) || row.title;
      const description = String(body && body.description !== undefined ? body.description : row.description).trim().slice(0, 400);
      const rowsCount = Math.max(4, Math.min(100, Number((body && body.rows) || row.rows_count || 16) || 16));
      const colsCount = Math.max(2, Math.min(26, Number((body && body.cols) || row.cols_count || 8) || 8));
      const prevCells = parseJsonSafe(row.cells_json, {});
      let nextCells = prevCells;
      if (body && body.merge_cells && typeof body.merge_cells === "object") {
        nextCells = { ...prevCells };
        for (const [k, v] of Object.entries(body.merge_cells)) {
          const key = String(k || "").toUpperCase().trim();
          if (!/^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(key)) continue;
          const sVal = String(v ?? "").slice(0, 500);
          if (sVal === "") delete nextCells[key];
          else nextCells[key] = sVal;
        }
      } else if (body && body.cells && typeof body.cells === "object") {
        nextCells = sanitizeSheetCells(body.cells);
      }
      const evaluated = evaluateSheetCells(nextCells);
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `UPDATE aitherone_sheets SET title = ?, description = ?, rows_count = ?, cols_count = ?, cells_json = ?, updated_by = ?, updated_at = ? WHERE id = ?`
      )
        .bind(title, description, rowsCount, colsCount, JSON.stringify(nextCells), actor, ts, row.id)
        .run();
      return json({
        ok: true,
        sheet: {
          id: row.id,
          project_slug: row.project_slug,
          title,
          description,
          icon: row.icon,
          rows: rowsCount,
          cols: colsCount,
          cells: nextCells,
          evaluated,
          owner_id: row.owner_id,
          updated_by: actor,
          created_at: row.created_at,
          updated_at: ts
        }
      });
    }
    if (m === "DELETE") {
      const acc = await resolveProjectAccess(env, row.project_slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      await env.DB.prepare(`DELETE FROM aitherone_sheets WHERE id = ?`).bind(row.id).run();
      return json({ ok: true, deleted: row.id });
    }
    return errorResponse(405, "method_not_allowed", "Use GET, PUT, or DELETE");
  }

  // ── SLIDES (PowerPoint replacement with Presenter Mode & HTML/PDF export) ───

  // GET / POST /api/one/slides
  if (p === "/api/one/slides") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, project_slug, title, description, theme, slides_json, owner_id, updated_by, created_at, updated_at
         FROM aitherone_slides WHERE project_slug = ? ORDER BY updated_at DESC LIMIT 100`
      )
        .bind(acc.slug)
        .all();
      const decks = ((rows && rows.results) || []).map((d) => {
        const slides = parseJsonSafe(d.slides_json, []);
        return {
          id: d.id,
          project_slug: d.project_slug,
          title: d.title,
          description: d.description,
          theme: d.theme || "obsidian",
          slide_count: Array.isArray(slides) ? slides.length : 0,
          owner_id: d.owner_id,
          updated_by: d.updated_by,
          created_at: d.created_at,
          updated_at: d.updated_at
        };
      });
      return json({ ok: true, project: acc.slug, decks });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        requireWrite: true,
        isSiteAdmin
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const title = String((body && body.title) || "").trim().slice(0, 140);
      if (!title) return errorResponse(400, "bad_request", "Presentation title is required.");
      const description = String((body && body.description) || "").trim().slice(0, 400);
      const validThemes = new Set(["obsidian", "cobalt", "emerald", "amber"]);
      const theme = validThemes.has(body && body.theme) ? body.theme : "obsidian";
      const slides =
        Array.isArray(body && body.slides) && body.slides.length
          ? normalizeSlidesArray(body.slides)
          : [{ id: "s1", layout: "title", title, subtitle: description || "Created in AitherOne Slides", bullets: [], notes: "" }];
      const id = makeId("deck");
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_slides (id, project_slug, title, description, theme, slides_json, owner_id, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, acc.slug, title, description, theme, JSON.stringify(slides), actor, actor, ts, ts)
        .run();
      return json(
        {
          ok: true,
          deck: {
            id,
            project_slug: acc.slug,
            title,
            description,
            theme,
            slides,
            slide_count: slides.length,
            owner_id: actor,
            updated_by: actor,
            created_at: ts,
            updated_at: ts
          }
        },
        201
      );
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET /api/one/slides/:id/export/html
  const slExpMatch = /^\/api\/one\/slides\/([^/]+)\/export\/html$/.exec(p);
  if (slExpMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const deckId = decodeURIComponent(slExpMatch[1]);
    const row = await env.DB.prepare(`SELECT * FROM aitherone_slides WHERE id = ? LIMIT 1`).bind(deckId).first();
    if (!row) return errorResponse(404, "not_found", "Presentation deck not found");
    const acc = await resolveProjectAccess(env, row.project_slug, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const html = renderSlidesHtmlExport({
      title: row.title,
      theme: row.theme || "obsidian",
      slides: parseJsonSafe(row.slides_json, [])
    });
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-disposition": `attachment; filename="${slugify(row.title)}-slides.html"`
      }
    });
  }

  // GET / PUT / DELETE /api/one/slides/:id
  const slideMatch = /^\/api\/one\/slides\/([^/]+)$/.exec(p);
  if (slideMatch) {
    const user = await resolveUser();
    const deckId = decodeURIComponent(slideMatch[1]);
    const row = await env.DB.prepare(`SELECT * FROM aitherone_slides WHERE id = ? LIMIT 1`).bind(deckId).first();
    if (!row) return errorResponse(404, "not_found", "Presentation deck not found");
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, row.project_slug, user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const slides = parseJsonSafe(row.slides_json, []);
      return json({
        ok: true,
        deck: {
          id: row.id,
          project_slug: row.project_slug,
          title: row.title,
          description: row.description,
          theme: row.theme || "obsidian",
          slides,
          slide_count: slides.length,
          owner_id: row.owner_id,
          updated_by: row.updated_by,
          created_at: row.created_at,
          updated_at: row.updated_at
        }
      });
    }
    if (m === "PUT") {
      const acc = await resolveProjectAccess(env, row.project_slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const title = String(body && body.title !== undefined ? body.title : row.title).trim().slice(0, 140) || row.title;
      const description = String(body && body.description !== undefined ? body.description : row.description).trim().slice(0, 400);
      const validThemes = new Set(["obsidian", "cobalt", "emerald", "amber"]);
      const theme = body && validThemes.has(body.theme) ? body.theme : row.theme || "obsidian";
      const prevSlides = parseJsonSafe(row.slides_json, []);
      const slides = Array.isArray(body && body.slides) ? normalizeSlidesArray(body.slides) : prevSlides;
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `UPDATE aitherone_slides SET title = ?, description = ?, theme = ?, slides_json = ?, updated_by = ?, updated_at = ? WHERE id = ?`
      )
        .bind(title, description, theme, JSON.stringify(slides), actor, ts, row.id)
        .run();
      return json({
        ok: true,
        deck: {
          id: row.id,
          project_slug: row.project_slug,
          title,
          description,
          theme,
          slides,
          slide_count: slides.length,
          owner_id: row.owner_id,
          updated_by: actor,
          created_at: row.created_at,
          updated_at: ts
        }
      });
    }
    if (m === "DELETE") {
      const acc = await resolveProjectAccess(env, row.project_slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      await env.DB.prepare(`DELETE FROM aitherone_slides WHERE id = ?`).bind(row.id).run();
      return json({ ok: true, deleted: row.id });
    }
    return errorResponse(405, "method_not_allowed", "Use GET, PUT, or DELETE");
  }

  // ── DATABASES (Tables) ──────────────────────────────────────────────────────

  // GET / POST /api/one/databases
  if (p === "/api/one/databases") {
    const user = await resolveUser();
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, url.searchParams.get("project") || "openaw", user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT d.id, d.project_slug, d.name, d.description, d.icon, d.columns_json, d.owner_id, d.created_at, d.updated_at,
                (SELECT COUNT(*) FROM aitherone_db_rows r WHERE r.database_id = d.id) AS row_count
         FROM aitherone_databases d WHERE d.project_slug = ? ORDER BY d.updated_at DESC LIMIT 100`
      )
        .bind(acc.slug)
        .all();
      const databases = ((rows && rows.results) || []).map((d) => ({
        id: d.id,
        project_slug: d.project_slug,
        name: d.name,
        description: d.description,
        icon: d.icon,
        columns: parseJsonSafe(d.columns_json, []),
        row_count: Number(d.row_count || 0),
        owner_id: d.owner_id,
        created_at: d.created_at,
        updated_at: d.updated_at
      }));
      return json({ ok: true, project: acc.slug, databases });
    }
    if (m === "POST") {
      const body = await readJson(req);
      const acc = await resolveProjectAccess(env, (body && body.project) || url.searchParams.get("project") || "openaw", user, {
        requireWrite: true,
        isSiteAdmin
      });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const name = String((body && body.name) || "").trim().slice(0, 140);
      if (!name) return errorResponse(400, "bad_request", "Database name is required.");
      const description = String((body && body.description) || "").trim().slice(0, 400);
      const icon = Array.from(String((body && body.icon) || "📊").trim()).slice(0, 2).join("") || "📊";
      const rawCols = Array.isArray(body && body.columns) && body.columns.length
        ? body.columns
        : [
            { key: "title", label: "Title", type: "text" },
            { key: "status", label: "Status", type: "badge" },
            { key: "owner", label: "Owner", type: "text" }
          ];
      const columns = rawCols.slice(0, 20).map((c) => ({
        key: slugify((c && c.key) || (c && c.label) || "col").replace(/-/g, "_"),
        label: String((c && c.label) || (c && c.key) || "Column").slice(0, 48),
        type: ["text", "badge", "number", "date", "url"].includes(c && c.type) ? c.type : "text"
      }));
      const id = makeId("db");
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_databases (id, project_slug, name, description, icon, columns_json, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, acc.slug, name, description, icon, JSON.stringify(columns), actor, ts, ts)
        .run();
      return json({ ok: true, database: { id, project_slug: acc.slug, name, description, icon, columns, row_count: 0, owner_id: actor, created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // GET /api/one/databases/:id/export/csv
  const dbCsvMatch = /^\/api\/one\/databases\/([^/]+)\/export\/csv$/.exec(p);
  if (dbCsvMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const dbId = decodeURIComponent(dbCsvMatch[1]);
    const db = await env.DB.prepare(`SELECT * FROM aitherone_databases WHERE id = ? LIMIT 1`).bind(dbId).first();
    if (!db) return errorResponse(404, "not_found", "Database not found");
    const acc = await resolveProjectAccess(env, db.project_slug, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const cols = parseJsonSafe(db.columns_json, []);
    const rows = await env.DB.prepare(`SELECT cells_json FROM aitherone_db_rows WHERE database_id = ? ORDER BY updated_at DESC LIMIT 500`).bind(db.id).all();
    const lines = [cols.map((c) => escapeCsvCell(c.label || c.key)).join(",")];
    for (const r of (rows && rows.results) || []) {
      const cells = parseJsonSafe(r.cells_json, {});
      lines.push(cols.map((c) => escapeCsvCell(cells[c.key] ?? "")).join(","));
    }
    return new Response(lines.join("\n") + "\n", {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${slugify(db.name)}.csv"`
      }
    });
  }

  // GET / POST /api/one/databases/:id/rows
  const rowsMatch = /^\/api\/one\/databases\/([^/]+)\/rows$/.exec(p);
  if (rowsMatch) {
    const user = await resolveUser();
    const dbId = decodeURIComponent(rowsMatch[1]);
    const db = await env.DB.prepare(`SELECT * FROM aitherone_databases WHERE id = ? LIMIT 1`).bind(dbId).first();
    if (!db) return errorResponse(404, "not_found", "Database not found");
    if (m === "GET" || m === "HEAD") {
      const acc = await resolveProjectAccess(env, db.project_slug, user, { isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const rows = await env.DB.prepare(
        `SELECT id, database_id, project_slug, cells_json, created_by, updated_by, created_at, updated_at
         FROM aitherone_db_rows WHERE database_id = ? ORDER BY updated_at DESC LIMIT 250`
      )
        .bind(db.id)
        .all();
      return json({
        ok: true,
        database: {
          id: db.id,
          project_slug: db.project_slug,
          name: db.name,
          description: db.description,
          icon: db.icon,
          columns: parseJsonSafe(db.columns_json, [])
        },
        rows: ((rows && rows.results) || []).map((r) => ({
          id: r.id,
          cells: parseJsonSafe(r.cells_json, {}),
          created_by: r.created_by,
          updated_by: r.updated_by,
          created_at: r.created_at,
          updated_at: r.updated_at
        }))
      });
    }
    if (m === "POST") {
      const acc = await resolveProjectAccess(env, db.project_slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const cells = body && typeof body.cells === "object" && body.cells !== null ? body.cells : body || {};
      const cleanCells = {};
      for (const [k, v] of Object.entries(cells)) {
        if (k === "project") continue;
        cleanCells[String(k).slice(0, 64)] = String(v ?? "").slice(0, 1000);
      }
      const id = makeId("row");
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `INSERT INTO aitherone_db_rows (id, database_id, project_slug, cells_json, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, db.id, db.project_slug, JSON.stringify(cleanCells), actor, actor, ts, ts)
        .run();
      await env.DB.prepare(`UPDATE aitherone_databases SET updated_at = ? WHERE id = ?`).bind(ts, db.id).run();
      return json({ ok: true, row: { id, database_id: db.id, cells: cleanCells, created_by: actor, updated_by: actor, created_at: ts, updated_at: ts } }, 201);
    }
    return errorResponse(405, "method_not_allowed", "Use GET or POST");
  }

  // DELETE /api/one/databases/:id/rows/:rid
  const rowDelMatch = /^\/api\/one\/databases\/([^/]+)\/rows\/([^/]+)$/.exec(p);
  if (rowDelMatch && m === "DELETE") {
    const user = await resolveUser();
    const dbId = decodeURIComponent(rowDelMatch[1]);
    const rowId = decodeURIComponent(rowDelMatch[2]);
    const db = await env.DB.prepare(`SELECT id, project_slug FROM aitherone_databases WHERE id = ? LIMIT 1`).bind(dbId).first();
    if (!db) return errorResponse(404, "not_found", "Database not found");
    const acc = await resolveProjectAccess(env, db.project_slug, user, { requireWrite: true, isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    await env.DB.prepare(`DELETE FROM aitherone_db_rows WHERE id = ? AND database_id = ?`).bind(rowId, db.id).run();
    return json({ ok: true, deleted: rowId });
  }

  return null;
}

const ro = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
const rw = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const AITHERONE_MCP_TOOLS = [
  {
    name: "one_status",
    description: "Inspect AitherOne Office Suite workspace counts (notebooks, docs, spreadsheets, slide decks, databases, pending proposals, blogs) and linked surfaces.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (e.g. 'aitherium' or 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_list_notebooks",
    description: "List AitherOne collaborative notebooks in an openAW workspace.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (default 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_create_notebook",
    description: "Create a new AitherOne collaborative notebook in an openAW workspace (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        project: { type: "string", description: "Workspace slug (default 'openaw')." },
        title: { type: "string" },
        description: { type: "string" },
        icon: { type: "string" }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_list_docs",
    description: "List AitherOne documents in a workspace (unified with openAW Docs).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Workspace slug (default 'openaw')." },
        q: { type: "string", description: "Optional search query." }
      },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_create_doc",
    description: "Create a new versioned AitherOne document in a workspace (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        project: { type: "string", description: "Workspace slug (default 'openaw')." },
        title: { type: "string" },
        content_md: { type: "string", description: "Initial Markdown body." },
        icon: { type: "string" }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_promote_doc_to_blog",
    description: "Promote an AitherOne document into openAW Dual-Blog Studio (/blogs) as a Vera draft or scheduled post on the Engineering or Journal track (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["doc_id"],
      properties: {
        doc_id: { type: "string", description: "Document ID or slug." },
        track: { type: "string", enum: ["engineering", "journal"], description: "Target blog track (auto-classified if omitted)." },
        status: { type: "string", enum: ["draft", "scheduled"], description: "Initial status (default 'draft')." },
        scheduled_for: { type: "string", description: "Optional ISO timestamp when status='scheduled'." },
        author: { type: "string", description: "Author / lead spirit (e.g. 'vera', 'lyra', 'david')." },
        tags: { type: "array", items: { type: "string" } }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_list_sheets",
    description: "List AitherOne spreadsheets (Excel replacement) in a workspace.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (default 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_create_sheet",
    description: "Create a new AitherOne spreadsheet workbook with optional cells and Excel-style formulas (=SUM, =AVERAGE, =MIN, =MAX, =COUNT, =IF, =ROUND) (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        project: { type: "string", description: "Workspace slug (default 'openaw')." },
        title: { type: "string" },
        description: { type: "string" },
        rows: { type: "integer" },
        cols: { type: "integer" },
        cells: { type: "object", description: "Map of A1 cell keys to raw values or formulas (e.g. {\"A1\":\"Revenue\",\"B1\":\"=SUM(B2:B5)\"})." }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_get_sheet",
    description: "Read an AitherOne spreadsheet including both raw cell formulas and server-evaluated computed values.",
    inputSchema: {
      type: "object",
      required: ["sheet_id"],
      properties: { sheet_id: { type: "string" } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_update_sheet_cells",
    description: "Merge cell values or formulas into an existing AitherOne spreadsheet and return recalculated values (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["sheet_id", "cells"],
      properties: {
        sheet_id: { type: "string" },
        cells: { type: "object", description: "Partial map of A1 cell keys to updated values or formulas (empty string clears a cell)." },
        title: { type: "string" }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_list_slides",
    description: "List AitherOne presentation slide decks (PowerPoint replacement) in a workspace.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (default 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_create_slides",
    description: "Create a new AitherOne presentation deck with Obsidian theme and structured slides (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        project: { type: "string", description: "Workspace slug (default 'openaw')." },
        title: { type: "string" },
        description: { type: "string" },
        theme: { type: "string", enum: ["obsidian", "cobalt", "emerald", "amber"] },
        slides: {
          type: "array",
          items: {
            type: "object",
            properties: {
              layout: { type: "string", enum: ["title", "bullets", "two-col", "metric", "quote"] },
              title: { type: "string" },
              subtitle: { type: "string" },
              bullets: { type: "array", items: { type: "string" } },
              notes: { type: "string" }
            }
          }
        }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_get_slides",
    description: "Read a full AitherOne presentation deck including all slides and speaker notes.",
    inputSchema: {
      type: "object",
      required: ["deck_id"],
      properties: { deck_id: { type: "string" } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_update_slides",
    description: "Update title, theme, or slide array on an existing AitherOne presentation deck (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["deck_id", "slides"],
      properties: {
        deck_id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        theme: { type: "string", enum: ["obsidian", "cobalt", "emerald", "amber"] },
        slides: { type: "array", items: { type: "object" } }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_list_databases",
    description: "List AitherOne Notion-style structured databases and column schemas in a workspace.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Workspace slug (default 'openaw')." } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_create_database",
    description: "Create a new AitherOne structured database table with typed columns (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        project: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        columns: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string" },
              label: { type: "string" },
              type: { type: "string", enum: ["text", "badge", "number", "date", "url"] }
            }
          }
        }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_list_database_rows",
    description: "List rows and schema for an AitherOne structured database.",
    inputSchema: {
      type: "object",
      required: ["database_id"],
      properties: { database_id: { type: "string" } },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "one_add_database_row",
    description: "Append a typed row to an AitherOne structured database (requires write scope).",
    inputSchema: {
      type: "object",
      required: ["database_id", "cells"],
      properties: {
        database_id: { type: "string" },
        cells: { type: "object", description: "Map of column keys to string values." }
      },
      additionalProperties: false
    },
    annotations: rw
  },
  {
    name: "one_propose_doc_edit",
    description: "File a tracked-change Markdown proposal on an AitherOne / openAW workspace document for human Accept/Reject review (never overwrites without approval).",
    inputSchema: {
      type: "object",
      required: ["doc_id", "summary", "proposed_md"],
      properties: {
        doc_id: { type: "string", description: "Document ID or slug." },
        summary: { type: "string", description: "Short summary of proposed edit." },
        proposed_md: { type: "string", description: "Complete proposed Markdown text." },
        proposer: { type: "string", description: "Agent or author name (e.g. lyra, vera, hera, vesta)." }
      },
      additionalProperties: false
    },
    annotations: rw
  }
];

export async function handleAitherOneMcpTool(name, args, { env, user, need, ToolError, isSiteAdmin }) {
  const names = new Set(AITHERONE_MCP_TOOLS.map((t) => t.name));
  if (!names.has(name)) return null;

  await ensureAitherOneTables(env);

  const syntheticDeps = {
    json: (data, status = 200) => ({ __mcpStatus: status, data }),
    errorResponse: (status, code, message) => ({ __mcpStatus: status, error: { code, message } }),
    readJson: async (r) => r.__body || {},
    sessionUser: async () => user || null,
    tokenUser: async () => user || null,
    isSiteAdmin
  };

  async function invoke(method, path, body = null) {
    const u = new URL(`https://openaw.local${path}`);
    const req = { method, headers: new Headers(), __body: body };
    const out = await handleAitherOneRoute(req, env, null, u, syntheticDeps);
    if (!out) throw new ToolError(`AitherOne route failed: ${method} ${path}`);
    if (out.error) throw new ToolError(out.error.message || out.error.code || "AitherOne error");
    return out.data;
  }

  const proj = encodeURIComponent(String((args && args.project) || "openaw"));
  if (name === "one_status") return await invoke("GET", `/api/one/status?project=${proj}`);
  if (name === "one_list_notebooks") return await invoke("GET", `/api/one/notebooks?project=${proj}`);
  if (name === "one_create_notebook") {
    return await invoke("POST", `/api/one/notebooks`, {
      project: (args && args.project) || "openaw",
      title: need(args.title, "title"),
      description: args.description || "",
      icon: args.icon || "📓"
    });
  }
  if (name === "one_list_docs") {
    const q = args && args.q ? `&q=${encodeURIComponent(String(args.q))}` : "";
    return await invoke("GET", `/api/one/docs?project=${proj}${q}`);
  }
  if (name === "one_create_doc") {
    return await invoke("POST", `/api/one/docs`, {
      project: (args && args.project) || "openaw",
      title: need(args.title, "title"),
      content_md: args.content_md || "",
      icon: args.icon || "📄"
    });
  }
  if (name === "one_promote_doc_to_blog") {
    const docId = encodeURIComponent(need(args.doc_id, "doc_id"));
    return await invoke("POST", `/api/one/docs/${docId}/to-blog`, {
      track: args.track,
      status: args.status || "draft",
      scheduled_for: args.scheduled_for,
      author: args.author,
      tags: Array.isArray(args.tags) ? args.tags : undefined
    });
  }
  if (name === "one_list_sheets") return await invoke("GET", `/api/one/sheets?project=${proj}`);
  if (name === "one_create_sheet") {
    return await invoke("POST", `/api/one/sheets`, {
      project: (args && args.project) || "openaw",
      title: need(args.title, "title"),
      description: args.description || "",
      rows: args.rows,
      cols: args.cols,
      cells: args.cells || {}
    });
  }
  if (name === "one_get_sheet") {
    return await invoke("GET", `/api/one/sheets/${encodeURIComponent(need(args.sheet_id, "sheet_id"))}`);
  }
  if (name === "one_update_sheet_cells") {
    return await invoke("PUT", `/api/one/sheets/${encodeURIComponent(need(args.sheet_id, "sheet_id"))}`, {
      title: args.title,
      merge_cells: args.cells || {}
    });
  }
  if (name === "one_list_slides") return await invoke("GET", `/api/one/slides?project=${proj}`);
  if (name === "one_create_slides") {
    return await invoke("POST", `/api/one/slides`, {
      project: (args && args.project) || "openaw",
      title: need(args.title, "title"),
      description: args.description || "",
      theme: args.theme || "obsidian",
      slides: Array.isArray(args.slides) ? args.slides : undefined
    });
  }
  if (name === "one_get_slides") {
    return await invoke("GET", `/api/one/slides/${encodeURIComponent(need(args.deck_id, "deck_id"))}`);
  }
  if (name === "one_update_slides") {
    return await invoke("PUT", `/api/one/slides/${encodeURIComponent(need(args.deck_id, "deck_id"))}`, {
      title: args.title,
      description: args.description,
      theme: args.theme,
      slides: Array.isArray(args.slides) ? args.slides : []
    });
  }
  if (name === "one_list_databases") return await invoke("GET", `/api/one/databases?project=${proj}`);
  if (name === "one_create_database") {
    return await invoke("POST", `/api/one/databases`, {
      project: (args && args.project) || "openaw",
      name: need(args.name, "name"),
      description: args.description || "",
      columns: Array.isArray(args.columns) ? args.columns : undefined
    });
  }
  if (name === "one_list_database_rows") {
    return await invoke("GET", `/api/one/databases/${encodeURIComponent(need(args.database_id, "database_id"))}/rows`);
  }
  if (name === "one_add_database_row") {
    return await invoke("POST", `/api/one/databases/${encodeURIComponent(need(args.database_id, "database_id"))}/rows`, {
      cells: args.cells || {}
    });
  }
  if (name === "one_propose_doc_edit") {
    const docId = encodeURIComponent(need(args.doc_id, "doc_id"));
    return await invoke("POST", `/api/one/docs/${docId}/proposals`, {
      summary: need(args.summary, "summary"),
      proposed_md: need(args.proposed_md, "proposed_md"),
      proposer: args.proposer || (user && user.login) || "agent"
    });
  }
  return null;
}

export const AITHERONE_OPENAPI_PATHS = {
  "/api/one/status": { get: { summary: "AitherOne Office Suite counts (docs, sheets, slides, notebooks, tables, proposals, blogs) and surfaces" } },
  "/api/one/notebooks": {
    get: { summary: "List AitherOne collaborative notebooks for a workspace" },
    post: { summary: "Create an AitherOne notebook (authenticated write)" }
  },
  "/api/one/docs": {
    get: { summary: "List AitherOne documents (unified with openAW workspace_docs)" },
    post: { summary: "Create an AitherOne document with initial revision" }
  },
  "/api/one/docs/{id}": {
    get: { summary: "Read an AitherOne document with revisions, comments, and tracked-change proposals" },
    put: { summary: "Update an AitherOne document and append a versioned revision" }
  },
  "/api/one/docs/{id}/export/doc": {
    get: { summary: "Export an AitherOne document as Word-compatible .doc" }
  },
  "/api/one/docs/{id}/to-blog": {
    post: { summary: "Promote an AitherOne document into Dual-Blog Studio (/blogs) on Engineering or Journal track" }
  },
  "/api/one/docs/{id}/proposals": {
    get: { summary: "List tracked-change edit proposals on a document" },
    post: { summary: "Submit an agent or human tracked-change proposal without overwriting live text" }
  },
  "/api/one/docs/{id}/proposals/{pid}/accept": {
    post: { summary: "Accept a tracked-change proposal and atomically write a new document revision" }
  },
  "/api/one/sheets": {
    get: { summary: "List AitherOne spreadsheets (Excel replacement) for a workspace" },
    post: { summary: "Create an AitherOne spreadsheet with Excel-style formulas" }
  },
  "/api/one/sheets/{id}": {
    get: { summary: "Read an AitherOne spreadsheet with raw formulas and evaluated cell values" },
    put: { summary: "Update cells/formulas on an AitherOne spreadsheet" },
    delete: { summary: "Delete an AitherOne spreadsheet" }
  },
  "/api/one/sheets/{id}/export/csv": {
    get: { summary: "Export evaluated AitherOne spreadsheet as CSV" }
  },
  "/api/one/sheets/{id}/export/xls": {
    get: { summary: "Export evaluated AitherOne spreadsheet as Excel SpreadsheetML (.xls)" }
  },
  "/api/one/slides": {
    get: { summary: "List AitherOne presentation slide decks (PowerPoint replacement) for a workspace" },
    post: { summary: "Create an AitherOne presentation slide deck" }
  },
  "/api/one/slides/{id}": {
    get: { summary: "Read an AitherOne presentation deck with all slides and speaker notes" },
    put: { summary: "Update an AitherOne presentation deck" },
    delete: { summary: "Delete an AitherOne presentation deck" }
  },
  "/api/one/slides/{id}/export/html": {
    get: { summary: "Export a standalone Obsidian HTML / print-to-PDF presentation deck" }
  },
  "/api/one/databases": {
    get: { summary: "List AitherOne structured databases and column schemas" },
    post: { summary: "Create an AitherOne structured database" }
  },
  "/api/one/databases/{id}/rows": {
    get: { summary: "List rows in an AitherOne structured database" },
    post: { summary: "Append a row to an AitherOne structured database" }
  }
};
