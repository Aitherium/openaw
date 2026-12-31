// node --test test/noncommercial-cutoff.test.mjs
// End-to-end verification of the openaw.org non-commercial money cutoff:
//   - 301 redirects for all commercial web pages (+ .html variants & opencopilot.dev & plutus-* hosts)
//   - 410 Gone JSON with code="moved_to_aitherium" + moved_to for all commercial APIs
//   - Free-only (price_cents === 0) /api/store/apps + GET /api/store/installed + DELETE /api/store/installed/:slug
//   - Zero wallet/gigs/plutus MCP tools or OpenAPI paths
//   - Zero prices / commercial CTAs in openAW public UI bundles

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import worker from "../src/worker.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const ORIGIN = "https://www.openaw.org";
const BASE_ENV = { APP_ORIGIN: ORIGIN };
const CTX = { waitUntil() {} };

test("Non-commercial cutoff: all commercial page routes redirect 301 off openaw.org", async () => {
  const expectedRedirects = [
    ["/store", "https://shop.aitherium.com/store"],
    ["/store/", "https://shop.aitherium.com/store"],
    ["/store.html", "https://shop.aitherium.com/store"],
    ["/shop", "https://shop.aitherium.com/store"],
    ["/shop/", "https://shop.aitherium.com/store"],
    ["/taxdesk", "https://shop.aitherium.com/store"],
    ["/taxdesk/", "https://shop.aitherium.com/store"],
    ["/taxdesk.html", "https://shop.aitherium.com/store"],
    ["/pro", "https://shop.aitherium.com/pass"],
    ["/pro/", "https://shop.aitherium.com/pass"],
    ["/pro.html", "https://shop.aitherium.com/pass"],
    ["/pass", "https://shop.aitherium.com/pass"],
    ["/pass/", "https://shop.aitherium.com/pass"],
    ["/pricing", "https://shop.aitherium.com/pass"],
    ["/pricing/", "https://shop.aitherium.com/pass"],
    ["/core", "https://shop.aitherium.com/pass"],
    ["/core/", "https://shop.aitherium.com/pass"],
    ["/core.html", "https://shop.aitherium.com/pass"],
    ["/wallet", "https://aionyn.com/"],
    ["/wallet/", "https://aionyn.com/"],
    ["/wallet.html", "https://aionyn.com/"],
    ["/plutus", "https://plutus.aitherium.com/"],
    ["/plutus/", "https://plutus.aitherium.com/"],
    ["/plutus.html", "https://plutus.aitherium.com/"],
    ["/gigs", "https://app.aitherium.com/build"],
    ["/gigs/", "https://app.aitherium.com/build"],
    ["/gigs.html", "https://app.aitherium.com/build"],
    ["/gtm", "https://a30.sh/workforce"],
    ["/gtm/", "https://a30.sh/workforce"],
    ["/gtm.html", "https://a30.sh/workforce"],
    ["/headless-crm", "https://a30.sh/workforce"],
    ["/headless-crm/", "https://a30.sh/workforce"],
    ["/business", "https://aitherium.com/business/"],
    ["/business/", "https://aitherium.com/business/"],
    ["/business.html", "https://aitherium.com/business/"],
    ["/partners", "https://developer.aitherium.com/partners"],
    ["/partners/", "https://developer.aitherium.com/partners"],
    ["/partners.html", "https://developer.aitherium.com/partners"],
  ];

  for (const [routePath, target] of expectedRedirects) {
    const res = await worker.fetch(new Request(`${ORIGIN}${routePath}`), BASE_ENV, CTX);
    assert.equal(res.status, 301, `GET ${routePath} must return 301`);
    assert.equal(res.headers.get("location"), target, `GET ${routePath} must redirect to ${target}`);
  }

  for (const p of ["/pricing", "/buy", "/pro"]) {
    const res = await worker.fetch(new Request(`https://opencopilot.dev${p}`), BASE_ENV, CTX);
    assert.equal(res.status, 301, `opencopilot.dev${p} must return 301`);
    assert.equal(res.headers.get("location"), "https://shop.aitherium.com/pass");
  }

  // Plutus tenant hosts are never proxied by openaw.org
  for (const host of ["plutus-demo.a30.run", "plutus-demo.openaw.org"]) {
    const res = await worker.fetch(new Request(`https://${host}/`), {
      ...BASE_ENV,
      __PLUTUS_FETCH: async () => {
        throw new Error("must never proxy Plutus");
      },
    }, CTX);
    assert.equal(res.status, 301, `${host} must redirect 301`);
    assert.equal(res.headers.get("location"), "https://plutus.aitherium.com/");
  }
});

