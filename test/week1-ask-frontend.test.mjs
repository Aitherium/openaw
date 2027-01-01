// node --test test/week1-ask-frontend.test.mjs
// Verifies openAW Week-1 Ask 3-Pane Frontend UX fixes (#10-client, #11, #16-client)
// and preservation of PR #22252 fixes + strict CSP/theme rules.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const APP_ROOT = path.resolve(import.meta.dirname, "..");
const PANE_JS_PATH = path.join(APP_ROOT, "public/workspace-3pane.js");
const paneSrc = fs.readFileSync(PANE_JS_PATH, "utf8");

// Minimal DOM shim capable of running workspace-3pane.js mount/draw/submit/openThread end-to-end
function createDomHarness({ fetchImpl, initialStorage = {} } = {}) {
  const storage = new Map(Object.entries(initialStorage));
  const sessionStore = new Map();
  const byId = new Map();

  function parseHtmlFragment(html) {
    // Lightweight parser capturing elements with id, class, attributes, and inner text
    const rootNodes = [];
    const stack = [{ children: rootNodes }];
    const tokenRe = /<(\/?)([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(String(html || ""))) !== null) {
      if (m[4] !== undefined) {
        const txt = m[4]
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"');
        stack[stack.length - 1].children.push({ nodeType: 3, textContent: txt });
        continue;
      }
      const isClose = m[1] === "/";
      const tag = m[2].toLowerCase();
      const rawAttrs = m[3] || "";
      const selfClosing = /\/\s*$/.test(rawAttrs) || /^(img|input|br|hr|line|circle|rect|path|polyline|polygon|meta|link)$/.test(tag);
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = makeElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+)))?/g;
      let am;
      while ((am = attrRe.exec(rawAttrs)) !== null) {
        const k = am[1];
        if (!k || k === "/") continue;
        const v = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ""));
        const decoded = v.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
        el.setAttribute(k, decoded);
      }
      stack[stack.length - 1].children.push(el);
      el.parentNode = stack[stack.length - 1].el || null;
      if (!selfClosing) stack.push({ el, children: el._children });
    }
    return rootNodes;
  }

  function registerIds(node, add) {
    if (!node || node.nodeType === 3) return;
    if (node.id) {
      if (add) byId.set(node.id, node);
      else if (byId.get(node.id) === node) byId.delete(node.id);
    }
    for (const ch of node._children || []) registerIds(ch, add);
  }

  function matchesSelector(el, sel) {
    if (!el || el.nodeType === 3) return false;
    const parts = sel.split(",").map((s) => s.trim()).filter(Boolean);
    for (const s of parts) {
      if (s.startsWith("#") && !s.includes(" ") && !s.includes(".") && !s.includes("[")) {
        if (el.id === s.slice(1)) return true;
        continue;
      }
      // Simple single-compound selector support: tag, #id, .cls, [attr], [attr="val"]
      const tokens = s.match(/(?:^[a-zA-Z0-9_-]+|#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\])/g);
      if (!tokens || tokens.join("") !== s) continue;
      let ok = true;
      for (const tk of tokens) {
        if (tk.startsWith("#")) {
          if (el.id !== tk.slice(1)) { ok = false; break; }
        } else if (tk.startsWith(".")) {
          if (!el.classList.contains(tk.slice(1))) { ok = false; break; }
        } else if (tk.startsWith("[")) {
          const inner = tk.slice(1, -1);
          const eq = inner.indexOf("=");
          if (eq === -1) {
            if (!el.hasAttribute(inner)) { ok = false; break; }
          } else {
            const ak = inner.slice(0, eq).trim();
            const av = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
            if (el.getAttribute(ak) !== av) { ok = false; break; }
          }
        } else {
          if (el.tagName !== tk.toUpperCase()) { ok = false; break; }
        }
      }
      if (ok) return true;
    }
    return false;
  }

  function walkFindAll(node, sel, out = []) {
    for (const ch of node._children || []) {
      if (ch.nodeType === 3) continue;
      if (matchesSelector(ch, sel)) out.push(ch);
      walkFindAll(ch, sel, out);
    }
    return out;
  }

  function collectText(node) {
    if (!node) return "";
    if (node.nodeType === 3) return node.textContent || "";
    return (node._children || []).map(collectText).join("");
  }

  function makeElement(tagName) {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    let rawHtml = "";
    const el = {
      nodeType: 1,
      tagName: String(tagName || "div").toUpperCase(),
      _children: [],
      parentNode: null,
      style: { setProperty() {}, removeProperty() {} },
      value: "",
      scrollTop: 0,
      scrollHeight: 0,
      clientHeight: 600,
      clientWidth: 1000,
      scrollWidth: 1000,
      offsetTop: 0,
      offsetHeight: 20,
      get id() { return attrs.get("id") || ""; },
      set id(v) {
        const old = attrs.get("id");
        if (old && byId.get(old) === el) byId.delete(old);
        attrs.set("id", String(v));
        if (v) byId.set(String(v), el);
      },
      get hidden() { return attrs.has("hidden"); },
      set hidden(v) { if (v) attrs.set("hidden", ""); else attrs.delete("hidden"); },
      get className() { return Array.from(classes).join(" "); },
      set className(v) {
        classes.clear();
        for (const c of String(v || "").split(/\s+/).filter(Boolean)) classes.add(c);
        attrs.set("class", Array.from(classes).join(" "));
      },
      get textContent() { return collectText(el); },
      set textContent(v) {
        for (const ch of el._children) registerIds(ch, false);
        el._children = [{ nodeType: 3, textContent: String(v == null ? "" : v) }];
        rawHtml = String(v == null ? "" : v);
      },
      get innerHTML() { return rawHtml; },
      set innerHTML(v) {
        for (const ch of el._children) registerIds(ch, false);
        rawHtml = String(v == null ? "" : v);
        el._children = parseHtmlFragment(rawHtml);
        for (const ch of el._children) {
          ch.parentNode = el;
          registerIds(ch, true);
        }
      },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); attrs.set("class", Array.from(classes).join(" ")); },
        remove(...cs) { for (const c of cs) classes.delete(c); attrs.set("class", Array.from(classes).join(" ")); },
        toggle(c, force) {
          const on = force !== undefined ? Boolean(force) : !classes.has(c);
          if (on) classes.add(c); else classes.delete(c);
          attrs.set("class", Array.from(classes).join(" "));
          return on;
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v == null ? "" : v);
        if (key === "id") { el.id = val; return; }
        if (key === "class") { el.className = val; return; }
        attrs.set(key, val);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(ch) {
        ch.parentNode = el;
        el._children.push(ch);
        registerIds(ch, true);
        return ch;
      },
      remove() {
        registerIds(el, false);
        if (el.parentNode && Array.isArray(el.parentNode._children)) {
          el.parentNode._children = el.parentNode._children.filter((x) => x !== el);
        }
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      querySelector(sel) {
        return walkFindAll(el, sel)[0] || null;
      },
      querySelectorAll(sel) {
        return walkFindAll(el, sel);
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (arr) listeners.set(type, arr.filter((x) => x !== fn));
      },
      dispatchEvent(ev) {
        ev.target = ev.target || el;
        ev.preventDefault = ev.preventDefault || (() => {});
        ev.stopPropagation = ev.stopPropagation || (() => { ev._stopped = true; });
        let cur = el;
        while (cur && !ev._stopped) {
          const fns = (cur._listeners && cur._listeners.get(ev.type)) || [];
          for (const fn of fns) fn(ev);
          cur = cur.parentNode;
        }
        return true;
      },
      click() { el.dispatchEvent({ type: "click", target: el }); },
      focus() {},
      getBoundingClientRect() { return { left: 0, right: 1200, top: 0, bottom: 800, width: 1200, height: 800 }; },
      _listeners: listeners,
    };
    return el;
  }

  const head = makeElement("head");
  const body = makeElement("body");
  const docEl = makeElement("html");
  docEl.setAttribute("data-surface", "obsidian");
  docEl.setAttribute("data-accent", "aither");
  docEl.appendChild(head);
  docEl.appendChild(body);
  const container = makeElement("main");
  container.id = "main";
  body.appendChild(container);

  const docListeners = new Map();
  const winListeners = new Map();
  const document = {
    documentElement: docEl,
    head,
    body,
    createElement: (t) => makeElement(t),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => docEl.querySelector(sel),
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener() {},
  };

  const timers = [];
  const window = {
    document,
    location: { origin: "https://www.openaw.org", pathname: "/", search: "", hash: "", href: "https://www.openaw.org/" },
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener() {},
    dispatchEvent() {},
    postMessage() {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; },
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => { const t = setTimeout(() => fn(Date.now()), 0); timers.push(t); return t; },
    cancelAnimationFrame: (t) => clearTimeout(t),
  };
  window.window = window;

  const sandbox = {
    window,
    document,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
      clear: () => storage.clear(),
    },
    sessionStorage: {
      getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
      setItem: (k, v) => sessionStore.set(k, String(v)),
      removeItem: (k) => sessionStore.delete(k),
    },
    fetch: fetchImpl,
    URL,
    URLSearchParams,
    TextDecoder,
    TextEncoder,
    AbortController,
    Response,
    Headers,
    Blob,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    MutationObserver: class MutationObserver { observe() {} disconnect() {} },
    history: { replaceState() {}, pushState() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    getComputedStyle: window.getComputedStyle,
    setTimeout: window.setTimeout,
    clearTimeout,
    setInterval: window.setInterval,
    clearInterval: window.clearInterval,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
    console,
  };

  vm.runInNewContext(paneSrc, sandbox);
  return {
    window,
    document,
    container,
    storage,
    api: sandbox.window.OpenAW3Pane,
    cleanup() {
      for (const t of timers) clearTimeout(t);
    },
  };
}

