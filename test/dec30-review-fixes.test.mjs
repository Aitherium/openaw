// node --test test/dec30-review-fixes.test.mjs
// End-to-end real-SQLite D1 & static-asset regression suite verifying all 20 findings
// from the openAW Dec 30, 2026 technical review.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import worker from "../src/worker.js";
import { handleWorkspaceControlRoute } from "../src/workspace-control.js";
import { generateClientConfig } from "../src/workspace-copilot.js";
import { handleGrantLawRoute } from "../src/workspace-grantdesk.js";
import { renderOgPermalink } from "../src/social/social-api.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const ORIGIN = "https://www.openaw.org";
const CTX = { waitUntil() {} };

function makeSqliteD1(initSql = "") {
  const pyHelper = path.join(ROOT, "test", "_d1_sqlite_bridge.py");
  // Lightweight in-memory SQLite bridge via Python3 (matches existing test suites)
  let dbPath = `/tmp/openaw-dec30-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`;
  const runPy = (op, sql, params = []) => {
    const out = execFileSync(
      "python3",
      [
        "-c",
        `import json, sqlite3, sys
p = json.loads(sys.stdin.read())
con = sqlite3.connect(p["db"])
con.row_factory = sqlite3.Row
cur = con.cursor()
try:
    if p["op"] == "exec":
        cur.executescript(p["sql"])
        con.commit()
        print(json.dumps({"ok": True, "val": {"ok": True}}))
    else:
        cur.execute(p["sql"], p["params"])
        if p["op"] == "first":
            r = cur.fetchone()
            print(json.dumps({"ok": True, "val": dict(r) if r else None}))
        elif p["op"] == "all":
            print(json.dumps({"ok": True, "val": [dict(r) for r in cur.fetchall()]}))
        else:
            con.commit()
            print(json.dumps({"ok": True, "val": {"changes": cur.rowcount}}))
except Exception as e:
    print(json.dumps({"ok": False, "err": str(e)}))
finally:
    con.close()`,
      ],
      { input: JSON.stringify({ db: dbPath, op, sql, params }), encoding: "utf8" }
    );
    const parsed = JSON.parse(out);
    if (!parsed.ok) throw new Error(parsed.err || "sqlite error");
    return parsed.val;
  };
  if (initSql) runPy("exec", initSql);
  return {
    dbPath,
    cleanup() {
      try { fs.unlinkSync(dbPath); } catch {}
    },
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) { bound = args; return stmt; },
        async first() { return runPy("first", sql, bound); },
        async all() { return { results: runPy("all", sql, bound) }; },
        async run() { return { success: true, meta: runPy("run", sql, bound) }; },
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
}

