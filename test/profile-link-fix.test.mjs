import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");

function makeSessionEnv(userRow) {
  const token = "sess_sso_test_token_1234567890";
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  const env = {
    APP_ORIGIN: "https://www.openaw.org",
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              async first() {
                if (/FROM\s+sessions\s+s\s+JOIN\s+users\s+u/i.test(sql)) {
                  if (userRow && args[0] === tokenHash) {
                    return { ...userRow, expires_at: expiresAt };
                  }
                  return null;
                }
                return null;
              },
              async all() {
                return { results: [] };
              },
              async run() {
                return { success: true };
              },
            };
          },
        };
      },
    },
  };
  return { env, cookie: `__Host-oaw_s=${token}` };
}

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

  // 4. External AitherOS settings link exists only as an explicit secondary link inside the Account modal,
  //    routed through /auth/aitherium/sso for seamless cross-domain SSO handoff.
  assert.match(
    appJs,
    /href="\/auth\/aitherium\/sso\?next=%2Fworkspace%2Fsettings"[^>]*>AitherOS Settings ↗<\/a>/,
    "Account modal should route AitherOS Settings through /auth/aitherium/sso"
  );
});

test("GET /auth/aitherium/sso routes GitHub users via GitHub OAuth SSO, Aionyn users directly, and rejects open redirects", async () => {
  // GitHub-authenticated openAW user -> initiates GitHub OAuth SSO on app.aitherium.com
  {
    const { env, cookie } = makeSessionEnv({
      id: "usr_gh_1",
      github_id: 12345,
      login: "octocat",
      name: "Octo Cat",
      banned_at: null,
    });
    const res = await worker.fetch(
      new Request("https://www.openaw.org/auth/aitherium/sso?next=%2Fworkspace%2Fsettings", {
        headers: { cookie },
      }),
      env
    );
    assert.equal(res.status, 303);
    assert.equal(
      res.headers.get("location"),
      "https://app.aitherium.com/api/auth/oauth/github?returnUrl=%2Fworkspace%2Fsettings"
    );
  }

  // Aionyn / Aitherium OIDC user (negative synthetic github_id) -> direct .aitherium.com session URL
  {
    const { env, cookie } = makeSessionEnv({
      id: "usr_aionyn_1",
      github_id: -987654321,
      login: "alice",
      name: "Alice",
      banned_at: null,
    });
    const res = await worker.fetch(
      new Request("https://www.openaw.org/auth/aitherium/sso?next=%2Fworkspace%2Fsettings", {
        headers: { cookie },
      }),
      env
    );
    assert.equal(res.status, 303);
    assert.equal(
      res.headers.get("location"),
      "https://app.aitherium.com/workspace/settings"
    );
  }

  // Anonymous visitor -> app.aitherium.com/login?returnUrl=...
  {
    const { env } = makeSessionEnv(null);
    const res = await worker.fetch(
      new Request("https://www.openaw.org/auth/aitherium/sso?next=%2Fworkspace%2Fsettings"),
      env
    );
    assert.equal(res.status, 303);
    assert.equal(
      res.headers.get("location"),
      "https://app.aitherium.com/login?returnUrl=%2Fworkspace%2Fsettings"
    );
  }

  // Open-redirect attempts fall back safely to /workspace/settings
  for (const badNext of ["https://evil.example/steal", "//evil.example/steal", "javascript:alert(1)"]) {
    const { env, cookie } = makeSessionEnv({
      id: "usr_aionyn_2",
      github_id: -42,
      login: "bob",
      name: "Bob",
      banned_at: null,
    });
    const res = await worker.fetch(
      new Request(`https://www.openaw.org/auth/aitherium/sso?next=${encodeURIComponent(badNext)}`, {
        headers: { cookie },
      }),
      env
    );
    assert.equal(res.status, 303);
    assert.equal(
      res.headers.get("location"),
      "https://app.aitherium.com/workspace/settings"
    );
  }
});

test("constellation-bar.js never binds user clicks to app.aitherium.com/workspace/settings", () => {
  const cbarJs = fs.readFileSync(path.join(PUBLIC_DIR, "constellation-bar.js"), "utf8");
  assert.doesNotMatch(
    cbarJs,
    /workspace\/settings/i,
    "constellation-bar.js must not link to workspace/settings"
  );
});
