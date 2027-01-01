import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startSelfHostServer } from "../src/selfhost-server.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

test("Deploy safety gate: core HTML/SW/JS assets are non-empty and structurally intact", () => {
  const idx = fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8");
  const sw = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "public", "app.js"), "utf8");
  assert.ok(idx.length > 4000, `public/index.html must not be truncated/empty (got ${idx.length} bytes)`);
  assert.match(idx, /<title>openAW/i, "public/index.html must contain <title>openAW");
  assert.match(idx, /<\/html>\s*$/i, "public/index.html must end with </html>");
  assert.ok(sw.length > 200, `public/sw.js must not be truncated/empty (got ${sw.length} bytes)`);
  const pane3 = fs.readFileSync(path.join(ROOT, "public", "workspace-3pane.js"), "utf8");
  assert.ok(pane3.length > 5000, "workspace-3pane.js must exist and be non-empty");
  assert.match(idx, /workspace-3pane\.js\?v=[0-9a-zA-Z_-]+/, "index.html must load workspace-3pane.js");
  assert.ok(appJs.length > 50000, `public/app.js must not be truncated/empty (got ${appJs.length} bytes)`);
});

test("Dedicated /messages route, default aither Obsidian theme, strict CSP, and real-SQLite DM flow", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "openaw-msgr-test-"));
  const davidPat = "oaw_pat_msgr_david_token_11111111";
  const pathPat = "oaw_pat_msgr_pathscale_token_2222";
  let srv = null;

  try {
    srv = await startSelfHostServer({ host: "127.0.0.1", port: 0, dataDir, privateInstance: false, extraEnv: { SITE_ADMIN_LOGINS: "david" } });
    const base = srv.baseUrl;

    // 1. /messages, /dm, /dms serve index.html with zero-noise aither Obsidian default & strict CSP
    for (const route of ["/messages", "/dm", "/dms"]) {
      const res = await fetch(`${base}${route}`);
      assert.equal(res.status, 200, `${route} must return 200`);
      const html = await res.text();
      assert.match(html, /data-theme="aither"/, "default theme must be zero-noise aither Obsidian");
      assert.match(html, /openaw-themes\.css\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /openaw-themes\.js\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /social-ui\.css\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /files-vault\.css\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /social-ui\.js\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /files-vault\.js\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /app\.js\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /dev-panel\.js\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /os-workstation\.js\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /workspace-mail\.js\?v=[0-9a-zA-Z_-]+/);
      assert.match(html, /workspace-swarms\.js\?v=[0-9a-zA-Z_-]+/);
      assert.doesNotMatch(html, /constellation-bar\.js/);
      const inlineExec = html.match(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/gi);
      assert.equal(inlineExec, null, "strict CSP: zero inline executable <script>");
    }

    // 2. Seed two real users + PATs and verify full DM round-trip + is_me accuracy
    await srv.db.prepare("INSERT INTO users (id, login, name) VALUES ('usr_david', 'david', 'David')").run();
    await srv.db.prepare("INSERT INTO users (id, login, name) VALUES ('usr_path', 'pathscale', 'PathScale')").run();
    await srv.db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?, ?, ?, ?, 'read write', '2030-01-01T00:00:00.000Z')").bind("tok_d", "usr_david", "d", sha256(davidPat)).run();
    await srv.db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?, ?, ?, ?, 'read write', '2030-01-01T00:00:00.000Z')").bind("tok_p", "usr_path", "p", sha256(pathPat)).run();

    const hDavid = { authorization: `Bearer ${davidPat}`, origin: base, "x-openaw-csrf": "1", "content-type": "application/json" };
    const hPath = { authorization: `Bearer ${pathPat}`, origin: base, "x-openaw-csrf": "1", "content-type": "application/json" };

    const startRes = await fetch(`${base}/api/dms/start`, {
      method: "POST",
      headers: hDavid,
      body: JSON.stringify({ to_login: "pathscale" }),
    });
    const startText = await startRes.text();
    assert.equal(startRes.status, 201, `POST /api/dms/start failed: ${startText}`);
    const startJson = JSON.parse(startText);
    const convId = startJson.conversation.id;
    assert.ok(convId);

    const sendRes = await fetch(`${base}/api/dms/${encodeURIComponent(convId)}/messages`, {
      method: "POST",
      headers: hDavid,
      body: JSON.stringify({ body: "Welcome to the dedicated openAW Messenger!" }),
    });
    assert.equal(sendRes.status, 201);

    const readDavid = await (await fetch(`${base}/api/dms/${encodeURIComponent(convId)}/messages`, { headers: hDavid })).json();
    assert.equal(readDavid.messages.length, 1);
    assert.equal(readDavid.messages[0].is_me, true);

    const readPath = await (await fetch(`${base}/api/dms/${encodeURIComponent(convId)}/messages`, { headers: hPath })).json();
    assert.equal(readPath.messages.length, 1);
    assert.equal(readPath.messages[0].is_me, false);
    assert.equal(readPath.messages[0].body, "Welcome to the dedicated openAW Messenger!");

    // 3. Verify CSS defines --font, Obsidian cyan, Theme Picker + Tools in Messenger dock, and 5-page Chat-First shell
    const appCss = fs.readFileSync(path.join(ROOT, "public", "app.css"), "utf8");
    const appJs = fs.readFileSync(path.join(ROOT, "public", "app.js"), "utf8");
    const socJs = fs.readFileSync(path.join(ROOT, "public", "social-ui.js"), "utf8");
    assert.match(appCss, /--font:/);
    assert.doesNotMatch(appCss, /#e8b04a/);
    assert.doesNotMatch(appJs, /snav-tools-fold/, "crammed sidebar tools fold must be moved to Messenger dock");
    assert.match(appJs, /openpeoplehub/);
    assert.match(appJs, /openbuildhub/);
    assert.match(appJs, /snav-ws-tree/, "Left sidebar must render Notion x Slack active workspace tree");
    assert.match(appJs, /snav-footer/, "Left sidebar footer must anchor Account, PAT, and Theme");
    assert.match(socJs, /oaw-feed-shell/, "Home Feed must render centered LinkedIn x Reddit stream + discovery rail");
    assert.match(socJs, /data-tab="agents"/, "Messenger must include live Agents (A2A) threads tab");
    assert.match(appJs, /getMessengerRealtimeMeta/, "Realtime Flux/Alerts/Relay status must be passed to Messenger");
    assert.match(appCss, /body\.oaw-view-messenger \.oaw-dock-wrap/, "Floating dock must hide automatically on full-page Messenger");
    assert.match(socJs, /data-tab="rooms"/, "Company Rooms & Meetings tab must live in Messenger dock");
    assert.match(socJs, /oawMsgrRoomMount/, "Company Rooms & Meetings must mount live inside Messenger");
    assert.match(appJs, /data-memrole=/, "Members list must have inline role selector for post-invite RBAC");
    assert.match(appJs, /id="addRole"/, "Manual add by @login/name must have explicit role selector");
    assert.match(appJs, /data-act="memrbactoggle"/, "Members list must include per-member AitherRBAC overrides drawer");
    const devJs = fs.readFileSync(path.join(ROOT, "public", "dev-panel.js"), "utf8");
    const osJs = fs.readFileSync(path.join(ROOT, "public", "os-workstation.js"), "utf8");
    const meshJs = fs.readFileSync(path.join(ROOT, "public", "mesh.js"), "utf8");
    const meshCss = fs.readFileSync(path.join(ROOT, "public", "mesh.css"), "utf8");
    assert.match(devJs, /X-OpenAW-CSRF/, "dev-panel.js must send X-OpenAW-CSRF on mutations");
    assert.match(osJs, /X-OpenAW-CSRF/, "os-workstation.js must send X-OpenAW-CSRF on mutations");
    assert.match(meshJs, /X-OpenAW-CSRF/, "mesh.js must send X-OpenAW-CSRF on mutations");
    assert.doesNotMatch(devJs, /#38bdf8|#0ea5e9|#0d1117/i, "dev-panel.js must use theme variables, zero hardcoded blue/slate hex");
    assert.doesNotMatch(osJs, /#38bdf8|#0ea5e9|#0d1117/i, "os-workstation.js must use theme variables, zero hardcoded blue/slate hex");
    assert.doesNotMatch(meshCss, /rgba\(12,\s*14,\s*19|rgba\(17,\s*21,\s*30/i, "mesh.css must use theme tokens instead of hardcoded dark slate");
    assert.match(devJs, /\/fleet\/attach/, "dev-panel.js must integrate Workspace Fleet attachment");
    assert.match(devJs, /Workspace Members & AitherRBAC/, "dev-panel.js Collaborators tab must manage Workspace Members & RBAC");
    assert.match(osJs, /https:\/\/uprize\.aitherium\.com\/\?/, "AitherOS Online tab must mount live uprize.aitherium.com OS shell");
    assert.match(osJs, /aither-host\/1/, "AitherOS Online must speak aither-host/1 protocol");
    assert.match(appJs, /function fitSpaceTabs/, "Space tab bar must auto-fit all tabs into available width before overflowing into More");
    assert.match(appJs, /space-os-pill/, "AitherOS Online & Apps must always be visible on the Space bar");
    assert.match(appJs, /OS_FOLDED_MAP/, "Installed Workspace apps must open inside AitherOS Online for that workspace");
    assert.match(appJs, /__room__:\s*"room"/, "Company Room must also fold inside AitherOS Online & Apps");
    assert.match(osJs, /function renderInstallGate/, "AitherOS Online must enforce 1-click app-gating for uninstalled Workspace apps");
    assert.match(osJs, /label:\s*"Company Room"/, "AitherOS Online must include Company Room");
    assert.match(osJs, /label:\s*"Mesh & Beam"/, "AitherOS Online must include Sovereign Mesh & Beam");
    assert.match(osJs, /Apps & Store/, "AitherOS Online must include Apps & Store");
    assert.match(osJs, /label:\s*"AitherMail"/, "AitherMail must live as a first-class App inside AitherOS Online");
    assert.match(osJs, /label:\s*"AitherStudio"/, "AitherStudio (studio.aitherium.com) must live as an App inside AitherOS Online");
    assert.match(osJs, /label:\s*"AitherStrata"/, "AitherStrata (Files & Vault) must live as an App inside AitherOS Online");
    const socCss = fs.readFileSync(path.join(ROOT, "public", "social-ui.css"), "utf8");
    const pane3 = fs.readFileSync(path.join(ROOT, "public", "workspace-3pane.js"), "utf8");
    assert.match(socCss, /body\.oaw-in-os-view \.oaw-dock-drawer:not\(\.is-open\)/, "Collapsed Messaging dock must not overlap Living Desktop F1-F8 taskbar");
    assert.match(pane3, /Messaging/, "Right dock must expose clean Messaging bar toggle");
    assert.match(osJs, /App & Artifact Builder/, "App/Agent/Artifact Builder must live inside AitherStudio");
    assert.match(appJs, /function renderStudioBuilderInto/, "Builder pill controls must move out of AitherSearch into AitherStudio");
    assert.doesNotMatch(appJs, /data-act="homebuild" aria-pressed/, "AitherSearch must not render inline Build mode toggle");
    assert.doesNotMatch(appJs, /data-tab="strata"><span class="snav-p5-ic"/, "Files must be removed from left-hand sidebar in favor of AitherStrata app");
    assert.doesNotMatch(appJs, /data-act="openbuildhub"><span class="snav-p5-ic"/, "Build must be removed from left-hand sidebar in favor of AitherStudio app");
    assert.match(osJs, /Ecosystem Workbenches/, "AitherOS Online All Apps must include Ecosystem Workbenches");
    assert.match(osJs, /Desktop & Android Downloads/, "AitherOS Online All Apps must include APK downloads");
    assert.match(appJs, /data-act="openostab"/, "Space bar must expose AitherOS Online & Apps");
    assert.match(appJs, /function openPeopleInMessenger/, "People must route directly into Messenger");
    assert.match(socJs, /openTab:/, "Messenger dock must expose openTab('people')");
    assert.match(socJs, /People &amp; Skills Directory/, "Full-page Messenger must include People & Skills directory tab");
    const themesCss = fs.readFileSync(path.join(ROOT, "public", "openaw-themes.css"), "utf8");
    assert.match(themesCss, /html\[data-theme="dark"\]/, "openaw-themes.css must explicitly define dark theme");
    assert.match(themesCss, /--accent-2:/, "Every theme must define a rich multi-color palette (--accent + --accent-2 + --gold + --ok)");
    assert.match(appJs, /function entityPrefixOf/, "Must distinguish Worlds (/w/), HomeOS (/h/), Spaces (/s/), and Projects (/p/)");
    assert.match(osJs, /Worlds \(Orgs\) · \/w\//, "AitherOS Online switcher must group Worlds (/w/), HomeOS (/h/), Spaces (/s/), Projects (/p/)");
    assert.match(osJs, /HomeOS Spaces · \/h\//, "AitherOS Online switcher must distinguish HomeOS Spaces (/h/)");
    assert.match(appJs, /is-drag-over-after/, "Drag-and-drop must support left/right insertion on live DOM tabs");
    const swarmsJs = fs.readFileSync(path.join(ROOT, "public", "workspace-swarms.js"), "utf8");
    assert.match(swarmsJs, /buildInviteePicker/, "Company Room invitee picker must use scalable search-and-select combobox");

    // 4. Verify site admin (david) can install a free app, add member by display name + role, update role post-add, and save member_overrides AitherRBAC
    await srv.db.prepare("INSERT INTO projects (id, slug, name, visibility, join_policy) VALUES ('p_openaw', 'openaw', 'openAW', 'public', 'open')").run();
    const addByNameRes = await fetch(`${base}/api/projects/openaw/members`, {
      method: "POST",
      headers: hDavid,
      body: JSON.stringify({ login: "PathScale", role: "member" }),
    });
    assert.equal(addByNameRes.status, 201, `POST /members by display name failed: ${await addByNameRes.clone().text()}`);
    const addByNameData = await addByNameRes.json();
    assert.equal(addByNameData.member.login, "pathscale");
    assert.equal(addByNameData.member.role, "member");

    const patchRoleRes = await fetch(`${base}/api/projects/openaw/members/pathscale`, {
      method: "PATCH",
      headers: hDavid,
      body: JSON.stringify({ role: "lead" }),
    });
    assert.equal(patchRoleRes.status, 200, `PATCH /members/pathscale failed: ${await patchRoleRes.clone().text()}`);
    assert.equal((await patchRoleRes.json()).role, "lead");

    const tabRes = await fetch(`${base}/api/projects/openaw`, {
      method: "PATCH",
      headers: hDavid,
      body: JSON.stringify({
        world_link: {
          relay_channel: "relay:openaw",
          entity_kind: "world",
          is_org: true,
          parent_slug: "aitherium",
          tenant_id: "tnt_aitherium",
          tab_config: {
            order: ["__dev__", "feed", "__apps__"],
            hidden: ["__bricks__"],
            rbac: { __dev__: { read: "contributor", write: "lead" } },
            member_overrides: {
              pathscale: { read_only: false, scopes: ["swarms", "dev"], tabs: { __dev__: "write", __docs__: "deny" } },
            },
          },
        },
      }),
    });
    assert.equal(tabRes.status, 200, `PATCH tab_config failed: ${await tabRes.clone().text()}`);
    const projRes = await fetch(`${base}/api/projects/openaw`, { headers: hDavid });
    const projData = await projRes.json();
    assert.equal(projData.project.world_link.entity_kind, "world");
    assert.equal(projData.project.world_link.is_org, true);
    assert.equal(projData.project.world_link.parent_slug, "aitherium");
    assert.equal(projData.project.world_link.tenant_id, "tnt_aitherium");
    assert.deepEqual(projData.project.world_link.tab_config.member_overrides.pathscale, {
      read_only: false,
      scopes: ["swarms", "dev"],
      tabs: { __dev__: "write", __docs__: "deny" },
    });
    const instRes = await fetch(`${base}/api/store/install`, {
      method: "POST",
      headers: hDavid,
      body: JSON.stringify({ app_slug: "aitherone", workspace_id: "openaw" }),
    });
    assert.ok(instRes.status === 200 || instRes.status === 201, `Site admin app install must succeed, got ${instRes.status}: ${await instRes.text()}`);
  } finally {
    if (srv) await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
