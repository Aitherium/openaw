const SNIPPETS = {
  claude: `// Add to .mcp.json (Claude Code, Cursor, Windsurf, Codex, Hermes)
{
  "mcpServers": {
    "openaw-gtm": {
      "type": "http",
      "url": "https://www.openaw.org/mcp",
      "headers": {
        "Authorization": "Bearer oaw_pat_YOUR_SCOPED_TOKEN"
      }
    }
  }
}

// Available immediately on /mcp:
// gtm_overview · gtm_upsert_company · gtm_upsert_contact · gtm_create_ticket
// gtm_define_object_schema · gtm_upsert_record · gtm_log_activity
// gtm_create_workflow · gtm_list_workflow_runs · upsert_crm_deal`,

  awdk: `# Install & enable the first-party Headless GTM pack in awdk
adk login
adk pack enable gtm-infra

# Works seamlessly against hosted openAW (/api/projects/<slug>/gtm/*)
# OR sovereign local AitherGenesis CRM (zero cloud egress).
# Tools registered: gtm_overview, gtm_upsert_company, gtm_upsert_contact,
# gtm_upsert_ticket, gtm_define_object_schema, gtm_upsert_record,
# gtm_log_activity, gtm_create_workflow, gtm_list_workflow_runs`,

  workflow: `curl -X POST https://www.openaw.org/api/projects/my-company/gtm/workflows \\
  -H "Authorization: Bearer $OPENAW_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "High-Intent Lead Fast-Track",
    "trigger_event": "contact.created",
    "conditions": [{ "field": "lead_score", "op": "gte", "value": 80 }],
    "actions": [
      { "type": "set_field", "field": "lifecycle_stage", "value": "sql" },
      { "type": "create_ticket", "subject": "Onboarding call: {{full_name}}", "priority": "high" },
      { "type": "emit_webhook", "url": "https://ops.example.com/hooks/gtm" },
      { "type": "require_decision_card", "summary": "Approve outbound proposal for {{email}}" }
    ],
    "webhook_secret": "whsec_live_your_hmac_secret"
  }'`,

  schema: `curl -X POST https://www.openaw.org/api/projects/my-company/gtm/schemas \\
  -H "Authorization: Bearer $OPENAW_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "slug": "deployments",
    "label": "Customer Deployment",
    "plural_label": "Customer Deployments",
    "fields": [
      { "name": "region", "type": "enum", "options": ["us-east", "eu-west", "on-prem"], "required": true },
      { "name": "monthly_tokens", "type": "number", "required": true },
      { "name": "sovereign_eject", "type": "boolean" },
      { "name": "renewal_date", "type": "date" }
    ]
  }'`
};

const codeBody = document.getElementById("codeBody");
const copyBtn = document.getElementById("copyCodeBtn");
let activeTab = "claude";

function renderTab(tab) {
  activeTab = SNIPPETS[tab] ? tab : "claude";
  if (codeBody) codeBody.textContent = SNIPPETS[activeTab];
  document.querySelectorAll(".tab-btn").forEach((b) => {
    const isActive = b.dataset.tab === activeTab;
    b.classList.toggle("active", isActive);
    b.setAttribute("aria-selected", isActive ? "true" : "false");
  });
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => renderTab(btn.dataset.tab));
});

if (copyBtn) {
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(SNIPPETS[activeTab] || "");
      copyBtn.textContent = "Copied!";
      setTimeout(() => { copyBtn.textContent = "Copy snippet"; }, 1600);
    } catch {
      copyBtn.textContent = "Select & copy";
    }
  });
}

renderTab("claude");

