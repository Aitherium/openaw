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
        layout: "two-column",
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
        layout: "metrics",
        title: "Built For Real Files & Zero Vendor Lock-In",
        subtitle: "Export & import native Office formats anytime",
        bullets: [
          ".docx & .md | Native Word OOXML round-trip export & import",
          ".xlsx & .csv | Multi-tab formula workbooks exported cleanly to Excel",
          ".pptx & PDF | Native PowerPoint decks with Obsidian Presenter Mode"
        ],
        notes: "Demonstrate live Presenter Mode and native .docx/.xlsx/.pptx export buttons."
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
        layout: "two-column",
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
        layout: "metrics",
        title: "Works Offline on awnix0, Syncs on openAW",
        subtitle: "Local-first SQLite AitherOne (:8224) + Cloudflare D1 Edge",
        bullets: [
          "0 ms | Local login friction on awnix0 via aither-one.service",
          "25 Tools | 19 one_* + 6 blog_* MCP tools on www.openaw.org/mcp",
          "$0 / Free | Included for every Aitherium, AitherOS, and openAW member"
        ],
        notes: "Close with live demo on local awnix0 and openaw.org/one?project=aitherium."
      }
    ]
  }
];

export const AITHERONE_OFFICE_SUITE = [
  { id: "docs", name: "AitherOne Docs", replaces: "Microsoft Word", route: "/one#notebooks", status: "Live", exports: [".docx", ".md", ".doc", "PDF"] },
  { id: "sheets", name: "AitherOne Sheets", replaces: "Microsoft Excel", route: "/one#sheets", status: "Live", exports: [".xlsx", ".csv", ".xls"] },
  { id: "slides", name: "AitherOne Slides", replaces: "Microsoft PowerPoint", route: "/one#slides", status: "Live", exports: [".pptx", "HTML Deck", "PDF"] },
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

function escapeXml(raw) {
  return String(raw ?? "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(raw) {
  return String(raw ?? "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      const cp = parseInt(h, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#([0-9]+);/g, (_, d) => {
      const cp = parseInt(d, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < u8.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || "").replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ── Pure-JS ZIP Store Writer & Store/Deflate Reader (OOXML) ────────────────

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32Bytes(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) {
    c = CRC32_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const y = Math.max(1980, date.getUTCFullYear()) - 1980;
  const mo = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  const h = date.getUTCHours();
  const mi = date.getUTCMinutes();
  const s = Math.floor(date.getUTCSeconds() / 2);
  return {
    dosTime: ((h & 0x1f) << 11) | ((mi & 0x3f) << 5) | (s & 0x1f),
    dosDate: ((y & 0x7f) << 9) | ((mo & 0x0f) << 5) | (d & 0x1f)
  };
}

export function zipBuild(entries) {
  const enc = new TextEncoder();
  const { dosTime, dosDate } = dosDateTime();
  const parts = [];
  const central = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(String(entry.name || "").replace(/^\/+/, ""));
    const dataBytes = entry.data instanceof Uint8Array ? entry.data : enc.encode(String(entry.data ?? ""));
    const crc = crc32Bytes(dataBytes);
    const size = dataBytes.byteLength;

    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true); // PK\x03\x04
    lv.setUint16(4, 20, true); // version needed 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // compression: 0 (Store)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    parts.push(lfh, dataBytes);

    const cdh = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true); // PK\x01\x02
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    central.push(cdh);

    offset += lfh.byteLength + size;
  }

  let cdSize = 0;
  for (const c of central) cdSize += c.byteLength;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // PK\x05\x06
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  for (const c of central) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  out.set(eocd, pos);
  return out;
}

async function inflateRawBytes(compressed, maxBytes = 4 * 1024 * 1024) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is unavailable in this runtime");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writeDone = writer.write(compressed).then(() => writer.close()).catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch {}
          throw new Error("ZIP entry exceeds uncompressed size limit");
        }
        chunks.push(value);
      }
    }
  } finally {
    await writeDone;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export async function zipRead(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (u8.byteLength < 22 || u8[0] !== 0x50 || u8[1] !== 0x4b) {
    throw new Error("Invalid ZIP header (expected PK signature)");
  }
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const dec = new TextDecoder("utf-8", { fatal: false });

  // Locate End of Central Directory (PK\x05\x06) scanning backward
  let eocdPos = -1;
  const minPos = Math.max(0, u8.byteLength - 65557);
  for (let i = u8.byteLength - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) throw new Error("Invalid ZIP: missing End of Central Directory");

  const entryCount = view.getUint16(eocdPos + 10, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  if (entryCount > 250) throw new Error("ZIP contains too many entries");

  const files = new Map();
  let pos = cdOffset;
  let totalUncompressed = 0;
  const MAX_TOTAL = 12 * 1024 * 1024;
  const MAX_ENTRY = 4 * 1024 * 1024;

  for (let idx = 0; idx < entryCount; idx++) {
    if (pos + 46 > u8.byteLength || view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error("Invalid ZIP central directory entry");
    }
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const rawName = dec.decode(u8.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    const cleanName = rawName.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!cleanName || cleanName.endsWith("/") || cleanName.includes("..")) continue;
    if (uncompSize > MAX_ENTRY || totalUncompressed + uncompSize > MAX_TOTAL) {
      throw new Error("ZIP entry exceeds safe size bounds");
    }
    if (localOffset + 30 > u8.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error("Invalid ZIP local file header");
    }
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > u8.byteLength) throw new Error("Truncated ZIP entry data");

    const compSlice = u8.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = new Uint8Array(compSlice);
    } else if (method === 8) {
      data = await inflateRawBytes(compSlice, MAX_ENTRY);
    } else {
      continue; // Skip unsupported compression method
    }
    totalUncompressed += data.byteLength;
    if (totalUncompressed > MAX_TOTAL) throw new Error("ZIP exceeds total uncompressed limit");
    files.set(cleanName, data);
  }
  return files;
}

function zipGetText(files, path) {
  let bytes = files.get(path);
  if (!bytes) {
    const lower = String(path || "").toLowerCase();
    for (const [k, v] of files.entries()) {
      if (k.toLowerCase() === lower) { bytes = v; break; }
    }
  }
  if (!bytes) return null;
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

// ── Deterministic Safe Spreadsheet Formula Engine (zero eval, 30 functions) ──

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
  const clean = String(ref || "").toUpperCase().replace(/\$/g, "");
  const m = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/.exec(clean);
  if (!m) return null;
  return { col: lettersToColIndex(m[1]), row: Number(m[2]) };
}

function expandRangeMatrix(startRef, endRef) {
  const a = parseCellRef(startRef);
  const b = parseCellRef(endRef);
  if (!a || !b) return [];
  const c1 = Math.min(a.col, b.col);
  const c2 = Math.max(a.col, b.col);
  const r1 = Math.min(a.row, b.row);
  const r2 = Math.max(a.row, b.row);
  const rows = [];
  let count = 0;
  for (let r = r1; r <= r2 && count < 1000; r++) {
    const row = [];
    for (let c = c1; c <= c2 && count < 1000; c++) {
      row.push(`${colIndexToLetters(c)}${r}`);
      count++;
    }
    rows.push(row);
  }
  return rows;
}

function isFormulaError(v) {
  return typeof v === "string" && /^#[A-Z0-9/]+[!?]?$/.test(v);
}

function toNumStrict(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === undefined) return NaN;
  const s = String(v).trim();
  if (s === "" || isFormulaError(s)) return NaN;
  const isPct = s.endsWith("%");
  const cleaned = s.replace(/[$,%\s,]/g, "");
  if (cleaned === "" || cleaned === "." || cleaned === "-" || cleaned === "+") return NaN;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return NaN;
  return isPct ? n / 100 : n;
}

function toNumOrZero(v) {
  if (v === "" || v === null || v === undefined) return 0;
  return toNumStrict(v);
}

function toBoolVal(v) {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v ?? "").trim().toUpperCase();
  if (s === "" || s === "FALSE" || s === "0") return false;
  if (s === "TRUE") return true;
  const n = toNumStrict(s);
  return Number.isFinite(n) ? n !== 0 : true;
}

function roundClean(n) {
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 1e9) / 1e9;
}

function wildcardToRegex(pattern) {
  const escaped = String(pattern).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

function matchCriteria(cellVal, criteria) {
  if (criteria === null || criteria === undefined) return cellVal === "" || cellVal === null || cellVal === undefined;
  const cs = String(criteria);
  const opMatch = /^(>=|<=|<>|!=|>|<|=)(.*)$/.exec(cs);
  if (opMatch) {
    const op = opMatch[1];
    const rhsRaw = opMatch[2].trim();
    const ln = toNumStrict(cellVal);
    const rn = toNumStrict(rhsRaw);
    const bothNum = Number.isFinite(ln) && Number.isFinite(rn);
    const a = bothNum ? ln : String(cellVal ?? "").toLowerCase();
    const b = bothNum ? rn : rhsRaw.toLowerCase();
    if (op === ">=") return a >= b;
    if (op === "<=") return a <= b;
    if (op === ">") return a > b;
    if (op === "<") return a < b;
    if (op === "=") return a === b;
    return a !== b;
  }
  if (typeof criteria === "string" && /[*?]/.test(criteria)) {
    return wildcardToRegex(criteria).test(String(cellVal ?? ""));
  }
  const ln = toNumStrict(cellVal);
  const rn = toNumStrict(criteria);
  if (Number.isFinite(ln) && Number.isFinite(rn) && String(cellVal ?? "").trim() !== "" && cs.trim() !== "") {
    return ln === rn;
  }
  return String(cellVal ?? "").trim().toLowerCase() === cs.trim().toLowerCase();
}

function tokenizeFormula(src) {
  const s = String(src || "");
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"') {
      let str = "";
      i++;
      while (i < s.length) {
        if (s[i] === '"') {
          if (s[i + 1] === '"') {
            str += '"';
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          str += s[i++];
        }
      }
      tokens.push({ t: "str", v: str });
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === ">=" || two === "<=" || two === "<>" || two === "!=") {
      tokens.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if ("=><&+-*/^".includes(ch)) {
      tokens.push({ t: "op", v: ch });
      i++;
      continue;
    }
    if ("(),:".includes(ch)) {
      tokens.push({ t: ch, v: ch });
      i++;
      continue;
    }
    // Quoted sheet reference: 'Sheet 2'!A1 or 'Sheet 2'!A1:B5
    if (ch === "'") {
      const m = /^'([^']*(?:''[^']*)*)'!(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2})(?::(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2}))?/.exec(s.slice(i));
      if (m) {
        const sheetName = m[1].replace(/''/g, "'");
        if (m[3]) {
          tokens.push({ t: "range", sheet: sheetName, start: m[2].replace(/\$/g, "").toUpperCase(), end: m[3].replace(/\$/g, "").toUpperCase() });
        } else {
          tokens.push({ t: "cell", sheet: sheetName, ref: m[2].replace(/\$/g, "").toUpperCase() });
        }
        i += m[0].length;
        continue;
      }
      return null;
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(s[i + 1] || ""))) {
      const m = /^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|^\.[0-9]+(?:[eE][+-]?[0-9]+)?/.exec(s.slice(i));
      if (m) {
        tokens.push({ t: "num", v: Number(m[0]) });
        i += m[0].length;
        continue;
      }
    }
    // Unquoted sheet ref: Sheet2!A1:B5 or Sheet2!A1
    const shRef = /^([A-Za-z_][A-Za-z0-9_ ]{0,30})!(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2})(?::(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2}))?/.exec(s.slice(i));
    if (shRef) {
      if (shRef[3]) {
        tokens.push({ t: "range", sheet: shRef[1].trim(), start: shRef[2].replace(/\$/g, "").toUpperCase(), end: shRef[3].replace(/\$/g, "").toUpperCase() });
      } else {
        tokens.push({ t: "cell", sheet: shRef[1].trim(), ref: shRef[2].replace(/\$/g, "").toUpperCase() });
      }
      i += shRef[0].length;
      continue;
    }
    // Cell range: $A$1:$C$5
    const rng = /^(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2}):(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2})\b/.exec(s.slice(i));
    if (rng) {
      tokens.push({ t: "range", sheet: null, start: rng[1].replace(/\$/g, "").toUpperCase(), end: rng[2].replace(/\$/g, "").toUpperCase() });
      i += rng[0].length;
      continue;
    }
    // Identifier or cell ref
    const idm = /^(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,2})\b/.exec(s.slice(i));
    if (idm && s[i + idm[0].length] !== "(") {
      tokens.push({ t: "cell", sheet: null, ref: idm[1].replace(/\$/g, "").toUpperCase() });
      i += idm[0].length;
      continue;
    }
    const fnm = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(s.slice(i));
    if (fnm) {
      tokens.push({ t: "ident", v: fnm[0].toUpperCase() });
      i += fnm[0].length;
      continue;
    }
    return null;
  }
  return tokens;
}

