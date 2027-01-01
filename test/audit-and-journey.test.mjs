import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("Audit #1 & #2 & #4 & #5 & #6 + Guided Workspace Journey + Dev Docs source contracts", () => {
  const worker = fs.readFileSync(path.join(ROOT, "src/worker.js"), "utf8");
  const socialApi = fs.readFileSync(path.join(ROOT, "src/social/social-api.js"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  const paneJs = fs.readFileSync(path.join(ROOT, "public/workspace-3pane.js"), "utf8");
  const socialUi = fs.readFileSync(path.join(ROOT, "public/social-ui.js"), "utf8");
  const linuxJs = fs.readFileSync(path.join(ROOT, "public/linux-os.js"), "utf8");
  const seoCss = fs.readFileSync(path.join(ROOT, "public/seo.css"), "utf8");
  const indexHtml = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
  const homeEntry = fs.readFileSync(path.join(ROOT, "public/home-entry.js"), "utf8");

  // Audit #1: Never synthesize github.com/<openaw_login> in threadPage HTML or JSON-LD
  assert.match(worker, /function resolveVerifiedGithubUrl/);
  assert.doesNotMatch(worker, /<a href="https:\/\/github\.com\/\$\{esc\(t\.login\)\}"/);
  assert.doesNotMatch(worker, /url:\s*`https:\/\/github\.com\/\$\{t\.login\}`/);
  assert.doesNotMatch(worker, /url:\s*`https:\/\/github\.com\/\$\{r\.login\}`/);

  // Audit #2: /api/projects/:slug/members requires auth; /api/profiles hides non-opted-in accounts signed out
  assert.match(worker, /if \(!user\) fail\(401, "auth_required", "Sign in to view workspace members"\)/);
  assert.match(worker, /mp\.user_id IS NOT NULL/);

  // Audit #3: Phone header below 440px hides Connect/Theme/DevDocs cleanly
  assert.match(paneJs, /@media\(max-width:440px\)/);
  assert.match(paneJs, /#oaw3ConnectBtn,\.oaw3-bar \[data-act='theme'\],\.oaw3-devdocs-link/);

  // Audit #4: /p/openaw hub page has About openAW (Aitherium, LLC, not a nonprofit) + latest updates
  assert.match(worker, /About openAW/);
  assert.match(worker, /Aitherium, LLC/);
  assert.match(worker, /not a nonprofit/);

  // Audit #5: home-entry.js imports match index.html versioned preloads + immutable cache header
  assert.match(indexHtml, /\/search-core\.js\?v=350f34be/);
  assert.match(homeEntry, /\.\/search-core\.js\?v=350f34be/);
  assert.match(homeEntry, /\.\/ecosystem-catalog\.js\?v=7cbe35ae/);
  assert.match(worker, /public, max-age=31536000, immutable/);

  // Audit #6: awnix second tab warns explicitly in Read-only mode
  assert.match(linuxJs, /Read-only mode: another awnix tab currently holds the persistent disk lock/);

  // /api/store/* CORS for uprize.aitherium.com
  assert.match(worker, /if \(p\.startsWith\("\/api\/store\/"\)\) \{\s*if \(m === "OPTIONS"\)/);
  assert.match(worker, /return withAiCors\(req, env, storeRes\)/);

  // Sitemap includes /developers, /start, /guard, /blogs and drops duplicate /connectors, /beam
  assert.match(worker, /<url><loc>\$\{origin\}\/developers<\/loc><\/url>/);
  assert.match(worker, /<url><loc>\$\{origin\}\/start<\/loc><\/url>/);
  assert.match(worker, /<url><loc>\$\{origin\}\/guard<\/loc><\/url>/);
  assert.match(worker, /<url><loc>\$\{origin\}\/blogs<\/loc><\/url>/);
  assert.doesNotMatch(worker, /<url><loc>\$\{origin\}\/connectors<\/loc><\/url>/);
  assert.doesNotMatch(worker, /<url><loc>\$\{origin\}\/beam<\/loc><\/url>/);

  // Contrast & Accessibility: #697287 lightened, role="tab" on feed sort, signed-out feed CTA, upcoming events filter
  assert.doesNotMatch(seoCss, /#697287/i);
  assert.match(socialUi, /role="tab"/);
  assert.match(socialUi, /Sign in to post/);
  assert.match(socialApi, /seenFeedKeys/);
  assert.match(socialApi, /upcomingOnly === "1"/);
  assert.match(socialApi, /project\.visibility !== "public" \|\| project\.group_kind === "family"/);
  assert.doesNotMatch(socialApi, /private=1/);
  assert.match(appJs, /type === "privatews"/);

  // Guided 4-Step Create Home / Space / World / Project -> Customize -> Invite Journey
  assert.match(appJs, /Create a Home, Space, or Workspace/);
  assert.match(appJs, /data-kind="world"/);
  assert.match(appJs, /data-kind="space"/);
  assert.match(appJs, /data-kind="project"/);
  assert.match(appJs, /data-kind="home"/);
  assert.match(appJs, /data-act="wizstep3"/);
  assert.match(appJs, /data-act="wiztier"/);
  assert.match(appJs, /data-act="wizapp"/);
  assert.match(appJs, /data-act="wiztab"/);
  assert.match(appJs, /data-act="readymintinv"/);
  assert.match(appJs, /data-act="copyreadymsg"/);
  assert.match(appJs, /\/api\/store\/install/);

  // Easy Developer Docs Discovery across top bar, + menu, and Docs view
  assert.match(appJs, /href="\/developers"[^>]*>.*Developers/);
  assert.match(paneJs, /href="\/developers"/);
  assert.match(paneJs, /Developer Docs &amp; API/);
  assert.match(paneJs, /if \(tab === "DevDocs"\)/);
  assert.match(worker, /X-Requested-With/, "CORS preflight must allow X-Requested-With for uprize.aitherium.com Store sync");

  // Wave 1: Lazy-load 8 heavy workspace panel scripts (saves ~1 MB raw off initial / load)
  assert.match(indexHtml, /<meta name="openaw-lazy-scripts" content='/);
  assert.doesNotMatch(indexHtml, /<script src="\/os-workstation\.js/);
  assert.doesNotMatch(indexHtml, /<script src="\/workspace-swarms\.js/);
  assert.doesNotMatch(indexHtml, /<script src="\/files-vault\.js/);
  assert.match(appJs, /window\.OpenAWLazyLoad = ensureLazyBundle/);

  // Wave 1: SSE Streaming Ask/Search + Discord Feed filtering + Username Picker + Blog Edge Cache + /connectors & /beam 301
  assert.match(worker, /async function handlePublicSearchStream/);
  assert.match(worker, /text\/event-stream; charset=utf-8/);
  assert.match(paneJs, /stream:\s*true/);
  assert.match(socialApi, /isDiscordFeedRow/);
  assert.match(worker, /\["POST", \/\^\\\/api\\\/me\\\/username\$\//);
  assert.match(appJs, /id="epUsername"/);
  assert.match(worker, /p === "\/connectors" \|\| p === "\/connectors\/" \|\| p === "\/beam"/);
  assert.doesNotMatch(worker, /href="\/pro"/);
  const blogsSrc = fs.readFileSync(path.join(ROOT, "src/workspace-blogs.js"), "utf8");
  assert.match(blogsSrc, /caches\.default/);

  // Wave 1: Complete WCAG 2 A/AA sweep (zero escaped tabindex=\"0\", role="tab", aria-pressed, progressbar name, contrast)
  for (const hFile of ["public/blogs.html", "public/copilot.html", "public/developers.html", "public/enterprise.html", "public/guard.html", "public/discord.html", "public/linux-os.html", "public/deck.html", "public/nixmas.html"]) {
    const html = fs.readFileSync(path.join(ROOT, hFile), "utf8");
    assert.doesNotMatch(html, /tabindex=\\"0\\"/, `${hFile} must not have escaped tabindex attributes`);
  }
  assert.match(fs.readFileSync(path.join(ROOT, "public/blogs.html"), "utf8"), /role="tab"/);
  assert.match(fs.readFileSync(path.join(ROOT, "public/copilot.html"), "utf8"), /role="tab"/);
  assert.match(fs.readFileSync(path.join(ROOT, "public/workforce.js"), "utf8"), /role:\s*"tab"/);
  assert.match(fs.readFileSync(path.join(ROOT, "public/nixmas.html"), "utf8"), /role="progressbar"\s+aria-label=/);
  assert.match(fs.readFileSync(path.join(ROOT, "public/guard.html"), "utf8"), /<pre tabindex="0">/);
  assert.match(paneJs, /aria-pressed="' \+ \(d\.role_template === t\.id \? 'true' : 'false'\)/);
  assert.match(paneJs, /@media\(max-width:640px\)\{\.oaw3-gask-in/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "public/discord.css"), "utf8"), /#6e7687/i);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "public/linux-os.html"), "utf8"), /#64748B/i);

  // Mobile File Upload Hotfix: general workspace file pickers MUST NOT set restrictive accept=
  // (on iOS Safari & Android Chrome, accept="image/..." or extension lists lock out the native Files/Documents picker)
  const filesVaultJs = fs.readFileSync(path.join(ROOT, "public/files-vault.js"), "utf8");
  assert.match(appJs, /<input type="file" id="composerFile" multiple hidden>/);
  assert.match(appJs, /<input type="file" id="dcUploadFile" multiple hidden>/);
  assert.match(appJs, /<input type="file" id="epLiFile" style="display:none">/);
  assert.match(paneJs, /<input id="oaw3FileIn" type="file" multiple hidden>/);
  assert.match(paneJs, /<input id="oaw3WsFileIn" type="file" multiple hidden>/);
  assert.match(filesVaultJs, /<input type="file" id="fvUploadFile" multiple hidden>/);
  assert.match(worker, /handleWorkspaceFilesRoute/);
  assert.match(paneJs, /btn\.id === "oaw3GoBtn"/);
});
