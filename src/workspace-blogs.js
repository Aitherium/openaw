// src/workspace-blogs.js — Unified Dual-Blog Studio for openAW (Engineering vs. Journal + Substack)
// Manages both tracks (Engineering -> blog.aitherium.com, Journal -> blog.aitherium.com + aitherium.substack.com)
// in D1 with REST API, per-track RSS 2.0 feeds, live Veil/Substack sync, and 6 Streamable HTTP MCP tools.

const blogsTablesReady = new WeakSet();

export const BLOG_TRACKS = ["engineering", "journal"];
export const VALID_BLOG_STATUSES = new Set(["draft", "scheduled", "published", "archived"]);
export const VALID_SUBSTACK_MODES = new Set(["auto", "skip", "synced"]);

const DEFAULT_VEIL_FEED = "https://aitherium.com/blog/rss.xml";
const DEFAULT_VEIL_ENG_FEED = "https://aitherium.com/blog/engineering/rss.xml";
const DEFAULT_VEIL_JOURNAL_FEED = "https://aitherium.com/blog/journal/rss.xml";
const DEFAULT_SUBSTACK_ARCHIVE = "https://aitherium.substack.com/api/v1/archive?sort=new&limit=20";
const DEFAULT_SUBSTACK_URL = "https://aitherium.substack.com/";
const DEFAULT_BLOG_ORIGIN = "https://blog.aitherium.com";

const JOURNAL_ALIASES = new Set([
  "journal", "non-engineering", "non_engineering", "editorial", "dispatches",
  "dispatch", "founder", "stories", "story", "essays", "essay", "general",
  "product", "substack"
]);
const ENGINEERING_ALIASES = new Set([
  "engineering", "eng", "tech", "technical", "systems", "research"
]);

const ENG_TAGS = new Set([
  "engineering", "architecture", "inference", "quantization", "kv-cache",
  "gpu", "cuda", "triton", "awzeal", "awdk", "awnix", "bonsai", "moe",
  "webgpu", "wasm", "benchmarks", "benchmark", "performance", "kernel",
  "security", "infrastructure", "infra", "deep-dive", "training",
  "fine-tuning", "world-model", "mcp", "dark-factory", "linux", "python",
  "measured", "dgx-spark", "sub-1-bit", "ternary", "qat", "networking",
  "docker", "podman", "systemd", "compiler", "rust", "c", "cpp", "simd",
  "debugging", "testing", "ci", "devops", "hardware", "autonomic",
  "distributed", "mesh", "llm", "local-inference", "rag", "graphrag",
  "embeddings", "voice", "tts", "vision", "vram", "memory", "storage",
  "database", "postgres", "sqlite", "cloudflare", "workers", "routing"
]);

const JOURNAL_TAGS = new Set([
  "founder", "philosophy", "manifesto", "opinion", "culture", "essay",
  "essays", "vision", "story", "stories", "community", "announcement",
  "announcements", "partners", "partner", "business", "strategy", "gtm",
  "nonprofit", "grants", "grantdesk", "occupysaas", "civics", "society",
  "sovereignty", "ethics", "future", "education", "personal", "diary",
  "reflection", "journey", "launch", "product", "ecosystem", "open-source",
  "mission", "company", "podcast", "dispatch", "dispatches", "journal"
]);

const HARD_ENG_TAGS = new Set([
  "cuda", "triton", "quantization", "kv-cache", "awzeal", "bonsai", "moe",
  "webgpu", "wasm", "benchmarks", "benchmark", "kernel", "fine-tuning",
  "sub-1-bit", "ternary", "qat", "vram", "simd", "compiler", "dgx-spark",
  "inference", "training", "gpu", "measured", "deep-dive"
]);

const ENG_TITLE_NEEDLES = [
  "tok/s", "vram", "cuda", "gguf", "quantiz", "kernel", "wasm", "webgpu",
  "triton", "kv cache", "benchmark", "moe", "1-bit", "ternary", "qat",
  "fp4", "fp8", "int4"
];

export const BLOG_TRACK_INFO = {
  engineering: {
    id: "engineering",
    label: "Engineering",
    description: "Deep technical logs, kernels, quantization, benchmarks, security, and systems architecture.",
    canonical_feed: DEFAULT_VEIL_ENG_FEED,
    substack_default: "skip"
  },
  journal: {
    id: "journal",
    label: "Journal",
    description: "Founder essays, product releases, open ecosystems, partners, and community dispatches (synced to Substack).",
    canonical_feed: DEFAULT_VEIL_JOURNAL_FEED,
    substack_default: "auto"
  }
};

export function normalizeBlogTrack(raw) {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase();
  if (!key) return null;
  if (ENGINEERING_ALIASES.has(key)) return "engineering";
  if (JOURNAL_ALIASES.has(key)) return "journal";
  return null;
}

