// node --test cloudflare/openaw-app/test/week1-homes-ux.test.mjs
// Verifies Week-1 Audit Items #12, #13-UI, #14, and #18:
//   #12    - Live channel chat updates in Workbench Space panel (WebSocket + visibility-aware 4s poll + focus/scroll preservation + cleanup)
//   #13-UI - Home-first Create wizard (h/ first & default) + family-friendly Home labels/tags & dev-tab suppression
//   #14    - Persistent Home (/h/<slug>) & Space (/#p=<slug>) URLs in address bar across opens, switches, and refreshes
//   #18    - Sidebar footer "Setup & HomeOS Preview" points to plain-language HomeOS overview (https://aitherium.com/homeos)

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(APP_ROOT, "public");

const appJs = fs.readFileSync(path.join(PUBLIC_DIR, "app.js"), "utf8");
const workbenchJs = fs.readFileSync(path.join(PUBLIC_DIR, "workbench.js"), "utf8");

function makeWorkbenchVmHarness(fetchRoutes) {
  const docListeners = new Map();
  const winListeners = new Map();
  const intervals = new Map();
  const timeouts = new Map();
  let nextTimerId = 1;
  const sockets = [];
  const fetchCalls = [];
  const storageMap = new Map();

  function makeEl(tag, id = "") {
    const elListeners = new Map();
    const classes = new Set();
    const attrs = new Map();
    let _innerHTML = "";
    const el = {
      tagName: String(tag || "DIV").toUpperCase(),
      id,
      hidden: false,
      isConnected: true,
      dataset: {},
      style: {
        setProperty() {},
        removeProperty() {},
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          }
          if (force) classes.add(c); else classes.delete(c);
          return Boolean(force);
        },
        contains(c) { return classes.has(c); },
      },
      children: [],
      parentElement: null,
      scrollTop: 0,
      scrollHeight: 500,
      clientHeight: 200,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      appendChild(child) {
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      remove() { el.isConnected = false; },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, new Set());
        elListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        if (elListeners.has(type)) elListeners.get(type).delete(fn);
      },
      _listenerCount(type) {
        return elListeners.has(type) ? elListeners.get(type).size : 0;
      },
      get innerHTML() { return _innerHTML; },
      set innerHTML(val) {
        _innerHTML = String(val);
        // Track sub-elements for Space live updates (items host, scroll viewport, composer textarea)
        if (_innerHTML.includes('data-sp-items="1"')) {
          el._scrollEl = { scrollTop: 0, scrollHeight: 500, clientHeight: 200 };
          el._itemsHost = { innerHTML: _innerHTML };
          el._composerTa = { name: "sp_body", value: "", focused: false, focus() { this.focused = true; } };
        }
      },
      querySelector(sel) {
        if (sel === "#oawWbTabs") return el._tabsEl;
        if (sel === "#oawWbBody") return el._bodyEl;
        if (sel === "#oawWbResize") return null;
        if (sel === '[data-sp-items="1"]') return el._itemsHost || null;
        if (sel === ".wb-pane-scroll") return el._scrollEl || null;
        if (sel === 'textarea[name="sp_body"]') return el._composerTa || null;
        if (sel === ".wb-tab-list") return null;
        return null;
      },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { width: 320, height: 600, left: 0, top: 0, right: 320, bottom: 600 }; },
    };
    return el;
  }

  const wbEl = makeEl("aside", "oawWorkbench");
  wbEl._tabsEl = makeEl("header", "oawWbTabs");
  wbEl._bodyEl = makeEl("div", "oawWbBody");
  const appEl = makeEl("div", "app");
  appEl.appendChild(wbEl);
  const bodyEl = makeEl("body");
  const docEl = makeEl("html");

  const documentMock = {
    visibilityState: "visible",
    body: bodyEl,
    documentElement: docEl,
    activeElement: null,
    createElement(tag) { return makeEl(tag); },
    getElementById(id) {
      if (id === "oawWorkbench") return wbEl;
      if (id === "main") return makeEl("main", "main");
      return null;
    },
    querySelector(sel) {
      if (sel === ".app") return appEl;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (docListeners.has(type)) docListeners.get(type).delete(fn);
    },
  };

  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.closed = false;
      this.sent = [];
      sockets.push(this);
      queueMicrotask(() => {
        if (!this.closed && typeof this.onopen === "function") this.onopen({});
      });
    }
    send(data) { this.sent.push(data); }
    close() {
      this.closed = true;
      this.readyState = 3;
      if (typeof this.onclose === "function") this.onclose({ code: 1000 });
    }
    emitMessage(payload) {
      if (!this.closed && typeof this.onmessage === "function") {
        this.onmessage({ data: typeof payload === "string" ? payload : JSON.stringify(payload) });
      }
    }
  }

  const windowMock = {
    innerWidth: 1440,
    innerHeight: 900,
    location: { protocol: "https:", host: "www.openaw.org", origin: "https://www.openaw.org", pathname: "/", hash: "" },
    WebSocket: MockWebSocket,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (winListeners.has(type)) winListeners.get(type).delete(fn);
    },
    dispatchEvent(ev) {
      const set = winListeners.get(ev && ev.type);
      if (set) set.forEach((fn) => fn(ev));
    },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
  };

  const sandbox = {
    window: windowMock,
    document: documentMock,
    localStorage: {
      getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
      setItem(k, v) { storageMap.set(k, String(v)); },
      removeItem(k) { storageMap.delete(k); },
    },
    navigator: { clipboard: { writeText: async () => {} } },
    getComputedStyle() { return { getPropertyValue: () => "224" }; },
    CustomEvent: windowMock.CustomEvent,
    fetch: async (url) => {
      const u = String(url);
      fetchCalls.push(u);
      const handler = typeof fetchRoutes === "function" ? fetchRoutes(u) : null;
      if (handler) {
        return {
          ok: true,
          status: 200,
          async json() { return handler; },
        };
      }
      return { ok: true, status: 200, async json() { return {}; } };
    },
    setInterval(fn, ms) {
      const id = nextTimerId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); },
    Math,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    JSON,
    Set,
    Map,
    Promise,
    Error,
    RegExp,
    encodeURIComponent,
    decodeURIComponent,
    parseInt,
    isNaN,
  };

  vm.runInNewContext(workbenchJs, sandbox, { filename: "workbench.js" });

  return {
    wb: windowMock.OpenAWWorkbench,
    wbBody: wbEl._bodyEl,
    documentMock,
    windowMock,
    sockets,
    intervals,
    timeouts,
    fetchCalls,
    docListeners,
    async flush() {
      for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
    },
  };
}

