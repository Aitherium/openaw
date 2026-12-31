// node --test cloudflare/openaw-app/test/aitherium-dogfood.test.mjs
// Real SQLite D1 + strict-CSP + catalog accuracy tests for w/aitherium dogfood catalog
// and Workspace Apps, AitherRBAC, Invite Automation, Paid App ($2.99), and Resource Kill-Switch UI.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  AITHERIUM_APP_CATEGORIES,
  AITHERIUM_DEFAULT_INVITE_RULES,
  AITHERIUM_DEFAULT_RESOURCES,
  AITHERIUM_DEFAULT_ROLES,
  AITHERIUM_PRODUCTION_APPS,
  AITHERIUM_RETIRED_SERVICES,
  ensureAitheriumDogfoodSchema,
  seedAitheriumWorkspace,
  seedAitheriumWorkspaceCatalog,
} from "../src/aitherium-dogfood-catalog.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(APP_ROOT, "public");

const PY_SQLITE_BRIDGE = `
import json, sqlite3, sys
conn = sqlite3.connect(":memory:")
conn.row_factory = sqlite3.Row
for line in sys.stdin:
    req = json.loads(line)
    op = req["op"]
    try:
        if op == "exec":
            conn.executescript(req["sql"])
            conn.commit()
            out = {"ok": True}
        elif op == "query":
            cur = conn.execute(req["sql"], req.get("args", []))
            mode = req["mode"]
            if mode == "first":
                row = cur.fetchone()
                out = {"ok": True, "result": dict(row) if row else None}
            elif mode == "all":
                rows = [dict(r) for r in cur.fetchall()]
                out = {"ok": True, "results": rows}
            else:
                conn.commit()
                out = {"ok": True, "changes": cur.rowcount}
        else:
            out = {"ok": False, "error": "unknown op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function makeSqliteD1() {
  const child = spawn("python3", ["-u", "-c", PY_SQLITE_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const pending = [];
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const fn = pending.shift();
      if (fn) fn(JSON.parse(line));
    }
  });
  const call = (payload) =>
    new Promise((resolve, reject) => {
      pending.push((res) => (res.ok ? resolve(res) : reject(new Error(res.error))));
      child.stdin.write(JSON.stringify(payload) + "\n");
    });

  return {
    async exec(sql) {
      await call({ op: "exec", sql });
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async first() {
          const r = await call({ op: "query", mode: "first", sql, args: bound });
          return r.result;
        },
        async all() {
          const r = await call({ op: "query", mode: "all", sql, args: bound });
          return { results: r.results };
        },
        async run() {
          const r = await call({ op: "query", mode: "run", sql, args: bound });
          return { success: true, meta: { changes: r.changes } };
        },
      };
      return stmt;
    },
    close() {
      try { child.stdin.end(); } catch {}
      try { child.kill(); } catch {}
    },
  };
}

function sha256Prefix8(filePath) {
  const bytes = fs.readFileSync(filePath);
  return createHash("sha256").update(bytes).digest("hex").slice(0, 8);
}

test("1. Canonical w/aitherium production catalog has all 26 live/preview apps, valid HTTPS URLs, and zero retired services", () => {
  assert.equal(AITHERIUM_APP_CATEGORIES.length, 4);
  assert.equal(AITHERIUM_PRODUCTION_APPS.length, 26);

  const bySlug = new Map(AITHERIUM_PRODUCTION_APPS.map((a) => [a.slug, a]));
  assert.equal(bySlug.size, AITHERIUM_PRODUCTION_APPS.length, "All production app slugs must be unique");

  // Required Core OS & Search apps
  assert.equal(bySlug.get("homeos")?.url, "https://home.aitherium.com");
  assert.equal(bySlug.get("homeos")?.price_cents, 0, "HomeOS must ALWAYS be $0 free");
  assert.equal(bySlug.get("homeos")?.access_mode, "public", "HomeOS must be public free access");
  assert.equal(bySlug.get("aitheros")?.url, "https://aither.aitherium.com");
  assert.equal(bySlug.get("a30-search")?.url, "https://a30.sh");
  assert.equal(bySlug.get("opencopilot")?.url, "https://opencopilot.dev");
  assert.equal(bySlug.get("openaw")?.url, "https://www.openaw.org");
  assert.equal(bySlug.get("aithermesh")?.url, "https://www.openaw.org/mesh");
  assert.equal(bySlug.get("fairies")?.url, "https://fairies.space");

  // Required Identity, Directory, Mail & Security services
  assert.equal(bySlug.get("aionyn")?.url, "https://aionyn.com");
  assert.ok(bySlug.get("aitherdirectory"), "AitherDirectory must be present");
  assert.equal(bySlug.get("aithermail")?.url, "https://mail.aitherium.com");
  assert.ok(bySlug.get("aithersecurity"), "AitherSecurity / Threat Intel must be present");
  assert.equal(bySlug.get("aitherbench")?.url, "https://agentvs.ai");

  // Required Creative, Commerce & Engine services
  assert.equal(bySlug.get("eusyra-studio")?.url, "https://eusyra.com");
  assert.equal(bySlug.get("eusyra-studio")?.access_mode, "paid", "Eusyra Studio demonstrates $2.99 creator tier");
  assert.equal(bySlug.get("eusyra-studio")?.price_cents, 299);
  assert.equal(bySlug.get("eusyra-studio")?.auto_role_id, "app-customer");
  assert.equal(bySlug.get("aithershop")?.url, "https://shop.aitherium.com");
  assert.equal(bySlug.get("plutus")?.url, "https://plutus.aitherium.com");
  assert.ok(bySlug.get("darkmatter-engine"), "DarkMatter Engine must be present");

  // Required OccupySaaS 10-Headed Hydra (UprizeOS Preview)
  const hydraSlugs = [
    "salescompel",
    "servidora",
    "sophidora",
    "gidora",
    "zeroauthy",
    "serenehr",
    "datawell",
    "whisperwell",
    "greetwell",
    "signxline",
  ];
  for (const s of hydraSlugs) {
    assert.ok(bySlug.has(s), `OccupySaaS Hydra head '${s}' must be in production catalog`);
  }
  // Preview heads must be explicitly badged Preview
  for (const previewSlug of ["gidora", "serenehr", "datawell", "whisperwell", "greetwell", "signxline", "plutus"]) {
    const app = bySlug.get(previewSlug);
    assert.equal(app.status, "preview", `${previewSlug} must carry status='preview'`);
    assert.match(app.badge, /Preview/i, `${previewSlug} must be explicitly badged Preview`);
  }

  // URL hygiene & zero retired services
  const validKinds = new Set(["app", "service", "plugin", "pack", "link"]);
  const validModes = new Set(["public", "members", "roles", "paid"]);
  const serializedCatalog = JSON.stringify({
    apps: AITHERIUM_PRODUCTION_APPS,
    roles: AITHERIUM_DEFAULT_ROLES,
    rules: AITHERIUM_DEFAULT_INVITE_RULES,
    resources: AITHERIUM_DEFAULT_RESOURCES,
  }).toLowerCase();

  for (const retired of AITHERIUM_RETIRED_SERVICES) {
    assert.ok(
      !serializedCatalog.includes(retired.toLowerCase()),
      `Catalog must never reference retired service: ${retired}`
    );
  }
  assert.ok(!serializedCatalog.includes(":8200"), "Must never reference retired mediaforge :8200");

  for (const app of AITHERIUM_PRODUCTION_APPS) {
    assert.ok(validKinds.has(app.kind), `Invalid kind for ${app.slug}`);
    assert.ok(validModes.has(app.access_mode), `Invalid access_mode for ${app.slug}`);
    assert.match(app.url, /^https:\/\/[a-z0-9.-]+/i, `App ${app.slug} URL must be valid HTTPS`);
    const u = new URL(app.url);
    assert.equal(u.protocol, "https:");
    assert.ok(app.description.length >= 20, `App ${app.slug} must have real description`);
  }

  // Default roles check
  const roleSlugs = AITHERIUM_DEFAULT_ROLES.map((r) => r.slug);
  assert.deepEqual(roleSlugs, ["owner", "core-eng", "operator", "partner", "beta-tester", "app-customer"]);

  // Resources check: zero private/RFC1918/Tailscale IPs or personal PII
  assert.ok(AITHERIUM_DEFAULT_RESOURCES.length >= 9);
  for (const res of AITHERIUM_DEFAULT_RESOURCES) {
    assert.ok(["device", "agent", "mesh"].includes(res.kind));
    assert.match(res.endpoint_url, /^https:\/\//i);
    assert.doesNotMatch(
      JSON.stringify(res),
      /(?:192\.168\.|10\.\d+\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.64\.|127\.0\.0\.1)/,
      `Resource ${res.slug} must not leak private/internal IPs`
    );
  }
});

test("2. Real SQLite D1 idempotent seeding upgrades legacy project_apps and seeds apps, roles, invite rules, and resources with zero duplicates", async () => {
  const db = makeSqliteD1();
  try {
    // Start with a legacy pre-RBAC project_apps table + pre-existing builtin owner role (empty app_grants)
    await db.exec(`
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL
      );
      INSERT INTO projects (id, slug, name) VALUES ('prj_aitherium', 'aitherium', 'Aitherium');
      CREATE TABLE project_apps (
        id              TEXT PRIMARY KEY,
        project_id      TEXT NOT NULL,
        kind            TEXT NOT NULL DEFAULT 'app',
        slug            TEXT NOT NULL,
        name            TEXT NOT NULL,
        description     TEXT NOT NULL DEFAULT '',
        url             TEXT NOT NULL DEFAULT '',
        badge           TEXT NOT NULL DEFAULT '',
        icon            TEXT NOT NULL DEFAULT '',
        scope           TEXT NOT NULL DEFAULT 'world',
        subproject_slug TEXT NOT NULL DEFAULT '',
        tenant_id       TEXT NOT NULL DEFAULT '',
        workspace_slug  TEXT NOT NULL DEFAULT '',
        owner_user_id   TEXT NOT NULL DEFAULT '',
        config_json     TEXT NOT NULL DEFAULT '{}',
        pinned          INTEGER NOT NULL DEFAULT 0,
        position        INTEGER NOT NULL DEFAULT 100,
        created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      CREATE TABLE workspace_roles (
        id               TEXT PRIMARY KEY,
        project_id       TEXT NOT NULL,
        slug             TEXT NOT NULL,
        name             TEXT NOT NULL,
        description      TEXT NOT NULL DEFAULT '',
        color            TEXT NOT NULL DEFAULT '',
        is_builtin       INTEGER NOT NULL DEFAULT 0,
        priority         INTEGER NOT NULL DEFAULT 50,
        permissions_json TEXT NOT NULL DEFAULT '[]',
        app_grants_json  TEXT NOT NULL DEFAULT '{}',
        created_by       TEXT NOT NULL DEFAULT '',
        created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        UNIQUE(project_id, slug)
      );
      INSERT INTO workspace_roles (id, project_id, slug, name, is_builtin, priority, permissions_json, app_grants_json)
      VALUES ('role_builtin_owner', 'prj_aitherium', 'owner', 'Owner', 1, 100, '["apps:use","apps:manage","roles:manage"]', '{}');
    `);

    const first = await seedAitheriumWorkspace(db, "prj_aitherium");
    assert.equal(first.ok, true);
    assert.equal(first.apps_total, 26);
    assert.equal(first.apps_inserted, 26);
    assert.equal(first.apps_existing, 0);
    assert.equal(first.roles_total, 6);
    assert.equal(first.roles_inserted, 5); // owner already existed
    assert.equal(first.roles_existing, 1);
    assert.equal(first.invite_rules_total, 4);
    assert.equal(first.invite_rules_inserted, 4);
    assert.equal(first.resources_total, AITHERIUM_DEFAULT_RESOURCES.length);
    assert.equal(first.resources_inserted, AITHERIUM_DEFAULT_RESOURCES.length);

    // Pre-existing owner role should now have enriched app_grants and resource_grants
    const ownerRow = await db
      .prepare("SELECT app_grants_json, resource_grants_json FROM workspace_roles WHERE project_id = ? AND slug = 'owner'")
      .bind("prj_aitherium")
      .first();
    const ownerGrants = JSON.parse(ownerRow.app_grants_json);
    const ownerResGrants = JSON.parse(ownerRow.resource_grants_json);
    assert.deepEqual(ownerGrants.homeos, ["view", "use", "admin"]);
    assert.deepEqual(ownerGrants["mesh:aithermesh-primary"], ["view", "connect", "invoke", "admin"]);
    assert.deepEqual(ownerResGrants["mesh:aithermesh-primary"], ["view", "connect", "invoke", "admin"]);

    // Verify paid tier + $0 free HomeOS in D1
    const homeosRow = await db
      .prepare("SELECT access_mode, price_cents, currency, url FROM project_apps WHERE project_id = ? AND slug = 'homeos'")
      .bind("prj_aitherium")
      .first();
    assert.equal(homeosRow.access_mode, "public");
    assert.equal(homeosRow.price_cents, 0);
    assert.equal(homeosRow.url, "https://home.aitherium.com");

    const eusyraRow = await db
      .prepare("SELECT access_mode, price_cents, currency, billing_interval, auto_role_id FROM project_apps WHERE project_id = ? AND slug = 'eusyra-studio'")
      .bind("prj_aitherium")
      .first();
    assert.equal(eusyraRow.access_mode, "paid");
    assert.equal(eusyraRow.price_cents, 299);
    assert.equal(eusyraRow.currency, "USD");
    assert.equal(eusyraRow.billing_interval, "monthly");
    assert.equal(eusyraRow.auto_role_id, "app-customer");

    // Re-running via both seedAitheriumWorkspace(db, ...) and seedAitheriumWorkspaceCatalog(env, ...) is 100% idempotent
    const second = await seedAitheriumWorkspace(db, "prj_aitherium");
    assert.equal(second.apps_inserted, 0);
    assert.equal(second.apps_existing, 26);
    assert.equal(second.roles_inserted, 0);
    assert.equal(second.roles_existing, 6);
    assert.equal(second.invite_rules_inserted, 0);
    assert.equal(second.invite_rules_existing, 4);
    assert.equal(second.resources_inserted, 0);
    assert.equal(second.resources_existing, AITHERIUM_DEFAULT_RESOURCES.length);

    const third = await seedAitheriumWorkspaceCatalog({ DB: db }, "prj_aitherium");
    assert.equal(third.apps_inserted, 0);
    assert.equal(third.roles_inserted, 0);
    assert.equal(third.invite_rules_inserted, 0);
    assert.equal(third.resources_inserted, 0);

    // Exact row counts verified in SQLite
    const appCount = await db.prepare("SELECT COUNT(*) AS c FROM project_apps WHERE project_id = ?").bind("prj_aitherium").first();
    const roleCount = await db.prepare("SELECT COUNT(*) AS c FROM workspace_roles WHERE project_id = ?").bind("prj_aitherium").first();
    const ruleCount = await db.prepare("SELECT COUNT(*) AS c FROM workspace_invite_rules WHERE project_id = ?").bind("prj_aitherium").first();
    const resCount = await db.prepare("SELECT COUNT(*) AS c FROM workspace_resources WHERE project_id = ?").bind("prj_aitherium").first();
    assert.equal(appCount.c, 26);
    assert.equal(roleCount.c, 6);
    assert.equal(ruleCount.c, 4);
    assert.equal(resCount.c, AITHERIUM_DEFAULT_RESOURCES.length);

    // Ensure schema helper works independently too
    await ensureAitheriumDogfoodSchema({ DB: db });
  } finally {
    db.close();
  }
});

test("3. Strict CSP, zero inline JS/handlers, zero innerHTML, zero hardcoded hex, zero PII, and 1:1 API route parity on public/workspace-rbac.js, index.html, and app.js", () => {
  const rbacJsPath = path.join(PUBLIC_DIR, "workspace-rbac.js");
  const indexHtmlPath = path.join(PUBLIC_DIR, "index.html");
  const appJsPath = path.join(PUBLIC_DIR, "app.js");

  const rbacJs = fs.readFileSync(rbacJsPath, "utf8");
  const indexHtml = fs.readFileSync(indexHtmlPath, "utf8");
  const appJs = fs.readFileSync(appJsPath, "utf8");

  // Strict CSP & XSS hygiene on workspace-rbac.js
  assert.doesNotMatch(rbacJs, /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|document\.write/i, "workspace-rbac.js must never use innerHTML/outerHTML/insertAdjacentHTML/document.write");
  assert.doesNotMatch(rbacJs, /\bonclick\s*=|\bonchange\s*=|\bonsubmit\s*=|\bonerror\s*=|\bonload\s*=/i, "workspace-rbac.js must have zero inline event handler attributes");
  assert.doesNotMatch(rbacJs, /<script\b/i, "workspace-rbac.js must have zero inline <script> tags");
  assert.doesNotMatch(rbacJs, /\beval\s*\(|\bnew\s+Function\b/, "workspace-rbac.js must never call eval or new Function");
  assert.doesNotMatch(rbacJs, /#[0-9a-fA-F]{3,8}\b/, "workspace-rbac.js must use Aitherium Obsidian CSS tokens, zero hardcoded hex colors");
  assert.doesNotMatch(rbacJs, /\brgba?\s*\(/i, "workspace-rbac.js must use CSS tokens, zero hardcoded rgb/rgba colors");
  assert.match(rbacJs, /@media\(max-width:1024px\)/, "workspace-rbac.js must include responsive <1024px breakpoint");
  assert.match(rbacJs, /x-openaw-csrf/, "workspace-rbac.js must send x-openaw-csrf on write calls");

  // Zero retired services & zero private IP / personal PII leaks
  for (const retired of AITHERIUM_RETIRED_SERVICES) {
    assert.ok(!rbacJs.toLowerCase().includes(retired.toLowerCase()), `workspace-rbac.js must not reference retired ${retired}`);
  }
  assert.doesNotMatch(rbacJs, /(?:192\.168\.|100\.64\.|127\.0\.0\.1)/, "workspace-rbac.js must not hardcode private IPs");
  assert.doesNotMatch(rbacJs, /david@|@david\b/i, "workspace-rbac.js must not contain real-person PII in placeholders");

  // 1:1 API route parity with @workspace-rbac-api (#20 & #22)
  const expectedRoutes = [
    "/api/projects/",
    "/apps",
    "/invites",
    "/members",
    "/api/workspaces/",
    "/roles",
    "/invite-rules",
    "/access",
    "/checkout",
    "/entitlements",
    "/directory-sync",
    "/seed-aitherium",
    "/resources",
    "/killswitch",
    "/access-matrix",
    "/rbac-audit",
    "/freeze-external",
  ];
  for (const frag of expectedRoutes) {
    assert.ok(rbacJs.includes(frag), `workspace-rbac.js must wire endpoint fragment '${frag}'`);
  }

  // Required UI copy & workflows + cross-track parity assertions (#33)
  assert.match(rbacJs, /Sync Production Aitherium Catalog/);
  assert.match(rbacJs, /Unlock for /);
  assert.match(rbacJs, /Aionyn \+ AitherDirectory/);
  assert.match(rbacJs, /Invite Automation/);
  assert.match(rbacJs, /Devices, Agents & Meshes/);
  assert.match(rbacJs, /adk mesh join/);
  assert.match(rbacJs, /adk mesh init/);
  assert.match(rbacJs, /Kill-Switch/);
  assert.match(rbacJs, /invMaxUses === "unlimited" \? null :/, "unlimited invites must send max_uses: null");
  assert.match(rbacJs, /data\.invite_url \|\| data\.url/, "invite creation must read invite_url fallback url");
  assert.match(rbacJs, /inv\.use_count != null \? inv\.use_count/, "invite list must read use_count fallback uses");
  assert.match(rbacJs, /ent\.member_login \|\| ent\.login \|\| ent\.subject/, "entitlement list must support member_login/login/subject");
  assert.match(rbacJs, /d\.seeded && typeof d\.seeded === "object"/, "seed-aitherium response must support nested seeded or top-level counts");
  // MVP #3 (View As Simulator) & #5 (Audit & Freeze External Access) UI assertions (#35)
  assert.match(rbacJs, /View As Role or Member/);
  assert.match(rbacJs, /as_role=/);
  assert.match(rbacJs, /as_login=/);
  assert.match(rbacJs, /Audit & Freeze/);
  assert.match(rbacJs, /Freeze External Access/);
  assert.match(rbacJs, /Unfreeze External Access/);
  assert.match(rbacJs, /EMERGENCY FREEZE ACTIVE/);

  // index.html cache-buster SHA-256 hash parity & preserved IDs + strict CSP
  const expectedRbacHash = sha256Prefix8(rbacJsPath);
  const expectedAppHash = sha256Prefix8(appJsPath);
  assert.ok(
    indexHtml.includes(`<script src="/workspace-rbac.js?v=${expectedRbacHash}" defer></script>`),
    `index.html must include cache-busted /workspace-rbac.js?v=${expectedRbacHash}`
  );
  assert.ok(
    indexHtml.includes(`<script src="/app.js?v=${expectedAppHash}" defer></script>`),
    `index.html must include cache-busted /app.js?v=${expectedAppHash}`
  );
  assert.doesNotMatch(
    indexHtml,
    /(?:workspace-rbac|app)\.js\?v=202\d{5}/,
    "index.html must use 8-char SHA-256 hashes on workspace-rbac.js and app.js, not date labels"
  );
  assert.doesNotMatch(indexHtml, /\bon(?:click|change|submit|load|error)\s*=/i, "index.html must have zero inline handlers");
  assert.doesNotMatch(indexHtml, /<a[^>]+href="https?:\/\//i, "index.html must preserve zero external <a> links");

  for (const reqId of ["drawer", "rail", "side", "main", "members", "tabbar", "scrim", "modal", "signin", "toast"]) {
    assert.ok(indexHtml.includes(`id="${reqId}"`), `index.html must preserve existing element #${reqId}`);
  }

  // app.js surgical hooks for both "Apps & Store" and "Tabs & AitherRBAC"
  assert.ok(appJs.includes("wsRbacMount"), "app.js must mount Workspace RBAC console in Apps & Store");
  assert.ok(appJs.includes("tabConfigRbacMount"), "app.js must mount Workspace RBAC console in Tabs & AitherRBAC");
  assert.ok(appJs.includes("window.OpenAWWorkspaceRBAC"), "app.js must connect to window.OpenAWWorkspaceRBAC");
});