export function resolveBlogTrack({ track, tags = [], title = "" } = {}) {
  const explicit = normalizeBlogTrack(track);
  if (explicit) return explicit;
  const tagSet = new Set((Array.isArray(tags) ? tags : []).map((t) => String(t).trim().toLowerCase()).filter(Boolean));
  let hasJournal = false;
  let hasHardEng = false;
  let hasEng = false;
  for (const t of tagSet) {
    if (JOURNAL_TAGS.has(t)) hasJournal = true;
    if (HARD_ENG_TAGS.has(t)) hasHardEng = true;
    if (ENG_TAGS.has(t)) hasEng = true;
  }
  if (hasJournal && !hasHardEng) return "journal";
  if (hasEng) return "engineering";
  const tLow = String(title || "").toLowerCase();
  if (ENG_TITLE_NEEDLES.some((n) => tLow.includes(n))) return "engineering";
  return "journal";
}

function slugifyBlog(raw) {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 96);
  return s || "untitled-post";
}

function normTitle(t) {
  return String(t || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function xmlEscape(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeTags(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = String(item || "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-|-$/g, "").slice(0, 36);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

function sanitizeHttpsUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return "";
    return u.toString().slice(0, 500);
  } catch {
    return "";
  }
}

function safeJsonArray(raw) {
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function extractXmlTag(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = re.exec(block);
  if (!m) return "";
  let v = m[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(v);
  if (cdata) v = cdata[1];
  return v
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function parseRssItems(xmlText) {
  const items = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRe.exec(xmlText || "")) !== null) {
    const chunk = m[1];
    const title = extractXmlTag(chunk, "title");
    const link = extractXmlTag(chunk, "link");
    if (!title || !link) continue;
    const slugMatch = /\/blog\/([^/?#]+)/i.exec(link);
    const slug = slugMatch ? slugifyBlog(slugMatch[1]) : slugifyBlog(title);
    const description = extractXmlTag(chunk, "description");
    const pubRaw = extractXmlTag(chunk, "pubDate");
    let publishedAt = "";
    if (pubRaw) {
      const d = new Date(pubRaw);
      if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString();
    }
    const author = extractXmlTag(chunk, "dc:creator") || "Aitherium";
    const tags = [];
    const catRe = /<category\b[^>]*>([\s\S]*?)<\/category>/gi;
    let cm;
    while ((cm = catRe.exec(chunk)) !== null) {
      let cval = cm[1].trim();
      const cd = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(cval);
      if (cd) cval = cd[1].trim();
      if (cval) tags.push(cval);
    }
    items.push({
      slug,
      title,
      excerpt: description.slice(0, 600),
      canonical_url: link,
      published_at: publishedAt,
      author,
      tags: sanitizeTags(tags)
    });
  }
  return items;
}

export async function ensureBlogsTables(env) {
  if (!env || !env.DB || blogsTablesReady.has(env.DB)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS blog_posts (
      slug TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL DEFAULT '',
      content_md TEXT NOT NULL DEFAULT '',
      track TEXT NOT NULL DEFAULT 'engineering',
      track_pinned INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      published_at TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT 'David',
      canonical_url TEXT NOT NULL DEFAULT '',
      substack_sync TEXT NOT NULL DEFAULT 'skip',
      substack_url TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'openaw',
      created_by TEXT NOT NULL DEFAULT 'system',
      updated_by TEXT NOT NULL DEFAULT 'system',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_blog_posts_track_status ON blog_posts(track, status, published_at DESC, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS blog_sync_runs (
      id TEXT PRIMARY KEY,
      ran_at TEXT NOT NULL,
      ran_by TEXT NOT NULL,
      veil_count INTEGER NOT NULL DEFAULT 0,
      engineering_count INTEGER NOT NULL DEFAULT 0,
      journal_count INTEGER NOT NULL DEFAULT 0,
      substack_matched INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    )`
  ];
  for (const sql of stmts) {
    await env.DB.prepare(sql).run();
  }
  blogsTablesReady.add(env.DB);
}

function formatBlogRow(row, includeBody = false) {
  const track = normalizeBlogTrack(row.track) || "engineering";
  const tags = safeJsonArray(row.tags_json);
  const out = {
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt || "",
    track,
    track_pinned: Boolean(row.track_pinned),
    status: row.status || "draft",
    published_at: row.published_at || "",
    tags,
    author: row.author || "David",
    canonical_url: row.canonical_url || `${DEFAULT_BLOG_ORIGIN}/blog/${row.slug}`,
    substack_sync: row.substack_sync || (track === "journal" ? "auto" : "skip"),
    substack_url: row.substack_url || "",
    source: row.source || "openaw",
    created_by: row.created_by || "system",
    updated_by: row.updated_by || "system",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
  if (includeBody) out.content_md = row.content_md || "";
  return out;
}

function buildTrackRss(posts, track, origin) {
  const info = BLOG_TRACK_INFO[track] || BLOG_TRACK_INFO.engineering;
  const selfUrl = `${origin.replace(/\/+$/, "")}/api/blogs/rss/${track}.xml`;
  const channelLink = `${DEFAULT_BLOG_ORIGIN}/blog?track=${track}`;
  const itemsXml = posts.map((p) => {
    const link = p.canonical_url || `${DEFAULT_BLOG_ORIGIN}/blog/${p.slug}`;
    const dt = p.published_at ? new Date(p.published_at) : new Date(p.updated_at);
    const pubDate = !Number.isNaN(dt.getTime()) ? dt.toUTCString() : "";
    const cats = (p.tags || []).map((t) => `<category>${xmlEscape(t)}</category>`).join("\n      ");
    return `    <item>
      <title>${xmlEscape(p.title)}</title>
      <link>${xmlEscape(link)}</link>
      <guid isPermaLink="true">${xmlEscape(link)}</guid>
      ${pubDate ? `<pubDate>${pubDate}</pubDate>` : ""}
      <dc:creator>${xmlEscape(p.author || "Aitherium")}</dc:creator>
      ${cats}
      <description>${xmlEscape(p.excerpt || "")}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xmlEscape(`Aitherium ${info.label}`)}</title>
    <link>${xmlEscape(channelLink)}</link>
    <description>${xmlEscape(info.description)}</description>
    <language>en-us</language>
    <atom:link href="${xmlEscape(selfUrl)}" rel="self" type="application/rss+xml"/>
${itemsXml.join("\n")}
  </channel>
</rss>
`;
}

async function resolveBlogActor(req, env, deps) {
  if (deps.sessionUser) {
    const su = await deps.sessionUser(req, env);
    if (su) return { user: su, scope: "read write", via: "session" };
  }
  if (deps.tokenUser) {
    const tu = await deps.tokenUser(req, env);
    if (tu) {
      const userObj = tu.user || tu;
      const scopes = tu.scopes || userObj.token_scopes || userObj.scopes || "read write";
      return { user: userObj, scope: scopes, via: "token" };
    }
  }
  return null;
}

function hasWriteScope(scope) {
  if (Array.isArray(scope)) return scope.includes("write");
  if (scope instanceof Set) return scope.has("write");
  return String(scope || "").split(/[\s,]+/).includes("write");
}

function canManageBlogs(actor, isSiteAdmin, env) {
  if (!actor || !actor.user) return false;
  if (actor.via === "token" && !hasWriteScope(actor.scope)) {
    return false;
  }
  if (typeof isSiteAdmin === "function" && isSiteAdmin(actor.user, env)) return true;
  return false;
}

async function computeCounts(env, includeDrafts) {
  const where = includeDrafts ? "" : "WHERE status = 'published'";
  const rows = (await env.DB.prepare(
    `SELECT track, status, substack_sync, COUNT(*) AS n FROM blog_posts ${where} GROUP BY track, status, substack_sync`
  ).all()).results || [];
  const counts = {
    all: 0,
    engineering: 0,
    journal: 0,
    draft: 0,
    scheduled: 0,
    published: 0,
    substack_synced: 0,
    substack_pending: 0
  };
  for (const r of rows) {
    const n = Number(r.n || 0);
    counts.all += n;
    if (r.track === "engineering") counts.engineering += n;
    else counts.journal += n;
    if (r.status in counts) counts[r.status] += n;
    if (r.track === "journal" && r.status === "published") {
      if (r.substack_sync === "synced") counts.substack_synced += n;
      else if (r.substack_sync === "auto") counts.substack_pending += n;
    }
  }
  return counts;
}

export async function syncLiveBlogs(env, actorLogin = "system", opts = {}) {
  await ensureBlogsTables(env);
  const doFetch = opts.fetcher || globalThis.fetch;
  const feedUrl = opts.feedUrl || (env && env.VEIL_BLOG_RSS_URL) || DEFAULT_VEIL_FEED;
  const substackUrl = opts.substackArchiveUrl || (env && env.SUBSTACK_ARCHIVE_URL) || DEFAULT_SUBSTACK_ARCHIVE;
  const now = new Date().toISOString();
  const notes = [];

  let veilItems = [];
  try {
    const res = await doFetch(feedUrl, { headers: { "User-Agent": "openaw-blogs-sync/1.0" } });
    if (res && res.ok) {
      const xml = await res.text();
      veilItems = parseRssItems(xml);
    } else {
      notes.push(`veil_rss_http_${res ? res.status : "err"}`);
    }
  } catch (err) {
    notes.push(`veil_rss_err:${String(err && err.message ? err.message : err).slice(0, 80)}`);
  }

  const substackByTitle = new Map();
  try {
    const sRes = await doFetch(substackUrl, { headers: { "User-Agent": "openaw-blogs-sync/1.0" } });
    if (sRes && sRes.ok) {
      const payload = await sRes.json();
      const posts = Array.isArray(payload) ? payload : (Array.isArray(payload && payload.posts) ? payload.posts : []);
      for (const p of posts) {
        const key = normTitle(p && p.title);
        if (key) {
          substackByTitle.set(key, sanitizeHttpsUrl((p && p.canonical_url) || ""));
        }
      }
    } else {
      notes.push(`substack_http_${sRes ? sRes.status : "err"}`);
    }
  } catch (err) {
    notes.push(`substack_err:${String(err && err.message ? err.message : err).slice(0, 80)}`);
  }

  let engCount = 0;
  let jrnCount = 0;
  let substackMatched = 0;

  for (const it of veilItems) {
    const existing = await env.DB.prepare(
      "SELECT slug, track, track_pinned, substack_sync, substack_url FROM blog_posts WHERE slug = ?"
    ).bind(it.slug).first();

    const inferredTrack = resolveBlogTrack({ tags: it.tags, title: it.title });
    const track = existing && existing.track_pinned ? existing.track : inferredTrack;
    if (track === "engineering") engCount += 1;
    else jrnCount += 1;

    const matchedSubstackUrl = substackByTitle.get(normTitle(it.title)) || "";
    if (matchedSubstackUrl) substackMatched += 1;

    const nextSubstackUrl = matchedSubstackUrl || (existing && existing.substack_url) || "";
    const nextSubstackSync = nextSubstackUrl
      ? "synced"
      : existing && existing.substack_sync && existing.track_pinned
        ? existing.substack_sync
        : track === "journal"
          ? "auto"
          : "skip";

    if (existing) {
      await env.DB.prepare(
        `UPDATE blog_posts
         SET title = ?, excerpt = ?, track = ?, status = 'published',
             published_at = CASE WHEN ? != '' THEN ? ELSE published_at END,
             tags_json = ?, author = ?, canonical_url = ?,
             substack_sync = ?, substack_url = ?, updated_by = ?, updated_at = ?
         WHERE slug = ?`
      ).bind(
        it.title,
        it.excerpt,
        track,
        it.published_at,
        it.published_at,
        JSON.stringify(it.tags),
        it.author,
        it.canonical_url,
        nextSubstackSync,
        nextSubstackUrl,
        actorLogin,
        now,
        it.slug
      ).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO blog_posts
         (slug, title, excerpt, content_md, track, track_pinned, status, published_at, tags_json, author,
          canonical_url, substack_sync, substack_url, source, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, '', ?, 0, 'published', ?, ?, ?, ?, ?, ?, 'veil_rss', ?, ?, ?, ?)`
      ).bind(
        it.slug,
        it.title,
        it.excerpt,
        track,
        it.published_at || now,
        JSON.stringify(it.tags),
        it.author,
        it.canonical_url,
        nextSubstackSync,
        nextSubstackUrl,
        actorLogin,
        actorLogin,
        now,
        now
      ).run();
    }
  }

  const runId = `bsync_${Date.now().toString(36)}`;
  await env.DB.prepare(
    `INSERT INTO blog_sync_runs (id, ran_at, ran_by, veil_count, engineering_count, journal_count, substack_matched, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(runId, now, actorLogin, veilItems.length, engCount, jrnCount, substackMatched, notes.join("; ")).run();

  return {
    ok: true,
    run_id: runId,
    ran_at: now,
    veil_count: veilItems.length,
    engineering_count: engCount,
    journal_count: jrnCount,
    substack_matched: substackMatched,
    notes
  };
}

const BLOGS_FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>openAW Blog Studio</title></head><body><h1>openAW Dual-Blog Studio</h1><p>Engineering &amp; Journal blog management.</p></body></html>`;

export async function handleBlogsPage(req, env, url) {
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=120, stale-while-revalidate=300"
  };
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    try {
      const cleanUrl = new URL("/blogs", url.origin);
      let res = await env.ASSETS.fetch(new Request(cleanUrl.toString(), { method: req.method }));
      if (!res || (!res.ok && res.status !== 304)) {
        const assetUrl = new URL("/blogs.html", url.origin);
        res = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: req.method }));
      }
      if (res && res.ok) {
        const out = new Response(req.method === "HEAD" ? null : res.body, res);
        for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
        return out;
      }
      if (res && res.status === 304) return res;
    } catch {
      // fall through to fallback HTML
    }
  }
  return new Response(req.method === "HEAD" ? null : BLOGS_FALLBACK_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-openaw-fallback": "blogs"
    }
  });
}

