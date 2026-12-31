import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import worker from "../src/worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, "..");

function makeEnv(extra = {}) {
  return {
    APP_ORIGIN: "https://www.openaw.org",
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        const rel = u.pathname === "/" ? "index.html" : u.pathname.replace(/^\/+/, "");
        const fp = path.join(APP_DIR, "public", rel);
        if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
          const ext = path.extname(fp).toLowerCase();
          const ct = ext === ".html" ? "text/html; charset=utf-8" : ext === ".js" ? "application/javascript" : "text/plain";
          return new Response(fs.readFileSync(fp), { status: 200, headers: { "content-type": ct } });
        }
        return new Response("Not found", { status: 404 });
      },
    },
    USER_WORKERS: {
      get(scriptName) {
        return {
          async fetch() {
            return new Response(`<!doctype html><html><body><h1>${scriptName}</h1></body></html>`, {
              status: 200,
              headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
            });
          },
        };
      },
    },
    ...extra,
  };
}

test("WFP /wfp/:scriptName/ returns COEP: credentialless + CORP: cross-origin without X-Frame-Options so COEP parent frames never block it", async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    new Request("https://www.openaw.org/wfp/oaw-occupysaas-demo/?t=12345"),
    env,
    { waitUntil() {} }
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-frame-options"), null, "X-Frame-Options must be absent on WFP responses");
  assert.equal(res.headers.get("cross-origin-embedder-policy"), "credentialless");
  assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.match(res.headers.get("content-security-policy") || "", /frame-ancestors 'self' https:\/\/www\.openaw\.org https:\/\/openaw\.org/);
});

test("Embedded routes (/one?embed=1, /feed?embed=1) preserve COEP: credentialless + CORP: cross-origin", async () => {
  const env = makeEnv();
  for (const p of ["/one?embed=1", "/feed?embed=1"]) {
    const res = await worker.fetch(new Request(`https://www.openaw.org${p}`), env, { waitUntil() {} });
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get("x-frame-options"), null, `${p} XFO`);
    assert.equal(res.headers.get("cross-origin-embedder-policy"), "credentialless", `${p} COEP`);
    assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin", `${p} CORP`);
  }
});

test("workspace-3pane.js sandboxed WFP iframes carry credentialless attribute", () => {
  const src = fs.readFileSync(path.join(APP_DIR, "public", "workspace-3pane.js"), "utf8");
  assert.match(src, /sandbox="allow-scripts allow-forms" credentialless src="' \+ esc\(wfpSrc\)/);
  assert.match(src, /src="' \+ esc\(previewUrl\) \+ '" sandbox="allow-scripts allow-forms" credentialless/);
});
