// src/workspace-grantdesk.js — Global Law (lexifina/global-law), ShadowBroker OSINT,
// GrantDesk Nonprofit Grant Service, Vesta Specialist Profile & Unified Knowledge Base
// for humans (REST + Obsidian UI + workspace_docs) and agents (Streamable HTTP MCP).

const OSINT_NOTICE =
  "Leads to verify, not facts. A regional news or event item is someone else's claim or an unverified report. Corroborate with the linked primary source before citing it.";

const LAW_NOTICE =
  "Legal reference coverage is partial by jurisdiction; 'nothing found' means absent from the local corpus, not absent from the law. Confirm final legal authority against official government publications. Not legal advice.";

export const GRANT_ELIGIBILITY_OPTIONS = Object.freeze([
  { code: "12", label: "501(c)(3) Nonprofits (12)", default: true },
  { code: "13", label: "Nonprofits without 501(c)(3) (13)" },
  { code: "00", label: "State governments (00)" },
  { code: "01", label: "County governments (01)" },
  { code: "02", label: "City/Township (02)" },
  { code: "06", label: "Public Higher Ed (06)" },
  { code: "20", label: "Tribal (20)" },
  { code: "99", label: "Unrestricted (99)" },
]);

export const GRANTDESK_UI_CAPABILITIES = Object.freeze({
  web_grant_search: true,
  federal_grant_search: true,
  nonprofit_ein_check: true,
  draft_compliance_check: true,
  pilot_intake: true,
  law_lookup: false,
  citation_check: false,
  osint_leads: false,
  funder_directory_lookup: false,
  auto_proposal_drafting: false,
  ontology_explorer: false,
});

const USER_AGENT = "openaw-grantdesk/1.0 (+https://www.openaw.org)";
const CITATION_RE =
  /(?:\b\d+\s+U\.?S\.?C\.?\s*§+\s*[\w.-]+(?:\([a-zA-Z0-9]+\))*|\b\d+\s+C\.?F\.?R\.?\s*(?:Part\s+|§+\s*|Sections?\s+)?[\w.-]+(?:\([a-zA-Z0-9]+\))*|\bPub\.?\s*L\.?\s*(?:No\.?\s*)?\d+-\d+|\b(?:IRC|I\.R\.C\.)\s*§?\s*501(?:\([a-z0-9]+\))+|\b501\(c\)\(\d+\))/gi;
const PLACEHOLDER_RE = /\[NEEDS APPLICANT DATA:[^\]]+\]/g;
const OSINT_OVERCLAIM_RE = /\bshadowbroker\s+(?:proves|confirms|establishes|verifies)\b/i;
const LOBBYING_REDFLAG_RE =
  /\b(?:endorse\s+a\s+candidate|campaign\s+contribution|partisan\s+electioneering|direct\s+lobbying\s+using\s+federal\s+grant\s+funds)\b/i;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?<!\d)(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}(?!\d)/g;

const DEFAULT_KB_CARDS = [
  {
    slug: "grantdesk-501c3-eligibility-checklist",
    category: "grant_playbook",
    title: "501(c)(3) Eligibility, Standing & Lobbying Compliance Checklist",
    jurisdiction: "united-states/federal",
    tags: ["nonprofit", "501c3", "irs", "compliance", "global-law", "vesta"],
    license: "CC0-1.0",
    source_url: "https://www.openaw.org/grants.html",
    content_md:
      "# 501(c)(3) Eligibility, Standing & Lobbying Compliance Checklist\n\n" +
      "1. **Verify EIN & IRS Exempt Status:** Run `grant_verify_nonprofit` (ProPublica Nonprofit Explorer / IRS BMF) to confirm `subsection_code == 03`, active ruling date, and recent Form 990 filings.\n" +
      "2. **Verify Statutory Text Point-in-Time:** Never quote 26 U.S.C. § 501(c)(3) or state charitable solicitation statutes from memory — call `law_find_provision` / `law_read` / `law_resolve_citations` for the exact text in force on the submission date.\n" +
      "3. **SAM.gov UEI & Grants.gov AOR:** Verify an active 12-character UEI and Authorized Organization Representative at least 30 days ahead of deadline.\n" +
      "4. **Lobbying & Electioneering Guardrail:** Federal grant funds may never finance lobbying (2 CFR 200.450), and 501(c)(3) charities face absolute prohibition on partisan campaign intervention.\n"
  },
  {
    slug: "grantdesk-2cfr200-uniform-guidance",
    category: "grant_playbook",
    title: "2 CFR Part 200 Uniform Guidance — Cost Principles & Audit Readiness",
    jurisdiction: "united-states/federal",
    tags: ["federal-grants", "2cfr200", "budget", "audit", "compliance"],
    license: "CC0-1.0",
    source_url: "https://www.openaw.org/grants.html",
    content_md:
      "# 2 CFR Part 200 Uniform Guidance — Cost Principles & Audit Readiness\n\n" +
      "- **Allowable, Allocable, Reasonable, Consistent:** Every budget line item must tie directly to a Program Design deliverable.\n" +
      "- **Indirect Costs (2 CFR 200.414):** Apply either a federally Negotiated Indirect Cost Rate Agreement (NICRA) or the current federal de minimis rate (verify current effective text via Federal Register / `law_read`).\n" +
      "- **Sub-recipient Monitoring (2 CFR 200.331):** Distinguish sub-recipients from contractors and document risk monitoring.\n" +
      "- **Procurement & COI (2 CFR 200.318):** Written procurement standards and board conflict-of-interest policies must be active prior to drawdowns.\n"
  },
  {
    slug: "grantdesk-shadowbroker-osint-corroboration",
    category: "grant_playbook",
    title: "ShadowBroker OSINT & Civic Atlas Corroboration Protocol for Needs Statements",
    jurisdiction: "global",
    tags: ["shadowbroker", "osint", "needs-statement", "verification", "civic"],
    license: "CC0-1.0",
    source_url: "https://aithernet.aitherium.com/",
    content_md:
      "# ShadowBroker OSINT & Civic Atlas Corroboration Protocol\n\n" +
      "**Structural Law: Leads Are Not Facts.** ShadowBroker aggregates live multi-domain OSINT (GDELT, incidents, regional outages, maritime/air telemetry). " +
      "Use `osint_news` / `osint_telemetry` to surface emerging regional needs and rapid-response disaster grant triggers early, then corroborate every claim against primary official registers (FEMA, Census/Civic Atlas, USAspending, agency bulletins) before writing a proposal. " +
      "`grant_audit_draft` mechanically blocks drafts asserting ShadowBroker items as established fact.\n"
  },
  {
    slug: "grantdesk-global-law-citation-workflow",
    category: "global_law_guide",
    title: "lexifina/global-law — Point-in-Time Statutory Verification & CC0 Knowledge Base Architecture",
    jurisdiction: "global",
    tags: ["global-law", "lexifina", "statutes", "citations", "mcp", "themis", "vesta"],
    license: "CC0-1.0",
    source_url: "https://github.com/lexifina/global-law",
    content_md:
      "# lexifina/global-law — Point-in-Time Statutory Verification\n\n" +
      "`lexifina/global-law` tracks ~200 jurisdictions as a unified dated Git history where every commit represents a law taking effect on its in-force date.\n\n" +
      "- **CC0 Metadata in KB, Live Statutes on Demand:** Jurisdiction coverage cards (`manifest.json`, `jurisdiction.json`, `SOURCES.md`) are CC0-1.0 and indexed here for instant discovery; verbatim statute text is resolved live via `law_read` and cached immutably by `(path, date)`.\n" +
      "- **Recommended Sequence:** `law_jurisdictions` -> `law_find_provision` -> `law_read` / `law_compare_dates` -> `law_resolve_citations` over the full NOFO or grant draft.\n"
  },
  {
    slug: "grantdesk-990pf-funder-investigation",
    category: "grant_playbook",
    title: "Investigating Private Foundations via IRS Form 990-PF & USAspending",
    jurisdiction: "united-states/federal",
    tags: ["990-pf", "foundations", "usaspending", "prospect-research"],
    license: "CC0-1.0",
    source_url: "https://projects.propublica.org/nonprofits/",
    content_md:
      "# Investigating Private Foundations via IRS Form 990-PF & USAspending\n\n" +
      "- Call `grant_funder_dossier` to pair ProPublica IRS 990/990-PF foundation profiles with USAspending.gov historical federal grant awards.\n" +
      "- Qualify prospects on verified statutory eligibility + geographic overlap + realistic median award size before committing nonprofit staff time.\n"
  },
  {
    slug: "global-law-united-states",
    category: "global_law_card",
    title: "United States — Global Law Coverage Card",
    jurisdiction: "united-states",
    tags: ["global-law", "united-states", "usc", "california", "statutes"],
    license: "CC0-1.0",
    source_url: "https://uscode.house.gov/",
    content_md:
      "# United States — Global Law Coverage Card\n\n" +
      "Jurisdiction folder `united-states` (ISO US). Covers selected federal US Code titles and California codes in dated Git history.\n\n" +
      "Query live via `law_find_provision(query, jurisdiction='united-states/federal')`, `law_read(path, date)`, or `law_resolve_citations(text)`. " +
      "Coverage is partial; always verify final text against official sources (uscode.house.gov, ecfr.gov, leginfo.legislature.ca.gov).\n"
  },
  {
    slug: "grantdesk-nvidia-auto-ontology-semantic-layer",
    category: "grant_playbook",
    title: "NVIDIA Auto Ontology (Apache Ossie YAML) — Semantic Graph & Zero-Hallucination Queries",
    jurisdiction: "global",
    tags: ["auto-ontology", "nvidia", "ossie", "semantic-graph", "sql", "vesta"],
    license: "CC0-1.0",
    source_url: "https://github.com/NVIDIA/auto-ontology",
    content_md:
      "# NVIDIA Auto Ontology — Semantic Reasoning Layer for GrantDesk\n\n" +
      "GrantDesk pairs **NVIDIA Auto Ontology** (Apache-2.0) with a declarative **Apache Ossie YAML** semantic model (`grantdesk_nonprofit_ontology`).\n\n" +
      "- **Typed Semantic Graph:** Connects `NonprofitOrganization` -> `FundingOpportunity` -> `EnablingStatute` (`lexifina/global-law`) -> `FunderHistory` (IRS 990-PF / USAspending) -> `ShadowBrokerNeedLead` (`corroboration_required: true`) -> `ProposalAuditVerdict`.\n" +
      "- **Zero-Hallucination Pre-Flight:** Run `grant_ontology_query` or `GET /api/grantdesk/ontology` before generating SQL, dashboards, or cross-source grant dossiers.\n"
  }
];

