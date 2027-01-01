// node --test test/wave2b-home-ux.test.mjs
// Wave 2B Frontend UX & Home Polish contract + runtime tests:
// - Home "This Week" front page (tasks with 1-click tick, shared pages, recent chat, prominent Invite family)
// - Clean 2-step Home creation (skip CRM/ITSM/FAIRIES step for Homes)
// - Invite confirmation modal ("Join this Home?") with GET /api/invites/:token preview (no silent auto-join)
// - Leave Home button in Home Settings + Workbench Space bar
// - Chat message timestamps (<time class="wb-msg-time">) + live Home chat/pages/tasks refresh
// - Narrow-window three-dot menu stacking above composer, Notifications z-index above left drawer, full plugin names in narrow pane
// - Save Ask/Research Answer to Home (Page or Task with cited sources) + Research source persistence (sources + citations)
// - Signed-out quota sync from X-OpenAW-Quota-* headers
// - Hide Mail Compose when recorded_outbound, hide broken homeos-personal-suite
// - Sign-Out privacy cache wipe (clears threads, workbench tabs, favs, drafts)
// - Strict CSP compliance (zero inline handlers) & exact 8-char sha256 ?v= hashes in public/index.html

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const PUB = path.join(APP_ROOT, "public");

function readPub(rel) {
  return fs.readFileSync(path.join(PUB, rel), "utf8");
}

function sha8(rel) {
  return crypto.createHash("sha256").update(fs.readFileSync(path.join(PUB, rel))).digest("hex").slice(0, 8);
}

