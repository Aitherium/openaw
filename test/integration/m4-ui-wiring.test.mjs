// Integration tests for OAW-M4: UI landmarks, auth & 4-pillar wiring, self-hosted gates, and end-to-end API contract checks
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { startLocalServer } from "../../src/local/server.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGPUqLjDAANMDEgANwcASogBhJGNKPIAAAAASUVORK5CYII=",
  "base64"
);

function extractCookie(res, name = "oaw_s") {
  const rawList = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const h of rawList) {
    const m = new RegExp(`^${name}=([^;]+)`).exec(h);
    if (m) return `${name}=${m[1]}`;
  }
  return "";
}

async function registerUser(inst, login) {
  const res = await fetch(`${inst.origin}/auth/local/register`, {
    method: "POST",
    headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
    body: JSON.stringify({
      login,
      email: `${login}@example.test`,
      password: "SovereignPassword!2026",
      display_name: login,
      age18: true,
      terms: true,
    }),
  });
  assert.equal(res.status, 201);
  const cookie = extractCookie(res);
  const api = (method, urlPath, body) =>
    fetch(`${inst.origin}${urlPath}`, {
      method,
      headers: {
        origin: inst.origin,
        "x-openaw-csrf": "1",
        cookie,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return { login, cookie, api };
}

test("OAW-M4 Integration: Static shell, local auth controls, 4-pillar routes & self-hosted embed gates", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
  for (const id of [
    'id="main"',
    'id="rail"',
    'id="side"',
    'id="tabbar"',
    'id="signin"',
    'id="si-form"',
    'id="si-tab-signup"',
    'id="si-tab-signin"',
    'id="si-local-login"',
    'id="si-local-email"',
    'id="si-local-password"',
    'id="si-local-submit"',
    'id="si-aionyn-btn"',
  ]) {
    assert.ok(html.includes(id), `index.html missing ${id}`);
  }

  assert.match(html, /id="si-local-submit"[^>]*type="submit"/);

  const appJs = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  const idxSortBar = appJs.indexOf("\nfunction threadSortBar(");
  const idxRenderDev = appJs.indexOf("\nfunction renderDevView(");
  const idxRenderForum = appJs.indexOf("\nfunction renderForum(");
  const idxCurrentThread = appJs.indexOf("\nfunction currentThread(");
  assert.ok(idxSortBar > 0 && idxRenderDev > idxSortBar && idxRenderForum > idxRenderDev && idxCurrentThread > idxRenderForum, "threadSortBar must be hoisted above renderDevView at top-level scope");

  // Execute extracted threadSortBar + renderDevView + renderForum under "use strict" in vm
  const escIdx = appJs.indexOf("const esc = ");
  const escLineEnd = appJs.indexOf("\n", escIdx);
  const escDecl = appJs.slice(escIdx, escLineEnd);
  const forumSlice = appJs.slice(Math.min(idxSortBar, idxRenderDev), idxCurrentThread);
  const forumHtml = vm.runInNewContext(
    `(() => {
      "use strict";
      ${escDecl}
      let ME = null;
      const API = { on: true };
      const PROJECTS = [{ n: "openAW", slug: "openaw" }];
      const state = { project: "openAW", channel: "updates", sort: "recent", threadSort: "hot", filters: {}, devTab: "chat" };
      const slugOf = (n) => String(n || "openaw").toLowerCase();
      const rawChan = () => null;
      const canPost = () => false;
      const canChat = () => false;
      const notJoined = () => true;
      const isLead = () => false;
      const header = (c) => "<header>" + esc(c.name) + "</header>";
      const postBar = () => "";
      const renderContributorsCard = () => "";
      const postCard = (p) => "<article>" + esc(p.title) + "</article>";
      const composer = () => "";
      const msgHtml = () => "";
      ${forumSlice}
      return renderForum({ id: "updates", name: "updates", type: "forum", lanes: false, tags: ["Release"] }, { posts: { updates: [{ id: 1, title: "Hello #updates", tags: ["Release"], votes: 3 }] } });
    })()`,
    {},
    { filename: "app-forum-slice.js" }
  );
  assert.match(forumHtml, /data-act="sort-threads"/);
  assert.match(forumHtml, /data-c="updates"/);
  assert.match(forumHtml, /Hello #updates/);

  assert.match(appJs, /state\.view !== "home"/);
  assert.match(appJs, /const sameProj = state\.project === n;/);
  assert.match(appJs, /Join Space to vote/);
  assert.match(appJs, /data-c="'\+esc\(m\.update\.c\)\+'"/);
  for (const token of [
    "/auth/local/register",
    "/auth/local/login",
    "!API.cfg.self_hosted",
    'h.has("feed")',
    'h.has("friends")',
    'h.has("network")',
    'h.has("opportunities")',
    'h.has("space")',
    'h.get("u")',
    'data-act="sort-threads"',
    'thread-vote-up',
    'thread-vote-down',
    'data-act="open-thread"',
    'open_to_work',
    'experience_json',
    'education_json',
    'certifications_json',
  ]) {
    assert.ok(appJs.includes(token), `app.js missing wiring token: ${token}`);
  }

  const socJs = fs.readFileSync(path.join(ROOT, "public/social-ui.js"), "utf8");
  for (const token of [
    'id="feed-body"',
    'data-act="publish-post"',
    'value="friends"',
    'id="comment-body"',
    'data-act="submit-comment"',
    'data-act="apply-opp"',
    'id="opp-apply-note"',
    'data-act="submit-apply"',
    'data-act="review-applicants"',
    'data-act="accept-application"',
    'id="space-title"',
    'id="space-media-file"',
    'id="space-save"',
    'mountSpaceStudio',
    'mountPersonalSpace',
    'mountFriendsView',
    'mountNetworkView',
    'mountOpportunitiesView',
  ]) {
    assert.ok(socJs.includes(token), `social-ui.js missing wiring token: ${token}`);
  }
});

test("OAW-M4 Integration: Local server serves M4 UI assets and backs auth, 4-pillar routes & media flows", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-m4-int-"));
  let inst;
  try {
    inst = await startLocalServer({
      port: 0,
      sidecarPort: 0,
      dataDir: tmp,
      env: { SELF_HOSTED_OFFLINE: "1" },
      rateLimits: { RL_AUTH: { limit: 100, periodSec: 60 }, RL_WRITE: { limit: 300, periodSec: 60 } },
    });

    for (const asset of ["/", "/app.js", "/social-ui.js", "/social-ui.css", "/app.css", "/markdown-core.js"]) {
      const r = await fetch(`${inst.origin}${asset}`);
      assert.equal(r.status, 200, `Asset ${asset} returned ${r.status}`);
    }

    const alice = await registerUser(inst, "m4_alice");
    const bob = await registerUser(inst, "m4_bob");

    // Local login
    const loginRes = await fetch(`${inst.origin}/auth/local/login`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", "content-type": "application/json" },
      body: JSON.stringify({ login: "m4_alice", password: "SovereignPassword!2026" }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal((await loginRes.json()).user.login, "m4_alice");

    // Upload media + create space + post guestbook
    const fd = new FormData();
    fd.append("file", new Blob([VALID_PNG], { type: "image/png" }), "space.png");
    const upRes = await fetch(`${inst.origin}/api/media/upload`, {
      method: "POST",
      headers: { origin: inst.origin, "x-openaw-csrf": "1", cookie: alice.cookie },
      body: fd,
    });
    assert.equal(upRes.status, 201);
    const media = await upRes.json();
    assert.match(media.url, /^\/api\/media\/[A-Za-z0-9_-]+$/);

    const spRes = await alice.api("PUT", "/api/me/space", {
      title: "Alice Synth Lab",
      tagline: "Zero-CDN Personal Space",
      accent_color: "#FF6EC7",
      bg_color: "#140c24",
      surface_color: "#1e1336",
      text_color: "#f6ecff",
      font_family: "mono",
      featured_media_id: media.id,
      custom_bio_md: "Hello **world**",
      visibility: "public",
    });
    assert.equal(spRes.status, 200);

    const viewSp = await bob.api("GET", "/api/spaces/user/m4_alice");
    assert.equal(viewSp.status, 200);
    const viewSpJson = await viewSp.json();
    assert.equal(viewSpJson.space.title, "Alice Synth Lab");
    assert.equal(viewSpJson.space.featured_media_url, media.url);

    const mediaFetch = await fetch(`${inst.origin}${media.url}`);
    assert.equal(mediaFetch.status, 200);
    assert.equal(mediaFetch.headers.get("x-content-type-options"), "nosniff");

    // Guestbook sign
    const gbRes = await bob.api("POST", "/api/spaces/user/m4_alice/guestbook", { body: "Awesome lab!" });
    assert.equal(gbRes.status, 201);

    // Friends + Pro + Opportunities apply/review + Channel sorting/voting
    assert.equal((await alice.api("POST", "/api/friends/request", { login: "m4_bob" })).status, 201);
    const bobFriends = await (await bob.api("GET", "/api/friends")).json();
    assert.equal(bobFriends.incoming.length, 1);
    assert.equal((await bob.api("POST", `/api/friends/requests/${bobFriends.incoming[0].id}/accept`)).status, 200);

    const oppRes = await alice.api("POST", "/api/opportunities", {
      kind: "bounty",
      title: "Harden CSP",
      compensation: "$500",
      skills: ["JS", "Security"],
    });
    assert.equal(oppRes.status, 201);
    const opp = (await oppRes.json()).opportunity;

    assert.equal((await bob.api("POST", `/api/opportunities/${opp.id}/apply`, { note: "Ready to ship" })).status, 201);
    const apps = await (await alice.api("GET", `/api/opportunities/${opp.id}/applications`)).json();
    assert.equal(apps.applications.length, 1);
    assert.equal(
      (await alice.api("PATCH", `/api/opportunities/${opp.id}/applications/${apps.applications[0].id}`, { status: "accepted" })).status,
      200
    );
    const bobApps = await (await bob.api("GET", "/api/me/applications")).json();
    assert.equal(bobApps.applications[0].status, "accepted");
  } finally {
    if (inst) await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("OAW-M4 Integration: handleFluxWorkspaceEvent, loadChannel & onEvent async race guards", async () => {
  const appJs = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");

  const idxFlux = appJs.indexOf("\nfunction handleFluxWorkspaceEvent(");
  const idxPoll = appJs.indexOf("\nfunction startCursorPolling(");
  assert.ok(idxFlux > 0 && idxPoll > idxFlux, "handleFluxWorkspaceEvent slice bounds missing");
  const fluxSlice = appJs.slice(idxFlux, idxPoll);

  const idxLoadChan = appJs.indexOf("\nasync function loadChannel(");
  const idxLoadThr = appJs.indexOf("\nasync function loadThread(");
  assert.ok(idxLoadChan > 0 && idxLoadThr > idxLoadChan, "loadChannel slice bounds missing");
  const loadChannelSlice = appJs.slice(idxLoadChan, idxLoadThr);

  const idxOnEvent = appJs.indexOf("\nfunction onEvent(");
  const idxNavOverrides = appJs.indexOf("\n// ---------- navigation overrides ----------");
  assert.ok(idxOnEvent > 0 && idxNavOverrides > idxOnEvent, "onEvent slice bounds missing");
  const onEventSlice = appJs.slice(idxOnEvent, idxNavOverrides);

  const createFluxHarness = () => {
    const deferred = [];
    let rerenderCount = 0;
    let tasksLoaded = 0;
    let docsLoaded = 0;
    const state = { view: "channel", project: "openAW", channel: "general" };
    const channels = {
      general: { id: "general", type: "text", sid: "ch_gen" },
      updates: { id: "updates", type: "text", sid: "ch_upd" },
    };
    const ctx = vm.runInNewContext(
      `(() => {
        "use strict";
        const state = ${JSON.stringify(state)};
        const slugOf = (n) => String(n || "").toLowerCase();
        const rtStore = { cursor: 0 };
        const docStore = { editing: false, currentSlug: null };
        const store = () => ({ _rt: rtStore, _docs: docStore });
        const ensureRealtimeStore = (s) => s._rt;
        const ensureDocStore = (s) => s._docs;
        const chan = (id) => channelsMap[id] || null;
        const sidMap = new Map();
        const loadWorkspaceTasks = () => { tasksBump(); };
        const loadWorkspaceDocs = () => { docsBump(); };
        const loadWorkspacePresenceAndRelay = () => {};
        const rerender = () => { rerenderBump(); };
        const loadChannel = (proj, cid) => new Promise((resolve, reject) => {
          enqueueDeferred({ proj, cid, resolve, reject });
        });
        ${fluxSlice}
        return { state, handleFluxWorkspaceEvent };
      })()`,
      {
        channelsMap: channels,
        tasksBump: () => { tasksLoaded++; },
        docsBump: () => { docsLoaded++; },
        rerenderBump: () => { rerenderCount++; },
        enqueueDeferred: (d) => deferred.push(d),
      },
      { filename: "app-flux-race.js" }
    );
    return {
      ctx,
      deferred,
      get rerenderCount() { return rerenderCount; },
      get tasksLoaded() { return tasksLoaded; },
      get docsLoaded() { return docsLoaded; },
    };
  };

  // 1. Staying on matching (view="channel", project, channel) triggers rerender() once
  {
    const h = createFluxHarness();
    h.ctx.handleFluxWorkspaceEvent("openaw", { id: 1, type: "message.created", data: { message_id: "m1" } });
    assert.equal(h.deferred.length, 1);
    h.deferred[0].resolve();
    await new Promise((r) => setImmediate(r));
    assert.equal(h.rerenderCount, 1);
  }

  // 2. Navigating to view="home" or "post", switching channel, or switching project while in flight prevents rerender()
  for (const mutate of [
    (s) => { s.view = "home"; },
    (s) => { s.view = "post"; },
    (s) => { s.channel = "updates"; },
    (s) => { s.channel = "__tasks__"; },
    (s) => { s.project = "OtherProject"; },
  ]) {
    const h = createFluxHarness();
    h.ctx.handleFluxWorkspaceEvent("openaw", { id: 2, type: "message.created", data: { message_id: "m2" } });
    assert.equal(h.deferred.length, 1);
    mutate(h.ctx.state);
    h.deferred[0].resolve();
    await new Promise((r) => setImmediate(r));
    assert.equal(h.rerenderCount, 0, "Stale loadChannel must not call rerender() after navigation");
  }

  // 3. Home view ignores workspace events and non-channel view ignores __tasks__ / __docs__
  {
    const h = createFluxHarness();
    h.ctx.state.view = "home";
    h.ctx.state.channel = "__tasks__";
    h.ctx.handleFluxWorkspaceEvent("openaw", { id: 3, type: "task.updated", data: {} });
    h.ctx.handleFluxWorkspaceEvent("openaw", { id: 4, type: "message.created", data: { message_id: "m3" } });
    assert.equal(h.tasksLoaded, 0);
    assert.equal(h.deferred.length, 0);

    h.ctx.state.view = "post";
    h.ctx.state.channel = "__docs__";
    h.ctx.handleFluxWorkspaceEvent("openaw", { id: 5, type: "doc.updated", data: {} });
    assert.equal(h.docsLoaded, 0);
  }

  // 4. loadChannel must not call connectWS(c) if state.view transitions to "home" before apiFetch resolves
  {
    const createLoadHarness = () => {
      const apiQueue = [];
      let wsConnects = 0;
      const ctx = vm.runInNewContext(
        `(() => {
          "use strict";
          const state = { view: "channel", project: "openAW", channel: "general", threadSort: "hot" };
          const stores = { openAW: { msgs: {}, posts: {}, feed: [], _loadedKeys: {} } };
          const generalChan = { id: "general", type: "text", sid: "ch_gen" };
          const store = (pname) => stores[pname] || (stores[pname] = { msgs: {}, posts: {}, feed: [], _loadedKeys: {} });
          const rawChan = (key) => (key === "general" ? generalChan : null);
          const allChannels = () => [generalChan];
          const loadMembers = async () => {};
          const rerender = () => {};
          const toMsg = (m) => m;
          const toFeed = (t) => t;
          const toPost = (t) => t;
          const connectWS = () => { wsBump(); };
          const apiFetch = (method, url) => new Promise((resolve, reject) => {
            enqueueApi({ method, url, resolve, reject });
          });
          ${loadChannelSlice}
          return { state, loadChannel };
        })()`,
        {
          wsBump: () => { wsConnects++; },
          enqueueApi: (d) => apiQueue.push(d),
        },
        { filename: "app-loadchannel-race.js" }
      );
      return { ctx, apiQueue, get wsConnects() { return wsConnects; } };
    };

    const h1 = createLoadHarness();
    const p1 = h1.ctx.loadChannel("openAW", "general");
    assert.equal(h1.apiQueue.length, 1);
    h1.ctx.state.view = "home";
    h1.apiQueue[0].resolve({ messages: [] });
    await p1;
    assert.equal(h1.wsConnects, 0, "loadChannel must not open WS after navigating to home");

    const h2 = createLoadHarness();
    const p2 = h2.ctx.loadChannel("openAW", "general");
    assert.equal(h2.apiQueue.length, 1);
    h2.apiQueue[0].resolve({ messages: [] });
    await p2;
    assert.equal(h2.wsConnects, 1, "loadChannel must open WS when still on channel view");
  }

  // 5. onEvent thread.created must not call rerender() if state.view transitions to "home" or "post" while loadChannel is in flight
  {
    const deferred = [];
    let rerenderCount = 0;
    const ctx = vm.runInNewContext(
      `(() => {
        "use strict";
        const state = { view: "channel", project: "openAW", channel: "rfcs" };
        const store = () => ({ msgs: {}, posts: { rfcs: [] }, feed: [] });
        const sidMap = new Map();
        const toMsg = (m) => m;
        const rerender = () => { rerenderBump(); };
        const loadChannel = (proj, cid) => new Promise((resolve, reject) => {
          enqueueDeferred({ proj, cid, resolve, reject });
        });
        ${onEventSlice}
        return { state, onEvent };
      })()`,
      {
        rerenderBump: () => { rerenderCount++; },
        enqueueDeferred: (d) => deferred.push(d),
      },
      { filename: "app-onevent-race.js" }
    );
    ctx.onEvent("openAW", { id: "rfcs", type: "forum" }, { type: "thread.created" });
    assert.equal(deferred.length, 1);
    ctx.state.view = "home";
    deferred[0].resolve();
    await new Promise((r) => setImmediate(r));
    assert.equal(rerenderCount, 0, "onEvent must not call rerender() after transitioning to home");
  }
});

test("OAW-M5 Regression: loadWorkspaceTasks, loadWorkspaceDocs/DocPage, loadChannel sub-fetches & loadThread async race guards", async () => {
  const appJs = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");

  const idxTaskStart = appJs.indexOf("\nfunction ensureTaskStore(");
  const idxTaskEnd = appJs.indexOf("\nfunction filterWorkspaceTasks(");
  assert.ok(idxTaskStart > 0 && idxTaskEnd > idxTaskStart, "loadWorkspaceTasks slice bounds missing");
  const tasksSlice = appJs.slice(idxTaskStart, idxTaskEnd);

  const idxDocStart = appJs.indexOf("\nfunction ensureDocStore(");
  const idxDocEnd = appJs.indexOf("\nfunction docHeadingsOf(");
  assert.ok(idxDocStart > 0 && idxDocEnd > idxDocStart, "loadWorkspaceDocs slice bounds missing");
  const docsSlice = appJs.slice(idxDocStart, idxDocEnd);

  const idxLoadChan = appJs.indexOf("\nasync function loadChannel(");
  const idxLoadThr = appJs.indexOf("\nasync function loadThread(");
  const idxLoadMem = appJs.indexOf("\nasync function loadMembers(");
  assert.ok(idxLoadChan > 0 && idxLoadThr > idxLoadChan && idxLoadMem > idxLoadThr, "loadChannel/loadThread slice bounds missing");
  const loadChanAndThreadSlice = appJs.slice(idxLoadChan, idxLoadMem);

  // 1. loadWorkspaceTasks guards renderAll() on resolve and reject
  {
    const createTasksHarness = () => {
      const apiQueue = [];
      let renderAllCount = 0;
      let errToastCount = 0;
      const ctx = vm.runInNewContext(
        `(() => {
          "use strict";
          const API = { on: true };
          const state = { view: "channel", project: "openAW", channel: "__tasks__" };
          const stores = {};
          const slugMap = { openAW: "openaw", OtherProject: "otherproject" };
          const nameMap = { openaw: "openAW", otherproject: "OtherProject" };
          const slugOf = (n) => slugMap[n] || String(n || "").toLowerCase();
          const nameOf = (slug) => nameMap[slug] || null;
          const store = (p) => { p = p || state.project; return stores[p] || (stores[p] = {}); };
          const renderAll = () => { renderAllBump(); };
          const errToast = () => { errToastBump(); };
          const apiFetch = (method, url) => new Promise((resolve, reject) => {
            enqueueApi({ method, url, resolve, reject });
          });
          ${tasksSlice}
          return { state, stores, loadWorkspaceTasks };
        })()`,
        {
          renderAllBump: () => { renderAllCount++; },
          errToastBump: () => { errToastCount++; },
          enqueueApi: (d) => apiQueue.push(d),
        },
        { filename: "app-tasks-race.js" }
      );
      return {
        ctx,
        apiQueue,
        get renderAllCount() { return renderAllCount; },
        set renderAllCount(v) { renderAllCount = v; },
        get errToastCount() { return errToastCount; },
      };
    };

    // Staying on __tasks__ triggers renderAll on start and resolve
    {
      const h = createTasksHarness();
      const p = h.ctx.loadWorkspaceTasks("openaw");
      assert.equal(h.renderAllCount, 1);
      h.renderAllCount = 0;
      assert.equal(h.apiQueue.length, 1);
      h.apiQueue[0].resolve({ tasks: [{ id: "t1" }], milestones: [], can_edit: true });
      await p;
      assert.equal(h.renderAllCount, 1, "loadWorkspaceTasks must renderAll when staying on __tasks__");
    }

    // Navigating away (home, other channel, post, other project) prevents renderAll on both resolve and reject
    for (const mutate of [
      (s) => { s.view = "home"; },
      (s) => { s.view = "post"; },
      (s) => { s.channel = "general"; },
      (s) => { s.project = "OtherProject"; },
    ]) {
      for (const mode of ["resolve", "reject"]) {
        const h = createTasksHarness();
        const p = h.ctx.loadWorkspaceTasks("openaw");
        h.renderAllCount = 0;
        assert.equal(h.apiQueue.length, 1);
        mutate(h.ctx.state);
        if (mode === "resolve") h.apiQueue[0].resolve({ tasks: [{ id: "t1" }], milestones: [] });
        else h.apiQueue[0].reject(new Error("network error"));
        await p;
        assert.equal(h.renderAllCount, 0, `loadWorkspaceTasks must not call renderAll on ${mode} after navigation`);
      }
    }
  }

  // 2. loadWorkspaceDocs & loadWorkspaceDocPage guard renderAll() and follow-up /docs/<docSlug> requests
  {
    const createDocsHarness = () => {
      const apiQueue = [];
      let renderAllCount = 0;
      const ctx = vm.runInNewContext(
        `(() => {
          "use strict";
          const API = { on: true };
          const state = { view: "channel", project: "openAW", channel: "__docs__" };
          const stores = {};
          const slugMap = { openAW: "openaw", OtherProject: "otherproject" };
          const nameMap = { openaw: "openAW", otherproject: "OtherProject" };
          const slugOf = (n) => slugMap[n] || String(n || "").toLowerCase();
          const nameOf = (slug) => nameMap[slug] || null;
          const store = (p) => { p = p || state.project; return stores[p] || (stores[p] = {}); };
          const renderAll = () => { renderAllBump(); };
          const errToast = () => {};
          const apiFetch = (method, url) => new Promise((resolve, reject) => {
            enqueueApi({ method, url, resolve, reject });
          });
          ${docsSlice}
          return { state, stores, loadWorkspaceDocs, loadWorkspaceDocPage };
        })()`,
        {
          renderAllBump: () => { renderAllCount++; },
          enqueueApi: (d) => apiQueue.push(d),
        },
        { filename: "app-docs-race.js" }
      );
      return {
        ctx,
        apiQueue,
        get renderAllCount() { return renderAllCount; },
        set renderAllCount(v) { renderAllCount = v; },
      };
    };

    // Staying on __docs__ triggers follow-up loadWorkspaceDocPage and renderAll
    {
      const h = createDocsHarness();
      const p = h.ctx.loadWorkspaceDocs("openaw");
      assert.equal(h.renderAllCount, 1);
      h.renderAllCount = 0;
      assert.equal(h.apiQueue.length, 1);
      h.apiQueue[0].resolve({ docs: [{ slug: "readme", title: "README" }], can_edit: true });
      await new Promise((r) => setImmediate(r));
      assert.equal(h.apiQueue.length, 2, "loadWorkspaceDocs must fetch doc page when still on __docs__");
      assert.ok(h.apiQueue[1].url.endsWith("/docs/readme"));
      h.apiQueue[1].resolve({ doc: { slug: "readme", title: "README" }, revisions: [] });
      await p;
      assert.ok(h.renderAllCount >= 2, "renderAll called for docs list + doc page when staying on __docs__");
    }

    // Navigating away while GET /docs is in flight prevents renderAll AND suppresses follow-up /docs/<slug> request
    for (const mutate of [
      (s) => { s.view = "home"; },
      (s) => { s.view = "post"; },
      (s) => { s.channel = "general"; },
      (s) => { s.project = "OtherProject"; },
    ]) {
      for (const mode of ["resolve", "reject"]) {
        const h = createDocsHarness();
        const p = h.ctx.loadWorkspaceDocs("openaw");
        h.renderAllCount = 0;
        assert.equal(h.apiQueue.length, 1);
        mutate(h.ctx.state);
        if (mode === "resolve") h.apiQueue[0].resolve({ docs: [{ slug: "readme", title: "README" }] });
        else h.apiQueue[0].reject(new Error("docs fail"));
        await p;
        assert.equal(h.renderAllCount, 0, `loadWorkspaceDocs must not call renderAll on ${mode} after navigation`);
        assert.equal(h.apiQueue.length, 1, `loadWorkspaceDocs must not fire follow-up doc page request on ${mode} after navigation`);
      }
    }

    // Navigating away while loadWorkspaceDocPage itself is in flight suppresses renderAll on resolve and reject
    for (const mode of ["resolve", "reject"]) {
      const h = createDocsHarness();
      const p = h.ctx.loadWorkspaceDocPage("openaw", "readme");
      h.renderAllCount = 0;
      assert.equal(h.apiQueue.length, 1);
      h.ctx.state.view = "home";
      if (mode === "resolve") h.apiQueue[0].resolve({ doc: { slug: "readme" }, revisions: [] });
      else h.apiQueue[0].reject(new Error("doc page fail"));
      await p;
      assert.equal(h.renderAllCount, 0, `loadWorkspaceDocPage must not call renderAll on ${mode} after navigating to home`);
    }
  }

  // 3. loadChannel sub-fetches (welcome->roadmap, updates->loadMembers, dev->rfcs, text->embed) & loadThread WS guard
  {
    const createSubFetchHarness = (initChannel) => {
      const apiQueue = [];
      const memberQueue = [];
      let rerenderCount = 0;
      let wsCount = 0;
      const ctx = vm.runInNewContext(
        `(() => {
          "use strict";
          const state = { view: "channel", project: "openAW", channel: ${JSON.stringify(initChannel)}, postId: 42, threadSort: "hot" };
          const chans = {
            welcome: { id: "welcome", type: "info", sid: "ch_welc" },
            roadmap: { id: "roadmap", type: "forum", sid: "ch_road" },
            updates: { id: "updates", type: "forum", sid: "ch_upd" },
            dev: { id: "dev", type: "text", sid: "ch_dev" },
            rfcs: { id: "rfcs", type: "forum", sid: "ch_rfcs" },
            general: { id: "general", type: "text", sid: "ch_gen" },
          };
          const stores = { openAW: { msgs: {}, posts: { roadmap: [{ id: 42, sid: "thr_42" }] }, feed: [], _loadedKeys: {}, voted: {}, members: null } };
          const store = (p) => stores[p] || (stores[p] = { msgs: {}, posts: {}, feed: [], _loadedKeys: {}, voted: {}, members: null });
          const rawChan = (key) => chans[key] || null;
          const allChannels = () => Object.values(chans);
          const loadMembers = (pname) => new Promise((resolve, reject) => {
            enqueueMember({ pname, resolve, reject });
          });
          const rerender = () => { rerenderBump(); };
          const toMsg = (m) => m;
          const toFeed = (t) => t;
          const toPost = (t) => t;
          const connectWS = () => { wsBump(); };
          const apiFetch = (method, url) => new Promise((resolve, reject) => {
            enqueueApi({ method, url, resolve, reject });
          });
          ${loadChanAndThreadSlice}
          return { state, loadChannel, loadThread };
        })()`,
        {
          rerenderBump: () => { rerenderCount++; },
          wsBump: () => { wsCount++; },
          enqueueApi: (d) => apiQueue.push(d),
          enqueueMember: (d) => memberQueue.push(d),
        },
        { filename: "app-subfetch-race.js" }
      );
      return {
        ctx,
        apiQueue,
        memberQueue,
        get rerenderCount() { return rerenderCount; },
        get wsCount() { return wsCount; },
      };
    };

    // 3a. welcome -> roadmap sub-fetch
    for (const targetView of ["channel", "home", "post"]) {
      const h = createSubFetchHarness("welcome");
      const p = h.ctx.loadChannel("openAW", "welcome");
      // apiQueue[0] = roadmap threads, apiQueue[1] = welcome messages
      assert.equal(h.apiQueue.length, 2);
      h.apiQueue[1].resolve({ messages: [] });
      await p;
      h.ctx.state.view = targetView;
      h.apiQueue[0].resolve({ threads: [] });
      await new Promise((r) => setImmediate(r));
      assert.equal(h.rerenderCount, targetView === "channel" ? 1 : 0, `welcome->roadmap rerender check for view=${targetView}`);
    }

    // 3b. updates -> loadMembers sub-fetch
    for (const targetView of ["channel", "home", "post"]) {
      const h = createSubFetchHarness("updates");
      const p = h.ctx.loadChannel("openAW", "updates");
      assert.equal(h.memberQueue.length, 1);
      assert.equal(h.apiQueue.length, 1);
      h.apiQueue[0].resolve({ threads: [] });
      await p;
      h.ctx.state.view = targetView;
      h.memberQueue[0].resolve({ members: [] });
      await new Promise((r) => setImmediate(r));
      assert.equal(h.rerenderCount, targetView === "channel" ? 1 : 0, `updates->loadMembers rerender check for view=${targetView}`);
    }

    // 3c. dev -> rfcs sub-fetch
    for (const targetView of ["channel", "home", "post"]) {
      const h = createSubFetchHarness("dev");
      const p = h.ctx.loadChannel("openAW", "dev");
      // apiQueue[0] = rfcs threads, apiQueue[1] = dev messages
      assert.equal(h.apiQueue.length, 2);
      h.apiQueue[1].resolve({ messages: [] });
      await p;
      h.ctx.state.view = targetView;
      h.apiQueue[0].resolve({ threads: [] });
      await new Promise((r) => setImmediate(r));
      assert.equal(h.rerenderCount, targetView === "channel" ? 1 : 0, `dev->rfcs rerender check for view=${targetView}`);
    }

    // 3d. general (text) -> embed channel_key="updates" sub-fetch
    for (const targetView of ["channel", "home", "post"]) {
      const h = createSubFetchHarness("general");
      const p = h.ctx.loadChannel("openAW", "general");
      assert.equal(h.apiQueue.length, 1);
      h.apiQueue[0].resolve({ messages: [{ id: "m1", embed: { type: "update", channel_key: "updates" } }] });
      await p;
      // Embedded loadChannel("openAW", "updates") queued updates threads
      const updReq = h.apiQueue.find((q) => q.url.includes("ch_upd"));
      assert.ok(updReq, "embed channel sub-fetch should be issued");
      h.ctx.state.view = targetView;
      updReq.resolve({ threads: [] });
      await new Promise((r) => setImmediate(r));
      assert.equal(h.rerenderCount, targetView === "channel" ? 1 : 0, `text->embed rerender check for view=${targetView}`);
    }

    // 3e. loadThread must not call connectWS if navigated to home or channel mid-flight
    for (const targetView of ["post", "home", "channel"]) {
      const h = createSubFetchHarness("roadmap");
      h.ctx.state.view = "post";
      const p = h.ctx.loadThread("openAW", "roadmap", 42);
      assert.equal(h.apiQueue.length, 1);
      h.ctx.state.view = targetView;
      h.apiQueue[0].resolve({ thread: { id: "thr_42" }, messages: [] });
      await p;
      assert.equal(h.wsCount, targetView === "post" ? 1 : 0, `loadThread WS check for view=${targetView}`);
    }
  }
});

test("GAP-08 Regression: sort-threads, devtab & loadChannel guard against stale async renderMain and state overwrite", async () => {
  const appJs = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");

  const idxDevStart = appJs.indexOf('    case "devtab":{');
  const idxDevEnd = appJs.indexOf('    case "tag":{', idxDevStart);
  assert.ok(idxDevStart > 0 && idxDevEnd > idxDevStart, "devtab case bounds missing");
  const devTabCaseSlice = appJs.slice(idxDevStart, idxDevEnd);

  const idxSortStart = appJs.indexOf('    case "sort-threads": {');
  const idxSortEnd = appJs.indexOf('    case "open-thread": {', idxSortStart);
  assert.ok(idxSortStart > 0 && idxSortEnd > idxSortStart, "sort-threads case bounds missing");
  const sortThreadsCaseSlice = appJs.slice(idxSortStart, idxSortEnd);

  const idxLoadChan = appJs.indexOf("\nasync function loadChannel(");
  const idxLoadThr = appJs.indexOf("\nasync function loadThread(");
  assert.ok(idxLoadChan > 0 && idxLoadThr > idxLoadChan, "loadChannel slice bounds missing");
  const loadChanSlice = appJs.slice(idxLoadChan, idxLoadThr);

  // 1. case "sort-threads" does not call renderMain() after switching project/channel/view or superseding sort
  for (const mutate of [
    (s) => { s.project = "RaceBeta"; },
    (s) => { s.channel = "general"; },
    (s) => { s.view = "home"; },
    (s) => { s._sortSeq += 1; },
  ]) {
    const loadQueue = [];
    let renderMainCount = 0;
    let errToastCount = 0;
    const ctx = vm.runInNewContext(
      `(() => {
        "use strict";
        const state = { view: "channel", project: "RaceAlpha", channel: "rfcs", devTab: "chat", threadSort: "hot", sort: "recent" };
        const stop = () => {};
        const renderMain = () => { bumpRender(); };
        const errToast = () => { bumpErr(); };
        const loadChannel = (p, k) => new Promise((resolve, reject) => { enqueue({ p, k, resolve, reject }); });
        function runCase(act, el) {
          const pname = state.project;
          switch (act) {
            ${sortThreadsCaseSlice}
          }
        }
        return { state, runCase };
      })()`,
      {
        bumpRender: () => { renderMainCount++; },
        bumpErr: () => { errToastCount++; },
        enqueue: (d) => loadQueue.push(d),
      },
      { filename: "app-sort-threads-race.js" }
    );
    ctx.runCase("sort-threads", { getAttribute: (a) => (a === "data-sort" ? "top" : null) });
    assert.equal(loadQueue.length, 1);
    mutate(ctx.state);
    loadQueue[0].resolve();
    await new Promise((r) => setImmediate(r));
    assert.equal(renderMainCount, 0, "Stale sort-threads resolution must NOT call renderMain()");
    assert.equal(errToastCount, 0);
  }

  // 2. case "devtab" does not call renderMain() from slow loadChannel after navigating away or switching back to chat
  for (const mutate of [
    (s) => { s.view = "home"; },
    (s) => { s.project = "OtherSpace"; },
    (s) => { s.channel = "general"; },
    (s) => { s.devTab = "chat"; },
  ]) {
    const loadQueue = [];
    let renderMainCount = 0;
    const ctx = vm.runInNewContext(
      `(() => {
        "use strict";
        const API = { on: true };
        const state = { view: "channel", project: "openAW", channel: "dev", devTab: "chat" };
        const renderMain = () => { bumpRender(); };
        const loadChannel = (p, k) => new Promise((resolve, reject) => { enqueue({ p, k, resolve, reject }); });
        function runCase(act, el) {
          switch (act) {
            ${devTabCaseSlice}
          }
        }
        return { state, runCase };
      })()`,
      {
        bumpRender: () => { renderMainCount++; },
        enqueue: (d) => loadQueue.push(d),
      },
      { filename: "app-devtab-race.js" }
    );
    ctx.runCase("devtab", { getAttribute: (a) => (a === "data-t" ? "rfcs" : null) });
    assert.equal(renderMainCount, 1); // synchronous initial tab render
    renderMainCount = 0;
    assert.equal(loadQueue.length, 1);
    mutate(ctx.state);
    loadQueue[0].resolve();
    await new Promise((r) => setImmediate(r));
    assert.equal(renderMainCount, 0, "Stale devtab resolution must NOT call renderMain()");
  }

  // 3. loadChannel ignores stale out-of-order response for the same (project, key)
  {
    const apiQueue = [];
    const ctx = vm.runInNewContext(
      `(() => {
        "use strict";
        const state = { view: "channel", project: "openAW", channel: "rfcs", threadSort: "hot" };
        const chans = { rfcs: { id: "rfcs", type: "forum", sid: "ch_rfcs" } };
        const stores = { openAW: { msgs: {}, posts: {}, feed: [], _loadedKeys: {}, members: [] } };
        const store = (p) => stores[p];
        const rawChan = (k) => chans[k];
        const allChannels = () => Object.values(chans);
        const toPost = (t) => t;
        const connectWS = () => {};
        const apiFetch = (m, u) => new Promise((resolve, reject) => { enqueue({ m, u, resolve, reject }); });
        ${loadChanSlice}
        return { state, stores, loadChannel };
      })()`,
      { enqueue: (d) => apiQueue.push(d) },
      { filename: "app-loadchannel-seq.js" }
    );
    const pSlow = ctx.loadChannel("openAW", "rfcs");
    ctx.state.threadSort = "top";
    const pFast = ctx.loadChannel("openAW", "rfcs");
    assert.equal(apiQueue.length, 2);
    apiQueue[1].resolve({ threads: [{ id: "fresh_top" }] });
    await pFast;
    apiQueue[0].resolve({ threads: [{ id: "stale_hot" }] });
    await pSlow;
    assert.deepEqual(ctx.stores.openAW.posts.rfcs, [{ id: "fresh_top" }]);
  }
});