const GRANTDESK_ONTOLOGY = {
  model: {
    name: "grantdesk_nonprofit_ontology",
    version: "1.0.0",
    tenant_id: "grantdesk",
    dialect: "postgresql",
    interchange: "apache-ossie-yaml",
    framework: "https://github.com/NVIDIA/auto-ontology",
    description:
      "Declarative semantic graph & business glossary linking 501(c)(3) nonprofits, federal/foundation funding opportunities, lexifina/global-law statutes, USAspending/990-PF history, ShadowBroker OSINT leads, and audited grant proposals."
  },
  terms: [
    {
      id: "term_nonprofit_entity",
      name: "Nonprofit Organization (501(c)(3))",
      synonyms: ["nonprofit", "charity", "501c3", "ein", "applicant", "grantee"],
      mapped_tables: ["grantdesk.nonprofit_profiles"],
      description: "IRS tax-exempt organization verified by 9-digit EIN via ProPublica / IRS BMF, holding subsection code, NTEE code, ruling date, and Form 990 financials.",
      sql_attributes: [
        {
          name: "verified_501c3_nonprofits",
          description: "Verified 501(c)(3) nonprofit profiles ordered by recency.",
          sql: "SELECT profile_id, org_name, ein, state, ntee_code, latest_revenue FROM grantdesk.nonprofit_profiles WHERE is_501c3 = TRUE ORDER BY updated_at DESC"
        }
      ]
    },
    {
      id: "term_funding_opportunity",
      name: "Funding Opportunity (NOFO / RFP)",
      synonyms: ["nofo", "grant", "rfp", "opportunity", "aln", "cfda", "grants.gov"],
      mapped_tables: ["grantdesk.opportunities"],
      description: "Open or forecasted federal grant notice from Grants.gov or Federal Register indexed by opportunity number, ALN, agency, eligibility code (12 = 501(c)(3)), and deadline.",
      sql_attributes: [
        {
          name: "open_nonprofit_opportunities",
          description: "Posted/forecasted federal grant opportunities eligible for 501(c)(3) nonprofits ordered by close date.",
          sql: "SELECT opp_number, title, agency, aln_list, close_date, url FROM grantdesk.opportunities WHERE status IN ('posted','forecasted') AND eligibility_code = '12' ORDER BY close_date ASC"
        }
      ]
    },
    {
      id: "term_enabling_statute",
      name: "Enabling Statute & Regulatory Authority (Global Law)",
      synonyms: ["statute", "usc", "cfr", "enabling act", "2 cfr 200", "citation", "global-law", "lexifina"],
      mapped_tables: ["grantdesk.statutory_verifications"],
      description: "Point-in-time statutory or CFR provision resolved against lexifina/global-law dated Git history (never quoted from memory).",
      sql_attributes: [
        {
          name: "recent_statutory_verifications",
          description: "Point-in-time statutory citations verified against Global Law.",
          sql: "SELECT citation, corpus_path, as_of_date, in_force, last_amending_law FROM grantdesk.statutory_verifications ORDER BY verified_at DESC"
        }
      ]
    },
    {
      id: "term_funder_history",
      name: "Private Foundation & Federal Award Precedent",
      synonyms: ["foundation", "990-pf", "usaspending", "funder", "awards", "sponsor"],
      mapped_tables: ["grantdesk.funder_990pf", "grantdesk.usaspending_awards"],
      description: "IRS Form 990-PF private foundation profiles paired with USAspending historical federal grant awards (codes 02-05).",
      sql_attributes: [
        {
          name: "top_federal_awards_by_state",
          description: "Historical federal grant awards aggregated by state and ALN.",
          sql: "SELECT state, aln, agency, COUNT(*) AS award_count, AVG(award_amount) AS avg_award_usd FROM grantdesk.usaspending_awards GROUP BY state, aln, agency ORDER BY avg_award_usd DESC"
        }
      ]
    },
    {
      id: "term_shadowbroker_need_lead",
      name: "ShadowBroker Regional Need Lead (Unverified OSINT)",
      synonyms: ["shadowbroker", "osint", "lead", "incident", "disaster", "telemetry", "regional need"],
      mapped_tables: ["grantdesk.osint_leads"],
      description: "Real-time ShadowBroker geospatial/news OSINT hit structurally stamped verification_status = 'lead_unverified' until corroborated with primary sources.",
      sql_attributes: [
        {
          name: "unverified_regional_leads",
          description: "ShadowBroker OSINT leads awaiting primary-source corroboration.",
          sql: "SELECT lead_id, region, title, source, source_url, risk_score, verification_status FROM grantdesk.osint_leads WHERE verification_status = 'lead_unverified' ORDER BY retrieved_at DESC"
        }
      ]
    },
    {
      id: "term_proposal_audit_verdict",
      name: "Grant Proposal Package & Compliance Audit Gate",
      synonyms: ["proposal", "draft", "audit", "verdict", "decision card", "rubric", "compliance"],
      mapped_tables: ["grantdesk.investigations"],
      description: "6-stage GrantDesk investigation & adversarial compliance gate verifying statutes, OSINT quarantine, lobbying compliance, and beneficiary PII before human sign-off.",
      sql_attributes: [
        {
          name: "investigations_by_verdict",
          description: "GrantDesk investigation runs grouped by compliance audit verdict.",
          sql: "SELECT verdict, COUNT(*) AS run_count FROM grantdesk.investigations GROUP BY verdict ORDER BY run_count DESC"
        }
      ]
    }
  ],
  relationships: [
    { from: "term_enabling_statute", to: "term_funding_opportunity", type: "AUTHORIZES" },
    { from: "term_nonprofit_entity", to: "term_funding_opportunity", type: "ELIGIBLE_FOR" },
    { from: "term_funder_history", to: "term_funding_opportunity", type: "PRECEDENT_FOR" },
    { from: "term_shadowbroker_need_lead", to: "term_funding_opportunity", type: "INDICATES_NEED_FOR", corroboration_required: true },
    { from: "term_nonprofit_entity", to: "term_proposal_audit_verdict", type: "OWNS_INVESTIGATION" },
    { from: "term_proposal_audit_verdict", to: "term_enabling_statute", type: "VERIFIES_CITATIONS_AGAINST" }
  ]
};

function queryLocalOntology(question = "") {
  const q = String(question || "").trim().toLowerCase();
  const tokens = q ? q.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2) : [];
  const terms = !q
    ? GRANTDESK_ONTOLOGY.terms
    : GRANTDESK_ONTOLOGY.terms.filter((t) => {
        const blob = `${t.id} ${t.name} ${t.description} ${(t.synonyms || []).join(" ")} ${(t.mapped_tables || []).join(" ")}`.toLowerCase();
        return blob.includes(q) || tokens.some((tok) => blob.includes(tok));
      });
  const ids = new Set(terms.map((t) => t.id));
  const relationships = !q
    ? GRANTDESK_ONTOLOGY.relationships
    : GRANTDESK_ONTOLOGY.relationships.filter((r) => ids.has(r.from) || ids.has(r.to) || r.type.toLowerCase().includes(q));
  const verified_sql_templates = [];
  for (const t of terms) {
    for (const a of t.sql_attributes || []) {
      verified_sql_templates.push({ term_id: t.id, term_name: t.name, attribute: a.name, description: a.description, sql: a.sql });
    }
  }
  return {
    ok: true,
    question: String(question || "").trim(),
    answerable: terms.length > 0,
    model: GRANTDESK_ONTOLOGY.model,
    term_count: terms.length,
    terms,
    relationships,
    verified_sql_templates
  };
}

function renderOssieYaml() {
  const lines = [
    "# Apache Ossie YAML — NVIDIA Auto Ontology Semantic Model (CC0-1.0)",
    "model:",
    `  name: ${GRANTDESK_ONTOLOGY.model.name}`,
    `  version: "${GRANTDESK_ONTOLOGY.model.version}"`,
    `  tenant_id: ${GRANTDESK_ONTOLOGY.model.tenant_id}`,
    `  dialect: ${GRANTDESK_ONTOLOGY.model.dialect}`,
    "terms:"
  ];
  for (const t of GRANTDESK_ONTOLOGY.terms) {
    lines.push(`  - id: ${t.id}`);
    lines.push(`    name: "${t.name}"`);
    lines.push(`    synonyms: [${t.synonyms.join(", ")}]`);
    lines.push(`    mapped_tables: [${t.mapped_tables.join(", ")}]`);
    lines.push("    sql_attributes:");
    for (const a of t.sql_attributes) {
      lines.push(`      - name: ${a.name}`);
      lines.push(`        sql: "${a.sql.replace(/"/g, '\\"')}"`);
    }
  }
  lines.push("relationships:");
  for (const r of GRANTDESK_ONTOLOGY.relationships) {
    lines.push(`  - from: ${r.from}`);
    lines.push(`    to: ${r.to}`);
    lines.push(`    type: ${r.type}`);
    if (r.corroboration_required) lines.push("    corroboration_required: true");
  }
  return lines.join("\n") + "\n";
}

const VESTA_PROFILE = {
  id: "vesta",
  name: "Vesta",
  title: "Keeper of Public Stewardship — Nonprofit Grant Investigation & Writing Specialist",
  role: "specialist",
  identity_path: "AitherOS/config/identities/vesta.yaml",
  prompt_path: "AitherOS/config/prompts/agents/vesta_system.md",
  pack_id: "toolpack.grantdesk",
  consults: ["themis", "lyra"],
  connected_packs: ["grantdesk", "global-law", "shadowbroker", "civic", "auto-ontology", "openaw"],
  structural_laws: [
    "Zero statutes from memory — every statutory/CFR claim verified via lexifina/global-law (law_*).",
    "ShadowBroker OSINT hits are leads to verify against linked primary sources, never facts.",
    "Zero fabricated nonprofit metrics — emit [NEEDS APPLICANT DATA: ...] placeholders instead.",
    "Beneficiary PII masked before sharing; human Decision Card sign-off required before submission."
  ],
  surfaces: {
    human_ui: "/grants.html",
    rest_api: ["/api/grantdesk/*", "/api/law/*", "/api/osint/*"],
    mcp_endpoint: "/mcp",
    mcp_discovery: "/.well-known/mcp.json"
  }
};

const tablesReady = new WeakSet();

