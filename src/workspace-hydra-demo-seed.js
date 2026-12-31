// src/workspace-hydra-demo-seed.js — Idempotent Lead/Admin-Gated Occupy Hydra Demo Seeder
// Populates Customers #1 (aitherium) and #2 (occupysaas) across all Occupy Hydra heads
// (Servidora ITSM, Sophidora Knowledge, Whisperwell Chat, SereneHR People, Ops Autopilot,
// and UprizeOS Sovereign Roles) with strictly first-party, zero-PII, zero-third-party-customer-name data.
//
// Security invariants:
//   - Strictly lead/owner/site-admin gated (401 unauth, 403 non-lead).
//   - 100% idempotent (safe to re-run without duplicate rows).
//   - Zero private third-party customer names on any public or anonymous surface.

import { ensureServidoraTables } from "./workspace-servidora.js";
import { ensureSophidoraTables } from "./workspace-sophidora.js";
import { ensureWhisperwellTables } from "./workspace-whisperwell.js";
import { ensureSereneHrTables } from "./workspace-serenehr.js";
import { ensureHydraOpsTables, HYDRA_GENESIS_HASH } from "./workspace-hydra-ops.js";
import { ensureUprizeRolesTables, UPRIZE_ROLE_IDS } from "./workspace-uprize-roles.js";
import { ensureGreetwellTables, seedGreetwellDemo } from "./workspace-greetwell.js";
import { ensureDatawellTables, seedDatawellDemo } from "./workspace-datawell.js";

function canonicalJsonDemo(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJsonDemo).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonDemo(value[k])}`).join(",")}}`;
}