test("Non-commercial cutoff: all commercial API routes return 410 Gone JSON with moved_to_aitherium", async () => {
  const goneRoutes = [
    ["GET", "/api/wallet"],
    ["GET", "/api/wallet/ledger"],
    ["GET", "/api/gigs"],
    ["GET", "/api/gigs/config"],
    ["GET", "/api/plutus/manifest"],
    ["GET", "/api/plutus/workspaces"],
    ["GET", "/api/taxdesk/status"],
    ["POST", "/api/v1/cloud/checkout"],
    ["GET", "/api/shop-catalog"],
    ["GET", "/api/billing/status"],
    ["POST", "/api/stripe/checkout"],
    ["POST", "/api/checkout/session"],
    ["POST", "/api/webhooks/stripe"],
    ["POST", "/api/webhooks/aithershop"],
    ["GET", "/api/partners/kit"],
    ["POST", "/api/partners/apply"],
    ["GET", "/api/business/manifest"],
    ["POST", "/api/store/checkout"],
    ["GET", "/api/store/orders"],
    ["POST", "/api/store/webhooks/stripe"],
    ["POST", "/api/store/purchase-requests"],
    ["POST", "/api/store/sellers/submit"],
    ["GET", "/api/store/payouts"],
    ["GET", "/api/studio/plans"],
    ["GET", "/api/studio/marketplace"],
    ["POST", "/api/studio/funnel"],
    ["GET", "/api/studio/revenue"],
    ["POST", "/api/studio/webhooks/aithershop"],
  ];

  for (const [method, routePath] of goneRoutes) {
    const res = await worker.fetch(
      new Request(`${ORIGIN}${routePath}`, {
        method,
        headers: { "content-type": "application/json" },
        body: method === "POST" ? "{}" : undefined,
      }),
      BASE_ENV,
      CTX,
    );
    assert.equal(res.status, 410, `${method} ${routePath} must return 410 Gone`);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "moved_to_aitherium", `${method} ${routePath} error.code must be moved_to_aitherium`);
    assert.match(body.error.moved_to || "", /^https:\/\//, `${method} ${routePath} must include https moved_to`);
  }
});

test("Non-commercial cutoff: /api/store/apps is strictly free (price_cents === 0), OpenAPI & MCP exclude wallet/gigs/plutus", async () => {
  const appsRes = await worker.fetch(new Request(`${ORIGIN}/api/store/apps`), BASE_ENV, CTX);
  assert.equal(appsRes.status, 200);
  const appsBody = await appsRes.json();
  assert.equal(appsBody.ok, true);
  assert.ok(Array.isArray(appsBody.apps) && appsBody.apps.length >= 5, "Must still serve free open-source apps");
  for (const app of appsBody.apps) {
    assert.equal(Number(app.price_cents || 0), 0, `App ${app.slug} must have price_cents === 0`);
    assert.equal(app.price_label, "Free", `App ${app.slug} must have price_label Free`);
    const appText = [app.name, app.tagline, app.price_label, ...(Array.isArray(app.does) ? app.does : [])].join(" ");
    assert.doesNotMatch(appText, /\$\d/, `Free app ${app.slug} copy must contain zero dollar prices`);
  }

  const oaRes = await worker.fetch(new Request(`${ORIGIN}/api/openapi.json`), BASE_ENV, CTX);
  assert.equal(oaRes.status, 200);
  const oa = await oaRes.json();
  for (const p of Object.keys(oa.paths || {})) {
    assert.equal(/^\/api\/(wallet|gigs|plutus|partners)/.test(p), false, `OpenAPI must not include ${p}`);
  }
  const mcpToolNames = (oa["x-mcp"] && Array.isArray(oa["x-mcp"].tools) ? oa["x-mcp"].tools : []).map((t) => t.name);
  assert.equal(mcpToolNames.some((n) => /wallet|gigs|plutus/i.test(n)), false, "OpenAPI x-mcp must not expose wallet/gigs/plutus tools");
});