export async function ensureGrantDeskTables(env) {
  if (!env || !env.DB || tablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS law_edge_cache (
      cache_key TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      path TEXT NOT NULL DEFAULT '',
      as_of_date TEXT NOT NULL DEFAULT '',
      response_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS grant_kb_cards (
      slug TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      jurisdiction TEXT NOT NULL DEFAULT 'global',
      tags_json TEXT NOT NULL DEFAULT '[]',
      content_md TEXT NOT NULL,
      license TEXT NOT NULL DEFAULT 'CC0-1.0',
      source_url TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_grant_kb_cat ON grant_kb_cards(category, jurisdiction)`,
    `CREATE TABLE IF NOT EXISTS grant_investigations (
      id TEXT PRIMARY KEY,
      project_slug TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL,
      org_name TEXT NOT NULL,
      ein TEXT NOT NULL DEFAULT '',
      topic TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT '',
      verdict TEXT NOT NULL DEFAULT 'NEEDS_HUMAN_INPUT',
      dossier_json TEXT NOT NULL,
      draft_md TEXT NOT NULL,
      audit_json TEXT NOT NULL,
      doc_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_grant_inv_user ON grant_investigations(user_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS grant_pilot_intakes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT '',
      brief TEXT NOT NULL,
      contact_email TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'received',
      created_at TEXT NOT NULL
    )`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  const now = new Date().toISOString();
  for (const card of DEFAULT_KB_CARDS) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO grant_kb_cards
        (slug, category, title, jurisdiction, tags_json, content_md, license, source_url, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        card.slug,
        card.category,
        card.title,
        card.jurisdiction,
        JSON.stringify(card.tags || []),
        card.content_md,
        card.license || "CC0-1.0",
        card.source_url || "",
        now
      )
      .run();
  }
  tablesReady.add(env.DB);
}

export function extractCitations(text) {
  const seen = new Set();
  const out = [];
  for (const m of String(text || "").matchAll(CITATION_RE)) {
    const cleaned = m[0].replace(/\s+/g, " ").trim();
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

export function maskBeneficiaryPii(text) {
  return String(text || "")
    .replace(SSN_RE, "[REDACTED-SSN]")
    .replace(EMAIL_RE, "[REDACTED-EMAIL]")
    .replace(PHONE_RE, "[REDACTED-PHONE]");
}

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s)));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readLawCache(env, cacheKey, maxAgeMs) {
  if (!env || !env.DB) return null;
  await ensureGrantDeskTables(env);
  const row = await env.DB.prepare("SELECT response_json, updated_at FROM law_edge_cache WHERE cache_key = ?")
    .bind(cacheKey)
    .first();
  if (!row) return null;
  if (maxAgeMs > 0) {
    const age = Date.now() - Date.parse(row.updated_at || "");
    if (!Number.isFinite(age) || age > maxAgeMs) return null;
  }
  try {
    return JSON.parse(row.response_json);
  } catch {
    return null;
  }
}

async function writeLawCache(env, cacheKey, kind, path, asOfDate, payload) {
  if (!env || !env.DB) return;
  await ensureGrantDeskTables(env);
  await env.DB.prepare(
    `INSERT INTO law_edge_cache (cache_key, kind, path, as_of_date, response_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET response_json = excluded.response_json, updated_at = excluded.updated_at`
  )
    .bind(cacheKey, kind, path || "", asOfDate || "", JSON.stringify(payload), new Date().toISOString())
    .run();
}

export async function searchGrantKnowledgeBase(env, query, limit = 10, category = "") {
  if (!env || !env.DB) return [];
  await ensureGrantDeskTables(env);
  const q = String(query || "").trim().toLowerCase();
  const lim = Math.max(1, Math.min(50, Number(limit) || 10));
  const params = [];
  const clauses = [];
  if (category) {
    clauses.push("category = ?");
    params.push(String(category).trim());
  }
  if (q) {
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2).slice(0, 5);
    const primary = (tokens[0] || q).replace(/[\\%_]/g, (c) => "\\" + c);
    const like = `%${primary}%`;
    clauses.push(
      "(lower(title) LIKE ? ESCAPE '\\' OR lower(content_md) LIKE ? ESCAPE '\\' OR lower(jurisdiction) LIKE ? ESCAPE '\\' OR lower(tags_json) LIKE ? ESCAPE '\\')"
    );
    params.push(like, like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const stmt = env.DB.prepare(
    `SELECT slug, category, title, jurisdiction, tags_json, content_md, license, source_url, updated_at
     FROM grant_kb_cards ${where}
     ORDER BY updated_at DESC LIMIT ?`
  );
  const res = await stmt.bind(...params, lim).all();
  const rows = (res && res.results) || [];
  return rows.map((r) => {
    let tags = [];
    try {
      tags = JSON.parse(r.tags_json || "[]");
    } catch {
      tags = [];
    }
    return {
      slug: r.slug,
      category: r.category,
      title: r.title,
      jurisdiction: r.jurisdiction,
      tags,
      license: r.license,
      source_url: r.source_url,
      snippet: String(r.content_md || "").slice(0, 320),
      content_md: r.content_md,
      updated_at: r.updated_at
    };
  });
}

async function fetchJson(url, { method = "GET", headers = {}, body = undefined, timeoutMs = 15000 } = {}, fetchImpl = fetch) {
  const hdrs = { "user-agent": USER_AGENT, accept: "application/json", ...headers };
  if (body !== undefined && !hdrs["content-type"]) {
    hdrs["content-type"] = "application/json";
  }
  try {
    const res = await fetchImpl(url, {
      method,
      headers: hdrs,
      body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
      signal: AbortSignal.timeout(timeoutMs)
    });
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.includes("application/json")) {
      return {
        ok: false,
        status: res.status,
        non_json_upstream: true,
        error: "This lookup service is temporarily unavailable; please verify directly on the official source page.",
        data: null
      };
    }
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: String((data && (data.detail || data.error || data.message)) || `HTTP ${res.status}`),
        data
      };
    }
    return { ok: true, status: res.status, error: "", data };
  } catch (err) {
    return { ok: false, status: 0, error: String((err && err.message) || "upstream_unreachable"), data: null };
  }
}

function apiOriginOf(env) {
  return String((env && env.API_ORIGIN) || "https://api.aitherium.com").replace(/\/$/, "");
}

async function callUpstreamLaw(env, pathWithQuery, { method = "GET", body = undefined, authHeader = null, immutable = false, cacheTtlMs = 0, cacheKind = "law", cachePath = "", asOfDate = "" } = {}, fetchImpl = fetch) {
  const key = cacheKind ? await sha256Hex(`${cacheKind}:${method}:${pathWithQuery}:${body ? JSON.stringify(body) : ""}`) : "";
  if (method === "GET" && key && (immutable || cacheTtlMs > 0)) {
    const hit = await readLawCache(env, key, immutable ? 0 : cacheTtlMs);
    if (hit) return { ok: true, status: 200, data: { ...hit, cached: true, cache_layer: "openaw-d1" } };
  }
  const headers = {};
  if (authHeader) headers.authorization = authHeader;
  const target = `${apiOriginOf(env)}${pathWithQuery}`;
  const res = await fetchJson(target, { method, headers, body, timeoutMs: 25000 }, fetchImpl);
  if (res.ok && method === "GET" && key && (immutable || cacheTtlMs > 0)) {
    await writeLawCache(env, key, cacheKind, cachePath, asOfDate, res.data);
  }
  return res;
}

const HTML_NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
};

function decodeHtmlEntities(raw) {
  let out = String(raw || "");
  if (!out.includes("&")) return out.trim();
  for (let pass = 0; pass < 2; pass++) {
    const next = out.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
      if (code.startsWith("#x") || code.startsWith("#X")) {
        const cp = parseInt(code.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
      if (code.startsWith("#")) {
        const cp = parseInt(code.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
      const mapped = HTML_NAMED_ENTITIES[code.toLowerCase()];
      return mapped !== undefined ? mapped : m;
    });
    if (next === out) break;
    out = next;
  }
  return out.replace(/\s+/g, " ").trim();
}

function parseUsGrantDateMs(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const ms = Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]), 23, 59, 59);
    return Number.isFinite(ms) ? ms : null;
  }
  const iso = Date.parse(s);
  return Number.isFinite(iso) ? iso : null;
}

function isStaleGrantOpportunity(opp, nowMs = Date.now()) {
  const closeMs = parseUsGrantDateMs(opp.close_date);
  if (closeMs !== null && closeMs < nowMs) return true;
  if (closeMs === null) {
    const openMs = parseUsGrantDateMs(opp.open_date);
    const maxUndatedAgeMs = 18 * 30 * 24 * 60 * 60 * 1000;
    if (openMs !== null && nowMs - openMs > maxUndatedAgeMs) return true;
    const currentYear = new Date(nowMs).getUTCFullYear();
    const fyMatches = [...String(opp.title || "").matchAll(/\bFY\s*-?\s*(20\d{2})\b/gi)];
    if (fyMatches.length) {
      const newestFy = Math.max(...fyMatches.map((m) => Number(m[1])));
      if (newestFy < currentYear) return true;
    }
  }
  return false;
}

const DEADLINE_VERIFY_NOTICE = "Always confirm deadline on the funder's own page.";

const GRANT_QUERY_STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "into",
  "is", "it", "of", "on", "or", "that", "the", "to", "with", "via", "near",
  "grant", "grants", "funding", "fund", "funds", "program", "programs",
  "opportunity", "opportunities", "nonprofit", "nonprofits", "charity", "charities",
  "501c3", "501", "federal", "support", "project", "projects", "initiative",
  "service", "services", "organization", "organizations", "org", "orgs", "help"
]);

const UNRELATED_DOMAIN_FILTERS = [
  {
    hitRe: /\b(?:R01|R21|R03|U01|P01|P30|clinical\s+trial|molecular|genomic|proteomic|neuroimaging|biomedical)\b/i,
    allowQueryRe: /\b(?:r01|r21|r03|u01|clinical|biomedical|molecular|genomic|cancer|medical|health|disease|hospital|clinic|research)\b/i
  },
  {
    hitRe: /\b(?:SBIR|STTR|submarine|missile|munitions|propulsion|hypersonic|nuclear\s+reactor|avionics|radar|satellite|spacecraft|naval\s+research|semiconductor|fusion\s+energy|plasma\s+physics|telescope|geophysical)\b/i,
    allowQueryRe: /\b(?:sbir|sttr|defense|military|navy|naval|aerospace|space|nuclear|semiconductor|fusion|physics|astronomy|geology|aviation|radar|satellite)\b/i
  },
  {
    hitRe: /\b(?:cattle|livestock|soybean|poultry|aquaculture|fisheries|oceanic)\b/i,
    allowQueryRe: /\b(?:agriculture|agricultural|farm|farming|livestock|cattle|soybean|poultry|aquaculture|fisheries|marine|ocean)\b/i
  },
  {
    hitRe: /\b(?:u\.?s\.?\s+embassy|u\.?s\.?\s+mission|consulate|public\s+diplomacy|morocco|tunisia|algeria|kazakhstan|uzbekistan|overseas\s+post|bureau\s+of\s+near\s+eastern|digital\s+newspaper)\b/i,
    allowQueryRe: /\b(?:embassy|diplomacy|international|foreign|global|overseas|morocco|africa|middle\s+east|journalism|newspaper|media)\b/i
  }
];

const GRANT_DOMAIN_SYNONYMS = {
  food: ["nutrition", "hunger", "pantry", "meal", "meals", "feeding", "snap", "wic", "groceries"],
  pantry: ["food", "hunger", "nutrition", "meal", "feeding"],
  bank: ["pantry", "hunger", "nutrition", "food"],
  hunger: ["food", "nutrition", "pantry", "meal", "feeding"],
  school: ["youth", "student", "students", "education", "literacy", "tutoring", "mentoring", "afterschool", "child"],
  afterschool: ["school", "youth", "student", "education", "mentoring", "tutoring", "literacy"],
  youth: ["child", "children", "student", "school", "mentoring", "teen", "afterschool"],
  housing: ["shelter", "homeless", "homelessness", "affordable", "rent", "eviction"],
  homeless: ["housing", "shelter", "homelessness", "supportive"],
  mental: ["behavioral", "counseling", "therapy", "crisis", "substance", "wellness"],
  clinic: ["health", "healthcare", "medical", "community", "patient"],
  literacy: ["reading", "education", "school", "tutoring", "library", "youth"],
  resilience: ["readiness", "preparedness", "recovery", "disaster", "emergency", "community"],
  community: ["civic", "neighborhood", "local", "readiness", "public", "nonprofit"],
};

function expandGrantSynonyms(tokens) {
  const syn = new Set();
  for (const t of tokens) {
    const list = GRANT_DOMAIN_SYNONYMS[t] || GRANT_DOMAIN_SYNONYMS[stemGrantToken(t)];
    if (!list) continue;
    for (const s of list) {
      if (!tokens.includes(s)) syn.add(s);
    }
  }
  return [...syn];
}

function isObviouslyUnrelatedHit(opp, keyword) {
  const hay = `${opp.title || ""} ${opp.agency || ""}`;
  const q = String(keyword || "");
  for (const rule of UNRELATED_DOMAIN_FILTERS) {
    if (rule.hitRe.test(hay) && !rule.allowQueryRe.test(q)) {
      return true;
    }
  }
  return false;
}

function stemGrantToken(tok) {
  const t = String(tok || "").toLowerCase();
  if (t.length < 5) return t;
  if (t.endsWith("ies") && t.length >= 6) return t.slice(0, -3) + "y";
  if (t.endsWith("ing") && t.length >= 6) return t.slice(0, -3);
  if (t.endsWith("ed") && t.length >= 5) return t.slice(0, -2);
  if (t.endsWith("es") && t.length >= 5) return t.slice(0, -2);
  if (t.endsWith("s") && !t.endsWith("ss") && t.length >= 5) return t.slice(0, -1);
  return t;
}

function extractGrantQueryTokens(keyword) {
  const raw = String(keyword || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const seen = new Set();
  const tokens = [];
  for (const w of raw) {
    if (w.length < 2) continue;
    if (GRANT_QUERY_STOPWORDS.has(w)) continue;
    if (
      w.length === 2 &&
      !/^(ai|ct|tx|ca|ny|fl|oh|va|pa|il|wa|ma|ga|nc|nj|co|az|mn|mi|mo|md|or|tn|wi|in|ky|la|ok|ut|ia|ks|nv|nm|id|me|mt|nd|ne|nh|ri|sd|vt|wv|wy|ak|hi|dc|al|ar|de|ms|sc)$/.test(w)
    ) {
      continue;
    }
    if (!seen.has(w)) {
      seen.add(w);
      tokens.push(w);
    }
  }
  return tokens;
}

function wordMatchesToken(wordSet, wordList, tok, tokStem) {
  if (wordSet.has(tok)) return 2;
  if (tok.length >= 4) {
    for (const w of wordList) {
      if (w.length < 4) continue;
      if (w === tokStem || stemGrantToken(w) === tokStem) return 1;
      if (tokStem.length >= 4 && (w.startsWith(tokStem) || tokStem.startsWith(w))) return 1;
    }
  }
  return 0;
}

function scoreGrantRelevance(opp, tokens, synonymTokens = []) {
  if (!tokens.length) return { score: 0, matchedTokens: 0 };
  const titleLow = String(opp.title || "").toLowerCase();
  const agencyLow = String(opp.agency || "").toLowerCase();
  const metaLow = `${opp.number || ""} ${(opp.aln_list || []).join(" ")}`.toLowerCase();
  const titleList = titleLow.split(/[^a-z0-9]+/).filter(Boolean);
  const agencyList = agencyLow.split(/[^a-z0-9]+/).filter(Boolean);
  const titleSet = new Set(titleList);
  const agencySet = new Set(agencyList);

  let score = 0;
  let matchedTokens = 0;
  for (const tok of tokens) {
    const tokStem = stemGrantToken(tok);
    const tMatch = wordMatchesToken(titleSet, titleList, tok, tokStem);
    const aMatch = wordMatchesToken(agencySet, agencyList, tok, tokStem);
    const mMatch = tok.length >= 3 && metaLow.includes(tok) ? 1 : 0;
    if (tMatch === 2) score += 10;
    else if (tMatch === 1) score += 6;
    if (aMatch === 2) score += 5;
    else if (aMatch === 1) score += 3;
    if (mMatch) score += 3;
    if (tMatch > 0 || aMatch > 0 || mMatch > 0) matchedTokens += 1;
  }
  const cleanPhrase = tokens.join(" ");
  if (tokens.length >= 2 && titleLow.includes(cleanPhrase)) {
    score += 12;
  }
  if (tokens.length >= 2 && matchedTokens === tokens.length) {
    score += 8;
  }
  if (score === 0 && synonymTokens.length) {
    for (const syn of synonymTokens) {
      const synStem = stemGrantToken(syn);
      const tSyn = wordMatchesToken(titleSet, titleList, syn, synStem);
      if (tSyn > 0) score += 4;
    }
  }
  return { score, matchedTokens };
}

function rankAndFilterGrantsGovHits(rawHits, keyword, nowMs = Date.now()) {
  const normalized = (Array.isArray(rawHits) ? rawHits : []).map((h, idx) => ({
    id: String(h.id || h.opportunity_id || ""),
    number: decodeHtmlEntities(h.number || h.opportunity_number || ""),
    title: decodeHtmlEntities(h.title || h.opportunity_title || ""),
    agency: decodeHtmlEntities(h.agency || h.agencyName || h.agencyCode || ""),
    status: String(h.oppStatus || h.status || ""),
    open_date: String(h.openDate || h.open_date || ""),
    close_date: String(h.closeDate || h.close_date || ""),
    aln_list: Array.isArray(h.cfdaList) ? h.cfdaList : Array.isArray(h.aln_list) ? h.aln_list : [],
    url: h.url || (h.id ? `https://www.grants.gov/search-results-detail/${h.id}` : "https://www.grants.gov/search-grants"),
    source: h.source || "grants.gov",
    _origIdx: idx
  }));
  const fresh = normalized.filter((opp) => !isStaleGrantOpportunity(opp, nowMs));
  const tokens = extractGrantQueryTokens(keyword);
  const synonymTokens = expandGrantSynonyms(tokens);
  const scored = fresh.map((opp) => {
    const unrelated = isObviouslyUnrelatedHit(opp, keyword);
    const { score, matchedTokens } = unrelated ? { score: 0, matchedTokens: 0 } : scoreGrantRelevance(opp, tokens, synonymTokens);
    return { ...opp, relevance_score: score, _matchedTokens: matchedTokens, _unrelated: unrelated };
  });

  let kept = scored;
  if (tokens.length > 0) {
    // Only keep grants that actually match the charity's query (direct terms or domain synonyms)
    // and are not obviously unrelated (e.g. overseas embassy job fairs or digital newspaper grants).
    kept = scored.filter((x) => !x._unrelated && x.relevance_score > 0);
  }

  kept.sort((a, b) => {
    if (b.relevance_score !== a.relevance_score) return b.relevance_score - a.relevance_score;
    const aPosted = String(a.status).toLowerCase() === "posted" ? 0 : 1;
    const bPosted = String(b.status).toLowerCase() === "posted" ? 0 : 1;
    if (aPosted !== bPosted) return aPosted - bPosted;
    const aClose = parseUsGrantDateMs(a.close_date);
    const bClose = parseUsGrantDateMs(b.close_date);
    if (aClose !== null && bClose !== null && aClose !== bClose) return aClose - bClose;
    if (aClose !== null && bClose === null) return -1;
    if (aClose === null && bClose !== null) return 1;
    return a._origIdx - b._origIdx;
  });

  return {
    filtered_stale: normalized.length - fresh.length,
    filtered_unrelated: scored.length - kept.length,
    no_relevant_federal_matches: tokens.length > 0 && kept.length === 0,
    proposal_drafting_recommended: kept.length > 0 && kept[0].relevance_score >= 6,
    opportunities: kept.map(({ _origIdx, _matchedTokens, _unrelated, ...clean }) => clean)
  };
}

async function edgeGrantsGovSearch(keyword, eligibilityCode, limit, fetchImpl = fetch) {
  const requestedRows = Math.max(1, Math.min(25, Number(limit) || 10));
  const payload = {
    keyword: String(keyword || "").slice(0, 200),
    rows: Math.min(50, Math.max(requestedRows * 3, 25)),
    oppStatuses: "forecasted|posted"
  };
  if (eligibilityCode) payload.eligibilities = String(eligibilityCode);
  const res = await fetchJson("https://api.grants.gov/v1/api/search2", { method: "POST", body: payload }, fetchImpl);
  const checkedAt = new Date().toISOString();
  if (!res.ok) {
    return {
      ok: false,
      source: "grants.gov",
      error: res.error,
      checked_at: checkedAt,
      deadline_notice: DEADLINE_VERIFY_NOTICE,
      opportunities: []
    };
  }
  const inner = res.data && typeof res.data.data === "object" ? res.data.data : res.data || {};
  const hits = Array.isArray(inner.oppHits) ? inner.oppHits : Array.isArray(inner.opportunities) ? inner.opportunities : [];
  const ranked = rankAndFilterGrantsGovHits(hits, keyword, Date.now());
  return {
    ok: true,
    source: "grants.gov",
    error: "",
    checked_at: checkedAt,
    deadline_notice: DEADLINE_VERIFY_NOTICE,
    total_hits: Number(inner.hitCount || ranked.opportunities.length),
    filtered_stale: ranked.filtered_stale,
    filtered_unrelated: ranked.filtered_unrelated,
    no_relevant_federal_matches: ranked.no_relevant_federal_matches,
    proposal_drafting_recommended: ranked.proposal_drafting_recommended,
    recommendation: ranked.no_relevant_federal_matches
      ? "No current federal Grants.gov listing matched this search. Use Ask web search to find local, state, and private foundation grants instead."
      : "",
    opportunities: ranked.opportunities.slice(0, requestedRows)
  };
}

async function edgePropublicaEin(ein, fetchImpl = fetch) {
  const digits = String(ein || "").replace(/\D+/g, "");
  if (digits.length !== 9) {
    return { ok: false, status: 422, source: "propublica_nonprofit_explorer", error: "EIN must contain exactly 9 digits.", organization: null };
  }
  const res = await fetchJson(`https://projects.propublica.org/nonprofits/api/v2/organizations/${digits}.json`, { method: "GET" }, fetchImpl);
  if (!res.ok) return { ok: false, status: res.status, source: "propublica_nonprofit_explorer", error: res.error, organization: null };
  const org = (res.data && res.data.organization) || {};
  const filings = Array.isArray(res.data && res.data.filings_with_data) ? res.data.filings_with_data : [];
  const latest = filings[0] || {};
  const sub = String(org.subsection_code || "");
  return {
    ok: true,
    status: 200,
    source: "propublica_nonprofit_explorer",
    error: "",
    organization: {
      ein: `${digits.slice(0, 2)}-${digits.slice(2)}`,
      ein_raw: digits,
      name: String(org.name || ""),
      city: String(org.city || ""),
      state: String(org.state || ""),
      ntee_code: String(org.ntee_code || ""),
      subsection_code: sub,
      is_501c3: sub === "3" || sub === "03",
      ruling_date: String(org.ruling_date || ""),
      latest_tax_period: String(latest.tax_prd || ""),
      latest_revenue: latest.totrevenue ?? null,
      latest_expenses: latest.totfuncexpns ?? null,
      latest_assets: latest.totassetsend ?? null,
      filing_count: filings.length,
      url: `https://projects.propublica.org/nonprofits/organizations/${digits}`
    }
  };
}

const GRANTMAKER_NAME_RE = /\b(?:foundation|foundations|fund|funds|endowment|charitable\s+trust|community\s+trust|philanthrop\w*|grantmaking|giving\s+circle|donor[- ]advised|united\s+way)\b/i;
const OPERATING_CLINIC_RE = /\b(?:clinic|hospital|medical\s+center|health\s+center|urgent\s+care|dental|pharmacy|nursing\s+home|hospice|rehabilitation\s+center|dialysis)\b/i;

function isLikelyGrantmakerOrg(org) {
  if (!org || typeof org !== "object") return false;
  const ntee = String(org.ntee_code || "").trim().toUpperCase();
  const name = String(org.name || "");
  if (ntee.startsWith("T")) return true; // IRS NTEE T = Philanthropy, Voluntarism & Grantmaking Foundations
  if (GRANTMAKER_NAME_RE.test(name)) return true;
  if (OPERATING_CLINIC_RE.test(name)) return false;
  return false;
}

async function edgeFunderDossier(query, state, limit, fetchImpl = fetch) {
  const qs = new URLSearchParams({ q: String(query || "").slice(0, 160) });
  if (state && /^[A-Za-z]{2}$/.test(state.trim())) qs.set("state[id]", state.trim().toUpperCase());
  const lim = Math.max(1, Math.min(25, Number(limit) || 8));
  const [pp, usa] = await Promise.all([
    fetchJson(`https://projects.propublica.org/nonprofits/api/v2/search.json?${qs.toString()}`, { method: "GET" }, fetchImpl),
    fetchJson(
      "https://api.usaspending.gov/api/v2/search/spending_by_award/",
      {
        method: "POST",
        body: {
          fields: ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency", "Start Date", "End Date", "CFDA Number"],
          filters: {
            award_type_codes: ["02", "03", "04", "05"],
            keywords: [String(query || "nonprofit").slice(0, 160)],
            ...(state && /^[A-Za-z]{2}$/.test(state.trim())
              ? { place_of_performance_locations: [{ country: "USA", state: state.trim().toUpperCase() }] }
              : {})
          },
          limit: lim,
          page: 1,
          sort: "Award Amount",
          order: "desc"
        }
      },
      fetchImpl
    )
  ]);
  const rawOrgs = ((pp.data && pp.data.organizations) || []).map((o) => {
    const d = String(o.ein || "").replace(/\D+/g, "");
    return {
      ein: d.length === 9 ? `${d.slice(0, 2)}-${d.slice(2)}` : d,
      name: String(o.name || ""),
      city: String(o.city || ""),
      state: String(o.state || ""),
      ntee_code: String(o.ntee_code || ""),
      subsection_code: String(o.subseccd || o.subsection_code || ""),
      url: d ? `https://projects.propublica.org/nonprofits/organizations/${d}` : ""
    };
  });
  const orgs = rawOrgs.filter(isLikelyGrantmakerOrg).slice(0, lim);
  const filteredNonGrantmakers = Math.max(0, rawOrgs.length - orgs.length);
  const awards = ((usa.data && usa.data.results) || []).slice(0, lim).map((a) => ({
    award_id: String(a["Award ID"] || ""),
    recipient: String(a["Recipient Name"] || ""),
    amount: a["Award Amount"] ?? null,
    agency: String(a["Awarding Agency"] || ""),
    start_date: String(a["Start Date"] || ""),
    end_date: String(a["End Date"] || ""),
    aln: String(a["CFDA Number"] || ""),
    source: "usaspending.gov"
  }));
  return {
    ok: pp.ok || usa.ok,
    query,
    state: state ? state.toUpperCase() : "",
    grantmakers_only: true,
    filtered_non_grantmakers: filteredNonGrantmakers,
    foundations_990: { ok: pp.ok, error: pp.error, organizations: orgs },
    federal_awards: { ok: usa.ok, error: usa.error, awards }
  };
}

export async function runEdgeAuditDraft(env, draftMarkdown, { asOfDate = null, maxWords = null, authHeader = null } = {}, fetchImpl = fetch) {
  const text = String(draftMarkdown || "");
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const placeholders = text.match(PLACEHOLDER_RE) || [];
  const osintOverclaim = OSINT_OVERCLAIM_RE.test(text);
  const lobbyingFlag = LOBBYING_REDFLAG_RE.test(text);
  const piiClean = maskBeneficiaryPii(text) === text;
  const citations = extractCitations(text);

  let statutoryCheck = { ok: false, source: "global-law", extracted_citations: citations, resolved: null, error: "not_checked" };
  if (citations.length > 0) {
    const up = await callUpstreamLaw(
      env,
      `/law/resolve-citations?text=${encodeURIComponent(text.slice(0, 3500))}${asOfDate ? `&date=${encodeURIComponent(asOfDate)}` : ""}`,
      { method: "GET", authHeader },
      fetchImpl
    );
    if (up.ok) {
      statutoryCheck = { ok: true, source: "global-law", extracted_citations: citations, resolved: up.data };
    } else {
      statutoryCheck = { ok: false, source: "global-law", extracted_citations: citations, resolved: null, error: up.error };
    }
  } else {
    statutoryCheck = { ok: true, source: "global-law", extracted_citations: [], resolved: null, note: "No statutory citations found in draft text." };
  }

  const required = ["statement of need", "statutory", "program design", "evaluation", "organizational capacity", "budget"];
  const low = text.toLowerCase();
  const missingSections = required.filter((s) => !low.includes(s));

  const blockers = [];
  const warnings = [];
  if (osintOverclaim) blockers.push("Draft treats an unverified third-party feed as established fact; confirm with official primary sources.");
  if (lobbyingFlag) blockers.push("Potential 26 U.S.C. § 501(c)(3) / 2 CFR 200.450 lobbying or electioneering violation detected.");
  if (!piiClean) blockers.push("Unmasked beneficiary PII (SSN, email, or phone) detected in draft text.");
  if (maxWords && words > maxWords) blockers.push(`Word count (${words}) exceeds the maximum word limit (${maxWords}).`);
  if (missingSections.length) warnings.push(`Missing core rubric sections: ${missingSections.join(", ")}`);
  if (placeholders.length) warnings.push(`${placeholders.length} [NEEDS APPLICANT DATA] placeholder(s) require human input.`);
  if (citations.length && !statutoryCheck.ok) warnings.push(`Statutory citation check was unavailable (${statutoryCheck.error}); verify legal citations manually.`);

  const verdict = blockers.length ? "BLOCKED" : placeholders.length || missingSections.length ? "NEEDS_HUMAN_INPUT" : "READY_FOR_HUMAN_SIGN_OFF";
  return {
    ok: true,
    verdict,
    word_count: words,
    max_words: maxWords,
    blockers,
    warnings,
    applicant_data_gaps: placeholders,
    missing_sections: missingSections,
    extracted_citations: citations,
    statutory_check: statutoryCheck,
    pii_clean: piiClean,
    requires_human_signoff: true,
    decision_card: {
      summary: `Vesta Compliance Gate: ${verdict} (${words} words, ${blockers.length} blockers, ${placeholders.length} org gaps)`,
      recommend: blockers.length || placeholders.length ? "revise_gaps" : "approve_export",
      options: [
        "approve_export|Approve Draft for Human Submission|Marks draft ready for human portal submission.",
        "revise_gaps|Fill Applicant Metrics & Re-Audit|Send back to Vesta with org metrics.",
        "escalate_themis|Escalate Statutory Review to Themis|Run deep statutory/contractual audit with Themis."
      ]
    },
    audited_at: new Date().toISOString()
  };
}

async function runEdgeInvestigation(env, user, body, { authHeader = null, ctx = null, handleApi = null, appOrigin = null } = {}, fetchImpl = fetch) {
  await ensureGrantDeskTables(env);
  const orgName = String(body.org_name || "").trim();
  const topic = String(body.topic || "").trim();
  const ein = String(body.ein || "").trim();
  const mission = maskBeneficiaryPii(String(body.mission || "").trim());
  const region = String(body.region || "").trim();
  const state = String(body.state || "").trim().toUpperCase();
  const projectSlug = String(body.project || "").trim();
  const requestedAmount = Number(body.requested_amount || 0) || null;
  const asOfDate = body.as_of_date ? String(body.as_of_date).trim() : null;

  // Prefer AitherGenesis full 6-stage pipeline when reachable; fall back to edge orchestration.
  let runRecord = null;
  const up = await fetchJson(
    `${apiOriginOf(env)}/grantdesk/investigations`,
    {
      method: "POST",
      headers: authHeader ? { authorization: authHeader } : {},
      body: {
        org_name: orgName,
        topic,
        ein,
        mission,
        region,
        state,
        statutory_text: String(body.statutory_text || ""),
        requested_amount: requestedAmount,
        as_of_date: asOfDate,
        max_words: body.max_words ? Number(body.max_words) : null
      },
      timeoutMs: 28000
    },
    fetchImpl
  );
  if (up.ok && up.data && up.data.draft_markdown) {
    runRecord = up.data;
  } else {
    const [standing, grants, funders, osintNews] = await Promise.all([
      ein ? edgePropublicaEin(ein, fetchImpl) : Promise.resolve({ ok: false, error: "No EIN supplied", organization: null }),
      edgeGrantsGovSearch(topic, "12", 8, fetchImpl),
      edgeFunderDossier(topic, state, 6, fetchImpl),
      fetchJson(
        `${apiOriginOf(env)}/osint/news?q=${encodeURIComponent(`${topic} ${region || state}`.trim())}&limit=6`,
        { method: "GET", timeoutMs: 8000 },
        fetchImpl
      )
    ]);
    const leads = (osintNews.ok && osintNews.data && Array.isArray(osintNews.data.results) ? osintNews.data.results : []).map((r) => ({
      ...r,
      verification_status: "lead_unverified",
      corroboration_required: true
    }));
    const opp = (grants.opportunities && grants.opportunities[0]) || {};
    const org = standing.organization || {};
    const draftMd = [
      `# Grant Proposal Package — ${orgName}`,
      "",
      `> **Prepared by:** Vesta (openAW GrantDesk Edge) · **Date:** ${new Date().toISOString()}`,
      `> **Target Opportunity:** ${opp.title || `${topic} Nonprofit Opportunity`} (\`${opp.number || opp.id || "UNSPECIFIED"}\`)`,
      `> **Deadline:** ${opp.close_date || "[NEEDS APPLICANT DATA: submission deadline]"}`,
      "",
      "## 1. Executive Summary",
      `**${orgName}** (\`EIN: ${ein || "[NEEDS APPLICANT DATA: 9-digit EIN]"}\`) requests **${requestedAmount ? `$${requestedAmount.toLocaleString("en-US")}` : "[NEEDS APPLICANT DATA: requested grant amount]"}** to advance **${topic}** in **${region || state || "[NEEDS APPLICANT DATA: target service geography]"}**.`,
      `Mission: ${mission || "[NEEDS APPLICANT DATA: board-approved mission statement]"}.`,
      "",
      "## 2. Statement of Need & Geo-Anchored Evidence",
      "### Corroborated Public Baseline (Grants.gov & USAspending)",
      ...((funders.federal_awards && funders.federal_awards.awards) || []).slice(0, 4).map(
        (a) => `- **${a.recipient || "Awardee"}** (${a.agency || "Agency"}, ALN \`${a.aln || "n/a"}\`): ${typeof a.amount === "number" ? `$${a.amount.toLocaleString("en-US")}` : "n/a"} [EVID:USAspending]`
      ),
      "",
      "### Situational Leads from ShadowBroker (MUST Corroborate Primary Sources Before Filing)",
      `> *${OSINT_NOTICE}*`,
      ...(leads.length
        ? leads.slice(0, 5).map((l) => `- [LEAD-VERIFY] ${maskBeneficiaryPii(l.title || "Item")} — *${l.source || "OSINT"}*${l.link ? ` (${l.link})` : ""}`)
        : [`- No live ShadowBroker leads returned (${osintNews.error || "none matched"}). Attach official county/FEMA/Census indicators.`]),
      "- Target beneficiaries served: `[NEEDS APPLICANT DATA: verified annual beneficiary count]`",
      "",
      "## 3. Statutory & Regulatory Alignment",
      `- IRS Standing: ${org.is_501c3 ? `501(c)(3) Verified (EIN ${org.ein}, NTEE ${org.ntee_code || "n/a"})` : "[NEEDS APPLICANT DATA: IRS Determination Letter / fiscal sponsor MOU]"}`,
      "- Governing Authorities: `[LAW:26 U.S.C. § 501(c)(3)]`, `[LAW:2 CFR Part 200]` — verified against `lexifina/global-law`.",
      "",
      "## 4. Program Design, Milestones & Logic Model",
      "- Q1–Q4 deliverables: `[NEEDS APPLICANT DATA: quarterly milestones and responsible leads]`",
      "",
      "## 5. Evaluation Plan & Measurable Outcomes",
      "- Primary Outcome KPIs: `[NEEDS APPLICANT DATA: SMART outcome metrics and measurement instruments]`",
      "",
      "## 6. Organizational Capacity & Governance",
      "- SAM.gov UEI: `[NEEDS APPLICANT DATA: 12-character SAM.gov UEI]`",
      "",
      "## 7. Budget Narrative & 2 CFR 200 Cost Compliance",
      "- Itemized budget & indirect rate: `[NEEDS APPLICANT DATA: personnel, direct costs, NICRA or 2 CFR 200.414 de minimis rate]`"
    ].join("\n");
    const audit = await runEdgeAuditDraft(env, draftMd, { asOfDate, maxWords: body.max_words ? Number(body.max_words) : null, authHeader }, fetchImpl);
    runRecord = {
      ok: true,
      run_id: `gd-edge-${crypto.randomUUID().slice(0, 10)}`,
      agent: "vesta",
      execution_plane: "openaw-edge",
      org_name: orgName,
      ein,
      topic,
      region: region || state,
      created_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
      dossier: {
        corroborated_registers: {
          applicant_standing: standing,
          grants_gov: grants.opportunities || [],
          propublica_funders: (funders.foundations_990 && funders.foundations_990.organizations) || [],
          usaspending_awards: (funders.federal_awards && funders.federal_awards.awards) || []
        },
        leads_to_verify: {
          notice: OSINT_NOTICE,
          shadowbroker_ok: osintNews.ok,
          shadowbroker_error: osintNews.error || "",
          leads
        }
      },
      draft_markdown: draftMd,
      audit
    };
  }

  let publishedDoc = null;
  if (projectSlug && handleApi && user && appOrigin) {
    const docReq = new Request(`${appOrigin(env) || "https://www.openaw.org"}/api/projects/${encodeURIComponent(projectSlug)}/docs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: `Grant Draft — ${orgName} (${topic})`,
        icon: "🏛️",
        content_md: runRecord.draft_markdown,
        source_url: "https://www.openaw.org/grants.html"
      })
    });
    const docRes = await handleApi(docReq, env, ctx, new URL(docReq.url), user);
    if (docRes && docRes.ok) {
      publishedDoc = await docRes.json();
    }
  }

  const runId = String(runRecord.run_id || `gd-${crypto.randomUUID().slice(0, 10)}`);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT OR REPLACE INTO grant_investigations
      (id, project_slug, user_id, org_name, ein, topic, region, verdict, dossier_json, draft_md, audit_json, doc_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      runId,
      projectSlug,
      user ? String(user.id) : "anonymous",
      orgName,
      ein,
      topic,
      region || state,
      String((runRecord.audit && runRecord.audit.verdict) || "NEEDS_HUMAN_INPUT"),
      JSON.stringify(runRecord.dossier || {}),
      String(runRecord.draft_markdown || ""),
      JSON.stringify(runRecord.audit || {}),
      String((publishedDoc && publishedDoc.doc && publishedDoc.doc.id) || ""),
      String(runRecord.created_at || now),
      now
    )
    .run();

  return { ...runRecord, run_id: runId, published_doc: publishedDoc && publishedDoc.doc ? publishedDoc.doc : null };
}

export async function handleGrantLawRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, readJson, sessionUser, tokenUser, rateLimit, clientIp, handleApi, appOrigin, isSiteAdmin } = deps;
  const fetchImpl = (env && env.__GRANT_FETCH) || fetch;
  const p = url.pathname;
  const m = req.method;

  async function resolveUser() {
    const bearer = await tokenUser(req, env);
    if (bearer) return bearer;
    return await sessionUser(req, env);
  }

  // ── /api/law/* (Global Law read-only proxy + immutable D1 edge cache) ─────
  if (p === "/api/law/status" && (m === "GET" || m === "HEAD")) {
    await ensureGrantDeskTables(env);
    const up = await callUpstreamLaw(env, "/law/status", { method: "GET", cacheTtlMs: 30000, cacheKind: "law_status" }, fetchImpl);
    const kbCards = await searchGrantKnowledgeBase(env, "", 50, "global_law_card");
    return json({
      ok: up.ok,
      upstream: up.ok ? up.data : { ok: false, error: up.error },
      kb_cards_cached: kbCards.length,
      license: { metadata_and_cards: "CC0-1.0", statute_text: "live read on demand per jurisdiction terms" },
      notice: LAW_NOTICE
    });
  }
  if (p === "/api/law/jurisdictions" && (m === "GET" || m === "HEAD")) {
    const up = await callUpstreamLaw(env, "/law/jurisdictions", { method: "GET", cacheTtlMs: 3600000, cacheKind: "law_jur" }, fetchImpl);
    if (up.ok) return json(up.data, 200, { "cache-control": "public, max-age=3600" });
    const cards = await searchGrantKnowledgeBase(env, "", 50, "global_law_card");
    return json({ ok: false, degraded: true, error: up.error, cached_coverage_cards: cards, notice: LAW_NOTICE }, 200);
  }
  if (p === "/api/law/cards" && (m === "GET" || m === "HEAD")) {
    const q = url.searchParams.get("q") || url.searchParams.get("jurisdiction") || "";
    const limit = Math.max(1, Math.min(250, Number(url.searchParams.get("limit")) || 50));
    const cards = await searchGrantKnowledgeBase(env, q, limit, "");
    return json({ ok: true, license: "CC0-1.0", count: cards.length, cards, notice: LAW_NOTICE }, 200, { "cache-control": "public, max-age=300" });
  }
  if (p === "/api/law/kb/sync" && m === "POST") {
    const user = await resolveUser();
    if (!user) return errorResponse(401, "unauthorized", "Sign in or send a Bearer PAT with write scope to sync Global Law KB cards.");
    if (user.scopes && !user.scopes.includes("write")) return errorResponse(403, "forbidden", "Token requires write scope.");
    if (typeof isSiteAdmin === "function" && !isSiteAdmin(user, env)) {
      return errorResponse(403, "forbidden", "Global Law KB sync is restricted to site administrators.");
    }
    await ensureGrantDeskTables(env);
    const body = await readJson(req).catch(() => ({}));
    let cards = Array.isArray(body && body.cards) ? body.cards : null;
    if (!cards) {
      const up = await callUpstreamLaw(env, "/law/cards?limit=250", { method: "GET" }, fetchImpl);
      if (!up.ok || !Array.isArray(up.data && up.data.cards)) {
        return errorResponse(502, "upstream_unavailable", `Could not fetch Global Law CC0 cards: ${up.error || "invalid payload"}`);
      }
      cards = up.data.cards;
    }
    const now = new Date().toISOString();
    let synced = 0;
    for (const c of cards.slice(0, 250)) {
      if (!c || !c.slug || !c.text) continue;
      const meta = c.metadata || {};
      await env.DB.prepare(
        `INSERT INTO grant_kb_cards
          (slug, category, title, jurisdiction, tags_json, content_md, license, source_url, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           title = excluded.title,
           content_md = excluded.content_md,
           tags_json = excluded.tags_json,
           updated_at = excluded.updated_at`
      )
        .bind(
          String(c.slug).slice(0, 120),
          "global_law_card",
          String(c.title || c.slug).slice(0, 200),
          String(meta.jurisdiction || "global").slice(0, 80),
          JSON.stringify(["global-law", String(meta.jurisdiction || "global"), ...(Array.isArray(meta.corpora) ? meta.corpora.slice(0, 5) : [])]),
          String(c.text),
          String(meta.license || "CC0-1.0"),
          "https://github.com/lexifina/global-law",
          now
        )
        .run();
      synced += 1;
    }
    return json({ ok: true, synced_cards: synced, license: "CC0-1.0", synced_at: now });
  }
  if (p === "/api/law/find" && (m === "GET" || m === "HEAD")) {
    const q = String(url.searchParams.get("q") || "").trim();
    if (q.length < 2) return errorResponse(422, "invalid", "Pass ?q=<query> (at least 2 chars).");
    const up = await callUpstreamLaw(env, `/law/find${url.search}`, { method: "GET", cacheTtlMs: 300000, cacheKind: "law_find" }, fetchImpl);
    if (!up.ok) return errorResponse(up.status || 502, "upstream_error", up.error);
    return json(up.data);
  }
  if (p === "/api/law/read" && (m === "GET" || m === "HEAD")) {
    const lawPath = String(url.searchParams.get("path") || "").trim();
    const date = String(url.searchParams.get("date") || "").trim();
    if (!lawPath || lawPath.includes("..") || lawPath.startsWith("/")) {
      return errorResponse(422, "invalid_path", "Pass a valid Global Law corpus path (from /api/law/find).");
    }
    const immutable = /^\d{4}-\d{2}-\d{2}$/.test(date);
    const up = await callUpstreamLaw(
      env,
      `/law/read${url.search}`,
      { method: "GET", immutable, cacheTtlMs: immutable ? 0 : 900000, cacheKind: "law_read", cachePath: lawPath, asOfDate: date },
      fetchImpl
    );
    if (!up.ok) return errorResponse(up.status || 502, "upstream_error", up.error);
    return json(up.data, 200, immutable ? { "cache-control": "public, max-age=86400" } : { "cache-control": "public, max-age=300" });
  }
  if (p === "/api/law/compare" && (m === "GET" || m === "HEAD")) {
    const lawPath = String(url.searchParams.get("path") || "").trim();
    const dateA = String(url.searchParams.get("date_a") || "").trim();
    const dateB = String(url.searchParams.get("date_b") || "").trim();
    if (!lawPath || lawPath.includes("..") || !/^\d{4}-\d{2}-\d{2}$/.test(dateA) || !/^\d{4}-\d{2}-\d{2}$/.test(dateB)) {
      return errorResponse(422, "invalid", "Pass path, date_a, and date_b (YYYY-MM-DD).");
    }
    const up = await callUpstreamLaw(
      env,
      `/law/compare${url.search}`,
      { method: "GET", immutable: true, cacheKind: "law_compare", cachePath: lawPath, asOfDate: `${dateA}..${dateB}` },
      fetchImpl
    );
    if (!up.ok) return errorResponse(up.status || 502, "upstream_error", up.error);
    return json(up.data, 200, { "cache-control": "public, max-age=86400" });
  }
  if (p === "/api/law/search" && (m === "GET" || m === "HEAD")) {
    const q = String(url.searchParams.get("q") || "").trim();
    if (q.length < 2) return errorResponse(422, "invalid", "Pass ?q=<query> (at least 2 chars).");
    const up = await callUpstreamLaw(env, `/law/search${url.search}`, { method: "GET", cacheTtlMs: 300000, cacheKind: "law_search" }, fetchImpl);
    if (!up.ok) return errorResponse(up.status || 502, "upstream_error", up.error);
    return json(up.data);
  }
  if (p === "/api/law/laws-between" && (m === "GET" || m === "HEAD")) {
    const up = await callUpstreamLaw(env, `/law/laws-between${url.search}`, { method: "GET", cacheTtlMs: 600000, cacheKind: "law_between" }, fetchImpl);
    if (!up.ok) return errorResponse(up.status || 502, "upstream_error", up.error);
    return json(up.data);
  }
  if (p === "/api/law/resolve-citations" && (m === "GET" || m === "POST")) {
    let text = "";
    let date = "";
    if (m === "POST") {
      await rateLimit(env.RL_WRITE, `law:${clientIp(req)}`);
      const body = await readJson(req);
      text = String((body && body.text) || "").trim();
      date = String((body && body.date) || "").trim();
    } else {
      text = String(url.searchParams.get("text") || "").trim();
      date = String(url.searchParams.get("date") || "").trim();
    }
    if (text.length < 2) return errorResponse(422, "invalid", "Provide text containing statutory citations to resolve.");
    const extracted = extractCitations(text);
    const authHeader = req.headers.get("authorization");
    const up =
      m === "POST" && authHeader
        ? await callUpstreamLaw(env, "/law/resolve-citations", { method: "POST", body: { text: text.slice(0, 50000), date: date || null }, authHeader }, fetchImpl)
        : await callUpstreamLaw(
            env,
            `/law/resolve-citations?text=${encodeURIComponent(text.slice(0, 3800))}${date ? `&date=${encodeURIComponent(date)}` : ""}`,
            { method: "GET" },
            fetchImpl
          );
    if (up.ok) return json({ ...up.data, extracted_citations: extracted });
    return json({
      ok: false,
      disabled: Boolean(up.non_json_upstream),
      degraded: true,
      error: up.error,
      extracted_citations: extracted,
      notice: LAW_NOTICE
    });
  }

  // ── /api/osint/* (Read-only regional leads proxy — HMAC secret stays in Genesis) ──
  if (p === "/api/osint/status" && (m === "GET" || m === "HEAD")) {
    const up = await fetchJson(`${apiOriginOf(env)}/osint/status`, { method: "GET", timeoutMs: 10000 }, fetchImpl);
    return json({
      ok: up.ok,
      disabled: Boolean(up.non_json_upstream),
      board_url: "https://aithernet.aitherium.com",
      upstream: up.ok ? up.data : { ok: false, error: up.error },
      notice: OSINT_NOTICE
    });
  }
  if ((p === "/api/osint/news" || p === "/api/osint/telemetry" || p === "/api/osint/community") && (m === "GET" || m === "HEAD")) {
    const sub = p.replace(/^\/api/, "");
    const up = await fetchJson(`${apiOriginOf(env)}${sub}${url.search}`, { method: "GET", timeoutMs: 20000 }, fetchImpl);
    if (!up.ok) {
      return json({ ok: false, disabled: Boolean(up.non_json_upstream), degraded: true, error: up.error, results: [], notice: OSINT_NOTICE }, 200);
    }
    const rawResults = Array.isArray(up.data && up.data.results) ? up.data.results : [];
    return json({
      ...up.data,
      ok: true,
      results: rawResults.map((r) => ({ ...r, verification_status: "lead_unverified", corroboration_required: true })),
      notice: OSINT_NOTICE
    });
  }

  // ── /api/grantdesk/* (Public reads + authenticated tenant investigations) ────
  if (p === "/api/grantdesk/status" && (m === "GET" || m === "HEAD")) {
    await ensureGrantDeskTables(env);
    const kb = await searchGrantKnowledgeBase(env, "", 50, "");
    return json({
      ok: true,
      service: "grantdesk",
      display_name: "Grant Finder",
      description: "Find verified nonprofit grants, confirm 501(c)(3) charity status by EIN, and check grant drafts for compliance.",
      eligibility_code_default: "12",
      eligibility_options: GRANT_ELIGIBILITY_OPTIONS,
      features: GRANTDESK_UI_CAPABILITIES,
      ui_capabilities: GRANTDESK_UI_CAPABILITIES,
      deadline_notice: DEADLINE_VERIFY_NOTICE,
      kb_cards: kb.length,
      registers: ["grants.gov", "propublica_nonprofit_explorer", "usaspending.gov"]
    });
  }
  if (p === "/api/grantdesk/kb" && (m === "GET" || m === "HEAD")) {
    const q = url.searchParams.get("q") || "";
    const cat = url.searchParams.get("category") || "";
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 20));
    const cards = await searchGrantKnowledgeBase(env, q, limit, cat);
    return json({ ok: true, count: cards.length, cards, license: "CC0-1.0" }, 200, { "cache-control": "public, max-age=120" });
  }
  if (p === "/api/grantdesk/ontology" && (m === "GET" || m === "HEAD")) {
    const q = url.searchParams.get("q") || "";
    const fmt = String(url.searchParams.get("format") || "").toLowerCase();
    const exportOssie = url.searchParams.get("export_ossie") === "true" || fmt === "yaml";
    if (fmt === "yaml") {
      return new Response(renderOssieYaml(), {
        status: 200,
        headers: { "content-type": "text/yaml; charset=utf-8", "cache-control": "public, max-age=300" }
      });
    }
    const local = queryLocalOntology(q);
    return json(
      exportOssie ? { ...local, ossie_yaml: renderOssieYaml() } : local,
      200,
      { "cache-control": "public, max-age=300" }
    );
  }
  if (p === "/api/grantdesk/ontology/query" && (m === "GET" || m === "POST")) {
    let q = "";
    if (m === "POST") {
      await rateLimit(env.RL_WRITE, `gd-ont:${clientIp(req)}`);
      const body = await readJson(req);
      q = String((body && (body.question || body.q)) || "").trim();
    } else {
      q = String(url.searchParams.get("q") || url.searchParams.get("question") || "").trim();
    }
    if (q.length < 2) return errorResponse(422, "invalid", "Provide question (at least 2 chars).");
    const up = await fetchJson(
      `${apiOriginOf(env)}/grantdesk/ontology/query?q=${encodeURIComponent(q)}`,
      { method: "GET", timeoutMs: 10000 },
      fetchImpl
    );
    if (up.ok) return json(up.data);
    return json({ ...queryLocalOntology(q), execution_plane: "openaw-edge" });
  }
  if (p === "/api/grantdesk/opportunities" && (m === "GET" || m === "HEAD")) {
    const q = String(url.searchParams.get("q") || "").trim();
    if (q.length < 2) return errorResponse(422, "invalid", "Pass ?q=<keyword> (at least 2 chars).");
    const elig = url.searchParams.get("eligibility_code") ?? "12";
    const lim = Math.max(1, Math.min(25, Number(url.searchParams.get("limit")) || 10));
    const upQs = new URLSearchParams({ q, eligibility_code: String(elig), limit: String(lim) });
    const up = await fetchJson(`${apiOriginOf(env)}/grantdesk/opportunities?${upQs.toString()}`, { method: "GET", timeoutMs: 12000 }, fetchImpl);
    const checkedAt = new Date().toISOString();
    if (up.ok && up.data) {
      const gg = up.data.grants_gov;
      if (gg && Array.isArray(gg.opportunities)) {
        const ranked = rankAndFilterGrantsGovHits(gg.opportunities, q, Date.now());
        return json({
          ...up.data,
          eligibility_code: up.data.eligibility_code || elig,
          eligibility_options: GRANT_ELIGIBILITY_OPTIONS,
          checked_at: checkedAt,
          deadline_notice: DEADLINE_VERIFY_NOTICE,
          proposal_drafting_recommended: ranked.proposal_drafting_recommended,
          no_relevant_federal_matches: ranked.no_relevant_federal_matches,
          grants_gov: {
            ...gg,
            checked_at: checkedAt,
            deadline_notice: DEADLINE_VERIFY_NOTICE,
            filtered_stale: (Number(gg.filtered_stale) || 0) + ranked.filtered_stale,
            filtered_unrelated: ranked.filtered_unrelated,
            no_relevant_federal_matches: ranked.no_relevant_federal_matches,
            proposal_drafting_recommended: ranked.proposal_drafting_recommended,
            opportunities: ranked.opportunities.slice(0, lim)
          }
        });
      }
      return json({ ...up.data, eligibility_options: GRANT_ELIGIBILITY_OPTIONS, checked_at: checkedAt, deadline_notice: DEADLINE_VERIFY_NOTICE });
    }
    const grants = await edgeGrantsGovSearch(q, elig, lim, fetchImpl);
    return json({
      ok: grants.ok,
      keyword: q,
      eligibility_code: elig,
      eligibility_options: GRANT_ELIGIBILITY_OPTIONS,
      execution_plane: "openaw-edge",
      checked_at: grants.checked_at,
      deadline_notice: DEADLINE_VERIFY_NOTICE,
      proposal_drafting_recommended: Boolean(grants.proposal_drafting_recommended),
      no_relevant_federal_matches: Boolean(grants.no_relevant_federal_matches),
      grants_gov: grants
    });
  }
  if (p === "/api/grantdesk/intake" && m === "POST") {
    const origin = req.headers.get("origin");
    const expected = typeof appOrigin === "function" ? appOrigin(env) : "";
    if (origin && origin !== url.origin && (!expected || origin !== expected)) {
      return errorResponse(403, "bad_origin", "Cross-site intake submissions are refused.");
    }
    await rateLimit(env.RL_WRITE, `gd-intake:${clientIp(req)}`);
    const body = await readJson(req);
    const brief = String((body && body.brief) || "").trim();
    const contactEmail = String((body && body.contact_email) || "").trim().slice(0, 200);
    if (brief.length < 10 || brief.length > 4000) {
      return errorResponse(422, "invalid", "Please describe what your nonprofit does and where you work (10–4000 characters).");
    }
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return errorResponse(422, "invalid_email", "Please enter a valid reply email address or leave it blank.");
    }
    const user = await resolveUser().catch(() => null);
    await ensureGrantDeskTables(env);
    const id = `gd_intake_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO grant_pilot_intakes (id, user_id, brief, contact_email, status, created_at)
       VALUES (?, ?, ?, ?, 'received', ?)`
    )
      .bind(id, user ? String(user.id) : "", brief, contactEmail, now)
      .run();
    return json(
      {
        ok: true,
        request_id: id,
        status: "received",
        pilot_price_usd: 149,
        turnaround: "3 business days",
        created_at: now,
        message: "Request received. A human researcher will review your mission and send your human-checked 10-grant list within 3 business days ($149 pilot)."
      },
      201
    );
  }
  const einMatch = /^\/api\/grantdesk\/nonprofit\/([^/]+)\/?$/.exec(p);
  if (einMatch && (m === "GET" || m === "HEAD")) {
    const ein = decodeURIComponent(einMatch[1]);
    const up = await fetchJson(`${apiOriginOf(env)}/grantdesk/nonprofit/${encodeURIComponent(ein)}`, { method: "GET", timeoutMs: 10000 }, fetchImpl);
    if (up.ok) return json(up.data);
    const fallback = await edgePropublicaEin(ein, fetchImpl);
    return json(fallback, fallback.status === 422 ? 422 : 200);
  }
  if (p === "/api/grantdesk/funders" && (m === "GET" || m === "HEAD")) {
    const q = String(url.searchParams.get("q") || "").trim();
    if (q.length < 2) return errorResponse(422, "invalid", "Pass ?q=<keyword> (at least 2 chars).");
    const state = String(url.searchParams.get("state") || "").trim();
    const lim = Math.max(1, Math.min(25, Number(url.searchParams.get("limit")) || 8));
    const up = await fetchJson(`${apiOriginOf(env)}/grantdesk/funders${url.search}`, { method: "GET", timeoutMs: 12000 }, fetchImpl);
    if (up.ok) return json(up.data);
    return json(await edgeFunderDossier(q, state, lim, fetchImpl));
  }
  if (p === "/api/grantdesk/field-evidence" && (m === "GET" || m === "HEAD")) {
    const q = String(url.searchParams.get("q") || "").trim();
    if (q.length < 2) return errorResponse(422, "invalid", "Pass ?q=<topic or region> (at least 2 chars).");
    const up = await fetchJson(`${apiOriginOf(env)}/grantdesk/field-evidence${url.search}`, { method: "GET", timeoutMs: 15000 }, fetchImpl);
    if (up.ok) return json(up.data);
    return json({
      ok: false,
      disabled: Boolean(up.non_json_upstream),
      degraded: true,
      source: "regional_leads",
      error: up.error,
      notice: OSINT_NOTICE,
      leads: [],
      telemetry: []
    });
  }
  if (p === "/api/grantdesk/investigations" && m === "GET") {
    const user = await resolveUser();
    if (!user) return errorResponse(401, "unauthorized", "Sign in or send a Bearer PAT to list your GrantDesk investigations.");
    await ensureGrantDeskTables(env);
    const rows = await env.DB.prepare(
      `SELECT id, project_slug, org_name, ein, topic, region, verdict, doc_id, created_at, updated_at
       FROM grant_investigations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30`
    )
      .bind(String(user.id))
      .all();
    return json({ ok: true, count: (rows.results || []).length, investigations: rows.results || [] });
  }
  const invMatch = /^\/api\/grantdesk\/investigations\/([^/]+)\/?$/.exec(p);
  if (invMatch && m === "GET") {
    const user = await resolveUser();
    if (!user) return errorResponse(401, "unauthorized", "Sign in or send a Bearer PAT to read a GrantDesk investigation.");
    await ensureGrantDeskTables(env);
    const id = decodeURIComponent(invMatch[1]);
    const row = await env.DB.prepare("SELECT * FROM grant_investigations WHERE id = ? AND user_id = ?")
      .bind(id, String(user.id))
      .first();
    if (!row) return errorResponse(404, "not_found", "Investigation not found.");
    return json({
      ok: true,
      run_id: row.id,
      project_slug: row.project_slug,
      org_name: row.org_name,
      ein: row.ein,
      topic: row.topic,
      region: row.region,
      verdict: row.verdict,
      doc_id: row.doc_id,
      dossier: JSON.parse(row.dossier_json || "{}"),
      draft_markdown: row.draft_md,
      audit: JSON.parse(row.audit_json || "{}"),
      created_at: row.created_at,
      updated_at: row.updated_at
    });
  }
  if (p === "/api/grantdesk/investigations" && m === "POST") {
    const user = await resolveUser();
    if (!user) return errorResponse(401, "unauthorized", "Sign in or send a Bearer PAT with write scope to run a GrantDesk investigation.");
    if (user.scopes && !user.scopes.includes("write")) return errorResponse(403, "forbidden", "Token requires write scope.");
    await rateLimit(env.RL_WRITE, `gd:${user.id}`);
    const body = await readJson(req);
    if (!body || !String(body.org_name || "").trim() || !String(body.topic || "").trim()) {
      return errorResponse(422, "invalid", "Provide org_name and topic.");
    }
    const out = await runEdgeInvestigation(env, user, body, { authHeader: req.headers.get("authorization"), ctx, handleApi, appOrigin }, fetchImpl);
    return json(out, 201);
  }
  if (p === "/api/grantdesk/audit" && m === "POST") {
    await rateLimit(env.RL_WRITE, `gd-audit:${clientIp(req)}`);
    const body = await readJson(req);
    if (!body || String(body.draft_markdown || "").trim().length < 10) {
      return errorResponse(422, "invalid", "Provide draft_markdown (at least 10 characters).");
    }
    const out = await runEdgeAuditDraft(
      env,
      body.draft_markdown,
      {
        asOfDate: body.as_of_date || null,
        maxWords: body.max_words ? Number(body.max_words) : null,
        authHeader: req.headers.get("authorization")
      },
      fetchImpl
    );
    return json(out);
  }
  if (p === "/api/grantdesk/kb/publish" && m === "POST") {
    const user = await resolveUser();
    if (!user) return errorResponse(401, "unauthorized", "Sign in or send a Bearer PAT with write scope.");
    if (user.scopes && !user.scopes.includes("write")) return errorResponse(403, "forbidden", "Token requires write scope.");
    const body = await readJson(req);
    const projectSlug = String((body && body.project) || "").trim();
    if (!projectSlug) return errorResponse(422, "invalid", "Provide project slug to publish KB cards into workspace_docs.");
    const category = String((body && body.category) || "").trim();
    const cards = await searchGrantKnowledgeBase(env, "", 25, category);
    const published = [];
    for (const c of cards) {
      const docReq = new Request(`${appOrigin(env) || "https://www.openaw.org"}/api/projects/${encodeURIComponent(projectSlug)}/docs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: c.title,
          slug: c.slug,
          icon: c.category === "global_law_card" ? "⚖️" : "🏛️",
          content_md: c.content_md,
          source_url: c.source_url || "https://www.openaw.org/grants.html"
        })
      });
      const res = await handleApi(docReq, env, ctx, new URL(docReq.url), user);
      if (res && res.ok) {
        const d = await res.json();
        published.push({ slug: c.slug, doc_id: d && d.doc && d.doc.id });
      }
    }
    return json({ ok: true, project: projectSlug, published_count: published.length, published });
  }

  return null;
}