async function sha256HexDemo(str) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const DEMO_PROFILES = Object.freeze({
  aitherium: {
    orgName: "Aitherium Platform",
    domain: "aitherium.com",
    incidents: [
      {
        number: "INC0002001",
        short_description: "AitherMesh WireGuard peer handshake jitter on edge-west-2",
        description: "Intermittent 180ms RTT spike observed on edge-west-2 Headscale relay.",
        state: "in_progress",
        impact: 2,
        urgency: 1,
        priority: 2,
        category: "network",
        assignment_group: "sre-oncall",
        linked_gidora_key: "AIT-401",
        linked_kb_article_id: "KB0002001"
      },
      {
        number: "INC0002002",
        short_description: "ZeroAuthy OIDC key rotation verification for AitherOS Appliance v1.4",
        description: "Scheduled JWKS key rotation validation across sovereign appliance nodes.",
        state: "new",
        impact: 2,
        urgency: 2,
        priority: 3,
        category: "access",
        assignment_group: "identity-ops",
        linked_gidora_key: "AIT-402",
        linked_kb_article_id: "KB0002002"
      }
    ],
    articles: [
      {
        article_number: "KB0002001",
        space_key: "RUNBOOKS",
        slug: "aithermesh-wireguard-jitter-triage",
        title: "AitherMesh WireGuard Peer Jitter Triage Runbook",
        summary: "Step-by-step diagnostic procedure for Headscale DERP fallback and WireGuard MTU tuning.",
        body_md: "# AitherMesh WireGuard Peer Jitter Triage\n\n## Symptoms\nElevated RTT (>150ms) between mesh peers.\n\n## Resolution\n1. Inspect `tailscale status` and Headscale route advertisements.\n2. Confirm UDP 41641 direct traversal is unblocked.\n3. Verify MTU 1280 on overlay interfaces.",
        category: "network",
        labels: ["aithermesh", "wireguard", "runbook"]
      },
      {
        article_number: "KB0002002",
        space_key: "KB",
        slug: "zeroauthy-jwks-rotation-guide",
        title: "ZeroAuthy OIDC JWKS Zero-Downtime Key Rotation",
        summary: "How to rotate signing keys in ZeroAuthy IdP without invalidating active appliance sessions.",
        body_md: "# ZeroAuthy JWKS Rotation\n\n1. Publish next public JWK alongside active key.\n2. Wait 2x token TTL.\n3. Promote new key as primary and retire old key.",
        category: "security",
        labels: ["zeroauthy", "oidc", "security"]
      }
    ],
    streams: [
      { name: "ops-autopilot", description: "60-second Morning Brief, T1/T2 Decision Cards & SLA alerts" },
      { name: "aither-engineering", description: "Core platform, AitherMesh, MicroSec & release engineering" }
    ],
    messages: [
      { stream: "ops-autopilot", topic: "Morning Brief", content: "Morning Brief ready: INC0002001 linked to AIT-401 and KB0002001. Zero SLA breaches overnight." },
      { stream: "aither-engineering", topic: "AitherMesh", content: "Tracking peer relay latency under INC0002001 — mitigation documented in KB0002001." }
    ],
    employees: [
      { employee_number: "EMP-1001", full_name: "Elena Vance", work_email: "elena@aitherium.com", title: "Principal Systems Architect", department: "Platform Engineering", location: "Remote (US)" },
      { employee_number: "EMP-1002", full_name: "Marcus Chen", work_email: "marcus@aitherium.com", title: "Security & Governance Lead", department: "Trust & MicroSec", location: "Remote (US)" },
      { employee_number: "EMP-1003", full_name: "Nadia Okafor", work_email: "nadia@aitherium.com", title: "ITSM & Operations Engineer", department: "Sovereign Ops", location: "Remote (EU)" }
    ],
    checklist: {
      title: "Sovereign Engineer Onboarding — Nadia Okafor",
      kind: "onboarding",
      servidora_ticket_ref: "INC0002002",
      items: [
        { label: "Provision ZeroAuthy OIDC + WebAuthn passkey", done: true },
        { label: "Enroll awnix workstation into AitherMesh", done: true },
        { label: "Review Sophidora RUNBOOKS space (KB0002001)", done: false }
      ]
    }
  },
  occupysaas: {
    orgName: "OccupySaaS Collective",
    domain: "occupysaas.org",
    incidents: [
      {
        number: "INC0003001",
        short_description: "Clean-room OpenAPI conformance gate for Servidora + Sophidora S6",
        description: "Verify cross-app incident-to-KB link flows and unmodified client compatibility tests.",
        state: "in_progress",
        impact: 2,
        urgency: 2,
        priority: 3,
        category: "software",
        assignment_group: "maintainers",
        linked_gidora_key: "OCC-101",
        linked_kb_article_id: "KB0003001"
      },
      {
        number: "INC0003002",
        short_description: "Contributor onboarding: ZeroAuthy + Gidora + Whisperwell workspace access",
        description: "Self-service onboarding checklist for new OccupySaaS clean-room contributors.",
        state: "new",
        impact: 3,
        urgency: 2,
        priority: 4,
        category: "onboarding",
        assignment_group: "community-ops",
        linked_gidora_key: "OCC-102",
        linked_kb_article_id: "KB0003002"
      }
    ],
    articles: [
      {
        article_number: "KB0003001",
        space_key: "KB",
        slug: "clean-room-spec-and-plan-workflow",
        title: "OccupySaaS Clean-Room Spec, Plan & Verification Workflow",
        summary: "How contributors claim issues, author clean-room specs, pass separate review, and ship Apache-2.0 replacements.",
        body_md: "# Clean-Room Workflow\n\n1. Claim an unblocked path issue.\n2. Document public protocol compatibility with `x-source` citations.\n3. Verify full test, contract, and leak suites before opening a PR.",
        category: "guide",
        labels: ["clean-room", "contributing", "openapi"]
      },
      {
        article_number: "KB0003002",
        space_key: "RUNBOOKS",
        slug: "occupy-hydra-self-host-quickstart",
        title: "Occupy Hydra Sovereign Stack Self-Host Quickstart",
        summary: "Deploy ZeroAuthy, SalesCompel, Gidora, Servidora, Sophidora, Whisperwell, and SereneHR together.",
        body_md: "# Occupy Hydra Quickstart\n\nDeploy all Apache-2.0 services behind ZeroAuthy OIDC with zero per-seat SaaS tax.",
        category: "onboarding",
        labels: ["hydra", "self-host", "quadlet"]
      }
    ],
    streams: [
      { name: "hydra-maintainers", description: "Cross-repo coordination across ZeroAuthy, SalesCompel, Gidora, Servidora, Sophidora, Whisperwell & SereneHR" },
      { name: "clean-room-reviews", description: "Spec approvals, OpenAPI contract checks & security reviews" }
    ],
    messages: [
      { stream: "hydra-maintainers", topic: "Release Readiness", content: "All 7 OccupySaaS heads wired into openAW Business Suite — tracking conformance in INC0003001 / OCC-101 / KB0003001." },
      { stream: "clean-room-reviews", topic: "Contributor Onboarding", content: "New contributors can follow KB0003002 and track onboarding tickets via INC0003002." }
    ],
    employees: [
      { employee_number: "EMP-2001", full_name: "Samira Patel", work_email: "samira@occupysaas.org", title: "Release Maintainer", department: "Core Maintainers", location: "Remote (UK)" },
      { employee_number: "EMP-2002", full_name: "Devon Brooks", work_email: "devon@occupysaas.org", title: "Clean-Room Protocol Reviewer", department: "Security & Compat", location: "Remote (US)" }
    ],
    checklist: {
      title: "Contributor Onboarding — Devon Brooks",
      kind: "onboarding",
      servidora_ticket_ref: "INC0003002",
      items: [
        { label: "Verify DCO sign-off & CLEAN_ROOM.md attestation", done: true },
        { label: "Join Whisperwell #hydra-maintainers & #clean-room-reviews", done: true },
        { label: "Complete OpenAPI x-source review walkthrough (KB0003001)", done: false }
      ]
    }
  }
});