test("Non-commercial cutoff: public UI bundles have zero prices, zero paid CTAs, and zero commercial links", () => {
  const uiFiles = [
    "public/index.html",
    "public/app.js",
    "public/workspace-3pane.js",
    "public/workspace-hub.js",
    "public/os-workstation.js",
    "public/social-ui.js",
  ];
  const forbiddenPatterns = [
    /\$20\/mo/i,
    /\$29\/mo/i,
    /\$199\b/i,
    /\$1\/piece/i,
    /\$0\b/i,
    /Aither Pass/i,
    /Solo Pro/i,
    /href="\/store/i,
    /href="\/pro"/i,
    /href="\/wallet"/i,
    /href="\/gigs"/i,
    /href="\/plutus"/i,
    /href="\/gtm"/i,
    /href="\/partners"/i,
    /href="\/core"/i,
    /href="\/business"/i,
    /studio-commerce\.js/i,
  ];
  for (const rel of uiFiles) {
    const content = readFileSync(path.join(ROOT, rel), "utf8");
    for (const pat of forbiddenPatterns) {
      assert.doesNotMatch(content, pat, `${rel} must not match forbidden commercial pattern ${pat}`);
    }
  }
});

test("GTM surfaces, docs, and public/data catalogs have zero 301 commercial links and zero retired local models", () => {
  const gtmPanel = readFileSync(path.join(ROOT, "public/gtm-panel.js"), "utf8");
  for (const badHref of [/href:\s*["']\/gtm/i, /href:\s*["']\/pro/i, /href:\s*["']\/business/i, /href:\s*["']\/store/i]) {
    assert.doesNotMatch(gtmPanel, badHref, `public/gtm-panel.js must not link to 301 commercial route ${badHref}`);
  }

  const gtmHtml = readFileSync(path.join(ROOT, "public/gtm.html"), "utf8");
  for (const badHref of [/href="\/pro(?:#[^"]*)?"/i, /href="\/business"/i, /href="\/gtm"/i]) {
    assert.doesNotMatch(gtmHtml, badHref, `public/gtm.html must not link to 301 route ${badHref}`);
  }
  assert.match(gtmHtml, /role="tab"\s+aria-selected="true"/, "public/gtm.html tablists must expose role=tab and aria-selected");
  const gtmLdMatch = gtmHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(gtmLdMatch, "public/gtm.html must include valid Schema.org JSON-LD");
  assert.equal(JSON.parse(gtmLdMatch[1])["@type"], "SoftwareApplication");

  const retiredPatterns = [
    /deepseek-v4(?:\.1)?-flash(?:-pool)?/i,
    /DeepSeek\s+V4-Flash/i,
    /AitherZeal\s*35B\s*v2\.2/i,
    /aitherapex-284b/i,
  ];
  const auditedFiles = [
    "public/data/mcp-catalog.json",
    "public/data/bricks-catalog.json",
    "public/data/shop-catalog.json",
    "public/nixmas.html",
    "public/nixmas.js",
    "public/gtm.html",
    "public/gtm.js",
    "public/gtm-panel.js",
    "docs/DEVELOPERS.md",
    "tools/build-og-assets.py",
  ];
  for (const rel of auditedFiles) {
    const text = readFileSync(path.join(ROOT, rel), "utf8");
    for (const pat of retiredPatterns) {
      assert.doesNotMatch(text, pat, `${rel} must not advertise retired model pattern ${pat}`);
    }
  }
});