function makeSseResponse(events) {
  const enc = new TextEncoder();
  const text = events.map((ev) => `data: ${JSON.stringify(ev)}\n\n`).join("");
  const stream = new ReadableStream({
    start(ctrl) {
      ctrl.enqueue(enc.encode(text));
      ctrl.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
}

function flush(ms = 25) {
  return new Promise((r) => setTimeout(r, ms));
}

test("#10-client: signed-out counter never falsely claims '5 free left' before /api/search/quota resolves and syncs from server truth (0 left, SSE done, JSON 200, 429, 401)", async () => {
  let resolveQuota;
  const quotaPromise = new Promise((res) => { resolveQuota = res; });
  const calls = [];
  let searchMode = "sse";

  const harness = createDomHarness({
    fetchImpl: async (url, opts = {}) => {
      const u = String(url);
      calls.push({ url: u, method: opts.method || "GET", body: opts.body });
      if (u === "/api/search/quota") {
        return quotaPromise;
      }
      if (u === "/api/store/apps") {
        return new Response(JSON.stringify({ ok: true, apps: [] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u === "/api/search") {
        if (searchMode === "sse") {
          return makeSseResponse([
            { type: "sources", sources: [{ title: "IRS Filing Deadlines", url: "https://www.irs.gov/filing", snippet: "April 15 deadline." }] },
            { type: "delta", text: "The federal tax filing deadline is April 15 [1]." },
            { type: "done", cached: false, engine: "a30.sh", quota: { limit: 5, used: 3, remaining: 2, scope: "guest_ip" } },
          ]);
        }
        if (searchMode === "json200") {
          return new Response(JSON.stringify({
            answer: "Heat pumps are more efficient [1].",
            results: [{ title: "Energy.gov", url: "https://www.energy.gov/heat-pumps", snippet: "Heat pump guide" }],
            quota: { limit: 5, used: 4, remaining: 1, scope: "guest_ip" },
          }), { status: 200, headers: { "content-type": "application/json" } });
        }
        if (searchMode === "429") {
          return new Response(JSON.stringify({
            ok: false,
            error: { code: "rate_limited", message: "Daily free search limit reached." },
            quota: { limit: 5, used: 5, remaining: 0, scope: "guest_ip" },
          }), { status: 429, headers: { "content-type": "application/json" } });
        }
        if (searchMode === "401") {
          return new Response(JSON.stringify({
            ok: false,
            error: { code: "guest_trial_exhausted", message: "Sign in to continue." },
            quota: { limit: 5, used: 5, remaining: 0, scope: "guest_ip" },
          }), { status: 401, headers: { "content-type": "application/json" } });
        }
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  try {
    harness.api.mount(harness.container, { signedIn: false, slug: "openaw", wsName: "openAW" });

    // Before /api/search/quota resolves: MUST NOT falsely promise "5 free left" or "5 left"
    const pillBefore = harness.document.querySelector('[data-3quotapill="1"]');
    const popBefore = harness.document.getElementById("oaw3OptPop");
    assert.ok(pillBefore, "Expected options/quota pill in composer");
    assert.doesNotMatch(pillBefore.textContent, /5\s+(?:free\s+)?left/i, "Must not falsely claim 5 left before server responds");
    assert.match(popBefore.textContent, /Checking quota/i, "Usage popover should show neutral checking state before server responds");
    assert.ok(calls.some((c) => c.url === "/api/search/quota"), "mount() must fetch GET /api/search/quota when signed out");

    // Resolve GET /api/search/quota with remaining: 3
    resolveQuota(new Response(JSON.stringify({
      ok: true,
      signed_in: false,
      scope: "guest_ip",
      limit: 5,
      used: 2,
      remaining: 3,
      ask: { limit: 5, used: 2, remaining: 3 },
      research: { limit: 1, used: 0, remaining: 1 },
      resets_at: "2027-01-02T00:00:00.000Z",
    }), { status: 200, headers: { "content-type": "application/json" } }));
    await flush();

    const pillAfter = harness.document.querySelector('[data-3quotapill="1"]');
    const popAfter = harness.document.getElementById("oaw3OptPop");
    assert.match(pillAfter.textContent, /3 left/, "Pill should immediately show server remaining=3");
    assert.match(popAfter.textContent, /3 free left/, "Usage popover should show 3 free left");

    // SSE done event updates serverQuotaRemaining to 2
    searchMode = "sse";
    harness.api.submitPrompt("When is the tax deadline?");
    await flush(40);
    assert.match(harness.document.querySelector('[data-3quotapill="1"]').textContent, /2 left/, "SSE done quota.remaining=2 should update UI");

    // JSON 200 response updates serverQuotaRemaining to 1
    searchMode = "json200";
    harness.api.submitPrompt("Compare heat pumps");
    await flush(40);
    assert.match(harness.document.querySelector('[data-3quotapill="1"]').textContent, /1 left/, "JSON 200 quota.remaining=1 should update UI");

    // 429 quota error forces serverQuotaRemaining to 0 and shows sign-up CTA
    searchMode = "429";
    harness.api.submitPrompt("One more search");
    await flush(40);
    assert.match(harness.document.querySelector('[data-3quotapill="1"]').textContent, /0 left/, "429 must set remaining to 0");
    assert.match(harness.document.getElementById("oaw3OptPop").textContent, /Create a free account to keep asking/);
  } finally {
    harness.cleanup();
  }
});

test("#10-client: fresh browser on an exhausted IP immediately shows 0 left + sign-up CTA, and 401 guest_trial_exhausted zeroes remaining", async () => {
  // Part A: Fresh browser (empty localStorage) when server immediately says remaining: 0
  const hExhausted = createDomHarness({
    fetchImpl: async (url) => {
      if (String(url) === "/api/search/quota") {
        return new Response(JSON.stringify({
          ok: true,
          signed_in: false,
          scope: "guest_ip",
          limit: 5,
          used: 5,
          remaining: 0,
          ask: { limit: 5, used: 5, remaining: 0 },
          research: { limit: 1, used: 0, remaining: 1 },
          resets_at: "2027-01-02T00:00:00.000Z",
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ ok: true, apps: [] }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  try {
    hExhausted.api.mount(hExhausted.container, { signedIn: false, slug: "openaw", wsName: "openAW" });
    await flush();
    assert.match(hExhausted.document.querySelector('[data-3quotapill="1"]').textContent, /0 left/);
    assert.match(hExhausted.document.getElementById("oaw3EmptyBelow").textContent, /Create a free account to keep asking/);
  } finally {
    hExhausted.cleanup();
  }

  // Part B: 401 guest_trial_exhausted from /api/search sets remaining to 0 even if /api/search/quota failed
  const h401 = createDomHarness({
    fetchImpl: async (url) => {
      if (String(url) === "/api/search/quota") {
        return new Response("unavailable", { status: 503 });
      }
      if (String(url) === "/api/search") {
        return new Response(JSON.stringify({
          ok: false,
          error: { code: "guest_trial_exhausted", message: "Daily guest limit reached" },
          quota: { limit: 5, used: 5, remaining: 0 },
        }), { status: 401, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ ok: true, apps: [] }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  try {
    h401.api.mount(h401.container, { signedIn: false, slug: "openaw", wsName: "openAW" });
    await flush();
    h401.api.submitPrompt("Test query");
    await flush(40);
    assert.match(h401.document.querySelector('[data-3quotapill="1"]').textContent, /0 left/);
    assert.match(h401.document.getElementById("oaw3OptPop").textContent, /Create a free account to keep asking/);
  } finally {
    h401.cleanup();
  }

  // Part C: Stale localStorage ("5" used from yesterday) gets reset to server truth (remaining: 5) after UTC midnight
  let staleSearchCalled = false;
  const hStale = createDomHarness({
    initialStorage: { "openaw.guest_asks": "5" },
    fetchImpl: async (url) => {
      if (String(url) === "/api/search/quota") {
        return new Response(JSON.stringify({
          ok: true,
          signed_in: false,
          scope: "guest_ip",
          limit: 5,
          used: 0,
          remaining: 5,
          ask: { limit: 5, used: 0, remaining: 5 },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (String(url) === "/api/search") {
        staleSearchCalled = true;
        return new Response(JSON.stringify({
          answer: "Fresh answer after midnight reset.",
          results: [],
          quota: { limit: 5, used: 1, remaining: 4 },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ ok: true, apps: [] }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  try {
    hStale.api.mount(hStale.container, { signedIn: false, slug: "openaw", wsName: "openAW" });
    await flush();
    assert.match(hStale.document.querySelector('[data-3quotapill="1"]').textContent, /5 left/);
    hStale.api.submitPrompt("Fresh morning query");
    await flush(40);
    assert.equal(staleSearchCalled, true, "Stale localStorage must not block a guest when server quota has reset");
    assert.match(hStale.document.querySelector('[data-3quotapill="1"]').textContent, /4 left/);
  } finally {
    hStale.cleanup();
  }
});

test("#11: Ask-first front page headline, 1-line subtitle, and 3 everyday Ask starter prompts that run directly in Ask mode", async () => {
  const searchPayloads = [];
  const harness = createDomHarness({
    fetchImpl: async (url, opts = {}) => {
      if (String(url) === "/api/search/quota") {
        return new Response(JSON.stringify({ ok: true, signed_in: false, scope: "guest_ip", limit: 5, used: 0, remaining: 5 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (String(url) === "/api/search") {
        searchPayloads.push(JSON.parse(opts.body));
        return makeSseResponse([
          { type: "sources", sources: [{ title: "IRS", url: "https://www.irs.gov/filing", snippet: "April 15" }] },
          { type: "delta", text: "Federal returns are due April 15 [1]." },
          { type: "done", quota: { limit: 5, used: 1, remaining: 4 } },
        ]);
      }
      return new Response(JSON.stringify({ ok: true, apps: [] }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  try {
    // Signed-out empty state
    harness.api.mount(harness.container, { signedIn: false, slug: "openaw", wsName: "openAW" });
    await flush();
    const stageHtml = harness.document.getElementById("oaw3Flow").innerHTML;
    assert.match(stageHtml, /Ask anything — get sourced answers\./);
    assert.doesNotMatch(stageHtml, /What should we build today\?/i);
    assert.match(stageHtml, /class="oaw3-home-sub"/);
    assert.match(stageHtml, /clickable sources/i);
    assert.match(stageHtml, /private Homes/i);

    // 3 everyday Ask starter rows (no dev-heavy front-page starters)
    const startersEl = harness.document.getElementById("oaw3HomeStarters");
    const starterBtns = startersEl.querySelectorAll(".oaw3-starter-row");
    assert.equal(starterBtns.length, 3, "Expected exactly 3 everyday Ask starter rows");
    for (const btn of starterBtns) {
      assert.ok(btn.hasAttribute("data-3ask"), "Each everyday starter should carry data-3ask");
    }
    assert.doesNotMatch(startersEl.innerHTML, /Connect your own agent|Create an autonomous agent|Build me a web app/i);
    assert.doesNotMatch(startersEl.innerHTML, /#[0-9a-fA-F]{3,8}\b/, "Starter icons must use semantic CSS tokens, zero hardcoded hex");

    // Developer tools remain accessible in composer & menus
    assert.match(harness.document.getElementById("oaw3CapTop").innerHTML, /\+ Connect Your Own Agent/);
    assert.ok(harness.document.getElementById("oaw3ConnectBtn"), "Connect button in menu must remain intact");
    assert.ok(harness.document.getElementById("oaw3DockConnectBtn"), "Dock Connect button must remain intact");

    // Even if mode was switched to "build", clicking a starter switches to Ask mode and submits directly to /api/search
    harness.api.setMode("build");
    const firstStarter = harness.document.getElementById("oaw3HomeStarters").querySelector(".oaw3-starter-row");
    const expectedPrompt = firstStarter.getAttribute("data-3ask");
    firstStarter.click();
    await flush(50);
    assert.equal(searchPayloads.length, 1, "Clicking everyday starter must execute directly in Ask mode (/api/search)");
    assert.equal(searchPayloads[0].query, expectedPrompt);

    // Signed-in empty state greeting
    harness.api.mount(harness.container, { signedIn: true, login: "alice", slug: "openaw", wsName: "openAW" });
    harness.api.newChat();
    await flush();
    const signedStage = harness.document.getElementById("oaw3Flow").innerHTML;
    assert.match(signedStage, /Hey alice, what would you like to know\?/);
    assert.doesNotMatch(signedStage, /what should we build today\?/i);
  } finally {
    harness.cleanup();
  }
});

test("#16-client: persists sanitized sources array to D1 on assistant turns and restores server sources first (falling back to localStorage only when empty)", async () => {
  const savedMessagesPosts = [];
  let serverThreadMessages = [];

  const harness = createDomHarness({
    fetchImpl: async (url, opts = {}) => {
      const u = String(url);
      if (u === "/api/search") {
        return makeSseResponse([
          {
            type: "sources",
            sources: [
              { title: "IRS Tax Deadlines", url: "https://www.irs.gov/filing/individuals/when-to-file", snippet: "Returns are due April 15." },
              { title: "IRS Tax Deadlines Duplicate", url: "https://www.irs.gov/filing/individuals/when-to-file", snippet: "Duplicate should dedupe." },
              { title: "Bad Scheme", url: "javascript:alert(1)", snippet: "Must be stripped" },
              { title: "USA.gov Taxes", url: "https://www.usa.gov/file-taxes", snippet: "Official tax filing guide." },
            ],
          },
          { type: "delta", text: "Federal income tax returns are typically due April 15 [1][2]." },
          { type: "done", engine: "a30.sh", quota: { limit: 5, used: 1, remaining: 4 } },
        ]);
      }
      if (u === "/api/os/chat/threads" && opts.method === "POST") {
        return new Response(JSON.stringify({ ok: true, thread: { id: "thr_d1_src_1", title: "Tax deadline" } }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      }
      if (u === "/api/os/chat/threads/thr_d1_src_1/messages" && opts.method === "POST") {
        const body = JSON.parse(opts.body);
        savedMessagesPosts.push(body);
        return new Response(JSON.stringify({
          ok: true,
          stored: true,
          message: { id: "msg_a1", role: "assistant", content: body.assistant_content, sources: body.sources },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u === "/api/os/chat/threads/thr_d1_src_1" && (!opts.method || opts.method === "GET")) {
        return new Response(JSON.stringify({
          ok: true,
          thread: { id: "thr_d1_src_1", title: "Tax deadline" },
          messages: serverThreadMessages,
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ ok: true, threads: [], apps: [], files: [], decisions: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  try {
    harness.api.mount(harness.container, { signedIn: true, login: "alice", slug: "openaw", wsName: "openAW" });
    await flush();

    // 1. Ask a question -> persists sanitized sources array to D1 endpoint
    harness.api.submitPrompt("When are federal taxes due?");
    await flush(60);

    assert.equal(savedMessagesPosts.length, 1, "Expected 1 POST to /api/os/chat/threads/:id/messages");
    const posted = savedMessagesPosts[0];
    assert.equal(posted.store_only, true);
    assert.ok(Array.isArray(posted.sources), "POST body must include sources array");
    assert.equal(posted.sources.length, 2, "Duplicate and non-http(s) sources must be stripped");
    assert.deepEqual(posted.sources[0], {
      url: "https://www.irs.gov/filing/individuals/when-to-file",
      title: "IRS Tax Deadlines",
      domain: "irs.gov",
      snippet: "Returns are due April 15.",
    });
    assert.equal(posted.sources[1].url, "https://www.usa.gov/file-taxes");
    assert.equal(posted.sources[1].domain, "usa.gov");

    // 2. Simulate reopening the thread on a fresh browser (clear localStorage!) -> server sources hydrate m.sources
    harness.storage.clear();
    serverThreadMessages = [
      { id: "msg_u1", role: "user", content: "When are federal taxes due?" },
      {
        id: "msg_a1",
        role: "assistant",
        content: "Federal income tax returns are typically due April 15 [1][2].",
        model: "openAW Ask",
        sources: [
          { url: "https://www.irs.gov/filing/individuals/when-to-file", title: "Server IRS Filing", domain: "irs.gov", snippet: "From D1" },
        ],
      },
    ];
    await harness.api.openThread("thr_d1_src_1");
    await flush();

    const flowHtml1 = harness.document.getElementById("oaw3Flow").innerHTML;
    assert.match(flowHtml1, /<details class="oaw3-srcs"/, "Restored thread must preserve PR #22252 collapsible sources pill");
    assert.match(flowHtml1, /Sources \(1\)/);
    assert.match(flowHtml1, /Server IRS Filing/);

    // 3. Server sources take priority even when localStorage has stale different sources
    harness.storage.set("openaw.thread_sources_v1", JSON.stringify({
      thr_d1_src_1: {
        "Federal income tax returns are typically due April 15 [1][2].": [
          { url: "https://legacy.example.com/old", title: "Stale Local Source", domain: "legacy.example.com", snippet: "Old" },
        ],
      },
    }));
    await harness.api.openThread("thr_d1_src_1");
    await flush();
    const flowHtml2 = harness.document.getElementById("oaw3Flow").innerHTML;
    assert.match(flowHtml2, /Server IRS Filing/, "Server D1 sources must take priority over localStorage");
    assert.doesNotMatch(flowHtml2, /Stale Local Source/);

    // 4. Fallback to localStorage ONLY when server returns empty sources array
    serverThreadMessages = [
      { id: "msg_u1", role: "user", content: "When are federal taxes due?" },
      {
        id: "msg_a1",
        role: "assistant",
        content: "Federal income tax returns are typically due April 15 [1][2].",
        model: "openAW Ask",
        sources: [],
      },
    ];
    await harness.api.openThread("thr_d1_src_1");
    await flush();
    const flowHtml3 = harness.document.getElementById("oaw3Flow").innerHTML;
    assert.match(flowHtml3, /Stale Local Source/, "Must fall back to localStorage openaw.thread_sources_v1 when server sources are empty");
  } finally {
    harness.cleanup();
  }
});

test("PR #22252 regressions & CSP/theme invariants stay intact in workspace-3pane.js", () => {
  // Collapsible sources pill, anti-yank streaming scroll, numbered ### headings
  assert.match(paneSrc, /<details class="oaw3-srcs"/);
  assert.match(paneSrc, /function followStreamingAnswer\(/);
  assert.match(paneSrc, /function syncFlowViewportAfterDraw\(/);
  assert.match(paneSrc, /\/\^\(\?:\\d\+\[\.\)\]\\s\+\)\?#\{1,4\}\\s\+\(\.\+\)\$\//);

  // Strict CSP: zero inline JS event handlers added (onclick=, onmouseover=, etc.)
  assert.doesNotMatch(paneSrc, /\bon(?:click|change|input|submit|keydown|keyup|mouseover|focus|blur)\s*=\s*["']/i);
  assert.equal(paneSrc.includes("\r\n"), false, "workspace-3pane.js must keep LF line endings");
});