function buildGenericDemoProfile(project) {
  const slug = String((project && project.slug) || "workspace").toLowerCase();
  const org = String((project && project.name) || slug);
  return {
    orgName: org,
    domain: `${slug}.example`,
    incidents: [
      {
        number: "INC0004001",
        short_description: `Workspace onboarding verification for ${org}`,
        description: `Initial sovereign ITSM readiness check for s/${slug}.`,
        state: "new",
        impact: 2,
        urgency: 2,
        priority: 3,
        category: "onboarding",
        assignment_group: "service-desk",
        linked_gidora_key: "",
        linked_kb_article_id: "KB0004001"
      }
    ],
    articles: [
      {
        article_number: "KB0004001",
        space_key: "KB",
        slug: "workspace-operations-handbook",
        title: `${org} Operations Handbook`,
        summary: `Core SOP and sovereign operations handbook for ${org}.`,
        body_md: `# ${org} Operations Handbook\n\nSovereign ITSM, Wiki, Chat, HR & Ops Autopilot quickstart.`,
        category: "guide",
        labels: ["handbook", "operations"]
      }
    ],
    streams: [
      { name: "ops-autopilot", description: `Morning Brief & Decision Cards for ${org}` }
    ],
    messages: [
      { stream: "ops-autopilot", topic: "Welcome", content: `Welcome to ${org} Occupy Hydra Business Suite (INC0004001 · KB0004001).` }
    ],
    employees: [
      { employee_number: "EMP-4001", full_name: "Workspace Lead", work_email: `lead@${slug}.example`, title: "Operations Lead", department: "Operations", location: "Remote" }
    ],
    checklist: {
      title: `${org} Sovereign Stack Launch Checklist`,
      kind: "onboarding",
      servidora_ticket_ref: "INC0004001",
      items: [
        { label: "Verify ZeroAuthy SSO & Space RBAC", done: true },
        { label: "Configure Morning Brief T1/T2 policies", done: false }
      ]
    }
  };
}