test("4. Runtime helper verification (safeHref XSS/SSRF guard, price/badge formatting, and UI-to-backend catalog manifest parity)", () => {
  const rbacJs = fs.readFileSync(path.join(PUBLIC_DIR, "workspace-rbac.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(rbacJs, sandbox, { filename: "workspace-rbac.js" });
  const api = sandbox.window.OpenAWWorkspaceRBAC;
  assert.ok(api && typeof api.mount === "function");

  // URL sanitization fail-closed
  assert.equal(api.safeHref("javascript:alert(1)"), "");
  assert.equal(api.safeHref("data:text/html,<svg/onload=alert(1)>"), "");
  assert.equal(api.safeHref("http://insecure.example.com"), "");
  assert.equal(api.safeHref("//evil.example.com/phish"), "");
  assert.equal(api.safeHref("https://home.aitherium.com"), "https://home.aitherium.com");
  assert.equal(api.safeHref("/mesh"), "/mesh");

  // Price & badge formatting (clone across VM realm prototype)
  assert.equal(api.formatPriceCents(0, "USD", "one_time"), "$0 Free");
  assert.equal(api.formatPriceCents(299, "USD", "monthly"), "$2.99/mo");
  assert.equal(api.formatPriceCents(299, "USD", "one_time"), "$2.99");
  assert.deepEqual(
    { ...api.formatAccessBadge({ access_mode: "paid", price_cents: 299, currency: "USD", billing_interval: "monthly" }) },
    { label: "Paid $2.99/mo", tone: "gold" }
  );
  assert.deepEqual({ ...api.formatAccessBadge({ access_mode: "public", price_cents: 0 }) }, { label: "Public", tone: "ok" });
  assert.deepEqual({ ...api.formatAccessBadge({ access_mode: "roles", price_cents: 0 }) }, { label: "Role-Gated", tone: "violet" });
  assert.deepEqual({ ...api.formatAccessBadge({ access_mode: "members", price_cents: 0 }) }, { label: "Members", tone: "info" });

  // 1:1 parity between src/aitherium-dogfood-catalog.js and public/workspace-rbac.js fallback manifest
  const uiApps = new Map(api.AITHERIUM_PRODUCTION_MANIFEST.apps.map((a) => [a.slug, a]));
  assert.equal(uiApps.size, AITHERIUM_PRODUCTION_APPS.length);
  for (const app of AITHERIUM_PRODUCTION_APPS) {
    const uiApp = uiApps.get(app.slug);
    assert.ok(uiApp, `UI manifest missing ${app.slug}`);
    assert.equal(uiApp.url, app.url);
    assert.equal(uiApp.price_cents, app.price_cents);
    assert.equal(uiApp.access_mode, app.access_mode);
  }
  assert.equal(api.AITHERIUM_PRODUCTION_MANIFEST.resources.length, AITHERIUM_DEFAULT_RESOURCES.length);
});