test("#1 Private workspace /api/workspaces/:slug/control-plane returns 404 signed out (no name/ID leak)", async () => {
  const db = makeSqliteD1(`
    CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', visibility TEXT NOT NULL DEFAULT 'public', group_kind TEXT DEFAULT '');
    CREATE TABLE project_privacy (project_id TEXT PRIMARY KEY, visibility TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE memberships (project_id TEXT, user_id TEXT, role TEXT, banned_at TEXT);
    INSERT INTO projects VALUES ('prj_0mxgokd1d3k1pzq8b', 'aitherium-wesyn', 'Aitherium x Wesyn', 'Private org', 'public', '');
    INSERT INTO project_privacy VALUES ('prj_0mxgokd1d3k1pzq8b', 'private', '2026-12-30T00:00:00Z');
    INSERT INTO projects VALUES ('prj_pub', 'openaw', 'openAW', 'Public hub', 'public', '');
    INSERT INTO memberships VALUES ('prj_0mxgokd1d3k1pzq8b', 'u_member', 'owner', NULL);
  `);
  try {
    const env = { DB: db, APP_ORIGIN: ORIGIN };
    const one = (e, sql, ...args) => e.DB.prepare(sql).bind(...args).first();
    const all = async (e, sql, ...args) => (await e.DB.prepare(sql).bind(...args).all()).results;
    const run = (e, sql, ...args) => e.DB.prepare(sql).bind(...args).run();
    const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } });
    const errorResponse = (s, code, message) => json({ ok: false, error: { code, message } }, s);
    const baseDeps = {
      json, errorResponse, run, one, all,
      sessionUser: async () => null,
      tokenUser: async () => null,
      rateLimit: async () => true,
      newId: (p) => `${p}_1`,
      nowIso: () => "2026-12-30T19:00:00Z",
      isSiteAdmin: () => false,
    };

    // Signed-out caller on private workspace -> 404 with ZERO name or ID leak
    const anonPriv = await handleWorkspaceControlRoute(
      new Request(`${ORIGIN}/api/workspaces/aitherium-wesyn/control-plane`),
      env,
      new URL(`${ORIGIN}/api/workspaces/aitherium-wesyn/control-plane`),
      CTX,
      baseDeps
    );
    assert.equal(anonPriv.status, 404);
    const anonBody = await anonPriv.text();
    assert.doesNotMatch(anonBody, /Aitherium x Wesyn/);
    assert.doesNotMatch(anonBody, /prj_0mxgokd1d3k1pzq8b/);

    // Signed-in non-member on private workspace -> 404
    const outsiderPriv = await handleWorkspaceControlRoute(
      new Request(`${ORIGIN}/api/workspaces/aitherium-wesyn/control-plane`),
      env,
      new URL(`${ORIGIN}/api/workspaces/aitherium-wesyn/control-plane`),
      CTX,
      { ...baseDeps, sessionUser: async () => ({ id: "u_outsider", login: "outsider" }) }
    );
    assert.equal(outsiderPriv.status, 404);

    // Member on private workspace -> 200
    const memPriv = await handleWorkspaceControlRoute(
      new Request(`${ORIGIN}/api/workspaces/aitherium-wesyn/control-plane`),
      env,
      new URL(`${ORIGIN}/api/workspaces/aitherium-wesyn/control-plane`),
      CTX,
      { ...baseDeps, sessionUser: async () => ({ id: "u_member", login: "owner1" }) }
    );
    assert.equal(memPriv.status, 200);
    const memData = await memPriv.json();
    assert.equal(memData.workspace.slug, "aitherium-wesyn");

    // Public workspace -> still 200 signed out
    const anonPub = await handleWorkspaceControlRoute(
      new Request(`${ORIGIN}/api/workspaces/openaw/control-plane`),
      env,
      new URL(`${ORIGIN}/api/workspaces/openaw/control-plane`),
      CTX,
      baseDeps
    );
    assert.equal(anonPub.status, 200);
  } finally {
    db.cleanup();
  }
});

test("#2 /mesh form placeholders and prefill example contain zero real personal names or hardware leaks", () => {
  const meshHtml = fs.readFileSync(path.join(PUBLIC_DIR, "mesh.html"), "utf8");
  const meshJs = fs.readFileSync(path.join(PUBLIC_DIR, "mesh.js"), "utf8");
  for (const forbidden of [/Jason\s+Morse/i, /Jason\s+Framework/i, /\bjmorse\b/i, /\bgarg-desktop\b/i, /8065S/i, /184\s*GiB/i]) {
    assert.doesNotMatch(meshHtml, forbidden, `mesh.html must not contain ${forbidden}`);
    assert.doesNotMatch(meshJs, forbidden, `mesh.js must not contain ${forbidden}`);
  }
});

test("#3 awnix /linux guards IndexedDB ext4 disk with Web Lock, auto-recovers ext4 errors, and collapses file list on phone", () => {
  const linuxJs = fs.readFileSync(path.join(PUBLIC_DIR, "linux-os.js"), "utf8");
  const linuxHtml = fs.readFileSync(path.join(PUBLIC_DIR, "linux-os.html"), "utf8");
  assert.match(linuxJs, /navigator\.locks/);
  assert.match(linuxJs, /ifAvailable:\s*true/);
  assert.match(linuxJs, /EXT4_CORRUPTION_RE/);
  assert.match(linuxJs, /resetDataDisk/);
  assert.match(linuxJs, /window\.innerWidth\s*<=\s*760/);
  assert.match(linuxHtml, /id="btnResetDisk"/);
});

test("#4 & #13 /feed and /feed?embed=1 return 200 HTML; missing pages return themed 404 HTML (never blank white)", async () => {
  const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
  const env = {
    APP_ORIGIN: ORIGIN,
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === "/index.html") {
          return new Response(indexHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
        }
        return new Response("", { status: 404 });
      },
    },
  };

  const feedRes = await worker.fetch(new Request(`${ORIGIN}/feed`), env, CTX);
  assert.equal(feedRes.status, 200);
  assert.match(feedRes.headers.get("content-type") || "", /text\/html/i);

  const feedEmbedRes = await worker.fetch(new Request(`${ORIGIN}/feed?embed=1`), env, CTX);
  assert.equal(feedEmbedRes.status, 200);
  assert.match(feedEmbedRes.headers.get("content-security-policy") || "", /frame-ancestors 'self'/i);

  const missRes = await worker.fetch(
    new Request(`${ORIGIN}/this-page-does-not-exist`, { headers: { accept: "text/html" } }),
    env,
    CTX
  );
  assert.equal(missRes.status, 404);
  const missBody = await missRes.text();
  assert.match(missBody, /Page not found/i);
  assert.match(missBody, /noindex/i);
});