export async function seedHydraWorkspaceDemo(env, deps, { project, actorLogin = "admin", actorUserId = "", seedExtraHook = null }) {
  const { one, run, newId, nowIso } = deps;
  const slug = String(project.slug || "").toLowerCase();
  const profile = DEMO_PROFILES[slug] || buildGenericDemoProfile(project);
  const now = nowIso();
  const slaDue = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();

  await ensureServidoraTables(env);
  await ensureSophidoraTables(env);
  await ensureWhisperwellTables(env);
  await ensureSereneHrTables(env);
  await ensureGreetwellTables(env);
  await ensureDatawellTables(env);
  await ensureHydraOpsTables(env);
  await ensureUprizeRolesTables(env);

  const counts = {
    servidora_incidents: 0,
    sophidora_articles: 0,
    whisperwell_streams: 0,
    whisperwell_messages: 0,
    serenehr_employees: 0,
    serenehr_checklists: 0,
    hydra_decisions: 0,
    hydra_receipts: 0,
    uprize_roles: 0
  };

  // 1. Servidora Incidents (idempotent by project_id + number)
  for (const inc of profile.incidents) {
    const ex = await one(env, "SELECT id FROM project_servidora_incidents WHERE project_id = ? AND number = ?", project.id, inc.number);
    if (!ex) {
      await run(
        env,
        `INSERT INTO project_servidora_incidents
          (id, project_id, number, short_description, description, state, impact, urgency, priority, category,
           caller_id, assigned_to, assignment_group, sla_target_at, sla_status, linked_deal_id,
           linked_gidora_key, linked_kb_article_id, linked_problem_id, ai_triage_json, external_sys_id,
           external_url, last_event_id, created_by, created_at, updated_at, resolved_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'on_track','',?,?,?,'{}','','','',?,?,?,NULL)`,
        newId("inc"), project.id, inc.number, inc.short_description, inc.description,
        inc.state, inc.impact, inc.urgency, inc.priority, inc.category,
        actorLogin, actorLogin, inc.assignment_group, slaDue,
        inc.linked_gidora_key || "", inc.linked_kb_article_id || "", "",
        actorLogin, now, now
      );
      counts.servidora_incidents += 1;
    }
  }

  // 2. Sophidora Spaces & Articles (idempotent by project_id + article_number)
  for (const spKey of ["KB", "RUNBOOKS"]) {
    const spEx = await one(env, "SELECT id FROM project_sophidora_spaces WHERE project_id = ? AND space_key = ?", project.id, spKey);
    if (!spEx) {
      await run(
        env,
        `INSERT OR IGNORE INTO project_sophidora_spaces (id, project_id, space_key, name, description, visibility, icon, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,'space',?,?,?,?)`,
        newId("ks"), project.id, spKey, spKey === "KB" ? "Knowledge Base" : "Operations Runbooks",
        `${profile.orgName} ${spKey}`, spKey.slice(0, 2), actorLogin, now, now
      );
    }
  }
  for (const art of profile.articles) {
    const ex = await one(env, "SELECT id FROM project_sophidora_articles WHERE project_id = ? AND article_number = ?", project.id, art.article_number);
    if (!ex) {
      const sp = await one(env, "SELECT id FROM project_sophidora_spaces WHERE project_id = ? AND space_key = ?", project.id, art.space_key);
      const artId = newId("kba");
      await run(
        env,
        `INSERT INTO project_sophidora_articles
          (id, project_id, space_id, space_key, article_number, slug, title, summary, body_md, status,
           category, labels_json, version, helpful_yes, helpful_no, view_count, ai_generated,
           external_id, external_url, author_login, updated_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,'published',?,?,1,3,0,12,0,'','',?,?,?,?)`,
        artId, project.id, (sp && sp.id) || "", art.space_key, art.article_number, art.slug,
        art.title, art.summary, art.body_md, art.category, JSON.stringify(art.labels),
        actorLogin, actorLogin, now, now
      );
      await run(
        env,
        `INSERT INTO project_sophidora_revisions (id, project_id, article_id, version, title, body_md, change_note, editor_login, sha256, created_at)
         VALUES (?,?,?,1,?,?,'Initial demo seed',?,?,?)`,
        newId("kbr"), project.id, artId, art.title, art.body_md, actorLogin, "0".repeat(64), now
      );
      counts.sophidora_articles += 1;
    }
  }

  // 3. Whisperwell Channels & Topic Messages (native openAW channels + messages + project_whisperwell_messages, idempotent)
  const channelIds = new Map();
  for (const st of profile.streams) {
    let ch = await one(env, "SELECT id FROM channels WHERE project_id = ? AND LOWER(key) = LOWER(?)", project.id, st.name);
    if (!ch) {
      const cid = newId("ch");
      await run(
        env,
        `INSERT INTO channels (id, project_id, key, name, type, position) VALUES (?,?,?,?,'text',50)`,
        cid, project.id, st.name, st.name
      );
      ch = { id: cid };
      counts.whisperwell_streams += 1;
    }
    channelIds.set(st.name, ch.id);
    if (actorUserId) {
      await run(
        env,
        `INSERT OR IGNORE INTO project_whisperwell_subscriptions (project_id, user_id, channel_id, color, is_muted, subscribed_at)
         VALUES (?,?,?,'#4f46e5',0,?)`,
        project.id, actorUserId, ch.id, now
      );
    }
  }
  for (const msg of profile.messages) {
    const cid = channelIds.get(msg.stream);
    if (!cid) continue;
    const ex = await one(
      env,
      `SELECT m.id FROM messages m
         JOIN project_whisperwell_messages wm ON wm.message_id = m.id
        WHERE wm.project_id = ? AND wm.channel_id = ? AND wm.topic = ? AND m.body = ? LIMIT 1`,
      project.id, cid, msg.topic, msg.content
    );
    if (!ex) {
      const mid = newId("msg");
      await run(
        env,
        `INSERT INTO messages (id, channel_id, author_id, body, created_at) VALUES (?,?,?,?,?)`,
        mid, cid, actorUserId || actorLogin, msg.content, now
      );
      await run(
        env,
        `INSERT INTO project_whisperwell_messages (project_id, message_id, channel_id, topic, msg_type, recipients_json, created_at)
         VALUES (?,?,?,?,'stream','[]',?)`,
        project.id, mid, cid, msg.topic, now
      );
      counts.whisperwell_messages += 1;
    }
  }

  // 4. SereneHR Employees & Onboarding Checklist (idempotent)
  let firstEmpId = "";
  for (const emp of profile.employees) {
    let ex = await one(env, "SELECT id FROM project_serenehr_employees WHERE project_id = ? AND employee_number = ?", project.id, emp.employee_number);
    if (!ex) {
      const eid = newId("emp");
      const parts = String(emp.full_name || "Team Member").trim().split(/\s+/);
      const firstName = parts[0] || "Team";
      const lastName = parts.slice(1).join(" ") || "Member";
      await run(
        env,
        `INSERT INTO project_serenehr_employees
          (id, project_id, employee_number, first_name, last_name, work_email, job_title, department, location,
           employment_status, hire_date, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,'active','2026-01-15',?,?,?)`,
        eid, project.id, emp.employee_number, firstName, lastName, emp.work_email, emp.title, emp.department, emp.location,
        actorLogin, now, now
      );
      ex = { id: eid };
      counts.serenehr_employees += 1;
    }
    if (!firstEmpId) firstEmpId = ex.id;
  }
  if (firstEmpId && profile.checklist) {
    const exChk = await one(
      env,
      "SELECT id FROM project_serenehr_checklists WHERE project_id = ? AND title = ? LIMIT 1",
      project.id, profile.checklist.title
    );
    if (!exChk) {
      await run(
        env,
        `INSERT INTO project_serenehr_checklists
          (id, project_id, employee_id, kind, title, status, items_json, servidora_ticket_ref, signxline_envelope_ref, owner_id, created_at, updated_at)
         VALUES (?,?,?,?,?,'in_progress',?,?,'',?,?,?)`,
        newId("chk"), project.id, firstEmpId, profile.checklist.kind, profile.checklist.title,
        JSON.stringify(profile.checklist.items), profile.checklist.servidora_ticket_ref || "", actorUserId || actorLogin, now, now
      );
      counts.serenehr_checklists += 1;
    }
  }

  // 5. Hydra Ops Morning Brief (T1 Batch Decision, T2 Fail-Closed Decision, T0 Sealed Receipt, Earned Autonomy)
  const t1Idem = `demo:${slug}:t1:ticket_to_kb`;
  const exT1 = await one(env, "SELECT id FROM project_hydra_decisions WHERE project_id = ? AND idempotency_key = ?", project.id, t1Idem);
  if (!exT1) {
    await run(
      env,
      `INSERT INTO project_hydra_decisions
        (id, project_id, event_id, idempotency_key, head, event_type, playbook, trust_tier, batch_approvable,
         escalation_reason, title, summary, facts_json, options_json, payload_json, status, edited, created_at)
       VALUES (?,?,?,?,?,?,?,'T1',1,'',?,?,?,?,?,'open',0,?)`,
      newId("hdc"), project.id, `ev_${slug}_t1`, t1Idem, "servidora", "incident.resolved", "ticket_to_kb",
      `Publish Sophidora Runbook Draft for ${profile.incidents[0].number}`,
      `Sovereign local AI drafted ${profile.articles[0].article_number} from resolved incident ${profile.incidents[0].number} ($0 cloud egress).`,
      JSON.stringify([`Incident: ${profile.incidents[0].number}`, `KB Draft: ${profile.articles[0].article_number}`, "AI cost: $0 local"]),
      JSON.stringify([{ id: "approve", label: "Publish KB" }, { id: "reject", label: "Discard Draft" }]),
      JSON.stringify({ incident_number: profile.incidents[0].number, article_number: profile.articles[0].article_number }),
      now
    );
    counts.hydra_decisions += 1;
  }

  const t2Idem = `demo:${slug}:t2:cve_to_patch`;
  const exT2 = await one(env, "SELECT id FROM project_hydra_decisions WHERE project_id = ? AND idempotency_key = ?", project.id, t2Idem);
  if (!exT2) {
    await run(
      env,
      `INSERT INTO project_hydra_decisions
        (id, project_id, event_id, idempotency_key, head, event_type, playbook, trust_tier, batch_approvable,
         escalation_reason, title, summary, facts_json, options_json, payload_json, status, edited, created_at)
       VALUES (?,?,?,?,?,?,?,'T2',0,'hard_t2_floor',?,?,?,?,?,'open',0,?)`,
      newId("hdc"), project.id, `ev_${slug}_t2`, t2Idem, "microsec", "cve.critical", "cve_to_patch",
      `Apply Signed awpatch Security Hotfix (${profile.orgName})`,
      "Hard T2 safety floor: requires individual human sign-off before production patch rollout.",
      JSON.stringify(["Playbook: cve_to_patch (Hard T2 Floor)", "awseal proof verified", "Zero auto-batch allowed"]),
      JSON.stringify([{ id: "approve", label: "Approve Patch" }, { id: "reject", label: "Hold" }]),
      JSON.stringify({ severity: "critical", target_org: profile.orgName }),
      now
    );
    counts.hydra_decisions += 1;
  }

  const exRcpt = await one(env, "SELECT id FROM project_hydra_receipts WHERE project_id = ? AND event_id = ?", project.id, `ev_${slug}_t0`);
  if (!exRcpt) {
    const headRow = await one(
      env,
      "SELECT receipt_hash FROM project_hydra_receipts WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
      project.id
    );
    const prevHash = (headRow && headRow.receipt_hash) || HYDRA_GENESIS_HASH;
    const rcptId = newId("hrc");
    const steps = [
      { step_id: "s01_servidora_sla_check", order: 1, head: "servidora", action: "sla_sweep", endpoint: "/api/servidora/1/sla", idempotency_key: `demo:${slug}:t0:s01`, params: {}, status: "executed", rollback: { step_id: "s01_servidora_sla_check", head: "servidora", rollback_action: "noop", reversible: true } }
    ];
    const rollbackPlan = [{ step_id: "s01_servidora_sla_check", head: "servidora", rollback_action: "noop", reversible: true }];
    const anbCells = [{ cell_id: "cell_plan", cell_type: "plan", title: "Hydra Playbook: deal_to_delivery", trust_tier: "T0", step_count: 1 }];
    const core = {
      schema: "aither.anb.receipt/v1",
      record_type: "execution",
      id: rcptId,
      project_id: project.id,
      event_id: `ev_${slug}_t0`,
      decision_id: null,
      target_receipt_id: null,
      target_receipt_hash: null,
      playbook: "deal_to_delivery",
      trust_tier: "T0",
      steps,
      rollback_plan: rollbackPlan,
      anb_cells: anbCells,
      prev_hash: prevHash,
      executed_by: "autopilot:t0",
      rollback_reason: null,
      created_at: now
    };
    const rcptHash = await sha256HexDemo(canonicalJsonDemo(core));
    await run(
      env,
      `INSERT INTO project_hydra_receipts
        (id, project_id, event_id, decision_id, record_type, target_receipt_id, target_receipt_hash,
         playbook, trust_tier, status, steps_json, rollback_plan_json, anb_cells_json,
         prev_hash, receipt_hash, executed_by, created_at)
       VALUES (?,?,?,NULL,'execution',NULL,NULL,'deal_to_delivery','T0','executed',?,?,?,?,?,'autopilot:t0',?)`,
      rcptId, project.id, `ev_${slug}_t0`, JSON.stringify(steps), JSON.stringify(rollbackPlan), JSON.stringify(anbCells),
      prevHash, rcptHash, now
    );
    counts.hydra_receipts += 1;
  }

  // Earned Autonomy demo baseline (31/32 untouched -> promotion prompt visible)
  await run(
    env,
    `INSERT OR IGNORE INTO project_hydra_autonomy (project_id, playbook, total_decisions, untouched_approvals, edited_approvals, rejections, updated_at)
     VALUES (?,'ticket_to_kb',32,31,1,0,?)`,
    project.id, now
  );

  // 6. UprizeOS Sovereign Roles (all 4 enabled with Plane 2 secure-secrets active)
  for (const roleId of UPRIZE_ROLE_IDS) {
    const exRole = await one(env, "SELECT id FROM workspace_uprize_roles WHERE project_id = ? AND role_id = ?", project.id, roleId);
    if (!exRole) {
      await run(
        env,
        `INSERT INTO workspace_uprize_roles
          (id, project_id, role_id, enabled, posture_status, config_json, audit_score, last_audited_at, updated_by, created_at, updated_at)
         VALUES (?,?,?,1,'healthy','{}',100,?,?,?,?)`,
        newId("upr"), project.id, roleId, now, actorLogin, now, now
      );
      counts.uprize_roles += 1;
    }
  }

  // 7. Greetwell Support (Intercom-compatible customer inbox, contacts & Help Center)
  const greetCounts = await seedGreetwellDemo(env, deps, { project, actorLogin, now });
  // 8. Datawell Lakehouse (Databricks-compatible Unity Catalog, SQL notebook & jobs)
  const dataCounts = await seedDatawellDemo(env, deps, { project, actorLogin, now });

  let extra = {};
  if (typeof seedExtraHook === "function") {
    extra = (await seedExtraHook(env, deps, { project, profile, actorLogin, now })) || {};
  }

  const combined = { ...counts, ...greetCounts, ...dataCounts, ...extra };
  const totalInserted = Object.values(combined).reduce((a, b) => a + (Number(b) || 0), 0);

  return {
    ok: true,
    slug: project.slug,
    org_name: profile.orgName,
    idempotent: totalInserted === 0,
    inserted: combined
  };
}

