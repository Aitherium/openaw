// node --test cloudflare/openaw-app/test/week1-ask-backend.test.mjs
// Verifies Week-1 Audit Backend Fixes (#8, #9, #10, #13-server, #16-server) against REAL SQLite D1:
// - #8: Live clock bypass (city + bare "what time is it?"), fresh/bypass_cache flags, verbatim numeric
//       factual discipline in synthesis prompts, and reusable 10-question release eval list + validator.
// - #9: Concise Ask style forwarded to a30.sh (no 4-section report walls on simple Ask) while keeping
//       Deep Research structured and entity disambiguation intact.
// - #10: Server-truth GET /api/search/quota (signed-out guest_ip + signed-in user) matching POST /api/search
//        & POST /api/research counters 1:1, plus quota object on JSON 200, SSE done, 401/402, and 429 responses.
// - #13-server: Family Home (group_kind="family") seeds family-friendly channels only (zero #dev/rfcs/roadmap/github)
//               while keeping community/team project channels unchanged.
// - #16-server: D1 workspace_os_chat_messages.sources_json schema + idempotent ALTER TABLE migration,
//               sanitized source persistence on POST /api/os/chat/threads/:id/messages, and hydration on GET.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

import worker from "../src/worker.js";
const A30_TEMPLATES_URL = new URL("../../a30-sh/src/templates.js", import.meta.url);
const a30Templates = fs.existsSync(A30_TEMPLATES_URL)
  ? await import(A30_TEMPLATES_URL.href)
  : null;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://www.openaw.org";

// ── Reusable 10-Question Week-1 Release Eval Harness (#8) ────────────────────

export const WEEK1_RELEASE_EVAL_QUESTIONS = Object.freeze([
  {
    id: "q01_clock_bare",
    category: "clock",
    query: "what time is it?",
    expectUncached: true,
    requireConcise: true,
    requireCitation: false,
    expectedPatterns: [/UTC/i, /\d{1,2}:\d{2}/],
  },
  {
    id: "q02_clock_city",
    category: "clock",
    query: "What time is it in Tokyo?",
    expectUncached: true,
    requireConcise: true,
    requireCitation: false,
    expectedPatterns: [/Tokyo/i, /\d{1,2}:\d{2}/],
  },
  {
    id: "q03_passport_fee_verbatim",
    category: "numeric_fee",
    query: "How much does a US adult passport book renewal by mail cost?",
    snippet: "Adult passport book renewal by mail (Form DS-82) costs $130 with no execution fee.",
    requireConcise: true,
    requireCitation: true,
    requiredVerbatimNumbers: ["$130"],
    forbiddenNumbers: ["$165", "$35"],
  },
  {
    id: "q04_tax_deadline_verbatim",
    category: "date_deadline",
    query: "What is the federal income tax filing deadline in 2026?",
    snippet: "The IRS federal income tax filing deadline for 2025 returns is April 15, 2026.",
    requireConcise: true,
    requireCitation: true,
    expectedPatterns: [/April\s+15,?\s+2026/i],
  },
  {
    id: "q05_everyday_concise",
    category: "everyday_fact",
    query: "How long does it take to hard boil an egg?",
    snippet: "Hard-boiled eggs typically take 9 to 12 minutes in gently boiling water depending on desired firmness.",
    requireConcise: true,
    requireCitation: true,
    requiredVerbatimNumbers: ["9", "12"],
  },
  {
    id: "q06_homeos_groundtruth",
    category: "first_party",
    query: "What is HomeOS?",
    requireConcise: true,
    requireCitation: true,
    expectedPatterns: [/Aitherium/i, /BSL\s*1\.1/i, /pip install awdk/i],
    forbiddenPatterns: [/SmartThings/i, /Echo Show/i],
  },
  {
    id: "q07_openaw_identity",
    category: "first_party",
    query: "Who built openAW and is it a nonprofit?",
    snippet: "openAW is built by Aitherium, LLC (a private software company, not a nonprofit) under AGPL-3.0.",
    requireConcise: true,
    requireCitation: true,
    expectedPatterns: [/Aitherium/i, /not\s+a\s+non-?profit/i, /AGPL-3\.0/i],
  },
  {
    id: "q08_entity_disambiguation",
    category: "entity_safety",
    query: "Who is Jordan Taylor?",
    requireConcise: false,
    requireCitation: true,
    expectedPatterns: [/distinct|multiple|racing|software/i],
  },
  {
    id: "q09_retirement_limit_verbatim",
    category: "numeric_threshold",
    query: "What is the 401(k) employee contribution limit for 2025?",
    snippet: "For 2025, the IRS 401(k) employee elective deferral limit is $23,500.",
    requireConcise: true,
    requireCitation: true,
    requiredVerbatimNumbers: ["$23,500"],
    forbiddenNumbers: ["$23,000", "$24,500"],
  },
  {
    id: "q10_complete_cited_fact",
    category: "non_truncation",
    query: "What is the capital of Australia?",
    snippet: "Canberra is the capital city of Australia, selected in 1908.",
    requireConcise: true,
    requireCitation: true,
    expectedPatterns: [/Canberra/i],
  },
]);