function parseFormulaAst(tokens) {
  if (!tokens || !tokens.length) return null;
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos] || null;
  const next = () => tokens[pos++] || null;

  function parseCmp() {
    let left = parseConcat();
    while (peek() && peek().t === "op" && ["=", "<>", "!=", "<", "<=", ">", ">="].includes(peek().v)) {
      const op = next().v;
      const right = parseConcat();
      left = { type: "bin", op, left, right };
    }
    return left;
  }
  function parseConcat() {
    let left = parseAdd();
    while (peek() && peek().t === "op" && peek().v === "&") {
      next();
      const right = parseAdd();
      left = { type: "bin", op: "&", left, right };
    }
    return left;
  }
  function parseAdd() {
    let left = parseMul();
    while (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
      const op = next().v;
      const right = parseMul();
      left = { type: "bin", op, left, right };
    }
    return left;
  }
  function parseMul() {
    let left = parsePow();
    while (peek() && peek().t === "op" && (peek().v === "*" || peek().v === "/")) {
      const op = next().v;
      const right = parsePow();
      left = { type: "bin", op, left, right };
    }
    return left;
  }
  function parsePow() {
    let left = parseUnary();
    if (peek() && peek().t === "op" && peek().v === "^") {
      next();
      const right = parsePow();
      return { type: "bin", op: "^", left, right };
    }
    return left;
  }
  function parseUnary() {
    if (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
      const op = next().v;
      return { type: "unary", op, arg: parseUnary() };
    }
    return parsePrimary();
  }
  function parsePrimary() {
    if (++depth > 48) throw new Error("Expression too deep");
    const tk = peek();
    if (!tk) throw new Error("Unexpected end");
    if (tk.t === "num") { next(); depth--; return { type: "num", value: tk.v }; }
    if (tk.t === "str") { next(); depth--; return { type: "str", value: tk.v }; }
    if (tk.t === "range") { next(); depth--; return { type: "range", sheet: tk.sheet, start: tk.start, end: tk.end }; }
    if (tk.t === "cell") { next(); depth--; return { type: "cell", sheet: tk.sheet, ref: tk.ref }; }
    if (tk.t === "ident") {
      next();
      if (peek() && peek().t === "(") {
        next(); // consume '('
        const args = [];
        if (peek() && peek().t !== ")") {
          while (true) {
            args.push(parseCmp());
            if (peek() && peek().t === ",") { next(); continue; }
            break;
          }
        }
        if (!peek() || peek().t !== ")") throw new Error("Missing ')'");
        next();
        depth--;
        return { type: "call", name: tk.v, args };
      }
      depth--;
      if (tk.v === "TRUE") return { type: "bool", value: true };
      if (tk.v === "FALSE") return { type: "bool", value: false };
      return { type: "ident", name: tk.v };
    }
    if (tk.t === "(") {
      next();
      const inner = parseCmp();
      if (!peek() || peek().t !== ")") throw new Error("Missing ')'");
      next();
      depth--;
      return inner;
    }
    throw new Error("Unexpected token");
  }

  const ast = parseCmp();
  if (pos !== tokens.length) throw new Error("Trailing tokens");
  return ast;
}

export function evaluateSheetCells(rawCells = {}, extraSheets = null) {
  const normalizeMap = (src) => {
    const out = {};
    for (const [k, v] of Object.entries(src || {})) {
      const key = String(k || "").toUpperCase().trim();
      if (/^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(key)) out[key] = String(v ?? "");
    }
    return out;
  };
  const primaryCells = normalizeMap(rawCells);
  const sheetLookup = new Map();
  if (extraSheets && typeof extraSheets === "object") {
    for (const [name, map] of Object.entries(extraSheets)) {
      sheetLookup.set(String(name || "").trim().toLowerCase(), normalizeMap(map));
    }
  }
  const cache = new Map();
  const visiting = new Set();

  function getRawCell(sheetName, ref) {
    if (!sheetName) return primaryCells[ref];
    const map = sheetLookup.get(String(sheetName).trim().toLowerCase());
    if (!map) return undefined;
    return map[ref];
  }

  function evalCell(ref, sheetName = null) {
    const cacheKey = sheetName ? `${String(sheetName).trim().toLowerCase()}!${ref}` : ref;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    if (visiting.has(cacheKey)) return "#CYCLE!";
    if (sheetName && !sheetLookup.has(String(sheetName).trim().toLowerCase())) return "#REF!";
    const raw = getRawCell(sheetName, ref);
    if (raw === undefined || raw === "") {
      cache.set(cacheKey, "");
      return "";
    }
    if (!raw.startsWith("=")) {
      const trimmed = raw.trim();
      if (trimmed.toUpperCase() === "TRUE") { cache.set(cacheKey, true); return true; }
      if (trimmed.toUpperCase() === "FALSE") { cache.set(cacheKey, false); return false; }
      const num = Number(trimmed);
      const val = trimmed !== "" && Number.isFinite(num) && !/^0[0-9]/.test(trimmed) ? num : raw;
      cache.set(cacheKey, val);
      return val;
    }
    visiting.add(cacheKey);
    let result;
    try {
      const toks = tokenizeFormula(raw.slice(1).trim());
      if (!toks) result = "#ERR!";
      else {
        const ast = parseFormulaAst(toks);
        result = ast ? evalNode(ast, sheetName) : "";
      }
    } catch {
      result = "#ERR!";
    }
    visiting.delete(cacheKey);
    cache.set(cacheKey, result);
    return result;
  }

  function evalRangeMatrix(node, curSheet) {
    if (!node) return null;
    if (node.type === "range") {
      const targetSheet = node.sheet || curSheet;
      if (targetSheet && node.sheet && !sheetLookup.has(String(targetSheet).trim().toLowerCase())) return null;
      return expandRangeMatrix(node.start, node.end).map((row) => row.map((ref) => evalCell(ref, targetSheet)));
    }
    if (node.type === "cell") {
      return [[evalCell(node.ref, node.sheet || curSheet)]];
    }
    return [[evalNode(node, curSheet)]];
  }

  function collectArgValues(args, curSheet) {
    const vals = [];
    for (const arg of args) {
      if (arg.type === "range") {
        const targetSheet = arg.sheet || curSheet;
        for (const row of expandRangeMatrix(arg.start, arg.end)) {
          for (const ref of row) vals.push(evalCell(ref, targetSheet));
        }
      } else {
        vals.push(evalNode(arg, curSheet));
      }
    }
    return vals;
  }

  function collectNums(args, curSheet) {
    const nums = [];
    for (const arg of args) {
      if (arg.type === "range") {
        const targetSheet = arg.sheet || curSheet;
        for (const row of expandRangeMatrix(arg.start, arg.end)) {
          for (const ref of row) {
            const v = evalCell(ref, targetSheet);
            if (isFormulaError(v)) return v;
            if (v !== "" && v !== null && v !== undefined && typeof v !== "boolean") {
              const n = toNumStrict(v);
              if (Number.isFinite(n)) nums.push(n);
            }
          }
        }
      } else {
        const v = evalNode(arg, curSheet);
        if (isFormulaError(v)) return v;
        if (v !== "" && v !== null && v !== undefined) {
          const n = toNumStrict(v);
          if (Number.isFinite(n)) nums.push(n);
        }
      }
    }
    return nums;
  }

  function evalNode(node, curSheet) {
    if (!node) return "";
    if (node.type === "num" || node.type === "str" || node.type === "bool") return node.value;
    if (node.type === "ident") return "#NAME?";
    if (node.type === "cell") return evalCell(node.ref, node.sheet || curSheet);
    if (node.type === "range") return "#VALUE!";
    if (node.type === "unary") {
      const v = evalNode(node.arg, curSheet);
      if (isFormulaError(v)) return v;
      const n = toNumOrZero(v);
      if (!Number.isFinite(n)) return "#VALUE!";
      return node.op === "-" ? roundClean(-n) : roundClean(n);
    }
    if (node.type === "bin") {
      const lv = evalNode(node.left, curSheet);
      if (isFormulaError(lv)) return lv;
      const rv = evalNode(node.right, curSheet);
      if (isFormulaError(rv)) return rv;
      const op = node.op;
      if (op === "&") return String(lv ?? "") + String(rv ?? "");
      if (["=", "<>", "!=", "<", "<=", ">", ">="].includes(op)) {
        const ln = toNumStrict(lv);
        const rn = toNumStrict(rv);
        const bothNum = Number.isFinite(ln) && Number.isFinite(rn) && String(lv ?? "").trim() !== "" && String(rv ?? "").trim() !== "";
        const a = bothNum ? ln : String(lv ?? "").toLowerCase();
        const b = bothNum ? rn : String(rv ?? "").toLowerCase();
        if (op === "=") return a === b;
        if (op === "<>" || op === "!=") return a !== b;
        if (op === "<") return a < b;
        if (op === "<=") return a <= b;
        if (op === ">") return a > b;
        if (op === ">=") return a >= b;
      }
      const ln = toNumOrZero(lv);
      const rn = toNumOrZero(rv);
      if (!Number.isFinite(ln) || !Number.isFinite(rn)) return "#VALUE!";
      if (op === "+") return roundClean(ln + rn);
      if (op === "-") return roundClean(ln - rn);
      if (op === "*") return roundClean(ln * rn);
      if (op === "/") return rn === 0 ? "#DIV/0!" : roundClean(ln / rn);
      if (op === "^") {
        const p = Math.pow(ln, rn);
        return Number.isFinite(p) ? roundClean(p) : "#NUM!";
      }
      return "#ERR!";
    }
    if (node.type === "call") {
      const fn = node.name;
      const args = node.args;

      // Lazy / control-flow functions first
      if (fn === "IF") {
        const c = evalNode(args[0], curSheet);
        if (isFormulaError(c)) return c;
        return toBoolVal(c) ? (args[1] ? evalNode(args[1], curSheet) : true) : (args[2] ? evalNode(args[2], curSheet) : false);
      }
      if (fn === "IFERROR") {
        const v = args[0] ? evalNode(args[0], curSheet) : "";
        return isFormulaError(v) ? (args[1] ? evalNode(args[1], curSheet) : "") : v;
      }
      if (fn === "AND") {
        const vals = collectArgValues(args, curSheet);
        if (!vals.length) return "#VALUE!";
        for (const v of vals) {
          if (isFormulaError(v)) return v;
          if (!toBoolVal(v)) return false;
        }
        return true;
      }
      if (fn === "OR") {
        const vals = collectArgValues(args, curSheet);
        if (!vals.length) return "#VALUE!";
        for (const v of vals) {
          if (isFormulaError(v)) return v;
          if (toBoolVal(v)) return true;
        }
        return false;
      }
      if (fn === "NOT") {
        const v = evalNode(args[0], curSheet);
        if (isFormulaError(v)) return v;
        return !toBoolVal(v);
      }

      // Aggregation functions
      if (fn === "SUM") {
        const ns = collectNums(args, curSheet);
        if (typeof ns === "string") return ns;
        return roundClean(ns.reduce((a, b) => a + b, 0));
      }
      if (fn === "AVERAGE" || fn === "AVG") {
        const ns = collectNums(args, curSheet);
        if (typeof ns === "string") return ns;
        return ns.length ? roundClean(ns.reduce((a, b) => a + b, 0) / ns.length) : 0;
      }
      if (fn === "MIN") {
        const ns = collectNums(args, curSheet);
        if (typeof ns === "string") return ns;
        return ns.length ? Math.min(...ns) : 0;
      }
      if (fn === "MAX") {
        const ns = collectNums(args, curSheet);
        if (typeof ns === "string") return ns;
        return ns.length ? Math.max(...ns) : 0;
      }
      if (fn === "COUNT") {
        const ns = collectNums(args, curSheet);
        if (typeof ns === "string") return ns;
        return ns.length;
      }
      if (fn === "COUNTA") {
        const vals = collectArgValues(args, curSheet);
        let cnt = 0;
        for (const v of vals) {
          if (v !== "" && v !== null && v !== undefined) cnt++;
        }
        return cnt;
      }
      if (fn === "MEDIAN") {
        const ns = collectNums(args, curSheet);
        if (typeof ns === "string") return ns;
        if (!ns.length) return 0;
        const sorted = [...ns].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 === 1 ? sorted[mid] : roundClean((sorted[mid - 1] + sorted[mid]) / 2);
      }
      if (fn === "PRODUCT") {
        const ns = collectNums(args, curSheet);
        if (typeof ns === "string") return ns;
        return ns.length ? roundClean(ns.reduce((a, b) => a * b, 1)) : 0;
      }

      // Math functions
      if (fn === "ABS") {
        const v = evalNode(args[0], curSheet);
        if (isFormulaError(v)) return v;
        const n = toNumOrZero(v);
        return Number.isFinite(n) ? roundClean(Math.abs(n)) : "#VALUE!";
      }
      if (fn === "ROUND") {
        const v = evalNode(args[0], curSheet);
        if (isFormulaError(v)) return v;
        const n = toNumOrZero(v);
        const dv = args[1] ? evalNode(args[1], curSheet) : 0;
        if (isFormulaError(dv)) return dv;
        const d = Math.max(-6, Math.min(8, Math.trunc(toNumOrZero(dv) || 0)));
        if (!Number.isFinite(n)) return "#VALUE!";
        const p = Math.pow(10, d);
        return roundClean(Math.round(n * p) / p);
      }
      if (fn === "POWER") {
        const bv = evalNode(args[0], curSheet);
        const ev = evalNode(args[1], curSheet);
        if (isFormulaError(bv)) return bv;
        if (isFormulaError(ev)) return ev;
        const b = toNumOrZero(bv);
        const e = toNumOrZero(ev);
        if (!Number.isFinite(b) || !Number.isFinite(e)) return "#VALUE!";
        const res = Math.pow(b, e);
        return Number.isFinite(res) ? roundClean(res) : "#NUM!";
      }
      if (fn === "SQRT") {
        const v = evalNode(args[0], curSheet);
        if (isFormulaError(v)) return v;
        const n = toNumOrZero(v);
        if (!Number.isFinite(n)) return "#VALUE!";
        if (n < 0) return "#NUM!";
        return roundClean(Math.sqrt(n));
      }

      // Conditional range functions
      if (fn === "COUNTIF") {
        if (args.length < 2) return "#VALUE!";
        const mat = evalRangeMatrix(args[0], curSheet);
        if (!mat) return "#REF!";
        const crit = evalNode(args[1], curSheet);
        if (isFormulaError(crit)) return crit;
        let cnt = 0;
        for (const row of mat) {
          for (const val of row) {
            if (matchCriteria(val, crit)) cnt++;
          }
        }
        return cnt;
      }
      if (fn === "SUMIF") {
        if (args.length < 2) return "#VALUE!";
        const critMat = evalRangeMatrix(args[0], curSheet);
        if (!critMat) return "#REF!";
        const crit = evalNode(args[1], curSheet);
        if (isFormulaError(crit)) return crit;
        const sumMat = args[2] ? evalRangeMatrix(args[2], curSheet) : critMat;
        if (!sumMat) return "#REF!";
        const critFlat = critMat.flat();
        const sumFlat = sumMat.flat();
        let total = 0;
        for (let i = 0; i < critFlat.length; i++) {
          if (matchCriteria(critFlat[i], crit)) {
            const sv = sumFlat[i];
            if (isFormulaError(sv)) return sv;
            const n = toNumStrict(sv);
            if (Number.isFinite(n)) total += n;
          }
        }
        return roundClean(total);
      }

      // Text & Date functions
      if (fn === "CONCAT" || fn === "CONCATENATE") {
        const vals = collectArgValues(args, curSheet);
        for (const v of vals) if (isFormulaError(v)) return v;
        return vals.map((v) => String(v ?? "")).join("");
      }
      if (fn === "LEN") {
        const v = evalNode(args[0], curSheet);
        return isFormulaError(v) ? v : String(v ?? "").length;
      }
      if (fn === "UPPER") {
        const v = evalNode(args[0], curSheet);
        return isFormulaError(v) ? v : String(v ?? "").toUpperCase();
      }
      if (fn === "LOWER") {
        const v = evalNode(args[0], curSheet);
        return isFormulaError(v) ? v : String(v ?? "").toLowerCase();
      }
      if (fn === "TRIM") {
        const v = evalNode(args[0], curSheet);
        return isFormulaError(v) ? v : String(v ?? "").trim().replace(/\s+/g, " ");
      }
      if (fn === "LEFT") {
        const v = evalNode(args[0], curSheet);
        if (isFormulaError(v)) return v;
        const nv = args[1] !== undefined ? evalNode(args[1], curSheet) : 1;
        if (isFormulaError(nv)) return nv;
        const n = Math.trunc(toNumOrZero(nv));
        if (!Number.isFinite(n) || n < 0) return "#VALUE!";
        return String(v ?? "").slice(0, n);
      }
      if (fn === "RIGHT") {
        const v = evalNode(args[0], curSheet);
        if (isFormulaError(v)) return v;
        const nv = args[1] !== undefined ? evalNode(args[1], curSheet) : 1;
        if (isFormulaError(nv)) return nv;
        const n = Math.trunc(toNumOrZero(nv));
        if (!Number.isFinite(n) || n < 0) return "#VALUE!";
        const str = String(v ?? "");
        return n === 0 ? "" : str.slice(-n);
      }
      if (fn === "TODAY") {
        return new Date().toISOString().slice(0, 10);
      }

      // Lookup functions
      if (fn === "VLOOKUP") {
        if (args.length < 3) return "#VALUE!";
        const key = evalNode(args[0], curSheet);
        if (isFormulaError(key)) return key;
        const table = evalRangeMatrix(args[1], curSheet);
        if (!table || !table.length) return "#REF!";
        const colV = evalNode(args[2], curSheet);
        if (isFormulaError(colV)) return colV;
        const colIdx = Math.trunc(toNumStrict(colV));
        if (!Number.isFinite(colIdx) || colIdx < 1 || colIdx > table[0].length) return "#REF!";
        const approx = args[3] !== undefined ? toBoolVal(evalNode(args[3], curSheet)) : true;
        const kn = toNumStrict(key);
        const keyIsNum = Number.isFinite(kn) && String(key ?? "").trim() !== "";

        if (!approx) {
          for (const row of table) {
            const first = row[0];
            if (keyIsNum) {
              const fn0 = toNumStrict(first);
              if (Number.isFinite(fn0) && fn0 === kn) return row[colIdx - 1] ?? "";
            } else if (String(first ?? "").trim().toLowerCase() === String(key ?? "").trim().toLowerCase()) {
              return row[colIdx - 1] ?? "";
            }
          }
          return "#N/A";
        }
        let best = null;
        for (const row of table) {
          const first = row[0];
          if (keyIsNum) {
            const fn0 = toNumStrict(first);
            if (Number.isFinite(fn0) && fn0 <= kn) best = row[colIdx - 1] ?? "";
          } else {
            const s0 = String(first ?? "").toLowerCase();
            if (s0 !== "" && s0 <= String(key ?? "").toLowerCase()) best = row[colIdx - 1] ?? "";
          }
        }
        return best !== null ? best : "#N/A";
      }

      if (fn === "INDEX") {
        if (args.length < 2) return "#VALUE!";
        const mat = evalRangeMatrix(args[0], curSheet);
        if (!mat || !mat.length) return "#REF!";
        const rv = evalNode(args[1], curSheet);
        if (isFormulaError(rv)) return rv;
        const rn = Math.trunc(toNumStrict(rv));
        if (!Number.isFinite(rn)) return "#VALUE!";
        let rIdx, cIdx;
        if (args[2] === undefined) {
          if (mat.length === 1 && mat[0].length > 1) {
            rIdx = 0;
            cIdx = rn - 1;
          } else {
            rIdx = rn - 1;
            cIdx = 0;
          }
        } else {
          const cv = evalNode(args[2], curSheet);
          if (isFormulaError(cv)) return cv;
          const cn = Math.trunc(toNumStrict(cv));
          if (!Number.isFinite(cn)) return "#VALUE!";
          rIdx = rn - 1;
          cIdx = cn - 1;
        }
        if (rIdx < 0 || rIdx >= mat.length || cIdx < 0 || cIdx >= mat[0].length) return "#REF!";
        return mat[rIdx][cIdx] ?? "";
      }

      if (fn === "MATCH") {
        if (args.length < 2) return "#VALUE!";
        const key = evalNode(args[0], curSheet);
        if (isFormulaError(key)) return key;
        const mat = evalRangeMatrix(args[1], curSheet);
        if (!mat || !mat.length) return "#N/A";
        if (mat.length > 1 && mat[0].length > 1) return "#N/A";
        const vec = mat.length === 1 ? mat[0] : mat.map((r) => r[0]);
        const mtv = args[2] !== undefined ? evalNode(args[2], curSheet) : 1;
        if (isFormulaError(mtv)) return mtv;
        const mt = Math.trunc(toNumOrZero(mtv));
        const kn = toNumStrict(key);
        const keyIsNum = Number.isFinite(kn) && String(key ?? "").trim() !== "";
        const keyStr = String(key ?? "").trim();

        if (mt === 0) {
          const hasWild = !keyIsNum && /[*?]/.test(keyStr);
          const re = hasWild ? wildcardToRegex(keyStr) : null;
          for (let i = 0; i < vec.length; i++) {
            const v = vec[i];
            if (keyIsNum) {
              const vn = toNumStrict(v);
              if (Number.isFinite(vn) && vn === kn) return i + 1;
            } else if (re ? re.test(String(v ?? "")) : String(v ?? "").trim().toLowerCase() === keyStr.toLowerCase()) {
              return i + 1;
            }
          }
          return "#N/A";
        }
        let bestIdx = -1;
        for (let i = 0; i < vec.length; i++) {
          const v = vec[i];
          if (v === "" || v === null || v === undefined) continue;
          if (keyIsNum) {
            const vn = toNumStrict(v);
            if (!Number.isFinite(vn)) continue;
            if (mt > 0 ? vn <= kn : vn >= kn) bestIdx = i;
          } else {
            const vs = String(v).toLowerCase();
            if (mt > 0 ? vs <= keyStr.toLowerCase() : vs >= keyStr.toLowerCase()) bestIdx = i;
          }
        }
        return bestIdx >= 0 ? bestIdx + 1 : "#N/A";
      }

      return "#NAME?";
    }
    return "#ERR!";
  }

  const evaluated = {};
  for (const key of Object.keys(primaryCells)) {
    const val = evalCell(key, null);
    evaluated[key] = val === undefined || val === null ? "" : val;
  }
  return evaluated;
}