export async function handleBlogsRoute(req, env, ctx, url, deps) {
  const { json, errorResponse, readJson, isSiteAdmin, appOrigin } = deps;
  const p = url.pathname.replace(/\/+$/, "");
  const m = req.method;

  if (p !== "/api/blogs" && !p.startsWith("/api/blogs/")) return null;
  await ensureBlogsTables(env);

  const origin = typeof appOrigin === "function" ? appOrigin(env, url) : url.origin;

  // Per-track RSS 2.0 feeds
  const rssMatch = /^\/api\/blogs\/rss\/(engineering|journal)\.xml$/.exec(p);
  if (rssMatch && (m === "GET" || m === "HEAD")) {
    const track = rssMatch[1];
    const rows = (await env.DB.prepare(
      `SELECT * FROM blog_posts WHERE track = ? AND status = 'published'
       ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT 100`
    ).bind(track).all()).results || [];
    const xml = buildTrackRss(rows.map((r) => formatBlogRow(r, false)), track, origin);
    return new Response(m === "HEAD" ? null : xml, {
      status: 200,
      headers: {
        "content-type": "application/rss+xml; charset=utf-8",
        "cache-control": "public, max-age=300"
      }
    });
  }

  const actor = await resolveBlogActor(req, env, deps);
  const isAdmin = canManageBlogs(actor, isSiteAdmin, env);

  // POST /api/blogs/sync
  if (p === "/api/blogs/sync" && m === "POST") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in as a site admin to sync feeds");
    if (!isAdmin) return errorResponse(403, "forbidden", "Site admin permission required to sync blog feeds");
    const body = await readJson(req).catch(() => ({}));
    const result = await syncLiveBlogs(env, actor.user.login || "admin", {
      feedUrl: sanitizeHttpsUrl(body && body.feed_url) || undefined,
      substackArchiveUrl: sanitizeHttpsUrl(body && body.substack_archive_url) || undefined
    });
    return json(result, 200);
  }

  // GET /api/blogs
  if (p === "/api/blogs" && m === "GET") {
    const includeDrafts = isAdmin && url.searchParams.get("include_drafts") !== "0";
    const trackFilter = normalizeBlogTrack(url.searchParams.get("track"));
    const statusFilter = (url.searchParams.get("status") || "").trim().toLowerCase();
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 100) || 100));

    const where = [];
    const binds = [];
    if (!includeDrafts) {
      where.push("status = 'published'");
    } else if (statusFilter && VALID_BLOG_STATUSES.has(statusFilter)) {
      where.push("status = ?");
      binds.push(statusFilter);
    }
    if (trackFilter) {
      where.push("track = ?");
      binds.push(trackFilter);
    }
    if (q) {
      where.push("(LOWER(title) LIKE ? OR LOWER(excerpt) LIKE ? OR LOWER(tags_json) LIKE ? OR LOWER(slug) LIKE ?)");
      const like = `%${q}%`;
      binds.push(like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const rows = (await env.DB.prepare(
      `SELECT * FROM blog_posts ${whereSql}
       ORDER BY CASE status WHEN 'draft' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,
                COALESCE(NULLIF(published_at, ''), updated_at) DESC
       LIMIT ?`
    ).bind(...binds, limit).all()).results || [];

    const counts = await computeCounts(env, includeDrafts);
    const lastSync = await env.DB.prepare(
      "SELECT * FROM blog_sync_runs ORDER BY ran_at DESC LIMIT 1"
    ).first();

    return json({
      ok: true,
      can_manage: isAdmin,
      viewer: actor ? { login: actor.user.login, name: actor.user.name || actor.user.login } : null,
      counts,
      tracks: BLOG_TRACK_INFO,
      feeds: {
        all: DEFAULT_VEIL_FEED,
        engineering: DEFAULT_VEIL_ENG_FEED,
        journal: DEFAULT_VEIL_JOURNAL_FEED,
        openaw_engineering: `${origin}/api/blogs/rss/engineering.xml`,
        openaw_journal: `${origin}/api/blogs/rss/journal.xml`,
        substack: DEFAULT_SUBSTACK_URL
      },
      last_sync: lastSync || null,
      posts: rows.map((r) => formatBlogRow(r, false))
    });
  }

  // POST /api/blogs (create or upsert post)
  if (p === "/api/blogs" && m === "POST") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in as a site admin to create blog posts");
    if (!isAdmin) return errorResponse(403, "forbidden", "Site admin permission required to manage blogs");
    const body = await readJson(req);
    const title = String((body && body.title) || "").trim().slice(0, 220);
    if (!title) return errorResponse(400, "invalid", "title is required");
    const slug = slugifyBlog((body && body.slug) || title);
    const tags = sanitizeTags(body && body.tags);
    const explicitTrack = normalizeBlogTrack(body && body.track);
    const track = explicitTrack || resolveBlogTrack({ tags, title });
    const statusRaw = String((body && body.status) || "draft").trim().toLowerCase();
    const status = VALID_BLOG_STATUSES.has(statusRaw) ? statusRaw : "draft";
    const excerpt = String((body && body.excerpt) || "").trim().slice(0, 600);
    const contentMd = String((body && body.content_md) || "").slice(0, 200000);
    const author = String((body && body.author) || actor.user.name || actor.user.login || "David").trim().slice(0, 80);
    const publishedAt = String((body && body.published_at) || (status === "published" ? new Date().toISOString() : "")).trim().slice(0, 40);
    const canonicalUrl = sanitizeHttpsUrl(body && body.canonical_url) || `${DEFAULT_BLOG_ORIGIN}/blog/${slug}`;
    const substackUrl = sanitizeHttpsUrl(body && body.substack_url);
    const rawSync = String((body && body.substack_sync) || "").trim().toLowerCase();
    const substackSync = substackUrl
      ? "synced"
      : VALID_SUBSTACK_MODES.has(rawSync)
        ? rawSync
        : track === "journal"
          ? "auto"
          : "skip";
    const now = new Date().toISOString();
    const login = actor.user.login || "admin";

    const existing = await env.DB.prepare("SELECT slug FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (existing) {
      await env.DB.prepare(
        `UPDATE blog_posts
         SET title = ?, excerpt = ?, content_md = ?, track = ?, track_pinned = ?, status = ?,
             published_at = ?, tags_json = ?, author = ?, canonical_url = ?,
             substack_sync = ?, substack_url = ?, updated_by = ?, updated_at = ?
         WHERE slug = ?`
      ).bind(
        title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status,
        publishedAt, JSON.stringify(tags), author, canonicalUrl,
        substackSync, substackUrl, login, now, slug
      ).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO blog_posts
         (slug, title, excerpt, content_md, track, track_pinned, status, published_at, tags_json, author,
          canonical_url, substack_sync, substack_url, source, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'openaw', ?, ?, ?, ?)`
      ).bind(
        slug, title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status,
        publishedAt, JSON.stringify(tags), author, canonicalUrl,
        substackSync, substackUrl, login, login, now, now
      ).run();
    }

    const saved = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    return json({ ok: true, created: !existing, post: formatBlogRow(saved, true) }, existing ? 200 : 201);
  }

  // Single post routes: /api/blogs/:slug
  const slugMatch = /^\/api\/blogs\/([a-z0-9][a-z0-9-]{0,95})$/.exec(p);
  if (!slugMatch) return errorResponse(404, "not_found", "Unknown /api/blogs route");
  const slug = slugMatch[1];

  if (m === "GET") {
    const row = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (!row) return errorResponse(404, "not_found", "Blog post not found");
    if (row.status !== "published" && !isAdmin) {
      return errorResponse(403, "forbidden", "Draft posts require site admin access");
    }
    return json({ ok: true, post: formatBlogRow(row, true) });
  }

  if (m === "PATCH") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in as a site admin to update blog posts");
    if (!isAdmin) return errorResponse(403, "forbidden", "Site admin permission required to manage blogs");
    const existing = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (!existing) return errorResponse(404, "not_found", "Blog post not found");
    const body = await readJson(req);

    const title = body && body.title !== undefined ? String(body.title).trim().slice(0, 220) : existing.title;
    const excerpt = body && body.excerpt !== undefined ? String(body.excerpt).trim().slice(0, 600) : existing.excerpt;
    const contentMd = body && body.content_md !== undefined ? String(body.content_md).slice(0, 200000) : existing.content_md;
    const tags = body && body.tags !== undefined ? sanitizeTags(body.tags) : safeJsonArray(existing.tags_json);
    const author = body && body.author !== undefined ? String(body.author).trim().slice(0, 80) : existing.author;

    let track = existing.track;
    let trackPinned = existing.track_pinned;
    let trackChanged = false;
    if (body && body.track !== undefined) {
      const nextTrack = normalizeBlogTrack(body.track);
      if (!nextTrack) return errorResponse(400, "invalid", "track must be 'engineering' or 'journal'");
      trackChanged = nextTrack !== existing.track;
      track = nextTrack;
      trackPinned = 1;
    }

    let status = existing.status;
    if (body && body.status !== undefined) {
      const st = String(body.status).trim().toLowerCase();
      if (!VALID_BLOG_STATUSES.has(st)) return errorResponse(400, "invalid", "invalid status");
      status = st;
    }

    const publishedAt = body && body.published_at !== undefined
      ? String(body.published_at || "").trim().slice(0, 40)
      : status === "published" && !existing.published_at
        ? new Date().toISOString()
        : existing.published_at;

    const canonicalUrl = body && body.canonical_url !== undefined
      ? (sanitizeHttpsUrl(body.canonical_url) || `${DEFAULT_BLOG_ORIGIN}/blog/${slug}`)
      : existing.canonical_url;

    const substackUrl = body && body.substack_url !== undefined
      ? sanitizeHttpsUrl(body.substack_url)
      : existing.substack_url;

    let substackSync = existing.substack_sync;
    if (body && body.substack_sync !== undefined) {
      const sm = String(body.substack_sync).trim().toLowerCase();
      if (!VALID_SUBSTACK_MODES.has(sm)) return errorResponse(400, "invalid", "invalid substack_sync mode");
      substackSync = sm;
    } else if (substackUrl) {
      substackSync = "synced";
    } else if (trackChanged) {
      substackSync = track === "journal" ? "auto" : "skip";
    }

    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE blog_posts
       SET title = ?, excerpt = ?, content_md = ?, track = ?, track_pinned = ?, status = ?,
           published_at = ?, tags_json = ?, author = ?, canonical_url = ?,
           substack_sync = ?, substack_url = ?, updated_by = ?, updated_at = ?
       WHERE slug = ?`
    ).bind(
      title, excerpt, contentMd, track, trackPinned, status,
      publishedAt, JSON.stringify(tags), author, canonicalUrl,
      substackSync, substackUrl, actor.user.login || "admin", now, slug
    ).run();

    const updated = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    return json({ ok: true, post: formatBlogRow(updated, true) });
  }

  if (m === "DELETE") {
    if (!actor) return errorResponse(401, "auth_required", "Sign in as a site admin to delete blog posts");
    if (!isAdmin) return errorResponse(403, "forbidden", "Site admin permission required to manage blogs");
    const existing = await env.DB.prepare("SELECT slug FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (!existing) return errorResponse(404, "not_found", "Blog post not found");
    await env.DB.prepare("DELETE FROM blog_posts WHERE slug = ?").bind(slug).run();
    return json({ ok: true, deleted: slug });
  }

  return errorResponse(405, "method_not_allowed", "Method not allowed");
}

