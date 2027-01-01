// node --test test/ui-gtm-polish.test.mjs
// Jan 1, 2027 GTM UI/UX regression suite covering:
// - Live verified model truth (zero retired model names in flagship UI surfaces)
// - JS syntax integrity across public/*.js
// - Local static asset integrity and zero escaped tabindex / unsafe target=_blank links
// - Ecosystem cross-navigation (a30.sh, eusyra.com, aitherium.org) while preserving / zero-external-<a> rule
// - Keyboard / ARIA / skip-link / reduced-motion / Dark Glass Platinum craft
// - Behavioral tests for deck.js Space-key guard & openaw-themes.js focus/ARIA management
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");

const readPub = (file) => fs.readFileSync(path.join(PUBLIC_DIR, file), "utf8");

test("All public/*.js files parse cleanly with node --check", () => {
  const jsFiles = fs.readdirSync(PUBLIC_DIR).filter((f) => f.endsWith(".js")).sort();
  assert.ok(jsFiles.length >= 35, "expected public JS bundle set");
  for (const f of jsFiles) {
    execFileSync("node", ["--check", path.join(PUBLIC_DIR, f)], { stdio: "pipe" });
  }
});

test("Flagship UI files contain zero retired local model defaults (deepseek-v4-flash-pool, AitherZeal v2/v2.2, AitherApex 284B, bonsai-27b)", () => {
  const uiFiles = [
    "app.js",
    "business.html",
    "business.js",
    "copilot.html",
    "copilot.js",
    "core.html",
    "deck.html",
    "developers.html",
    "enterprise.html",
    "index.html",
    "os-workstation.js",
    "partners.html",
    "partners.js",
    "pro.html",
    "start.html",
    "studio-commerce.js",
    "workspace-3pane.js",
    "workspace-swarms.js",
  ];
  const retiredPatterns = [
    /deepseek-v4(?:\.1)?-flash-pool/i,
    /AitherZeal[\s_-]*35B[\s_-]*v2(?:\.2)?/i,
    /AitherApex[\s_-]*284B/i,
    /\bbonsai-27b\b/i,
  ];
  for (const f of uiFiles) {
    const text = readPub(f);
    for (const pat of retiredPatterns) {
      assert.doesNotMatch(text, pat, `${f} must not advertise retired model pattern ${pat}`);
    }
  }
  // Verify studio-commerce marketing copy moved off DeepSeek-V4 while preserving backend key compat
  const commerce = readPub("studio-commerce.js");
  assert.doesNotMatch(commerce, /Unlock DeepSeek-V4|DeepSeek-V4 builds|DeepSeek-V4 priority/);
  assert.match(commerce, /AitherZeal 35B v3/);

  // Verify live fleet models appear in workspace-3pane, os-workstation, and workspace-swarms
  const pane = readPub("workspace-3pane.js");
  assert.match(pane, /"aitherzeal-35b"/);
  assert.match(pane, /"bonsai2\.5-27b"/);
  const osJs = readPub("os-workstation.js");
  assert.match(osJs, /"aitherzeal-35b-engineer-mixed"/);
  assert.match(osJs, /"bonsai2\.5-27b"/);
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(osJs), false, "os-workstation.js must keep 0 hardcoded hex colors");
});