const REPORT_WALL_RE = /(?:^|\n)\s*#{1,4}\s*(?:\d+\.\s*)?(?:Executive\s+Answer|Key\s+Findings|Trade-?Offs\s*(?:&|and)?\s*Watchpoints|Recommended\s+Next\s+Actions)\b/i;

export function validateAskEvalAnswer(spec, response) {
  const failures = [];
  const answer = String((response && (response.answer || response.synthesis)) || "").trim();
  if (!answer) {
    failures.push("empty answer");
    return { ok: false, failures };
  }
  if (spec.expectUncached && response.cached === true) {
    failures.push("expected uncached live response (cached: false)");
  }
  if (spec.requireConcise) {
    if (REPORT_WALL_RE.test(answer)) {
      failures.push("answer contains forced 4-section report wall heading");
    }
    if (answer.length > 900) {
      failures.push(`concise answer too long (${answer.length} chars > 900)`);
    }
  }
  if (spec.requireCitation && !/\[\d+\]/.test(answer)) {
    failures.push("missing inline [n] citation");
  }
  const looksTruncated =
    answer.length >= 40 &&
    !/[.!?"')\]`*_]$/.test(answer) &&
    (/(?:,\s*\d{1,3}|[,:;(\[-])$/.test(answer) || /\b(?:and|or|the|of|to|in|on|at|for|with|by|from|a|an|is|are|was|were|as)$/i.test(answer));
  if (looksTruncated) {
    failures.push("answer appears truncated mid-sentence");
  }
  for (const num of spec.requiredVerbatimNumbers || []) {
    if (!answer.includes(num)) failures.push(`missing verbatim numeric fact: ${num}`);
  }
  for (const badNum of spec.forbiddenNumbers || []) {
    if (answer.includes(badNum)) failures.push(`contains fabricated/contradictory figure: ${badNum}`);
  }
  for (const re of spec.expectedPatterns || []) {
    if (!re.test(answer)) failures.push(`missing expected pattern: ${re}`);
  }
  for (const re of spec.forbiddenPatterns || []) {
    if (re.test(answer)) failures.push(`matched forbidden pattern: ${re}`);
  }
  return { ok: failures.length === 0, failures };
}

// ── Real SQLite D1 Test Harness ──────────────────────────────────────────────

const SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  github_id INTEGER UNIQUE,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  gh_created_at TEXT,
  age_attested_at TEXT,
  tos_accepted_at TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT 'read',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  repo TEXT,
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public',
  join_policy TEXT NOT NULL DEFAULT 'open',
  discussion_policy TEXT NOT NULL DEFAULT 'open',
  group_kind TEXT NOT NULL DEFAULT 'community',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE memberships (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  banned_at TEXT,
  coc_accepted_at TEXT,
  verified_via TEXT,
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  topic TEXT DEFAULT '',
  guide TEXT DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  lanes INTEGER NOT NULL DEFAULT 0,
  indexable INTEGER NOT NULL DEFAULT 0,
  slow_mode_s INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE(project_id, key)
);
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

const PY_BRIDGE = `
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
            out = {"ok": False, "error": "bad op"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function createSqliteD1() {
  const proc = spawn("python3", ["-u", "-c", PY_BRIDGE], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const waiters = [];
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      const w = waiters.shift();
      if (w) w.resolve(JSON.parse(line));
    }
  });
  let closed = false;
  const rpc = (payload) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new Error("DB closed"));
      waiters.push({ resolve, reject });
      proc.stdin.write(JSON.stringify(payload) + "\n");
    }).then((res) => {
      if (!res.ok) throw new Error(res.error);
      return res;
    });

  const prepare = (sql) => {
    let args = [];
    const stmt = {
      bind(...a) {
        args = a.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async first(col) {
        const r = await rpc({ op: "query", sql, args, mode: "first" });
        if (!r.result) return null;
        return col ? r.result[col] : r.result;
      },
      async all() {
        const r = await rpc({ op: "query", sql, args, mode: "all" });
        return { results: r.results };
      },
      async run() {
        const r = await rpc({ op: "query", sql, args, mode: "run" });
        return { success: true, meta: { changes: r.changes } };
      },
    };
    return stmt;
  };

  return {
    prepare,
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    async exec(sql) {
      await rpc({ op: "exec", sql });
    },
    close() {
      if (closed) return;
      closed = true;
      try { proc.stdin.end(); } catch {}
      try { proc.kill(); } catch {}
    },
  };
}

const dbs = [];
after(() => {
  for (const d of dbs) d.close();
});

async function makeDb() {
  const db = createSqliteD1();
  dbs.push(db);
  await db.exec(SCHEMA_SQL);
  return db;
}

function sha256hex(s) {
  return createHash("sha256").update(s).digest("hex");
}

async function seedUserWithPat(db, { id, login, name, pat, scopes = "read write" }) {
  const now = new Date().toISOString();
  await db
    .prepare("INSERT INTO users (id, login, name, age_attested_at, tos_accepted_at) VALUES (?,?,?,?,?)")
    .bind(id, login, name, now, now)
    .run();
  await db
    .prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at) VALUES (?,?,?,?,?,?)")
    .bind(`tok_${id}`, id, "test-pat", sha256hex(pat), scopes, "2099-01-01T00:00:00.000Z")
    .run();
}

function makeEnv(db, overrides = {}) {
  return {
    DB: db,
    APP_ORIGIN: ORIGIN,
    API_ORIGIN: "https://api.aitherium.com",
    RL_WRITE: { async limit() { return { success: true }; } },
    RL_AUTH: { async limit() { return { success: true }; } },
    RL_MCP: { async limit() { return { success: true }; } },
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

test("#8: Live clock queries (city + bare) and fresh/bypass flags always bypass cache, and 10-question eval harness validates accurately", async () => {
  const db = await makeDb();
  let a30Calls = 0;
  const a30Binding = {
    async fetch(req) {
      a30Calls += 1;
      const body = await req.json();
      return new Response(
        JSON.stringify({
          ok: true,
          query: body.query,
          mode: body.mode,
          results: [
            {
              title: "US Department of State Passport Fees",
              url: "https://travel.state.gov/passport-fees",
              snippet: "Adult passport book renewal by mail (Form DS-82) costs $130 with no execution fee.",
              specialist: "hera",
            },
          ],
          answer: `Call #${a30Calls}: Adult US passport book renewal by mail costs $130 with no execution fee [1].`,
          engine: "sovereign:aitherzeal-35b",
          elapsed_ms: 15,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  };
  const env = makeEnv(db, {
    AWBEAM_EDGE_SIGNING_KEY: "test-signing-key-week1",
    A30_SH_ORIGIN: "https://a30.sh",
    A30_SH: a30Binding,
  });

  // 1a. Bare "what time is it?" bypasses cache and returns live edge clock
  const bareClockRes = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.10" },
      body: JSON.stringify({ query: "what time is it?", synthesize: true }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(bareClockRes.status, 200);
  assert.equal(bareClockRes.headers.get("cache-control"), "no-store");
  const bareClock = await bareClockRes.json();
  assert.equal(bareClock.cached, false);
  assert.equal(bareClock.edge_engine, "openaw:edge-clock");
  assert.match(bareClock.answer, /UTC/i);
  assert.equal(a30Calls, 0, "clock query must resolve at edge without calling upstream");

  // 1b. City clock query "What time is it in Tokyo?" also bypasses cache in both JSON & SSE
  const tokyoRes = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.10" },
      body: JSON.stringify({ query: "What time is it in Tokyo?", synthesize: true }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(tokyoRes.status, 200);
  const tokyo = await tokyoRes.json();
  assert.equal(tokyo.cached, false);
  assert.equal(tokyo.provider, "openaw:clock");
  assert.match(tokyo.answer, /Tokyo/i);

  const tokyoSseRes = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.10" },
      body: JSON.stringify({ query: "What time is it in Tokyo?", synthesize: true, stream: true }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(tokyoSseRes.status, 200);
  const tokyoSseText = await tokyoSseRes.text();
  const tokyoEvents = tokyoSseText
    .split("\n\n")
    .filter((b) => b.startsWith("data:"))
    .map((b) => JSON.parse(b.slice(5).trim()));
  const tokyoDone = tokyoEvents.find((e) => e.type === "done");
  assert.ok(tokyoDone);
  assert.equal(tokyoDone.cached, false);
  assert.equal(tokyoDone.provider, "openaw:clock");

  // 2. Non-clock query caches on first call, hits D1 cache on second, and bypasses cache on use_cache:false, fresh:true, bypass_cache:true
  const qBody = { query: "US adult passport book renewal fee by mail", synthesize: true };
  const r1 = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.11" },
      body: JSON.stringify(qBody),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(r1.status, 200);
  const d1 = await r1.json();
  assert.equal(a30Calls, 1);
  assert.match(d1.answer, /Call #1/);

  const r2 = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.11" },
      body: JSON.stringify(qBody),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(r2.status, 200);
  const d2 = await r2.json();
  assert.equal(d2.cached, true);
  assert.equal(r2.headers.get("x-openaw-cache"), "HIT-D1");
  assert.equal(a30Calls, 1, "repeat query without bypass flags should hit D1 cache");

  for (const [flagName, flagVal] of [["use_cache", false], ["fresh", true], ["bypass_cache", true]]) {
    const before = a30Calls;
    const rb = await worker.fetch(
      new Request(`${ORIGIN}/api/search`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.12" },
        body: JSON.stringify({ ...qBody, [flagName]: flagVal }),
      }),
      env,
      { waitUntil() {} }
    );
    assert.equal(rb.status, 200);
    const dbBody = await rb.json();
    assert.equal(a30Calls, before + 1, `${flagName}=${flagVal} must bypass cache and hit live engine`);
    assert.notEqual(dbBody.cached, true, `${flagName}=${flagVal} must not return cached: true`);
  }

  // 3. Factual discipline prompt contract in worker.js & a30-sh/src/templates.js
  const workerSrc = fs.readFileSync(path.join(APP_ROOT, "src/worker.js"), "utf8");
  assert.match(workerSrc, /Strict Factual Discipline:[\s\S]{0,220}VERBATIM/i);
  assert.match(workerSrc, /NEVER invent extra fees/i);

  // 4. 10-question release eval list & validator checks
  assert.equal(WEEK1_RELEASE_EVAL_QUESTIONS.length, 10, "release eval suite must contain exactly 10 questions");
  assert.equal(validateAskEvalAnswer(WEEK1_RELEASE_EVAL_QUESTIONS[0], bareClock).ok, true);
  assert.equal(validateAskEvalAnswer(WEEK1_RELEASE_EVAL_QUESTIONS[1], tokyo).ok, true);
  assert.equal(validateAskEvalAnswer(WEEK1_RELEASE_EVAL_QUESTIONS[2], d1).ok, true);

  // Validator catches invented fee ($165 / $35) and catches forced 4-section report walls
  const badFee = validateAskEvalAnswer(WEEK1_RELEASE_EVAL_QUESTIONS[2], {
    answer: "Renewal costs $130 plus a $35 execution fee for a total of $165 [1].",
  });
  assert.equal(badFee.ok, false);
  assert.ok(badFee.failures.some((f) => f.includes("$35")));

  const badReportWall = validateAskEvalAnswer(WEEK1_RELEASE_EVAL_QUESTIONS[4], {
    answer: "### 1. Executive Answer\nBoil for 9 to 12 minutes [1].\n\n### 2. Key Findings\nUse cold water [1].\n\n### 3. Trade-Offs & Watchpoints\nPeeling varies.\n\n### 4. Recommended Next Actions\nCool in ice bath.",
  });
  assert.equal(badReportWall.ok, false);
  assert.ok(badReportWall.failures.some((f) => f.includes("report wall")));

  // HomeOS live edge answer passes eval question #6
  const homeOsRes = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.13" },
      body: JSON.stringify({ query: "What is HomeOS?", synthesize: true }),
    }),
    env,
    { waitUntil() {} }
  );
  const homeOsData = await homeOsRes.json();
  assert.equal(validateAskEvalAnswer(WEEK1_RELEASE_EVAL_QUESTIONS[5], homeOsData).ok, true);
});

