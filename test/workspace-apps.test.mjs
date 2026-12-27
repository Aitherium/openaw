import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceAppsRoutes, dispatchOutboundBridges } from "../src/workspace-apps.js";

function makeInMemoryEnv(extra = {}) {
  const tables = {
    project_apps: [],
    discord_channel_bridges: [],
    discord_guilds: [],
    workspace_relay_bindings: [],
    dm_conversations: [],
    dm_messages: [],
    users: [
      { id: "usr_david", login: "david" },
      { id: "usr_alex", login: "alex" }
    ],
    member_profiles: [{ user_id: "usr_david", discord_handle: "@david" }]
  };

  function exec(sql, args) {
    const s = sql.replace(/\s+/g, " ").trim();
    if (/^CREATE /i.test(s)) return { results: [] };
    if (/^INSERT INTO project_apps/i.test(s)) {
      const [id, project_id, kind, slug, name, description, url, badge, icon, scope, subproject_slug, tenant_id, workspace_slug, owner_user_id, config_json, pinned, position, created_at, updated_at] = args;
      tables.project_apps.push({ id, project_id, kind, slug, name, description, url, badge, icon, scope, subproject_slug, tenant_id, workspace_slug, owner_user_id, config_json, pinned, position, created_at, updated_at });
      return { results: [] };
    }
    if (/^SELECT \* FROM project_apps WHERE id = \? AND project_id = \?/i.test(s)) {
      return { results: tables.project_apps.filter((r) => r.id === args[0] && r.project_id === args[1]) };
    }
    if (/^SELECT \* FROM project_apps WHERE id = \?/i.test(s)) {
      return { results: tables.project_apps.filter((r) => r.id === args[0]) };
    }
    if (/^SELECT \* FROM project_apps WHERE project_id = \?/i.test(s)) {
      const [pid, uid] = args;
      return { results: tables.project_apps.filter((r) => r.project_id === pid && (r.scope !== "member" || r.owner_user_id === uid)) };
    }
    if (/^DELETE FROM project_apps WHERE id = \? AND project_id = \?/i.test(s)) {
      tables.project_apps = tables.project_apps.filter((r) => !(r.id === args[0] && r.project_id === args[1]));
      return { results: [] };
    }
    if (/^INSERT INTO discord_channel_bridges/i.test(s)) {
      const [id, project_id, guild_id, guild_name, discord_channel_id, discord_channel_name, openaw_channel_key, direction, sync_threads, sync_dms, webhook_url, tenant_id, created_by, created_at, updated_at] = args;
      tables.discord_channel_bridges.push({ id, project_id, guild_id, guild_name, discord_channel_id, discord_channel_name, openaw_channel_key, direction, sync_threads, sync_dms, webhook_url, tenant_id, enabled: 1, created_by, created_at, updated_at });
      return { results: [] };
    }
    if (/^SELECT \* FROM discord_channel_bridges WHERE id = \?/i.test(s)) {
      return { results: tables.discord_channel_bridges.filter((r) => r.id === args[0]) };
    }
    if (/^SELECT \* FROM discord_channel_bridges WHERE project_id = \?/i.test(s)) {
      return { results: tables.discord_channel_bridges.filter((r) => r.project_id === args[0]) };
    }
    if (/^SELECT \* FROM workspace_relay_bindings/i.test(s)) {
      return { results: tables.workspace_relay_bindings.filter((r) => r.project_id === args[0] && r.enabled === 1) };
    }
    if (/^SELECT id, login FROM users WHERE lower\(login\) = \?/i.test(s)) {
      return { results: tables.users.filter((u) => u.login.toLowerCase() === String(args[0]).toLowerCase()) };
    }
    if (/^SELECT id, login FROM users WHERE lower\(login\) IN/i.test(s)) {
      return { results: [] };
    }
    if (/^SELECT id FROM dm_conversations/i.test(s)) {
      return { results: tables.dm_conversations.filter((c) => c.user1_id === args[0] && c.user2_id === args[1]) };
    }
    if (/^INSERT INTO dm_conversations/i.test(s)) {
      tables.dm_conversations.push({ id: args[0], user1_id: args[1], user2_id: args[2], last_message_at: args[3], created_at: args[4] });
      return { results: [] };
    }
    if (/^INSERT INTO dm_messages/i.test(s)) {
      tables.dm_messages.push({ id: args[0], conversation_id: args[1], sender_id: args[2], body: args[3], created_at: args[4] });
      return { results: [] };
    }
    if (/^UPDATE dm_conversations/i.test(s)) return { results: [] };
    if (/^SELECT user_id FROM memberships/i.test(s)) return { results: [{ user_id: "usr_david" }] };
    return { results: [] };
  }

  const DB = {
    prepare(sql) {
      let bound = [];
      return {
        bind(...a) { bound = a; return this; },
        async first() { return exec(sql, bound).results[0] || null; },
        async all() { return exec(sql, bound); },
        async run() { return exec(sql, bound); }
      };
    },
    async batch(stmts) {
      for (const st of stmts) await st.run();
      return [];
    }
  };
  return { DB, tables, ...extra };
}