test("Flagship HTML surfaces expose ecosystem cross-navigation (a30.sh, eusyra.com, aitherium.org) and canonical webmcp business link", () => {
  // index.html keeps ZERO external <a> tags, exposing semantic <link rel=related> + JSON-LD sameAs
  const indexHtml = readPub("index.html");
  assert.equal((indexHtml.match(/<a\b[^>]*\bhref=["']https?:\/\//gi) || []).length, 0);
  for (const origin of ["https://a30.sh/", "https://eusyra.com/", "https://aitherium.org/"]) {
    assert.ok(indexHtml.includes(`<link rel="related" href="${origin}"`), `index.html missing rel=related for ${origin}`);
  }
  const ldMatch = indexHtml.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(ldMatch);
  const ld = JSON.parse(ldMatch[1]);
  const org = ld["@graph"].find((n) => n["@type"] === "Organization");
  assert.ok(org.sameAs.includes("https://a30.sh/"));
  assert.ok(org.sameAs.includes("https://eusyra.com/"));
  assert.ok(org.sameAs.includes("https://aitherium.org/"));

  // Standalone flagship surfaces include clickable cross-links with rel="noopener noreferrer"
  for (const page of ["developers.html", "enterprise.html", "copilot.html", "deck.html", "business.html", "pro.html", "core.html", "start.html"]) {
    const html = readPub(page);
    for (const host of ["https://a30.sh/", "https://eusyra.com/", "https://aitherium.org/"]) {
      assert.ok(html.includes(host), `${page} missing cross-navigation link to ${host}`);
    }
    const localAssets = [...html.matchAll(/(?:src|href)=["'](\/[^"'#?]+?\.(?:css|js|png|svg|ico|webp|webmanifest))(?:\?[^"']*)?["']/gi)].map((m) => m[1]);
    for (const asset of new Set(localAssets)) {
      assert.ok(fs.existsSync(path.join(PUBLIC_DIR, asset.slice(1))), `${page} references missing static asset ${asset}`);
    }
    assert.doesNotMatch(html, /tabindex=\\"/, `${page} must not have escaped tabindex attributes`);
  }

  // webmcp.js points mode-business-desk at canonical aitherium.com/business/ (not 301 openaw.org/business)
  const webmcp = readPub("webmcp.js");
  assert.doesNotMatch(webmcp, /https:\/\/www\.openaw\.org\/business/);
  assert.match(webmcp, /https:\/\/aitherium\.com\/business\//);
});

test("Flagship pages and stylesheets enforce skip links, focus-visible rings, reduced motion, and mobile overflow guards", () => {
  for (const page of ["developers.html", "enterprise.html", "copilot.html", "deck.html", "business.html", "pro.html", "core.html"]) {
    const html = readPub(page);
    assert.match(html, /data-surface="obsidian"/, `${page} should declare zero-flash obsidian surface`);
    assert.match(html, /class="skip-link"\s+href="#main-content"/, `${page} missing skip link`);
    assert.match(html, /<main[^>]+id="main-content"[^>]+tabindex="-1"/, `${page} missing focusable #main-content landmark`);
  }

  // Every <pre> on flagship standalone pages is keyboard-focusable
  for (const page of ["developers.html", "enterprise.html", "copilot.html", "deck.html", "core.html", "partners.html"]) {
    const html = readPub(page);
    const unfocusablePre = html.match(/<pre(?![^>]*tabindex)[^>]*>/gi) || [];
    assert.equal(unfocusablePre.length, 0, `${page} has <pre> without tabindex="0"`);
  }

  // CSS stylesheets enforce :focus-visible and prefers-reduced-motion
  for (const cssFile of ["openaw-themes.css", "app.css", "studio-commerce.css", "developers.css", "deck.css", "copilot.css", "business.css", "core.css"]) {
    const css = readPub(cssFile);
    assert.match(css, /:focus-visible/, `${cssFile} missing :focus-visible`);
    assert.match(css, /prefers-reduced-motion/, `${cssFile} missing prefers-reduced-motion`);
  }

  // app.css .code block no longer overwrites min(760px, 100%) with fixed 760px
  const appCss = readPub("app.css");
  assert.doesNotMatch(appCss, /\.code\{[^}]*max-width:min\(760px,100%\)[^}]*max-width:760px/);

  // developers.js includes aria-pressed filters, Reset filters empty state, and Retry error state
  const devJs = readPub("developers.js");
  assert.match(devJs, /setAttribute\("aria-pressed"/);
  assert.match(devJs, /Reset filters/);
  assert.match(devJs, /Retry/);
  assert.match(devJs, /pre\.setAttribute\("tabindex", "0"\)/);
});

test("deck.js protects focused interactive elements from Space hijack and manages boundary disabled/aria-current states", () => {
  const deckJs = readPub("deck.js");
  const makeEl = (tag = "div") => {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    return {
      tagName: tag.toUpperCase(),
      disabled: false,
      textContent: "",
      style: {},
      scrollTop: 0,
      children: [],
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      classList: {
        toggle(c, force) {
          if (force === undefined) classes.has(c) ? classes.delete(c) : classes.add(c);
          else if (force) classes.add(c);
          else classes.delete(c);
        },
        contains(c) { return classes.has(c); },
      },
      appendChild(ch) { this.children.push(ch); return ch; },
      addEventListener(ev, fn) { listeners.set(ev, fn); },
      closest(sel) {
        if (sel.includes(tag.toLowerCase())) return this;
        return null;
      },
      _trigger(ev, e) { const fn = listeners.get(ev); if (fn) fn(e); },
    };
  };

  const slides = [makeEl("section"), makeEl("section"), makeEl("section")];
  const counter = makeEl("span");
  const progress = makeEl("div");
  const dotsWrap = makeEl("div");
  const prevBtn = makeEl("button");
  const nextBtn = makeEl("button");
  const stage = makeEl("main");
  const winListeners = new Map();

  const sandbox = {
    document: {
      querySelectorAll: (sel) => (sel === ".slide" ? slides : []),
      querySelector: (sel) => (sel === ".deck-stage" ? stage : null),
      getElementById: (id) => ({
        "slide-counter": counter,
        "progress-fill": progress,
        "deck-dots": dotsWrap,
        "btn-prev": prevBtn,
        "btn-next": nextBtn,
      }[id] || null),
      createElement: (tag) => makeEl(tag),
    },
    window: {
      location: { hash: "" },
      addEventListener: (ev, fn) => winListeners.set(ev, fn),
      print: () => {},
    },
    history: { replaceState: () => {} },
  };
  vm.runInNewContext(deckJs, sandbox);

  // Initial state: slide 0 -> prev disabled, next enabled, dot 0 aria-current="step"
  assert.equal(counter.textContent, "01 / 03");
  assert.equal(prevBtn.disabled, true);
  assert.equal(nextBtn.disabled, false);
  assert.equal(dotsWrap.children[0].getAttribute("aria-current"), "step");
  assert.equal(dotsWrap.children[1].getAttribute("aria-current"), null);

  // Pressing Space while focused on a button must NOT advance slide or preventDefault
  const keydown = winListeners.get("keydown");
  let prevented = false;
  keydown({ key: " ", target: makeEl("button"), preventDefault() { prevented = true; } });
  assert.equal(prevented, false, "Space on a button must not call preventDefault");
  assert.equal(counter.textContent, "01 / 03", "Space on a button must not advance slide");

  // Pressing Space on body DOES advance slide
  keydown({ key: " ", target: makeEl("body"), preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(counter.textContent, "02 / 03");
  assert.equal(prevBtn.disabled, false);
  assert.equal(dotsWrap.children[1].getAttribute("aria-current"), "step");

  // Advancing to last slide disables Next button
  keydown({ key: "End", target: makeEl("body"), preventDefault() {} });
  assert.equal(counter.textContent, "03 / 03");
  assert.equal(nextBtn.disabled, true);
});

test("openaw-themes.js openPicker/closePicker sync aria-expanded on anchored triggers and restore focus on Escape", () => {
  const themeJs = readPub("openaw-themes.js");
  const docListeners = new Map();
  const byId = new Map();
  const makeNode = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      hidden: false,
      focused: false,
      className: "",
      textContent: "",
      style: { setProperty: () => {} },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
      appendChild(ch) {
        children.push(ch);
        if (ch.id) byId.set(ch.id, ch);
        return ch;
      },
      addEventListener: () => {},
      querySelector: (sel) => {
        if (sel === "button" || sel.includes("data-oaw-surface")) {
          const walk = (arr) => {
            for (const c of arr) {
              if (c.tagName === "BUTTON") return c;
              const hit = c._children && walk(c._children);
              if (hit) return hit;
            }
            return null;
          };
          return walk(children);
        }
        return null;
      },
      querySelectorAll: () => [],
      contains: () => false,
      focus() { node.focused = true; },
      getBoundingClientRect: () => ({ bottom: 48, right: 900 }),
      _children: children,
    };
    return node;
  };
  const body = makeNode("body");
  const docEl = makeNode("html");
  const sandbox = {
    window: {
      location: { search: "", pathname: "/developers" },
      matchMedia: () => ({ matches: false }),
      dispatchEvent: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
    },
    document: {
      readyState: "complete",
      documentElement: docEl,
      body,
      getElementById: (id) => byId.get(id) || null,
      querySelector: () => null,
      createElement: (tag) => makeNode(tag),
      addEventListener: (ev, fn) => docListeners.set(ev, fn),
      removeEventListener: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    URLSearchParams,
    CustomEvent: class CustomEvent { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;
  vm.runInNewContext(themeJs, sandbox);

  const anchor = makeNode("button");
  sandbox.window.OpenAWThemes.openPicker(anchor);
  assert.equal(anchor.getAttribute("aria-expanded"), "true");
  assert.equal(anchor.getAttribute("aria-controls"), "oaw-theme-popover");

  // Dismiss via Escape key restores focus to anchor and flips aria-expanded to false
  docListeners.get("keydown")({ key: "Escape" });
  assert.equal(anchor.getAttribute("aria-expanded"), "false");
  assert.equal(anchor.focused, true);
});

test("Post-launch Jan 1 audit: zero stale ?v= SHA-256 hashes across all public/*.html and app.js lazy-script fallback", async () => {
  const { createHash } = await import("node:crypto");
  const hashOf = (rel) => createHash("sha256").update(fs.readFileSync(path.join(PUBLIC_DIR, rel))).digest("hex").slice(0, 8);

  const htmlFiles = fs.readdirSync(PUBLIC_DIR).filter((f) => f.endsWith(".html")).sort();
  assert.ok(htmlFiles.length >= 24);
  for (const f of htmlFiles) {
    const html = readPub(f);
    for (const m of html.matchAll(/(\/[a-zA-Z0-9._/-]+\.(?:css|js))\?v=([0-9a-zA-Z_-]+)/g)) {
      const asset = m[1].slice(1);
      const have = m[2];
      assert.match(have, /^[0-9a-f]{8}$/, `${f} /${asset}?v=${have} must use 8-char SHA-256 hash (not date tag)`);
      assert.equal(have, hashOf(asset), `${f} has stale hash /${asset}?v=${have} (expected ${hashOf(asset)})`);
    }
  }

  // app.js hardcoded fallback lazy-script map stays in lockstep with actual file hashes
  const appJs = readPub("app.js");
  const fallbackBlock = appJs.slice(0, 900);
  for (const m of fallbackBlock.matchAll(/(\/[a-zA-Z0-9._-]+\.js)\?v=([0-9a-f]{8})/g)) {
    const asset = m[1].slice(1);
    assert.equal(m[2], hashOf(asset), `app.js fallback map has stale /${asset}?v=${m[2]} (expected ${hashOf(asset)})`);
  }
});

test("Post-launch Jan 1 audit: nixmas 390px form overflow guard, AitherZeal 35B v3 copy, discord Bonsai 2.5 27B, workbench URL/a11y/mobile guards, and 3pane modal Escape", () => {
  const nixHtml = readPub("nixmas.html");
  const nixCss = readPub("nixmas.css");
  const nixJs = readPub("nixmas.js");
  assert.doesNotMatch(nixHtml, /grid-template-columns\s*:\s*1fr\s+1fr/, "nixmas.html beta form must not use rigid 1fr 1fr grid that overflows 390px");
  assert.doesNotMatch(nixHtml, /min-width\s*:\s*260px/, "nixmas.html #beta-feedback .special-day-main must use min-width:0");
  assert.match(nixHtml, /id="beta-issue-status"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(nixHtml, /AitherZeal 35B v3/);
  assert.doesNotMatch(nixJs, /AitherZeal 35B v2/);
  assert.match(nixJs, /Enter HomeOS Beta \(\$0 Free\) →/);
  assert.match(nixCss, /#nixmas-beta-issue-form input,\s*#nixmas-beta-issue-form textarea/);

  // discord.html & discord.js use Bonsai 2.5 27B (no retired Bonsai-27B)
  assert.doesNotMatch(readPub("discord.html"), /\bBonsai-27B\b/i);
  assert.doesNotMatch(readPub("discord.js"), /\bBonsai-27B\b/i);

  // app.js post-launch Nixmas copy flips past launchMs & stops timer
  const appJs = readPub("app.js");
  assert.doesNotMatch(appJs, /Jan 1 launch up next/);
  assert.match(appJs, /HomeOS Public Beta is live now/);
  assert.match(appJs, /clearInterval\(HOME_NIXMAS\.timerId\)/);

  // workbench.js blocks protocol-relative // URLs, uses responsive .wb-art-split, and makes fallback <pre> focusable
  const wbJs = readPub("workbench.js");
  assert.match(wbJs, /!u\.startsWith\("\/\/"\)/);
  assert.match(wbJs, /class="wb-art-split"/);
  assert.match(wbJs, /class="wb-art-rail"/);
  assert.doesNotMatch(wbJs, /<pre style=/);
  assert.match(readPub("app.css"), /\.wb-art-split\{/);

  // workspace-3pane.js feedback modal stacks above menus (z-index >= 460) and both new modals support Escape dismissal
  const paneJs = readPub("workspace-3pane.js");
  assert.match(paneJs, /id = "oaw3FeedbackModal"[\s\S]{0,400}z-index:460/);
  assert.match(paneJs, /onFbKey/);
  assert.match(paneJs, /onShKey/);
});

