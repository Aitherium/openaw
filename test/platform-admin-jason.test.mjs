import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { checkRuntimeQuota } from "../src/studio-commerce.js";

test("Platform admin jason (jason@aitherium.com) has consolidated owner/admin parity across openaw-app", async () => {
  const root = path.join(import.meta.dirname, "..");
  const wranglerPath = path.join(root, "wrangler.toml");
  const workerSrc = readFileSync(path.join(root, "src", "worker.js"), "utf8");
  const appStoreSrc = readFileSync(path.join(root, "src", "app-store.js"), "utf8");
  const commerceSrc = readFileSync(path.join(root, "src", "studio-commerce.js"), "utf8");

  if (existsSync(wranglerPath)) {
    const wrangler = readFileSync(wranglerPath, "utf8");
    assert.ok(wrangler.includes('SITE_ADMIN_LOGINS = "david,wizzense,jason"'));
  } else {
    const exampleToml = readFileSync(path.join(root, "wrangler.example.toml"), "utf8");
    assert.ok(exampleToml.includes("SITE_ADMIN_LOGINS ="));
  }
  assert.ok(workerSrc.includes('SITE_ADMIN_LOGINS = new Set(["david", "wizzense", "jason"])'));
  assert.ok(appStoreSrc.includes('DEFAULT_STORE_ADMIN_LOGINS = new Set(["david", "wizzense", "jason"])'));
  assert.ok(commerceSrc.includes('SITE_OWNER_LOGINS = new Set(["david", "wizzense", "jason"])'));

  const quota = await checkRuntimeQuota(
    { SITE_ADMIN_LOGINS: "david,wizzense,jason" },
    { id: "jason", login: "jason", email: "jason@aitherium.com" },
    "ai",
    "auto"
  );
  assert.equal(quota.allowed, true);
  assert.equal(quota.enforced, false);
  assert.equal(quota.plan, "owner");
});
