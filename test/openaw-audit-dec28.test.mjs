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
  assert.match(pane, /Nothing was sent to (?:openAW cloud|Aitherium Cloud)/i);
  assert.match(pane, /if \(state\.compute === "local"\)/);
  assert.match(pane, /Ran on (?:openAW cloud|Aitherium Cloud)/);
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
  assert.match(pane, /uprize\.aitherium\.com/);
  assert.match(osJs, /Hosted web preview \(uprize\.aitherium\.com\)/);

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

  // 11. Antigravity condensed persistent chat bar + clean left sidebar nav & Monitor 2 Feed/Messages + filtered starter tasks
  const wbJs = fs.readFileSync(path.join(PUBLIC, "workbench.js"), "utf8");
  assert.match(wbJs, /kind:\s*"feed",\s*title:\s*"Feed"/);
  assert.match(wbJs, /kind:\s*"messenger",\s*title:\s*"Messages"/);
  assert.match(appJs, /<span class="snav-name">Workspaces<\/span>/);
  assert.match(appJs, /<span class="snav-(?:name|tree-lbl)">Plugins<\/span>/);
  assert.match(appJs, /<span class="snav-(?:name|tree-lbl)">Remote Control<\/span>/);
  assert.match(pane, /id="oaw3AddPop"/);
  assert.match(pane, /id="oaw3ModePop"/);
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