// ── OOXML Native .docx / .xlsx / .pptx Builders & Parsers ────────────────────

function buildDocxInlineRuns(text) {
  // Parse **bold**, *italic*, `code`, [label](url) into WordprocessingML <w:r> runs
  const runs = [];
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m;
  const s = String(text || "");
  while ((m = tokenRe.exec(s)) !== null) {
    if (m.index > last) {
      runs.push(`<w:r><w:t xml:space="preserve">${escapeXml(s.slice(last, m.index))}</w:t></w:r>`);
    }
    const tok = m[0];
    if (tok.startsWith("**") && tok.endsWith("**")) {
      runs.push(`<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(tok.slice(2, -2))}</w:t></w:r>`);
    } else if (tok.startsWith("*") && tok.endsWith("*")) {
      runs.push(`<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">${escapeXml(tok.slice(1, -1))}</w:t></w:r>`);
    } else if (tok.startsWith("`") && tok.endsWith("`")) {
      runs.push(`<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:fill="EEF2F6"/></w:rPr><w:t xml:space="preserve">${escapeXml(tok.slice(1, -1))}</w:t></w:r>`);
    } else {
      const lm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      const label = lm ? `${lm[1]} (${lm[2]})` : tok;
      runs.push(`<w:r><w:rPr><w:color w:val="1D4ED8"/><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${escapeXml(label)}</w:t></w:r>`);
    }
    last = m.index + tok.length;
  }
  if (last < s.length) {
    runs.push(`<w:r><w:t xml:space="preserve">${escapeXml(s.slice(last))}</w:t></w:r>`);
  }
  return runs.length ? runs.join("") : `<w:r><w:t></w:t></w:r>`;
}

export function buildDocxZip(doc, projectSlug) {
  const lines = String(doc.content_md || "").replace(/\r\n/g, "\n").split("\n");
  const bodyBlocks = [];
  let inCode = false;
  let codeLines = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();
    if (t.startsWith("```")) {
      if (inCode) {
        const codeText = codeLines.join("\n");
        for (const cl of codeText.split("\n")) {
          bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(cl)}</w:t></w:r></w:p>`);
        }
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      i++;
      continue;
    }
    if (inCode) {
      codeLines.push(raw);
      i++;
      continue;
    }
    // Markdown table block
    if (t.startsWith("|") && t.endsWith("|") && i + 1 < lines.length && /^\|[\s:-]+\|$/.test(lines[i + 1].trim())) {
      const tblLines = [];
      while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].trim().endsWith("|")) {
        tblLines.push(lines[i].trim());
        i++;
      }
      const rows = tblLines
        .filter((_, idx) => idx !== 1)
        .map((ln) => ln.slice(1, -1).split("|").map((c) => c.trim()));
      let tblXml = `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/></w:tblBorders></w:tblPr>`;
      rows.forEach((cells, rIdx) => {
        tblXml += `<w:tr>`;
        for (const cell of cells) {
          const shd = rIdx === 0 ? `<w:tcPr><w:shd w:val="clear" w:fill="F1F5F9"/></w:tcPr>` : "";
          const runs = rIdx === 0
            ? `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(cell)}</w:t></w:r>`
            : buildDocxInlineRuns(cell);
          tblXml += `<w:tc>${shd}<w:p>${runs}</w:p></w:tc>`;
        }
        tblXml += `</w:tr>`;
      });
      tblXml += `</w:tbl>`;
      bodyBlocks.push(tblXml);
      continue;
    }
    if (!t) {
      i++;
      continue;
    }
    if (t.startsWith("### ")) {
      bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr>${buildDocxInlineRuns(t.slice(4))}</w:p>`);
    } else if (t.startsWith("## ")) {
      bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${buildDocxInlineRuns(t.slice(3))}</w:p>`);
    } else if (t.startsWith("# ")) {
      bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${buildDocxInlineRuns(t.slice(2))}</w:p>`);
    } else if (t.startsWith("> ")) {
      bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr>${buildDocxInlineRuns(t.slice(2))}</w:p>`);
    } else if (/^[-*]\s+\[( |x|X)\]\s+/.test(t)) {
      const checked = /^[-*]\s+\[(x|X)\]/.test(t);
      const body = t.replace(/^[-*]\s+\[( |x|X)\]\s+/, "");
      bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="ListParagraph"/></w:pPr><w:r><w:t xml:space="preserve">${checked ? "[x] " : "[ ] "}</w:t></w:r>${buildDocxInlineRuns(body)}</w:p>`);
    } else if (t.startsWith("- ") || t.startsWith("* ")) {
      bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="ListParagraph"/></w:pPr><w:r><w:t xml:space="preserve">• </w:t></w:r>${buildDocxInlineRuns(t.slice(2))}</w:p>`);
    } else {
      bodyBlocks.push(`<w:p>${buildDocxInlineRuns(t)}</w:p>`);
    }
    i++;
  }
  if (!bodyBlocks.length) {
    bodyBlocks.push(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${escapeXml(doc.title || "AitherOne Document")}</w:t></w:r></w:p>`);
  }

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:color w:val="111827"/><w:sz w:val="22"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:before="280" w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr></w:pPr>
    <w:rPr><w:b/><w:color w:val="0F172A"/><w:sz w:val="40"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:before="220" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="1E293B"/><w:sz w:val="30"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:before="180" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="334155"/><w:sz w:val="25"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="ListParagraph">
    <w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:ind w:left="480"/><w:spacing w:after="80"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:ind w:left="480"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="3B82F6"/></w:pBdr></w:pPr>
    <w:rPr><w:i/><w:color w:val="475569"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Code">
    <w:name w:val="Code"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:shd w:val="clear" w:fill="F1F5F9"/><w:ind w:left="240"/><w:spacing w:after="40"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr>
  </w:style>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyBlocks.join("\n    ")}
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
  </w:body>