export const BLOGS_MCP_TOOLS = [
  {
    name: "blog_list",
    description: "List managed posts across the Engineering and Journal (Substack-synced) blog tracks on openAW.",
    inputSchema: {
      type: "object",
      properties: {
        track: { type: "string", enum: ["engineering", "journal"], description: "Filter by track" },
        status: { type: "string", enum: ["draft", "scheduled", "published", "archived"] },
        q: { type: "string", description: "Search title, excerpt, tags, or slug" },
        limit: { type: "integer", minimum: 1, maximum: 200 }
      }
    }
  },
  {
    name: "blog_get",
    description: "Fetch full markdown content and track/Substack status for one blog post by slug.",
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: { slug: { type: "string" } }
    }
  },
  {
    name: "blog_upsert",
    description: "Create or update a blog post in either the engineering or journal (Substack) track.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        slug: { type: "string" },
        title: { type: "string" },
        excerpt: { type: "string" },
        content_md: { type: "string" },
        track: { type: "string", enum: ["engineering", "journal"] },
        status: { type: "string", enum: ["draft", "scheduled", "published"] },
        published_at: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        substack_sync: { type: "string", enum: ["auto", "skip", "synced"] }
      }
    }
  },
  {
    name: "blog_set_track",
    description: "Flip a blog post between engineering (blog.aitherium.com) and journal (blog.aitherium.com + Substack).",
    inputSchema: {
      type: "object",
      required: ["slug", "track"],
      properties: {
        slug: { type: "string" },
        track: { type: "string", enum: ["engineering", "journal"] }
      }
    }
  },
  {
    name: "blog_schedule",
    description: "Schedule or publish a blog post at a target ISO-8601 timestamp.",
    inputSchema: {
      type: "object",
      required: ["slug", "status"],
      properties: {
        slug: { type: "string" },
        status: { type: "string", enum: ["draft", "scheduled", "published"] },
        published_at: { type: "string" }
      }
    }
  },
  {
    name: "blog_sync_feeds",
    description: "Sync live blog.aitherium.com RSS and aitherium.substack.com archive into openAW Dual-Blog Studio.",
    inputSchema: {
      type: "object",
      properties: {
        feed_url: { type: "string" },
        substack_archive_url: { type: "string" }
      }
    }
  }
];

