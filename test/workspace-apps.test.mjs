import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceAppsRoutes, dispatchOutboundBridges } from "../src/workspace-apps.js";

function makeInMemoryEnv(extra = {}) {
  const tables = {
    project_apps: [],
    discord_channel_bridges: [],
    discord_guilds: [],
    discord_bot_configs: [],
    discord_bot_commands: [],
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
    if (/^SELECT \* FROM discord_channel_bridges WHERE id = \? AND project_id = \?/i.test(s)) {
      return { results: tables.discord_channel_bridges.filter((r) => r.id === args[0] && r.project_id === args[1]) };
    }
    if (/^UPDATE discord_channel_bridges SET /i.test(s)) {
      const pid = args[args.length - 1];
      const bid = args[args.length - 2];
      const setPart = s.slice(s.indexOf("SET ") + 4, s.indexOf(" WHERE "));
      const cols = setPart.split(",").map((p) => p.trim().split("=")[0].trim());
      for (const r of tables.discord_channel_bridges) {
        if (r.id === bid && r.project_id === pid) {
          cols.forEach((c, idx) => { r[c] = args[idx]; });
        }
      }
      return { results: [] };
    }
    if (/^SELECT \* FROM discord_channel_bridges WHERE id = \?/i.test(s)) {
      return { results: tables.discord_channel_bridges.filter((r) => r.id === args[0]) };
    }
    if (/^SELECT \* FROM discord_channel_bridges WHERE project_id = \?/i.test(s)) {
      let rows = tables.discord_channel_bridges.filter((r) => r.project_id === args[0]);
      if (/openaw_channel_key = \?/i.test(s) && args[1]) {
        rows = rows.filter((r) => r.enabled === 1 && (r.openaw_channel_key === "*" || r.openaw_channel_key === args[1]));
      }
      return { results: rows };
    }
    if (/^SELECT .* FROM workspace_relay_bindings/i.test(s)) {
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
    if (/^SELECT \* FROM discord_bot_configs WHERE project_id = \?/i.test(s)) {
      return { results: tables.discord_bot_configs.filter((r) => r.project_id === args[0]) };
    }
    if (/^INSERT INTO discord_bot_configs/i.test(s)) {
      const [project_id, guild_id, bot_handle, bot_name, enabled, community_stage, persona_mode, model_profile, system_prompt, status_channel_id, ops_channel_id, bot_channel_id, auto_reply_channels_json, mirror_channels_json, capabilities_json, updated_by, created_at, updated_at] = args;
      tables.discord_bot_configs = tables.discord_bot_configs.filter((r) => r.project_id !== project_id);
      tables.discord_bot_configs.push({ project_id, guild_id, bot_handle, bot_name, enabled, community_stage, persona_mode, model_profile, system_prompt, status_channel_id, ops_channel_id, bot_channel_id, auto_reply_channels_json, mirror_channels_json, capabilities_json, updated_by, created_at, updated_at });
      return { results: [] };
    }
    if (/^UPDATE discord_bot_configs SET community_stage = \?/i.test(s)) {
      const [stage, updated_by, updated_at, project_id] = args;
      for (const r of tables.discord_bot_configs) {
        if (r.project_id === project_id) { r.community_stage = stage; r.updated_by = updated_by; r.updated_at = updated_at; }
      }
      return { results: [] };
    }
    if (/^INSERT INTO discord_bot_commands/i.test(s)) {
      const [id, project_id, guild_id, bot_handle, action, channel_id, payload_json, status, response_json, actor_login, created_at] = args;
      tables.discord_bot_commands.push({ id, project_id, guild_id, bot_handle, action, channel_id, payload_json, status, response_json, actor_login, created_at });
      return { results: [] };
    }
    if (/^SELECT \* FROM discord_bot_commands WHERE id = \?/i.test(s)) {
      return { results: tables.discord_bot_commands.filter((r) => r.id === args[0]) };
    }
    if (/^SELECT \* FROM discord_bot_commands WHERE project_id = \?/i.test(s)) {
      return { results: [...tables.discord_bot_commands.filter((r) => r.project_id === args[0])].reverse() };
    }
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

test("Discord Bot C2 & Config: RBAC, secret rejection, live signed dispatch & audit log", async () => {
  const projects = {
    occupysaas: {
      id: "prj_occ",
      slug: "occupysaas",
      name: "OccupySaaS",
      world_link: { tenant_id: "tnt_occupysaas", workspace_slug: "occupysaas", relay_channel: "relay:occupysaas" }
    }
  };
  const env = makeInMemoryEnv({
    OPENAW_BRIDGE_SECRET: "c2-secret-xyz",
    GENESIS_URL: "https://api.aitherium.com",
    GENESIS_INTERNAL_TOKEN: "gen-tok-123"
  });
  const deps = makeDeps(projects);
  const routes = createWorkspaceAppsRoutes(deps);
  const david = { id: "usr_david", login: "david" };
  const alex = { id: "usr_alex", login: "alex" };

  const getBot = matchRoute(routes, "GET", "/api/projects/occupysaas/discord-bot");
  const putBot = matchRoute(routes, "PUT", "/api/projects/occupysaas/discord-bot");
  const cmdBot = matchRoute(routes, "POST", "/api/projects/occupysaas/discord-bot/command");

  // Non-lead cannot configure or command bot
  await assert.rejects(
    () => putBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bot_handle: "aither", community_stage: "hide" })
      }),
      env,
      user: alex
    }, ...putBot.args),
    (err) => err.status === 403
  );
  await assert.rejects(
    () => cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "health" })
      }),
      env,
      user: alex
    }, ...cmdBot.args),
    (err) => err.status === 403
  );

  // Secret-shaped tokens in system_prompt are refused
  await assert.rejects(
    () => putBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ system_prompt: "use " + "ghp_" + "1234567890abcdefghij1234567890abcdef" })
      }),
      env,
      user: david
    }, ...putBot.args),
    (err) => err.status === 400 && err.code === "secret_rejected"
  );

  const c2Calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    c2Calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    if (String(url).includes("/openaw/discord-bot/status")) {
      return new Response(JSON.stringify({ connected: true, user: "Aither#6186", version: "0.6.65", mirror_guilds: 3 }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true, delivered: true, bot: "aither" }), { status: 200 });
  };

  try {
    // Lead saves bot config and syncs live to Genesis/awdiscord C2
    const rPut = await putBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          guild_id: "1561399233846972457",
          bot_handle: "aither",
          bot_name: "Aither Bot",
          community_stage: "observe",
          model_profile: "aitherzeal-35b",
          status_channel_id: "1570662684213645392",
          ops_channel_id: "1570482411605725356",
          bot_channel_id: "1569101113142284458",
          system_prompt: "OccupySaaS interface bot."
        })
      }),
      env,
      user: david
    }, ...putBot.args);
    assert.equal(rPut.status, 200);
    const putBody = await rPut.json();
    assert.equal(putBody.config.guild_id, "1561399233846972457");
    assert.equal(putBody.live_sync.ok, true);
    assert.match(c2Calls[0].headers["x-openaw-signature"], /^sha256=[0-9a-f]{64}$/);
    assert.equal(c2Calls[0].headers.authorization, "Bearer gen-tok-123");

    // Lead dispatches announce command with mirror_to_openaw=true
    const rCmd = await cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "announce",
          title: "Gidora Added",
          content: "Gidora is now onboarded on w/occupysaas!",
          mirror_to_openaw: true
        })
      }),
      env,
      user: david
    }, ...cmdBot.args);
    assert.equal(rCmd.status, 201);
    const cmdBody = await rCmd.json();
    assert.equal(cmdBody.command.status, "executed");
    assert.equal(cmdBody.command.channel_id, "1570662684213645392");
    assert.ok(cmdBody.command.response.openaw_message_id);

    // Lead updates moderation stage via C2 command
    const rStage = await cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "set_stage", stage: "hide" })
      }),
      env,
      user: david
    }, ...cmdBot.args);
    assert.equal(rStage.status, 201);

    // Lead toggles a live plugin and runs a dry-run test_prompt via C2
    const rPlug = await cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "toggle_plugin", plugin: "channel-watch", enabled: true })
      }),
      env,
      user: david
    }, ...cmdBot.args);
    assert.equal(rPlug.status, 201);
    const plugBody = await rPlug.json();
    assert.equal(plugBody.command.status, "executed");
    assert.equal(plugBody.command.payload.plugin, "channel-watch");

    const rSim = await cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "test_prompt", prompt: "How do I contribute to Gidora?" })
      }),
      env,
      user: david
    }, ...cmdBot.args);
    assert.equal(rSim.status, 201);
    const simBody = await rSim.json();
    assert.equal(simBody.command.status, "executed");

    // Lead reads full state with live probe=1
    const rGet = await getBot.fn({
      env,
      user: david,
      url: new URL("https://openaw.org/api/projects/occupysaas/discord-bot?probe=1")
    }, ...getBot.args);
    assert.equal(rGet.status, 200);
    const getBody = await rGet.json();
    assert.equal(getBody.config.community_stage, "hide");
    assert.equal(getBody.live_status.connected, true);
    assert.equal(getBody.commands.length, 4);

    // Plain member sees config but NOT lead command audit log or live probe
    const rMem = await getBot.fn({
      env,
      user: alex,
      url: new URL("https://openaw.org/api/projects/occupysaas/discord-bot?probe=1")
    }, ...getBot.args);
    const memBody = await rMem.json();
    assert.equal(memBody.can_manage, false);
    assert.equal(memBody.commands.length, 0);
    assert.equal(memBody.live_status, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Discord Bot C2: configure_watch, set_roles, and voice_notes validation & signed dispatch", async () => {
  const projects = {
    occupysaas: {
      id: "prj_occ",
      slug: "occupysaas",
      name: "OccupySaaS",
      world_link: { tenant_id: "tnt_occupysaas", workspace_slug: "occupysaas" }
    }
  };
  const env = makeInMemoryEnv({
    OPENAW_BRIDGE_SECRET: "c2-secret-watch-roles",
    GENESIS_URL: "https://api.aitherium.com",
    GENESIS_INTERNAL_TOKEN: "gen-tok-456"
  });
  const routes = createWorkspaceAppsRoutes(makeDeps(projects));
  const david = { id: "usr_david", login: "david" };
  const cmdBot = matchRoute(routes, "POST", "/api/projects/occupysaas/discord-bot/command");

  // voice_notes rejects missing or invalid notes_action with HTTP 400
  await assert.rejects(
    () => cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "voice_notes" })
      }),
      env,
      user: david
    }, ...cmdBot.args),
    (err) => err.status === 400 && err.code === "invalid_notes_action"
  );
  await assert.rejects(
    () => cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "voice_notes", notes_action: "invalid_op" })
      }),
      env,
      user: david
    }, ...cmdBot.args),
    (err) => err.status === 400 && err.code === "invalid_notes_action"
  );

  const c2Calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    c2Calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ ok: true, forwarded: true }), { status: 200 });
  };

  try {
    // 1. configure_watch
    const watchPatch = {
      enabled: true,
      auto_reply: true,
      fast_path: true,
      openaw_sync: true,
      cards: true,
      pulse: false,
      digest_channel: "1577470632134709320",
      intel_dir: "/opt/_itarchitect/occupysaas-intel"
    };
    const rWatch = await cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          guild_id: "1561399233846972457",
          action: "configure_watch",
          enabled: true,
          watch: watchPatch
        })
      }),
      env,
      user: david
    }, ...cmdBot.args);
    assert.equal(rWatch.status, 201);
    const watchBody = await rWatch.json();
    assert.equal(watchBody.command.status, "executed");
    assert.equal(watchBody.command.action, "configure_watch");
    assert.deepEqual(watchBody.command.payload.watch, watchPatch);
    assert.deepEqual(c2Calls[0].body.watch, watchPatch);
    assert.equal(c2Calls[0].body.enabled, true);

    // 2. set_roles
    const roleRules = {
      "*": ["Contributor"],
      status: ["@everyone"],
      uprize: ["Maintainer", "Contributor"]
    };
    const rRoles = await cmdBot.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          guild_id: "1561399233846972457",
          action: "set_roles",
          role_rules: roleRules
        })
      }),
      env,
      user: david
    }, ...cmdBot.args);
    assert.equal(rRoles.status, 201);
    const rolesBody = await rRoles.json();
    assert.equal(rolesBody.command.status, "executed");
    assert.equal(rolesBody.command.action, "set_roles");
    assert.deepEqual(rolesBody.command.payload.role_rules, roleRules);
    assert.deepEqual(c2Calls[1].body.role_rules, roleRules);

    // 3. voice_notes (start, stop, status)
    for (const [idx, notesAction] of ["start", "stop", "status"].entries()) {
      const rNotes = await cmdBot.fn({
        req: new Request("https://openaw.org/api/projects/occupysaas/discord-bot/command", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            guild_id: "1561399233846972457",
            action: "voice_notes",
            notes_action: notesAction
          })
        }),
        env,
        user: david
      }, ...cmdBot.args);
      assert.equal(rNotes.status, 201);
      const notesBody = await rNotes.json();
      assert.equal(notesBody.command.status, "executed");
      assert.equal(notesBody.command.action, "voice_notes");
      assert.equal(notesBody.command.payload.notes_action, notesAction);
      assert.equal(c2Calls[2 + idx].body.action, "voice_notes");
      assert.equal(c2Calls[2 + idx].body.notes_action, notesAction);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Discord outbound bridge echo-loop guard (source !== 'discord') and PATCH bridge direction/channel", async () => {
  const projects = {
    occupysaas: {
      id: "prj_occ",
      slug: "occupysaas",
      name: "OccupySaaS",
      world_link: { tenant_id: "tnt_occupysaas", workspace_slug: "occupysaas" }
    }
  };
  const env = makeInMemoryEnv({
    OPENAW_BRIDGE_SECRET: "echo-guard-secret",
    GENESIS_URL: "https://api.aitherium.com",
    GENESIS_INTERNAL_TOKEN: "gen-tok-echo"
  });
  env.tables.discord_channel_bridges.push(
    {
      id: "dbr_wh", project_id: "prj_occ", guild_id: "1561399233846972457",
      discord_channel_id: "1576744253902557244", discord_channel_name: "general",
      openaw_channel_key: "general", direction: "bidirectional",
      webhook_url: "https://discord.com/api/webhooks/111/aaa", enabled: 1
    },
    {
      id: "dbr_c2", project_id: "prj_occ", guild_id: "1561399233846972457",
      discord_channel_id: "1566513317474996344", discord_channel_name: "developers",
      openaw_channel_key: "dev", direction: "bidirectional",
      webhook_url: "", enabled: 1
    }
  );

  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    // 1. Explicit source: "discord" MUST block BOTH webhook AND C2 fallback outbound dispatch
    const rEchoWh = await dispatchOutboundBridges(env, {
      project: projects.occupysaas,
      channel: { key: "general" },
      kind: "message",
      id: "m_echo_1",
      body: "Normal text from discord source",
      author: { login: "alice" },
      source: "discord"
    });
    assert.equal(rEchoWh.discord, 0);

    const rEchoC2 = await dispatchOutboundBridges(env, {
      project: projects.occupysaas,
      channel: { key: "dev" },
      kind: "message",
      id: "m_echo_2",
      body: "Normal text from discord source on C2 bridge",
      author: { login: "alice" },
      source: "discord"
    });
    assert.equal(rEchoC2.discord, 0);

    // 2. [Discord ...] prefix MUST also block webhook outbound dispatch
    const rEchoPrefix = await dispatchOutboundBridges(env, {
      project: projects.occupysaas,
      channel: { key: "general" },
      kind: "message",
      id: "m_echo_3",
      body: "[Discord #general · bob] mirrored inbound message",
      author: { login: "david" },
      source: "openaw"
    });
    assert.equal(rEchoPrefix.discord, 0);
    assert.equal(calls.length, 0);

    // 3. Normal openaw message dispatches cleanly on webhook AND C2 fallback
    const rOkWh = await dispatchOutboundBridges(env, {
      project: projects.occupysaas,
      channel: { key: "general" },
      kind: "message",
      id: "m_ok_1",
      body: "Hello from openAW!",
      author: { login: "david" },
      source: "openaw"
    });
    assert.equal(rOkWh.discord, 1);

    const rOkC2 = await dispatchOutboundBridges(env, {
      project: projects.occupysaas,
      channel: { key: "dev" },
      kind: "message",
      id: "m_ok_2",
      body: "Dev update from openAW!",
      author: { login: "david" },
      source: "openaw"
    });
    assert.equal(rOkC2.discord, 1);
    assert.equal(calls.length, 2);

    // 4. PATCH /discord-bridges/:id updates direction to inbound & changes openaw_channel_key
    const routes = createWorkspaceAppsRoutes(makeDeps(projects));
    const patchBridge = matchRoute(routes, "PATCH", "/api/projects/occupysaas/discord-bridges/dbr_c2");
    const rPatch = await patchBridge.fn({
      req: new Request("https://openaw.org/api/projects/occupysaas/discord-bridges/dbr_c2", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ direction: "inbound", openaw_channel_key: "roadmap" })
      }),
      env,
      user: { id: "usr_david", login: "david" }
    }, ...patchBridge.args);
    assert.equal(rPatch.status, 200);
    const patched = await rPatch.json();
    assert.equal(patched.bridge.direction, "inbound");
    assert.equal(patched.bridge.openaw_channel_key, "roadmap");

    // 5. Hardened echo-loop guard blocks discord_sync/watch_openaw_sync sources and bridged title/body markers
    const prevCalls = calls.length;
    const echoCases = [
      { source: "discord_sync", title: "Release", body: "Synced milestone" },
      { source: "watch_openaw_sync", title: "Digest", body: "Periodic summary" },
      { source: "openaw", title: "[2026-12-29] [s/occupysaas · #updates] david: hi", body: "body" },
      { source: "openaw", title: "Nested", body: "**[s/occupysaas · #updates] david:** nested" },
      { source: "openaw", title: "Gidora rc1", body: "Announcement from **@tom** in #announcements" },
      { source: "openaw", title: "Sync", body: "Synced from **#developers**" },
      { source: "openaw", title: "Digest", body: "Live autonomous digest from **Aither**" },
      { source: "openaw", title: "Auto", body: "Automated **daily summary**" },
      { source: "openaw", title: "Ref", body: "See https://discord.com/channels/1561399233846972457/1570662684213645392/123" }
    ];
    for (const c of echoCases) {
      const r = await dispatchOutboundBridges(env, {
        project: projects.occupysaas,
        channel: { key: "general" },
        kind: "thread",
        id: "thr_echo",
        title: c.title,
        body: c.body,
        author: { login: "david" },
        source: c.source
      });
      assert.equal(r.discord, 0, `Expected 0 outbound Discord posts for echo case: ${JSON.stringify(c)}`);
    }
    assert.equal(calls.length, prevCalls);

    // 6. Cross-echo guard: Relay <-> openAW <-> Discord triangle never ping-pongs
    env.tables.workspace_relay_bindings.push({
      id: "rly_occ", project_id: "prj_occ", channel: "*", room_id: "relay:occupysaas",
      relay_url: "https://relay.aitherium.com/api/relay", sync_mode: "bidirectional", enabled: 1
    });
    const rRelayEcho = await dispatchOutboundBridges(env, {
      project: projects.occupysaas,
      channel: { key: "general" },
      kind: "message",
      id: "m_rly_echo",
      body: "From relay room",
      author: { login: "alice" },
      source: "relay"
    });
    assert.equal(rRelayEcho.relay, 0);
    assert.equal(rRelayEcho.discord, 0);

    const rDiscordToRelay = await dispatchOutboundBridges(env, {
      project: projects.occupysaas,
      channel: { key: "general" },
      kind: "message",
      id: "m_disc_rly",
      body: "From discord",
      author: { login: "bob" },
      source: "discord"
    });
    assert.equal(rDiscordToRelay.relay, 0);
    assert.equal(rDiscordToRelay.discord, 0);

    // 7. GET /api/projects/:slug/discord-bot returns workspace_mirror pillars
    const getBot = matchRoute(routes, "GET", "/api/projects/occupysaas/discord-bot");
    const rBot = await getBot.fn({
      env,
      user: { id: "usr_david", login: "david" },
      url: new URL("https://openaw.org/api/projects/occupysaas/discord-bot")
    }, ...getBot.args);
    assert.equal(rBot.status, 200);
    const botJson = await rBot.json();
    assert.ok(botJson.workspace_mirror);
    assert.equal(botJson.workspace_mirror.relay.room_id, "relay:occupysaas");
    assert.equal(botJson.workspace_mirror.tasks_gidora.slash_command, "/uprize gidora");
    assert.equal(botJson.workspace_mirror.docs_brain.slash_command, "/brain");
  } finally {
    globalThis.fetch = origFetch;
  }
});
