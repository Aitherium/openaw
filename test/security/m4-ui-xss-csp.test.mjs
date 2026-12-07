// Security tests for OAW-M4: DOM XSS, URL/Media sanitization, CSS custom-property space isolation, CSP & Zero-CDN invariants
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { startLocalServer } from "../../src/local/server.js";
import { handleAppSandbox } from "../../src/worker.js";

const ROOT = path.resolve(import.meta.dirname, "../..");

function loadMarkdownGlobal() {
  const code = fs.readFileSync(path.join(ROOT, "public/markdown-core.js"), "utf8");
  const sandbox = { window: {}, URL };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: "markdown-core.js" });
  return sandbox.OpenAWMarkdown || sandbox.window.OpenAWMarkdown;
}

function loadSocialGlobal() {
  const mdCode = fs.readFileSync(path.join(ROOT, "public/markdown-core.js"), "utf8");
  const socCode = fs.readFileSync(path.join(ROOT, "public/social-ui.js"), "utf8");
  const win = { location: { origin: "http://127.0.0.1:8787" } };
  const sandbox = {
    window: win,
    document: { createElement: () => ({ style: {}, setAttribute() {}, remove() {}, select() {} }), body: { appendChild() {} }, execCommand: () => false },
    URL,
    CSS: { escape: (s) => String(s) },
    FormData,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(mdCode, sandbox, { filename: "markdown-core.js" });
  win.OpenAWMarkdown = sandbox.OpenAWMarkdown || win.OpenAWMarkdown;
  vm.runInNewContext(socCode, sandbox, { filename: "social-ui.js" });
  return win.OpenAWSocial || sandbox.OpenAWSocial;
}

function loadAppUrlSanitizers() {
  const code = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  const start = code.indexOf("const decodeUrlEntities =");
  const end = code.indexOf("let uid = 1000;");
  assert.ok(start > 0 && end > start, "Could not locate URL sanitizers in public/app.js");
  const snippet = `"use strict";\n${code.slice(start, end)}\nreturn { decodeUrlEntities, safeHttpUrl, safeMediaUrl };`;
  const sandbox = { URL };
  return vm.runInNewContext(`(() => {\n${snippet}\n})()`, sandbox, { filename: "app-sanitizers.js" });
}

function loadStandaloneSanitizer(relPath, endMarker) {
  const code = fs.readFileSync(path.join(ROOT, relPath), "utf8");
  const start = code.indexOf("function decodeUrlEntities(");
  const end = code.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Could not locate standalone sanitizer in ${relPath}`);
  const snippet = `"use strict";\n${code.slice(start, end)}\nreturn { decodeUrlEntities, safeHttpUrl };`;
  const sandbox = { window: {}, URL };
  return vm.runInNewContext(`(() => {\n${snippet}\n})()`, sandbox, { filename: relPath });
}

test("OAW-M4 Security: safeHttpUrl & safeMediaUrl block entity-encoded XSS, SVG data URIs, and protocol-relative bypasses", () => {
  const md = loadMarkdownGlobal();
  const soc = loadSocialGlobal();
  const appSan = loadAppUrlSanitizers();
  const grantsSan = loadStandaloneSanitizer("public/grants.js", "async function apiJson");
  const discordSan = loadStandaloneSanitizer("public/discord.js", "const FALLBACK_FAMILIES");
  const oneSan = loadStandaloneSanitizer("public/one.js", "function showToast");

  const badUrls = [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(document.cookie)",
    "&#106;avascript:alert(1)",
    "&#x6a;avascript:alert(1)",
    "java&#x09;script:alert(1)",
    "j&#97;v&#97;script&colon;alert(1)",
    "vbscript:msgbox(1)",
    "data:text/html,<script>alert(1)</script>",
    "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj4=",
    "file:///etc/passwd",
    "blob:https://evil.example/123",
    "//evil.example/phish",
    "/\\evil.example/phish",
    "/&#x2f;evil.example",
    "/&#x5c;evil.example",
    "/&sol;evil.example",
    "/&bsol;evil.example",
    "/foo:bar",
    "https://user:pass@evil.example/admin",
    "http://user@evil.example/admin",
    'https://evil.example/" onclick="alert(1)',
    "https://evil.example/'onerror='alert(1)",
    "https://evil.example/foo bar",
    "https://evil.example/&quot;onclick=&quot;alert(1)",
    "https:evil.example",
    "http:evil.example/admin",
    "https:127.0.0.1",
    "https&#58;evil.example",
    "https&colon;evil.example",
    "https:///evil.example",
    "http:///evil.example",
    "https:\\\\evil.example",
    "https://\\evil.example",
    "https://@evil.example/",
    "https://:@evil.example/",
    "http://@evil.example/path",
    "https://evil.example\\@good.example/",
    "https://good.example\\@evil.example/",
    "https://evil.example/%00",
    "https://evil.example/&#x00;foo",
    "https://evil.example/&#0;foo",
    "https:evil.example/foo",
  ];

  for (const raw of badUrls) {
    assert.equal(md.safeHttpUrl(raw, ""), "", `markdown-core safeHttpUrl must block: ${raw}`);
    assert.equal(soc.safeHttpUrl(raw), "", `social-ui safeHttpUrl must block: ${raw}`);
    assert.equal(appSan.safeHttpUrl(raw, ""), "", `app.js safeHttpUrl must block: ${raw}`);
    assert.equal(grantsSan.safeHttpUrl(raw, ""), "", `grants.js safeHttpUrl must block: ${raw}`);
    assert.equal(discordSan.safeHttpUrl(raw, ""), "", `discord.js safeHttpUrl must block: ${raw}`);
    assert.equal(oneSan.safeHttpUrl(raw, ""), "", `one.js safeHttpUrl must block: ${raw}`);
    assert.equal(md.safeMediaUrl(raw), "", `markdown-core safeMediaUrl must block: ${raw}`);
    assert.equal(soc.safeMediaUrl(raw), "", `social-ui safeMediaUrl must block: ${raw}`);
    assert.equal(appSan.safeMediaUrl(raw, ""), "", `app.js safeMediaUrl must block: ${raw}`);
  }

  assert.equal(md.safeHttpUrl("https://openaw.org/path?x=1"), "https://openaw.org/path?x=1");
  assert.equal(appSan.safeHttpUrl("https://openaw.org/path?x=1", ""), "https://openaw.org/path?x=1");
  assert.equal(grantsSan.safeHttpUrl("https://openaw.org/path?x=1", ""), "https://openaw.org/path?x=1");
  assert.equal(discordSan.safeHttpUrl("https://openaw.org/path?x=1", ""), "https://openaw.org/path?x=1");
  assert.equal(oneSan.safeHttpUrl("https://openaw.org/path?x=1", ""), "https://openaw.org/path?x=1");
  assert.equal(soc.safeHttpUrl("/api/media/med_123456"), "/api/media/med_123456");
  assert.equal(md.safeMediaUrl("/api/media/med_abc-123_XYZ"), "/api/media/med_abc-123_XYZ");
  assert.equal(soc.safeMediaUrl("/api/media/med_abc-123_XYZ"), "/api/media/med_abc-123_XYZ");
  assert.equal(appSan.safeMediaUrl("/api/media/med_abc-123_XYZ"), "/api/media/med_abc-123_XYZ");
  assert.equal(md.safeMediaUrl("http://insecure.example/img.png"), "");
  assert.equal(soc.safeMediaUrl("http://insecure.example/img.png"), "");
  assert.equal(appSan.safeMediaUrl("http://insecure.example/img.png"), "");
  assert.equal(soc.safeMediaUrl("/api/media/../secret"), "");

  const appTxt = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  assert.match(appTxt, /const shopHref = safeHttpUrl\(r\.shop_url, ""\);/);
  assert.doesNotMatch(appTxt, /shop_url\s*\|\|\s*""\)\s*\?\s*r\.shop_url/);
});

test("OAW-M4 Security: /app-sandbox.html rejects top-level self-postMessage when window.parent === window", async () => {
  const res = handleAppSandbox(new Request("http://127.0.0.1:8787/app-sandbox.html"));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /e\.source!==window\.parent\|\|e\.source===window/);
  assert.match(html, /parentOrigin&&window\.parent!==window/);

  const outerMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(outerMatch, "Expected outer bootstrap script in /app-sandbox.html");
  let written = false;
  let parentPosted = false;
  let msgHandler = null;
  const selfWin = {
    location: { origin: "http://127.0.0.1:8787" },
    addEventListener(ev, fn) {
      if (ev === "message") msgHandler = fn;
    },
    postMessage() {
      parentPosted = true;
    },
  };
  selfWin.parent = selfWin;
  vm.runInNewContext(outerMatch[1], {
    window: selfWin,
    document: { referrer: "", open() { written = true; }, write() {}, close() {} },
    URL,
  });
  assert.equal(parentPosted, false, "Top-level sandbox must not post ready signal to itself");
  assert.equal(typeof msgHandler, "function");
  msgHandler({
    source: selfWin,
    origin: "http://127.0.0.1:8787",
    data: { __openaw_render: 1, slug: "test-app", html: "<h1>pwned</h1>" },
  });
  assert.equal(written, false, "Top-level sandbox must ignore self-originated postMessage");
});

test("OAW-M4 Security: OpenAWMarkdown strips scripts, styles, inline handlers, and malicious links", () => {
  const md = loadMarkdownGlobal();
  const payloads = [
    '<script>alert(1)</script><img src=x onerror="alert(2)">',
    '<style>body{background:url(https://evil.test/x)}</style>',
    '[click me](&#106;avascript:alert(1))',
    '![xss](data:image/svg+xml;base64,PHN2Zz4=)',
    '<iframe src="https://evil.test"></iframe><svg onload="alert(1)"></svg>',
  ];
  for (const p of payloads) {
    const out = md.render(p);
    assert.doesNotMatch(out, /<script/i);
    assert.doesNotMatch(out, /<style/i);
    assert.doesNotMatch(out, /<iframe/i);
    assert.doesNotMatch(out, /<svg/i);
    assert.doesNotMatch(out, /<img/i);
    assert.doesNotMatch(out, /\sonerror\s*=|\sonload\s*=/i);
    assert.doesNotMatch(out, /href=["'][^"']*javascript:/i);
  }
});

test("OAW-M4 Security: Static hygiene — 0 inline event handlers, 0 third-party CDNs, 0 node: imports in worker, CSS-var-only spaces", () => {
  const srcFiles = [
    path.join(ROOT, "src/worker.js"),
    path.join(ROOT, "src/social/social-api.js"),
  ];
  for (const f of srcFiles) {
    const txt = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(txt, /['"]node:/, `${path.relative(ROOT, f)} must have 0 node:* imports`);
  }

  const inlineHtmlAttrRe = /<[a-z][^>]*\bon(click|load|error|change|submit|input|keydown|keyup|mouseover|focus|blur|toggle)\s*=/i;
  const htmlFiles = fs.readdirSync(path.join(ROOT, "public")).filter((n) => n.endsWith(".html"));
  for (const name of htmlFiles) {
    const txt = fs.readFileSync(path.join(ROOT, "public", name), "utf8");
    assert.doesNotMatch(txt, inlineHtmlAttrRe, `public/${name} must have 0 inline event handler attributes`);
  }
  const workerTxt = fs.readFileSync(path.join(ROOT, "src/worker.js"), "utf8");
  assert.doesNotMatch(workerTxt, inlineHtmlAttrRe, "src/worker.js HTML templates must have 0 inline event handler attributes");

  const cdnRe = /https?:\/\/(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|ajax\.googleapis\.com)/i;
  const pubFiles = fs.readdirSync(path.join(ROOT, "public")).filter((n) => n.endsWith(".html") || n.endsWith(".js") || n.endsWith(".css"));
  for (const name of pubFiles) {
    const txt = fs.readFileSync(path.join(ROOT, "public", name), "utf8");
    assert.doesNotMatch(txt, cdnRe, `public/${name} must have 0 third-party CDN URLs`);
  }

  const socTxt = fs.readFileSync(path.join(ROOT, "public/social-ui.js"), "utf8");
  assert.doesNotMatch(socTxt, /<style\b/i, "social-ui.js must inject zero <style> tags for Personal Spaces");
  assert.match(socTxt, /--space-accent:/);
  assert.match(socTxt, /--space-bg:/);
  assert.match(socTxt, /--space-surface:/);
  assert.match(socTxt, /--space-text:/);
  assert.match(socTxt, /--space-font:/);
});

test("OAW-M4 Security: Live server returns strict CSP and self_hosted offline config", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-m4-sec-"));
  let inst;
  try {
    inst = await startLocalServer({
      port: 0,
      sidecarPort: 0,
      dataDir: tmp,
      env: { SELF_HOSTED_OFFLINE: "1" },
    });
    const res = await fetch(`${inst.origin}/`);
    assert.equal(res.status, 200);
    const csp = res.headers.get("content-security-policy") || "";
    assert.match(csp, /script-src[^;]*'self'/i);
    assert.match(csp, /object-src\s+'none'/i);
    assert.match(csp, /frame-ancestors\s+'none'/i);
    assert.doesNotMatch(csp, /unsafe-inline.*script-src|script-src[^;]*unsafe-inline/i);

    const cfg = await (await fetch(`${inst.origin}/api/config`)).json();
    assert.equal(cfg.self_hosted, true);
    assert.ok(!cfg.turnstile_site_key, "Turnstile must stay disabled in self-hosted mode");
  } finally {
    if (inst) await inst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