export async function handleBlogsMcpTool(name, args, { env, user, need, ToolError, isSiteAdmin, appOrigin }) {
  if (!name || !name.startsWith("blog_")) return null;
  await ensureBlogsTables(env);
  const a = args || {};
  const isAdmin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));

  if (name === "blog_list") {
    const track = normalizeBlogTrack(a.track);
    const status = typeof a.status === "string" && VALID_BLOG_STATUSES.has(a.status) ? a.status : null;
    const q = String(a.q || "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(200, Number(a.limit || 50) || 50));
    const where = [];
    const binds = [];
    if (!isAdmin) where.push("status = 'published'");
    else if (status) { where.push("status = ?"); binds.push(status); }
    if (track) { where.push("track = ?"); binds.push(track); }
    if (q) {
      where.push("(LOWER(title) LIKE ? OR LOWER(excerpt) LIKE ? OR LOWER(slug) LIKE ?)");
      const like = `%${q}%`;
      binds.push(like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const rows = (await env.DB.prepare(
      `SELECT * FROM blog_posts ${whereSql} ORDER BY COALESCE(NULLIF(published_at, ''), updated_at) DESC LIMIT ?`
    ).bind(...binds, limit).all()).results || [];
    const counts = await computeCounts(env, isAdmin);
    return { counts, posts: rows.map((r) => formatBlogRow(r, false)) };
  }

  if (name === "blog_get") {
    const slug = slugifyBlog(a.slug);
    const row = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (!row) throw new ToolError("Blog post not found");
    if (row.status !== "published" && !isAdmin) throw new ToolError("Site admin access required for drafts");
    return formatBlogRow(row, true);
  }

  if (name === "blog_upsert" || name === "blog_set_track" || name === "blog_schedule" || name === "blog_sync_feeds") {
    if (typeof need === "function") need("write");
    if (!isAdmin) throw new ToolError("Site admin access required to manage blogs");
  }

  if (name === "blog_sync_feeds") {
    return syncLiveBlogs(env, (user && user.login) || "mcp", {
      feedUrl: sanitizeHttpsUrl(a.feed_url) || undefined,
      substackArchiveUrl: sanitizeHttpsUrl(a.substack_archive_url) || undefined
    });
  }

  if (name === "blog_set_track") {
    const slug = slugifyBlog(a.slug);
    const track = normalizeBlogTrack(a.track);
    if (!track) throw new ToolError("track must be 'engineering' or 'journal'");
    const existing = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (!existing) throw new ToolError("Blog post not found");
    const nextSync = existing.substack_url ? "synced" : (track === "journal" ? "auto" : "skip");
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE blog_posts SET track = ?, track_pinned = 1, substack_sync = ?, updated_by = ?, updated_at = ? WHERE slug = ?"
    ).bind(track, nextSync, user.login || "mcp", now, slug).run();
    const updated = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    return formatBlogRow(updated, false);
  }

  if (name === "blog_schedule") {
    const slug = slugifyBlog(a.slug);
    const st = String(a.status || "").trim().toLowerCase();
    if (!VALID_BLOG_STATUSES.has(st)) throw new ToolError("invalid status");
    const existing = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (!existing) throw new ToolError("Blog post not found");
    const pub = a.published_at !== undefined ? String(a.published_at || "").trim() : (st === "published" && !existing.published_at ? new Date().toISOString() : existing.published_at);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE blog_posts SET status = ?, published_at = ?, updated_by = ?, updated_at = ? WHERE slug = ?"
    ).bind(st, pub, user.login || "mcp", now, slug).run();
    const updated = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    return formatBlogRow(updated, false);
  }

  if (name === "blog_upsert") {
    const title = String(a.title || "").trim().slice(0, 220);
    if (!title) throw new ToolError("title is required");
    const slug = slugifyBlog(a.slug || title);
    const tags = sanitizeTags(a.tags);
    const explicitTrack = normalizeBlogTrack(a.track);
    const track = explicitTrack || resolveBlogTrack({ tags, title });
    const status = VALID_BLOG_STATUSES.has(String(a.status || "draft").toLowerCase()) ? String(a.status || "draft").toLowerCase() : "draft";
    const excerpt = String(a.excerpt || "").trim().slice(0, 600);
    const contentMd = String(a.content_md || "").slice(0, 200000);
    const pub = String(a.published_at || (status === "published" ? new Date().toISOString() : "")).trim();
    const syncMode = VALID_SUBSTACK_MODES.has(String(a.substack_sync || "").toLowerCase())
      ? String(a.substack_sync).toLowerCase()
      : (track === "journal" ? "auto" : "skip");
    const now = new Date().toISOString();
    const login = user.login || "mcp";
    const existing = await env.DB.prepare("SELECT slug FROM blog_posts WHERE slug = ?").bind(slug).first();
    if (existing) {
      await env.DB.prepare(
        `UPDATE blog_posts SET title = ?, excerpt = ?, content_md = ?, track = ?, track_pinned = ?, status = ?,
         published_at = ?, tags_json = ?, substack_sync = ?, updated_by = ?, updated_at = ? WHERE slug = ?`
      ).bind(title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status, pub, JSON.stringify(tags), syncMode, login, now, slug).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO blog_posts
         (slug, title, excerpt, content_md, track, track_pinned, status, published_at, tags_json, author,
          canonical_url, substack_sync, substack_url, source, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'openaw', ?, ?, ?, ?)`
      ).bind(
        slug, title, excerpt, contentMd, track, explicitTrack ? 1 : 0, status, pub, JSON.stringify(tags),
        user.name || login, `${DEFAULT_BLOG_ORIGIN}/blog/${slug}`, syncMode, login, login, now, now
      ).run();
    }
    const saved = await env.DB.prepare("SELECT * FROM blog_posts WHERE slug = ?").bind(slug).first();
    return {
      ok: true,
      origin: typeof appOrigin === "function" ? appOrigin(env) : "https://www.openaw.org",
      post: formatBlogRow(saved, true)
    };
  }

  return null;
}

export const BLOGS_OPENAPI_PATHS = {
  "/api/blogs": {
    get: { summary: "List Engineering and Journal blog posts with counts and Substack sync status" },
    post: { summary: "Create or update a blog post in either Engineering or Journal track (site admin)" }
  },
  "/api/blogs/{slug}": {
    get: { summary: "Fetch one blog post by slug" },
    patch: { summary: "Update post metadata, flip Engineering <-> Journal track, or schedule (site admin)" },
    delete: { summary: "Delete a blog post from openAW Blog Studio (site admin)" }
  },
  "/api/blogs/sync": {
    post: { summary: "Sync live blog.aitherium.com RSS and aitherium.substack.com archive into D1 (site admin)" }
  },
  "/api/blogs/rss/{track}.xml": {
    get: { summary: "Per-track RSS 2.0 feed (engineering or journal)" }
  }
};