test("12. Gate 2 M1 regression: sandbox opaque origin handshake, fast-path artifact reveal, breakpoints, Space routing, & zero seafoam-teal", () => {
  const ws3 = fs.readFileSync(path.join(PUBLIC, "workspace-3pane.js"), "utf8");
  assert.match(ws3, /__openaw_sandbox_ready === 1 && ev\.source === \(document\.getElementById\("oaw3ArtSandbox"\) \|\| \{\}\)\.contentWindow && \(ev\.origin === "null" \|\| ev\.origin === window\.location\.origin\)/);
  assert.match(ws3, /fr\.contentWindow\.postMessage\(\{\s*__openaw_render:\s*1[\s\S]*?\},\s*"\*"\s*\)/);
  assert.match(ws3, /maybeAutoRevealArtifactFromMsg\(fastObj,\s*q\)/);
  assert.match(ws3, />Open awnix</);
  assert.doesNotMatch(ws3, />Open awnix Linux 7</);
  const osJs2 = fs.readFileSync(path.join(PUBLIC, "os-workstation.js"), "utf8");
  assert.match(osJs2, /text:\s*">_ awnix"/);
  assert.doesNotMatch(osJs2, />_ awnix Linux 7/);

  const appJs = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  assert.doesNotMatch(appJs, /Explore Spaces/);
  assert.doesNotMatch(appJs, /snav-cta-apps|Space Apps/);
  assert.doesNotMatch(appJs, /New Free Space/);
  assert.match(appJs, /window\.OpenAW3Pane\.openWorkspaceOs/);

  const appCss = fs.readFileSync(path.join(PUBLIC, "app.css"), "utf8");
  assert.match(appCss, /@media \(min-width:\s*900px\)/);
  assert.match(appCss, /\.drawer:not\(:hover\)\s+\.snav-ch-list/);
  assert.match(appCss, /\.drawer:not\(:hover\)\s+#channels/);

  const hdr = fs.readFileSync(path.join(PUBLIC, "_headers"), "utf8");
  const unkernelJs = fs.readFileSync(path.join(ROOT, "src", "unkernel-edge.js"), "utf8");
  assert.match(hdr, /sha256-g0678YNcvzB1JV91X8xJ9KPB78vwp3\+enKLkAw6KVpg=/);
  assert.match(hdr, /'sha256-WJ5nu2ihX41J\+gYpRDg7EwiwXxhk0l5CvpONkXO0QPs=' https:\/\/static\.cloudflareinsights\.com/);
  assert.match(unkernelJs, /'sha256-WJ5nu2ihX41J\+gYpRDg7EwiwXxhk0l5CvpONkXO0QPs=' https:\/\/static\.cloudflareinsights\.com/);

  const bannedAssets = [
    "app.css",
    "files-vault.css",
    "discord.css",
    "gigs.css",
    "partners.css",
    "social-ui.css",
    "os-workstation.js",
    "workspace-3pane.js",
    "logos/aitherbrowser.svg",
    "logos/aithercanvas.svg",
    "logos/shadowbroker.svg",
    "logos/taxdesk.svg",
  ];
  for (const rel of bannedAssets) {
    const body = fs.readFileSync(path.join(PUBLIC, rel), "utf8");
    assert.doesNotMatch(body, /#4cc3a3|#4fd8dc|#5ec9cc|#0b7a83|#a8faff|#00e5ff|#7adde0|#22d3ee|#2dd4bf|#1f6f5c|#2e9e6b|#34d399|#15803d|#17683b|#3fb950|#22c55e|#16a34a/i, `Banned teal/green hex in ${rel}`);
    assert.doesNotMatch(body, /rgba\(\s*76\s*,\s*195\s*,\s*163/i, `Banned seafoam rgba in ${rel}`);
  }
  const themesCss = fs.readFileSync(path.join(PUBLIC, "openaw-themes.css"), "utf8");
  assert.doesNotMatch(themesCss, /--ok:\s*(?:#34D399|#15803D)/i, "Default --ok in openaw-themes.css must be Electric Blue");
  assert.doesNotMatch(themesCss, /#4cc3a3|#4fd8dc|#5ec9cc|#0b7a83|#a8faff|#00e5ff|#7adde0|#22d3ee|#2dd4bf/i, "Banned teal/cyan hex in openaw-themes.css");
});

test("13. Space social navigation, s/<slug> dock link, mini-composer bottom clearance, & UprizeOS CORS + postMessage AI bridge", async () => {
  const appJs = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
  const osJs = fs.readFileSync(path.join(PUBLIC, "os-workstation.js"), "utf8");
  const ws3 = fs.readFileSync(path.join(PUBLIC, "workspace-3pane.js"), "utf8");
  const appCss = fs.readFileSync(path.join(PUBLIC, "app.css"), "utf8");

  assert.match(appJs, /function switchProject\(n\)\{\s*state\.project=n;[\s\S]*?state\.channel="updates";[\s\S]*?state\.view="channel";[\s\S]*?renderAll\(\);/);
  assert.match(appJs, /onOpenSpaceFeed:/);
  assert.match(appJs, /mountWorkspacePanel:/);
  assert.match(osJs, /onOpenSpaceFeed\(state\.activeSlug\)/);
  assert.match(osJs, /ev\.data\.type === "openaw:ai_generate"/);
  assert.match(osJs, /type:\s*"openaw:ai_result"/);
  assert.match(osJs, /ev\.data\.type === "openaw:workspace_fetch"/);
  assert.match(osJs, /ev\.data\.type === "openaw:open_workspace_tab"/);
  assert.match(osJs, /ALLOWED_HOST_TABS\[reqTab\]/);
  assert.match(osJs, /openTabById/);
  assert.match(ws3, /function openTabById/);
  assert.match(ws3, /openTabById:\s*openTabById/);
  assert.match(ws3, /openaw\.3pane_tabs_v1/);
  assert.match(ws3, /tl\._lastTabsHtml/);
  assert.match(ws3, /state\.mountedPanelKey = panelKey;\s*panelHost\._oawPanelSeq/);
  assert.match(appJs, /hostEl\._oawPanelSeq/);
  assert.match(appJs, /opts\.silent/);
  assert.match(osJs, /type:\s*"openaw:workspace_fetch_result"/);
  assert.match(osJs, /credentials:\s*"include"/);
  assert.match(osJs, /X-OpenAW-CSRF/);
  assert.match(osJs, /2e\|2f\|5c\|00/);
  assert.match(osJs, /ev\.data\.type === "uprize:tier_changed"/);
  assert.match(osJs, /state\.lastUserTierSwitchAt = Date\.now\(\)/);
  assert.match(osJs, /Date\.now\(\) - \(state\.lastUserTierSwitchAt \|\| 0\) < 1500/);
  assert.doesNotMatch(osJs, /function onTierChangedEv\([\s\S]*?renderEmbBar\(\);\s*syncUprizeFrameState\(embOsFrame\);/);
  assert.match(osJs, /function themeForUprizeTier/);
  assert.match(osJs, /if \(t === "homeos"\) return "hearth"/);
  assert.match(osJs, /text:\s*"Home"[\s\S]*?selectOsTier\("homeos"\)/);
  assert.match(osJs, /text:\s*"Dev"[\s\S]*?selectOsTier\("aitheros"\)/);
  assert.match(osJs, /text:\s*"Work"[\s\S]*?selectOsTier\("uprizeos"\)/);
  assert.match(osJs, /text:\s*"FAIRIES"[\s\S]*?selectOsTier\("fairies"\)/);
  assert.match(osJs, /https:\/\/uprize\.aitherium\.com\/hearth\/\?/);
  assert.match(osJs, /qs\.set\("shell", "hearth"\)/);
  assert.match(osJs, /qs\.set\("shell", "aitheros"\)/);
  assert.match(osJs, /data-os-surface/);
  assert.match(osJs, /function defaultTierForWorkspace/);
  assert.match(osJs, /uqs\.get\("os"\)\s*\|\|\s*uqs\.get\("tier"\)/);
  assert.match(ws3, /data-os-tier/);
  assert.match(ws3, /function parseOsDeepLinkTier/);
  assert.match(ws3, /raw === "fairies"[\s\S]*?return "fairies"/);
  assert.match(ws3, /function openInstallModal/);
  assert.match(ws3, /Tier 4 Spatial OS/);
  assert.match(ws3, /data-3tab="OpenAWFeed"/);
  assert.match(ws3, /irm goodbyewindows\.sh \| iex/);
  assert.match(ws3, /pip install awdk && adk onboard --quick/);
  assert.match(ws3, /href="\/linux"/);
  assert.doesNotMatch(ws3, /https:\/\/(?:www\.)?(?:aitherium\.com|openaw\.org)\/downloads/);
  assert.doesNotMatch(ws3, /href="https:\/\/aith\.cloud"/);
  assert.doesNotMatch(ws3, /href="https:\/\/aitherium\.com\/shop"/);
  assert.match(appJs, /openinstallmodal/);
  assert.match(ws3, /body\.oaw3-gask-on #main\{padding-bottom:108px !important\}/);
  assert.match(ws3, /body\.oaw3-gask-on \.oaw-p5-page,body\.oaw3-gask-on \.mbody,body\.oaw3-gask-on \.feed-list\{padding-bottom:116px !important\}/);
  assert.match(ws3, /data-3tab="ws:__hydra_ops__"/);
  assert.match(ws3, /data-3tab="ws:__servidora__"/);
  assert.match(ws3, /data-3tab="ws:__greetwell__"/);
  assert.match(ws3, /data-3tab="ws:__datawell__"/);
  assert.match(ws3, /data-3tab="ws:__crm__"/);
  assert.match(ws3, /data-3tab="ws:__gidora__"/);
  assert.match(ws3, /data-3tab="ws:__tasks__"/);
  assert.match(ws3, /data-3createagent="1"/);
  assert.match(ws3, /href="\/docs\/agents"/);
  assert.match(appCss, /\.oaw-p5-page\{[^}]*padding:28px 24px 116px/);

  const aiEnv = {
    APP_ORIGIN: "https://www.openaw.org",
    AI: {
      async run(_model, input) {
        assert.ok(Array.isArray(input.messages));
        return { response: "Top brief synthesized cleanly from openAW cloud." };
      }
    }
  };

  for (const ep of ["/api/search", "/api/ask"]) {
    const preOk = await worker.fetch(new Request(`https://www.openaw.org${ep}`, {
      method: "OPTIONS",
      headers: { origin: "https://uprize.aitherium.com" }
    }), aiEnv, {});
    assert.equal(preOk.status, 204);
    assert.equal(preOk.headers.get("access-control-allow-origin"), "https://uprize.aitherium.com");
    assert.equal(preOk.headers.get("access-control-allow-credentials"), "true");
    assert.equal(preOk.headers.get("cross-origin-resource-policy"), "cross-origin");

    const preBad = await worker.fetch(new Request(`https://www.openaw.org${ep}`, {
      method: "OPTIONS",
      headers: { origin: "https://evil.example" }
    }), aiEnv, {});
    assert.equal(preBad.status, 204);
    assert.equal(preBad.headers.get("access-control-allow-origin"), null);
  }

  const askOk = await worker.fetch(new Request("https://www.openaw.org/api/ask", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://uprize.aitherium.com",
      "x-openaw-csrf": "1"
    },
    body: JSON.stringify({ prompt: "Summarize my reading digest", needWebSearch: false })
  }), aiEnv, {});
  assert.equal(askOk.status, 200);
  assert.equal(askOk.headers.get("access-control-allow-origin"), "https://uprize.aitherium.com");
  const askData = await askOk.json();
  assert.equal(askData.ok, true);
  assert.match(askData.text, /Top brief synthesized/i);

  const searchOk = await worker.fetch(new Request("https://www.openaw.org/api/search", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://uprize.aitherium.com",
      "x-openaw-csrf": "1"
    },
    body: JSON.stringify({ query: "Say hello", max_results: 4, synthesize: true })
  }), aiEnv, {});
  assert.equal(searchOk.status, 200);
  assert.equal(searchOk.headers.get("access-control-allow-origin"), "https://uprize.aitherium.com");

  const askEvil = await worker.fetch(new Request("https://www.openaw.org/api/ask", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://evil.example",
      "x-openaw-csrf": "1"
    },
    body: JSON.stringify({ prompt: "Summarize" })
  }), aiEnv, {});
  assert.equal(askEvil.status, 403);
  assert.equal(askEvil.headers.get("access-control-allow-origin"), null);
});