</w:document>`;

  return zipBuild([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rootRels },
    { name: "word/_rels/document.xml.rels", data: docRels },
    { name: "word/styles.xml", data: stylesXml },
    { name: "word/document.xml", data: documentXml }
  ]);
}

function extractParagraphTextFromXml(pXml) {
  const runs = [];
  const runRe = /<w:r\b(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/w:r>)/g;
  let rm;
  while ((rm = runRe.exec(pXml)) !== null) {
    const rBody = rm[1];
    if (!rBody) continue;
    const rPrMatch = /<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/.exec(rBody);
    const rPr = rPrMatch ? rPrMatch[1] : "";
    const isBold = /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>|<w:b\s*>/.test(rPr) && !/<w:b\s+w:val="(?:0|false|off)"/.test(rPr);
    const isItalic = /<w:i(?:\s+w:val="(?:1|true|on)")?\s*\/>|<w:i\s*>/.test(rPr) && !/<w:i\s+w:val="(?:0|false|off)"/.test(rPr);
    const isCode = /Consolas|Courier|JetBrains Mono|Menlo/i.test(rPr);

    let txt = "";
    const partRe = /<w:t\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)|<w:tab\s*\/>|<w:br\b[^>]*\/>/g;
    let pm;
    while ((pm = partRe.exec(rBody)) !== null) {
      if (pm[0].startsWith("<w:tab")) txt += "\t";
      else if (pm[0].startsWith("<w:br")) txt += "\n";
      else if (pm[1] !== undefined) txt += unescapeXml(pm[1]);
    }
    if (!txt) continue;
    if (isCode && !txt.includes("`")) runs.push(`\`${txt}\``);
    else if (isBold && isItalic) runs.push(`***${txt}***`);
    else if (isBold) runs.push(`**${txt}**`);
    else if (isItalic) runs.push(`*${txt}*`);
    else runs.push(txt);
  }
  return runs.join("");
}

export async function parseDocxToMarkdown(bytes) {
  const files = await zipRead(bytes);
  const docXml = zipGetText(files, "word/document.xml");
  if (!docXml) throw new Error("Invalid .docx archive: missing word/document.xml");

  const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(docXml);
  const body = bodyMatch ? bodyMatch[1] : docXml;

  // Walk top-level <w:p> and <w:tbl> elements cleanly
  const out = [];
  let inCode = false;
  let pos = 0;
  let paraCount = 0;

  while (pos < body.length) {
    const nextP = body.indexOf("<w:p", pos);
    const nextTbl = body.indexOf("<w:tbl", pos);
    let nextIdx = -1;
    let kind = "";
    if (nextP >= 0 && (nextTbl < 0 || nextP < nextTbl)) {
      const ch = body[nextP + 4];
      if (ch === ">" || ch === " " || ch === "/") { nextIdx = nextP; kind = "p"; }
      else { pos = nextP + 4; continue; }
    } else if (nextTbl >= 0) {
      const ch = body[nextTbl + 6];
      if (ch === ">" || ch === " ") { nextIdx = nextTbl; kind = "tbl"; }
      else { pos = nextTbl + 6; continue; }
    } else {
      break;
    }

    if (kind === "tbl") {
      if (inCode) { out.push("```"); inCode = false; }
      const endTbl = body.indexOf("</w:tbl>", nextIdx);
      if (endTbl < 0) break;
      const tblXml = body.slice(nextIdx, endTbl + 8);
      pos = endTbl + 8;
      const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      const tableRows = [];
      let trm;
      while ((trm = trRe.exec(tblXml)) !== null) {
        const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        const rowCells = [];
        let tcm;
        while ((tcm = tcRe.exec(trm[1])) !== null) {
          const cellText = extractParagraphTextFromXml(tcm[1]).replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
          rowCells.push(cellText);
        }
        if (rowCells.length) tableRows.push(rowCells);
      }
      if (tableRows.length) {
        const colCount = Math.max(...tableRows.map((r) => r.length));
        const pad = (r) => Array.from({ length: colCount }, (_, ci) => r[ci] || "");
        out.push(`| ${pad(tableRows[0]).join(" | ")} |`);
        out.push(`| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`);
        for (let ri = 1; ri < tableRows.length; ri++) {
          out.push(`| ${pad(tableRows[ri]).join(" | ")} |`);
        }
        out.push("");
        paraCount += tableRows.length;
      }
      continue;
    }

    // Handle <w:p .../> self-closing or <w:p ...>...</w:p>
    const openEnd = body.indexOf(">", nextIdx);
    if (openEnd < 0) break;
    if (body[openEnd - 1] === "/") {
      pos = openEnd + 1;
      continue;
    }
    const endP = body.indexOf("</w:p>", openEnd);
    if (endP < 0) break;
    const pXml = body.slice(nextIdx, endP + 6);
    pos = endP + 6;

    const styleMatch = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(pXml);
    const style = (styleMatch ? styleMatch[1] : "").toLowerCase();
    const hasNumPr = /<w:numPr\b/.test(pXml);
    const text = extractParagraphTextFromXml(pXml).trim();
    if (!text) continue;
    paraCount++;

    if (style === "code" || style === "macrotext") {
      if (!inCode) { out.push("```"); inCode = true; }
      out.push(text.replace(/^`|`$/g, ""));
      continue;
    }
    if (inCode) { out.push("```"); out.push(""); inCode = false; }

    if (style === "heading1" || style === "heading 1" || style === "title" || style === "1") {
      out.push(`# ${text.replace(/^\*\*|\*\*$/g, "")}`);
      out.push("");
    } else if (style === "heading2" || style === "heading 2" || style === "2") {
      out.push(`## ${text.replace(/^\*\*|\*\*$/g, "")}`);
      out.push("");
    } else if (style === "heading3" || style === "heading 3" || style === "3") {
      out.push(`### ${text.replace(/^\*\*|\*\*$/g, "")}`);
      out.push("");
    } else if (style === "quote" || style === "intensequote") {
      out.push(`> ${text}`);
      out.push("");
    } else if (hasNumPr || style.includes("list")) {
      const cleaned = text.replace(/^[•·\-*]\s+/, "");
      if (/^\[( |x|X)\]\s+/.test(cleaned)) out.push(`- ${cleaned}`);
      else out.push(`- ${cleaned}`);
    } else {
      out.push(text);
      out.push("");
    }
  }
  if (inCode) out.push("```");
  const md = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const h1Match = /^#\s+(.+)$/m.exec(md);
  return {
    markdown: md,
    inferredTitle: h1Match ? h1Match[1].trim().slice(0, 140) : "",
    paragraphCount: paraCount
  };
}

function sanitizeExcelTabName(raw, usedSet, fallbackIdx) {
  let clean = String(raw || `Sheet${fallbackIdx}`).replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || `Sheet${fallbackIdx}`;
  let candidate = clean;
  let n = 2;
  while (usedSet.has(candidate.toLowerCase())) {
    const suffix = ` (${n++})`;
    candidate = clean.slice(0, 31 - suffix.length) + suffix;
  }
  usedSet.add(candidate.toLowerCase());
  return candidate;
}