test("0. Syntax & Strict CSP integrity on public/app.js and public/workbench.js + #22250 Workforce rail preserved", () => {
  // Valid JS parse check (syntax errors fail immediately)
  assert.doesNotThrow(() => new vm.Script(appJs, { filename: "app.js" }));
  assert.doesNotThrow(() => new vm.Script(workbenchJs, { filename: "workbench.js" }));

  // Zero inline HTML event handler attributes in workbench.js
  assert.doesNotMatch(workbenchJs, /(?:^|[\s<])on(?:click|change|submit|input|error|load)\s*=\s*['"]/i, "workbench.js must have zero inline HTML handlers");
  assert.doesNotMatch(workbenchJs, /\beval\s*\(|\bnew\s+Function\b/, "workbench.js must never call eval or new Function");

  // Preserve #22250 collapsed Workforce rail in app.js
  assert.match(appJs, /id="snavWorkforceSec"/);
  assert.match(appJs, /openaw\.wf\.expanded/);
  assert.match(appJs, /<details class="snav-wf-sec" id="snavWorkforceSec"/);
});

test("1. #12 Live channel chat updates in Workbench Space panel (WebSocket + visibility-aware 4s poll + focus/scroll preservation + cleanup)", async () => {
  let msgList = [
    { id: "msg_1", author_login: "alice", body: "Initial hello" },
  ];
  const h = makeWorkbenchVmHarness((url) => {
    if (url.includes("/api/projects/openaw/channels")) {
      return {
        project: { slug: "openaw", name: "openAW", group_kind: "community", joined: true, role: "member" },
        channels: [
          { id: "ch_upd", key: "updates", name: "updates", type: "forum", tags: ["Update", "Release"] },
          { id: "ch_gen", key: "general", name: "general", type: "text", tags: [] },
        ],
      };
    }
    if (url.includes("/api/projects/openaw/apps")) return { apps: [] };
    if (url.includes("/api/channels/ch_gen/messages")) return { messages: msgList.slice() };
    return {};
  });

  h.wb.sync({
    signedIn: true,
    spaceSlug: "openaw",
    spaceName: "openAW",
    projects: [{ n: "openAW", slug: "openaw", group_kind: "community" }],
  });
  h.wb.openTab({ kind: "space", title: "openAW · Space", slug: "openaw", channel: "general" });
  await h.flush();

  // Initial render loaded message, connected WS to /ws/channels/ch_gen, and scheduled 4000ms poll interval
  assert.match(h.wbBody.innerHTML, /Initial hello/);
  assert.equal(h.sockets.length, 1, "must open 1 live channel WebSocket");
  assert.equal(h.sockets[0].url, "wss://www.openaw.org/ws/channels/ch_gen");
  const pollEntry = [...h.intervals.values()].find((x) => x.ms === 4000);
  assert.ok(pollEntry, "must start a 4000ms live polling interval for open text channel");

  // Simulate user typing in composer and scrolling up to read older messages
  const composerRef = h.wbBody._composerTa;
  assert.ok(composerRef, "composer textarea must exist");
  composerRef.focused = true;
  composerRef.value = "Draft reply in progress";
  h.wbBody._scrollEl.scrollTop = 20; // scrolled far above bottom (scrollHeight=500, clientHeight=200)

  // Live WebSocket message arrives -> updates [data-sp-items="1"] WITHOUT replacing composer or yanking scroll
  h.sockets[0].emitMessage({
    type: "message.created",
    message: { id: "msg_2", author_login: "bob", body: "Real-time WS message" },
  });
  assert.match(h.wbBody._itemsHost.innerHTML, /Real-time WS message/);
  assert.equal(h.wbBody._composerTa, composerRef, "live WS update must not replace composer element");
  assert.equal(composerRef.value, "Draft reply in progress", "live WS update must preserve unsent draft");
  assert.equal(composerRef.focused, true, "live WS update must preserve input focus");
  assert.equal(h.wbBody._scrollEl.scrollTop, 20, "live WS update must not yank scroll when user scrolled up");

  // Visibility-aware polling: hidden tab skips fetch
  const fetchesBeforeHidden = h.fetchCalls.filter((u) => u.includes("/messages")).length;
  h.documentMock.visibilityState = "hidden";
  pollEntry.fn();
  await h.flush();
  assert.equal(
    h.fetchCalls.filter((u) => u.includes("/messages")).length,
    fetchesBeforeHidden,
    "polling must NOT fetch while document.visibilityState is hidden"
  );

  // Visible tab polls and appends new message seamlessly without clobbering composer
  h.documentMock.visibilityState = "visible";
  msgList = [
    { id: "msg_1", author_login: "alice", body: "Initial hello" },
    { id: "msg_2", author_login: "bob", body: "Real-time WS message" },
    { id: "msg_3", author_login: "carol", body: "Live polled update" },
  ];
  pollEntry.fn();
  await h.flush();
  assert.match(h.wbBody._itemsHost.innerHTML, /Live polled update/);
  assert.equal(h.wbBody._composerTa, composerRef, "poll update must not clobber composer");
  assert.equal(h.wbBody._scrollEl.scrollTop, 20, "poll update must preserve user scroll when scrolled up");

  // Switching away / closing tab cleans up WebSocket, all intervals, and visibilitychange listener
  h.wb.openTab({ kind: "newtab", title: "New Tab" });
  await h.flush();
  assert.equal(h.sockets[0].closed, true, "switching tabs must close active channel WebSocket");
  assert.equal(h.intervals.size, 0, "switching tabs must clear all polling/ping intervals");
  assert.equal((h.docListeners.get("visibilitychange") || new Set()).size, 0, "switching tabs must remove visibilitychange listener");

  // Re-open Space tab then hide Workbench -> MUST also clean up WebSocket and timers!
  h.wb.openTab({ kind: "space", title: "openAW · Space", slug: "openaw", channel: "general" });
  await h.flush();
  assert.equal(h.sockets.length, 2);
  assert.ok(h.intervals.size > 0);
  h.wb.setOpen(false);
  await h.flush();
  assert.equal(h.sockets[1].closed, true, "hiding Workbench must close active channel WebSocket");
  assert.equal(h.intervals.size, 0, "hiding Workbench must clear all polling/ping intervals");
});

test("2. #13-UI Home-first Create wizard ordering/default & family-friendly Home labels/dev-tab suppression", async () => {
  // Create wizard step 1 header leads with Home and Home (h/) is FIRST card
  assert.match(appJs, /Create a Home, Space, or Workspace/);
  const cardsStart = appJs.indexOf('<div class="oaw-wiz-cards">');
  assert.ok(cardsStart > 0, "wizard cards container must exist");
  const cardsSlice = appJs.slice(cardsStart, cardsStart + 2600);
  const idxHome = cardsSlice.indexOf('data-kind="home"');
  const idxSpace = cardsSlice.indexOf('data-kind="space"');
  const idxWorld = cardsSlice.indexOf('data-kind="world"');
  const idxProject = cardsSlice.indexOf('data-kind="project"');
  assert.ok(idxHome > 0 && idxSpace > 0 && idxWorld > 0 && idxProject > 0, "all 4 create cards must exist");
  assert.ok(idxHome < idxSpace && idxHome < idxWorld && idxHome < idxProject, "Home (h/) card MUST be in FIRST position");

  // Default selection when opening "New" is Home / family
  assert.match(appJs, /type:\s*"newproject",\s*step:\s*1,\s*entity_kind:\s*"home",\s*preset:\s*"family",\s*visibility:\s*"private",\s*group_kind:\s*"family"/);

  // Runtime verification in Workbench Space panel for a Family Home with legacy dev channels/tags
  const h = makeWorkbenchVmHarness((url) => {
    if (url.includes("/api/projects/parkhurst-home/channels")) {
      return {
        project: { slug: "parkhurst-home", name: "Parkhurst Home", group_kind: "family", joined: true, role: "owner" },
        channels: [
          { id: "ch_upd", key: "updates", name: "updates", type: "forum", tags: ["Release", "RFC", "Milestone"] },
          { id: "ch_gen", key: "general", name: "general", type: "text", tags: [] },
          { id: "ch_dev", key: "dev", name: "dev", type: "text", tags: [] },
          { id: "ch_rfc", key: "rfcs", name: "rfcs", type: "forum", tags: ["RFC"] },
          { id: "ch_rm", key: "roadmap", name: "roadmap", type: "forum", tags: ["Roadmap"] },
          { id: "ch_gh", key: "github", name: "github-feed", type: "feed", tags: [] },
          { id: "ch_ct", key: "contribute", name: "contribute", type: "text", tags: [] },
        ],
      };
    }
    if (url.includes("/api/projects/parkhurst-home/apps")) return { apps: [] };
    if (url.includes("/api/channels/ch_upd/threads")) {
      return {
        threads: [
          { id: "thr_1", title: "Sunday dinner plan", body: "Tacos at 6pm", author_login: "mom", tags: ["Release", "RFC"] },
        ],
      };
    }
    return {};
  });

  h.wb.sync({
    signedIn: true,
    spaceSlug: "parkhurst-home",
    spaceName: "Parkhurst Home",
    entityPrefix: "h",
    projects: [{ n: "Parkhurst Home", slug: "parkhurst-home", group_kind: "family", visibility: "private" }],
  });
  // Even if opened with stale dev channel fallback, Home redirects to updates and suppresses dev tabs
  h.wb.openTab({ kind: "space", title: "Parkhurst Home · Home", slug: "parkhurst-home", channel: "dev", isHome: true });
  await h.flush();

  const html = h.wbBody.innerHTML;
  assert.match(html, /h\/parkhurst-home/, "Family Home must display h/<slug>");
  assert.match(html, /HomeOS/, "Family Home must show HomeOS button");
  assert.match(html, /Pages/, "Family Home must label Docs as Pages");
  assert.doesNotMatch(html, /Code &amp; Mesh/, "Family Home must suppress Code & Mesh");
  assert.doesNotMatch(html, /data-k="dev"/, "Family Home must suppress #dev channel");
  assert.doesNotMatch(html, /data-k="rfcs"/, "Family Home must suppress rfcs channel");
  assert.doesNotMatch(html, /data-k="roadmap"/, "Family Home must suppress roadmap channel");
  assert.doesNotMatch(html, /data-k="github"/, "Family Home must suppress github channel");
  assert.doesNotMatch(html, /data-k="contribute"/, "Family Home must suppress contribute channel");
  assert.doesNotMatch(html, /\bRelease\b/, "Family Home must NEVER display 'Release' tag");
  assert.doesNotMatch(html, /\bRFC\b/, "Family Home must NEVER display 'RFC' tag");
  assert.match(html, /Note/, "Family Home must show family-friendly 'Note' tag");
  assert.match(html, /Plan/, "Family Home must show family-friendly 'Plan' tag");
  assert.match(html, /Update/, "Family Home must show family-friendly 'Update' tag");

  // Clean up timers
  h.wb.setOpen(false);

  // Also verify app.js organizeChannels suppresses dev channels & dev tags in Family Homes
  const orgStart = appJs.indexOf("const CHANNEL_ORDER =");
  const orgEnd = appJs.indexOf("const TEMPLATE =");
  const epStart = appJs.indexOf("function entityPrefixOf(p)");
  const epEnd = appJs.indexOf("function entityTagOf(p)");
  const orgSandbox = {
    WORLD_ORG_SLUGS: new Set(["aitherium", "openaw"]),
    PROJECTS: [
      { n: "Parkhurst Home", slug: "parkhurst-home", group_kind: "family", visibility: "private" },
      { n: "openAW", slug: "openaw", group_kind: "community", visibility: "public" },
    ],
    Set,
    Map,
    Array,
    Object,
    String,
  };
  vm.runInNewContext(
    appJs.slice(epStart, epEnd) + "\n" + appJs.slice(orgStart, orgEnd) + "\nglobalThis.__org = { organizeChannels, homeFriendlyTag };",
    orgSandbox,
    { filename: "organize-channels-extract.js" }
  );
  const sampleRaw = [
    { id: "updates", name: "updates", type: "forum", tags: ["Update", "Release", "Milestone"] },
    { id: "general", name: "general", type: "text", tags: [] },
    { id: "dev", name: "dev", type: "text", tags: [] },
    { id: "rfcs", name: "rfcs", type: "forum", tags: ["RFC"] },
    { id: "roadmap", name: "roadmap", type: "forum", tags: ["Roadmap"] },
    { id: "github", name: "github-feed", type: "feed", tags: [] },
    { id: "contribute", name: "contribute", type: "text", tags: [] },
  ];
  const homeOrg = orgSandbox.__org.organizeChannels(sampleRaw, "Parkhurst Home");
  const homeVisIds = homeOrg.visible.map((c) => c.id);
  for (const blocked of ["dev", "rfcs", "roadmap", "github", "contribute"]) {
    assert.ok(!homeVisIds.includes(blocked), `app.js organizeChannels must suppress '${blocked}' in a Family Home`);
  }
  const homeUpd = homeOrg.visible.find((c) => c.id === "updates");
  assert.ok(homeUpd, "Family Home must keep updates channel");
  assert.ok(!homeUpd.tags.includes("Release") && !homeUpd.tags.includes("RFC"), "Family Home updates must not have Release/RFC tags");
  assert.ok(homeUpd.tags.includes("Note") && homeUpd.tags.includes("Plan") && homeUpd.tags.includes("Update"));
  const pubOrg = orgSandbox.__org.organizeChannels(sampleRaw, "openAW");
  assert.ok(pubOrg.visible.some((c) => c.id === "dev"), "Non-family Space must keep #dev");
});

test("3. #14 Persistent Home (/h/<slug>) & Space (/#p=<slug>) URLs in address bar across open, channel switch, and close", () => {
  // Verify app.js wires activeWorkbenchSpaceTarget, openaw:wb-change -> syncShareableUrl, popstate, and avoids blind "/" wipe
  assert.match(appJs, /function activeWorkbenchSpaceTarget\(\)/);
  assert.match(appJs, /window\.addEventListener\("openaw:wb-change",\s*\(\)\s*=>\s*\{[\s\S]*?syncShareableUrl\(\);/);
  assert.match(appJs, /window\.addEventListener\("popstate",\s*\(\)\s*=>\s*deepLink\(false\)\)/);
  assert.doesNotMatch(appJs, /if \(a === "gohome"\)[^\n]*history\.replaceState\(null,\s*"",\s*"\/"\)/);

  // Extract and execute the real URL-sync functions from app.js in an isolated VM context
  const fnStart = appJs.indexOf("function isHomeProject(p)");
  const fnEnd = appJs.indexOf("function organizeChannels(");
  const syncStart = appJs.indexOf("function activeWorkbenchSpaceTarget()");
  const syncEnd = appJs.indexOf("function header(c, extra)");
  const epStart = appJs.indexOf("function entityPrefixOf(p)");
  const epEnd = appJs.indexOf("function entityTagOf(p)");
  assert.ok(fnStart > 0 && fnEnd > fnStart && syncStart > 0 && syncEnd > syncStart && epStart > 0 && epEnd > epStart);

  const snippet = [
    'const WORLD_ORG_SLUGS = new Set(["aitherium", "openaw"]);',
    'const HOME_BLOCKED_CHANNELS = new Set(["dev", "rfcs", "roadmap", "github", "contribute", "__dev__", "__mesh__", "__gtm__", "__swarms__"]);',
    'const HOME_DEFAULT_TAGS = ["Note", "Plan", "Update"];',
    'const HOME_DEV_TAG_MAP = { release: "Update", milestone: "Plan", progress: "Note", weekly: "Update", rfc: "Plan", architecture: "Plan", design: "Plan", roadmap: "Plan" };',
    appJs.slice(epStart, epEnd),
    appJs.slice(fnStart, fnEnd),
    appJs.slice(syncStart, syncEnd),
    "globalThis.__testApi = { syncShareableUrl, currentShareUrl, activeWorkbenchSpaceTarget };",
  ].join("\n");

  const replaced = [];
  let wbOpen = true;
  let wbTab = { kind: "space", slug: "parkhurst-home", channel: "updates", isHome: true };
  const loc = { origin: "https://www.openaw.org", pathname: "/", hash: "" };
  const sandbox = {
    location: loc,
    history: {
      replaceState(_s, _t, url) {
        replaced.push(url);
        const hashIdx = url.indexOf("#");
        loc.pathname = hashIdx >= 0 ? (url.slice(0, hashIdx) || "/") : url;
        loc.hash = hashIdx >= 0 ? url.slice(hashIdx) : "";
      },
    },
    window: {
      OpenAWWorkbench: {
        isOpen: () => wbOpen,
        getActiveTab: () => wbTab,
      },
    },
    PROJECTS: [
      { n: "Parkhurst Home", slug: "parkhurst-home", group_kind: "family", visibility: "private" },
      { n: "Aitherium", slug: "aitherium", group_kind: "community", visibility: "public" },
    ],
    state: { view: "home", project: "Parkhurst Home", channel: "updates", modal: null, _navigatingWb: false },
    HOME: { runningAppSlug: null },
    slugOf: (n) => String(n || "").toLowerCase().replace(/\s+/g, "-"),
    currentThread: () => null,
    postShareUrl: () => "https://www.openaw.org/p/openaw/t/1",
    Set,
    encodeURIComponent,
  };
  vm.runInNewContext(snippet, sandbox, { filename: "sync-url-extract.js" });
  const api = sandbox.__testApi;

  // 1. Opening a Family Home in Workbench Space pane keeps /h/<slug> (never strips back to "/")
  api.syncShareableUrl();
  assert.equal(loc.pathname + loc.hash, "/h/parkhurst-home");

  // 2. Switching to #general chat in Family Home preserves /h/<slug>#c=general
  wbTab = { kind: "space", slug: "parkhurst-home", channel: "general", isHome: true };
  api.syncShareableUrl();
  assert.equal(loc.pathname + loc.hash, "/h/parkhurst-home#c=general");

  // 3. Opening a Space in Workbench preserves /#p=<slug>
  wbTab = { kind: "space", slug: "aitherium", channel: "updates", isHome: false };
  api.syncShareableUrl();
  assert.equal(loc.pathname + loc.hash, "/#p=aitherium");

  // 4. Switching to #general in a Space preserves /#p=<slug>&c=general
  wbTab = { kind: "space", slug: "aitherium", channel: "general", isHome: false };
  api.syncShareableUrl();
  assert.equal(loc.pathname + loc.hash, "/#p=aitherium&c=general");

  // 5. Closing Space tab (switching to newtab) or hiding Workbench resets to "/"
  wbTab = { kind: "newtab", title: "New Tab" };
  api.syncShareableUrl();
  assert.equal(loc.pathname + loc.hash, "/");

  wbTab = { kind: "space", slug: "parkhurst-home", channel: "updates", isHome: true };
  api.syncShareableUrl();
  assert.equal(loc.pathname + loc.hash, "/h/parkhurst-home");
  wbOpen = false;
  api.syncShareableUrl();
  assert.equal(loc.pathname + loc.hash, "/", "closing Workbench with no active Space/Home resets cleanly to '/'");
});

test("4. #18 Sidebar footer 'Setup & HomeOS Preview' links to plain HomeOS overview (https://aitherium.com/homeos), not /start", () => {
  const m = /<a class="snav-dl-row"([^>]+)>[\s\S]{0,120}Setup &amp; HomeOS Preview/.exec(appJs);
  assert.ok(m, "sidebar footer link 'Setup & HomeOS Preview' must exist in app.js");
  const attrs = m[1];
  assert.match(attrs, /href="https:\/\/aitherium\.com\/homeos"/, "must link to https://aitherium.com/homeos");
  assert.doesNotMatch(attrs, /href="\/start"/, "must NOT point to dev /start page");
  assert.match(attrs, /target="_blank"/, "must open in a new tab");
  assert.match(attrs, /rel="noopener/, "must include rel=noopener");
});