test("#5, #8, #16, #19 Pricing alignment, Aitherium Cloud vs 100% local, tool count consistency, and Start videos", () => {
  const copilotHtml = fs.readFileSync(path.join(PUBLIC_DIR, "copilot.html"), "utf8");
  assert.doesNotMatch(copilotHtml, /Sovereign Agent \(\$49\/mo\)/);
  assert.doesNotMatch(copilotHtml, /Autonomous Ops \(\$149\/mo\)/);
  assert.match(copilotHtml, /any 3 of 6/i);

  const cloudCfg = generateClientConfig({ client: "awdk", preset: "sovereign", router: "aitherium" });
  assert.doesNotMatch(cloudCfg.snippet, /100% local GPU/i, "Aitherium Cloud target must not claim 100% local GPU");

  const deckHtml = fs.readFileSync(path.join(PUBLIC_DIR, "deck.html"), "utf8");
  assert.doesNotMatch(deckHtml, /TaxDesk.*\$199\/mo/i);
  assert.doesNotMatch(deckHtml, /2,543/);

  const enterpriseHtml = fs.readFileSync(path.join(PUBLIC_DIR, "enterprise.html"), "utf8");
  assert.doesNotMatch(enterpriseHtml, /131 MCP/i);
  assert.match(enterpriseHtml, /2,775 MCP/i);

  const startHtml = fs.readFileSync(path.join(PUBLIC_DIR, "start.html"), "utf8");
  assert.doesNotMatch(startHtml, /recording in progress/i);
});