export function buildXlsxZip(workbook) {
  const tabs = Array.isArray(workbook.tabs) && workbook.tabs.length
    ? workbook.tabs
    : [{ name: "Sheet1", rows: workbook.rows || 14, cols: workbook.cols || 7, cells: workbook.cells || {}, styles: workbook.styles || {}, evaluated: workbook.evaluated || {} }];

  const sharedStrings = [];
  const sharedMap = new Map();
  const internString = (s) => {
    const str = String(s ?? "");
    if (sharedMap.has(str)) return sharedMap.get(str);
    const idx = sharedStrings.length;
    sharedStrings.push(str);
    sharedMap.set(str, idx);
    return idx;
  };

  // Predefined style indices in xl/styles.xml:
  // 0: normal, 1: bold, 2: currency, 3: bold+currency, 4: percent, 5: bold+percent, 6: number, 7: bold+number
  const styleIndexFor = (st) => {
    if (!st || typeof st !== "object") return 0;
    const b = st.bold ? 1 : 0;
    if (st.fmt === "currency") return 2 + b;
    if (st.fmt === "percent") return 4 + b;
    if (st.fmt === "number") return 6 + b;
    return b;
  };

  const usedNames = new Set();
  const sheetMeta = [];
  const entries = [];

  tabs.forEach((tab, idx) => {
    const sheetNum = idx + 1;
    const name = sanitizeExcelTabName(tab.name, usedNames, sheetNum);
    sheetMeta.push({ sheetNum, name, rId: `rId${sheetNum}` });

    const cells = tab.cells || {};
    const styles = tab.styles || {};
    const evaluated = tab.evaluated || {};
    // Collect occupied rows sorted numerically
    const byRow = new Map();
    for (const ref of Object.keys(cells)) {
      const parsed = parseCellRef(ref);
      if (!parsed) continue;
      if (!byRow.has(parsed.row)) byRow.set(parsed.row, []);
      byRow.get(parsed.row).push({ col: parsed.col, ref });
    }
    const rowNums = [...byRow.keys()].sort((a, b) => a - b);
    const rowsXml = [];
    for (const r of rowNums) {
      const cols = byRow.get(r).sort((a, b) => a.col - b.col);
      const cellXmls = [];
      for (const { ref } of cols) {
        const raw = String(cells[ref] ?? "");
        const val = evaluated[ref];
        const sIdx = styleIndexFor(styles[ref]);
        const sAttr = sIdx > 0 ? ` s="${sIdx}"` : "";
        if (raw.startsWith("=")) {
          const formulaBody = escapeXml(raw.slice(1));
          if (typeof val === "number" && Number.isFinite(val)) {
            cellXmls.push(`<c r="${ref}"${sAttr}><f>${formulaBody}</f><v>${val}</v></c>`);
          } else if (typeof val === "boolean") {
            cellXmls.push(`<c r="${ref}" t="b"${sAttr}><f>${formulaBody}</f><v>${val ? 1 : 0}</v></c>`);
          } else {
            cellXmls.push(`<c r="${ref}" t="str"${sAttr}><f>${formulaBody}</f><v>${escapeXml(val ?? "")}</v></c>`);
          }
        } else if (typeof val === "number" && Number.isFinite(val)) {
          cellXmls.push(`<c r="${ref}"${sAttr}><v>${val}</v></c>`);
        } else if (typeof val === "boolean") {
          cellXmls.push(`<c r="${ref}" t="b"${sAttr}><v>${val ? 1 : 0}</v></c>`);
        } else {
          const si = internString(raw);
          cellXmls.push(`<c r="${ref}" t="s"${sAttr}><v>${si}</v></c>`);
        }
      }
      rowsXml.push(`<row r="${r}">${cellXmls.join("")}</row>`);
    }

    const wsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowsXml.join("")}</sheetData>
</worksheet>`;
    entries.push({ name: `xl/worksheets/sheet${sheetNum}.xml`, data: wsXml });
  });

  const sstItems = sharedStrings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join("");
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sstItems}</sst>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="$#,##0.00"/>
    <numFmt numFmtId="165" formatCode="0.0%"/>
    <numFmt numFmtId="166" formatCode="#,##0.##"/>
  </numFmts>
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="166" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const sheetsTagXml = sheetMeta.map((m) => `<sheet name="${escapeXml(m.name)}" sheetId="${m.sheetNum}" r:id="${m.rId}"/>`).join("");
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsTagXml}</sheets>
</workbook>`;

  const styleRid = `rId${sheetMeta.length + 1}`;
  const strRid = `rId${sheetMeta.length + 2}`;
  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetMeta.map((m) => `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${m.sheetNum}.xml"/>`).join("\n  ")}
  <Relationship Id="${styleRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="${strRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  ${sheetMeta.map((m) => `<Override PartName="/xl/worksheets/sheet${m.sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("\n  ")}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  return zipBuild([
    { name: "[Content_Types].xml", data: contentTypesXml },
    { name: "_rels/.rels", data: rootRelsXml },
    { name: "xl/workbook.xml", data: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", data: wbRelsXml },
    { name: "xl/styles.xml", data: stylesXml },
    { name: "xl/sharedStrings.xml", data: sharedStringsXml },
    ...entries
  ]);
}

export async function parseXlsxToSheet(bytes) {
  const files = await zipRead(bytes);
  const wbXml = zipGetText(files, "xl/workbook.xml");
  if (!wbXml) throw new Error("Invalid .xlsx archive: missing xl/workbook.xml");

  // Parse sharedStrings.xml
  const sharedStrings = [];
  const ssXml = zipGetText(files, "xl/sharedStrings.xml");
  if (ssXml) {
    const siRe = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
    let sim;
    while ((sim = siRe.exec(ssXml)) !== null) {
      let text = "";
      if (sim[1]) {
        const tRe = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
        let tm;
        while ((tm = tRe.exec(sim[1])) !== null) {
          if (tm[1] !== undefined) text += unescapeXml(tm[1]);
        }
      }
      sharedStrings.push(text);
    }
  }

  // Parse workbook rels
  const relMap = new Map();
  const relsXml = zipGetText(files, "xl/_rels/workbook.xml.rels") || "";
  const relRe = /<Relationship\b[^>]*>/g;
  let relm;
  while ((relm = relRe.exec(relsXml)) !== null) {
    const idM = /Id="([^"]+)"/.exec(relm[0]);
    const tgtM = /Target="([^"]+)"/.exec(relm[0]);
    if (idM && tgtM) {
      let target = tgtM[1].replace(/^\/+/, "");
      if (!target.startsWith("xl/")) target = `xl/${target}`;
      relMap.set(idM[1], target);
    }
  }

  // Enumerate sheets in workbook order
  const sheetDefs = [];
  const shRe = /<sheet\b[^>]*>/g;
  let shm;
  while ((shm = shRe.exec(wbXml)) !== null) {
    const nameM = /name="([^"]+)"/.exec(shm[0]);
    const ridM = /r:id="([^"]+)"/.exec(shm[0]);
    const name = nameM ? unescapeXml(nameM[1]) : `Sheet${sheetDefs.length + 1}`;
    const path = (ridM && relMap.get(ridM[1])) || `xl/worksheets/sheet${sheetDefs.length + 1}.xml`;
    sheetDefs.push({ name, path });
  }
  if (!sheetDefs.length) {
    for (const k of [...files.keys()].sort()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) {
        sheetDefs.push({ name: `Sheet${sheetDefs.length + 1}`, path: k });
      }
    }
  }
  if (!sheetDefs.length) throw new Error("Invalid .xlsx archive: no worksheets found");

  const tabs = [];
  for (let idx = 0; idx < Math.min(12, sheetDefs.length); idx++) {
    const def = sheetDefs[idx];
    const wsXml = zipGetText(files, def.path);
    if (!wsXml) continue;
    const cells = {};
    let maxRow = 14;
    let maxCol = 7;
    const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let cellCount = 0;
    while ((cm = cRe.exec(wsXml)) !== null && cellCount < 1500) {
      const attrs = cm[1];
      const inner = cm[2];
      if (!inner) continue;
      const refM = /\br="([A-Z]{1,2}[1-9][0-9]{0,2})"/i.exec(attrs);
      if (!refM) continue;
      const ref = refM[1].toUpperCase();
      const parsed = parseCellRef(ref);
      if (!parsed) continue;
      const tM = /\bt="([^"]+)"/.exec(attrs);
      const t = tM ? tM[1] : "";

      const fM = /<f\b[^>]*?(?:\/>|>([\s\S]*?)<\/f>)/.exec(inner);
      const vM = /<v\b[^>]*?(?:\/>|>([\s\S]*?)<\/v>)/.exec(inner);
      let val = "";
      if (fM && fM[1] && fM[1].trim() !== "") {
        val = `=${unescapeXml(fM[1].trim())}`;
      } else if (t === "s" && vM && vM[1] !== undefined) {
        const sIdx = Number(vM[1].trim());
        val = Number.isFinite(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
      } else if (t === "inlineStr") {
        let txt = "";
        const itRe = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
        let itm;
        while ((itm = itRe.exec(inner)) !== null) {
          if (itm[1] !== undefined) txt += unescapeXml(itm[1]);
        }
        val = txt;
      } else if (t === "b" && vM && vM[1] !== undefined) {
        val = vM[1].trim() === "1" ? "TRUE" : "FALSE";
      } else if (vM && vM[1] !== undefined) {
        val = unescapeXml(vM[1]);
      }

      if (val !== "") {
        cells[ref] = String(val).slice(0, 500);
        maxRow = Math.max(maxRow, Math.min(100, parsed.row + 2));
        maxCol = Math.max(maxCol, Math.min(26, parsed.col + 2));
        cellCount++;
      }
    }
    tabs.push({
      id: `tab_${idx + 1}`,
      name: String(def.name || `Sheet${idx + 1}`).slice(0, 31),
      rows: maxRow,
      cols: maxCol,
      cells,
      styles: {}
    });
  }

  if (!tabs.length) throw new Error("No readable worksheet data found in .xlsx");
  return tabs;
}

export function buildPptxZip(deck, mediaResolverMap = new Map()) {
  const slides = Array.isArray(deck.slides) && deck.slides.length
    ? deck.slides
    : [{ id: "s1", layout: "title", title: deck.title || "Presentation", subtitle: "", bullets: [], notes: "" }];

  const palettes = {
    obsidian: { bg: "07080B", card: "0F121A", border: "242B3D", accent: "5FA8FF", text: "E6EAF2", muted: "939DB3" },
    cobalt:   { bg: "060B16", card: "0D1629", border: "254070", accent: "60A5FA", text: "E6EAF2", muted: "94A3B8" },
    emerald:  { bg: "06100D", card: "0C1C17", border: "1D4D3D", accent: "38D39F", text: "E6F4EF", muted: "8DB5A7" },
    amber:    { bg: "100C06", card: "1A140B", border: "543E1A", accent: "F0B44C", text: "F5EFE6", muted: "B8A890" }
  };
  const pal = palettes[deck.theme || "obsidian"] || palettes.obsidian;

  const makeTextBox = (id, name, x, y, cx, cy, paragraphsXml, opts = {}) => {
    const fill = opts.fill ? `<a:solidFill><a:srgbClr val="${opts.fill}"/></a:solidFill>` : `<a:noFill/>`;
    const ln = opts.border ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${opts.border}"/></a:solidFill></a:ln>` : `<a:ln><a:noFill/></a:ln>`;
    const anchor = opts.vAlign || "t";
    return `<p:sp>
      <p:nvSpPr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr>
        <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
        <a:prstGeom prst="${opts.round ? "roundRect" : "rect"}"><a:avLst/></a:prstGeom>
        ${fill}${ln}
      </p:spPr>
      <p:txBody>
        <a:bodyPr wrap="square" lIns="140000" tIns="100000" rIns="140000" bIns="100000" anchor="${anchor}"/>
        <a:lstStyle/>
        ${paragraphsXml || `<a:p><a:endParaRPr lang="en-US"/></a:p>`}
      </p:txBody>
    </p:sp>`;
  };

  const makePara = (text, { size = 1800, bold = false, color = pal.text, align = "l", font = "Calibri", bullet = false, spaceAfter = 100 } = {}) => {
    const bu = bullet ? `<a:buChar char="•"/>` : `<a:buNone/>`;
    const ind = bullet ? ` marL="285750" indent="-228600"` : "";
    return `<a:p><a:pPr algn="${align}"${ind}><a:spcAft><a:spcPts val="${spaceAfter}"/></a:spcAft>${bu}</a:pPr><a:r><a:rPr lang="en-US" sz="${size}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${font}"/></a:rPr><a:t>${escapeXml(text)}</a:t></a:r></a:p>`;
  };

  const entries = [];
  const extraContentTypes = [];
  const mediaExts = new Set();
  const presRels = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`
  ];
  const slideIdLst = [];
  let mediaCounter = 0;

  slides.forEach((s, idx) => {
    const slideNum = idx + 1;
    const layout = normalizeSlideLayout(s.layout, idx);
    const bullets = Array.isArray(s.bullets) ? s.bullets : [];
    const shapes = [];
    const slideRels = [
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`
    ];
    let shapeId = 2;

    // Kicker
    shapes.push(
      makeTextBox(
        shapeId++,
        "Kicker",
        640000,
        360000,
        10912000,
        380000,
        makePara(`${String(deck.title || "AitherOne").toUpperCase()}  ·  SLIDE ${slideNum} / ${slides.length}`, {
          size: 1100,
          bold: true,
          color: pal.accent,
          font: "Consolas",
          align: layout === "title" ? "ctr" : "l"
        })
      )
    );

    if (layout === "title") {
      shapes.push(
        makeTextBox(
          shapeId++,
          "Title",
          900000,
          1900000,
          10392000,
          1400000,
          makePara(s.title || `Slide ${slideNum}`, { size: 4400, bold: true, color: pal.text, align: "ctr" }),
          { vAlign: "ctr" }
        )
      );
      if (s.subtitle) {
        shapes.push(
          makeTextBox(
            shapeId++,
            "Subtitle",
            1200000,
            3450000,
            9792000,
            900000,
            makePara(s.subtitle, { size: 2200, color: pal.muted, align: "ctr" }),
            { vAlign: "t" }
          )
        );
      }
      if (bullets.length) {
        shapes.push(
          makeTextBox(
            shapeId++,
            "FooterTagline",
            1200000,
            4800000,
            9792000,
            900000,
            bullets.map((b) => makePara(b, { size: 1500, color: pal.accent, align: "ctr", font: "Consolas" })).join("")
          )
        );
      }
    } else {
      // Standard header (Title + optional Subtitle)
      shapes.push(
        makeTextBox(
          shapeId++,
          "Title",
          640000,
          820000,
          10912000,
          820000,
          makePara(s.title || `Slide ${slideNum}`, { size: 3200, bold: true, color: pal.text })
        )
      );
      if (s.subtitle) {
        shapes.push(
          makeTextBox(
            shapeId++,
            "Subtitle",
            640000,
            1620000,
            10912000,
            520000,
            makePara(s.subtitle, { size: 1700, color: pal.muted })
          )
        );
      }

      const bodyY = s.subtitle ? 2260000 : 1850000;
      const bodyH = 6858000 - bodyY - 460000;

      if (layout === "two-column") {
        const half = Math.ceil(bullets.length / 2);
        const leftItems = bullets.slice(0, half);
        const rightItems = bullets.slice(half);
        shapes.push(
          makeTextBox(
            shapeId++,
            "LeftColumn",
            640000,
            bodyY,
            5280000,
            bodyH,
            leftItems.map((b) => makePara(b, { size: 1700, bullet: true, spaceAfter: 160 })).join(""),
            { fill: pal.card, border: pal.border, round: true }
          )
        );
        shapes.push(
          makeTextBox(
            shapeId++,
            "RightColumn",
            6272000,
            bodyY,
            5280000,
            bodyH,
            rightItems.map((b) => makePara(b, { size: 1700, bullet: true, spaceAfter: 160 })).join(""),
            { fill: pal.card, border: pal.border, round: true }
          )
        );
      } else if (layout === "metrics") {
        const cards = bullets.slice(0, 4);
        const count = Math.max(1, cards.length);
        const gap = 220000;
        const cardW = Math.floor((10912000 - gap * (count - 1)) / count);
        cards.forEach((item, ci) => {
          const parts = item.includes("|") ? item.split("|") : item.includes("—") ? item.split("—") : [item, ""];
          const val = (parts[0] || "").trim();
          const cap = parts.slice(1).join(" ").trim();
          const pXml = makePara(val, { size: 2600, bold: true, color: pal.accent, align: "ctr", font: "Consolas", spaceAfter: 140 }) +
            (cap ? makePara(cap, { size: 1450, color: pal.muted, align: "ctr" }) : "");
          shapes.push(
            makeTextBox(
              shapeId++,
              `Metric${ci + 1}`,
              640000 + ci * (cardW + gap),
              bodyY + 260000,
              cardW,
              Math.min(2800000, bodyH - 260000),
              pXml,
              { fill: pal.card, border: pal.border, round: true, vAlign: "ctr" }
            )
          );
        });
      } else if (layout === "code") {
        const codeStr = s.code || bullets.join("\n") || "// code snippet";
        const codeLines = codeStr.replace(/\r\n/g, "\n").split("\n").slice(0, 22);
        const codeXml = codeLines.map((ln) => makePara(ln || " ", { size: 1400, color: "38D39F", font: "Consolas", spaceAfter: 40 })).join("");
        shapes.push(
          makeTextBox(shapeId++, "CodeBlock", 640000, bodyY, 10912000, bodyH, codeXml, {
            fill: "05070B",
            border: pal.border,
            round: true
          })
        );
      } else if (layout === "image-right") {
        shapes.push(
          makeTextBox(
            shapeId++,
            "LeftBullets",
            640000,
            bodyY,
            5600000,
            bodyH,
            bullets.map((b) => makePara(b, { size: 1800, bullet: true, spaceAfter: 160 })).join("")
          )
        );
        const mediaEntry = s.image_url ? mediaResolverMap.get(s.image_url) : null;
        if (mediaEntry && mediaEntry.bytes && mediaEntry.ext) {
          mediaCounter++;
          const imgFilename = `image${mediaCounter}.${mediaEntry.ext}`;
          mediaExts.add(mediaEntry.ext);
          entries.push({ name: `ppt/media/${imgFilename}`, data: mediaEntry.bytes });
          const imgRid = `rId${slideRels.length + 1}`;
          slideRels.push(
            `<Relationship Id="${imgRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${imgFilename}"/>`
          );
          shapes.push(`<p:pic>
            <p:nvPicPr><p:cNvPr id="${shapeId++}" name="SlideImage"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="${imgRid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
            <p:spPr><a:xfrm><a:off x="6520000" y="${bodyY}"/><a:ext cx="5032000" cy="${bodyH}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
          </p:pic>`);
        } else {
          shapes.push(
            makeTextBox(
              shapeId++,
              "ImagePlaceholder",
              6520000,
              bodyY,
              5032000,
              bodyH,
              makePara(s.image_url ? `Image: ${s.image_url}` : "Visual Media Slot", { size: 1400, color: pal.muted, align: "ctr", font: "Consolas" }),
              { fill: pal.card, border: pal.border, round: true, vAlign: "ctr" }
            )
          );
        }
      } else {
        // Default bullets layout
        shapes.push(
          makeTextBox(
            shapeId++,
            "Bullets",
            640000,
            bodyY,
            10912000,
            bodyH,
            bullets.map((b) => makePara(b, { size: 2000, bullet: true, spaceAfter: 180 })).join("")
          )
        );
      }
    }

    // Speaker notes slide if notes present
    if (s.notes && String(s.notes).trim()) {
      const notesRid = `rId${slideRels.length + 1}`;
      slideRels.push(
        `<Relationship Id="${notesRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${slideNum}.xml"/>`
      );
      extraContentTypes.push(
        `<Override PartName="/ppt/notesSlides/notesSlide${slideNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
      );
      entries.push({
        name: `ppt/notesSlides/notesSlide${slideNum}.xml`,
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
    ${makeTextBox(2, "Notes", 685800, 685800, 5486400, 7772400, makePara(s.notes, { size: 1400, color: "111827" }))}
  </p:spTree></p:cSld>
</p:notes>`
      });
      entries.push({
        name: `ppt/notesSlides/_rels/notesSlide${slideNum}.xml.rels`,
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${slideNum}.xml"/>
</Relationships>`
      });
    }

    const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${pal.bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      ${shapes.join("\n      ")}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;

    entries.push({ name: `ppt/slides/slide${slideNum}.xml`, data: slideXml });
    entries.push({
      name: `ppt/slides/_rels/slide${slideNum}.xml.rels`,
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slideRels.join("")}</Relationships>`
    });

    const pRid = `rId${slideNum + 1}`;
    presRels.push(
      `<Relationship Id="${pRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${slideNum}.xml"/>`
    );
    slideIdLst.push(`<p:sldId id="${255 + slideNum}" r:id="${pRid}"/>`);
    extraContentTypes.push(
      `<Override PartName="/ppt/slides/slide${slideNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    );
  });

  const mediaMimeMap = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
  const mediaDefaults = [...mediaExts].map((ext) => `<Default Extension="${ext}" ContentType="${mediaMimeMap[ext] || "application/octet-stream"}"/>`).join("\n  ");

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${mediaDefaults}
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${extraContentTypes.join("\n  ")}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`;

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${slideIdLst.join("")}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`;

  const presentationRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${presRels.join("\n  ")}
</Relationships>`;

  const slideMasterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`;

  const slideMasterRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`;

  const slideLayoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;

  const slideLayoutRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`;

  const themeXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Aitherium Obsidian">
  <a:themeElements>
    <a:clrScheme name="Obsidian">
      <a:dk1><a:srgbClr val="07080B"/></a:dk1><a:lt1><a:srgbClr val="E6EAF2"/></a:lt1>
      <a:dk2><a:srgbClr val="0C0E13"/></a:dk2><a:lt2><a:srgbClr val="939DB3"/></a:lt2>
      <a:accent1><a:srgbClr val="5FA8FF"/></a:accent1><a:accent2><a:srgbClr val="38D39F"/></a:accent2>
      <a:accent3><a:srgbClr val="F0B44C"/></a:accent3><a:accent4><a:srgbClr val="F26D6D"/></a:accent4>
      <a:accent5><a:srgbClr val="A78BFA"/></a:accent5><a:accent6><a:srgbClr val="38BDF8"/></a:accent6>
      <a:hlink><a:srgbClr val="5FA8FF"/></a:hlink><a:folHlink><a:srgbClr val="939DB3"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Obsidian">
      <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Obsidian">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;

  return zipBuild([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rootRels },
    { name: "ppt/presentation.xml", data: presentationXml },
    { name: "ppt/_rels/presentation.xml.rels", data: presentationRels },
    { name: "ppt/slideMasters/slideMaster1.xml", data: slideMasterXml },
    { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: slideMasterRels },
    { name: "ppt/slideLayouts/slideLayout1.xml", data: slideLayoutXml },
    { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: slideLayoutRels },
    { name: "ppt/theme/theme1.xml", data: themeXml },
    ...entries
  ]);
}

function markdownToBasicHtml(md) {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inList = false;
  let inCode = false;
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith("```")) {
      if (inList) { out.push("</ul>"); inList = false; }
      if (inCode) { out.push("</code></pre>"); inCode = false; }
      else { out.push("<pre><code>"); inCode = true; }
      continue;
    }
    if (inCode) {
      out.push(escapeHtml(line));
      continue;
    }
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
        .replace(/\*(.+?)\*/g, "<em>$1</em>")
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
    } else if (t.startsWith("> ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<blockquote>${fmt(t.slice(2))}</blockquote>`);
    } else if (t.startsWith("- ") || t.startsWith("* ")) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${fmt(t.slice(2))}</li>`);
    } else {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<p>${fmt(t)}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  if (inCode) out.push("</code></pre>");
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
  blockquote { border-left: 3px solid #3B82F6; margin-left: 0; padding-left: 12px; color: #475569; }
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
  let rowsXml = "";
  for (let r = 1; r <= rowsCount; r++) {
    let cellsXml = "";
    for (let c = 0; c < colsCount; c++) {
      const ref = `${colIndexToLetters(c)}${r}`;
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
    .map((s, i) => {
      const layout = normalizeSlideLayout(s.layout, i);
      const bullets = Array.isArray(s.bullets) ? s.bullets : [];
      let bodyHtml = "";
      if (layout === "code") {
        bodyHtml = `<pre class="code-box"><code>${escapeHtml(s.code || bullets.join("\n"))}</code></pre>`;
      } else if (layout === "image-right") {
        bodyHtml = `<div class="split-img"><ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>${
          s.image_url ? `<img src="${escapeHtml(s.image_url)}" alt="${escapeHtml(s.title || "Slide visual")}">` : `<div class="img-ph">Visual Slot</div>`
        }</div>`;
      } else if (layout === "metrics") {
        bodyHtml = `<div class="metrics-grid">${bullets
          .map((b) => {
            const p = b.includes("|") ? b.split("|") : [b, ""];
            return `<div class="metric-card"><strong>${escapeHtml(p[0].trim())}</strong><span>${escapeHtml(p.slice(1).join(" ").trim())}</span></div>`;
          })
          .join("")}</div>`;
      } else if (layout === "two-column") {
        bodyHtml = `<ul class="two-col">${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`;
      } else if (bullets.length) {
        bodyHtml = `<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`;
      }
      return `<section class="slide layout-${escapeHtml(layout)}" data-idx="${i}">
  <div class="slide-kicker">AitherOne Slides · ${escapeHtml(deck.title)} · ${i + 1} / ${slides.length}</div>
  <h1>${escapeHtml(s.title || `Slide ${i + 1}`)}</h1>
  ${s.subtitle ? `<p class="sub">${escapeHtml(s.subtitle)}</p>` : ""}
  ${bodyHtml}
  ${s.notes ? `<div class="notes">Speaker Notes: ${escapeHtml(s.notes)}</div>` : ""}
</section>`;
    })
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
  .slide.layout-title { text-align: center; align-items: center; }
  .slide-kicker { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 12px; color: ${palette.accent}; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 18px; }
  h1 { font-size: 46px; line-height: 1.15; margin: 0 0 14px; }
  .sub { font-size: 22px; color: #939DB3; margin: 0 0 28px; }
  ul { font-size: 22px; line-height: 1.6; max-width: 960px; }
  ul.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px 28px; list-style: none; padding: 0; max-width: 1080px; }
  ul.two-col li { border: 1px solid #202532; border-radius: 6px; padding: 18px; background: rgba(255,255,255,0.03); }
  .metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 18px; width: 100%; max-width: 1080px; }
  .metric-card { border: 1px solid #202532; border-radius: 6px; padding: 24px; background: rgba(255,255,255,0.03); }
  .metric-card strong { display: block; font-family: "JetBrains Mono", monospace; font-size: 32px; color: ${palette.accent}; margin-bottom: 8px; }
  .metric-card span { color: #939DB3; font-size: 16px; }
  .split-img { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 32px; align-items: center; }
  .split-img img { max-width: 100%; max-height: 440px; border-radius: 6px; border: 1px solid #202532; object-fit: contain; }
  .code-box { background: #05070B; border: 1px solid #202532; border-radius: 6px; padding: 24px; font-family: "JetBrains Mono", monospace; font-size: 16px; color: #38D39F; overflow-x: auto; white-space: pre; }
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
      `CREATE INDEX IF NOT EXISTS idx_one_slides_proj ON aitherone_slides(project_slug, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS one_media (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        filename TEXT NOT NULL DEFAULT '',
        content_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        data_b64 TEXT NOT NULL,
        uploaded_by TEXT NOT NULL DEFAULT 'system',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_one_media_proj ON one_media(project_slug, created_at DESC)`
    ];
    for (const sql of stmts) {
      await env.DB.prepare(sql).run();
    }
    // Additive migrations for existing aitherone_sheets D1 tables (backward-compatible)
    for (const alterSql of [
      `ALTER TABLE aitherone_sheets ADD COLUMN tabs_json TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE aitherone_sheets ADD COLUMN styles_json TEXT NOT NULL DEFAULT '{}'`
    ]) {
      try {
        await env.DB.prepare(alterSql).run();
      } catch {
        // Column already exists
      }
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
  let effectiveVis = "public";
  let groupKind = "community";
  try {
    project = await env.DB.prepare(`SELECT id, slug, name, visibility FROM projects WHERE slug = ? LIMIT 1`)
      .bind(slug)
      .first();
  } catch {
    project = null;
  }

  if (project) {
    effectiveVis = project.visibility === "hidden" ? "private" : (project.visibility || "public");
    try {
      const pMeta = await env.DB.prepare(`SELECT group_kind FROM projects WHERE id = ? LIMIT 1`).bind(project.id).first();
      if (pMeta && pMeta.group_kind) groupKind = String(pMeta.group_kind).toLowerCase();
    } catch {}
    if (groupKind !== "family") {
      try {
        const wm = await env.DB.prepare(`SELECT group_kind FROM project_world_meta WHERE project_id = ? LIMIT 1`).bind(project.id).first();
        if (wm && wm.group_kind) groupKind = String(wm.group_kind).toLowerCase();
      } catch {}
    }
    if (groupKind === "family") {
      effectiveVis = "private";
    } else if (effectiveVis !== "private") {
      try {
        const pp = await env.DB.prepare(`SELECT visibility FROM project_privacy WHERE project_id = ? LIMIT 1`).bind(project.id).first();
        if (pp && (pp.visibility === "private" || pp.visibility === "hidden")) effectiveVis = "private";
      } catch {}
    }
  }

  if (project && effectiveVis === "private") {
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
    visibility: effectiveVis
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

const ALLOWED_MEDIA_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_MEDIA_BYTES = 750 * 1024; // 750 KB
const MAX_OOXML_IMPORT_BYTES = 4 * 1024 * 1024; // 4 MB

function normalizeSlideLayout(rawLayout, idx = 0) {
  const s = String(rawLayout || "").trim().toLowerCase();
  if (s === "two-col" || s === "two-column") return "two-column";
  if (s === "metric" || s === "metrics") return "metrics";
  if (s === "title" || s === "bullets" || s === "image-right" || s === "code") return s;
  if (s === "quote") return "title";
  return idx === 0 ? "title" : "bullets";
}

function sanitizeMediaUrl(raw) {
  const s = String(raw || "").trim().slice(0, 500);
  if (!s) return "";
  if (s.startsWith("/api/one/media/") && /^\/api\/one\/media\/[a-zA-Z0-9_-]+$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return "";
}

function normalizeSlidesArray(rawSlides) {
  const arr = Array.isArray(rawSlides) ? rawSlides : [];
  return arr.slice(0, 60).map((s, idx) => ({
    id: String((s && s.id) || `s${idx + 1}`).slice(0, 40),
    layout: normalizeSlideLayout(s && s.layout, idx),
    title: String((s && s.title) || `Slide ${idx + 1}`).slice(0, 180),
    subtitle: String((s && s.subtitle) || "").slice(0, 320),
    bullets: Array.isArray(s && s.bullets)
      ? s.bullets.slice(0, 12).map((b) => String(b ?? "").slice(0, 320)).filter(Boolean)
      : [],
    image_url: sanitizeMediaUrl(s && s.image_url),
    code: String((s && s.code) || "").slice(0, 4000),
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

function sanitizeSheetStyles(rawStyles) {
  const clean = {};
  if (!rawStyles || typeof rawStyles !== "object") return clean;
  const validFmt = new Set(["", "currency", "percent", "number"]);
  const validAlign = new Set(["", "left", "center", "right"]);
  const validBg = new Set(["", "accent", "ok", "warn", "bad", "muted"]);
  let count = 0;
  for (const [k, st] of Object.entries(rawStyles)) {
    if (count >= 1500) break;
    const key = String(k || "").toUpperCase().trim();
    if (!/^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(key) || !st || typeof st !== "object") continue;
    const out = {};
    if (st.bold) out.bold = true;
    if (validFmt.has(String(st.fmt || "")) && st.fmt) out.fmt = String(st.fmt);
    if (validAlign.has(String(st.align || "")) && st.align) out.align = String(st.align);
    if (validBg.has(String(st.bg || "")) && st.bg) out.bg = String(st.bg);
    if (Object.keys(out).length) {
      clean[key] = out;
      count++;
    }
  }
  return clean;
}

function normalizeSheetTabs(rawTabs, fallbackRows = 16, fallbackCols = 8, fallbackCells = {}, fallbackStyles = {}) {
  const arr = Array.isArray(rawTabs) && rawTabs.length
    ? rawTabs.slice(0, 12)
    : [{ id: "tab_1", name: "Sheet1", rows: fallbackRows, cols: fallbackCols, cells: fallbackCells, styles: fallbackStyles }];
  return arr.map((t, idx) => ({
    id: String((t && t.id) || `tab_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || `tab_${idx + 1}`,
    name: String((t && t.name) || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || `Sheet${idx + 1}`,
    rows: Math.max(4, Math.min(100, Number((t && t.rows) || fallbackRows || 16) || 16)),
    cols: Math.max(2, Math.min(26, Number((t && t.cols) || fallbackCols || 8) || 8)),
    cells: sanitizeSheetCells((t && t.cells) || {}),
    styles: sanitizeSheetStyles((t && t.styles) || {})
  }));
}

function evaluateWorkbookTabs(tabs) {
  const extraSheets = {};
  for (const t of tabs) {
    extraSheets[String(t.name || "Sheet1").trim().toLowerCase()] = t.cells || {};
  }
  return tabs.map((t) => ({
    ...t,
    evaluated: evaluateSheetCells(t.cells || {}, extraSheets)
  }));
}

function parseSheetRowToWorkbook(row) {
  const flatCells = parseJsonSafe(row.cells_json, {});
  const flatStyles = parseJsonSafe(row.styles_json || "{}", {});
  const rawTabs = row.tabs_json ? parseJsonSafe(row.tabs_json, null) : null;
  const baseTabs = normalizeSheetTabs(
    Array.isArray(rawTabs) && rawTabs.length ? rawTabs : null,
    Number(row.rows_count || 16),
    Number(row.cols_count || 8),
    flatCells,
    flatStyles
  );
  // Keep primary tab mirrored cleanly with top-level cells/rows/cols
  const tabs = evaluateWorkbookTabs(baseTabs);
  const primary = tabs[0];
  return {
    id: row.id,
    project_slug: row.project_slug,
    title: row.title,
    description: row.description,
    icon: row.icon,
    rows: primary.rows,
    cols: primary.cols,
    cells: primary.cells,
    styles: primary.styles,
    evaluated: primary.evaluated,
    tabs,
    tab_count: tabs.length,
    owner_id: row.owner_id,
    updated_by: row.updated_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function readBinaryUpload(req, url, readJson, maxBytes) {
  const ct = String(req.headers.get("content-type") || "").toLowerCase();
  const baseCt = ct.split(";")[0].trim();
  const meta = {
    project: url.searchParams.get("project") || "",
    title: url.searchParams.get("title") || "",
    filename: url.searchParams.get("filename") || "",
    doc_id: url.searchParams.get("doc_id") || "",
    sheet_id: url.searchParams.get("sheet_id") || "",
    contentType: baseCt
  };

  if (baseCt === "multipart/form-data") {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!file || typeof file === "string") return { ok: false, status: 400, code: "bad_request", message: "Missing multipart file field." };
    const buf = new Uint8Array(await file.arrayBuffer());
    meta.project = String(fd.get("project") || meta.project || "").trim();
    meta.title = String(fd.get("title") || meta.title || "").trim();
    meta.doc_id = String(fd.get("doc_id") || meta.doc_id || "").trim();
    meta.sheet_id = String(fd.get("sheet_id") || meta.sheet_id || "").trim();
    meta.filename = String(file.name || meta.filename || "").slice(0, 160);
    meta.contentType = String(file.type || "").split(";")[0].trim().toLowerCase();
    if (buf.byteLength === 0) return { ok: false, status: 400, code: "bad_request", message: "Uploaded file is empty." };
    if (buf.byteLength > maxBytes) return { ok: false, status: 413, code: "payload_too_large", message: `File exceeds ${Math.round(maxBytes / 1024)} KB limit.` };
    return { ok: true, bytes: buf, meta };
  }

  if (baseCt === "application/json") {
    const maxJsonChars = Math.ceil((maxBytes * 4) / 3) + 8192;
    const rawText = typeof req.text === "function" ? await req.text() : JSON.stringify(await readJson(req));
    if (rawText.length > maxJsonChars) {
      return { ok: false, status: 413, code: "payload_too_large", message: `Payload exceeds ${Math.round(maxBytes / 1024)} KB limit.` };
    }
    let body;
    try {
      body = JSON.parse(rawText || "{}");
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not object");
    } catch {
      return { ok: false, status: 400, code: "bad_json", message: "Body must be a JSON object." };
    }
    meta.project = String((body && body.project) || meta.project || "").trim();
    meta.title = String((body && body.title) || meta.title || "").trim();
    meta.doc_id = String((body && body.doc_id) || meta.doc_id || "").trim();
    meta.sheet_id = String((body && body.sheet_id) || meta.sheet_id || "").trim();
    meta.filename = String((body && body.filename) || meta.filename || "").slice(0, 160);
    let rawB64 = String((body && body.data_b64) || "").trim();
    let declaredType = String((body && body.content_type) || "").split(";")[0].trim().toLowerCase();
    const dataUrlM = /^data:([^;]+);base64,(.+)$/i.exec(rawB64);
    if (dataUrlM) {
      if (!declaredType) declaredType = dataUrlM[1].trim().toLowerCase();
      rawB64 = dataUrlM[2];
    }
    meta.contentType = declaredType;
    if (!rawB64) return { ok: false, status: 400, code: "bad_request", message: "Missing data_b64 payload." };
    if (rawB64.length > Math.ceil((maxBytes * 4) / 3) + 128) {
      return { ok: false, status: 413, code: "payload_too_large", message: `Payload exceeds ${Math.round(maxBytes / 1024)} KB limit.` };
    }
    let bytes;
    try {
      bytes = base64ToBytes(rawB64);
    } catch {
      return { ok: false, status: 400, code: "bad_request", message: "Invalid base64 encoding." };
    }
    if (bytes.byteLength === 0) return { ok: false, status: 400, code: "bad_request", message: "Uploaded file is empty." };
    if (bytes.byteLength > maxBytes) return { ok: false, status: 413, code: "payload_too_large", message: `File exceeds ${Math.round(maxBytes / 1024)} KB limit.` };
    return { ok: true, bytes, meta };
  }

  // Raw binary request body
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength === 0) return { ok: false, status: 400, code: "bad_request", message: "Uploaded binary body is empty." };
  if (buf.byteLength > maxBytes) return { ok: false, status: 413, code: "payload_too_large", message: `File exceeds ${Math.round(maxBytes / 1024)} KB limit.` };
  return { ok: true, bytes: buf, meta };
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

  // POST /api/one/media?project=... (strict png/jpeg/webp/gif <= 750 KB into one_media D1)
  if (p === "/api/one/media") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const user = await resolveUser();
    const upload = await readBinaryUpload(req, url, readJson, MAX_MEDIA_BYTES);
    if (!upload.ok) return errorResponse(upload.status, upload.code, upload.message);
    const acc = await resolveProjectAccess(env, upload.meta.project || url.searchParams.get("project") || "openaw", user, {
      requireWrite: true,
      isSiteAdmin
    });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);

    const mime = String(upload.meta.contentType || "").toLowerCase();
    if (!ALLOWED_MEDIA_MIMES.has(mime)) {
      return errorResponse(415, "unsupported_media_type", "Only image/png, image/jpeg, image/webp, and image/gif uploads are allowed.");
    }
    // Reject obvious HTML/SVG/XML polyglots disguised as raster images
    const headAscii = new TextDecoder("latin1").decode(upload.bytes.subarray(0, 64)).trimStart().toLowerCase();
    if (headAscii.startsWith("<svg") || headAscii.startsWith("<html") || headAscii.startsWith("<!doctype") || headAscii.startsWith("<script") || headAscii.startsWith("<?xml")) {
      return errorResponse(415, "unsupported_media_type", "Active markup payloads are rejected.");
    }

    const id = makeId("med");
    const ts = nowIso();
    const actor = String(user.login || user.id);
    const filename = String(upload.meta.filename || `${id}.${mime.split("/")[1]}`).replace(/[^\w.\- ]+/g, "_").slice(0, 120);
    const dataB64 = bytesToBase64(upload.bytes);
    await env.DB.prepare(
      `INSERT INTO one_media (id, project_slug, filename, content_type, byte_size, data_b64, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, acc.slug, filename, mime, upload.bytes.byteLength, dataB64, actor, ts)
      .run();

    return json(
      {
        ok: true,
        media: {
          id,
          project_slug: acc.slug,
          filename,
          content_type: mime,
          byte_size: upload.bytes.byteLength,
          url: `/api/one/media/${id}`,
          uploaded_by: actor,
          created_at: ts
        }
      },
      201
    );
  }

  // GET /api/one/media/:id
  const mediaMatch = /^\/api\/one\/media\/([^/]+)$/.exec(p);
  if (mediaMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const mediaId = decodeURIComponent(mediaMatch[1]);
    const row = await env.DB.prepare(
      `SELECT id, project_slug, filename, content_type, byte_size, data_b64, created_at FROM one_media WHERE id = ? LIMIT 1`
    )
      .bind(mediaId)
      .first();
    if (!row) return errorResponse(404, "not_found", "Media asset not found");
    const acc = await resolveProjectAccess(env, row.project_slug, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    if (!ALLOWED_MEDIA_MIMES.has(String(row.content_type || "").toLowerCase())) {
      return errorResponse(415, "unsupported_media_type", "Invalid stored media type");
    }
    const bytes = base64ToBytes(row.data_b64);
    const cacheScope = acc.visibility === "private" ? "private" : "public";
    return new Response(m === "HEAD" ? null : bytes, {
      status: 200,
      headers: {
        "content-type": row.content_type,
        "content-length": String(bytes.byteLength),
        "cache-control": `${cacheScope}, max-age=31536000, immutable`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'"
      }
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

  // POST /api/one/docs/import/docx — Import a native OOXML .docx binary into an AitherOne Doc
  if (p === "/api/one/docs/import/docx") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const user = await resolveUser();
    const upload = await readBinaryUpload(req, url, readJson, MAX_OOXML_IMPORT_BYTES);
    if (!upload.ok) return errorResponse(upload.status, upload.code, upload.message);
    const acc = await resolveProjectAccess(env, upload.meta.project || url.searchParams.get("project") || "openaw", user, {
      requireWrite: true,
      isSiteAdmin
    });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);

    let parsed;
    try {
      parsed = await parseDocxToMarkdown(upload.bytes);
    } catch (err) {
      return errorResponse(400, "invalid_docx", String((err && err.message) || "Unable to parse .docx archive."));
    }

    const contentMd = String(parsed.markdown || "").slice(0, 200000);
    const filenameBase = String(upload.meta.filename || "").replace(/\.docx$/i, "").trim();
    const title = String(upload.meta.title || parsed.inferredTitle || filenameBase || "Imported Word Document").trim().slice(0, 160);
    const ts = nowIso();
    const actor = String(user.login || user.id);

    // Optional update of existing doc if doc_id provided
    if (upload.meta.doc_id) {
      const existingDoc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`)
        .bind(upload.meta.doc_id, upload.meta.doc_id)
        .first();
      if (!existingDoc) return errorResponse(404, "not_found", "Target document not found");
      const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(existingDoc.project_id).first().catch(() => null);
      const targetAcc = await resolveProjectAccess(env, (projRow && projRow.slug) || existingDoc.project_id, user, {
        requireWrite: true,
        isSiteAdmin
      });
      if (!targetAcc.ok) return errorResponse(targetAcc.status, targetAcc.code, targetAcc.message);
      const nextVersion = Number(existingDoc.version || 1) + 1;
      await env.DB.prepare(`UPDATE workspace_docs SET title = ?, content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?`)
        .bind(title || existingDoc.title, contentMd, nextVersion, actor, ts, existingDoc.id)
        .run();
      await env.DB.prepare(
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Imported from .docx', ?)`
      )
        .bind(makeId("rev"), existingDoc.id, existingDoc.project_id, nextVersion, title || existingDoc.title, contentMd, actor, ts)
        .run();
      return json({
        ok: true,
        imported_from: "docx",
        paragraph_count: parsed.paragraphCount,
        doc: { ...existingDoc, project_slug: targetAcc.slug, title: title || existingDoc.title, content_md: contentMd, version: nextVersion, updated_by: actor, updated_at: ts }
      });
    }

    const id = makeId("doc");
    const slug = `${slugify(title)}-${id.slice(-4)}`;
    await env.DB.prepare(
      `INSERT INTO workspace_docs
       (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, '📄', ?, 0, NULL, 0, 1, ?, ?, ?, ?)`
    )
      .bind(id, acc.projectId, slug, title, contentMd, actor, actor, ts, ts)
      .run();
    await env.DB.prepare(
      `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
       VALUES (?, ?, ?, 1, ?, ?, ?, 'Imported from .docx', ?)`
    )
      .bind(makeId("rev"), id, acc.projectId, title, contentMd, actor, ts)
      .run();

    return json(
      {
        ok: true,
        imported_from: "docx",
        paragraph_count: parsed.paragraphCount,
        doc: { id, project_slug: acc.slug, slug, title, icon: "📄", content_md: contentMd, version: 1, created_by: actor, updated_by: actor, created_at: ts, updated_at: ts }
      },
      201
    );
  }

  // /api/one/docs/:id/export/docx (Native OOXML Word .docx binary ZIP export)
  const expDocxMatch = /^\/api\/one\/docs\/([^/]+)\/export\/docx$/.exec(p);
  if (expDocxMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const docId = decodeURIComponent(expDocxMatch[1]);
    const doc = await env.DB.prepare(`SELECT * FROM workspace_docs WHERE id = ? OR slug = ? LIMIT 1`).bind(docId, docId).first();
    if (!doc) return errorResponse(404, "not_found", "Document not found");
    const projRow = await env.DB.prepare(`SELECT slug FROM projects WHERE id = ? LIMIT 1`).bind(doc.project_id).first().catch(() => null);
    const acc = await resolveProjectAccess(env, (projRow && projRow.slug) || doc.project_id, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const zipBytes = buildDocxZip(doc, acc.slug);
    return new Response(m === "HEAD" ? null : zipBytes, {
      status: 200,
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-length": String(zipBytes.byteLength),
        "content-disposition": `attachment; filename="${slugify(doc.slug || doc.title)}.docx"`
      }
    });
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
              d.title AS doc_title, d.version AS doc_version, d.content_md AS doc_content_md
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
        env.DB.prepare(`SELECT id, version, title, content_md, edited_by, summary, created_at FROM workspace_doc_revisions WHERE doc_id = ? ORDER BY version DESC LIMIT 20`).bind(doc.id).all(),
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
        `SELECT id, project_slug, title, description, icon, rows_count, cols_count, cells_json, tabs_json, styles_json, owner_id, updated_by, created_at, updated_at
         FROM aitherone_sheets WHERE project_slug = ? ORDER BY updated_at DESC LIMIT 100`
      )
        .bind(acc.slug)
        .all();
      const sheets = ((rows && rows.results) || []).map((s) => {
        const cells = parseJsonSafe(s.cells_json, {});
        const tabs = s.tabs_json ? parseJsonSafe(s.tabs_json, null) : null;
        const tabCount = Array.isArray(tabs) && tabs.length ? tabs.length : 1;
        const totalCells = Array.isArray(tabs) && tabs.length
          ? tabs.reduce((sum, t) => sum + Object.keys((t && t.cells) || {}).length, 0)
          : Object.keys(cells).length;
        return {
          id: s.id,
          project_slug: s.project_slug,
          title: s.title,
          description: s.description,
          icon: s.icon,
          rows: Number(s.rows_count || 16),
          cols: Number(s.cols_count || 8),
          tab_count: tabCount,
          cell_count: totalCells,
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
      const rawCells = sanitizeSheetCells(body && body.cells);
      const rawStyles = sanitizeSheetStyles(body && body.styles);
      const tabs = normalizeSheetTabs(body && body.tabs, rowsCount, colsCount, rawCells, rawStyles);
      const evalTabs = evaluateWorkbookTabs(tabs);
      const primary = evalTabs[0];
      const id = makeId("sh");
      const ts = nowIso();
      const actor = String(user.login || user.id);
      const tabsToPersist = tabs.map(({ id: tid, name, rows: tr, cols: tc, cells: tcells, styles: tstyles }) => ({
        id: tid,
        name,
        rows: tr,
        cols: tc,
        cells: tcells,
        styles: tstyles
      }));
      await env.DB.prepare(
        `INSERT INTO aitherone_sheets (id, project_slug, title, description, icon, rows_count, cols_count, cells_json, tabs_json, styles_json, owner_id, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          acc.slug,
          title,
          description,
          icon,
          primary.rows,
          primary.cols,
          JSON.stringify(primary.cells),
          JSON.stringify(tabsToPersist),
          JSON.stringify(primary.styles),
          actor,
          actor,
          ts,
          ts
        )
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
            rows: primary.rows,
            cols: primary.cols,
            cells: primary.cells,
            styles: primary.styles,
            evaluated: primary.evaluated,
            tabs: evalTabs,
            tab_count: evalTabs.length,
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

  // POST /api/one/sheets/import/xlsx — Import native OOXML .xlsx workbook into AitherOne Sheets
  if (p === "/api/one/sheets/import/xlsx") {
    if (m !== "POST") return errorResponse(405, "method_not_allowed", "Use POST");
    const user = await resolveUser();
    const upload = await readBinaryUpload(req, url, readJson, MAX_OOXML_IMPORT_BYTES);
    if (!upload.ok) return errorResponse(upload.status, upload.code, upload.message);
    const acc = await resolveProjectAccess(env, upload.meta.project || url.searchParams.get("project") || "openaw", user, {
      requireWrite: true,
      isSiteAdmin
    });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);

    let parsedTabs;
    try {
      parsedTabs = await parseXlsxToSheet(upload.bytes);
    } catch (err) {
      return errorResponse(400, "invalid_xlsx", String((err && err.message) || "Unable to parse .xlsx archive."));
    }
    const tabs = normalizeSheetTabs(parsedTabs);
    const evalTabs = evaluateWorkbookTabs(tabs);
    const primary = evalTabs[0];
    const filenameBase = String(upload.meta.filename || "").replace(/\.xlsx$/i, "").trim();
    const title = String(upload.meta.title || filenameBase || "Imported Excel Workbook").trim().slice(0, 140);
    const ts = nowIso();
    const actor = String(user.login || user.id);

    if (upload.meta.sheet_id) {
      const existing = await env.DB.prepare(`SELECT * FROM aitherone_sheets WHERE id = ? LIMIT 1`).bind(upload.meta.sheet_id).first();
      if (!existing) return errorResponse(404, "not_found", "Target spreadsheet not found");
      const targetAcc = await resolveProjectAccess(env, existing.project_slug, user, { requireWrite: true, isSiteAdmin });
      if (!targetAcc.ok) return errorResponse(targetAcc.status, targetAcc.code, targetAcc.message);
      await env.DB.prepare(
        `UPDATE aitherone_sheets SET title = ?, rows_count = ?, cols_count = ?, cells_json = ?, tabs_json = ?, styles_json = ?, updated_by = ?, updated_at = ? WHERE id = ?`
      )
        .bind(title || existing.title, primary.rows, primary.cols, JSON.stringify(primary.cells), JSON.stringify(tabs), JSON.stringify(primary.styles), actor, ts, existing.id)
        .run();
      return json({
        ok: true,
        imported_from: "xlsx",
        tab_count: evalTabs.length,
        sheet: {
          id: existing.id,
          project_slug: existing.project_slug,
          title: title || existing.title,
          description: existing.description,
          icon: existing.icon,
          rows: primary.rows,
          cols: primary.cols,
          cells: primary.cells,
          styles: primary.styles,
          evaluated: primary.evaluated,
          tabs: evalTabs,
          tab_count: evalTabs.length,
          owner_id: existing.owner_id,
          updated_by: actor,
          created_at: existing.created_at,
          updated_at: ts
        }
      });
    }

    const id = makeId("sh");
    await env.DB.prepare(
      `INSERT INTO aitherone_sheets (id, project_slug, title, description, icon, rows_count, cols_count, cells_json, tabs_json, styles_json, owner_id, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, 'Imported from Excel (.xlsx)', '▦', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, acc.slug, title, primary.rows, primary.cols, JSON.stringify(primary.cells), JSON.stringify(tabs), JSON.stringify(primary.styles), actor, actor, ts, ts)
      .run();
    return json(
      {
        ok: true,
        imported_from: "xlsx",
        tab_count: evalTabs.length,
        sheet: {
          id,
          project_slug: acc.slug,
          title,
          description: "Imported from Excel (.xlsx)",
          icon: "▦",
          rows: primary.rows,
          cols: primary.cols,
          cells: primary.cells,
          styles: primary.styles,
          evaluated: primary.evaluated,
          tabs: evalTabs,
          tab_count: evalTabs.length,
          owner_id: actor,
          updated_by: actor,
          created_at: ts,
          updated_at: ts
        }
      },
      201
    );
  }

  // GET /api/one/sheets/:id/export/(csv|xls|xlsx)
  const shExpMatch = /^\/api\/one\/sheets\/([^/]+)\/export\/(csv|xls|xlsx)$/.exec(p);
  if (shExpMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const sheetId = decodeURIComponent(shExpMatch[1]);
    const fmt = shExpMatch[2];
    const row = await env.DB.prepare(`SELECT * FROM aitherone_sheets WHERE id = ? LIMIT 1`).bind(sheetId).first();
    if (!row) return errorResponse(404, "not_found", "Spreadsheet not found");
    const acc = await resolveProjectAccess(env, row.project_slug, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const wb = parseSheetRowToWorkbook(row);
    if (fmt === "xlsx") {
      const zipBytes = buildXlsxZip(wb);
      return new Response(m === "HEAD" ? null : zipBytes, {
        status: 200,
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-length": String(zipBytes.byteLength),
          "content-disposition": `attachment; filename="${slugify(row.title)}.xlsx"`
        }
      });
    }
    const tabIdxParam = Number(url.searchParams.get("tab") || 0);
    const targetTab = (Number.isInteger(tabIdxParam) && wb.tabs[tabIdxParam]) || wb.tabs[0];
    const sheetObj = {
      id: row.id,
      title: targetTab.name || row.title,
      rows: targetTab.rows,
      cols: targetTab.cols,
      cells: targetTab.cells
    };
    if (fmt === "xls") {
      const xml = renderSpreadsheetXml(sheetObj, targetTab.evaluated);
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
        line.push(escapeCsvCell(targetTab.evaluated[ref] ?? ""));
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
      const sheet = parseSheetRowToWorkbook(row);
      return json({ ok: true, sheet });
    }
    if (m === "PUT") {
      const acc = await resolveProjectAccess(env, row.project_slug, user, { requireWrite: true, isSiteAdmin });
      if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
      const body = await readJson(req);
      const title = String(body && body.title !== undefined ? body.title : row.title).trim().slice(0, 140) || row.title;
      const description = String(body && body.description !== undefined ? body.description : row.description).trim().slice(0, 400);
      const prevWb = parseSheetRowToWorkbook(row);
      let nextTabs;
      if (body && Array.isArray(body.tabs) && body.tabs.length) {
        nextTabs = normalizeSheetTabs(body.tabs, prevWb.rows, prevWb.cols);
      } else {
        // Legacy / partial cells update: update primary tab while preserving any extra tabs
        const baseTabs = prevWb.tabs.map(({ id: tid, name, rows: tr, cols: tc, cells: tcells, styles: tstyles }) => ({
          id: tid,
          name,
          rows: tr,
          cols: tc,
          cells: { ...tcells },
          styles: { ...tstyles }
        }));
        const tabIdx = body && Number.isInteger(body.tab_index) && baseTabs[body.tab_index] ? body.tab_index : 0;
        const target = baseTabs[tabIdx];
        if (body && body.rows) target.rows = Math.max(4, Math.min(100, Number(body.rows) || target.rows));
        if (body && body.cols) target.cols = Math.max(2, Math.min(26, Number(body.cols) || target.cols));
        if (body && body.merge_cells && typeof body.merge_cells === "object") {
          for (const [k, v] of Object.entries(body.merge_cells)) {
            const key = String(k || "").toUpperCase().trim();
            if (!/^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(key)) continue;
            const sVal = String(v ?? "").slice(0, 500);
            if (sVal === "") delete target.cells[key];
            else target.cells[key] = sVal;
          }
        } else if (body && body.cells && typeof body.cells === "object") {
          target.cells = sanitizeSheetCells(body.cells);
        }
        if (body && body.styles && typeof body.styles === "object") {
          target.styles = sanitizeSheetStyles(body.styles);
        }
        nextTabs = baseTabs;
      }

      const evalTabs = evaluateWorkbookTabs(nextTabs);
      const primary = evalTabs[0];
      const ts = nowIso();
      const actor = String(user.login || user.id);
      await env.DB.prepare(
        `UPDATE aitherone_sheets SET title = ?, description = ?, rows_count = ?, cols_count = ?, cells_json = ?, tabs_json = ?, styles_json = ?, updated_by = ?, updated_at = ? WHERE id = ?`
      )
        .bind(
          title,
          description,
          primary.rows,
          primary.cols,
          JSON.stringify(primary.cells),
          JSON.stringify(nextTabs),
          JSON.stringify(primary.styles),
          actor,
          ts,
          row.id
        )
        .run();
      return json({
        ok: true,
        sheet: {
          id: row.id,
          project_slug: row.project_slug,
          title,
          description,
          icon: row.icon,
          rows: primary.rows,
          cols: primary.cols,
          cells: primary.cells,
          styles: primary.styles,
          evaluated: primary.evaluated,
          tabs: evalTabs,
          tab_count: evalTabs.length,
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

  // GET /api/one/slides/:id/export/(html|pptx)
  const slExpMatch = /^\/api\/one\/slides\/([^/]+)\/export\/(html|pptx)$/.exec(p);
  if (slExpMatch && (m === "GET" || m === "HEAD")) {
    const user = await resolveUser();
    const deckId = decodeURIComponent(slExpMatch[1]);
    const fmt = slExpMatch[2];
    const row = await env.DB.prepare(`SELECT * FROM aitherone_slides WHERE id = ? LIMIT 1`).bind(deckId).first();
    if (!row) return errorResponse(404, "not_found", "Presentation deck not found");
    const acc = await resolveProjectAccess(env, row.project_slug, user, { isSiteAdmin });
    if (!acc.ok) return errorResponse(acc.status, acc.code, acc.message);
    const slides = normalizeSlidesArray(parseJsonSafe(row.slides_json, []));
    if (fmt === "pptx") {
      // Resolve any /api/one/media/:id images belonging to this workspace so they embed natively in ppt/media/
      const mediaMap = new Map();
      const extFromMime = { "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/webp": "webp" };
      for (const s of slides) {
        const mUrl = String(s.image_url || "");
        const mIdMatch = /^\/api\/one\/media\/([a-zA-Z0-9_-]+)$/.exec(mUrl);
        if (mIdMatch && !mediaMap.has(mUrl)) {
          const mRow = await env.DB.prepare(`SELECT project_slug, content_type, data_b64 FROM one_media WHERE id = ? LIMIT 1`)
            .bind(mIdMatch[1])
            .first()
            .catch(() => null);
          if (mRow && mRow.project_slug === row.project_slug && extFromMime[mRow.content_type]) {
            mediaMap.set(mUrl, { ext: extFromMime[mRow.content_type], bytes: base64ToBytes(mRow.data_b64) });
          }
        }
      }
      const zipBytes = buildPptxZip({ title: row.title, theme: row.theme || "obsidian", slides }, mediaMap);
      return new Response(m === "HEAD" ? null : zipBytes, {
        status: 200,
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "content-length": String(zipBytes.byteLength),
          "content-disposition": `attachment; filename="${slugify(row.title)}.pptx"`
        }
      });
    }
    const html = renderSlidesHtmlExport({
      title: row.title,
      theme: row.theme || "obsidian",
      slides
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
      const slides = normalizeSlidesArray(parseJsonSafe(row.slides_json, []));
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
              layout: { type: "string", enum: ["title", "bullets", "two-column", "metrics", "image-right", "code", "two-col", "metric", "quote"] },
              title: { type: "string" },
              subtitle: { type: "string" },
              bullets: { type: "array", items: { type: "string" } },
              image_url: { type: "string" },
              code: { type: "string" },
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
  "/api/one/media": {
    post: { summary: "Upload an image (png/jpeg/webp/gif, <= 750 KB) into AitherOne D1 media store" }
  },
  "/api/one/media/{id}": {
    get: { summary: "Fetch an uploaded AitherOne image with immutable caching" }
  },
  "/api/one/docs/{id}/export/doc": {
    get: { summary: "Export an AitherOne document as Word-compatible .doc" }
  },
  "/api/one/docs/{id}/export/docx": {
    get: { summary: "Export an AitherOne document as native OOXML Word .docx" }
  },
  "/api/one/docs/import/docx": {
    post: { summary: "Import a native OOXML Word .docx file into an AitherOne document" }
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
  "/api/one/sheets/{id}/export/xlsx": {
    get: { summary: "Export AitherOne multi-tab workbook with formulas as native OOXML Excel (.xlsx)" }
  },
  "/api/one/sheets/import/xlsx": {
    post: { summary: "Import a native OOXML Excel (.xlsx) workbook into AitherOne Sheets" }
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
  "/api/one/slides/{id}/export/pptx": {
    get: { summary: "Export an AitherOne presentation deck as native OOXML PowerPoint (.pptx)" }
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