test("1. Strict CSP, syntax validity, copy hygiene, and exact index.html ?v= sha256 hashes", () => {
  const jsFiles = ["app.js", "workbench.js", "workspace-3pane.js", "social-ui.js", "workspace-hub.js", "workspace-mail.js"];
  for (const f of jsFiles) {
    const src = readPub(f);
    assert.doesNotThrow(() => new vm.Script(src, { filename: f }), `${f} must parse cleanly`);
    assert.doesNotMatch(src, /<\w[^>]*\bon(?:click|change|input|submit|mouseover|error)\s*=\s*["']/i, `${f} must have zero inline HTML event handlers`);
    assert.doesNotMatch(src, /Perplexity killer/i, `${f} must not contain 'Perplexity killer'`);
  }

  const indexHtml = readPub("index.html");
  for (const f of ["app.css", "social-ui.css", "social-ui.js", "workspace-3pane.js", "workbench.js", "app.js", "workspace-hub.js", "workspace-mail.js"]) {
    const expected = `/${f}?v=${sha8(f)}`;
    assert.ok(indexHtml.includes(expected), `public/index.html must reference exact hash ${expected}`);
  }
});

test("2. Home 'This Week' front page, chat timestamps, Invite family button, task due_date/assignee, and Save Page copy in workbench.js", async () => {
  const wbSrc = readPub("workbench.js");
  const intervals = new Map();
  let nextId = 1;
  const fetchCalls = [];
  const storageMap = new Map();

  function makeEl(tag, id = "") {
    const classes = new Set();
    const listeners = new Map();
    let _html = "";
    const el = {
      tagName: String(tag || "DIV").toUpperCase(),
      id,
      hidden: false,
      isConnected: true,
      dataset: {},
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, f) { const on = f !== undefined ? Boolean(f) : !classes.has(c); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      children: [],
      setAttribute() {},
      getAttribute() { return null; },
      hasAttribute() { return false; },
      appendChild(c) { el.children.push(c); return c; },
      remove() { el.isConnected = false; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { if (listeners.has(t)) listeners.get(t).delete(fn); },
      get innerHTML() { return _html; },
      set innerHTML(v) { _html = String(v); },
      querySelector(sel) {
        if (sel === "#oawWbTabs") return el._tabs;
        if (sel === "#oawWbBody") return el._body;
        return null;
      },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { width: 420, height: 700, left: 0, top: 0, right: 420, bottom: 700 }; },
    };
    return el;
  }

  const wbEl = makeEl("aside", "oawWorkbench");
  wbEl._tabs = makeEl("header", "oawWbTabs");
  wbEl._body = makeEl("div", "oawWbBody");
  const appEl = makeEl("div", "app");
  appEl.appendChild(wbEl);
  const windowMock = {
    innerWidth: 1440,
    innerHeight: 900,
    location: { protocol: "https:", host: "www.openaw.org", origin: "https://www.openaw.org", pathname: "/", hash: "" },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    CustomEvent: class CustomEvent { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
  };
  const sandbox = {
    window: windowMock,
    document: {
      visibilityState: "visible",
      body: makeEl("body"),
      documentElement: makeEl("html"),
      createElement: (t) => makeEl(t),
      getElementById: (id) => (id === "oawWorkbench" ? wbEl : makeEl("div", id)),
      querySelector: (s) => (s === ".app" ? appEl : null),
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    navigator: { clipboard: { writeText: async () => {} } },
    getComputedStyle: () => ({ getPropertyValue: () => "224" }),
    CustomEvent: windowMock.CustomEvent,
    fetch: async (url) => {
      const u = String(url);
      fetchCalls.push(u);
      if (u.includes("/channels/ch_gen/messages")) {
        return { ok: true, status: 200, async json() { return { messages: [{ id: "m1", author_login: "alex", body: "Thursday works for plumber", created_at: "2027-01-01T14:35:00Z" }] }; } };
      }
      if (u.includes("/channels/ch_upd/threads")) {
        return { ok: true, status: 200, async json() { return { threads: [{ id: "t1", title: "Weekly meal plan", body: "Tacos & pasta", author_login: "sam", created_at: "2027-01-01T12:00:00Z", tags: ["Plan"] }] }; } };
      }
      if (u.includes("/api/projects/our-house/channels")) {
        return {
          ok: true, status: 200,
          async json() {
            return {
              project: { slug: "our-house", name: "Our House", group_kind: "family", joined: true, role: "contributor" },
              channels: [
                { id: "ch_upd", key: "updates", name: "updates", type: "forum", tags: ["Note", "Plan", "Update"] },
                { id: "ch_gen", key: "general", name: "general", type: "text", tags: [] },
              ],
            };
          },
        };
      }
      if (u.includes("/api/projects/our-house/tasks")) {
        return { ok: true, status: 200, async json() { return { tasks: [{ id: "tk1", title: "Call the plumber", status: "todo", priority: "p2", assignee_login: "alex", due_date: "2027-01-04" }] }; } };
      }
      if (u.includes("/api/projects/our-house/docs")) {
        return { ok: true, status: 200, async json() { return { docs: [{ slug: "shopping-list", title: "Shopping List", version: 2, updated_by: "sam", icon: "📌" }] }; } };
      }
      return { ok: true, status: 200, async json() { return { apps: [], members: [] }; } };
    },
    setInterval(fn, ms) { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
    clearInterval(id) { intervals.delete(id); },
    setTimeout() { return 1; },
    clearTimeout() {},
    Math, Date, Object, Array, String, Number, Boolean, JSON, Set, Map, Promise, Error, RegExp, encodeURIComponent, decodeURIComponent, parseInt, isNaN,
  };
  vm.runInNewContext(wbSrc, sandbox, { filename: "workbench.js" });
  const wb = windowMock.OpenAWWorkbench;
  wb.sync({
    signedIn: true,
    spaceSlug: "our-house",
    spaceName: "Our House",
    entityPrefix: "h",
    projects: [{ n: "Our House", slug: "our-house", group_kind: "family", visibility: "private" }],
  });
  wb.openTab({ kind: "space", title: "Our House · Home", slug: "our-house", channel: "updates", isHome: true });
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));

  const html = wbEl._body.innerHTML;
  assert.match(html, /data-home-this-week="1"/, "Family Home must render 'This Week' front page");
  assert.match(html, /This Week/);
  assert.match(html, /Call the plumber/, "This Week must show open Home tasks");
  assert.match(html, /@alex.*2027-01-04/, "This Week tasks must show assignee and due date");
  assert.match(html, /data-spact="toggletask"/, "This Week tasks must support 1-click tick");
  assert.match(html, /Shopping List/, "This Week must show latest shared pages");
  assert.match(html, /Thursday works for plumber/, "This Week must show recent family chat preview");
  assert.match(html, /Invite family/, "Home front page must expose prominent Invite family button");
  assert.match(html, /class="wb-msg-time"/, "Chat & updates must render readable timestamps");
  assert.match(html, /data-spact="leave"/, "Non-owner member must see Leave button");

  // Sign-out cache wipe clears tabs & storage
  wb.clearUserCache();
  assert.equal(wb.isOpen(), false, "clearUserCache must close workbench");
  assert.equal(storageMap.get("openaw.wb.v1"), undefined, "clearUserCache must wipe persisted workbench tabs");
  assert.equal(intervals.size, 0, "clearUserCache must clean up all live intervals");
});

test("3. Clean 2-step Home creation, Invite confirmation modal, Leave Home in Settings, and Sign-Out cache wipe in app.js", () => {
  const appJs = readPub("app.js");

  // 2-step Home creation skips enterprise/CRM/FAIRIES Step 3
  assert.match(appJs, /isHome\s*\?\s*'<button class="btn primary" data-act="createproject"[\s\S]{0,160}Create Private Home/);
  assert.match(appJs, /const starterApps = \(entityKind === "home"\) \? \[\]/);
  assert.match(appJs, /1\. Name<\/span><span class="oaw-wiz-step on">2\. Invite family/);

  // Invite confirmation modal uses GET /api/invites/:token and NEVER silently auto-joins on load
  assert.match(appJs, /apiFetch\("GET", "\/api\/invites\/" \+ encodeURIComponent\(invTok\)\)/);
  assert.match(appJs, /Join “' \+ esc\(invName\) \+ '”\?/);
  assert.match(appJs, /data-act="invaccept"[\s\S]{0,60}Join Home/);
  assert.match(appJs, /data-act="invdecline"/);
  assert.doesNotMatch(appJs, /if \(ME && autoAcceptInv\)/, "deepLink must never silently auto-accept invite without confirmation");

  // Leave this Home in Home Settings + collapsed Tagalong/AitherRelay advanced drawer for Homes
  assert.match(appJs, /data-act="projleave"/);
  assert.match(appJs, /Leave this ' \+ \(isHomeSettings \? 'Home' : 'Space'\)/);
  assert.match(appJs, /Advanced integrations \(Workspace, Tagalong Town, AitherRelay, Space Sync\)/);

  // Docs editor uses 'Save Page' in private Homes (not 'Publish Page') + sends expected_version & handles 409 conflict
  assert.match(appJs, /isPrivateOrHomeDoc \? 'Save Page' : 'Publish Page'/);
  assert.match(appJs, /expected_version: Number\(dr\.version \|\| 1\)/);
  assert.match(appJs, /data-act="docforcesave"/);
  assert.match(appJs, /data-act="docreloadconflict"/);

  // Sign-out wipes all client caches before posting /auth/logout + user-change boot wipe
  assert.match(appJs, /function wipeAllUserClientCaches\(\)/);
  assert.match(appJs, /case "signout":\s*\{[\s\S]{0,200}wipeAllUserClientCaches\(\)/);
  assert.match(appJs, /openaw\.last_user_login/);

  // Search palette renders own Homes, Docs, Tasks, and Pages (HomeOS/Help)
  assert.match(appJs, /Array\.isArray\(j\.homes\)/);
  assert.match(appJs, /Array\.isArray\(j\.docs\)/);
  assert.match(appJs, /Array\.isArray\(j\.tasks\)/);
  assert.match(appJs, /Array\.isArray\(j\.pages\)/);

  // #74 QA fixes: openaw company mailbox strictly owner/site-admin only; GrantDesk card plain charity copy (code 12)
  assert.match(appJs, /const isOpenawPlatformMail = mailTargetSlug === "openaw";/);
  assert.match(appJs, /!isOpenawPlatformMail && \(isLead\(\)/);
  const gdStart = appJs.indexOf("grantdesk: {");
  const gdEnd = appJs.indexOf('"global-law": {', gdStart);
  assert.ok(gdStart > 0 && gdEnd > gdStart, "grantdesk catalog block present");
  const gdBlock = appJs.slice(gdStart, gdEnd);
  assert.match(gdBlock, /code 12/i);
  assert.doesNotMatch(gdBlock, /\bNOFOs?\b|code 25|ShadowBroker|Auto Ontology/i);
});

test("4. Ask/Research Save-to-Home, quota header sync, citations restore, three-dot menu z-index, narrow plugins, Mail recorded_outbound & Notifications", () => {
  const p3 = readPub("workspace-3pane.js");
  const appCss = readPub("app.css");
  const socCss = readPub("social-ui.css");
  const socJs = readPub("social-ui.js");
  const hubJs = readPub("workspace-hub.js");
  const mailJs = readPub("workspace-mail.js");

  // Save to Home button & modal on Ask/Research answers
  assert.match(p3, /data-3savetohome="/);
  assert.match(p3, /function openSaveToHomeModal\(/);
  assert.match(p3, /Save as Page/);
  assert.match(p3, /Save as Task/);
  assert.match(p3, /function clearUserCache\(\)/);
  assert.match(p3, /syncQuotaFromHeaders\(/);
  assert.match(p3, /x-openaw-quota-remaining/);
  assert.match(p3, /m\.citations/);
  assert.match(p3, /Assistant \(Preview\)/);
  assert.match(p3, /assistant_temporarily_unavailable/);

  // Three-dot menu stacking above composer at narrow widths
  assert.match(p3, /\.oaw3-bar\{position:relative;z-index:70;overflow:visible !important/);
  assert.match(p3, /\.oaw3-bar \.space-more-menu\{z-index:260/);
  assert.match(appCss, /\.space-more-menu\{[^}]*z-index:260/);

  // Notifications modal z-index above left drawer (z-index 180/190) + task/Home click navigation
  assert.match(socCss, /\.oaw-soc-scrim\s*\{[^}]*z-index:\s*420/);
  assert.match(socCss, /\.oaw-soc-modal\s*\{[^}]*z-index:\s*430/);
  assert.match(socJs, /task_assigned/);
  assert.match(socJs, /invite_accepted/);
  assert.match(socJs, /\^\(\?:h\|s\|w\|p\)|\/\^\(\?:\\\/\(\?:h\|s\|w\|p\)\)|\\\/\(\?:h\|s\|w\|p\)\\\//);

  // Plugins narrow panel: container query + unwrapped full plugin name + hides broken homeos-personal-suite
  assert.match(hubJs, /container-type:inline-size/);
  assert.match(hubJs, /@container \(max-width:580px\)/);
  assert.match(hubJs, /homeos-personal-suite/);
  assert.match(hubJs, /\.wsh-plug-name\{[^}]*white-space:normal;overflow-wrap:anywhere/);

  // Mail Compose hides when outbound_delivery_mode === "recorded_outbound"
  assert.match(mailJs, /outbound_delivery_mode/);
  assert.match(mailJs, /recorded_outbound/);
});