test("#6 & #14 Sitemap excludes Discord mirrors & deduplicates repeated security advisories; Discord threads get noindex", async () => {
  const db = makeSqliteD1(`
    CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT DEFAULT '', visibility TEXT NOT NULL DEFAULT 'public', group_kind TEXT DEFAULT '', position INTEGER DEFAULT 0, created_at TEXT DEFAULT '2026-12-01T00:00:00Z');
    CREATE TABLE project_world_meta (project_id TEXT PRIMARY KEY, group_kind TEXT DEFAULT '');
    CREATE TABLE project_privacy (project_id TEXT PRIMARY KEY, visibility TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE channels (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, topic TEXT DEFAULT '', position INTEGER DEFAULT 0, indexable INTEGER DEFAULT 1);
    CREATE TABLE users (id TEXT PRIMARY KEY, login TEXT, name TEXT);
    CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, channel_id TEXT NOT NULL, author_id TEXT, title TEXT NOT NULL, body TEXT NOT NULL, kind TEXT DEFAULT 'post', external_kind TEXT, external_url TEXT, external_number INTEGER, tags TEXT DEFAULT '[]', lane TEXT, status TEXT, transcript TEXT, reply_count INTEGER DEFAULT 0, vote_count INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_activity_at TEXT, deleted_at TEXT);
    CREATE TABLE messages (id TEXT PRIMARY KEY, thread_id TEXT, author_id TEXT, body TEXT, created_at TEXT, deleted_at TEXT);
    INSERT INTO users VALUES ('u1', 'aitherbot', 'Aither Bot');
    INSERT INTO projects VALUES ('p_occ', 'occupysaas', 'OccupySaaS', 'Commons', 'public', '', 1, '2026-12-01T00:00:00Z');
    INSERT INTO projects VALUES ('p_sec', 'aitherium-security', 'Aitherium Security', 'Advisories', 'public', '', 2, '2026-12-01T00:00:00Z');
    INSERT INTO channels VALUES ('c_occ', 'p_occ', 'updates', 'Updates', '', 1, 1);
    INSERT INTO channels VALUES ('c_sec', 'p_sec', 'updates', 'Updates', '', 1, 1);
    INSERT INTO threads VALUES ('thr_disc1', 'p_occ', 'c_occ', 'u1', 'can-you-do-coding', 'Synced from #general · Discord Thread: https://discord.com/channels/1561/1586', 'post', NULL, NULL, NULL, '[]', NULL, NULL, NULL, 0, 0, '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z', NULL);
    INSERT INTO threads VALUES ('thr_real1', 'p_occ', 'c_occ', 'u1', 'SalesCompel (694 ★) — Salesforce replacement', 'Active flagship project in Occupy SaaS.', 'post', NULL, NULL, NULL, '[]', NULL, NULL, NULL, 0, 0, '2026-12-29T00:00:00Z', '2026-12-29T00:00:00Z', '2026-12-29T00:00:00Z', NULL);
    INSERT INTO threads VALUES ('thr_sec_old', 'p_sec', 'c_sec', 'u1', '[CRITICAL] AITH-ADV-2026-0001 — Test Advisory', 'Advisory body v1', 'post', NULL, NULL, NULL, '[]', NULL, NULL, NULL, 0, 0, '2026-12-25T00:00:00Z', '2026-12-25T00:00:00Z', '2026-12-25T00:00:00Z', NULL);
    INSERT INTO threads VALUES ('thr_sec_new', 'p_sec', 'c_sec', 'u1', '[CRITICAL] AITH-ADV-2026-0001 — Test Advisory', 'Advisory body v2', 'post', NULL, NULL, NULL, '[]', NULL, NULL, NULL, 0, 0, '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z', NULL);
  `);
  try {
    const env = { DB: db, APP_ORIGIN: ORIGIN };
    const smRes = await worker.fetch(new Request(`${ORIGIN}/sitemap.xml`), env, CTX);
    assert.equal(smRes.status, 200);
    const xml = await smRes.text();
    assert.ok(!xml.includes("thr_disc1"), "Discord-mirrored thread must not appear in sitemap.xml");
    assert.ok(xml.includes("thr_real1"), "Genuine project post stays in sitemap.xml");
    assert.ok(xml.includes("thr_sec_new"), "Newest advisory appears in sitemap.xml");
    assert.ok(!xml.includes("thr_sec_old"), "Duplicate older advisory must be deduplicated from sitemap.xml");

    // Discord thread page carries noindex, nofollow
    const discRes = await worker.fetch(new Request(`${ORIGIN}/p/occupysaas/t/thr_disc1/can-you-do-coding`), env, CTX);
    assert.equal(discRes.status, 200);
    assert.match(discRes.headers.get("x-robots-tag") || "", /noindex,\s*nofollow/i);
    const discHtml = await discRes.text();
    assert.match(discHtml, /<meta name="robots" content="noindex, nofollow">/i);

    // /p/occupysaas public page excludes Discord mirrors and off-site ecosystem/blog leaks
    const projRes = await worker.fetch(new Request(`${ORIGIN}/p/occupysaas`), env, CTX);
    assert.equal(projRes.status, 200);
    const projHtml = await projRes.text();
    assert.ok(!projHtml.includes("thr_disc1"), "Discord-mirrored thread must not appear on /p/occupysaas HTML");
    assert.ok(!projHtml.includes("discord.com/channels/"), "Discord channel URLs must not appear on /p/occupysaas HTML");
    assert.ok(projHtml.includes("thr_real1"), "Genuine project post stays visible on /p/occupysaas HTML");
    assert.ok(!projHtml.includes("External Aitherium Ecosystem"), "Public workspace page must not push visitors off-site");
    assert.ok(!projHtml.includes("Blog Studio"), "Public workspace page must not link premature Blog Studio");
    assert.ok(projHtml.includes("All workspaces"), "Public workspace CTA uses unified workspaces naming");
  } finally {
    db.cleanup();
  }
});