function makeDeps(projects) {
  let seq = 0;
  class HttpErr extends Error { constructor(status, code, msg) { super(msg); this.status = status; this.code = code; } }
  return {
    one: (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first(),
    all: async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results,
    run: (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run(),
    json: (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }),
    fail: (status, code, msg) => { throw new HttpErr(status, code, msg); },
    deny: (msg) => { throw new HttpErr(403, "forbidden", msg); },
    readJson: async (req) => JSON.parse(await req.text()),
    str: (v, max, opts = {}) => {
      const s = String(v ?? "").trim();
      if (opts.min && s.length < opts.min) throw new HttpErr(400, "invalid", `${opts.name} too short`);
      return s.slice(0, max);
    },
    newId: (p) => `${p}_${++seq}`,
    nowIso: () => "2026-12-21T00:00:00.000Z",
    loadProject: async (_env, slug) => {
      const p = projects[slug];
      if (!p) throw new HttpErr(404, "not_found", "Project not found");
      return p;
    },
    membershipOf: async (_env, pid, uid) => (uid === "usr_david" ? { project_id: pid, user_id: uid, role: "owner" } : uid === "usr_alex" ? { project_id: pid, user_id: uid, role: "member" } : null),
    can: (action, { membership }) => {
      if (action === "read") return Boolean(membership);
      if (action === "lead") return Boolean(membership && (membership.role === "owner" || membership.role === "lead"));
      return false;
    },
    audit: async () => {},
    slugify: (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    emitWorkspaceEvent: async () => {},
    channelByKey: async (_env, pid, key) => ({ id: `ch_${pid}_${key}`, project_id: pid, key }),
    insertMessage: async (_env, { channel, userId, body }) => ({ id: `msg_${++seq}`, channel_id: channel.id, author_id: userId, body }),
    broadcast: async () => {},
    isSiteAdmin: () => false
  };
}

function matchRoute(routes, method, path) {
  for (const [m, re, fn] of routes) {
    if (m === method) {
      const hit = re.exec(path);
      if (hit) return { fn, args: hit.slice(1) };
    }
  }
  throw new Error(`No route for ${method} ${path}`);
}

test("world apps RBAC, member personal apps, tenant scoping & URL safety", async () => {
  const env = makeInMemoryEnv();
  const projects = {
    "aitherium-gargbot": {
      id: "prj_garg",
      slug: "aitherium-gargbot",
      name: "GargBot",
      world_link: { tenant_id: "tnt_garg", workspace_slug: "garg", relay_channel: "relay:gargbot" }
    }
  };
  const routes = createWorkspaceAppsRoutes(makeDeps(projects));
  const owner = { id: "usr_david", login: "david" };
  const member = { id: "usr_alex", login: "alex" };

  // Owner assigns tenant-scoped world app
  const postWorld = matchRoute(routes, "POST", "/api/projects/aitherium-gargbot/apps");
  const r1 = await postWorld.fn({
    req: new Request("https://openaw.org/api/projects/aitherium-gargbot/apps", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "GargTracker", kind: "app", url: "https://garg.aitherium.com/?app=gargtracker", scope: "world" })
    }),
    env,
    user: owner
  }, ...postWorld.args);
  assert.equal(r1.status, 201);
  const d1 = await r1.json();
  assert.equal(d1.app.tenant_id, "tnt_garg");
  assert.equal(d1.app.scope, "world");

  // Regular member cannot assign world-wide app (403)
  await assert.rejects(
    () => postWorld.fn({
      req: new Request("https://openaw.org/api/projects/aitherium-gargbot/apps", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Sneaky", url: "https://example.com", scope: "world" })
      }),
      env,
      user: member
    }, ...postWorld.args),
    (err) => err.status === 403
  );

  // Regular member CAN assign their own personal (scope='member') plugin
  const r2 = await postWorld.fn({
    req: new Request("https://openaw.org/api/projects/aitherium-gargbot/apps", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "My Calculator Plugin", kind: "plugin", url: "https://garg.aitherium.com/?app=awcalc", scope: "member" })
    }),
    env,
    user: member
  }, ...postWorld.args);
  assert.equal(r2.status, 201);
  const d2 = await r2.json();
  assert.equal(d2.app.scope, "member");
  assert.equal(d2.app.owner_user_id, "usr_alex");

  // Rejects javascript: XSS URL
  await assert.rejects(
    () => postWorld.fn({
      req: new Request("https://openaw.org/api/projects/aitherium-gargbot/apps", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Bad", url: "javascript:alert(1)", scope: "member" })
      }),
      env,
      user: member
    }, ...postWorld.args),
    (err) => err.status === 400
  );

  // Member sees world app + their own personal app; Owner only sees world app (not Alex's private personal app)
  const getApps = matchRoute(routes, "GET", "/api/projects/aitherium-gargbot/apps");
  const rMemberList = await getApps.fn({ env, user: member, url: new URL("https://openaw.org/api/projects/aitherium-gargbot/apps") }, ...getApps.args);
  assert.equal((await rMemberList.json()).apps.length, 2);
  const rOwnerList = await getApps.fn({ env, user: owner, url: new URL("https://openaw.org/api/projects/aitherium-gargbot/apps") }, ...getApps.args);
  assert.equal((await rOwnerList.json()).apps.length, 1);

  // Member can remove own personal app, refused removing world app
  const delOwn = matchRoute(routes, "DELETE", `/api/projects/aitherium-gargbot/apps/${d2.app.id}`);
  const rDel = await delOwn.fn({ env, user: member }, ...delOwn.args);
  assert.equal(rDel.status, 200);
  const delWorld = matchRoute(routes, "DELETE", `/api/projects/aitherium-gargbot/apps/${d1.app.id}`);
  await assert.rejects(() => delWorld.fn({ env, user: member }, ...delWorld.args), (err) => err.status === 403);
});