const DEMO_STEPS = [
  {
    step: 1,
    badge: "ZEROAUTHY OIDC VERIFIED",
    badgeClass: "",
    proto: "OIDC + PKCE · ZeroAuthy",
    note: "One ZeroAuthy login unlocks openAW, SalesCompel, and SignXLine with private-Space ACLs.",
    kv: [
      ["IDENTITY PROVIDER", "ZeroAuthy 1.0 (Apache-2.0 OIDC + PKCE)"],
      ["SIGNED-IN REP", "ace@occupysaas.org (role: lead)"],
      ["SCOPED AGENT TOKEN", "oaw_pat_gtm_live_... (scopes: read, write)"],
      ["SPACE ISOLATION", "p/revops-hq (private · non-members get 404)"],
      ["SALESCOMPEL DEAL", "Waiting for inbound lead sync..."],
      ["SIGNXLINE ENVELOPE", "Not issued yet"],
    ],
    log: [
      "08:01:02Z [ZeroAuthy]  GET /auth/zeroauthy/callback -> PKCE S256 verified",
      "08:01:02Z [ACL]        Mapped claim role=lead -> Space p/revops-hq (owner/lead)",
      "08:01:03Z [MCP]        Agent connected -> POST https://www.openaw.org/mcp (17 GTM tools)",
    ].join("\n"),
  },
  {
    step: 2,
    badge: "SALESCOMPEL: NEGOTIATION (SQL)",
    badgeClass: "",
    proto: "HMAC-SHA256 · X-SalesCompel-Signature",
    note: "SalesCompel webhook synced deal + contact; declarative GTM workflow auto-promoted SQL.",
    kv: [
      ["COMPANY", "Apex Logistics (apexlogistics.io · $48,000 ARR)"],
      ["PRIMARY CONTACT", "Dana Ruiz, VP Ops (lead_score: 94 -> SQL)"],
      ["SALESCOMPEL DEAL", "Enterprise CRM + SSO Migration ($48,000/yr)"],
      ["DEAL STAGE", "negotiation (Deal Card posted to #deals)"],
      ["WORKFLOW FIRED", "SQL Fast-Track (contact.created -> set_field=sql)"],
      ["SIGNXLINE ENVELOPE", "env_apex_msa_2027 (sent to dana@apexlogistics.io)"],
    ],
    log: [
      "08:01:14Z [SalesCompel] POST /api/projects/revops-hq/integrations/salescompel/webhook",
      "08:01:14Z [HMAC]        X-SalesCompel-Signature: sha256=8f4c...e91a (constant-time OK)",
      "08:01:14Z [GTM Engine]  POST /gtm/contacts -> dana@apexlogistics.io (lead_score=94)",
      "08:01:14Z [Workflow]    Rule 'SQL Fast-Track' matched (94 >= 80) -> lifecycle_stage='sql'",
      "08:01:15Z [SignXLine]   Envelope env_apex_msa_2027 dispatched ($48,000 Enterprise MSA)",
    ].join("\n"),
  },
  {
    step: 3,
    badge: "SIGNXLINE SIGNED → CLOSED WON",
    badgeClass: "won",
    proto: "HMAC-SHA256 · SignXLine → SalesCompel",
    note: "Customer signed in SignXLine; SalesCompel deal auto-advanced to closed_won with zero manual entry.",
    kv: [
      ["SIGNXLINE EVENT", "envelope.completed (signed by Dana Ruiz)"],
      ["SALESCOMPEL STAGE", "negotiation -> closed_won (auto-advanced)"],
      ["RECOGNIZED ARR", "$48,000/yr rolled up in /gtm/overview"],
      ["CUSTOM OBJECT", "deployments/dep_apex_01 validated (region: on-prem)"],
      ["AUDIT TRAIL", "Appended to unified timeline (/gtm/activities)"],
      ["OUTBOUND WEBHOOK", "Signed X-OpenAW-GTM-Signature dispatched to billing"],
    ],
    log: [
      "08:02:08Z [SignXLine]   POST /api/projects/revops-hq/integrations/signx/webhook",
      "08:02:08Z [HMAC]        Signature verified -> envelope env_apex_msa_2027 SIGNED",
      "08:02:08Z [SalesCompel] advanceDealOnSignxSigned() -> stage='closed_won' ($48,000)",
      "08:02:09Z [GTM Engine]  Event 'deal.stage_changed' dispatched -> 2 workflows matched",
      "08:02:09Z [Custom Obj]  POST /gtm/objects/deployments/records -> schema OK (201)",
    ].join("\n"),
  },
  {
    step: 4,
    badge: "CLIENT SPACE LIVE · DECISION GATE",
    badgeClass: "gate",
    proto: "Auto-Provisioned Space + Decision Card",
    note: "Isolated Client Space + onboarding ticket created; risky external actions pause on a 1-tap Decision Card.",
    kv: [
      ["CLIENT SPACE", "p/apex-logistics-delivery (private, invite-only)"],
      ["ONBOARDING TICKET", "gtkt_8841 + Gidora 0.1.0-rc1 Issue · Assigned to RevOps"],
      ["WORKFLOW LEDGER", "grun_9012 logged (status: awaiting_decision)"],
      ["DECISION CARD GATE", "Approve kickoff email + Stripe invoice to Dana Ruiz?"],
      ["PER-SEAT SAAS TAX", "$0/seat (replaced Salesforce + Okta + DocuSign + Jira + Zapier)"],
      ["ENTERPRISE LICENSE", "Commercial AitherOS / UpRizeOS + OccupySaaS (Contact Us)"],
    ],
    log: [
      "08:02:10Z [openAW]      Auto-provisioned private Client Space: p/apex-logistics-delivery",
      "08:02:10Z [Workflow]    Action create_ticket -> gtkt_8841 ('Onboard Apex Logistics')",
      "08:02:10Z [Workflow]    Action emit_webhook -> HTTPS POST signed (200 OK)",
      "08:02:10Z [Safety Gate] Action require_decision_card -> PAUSED (awaiting human 1-tap)",
      "08:02:10Z [Complete]    Full lead-to-cash cycle audited in 68s · 0 manual CRM clicks",
    ].join("\n"),
  },
];

