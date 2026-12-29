import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startSelfHostServer } from "../src/selfhost-server.mjs";
import { handleInboundEmail } from "../src/workspace-mail.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

test("AitherMail (Real SQLite D1): Workspace mailbox, Cloudflare email() inbound, fail-closed awdecide gate, to-task, to-gist, personal bridge & MCP", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-mail-test-"));
  const ownerPat = "oaw_pat_mail_owner_token_11111111";
  const outsiderPat = "oaw_pat_mail_out_token_2222222222";
  let srv = null;

  try {
    srv = await startSelfHostServer({ host: "127.0.0.1", port: 0, dataDir, privateInstance: false, extraEnv: { SITE_ADMIN_LOGINS: "david" } });
    const base = srv.baseUrl;

    await srv.db.prepare("INSERT INTO users (id, login, name) VALUES ('usr_owner', 'david', 'David')").run();
    await srv.db.prepare("INSERT INTO users (id, login, name) VALUES ('usr_out', 'stranger', 'Stranger')").run();
    await srv.db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_o', 'usr_owner', 'o', ?, 'read write', '2030-01-01T00:00:00.000Z')").bind(sha256(ownerPat)).run();
    await srv.db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES ('tok_s', 'usr_out', 's', ?, 'read write', '2030-01-01T00:00:00.000Z')").bind(sha256(outsiderPat)).run();
    await srv.db.prepare("INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('p_aither', 'aitherium', 'Aitherium', 'private', 'invite')").run();
    await srv.db.prepare("INSERT INTO memberships (project_id, user_id, role) VALUES ('p_aither', 'usr_owner', 'owner')").run();

    const hOwner = { authorization: `Bearer ${ownerPat}`, "content-type": "application/json" };
    const hOut = { authorization: `Bearer ${outsiderPat}`, "content-type": "application/json" };

    // 1. Auth & RBAC isolation
    const unauth = await fetch(`${base}/api/workspaces/aitherium/mail/overview`);
    assert.equal(unauth.status, 401);
    const forbidden = await fetch(`${base}/api/workspaces/aitherium/mail/overview`, { headers: hOut });
    assert.equal(forbidden.status, 403);

    // 2. Auto-provision aitherium@openaw.org
    const ov1 = await (await fetch(`${base}/api/workspaces/aitherium/mail/overview`, { headers: hOwner })).json();
    assert.equal(ov1.ok, true);
    assert.equal(ov1.mailbox.address, "aitherium@openaw.org");
    assert.equal(ov1.mailbox.require_awdecide_send, 1);

    // 3. Cloudflare Email Routing `email()` inbound handler ingests real RFC 5322 email
    const rawEmail = [
      "From: Partner <cto@example.org>",
      "To: aitherium@openaw.org",
      "Subject: Enterprise appliance rollout",
      "Message-ID: <msg-001@example.org>",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Ready to deploy awnix on 5 workstations this Friday.",
    ].join("\r\n");
    let rejectedReason = "";
    const ingestRes = await handleInboundEmail({
      from: "cto@example.org",
      to: "aitherium@openaw.org",
      raw: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(rawEmail)); c.close(); } }),
      headers: new Headers({ subject: "Enterprise appliance rollout", "message-id": "<msg-001@example.org>" }),
      setReject(r) { rejectedReason = r; },
    }, { DB: srv.db }, {});
    assert.equal(ingestRes.ok, true);
    assert.equal(rejectedReason, "");

    // Unknown recipient must reject cleanly
    let unknownReject = "";
    await handleInboundEmail({
      from: "spam@example.org",
      to: "nonexistent-xyz@openaw.org",
      raw: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("Subject: hi\r\n\r\nhello")); c.close(); } }),
      headers: new Headers(),
      setReject(r) { unknownReject = r; },
    }, { DB: srv.db }, {});
    assert.match(unknownReject, /mailbox_not_found/);

    // 4. Convert inbound email to Workspace Task + Swarm Gist
    const taskRes = await fetch(`${base}/api/workspaces/aitherium/mail/messages/${encodeURIComponent(ingestRes.id)}/to-task`, { method: "POST", headers: hOwner, body: "{}" });
    assert.equal(taskRes.status, 201);
    const taskJson = await taskRes.json();
    assert.match(taskJson.title, /\[Mail\] Enterprise appliance rollout/);

    const gistRes = await fetch(`${base}/api/workspaces/aitherium/mail/messages/${encodeURIComponent(ingestRes.id)}/to-gist`, { method: "POST", headers: hOwner, body: "{}" });
    assert.equal(gistRes.status, 201);
    assert.ok((await gistRes.json()).gist_id);

    // 5. Fail-closed awdecide gate on agent-drafted outbound email
    const agentDraftRes = await fetch(`${base}/api/workspaces/aitherium/mail/messages`, {
      method: "POST",
      headers: { ...hOwner, "x-agent-id": "lyra" },
      body: JSON.stringify({ to: "cto@example.org", subject: "Re: Enterprise appliance rollout", body_text: "Drafted rollout checklist." }),
    });
    assert.equal(agentDraftRes.status, 202);
    const agentDraft = await agentDraftRes.json();
    assert.equal(agentDraft.held_for_awdecide, true);
    assert.equal(agentDraft.message.folder, "drafts");
    assert.equal(agentDraft.message.triage_status, "awaiting_awdecide");

    // Agent trying to self-approve must fail closed (403 awdecide_human_required)
    const selfApprove = await fetch(`${base}/api/workspaces/aitherium/mail/messages/${encodeURIComponent(agentDraft.message.id)}/approve`, {
      method: "POST",
      headers: { ...hOwner, "x-agent-id": "lyra" },
      body: "{}",
    });
    assert.equal(selfApprove.status, 403);

    // Human approves -> transitions to sent
    const humanApprove = await fetch(`${base}/api/workspaces/aitherium/mail/messages/${encodeURIComponent(agentDraft.message.id)}/approve`, {
      method: "POST",
      headers: hOwner,
      body: "{}",
    });
    assert.equal(humanApprove.status, 200);
    const approvedJson = await humanApprove.json();
    assert.equal(approvedJson.message.folder, "sent");
    assert.equal(approvedJson.message.triage_status, "approved");

    // 6. Personal Sovereign AitherMail Bridge (zero cloud storage)
    const bridgeSave = await fetch(`${base}/api/my/mail/bridge`, {
      method: "PUT",
      headers: hOwner,
      body: JSON.stringify({ provider: "proton_bridge", bridge_url: "https://100.64.0.1:8205", mesh_node: "dgx-spark", account_hint: "david@proton.me" }),
    });
    assert.equal(bridgeSave.status, 200);
    const bridgeGet = await (await fetch(`${base}/api/my/mail/bridge`, { headers: hOwner })).json();
    assert.equal(bridgeGet.sovereign_policy, "zero_cloud_storage");
    assert.equal(bridgeGet.bridge.bridge_url, "https://100.64.0.1:8205");

    // 7. Strict CSP check on public/workspace-mail.js (zero innerHTML)
    const mailUi = fs.readFileSync(path.join(ROOT, "public", "workspace-mail.js"), "utf8");
    assert.doesNotMatch(mailUi, /\.innerHTML\s*=/, "workspace-mail.js must never assign innerHTML");
    assert.match(mailUi, /OpenAWWorkspaceMail/);
  } finally {
    if (srv) await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