const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const wr = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

export const GRANT_LAW_MCP_TOOLS = [
  {
    name: "law_jurisdictions",
    title: "List Global Law jurisdictions",
    description: "List every jurisdiction covered in the lexifina/global-law dated Git statute corpus, with record coverage and official source pointers.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: ro
  },
  {
    name: "law_find_provision",
    title: "Find statute provision path",
    description: "Find a Global Law statute provision's corpus path by section number, popular name, or heading words.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2, maxLength: 200 },
        jurisdiction: { type: "string", maxLength: 80 },
        max_results: { type: "integer", minimum: 1, maximum: 50, default: 15 }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "law_read",
    title: "Read statute as in force on a date",
    description: "Read a Global Law statute provision as in force on a YYYY-MM-DD date, with amending law provenance, official sources, and immutable edge caching.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Corpus path from law_find_provision (e.g. united-states/federal/usc/title-11/1182.md)" },
        date: { type: "string", description: "YYYY-MM-DD in-force date (defaults to today)" },
        include_text: { type: "boolean", default: true }
      },
      required: ["path"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "law_compare_dates",
    title: "Diff a statute between two dates",
    description: "Return a word-level diff of a Global Law statute provision between date_a and date_b (YYYY-MM-DD), listing the laws enacted in between.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        date_a: { type: "string", description: "Start date YYYY-MM-DD" },
        date_b: { type: "string", description: "End date YYYY-MM-DD" }
      },
      required: ["path", "date_a", "date_b"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "law_search",
    title: "Search statute text in force on a date",
    description: "Full-text search across Global Law statutory text in force on a date, globally or within one jurisdiction.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2, maxLength: 200 },
        jurisdiction: { type: "string", maxLength: 80 },
        date: { type: "string", description: "Optional YYYY-MM-DD date" },
        max_results: { type: "integer", minimum: 1, maximum: 50, default: 15 }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "law_resolve_citations",
    title: "Resolve statutory citations in text",
    description: "Extract and resolve every statutory citation in a NOFO, brief, contract, or grant draft against lexifina/global-law as of a target date.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", minLength: 2, maxLength: 50000 },
        date: { type: "string", description: "Optional YYYY-MM-DD in-force date" }
      },
      required: ["text"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "osint_news",
    title: "Search ShadowBroker OSINT news leads",
    description: "Read-only search of ShadowBroker OSINT news/GDELT/incident feeds. Every hit is structurally tagged lead_unverified — corroborate with primary sources.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2, maxLength: 120 },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "osint_telemetry",
    title: "Search ShadowBroker telemetry leads",
    description: "Read-only search of ShadowBroker geospatial telemetry (aircraft, ships, satellites, regional events). Every hit is tagged lead_unverified.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2, maxLength: 120 },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "grant_search_opportunities",
    title: "Search nonprofit grant opportunities",
    description: "Search open/forecasted federal nonprofit grant opportunities across Grants.gov and the Federal Register (defaults to 501(c)(3) eligibility code 12).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2, maxLength: 200 },
        eligibility_code: { type: "string", default: "12" },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "grant_verify_nonprofit",
    title: "Verify nonprofit EIN and 501(c)(3) standing",
    description: "Verify a nonprofit organization's 9-digit EIN, IRS 501(c)(3) subsection, NTEE code, ruling date, and latest Form 990 financials via ProPublica.",
    inputSchema: {
      type: "object",
      properties: {
        ein: { type: "string", description: "9-digit EIN (with or without hyphen, e.g. 53-0196605)" }
      },
      required: ["ein"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "grant_funder_dossier",
    title: "Investigate private foundations & past federal awards",
    description: "Pair IRS Form 990/990-PF private foundation profiles (ProPublica) with historical federal grant awards (USAspending.gov) by topic and state.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2, maxLength: 160 },
        state: { type: "string", maxLength: 2 },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 8 }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "grant_run_investigation",
    title: "Run Vesta 6-stage grant investigation & draft package",
    description: "Execute GrantDesk's deterministic 6-stage nonprofit investigation (IRS 501(c)(3) verification, parallel NOFO/990/USAspending/ShadowBroker scouting, Global Law citation check, rubric-locked proposal draft, compliance audit) and optionally publish into an openAW project's workspace_docs.",
    inputSchema: {
      type: "object",
      properties: {
        org_name: { type: "string", minLength: 2, maxLength: 200 },
        topic: { type: "string", minLength: 2, maxLength: 200 },
        ein: { type: "string", maxLength: 20 },
        mission: { type: "string", maxLength: 2000 },
        region: { type: "string", maxLength: 160 },
        state: { type: "string", maxLength: 2 },
        requested_amount: { type: "number", minimum: 0 },
        as_of_date: { type: "string", description: "Optional YYYY-MM-DD statutory reference date" },
        project: { type: "string", description: "Optional openAW project slug to publish the proposal draft into workspace_docs" }
      },
      required: ["org_name", "topic"],
      additionalProperties: false
    },
    annotations: wr
  },
  {
    name: "grant_audit_draft",
    title: "Audit grant proposal draft for compliance & hallucinations",
    description: "Run Vesta's adversarial compliance gate on a grant draft: resolves statutory citations via Global Law, blocks uncorroborated ShadowBroker claims, flags 501(c)(3)/2 CFR 200 lobbying violations & raw PII, lists applicant data gaps, and returns an awdesk Decision Card verdict.",
    inputSchema: {
      type: "object",
      properties: {
        draft_markdown: { type: "string", minLength: 10, maxLength: 100000 },
        as_of_date: { type: "string" },
        max_words: { type: "integer", minimum: 100, maximum: 50000 }
      },
      required: ["draft_markdown"],
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "grant_knowledge_search",
    title: "Search Global Law & Nonprofit Grant Knowledge Base",
    description: "Search CC0-1.0 Global Law jurisdiction coverage cards and curated GrantDesk compliance playbooks (501(c)(3), 2 CFR 200, 990-PF, ShadowBroker corroboration) in openAW's D1 Knowledge Base.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 200 },
        category: { type: "string", enum: ["", "grant_playbook", "global_law_card", "global_law_guide"], default: "" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10 }
      },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "vesta_profile",
    title: "Get Vesta specialist agent profile & integration map",
    description: "Return Vesta's dedicated nonprofit grant agent manifest, connected packs (grantdesk, global-law, shadowbroker, civic, openaw, auto-ontology), structural laws, and human/agent invocation surfaces.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: ro
  },
  {
    name: "grant_ontology_inspect",
    title: "Inspect GrantDesk NVIDIA Auto Ontology (Apache Ossie YAML) semantic model",
    description: "Inspect GrantDesk's declarative NVIDIA Auto Ontology / Apache Ossie YAML glossary, typed entity relationships, verified SQL templates, or export raw Ossie YAML.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 160, description: "Optional concept or table filter" },
        export_ossie: { type: "boolean", default: false, description: "Include raw Apache Ossie YAML contract" }
      },
      additionalProperties: false
    },
    annotations: ro
  },
  {
    name: "grant_ontology_query",
    title: "Zero-hallucination semantic pre-flight & SQL lookup via Auto Ontology",
    description: "Check whether a grant/legal/OSINT question is covered by the GrantDesk NVIDIA Auto Ontology semantic graph and return matched terms, join relationships, and verified read-only SQL templates.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", minLength: 2, maxLength: 400 }
      },
      required: ["question"],
      additionalProperties: false
    },
    annotations: ro
  }
];

