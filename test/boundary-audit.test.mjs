// node --test test/boundary-audit.test.mjs
// Real SQLite D1 boundary audit for openAW auth routes, internal redirects,
// /wallet unified Obsidian theme, and zero hard 302 redirects to shop.aitherium.com.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startSelfHostServer } from "../src/selfhost-server.mjs";
import worker from "../src/worker.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("openAW boundary audit: GET/HEAD/POST /auth/aitherium/start, /login, /shop, /wallet, and zero hard 302 to shop.aitherium.com", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-boundary-audit-"));
  let srv = null;

  try {
    srv = await startSelfHostServer({
      host: "127.0.0.1",
      port: 0,
      dataDir,
      privateInstance: false,
    });
    const base = srv.baseUrl;

    // 1. GET /auth/aitherium/start (with and without relative next) -> 303 to OIDC authorize with PKCE + state cookie
    const getStart = await fetch(`${base}/auth/aitherium/start?next=${encodeURIComponent("/store?app=aither-pass")}`, {
      redirect: "manual",
    });
    assert.equal(getStart.status, 303, "GET /auth/aitherium/start must return 303 (not 404)");
    const loc = new URL(getStart.headers.get("location") || "");
    assert.equal(loc.pathname, "/identity/oidc/authorize");
    assert.equal(loc.searchParams.get("client_id"), "aionyn-openaw");
    assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
    assert.ok((loc.searchParams.get("state") || "").length >= 20, "OIDC state must be minted");
    const setCookie = getStart.headers.get("set-cookie") || "";
    assert.match(setCookie, /__Host-oaw_oauth=/, "OIDC state+PKCE cookie must be set");
    const cookieVal = setCookie.split(";")[0].split("=")[1] || "";
    const parts = cookieVal.split(".");
    assert.equal(parts.length, 4, "valid relative next path must be encoded into OIDC state cookie");
    const pad = "=".repeat((4 - (parts[3].length % 4)) % 4);
    const decodedNext = Buffer.from(parts[3].replace(/-/g, "+").replace(/_/g, "/") + pad, "base64").toString("utf8");
    assert.equal(decodedNext, "/store?app=aither-pass");

    // 1b. Open-redirect protection: external next URLs must be rejected (not encoded into cookie)
    for (const evil of ["https://evil.example/phish", "//evil.example/phish", "/\\evil.example"]) {
      const evilRes = await fetch(`${base}/auth/aitherium/start?next=${encodeURIComponent(evil)}`, {
        redirect: "manual",
      });
      assert.equal(evilRes.status, 303);
      const evilCookie = (evilRes.headers.get("set-cookie") || "").split(";")[0].split("=")[1] || "";
      assert.equal(evilCookie.split(".").length, 3, `unsafe next=${evil} must not be stored in state cookie`);
    }

    // 1c. HEAD /auth/aitherium/start and trailing slash -> 303 (not 404)
    const headStart = await fetch(`${base}/auth/aitherium/start?next=%2Fstore`, {
      method: "HEAD",
      redirect: "manual",
    });
    assert.equal(headStart.status, 303, "HEAD /auth/aitherium/start must return 303 (not 404)");
    assert.match(headStart.headers.get("location") || "", /\/oidc\/authorize\?/);

    const slashStart = await fetch(`${base}/auth/aitherium/start/?next=%2Fstore`, {
      redirect: "manual",
    });
    assert.equal(slashStart.status, 303, "GET /auth/aitherium/start/ must return 303");

    // 1d. POST /auth/aitherium/start preserves age18 + terms attestation check for signup, allows attested signup & signin
    const postNoAttest = await fetch(`${base}/auth/aitherium/start`, {
      method: "POST",
      redirect: "manual",
      headers: { origin: base, "content-type": "application/x-www-form-urlencoded" },
      body: "screen_hint=signup&age18=yes",
    });
    assert.equal(postNoAttest.status, 303);
    assert.equal(postNoAttest.headers.get("location"), "/?signin_error=attestation_required");

    const postAttested = await fetch(`${base}/auth/aitherium/start`, {
      method: "POST",
      redirect: "manual",
      headers: { origin: base, "content-type": "application/x-www-form-urlencoded" },
      body: "screen_hint=signup&age18=yes&terms=yes&next=%2Fstore",
    });
    assert.equal(postAttested.status, 303);
    assert.match(postAttested.headers.get("location") || "", /\/oidc\/authorize\?.*screen_hint=signup/);

    const postSignin = await fetch(`${base}/auth/aitherium/start`, {
      method: "POST",
      redirect: "manual",
      headers: { origin: base, "content-type": "application/x-www-form-urlencoded" },
      body: "screen_hint=signin&next=%2Fstore",
    });
    assert.equal(postSignin.status, 303);
    assert.match(postSignin.headers.get("location") || "", /\/oidc\/authorize\?/);

    // 2. Clean redirects: GET/HEAD /login -> 302 /#signin; commercial /shop, /store, /wallet -> 301 off openaw.org
    const loginRes = await fetch(`${base}/login`, { redirect: "manual" });
    assert.equal(loginRes.status, 302, "GET /login must return 302");
    assert.equal(loginRes.headers.get("location"), "/#signin");

    const loginHead = await fetch(`${base}/login`, { method: "HEAD", redirect: "manual" });
    assert.equal(loginHead.status, 302, "HEAD /login must return 302");
    assert.equal(loginHead.headers.get("location"), "/#signin");

    const shopRes = await fetch(`${base}/shop`, { redirect: "manual" });
    assert.equal(shopRes.status, 301, "GET /shop must return 301");
    assert.equal(shopRes.headers.get("location"), "https://shop.aitherium.com/store");

    const shopQueryRes = await fetch(`${base}/shop?app=aither-pass`, { redirect: "manual" });
    assert.equal(shopQueryRes.status, 301, "GET /shop?app=aither-pass must return 301");
    assert.equal(shopQueryRes.headers.get("location"), "https://shop.aitherium.com/store");

    // 3. GET /wallet -> 301 to aionyn.com; /api/wallet -> 410 Gone moved_to_aitherium
    const walletRes = await fetch(`${base}/wallet`, { redirect: "manual" });
    assert.equal(walletRes.status, 301, "GET /wallet must return 301");
    assert.equal(walletRes.headers.get("location"), "https://aionyn.com/");

    const walletApiRes = await fetch(`${base}/api/wallet`);
    assert.equal(walletApiRes.status, 410, "GET /api/wallet must return 410 Gone");
    const walletApiJson = await walletApiRes.json();
    assert.equal(walletApiJson.error.code, "moved_to_aitherium");
    assert.equal(walletApiJson.error.moved_to, "https://aionyn.com/");

    // 4. copilot /pricing, /buy & /pro -> 301 to shop.aitherium.com/pass
    const copilotEnv = { DB: srv.db, APP_ORIGIN: "https://www.openaw.org" };
    for (const p of ["/pricing", "/buy", "/pro"]) {
      const r = await worker.fetch(new Request(`https://opencopilot.dev${p}`), copilotEnv, { waitUntil() {} });
      assert.equal(r.status, 301, `opencopilot.dev${p} must return 301`);
      assert.equal(r.headers.get("location"), "https://shop.aitherium.com/pass");
    }

    // 5. Worker-rendered SEO /p/<slug> page has data-theme="aither", zero commercial links (/store, /pro, /partners)
    await srv.db
      .prepare("INSERT OR IGNORE INTO projects (id, slug, name, description, visibility, join_policy) VALUES ('p_audit', 'boundary-space', 'Boundary Space', 'Test space', 'public', 'open')")
      .run();
    const seoRes = await fetch(`${base}/p/boundary-space`);
    assert.equal(seoRes.status, 200);
    const seoHtml = await seoRes.text();
    assert.match(seoHtml, /<html\s+lang="en"\s+data-theme="aither">/i);
    assert.doesNotMatch(seoHtml, /constellation-bar\.js/i);
    assert.doesNotMatch(seoHtml, /href="\/partners"/);
    assert.doesNotMatch(seoHtml, /href="\/store"/);
    assert.match(seoHtml, /href="\/one"/);

    // 7. public/store.js uses GET /auth/aitherium/start?next=... consistently
    const storeJs = fs.readFileSync(path.join(ROOT, "public", "store.js"), "utf8");
    const storeAuthMatches = storeJs.match(/\/auth\/aitherium\/start\?next=/g) || [];
    assert.ok(storeAuthMatches.length >= 4, "public/store.js must link to GET /auth/aitherium/start?next=...");
  } finally {
    if (srv) await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
