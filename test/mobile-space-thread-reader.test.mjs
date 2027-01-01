import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.resolve(__dirname, "../public");

test("Workspace Space cards are clickable and open a full thread reader with replies and deep-link hydration", () => {
  const wbJs = fs.readFileSync(path.join(PUB, "workbench.js"), "utf8");
  const appJs = fs.readFileSync(path.join(PUB, "app.js"), "utf8");

  // 1. workbench.js mountSpaceTab renders clickable thread cards (data-spact="openthread")
  const spStart = wbJs.indexOf("function mountSpaceTab(");
  const spEnd = wbJs.indexOf("function mountDocsTab(", spStart);
  assert.ok(spStart > 0 && spEnd > spStart, "mountSpaceTab block must exist");
  const spBlock = wbJs.slice(spStart, spEnd);

  assert.ok(spBlock.includes('data-spact="openthread"'), "Space thread/update cards must be clickable buttons with data-spact='openthread'");
  assert.ok(spBlock.includes("function (tid)") || spBlock.includes("openThreadDetail"), "mountSpaceTab must implement openThreadDetail");
  assert.ok(spBlock.includes("/api/threads/") && spBlock.includes("/messages"), "Thread reader must fetch thread + post replies");
  assert.ok(spBlock.includes('data-spact="backlist"'), "Thread reader must expose Back button to return to workspace cards");
  assert.ok(spBlock.includes('data-spform="reply"'), "Thread reader must expose inline reply form");
  assert.ok(spBlock.includes('data-spact="votethread"'), "Thread reader must expose upvote action");
  assert.ok(wbJs.includes('if (spec && spec.threadId !== undefined) reuseS.threadId = String(spec.threadId || "");'), "Reusing an open Space tab must update threadId for deep-links");

  // 2. app.js forwards threadId on deep-links, /p/:slug/t/:tid, openRemote, and preserves it in syncShareableUrl
  assert.ok(appJs.includes("const reqTid = h.get(\"t\") || h.get(\"post\") || \"\";"), "deepLink must extract t/post threadId");
  assert.ok(appJs.includes("threadId: reqTid"), "deepLink must forward threadId into OpenAWWorkbench.openTab");
  assert.ok(appJs.includes("threadId: threadSid || \"\""), "openRemote must forward threadSid into OpenAWWorkbench.openTab");
  assert.ok(appJs.includes("wbSpace.threadId"), "currentShareUrl must preserve threadId for active Space thread");
  assert.doesNotMatch(wbJs, /<\w[^>]*\bonclick\s*=/i, "Strict CSP: zero inline onclick handlers in workbench.js");
});
