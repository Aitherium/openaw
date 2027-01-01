// src/workspace-chat.js — Business-Grade Team Chat for openAW Spaces
// Multi-emoji reactions, message edit/delete, @mention & @channel notifications,
// persistent channel read cursors / cross-Space unread summaries, custom channel CRUD,
// and safe inline image attachments (zero external dependencies, strict private-Space ACLs).

import { ensureSocialTables } from "./social/social-api.js";

const chatTablesReady = new WeakSet();

export const ALLOWED_REACTIONS = [
  "+1", "👍", "🔥", "🚀", "✅", "👀", "❤️", "😂",
  "🎉", "🙏", "💡", "⚡", "👎", "🤔", "💯", "🙌"
];
const ALLOWED_REACTION_SET = new Set(ALLOWED_REACTIONS);

const PROTECTED_CHANNEL_KEYS = new Set([
  "welcome", "rules", "updates", "general", "help", "dev", "roadmap", "rfcs", "github"
]);

const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const WORKSPACE_FILE_URL_RE = /^\/api\/(?:me\/files\/[a-zA-Z0-9_-]+|(?:workspaces|projects)\/[a-z0-9-]+\/files\/[a-zA-Z0-9_-]+)$/;
export const MAX_IMAGE_DATA_URL_LEN = 360000; // ~270 KB binary per image
export const MAX_ATTACHMENTS_PER_MSG = 4;

