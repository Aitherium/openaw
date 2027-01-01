// node --test test/logout-force-reauth.test.mjs
// P0 security & launch-blocker regressions:
// 1. POST /auth/logout clears local session, revokes D1 session + IdP tokens,
//    sets __Host-oaw_force_login=1, and redirects to IdP RP-initiated /oidc/logout.
// 2. Subsequent GET/POST /auth/aitherium/start with __Host-oaw_force_login=1
//    MUST pass prompt=login to /identity/oidc/authorize (cannot silently re-auth).
// 3. Public Ask search strips internal AitherWorldModel Surprise Assessment &
//    self-brand diagnostic sources on general web queries.
// 4. Public static pages contain zero "Perplexity killer", "Install on Your Servers",
//    or "$19 HomeOS Personal Living OS" contradictions.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startSelfHostServer } from "../src/selfhost-server.mjs";
import worker from "../src/worker.js";
import { isInternalDiagnosticSource } from "../src/a30-search-client.js";

const ROOT = path.resolve(import.meta.dirname, "..");

function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === "function") return res.headers.getSetCookie();
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

test("P0 Sign-Out: POST /auth/logout kills IdP session and forces prompt=login on next /auth/aitherium/start", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-logout-reauth-"));
  let srv = null;

  try {
    srv = await startSelfHostServer({
      host: "127.0.0.1",
      port: 0,
      dataDir,
      privateInstance: false,
    });
    const base = srv.baseUrl;

    // 1. Explicit logout must clear session cookie, set force-login marker, and redirect to IdP /oidc/logout
    const logoutRes = await fetch(`${base}/auth/logout`, {
      method: "POST",
      redirect: "manual",
      headers: {
        origin: base,
        cookie: "__Host-oaw_s=dummy_session_token_for_logout_test",
      },
    });
    assert.equal(logoutRes.status, 303, "POST /auth/logout must return 303");

    const endSessionLoc = new URL(logoutRes.headers.get("location") || "");
    assert.equal(
      endSessionLoc.origin + endSessionLoc.pathname,
      "https://idp.aitherium.com/identity/oidc/logout",
      "POST /auth/logout must redirect to RP-initiated IdP end_session endpoint",
    );
    assert.equal(endSessionLoc.searchParams.get("client_id"), "aionyn-openaw");
    assert.equal(endSessionLoc.searchParams.get("post_logout_redirect_uri"), `${base}/`);

    const cookies = getSetCookies(logoutRes);
    assert.ok(
      cookies.some((c) => c.startsWith("__Host-oaw_s=;") || c.includes("__Host-oaw_s=; Max-Age=0")),
      `expected cleared __Host-oaw_s cookie in ${JSON.stringify(cookies)}`,
    );
    assert.ok(
      cookies.some((c) => c.startsWith("__Host-oaw_force_login=1;")),
      `expected __Host-oaw_force_login=1 cookie in ${JSON.stringify(cookies)}`,
    );

    // 2. Next GET /auth/aitherium/start carrying the post-logout marker MUST pass prompt=login
    const nextGet = await fetch(`${base}/auth/aitherium/start?next=%2F`, {
      redirect: "manual",
      headers: { cookie: "__Host-oaw_force_login=1" },
    });
    assert.equal(nextGet.status, 303);
    const nextGetLoc = new URL(nextGet.headers.get("location") || "");
    assert.equal(nextGetLoc.pathname, "/identity/oidc/authorize");
    assert.equal(
      nextGetLoc.searchParams.get("prompt"),
      "login",
      "GET /auth/aitherium/start after explicit logout must enforce prompt=login",
    );

    // 3. Next POST /auth/aitherium/start (Sign In form) carrying the post-logout marker MUST pass prompt=login
    const nextPost = await fetch(`${base}/auth/aitherium/start`, {
      method: "POST",
      redirect: "manual",
      headers: {
        origin: base,
        "content-type": "application/x-www-form-urlencoded",
        cookie: "__Host-oaw_force_login=1",
      },
      body: "screen_hint=signin&next=%2F",
    });
    assert.equal(nextPost.status, 303);
    const nextPostLoc = new URL(nextPost.headers.get("location") || "");
    assert.equal(nextPostLoc.pathname, "/identity/oidc/authorize");
    assert.equal(
      nextPostLoc.searchParams.get("prompt"),
      "login",
      "POST /auth/aitherium/start after explicit logout must enforce prompt=login",
    );
  } finally {
    if (srv) await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("Ask search strips AitherWorldModel Surprise Assessment and internal aitherium.com results on shopping queries", async () => {
  assert.equal(
    isInternalDiagnosticSource({
      title: "AitherWorldModel Surprise Assessment (HIGH · score 0.87)",
      url: "https://a30.sh/health",
      domain: "worldmodel.aitherium",
      provider: "worldmodel_neurons",
    }, "best wireless headphones under 200"),
    true,
  );
  assert.equal(
    isInternalDiagnosticSource({
      title: "Internal Telemetry",
      url: "https://example.com/telemetry",
      domain: "worldmodel.aitherium",
    }, "best wireless headphones under 200"),
    true,
  );
  assert.equal(
    isInternalDiagnosticSource({
      title: "Wirecutter Best Wireless Headphones",
      url: "https://www.nytimes.com/wirecutter/reviews/best-wireless-headphones/",
      snippet: "Top picks for wireless headphones under $200.",
    }, "best wireless headphones under 200"),
    false,
  );

  // Verify upstream JSON fallback in worker.fetch strips internal diagnostic sources
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/api/search/query")) {
      return new Response(JSON.stringify({
        ok: true,
        query: "best wireless headphones under 200",
        answer: "Sony WH-CH720N and Soundcore Space Q45 are strong options under $200 [1].",
        results: [
          {
            title: "AitherWorldModel Surprise Assessment (LOW · score 0.21)",
            url: "https://a30.sh/health",
            domain: "worldmodel.aitherium",
            provider: "worldmodel_neurons",
            snippet: "Epistemic volatility band: low",
          },
          {
            title: "Aitherium Internal Portal",
            url: "https://aitherium.com/homeos",
            snippet: "Internal page that should not appear in shopping search.",
          },
          {
            title: "Best Wireless Headphones Under $200",
            url: "https://www.rtings.com/headphones/reviews/best/by-price/under-200",
            snippet: "Independent lab measurements for headphones under $200.",
          },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
  try {
    const env = {
      APP_ORIGIN: "https://www.openaw.org",
      API_ORIGIN: "https://api.aitherium.com",
      A30_SH_ORIGIN: "off",
      RL_WRITE: { async limit() { return { success: true }; } },
      RL_AUTH: { async limit() { return { success: true }; } },
      RL_MCP: { async limit() { return { success: true }; } },
    };
    const req = new Request("https://www.openaw.org/api/search", {
      method: "POST",
      headers: { origin: "https://www.openaw.org", "content-type": "application/json" },
      body: JSON.stringify({ query: "best wireless headphones under 200", use_cache: false }),
    });
    const res = await worker.fetch(req, env, { waitUntil() {} });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.results.length, 1);
    assert.equal(data.results[0].url, "https://www.rtings.com/headphones/reviews/best/by-price/under-200");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Launch copy guardrails: zero Perplexity killer, zero Install on Your Servers, zero HomeOS $19 contradiction", () => {
  const enterprise = fs.readFileSync(path.join(ROOT, "public/enterprise.html"), "utf8");
  const deck = fs.readFileSync(path.join(ROOT, "public/deck.html"), "utf8");
  const nixmas = fs.readFileSync(path.join(ROOT, "public/nixmas.html"), "utf8");
  const osWorkstation = fs.readFileSync(path.join(ROOT, "public/os-workstation.js"), "utf8");

  assert.doesNotMatch(enterprise, /Install on Your Servers/i);
  assert.match(enterprise, /Request access/i);
  assert.doesNotMatch(deck, /HomeOS Personal Living OS/i);
  assert.match(deck, /Hearth Pro Pack \(Optional Add-On\)/i);
  assert.doesNotMatch(nixmas, /Perplexity killer/i);
  assert.match(nixmas, /AI search that shows its sources/i);
  assert.doesNotMatch(osWorkstation, /Perplexity-Killer/i);
});