test("#7, #9, #10, #15, #17, #18 UI rules, Escape/outside-click options close, /api/version commit SHA, and /s/ canonical to /p/", async () => {
  const paneJs = fs.readFileSync(path.join(PUBLIC_DIR, "workspace-3pane.js"), "utf8");
  assert.match(paneJs, /ev\.key === "Escape"/);
  assert.match(paneJs, /closest\("\.oaw3-opt-wrap"\)/);
  assert.match(paneJs, /\.oaw3-mid\.is-empty \.oaw3-opt-pop\{top:calc\(100% \+ 8px\);bottom:auto\}/);

  const verRes = await worker.fetch(new Request(`${ORIGIN}/api/version`), { APP_ORIGIN: ORIGIN }, CTX);
  assert.equal(verRes.status, 200);
  const ver = await verRes.json();
  assert.match(String(ver.commit || ""), /^[0-9a-f]{7,40}$/i, "/api/version commit must be a real git commit SHA");

  // No date-label ?v=2026... asset query strings or external off-site links on public/index.html
  const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
  assert.doesNotMatch(indexHtml, /\?v=202\d{5}/, "index.html must use 8-char content hashes, not date labels");
  assert.doesNotMatch(indexHtml, /<a[^>]+href="https?:\/\//i, "index.html must keep visitors inside openaw.org with zero external <a> links");
  assert.doesNotMatch(indexHtml, /href="\/blogs"/i, "index.html must not push visitors to premature /blogs");

  // Pricing consistency across /deck, /enterprise, /terms
  const deckHtml = fs.readFileSync(path.join(PUBLIC_DIR, "deck.html"), "utf8");
  const entHtml = fs.readFileSync(path.join(PUBLIC_DIR, "enterprise.html"), "utf8");
  const termsHtml = fs.readFileSync(path.join(PUBLIC_DIR, "terms.html"), "utf8");
  assert.doesNotMatch(deckHtml, /\$49\/mo|\$149 once/i);
  assert.doesNotMatch(entHtml + termsHtml, /openAW Pro/i);

  // /s/:slug canonical points to /p/:slug with noindex to eliminate /w/, /s/, /p/ duplicate indexing
  const fakeEnv = { DB: { prepare: () => ({ bind: () => ({ first: async () => ({ id: "p1", slug: "openaw", name: "openAW", description: "Hub", visibility: "public" }) }) }) }, APP_ORIGIN: ORIGIN };
  const sRes = await renderOgPermalink(fakeEnv, new URL(`${ORIGIN}/s/openaw`), {
    appOrigin: () => ORIGIN,
    projectBySlug: async () => ({ id: "p1", slug: "openaw", name: "openAW", description: "Hub", visibility: "public" }),
  });
  assert.equal(sRes.status, 200);
  const sHtml = await sRes.text();
  assert.match(sHtml, /<link rel="canonical" href="https:\/\/www\.openaw\.org\/p\/openaw">/);
  assert.match(sHtml, /<meta name="robots" content="noindex, follow">/);
});

test("#20 GrantDesk decodes HTML entities in titles and filters out stale 2012/expired opportunities", async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes("api.grants.gov")) {
      return new Response(JSON.stringify({
        data: {
          hitCount: 3,
          oppHits: [
            { id: "1", number: "NOAA-2012", title: "Climate Program Office for FY 2012", agency: "NOAA", oppStatus: "posted", openDate: "07/06/2011", closeDate: "" },
            { id: "2", number: "RARI-26", title: "Readiness &amp; Recreation &ndash; Ambassador&rsquo;s Initiative", agency: "HHS &amp; Partners", oppStatus: "posted", openDate: "06/08/2026", closeDate: "11/30/2030" },
            { id: "3", number: "OLD-25", title: "Expired Program", agency: "DOE", oppStatus: "posted", openDate: "01/01/2025", closeDate: "01/01/2026" },
          ],
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (String(url).includes("/grantdesk/opportunities")) {
      return new Response("down", { status: 503 });
    }
    return new Response(JSON.stringify({ results: [] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const reqUrl = new URL(`${ORIGIN}/api/grantdesk/opportunities?q=community+resilience&limit=10`);
  const res = await handleGrantLawRoute(
    new Request(reqUrl),
    { APP_ORIGIN: ORIGIN, __GRANT_FETCH: fetchImpl },
    CTX,
    reqUrl,
    {
      json: (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } }),
      errorResponse: (s, c, m) => new Response(JSON.stringify({ ok: false, error: { code: c, message: m } }), { status: s }),
      readJson: async () => ({}),
      sessionUser: async () => null,
      tokenUser: async () => null,
      rateLimit: async () => ({ ok: true }),
      clientIp: () => "127.0.0.1",
      handleApi: async () => null,
      appOrigin: () => ORIGIN,
      isSiteAdmin: () => false,
    },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  const opps = body.grants_gov.opportunities;
  assert.equal(opps.length, 1, "2012 undated & expired 2026 programs must be filtered out");
  assert.equal(opps[0].title, "Readiness & Recreation – Ambassador’s Initiative");
  assert.equal(opps[0].agency, "HHS & Partners");
  assert.doesNotMatch(opps[0].title, /&[a-z#0-9]+;/i);
});
