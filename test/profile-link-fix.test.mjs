import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");

test("clicking signed-in user name opens openAW profile (viewprofile), not account/off-domain settings", () => {
  const appJs = fs.readFileSync(path.join(PUBLIC_DIR, "app.js"), "utf8");

  // 1. Sidebar footer identity button opens own profile
  assert.match(
    appJs,
    /class="user-foot-id"\s+data-act="viewprofile"\s+data-login="' \+ esc\(ME\.login\)/,
    "Sidebar footer user-foot-id must open viewprofile for ME.login"
  );
  assert.doesNotMatch(
    appJs,
    /class="user-foot-id"\s+data-act="account"/,
    "Sidebar footer user-foot-id must not bind data-act=account"
  );

  // 2. Top auth bar @ME.login button opens own profile
  assert.match(
    appJs,
    /data-act="viewprofile"\s+data-login="' \+ esc\(ME\.login\) \+ '"\s+title="View your openAW profile \(@' \+ esc\(ME\.login\) \+ '\)">@' \+ esc\(ME\.login\)/,
    "Top auth bar @ME.login button must open viewprofile"
  );

  // 3. Built-in app bar 'Signed in as @ME.login' opens own profile
  assert.match(
    appJs,
    /data-act="viewprofile"\s+data-login="' \+ esc\(ME\.login\) \+ '"\s+title="View your openAW profile \(@' \+ esc\(ME\.login\) \+ '\)">' \+ brandIcon\("aionyn", ""\) \+ ' Signed in as @' \+ esc\(ME\.login\)/,
    "Built-in app bar Signed in as @ME.login must open viewprofile"
  );

  // 4. External AitherOS settings link exists only as an explicit secondary link inside the Account modal
  assert.match(
    appJs,
    /href="https:\/\/app\.aitherium\.com\/workspace\/settings"[^>]*>AitherOS Settings ↗<\/a>/,
    "Account modal should expose AitherOS Settings as an explicit secondary external link"
  );
});

test("constellation-bar.js never binds user clicks to app.aitherium.com/workspace/settings", () => {
  const cbarJs = fs.readFileSync(path.join(PUBLIC_DIR, "constellation-bar.js"), "utf8");
  assert.doesNotMatch(
    cbarJs,
    /workspace\/settings/i,
    "constellation-bar.js must not link to workspace/settings"
  );
});
