import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.resolve(__dirname, "../public");

function sha8(relPath) {
  return crypto.createHash("sha256").update(fs.readFileSync(path.join(PUB, relPath))).digest("hex").slice(0, 8);
}

test("Ask composer textarea is spacious, scrollable, auto-resizes on paste/input/resize, and keeps cap-top single-row on narrow panes", () => {
  const p3 = fs.readFileSync(path.join(PUB, "workspace-3pane.js"), "utf8");
  const css = fs.readFileSync(path.join(PUB, "app.css"), "utf8");

  const taRule = p3.match(/\.oaw3-box textarea,\.oaw3-box input\{([^}]+)\}/);
  assert.ok(taRule, "Expected .oaw3-box textarea CSS rule in workspace-3pane.js");
  const decl = taRule[1];
  const minH = Number((decl.match(/min-height:(\d+)px/) || [])[1] || 0);
  const maxH = Number((decl.match(/max-height:(\d+)px/) || [])[1] || 0);
  assert.ok(minH >= 48, `Expected textarea min-height >= 48px, got ${minH}px`);
  assert.ok(maxH >= 200, `Expected textarea max-height >= 200px, got ${maxH}px`);
  assert.ok(decl.includes("overflow-y:auto"), "Composer textarea must use overflow-y:auto so text is never sliced or unscrollable");
  assert.equal(decl.includes("overflow-y:hidden"), false, "Composer textarea must NOT hardcode overflow-y:hidden");
  assert.match(decl, /font:13\.5px\/1\.48\b/, "Composer textarea should use unitless line-height so mobile 16px scales cleanly");

  assert.ok(p3.includes("container-type:inline-size"), "Expected container-type:inline-size on .oaw3-capsule for narrow-pane collapse");
  assert.ok(p3.includes("@container (max-width:440px)"), "Expected narrow-pane container query collapsing BYOA pill label to icon-only");
  assert.ok(p3.includes("function syncComposerHeight("), "Expected shared syncComposerHeight helper");
  assert.ok(p3.includes('el.addEventListener("paste"'), "Expected paste auto-resize listener for #oaw3Q");
  assert.ok(p3.includes('syncComposerHeight(document.getElementById("oaw3Q"))'), "Expected resize auto-adjust for #oaw3Q");

  assert.ok(css.includes(".oaw3-cap-top{flex-wrap:nowrap !important;overflow:visible"), "app.css must keep composer top pill row single-line without clipping dropdown popovers");
  assert.ok(css.includes(".oaw3-box textarea{font-size:16px !important;line-height:1.45 !important"), "app.css mobile rule must pair 16px font with unitless 1.45 line-height and scroll");
});

test("index.html cache-busting hashes match workspace-3pane.js and app.css", () => {
  const html = fs.readFileSync(path.join(PUB, "index.html"), "utf8");
  for (const f of ["workspace-3pane.js", "app.css"]) {
    const expected = `/${f}?v=${sha8(f)}`;
    assert.ok(html.includes(expected), `index.html must reference ${expected}`);
  }
});
