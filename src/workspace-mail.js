// src/workspace-mail.js — openAW AitherMail: Shared Workspace Mailboxes + Sovereign Personal AitherMail Bridge + awdecide Agent Triage
// D1 tables: workspace_mailboxes, workspace_mail_messages, user_personal_mail_links
// Supports:
//  - Cloudflare Email Routing `email(message, env, ctx)` inbound handler (<slug>@openaw.org + custom domains)
//  - Shared Workspace Inbox / Sent / Drafts / Archived with Space RBAC
//  - Fail-closed `awdecide` human approval gate for agent-drafted outbound email (403 awdecide_human_required on agent self-approve)
//  - 1-click Thread -> Workspace Task (`workspace_tasks`) and Thread -> Swarm Gist (`workspace_swarm_gists`)
//  - Personal Sovereign AitherMail Bridge (`:8205` Proton Mail Bridge / IMAP-SMTP over AitherMesh — zero cloud storage of personal mail)

const mailTablesReady = new WeakSet();

export async function ensureWorkspaceMailTables(env) {
  if (!env || !env.DB) return;
  if (mailTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS workspace_mailboxes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL,
      address TEXT NOT NULL UNIQUE,
      custom_domain TEXT NOT NULL DEFAULT '',
      inbound_enabled INTEGER NOT NULL DEFAULT 1,
      agent_triage_enabled INTEGER NOT NULL DEFAULT 1,
      require_awdecide_send INTEGER NOT NULL DEFAULT 1,
      smtp_mode TEXT NOT NULL DEFAULT 'cloudflare_email',
      personal_bridge_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_mailboxes_slug ON workspace_mailboxes(slug)`,
    `CREATE INDEX IF NOT EXISTS idx_ws_mailboxes_addr ON workspace_mailboxes(address)`,
    `CREATE TABLE IF NOT EXISTS workspace_mail_messages (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      mailbox_address TEXT NOT NULL,
      folder TEXT NOT NULL DEFAULT 'inbox',
      direction TEXT NOT NULL DEFAULT 'inbound',
      from_addr TEXT NOT NULL DEFAULT '',
      to_addrs TEXT NOT NULL DEFAULT '',
      cc_addrs TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '(no subject)',
      body_text TEXT NOT NULL DEFAULT '',
      message_id_hdr TEXT NOT NULL DEFAULT '',
      in_reply_to TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      triage_status TEXT NOT NULL DEFAULT 'none',
      triage_summary TEXT NOT NULL DEFAULT '',
      triage_agent TEXT NOT NULL DEFAULT '',
      linked_task_id TEXT NOT NULL DEFAULT '',
      linked_gist_id TEXT NOT NULL DEFAULT '',
      sender_user_id TEXT NOT NULL DEFAULT '',
      delivery_status TEXT NOT NULL DEFAULT 'stored',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_ws_mail_msgs_proj ON workspace_mail_messages(project_id, folder, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS user_personal_mail_links (
      user_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL DEFAULT 'proton_bridge',
      bridge_url TEXT NOT NULL DEFAULT 'https://127.0.0.1:8205',
      mesh_node TEXT NOT NULL DEFAULT '',
      account_hint TEXT NOT NULL DEFAULT '',
      sync_mode TEXT NOT NULL DEFAULT 'sovereign_local',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  mailTablesReady.add(env.DB);
}

function cleanEmail(raw) {
  const s = String(raw || "").trim();
  const angle = /<([^<>\s]+@[^<>\s]+)>/.exec(s);
  const addr = (angle ? angle[1] : s).trim().toLowerCase();
  if (!addr || addr.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return "";
  return addr;
}

function cleanEmailList(raw) {
  if (Array.isArray(raw)) return raw.map(cleanEmail).filter(Boolean).join(", ");
  return String(raw || "")
    .split(/[,;]+/)
    .map(cleanEmail)
    .filter(Boolean)
    .join(", ");
}

function detectAgentCaller(req, body, user) {
  const hdrAgent = String(req.headers.get("x-agent-id") || "").trim().toLowerCase();
  if (hdrAgent) return { isAgent: true, agentId: hdrAgent };
  if (body && body.initiated_by_agent === true) {
    return { isAgent: true, agentId: String(body.agent_id || "agent").trim().toLowerCase() || "agent" };
  }
  const auth = String(req.headers.get("authorization") || "").trim();
  if ((user && user.is_agent) || /^Bearer\s+oaw_agt_/i.test(auth)) {
    return { isAgent: true, agentId: String((user && user.agent_id) || "agent").toLowerCase() };
  }
  return { isAgent: false, agentId: "" };
}

function parseRawRfc5322(rawText) {
  const txt = String(rawText || "").replace(/\r\n/g, "\n");
  const splitIdx = txt.indexOf("\n\n");
  const headPart = splitIdx >= 0 ? txt.slice(0, splitIdx) : txt;
  let bodyPart = splitIdx >= 0 ? txt.slice(splitIdx + 2) : "";
  const headers = {};
  let lastKey = "";
  for (const line of headPart.split("\n")) {
    if (/^[ \t]/.test(line) && lastKey) {
      headers[lastKey] = (headers[lastKey] || "") + " " + line.trim();
      continue;
    }
    const idx = line.indexOf(":");
    if (idx > 0) {
      const k = line.slice(0, idx).trim().toLowerCase();
      const v = line.slice(idx + 1).trim();
      headers[k] = v;
      lastKey = k;
    }
  }
  // Extract first text/plain part if multipart
  const ct = String(headers["content-type"] || "");
  const bMatch = /boundary="?([^";\s]+)"?/i.exec(ct);
  if (bMatch && bMatch[1]) {
    const parts = bodyPart.split("--" + bMatch[1]);
    for (const part of parts) {
      if (/content-type:\s*text\/plain/i.test(part)) {
        const pSplit = part.indexOf("\n\n");
        if (pSplit >= 0) {
          bodyPart = part.slice(pSplit + 2).replace(/\n--\s*$/, "").trim();
          break;
        }
      }
    }
  }
  return {
    from: headers["from"] || "",
    to: headers["to"] || "",
    cc: headers["cc"] || "",
    subject: (headers["subject"] || "(no subject)").slice(0, 260),
    messageId: (headers["message-id"] || "").slice(0, 200),
    inReplyTo: (headers["in-reply-to"] || "").slice(0, 200),
    bodyText: bodyPart.trim().slice(0, 48000),
  };
}

function genId(prefix) {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return prefix + "_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function resolveProjectAccess(env, slug, user, deps) {
  const s = String(slug || "").trim().toLowerCase();
  const project = await deps.one(env, "SELECT id, slug, name, visibility FROM projects WHERE slug = ?", s);
  if (!project) return { project: null, role: null, canRead: false, canWrite: false, isLead: false, isOwner: false };
  const admin = Boolean(user && typeof deps.isSiteAdmin === "function" && deps.isSiteAdmin(user, env));
  let memRole = null;
  if (user) {
    const mem = await deps.one(env, "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ?", project.id, user.id);
    memRole = mem && !mem.banned_at ? String(mem.role || "member").toLowerCase() : null;
  }
  const isOwner = admin || memRole === "owner";
  const isLead = isOwner || memRole === "lead" || memRole === "maintainer";
  const isMember = isLead || Boolean(memRole);
  const canRead = isMember;
  const canWrite = isMember;
  return { project, role: admin ? "admin" : memRole, canRead, canWrite, isLead, isOwner };
}

function canAccessWorkspaceMailbox(slug, access) {
  if (!access || !access.project) return false;
  // Company mailbox (openaw@openaw.org) is strictly owner/site-admin-only.
  if (String(slug || "").toLowerCase() === "openaw") return Boolean(access.isOwner);
  return Boolean(access.isLead);
}

async function ensureMailbox(env, project, deps) {
  let mb = await deps.one(env, "SELECT * FROM workspace_mailboxes WHERE project_id = ?", project.id);
  if (!mb) {
    const id = (deps.newId ? deps.newId("mbx") : genId("mbx"));
    const addr = `${String(project.slug).toLowerCase()}@openaw.org`;
    await deps.run(
      env,
      `INSERT OR IGNORE INTO workspace_mailboxes (id, project_id, slug, address) VALUES (?, ?, ?, ?)`,
      id, project.id, project.slug, addr
    );
    mb = await deps.one(env, "SELECT * FROM workspace_mailboxes WHERE project_id = ?", project.id);
  }
  return mb;
}

export async function ingestInboundEmail(env, { from, to, cc, subject, bodyText, messageId, inReplyTo }, deps = {}) {
  await ensureWorkspaceMailTables(env);
  const one = deps.one || ((e, sql, ...a) => e.DB.prepare(sql).bind(...a).first());
  const run = deps.run || ((e, sql, ...a) => e.DB.prepare(sql).bind(...a).run());
  const toAddr = cleanEmail(to);
  const fromAddr = cleanEmail(from) || String(from || "").trim().slice(0, 200);
  if (!toAddr) return { ok: false, reason: "invalid_recipient" };

  // 1. Direct lookup in workspace_mailboxes
  let mb = await one(env, "SELECT * FROM workspace_mailboxes WHERE LOWER(address) = ?", toAddr);
  if (!mb && toAddr.endsWith("@openaw.org")) {
    const localPart = toAddr.split("@")[0].replace(/\+.*$/, "").toLowerCase();
    const proj = await one(env, "SELECT id, slug, name FROM projects WHERE LOWER(slug) = ?", localPart);
    if (proj) {
      mb = await ensureMailbox(env, proj, { one, run, newId: deps.newId });
    }
  }
  if (!mb) return { ok: false, reason: "mailbox_not_found" };
  if (!Number(mb.inbound_enabled)) return { ok: false, reason: "mailbox_disabled" };

  const id = deps.newId ? deps.newId("mail") : genId("mail");
  await run(
    env,
    `INSERT INTO workspace_mail_messages
      (id, project_id, mailbox_address, folder, direction, from_addr, to_addrs, cc_addrs, subject, body_text, message_id_hdr, in_reply_to, is_read, triage_status, delivery_status)
     VALUES (?, ?, ?, 'inbox', 'inbound', ?, ?, ?, ?, ?, ?, ?, 0, 'none', 'received')`,
    id,
    mb.project_id,
    mb.address,
    fromAddr,
    toAddr,
    cleanEmailList(cc || ""),
    String(subject || "(no subject)").slice(0, 260),
    String(bodyText || "").slice(0, 48000),
    String(messageId || "").slice(0, 200),
    String(inReplyTo || "").slice(0, 200)
  );
  return { ok: true, id, project_id: mb.project_id, mailbox_address: mb.address };
}

export async function handleInboundEmail(message, env, ctx) {
  try {
    const rawText = await new Response(message.raw).text();
    const parsed = parseRawRfc5322(rawText);
    const res = await ingestInboundEmail(env, {
      from: message.from || parsed.from,
      to: message.to || parsed.to,
      cc: parsed.cc,
      subject: message.headers?.get?.("subject") || parsed.subject,
      bodyText: parsed.bodyText,
      messageId: message.headers?.get?.("message-id") || parsed.messageId,
      inReplyTo: message.headers?.get?.("in-reply-to") || parsed.inReplyTo,
    });
    if (!res.ok && typeof message.setReject === "function") {
      message.setReject(`Recipient mailbox unavailable (${res.reason || "unknown"})`);
    }
    return res;
  } catch (err) {
    console.error("inbound_email_error", err && err.stack || err);
    if (typeof message.setReject === "function") {
      message.setReject("Temporary workspace mail storage error");
    }
    return { ok: false, reason: "internal_error" };
  }
}

async function deliverOutboundEmail(env, mb, msg) {
  // If Cloudflare Email Sending binding (env.SEND_EMAIL or env.EMAIL_SEND) is bound in production, dispatch natively.
  const sender = (env && (env.SEND_EMAIL || env.EMAIL_SEND)) || null;
  if (sender && typeof sender.send === "function") {
    try {
      await sender.send({
        from: mb.address,
        to: msg.to_addrs,
        subject: msg.subject,
        text: msg.body_text,
      });
      return "delivered_cloudflare";
    } catch (e) {
      return "queued_retry:" + String(e && e.message || "send_error").slice(0, 80);
    }
  }
  return mb.smtp_mode === "aithermail_bridge" ? "queued_aithermail_bridge" : "recorded_outbound";
}

export async function handleWorkspaceMailRoute(req, env, url, ctx, deps) {
  const p = url.pathname;
  const m = req.method.toUpperCase();
  const isPersonal = p === "/api/my/mail/bridge";
  const wsMatch = /^\/api\/workspaces\/([a-z0-9][a-z0-9-]{0,47})\/mail(?:\/(.*))?$/i.exec(p);
  if (!isPersonal && !wsMatch) return null;

  await ensureWorkspaceMailTables(env);
  const { json, errorResponse, run, one, all, sessionUser, tokenUser } = deps;
  const user = (await sessionUser(req, env)) || (await tokenUser(req, env));
  if (!user) return errorResponse(401, "auth_required", "Sign in to access AitherMail.");

  // Enforce CSRF on cookie-authenticated mutations
  const hasBearer = /^Bearer\s+/i.test(String(req.headers.get("authorization") || ""));
  if (!hasBearer && m !== "GET" && m !== "HEAD") {
    if (req.headers.get("x-openaw-csrf") !== "1") {
      return errorResponse(403, "csrf_required", "Missing X-OpenAW-CSRF header.");
    }
  }

  // ── Personal Sovereign AitherMail Bridge (/api/my/mail/bridge) ──
  if (isPersonal) {
    if (m === "GET") {
      const link = await one(env, "SELECT * FROM user_personal_mail_links WHERE user_id = ?", user.id);
      return json({
        ok: true,
        sovereign_policy: "zero_cloud_storage",
        bridge: link || {
          user_id: user.id,
          provider: "proton_bridge",
          bridge_url: "https://127.0.0.1:8205",
          mesh_node: "",
          account_hint: "",
          sync_mode: "sovereign_local",
          connected: false,
        },
        cli_connect: "adk mail status && python3.11 -m adk.harnesses.mail_mcp",
        aitherone_url: "https://app.aitherium.com/workspace/one?tab=mail",
      });
    }
    if (m === "PUT" || m === "POST") {
      const body = await req.json().catch(() => ({}));
      const provider = ["proton_bridge", "imap_smtp", "aithermail_mesh"].includes(String(body.provider || ""))
        ? String(body.provider)
        : "proton_bridge";
      const bridgeUrl = String(body.bridge_url || "https://127.0.0.1:8205").trim().slice(0, 260);
      if (!/^https?:\/\/[a-z0-9._:-]+/i.test(bridgeUrl)) {
        return errorResponse(400, "invalid_bridge_url", "Provide a valid http(s):// AitherMail Bridge endpoint.");
      }
      const meshNode = String(body.mesh_node || "").trim().slice(0, 120);
      const accountHint = String(body.account_hint || "").trim().slice(0, 160);
      await run(
        env,
        `INSERT INTO user_personal_mail_links (user_id, provider, bridge_url, mesh_node, account_hint, sync_mode, updated_at)
         VALUES (?, ?, ?, ?, ?, 'sovereign_local', datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET
           provider = excluded.provider,
           bridge_url = excluded.bridge_url,
           mesh_node = excluded.mesh_node,
           account_hint = excluded.account_hint,
           updated_at = datetime('now')`,
        user.id, provider, bridgeUrl, meshNode, accountHint
      );
      const saved = await one(env, "SELECT * FROM user_personal_mail_links WHERE user_id = ?", user.id);
      return json({ ok: true, bridge: saved });
    }
    return errorResponse(405, "method_not_allowed", "Method not allowed");
  }

  // ── Shared Workspace Mail (/api/workspaces/:slug/mail/*) ──
  const slug = wsMatch[1].toLowerCase();
  const sub = String(wsMatch[2] || "overview").replace(/\/+$/, "");
  const access = await resolveProjectAccess(env, slug, user, deps);
  if (!access.project) return errorResponse(404, "not_found", "Workspace not found.");
  if (!canAccessWorkspaceMailbox(slug, access)) {
    return errorResponse(
      403,
      "owner_required",
      slug === "openaw"
        ? "Only the openAW owner can access the openaw@openaw.org mailbox."
        : "Only Workspace owners/leads can access this mailbox."
    );
  }

  const mb = await ensureMailbox(env, access.project, deps);

  // GET /overview
  if (m === "GET" && (sub === "" || sub === "overview")) {
    const folder = String(url.searchParams.get("folder") || "inbox").toLowerCase();
    const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
    const allowedFolders = new Set(["inbox", "sent", "drafts", "archived", "approval", "all"]);
    const effFolder = allowedFolders.has(folder) ? folder : "inbox";

    let rows;
    if (effFolder === "approval") {
      rows = await all(
        env,
        `SELECT * FROM workspace_mail_messages WHERE project_id = ? AND triage_status = 'awaiting_awdecide' ORDER BY created_at DESC LIMIT 100`,
        access.project.id
      );
    } else if (effFolder === "all") {
      rows = await all(
        env,
        `SELECT * FROM workspace_mail_messages WHERE project_id = ? ORDER BY created_at DESC LIMIT 100`,
        access.project.id
      );
    } else {
      rows = await all(
        env,
        `SELECT * FROM workspace_mail_messages WHERE project_id = ? AND folder = ? ORDER BY created_at DESC LIMIT 100`,
        access.project.id, effFolder
      );
    }
    const messages = (rows || []).filter((r) => {
      if (!q) return true;
      const hay = `${r.subject || ""} ${r.from_addr || ""} ${r.to_addrs || ""} ${r.body_text || ""}`.toLowerCase();
      return hay.includes(q);
    });
    const countRow = await one(
      env,
      `SELECT
        SUM(CASE WHEN folder = 'inbox' THEN 1 ELSE 0 END) AS inbox,
        SUM(CASE WHEN folder = 'inbox' AND is_read = 0 THEN 1 ELSE 0 END) AS unread,
        SUM(CASE WHEN folder = 'sent' THEN 1 ELSE 0 END) AS sent,
        SUM(CASE WHEN folder = 'drafts' THEN 1 ELSE 0 END) AS drafts,
        SUM(CASE WHEN folder = 'archived' THEN 1 ELSE 0 END) AS archived,
        SUM(CASE WHEN triage_status = 'awaiting_awdecide' THEN 1 ELSE 0 END) AS awaiting_awdecide
       FROM workspace_mail_messages WHERE project_id = ?`,
      access.project.id
    );
    const personal = await one(env, "SELECT * FROM user_personal_mail_links WHERE user_id = ?", user.id);
    const outboundLive = Boolean(env && (env.SEND_EMAIL || env.EMAIL_SEND));
    const outboundMode = outboundLive
      ? "cloudflare_email"
      : (mb.smtp_mode === "aithermail_bridge" ? "queued_aithermail_bridge" : "recorded_outbound");
    return json({
      ok: true,
      workspace: { id: access.project.id, slug: access.project.slug, name: access.project.name },
      role: access.role,
      is_lead: access.isLead,
      is_owner: access.isOwner,
      outbound_delivery_live: outboundLive,
      outbound_delivery_enabled: outboundLive,
      compose_enabled: outboundLive,
      outbound_delivery_mode: outboundMode,
      mailbox: mb,
      counts: {
        inbox: Number(countRow?.inbox || 0),
        unread: Number(countRow?.unread || 0),
        sent: Number(countRow?.sent || 0),
        drafts: Number(countRow?.drafts || 0),
        archived: Number(countRow?.archived || 0),
        awaiting_awdecide: Number(countRow?.awaiting_awdecide || 0),
      },
      folder: effFolder,
      messages,
      personal_bridge: personal || null,
      dns_setup: {
        inbound_address: mb.address,
        cloudflare_email_routing: `Route ${mb.address} -> Worker openaw (email() handler)`,
        custom_domain_hint: mb.custom_domain ? `Add Cloudflare Email Routing MX + TXT for ${mb.custom_domain}` : "Optional: bind your custom domain MX to Cloudflare Email Routing",
      },
    });
  }

  // PATCH /config (Lead/Owner only)
  if ((m === "PATCH" || m === "PUT") && sub === "config") {
    if (!access.isLead) return errorResponse(403, "lead_required", "Only Workspace leads/owners can change mailbox settings.");
    const body = await req.json().catch(() => ({}));
    const customDomain = String(body.custom_domain ?? mb.custom_domain ?? "").trim().toLowerCase().replace(/[^a-z0-9.-]/g, "").slice(0, 120);
    const desiredAddr = body.address ? cleanEmail(body.address) : (customDomain ? `${access.project.slug}@${customDomain}` : mb.address);
    const inboundEnabled = body.inbound_enabled === undefined ? mb.inbound_enabled : (body.inbound_enabled ? 1 : 0);
    const agentTriage = body.agent_triage_enabled === undefined ? mb.agent_triage_enabled : (body.agent_triage_enabled ? 1 : 0);
    const reqAwdecide = body.require_awdecide_send === undefined ? mb.require_awdecide_send : (body.require_awdecide_send ? 1 : 0);
    const smtpMode = ["cloudflare_email", "aithermail_bridge", "resend"].includes(String(body.smtp_mode || ""))
      ? String(body.smtp_mode)
      : mb.smtp_mode;
    await run(
      env,
      `UPDATE workspace_mailboxes
         SET address = ?, custom_domain = ?, inbound_enabled = ?, agent_triage_enabled = ?, require_awdecide_send = ?, smtp_mode = ?, updated_at = datetime('now')
       WHERE id = ?`,
      desiredAddr || mb.address, customDomain, inboundEnabled, agentTriage, reqAwdecide, smtpMode, mb.id
    );
    const updated = await one(env, "SELECT * FROM workspace_mailboxes WHERE id = ?", mb.id);
    return json({ ok: true, mailbox: updated });
  }

  // POST /inbound-test (Lead/Owner sends a real test email through ingestInboundEmail)
  if (m === "POST" && sub === "inbound-test") {
    if (!access.isLead) return errorResponse(403, "lead_required", "Only Workspace leads/owners can run inbound test.");
    const body = await req.json().catch(() => ({}));
    const res = await ingestInboundEmail(env, {
      from: String(body.from || `${user.login || "owner"}@aitherium.com`),
      to: mb.address,
      subject: String(body.subject || `[Test] Inbound delivery check for ${mb.address}`),
      bodyText: String(body.body_text || `Verified live inbound pipeline for ${mb.address}.\n\nNext step: convert this thread into a Task or Swarm Gist, or let an agent draft a reply gated by awdecide.`),
    }, deps);
    return json({ ok: true, ingested: res }, 201);
  }

  // POST /messages (Compose / Send / Agent Draft gated by awdecide)
  if (m === "POST" && sub === "messages") {
    if (!access.canWrite) return errorResponse(403, "forbidden", "Write permission required.");
    const body = await req.json().catch(() => ({}));
    const toAddrs = cleanEmailList(body.to || body.to_addrs);
    const ccAddrs = cleanEmailList(body.cc || body.cc_addrs);
    const subject = String(body.subject || "").trim().slice(0, 260);
    const bodyText = String(body.body_text || body.body || "").trim().slice(0, 48000);
    const saveDraft = Boolean(body.draft);
    if (!toAddrs) return errorResponse(400, "invalid_to", "Provide at least one valid recipient email address.");
    if (!subject) return errorResponse(400, "invalid_subject", "Subject is required.");
    if (!bodyText) return errorResponse(400, "invalid_body", "Message body is required.");

    const caller = detectAgentCaller(req, body, user);
    const needsApproval = caller.isAgent && Number(mb.require_awdecide_send) === 1;
    const id = deps.newId ? deps.newId("mail") : genId("mail");

    if (saveDraft || needsApproval) {
      const triageStatus = needsApproval ? "awaiting_awdecide" : (caller.isAgent ? "agent_draft" : "none");
      await run(
        env,
        `INSERT INTO workspace_mail_messages
          (id, project_id, mailbox_address, folder, direction, from_addr, to_addrs, cc_addrs, subject, body_text, in_reply_to, is_read, triage_status, triage_summary, triage_agent, sender_user_id, delivery_status)
         VALUES (?, ?, ?, 'drafts', 'outbound', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 'held_for_approval')`,
        id, access.project.id, mb.address, mb.address, toAddrs, ccAddrs, subject, bodyText,
        String(body.in_reply_to || "").slice(0, 200),
        triageStatus,
        String(body.triage_summary || (needsApproval ? "Agent-drafted outbound email held for human awdecide approval." : "")).slice(0, 400),
        caller.agentId || "",
        user.id
      );
      const saved = await one(env, "SELECT * FROM workspace_mail_messages WHERE id = ?", id);
      return json({
        ok: true,
        held_for_awdecide: needsApproval,
        message: saved,
      }, needsApproval ? 202 : 201);
    }

    const deliveryStatus = await deliverOutboundEmail(env, mb, { to_addrs: toAddrs, subject, body_text: bodyText });
    await run(
      env,
      `INSERT INTO workspace_mail_messages
        (id, project_id, mailbox_address, folder, direction, from_addr, to_addrs, cc_addrs, subject, body_text, in_reply_to, is_read, triage_status, sender_user_id, delivery_status)
       VALUES (?, ?, ?, 'sent', 'outbound', ?, ?, ?, ?, ?, ?, 1, 'approved', ?, ?)`,
      id, access.project.id, mb.address, mb.address, toAddrs, ccAddrs, subject, bodyText,
      String(body.in_reply_to || "").slice(0, 200), user.id, deliveryStatus
    );
    const saved = await one(env, "SELECT * FROM workspace_mail_messages WHERE id = ?", id);
    return json({ ok: true, delivery_status: deliveryStatus, message: saved }, 201);
  }

  // Message-specific routes: /messages/:id[/approve|/to-task|/to-gist]
  const msgMatch = /^messages\/([a-z0-9_-]+)(?:\/(approve|to-task|to-gist))?$/i.exec(sub);
  if (msgMatch) {
    const msgId = msgMatch[1];
    const action = msgMatch[2] || "";
    const msg = await one(env, "SELECT * FROM workspace_mail_messages WHERE id = ? AND project_id = ?", msgId, access.project.id);
    if (!msg) return errorResponse(404, "not_found", "Message not found.");

    if (m === "PATCH" && !action) {
      const body = await req.json().catch(() => ({}));
      const nextFolder = ["inbox", "sent", "drafts", "archived"].includes(String(body.folder || "")) ? String(body.folder) : msg.folder;
      const nextRead = body.is_read === undefined ? msg.is_read : (body.is_read ? 1 : 0);
      const nextTriage = ["none", "agent_draft", "awaiting_awdecide", "approved", "rejected"].includes(String(body.triage_status || ""))
        ? String(body.triage_status)
        : msg.triage_status;
      await run(
        env,
        `UPDATE workspace_mail_messages SET folder = ?, is_read = ?, triage_status = ?, updated_at = datetime('now') WHERE id = ?`,
        nextFolder, nextRead, nextTriage, msg.id
      );
      const updated = await one(env, "SELECT * FROM workspace_mail_messages WHERE id = ?", msg.id);
      return json({ ok: true, message: updated });
    }

    if (m === "POST" && action === "approve") {
      const body = await req.json().catch(() => ({}));
      const caller = detectAgentCaller(req, body, user);
      if (caller.isAgent) {
        return errorResponse(403, "awdecide_human_required", "Agents cannot self-approve outbound email. A human Workspace member must approve via awdecide.");
      }
      const deliveryStatus = await deliverOutboundEmail(env, mb, msg);
      await run(
        env,
        `UPDATE workspace_mail_messages
           SET folder = 'sent', triage_status = 'approved', delivery_status = ?, updated_at = datetime('now')
         WHERE id = ?`,
        deliveryStatus, msg.id
      );
      const updated = await one(env, "SELECT * FROM workspace_mail_messages WHERE id = ?", msg.id);
      return json({ ok: true, approved_by: user.login || user.id, delivery_status: deliveryStatus, message: updated });
    }

    if (m === "POST" && action === "to-task") {
      await run(
        env,
        `CREATE TABLE IF NOT EXISTS workspace_tasks (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'todo',
          priority TEXT NOT NULL DEFAULT 'medium',
          assignee_login TEXT NOT NULL DEFAULT '',
          due_date TEXT NOT NULL DEFAULT '',
          labels_json TEXT NOT NULL DEFAULT '[]',
          created_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      );
      const taskId = deps.newId ? deps.newId("tsk") : genId("tsk");
      const taskTitle = `[Mail] ${String(msg.subject || "Follow up").slice(0, 170)}`;
      const taskDesc = `From: ${msg.from_addr}\nTo: ${msg.to_addrs}\n\n${String(msg.body_text || "").slice(0, 2000)}`;
      await run(
        env,
        `INSERT INTO workspace_tasks (id, project_id, title, description, status, priority, assignee_login, created_by)
         VALUES (?, ?, ?, ?, 'todo', 'medium', ?, ?)`,
        taskId, access.project.id, taskTitle, taskDesc, user.login || "", user.id
      );
      await run(env, `UPDATE workspace_mail_messages SET linked_task_id = ?, is_read = 1, updated_at = datetime('now') WHERE id = ?`, taskId, msg.id);
      return json({ ok: true, task_id: taskId, title: taskTitle }, 201);
    }

    if (m === "POST" && action === "to-gist") {
      await run(
        env,
        `CREATE TABLE IF NOT EXISTS workspace_swarm_gists (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          seq INTEGER NOT NULL DEFAULT 1,
          author_login TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL DEFAULT 'note',
          summary TEXT NOT NULL DEFAULT '',
          evidence_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      );
      const gistId = deps.newId ? deps.newId("gist") : genId("gist");
      const summary = `[Mail · ${msg.from_addr}] ${msg.subject}: ${String(msg.body_text || "").slice(0, 260)}`;
      await run(
        env,
        `INSERT INTO workspace_swarm_gists (id, project_id, author_login, kind, summary, evidence_json)
         VALUES (?, ?, ?, 'mail_ingest', ?, ?)`,
        gistId, access.project.id, user.login || "member", summary,
        JSON.stringify({ mail_id: msg.id, from: msg.from_addr, to: msg.to_addrs, subject: msg.subject })
      );
      await run(env, `UPDATE workspace_mail_messages SET linked_gist_id = ?, is_read = 1, updated_at = datetime('now') WHERE id = ?`, gistId, msg.id);
      return json({ ok: true, gist_id: gistId, summary }, 201);
    }
  }

  return null;
}

export const WORKSPACE_MAIL_MCP_TOOLS = [
  {
    name: "workspace_mail_inbox",
    title: "Read Workspace shared mailbox",
    description: "List messages in the Workspace shared mailbox (<slug>@openaw.org) filtered by folder (inbox, approval, drafts, sent, archived).",
    inputSchema: {
      type: "object",
      properties: {
        workspace: { type: "string", description: "Workspace slug" },
        folder: { type: "string", enum: ["inbox", "approval", "drafts", "sent", "archived", "all"] },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: "workspace_mail_draft_reply",
    title: "Draft Workspace email reply (awdecide gated)",
    description: "Draft an outbound Workspace email or reply. Always held in Drafts for human awdecide approval before external send.",
    inputSchema: {
      type: "object",
      required: ["to", "subject", "body"],
      properties: {
        workspace: { type: "string", description: "Workspace slug" },
        to: { type: "string", description: "Recipient email address" },
        subject: { type: "string" },
        body: { type: "string" },
        in_reply_to: { type: "string" },
        triage_summary: { type: "string" },
      },
    },
  },
  {
    name: "workspace_mail_to_task",
    title: "Convert Workspace email to Task",
    description: "Promote a Workspace email message into a tracked Workspace Task.",
    inputSchema: {
      type: "object",
      required: ["message_id"],
      properties: {
        workspace: { type: "string", description: "Workspace slug" },
        message_id: { type: "string" },
      },
    },
  },
];

export async function handleWorkspaceMailMcpTool(name, args, ctx) {
  if (name !== "workspace_mail_inbox" && name !== "workspace_mail_draft_reply" && name !== "workspace_mail_to_task") {
    return null;
  }
  const { env, user, defaultWorkspaceSlug, ToolError, isSiteAdmin } = ctx;
  if (!user) throw new ToolError("Authentication required for Workspace Mail tools.");
  await ensureWorkspaceMailTables(env);
  const slug = String((args && args.workspace) || defaultWorkspaceSlug || "").trim().toLowerCase();
  if (!slug) throw new ToolError("Specify workspace slug (or connect to /mcp?workspace=<slug>).");
  const one = (e, sql, ...a) => e.DB.prepare(sql).bind(...a).first();
  const all = (e, sql, ...a) => e.DB.prepare(sql).bind(...a).all().then((r) => (r && r.results) || []);
  const run = (e, sql, ...a) => e.DB.prepare(sql).bind(...a).run();
  const access = await resolveProjectAccess(env, slug, user, { one, isSiteAdmin });
  if (!access.project || !canAccessWorkspaceMailbox(slug, access)) {
    throw new ToolError(
      slug === "openaw"
        ? "Only the openAW owner can access the openaw@openaw.org mailbox."
        : `Workspace ${slug} mailbox not found or requires owner/lead role.`
    );
  }
  const mb = await ensureMailbox(env, access.project, { one, run });

  if (name === "workspace_mail_inbox") {
    const folder = String((args && args.folder) || "inbox");
    const limit = Math.min(50, Math.max(1, Number((args && args.limit) || 20)));
    const rows = folder === "approval"
      ? await all(env, `SELECT id, folder, from_addr, to_addrs, subject, triage_status, is_read, created_at FROM workspace_mail_messages WHERE project_id = ? AND triage_status = 'awaiting_awdecide' ORDER BY created_at DESC LIMIT ?`, access.project.id, limit)
      : await all(env, `SELECT id, folder, from_addr, to_addrs, subject, triage_status, is_read, created_at FROM workspace_mail_messages WHERE project_id = ? AND (? = 'all' OR folder = ?) ORDER BY created_at DESC LIMIT ?`, access.project.id, folder, folder, limit);
    return { mailbox: mb.address, folder, count: rows.length, messages: rows };
  }

  if (name === "workspace_mail_draft_reply") {
    const to = cleanEmailList(args && args.to);
    if (!to) throw new ToolError("Valid recipient email required.");
    const id = genId("mail");
    await run(
      env,
      `INSERT INTO workspace_mail_messages
        (id, project_id, mailbox_address, folder, direction, from_addr, to_addrs, subject, body_text, in_reply_to, is_read, triage_status, triage_summary, triage_agent, sender_user_id, delivery_status)
       VALUES (?, ?, ?, 'drafts', 'outbound', ?, ?, ?, ?, ?, 1, 'awaiting_awdecide', ?, 'mcp_agent', ?, 'held_for_approval')`,
      id, access.project.id, mb.address, mb.address, to,
      String(args.subject || "(no subject)").slice(0, 260),
      String(args.body || "").slice(0, 48000),
      String(args.in_reply_to || "").slice(0, 200),
      String(args.triage_summary || "Drafted via MCP — awaiting human awdecide approval.").slice(0, 400),
      user.id
    );
    return { ok: true, id, held_for_awdecide: true, mailbox: mb.address, to };
  }

  if (name === "workspace_mail_to_task") {
    const msg = await one(env, "SELECT * FROM workspace_mail_messages WHERE id = ? AND project_id = ?", String(args.message_id || ""), access.project.id);
    if (!msg) throw new ToolError("Email message not found.");
    await run(env, `CREATE TABLE IF NOT EXISTS workspace_tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo', priority TEXT NOT NULL DEFAULT 'medium', assignee_login TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL DEFAULT '', labels_json TEXT NOT NULL DEFAULT '[]', created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    const taskId = genId("tsk");
    const title = `[Mail] ${String(msg.subject || "Follow up").slice(0, 170)}`;
    await run(env, `INSERT INTO workspace_tasks (id, project_id, title, description, status, priority, assignee_login, created_by) VALUES (?, ?, ?, ?, 'todo', 'medium', ?, ?)`, taskId, access.project.id, title, `From: ${msg.from_addr}\n\n${String(msg.body_text || "").slice(0, 2000)}`, user.login || "", user.id);
    await run(env, `UPDATE workspace_mail_messages SET linked_task_id = ?, is_read = 1, updated_at = datetime('now') WHERE id = ?`, taskId, msg.id);
    return { ok: true, task_id: taskId, title };
  }
  return null;
}
