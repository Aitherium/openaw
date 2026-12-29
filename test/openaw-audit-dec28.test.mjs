import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import worker from "../src/worker.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC = path.join(ROOT, "public");

test("1. Ask conversational prompts ('Say hello') return a real written answer, never raw Wiktionary/markdown dumps", async () => {
  const aiEnv = {
    APP_ORIGIN: "https://www.openaw.org",
    AI: {
      async run(model, input) {
        assert.match(model, /llama/i);
        assert.ok(Array.isArray(input.messages));
        return { response: "Hello! Welcome to openAW — how can I help you today?" };
      }
    }
  };
  const req = new Request("https://www.openaw.org/api/search", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://www.openaw.org",
      "x-openaw-csrf": "1"
    },
    body: JSON.stringify({ query: "Say hello", max_results: 6, synthesize: true })
  });
  const res = await worker.fetch(req, aiEnv, {});
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.synthesized, true);
  assert.equal(data.conversational, true);
  assert.match(data.answer, /Hello/i);
  assert.doesNotMatch(data.answer, /wiktionary|##|\| --- \|/i);
  assert.deepEqual(data.results, []);
});

test("1b. Ask & Research factual queries synthesize clean prose via Workers AI without raw ## or | --- | markdown", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("api.aitherium.com")) {
      return new Response(JSON.stringify({ error: "search_unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json" }
      });
    }
    if (u.includes("search.parallel.ai")) {
      return new Response(
        JSON.stringify({
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  results: [
                    {
                      title: "## Local AI Agents Guide",
                      url: "https://example.org/local-agents",
                      snippet: "## Overview\n| Col | Val |\n| --- | --- |\nLocal AI agents run directly on user hardware with low latency."
                    }
                  ]
                })
              }
            ]
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
  };

  try {
    const aiEnv = {
      APP_ORIGIN: "https://www.openaw.org",
      AI: {
        async run(_model, input) {
          assert.ok(input.messages[1].content.includes("Local AI agents"));
          return {
            response: "Local AI agents execute directly on user hardware, offering low-latency private inference [1]."
          };
        }
      }
    };
    const req = new Request("https://www.openaw.org/api/research", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://www.openaw.org",
        "x-openaw-csrf": "1"
      },
      body: JSON.stringify({ query: "open source local AI agents", depth: "quick" })
    });
    const res = await worker.fetch(req, aiEnv, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.match(data.synthesis, /Local AI agents execute directly/);
    assert.doesNotMatch(data.synthesis, /##|\| --- \|/);
    assert.ok(Array.isArray(data.sources) && data.sources.length >= 1);
    assert.doesNotMatch(data.sources[0].snippet, /##|\| --- \|/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("2-10. workspace-3pane.js enforces fail-closed My own PC, honest People roles, honest Shared context, mobile topbar, tab overflow & CTA copy", () => {
  const pane = fs.readFileSync(path.join(PUBLIC, "workspace-3pane.js"), "utf8");
  const appJs = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const osJs = fs.readFileSync(path.join(PUBLIC, "os-workstation.js"), "utf8");

  // 2. Fail-closed My own PC: blocks cloud call and shows Connect your PC first
  assert.match(pane, /Connect your PC first/);
  assert.match(pane, /Nothing was sent to openAW cloud|nothing was sent to openAW cloud/i);
  assert.match(pane, /if \(state\.compute === "local"\)/);
  assert.match(pane, /Ran on openAW cloud/);
  assert.match(appJs, /Connect your PC first/);

  // 4. Guests must never appear as Owner in People tab
  assert.doesNotMatch(pane, /You \(Guest\)[^<]*<\/div><span[^>]*>Owner<\/span>/);
  assert.match(pane, /function formatWorkspaceRole/);
  assert.match(pane, /if \(!ctx \|\| !ctx\.signedIn\) return "Guest"/);
  assert.match(appJs, /wsRole:/);

  // 5. Shared context only rendered when d.context_used is actually present
  assert.match(pane, /Array\.isArray\(d\.context_used\)/);
  assert.doesNotMatch(pane, /Shared context: " \+ sharedFiles/);

  // 6. AitherOS Online honest runtime disclosure
  assert.match(pane, /Hosted web preview on <b>aitherium\.com\/os<\/b>/);
  assert.match(osJs, /Hosted web preview \(aitherium\.com\/os\)/);

  // 8. Phone top bar (< 640px) prevents truncation & Sign in wrapping
  assert.match(pane, /@media\(max-width:640px\)/);
  assert.match(pane, /\.oaw3-ws-title\{[^}]*min-width:64px/);
  assert.match(pane, /\.oaw3-btn\{[^}]*white-space:nowrap/);

  // 9. Right-side tab overflow indicator
  assert.match(pane, /function syncTabOverflowCue/);
  assert.match(pane, /oaw3-tl-wrap/);
  assert.match(pane, /has-more-right/);
  assert.match(pane, /oaw3-tl-more/);

  // 10. Free-questions exhausted CTA copy
  assert.match(pane, /Create a free account to keep asking/);
  assert.match(appJs, /Create a free account to keep asking/);

  // 11. Left menu Ask label & filtered starter tasks
  assert.match(appJs, /<span class="snav-name">Ask<\/span>/);
  assert.match(pane, /function isInternalCodePrTask/);
  assert.doesNotMatch(pane, /Wesyn/i);
});

test("7 & 11. AitherOne title input height, HTML accessibility (H1 + zero unlabeled inputs), mobile Business nav, and Cloudflare Insights CSP", () => {
  const oneCss = fs.readFileSync(path.join(PUBLIC, "one.css"), "utf8");
  assert.match(oneCss, /#inp-edit-title\s*\{[^}]*height:\s*44px/);
  assert.match(oneCss, /\.one-col\s*>\s*input,\s*\.one-col\s*>\s*select\s*\{\s*flex:\s*0\s+0\s+auto/);

  const pages = ["blogs.html", "business.html", "discord.html", "grants.html", "one.html"];
  for (const fn of pages) {
    const html = fs.readFileSync(path.join(PUBLIC, fn), "utf8");
    assert.match(html, /<h1\b/i, `${fn} must have a main <h1> heading`);
    for (const m of html.matchAll(/<(input|textarea|select)\b[^>]*>/gi)) {
      const tag = m[0];
      if (/type="hidden"/i.test(tag)) continue;
      const idM = /\bid="([^"]+)"/.exec(tag);
      const hasAria = /aria-label(ledby)?=/i.test(tag);
      const hasFor = Boolean(idM && new RegExp(`for="${idM[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`).test(html));
      const before = html.slice(Math.max(0, m.index - 260), m.index);
      const inLabel = before.lastIndexOf("<label") > before.lastIndexOf("</label>");
      assert.ok(hasAria || hasFor || inLabel, `Unlabeled form control in ${fn}: ${tag}`);
    }
  }

  const bizHtml = fs.readFileSync(path.join(PUBLIC, "business.html"), "utf8");
  const bizCss = fs.readFileSync(path.join(PUBLIC, "business.css"), "utf8");
  assert.match(bizHtml, /class="biz-mob-nav"/);
  assert.match(bizCss, /@media \(max-width: 820px\)/);

  const workerJs = fs.readFileSync(path.join(ROOT, "src", "worker.js"), "utf8");
  const headers = fs.readFileSync(path.join(PUBLIC, "_headers"), "utf8");
  assert.match(workerJs, /static\.cloudflareinsights\.com/);
  assert.match(headers, /static\.cloudflareinsights\.com/);
});