export async function ensureChatTables(env) {
  if (!env || !env.DB || chatTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS channel_reads (
      user_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      last_read_message_id TEXT,
      last_read_at TEXT NOT NULL,
      PRIMARY KEY (user_id, channel_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_channel_reads_user ON channel_reads(user_id, last_read_at DESC)`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  chatTablesReady.add(env.DB);
}

export function normalizeReactionEmoji(raw, fail) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return "+1";
  const emoji = String(raw).trim();
  if (!ALLOWED_REACTION_SET.has(emoji)) {
    if (typeof fail === "function") {
      fail(400, "invalid_emoji", `Unsupported reaction emoji. Allowed: ${ALLOWED_REACTIONS.join(" ")}`);
    }
    throw new Error("Unsupported reaction emoji");
  }
  return emoji;
}

export async function hydrateMessageReactions(env, messages, viewerId = null) {
  if (!env || !env.DB || !Array.isArray(messages) || messages.length === 0) return messages;
  const ids = messages.map((m) => m && m.id).filter(Boolean);
  if (!ids.length) return messages;

  const placeholders = ids.map(() => "?").join(",");
  const res = await env.DB.prepare(
    `SELECT message_id, emoji, COUNT(*) AS n,
            SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
       FROM reactions
      WHERE message_id IN (${placeholders})
      GROUP BY message_id, emoji`
  ).bind(viewerId || "", ...ids).all();

  const rows = (res && Array.isArray(res.results)) ? res.results : [];
  const byMsg = new Map();
  for (const r of rows) {
    let entry = byMsg.get(r.message_id);
    if (!entry) {
      entry = { reactions: { "+1": 0 }, my_reactions: [] };
      byMsg.set(r.message_id, entry);
    }
    const count = Number(r.n || 0);
    if (count > 0) {
      entry.reactions[r.emoji] = count;
      if (Number(r.mine || 0) > 0) entry.my_reactions.push(r.emoji);
    }
  }

  for (const m of messages) {
    if (!m || !m.id) continue;
    const entry = byMsg.get(m.id);
    if (entry) {
      m.reactions = entry.reactions;
      m.my_reactions = entry.my_reactions;
      m.reacted = entry.my_reactions.includes("+1");
    } else {
      m.reactions = { "+1": 0 };
      m.my_reactions = [];
      m.reacted = false;
    }
  }
  return messages;
}

export function sanitizeChatAttachments(rawAttachments, fail) {
  if (rawAttachments === undefined || rawAttachments === null) return [];
  if (!Array.isArray(rawAttachments)) {
    fail(400, "invalid_attachments", "attachments must be an array");
  }
  if (rawAttachments.length > MAX_ATTACHMENTS_PER_MSG) {
    fail(400, "too_many_attachments", `At most ${MAX_ATTACHMENTS_PER_MSG} attachments per message`);
  }
  const clean = [];
  for (const item of rawAttachments) {
    if (!item || typeof item !== "object") {
      fail(400, "invalid_attachment", "Each attachment must be an object");
    }
    const kind = String(item.kind || "").trim().toLowerCase();
    const rawUrl = String(item.url || "").trim();
    const dataUrl = String(item.data_url || "").trim();
    if (kind === "file" || (!dataUrl && WORKSPACE_FILE_URL_RE.test(rawUrl))) {
      if (!WORKSPACE_FILE_URL_RE.test(rawUrl)) {
        fail(400, "invalid_attachment_url", "File attachment URL must reference a workspace file");
      }
      const name = String(item.name || "file").replace(/[^\w.\- ()+]/g, "_").slice(0, 140) || "file";
      const contentType = String(item.content_type || "application/octet-stream").split(";")[0].trim().toLowerCase().slice(0, 120) || "application/octet-stream";
      const byteSize = Number.isFinite(Number(item.byte_size)) ? Math.max(0, Math.min(20 * 1024 * 1024, Math.round(Number(item.byte_size)))) : 0;
      const fileId = String(item.file_id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || null;
      clean.push({ kind: "file", url: rawUrl, file_id: fileId, name, content_type: contentType, byte_size: byteSize });
      continue;
    }
    const imgDataUrl = dataUrl || rawUrl;
    if (!imgDataUrl || imgDataUrl.length > MAX_IMAGE_DATA_URL_LEN) {
      fail(400, "attachment_too_large", "Image attachment exceeds the 270 KB limit (compress/resize before sending)");
    }
    if (!DATA_IMAGE_RE.test(imgDataUrl)) {
      fail(400, "unsupported_attachment", "Only raster images or uploaded workspace files are supported");
    }
    const name = String(item.name || "image").replace(/[^\w.\- ()]/g, "").slice(0, 80) || "image";
    const width = Number.isFinite(Number(item.width)) ? Math.max(1, Math.min(4096, Math.round(Number(item.width)))) : null;
    const height = Number.isFinite(Number(item.height)) ? Math.max(1, Math.min(4096, Math.round(Number(item.height)))) : null;
    clean.push({ kind: "image", data_url: imgDataUrl, name, width, height });
  }
  return clean;
}

export function extractChatMentions(body) {
  const text = String(body || "");
  const out = [];
  const seen = new Set();
  const re = /(?:^|[\s(>\[])@([a-zA-Z0-9][a-zA-Z0-9_-]{0,38})\b/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const token = m[1].toLowerCase();
    if (!seen.has(token)) {
      seen.add(token);
      out.push(token);
      if (out.length >= 20) break;
    }
  }
  return out;
}

export async function notifyChatMentions(env, deps, { project, channel, user, membership, message }) {
  if (!env || !env.DB || !project || !channel || !user || !message) return [];
  const tokens = extractChatMentions(message.body);
  if (!tokens.length) return [];

  await ensureSocialTables(env);

  const isLeadOrAdmin = deps.can("lead", { user, membership, project, env });
  const wantsBroadcast = isLeadOrAdmin && (tokens.includes("channel") || tokens.includes("here"));
  const directLogins = tokens.filter((t) => t !== "channel" && t !== "here");

  const targets = new Map();

  for (const login of directLogins) {
    const target = await deps.one(
      env,
      "SELECT id, login FROM users WHERE LOWER(login) = LOWER(?) AND banned_at IS NULL LIMIT 1",
      login
    );
    if (!target || target.id === user.id) continue;
    if (project.visibility === "private") {
      const mem = await deps.membershipOf(env, project.id, target.id);
      if (!mem || mem.banned_at) continue;
    }
    targets.set(target.id, { user_id: target.id, login: target.login, kind: "mention" });
  }

  if (wantsBroadcast) {
    const members = await deps.all(
      env,
      `SELECT u.id, u.login
         FROM memberships mb
         JOIN users u ON u.id = mb.user_id
        WHERE mb.project_id = ? AND mb.banned_at IS NULL AND u.banned_at IS NULL
        LIMIT 50`,
      project.id
    );
    for (const m of members) {
      if (m.id === user.id || targets.has(m.id)) continue;
      targets.set(m.id, { user_id: m.id, login: m.login, kind: "channel_mention" });
    }
  }

  if (!targets.size) return [];

  const targetUrl = `/#p=${encodeURIComponent(project.slug)}&c=${encodeURIComponent(channel.key)}&m=${encodeURIComponent(message.id)}`;
  const excerpt = String(message.body || "").replace(/\s+/g, " ").trim().slice(0, 220);
  const ts = deps.nowIso();
  const notified = [];

  for (const t of targets.values()) {
    const title = t.kind === "channel_mention"
      ? `@${user.login} alerted #${channel.name} in ${project.name}`
      : `@${user.login} mentioned you in #${channel.name} (${project.name})`;
    await deps.run(
      env,
      `INSERT INTO notifications (id, user_id, kind, actor_login, title, body, target_url, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      deps.newId("ntf"),
      t.user_id,
      "mention",
      String(user.login || "").slice(0, 64),
      title.slice(0, 160),
      excerpt,
      targetUrl.slice(0, 300),
      ts
    );
    notified.push({ user_id: t.user_id, login: t.login });
  }
  return notified;
}

export function createChatRoutes(deps) {
  const {
    json, fail, deny, one, all, run, nowIso, readJson, str, slugify,
    can, loadProject, loadChannel, channelById, channelByKey, serializeChannel,
    membershipOf, getMessage, broadcast, emitWorkspaceEvent, audit, MAX_BODY2
  } = deps;

  return [
    // ----- Edit a chat message (author-only) -----
    ["PATCH", /^\/api\/messages\/([\w-]+)$/, async ({ req, env, ctx, user }, id) => {
      if (!user) fail(401, "sign_in_required", "Sign in to edit messages");
      const row = await one(env, "SELECT id, channel_id, author_id, thread_id FROM messages WHERE id = ? AND deleted_at IS NULL", id);
      if (!row) fail(404, "not_found", "Message not found");
      const { channel, project } = await loadChannel(env, row.channel_id, user);
      if (row.author_id !== user.id) deny("You can only edit your own messages");
      const body = await readJson(req);
      const nextBody = str(body.body, MAX_BODY2 || 4000, { min: 1, name: "message" });
      const editedAt = nowIso();
      await run(env, "UPDATE messages SET body = ?, edited_at = ? WHERE id = ?", nextBody, editedAt, id);
      const msg = await getMessage(env, id, project.id, user.id);
      if (msg) {
        ctx.waitUntil(broadcast(env, channel.id, { type: "message.updated", message: msg }));
        try {
          await emitWorkspaceEvent(env, {
            projectId: project.id,
            projectSlug: project.slug,
            channel: channel.key || channel.name || "general",
            eventType: "message.updated",
            entityKind: "message",
            entityId: msg.id,
            actor: { id: user.id, login: user.login, name: user.name },
            payload: { message_id: msg.id, channel_id: channel.id, excerpt: nextBody.slice(0, 200) }
          });
        } catch {}
      }
      return json({ message: msg });
    }],

    // ----- Soft-delete a chat message (author or Space lead/owner) -----
    ["DELETE", /^\/api\/messages\/([\w-]+)$/, async ({ env, ctx, user }, id) => {
      if (!user) fail(401, "sign_in_required", "Sign in to delete messages");
      const row = await one(env, "SELECT id, channel_id, author_id, thread_id FROM messages WHERE id = ? AND deleted_at IS NULL", id);
      if (!row) fail(404, "not_found", "Message not found");
      const { channel, project, membership } = await loadChannel(env, row.channel_id, user);
      const isAuthor = row.author_id === user.id;
      const isLead = can("lead", { user, membership, project, env });
      if (!isAuthor && !isLead) deny("Only the author or Space leads can delete this message");
      await run(env, "UPDATE messages SET deleted_at = ? WHERE id = ?", nowIso(), id);
      if (row.thread_id) {
        await run(env, "UPDATE threads SET reply_count = MAX(0, reply_count - 1) WHERE id = ?", row.thread_id);
      }
      ctx.waitUntil(broadcast(env, channel.id, { type: "message.deleted", message_id: id, channel_id: channel.id, thread_id: row.thread_id || null }));
      try {
        await emitWorkspaceEvent(env, {
          projectId: project.id,
          projectSlug: project.slug,
          channel: channel.key || channel.name || "general",
          eventType: "message.deleted",
          entityKind: "message",
          entityId: id,
          actor: { id: user.id, login: user.login, name: user.name },
          payload: { message_id: id, channel_id: channel.id }
        });
      } catch {}
      await audit(env, { projectId: project.id, actorId: user.id, action: "message.delete", target: id });
      return json({ ok: true, id, channel_id: channel.id });
    }],

    // ----- Update custom channel metadata (lead-only) -----
    ["PATCH", /^\/api\/channels\/([\w-]+)$/, async ({ req, env, user }, id) => {
      if (!user) fail(401, "sign_in_required", "Sign in to update channels");
      const { channel, project, membership } = await loadChannel(env, id, user);
      if (!can("lead", { user, membership, project, env })) deny("Leads only");
      const body = await readJson(req);
      let nextName = channel.name;
      let nextTopic = channel.topic;
      let nextGuide = channel.guide;
      if (body.name !== undefined) {
        const cleaned = slugify(str(body.name, 40, { min: 2, name: "name" }));
        if (PROTECTED_CHANNEL_KEYS.has(channel.key) && cleaned !== channel.name) {
          fail(400, "protected_channel", "Core channels cannot be renamed");
        }
        nextName = cleaned;
      }
      if (body.topic !== undefined) nextTopic = str(body.topic, 200, { name: "topic" });
      if (body.guide !== undefined) nextGuide = str(body.guide, 400, { name: "guide" });
      await run(env, "UPDATE channels SET name = ?, topic = ?, guide = ? WHERE id = ?", nextName, nextTopic, nextGuide, channel.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "channel.update", target: channel.id });
      return json({ channel: serializeChannel(await channelById(env, channel.id)) });
    }],

    // ----- Delete custom channel (lead-only, core channels protected) -----
    ["DELETE", /^\/api\/channels\/([\w-]+)$/, async ({ env, user }, id) => {
      if (!user) fail(401, "sign_in_required", "Sign in to delete channels");
      const { channel, project, membership } = await loadChannel(env, id, user);
      if (!can("lead", { user, membership, project, env })) deny("Leads only");
      if (PROTECTED_CHANNEL_KEYS.has(channel.key)) {
        fail(400, "protected_channel", `Core channel #${channel.key} cannot be deleted`);
      }
      await run(env, "DELETE FROM channels WHERE id = ?", channel.id);
      await audit(env, { projectId: project.id, actorId: user.id, action: "channel.delete", target: channel.id, detail: { key: channel.key } });
      return json({ ok: true, id: channel.id, key: channel.key });
    }],

    // ----- Mark channel as read (persistent cross-device cursor) -----
    ["POST", /^\/api\/channels\/([\w-]+)\/read$/, async ({ req, env, user }, id) => {
      if (!user) fail(401, "sign_in_required", "Sign in to track read state");
      const { channel } = await loadChannel(env, id, user);
      await ensureChatTables(env);
      let body = {};
      try { body = await readJson(req); } catch {}
      let lastId = body && body.message_id ? String(body.message_id).trim().slice(0, 64) : null;
      if (!lastId) {
        const latest = await one(
          env,
          "SELECT id FROM messages WHERE channel_id = ? AND thread_id IS NULL AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1",
          channel.id
        );
        lastId = latest ? latest.id : null;
      }
      const ts = nowIso();
      await run(
        env,
        `INSERT INTO channel_reads (user_id, channel_id, last_read_message_id, last_read_at)
         VALUES (?,?,?,?)
         ON CONFLICT(user_id, channel_id) DO UPDATE SET
           last_read_message_id = COALESCE(excluded.last_read_message_id, channel_reads.last_read_message_id),
           last_read_at = excluded.last_read_at`,
        user.id,
        channel.id,
        lastId,
        ts
      );
      return json({ ok: true, channel_id: channel.id, channel_key: channel.key, last_read_message_id: lastId, last_read_at: ts });
    }],

    // ----- Per-Space unread counts -----
    ["GET", /^\/api\/projects\/([\w-]+)\/unread$/, async ({ env, user }, slug) => {
      if (!user) fail(401, "sign_in_required", "Sign in to view unread counts");
      const project = await loadProject(env, slug);
      const membership = await membershipOf(env, project.id, user.id);
      if (!can("read", { user, membership, project })) fail(404, "not_found", "Project not found");
      await ensureChatTables(env);
      const chans = await all(env, "SELECT id, key, type FROM channels WHERE project_id = ? AND type IN ('text', 'info')", project.id);
      const reads = await all(
        env,
        `SELECT cr.channel_id, cr.last_read_message_id, cr.last_read_at
           FROM channel_reads cr
           JOIN channels c ON c.id = cr.channel_id
          WHERE cr.user_id = ? AND c.project_id = ?`,
        user.id,
        project.id
      );
      const readMap = new Map(reads.map((r) => [r.channel_id, r]));
      const channels = {};
      let totalUnread = 0;

      for (const ch of chans) {
        const cur = readMap.get(ch.id);
        let cntRow;
        if (cur && cur.last_read_at) {
          cntRow = await one(
            env,
            `SELECT COUNT(*) AS n
               FROM messages
              WHERE channel_id = ? AND thread_id IS NULL AND deleted_at IS NULL
                AND author_id != ?
                AND (created_at > ? OR (created_at = ? AND id > COALESCE(?, '')))`,
            ch.id,
            user.id,
            cur.last_read_at,
            cur.last_read_at,
            cur.last_read_message_id || ""
          );
        } else {
          cntRow = await one(
            env,
            `SELECT COUNT(*) AS n
               FROM messages
              WHERE channel_id = ? AND thread_id IS NULL AND deleted_at IS NULL
                AND author_id != ?`,
            ch.id,
            user.id
          );
        }
        const n = Math.min(99, Number((cntRow && cntRow.n) || 0));
        channels[ch.key] = {
          channel_id: ch.id,
          unread: n,
          last_read_message_id: cur ? cur.last_read_message_id : null,
          last_read_at: cur ? cur.last_read_at : null
        };
        totalUnread += n;
      }

      return json({ project_slug: project.slug, total_unread: totalUnread, channels });
    }],

    // ----- Cross-Space unread summary for the left Space rail -----
    ["GET", /^\/api\/unread\/summary$/, async ({ env, user }) => {
      if (!user) fail(401, "sign_in_required", "Sign in to view unread summary");
      await ensureChatTables(env);
      await ensureSocialTables(env);

      const joinedProjects = await all(
        env,
        `SELECT p.id, p.slug, p.name
           FROM memberships mb
           JOIN projects p ON p.id = mb.project_id
          WHERE mb.user_id = ? AND mb.banned_at IS NULL`,
        user.id
      );

      const spaces = {};
      let totalUnread = 0;

      if (joinedProjects.length) {
        const projIds = joinedProjects.map((p) => p.id);
        const pMap = new Map(joinedProjects.map((p) => [p.id, p]));
        const ph = projIds.map(() => "?").join(",");
        const chans = await all(
          env,
          `SELECT c.id, c.project_id, c.key, cr.last_read_message_id, cr.last_read_at
             FROM channels c
             LEFT JOIN channel_reads cr ON cr.channel_id = c.id AND cr.user_id = ?
            WHERE c.project_id IN (${ph}) AND c.type IN ('text', 'info')`,
          user.id,
          ...projIds
        );
        for (const ch of chans) {
          const p = pMap.get(ch.project_id);
          if (!p) continue;
          let cntRow;
          if (ch.last_read_at) {
            cntRow = await one(
              env,
              `SELECT COUNT(*) AS n
                 FROM messages
                WHERE channel_id = ? AND thread_id IS NULL AND deleted_at IS NULL
                  AND author_id != ?
                  AND (created_at > ? OR (created_at = ? AND id > COALESCE(?, '')))`,
              ch.id,
              user.id,
              ch.last_read_at,
              ch.last_read_at,
              ch.last_read_message_id || ""
            );
          } else {
            cntRow = await one(
              env,
              `SELECT COUNT(*) AS n
                 FROM messages
                WHERE channel_id = ? AND thread_id IS NULL AND deleted_at IS NULL
                  AND author_id != ?`,
              ch.id,
              user.id
            );
          }
          const n = Math.min(99, Number((cntRow && cntRow.n) || 0));
          if (!spaces[p.slug]) spaces[p.slug] = { total: 0, channels: {} };
          if (n > 0) {
            spaces[p.slug].channels[ch.key] = n;
            spaces[p.slug].total += n;
            totalUnread += n;
          }
        }
      }

      const notifRow = await one(
        env,
        "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL",
        user.id
      );

      return json({
        total_unread: totalUnread,
        notifications_unread: Number((notifRow && notifRow.n) || 0),
        spaces
      });
    }]
  ];
}

export const CHAT_OPENAPI_PATHS = {
  "/api/messages/{id}": {
    patch: { summary: "Edit a chat message (author only)", security: [{ bearerAuth: [] }] },
    delete: { summary: "Soft-delete a chat message (author or Space lead)", security: [{ bearerAuth: [] }] }
  },
  "/api/channels/{id}": {
    patch: { summary: "Update a Space channel topic, guide, or name (lead only)", security: [{ bearerAuth: [] }] },
    delete: { summary: "Delete a custom Space channel (lead only)", security: [{ bearerAuth: [] }] }
  },
  "/api/channels/{id}/read": {
    post: { summary: "Mark a channel as read up to the latest message", security: [{ bearerAuth: [] }] }
  },
  "/api/projects/{slug}/unread": {
    get: { summary: "Get per-channel unread message counts in a Space", security: [{ bearerAuth: [] }] }
  },
  "/api/unread/summary": {
    get: { summary: "Get cross-Space unread message and notification counts", security: [{ bearerAuth: [] }] }
  }
};