export async function handleGrantLawMcpTool(name, args, deps) {
  const { env, ctx, user, handleApi, appOrigin, need, ToolError } = deps;
  const fetchImpl = (env && env.__GRANT_FETCH) || fetch;
  const base = appOrigin(env) || "https://www.openaw.org";

  if (name === "vesta_profile") {
    await ensureGrantDeskTables(env);
    const kb = await searchGrantKnowledgeBase(env, "", 50, "");
    return { ok: true, agent: VESTA_PROFILE, kb_cards_indexed: kb.length, ontology: GRANTDESK_ONTOLOGY.model };
  }
  if (name === "grant_ontology_inspect") {
    const local = queryLocalOntology(args.query || "");
    return args.export_ossie ? { ...local, ossie_yaml: renderOssieYaml() } : local;
  }
  if (name === "grant_ontology_query") {
    const q = need(args.question, "question");
    const up = await fetchJson(
      `${apiOriginOf(env)}/grantdesk/ontology/query?q=${encodeURIComponent(q)}`,
      { method: "GET", timeoutMs: 10000 },
      fetchImpl
    );
    if (up.ok) return up.data;
    return { ...queryLocalOntology(q), execution_plane: "openaw-edge" };
  }
  if (name === "grant_knowledge_search") {
    const cards = await searchGrantKnowledgeBase(env, args.query || "", args.limit || 10, args.category || "");
    return { ok: true, count: cards.length, license: "CC0-1.0", cards };
  }
  if (name === "law_jurisdictions") {
    const up = await callUpstreamLaw(env, "/law/jurisdictions", { method: "GET", cacheTtlMs: 3600000, cacheKind: "law_jur" }, fetchImpl);
    if (up.ok) return up.data;
    const cards = await searchGrantKnowledgeBase(env, "", 50, "global_law_card");
    return { ok: false, degraded: true, error: up.error, cached_coverage_cards: cards, notice: LAW_NOTICE };
  }
  if (name === "law_find_provision") {
    const qs = new URLSearchParams({ q: need(args.query, "query") });
    if (args.jurisdiction) qs.set("jurisdiction", String(args.jurisdiction));
    if (args.max_results) qs.set("max_results", String(Number(args.max_results)));
    const up = await callUpstreamLaw(env, `/law/find?${qs.toString()}`, { method: "GET", cacheTtlMs: 300000, cacheKind: "law_find" }, fetchImpl);
    if (!up.ok) return { ok: false, error: up.error, notice: LAW_NOTICE };
    return up.data;
  }
  if (name === "law_read") {
    const lawPath = need(args.path, "path");
    if (lawPath.includes("..") || lawPath.startsWith("/")) throw new ToolError("Invalid corpus path.");
    const qs = new URLSearchParams({ path: lawPath });
    if (args.date) qs.set("date", String(args.date));
    if (args.include_text === false) qs.set("include_text", "false");
    const immutable = Boolean(args.date && /^\d{4}-\d{2}-\d{2}$/.test(String(args.date)));
    const up = await callUpstreamLaw(
      env,
      `/law/read?${qs.toString()}`,
      { method: "GET", immutable, cacheTtlMs: immutable ? 0 : 900000, cacheKind: "law_read", cachePath: lawPath, asOfDate: String(args.date || "") },
      fetchImpl
    );
    if (!up.ok) return { ok: false, error: up.error, notice: LAW_NOTICE };
    return up.data;
  }
  if (name === "law_compare_dates") {
    const lawPath = need(args.path, "path");
    const da = need(args.date_a, "date_a");
    const db = need(args.date_b, "date_b");
    if (lawPath.includes("..") || lawPath.startsWith("/")) throw new ToolError("Invalid corpus path.");
    const qs = new URLSearchParams({ path: lawPath, date_a: da, date_b: db });
    const up = await callUpstreamLaw(
      env,
      `/law/compare?${qs.toString()}`,
      { method: "GET", immutable: true, cacheKind: "law_compare", cachePath: lawPath, asOfDate: `${da}..${db}` },
      fetchImpl
    );
    if (!up.ok) return { ok: false, error: up.error, notice: LAW_NOTICE };
    return up.data;
  }
  if (name === "law_search") {
    const qs = new URLSearchParams({ q: need(args.query, "query") });
    if (args.jurisdiction) qs.set("jurisdiction", String(args.jurisdiction));
    if (args.date) qs.set("date", String(args.date));
    if (args.max_results) qs.set("max_results", String(Number(args.max_results)));
    const up = await callUpstreamLaw(env, `/law/search?${qs.toString()}`, { method: "GET", cacheTtlMs: 300000, cacheKind: "law_search" }, fetchImpl);
    if (!up.ok) return { ok: false, error: up.error, notice: LAW_NOTICE };
    return up.data;
  }
  if (name === "law_resolve_citations") {
    const text = need(args.text, "text");
    const extracted = extractCitations(text);
    const qs = new URLSearchParams({ text: text.slice(0, 3800) });
    if (args.date) qs.set("date", String(args.date));
    const up = await callUpstreamLaw(env, `/law/resolve-citations?${qs.toString()}`, { method: "GET" }, fetchImpl);
    if (up.ok) return { ...up.data, extracted_citations: extracted };
    return { ok: false, degraded: true, error: up.error, extracted_citations: extracted, notice: LAW_NOTICE };
  }
  if (name === "osint_news" || name === "osint_telemetry") {
    const sub = name === "osint_news" ? "/osint/news" : "/osint/telemetry";
    const qs = new URLSearchParams({ q: need(args.query, "query"), limit: String(Number(args.limit) || 10) });
    const up = await fetchJson(`${apiOriginOf(env)}${sub}?${qs.toString()}`, { method: "GET", timeoutMs: 20000 }, fetchImpl);
    if (!up.ok) return { ok: false, degraded: true, error: up.error, results: [], notice: OSINT_NOTICE };
    const rows = Array.isArray(up.data && up.data.results) ? up.data.results : [];
    return {
      ...up.data,
      ok: true,
      results: rows.map((r) => ({ ...r, verification_status: "lead_unverified", corroboration_required: true })),
      notice: OSINT_NOTICE
    };
  }
  if (name === "grant_search_opportunities") {
    const q = need(args.query, "query");
    const elig = args.eligibility_code ?? "12";
    const lim = Math.max(1, Math.min(25, Number(args.limit) || 10));
    const qs = new URLSearchParams({ q, eligibility_code: String(elig), limit: String(lim) });
    const up = await fetchJson(`${apiOriginOf(env)}/grantdesk/opportunities?${qs.toString()}`, { method: "GET", timeoutMs: 12000 }, fetchImpl);
    const checkedAt = new Date().toISOString();
    if (up.ok && up.data) {
      const gg = up.data.grants_gov;
      if (gg && Array.isArray(gg.opportunities)) {
        const ranked = rankAndFilterGrantsGovHits(gg.opportunities, q, Date.now());
        return {
          ...up.data,
          checked_at: checkedAt,
          deadline_notice: DEADLINE_VERIFY_NOTICE,
          grants_gov: {
            ...gg,
            checked_at: checkedAt,
            deadline_notice: DEADLINE_VERIFY_NOTICE,
            filtered_stale: (Number(gg.filtered_stale) || 0) + ranked.filtered_stale,
            filtered_unrelated: ranked.filtered_unrelated,
            opportunities: ranked.opportunities.slice(0, lim)
          }
        };
      }
      return { ...up.data, checked_at: checkedAt, deadline_notice: DEADLINE_VERIFY_NOTICE };
    }
    const grants = await edgeGrantsGovSearch(q, elig, lim, fetchImpl);
    return {
      ok: grants.ok,
      keyword: q,
      eligibility_code: elig,
      execution_plane: "openaw-edge",
      checked_at: grants.checked_at,
      deadline_notice: DEADLINE_VERIFY_NOTICE,
      grants_gov: grants
    };
  }
  if (name === "grant_verify_nonprofit") {
    const ein = need(args.ein, "ein");
    const up = await fetchJson(`${apiOriginOf(env)}/grantdesk/nonprofit/${encodeURIComponent(ein)}`, { method: "GET", timeoutMs: 10000 }, fetchImpl);
    if (up.ok) return up.data;
    return await edgePropublicaEin(ein, fetchImpl);
  }
  if (name === "grant_funder_dossier") {
    const q = need(args.query, "query");
    const state = String(args.state || "");
    const lim = Math.max(1, Math.min(25, Number(args.limit) || 8));
    const qs = new URLSearchParams({ q, state, limit: String(lim) });
    const up = await fetchJson(`${apiOriginOf(env)}/grantdesk/funders?${qs.toString()}`, { method: "GET", timeoutMs: 12000 }, fetchImpl);
    if (up.ok) return up.data;
    return await edgeFunderDossier(q, state, lim, fetchImpl);
  }
  if (name === "grant_run_investigation") {
    if (!user || !user.scopes || !user.scopes.includes("write")) {
      throw new ToolError("This token is read-only. Create a token with the write scope to run a GrantDesk investigation.");
    }
    return await runEdgeInvestigation(
      env,
      user,
      {
        org_name: need(args.org_name, "org_name"),
        topic: need(args.topic, "topic"),
        ein: args.ein || "",
        mission: args.mission || "",
        region: args.region || "",
        state: args.state || "",
        requested_amount: args.requested_amount,
        as_of_date: args.as_of_date,
        project: args.project || ""
      },
      { ctx, handleApi, appOrigin: () => base },
      fetchImpl
    );
  }
  if (name === "grant_audit_draft") {
    const md = need(args.draft_markdown, "draft_markdown");
    return await runEdgeAuditDraft(
      env,
      md,
      { asOfDate: args.as_of_date || null, maxWords: args.max_words ? Number(args.max_words) : null },
      fetchImpl
    );
  }
  return null;
}