export function createHydraDemoSeedRoutes(deps) {
  const { json, fail, deny, loadProject, membershipOf, can, isSiteAdmin, audit, seedExtraHook } = deps;

  return [
    ["POST", /^\/api\/projects\/([\w-]+)\/hydra-ops\/seed-demo$/, async ({ env, user }, slug) => {
      if (!user || user.banned_at) fail(401, "sign_in_required", "Sign in required to seed Occupy Hydra demo workspace");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      const admin = typeof isSiteAdmin === "function" && isSiteAdmin(user, env);
      const canRead = admin || (typeof can === "function" ? can("read", { user, membership, project }) : (project.visibility !== "private" || Boolean(membership && !membership.banned_at)));
      if (!canRead) {
        fail(404, "not_found", "Project not found");
      }
      const isLeadUser =
        admin ||
        (typeof can === "function" && can("lead", { user, membership, project, env })) ||
        Boolean(membership && !membership.banned_at && ["owner", "lead"].includes(membership.role));
      if (!isLeadUser) {
        if (typeof deny === "function") deny("Only Space leads, owners, or site administrators can seed demo data");
        fail(403, "forbidden", "Only Space leads, owners, or site administrators can seed demo data");
      }
      const res = await seedHydraWorkspaceDemo(env, deps, {
        project,
        actorLogin: String(user.login || user.id || "admin").slice(0, 80),
        actorUserId: String(user.id || "").slice(0, 80),
        seedExtraHook
      });
      if (typeof audit === "function") {
        await audit(env, {
          projectId: project.id,
          actorId: user.id,
          action: "hydra.demo.seed",
          target: project.slug,
          detail: res.inserted
        });
      }
      return json(res, res.idempotent ? 200 : 201);
    }]
  ];
}