test("#9: Standard Ask sends concise style to a30.sh (no 4-section report wall) while Deep Research stays structured", async () => {
  const db = await makeDb();
  const captured = [];
  const a30Binding = {
    async fetch(req) {
      const u = new URL(req.url);
      const body = await req.json();
      captured.push({ pathname: u.pathname, body });
      if (u.pathname === "/api/ask/stream") {
        const enc = new TextEncoder();
        const stream = new ReadableStream({
          start(c) {
            c.enqueue(
              enc.encode(
                `event: sources\ndata: ${JSON.stringify({ sources: [{ title: "IRS", url: "https://irs.gov/filing", snippet: "April 15, 2026." }] })}\n\n` +
                `event: delta\ndata: ${JSON.stringify({ text: "The federal tax filing deadline is April 15, 2026 [1]." })}\n\n` +
                `event: done\ndata: ${JSON.stringify({ engine: "sovereign:aitherzeal-35b" })}\n\n`
              )
            );
            c.close();
          },
        });
        return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          query: body.query,
          results: [{ title: "IRS", url: "https://irs.gov/filing", snippet: "April 15, 2026." }],
          answer: "The federal tax filing deadline is April 15, 2026 [1].",
          engine: "sovereign:aitherzeal-35b",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  };
  const env = makeEnv(db, {
    AWBEAM_EDGE_SIGNING_KEY: "test-signing-key-concise",
    A30_SH_ORIGIN: "https://a30.sh",
    A30_SH: a30Binding,
  });

  // 1. Standard JSON Ask passes answer_style: "concise" & mode: "quick"
  const sRes = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.20" },
      body: JSON.stringify({ query: "When is the IRS tax filing deadline in 2026?", synthesize: true, use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(sRes.status, 200);
  assert.equal(captured[0].pathname, "/api/search");
  assert.equal(captured[0].body.mode, "quick");
  assert.equal(captured[0].body.answer_style, "concise");

  // 2. Standard SSE Ask passes answer_style: "concise" & mode: "quick"
  const sseRes = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.20" },
      body: JSON.stringify({ query: "When is the IRS tax filing deadline in 2026?", synthesize: true, stream: true, use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(sseRes.status, 200);
  await sseRes.text();
  assert.equal(captured[1].pathname, "/api/ask/stream");
  assert.equal(captured[1].body.mode, "quick");
  assert.equal(captured[1].body.answer_style, "concise");

  // 3. Deep Research omits concise style and stays mode: "deep"
  const rRes = await worker.fetch(
    new Request(`${ORIGIN}/api/research`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "198.51.100.20" },
      body: JSON.stringify({ query: "Compare 2026 IRS filing rules across states", depth: "deep", use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(rRes.status, 200);
  assert.equal(captured[2].pathname, "/api/research");
  assert.equal(captured[2].body.mode, "deep");
  assert.equal(captured[2].body.answer_style, undefined);

  // 4. Verify a30-sh template resolution honors answerStyle: "concise" cleanly (monorepo sibling check)
  if (a30Templates) {
    const {
      BUILTIN_CHAT_TEMPLATES,
      selectTemplateId,
      resolveDynamicTemplate,
      renderTemplateSystemPrompt,
    } = a30Templates;
    const conciseId = selectTemplateId({
      requestedTemplate: "auto",
      query: "How much does a US passport renewal cost?",
      mode: "quick",
      specialistIds: ["themis", "hera"],
      answerStyle: "concise",
    });
    assert.equal(conciseId, "concise_ask");
    const conciseTpl = await resolveDynamicTemplate(null, {
      requestedTemplate: "auto",
      query: "How much does a US passport renewal cost?",
      mode: "quick",
      specialistIds: ["themis", "hera"],
      answerStyle: "concise",
    });
    assert.equal(conciseTpl.id, "concise_ask");
    assert.equal(conciseTpl.output_sections.length, 0);
    assert.ok(conciseTpl.max_tokens <= 480);

    const conciseSysPrompt = renderTemplateSystemPrompt(conciseTpl, {
      activeNames: "Hera",
      mode: "quick",
      query: "How much does a US passport renewal cost?",
    });
    assert.match(conciseSysPrompt, /1-3 crisp, complete sentences/i);
    assert.match(conciseSysPrompt, /VERBATIM/i);
    assert.ok(!/1\.\s*###\s*Executive Answer/i.test(conciseSysPrompt), "concise_ask must NOT inject 4-section report headings");

    // Deep Research stays structured
    const deepId = selectTemplateId({
      requestedTemplate: "auto",
      query: "Compare 2026 IRS filing rules",
      mode: "deep",
      specialistIds: ["lyra"],
      answerStyle: "concise",
    });
    assert.equal(deepId, "research_lyra");

    // Entity disambiguation stays protected even when concise style is requested
    const personId = selectTemplateId({
      requestedTemplate: "auto",
      query: "Who is David Parkhurst?",
      mode: "quick",
      specialistIds: ["hera"],
      answerStyle: "concise",
    });
    assert.equal(personId, "entity_profile");

    // All builtin templates remain intact
    assert.ok(BUILTIN_CHAT_TEMPLATES.some((t) => t.id === "concise_ask"));
    assert.ok(BUILTIN_CHAT_TEMPLATES.some((t) => t.id === "executive_brief"));
  }
});

test("#10: GET /api/search/quota reflects exact server truth for guest IP and signed-in users, and POST /api/search returns quota on JSON, SSE done, 401/402, and 429", async () => {
  const db = await makeDb();
  const a30Binding = {
    async fetch(req) {
      const u = new URL(req.url);
      const body = await req.json();
      if (u.pathname === "/api/ask/stream") {
        const enc = new TextEncoder();
        const stream = new ReadableStream({
          start(c) {
            c.enqueue(enc.encode(`event: delta\ndata: ${JSON.stringify({ text: "Streamed factual answer [1]." })}\n\n`));
            c.enqueue(enc.encode(`event: done\ndata: ${JSON.stringify({ engine: "sovereign:aitherzeal-35b" })}\n\n`));
            c.close();
          },
        });
        return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          query: body.query,
          results: [{ title: "Ref", url: "https://example.org/ref", snippet: "Exact fact." }],
          answer: "Exact fact [1].",
          engine: "sovereign:aitherzeal-35b",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  };
  const env = makeEnv(db, {
    AWBEAM_EDGE_SIGNING_KEY: "test-signing-key-quota",
    A30_SH_ORIGIN: "https://a30.sh",
    A30_SH: a30Binding,
  });

  // 1. Signed-out guest initial quota
  const ip1 = "203.0.113.42";
  const q0Res = await worker.fetch(
    new Request(`${ORIGIN}/api/search/quota`, { headers: { "cf-connecting-ip": ip1, origin: ORIGIN } }),
    env,
    { waitUntil() {} }
  );
  assert.equal(q0Res.status, 200);
  assert.equal(q0Res.headers.get("cache-control"), "no-store");
  const q0 = await q0Res.json();
  assert.equal(q0.ok, true);
  assert.equal(q0.signed_in, false);
  assert.equal(q0.scope, "guest_ip");
  assert.equal(q0.limit, 5);
  assert.equal(q0.used, 0);
  assert.equal(q0.remaining, 5);
  assert.deepEqual(q0.ask, { limit: 5, used: 0, remaining: 5 });
  assert.deepEqual(q0.research, { limit: 1, used: 0, remaining: 1 });
  assert.match(q0.resets_at, /^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/);

  // 2. 1st guest JSON search increments counter & returns quota in JSON
  const s1Res = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": ip1 },
      body: JSON.stringify({ query: "guest quota check 1", synthesize: true, use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(s1Res.status, 200);
  const s1 = await s1Res.json();
  assert.equal(s1.quota.limit, 5);
  assert.equal(s1.quota.used, 1);
  assert.equal(s1.quota.remaining, 4);
  assert.equal(s1.quota.scope, "guest_ip");

  // 3. 2nd guest SSE search includes quota in SSE done event
  const s2Res = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": ip1 },
      body: JSON.stringify({ query: "guest quota check 2", synthesize: true, stream: true, use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(s2Res.status, 200);
  const s2Events = (await s2Res.text())
    .split("\n\n")
    .filter((b) => b.startsWith("data:"))
    .map((b) => JSON.parse(b.slice(5).trim()));
  const s2Done = s2Events.find((e) => e.type === "done");
  assert.ok(s2Done && s2Done.quota, "SSE done event must include quota");
  assert.equal(s2Done.quota.used, 2);
  assert.equal(s2Done.quota.remaining, 3);

  // GET /api/search/quota matches exact live count (2 used, 3 remaining)
  const q2 = await (
    await worker.fetch(new Request(`${ORIGIN}/api/search/quota`, { headers: { "cf-connecting-ip": ip1 } }), env, { waitUntil() {} })
  ).json();
  assert.equal(q2.used, 2);
  assert.equal(q2.remaining, 3);
  assert.equal(q2.ask.used, 2);
  assert.equal(q2.ask.remaining, 3);

  // 4. Exhaust remaining 3 guest asks -> 6th returns 401 with quota.remaining === 0
  for (let i = 3; i <= 5; i++) {
    const r = await worker.fetch(
      new Request(`${ORIGIN}/api/search`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": ip1 },
        body: JSON.stringify({ query: `guest quota check ${i}`, synthesize: true, use_cache: false }),
      }),
      env,
      { waitUntil() {} }
    );
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.quota.used, i);
    assert.equal(d.quota.remaining, 5 - i);
  }
  const s6Res = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": ip1 },
      body: JSON.stringify({ query: "guest quota check 6", synthesize: true, use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(s6Res.status, 401);
  const s6 = await s6Res.json();
  assert.equal(s6.error.code, "guest_trial_exhausted");
  assert.equal(s6.quota.limit, 5);
  assert.equal(s6.quota.used, 5);
  assert.equal(s6.quota.remaining, 0);

  // 5. Guest research tracks research bucket separately (limit: 1)
  const r1Res = await worker.fetch(
    new Request(`${ORIGIN}/api/research`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": ip1 },
      body: JSON.stringify({ query: "guest deep research 1", depth: "deep", use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(r1Res.status, 200);
  const r1Data = await r1Res.json();
  assert.equal(r1Data.quota.limit, 1);
  assert.equal(r1Data.quota.used, 1);
  assert.equal(r1Data.quota.remaining, 0);

  const qAfter = await (
    await worker.fetch(new Request(`${ORIGIN}/api/search/quota`, { headers: { "cf-connecting-ip": ip1 } }), env, { waitUntil() {} })
  ).json();
  assert.deepEqual(qAfter.ask, { limit: 5, used: 5, remaining: 0 });
  assert.deepEqual(qAfter.research, { limit: 1, used: 1, remaining: 0 });

  // Different IP is unaffected
  const qOtherIp = await (
    await worker.fetch(new Request(`${ORIGIN}/api/search/quota`, { headers: { "cf-connecting-ip": "203.0.113.99" } }), env, { waitUntil() {} })
  ).json();
  assert.equal(qOtherIp.used, 0);
  assert.equal(qOtherIp.remaining, 5);

  // 6. Rate-limit 429 includes quota with remaining: 0
  const envRl = makeEnv(db, {
    AWBEAM_EDGE_SIGNING_KEY: "test-signing-key-quota",
    A30_SH_ORIGIN: "https://a30.sh",
    A30_SH: a30Binding,
    RL_WRITE: { async limit() { return { success: false }; } },
  });
  const rlRes = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "203.0.113.77" },
      body: JSON.stringify({ query: "rate limit test", synthesize: true, use_cache: false }),
    }),
    envRl,
    { waitUntil() {} }
  );
  assert.equal(rlRes.status, 429);
  const rlData = await rlRes.json();
  assert.equal(rlData.error.code, "rate_limited");
  assert.equal(rlData.quota.remaining, 0);

  // 7. Signed-in free user quota matches studio_runtime_usage 1:1
  const pat = "oaw_pat_week1_quota_user_token_123456";
  await seedUserWithPat(db, { id: "u_quota_free", login: "freeuser", name: "Free User", pat });
  const uq0 = await (
    await worker.fetch(
      new Request(`${ORIGIN}/api/search/quota`, { headers: { authorization: `Bearer ${pat}` } }),
      env,
      { waitUntil() {} }
    )
  ).json();
  assert.equal(uq0.ok, true);
  assert.equal(uq0.signed_in, true);
  assert.equal(uq0.scope, "user");
  assert.deepEqual(uq0.ask, { limit: 5, used: 0, remaining: 5 });
  assert.deepEqual(uq0.research, { limit: 1, used: 0, remaining: 1 });

  const us1Res = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", authorization: `Bearer ${pat}` },
      body: JSON.stringify({ query: "signed in search 1", synthesize: true, use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(us1Res.status, 200);
  const us1 = await us1Res.json();
  assert.equal(us1.quota.scope, "user");
  assert.equal(us1.quota.limit, 5);
  assert.equal(us1.quota.used, 1);
  assert.equal(us1.quota.remaining, 4);

  const uq1 = await (
    await worker.fetch(
      new Request(`${ORIGIN}/api/search/quota`, { headers: { authorization: `Bearer ${pat}` } }),
      env,
      { waitUntil() {} }
    )
  ).json();
  assert.equal(uq1.used, 1);
  assert.equal(uq1.remaining, 4);

  for (let i = 2; i <= 5; i++) {
    const r = await worker.fetch(
      new Request(`${ORIGIN}/api/search`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", authorization: `Bearer ${pat}` },
        body: JSON.stringify({ query: `signed in search ${i}`, synthesize: true, use_cache: false }),
      }),
      env,
      { waitUntil() {} }
    );
    assert.equal(r.status, 200);
  }
  const us6Res = await worker.fetch(
    new Request(`${ORIGIN}/api/search`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", authorization: `Bearer ${pat}` },
      body: JSON.stringify({ query: "signed in search 6", synthesize: true, use_cache: false }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(us6Res.status, 402);
  const us6 = await us6Res.json();
  assert.equal(us6.error.code, "upgrade_required");
  assert.equal(us6.quota.remaining, 0);
  assert.equal(us6.quota.used, 5);
});

test("#13-server: Family Home seeds family-friendly channels only (zero dev/rfcs/roadmap/github) while regular projects stay unchanged", async () => {
  const db = await makeDb();
  const pat = "oaw_pat_week1_family_seed_token_123456";
  await seedUserWithPat(db, { id: "u_fam_owner", login: "famowner", name: "Family Owner", pat });
  const env = makeEnv(db);

  // 1. Create a Family Home
  const famRes = await worker.fetch(
    new Request(`${ORIGIN}/api/projects`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        authorization: `Bearer ${pat}`,
        "x-openaw-csrf": "1",
      },
      body: JSON.stringify({
        slug: "miller-home",
        name: "Miller Family Home",
        description: "Our private family space",
        visibility: "private",
        group_kind: "family",
      }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(famRes.status, 201);
  const famData = await famRes.json();
  assert.equal(famData.project.group_kind, "family");

  const famProjRow = await db.prepare("SELECT id FROM projects WHERE slug = ?").bind("miller-home").first();
  const { results: famChannels } = await db
    .prepare("SELECT key, name, type, topic, tags, indexable FROM channels WHERE project_id = ? ORDER BY position")
    .bind(famProjRow.id)
    .all();

  const famKeys = famChannels.map((c) => c.key);
  assert.ok(famKeys.includes("updates"), "Family Home keeps updates key for default feed routing");
  assert.ok(famKeys.includes("family-chat"), "Family Home includes family-chat channel");
  assert.ok(famKeys.includes("plans"), "Family Home includes plans channel");
  assert.ok(famKeys.includes("notes"), "Family Home includes notes channel");

  for (const forbidden of ["dev", "rfcs", "roadmap", "github", "contribute"]) {
    assert.ok(!famKeys.includes(forbidden), `Family Home must NOT seed dev channel: ${forbidden}`);
  }
  const updatesCh = famChannels.find((c) => c.key === "updates");
  assert.equal(updatesCh.name, "home-feed");
  assert.ok(!/Release|RFC/i.test(updatesCh.tags), "Family Home updates tags must not contain Release or RFC");
  assert.ok(famChannels.every((c) => Number(c.indexable) === 0), "Family Home channels must never be indexable");

  // 2. Create a normal community project with repo — original dev channels remain intact
  const commRes = await worker.fetch(
    new Request(`${ORIGIN}/api/projects`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        authorization: `Bearer ${pat}`,
        "x-openaw-csrf": "1",
      },
      body: JSON.stringify({
        slug: "oss-tooling",
        name: "OSS Tooling",
        description: "Open source project",
        visibility: "public",
        group_kind: "community",
        repo: "example-org/oss-tooling",
      }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(commRes.status, 201);
  const commProjRow = await db.prepare("SELECT id FROM projects WHERE slug = ?").bind("oss-tooling").first();
  const { results: commChannels } = await db
    .prepare("SELECT key FROM channels WHERE project_id = ? ORDER BY position")
    .bind(commProjRow.id)
    .all();
  const commKeys = commChannels.map((c) => c.key);
  for (const expected of ["welcome", "rules", "updates", "general", "help", "dev", "roadmap", "rfcs", "github"]) {
    assert.ok(commKeys.includes(expected), `Community project must still seed channel: ${expected}`);
  }
});

test("#16-server: D1 workspace_os_chat_messages migrates legacy table idempotently, persists sanitized sources, and hydrates on thread reload", async () => {
  const db = await makeDb();
  const pat = "oaw_pat_week1_sources_token_123456";
  await seedUserWithPat(db, { id: "u_src_owner", login: "srcowner", name: "Source Owner", pat });

  // Simulate a PRE-EXISTING D1 table created BEFORE sources_json existed
  await db.exec(`
    CREATE TABLE workspace_os_chat_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
  `);

  const env = makeEnv(db);

  // 1. Create a thread (triggers ensureOsTables + idempotent ALTER TABLE migration)
  const createRes = await worker.fetch(
    new Request(`${ORIGIN}/api/os/chat/threads`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        authorization: `Bearer ${pat}`,
        "x-openaw-csrf": "1",
      },
      body: JSON.stringify({ scope: "personal", title: "Passport renewal check" }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(createRes.status, 201);
  const { thread } = await createRes.json();

  // 2. Store a turn with mixed valid, duplicate, and malicious javascript: sources
  const saveRes = await worker.fetch(
    new Request(`${ORIGIN}/api/os/chat/threads/${encodeURIComponent(thread.id)}/messages`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        authorization: `Bearer ${pat}`,
        "x-openaw-csrf": "1",
      },
      body: JSON.stringify({
        content: "How much is a US adult passport renewal?",
        store_only: true,
        assistant_content: "A US adult passport book renewal by mail costs $130 [1].",
        model: "a30.sh:sovereign",
        sources: [
          {
            url: "https://travel.state.gov/content/travel/en/passports/how-apply/fees.html",
            title: "Passport Fees — U.S. Department of State",
            snippet: "Adult passport book renewal by mail (Form DS-82) is $130.",
          },
          {
            // Duplicate URL should be deduplicated
            url: "https://travel.state.gov/content/travel/en/passports/how-apply/fees.html/",
            title: "Duplicate Entry",
            snippet: "Should be deduplicated.",
          },
          {
            // Malicious javascript: URL must be neutralized (url stripped)
            url: "javascript:alert(1)",
            title: "Bad Script Link",
            snippet: "Unsafe URL.",
          },
          {
            url: "https://www.usa.gov/renew-adult-passport",
            title: "Renew an adult passport | USAGov",
            domain: "usa.gov",
            snippet: "Learn how to renew your adult passport by mail or online.",
          },
        ],
      }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(saveRes.status, 200);
  const saveData = await saveRes.json();
  assert.equal(saveData.ok, true);
  assert.equal(saveData.stored, true);
  assert.ok(Array.isArray(saveData.message.sources));
  assert.equal(saveData.message.sources.length, 3, "duplicate URL removed, 2 valid HTTPS + 1 text-only sanitized entry");
  assert.equal(saveData.message.sources[0].url, "https://travel.state.gov/content/travel/en/passports/how-apply/fees.html");
  assert.equal(saveData.message.sources[0].domain, "travel.state.gov");
  assert.equal(saveData.message.sources[1].url, "", "javascript: URL must be stripped");
  assert.equal(saveData.message.sources[2].domain, "usa.gov");

  // 3. Also store an assistant turn with NO sources -> hydrates as empty array []
  const saveEmptyRes = await worker.fetch(
    new Request(`${ORIGIN}/api/os/chat/threads/${encodeURIComponent(thread.id)}/messages`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        authorization: `Bearer ${pat}`,
        "x-openaw-csrf": "1",
      },
      body: JSON.stringify({
        content: "Thanks!",
        store_only: true,
        assistant_content: "You're welcome!",
        model: "edge",
      }),
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(saveEmptyRes.status, 200);
  const saveEmpty = await saveEmptyRes.json();
  assert.deepEqual(saveEmpty.message.sources, []);

  // 4. Reload thread via GET /api/os/chat/threads/:id and verify D1 persistence
  const loadRes = await worker.fetch(
    new Request(`${ORIGIN}/api/os/chat/threads/${encodeURIComponent(thread.id)}`, {
      headers: { authorization: `Bearer ${pat}` },
    }),
    env,
    { waitUntil() {} }
  );
  assert.equal(loadRes.status, 200);
  const loaded = await loadRes.json();
  assert.equal(loaded.messages.length, 4);
  const asst1 = loaded.messages[1];
  assert.equal(asst1.role, "assistant");
  assert.equal(asst1.sources.length, 3);
  assert.equal(asst1.sources[0].url, "https://travel.state.gov/content/travel/en/passports/how-apply/fees.html");
  assert.equal(asst1.sources[0].title, "Passport Fees — U.S. Department of State");
  assert.equal(asst1.sources[0].domain, "travel.state.gov");
  assert.match(asst1.sources[0].snippet, /\$130/);
  assert.deepEqual(loaded.messages[3].sources, []);
});