test("Discord inbound channel + DM bridge & outbound Relay/Discord signed dispatch", async () => {
  const env = makeInMemoryEnv({ OPENAW_BRIDGE_SECRET: "test-bridge-secret-123" });
  const projects = {
    "the-revengers": {
      id: "prj_rev",
      slug: "the-revengers",
      name: "The Revengers",
      world_link: { tenant_id: "tnt_the_revengers", workspace_slug: "the-revengers" }
    }
  };
  const routes = createWorkspaceAppsRoutes(makeDeps(projects));
  const inbound = matchRoute(routes, "POST", "/api/bridge/discord/inbound");

  // Fails closed without secret (401)
  await assert.rejects(
    () => inbound.fn({
      req: new Request("https://openaw.org/api/bridge/discord/inbound", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "dm", target_login: "david", author: "friend", body: "hey" })
      }),
      env
    }),
    (err) => err.status === 401
  );

  // Valid DM inbound lands in dm_conversations + dm_messages
  const rDm = await inbound.fn({
    req: new Request("https://openaw.org/api/bridge/discord/inbound", {
      method: "POST",
      headers: { "content-type": "application/json", "x-openaw-bridge-secret": "test-bridge-secret-123" },
      body: JSON.stringify({ mode: "dm", target_login: "david", sender_login: "alex", author: "Alex", body: "Moving over from Discord!" })
    }),
    env
  });
  assert.equal(rDm.status, 201);
  assert.equal(env.tables.dm_conversations.length, 1);
  assert.equal(env.tables.dm_messages.length, 1);
  assert.match(env.tables.dm_messages[0].body, /Moving over from Discord!/);

  // Outbound signed Relay + Discord webhook dispatch
  env.tables.workspace_relay_bindings.push({
    id: "rly_1", project_id: "prj_rev", channel: "*", room_id: "relay:the-revengers",
    relay_url: "https://relay.aitherium.com", sync_mode: "bidirectional", enabled: 1
  });
  env.tables.discord_channel_bridges.push({
    id: "dbr_1", project_id: "prj_rev", guild_id: "1470279244113510466", openaw_channel_key: "general",
    direction: "bidirectional", webhook_url: "https://discord.com/api/webhooks/123456/abcdef", enabled: 1
  });

  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response("ok", { status: 200 });
  };
  try {
    const out = await dispatchOutboundBridges(env, {
      project: projects["the-revengers"],
      channel: { key: "general" },
      kind: "message",
      id: "msg_1",
      body: "Hello squad!",
      author: { login: "david" }
    });
    assert.equal(out.relay, 1);
    assert.equal(out.discord, 1);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://relay.aitherium.com/api/relay/v1/bridge/openaw/inbound");
    assert.match(calls[0].headers["x-openaw-signature"], /^sha256=[0-9a-f]{64}$/);
    assert.equal(calls[1].url, "https://discord.com/api/webhooks/123456/abcdef");
    assert.match(calls[1].body.content, /Hello squad!/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