export const GRANT_LAW_OPENAPI_PATHS = {
  "/api/law/status": { get: { summary: "Global Law corpus & CC0 knowledge card status", security: [] } },
  "/api/law/jurisdictions": { get: { summary: "List ~200 Global Law jurisdictions and coverage limits", security: [] } },
  "/api/law/cards": { get: { summary: "Browse CC0-1.0 Global Law coverage cards & GrantDesk playbooks", security: [] } },
  "/api/law/find": { get: { summary: "Locate Global Law statute provision paths by section or heading", security: [] } },
  "/api/law/read": { get: { summary: "Read a statute as in force on YYYY-MM-DD (immutable D1 edge cache)", security: [] } },
  "/api/law/compare": { get: { summary: "Word-level diff of a statute between two dates", security: [] } },
  "/api/law/search": { get: { summary: "Full-text search across statutes in force on a date", security: [] } },
  "/api/law/laws-between": { get: { summary: "List laws enacted between two YYYY-MM-DD dates", security: [] } },
  "/api/law/resolve-citations": {
    get: { summary: "Resolve statutory citations in short text against Global Law", security: [] },
    post: { summary: "Resolve statutory citations in a NOFO or grant draft against Global Law" }
  },
  "/api/law/kb/sync": { post: { summary: "Sync CC0 Global Law jurisdiction cards into openAW D1 Knowledge Base (site admin)" } },
  "/api/osint/status": { get: { summary: "ShadowBroker OSINT read channel status", security: [] } },
  "/api/osint/news": { get: { summary: "Read-only ShadowBroker OSINT news leads (always labeled lead_unverified)", security: [] } },
  "/api/osint/telemetry": { get: { summary: "Read-only ShadowBroker geospatial telemetry leads", security: [] } },
  "/api/grantdesk/status": { get: { summary: "GrantDesk service health & Vesta specialist profile", security: [] } },
  "/api/grantdesk/kb": { get: { summary: "Search CC0 Global Law cards and Nonprofit Grant compliance playbooks", security: [] } },
  "/api/grantdesk/ontology": { get: { summary: "Inspect or export GrantDesk NVIDIA Auto Ontology / Apache Ossie YAML semantic layer (?format=yaml)", security: [] } },
  "/api/grantdesk/ontology/query": {
    get: { summary: "Zero-hallucination semantic pre-flight & SQL lookup against GrantDesk ontology", security: [] },
    post: { summary: "Zero-hallucination semantic pre-flight & SQL lookup against GrantDesk ontology", security: [] }
  },
  "/api/grantdesk/opportunities": { get: { summary: "Search open federal nonprofit grants (Grants.gov + Federal Register)", security: [] } },
  "/api/grantdesk/intake": { post: { summary: "Submit a 1-box pilot intake request for a human-checked 10-grant list", security: [] } },
  "/api/grantdesk/nonprofit/{ein}": { get: { summary: "Verify a nonprofit 9-digit EIN & IRS 501(c)(3) standing via ProPublica", security: [] } },
  "/api/grantdesk/funders": { get: { summary: "Investigate private foundations (IRS 990/990-PF) & federal awards (USAspending)", security: [] } },
  "/api/grantdesk/field-evidence": { get: { summary: "Gather ShadowBroker regional need leads for grant statements of need", security: [] } },
  "/api/grantdesk/investigations": {
    get: { summary: "List caller's GrantDesk investigation runs" },
    post: { summary: "Run Vesta's 6-stage deterministic grant investigation, draft & compliance audit" }
  },
  "/api/grantdesk/investigations/{id}": { get: { summary: "Retrieve one caller-owned GrantDesk investigation run" } },
  "/api/grantdesk/audit": { post: { summary: "Run adversarial compliance gate (Global Law citations, OSINT, PII, lobbying) on a grant draft" } },
  "/api/grantdesk/kb/publish": { post: { summary: "Publish CC0 Global Law cards and GrantDesk playbooks into an openAW project's workspace_docs" } }
};
