import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appJs = fs.readFileSync(path.resolve(__dirname, "..", "public", "app.js"), "utf8");

test("openAW keeps browser URL bar synced across Worlds, Spaces, Channels, and Posts and exposes Share buttons", () => {
  assert.match(appJs, /function syncShareableUrl\(\)/);
  assert.match(appJs, /syncShareableUrl\(\);/);
  assert.match(appJs, /function currentShareUrl\(\)/);
  assert.match(appJs, /function postShareUrl\(/);
  assert.match(appJs, /data-act="sharehere"/);
  assert.match(appJs, /data-act="sharelink"/);
  assert.match(appJs, /\/p\/" \+ encodeURIComponent\(slug\) \+ "\/t\/"/);
});