let demoIdx = 0;
let demoTimer = null;

function renderDemoStep(index) {
  demoIdx = Math.max(0, Math.min(DEMO_STEPS.length - 1, index));
  const cur = DEMO_STEPS[demoIdx];
  const badge = document.getElementById("demoStageBadge");
  if (badge) {
    badge.textContent = cur.badge;
    badge.className = "demo-badge" + (cur.badgeClass ? " " + cur.badgeClass : "");
  }
  const protoTag = document.getElementById("demoProtoTag");
  if (protoTag) protoTag.textContent = cur.proto;
  const statusNote = document.getElementById("demoStatusNote");
  if (statusNote) statusNote.textContent = "Demo data · " + cur.note;
  const demoLog = document.getElementById("demoLog");
  if (demoLog) demoLog.textContent = cur.log;

  const kvEl = document.getElementById("demoKvList");
  if (kvEl) {
    while (kvEl.firstChild) kvEl.removeChild(kvEl.firstChild);
    cur.kv.forEach(([k, v]) => {
      const row = document.createElement("div");
      row.className = "demo-kv";
      const kSpan = document.createElement("span");
      kSpan.textContent = k;
      const vSpan = document.createElement("span");
      vSpan.style.textAlign = "right";
      vSpan.style.fontWeight = "500";
      vSpan.textContent = v;
      row.appendChild(kSpan);
      row.appendChild(vSpan);
      kvEl.appendChild(row);
    });
  }

  document.querySelectorAll(".demo-step-btn").forEach((btn, i) => {
    const isActive = i === demoIdx;
    btn.classList.toggle("active", isActive);
    btn.classList.toggle("done", i < demoIdx);
    btn.setAttribute("aria-selected", isActive ? "true" : "false");
  });
  const nextBtn = document.getElementById("demoNextBtn");
  if (nextBtn) {
    nextBtn.textContent =
      demoIdx < DEMO_STEPS.length - 1 ? `Next: Step 0${demoIdx + 2} →` : "Replay Step 01 ↺";
  }
}

document.querySelectorAll(".demo-step-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    renderDemoStep(Number(btn.dataset.demoStep) - 1);
  });
});

const demoNextBtn = document.getElementById("demoNextBtn");
if (demoNextBtn) {
  demoNextBtn.addEventListener("click", () => {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    renderDemoStep((demoIdx + 1) % DEMO_STEPS.length);
  });
}

const demoResetBtn = document.getElementById("demoResetBtn");
if (demoResetBtn) {
  demoResetBtn.addEventListener("click", () => {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    renderDemoStep(0);
  });
}

const demoAutoBtn = document.getElementById("demoAutoBtn");
if (demoAutoBtn) {
  demoAutoBtn.addEventListener("click", () => {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    renderDemoStep(0);
    demoTimer = setInterval(() => {
      if (demoIdx >= DEMO_STEPS.length - 1) {
        clearInterval(demoTimer);
        demoTimer = null;
        return;
      }
      renderDemoStep(demoIdx + 1);
    }, 1900);
  });
}

renderDemoStep(0);
